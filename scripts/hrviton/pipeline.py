"""HR-VITON pipeline on Kaggle: build notebooks, push, wait, pull outputs, install weights.

    python scripts/hrviton/pipeline.py build gen --slug hr-viton-gen-4 --resume-from hr-viton-gen-3
    python scripts/hrviton/pipeline.py run gen --slug hr-viton-gen-4 --resume-from hr-viton-gen-3 --install
    python scripts/hrviton/pipeline.py run eval --gen hr-viton-gen-4
    python scripts/hrviton/pipeline.py install --gen hr-viton-gen-4

Kernels are written to .runtime/hrviton-pipeline/kernels/<slug>/ and outputs downloaded to
.runtime/hrviton-pipeline/outputs/<slug>/. Weights go to models/HR-VITON/checkpoints/ with a
model.json the AI service reads its model version from. See README.md next to this file.
"""
import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import kaggle_patches  # noqa: E402
import notebooks  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / '.runtime' / 'hrviton-pipeline'
CHECKPOINTS = ROOT / 'models' / 'HR-VITON' / 'checkpoints'
DEFAULT_OWNER = 'ancminhtr'
DEFAULT_TOCG = 'hr-viton-train-2'
DONE, FAILED = {'COMPLETE'}, {'ERROR', 'CANCEL_REQUESTED', 'CANCEL_ACKNOWLEDGED'}


class PipelineError(RuntimeError):
    pass


def owner(args):
    return args.owner or os.environ.get('HRVITON_KAGGLE_OWNER') or os.environ.get('KAGGLE_USERNAME') or DEFAULT_OWNER


def kernel_dir(slug, work=WORK):
    return work / 'kernels' / slug


def output_dir(slug, work=WORK):
    return work / 'outputs' / slug


def record(slug, work=WORK):
    path = kernel_dir(slug, work) / 'pipeline.json'
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}


def lineage(slug, work=WORK):
    """Generator kernels this one continues, oldest first, from the records `build` leaves."""
    chain, seen = [], {slug}
    previous = record(slug, work).get('resume_from')
    while previous and previous not in seen:
        chain.insert(0, previous)
        seen.add(previous)
        previous = record(previous, work).get('resume_from')
    return chain


def kernel_title(slug):
    """Kaggle derives a new kernel's slug from its title, so the title must slugify back to the slug."""
    words = slug.removeprefix('hr-viton-').replace('-', ' ')
    return f'HR-VITON {words}' if slug.startswith('hr-viton-') else words


def build(kind, slug, owner_name, work=WORK, tocg=DEFAULT_TOCG, resume_from=None, gen=None, history=None,
          steps=5000, hours=6.0):
    if kind == 'tocg':
        notebook, sources = notebooks.condition_notebook(steps=steps), []
    elif kind == 'gen':
        notebook = notebooks.generator_notebook(tocg, resume_from=resume_from, max_hours=hours)
        sources = [tocg, *([resume_from] if resume_from else [])]
    elif kind == 'eval':
        if not gen:
            raise PipelineError('eval needs --gen <generator kernel>')
        history = lineage(gen, work) if history is None else history
        notebook = notebooks.evaluation_notebook(tocg, gen, history)
        sources = [tocg, *history, gen]
    else:
        raise PipelineError(f'unknown kind {kind}')
    target = kernel_dir(slug, work)
    target.mkdir(parents=True, exist_ok=True)
    (target / f'{slug}.ipynb').write_text(json.dumps(notebook, ensure_ascii=False, indent=1), encoding='utf-8')
    metadata = notebooks.kernel_metadata(owner_name, slug, kernel_title(slug), sources)
    (target / 'kernel-metadata.json').write_text(json.dumps(metadata, indent=2), encoding='utf-8')
    info = {'kind': kind, 'slug': slug, 'owner': owner_name, 'tocg': tocg, 'resume_from': resume_from, 'gen': gen,
            'history': history, 'built_at': datetime.datetime.now().isoformat(timespec='seconds')}
    (target / 'pipeline.json').write_text(json.dumps(info, indent=2), encoding='utf-8')
    return target


def kaggle(*arguments, capture=True):
    env = dict(os.environ, PYTHONUTF8='1', PYTHONIOENCODING='utf-8')
    executable = shutil.which('kaggle')
    if not executable:
        raise PipelineError('kaggle CLI not found: pip install kaggle, then sign in (kaggle auth login)')
    result = subprocess.run([executable, *arguments], capture_output=capture, text=True, encoding='utf-8', env=env)
    if result.returncode:
        raise PipelineError(f'kaggle {" ".join(arguments)} failed: {(result.stderr or result.stdout or "").strip()}')
    return result.stdout or ''


def parse_status(text):
    match = re.search(r'status "(?:KernelWorkerStatus\.)?([A-Za-z_]+)"', text)
    if not match:
        raise PipelineError(f'unexpected kaggle status output: {text.strip()}')
    return match.group(1).upper()


def status(slug, owner_name):
    return parse_status(kaggle('kernels', 'status', f'{owner_name}/{slug}'))


def push(slug, work=WORK):
    target = kernel_dir(slug, work)
    if not (target / 'kernel-metadata.json').exists():
        raise PipelineError(f'{target} has no kernel; run build first')
    print(kaggle('kernels', 'push', '-p', str(target)).strip())


def wait(slug, owner_name, interval=180, timeout_hours=13.0, clock=time.monotonic, sleep=time.sleep, check=status):
    deadline = clock() + timeout_hours * 3600
    while True:
        state = check(slug, owner_name)
        print(f'{datetime.datetime.now():%H:%M:%S} {owner_name}/{slug}: {state}', flush=True)
        if state in DONE:
            return state
        if state in FAILED:
            hint = 'it was cancelled' if state.startswith('CANCEL') else 'pull it and read the log'
            raise PipelineError(f'{owner_name}/{slug} ended with {state}; {hint}')
        if clock() > deadline:
            raise PipelineError(f'{owner_name}/{slug} still {state} after {timeout_hours} h')
        sleep(interval)


def pull(slug, owner_name, work=WORK):
    target = output_dir(slug, work)
    target.mkdir(parents=True, exist_ok=True)
    kaggle('kernels', 'output', f'{owner_name}/{slug}', '-p', str(target))
    print('downloaded to', target)
    return target


def find_one(folder, name):
    hits = sorted(Path(folder).rglob(name))
    if not hits:
        raise PipelineError(f'{name} not found under {folder}; run pull first')
    return hits[0]


def stop_step(folder):
    steps = []
    for log in Path(folder).rglob('train_gen.log'):
        steps += [int(step) for step in re.findall(kaggle_patches.STOP_STEP_PATTERN, log.read_text(errors='ignore'))]
    return max(steps) if steps else None


def model_version(gen_slug, step):
    tag = gen_slug.removeprefix('hr-viton-').replace('-', '')
    return f'kaggle-{tag}' + (f'-step{step}' if step else '')


def install(gen, tocg=DEFAULT_TOCG, work=WORK, checkpoints=CHECKPOINTS):
    """Copy the pulled weights to the service checkpoint folder and write model.json."""
    tocg_file = find_one(output_dir(tocg, work), 'tocg_final.pth')
    gen_file = find_one(output_dir(gen, work), 'gen_model_final.pth')
    step = stop_step(output_dir(gen, work))
    checkpoints.mkdir(parents=True, exist_ok=True)
    shutil.copy2(tocg_file, checkpoints / 'tocg_final.pth')
    shutil.copy2(gen_file, checkpoints / 'gen_model_final.pth')
    model = {'version': model_version(gen, step), 'tocg_kernel': tocg, 'gen_kernel': gen, 'gen_step': step,
             'installed_at': datetime.datetime.now().isoformat(timespec='seconds')}
    (checkpoints / 'model.json').write_text(json.dumps(model, indent=2), encoding='utf-8')
    print(f'installed {model["version"]} to {checkpoints}')
    if os.environ.get('HRVITON_MODEL_VERSION', model['version']) != model['version']:
        print('note: HRVITON_MODEL_VERSION is set and overrides model.json; clear it or set it to', model['version'])
    return model


def parser():
    top = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    top.add_argument('--owner', help=f'Kaggle user owning the kernels (default HRVITON_KAGGLE_OWNER or {DEFAULT_OWNER})')
    top.add_argument('--work', type=Path, default=WORK, help='folder for kernels and outputs')
    commands = top.add_subparsers(dest='command', required=True)

    def kernel_options(command):
        command.add_argument('kind', choices=['tocg', 'gen', 'eval'])
        command.add_argument('--slug', help='kernel slug (default: hr-viton-eval for eval)')
        command.add_argument('--tocg', default=DEFAULT_TOCG, help='condition generator kernel the others use')
        command.add_argument('--resume-from', help='gen: generator kernel to continue training from')
        command.add_argument('--gen', help='eval: generator kernel to evaluate')
        command.add_argument('--history', help='eval: earlier generator kernels for the loss curve, comma separated')
        command.add_argument('--steps', type=int, default=5000, help='tocg: training steps')
        command.add_argument('--hours', type=float, default=6.0, help='gen: training time limit')

    kernel_options(commands.add_parser('build', help='write the notebook and kernel-metadata.json'))
    run = commands.add_parser('run', help='build, push, wait for the kernel, pull its output')
    kernel_options(run)
    run.add_argument('--install', action='store_true', help='gen: install the weights when the kernel finishes')
    run.add_argument('--interval', type=int, default=180)
    for name in ('push', 'status', 'wait', 'pull'):
        command = commands.add_parser(name)
        command.add_argument('slug')
        if name == 'wait':
            command.add_argument('--interval', type=int, default=180)
    command = commands.add_parser('install', help='copy pulled weights to models/HR-VITON/checkpoints')
    command.add_argument('--gen', required=True)
    command.add_argument('--tocg', default=DEFAULT_TOCG)
    command.add_argument('--checkpoints', type=Path, default=CHECKPOINTS)
    return top


def main(argv=None):
    args = parser().parse_args(argv)
    who, work = owner(args), args.work
    if args.command in ('build', 'run'):
        slug = args.slug or ('hr-viton-eval' if args.kind == 'eval' else None)
        if not slug:
            raise PipelineError('--slug is required for tocg and gen kernels')
        history = [item for item in args.history.split(',') if item] if args.history else None
        target = build(args.kind, slug, who, work, tocg=args.tocg, resume_from=args.resume_from, gen=args.gen,
                       history=history, steps=args.steps, hours=args.hours)
        print('kernel written to', target)
        if args.command == 'run':
            push(slug, work)
            wait(slug, who, interval=args.interval)
            pull(slug, who, work)
            if args.install and args.kind == 'gen':
                install(slug, args.tocg, work)
    elif args.command == 'push':
        push(args.slug, work)
    elif args.command == 'status':
        print(status(args.slug, who))
    elif args.command == 'wait':
        wait(args.slug, who, interval=args.interval)
    elif args.command == 'pull':
        pull(args.slug, who, work)
    elif args.command == 'install':
        install(args.gen, args.tocg, work, args.checkpoints)


if __name__ == '__main__':
    try:
        main()
    except PipelineError as error:
        sys.exit(f'error: {error}')

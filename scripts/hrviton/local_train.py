"""Train HR-VITON on a local GPU instead of Kaggle: the condition generator (tocg) or the image generator (gen).

    python scripts/hrviton/local_train.py tocg --slug hr-viton-tocg-local-1 --resume-from hr-viton-train-2 \
        --python F:/hrviton-amd/venv/Scripts/python.exe --data F:/hrviton-amd/data --runs F:/hrviton-amd/runs --hours 8
    python scripts/hrviton/local_train.py gen --slug hr-viton-gen-local-1 --tocg-from hr-viton-tocg-local-1 \
        --resume-from hr-viton-gen-3 --python F:/hrviton-amd/venv/Scripts/python.exe \
        --data F:/hrviton-amd/data --runs F:/hrviton-amd/runs --hours 4

The upstream repository (sangyun884/HR-VITON) is copied into <runs>/<slug>/HR-VITON and patched with the
same cells the Kaggle notebooks use, plus a time limit and an optional discriminator resume. Training
runs with the given Python, which needs a CUDA or ROCm build of PyTorch: ROCm builds keep the
`torch.cuda` API, so upstream `.cuda()` calls work on AMD GPUs unchanged.

Heavy files stay under --runs. Only the final weights and the log are copied to
.runtime/hrviton-pipeline/outputs/<slug>/: tocg_final.pth, D_final.pth and train.log for tocg,
gen_model_final.pth, dis_model_final.pth and train_gen.log for gen. `pipeline.py install --gen <slug>
--tocg <slug>` finds them there. Run gen with the training Python itself: the generator patch copies the
LPIPS weights from that Python's `lpips` package.
"""
import argparse
import datetime
import glob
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
import pipeline  # noqa: E402

UPSTREAM = 'https://github.com/sangyun884/HR-VITON.git'
FINE_H, FINE_W = 512, 384    # generator resolution, as on Kaggle
DATA_DIRS = ('image', 'cloth', 'cloth-mask', 'image-parse-v3', 'image-parse-agnostic-v3.2',
             'openpose_img', 'openpose_json', 'image-densepose')
STEP_PATTERN = re.compile(r'step:\s+([0-9]+),')

# Stop on a time limit (main() then still saves tocg_final.pth / D_final.pth) and resume the discriminator.
LOCAL_CONDITION = r'''
patch("train_condition.py", [
    ("from tqdm import tqdm",
     "from tqdm import tqdm\n_T0 = time.time()\n_MAX_SEC = float(os.environ.get('MAX_TRAIN_SECONDS', 'inf'))"),
    ("        iter_start_time = time.time()\n        inputs = train_loader.next_batch()",
     "        iter_start_time = time.time()\n"
     "        if iter_start_time - _T0 > _MAX_SEC:\n"
     "            print(f'Het thoi gian train ({_MAX_SEC/3600:.2f}h), dung o step {step}', flush=True)\n"
     "            break\n"
     "        inputs = train_loader.next_batch()"),
    ("        load_checkpoint(tocg, opt.tocg_checkpoint, opt)",
     "        load_checkpoint(tocg, opt.tocg_checkpoint, opt)\n"
     "    if os.environ.get('D_CHECKPOINT') and os.path.exists(os.environ['D_CHECKPOINT']):\n"
     "        load_checkpoint(D, os.environ['D_CHECKPOINT'], opt)"),
])
'''.strip()


class LocalTrainError(RuntimeError):
    pass


# eval_models imports IPython only for a debugging helper it never calls; Kaggle has IPython, a plain venv may not.
LOCAL_GENERATOR = r'''
for f in ["eval_models/base_model.py", "eval_models/dist_model.py", "eval_models/networks_basic.py",
          "eval_models/pretrained_networks.py"]:
    patch(f, [("from IPython import embed\n", "")])

# EMA of the generator weights (GEN_EMA_DECAY, e.g. 0.999; 0 = off): saved next to each checkpoint as
# gen_ema_step_*.pth and gen_ema_model_final.pth. Buffers (spectral-norm u/v) follow the live generator.
patch("train_generator.py", [
    ("    upsample = torch.nn.Upsample(scale_factor=4, mode='bilinear')\n",
     "    _ema_decay = float(os.environ.get('GEN_EMA_DECAY', '0'))\n"
     "    generator_ema = __import__('copy').deepcopy(generator).cuda().eval().requires_grad_(False) if _ema_decay > 0 else None\n"
     "    opt._gen_ema = generator_ema\n"
     "    upsample = torch.nn.Upsample(scale_factor=4, mode='bilinear')\n"),
    ("        optimizer_gen.step()\n",
     "        optimizer_gen.step()\n"
     "        if generator_ema is not None:\n"
     "            with torch.no_grad():\n"
     "                for _e, _p in zip(generator_ema.parameters(), generator.parameters()):\n"
     "                    _e.lerp_(_p, 1 - _ema_decay)\n"
     "                for _e, _b in zip(generator_ema.buffers(), generator.buffers()):\n"
     "                    _e.copy_(_b)\n"),
    ("            save_checkpoint(discriminator, os.path.join(opt.checkpoint_dir, opt.name, 'dis_step_%06d.pth' % (step + 1)),opt)\n",
     "            save_checkpoint(discriminator, os.path.join(opt.checkpoint_dir, opt.name, 'dis_step_%06d.pth' % (step + 1)),opt)\n"
     "            if generator_ema is not None:\n"
     "                save_checkpoint(generator_ema, os.path.join(opt.checkpoint_dir, opt.name, 'gen_ema_step_%06d.pth' % (step + 1)),opt)\n"),
    ("    save_checkpoint(discriminator, os.path.join(opt.checkpoint_dir, opt.name, 'dis_model_final.pth'),opt)\n",
     "    save_checkpoint(discriminator, os.path.join(opt.checkpoint_dir, opt.name, 'dis_model_final.pth'),opt)\n"
     "    if getattr(opt, '_gen_ema', None) is not None:\n"
     "        save_checkpoint(opt._gen_ema, os.path.join(opt.checkpoint_dir, opt.name, 'gen_ema_model_final.pth'),opt)\n"),
])
'''.strip()


def find_dataroot(base):
    hits = sorted(glob.glob(os.path.join(str(base), '**', 'train_pairs.txt'), recursive=True))
    if not hits:
        raise LocalTrainError(f'no train_pairs.txt under {base}; download and unzip VITON-HD there')
    root = Path(hits[0]).parent
    missing = [f'{split}/{d}' for split in ('train', 'test') for d in DATA_DIRS if not (root / split / d).is_dir()]
    if missing:
        raise LocalTrainError(f'{root} is missing {", ".join(missing)}')
    return root


def prepare_source(upstream, target, stage='tocg'):
    """Fresh copy of upstream with the Kaggle patches of the stage applied (and the local ones for tocg)."""
    if target.exists():
        shutil.rmtree(target)
    if upstream:
        shutil.copytree(upstream, target, ignore=shutil.ignore_patterns('.git'))
    else:
        subprocess.run(['git', 'clone', '-q', UPSTREAM, str(target)], check=True)
    scope = {'REPO_DIR': str(target)}
    if stage == 'tocg':
        cells = [kaggle_patches.HELPER, kaggle_patches.CONDITION, kaggle_patches.LOAD_LOG, LOCAL_CONDITION]
    else:
        cells = [kaggle_patches.HELPER, kaggle_patches.GENERATOR, kaggle_patches.LOAD_LOG, LOCAL_GENERATOR]
    exec('\n'.join(cells), scope)
    return target


def last_step(log_text):
    """Last step the run reached: the time-limit message, else the last progress line."""
    stops = re.findall(kaggle_patches.STOP_STEP_PATTERN, log_text)
    if stops:
        return int(stops[-1])
    steps = STEP_PATTERN.findall(log_text)
    return int(steps[-1]) if steps else None


def resume_point(slug, work=pipeline.WORK):
    """tocg_final.pth (and D_final.pth if present) of an earlier run, and the step it stopped at."""
    folder = pipeline.output_dir(slug, work)
    tocg = pipeline.find_one(folder, 'tocg_final.pth')
    dis = next(iter(sorted(folder.rglob('D_final.pth'))), None)
    info = pipeline.record(slug, work)
    step = info.get('stop_step')
    if step is None:
        for log in folder.rglob('train.log'):
            step = last_step(log.read_text(errors='ignore')) or step
    if not step:
        raise LocalTrainError(f'cannot tell which step {slug} stopped at; pass --load-step')
    return tocg, dis, int(step)


def gen_resume_point(slug, work=pipeline.WORK):
    """gen_model_final.pth and dis_model_final.pth of an earlier generator run, and the step it stopped at."""
    folder = pipeline.output_dir(slug, work)
    gen = pipeline.find_one(folder, 'gen_model_final.pth')
    dis = gen.with_name('dis_model_final.pth')
    if not dis.exists():
        raise LocalTrainError(f'{dis} is missing; the discriminator is needed to continue training')
    step = pipeline.record(slug, work).get('stop_step') or pipeline.stop_step(folder)
    if not step:
        raise LocalTrainError(f'cannot tell which step {slug} stopped at; pass --load-step')
    return gen, dis, int(step)


def gen_command(python, dataroot, run_dir, name, batch, workers, tocg, load_step, save_every, lpips_every,
                gen=None, dis=None, decay=None, lr_scale=1.0):
    """Same flags as the Kaggle generator notebook (keep/decay 100000, so the learning rate stays constant).

    With decay, the learning rate instead falls linearly from load_step to 0 over that many steps
    (upstream lowers it every 1000 steps), and training ends there. lr_scale multiplies the upstream
    learning rates (G 1e-4, D 4e-4), e.g. to continue a decay that stopped part way.
    """
    keep, decay_steps = (load_step, decay) if decay else (100000, 100000)
    args = [str(python), '-u', 'train_generator.py', '--cuda', 'True', '--gpu_ids', '0',
            '--name', name, '-b', str(batch), '-j', str(workers), '--shuffle', '--occlusion',
            '--fine_height', str(FINE_H), '--fine_width', str(FINE_W), '--tocg_checkpoint', str(tocg),
            '--dataroot', str(dataroot), '--test_dataroot', str(dataroot),
            '--keep_step', str(keep), '--decay_step', str(decay_steps),
            '--save_count', str(save_every), '--lpips_count', str(lpips_every),
            '--tensorboard_count', '500', '--display_count', '100',
            '--checkpoint_dir', str(run_dir / 'checkpoints'), '--tensorboard_dir', str(run_dir / 'tensorboard')]
    if lr_scale != 1.0:
        args += ['--G_lr', f'{1e-4 * lr_scale:.6g}', '--D_lr', f'{4e-4 * lr_scale:.6g}']
    if gen:
        args += ['--gen_checkpoint', str(gen), '--dis_checkpoint', str(dis), '--load_step', str(load_step)]
    return args


def command(python, source, dataroot, run_dir, name, batch, workers, load_step, keep_step, save_every,
            val_every=5000, tocg=None):
    args = [str(python), '-u', 'train_condition.py', '--cuda', 'True', '--gpu_ids', '0',
            '--name', name, '-b', str(batch), '-j', str(workers), '--shuffle',
            '--dataroot', str(dataroot), '--test_dataroot', str(dataroot),
            '--load_step', str(load_step), '--keep_step', str(keep_step),
            '--save_count', str(save_every), '--val_count', str(val_every),
            '--tensorboard_count', '250', '--display_count', '100',
            '--checkpoint_dir', str(run_dir / 'checkpoints'), '--tensorboard_dir', str(run_dir / 'tensorboard'),
            '--Ddownx2', '--Ddropout', '--lasttvonly', '--interflowloss', '--occlusion']
    if tocg:
        args += ['--tocg_checkpoint', str(tocg)]
    return args


def run(argv, source, env, log_path):
    """Run one upstream training script, tee its output to log_path (tqdm bars only to the log)."""
    print(' '.join(argv), flush=True)
    with open(log_path, 'w', encoding='utf-8', errors='replace') as log:
        process = subprocess.Popen(argv, cwd=source, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                   text=True, encoding='utf-8', errors='replace')
        for line in process.stdout:
            log.write(line)
            log.flush()
            if not line.lstrip().startswith(('0%', '1', '2', '3', '4', '5', '6', '7', '8', '9')) or 'step:' in line:
                print(line, end='', flush=True)
        code = process.wait()
    if code:
        raise LocalTrainError(f'{argv[2]} exited {code}; see {log_path}')
    return log_path.read_text(encoding='utf-8', errors='replace')


def write_record(slug, record, work):
    kernel = pipeline.kernel_dir(slug, work)
    kernel.mkdir(parents=True, exist_ok=True)
    (kernel / 'pipeline.json').write_text(json.dumps(record, indent=2), encoding='utf-8')


def train_env(hours, **extra):
    env = dict(os.environ, PYTHONUTF8='1', PYTHONIOENCODING='utf-8', **extra)
    if hours:
        env['MAX_TRAIN_SECONDS'] = str(int(hours * 3600))
    return env


def train_tocg(args, work=pipeline.WORK):
    runs = Path(args.runs)
    run_dir = runs / args.slug
    dataroot = find_dataroot(args.data)
    tocg = dis = None
    load_step = args.load_step or 0
    if args.resume_from:
        tocg, dis, found = resume_point(args.resume_from, work)
        load_step = args.load_step or found
    keep_step = load_step + args.steps
    source = prepare_source(args.upstream, run_dir / 'HR-VITON')
    argv = command(args.python, source, dataroot, run_dir, 'kaggle_tocg', args.batch, args.workers,
                   load_step, keep_step, args.save_every, args.val_every, tocg)
    env = train_env(args.hours, **({'D_CHECKPOINT': str(dis)} if dis else {}))
    record = {'kind': 'tocg', 'slug': args.slug, 'local': True, 'resume_from': args.resume_from,
              'load_step': load_step, 'keep_step': keep_step, 'batch': args.batch, 'run_dir': str(run_dir),
              'dataroot': str(dataroot), 'started_at': datetime.datetime.now().isoformat(timespec='seconds')}
    write_record(args.slug, record, work)
    print('dataroot', dataroot, '| resume', tocg, dis, '| steps', load_step, '->', keep_step, flush=True)
    log_path = run_dir / 'train.log'
    started = time.time()
    text = run(argv, source, env, log_path)
    final = run_dir / 'checkpoints' / 'kaggle_tocg'
    out = pipeline.output_dir(args.slug, work) / 'checkpoints' / 'kaggle_tocg'
    out.mkdir(parents=True, exist_ok=True)
    for name in ('tocg_final.pth', 'D_final.pth'):
        shutil.copy2(final / name, out / name)
    shutil.copy2(log_path, out.parents[1] / 'train.log')
    record.update(stop_step=last_step(text) or keep_step, hours=round((time.time() - started) / 3600, 2),
                  finished_at=datetime.datetime.now().isoformat(timespec='seconds'))
    write_record(args.slug, record, work)
    print(f'finished at step {record["stop_step"]}; weights copied to {out}')
    return record


def train_gen(args, work=pipeline.WORK):
    run_dir = Path(args.runs) / args.slug
    dataroot = find_dataroot(args.data)
    tocg = pipeline.find_one(pipeline.output_dir(args.tocg_from, work), 'tocg_final.pth')
    gen = dis = None
    load_step = args.load_step or 0
    if args.resume_from:
        gen, dis, found = gen_resume_point(args.resume_from, work)
        load_step = args.load_step or found
    source = prepare_source(args.upstream, run_dir / 'HR-VITON', stage='gen')
    argv = gen_command(args.python, dataroot, run_dir, 'kaggle_gen', args.batch, args.workers, tocg,
                       load_step, args.save_every, args.lpips_every, gen, dis, args.decay, args.lr_scale)
    record = {'kind': 'gen', 'slug': args.slug, 'local': True, 'tocg': args.tocg_from,
              'resume_from': args.resume_from, 'load_step': load_step, 'batch': args.batch,
              'lr_decay_steps': args.decay, 'lr_scale': args.lr_scale, 'ema': args.ema, 'run_dir': str(run_dir), 'dataroot': str(dataroot),
              'started_at': datetime.datetime.now().isoformat(timespec='seconds')}
    write_record(args.slug, record, work)
    print('dataroot', dataroot, '| tocg', tocg, '| resume', gen, dis, '| from step', load_step, flush=True)
    log_path = run_dir / 'train_gen.log'
    started = time.time()
    text = run(argv, source, train_env(args.hours, GEN_EMA_DECAY=str(args.ema)), log_path)
    out = pipeline.output_dir(args.slug, work) / 'checkpoints' / 'kaggle_gen'
    out.mkdir(parents=True, exist_ok=True)
    for name in ('gen_model_final.pth', 'dis_model_final.pth', 'gen_ema_model_final.pth'):
        if (run_dir / 'checkpoints' / 'kaggle_gen' / name).exists():
            shutil.copy2(run_dir / 'checkpoints' / 'kaggle_gen' / name, out / name)
    shutil.copy2(log_path, out.parents[1] / 'train_gen.log')
    record.update(stop_step=last_step(text), hours=round((time.time() - started) / 3600, 2),
                  finished_at=datetime.datetime.now().isoformat(timespec='seconds'))
    write_record(args.slug, record, work)
    print(f'finished at step {record["stop_step"]}; weights copied to {out}')
    return record


def parser():
    top = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = top.add_subparsers(dest='kind', required=True)
    tocg = commands.add_parser('tocg', help='train the condition generator')
    tocg.add_argument('--slug', required=True, help='run name, used like a kernel slug by pipeline.py install')
    tocg.add_argument('--resume-from', help='earlier tocg run or kernel (pulled output) to continue from')
    tocg.add_argument('--load-step', type=int, help='step the resumed checkpoint stopped at (default: from its log)')
    tocg.add_argument('--steps', type=int, default=100000, help='steps to add (the time limit usually stops first)')
    tocg.add_argument('--hours', type=float, default=8.0, help='time limit; 0 for none')
    tocg.add_argument('--batch', type=int, default=8)
    tocg.add_argument('--workers', type=int, default=4)
    tocg.add_argument('--save-every', type=int, default=2000)
    tocg.add_argument('--val-every', type=int, default=5000, help='IoU on 2,000 test pairs every N steps')
    tocg.add_argument('--python', default=sys.executable, help='Python with a CUDA or ROCm build of PyTorch')
    tocg.add_argument('--data', required=True, help='folder holding the unzipped VITON-HD dataset')
    tocg.add_argument('--runs', required=True, help='folder for the upstream copy, checkpoints and TensorBoard')
    tocg.add_argument('--upstream', help='local clone of sangyun884/HR-VITON (default: git clone)')
    gen = commands.add_parser('gen', help='train the image generator on a condition generator')
    gen.add_argument('--slug', required=True, help='run name, used like a kernel slug by pipeline.py install')
    gen.add_argument('--tocg-from', required=True, help='tocg run or kernel whose tocg_final.pth conditions the generator')
    gen.add_argument('--resume-from', help='earlier generator run or kernel to continue from')
    gen.add_argument('--load-step', type=int, help='step the resumed generator stopped at (default: from its record or log)')
    gen.add_argument('--hours', type=float, default=4.0, help='time limit; 0 for none')
    gen.add_argument('--decay', type=int, help='lower the learning rate linearly to 0 over this many steps')
    gen.add_argument('--ema', type=float, default=0, help='keep an EMA of the generator weights with this decay, e.g. 0.999')
    gen.add_argument('--lr-scale', type=float, default=1.0, help='multiply the starting learning rates (default 1)')
    gen.add_argument('--batch', type=int, default=4)
    gen.add_argument('--workers', type=int, default=4)
    gen.add_argument('--save-every', type=int, default=2000)
    gen.add_argument('--lpips-every', type=int, default=2500, help='LPIPS on test pairs every N steps')
    gen.add_argument('--python', default=sys.executable, help='Python with a CUDA or ROCm build of PyTorch')
    gen.add_argument('--data', required=True, help='folder holding the unzipped VITON-HD dataset')
    gen.add_argument('--runs', required=True, help='folder for the upstream copy, checkpoints and TensorBoard')
    gen.add_argument('--upstream', help='local clone of sangyun884/HR-VITON (default: git clone)')
    return top


def main(argv=None):
    args = parser().parse_args(argv)
    if args.kind == 'tocg':
        train_tocg(args)
    else:
        train_gen(args)


if __name__ == '__main__':
    try:
        main()
    except (LocalTrainError, pipeline.PipelineError) as error:
        sys.exit(f'error: {error}')

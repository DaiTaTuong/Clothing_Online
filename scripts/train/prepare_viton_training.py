"""Download pinned VITON-HD weights/data and extract a small, annotated training subset."""
import argparse
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import random
import shutil
import tarfile
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[2]
WEIGHT_REPO = 'known57/viton-hd'
WEIGHT_REVISION = '167577dada05f8d78905ed7c442d44a7b7bf95f7'
DATA_REPO = 'zhengchong/VITON-HD'
DATA_REVISION = 'a17ac6e997defeb6b7b4c6e76fc3a08f98cc8383'
WEIGHTS = {
    'seg_final.pth': (138130794, 'cbd2b86c84540722bb55046284e5217e2d0323346bb2944358937fa371bd2519'),
    'gmm_final.pth': (76218413, '6c611279bc1c6a85f2e9b0cd4caa203472f86b20bd406946426b675ed1c767c1'),
    'alias_final.pth': (402472247, 'c76a83d3d720558e3daf85b946c9215c6ac4f0609895a9079eb4fe4089546734'),
}
DATA_NAME = 'zalando-hd-resized.tar.gz'
DATA_SIZE = 5296079702
DATA_SHA256 = '92033884ec48eaf743f638bdb420ca1c65e0ee8333f34bc3975f6b1b8a3588e6'


def sha256(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(4 * 1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def download(url, destination, expected_size, expected_hash):
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists():
        if destination.stat().st_size == expected_size and sha256(destination).startswith(expected_hash):
            print(f'Already verified: {destination.name}', flush=True)
            return
        raise RuntimeError(f'Existing asset has an unexpected hash: {destination}')
    partial = destination.with_suffix(destination.suffix + '.part')
    for attempt in range(1, 5):
        offset = partial.stat().st_size if partial.exists() else 0
        if offset == expected_size:
            break
        request = urllib.request.Request(url, headers={'Range': f'bytes={offset}-'} if offset else {})
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                append = offset > 0 and response.status == 206
                if not append:
                    offset = 0
                started, last = time.monotonic(), time.monotonic()
                initial = offset
                with partial.open('ab' if append else 'wb') as output:
                    while True:
                        chunk = response.read(1024 * 1024)
                        if not chunk:
                            break
                        output.write(chunk)
                        offset += len(chunk)
                        current = time.monotonic()
                        if current - last > 15:
                            rate = (offset - initial) / max(.01, current - started) / 1e6
                            print(f'{destination.name}: {offset/1e6:.0f}/{expected_size/1e6:.0f} MB, {rate:.1f} MB/s', flush=True)
                            last = current
            if offset == expected_size:
                break
        except (OSError, TimeoutError) as error:
            print(f'Download retry {attempt}: {destination.name}: {error}', flush=True)
            if attempt == 4:
                raise
    if not partial.is_file() or partial.stat().st_size != expected_size or not sha256(partial).startswith(expected_hash):
        raise RuntimeError(f'Asset size/SHA-256 verification failed: {destination.name}')
    os.replace(partial, destination)
    print(f'Verified SHA-256: {destination.name}', flush=True)


def extract_subset(archive, output, train_count, validation_count, test_count, seed):
    categories = {'image': 'image', 'cloth': 'cloth', 'cloth-mask': 'cloth-mask',
                  'image-parse': 'image-parse', 'image-parse-v3': 'image-parse',
                  'openpose-img': 'openpose-img', 'openpose-json': 'openpose-json'}
    pools = {'train': {}, 'test': {}}
    capacity = {'train': train_count + validation_count + 32, 'test': test_count + 16}
    source_images = {'train': set(), 'test': set()}
    printed = time.monotonic()
    output.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive, 'r|gz') as source:
        for member in source:
            if not member.isfile():
                continue
            parts = PurePosixPath(member.name).parts
            if '..' in parts:
                raise RuntimeError('Unsafe dataset archive member')
            if len(parts) < 4 or parts[-3] not in pools or parts[-2] not in categories:
                continue
            split, kind, filename = parts[-3:]
            sample_id = filename.removesuffix('_keypoints.json').removesuffix('_rendered.png')
            if sample_id == filename:
                sample_id = Path(filename).stem
            if kind == 'image':
                source_images[split].add(sample_id)
            pool = pools[split]
            if sample_id not in pool:
                if len(pool) >= capacity[split]:
                    continue
                pool[sample_id] = {'id': sample_id, 'source_split': split, 'files': {}, 'members': {}}
            canonical = categories[kind]
            entry = pool[sample_id]
            if canonical in entry['files'] and kind != 'image-parse-v3':
                continue
            target = output / split / canonical / filename
            target.parent.mkdir(parents=True, exist_ok=True)
            stream = source.extractfile(member)
            with target.open('wb') as file:
                shutil.copyfileobj(stream, file)
            entry['files'][canonical] = str(target.relative_to(output)).replace('\\', '/')
            entry['members'][canonical] = member.name
            if time.monotonic() - printed > 15:
                print(f'Extracting annotations: train pool={len(pools["train"])}, test pool={len(pools["test"])}', flush=True)
                printed = time.monotonic()
    if source_images['train'] & source_images['test']:
        raise RuntimeError('Official source train/test IDs overlap')
    annotation_path = output / 'annotations-source.json'
    annotation_source = json.loads(annotation_path.read_text()) if annotation_path.is_file() else None
    if annotation_source:
        verified = {item['path']: item for item in annotation_source['files']}
        for split, pool in pools.items():
            for entry in pool.values():
                for folder, suffix in [('openpose-json', '_keypoints.json'), ('openpose-img', '_rendered.png')]:
                    relative = f'{split}/{folder}/{entry["id"]}{suffix}'
                    if relative in verified and (output / relative).is_file() and sha256(output / relative) == verified[relative]['sha256']:
                        entry['files'][folder] = relative
                        entry['members'][folder] = verified[relative]['member']
    required = set(categories.values())
    complete = {split: [entry for entry in pool.values() if required <= entry['files'].keys()] for split, pool in pools.items()}
    if len(complete['train']) < train_count + validation_count or len(complete['test']) < test_count:
        missing = {split: {key: sorted(required - item['files'].keys()) for key, item in pool.items() if required - item['files'].keys()} for split, pool in pools.items()}
        (output / 'incomplete.json').write_text(json.dumps(missing, indent=2), encoding='utf-8')
        raise RuntimeError(f'Not enough fully annotated samples: { {k:len(v) for k,v in complete.items()} }. See incomplete.json.')
    rng = random.Random(seed)
    rng.shuffle(complete['train'])
    rng.shuffle(complete['test'])
    splits = {'train': complete['train'][:train_count],
              'validation': complete['train'][train_count:train_count + validation_count],
              'test': complete['test'][:test_count]}
    for entries in splits.values():
        for entry in entries:
            entry['sha256'] = {kind: sha256(output / filename) for kind, filename in entry['files'].items()}
    manifest = {'dataset': 'VITON-HD', 'source': DATA_REPO, 'revision': DATA_REVISION,
                'archive_sha256': DATA_SHA256, 'source_split_image_counts': {key: len(value) for key, value in source_images.items()},
                'seed': seed, 'selection': 'First annotated archive members, reserved independently by original split; shuffled before validation split.',
                'annotation_source': annotation_source, 'splits': splits}
    (output / 'manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    print(f'Dataset manifest: {output / "manifest.json"}; sizes={ {k:len(v) for k,v in splits.items()} }', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--train-samples', type=int, default=128)
    parser.add_argument('--validation-samples', type=int, default=16)
    parser.add_argument('--test-samples', type=int, default=16)
    parser.add_argument('--seed', type=int, default=42)
    parser.add_argument('--output', type=Path, default=ROOT / '.runtime/viton-training-data')
    parser.add_argument('--skip-extract', action='store_true')
    parser.add_argument('--perceptual-only', action='store_true')
    args = parser.parse_args()
    assets = ROOT / '.runtime/viton-training-assets'
    if shutil.disk_usage(ROOT).free < 12 * 1024**3:
        raise RuntimeError('At least 12 GiB free space is required for downloads, cache and checkpoints.')
    specs = [(f'https://huggingface.co/{WEIGHT_REPO}/resolve/{WEIGHT_REVISION}/checkpoints/{name}', ROOT / 'models/VITON-HD/checkpoints' / name, size, digest)
             for name, (size, digest) in WEIGHTS.items()]
    specs.append((f'https://huggingface.co/datasets/{DATA_REPO}/resolve/{DATA_REVISION}/{DATA_NAME}', assets / DATA_NAME, DATA_SIZE, DATA_SHA256))
    if args.perceptual_only:
        torch_cache = ROOT / '.runtime/torch/hub/checkpoints'
        specs = [('https://download.pytorch.org/models/vgg19-dcbb9e9d.pth', torch_cache / 'vgg19-dcbb9e9d.pth', 574673361, 'dcbb9e9d'),
                 ('https://download.pytorch.org/models/alexnet-owt-7be5be79.pth', torch_cache / 'alexnet-owt-7be5be79.pth', 244408911, '7be5be79')]
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        for _ in executor.map(lambda spec: download(*spec), specs):
            pass
    if args.perceptual_only:
        print('VGG19 perceptual loss and AlexNet LPIPS backbones are ready.', flush=True)
        return
    provenance = {'weights': {'repo': WEIGHT_REPO, 'revision': WEIGHT_REVISION, 'files': WEIGHTS},
                  'dataset': {'repo': DATA_REPO, 'revision': DATA_REVISION, 'file': DATA_NAME, 'sha256': DATA_SHA256}}
    (assets / 'sources.json').write_text(json.dumps(provenance, indent=2), encoding='utf-8')
    if not args.skip_extract:
        extract_subset(assets / DATA_NAME, args.output.resolve(), args.train_samples, args.validation_samples, args.test_samples, args.seed)


if __name__ == '__main__':
    main()

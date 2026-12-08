"""Annotated paired data and frozen conditioning cache for VITON-HD training."""
import hashlib
import json
from pathlib import Path
import sys
import time

import numpy as np
from PIL import Image
import torch
from torch.nn import functional as F

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'ai-service'))
from viton.config import Settings
from viton.engine import VitonEngine
from viton.errors import InputError
from viton.preprocessing import PreparedPerson, check_pose


def file_sha(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda: stream.read(4 * 1024**2), b''):
            digest.update(block)
    return digest.hexdigest()


def prepared_sample(root, entry, cloth_entry=None):
    def image(kind, mode=None, item=entry):
        with Image.open(root / item['files'][kind]) as value:
            return value.convert(mode) if mode else value.copy()
    person = image('image', 'RGB')
    parsing = image('image-parse')
    labels = np.asarray(parsing)
    # Palette PNGs store label indices, not the grayscale values of the palette colours.
    if labels.ndim != 2 or labels.max() > 19:
        raise InputError('Parsing annotation must be a one-channel/palette LIP20 label map.')
    parsing = Image.fromarray(labels.astype(np.uint8))
    pose = image('openpose-img', 'RGB')
    if person.size != (768, 1024) or pose.size != person.size or parsing.size != person.size:
        raise InputError('Prepared images must share the official 768x1024 coordinate system.')
    data = json.loads((root / entry['files']['openpose-json']).read_text())
    keypoints, framing = check_pose(data['people'], *person.size)
    garment_source = cloth_entry or entry
    garment = image('cloth', 'RGBA', garment_source)
    mask = image('cloth-mask', 'L', garment_source)
    return PreparedPerson(person, parsing, pose, keypoints, framing), garment, mask


def create_cache(data_root, cache_root, settings):
    data_root, cache_root = Path(data_root), Path(cache_root)
    manifest_path = data_root / 'manifest.json'
    manifest = json.loads(manifest_path.read_text())
    if manifest['dataset'] != 'VITON-HD':
        raise RuntimeError('Expected VITON-HD paired annotations')
    fingerprint_data = {'data': file_sha(manifest_path), 'precision': settings.precision,
                        'pipeline': file_sha(ROOT / 'ai-service/viton/conditioning.py'),
                        'networks': file_sha(settings.source / 'networks.py'),
                        'weights': {name: file_sha(path) for name, path in [('seg', settings.seg), ('gmm', settings.gmm), ('alias', settings.alias)]}}
    fingerprint = hashlib.sha256(json.dumps(fingerprint_data, sort_keys=True).encode()).hexdigest()
    index_path = cache_root / 'index.json'
    if index_path.is_file():
        previous = json.loads(index_path.read_text())
        if previous['fingerprint'] != fingerprint:
            raise RuntimeError('Existing cache belongs to different source data/weights. Choose another cache directory.')
        if all((cache_root / entry['cache']).is_file() for values in previous['splits'].values() for entry in values):
            print('Reusing verified conditioning cache.', flush=True)
            return previous
    cache_root.mkdir(parents=True, exist_ok=True)
    engine = VitonEngine(settings)
    result = {'fingerprint': fingerprint, 'provenance': fingerprint_data, 'data_root': str(data_root.resolve()), 'splits': {}, 'rejected': []}
    started = time.monotonic()
    for split, entries in manifest['splits'].items():
        if split == 'test' and any(entry['source_split'] != 'test' for entry in entries):
            raise RuntimeError('Held-out test entries must come from the original test split')
        if split != 'test' and any(entry['source_split'] != 'train' for entry in entries):
            raise RuntimeError('Training/validation entries must come from the original train split')
        result['splits'][split] = []
        for number, entry in enumerate(entries, 1):
            try:
                prepared, garment, mask = prepared_sample(data_root, entry)
                conditioning = engine.conditioning(prepared, garment, mask)
                target = torch.from_numpy(np.asarray(prepared.person).transpose(2, 0, 1).copy())
                cache_name = f'{split}/{entry["id"]}.pt'
                path = cache_root / cache_name
                path.parent.mkdir(parents=True, exist_ok=True)
                torch.save({'input': conditioning['input'][0].half(),
                            'parse_labels': conditioning['parse'][0].argmax(0).byte(),
                            'warped_mask': conditioning['warped_mask'][0].half(), 'target': target,
                            'id': entry['id'], 'framing': prepared.framing}, path)
                item = {**entry, 'cache': cache_name, 'framing': prepared.framing,
                        'person_pixel_sha256': hashlib.sha256(np.asarray(prepared.person).tobytes()).hexdigest(),
                        'garment_pixel_sha256': hashlib.sha256(np.asarray(garment).tobytes()).hexdigest()}
                result['splits'][split].append(item)
            except InputError as error:
                result['rejected'].append({'split': split, 'id': entry['id'], 'reason': str(error)})
            print(f'Conditioning {split} {number}/{len(entries)}; accepted={len(result["splits"][split])}; elapsed={time.monotonic()-started:.0f}s', flush=True)
    # Remove exact image/garment duplicates across splits; never move test examples into train.
    held_person, held_garment = set(), set()
    for split in ('test', 'validation', 'train'):
        accepted = []
        for entry in result['splits'][split]:
            if entry['person_pixel_sha256'] in held_person or entry['garment_pixel_sha256'] in held_garment:
                result['rejected'].append({'split': split, 'id': entry['id'], 'reason': 'Exact image/garment duplicate in a held-out split'})
                continue
            accepted.append(entry)
        result['splits'][split] = accepted
        held_person.update(entry['person_pixel_sha256'] for entry in accepted)
        held_garment.update(entry['garment_pixel_sha256'] for entry in accepted)
    if len(result['splits']['train']) < 16 or min(len(result['splits'][key]) for key in ('validation', 'test')) < 4:
        raise RuntimeError('Too few valid, disjoint samples after annotation checks')
    result['seconds'] = time.monotonic() - started
    index_path.write_text(json.dumps(result, indent=2), encoding='utf-8')
    print(f'Frozen conditioning cache ready: { {key:len(value) for key,value in result["splits"].items()} }', flush=True)
    return result


def batch_from_cache(cache_root, entry, device):
    data = torch.load(Path(cache_root) / entry['cache'], map_location='cpu', weights_only=True)
    required = {'input', 'parse_labels', 'warped_mask', 'target'}
    if not required <= data.keys() or data['input'].shape != (9, 1024, 768) or data['target'].shape != (3, 1024, 768):
        raise RuntimeError('Invalid conditioning cache shape')
    labels = data['parse_labels'].long().to(device)
    parsing = F.one_hot(labels, 7).permute(2, 0, 1).float()[None]
    warped_mask = data['warped_mask'].float().to(device)[None]
    misalignment = (parsing[:, 2:3] - warped_mask).clamp_min(0)
    divided = torch.cat((parsing, misalignment), 1)
    divided[:, 2:3] -= misalignment
    return (data['input'].float().to(device)[None], parsing, divided, misalignment,
            data['target'].float().to(device)[None] / 127.5 - 1)

"""Fetch only missing original BODY_25 annotations from a pinned remote ZIP."""
import argparse
import binascii
import concurrent.futures
import hashlib
import io
import json
from pathlib import Path
import struct
import time
import urllib.request
import zipfile
import zlib

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
REPO = 'skush1/viton-hd'
REVISION = '8db34210047a3ccd5b45a2d1365c91a60bd2c6b1'
FILENAME = 'zalando-hd-resized.zip'
REMOTE_SIZE = 4937841949
REMOTE_SHA256 = 'b65b48c0702c59d4380a93cdeb4dc5cd011f80fd918131a2b37cdcf4da0a07e6'
URL = f'https://huggingface.co/datasets/{REPO}/resolve/{REVISION}/{FILENAME}'


def read_range(url, start, count):
    for attempt in range(3):
        try:
            request = urllib.request.Request(url, headers={'Range': f'bytes={start}-{start + count - 1}'})
            with urllib.request.urlopen(request, timeout=45) as response:
                if response.status != 206 or not response.headers.get('Content-Range', '').startswith(f'bytes {start}-'):
                    raise RuntimeError('Remote ZIP server returned an incorrect byte range')
                return response.read(count), response.geturl()
        except OSError:
            if attempt == 2:
                raise


class RemoteZipFile(io.RawIOBase):
    def __init__(self):
        self.url, self.position = URL, 0
    def seekable(self):
        return True
    def tell(self):
        return self.position
    def seek(self, offset, whence=0):
        self.position = offset if whence == 0 else self.position + offset if whence == 1 else REMOTE_SIZE + offset
        return self.position
    def read(self, size=-1):
        if size < 0:
            size = REMOTE_SIZE - self.position
        if not size:
            return b''
        data, self.url = read_range(self.url, self.position, size)
        self.position += len(data)
        return data


def read_member(url, entry):
    if entry.file_size > 5 * 1024**2:
        raise RuntimeError('Unexpectedly large annotation/image member')
    # One range request includes the maximum ZIP extra-field length and compressed data.
    length = min(REMOTE_SIZE - entry.header_offset, 30 + len(entry.filename.encode('utf-8')) + 65535 + entry.compress_size)
    data, _ = read_range(url, entry.header_offset, length)
    header = struct.unpack('<4s5H3I2H', data[:30])
    if header[0] != b'PK\x03\x04':
        raise RuntimeError('Invalid ZIP local header')
    start = 30 + header[-2] + header[-1]
    compressed = data[start:start + entry.compress_size]
    if entry.compress_type == zipfile.ZIP_DEFLATED:
        raw = zlib.decompress(compressed, -15)
    elif entry.compress_type == zipfile.ZIP_STORED:
        raw = compressed
    else:
        raise RuntimeError('Unsupported ZIP compression')
    if len(raw) != entry.file_size or binascii.crc32(raw) & 0xffffffff != entry.CRC:
        raise RuntimeError('Remote annotation failed ZIP CRC/size validation')
    return raw


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data', type=Path, default=ROOT / '.runtime/viton-training-data')
    args = parser.parse_args()
    data_root = args.data.resolve()
    missing = json.loads((data_root / 'incomplete.json').read_text(encoding='utf-8'))
    remote = RemoteZipFile()
    with zipfile.ZipFile(remote) as archive:
        names = archive.namelist()
        index = {name: archive.getinfo(name) for name in names if '/openpose_' in name and not name.startswith('__MACOSX/') and not name.endswith('/')}
        images = {name: archive.getinfo(name) for name in names if '/image/' in name and not name.startswith('__MACOSX/') and not name.endswith('/')}
    print(f'Remote original annotation index: {len(index)} files', flush=True)
    comparisons = []
    # Verify decoded photograph identity before mixing annotations across mirrors.
    for split, entries in missing.items():
        for sample_id in list(entries)[:3]:
            name = f'zalando-hd-resized/{split}/image/{sample_id}.jpg'
            if name not in images:
                raise RuntimeError(f'Cannot verify original image identity: {name}')
            raw = read_member(remote.url, images[name])
            a = np.asarray(Image.open(io.BytesIO(raw)).convert('RGB'), dtype=np.int16)
            b = np.asarray(Image.open(data_root / split / 'image' / f'{sample_id}.jpg').convert('RGB'), dtype=np.int16)
            if a.shape != b.shape or np.abs(a - b).mean() > .5:
                raise RuntimeError(f'Original image identity mismatch: {split}/{sample_id}')
            comparisons.append({'split': split, 'id': sample_id, 'pixel_mae': float(np.abs(a - b).mean())})
    tasks = []
    for split, entries in missing.items():
        for sample_id in entries:
            for folder, suffix in [('openpose-json', '_keypoints.json'), ('openpose-img', '_rendered.png')]:
                name = f'zalando-hd-resized/{split}/{folder.replace("-", "_")}/{sample_id}{suffix}'
                if name not in index:
                    raise RuntimeError(f'Original annotation missing: {name}')
                tasks.append((split, folder, sample_id + suffix, index[name]))
    def fetch(task):
        split, folder, name, entry = task
        destination = data_root / split / folder / name
        raw = read_member(remote.url, entry)
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(raw)
        return {'path': str(destination.relative_to(data_root)).replace('\\', '/'),
                'member': entry.filename, 'sha256': hashlib.sha256(raw).hexdigest(), 'crc32': entry.CRC}
    records = []
    started = time.monotonic()
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
        for record in executor.map(fetch, tasks):
            records.append(record)
            if len(records) % 40 == 0:
                print(f'Original pose annotations: {len(records)}/{len(tasks)}, elapsed={time.monotonic()-started:.0f}s', flush=True)
    manifest = {'repo': REPO, 'revision': REVISION, 'zip': FILENAME, 'declared_archive_sha256': REMOTE_SHA256,
                'verification': 'HTTP Range; each extracted member checked against ZIP CRC and recorded SHA-256; full ZIP not downloaded.',
                'image_identity_checks': comparisons, 'files': records}
    (data_root / 'annotations-source.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    print('Original BODY_25 annotations downloaded and verified.', flush=True)


if __name__ == '__main__':
    main()

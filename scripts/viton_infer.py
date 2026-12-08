"""Offline inference from an official, preprocessed VITON-HD sample. Never trains."""
import argparse
import json
import sys
from pathlib import Path

from PIL import Image
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'ai-service'))
from app import runtime
from viton.engine import VitonEngine
from viton.preprocessing import PreparedPerson, check_pose

parser = argparse.ArgumentParser(description=__doc__)
for name in ('person', 'cloth', 'cloth-mask', 'parsing', 'pose', 'keypoints', 'output'):
    parser.add_argument('--' + name, type=Path, required=True)
args = parser.parse_args()
person = Image.open(args.person).convert('RGB')
if person.size != (768, 1024):
    parser.error('Official prepared inputs must be 768x1024; do not resize coordinates independently.')
points, framing = check_pose(json.loads(args.keypoints.read_text())['people'], 768, 1024)
labels = np.asarray(Image.open(args.parsing))
pose = Image.open(args.pose).convert('RGB')
if labels.ndim != 2 or labels.shape != (1024, 768) or labels.max() > 19:
    parser.error('Parsing must contain LIP20 label indices (palette PNGs are supported).')
parsing = Image.fromarray(labels.astype(np.uint8))
if parsing.size != person.size or pose.size != person.size:
    parser.error('Parsing must contain LIP20 labels; pose and parsing must match the person size.')
prepared = PreparedPerson(person, parsing, pose, points, framing)
result = VitonEngine(runtime.settings).render(prepared, Image.open(args.cloth), Image.open(args.cloth_mask))
args.output.parent.mkdir(parents=True, exist_ok=True)
result.save(args.output)
print(args.output)

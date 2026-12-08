"""Export reproducible AI evidence. Never substitutes synthetic training/quality scores."""
import argparse
import csv
import json
from pathlib import Path
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
import numpy as np
from PIL import Image, ImageOps, ImageDraw


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--loss-log', type=Path, default=Path('ai-service/weights/loss_log.json'))
    parser.add_argument('--pairs', type=Path, help='JSON list: id, before, prediction, optional target and caption; paths relative to manifest')
    parser.add_argument('--clip-model', type=Path, help='Local CLIP model directory (no downloads)')
    parser.add_argument('--output', type=Path, default=Path('docs/tuan-14/evidence/ai-vision'))
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    report = {'loss': {'status': 'unavailable', 'reason': 'No real training log supplied'}, 'ssim': {'status': 'unavailable', 'reason': 'No paired target images supplied'}, 'clip': {'status': 'unavailable', 'reason': 'No local CLIP model supplied'}, 'samples': []}
    if args.loss_log.is_file():
        entries = json.loads(args.loss_log.read_text(encoding='utf-8'))
        if not entries or any(not np.isfinite(e['loss']) for e in entries):
            raise ValueError('Training log must contain finite real loss values')
        fig, ax = plt.subplots(figsize=(8, 4))
        ax.plot([e['epoch'] for e in entries], [e['loss'] for e in entries], marker='.')
        ax.set(xlabel='Epoch', ylabel='Training MSE', title='FORME — recorded training loss')
        ax.grid(alpha=.25)
        fig.tight_layout()
        fig.savefig(args.output / 'training-loss.png', dpi=180)
        plt.close(fig)
        report['loss'] = {'status': 'available', 'source': str(args.loss_log), 'epochs': len(entries), 'last_loss': entries[-1]['loss'], 'plot': 'training-loss.png'}
    clip_model = clip_processor = None
    if args.clip_model:
        from transformers import CLIPModel, CLIPProcessor
        clip_model = CLIPModel.from_pretrained(args.clip_model, local_files_only=True)
        clip_processor = CLIPProcessor.from_pretrained(args.clip_model, local_files_only=True)
        clip_model.eval()
    pairs = json.loads(args.pairs.read_text(encoding='utf-8')) if args.pairs else []
    for index, pair in enumerate(pairs):
        base = args.pairs.parent
        before = Image.open(base / pair['before']).convert('RGB')
        prediction = Image.open(base / pair['prediction']).convert('RGB')
        row = {'id': pair.get('id', str(index)), 'ssim': None, 'clip_cosine': None, 'engine': pair.get('engine', 'unspecified')}
        if pair.get('target'):
            from skimage.metrics import structural_similarity
            target = Image.open(base / pair['target']).convert('RGB')
            if target.size != prediction.size:
                raise ValueError('SSIM requires aligned prediction/target with identical size; resize explicitly before evaluation')
            row['ssim'] = float(structural_similarity(np.asarray(target), np.asarray(prediction), channel_axis=2, data_range=255))
        if clip_model and pair.get('caption'):
            import torch
            inputs = clip_processor(text=[pair['caption']], images=prediction, return_tensors='pt', padding=True)
            with torch.inference_mode():
                out = clip_model(**inputs)
                row['clip_cosine'] = float((out.image_embeds * out.text_embeds).sum().item())
        comparison = Image.new('RGB', (768, 548), 'white')
        comparison.paste(ImageOps.contain(before, (384, 512)), (0, 36))
        comparison.paste(ImageOps.contain(prediction, (384, 512)), (384, 36))
        draw = ImageDraw.Draw(comparison)
        draw.text((12, 12), 'Before', fill='black')
        draw.text((396, 12), 'After (engine: ' + row['engine'] + ')', fill='black')
        filename = f'comparison-{index + 1:02d}.jpg'
        comparison.save(args.output / filename, quality=92)
        row['comparison'] = filename
        report['samples'].append(row)
    for metric, key in [('ssim', 'ssim'), ('clip', 'clip_cosine')]:
        values = [r[key] for r in report['samples'] if r[key] is not None]
        if values:
            report[metric] = {'status': 'available', 'count': len(values), 'mean': float(np.mean(values))}
    with (args.output / 'metrics.csv').open('w', newline='', encoding='utf-8') as stream:
        writer = csv.DictWriter(stream, fieldnames=['id', 'engine', 'ssim', 'clip_cosine', 'comparison'])
        writer.writeheader()
        writer.writerows(report['samples'])
    (args.output / 'evaluation.json').write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(json.dumps(report, indent=2, ensure_ascii=False))


if __name__ == '__main__':
    main()

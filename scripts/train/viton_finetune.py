"""Supervised fine-tuning of the final VITON-HD ALIAS blocks on paired images."""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import random
import sys
import time
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
os.environ.setdefault('TORCH_HOME', str(ROOT / '.runtime/torch'))
sys.path.insert(0, str(ROOT / 'ai-service'))

import numpy as np
from PIL import Image, ImageDraw
import torch
from torch import nn
from torch.nn import functional as F
from torchvision.models import vgg19, VGG19_Weights

from viton.config import Settings
from viton.engine import VitonEngine, load_source
from viton_training_data import batch_from_cache, create_cache, file_sha, prepared_sample


def write_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + '.tmp')
    temp.write_text(json.dumps(value, indent=2, allow_nan=False), encoding='utf-8')
    os.replace(temp, path)


def save_weights(path, value):
    temp = path.with_suffix(path.suffix + '.tmp')
    torch.save(value, temp)
    os.replace(temp, path)


def make_alias(settings, checkpoint=None):
    source = load_source(settings.source / 'networks.py', 'forme_train_viton_networks')
    opt = SimpleNamespace(load_height=1024, load_width=768, semantic_nc=7, grid_size=5,
                          norm_G='spectralaliasinstance', ngf=64, num_upsampling_layers='most',
                          init_type='normal', init_variance=.02)
    model = source.ALIASGenerator(opt, input_nc=9)
    state = torch.load(checkpoint or settings.alias, map_location='cpu', weights_only=True)
    if 'state_dict' in state:
        state = state['state_dict']
    state = {key.removeprefix('module.'): value for key, value in state.items()}
    model.load_state_dict(state, strict=True)
    return model.eval().requires_grad_(False)


class PerceptualLoss(nn.Module):
    def __init__(self, device):
        super().__init__()
        self.layers = vgg19(weights=VGG19_Weights.IMAGENET1K_V1).features[:27].eval().requires_grad_(False).to(device)
        self.register_buffer('mean', torch.tensor([.485, .456, .406], device=device)[None, :, None, None])
        self.register_buffer('std', torch.tensor([.229, .224, .225], device=device)[None, :, None, None])

    def features(self, image):
        image = F.interpolate(image, (384, 288), mode='bilinear', align_corners=False)
        value = ((image + 1) / 2 - self.mean) / self.std
        features = []
        for index, layer in enumerate(self.layers):
            value = layer(value)
            if index in (3, 8, 17, 26):
                features.append(value)
        return features

    def forward(self, prediction, target):
        predicted = self.features(prediction)
        with torch.no_grad():
            expected = self.features(target)
        return sum(F.l1_loss(a, b) for a, b in zip(predicted, expected)) / len(predicted)


@contextmanager
def sample_seed(entry, device):
    seed = int(hashlib.sha256(entry['id'].encode()).hexdigest()[:8], 16)
    with torch.random.fork_rng(devices=[device.index or 0] if device.type == 'cuda' else []):
        torch.manual_seed(seed)
        yield


def forward(model, batch, entry, device):
    with sample_seed(entry, device), torch.autocast(device_type=device.type, enabled=device.type == 'cuda'):
        return model(*batch[:4]).float()


def parameter_hash(model, trainable):
    digest = hashlib.sha256()
    for name, parameter in model.named_parameters():
        if parameter.requires_grad == trainable:
            digest.update(name.encode())
            digest.update(parameter.detach().cpu().contiguous().numpy().tobytes())
    return digest.hexdigest()


def select_trainable(model, blocks):
    model.eval().requires_grad_(False)
    for block in blocks:
        if not hasattr(model, block):
            raise ValueError(f'Unknown ALIAS block: {block}')
        getattr(model, block).requires_grad_(True)
    return [parameter for parameter in model.parameters() if parameter.requires_grad]


def set_training_blocks(model, blocks):
    # Frozen spectral-normalization buffers must not change through train() hooks.
    model.eval()
    for block in blocks:
        getattr(model, block).train()


def validation(model, criterion, entries, cache, device, weight):
    model.eval()
    values = []
    with torch.no_grad():
        for entry in entries:
            batch = batch_from_cache(cache, entry, device)
            output = forward(model, batch, entry, device)
            with torch.autocast(device_type=device.type, enabled=device.type == 'cuda'):
                pixel = F.l1_loss(output, batch[4])
                perceptual = criterion(output, batch[4])
            values.append({'l1': pixel.item(), 'perceptual': perceptual.item(), 'total': (pixel + weight * perceptual).item()})
    return {key: float(np.mean([row[key] for row in values])) for key in ('l1', 'perceptual', 'total')}


def train(args, index, settings):
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    if (output / 'training.json').exists() and not args.resume:
        raise RuntimeError('Training output already exists. Use --resume or choose a new directory.')
    if not torch.cuda.is_available():
        raise RuntimeError('CUDA is required for this training configuration.')
    device = torch.device('cuda')
    torch.manual_seed(args.seed)
    random.seed(args.seed)
    blocks = args.blocks.split(',')
    model = make_alias(settings)
    parameters = select_trainable(model, blocks)
    frozen_before, trainable_before = parameter_hash(model, False), parameter_hash(model, True)
    model.to(device)
    criterion = PerceptualLoss(device)
    optimizer = torch.optim.AdamW(parameters, lr=args.lr, weight_decay=1e-4)
    scaler = torch.amp.GradScaler('cuda')
    train_entries = index['splits']['train'][:args.samples] if args.samples else index['splits']['train']
    val_entries = index['splits']['validation'][:args.validation_samples] if args.validation_samples else index['splits']['validation']
    config = {'technique': 'supervised pretrained ALIAS partial fine-tuning', 'train_blocks': blocks,
              'optimizer': 'AdamW', 'learning_rate': args.lr, 'weight_decay': 1e-4,
              'loss': 'L1 + perceptual_weight * mean(VGG19 relu1_2, relu2_2, relu3_4, relu4_4 L1)',
              'perceptual_weight': args.perceptual_weight, 'perceptual_resolution': [288, 384],
              'image_resolution': [768, 1024], 'batch_size': 1, 'gradient_accumulation': args.accumulation,
              'precision': 'CUDA fp16 autocast, fp32 parameters', 'seed': args.seed,
              'epochs_requested': args.epochs, 'max_optimizer_steps': args.max_steps,
              'train_samples': len(train_entries), 'validation_samples': len(val_entries),
              'test_samples': len(index['splits']['test']), 'cache_fingerprint': index['fingerprint'],
              'trainable_parameters': sum(p.numel() for p in parameters),
              'total_alias_parameters': sum(p.numel() for p in model.parameters()),
              'frozen_parameters_sha256_before': frozen_before, 'trainable_parameters_sha256_before': trainable_before,
              'pretrained_alias_sha256': file_sha(settings.alias),
              'device': torch.cuda.get_device_name(), 'torch': torch.__version__,
              'started_at': datetime.now(timezone.utc).isoformat(), 'checkpoint': str(output / 'alias_finetuned.pth')}
    start_epoch, step, best, history = 0, 0, math.inf, []
    if args.resume:
        previous = torch.load(args.resume, map_location='cpu', weights_only=True)
        if previous['cache_fingerprint'] != index['fingerprint']:
            raise RuntimeError('Resume data fingerprint mismatch')
        model.load_state_dict(previous['model'])
        optimizer.load_state_dict(previous['optimizer'])
        scaler.load_state_dict(previous['scaler'])
        start_epoch, step, best, history = previous['epoch'], previous['step'], previous['best'], previous['history']
    print(f'Trainable ALIAS parameters: {config["trainable_parameters"]:,}/{config["total_alias_parameters"]:,}; samples={len(train_entries)}', flush=True)
    started = time.monotonic()
    baseline = validation(model, criterion, val_entries, args.cache, device, args.perceptual_weight)
    config['validation_before'] = baseline
    write_json(output / 'training.json', config)
    print(f'Validation before: {baseline}', flush=True)
    torch.cuda.reset_peak_memory_stats()
    losses_path = output / 'loss.jsonl'
    with losses_path.open('a' if args.resume else 'w', encoding='utf-8') as log:
        stop = False
        for epoch in range(start_epoch, args.epochs):
            set_training_blocks(model, blocks)
            order = list(train_entries)
            random.Random(args.seed + epoch).shuffle(order)
            optimizer.zero_grad(set_to_none=True)
            accumulated = []
            for number, entry in enumerate(order):
                batch = batch_from_cache(args.cache, entry, device)
                prediction = forward(model, batch, entry, device)
                with torch.autocast(device_type='cuda', enabled=True):
                    pixel = F.l1_loss(prediction, batch[4])
                    perceptual = criterion(prediction, batch[4])
                    total = pixel + args.perceptual_weight * perceptual
                if not torch.isfinite(total):
                    raise RuntimeError('Non-finite training loss')
                group_start = (number // args.accumulation) * args.accumulation
                group_size = min(args.accumulation, len(order) - group_start)
                scaler.scale(total / group_size).backward()
                accumulated.append({'l1': pixel.item(), 'perceptual': perceptual.item(), 'total': total.item()})
                del batch, prediction, pixel, perceptual, total
                if (number + 1) % args.accumulation == 0 or number + 1 == len(order):
                    scaler.unscale_(optimizer)
                    gradient = torch.nn.utils.clip_grad_norm_(parameters, 1.0)
                    if not torch.isfinite(gradient):
                        raise RuntimeError('Non-finite gradients; no checkpoint promoted')
                    scaler.step(optimizer)
                    scaler.update()
                    optimizer.zero_grad(set_to_none=True)
                    step += 1
                    row = {'step': step, 'epoch': epoch + 1, 'samples_seen_in_epoch': number + 1,
                           **{key: float(np.mean([value[key] for value in accumulated])) for key in ('l1', 'perceptual', 'total')},
                           'gradient_norm_before_clip': float(gradient), 'seconds': time.monotonic() - started,
                           'peak_vram_mb': torch.cuda.max_memory_allocated() / 1024**2}
                    log.write(json.dumps(row) + '\n'); log.flush()
                    print(f'Epoch {epoch+1}/{args.epochs} step={step} sample={number+1}/{len(order)} L1={row["l1"]:.5f} VGG={row["perceptual"]:.5f} total={row["total"]:.5f} peak={row["peak_vram_mb"]:.0f}MB', flush=True)
                    accumulated.clear()
                    if args.max_steps and step >= args.max_steps:
                        stop = True
                        break
            scores = validation(model, criterion, val_entries, args.cache, device, args.perceptual_weight)
            history.append({'epoch': epoch + 1, 'step': step, **scores})
            print(f'Validation epoch {epoch+1}: {scores}', flush=True)
            if scores['total'] < best:
                best = scores['total']
                save_weights(output / 'alias_finetuned.pth', {name: tensor.detach().cpu() for name, tensor in model.state_dict().items()})
                config['best_epoch'], config['validation_best_finetuned'] = epoch + 1, scores
            save_weights(output / 'last_training.pt', {'model': {name: value.detach().cpu() for name, value in model.state_dict().items()},
                         'optimizer': optimizer.state_dict(), 'scaler': scaler.state_dict(), 'epoch': epoch + 1,
                         'step': step, 'best': best, 'history': history, 'cache_fingerprint': index['fingerprint']})
            write_json(output / 'validation.json', history)
            config.update({'optimizer_steps': step, 'epochs_completed': epoch + 1,
                           'elapsed_seconds': time.monotonic() - started, 'peak_vram_mb': torch.cuda.max_memory_allocated()/1024**2})
            write_json(output / 'training.json', config)
            if stop:
                break
    model.to('cpu')
    config['frozen_parameters_sha256_after'] = parameter_hash(model, False)
    config['trainable_parameters_sha256_after'] = parameter_hash(model, True)
    if config['frozen_parameters_sha256_after'] != frozen_before:
        raise RuntimeError('A frozen parameter changed unexpectedly')
    if config['trainable_parameters_sha256_after'] == trainable_before:
        raise RuntimeError('Training did not update any selected parameters')
    config['checkpoint_sha256'] = file_sha(output / 'alias_finetuned.pth')
    config['finished_at'] = datetime.now(timezone.utc).isoformat()
    config['status'] = 'completed'
    write_json(output / 'training.json', config)
    print(f'Training complete: {output / "alias_finetuned.pth"}', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['cache', 'train', 'evaluate'])
    parser.add_argument('--data', type=Path, default=ROOT / '.runtime/viton-training-data')
    parser.add_argument('--cache', type=Path, default=ROOT / '.runtime/viton-training-cache')
    parser.add_argument('--output', type=Path, default=ROOT / '.runtime/viton-finetune')
    parser.add_argument('--epochs', type=int, default=3)
    parser.add_argument('--accumulation', type=int, default=4)
    parser.add_argument('--lr', type=float, default=1e-5)
    parser.add_argument('--perceptual-weight', type=float, default=.1)
    parser.add_argument('--blocks', default='up_3,up_4,conv_img')
    parser.add_argument('--seed', type=int, default=42)
    parser.add_argument('--samples', type=int, default=0)
    parser.add_argument('--validation-samples', type=int, default=0)
    parser.add_argument('--max-steps', type=int, default=0)
    parser.add_argument('--resume', type=Path)
    args = parser.parse_args()
    if args.accumulation < 1 or args.epochs < 1 or args.lr <= 0:
        parser.error('Positive epochs, accumulation and learning rate required')
    torch.set_num_threads(4)
    settings = Settings.from_env()
    settings = __import__('dataclasses').replace(settings, precision='fp16', device='cuda')
    if args.command == 'cache':
        create_cache(args.data, args.cache, settings)
    else:
        index = json.loads((args.cache / 'index.json').read_text())
        if args.command == 'train':
            train(args, index, settings)
        else:
            from viton_training_evaluation import evaluate
            evaluate(args, index, settings)


if __name__ == '__main__':
    main()

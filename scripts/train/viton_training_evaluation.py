"""Held-out paired metrics and unpaired visual checks for the trained ALIAS checkpoint."""
import json
from pathlib import Path
import time

import numpy as np
from PIL import Image, ImageDraw
import torch
from torch.nn import functional as F

from viton_training_data import batch_from_cache, file_sha, prepared_sample


def as_image(tensor):
    pixels = ((tensor[0].detach().cpu().clamp(-1, 1) + 1) * 127.5).permute(1, 2, 0).numpy().astype(np.uint8)
    return Image.fromarray(pixels)


def ssim(prediction, target):
    x, y = (prediction + 1) / 2, (target + 1) / 2
    values = torch.arange(11, device=x.device, dtype=torch.float32) - 5
    kernel = torch.exp(-values.square() / (2 * 1.5**2))
    kernel /= kernel.sum()
    window = (kernel[:, None] * kernel[None, :])[None, None].expand(3, 1, 11, 11)
    blur = lambda value: F.conv2d(value, window, groups=3)
    mean_x, mean_y = blur(x), blur(y)
    var_x, var_y = blur(x*x) - mean_x.square(), blur(y*y) - mean_y.square()
    covariance = blur(x*y) - mean_x*mean_y
    value = ((2*mean_x*mean_y + .01**2) * (2*covariance + .03**2)) / ((mean_x.square()+mean_y.square()+.01**2)*(var_x+var_y+.03**2))
    return value.mean().item()


def grid(images, labels, path, width=288):
    height = round(width * 4 / 3)
    canvas = Image.new('RGB', (len(images) * width, height + 30), 'white')
    draw = ImageDraw.Draw(canvas)
    for index, (image, label) in enumerate(zip(images, labels)):
        canvas.paste(image.convert('RGB').resize((width, height), Image.Resampling.LANCZOS), (index*width, 30))
        draw.text((index*width+6, 8), label, fill='black')
    path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(path)


def plot_losses(output):
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    rows = [json.loads(line) for line in (output / 'loss.jsonl').read_text().splitlines() if line.strip()]
    values = json.loads((output / 'validation.json').read_text())
    config = json.loads((output / 'training.json').read_text())
    fig, axes = plt.subplots(1, 2, figsize=(11, 4), constrained_layout=True)
    for axis, key in zip(axes, ['l1', 'perceptual']):
        axis.plot([row['step'] for row in rows], [row[key] for row in rows], label='Train (mean per optimizer update)', linewidth=1)
        axis.plot([0]+[row['step'] for row in values], [config['validation_before'][key]]+[row[key] for row in values], marker='o', label='Validation')
        axis.set(xlabel='Optimizer updates', ylabel=key.upper(), title=key.upper()+' loss')
        axis.grid(alpha=.25); axis.legend(fontsize=8)
    fig.savefig(output / 'loss_curve.png', dpi=160)
    plt.close(fig)


def evaluate(args, index, settings):
    import lpips
    from viton_finetune import make_alias, forward, write_json
    from viton.engine import VitonEngine
    output, cache = args.output.resolve(), args.cache.resolve()
    data_root = Path(index['data_root'])
    config = json.loads((output / 'training.json').read_text())
    checkpoint = output / 'alias_finetuned.pth'
    if file_sha(settings.alias) != config['pretrained_alias_sha256']:
        raise RuntimeError('Evaluation pretrained checkpoint differs from the training baseline')
    device = torch.device('cuda')
    model = make_alias(settings).to(device).eval()
    learned = torch.load(checkpoint, map_location='cpu', weights_only=True)
    original = torch.load(settings.alias, map_location='cpu', weights_only=True)
    original = original.get('state_dict', original)
    original = {name.removeprefix('module.'): value for name, value in original.items()}
    perceptual = lpips.LPIPS(net='alex', verbose=False).to(device).eval().requires_grad_(False)
    results = {'test_protocol': 'Original VITON-HD test split; not used for optimizer updates or checkpoint selection.',
               'samples': len(index['splits']['test']), 'ssim_resolution': [768, 1024], 'lpips_resolution': [288, 384],
               'lpips_backbone': 'AlexNet, LPIPS v0.1', 'ssim': '11x11 Gaussian, sigma=1.5, valid spatial average, RGB data_range=1',
               'pretrained_sha256': file_sha(settings.alias), 'finetuned_sha256': file_sha(checkpoint),
               'cache_fingerprint': index['fingerprint'], 'paired': {}}
    images = {'pretrained': {}, 'finetuned': {}}
    started = time.monotonic()
    for label, weights in [('pretrained', original), ('finetuned', learned)]:
        model.load_state_dict(weights, strict=True)
        rows = []
        with torch.no_grad():
            for number, entry in enumerate(index['splits']['test'], 1):
                batch = batch_from_cache(cache, entry, device)
                prediction = forward(model, batch, entry, device)
                low_prediction = F.interpolate(prediction, (384, 288), mode='bilinear', align_corners=False)
                low_target = F.interpolate(batch[4], (384, 288), mode='bilinear', align_corners=False)
                error = (prediction - batch[4]) / 2
                row = {'id': entry['id'], 'mae01': error.abs().mean().item(),
                       'psnr_db': float(-10 * torch.log10(error.square().mean().clamp_min(1e-10))),
                       'ssim': ssim(prediction, batch[4]), 'lpips': perceptual(low_prediction, low_target).item()}
                rows.append(row)
                image = as_image(prediction)
                images[label][entry['id']] = image
                (output / 'test' / label).mkdir(parents=True, exist_ok=True)
                image.save(output / 'test' / label / (entry['id'] + '.png'))
                print(f'Evaluate {label} {number}/{len(index["splits"]["test"])}: SSIM={row["ssim"]:.4f} LPIPS={row["lpips"]:.4f}', flush=True)
        results['paired'][label] = {'mean': {key: float(np.mean([row[key] for row in rows])) for key in ('mae01','psnr_db','ssim','lpips')}, 'samples': rows}
    for entry in index['splits']['test'][:4]:
        person, cloth, mask = prepared_sample(data_root, entry)
        grid([person.person, cloth, images['pretrained'][entry['id']], images['finetuned'][entry['id']]],
             ['Ground truth / person', 'Reference garment', 'Pretrained', 'Fine-tuned'], output / 'comparisons' / (entry['id'] + '-paired.jpg'))
    # An actual different garment is used here. There is no paired ground truth for this swap.
    engine = VitonEngine(settings)
    unpaired = []
    for number, entry in enumerate(index['splits']['test'][:4]):
        cloth_entry = index['splits']['test'][(number + 1) % len(index['splits']['test'])]
        person, cloth, mask = prepared_sample(data_root, entry, cloth_entry)
        values = engine.conditioning(person, cloth, mask)
        batch = tuple(values[key].to(device) for key in ('input','parse','divided','misalignment'))
        versions = []
        for weights in (original, learned):
            model.load_state_dict(weights, strict=True)
            with torch.no_grad():
                versions.append(as_image(forward(model, batch, entry, device)))
        filename = f'{entry["id"]}-wears-{cloth_entry["id"]}.jpg'
        grid([person.person, cloth, *versions], ['Source person', 'Different garment', 'Pretrained', 'Fine-tuned'], output / 'comparisons' / filename)
        unpaired.append({'person': entry['id'], 'garment': cloth_entry['id'], 'comparison': 'comparisons/' + filename,
                         'ground_truth_available': False})
        print(f'Unpaired visual check {number+1}/4: {filename}', flush=True)
    results['unpaired'] = unpaired
    results['seconds'] = time.monotonic() - started
    results['limits'] = ['Small local fine-tuning experiment, not a convergence or generalization claim.',
                         'Paired metrics do not measure accuracy of a different-garment swap.',
                         'LPIPS is computed at 288x384; SSIM/PSNR/MAE at native resolution.',
                         'Sources are pinned public mirrors; original checkpoint training provenance is not independently audited.']
    write_json(output / 'evaluation.json', results)
    plot_losses(output)
    print(json.dumps({label: value['mean'] for label,value in results['paired'].items()}, indent=2), flush=True)

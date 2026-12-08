"""Shared frozen SegGenerator/GMM conditioning for inference and paired fine-tuning."""
import cv2
import numpy as np
import torch
from torch.nn import functional as F
from torchvision.transforms.functional import gaussian_blur

from .images import garment_inputs

LIP_GROUPS = ([0, 10], [1, 2], [4, 13], [5, 6, 7], [9, 12], [14], [15], [16], [17], [18], [19], [8], [3, 11])


@torch.inference_mode()
def build_conditioning(engine, prepared, garment, mask=None):
    engine._load()
    width, height = engine.settings.width, engine.settings.height
    cloth, cloth_mask = garment_inputs(garment, mask, (width, height))
    def rgb(image):
        array = np.asarray(image.convert('RGB'), dtype=np.float32) / 127.5 - 1
        return torch.from_numpy(array.transpose(2, 0, 1).copy())[None].to(engine.device)
    parse = engine.dataset.get_parse_agnostic(prepared.parsing, prepared.keypoints[:, :2].copy())
    agnostic = engine.dataset.get_img_agnostic(prepared.person, prepared.parsing, prepared.keypoints[:, :2].copy())
    parse_array = np.asarray(parse)
    parse_agnostic = torch.from_numpy(np.stack([np.isin(parse_array, ids) for ids in LIP_GROUPS]).astype(np.float32))[None].to(engine.device)
    person, pose, c = rgb(agnostic), rgb(prepared.pose), rgb(cloth)
    cm = torch.from_numpy((np.asarray(cloth_mask) >= 128).astype(np.float32))[None, None].to(engine.device)
    def stage(model, *args):
        model.to(engine.device)
        try:
            with torch.autocast(device_type=engine.device.type, enabled=engine.device.type == 'cuda' and engine.settings.precision == 'fp16'):
                return model(*args)
        finally:
            engine._offload(model)
    with torch.random.fork_rng(devices=[engine.device.index or 0] if engine.device.type == 'cuda' else []):
        torch.manual_seed(42)
        cv2.setRNGSeed(42)
        down = lambda value: F.interpolate(value, size=(256, 192), mode='bilinear', align_corners=False)
        noise = engine.utils.gen_noise(down(cm).shape).to(engine.device)
        seg_input = torch.cat((down(cm), down(c * cm), down(parse_agnostic), down(pose), noise), 1)
        prediction = stage(engine.seg, seg_input).float()
        prediction = gaussian_blur(F.interpolate(prediction, size=(height, width), mode='bilinear', align_corners=False), [15, 15], [3., 3.]).argmax(1)
        predicted = F.one_hot(prediction, 13).permute(0, 3, 1, 2).float()
        groups = ([0], [2, 4, 7, 8, 9, 10, 11], [3], [1], [5], [6], [12])
        parsing = torch.cat([predicted[:, ids].sum(1, keepdim=True) for ids in groups], 1)
        nearest = lambda value: F.interpolate(value, size=(256, 192), mode='nearest')
        _, grid = stage(engine.gmm, torch.cat((nearest(parsing[:, 2:3]), nearest(pose), nearest(person)), 1), nearest(c))
        warped = F.grid_sample(c, grid.float(), padding_mode='border', align_corners=False)
        warped_mask = F.grid_sample(cm, grid.float(), padding_mode='border', align_corners=False)
        misalignment = (parsing[:, 2:3] - warped_mask).clamp_min(0)
        divided = torch.cat((parsing, misalignment), 1)
        divided[:, 2:3] -= misalignment
        return {'input': torch.cat((person, pose, warped), 1), 'parse': parsing,
                'divided': divided, 'misalignment': misalignment, 'warped_mask': warped_mask}

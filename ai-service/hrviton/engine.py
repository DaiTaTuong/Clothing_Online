"""HR-VITON inference (try-on condition generator + SPADE generator), following upstream test_generator.py."""
import os
from collections import OrderedDict
from types import SimpleNamespace

import numpy as np
from PIL import Image

from viton.engine import VitonEngine, load_source
from viton.errors import ModelUnavailable
from viton.images import garment_inputs

from . import densepose

# 20 LIP labels -> the 13 parse channels used by the HR-VITON condition generator.
LIP_GROUPS = ([0, 10], [1, 2], [4, 13], [5, 6, 7], [9, 12], [14], [15], [16], [17], [18], [19], [8], [3, 11])
# 13 predicted channels -> the 7 channels of the SPADE generator.
GEN_GROUPS = ([0], [2, 4, 7, 8, 9, 10, 11], [3], [1], [5], [6], [12])


def long_sleeves(cloth_mask):
    """True when a flat-lay garment mask has sleeves hanging beside the body in its lower half.

    Rows from 55 % to 85 % of the garment height then cross three parts: sleeve, body, sleeve. Small
    gaps (lace, prints cut into the alpha) are closed first and slivers under 3 % of the width ignored.
    """
    import cv2
    mask = (np.asarray(cloth_mask.convert('L')) >= 128).astype(np.uint8)
    width = mask.shape[1]
    kernel = max(3, width // 64) | 1
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((kernel, kernel), np.uint8))
    padded = np.pad(mask, 1)
    flooded = padded.copy()
    cv2.floodFill(flooded, None, (0, 0), 1)
    mask = (padded | (1 - flooded))[1:-1, 1:-1].astype(np.int8)
    rows = np.where(mask.any(1))[0]
    if len(rows) < 10:
        return False
    top, bottom = rows[0], rows[-1]
    counts = []
    for y in range(int(top + .55 * (bottom - top)), int(top + .85 * (bottom - top))):
        edges = np.diff(np.r_[0, mask[y], 0])
        starts, ends = np.where(edges == 1)[0], np.where(edges == -1)[0]
        counts.append(int(((ends - starts) >= .03 * width).sum()))
    return bool(counts) and float(np.median(counts)) >= 3


# LIP labels of the garment being replaced: upper clothes, dress, coat.
WORN_TOP = (5, 6, 7)


def neck(labels, longest=.15):
    """The bare neck: background-labelled pixels under the head and above the old top.

    LIP has no neck label, so a neck reads as background; collars the generator draws there would
    otherwise be replaced by the photo. Per column under the face or hair, no further out than one
    face width beside the face, the gap from the head down to the old top. Under the face the gap
    may be as long as a deep neckline; beside it, where hair can end above a shoulder with
    background in between, at most `longest` of the image height. No old top below, no neck.
    """
    zone = np.zeros(labels.shape, bool)
    face = (labels == 13).any(0)
    columns = np.where(face)[0]
    if not len(columns):
        return zone
    head = np.isin(labels, (2, 13))
    side = columns[-1] - columns[0] + 1
    limit = max(1, round(longest * labels.shape[0]))
    for x in range(max(0, columns[0] - side), min(labels.shape[1], columns[-1] + side + 1)):
        rows = np.where(head[:, x])[0]
        if not len(rows):
            continue
        chin = rows[-1] + 1
        below = np.where(np.isin(labels[chin:None if face[x] else chin + limit, x], WORN_TOP))[0]
        if len(below):
            zone[chin:chin + below[0], x] = labels[chin:chin + below[0], x] == 0
    return zone


def keep_original(person, parsing, generated, new_cloth, grow=.004, feather=.004, reach=.02):
    """Generated pixels only where the garment changes; the photo everywhere else.

    The generator repaints the whole frame. Outside the old top and the new one that only costs
    detail (face, hair, background), but on poses it never saw in training it breaks bare arms:
    the condition generator can lose a bent arm altogether and the generator smears it into the
    background. The edit zone is the old top and the neck (see neck) plus the predicted new top (new_cloth, a bool array of
    any size), grown by `grow` and feathered by `feather` of the image width so seams blend.
    New garment counts only within `reach` of the person: on a bent arm a sleeve can be warped
    into a thin strip hanging off the elbow, which the generator paints as a ghost on the background.
    """
    import cv2
    width, height = person.size
    ellipse = lambda size: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (max(1, round(size * width)) * 2 + 1,) * 2)
    labels = np.asarray(parsing.resize(person.size, Image.Resampling.NEAREST))
    near = cv2.dilate((labels > 0).astype(np.uint8), ellipse(reach)) > 0
    zone = np.isin(labels, WORN_TOP) | neck(labels)
    zone |= near & (np.asarray(Image.fromarray(np.asarray(new_cloth, dtype=np.uint8) * 255)
                               .resize(person.size, Image.Resampling.NEAREST)) > 0)
    zone = cv2.dilate(zone.astype(np.uint8), ellipse(grow))
    blur = max(1, round(feather * width)) * 2 + 1
    alpha = cv2.GaussianBlur(zone.astype(np.float32), (blur, blur), 0)[..., None]
    photo = np.asarray(person.convert('RGB'), dtype=np.float32)
    painted = np.asarray(generated.convert('RGB').resize(person.size, Image.Resampling.LANCZOS), dtype=np.float32)
    return Image.fromarray((painted * alpha + photo * (1 - alpha)).round().clip(0, 255).astype(np.uint8))


class HrVitonEngine:
    def __init__(self, settings):
        self.settings = settings
        self.tocg = self.generator = None
        self.device = None
        self.opt = self.networks = self.dataset = self.parse_agnostic = None
        # See _forward: the warped garment wins over a predicted bare arm on the arm (not hand) surface.
        self.sleeve_priority = os.environ.get('HRVITON_SLEEVE_PRIORITY', '1') != '0'
        # See keep_original: the photo stays outside the old and new garment.
        self.keep_photo = os.environ.get('HRVITON_KEEP_PHOTO', '1') != '0'
        model = settings.densepose_model()
        self.densepose = densepose.DensePoseModel(model) if model else None

    def part_index(self, prepared):
        """DensePose index of the person: the real model when installed and it finds the person."""
        if self.densepose is not None:
            parts = self.densepose.part_index(prepared.person)
            if parts is not None:
                return parts
        return densepose.part_index(prepared.parsing, prepared.keypoints)

    @property
    def loaded(self):
        return self.tocg is not None and self.generator is not None

    def _load(self):
        if self.loaded:
            return
        import torch
        missing = self.settings.missing(inference_only=True)
        if missing:
            raise ModelUnavailable('Thiếu tài nguyên HR-VITON: ' + ', '.join(missing))
        choice = self.settings.device
        if choice not in ('auto', 'cpu', 'cuda') or self.settings.precision not in ('fp32', 'fp16'):
            raise ModelUnavailable('VITON_DEVICE: auto/cpu/cuda; VITON_PRECISION: fp32/fp16.')
        if choice == 'cuda' and not torch.cuda.is_available():
            raise ModelUnavailable('CUDA chưa khả dụng. Cài PyTorch CUDA hoặc đặt VITON_DEVICE=cpu.')
        self.device = torch.device('cuda' if choice == 'cuda' or (choice == 'auto' and torch.cuda.is_available()) else 'cpu')
        source = self.settings.source
        networks = load_source(source / 'networks.py', 'forme_hrviton_networks')
        generators = load_source(source / 'network_generator.py', 'forme_hrviton_generator')
        self.dataset = load_source(source / 'cp_dataset_test.py', 'forme_hrviton_dataset').CPDatasetTest
        self.parse_agnostic = load_source(source / 'get_parse_agnostic.py', 'forme_hrviton_parse').get_im_parse_agnostic
        # Upstream reads opt.cuda inside forward() to place noise and sampling grids.
        opt = SimpleNamespace(cuda=self.device.type == 'cuda', warp_feature='T1', out_layer='relu',
                              semantic_nc=13, output_nc=13, gen_semantic_nc=7,
                              fine_width=self.settings.fine_width, fine_height=self.settings.fine_height,
                              num_upsampling_layers='most', ngf=64, norm_G='spectralaliasinstance',
                              init_type='xavier', init_variance=.02, upsample='bilinear')
        tocg = networks.ConditionGenerator(opt, input1_nc=4, input2_nc=13 + 3, output_nc=13, ngf=96,
                                           norm_layer=torch.nn.BatchNorm2d)
        opt.semantic_nc = 7
        generator = generators.SPADEGenerator(opt, 3 + 3 + 3)
        for model, path, rename in ((tocg, self.settings.tocg, False), (generator, self.settings.gen, True)):
            state = torch.load(path, map_location='cpu', weights_only=True)
            if isinstance(state, dict) and 'state_dict' in state:
                state = state['state_dict']
            # Upstream load_checkpoint_G renames the released "ace"/"Spade" keys; our checkpoints already match.
            fix = (lambda key: key.replace('ace', 'alias').replace('.Spade', '')) if rename else (lambda key: key)
            state = OrderedDict((fix(key.removeprefix('module.')), value) for key, value in state.items())
            model.load_state_dict(state, strict=True)
            model.eval().requires_grad_(False)
        self.opt, self.networks, self.tocg, self.generator = opt, networks, tocg, generator

    def inputs(self, prepared, garment, mask=None):
        """Model inputs at fine resolution, as CPDatasetTest builds them from the Zalando folders."""
        import torch
        self._load()
        size = (self.settings.fine_width, self.settings.fine_height)
        keypoints = prepared.keypoints[:, :2].copy()
        # BODY_25 joints below the visibility threshold are (0, 0) in OpenPose JSON; upstream skips those.
        keypoints[prepared.keypoints[:, 2] < .15] = 0
        cloth, cloth_mask = garment_inputs(garment, mask, size)
        agnostic = self.dataset.get_agnostic(None, prepared.person, prepared.parsing, keypoints)
        parse_agnostic = np.asarray(self.parse_agnostic(prepared.parsing, keypoints,
                                                         w=prepared.person.width, h=prepared.person.height)
                                    .resize(size, Image.Resampling.NEAREST))
        parts = self.part_index(prepared)
        dense = Image.fromarray(densepose.PALETTE[parts]).resize(prepared.person.size, Image.Resampling.NEAREST)

        def rgb(image, resample=Image.Resampling.BILINEAR):
            array = np.asarray(image.convert('RGB').resize(size, resample), dtype=np.float32) / 127.5 - 1
            return torch.from_numpy(array.transpose(2, 0, 1).copy())[None]
        values = {
            'cloth': rgb(cloth), 'cloth_mask': torch.from_numpy((np.asarray(cloth_mask) >= 128).astype(np.float32))[None, None],
            'parse_agnostic': torch.from_numpy(np.stack([np.isin(parse_agnostic, ids) for ids in LIP_GROUPS]).astype(np.float32))[None],
            'agnostic': rgb(agnostic), 'densepose': rgb(dense),
        }
        if self.sleeve_priority and long_sleeves(cloth_mask):
            values['arm_parts'] = torch.from_numpy(np.asarray(Image.fromarray(parts).resize(size, Image.Resampling.NEAREST))
                                                   .astype(np.int64))[None, None]
        return values

    def render(self, prepared, garment, mask=None):
        import torch
        try:
            values = {key: value.to(self.device) for key, value in self.inputs(prepared, garment, mask).items()}
            for model in (self.tocg, self.generator):
                model.to(self.device)
            with torch.inference_mode(), torch.random.fork_rng(devices=[self.device.index or 0] if self.device.type == 'cuda' else []):
                torch.manual_seed(42)
                with torch.autocast(device_type=self.device.type, enabled=self.device.type == 'cuda' and self.settings.precision == 'fp16'):
                    output, new_cloth = self._forward(**values, with_parse=True)
            pixels = ((output[0].float().cpu().clamp(-1, 1) + 1) * 127.5).permute(1, 2, 0).numpy().astype(np.uint8)
            generated = Image.fromarray(pixels)
            if self.keep_photo:
                generated = keep_original(prepared.person, prepared.parsing, generated, new_cloth[0, 0].cpu().numpy())
            # The gateway stores 768 x 1024 results for every engine.
            return generated.resize((self.settings.width, self.settings.height), Image.Resampling.LANCZOS)
        except torch.OutOfMemoryError as exc:
            raise ModelUnavailable('Không đủ bộ nhớ GPU cho HR-VITON. Thử VITON_PRECISION=fp16 hoặc VITON_DEVICE=cpu.') from exc
        finally:
            for model in (self.tocg, self.generator):
                if model is not None:
                    VitonEngine._offload(model)
            if self.device is not None and self.device.type == 'cuda':
                torch.cuda.empty_cache()

    @staticmethod
    def _sleeve_extension(labels, arm_parts, warped_mask, covered=.5):
        """Arm pixels where a sleeve the condition generator started should continue.

        It keeps an arm that is bare in the photo as arm, even under a long sleeve it has warped there;
        occlusion handling then cuts the sleeve and the generator paints skin. Where it already dresses
        most of the upper arm (the garment has a sleeve on that side), the warped garment wins over a
        predicted arm on that arm's DensePose surface. Sleeveless garments leave the upper arm bare, so
        nothing changes for them. Hands are not arm parts and stay as predicted.
        """
        import torch
        zone = torch.zeros_like(warped_mask, dtype=torch.bool)
        inside = warped_mask > .5
        for upper, lower in densepose.ARM_SIDES:
            upper_arm = torch.isin(arm_parts, torch.tensor(upper, device=arm_parts.device))
            if upper_arm.sum() == 0 or (labels[upper_arm] == 3).float().mean() < covered:
                continue
            whole_arm = upper_arm | torch.isin(arm_parts, torch.tensor(lower, device=arm_parts.device))
            zone |= whole_arm & inside
        return zone

    def _forward(self, cloth, cloth_mask, parse_agnostic, agnostic, densepose, arm_parts=None, with_parse=False):
        """The try-on image; with with_parse, also where it shows the new garment (bool, B x 1 x H x W)."""
        import torch
        from torch.nn import functional as F
        from torchvision.transforms.functional import gaussian_blur
        height, width = self.settings.fine_height, self.settings.fine_width
        down = lambda value, mode: F.interpolate(value, size=(256, 192), mode=mode)
        input1 = torch.cat([down(cloth, 'bilinear'), down(cloth_mask, 'nearest')], 1)
        input2 = torch.cat([down(parse_agnostic, 'nearest'), down(densepose, 'bilinear')], 1)
        flow_list, fake_segmap, _, warped_mask_low = self.tocg(self.opt, input1, input2)
        # clothmask_composition = warp_grad
        composition = torch.ones_like(fake_segmap)
        composition[:, 3:4] = warped_mask_low
        fake_segmap = fake_segmap * composition
        fake_parse_gauss = gaussian_blur(F.interpolate(fake_segmap, size=(height, width), mode='bilinear'), [15, 15], [3., 3.])
        flow = F.interpolate(flow_list[-1].permute(0, 3, 1, 2), size=(height, width), mode='bilinear').permute(0, 2, 3, 1)
        flow_norm = torch.cat([flow[..., 0:1] / ((96 - 1.0) / 2.0), flow[..., 1:2] / ((128 - 1.0) / 2.0)], 3)
        grid = self.networks.make_grid(cloth.shape[0], height, width, self.opt).to(flow_norm) + flow_norm
        warped_cloth = F.grid_sample(cloth, grid, padding_mode='border')
        warped_mask = F.grid_sample(cloth_mask, grid, padding_mode='border')
        if arm_parts is not None and self.sleeve_priority:
            sleeve = self._sleeve_extension(fake_parse_gauss.argmax(1, keepdim=True), arm_parts, warped_mask)
            fake_parse_gauss = fake_parse_gauss + sleeve.to(fake_parse_gauss) * 1e4 * F.one_hot(
                torch.tensor(3), 13).to(fake_parse_gauss).view(1, 13, 1, 1)
        labels = fake_parse_gauss.argmax(1)
        predicted = F.one_hot(labels, 13).permute(0, 3, 1, 2).float()
        parse = torch.cat([predicted[:, ids].sum(1, keepdim=True) for ids in GEN_GROUPS], 1)
        # Occlusion handling: drop cloth pixels the predicted parse gives to arms, hair or face.
        segmentation = F.softmax(fake_parse_gauss, dim=1)
        warped_mask = warped_mask - torch.cat([segmentation[:, 1:3], segmentation[:, 5:]], 1).sum(1, keepdim=True) * warped_mask
        warped_cloth = warped_cloth * warped_mask + torch.ones_like(warped_cloth) * (1 - warped_mask)
        output = self.generator(torch.cat((agnostic, densepose, warped_cloth), 1), parse)
        if not with_parse:
            return output
        # Labelled garment with no warped garment under it comes out as a white ghost, so it is not new cloth.
        return output, (labels[:, None] == 3) & (warped_mask > .5)

"""HR-VITON inference (try-on condition generator + SPADE generator), following upstream test_generator.py."""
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


class HrVitonEngine:
    def __init__(self, settings):
        self.settings = settings
        self.tocg = self.generator = None
        self.device = None
        self.opt = self.networks = self.dataset = self.parse_agnostic = None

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
        dense = densepose.render(prepared.parsing, prepared.keypoints)

        def rgb(image, resample=Image.Resampling.BILINEAR):
            array = np.asarray(image.convert('RGB').resize(size, resample), dtype=np.float32) / 127.5 - 1
            return torch.from_numpy(array.transpose(2, 0, 1).copy())[None]
        return {
            'cloth': rgb(cloth), 'cloth_mask': torch.from_numpy((np.asarray(cloth_mask) >= 128).astype(np.float32))[None, None],
            'parse_agnostic': torch.from_numpy(np.stack([np.isin(parse_agnostic, ids) for ids in LIP_GROUPS]).astype(np.float32))[None],
            'agnostic': rgb(agnostic), 'densepose': rgb(dense),
        }

    def render(self, prepared, garment, mask=None):
        import torch
        try:
            values = {key: value.to(self.device) for key, value in self.inputs(prepared, garment, mask).items()}
            for model in (self.tocg, self.generator):
                model.to(self.device)
            with torch.inference_mode(), torch.random.fork_rng(devices=[self.device.index or 0] if self.device.type == 'cuda' else []):
                torch.manual_seed(42)
                with torch.autocast(device_type=self.device.type, enabled=self.device.type == 'cuda' and self.settings.precision == 'fp16'):
                    output = self._forward(**values).float()
            pixels = ((output[0].cpu().clamp(-1, 1) + 1) * 127.5).permute(1, 2, 0).numpy().astype(np.uint8)
            # The gateway stores 768 x 1024 results for every engine.
            return Image.fromarray(pixels).resize((self.settings.width, self.settings.height), Image.Resampling.LANCZOS)
        except torch.OutOfMemoryError as exc:
            raise ModelUnavailable('Không đủ bộ nhớ GPU cho HR-VITON. Thử VITON_PRECISION=fp16 hoặc VITON_DEVICE=cpu.') from exc
        finally:
            for model in (self.tocg, self.generator):
                if model is not None:
                    VitonEngine._offload(model)
            if self.device is not None and self.device.type == 'cuda':
                torch.cuda.empty_cache()

    def _forward(self, cloth, cloth_mask, parse_agnostic, agnostic, densepose):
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
        predicted = F.one_hot(fake_parse_gauss.argmax(1), 13).permute(0, 3, 1, 2).float()
        parse = torch.cat([predicted[:, ids].sum(1, keepdim=True) for ids in GEN_GROUPS], 1)
        flow = F.interpolate(flow_list[-1].permute(0, 3, 1, 2), size=(height, width), mode='bilinear').permute(0, 2, 3, 1)
        flow_norm = torch.cat([flow[..., 0:1] / ((96 - 1.0) / 2.0), flow[..., 1:2] / ((128 - 1.0) / 2.0)], 3)
        grid = self.networks.make_grid(cloth.shape[0], height, width, self.opt).to(flow_norm) + flow_norm
        warped_cloth = F.grid_sample(cloth, grid, padding_mode='border')
        warped_mask = F.grid_sample(cloth_mask, grid, padding_mode='border')
        # Occlusion handling: drop cloth pixels the predicted parse gives to arms, hair or face.
        segmentation = F.softmax(fake_parse_gauss, dim=1)
        warped_mask = warped_mask - torch.cat([segmentation[:, 1:3], segmentation[:, 5:]], 1).sum(1, keepdim=True) * warped_mask
        warped_cloth = warped_cloth * warped_mask + torch.ones_like(warped_cloth) * (1 - warped_mask)
        return self.generator(torch.cat((agnostic, densepose, warped_cloth), 1), parse)

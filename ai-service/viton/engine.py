"""Three-stage VITON-HD inference using the vendored upstream networks."""
import importlib.util
from types import SimpleNamespace

import numpy as np
from PIL import Image

from .errors import ModelUnavailable


def load_source(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class VitonEngine:
    def __init__(self, settings):
        self.settings = settings
        self.seg = self.gmm = self.alias = None
        self.device = None
        self.dataset = None
        self.utils = None

    @property
    def loaded(self):
        return all(model is not None for model in (self.seg, self.gmm, self.alias))

    def _load(self):
        if self.loaded:
            return
        import torch
        missing = self.settings.missing(inference_only=True)
        if missing:
            raise ModelUnavailable('Thiếu tài nguyên VITON-HD: ' + ', '.join(missing))
        choice = self.settings.device
        if choice not in ('auto', 'cpu', 'cuda') or self.settings.precision not in ('fp32', 'fp16'):
            raise ModelUnavailable('VITON_DEVICE: auto/cpu/cuda; VITON_PRECISION: fp32/fp16.')
        if choice == 'cuda' and not torch.cuda.is_available():
            raise ModelUnavailable('CUDA chưa khả dụng. Cài PyTorch CUDA hoặc đặt VITON_DEVICE=cpu.')
        self.device = torch.device('cuda' if choice == 'cuda' or (choice == 'auto' and torch.cuda.is_available()) else 'cpu')
        networks = load_source(self.settings.source / 'networks.py', 'forme_viton_networks')
        datasets = load_source(self.settings.source / 'datasets.py', 'forme_viton_datasets')
        self.utils = load_source(self.settings.source / 'utils.py', 'forme_viton_utils')
        opt = SimpleNamespace(load_height=self.settings.height, load_width=self.settings.width,
                              semantic_nc=13, grid_size=5, norm_G='spectralaliasinstance', ngf=64,
                              num_upsampling_layers='most', init_type='normal', init_variance=.02)
        seg = networks.SegGenerator(opt, input_nc=21, output_nc=13)
        gmm = networks.GMM(opt, inputA_nc=7, inputB_nc=3)
        opt.semantic_nc = 7
        alias = networks.ALIASGenerator(opt, input_nc=9)
        for model, path in ((seg, self.settings.seg), (gmm, self.settings.gmm), (alias, self.settings.alias)):
            state = torch.load(path, map_location='cpu', weights_only=True)
            if isinstance(state, dict) and 'state_dict' in state:
                state = state['state_dict']
            state = {key.removeprefix('module.'): value for key, value in state.items()}
            model.load_state_dict(state, strict=True)
            model.eval().requires_grad_(False)
        dataset = object.__new__(datasets.VITONDataset)
        dataset.load_height, dataset.load_width, dataset.semantic_nc = self.settings.height, self.settings.width, 13
        self.seg, self.gmm, self.alias, self.dataset = seg, gmm, alias, dataset

    @staticmethod
    def _offload(model):
        model.to('cpu')
        # spectral_norm stores a computed `weight` as an ordinary tensor attribute.
        # Module.to() moves weight_orig/u/v but leaves that cached GPU tensor behind.
        for layer in model.modules():
            if hasattr(layer, 'weight_orig'):
                layer.weight = layer.weight_orig.detach()

    def render(self, prepared, garment, mask=None):
        import torch
        try:
            return self._render(prepared, garment, mask)
        except torch.OutOfMemoryError as exc:
            raise ModelUnavailable('Không đủ bộ nhớ GPU cho VITON-HD. Thử VITON_PRECISION=fp16 hoặc GPU nhiều VRAM hơn.') from exc
        finally:
            for model in (self.seg, self.gmm, self.alias):
                if model is not None:
                    self._offload(model)
            # All per-request tensors have left _render's scope at this point.
            # Release the allocator cache before OpenPose uses the GPU in another process.
            if self.device is not None and self.device.type == 'cuda':
                torch.cuda.empty_cache()

    def conditioning(self, prepared, garment, mask=None):
        from .conditioning import build_conditioning
        import torch
        values = None
        try:
            values = build_conditioning(self, prepared, garment, mask)
            result = {key: value.detach().cpu() for key, value in values.items()}
            values = None
            return result
        finally:
            values = None
            for model in (self.seg, self.gmm, self.alias):
                if model is not None:
                    self._offload(model)
            if self.device is not None and self.device.type == 'cuda':
                torch.cuda.empty_cache()

    def _render(self, prepared, garment, mask=None):
        from .conditioning import build_conditioning
        import torch
        with torch.inference_mode():
            values = build_conditioning(self, prepared, garment, mask)
            self.alias.to(self.device)
            with torch.random.fork_rng(devices=[self.device.index or 0] if self.device.type == 'cuda' else []):
                torch.manual_seed(42)
                with torch.autocast(device_type=self.device.type, enabled=self.device.type == 'cuda' and self.settings.precision == 'fp16'):
                    output = self.alias(values['input'], values['parse'], values['divided'], values['misalignment']).float()
            pixels = ((output[0].cpu().clamp(-1, 1) + 1) * 127.5).permute(1, 2, 0).numpy().astype(np.uint8)
            return Image.fromarray(pixels)

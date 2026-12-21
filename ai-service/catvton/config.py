import hashlib
import importlib.util
import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PREPROCESSING_VERSION = 'segformer-b2-clothes-v4'


def local_path(name, default):
    path = Path(os.environ.get(name) or default).expanduser()
    return path if path.is_absolute() else ROOT / path


@dataclass(frozen=True)
class CatVtonSettings:
    base_dir: Path
    vae_dir: Path
    attention_dir: Path
    parser_dir: Path
    device: str = 'auto'
    precision: str = 'fp16'
    scheduler: str = 'ddim'
    steps: int = 30
    guidance_scale: float = 2.5
    eta: float = 0.0
    seed: int = 42
    revision: str = ''
    offload: str = 'auto'
    attention_chunk: str = 'auto'
    vae_tiling: str = 'auto'
    preprocessing_version: str = PREPROCESSING_VERSION
    width: int = 768
    height: int = 1024

    @classmethod
    def from_env(cls):
        models_root = local_path('CATVTON_MODEL_DIR', '.runtime/vton-models')
        scheduler = os.environ.get('CATVTON_SCHEDULER', 'ddim').strip().lower()
        if scheduler not in ('dpm++', 'ddim'):
            scheduler = 'ddim'
        default_steps = '30' if scheduler == 'ddim' else '20'
        return cls(
            base_dir=local_path('CATVTON_BASE_DIR', str(models_root / 'base')),
            vae_dir=local_path('CATVTON_VAE_DIR', str(models_root / 'vae')),
            attention_dir=local_path('CATVTON_ATTENTION_DIR', str(models_root / 'attention/mix-48k-1024/attention')),
            parser_dir=local_path('CATVTON_PARSER_DIR', str(models_root / 'parser')),
            device=os.environ.get('CATVTON_DEVICE', os.environ.get('VITON_DEVICE', 'auto')),
            precision=os.environ.get('CATVTON_PRECISION', 'fp16'),
            scheduler=scheduler,
            steps=max(10, min(60, int(os.environ.get('CATVTON_STEPS', default_steps)))),
            guidance_scale=max(1.0, min(7.5, float(os.environ.get('CATVTON_GUIDANCE_SCALE', '2.5')))),
            eta=max(0.0, min(1.0, float(os.environ.get('CATVTON_ETA', '0.0')))),
            seed=int(os.environ.get('CATVTON_SEED', '42')),
            revision=os.environ.get('CATVTON_MODEL_VERSION', 'catvton-mix-48k-1024'),
            # auto: keep VAE and UNet on the GPU when it has 10 GB or more; 1 always offloads, 0 never.
            offload=os.environ.get('CATVTON_OFFLOAD', 'auto').strip().lower(),
            # auto: split attention into 1024-query chunks only when PyTorch lacks a memory-efficient kernel (ROCm on Windows).
            attention_chunk=os.environ.get('CATVTON_ATTENTION_CHUNK', 'auto').strip().lower(),
            # auto: run the VAE on the whole image and tile only after running out of GPU memory; 1 always tiles, 0 never.
            vae_tiling=os.environ.get('CATVTON_VAE_TILING', 'auto').strip().lower(),
        )

    def assets(self):
        return {**self.inference_assets(), **self.preparation_assets()}

    def inference_assets(self):
        return {
            'scheduler': self.base_dir / 'scheduler/scheduler_config.json',
            'unet_config': self.base_dir / 'unet/config.json',
            'unet_weights': self.base_dir / 'unet/diffusion_pytorch_model.fp16.safetensors',
            'vae_config': self.vae_dir / 'config.json',
            'vae_weights': self.vae_dir / 'diffusion_pytorch_model.safetensors',
            'attention_weights': self.attention_dir / 'model.safetensors',
        }

    def preparation_assets(self):
        return {
            'parser_config': self.parser_dir / 'config.json',
            'parser_weights': self.parser_dir / 'model.safetensors',
            'parser_preprocessor': self.parser_dir / 'preprocessor_config.json',
        }

    def missing(self, prepare_only=False, inference_only=False):
        assets = self.preparation_assets() if prepare_only else self.inference_assets() if inference_only else self.assets()
        missing = [name for name, path in assets.items() if not path.is_file() or path.stat().st_size == 0]
        deps = ('cv2', 'torch', 'transformers') if prepare_only else ('cv2', 'torch', 'diffusers', 'accelerate', 'safetensors') if inference_only else ('cv2', 'torch', 'diffusers', 'transformers', 'accelerate', 'safetensors')
        missing += [f'python:{name}' for name in deps if importlib.util.find_spec(name) is None]
        return missing

    def model_version(self):
        parts = [self.revision, self.preprocessing_version, self.precision, f'vae-fp32-tiling-{self.vae_tiling}', self.scheduler, str(self.steps), str(self.guidance_scale), str(self.eta)]
        for name, path in self.assets().items():
            stat = path.stat() if path.is_file() else None
            parts.append(f'{name}:{path}:{stat.st_size if stat else 0}:{stat.st_mtime_ns if stat else 0}')
        return hashlib.sha256('|'.join(parts).encode()).hexdigest()[:24]

import hashlib
import importlib.util
import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PREPROCESSING_VERSION = 'body25-lip20-v1'


def local_path(name, default):
    path = Path(os.environ.get(name) or default).expanduser()
    return path if path.is_absolute() else ROOT / path


@dataclass(frozen=True)
class Settings:
    source: Path
    seg: Path
    gmm: Path
    alias: Path
    parser: Path
    openpose: Path
    openpose_models: Path
    device: str = 'auto'
    precision: str = 'fp32'
    preprocessing_version: str = PREPROCESSING_VERSION
    revision: str = ''
    pose_timeout: int = 120
    width: int = 768
    height: int = 1024
    pose_backend: str = 'openpose'
    detector: Path | None = None
    wholebody: Path | None = None

    @classmethod
    def from_env(cls):
        weights = local_path('VITON_CHECKPOINT_DIR', 'models/VITON-HD/checkpoints')
        pose_backend = os.environ.get('VITON_POSE_BACKEND', 'openpose').lower()
        return cls(
            source=local_path('VITON_SOURCE_DIR', 'models/VITON-HD'),
            seg=local_path('VITON_SEG_CHECKPOINT', str(weights / 'seg_final.pth')),
            gmm=local_path('VITON_GMM_CHECKPOINT', str(weights / 'gmm_final.pth')),
            alias=local_path('VITON_ALIAS_CHECKPOINT', str(weights / 'alias_final.pth')),
            parser=local_path('VITON_PARSER_ONNX', '.runtime/viton-assets/lip-parser.onnx'),
            openpose=local_path('OPENPOSE_BIN', '.runtime/openpose/bin/OpenPoseDemo.exe'),
            openpose_models=local_path('OPENPOSE_MODEL_DIR', '.runtime/openpose/models'),
            device=os.environ.get('VITON_DEVICE', 'auto'), precision=os.environ.get('VITON_PRECISION', 'fp32'),
            revision=os.environ.get('VITON_MODEL_VERSION', ''),
            pose_timeout=max(5, min(600, int(os.environ.get('OPENPOSE_TIMEOUT_SECONDS', '120')))),
            pose_backend=pose_backend,
            detector=local_path('VITON_PERSON_DETECTOR', '.runtime/viton-assets/yolox_l.onnx'),
            wholebody=local_path('VITON_WHOLEBODY_ONNX', '.runtime/viton-assets/dwpose.onnx'),
            preprocessing_version='dwpose133-body25-lip20-v1' if pose_backend == 'dwpose' else PREPROCESSING_VERSION,
        )

    def assets(self):
        return {**self.inference_assets(), **self.preparation_assets()}

    def inference_assets(self):
        return {
            'networks': self.source / 'networks.py', 'datasets': self.source / 'datasets.py', 'utils': self.source / 'utils.py',
            'seg': self.seg, 'gmm': self.gmm, 'alias': self.alias,
        }

    def preparation_assets(self):
        if self.pose_backend == 'dwpose':
            return {'lip_parser': self.parser, 'person_detector': self.detector, 'wholebody_pose': self.wholebody}
        return {
            'lip_parser': self.parser, 'openpose_binary': self.openpose,
            'openpose_weights': self.openpose_models / 'pose/body_25/pose_iter_584000.caffemodel',
            'openpose_network': self.openpose_models / 'pose/body_25/pose_deploy.prototxt',
        }

    def missing(self, prepare_only=False, inference_only=False):
        assets = self.preparation_assets() if prepare_only else self.inference_assets() if inference_only else self.assets()
        missing = [name for name, path in assets.items() if not path.is_file() or path.stat().st_size == 0]
        dependencies = ('cv2', 'onnxruntime') if prepare_only else ('cv2', 'torch', 'torchvision') if inference_only else ('cv2', 'onnxruntime', 'torch', 'torchvision')
        missing += [f'python:{name}' for name in dependencies if importlib.util.find_spec(name) is None]
        if not inference_only:
            if self.pose_backend not in ('openpose', 'dwpose'):
                missing.append('config:VITON_POSE_BACKEND')
            elif self.pose_backend == 'dwpose' and importlib.util.find_spec('rtmlib') is None:
                missing.append('python:rtmlib')
        return missing

    def model_version(self):
        # Restart the service after replacing assets; the loaded networks stay immutable.
        parts = [self.revision, self.preprocessing_version, self.precision, self.pose_backend]
        for name, path in self.assets().items():
            stat = path.stat() if path.is_file() else None
            parts.append(f'{name}:{path}:{stat.st_size if stat else 0}:{stat.st_mtime_ns if stat else 0}')
        return hashlib.sha256('|'.join(parts).encode()).hexdigest()[:24]

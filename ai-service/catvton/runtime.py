import hashlib
import time
from collections import OrderedDict
from threading import RLock

from viton.errors import ModelUnavailable

from .masking import PreparedCatVtonPerson, SegFormerClothesParser
from .pipeline import CatVtonEngine


def accelerator():
    """Name the GPU stack: torch.cuda serves both NVIDIA CUDA and AMD ROCm builds."""
    try:
        import torch
        if not torch.cuda.is_available():
            return 'cpu'
        stack = f'rocm {torch.version.hip}' if torch.version.hip else f'cuda {torch.version.cuda}'
        return f'{torch.cuda.get_device_name(0)} ({stack})'
    except Exception:
        return 'unknown'


class CatVtonRuntime:
    engine_name = 'catvton'

    def __init__(self, settings):
        self.settings = settings
        self.preprocessor = SegFormerClothesParser(settings)
        self.engine = CatVtonEngine(settings)
        self.lock = RLock()
        self.cache = OrderedDict()
        self.version = settings.model_version()

    def status(self):
        missing = self.settings.missing()
        prep_missing = self.settings.missing(prepare_only=True)
        return {
            'status': 'ok', 'engine': self.engine_name, 'ready': not missing,
            'preprocessingReady': not prep_missing, 'modelLoaded': self.engine.loaded,
            'modelVersion': self.version, 'preprocessingVersion': self.settings.preprocessing_version,
            'missing': missing, 'device': str(self.engine.device or self.settings.device),
            'accelerator': accelerator(), 'offload': self.engine.offload if self.engine.loaded else self.settings.offload,
            'poseBackend': 'segformer-b2-clothes',
            'capabilities': {'supportedSlots': ['top', 'outer', 'bottom', 'dress'], 'maxGarments': 3, 'faceSwap': False,
                             'supportedFramings': ['full_body', 'half_body'], 'training': False},
        }

    def _ensure_unchanged(self):
        if self.settings.model_version() != self.version:
            raise ModelUnavailable('Tài nguyên model đã thay đổi. Khởi động lại AI service để nạp đúng phiên bản.')

    @staticmethod
    def _key(image):
        return hashlib.sha256(image.convert('RGB').tobytes() + str(image.size).encode()).hexdigest()

    def prepare(self, image, keep_background=True):
        with self.lock:
            self._ensure_unchanged()
            now = time.monotonic()
            self.cache = OrderedDict((key, item) for key, item in self.cache.items() if item[0] > now)
            key = (self._key(image), keep_background)
            if key in self.cache:
                self.cache.move_to_end(key)
                return self.cache[key][1]
            prepared = self.preprocessor.prepare(image, keep_background)
            for cache_key in (key, (self._key(prepared.person), True)):
                self.cache[cache_key] = (now + 900, prepared)
            while len(self.cache) > 8:
                self.cache.popitem(last=False)
            return prepared

    def render(self, person, garment, mask=None, slot='top'):
        with self.lock:
            self._ensure_unchanged()
            missing = self.settings.missing()
            if missing:
                raise ModelUnavailable('Thiếu tài nguyên CatVTON: ' + ', '.join(missing))
            prepared = self.prepare(person, keep_background=True)
            return self.engine.render(prepared, garment, mask, slot=slot), prepared.framing

    def render_items(self, person, items):
        order = {'bottom': 0, 'dress': 1, 'top': 2, 'outer': 3}
        ordered = sorted(items, key=lambda item: order.get(item['slot'], 2))
        with self.lock:
            self._ensure_unchanged()
            missing = self.settings.missing()
            if missing:
                raise ModelUnavailable('Thiếu tài nguyên CatVTON: ' + ', '.join(missing))
            base = self.prepare(person, keep_background=True)
            current = base.person
            for item in ordered:
                step_prepared = PreparedCatVtonPerson(
                    person=current,
                    labels=base.labels,
                    upper_mask=base.upper_mask,
                    framing=base.framing,
                )
                current = self.engine.render(step_prepared, item['garment'], item.get('mask'), slot=item['slot'])
            return current, base.framing or 'half_body'

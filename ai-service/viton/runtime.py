import hashlib
import time
from collections import OrderedDict
from threading import RLock

from .engine import VitonEngine
from .errors import ModelUnavailable
from .preprocessing import PersonPreprocessor


class VitonRuntime:
    engine_name = 'viton-hd'
    label = 'VITON-HD'

    def __init__(self, settings):
        self.settings = settings
        self.preprocessor = PersonPreprocessor(settings)
        self.engine = VitonEngine(settings)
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
            'poseBackend': self.settings.pose_backend,
            'capabilities': {'supportedSlots': ['top'], 'maxGarments': 1, 'faceSwap': False,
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
            # A prepared PNG can be submitted directly from Step 1, without running OpenPose twice.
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

    def render(self, person, garment, mask=None):
        with self.lock:
            self._ensure_unchanged()
            missing = self.settings.missing()
            if missing:
                raise ModelUnavailable(f'Thiếu tài nguyên {self.label}: ' + ', '.join(missing))
            prepared = self.prepare(person, keep_background=True)
            return self.engine.render(prepared, garment, mask), prepared.framing

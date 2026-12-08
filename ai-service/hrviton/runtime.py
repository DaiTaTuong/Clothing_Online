from viton.runtime import VitonRuntime

from .engine import HrVitonEngine


class HrVitonRuntime(VitonRuntime):
    """Same person preparation and cache as VITON-HD; HR-VITON networks for the try-on."""
    engine_name = 'hr-viton'
    label = 'HR-VITON'

    def __init__(self, settings):
        super().__init__(settings)
        self.engine = HrVitonEngine(settings)

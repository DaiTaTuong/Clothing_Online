class InputError(ValueError):
    """The submitted image or garment is incompatible with VITON-HD."""


class ModelUnavailable(RuntimeError):
    """A required model asset, dependency or device is unavailable."""

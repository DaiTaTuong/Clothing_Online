import json
import os
from dataclasses import dataclass, fields
from pathlib import Path

from viton.config import Settings, local_path


def installed_version(weights):
    """Model version written by scripts/hrviton/pipeline.py install, or '' without one."""
    try:
        return str(json.loads((weights / 'model.json').read_text(encoding='utf-8')).get('version', ''))
    except (OSError, ValueError, AttributeError):
        return ''


@dataclass(frozen=True)
class HrVitonSettings(Settings):
    """HR-VITON weights on top of the VITON-HD person preparation (BODY_25 + LIP20, 768 x 1024)."""
    tocg: Path | None = None
    gen: Path | None = None
    fine_width: int = 384
    fine_height: int = 512

    @classmethod
    def from_env(cls):
        base = Settings.from_env()
        weights = local_path('HRVITON_CHECKPOINT_DIR', 'models/HR-VITON/checkpoints')
        values = {field.name: getattr(base, field.name) for field in fields(Settings)}
        values.update(
            source=local_path('HRVITON_SOURCE_DIR', 'models/HR-VITON'),
            tocg=local_path('HRVITON_TOCG_CHECKPOINT', str(weights / 'tocg_final.pth')),
            gen=local_path('HRVITON_GEN_CHECKPOINT', str(weights / 'gen_model_final.pth')),
            revision=os.environ.get('HRVITON_MODEL_VERSION') or installed_version(weights),
            # The generator was trained at 384 x 512; the condition generator always runs at 192 x 256.
            fine_width=int(os.environ.get('HRVITON_FINE_WIDTH', '384')),
            fine_height=int(os.environ.get('HRVITON_FINE_HEIGHT', '512')),
        )
        return cls(**values)

    def inference_assets(self):
        return {
            'networks': self.source / 'networks.py', 'network_generator': self.source / 'network_generator.py',
            'dataset': self.source / 'cp_dataset_test.py', 'parse_agnostic': self.source / 'get_parse_agnostic.py',
            'tocg': self.tocg, 'gen': self.gen,
        }

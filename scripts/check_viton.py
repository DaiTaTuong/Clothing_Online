"""Check local pretrained inference assets. Does not download or train anything."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'ai-service'))
from app import runtime

status = runtime.status()
status['assets'] = {name: str(path) for name, path in runtime.settings.assets().items()}
print(json.dumps(status, indent=2, ensure_ascii=False))
raise SystemExit(0 if status['ready'] else 1)

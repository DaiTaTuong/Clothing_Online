"""Download only pinned VTON assets; no tokens or paid services required."""
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
root = Path(__file__).resolve().parents[1]
os.environ.setdefault("HF_HOME", str(root / ".runtime/huggingface"))
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
sys.path.insert(0, str(root / "ai-service"))
from vton.assets import SPECS, ensure_assets
def download(group):
    print(f"Downloading {group}...", flush=True)
    path = ensure_assets(group)
    print(f"READY: {group}: {path}", flush=True)
with ThreadPoolExecutor(max_workers=3) as executor:
    list(executor.map(download, SPECS))

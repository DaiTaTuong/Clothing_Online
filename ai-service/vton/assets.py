"""Pinned public weights, downloaded to local folders (Windows symlink-free)."""
import os
from pathlib import Path
from huggingface_hub import hf_hub_download

ROOT = Path(__file__).resolve().parents[2]
MODELS = ROOT / ".runtime" / "vton-models"
BASE = "stable-diffusion-v1-5/stable-diffusion-inpainting"
BASE_REVISION = "8a4288a76071f7280aedbdb3253bdb9e9d5d84bb"
VAE = "stabilityai/sd-vae-ft-mse"
VAE_REVISION = "31f26fdeee1355a5c34592e401dd41e45d25a493"
ATTENTION = "zhengchong/CatVTON"
ATTENTION_REVISION = "2969fcf85fe62f2036605716f0b56f0b81d01d79"
PARSER = "mattmdjaga/segformer_b2_clothes"
PARSER_REVISION = "584abc1e1d260e23c0fc627c5217a09b2b461046"
SPECS = {
    "base": (BASE, BASE_REVISION, ["unet/config.json", "unet/diffusion_pytorch_model.fp16.safetensors", "scheduler/scheduler_config.json"]),
    "vae": (VAE, VAE_REVISION, ["config.json", "diffusion_pytorch_model.safetensors"]),
    "attention": (ATTENTION, ATTENTION_REVISION, ["mix-48k-1024/attention/model.safetensors"]),
    "parser": (PARSER, PARSER_REVISION, ["config.json", "preprocessor_config.json", "model.safetensors"]),
}


def ensure_assets(group):
    repo, revision, files = SPECS[group]
    directory = MODELS / group
    for file in files:
        if not (directory / file).exists():
            hf_hub_download(repo, file, revision=revision, token=False, local_dir=directory)
    return directory

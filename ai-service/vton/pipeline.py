"""CatVTON concatenation architecture with sequential CFG for a 6 GB GPU.

Algorithm/checkpoint layout: Zheng-Chong/CatVTON (ICLR 2025), CC BY-NC-SA 4.0.
Reference: HF Space zhengchong/CatVTON, revision
24a6952918a8c6168b89ae32ad61e7e447e3987b, model/pipeline.py and model/utils.py.
This implementation omits text conditioning and feeds the actual garment image.
"""
import gc
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
os.environ.setdefault("HF_HOME", str(ROOT / ".runtime" / "huggingface"))
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")

import numpy as np
import torch
from diffusers import AutoencoderKL, DDIMScheduler, UNet2DConditionModel
from diffusers.models.attention_processor import AttnProcessor2_0
from PIL import Image, ImageFilter, ImageOps
from safetensors.torch import load_file

from .assets import BASE, BASE_REVISION, ATTENTION_REVISION, ensure_assets


class SkipCrossAttention(torch.nn.Module):
    def __call__(self, attn, hidden_states, *args, **kwargs):
        return hidden_states


def image_tensor(image):
    array = np.asarray(image.convert("RGB"), dtype=np.float32) / 127.5 - 1
    return torch.from_numpy(array.copy()).permute(2, 0, 1).unsqueeze(0)


def tensor_image(tensor):
    array = ((tensor.detach().float().cpu().clamp(-1, 1) + 1) * 127.5)
    return Image.fromarray(array[0].permute(1, 2, 0).numpy().round().astype(np.uint8))


class CatVTON:
    def __init__(self, adapter=None, device="cuda"):
        if device == "cuda" and not torch.cuda.is_available():
            raise RuntimeError("CatVTON needs CUDA in this configuration; fallback is not an AI result.")
        self.device = torch.device(device)
        self.dtype = torch.float16 if device == "cuda" else torch.float32
        base_dir, vae_dir, attention_dir = [ensure_assets(group) for group in ("base", "vae", "attention")]
        self.scheduler = DDIMScheduler.from_pretrained(base_dir, subfolder="scheduler")
        self.vae = AutoencoderKL.from_pretrained(vae_dir, use_safetensors=True)
        self.vae.requires_grad_(False).eval()
        self.vae.enable_slicing()
        self.vae.enable_tiling()
        self.unet = UNet2DConditionModel.from_pretrained(base_dir, subfolder="unet", variant="fp16", torch_dtype=self.dtype, use_safetensors=True)
        processors = {name: AttnProcessor2_0() if name.endswith("attn1.processor") else SkipCrossAttention() for name in self.unet.attn_processors}
        self.unet.set_attn_processor(processors)
        checkpoint = attention_dir / "mix-48k-1024/attention/model.safetensors"
        weights = load_file(checkpoint)
        # Upstream safetensors stores the root attention entries (0,8,16,...) only;
        # its ModuleList includes descendants and processor modules. Map roots in
        # order instead of relying on a diffusers-version-dependent child count.
        prefixes = sorted({key.split('.')[0] for key in weights}, key=int)
        attention_modules = [module for name, module in self.unet.named_modules() if name.endswith(".attn1")]
        if len(prefixes) != len(attention_modules):
            raise ValueError("CatVTON attention count does not match the base UNet")
        for prefix, module in zip(prefixes, attention_modules):
            state = {key[len(prefix) + 1:]: value for key, value in weights.items() if key.startswith(prefix + '.')}
            module.load_state_dict(state, strict=True)
        self.unet.requires_grad_(False).eval()
        del attention_modules, weights
        self.adapter = None
        if adapter:
            from peft import PeftModel
            adapter = Path(adapter)
            metadata = json.loads((adapter / "experiment.json").read_text(encoding="utf-8"))
            if metadata.get("architecture") != "catvton-concat-v1" or metadata.get("attention_revision") != ATTENTION_REVISION:
                raise ValueError("Adapter is not compatible with this CatVTON base/checkpoint.")
            self.unet = PeftModel.from_pretrained(self.unet, str(adapter), is_trainable=False)
            self.adapter = str(adapter)

    def offload(self):
        self.unet.to("cpu")
        self.vae.to("cpu")
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    @torch.no_grad()
    def encode(self, images):
        self.unet.to("cpu")
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
        self.vae.to(self.device)
        outputs = []
        for image in images:
            value = image.to(self.device, dtype=torch.float32)
            outputs.append((self.vae.encode(value).latent_dist.mode() * self.vae.config.scaling_factor).cpu())
        self.vae.to("cpu")
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
        return outputs

    @torch.no_grad()
    def prepare(self, person, garment, mask, width, height):
        if width % 8 or height % 8:
            raise ValueError("Width and height must be divisible by 8.")
        person = ImageOps.fit(person.convert("RGB"), (width, height))
        garment = ImageOps.pad(garment.convert("RGB"), (width, height), color="white")
        mask = mask.convert("L").resize((width, height), Image.Resampling.NEAREST)
        person_t, garment_t = image_tensor(person), image_tensor(garment)
        mask_t = torch.from_numpy((np.asarray(mask) > 127).astype(np.float32)).unsqueeze(0).unsqueeze(0)
        original, masked, condition = self.encode([person_t, person_t * (mask_t < .5), garment_t])
        latent_mask = torch.nn.functional.interpolate(mask_t, size=masked.shape[-2:], mode="nearest")
        return {"target": original, "masked": masked, "condition": condition, "mask": latent_mask}

    @torch.inference_mode()
    def generate(self, person, garment, mask, width=384, height=512, steps=30, guidance=2.5, seed=42, progress=None):
        cache = self.prepare(person, garment, mask, width, height)
        self.unet.to(self.device)
        self.unet.eval()
        masked, condition, latent_mask = [cache[key].to(self.device, dtype=self.dtype) for key in ("masked", "condition", "mask")]
        known = torch.cat([masked, condition], dim=-2)
        known_uncond = torch.cat([masked, torch.zeros_like(condition)], dim=-2)
        combined_mask = torch.cat([latent_mask, torch.zeros_like(latent_mask)], dim=-2)
        generator = torch.Generator(device=self.device).manual_seed(seed)
        latent = torch.randn(known.shape, device=self.device, dtype=self.dtype, generator=generator)
        self.scheduler.set_timesteps(steps, device=self.device)
        latent *= self.scheduler.init_noise_sigma
        for index, timestep in enumerate(self.scheduler.timesteps):
            scaled = self.scheduler.scale_model_input(latent, timestep)
            def predict(context):
                model_input = torch.cat([scaled, combined_mask, context], dim=1)
                return self.unet(model_input, timestep, encoder_hidden_states=None, return_dict=False)[0]
            conditional = predict(known)
            if guidance > 1:
                unconditional = predict(known_uncond)
                prediction = unconditional + guidance * (conditional - unconditional)
            else:
                prediction = conditional
            latent = self.scheduler.step(prediction, timestep, latent, eta=1.0, generator=generator).prev_sample
            if progress:
                progress(index + 1, steps)
        result_latent = latent.chunk(2, dim=-2)[0].float().cpu()
        self.unet.to("cpu")
        del latent, known, known_uncond, masked, condition, latent_mask, combined_mask, conditional, prediction
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
        self.vae.to(self.device)
        decoded = self.vae.decode(result_latent.to(self.device) / self.vae.config.scaling_factor).sample
        result = tensor_image(decoded)
        self.vae.to("cpu")
        # Preserve the person's face/background outside the editable clothing area.
        original = ImageOps.fit(person.convert("RGB"), (width, height))
        blend_mask = mask.convert("L").resize((width, height)).filter(ImageFilter.GaussianBlur(2))
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
        return Image.composite(result, original, blend_mask)

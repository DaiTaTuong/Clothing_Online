"""Lazy, serialized VTON runtime used by the existing FastAPI service."""
import asyncio
import os
from pathlib import Path
from PIL import Image

_lock = asyncio.Lock()
_model = None
_masker = None


def configured_adapter():
    return os.environ.get("VTON_LORA_DIR", str(Path(__file__).resolve().parents[1] / "weights/catvton-lora-demo"))


def status():
    adapter = configured_adapter()
    return {"configured": os.environ.get("VTON_ENGINE") == "catvton", "loaded": _model is not None,
            "lora_loaded": bool(_model is not None and _model.adapter), "adapter_present": bool(adapter and (Path(adapter) / "adapter_model.safetensors").exists()),
            "supported_slots": ["top", "outer"], "max_garments": 1}


def _render(person, garment, slot):
    global _model, _masker
    from .pipeline import CatVTON
    from .masking import ClothesMasker
    import torch
    torch.set_num_threads(4)
    if _model is None:
        adapter = configured_adapter()
        adapter_path = Path(adapter) if adapter else None
        if adapter_path and not (adapter_path / "adapter_model.safetensors").exists():
            raise RuntimeError(f"Chưa tìm thấy adapter CatVTON tại {adapter_path}. Chạy train hoặc đặt VTON_LORA_DIR rỗng để dùng pretrained.")
        _model = CatVTON(adapter=adapter_path)
    if _masker is None:
        _masker = ClothesMasker()
    width, height = int(os.environ.get("VTON_WIDTH", "384")), int(os.environ.get("VTON_HEIGHT", "512"))
    mask = _masker.mask(person, slot)
    rgba = garment.convert("RGBA")
    clean_garment = Image.new("RGB", rgba.size, "white")
    clean_garment.paste(rgba, mask=rgba.getchannel("A"))
    output = _model.generate(person, clean_garment, mask, width=width, height=height,
                             steps=int(os.environ.get("VTON_STEPS", "25")), seed=42)
    warnings = [f"CatVTON sinh ảnh {width}×{height}; đây là bản thử nghiệm một áo, chưa bảo đảm chất lượng hoặc độ vừa size."]
    if _model.adapter:
        warnings.append("LoRA hiện được train ngắn để kiểm chứng pipeline, chưa phải model hội tụ.")
    return output.resize(person.size, Image.Resampling.LANCZOS), "catvton-lora-smoke" if _model.adapter else "catvton-pretrained", warnings


async def render(person, garments):
    if len(garments) != 1 or garments[0][0].slot not in ("top", "outer"):
        raise ValueError("Demo CatVTON hiện hỗ trợ một áo hoặc áo khoác mỗi lượt. Hãy bỏ quần/đầm và chỉ chọn một món.")
    item, garment = garments[0]
    async with _lock:
        try:
            return await asyncio.to_thread(_render, person, garment, item.slot)
        finally:
            if _model is not None:
                _model.offload()

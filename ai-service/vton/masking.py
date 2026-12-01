"""Local semantic clothes masks; no remote image upload or hand-drawn rectangle."""
import numpy as np
import torch
from PIL import Image, ImageFilter
from transformers import SegformerForSemanticSegmentation, SegformerImageProcessor
from .assets import ensure_assets


class ClothesMasker:
    def __init__(self):
        model_id = ensure_assets("parser")
        self.processor = SegformerImageProcessor.from_pretrained(model_id)
        self.model = SegformerForSemanticSegmentation.from_pretrained(model_id).eval()
        self.model.requires_grad_(False)

    @torch.inference_mode()
    def mask(self, image, slot="top"):
        labels_by_slot = {"top": [4, 7], "outer": [4, 7], "bottom": [5, 6], "dress": [4, 5, 6, 7]}
        if slot not in labels_by_slot:
            raise ValueError("Unsupported garment slot")
        image = image.convert("RGB")
        inputs = self.processor(images=image, return_tensors="pt")
        logits = self.model(**inputs).logits
        labels = torch.nn.functional.interpolate(logits, size=(image.height, image.width), mode="bilinear", align_corners=False).argmax(1)[0].numpy()
        editable = np.isin(labels, labels_by_slot[slot])
        if editable.mean() < .01:
            raise ValueError("Không nhận diện được vùng trang phục cần thay. Hãy chọn ảnh rõ thân người hoặc cung cấp mask.")
        radius = max(3, int(image.width / 60) | 1)
        mask = Image.fromarray((editable * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(radius))
        # Never replace the face or hair, even after dilation.
        mask_array = np.asarray(mask).copy()
        mask_array[np.isin(labels, [1, 2, 3, 11])] = 0
        return Image.fromarray(mask_array)

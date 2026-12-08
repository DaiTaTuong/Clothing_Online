"""Local SegFormer-B2 clothes parser and slot-aware mask builder for CatVTON."""
from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image, ImageFilter

from viton.errors import InputError, ModelUnavailable
from viton.images import normalize_person

# segformer_b2_clothes label IDs
BG = 0
HAT = 1
HAIR = 2
SUNGLASSES = 3
UPPER_CLOTHES = 4
SKIRT = 5
PANTS = 6
DRESS = 7
BELT = 8
LEFT_SHOE = 9
RIGHT_SHOE = 10
FACE = 11
LEFT_LEG = 12
RIGHT_LEG = 13
LEFT_ARM = 14
RIGHT_ARM = 15
BAG = 16
SCARF = 17

PROTECT_HEAD = (HAT, HAIR, SUNGLASSES, FACE)
SHOES = (LEFT_SHOE, RIGHT_SHOE)
LEG_LABELS = (LEFT_LEG, RIGHT_LEG, LEFT_SHOE, RIGHT_SHOE)
LOWER_LABELS = (PANTS, SKIRT, BELT, LEFT_LEG, RIGHT_LEG)


@dataclass
class PreparedCatVtonPerson:
    person: Image.Image
    labels: np.ndarray
    upper_mask: Image.Image
    framing: str


def _trim_hands(arm_mask, keep_top_ratio=0.78):
    ys = np.where(arm_mask > 0)[0]
    if len(ys) < 20:
        return arm_mask
    y_min, y_max = int(ys.min()), int(ys.max())
    cutoff = y_min + int((y_max - y_min) * keep_top_ratio)
    trimmed = arm_mask.copy()
    trimmed[cutoff:, :] = 0
    return trimmed


def build_slot_mask(labels, slot='top'):
    slot = (slot or 'top').lower()
    protect_head = np.isin(labels, PROTECT_HEAD).astype(np.uint8)
    protect_head = cv2.dilate(protect_head, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)), iterations=1)
    protect_shoes = np.isin(labels, SHOES).astype(np.uint8)
    protect_shoes = cv2.dilate(protect_shoes, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)), iterations=1)

    close_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))

    if slot in ('top', 'outer'):
        left_arm = _trim_hands((labels == LEFT_ARM).astype(np.uint8))
        right_arm = _trim_hands((labels == RIGHT_ARM).astype(np.uint8))
        hands = ((labels == LEFT_ARM) | (labels == RIGHT_ARM)).astype(np.uint8)
        hands[(left_arm > 0) | (right_arm > 0)] = 0

        torso = np.isin(labels, (UPPER_CLOTHES, SCARF)).astype(np.uint8)
        region = np.clip(torso + left_arm + right_arm, 0, 1).astype(np.uint8)
        if region.mean() < 0.015:
            region = np.clip(np.isin(labels, (UPPER_CLOTHES, DRESS)).astype(np.uint8) + left_arm + right_arm, 0, 1).astype(np.uint8)
        if region.mean() < 0.01:
            raise InputError('Không nhận diện được vùng thân trên của người trong ảnh. Hãy chọn ảnh rõ vai và thân trên.')
        dilate_size = 17 if slot == 'outer' else 15
        mask = cv2.morphologyEx(region, cv2.MORPH_CLOSE, close_k)
        mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (dilate_size, dilate_size)), iterations=1)
        mask[protect_head > 0] = 0
        if hands.any():
            protect_hands = cv2.dilate(hands, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)), iterations=1)
            mask[protect_hands > 0] = 0
        lower = np.isin(labels, LOWER_LABELS + SHOES).astype(np.uint8)
        lower_inner = cv2.erode(lower, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)), iterations=1)
        mask[lower_inner > 0] = 0

    elif slot == 'bottom':
        region = np.isin(labels, (PANTS, SKIRT, BELT, LEFT_LEG, RIGHT_LEG)).astype(np.uint8)
        if region.mean() < 0.015:
            region = np.isin(labels, (PANTS, SKIRT, DRESS, LEFT_LEG, RIGHT_LEG)).astype(np.uint8)
        if region.mean() < 0.015:
            raise InputError('Ảnh không thấy rõ phần thân dưới để thử quần/váy. Hãy dùng ảnh toàn thân.')
        mask = cv2.morphologyEx(region, cv2.MORPH_CLOSE, close_k)
        mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)), iterations=1)
        mask[protect_head > 0] = 0
        mask[protect_shoes > 0] = 0
        upper = np.isin(labels, (UPPER_CLOTHES,)).astype(np.uint8)
        upper_inner = cv2.erode(upper, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)), iterations=1)
        mask[upper_inner > 0] = 0

    elif slot == 'dress':
        left_arm = _trim_hands((labels == LEFT_ARM).astype(np.uint8))
        right_arm = _trim_hands((labels == RIGHT_ARM).astype(np.uint8))
        hands = ((labels == LEFT_ARM) | (labels == RIGHT_ARM)).astype(np.uint8)
        hands[(left_arm > 0) | (right_arm > 0)] = 0
        region = np.clip(np.isin(labels, (UPPER_CLOTHES, DRESS, PANTS, SKIRT, BELT)).astype(np.uint8) + left_arm + right_arm, 0, 1).astype(np.uint8)
        if region.mean() < 0.02:
            raise InputError('Không nhận diện đủ vùng cơ thể để thử đầm. Hãy chọn ảnh rõ thân người.')
        mask = cv2.morphologyEx(region, cv2.MORPH_CLOSE, close_k)
        mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)), iterations=1)
        mask[protect_head > 0] = 0
        mask[protect_shoes > 0] = 0
        if hands.any():
            protect_hands = cv2.dilate(hands, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)), iterations=1)
            mask[protect_hands > 0] = 0

    else:
        raise InputError(f'Loại trang phục không được hỗ trợ: {slot}')

    return Image.fromarray((mask * 255).astype(np.uint8), mode='L').filter(ImageFilter.GaussianBlur(radius=3))


class SegFormerClothesParser:
    def __init__(self, settings):
        self.settings = settings
        self.processor = None
        self.model = None

    def _load(self):
        if self.model is not None:
            return
        missing = self.settings.missing(prepare_only=True)
        if missing:
            raise ModelUnavailable('Thiếu bộ phân vùng SegFormer: ' + ', '.join(missing))
        from transformers import AutoImageProcessor, SegformerForSemanticSegmentation
        self.processor = AutoImageProcessor.from_pretrained(str(self.settings.parser_dir), local_files_only=True)
        self.model = SegformerForSemanticSegmentation.from_pretrained(str(self.settings.parser_dir), local_files_only=True)
        self.model.eval().requires_grad_(False)

    def parse_labels(self, person):
        import torch
        import torch.nn.functional as F
        self._load()
        inputs = self.processor(images=person, return_tensors='pt')
        with torch.inference_mode():
            outputs = self.model(**inputs)
            logits = F.interpolate(outputs.logits, size=(person.height, person.width), mode='bilinear', align_corners=False)
            return logits.argmax(dim=1)[0].cpu().numpy().astype(np.uint8)

    def prepare(self, image, keep_background=True):
        person = normalize_person(image, (self.settings.width, self.settings.height))
        labels = self.parse_labels(person)
        person_ratio = float((labels != BG).mean())
        if person_ratio < 0.04:
            raise InputError('Không phát hiện rõ người trong ảnh. Hãy chụp gần hơn và đủ sáng.')
        if float(np.isin(labels, (FACE, HAIR)).mean()) < 0.002:
            raise InputError('Ảnh cần thấy rõ khuôn mặt và phần đầu.')
        upper_mask = build_slot_mask(labels, 'top')
        framing = 'full_body' if float(np.isin(labels, LEG_LABELS).mean()) > 0.015 else 'half_body'
        if not keep_background:
            fg = (labels != BG).astype(np.uint8)
            fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
            rgb = np.where(fg[:, :, None] > 0, np.asarray(person), 255).astype(np.uint8)
            person = Image.fromarray(rgb)
        return PreparedCatVtonPerson(person=person, labels=labels, upper_mask=upper_mask, framing=framing)

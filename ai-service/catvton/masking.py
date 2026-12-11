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


def _split_arm_and_hand(arm_mask, torso_mask=None, keep_ratio=0.72):
    """Separate proximal arm (sleeve area) from distal hand regardless of arm pose."""
    ys, xs = np.where(arm_mask > 0)
    if len(ys) < 20:
        return arm_mask.copy(), np.zeros_like(arm_mask)

    # Prefer shoulder/torso attachment anchor so raised or akimbo arms still protect hands accurately.
    anchor = None
    if torso_mask is not None and torso_mask.any():
        torso_near = cv2.dilate(torso_mask.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)), iterations=1)
        contact = (arm_mask > 0) & (torso_near > 0)
        cy, cx = np.where(contact)
        if len(cy) >= 5:
            anchor = (float(cy.mean()), float(cx.mean()))

    if anchor is not None:
        dists = np.hypot(ys.astype(np.float32) - anchor[0], xs.astype(np.float32) - anchor[1])
        d_min, d_max = float(dists.min()), float(dists.max())
        if d_max - d_min >= 12.0:
            cutoff = d_min + (d_max - d_min) * keep_ratio
            proximal = np.zeros_like(arm_mask)
            hand = np.zeros_like(arm_mask)
            is_hand = dists >= cutoff
            proximal[ys[~is_hand], xs[~is_hand]] = 1
            hand[ys[is_hand], xs[is_hand]] = 1
            return proximal, hand

    # Fallback: vertical trim when shoulder contact is occluded.
    y_min, y_max = int(ys.min()), int(ys.max())
    cutoff = y_min + int((y_max - y_min) * keep_ratio)
    proximal = arm_mask.copy()
    proximal[cutoff:, :] = 0
    hand = arm_mask.copy()
    hand[:cutoff, :] = 0
    return proximal, hand


def estimate_dress_length(cloth_mask, long_ratio=1.45):
    """Classify a dress garment mask as 'short' (mini/above-knee) or 'long' (midi/maxi)."""
    if cloth_mask is None:
        return 'long'
    arr = np.asarray(cloth_mask)
    ys, xs = np.where(arr > 127)
    if len(ys) < 20:
        return 'long'
    height = int(ys.max() - ys.min() + 1)
    width = max(1, int(xs.max() - xs.min() + 1))
    return 'long' if (height / width) >= long_ratio else 'short'


def _trim_lower_legs(leg_mask, keep_top_ratio=0.42):
    """Keep only upper thigh/knee portion for short dresses and protect lower calves."""
    ys = np.where(leg_mask > 0)[0]
    if len(ys) < 20:
        return leg_mask.copy(), np.zeros_like(leg_mask)
    y_min, y_max = int(ys.min()), int(ys.max())
    cutoff = y_min + int((y_max - y_min) * keep_top_ratio)
    upper = leg_mask.copy()
    upper[cutoff:, :] = 0
    lower = leg_mask.copy()
    lower[:cutoff, :] = 0
    return upper, lower


def build_slot_mask_pair(labels, slot='top', dress_length='long'):
    """Return (binary_inpaint_mask, binary_protect_mask) as crisp uint8 PIL 'L' images."""
    slot = (slot or 'top').lower()
    protect_head = np.isin(labels, PROTECT_HEAD).astype(np.uint8)
    protect_head = cv2.dilate(protect_head, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)), iterations=1)
    protect_shoes = np.isin(labels, SHOES).astype(np.uint8)
    protect_shoes = cv2.dilate(protect_shoes, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)), iterations=1)

    close_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
    hard_protect = protect_head.copy()

    if slot in ('top', 'outer'):
        torso = np.isin(labels, (UPPER_CLOTHES, SCARF)).astype(np.uint8)
        if torso.mean() < 0.015:
            torso = np.isin(labels, (UPPER_CLOTHES, DRESS, SCARF)).astype(np.uint8)
        left_arm, left_hand = _split_arm_and_hand((labels == LEFT_ARM).astype(np.uint8), torso)
        right_arm, right_hand = _split_arm_and_hand((labels == RIGHT_ARM).astype(np.uint8), torso)
        hands = np.clip(left_hand + right_hand, 0, 1).astype(np.uint8)

        region = np.clip(torso + left_arm + right_arm, 0, 1).astype(np.uint8)
        if region.mean() < 0.01:
            raise InputError('Không nhận diện được vùng thân trên của người trong ảnh. Hãy chọn ảnh rõ vai và thân trên.')
        dilate_size = 17 if slot == 'outer' else 15
        mask = cv2.morphologyEx(region, cv2.MORPH_CLOSE, close_k)
        mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (dilate_size, dilate_size)), iterations=1)
        if hands.any():
            protect_hands = cv2.dilate(hands, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)), iterations=1)
            hard_protect = np.clip(hard_protect + protect_hands, 0, 1).astype(np.uint8)
        lower = np.isin(labels, LOWER_LABELS + SHOES).astype(np.uint8)
        lower_inner = cv2.erode(lower, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)), iterations=1)
        mask[hard_protect > 0] = 0
        mask[lower_inner > 0] = 0

    elif slot == 'bottom':
        region = np.isin(labels, (PANTS, SKIRT, BELT, LEFT_LEG, RIGHT_LEG)).astype(np.uint8)
        if region.mean() < 0.015:
            region = np.isin(labels, (PANTS, SKIRT, DRESS, LEFT_LEG, RIGHT_LEG)).astype(np.uint8)
        if region.mean() < 0.015:
            raise InputError('Ảnh không thấy rõ phần thân dưới để thử quần/váy. Hãy dùng ảnh toàn thân.')
        mask = cv2.morphologyEx(region, cv2.MORPH_CLOSE, close_k)
        mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)), iterations=1)
        hard_protect = np.clip(hard_protect + protect_shoes, 0, 1).astype(np.uint8)
        upper = np.isin(labels, (UPPER_CLOTHES,)).astype(np.uint8)
        upper_inner = cv2.erode(upper, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)), iterations=1)
        mask[hard_protect > 0] = 0
        mask[upper_inner > 0] = 0

    elif slot == 'dress':
        upper_torso = np.isin(labels, (UPPER_CLOTHES, DRESS, SCARF)).astype(np.uint8)
        legs = np.isin(labels, (LEFT_LEG, RIGHT_LEG)).astype(np.uint8)
        protect_calves = np.zeros_like(legs)
        if dress_length == 'short':
            upper_legs, protect_calves = _trim_lower_legs(legs, keep_top_ratio=0.42)
            lower_body = np.clip(np.isin(labels, (PANTS, SKIRT, BELT, DRESS)).astype(np.uint8) + upper_legs, 0, 1).astype(np.uint8)
        else:
            lower_body = np.isin(labels, (PANTS, SKIRT, BELT, DRESS, LEFT_LEG, RIGHT_LEG)).astype(np.uint8)

        torso = np.clip(upper_torso + lower_body, 0, 1).astype(np.uint8)
        left_arm, left_hand = _split_arm_and_hand((labels == LEFT_ARM).astype(np.uint8), upper_torso if upper_torso.any() else torso)
        right_arm, right_hand = _split_arm_and_hand((labels == RIGHT_ARM).astype(np.uint8), upper_torso if upper_torso.any() else torso)
        hands = np.clip(left_hand + right_hand, 0, 1).astype(np.uint8)

        # Fill the gap between legs so dresses drape naturally without splitting into two pant legs.
        skirt_envelope = lower_body.copy()
        if skirt_envelope.any():
            contours, _ = cv2.findContours(skirt_envelope, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            if contours:
                all_pts = np.vstack(contours)
                hull = cv2.convexHull(all_pts)
                cv2.fillConvexPoly(skirt_envelope, hull, 1)
            dilate_skirt = 17 if dress_length == 'short' else 23
            skirt_envelope = cv2.dilate(
                skirt_envelope,
                cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (dilate_skirt, dilate_skirt)),
                iterations=1,
            )

        region = np.clip(torso + skirt_envelope + left_arm + right_arm, 0, 1).astype(np.uint8)
        if region.mean() < 0.02:
            raise InputError('Không nhận diện đủ vùng cơ thể để thử đầm. Hãy chọn ảnh rõ thân người.')
        mask = cv2.morphologyEx(region, cv2.MORPH_CLOSE, close_k)
        mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17)), iterations=1)
        hard_protect = np.clip(hard_protect + protect_shoes, 0, 1).astype(np.uint8)
        if protect_calves.any():
            hard_protect = np.clip(hard_protect + protect_calves, 0, 1).astype(np.uint8)
        if hands.any():
            protect_hands = cv2.dilate(hands, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)), iterations=1)
            hard_protect = np.clip(hard_protect + protect_hands, 0, 1).astype(np.uint8)
        mask[hard_protect > 0] = 0

    else:
        raise InputError(f'Loại trang phục không được hỗ trợ: {slot}')

    return (
        Image.fromarray((mask * 255).astype(np.uint8), mode='L'),
        Image.fromarray((hard_protect * 255).astype(np.uint8), mode='L'),
    )


def build_slot_mask(labels, slot='top'):
    mask, _ = build_slot_mask_pair(labels, slot=slot)
    return mask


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

"""DensePose part maps for HR-VITON: a real DensePose model when installed, else an approximation.

HR-VITON conditions on detectron2 DensePose renders: the fine segmentation index I (0-24)
coloured with OpenCV's parula map at I * 255 / 24, background black.

DensePoseModel runs detectron2's R50-FPN DensePose (DeepLab head) exported to TorchScript
(models/densepose/densepose_r50_fpn_dl.torchscript), which needs only torch and torchvision.
Without it, part_index draws an approximation from the LIP20 parse and BODY_25 keypoints: each body
pixel of the parse is given the part of the nearest bone (shoulder-elbow, elbow-wrist, ...). Front
and back faces of a limb are not separated: every limb gets the index the Zalando test renders use
most for a front-facing person. LIP has no neck and its clothes hide the body outline, so the
approximation leaves the neck and the sleeves less clear than the real model.
"""
import threading

import cv2
import numpy as np
from PIL import Image

HEAD_LABELS = (1, 2, 4, 13)            # hat, hair, sunglasses, face
ARM_LABELS = (3, 14, 15)               # glove, left arm, right arm
LEG_LABELS = (8, 16, 17, 18, 19)       # socks, legs, shoes
TORSO = 2
HEAD_RIGHT, HEAD_LEFT = 23, 24
# DensePose index, BODY_25 joint a, joint b. "Right" is the person's right (BODY_25 2/3/4, 9/10/11).
ARM_BONES = ((16, 2, 3), (22, 3, 4), (15, 5, 6), (21, 6, 7))
LEG_BONES = ((9, 9, 10), (13, 10, 11), (10, 12, 13), (14, 13, 14))
# Hands and feet continue past the wrist/ankle: (index, joint, previous joint, length factor).
HANDS = ((3, 4, 3, .45), (4, 7, 6, .45))
# DensePose arm parts (front and back, hands 3/4 excluded) per side: (upper arm, lower arm).
ARM_SIDES = (((15, 17), (19, 21)), ((16, 18), (20, 22)))
FEET = ((6, 11, 10, .3), (5, 14, 13, .3))
PALETTE = cv2.applyColorMap(np.array([[round(i * 255 / 24) for i in range(25)]], np.uint8),
                            cv2.COLORMAP_PARULA)[0, :, ::-1].copy()
PALETTE[0] = 0


def _visible(points, index, width, height):
    x, y, confidence = points[index]
    return confidence >= .15 and 0 < x < width and 0 < y < height


def _segment_distance(xs, ys, a, b):
    ab = b - a
    length = float(ab @ ab)
    t = np.zeros_like(xs) if length < 1e-6 else np.clip(((xs - a[0]) * ab[0] + (ys - a[1]) * ab[1]) / length, 0, 1)
    return np.hypot(xs - (a[0] + t * ab[0]), ys - (a[1] + t * ab[1]))


def _missing_neck(labels, points, seen, xs, ys):
    """Neck skin a LIP parser leaves as background: the band under the chin, down to the shoulder line.

    The Zalando parse labels it 10, but the LIP parsers the service runs have no neck class, which
    left a hole in the DensePose render and a white band in the try-on result.
    """
    face = labels == 13
    if (labels == 10).any() or not face.any() or not seen(1):
        return np.zeros(labels.shape, bool)
    fx, fy = xs[face], ys[face]
    width = fx.max() - fx.min()
    centre = (fx.min() + fx.max()) / 2
    top = fy.max() - .25 * (fy.max() - fy.min())         # inside the curve of the chin
    shoulders = [points[index, 1] for index in (2, 5) if seen(index)]
    bottom = max(shoulders) if shoulders else points[1, 1]
    return (labels == 0) & (np.abs(xs - centre) <= .4 * width) & (ys >= top) & (ys <= bottom)


def part_index(parsing, keypoints):
    """DensePose part index (H, W) uint8 for a LIP20 parse and BODY_25 keypoints in its pixels."""
    labels = np.asarray(parsing)
    height, width = labels.shape
    points = np.asarray(keypoints, dtype=np.float32)
    seen = lambda index: _visible(points, index, width, height)
    xy = lambda index: points[index, :2].astype(np.float32)
    ys, xs = np.mgrid[0:height, 0:width].astype(np.float32)
    neck_fill = _missing_neck(labels, points, seen, xs, ys)
    if neck_fill.any():
        labels = np.where(neck_fill, 10, labels)

    arm, leg = [], []
    for part, a, b in ARM_BONES:
        if seen(a) and seen(b):
            arm.append((part, _segment_distance(xs, ys, xy(a), xy(b))))
    for part, joint, previous, factor in HANDS:
        if seen(joint) and seen(previous):
            end = xy(joint) + factor * (xy(joint) - xy(previous))
            arm.append((part, _segment_distance(xs, ys, xy(joint), end)))
    torso_length = float(np.linalg.norm(xy(8) - xy(1))) if seen(1) and seen(8) else height / 3
    down = (xy(8) - xy(1)) / max(torso_length, 1) if seen(1) and seen(8) else np.array([0, 1], np.float32)
    for part, a, b in LEG_BONES:
        if seen(a) and seen(b):
            leg.append((part, _segment_distance(xs, ys, xy(a), xy(b))))
        elif seen(a) and a in (9, 12):
            # Half-body photo: the knee is outside the frame; continue the thigh down the torso axis.
            leg.append((part, _segment_distance(xs, ys, xy(a), xy(a) + down * torso_length * .9)))
    for part, joint, previous, factor in FEET:
        if seen(joint) and seen(previous):
            end = xy(joint) + factor * (xy(joint) - xy(previous))
            leg.append((part, _segment_distance(xs, ys, xy(joint), end)))

    corners = [index for index in (2, 5, 12, 9) if seen(index)]
    torso_mask = np.zeros((height, width), np.uint8)
    if len(corners) >= 3:
        cv2.fillPoly(torso_mask, [np.round(points[corners, :2]).astype(np.int32)], 1)
    torso_distance = (cv2.distanceTransform(1 - torso_mask, cv2.DIST_L2, cv2.DIST_MASK_PRECISE) if torso_mask.any()
                      else np.full((height, width), 1e6, np.float32))

    def nearest(candidates, mask):
        if not candidates:
            return np.full(int(mask.sum()), TORSO, np.uint8)
        stack = np.stack([distance[mask] for _, distance in candidates])
        return np.array([part for part, _ in candidates], np.uint8)[stack.argmin(0)]

    result = np.zeros((height, width), np.uint8)
    # Skin a neckline shows (parsed as background) is still torso inside the shoulder-hip outline.
    body = (labels > 0) | (torso_mask.astype(bool) & (labels == 0))
    head = np.isin(labels, HEAD_LABELS)
    shoulders = [points[index, 1] for index in (2, 5) if seen(index)]
    if shoulders:
        # The Zalando parse labels the neck 10 (a LIP jumpsuit elsewhere). DensePose draws its upper
        # half with the head and its lower half with the torso.
        neck = (labels == 10) & (ys < max(shoulders))
        if neck.any():
            head |= neck & (ys < (ys[neck].min() + ys[neck].max()) / 2)
    if seen(1):
        # DensePose covers the skull, not long hair falling over the shoulders or past the cheeks.
        loose_hair = (labels == 2) & (ys > points[1, 1])
        face = labels == 13
        if face.any():
            face_width = xs[face].max() - xs[face].min()
            centre = (xs[face].max() + xs[face].min()) / 2
            loose_hair |= (labels == 2) & ((np.abs(xs - centre) > .6 * face_width) | (ys > ys[face].max()))
        head &= ~loose_hair
        body &= ~loose_hair
    arms = np.isin(labels, ARM_LABELS)
    legs = np.isin(labels, LEG_LABELS)
    arms &= body
    legs &= body
    rest = body & ~head & ~arms & ~legs
    result[arms] = nearest(arm, arms)
    result[legs] = nearest(leg, legs)
    result[rest] = nearest([(TORSO, torso_distance)] + arm + leg, rest)

    # Split the head along the neck-nose axis; the person's right side faces the right shoulder.
    top, bottom = (xy(0), xy(1)) if seen(0) and seen(1) else (xy(1) - [0, 1], xy(1)) if seen(1) else (None, None)
    if top is None:
        result[head] = HEAD_RIGHT
    else:
        axis = top - bottom
        side = lambda x, y: np.sign(axis[0] * (y - bottom[1]) - axis[1] * (x - bottom[0]))
        right_sign = side(*xy(2)) if seen(2) else -side(*xy(5)) if seen(5) else 1
        result[head] = np.where(side(xs[head], ys[head]) == right_sign, HEAD_RIGHT, HEAD_LEFT)
    # Ties between neighbouring bones leave thin fans at the shoulders and hips.
    return np.where(body, cv2.medianBlur(result, 7), 0).astype(np.uint8)


def render(parsing, keypoints):
    """RGB image in the colours of a detectron2 DensePose fine-segmentation render."""
    return Image.fromarray(PALETTE[part_index(parsing, keypoints)])


class DensePoseModel:
    """detectron2 DensePose R50-FPN-DL exported to TorchScript, run on CPU.

    The export takes a uint8 RGB image (3, H, W) and returns, per detected person, its box and the
    coarse (2), fine (25), U and V logits on a 112 x 112 grid over the box. The part index is the fine
    argmax where the coarse map says body, as detectron2's DensePoseResultExtractor builds it. Checked
    against the VITON-HD test renders: 88 % of body pixels get the same part, 98.6 % agree on body or
    background (RGB input; BGR does worse).
    """

    def __init__(self, path):
        self.path = path
        self._model = None
        self._lock = threading.Lock()

    def _load(self):
        if self._model is None:
            import torch
            import torchvision  # noqa: F401  registers torchvision::nms, which the export calls
            self._model = torch.jit.load(str(self.path), map_location='cpu').eval()
        return self._model

    def part_index(self, person):
        """(H, W) uint8 DensePose index of the photo, or None when no person is found."""
        import torch
        from torch.nn import functional as F
        image = np.asarray(person.convert('RGB'))
        height, width = image.shape[:2]
        with self._lock, torch.inference_mode():
            boxes, coarse, fine, _, _ = self._load()(torch.from_numpy(image.copy()).permute(2, 0, 1))
        if len(boxes) == 0:
            return None
        parts = np.zeros((height, width), np.uint8)
        areas = (boxes[:, 2] - boxes[:, 0]) * (boxes[:, 3] - boxes[:, 1])
        for index in areas.argsort().tolist():          # the largest person is drawn last, on top
            x0, y0, x1, y1 = boxes[index].tolist()
            x0, y0, x1, y1 = max(0, int(x0)), max(0, int(y0)), min(width, int(x1)), min(height, int(y1))
            if x1 <= x0 or y1 <= y0:
                continue
            size = (y1 - y0, x1 - x0)
            body = F.interpolate(coarse[index:index + 1], size=size, mode='bilinear', align_corners=False).argmax(1)[0] > 0
            part = F.interpolate(fine[index:index + 1], size=size, mode='bilinear', align_corners=False).argmax(1)[0]
            found = (part * body).numpy().astype(np.uint8)
            parts[y0:y1, x0:x1] = np.where(found > 0, found, parts[y0:y1, x0:x1])
        return parts if parts.any() else None

"""Approximate DensePose part map drawn from the LIP20 parse and BODY_25 keypoints.

HR-VITON conditions on detectron2 DensePose renders: the fine segmentation index I (0-24)
coloured with OpenCV's parula map at I * 255 / 24, background black. The service has no
DensePose model, so each body pixel of the parse is given the part of the nearest bone
(shoulder-elbow, elbow-wrist, ...). Front and back faces of a limb are not separated:
every limb gets the index the Zalando test renders use most for a front-facing person.
"""
import cv2
import numpy as np
from PIL import Image

HEAD_LABELS = (1, 2, 4, 13)            # hat, hair, sunglasses, face
ARM_LABELS = (3, 14, 15)               # glove, left arm, right arm
LEG_LABELS = (8, 16, 17, 18, 19)       # socks, legs, shoes
TORSO = 2
SKULL_WIDTH = .6                       # skull half-width as a share of the face width
HEAD_RIGHT, HEAD_LEFT = 23, 24
# DensePose index, BODY_25 joint a, joint b. "Right" is the person's right (BODY_25 2/3/4, 9/10/11).
ARM_BONES = ((16, 2, 3), (22, 3, 4), (15, 5, 6), (21, 6, 7))
LEG_BONES = ((9, 9, 10), (13, 10, 11), (10, 12, 13), (14, 13, 14))
# Hands and feet continue past the wrist/ankle: (index, joint, previous joint, length factor).
HANDS = ((3, 4, 3, .45), (4, 7, 6, .45))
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


def _neck_gap(labels, points, seen, ys, xs):
    """Background pixels between the chin and the neck joint, within a neck-wide band."""
    face = labels == 13
    if not face.any() or not seen(1):
        return np.zeros(labels.shape, bool)
    face_ys, face_xs = np.nonzero(face)
    chin = face_ys.max()
    if chin >= points[1, 1]:
        return np.zeros(labels.shape, bool)
    chin_x = face_xs[face_ys >= chin - 5].mean()
    face_width = face_xs.max() - face_xs.min()
    # The band runs from the chin centre to the neck joint, so a tilted head stays covered.
    t = np.clip((ys - chin) / max(points[1, 1] - chin, 1), 0, 1)
    centre = chin_x + t * (points[1, 0] - chin_x)
    # The neck widens into the trapezius towards the shoulder line.
    half_width = face_width * (.3 + .25 * t ** 2)
    return (labels == 0) & (ys >= chin - 2) & (ys <= points[1, 1]) & (np.abs(xs - centre) <= half_width)


def _skull(labels, ys, xs):
    """Ellipse over the face and the top of the head; DensePose leaves the volume of long hair out."""
    face = labels == 13
    if not face.any():
        return None
    face_ys, face_xs = np.nonzero(face)
    width = max(face_xs.max() - face_xs.min(), 1)
    centre_x, chin = face_xs.mean(), face_ys.max()
    above = np.isin(labels, HEAD_LABELS) & (np.abs(xs - centre_x) <= width / 2)
    top = ys[above].min()
    half_height = max((chin - top) / 2, 1) + 2
    return ((xs - centre_x) / (SKULL_WIDTH * width)) ** 2 + ((ys - (top + chin) / 2) / half_height) ** 2 <= 1


def part_index(parsing, keypoints):
    """DensePose part index (H, W) uint8 for a LIP20 parse and BODY_25 keypoints in its pixels."""
    labels = np.asarray(parsing)
    height, width = labels.shape
    points = np.asarray(keypoints, dtype=np.float32)
    seen = lambda index: _visible(points, index, width, height)
    xy = lambda index: points[index, :2].astype(np.float32)
    ys, xs = np.mgrid[0:height, 0:width].astype(np.float32)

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
    body = labels > 0
    head = np.isin(labels, HEAD_LABELS)
    shoulders = [points[index, 1] for index in (2, 5) if seen(index)]
    if shoulders:
        # The Zalando parse labels the neck 10 (a LIP jumpsuit elsewhere); the LIP parser leaves bare
        # neck skin as background. DensePose draws the neck as body: upper half head, lower half torso.
        neck = ((labels == 10) & (ys < max(shoulders))) | _neck_gap(labels, points, seen, ys, xs)
        if neck.any():
            body |= neck
            head |= neck & (ys < (ys[neck].min() + ys[neck].max()) / 2)
    if seen(1):
        # DensePose covers the skull, not long hair falling over the shoulders.
        hair_below = (labels == 2) & (ys > points[1, 1])
        head &= ~hair_below
        body &= ~hair_below
    skull = _skull(labels, ys, xs)
    if skull is not None:
        loose_hair = (labels == 2) & ~skull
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

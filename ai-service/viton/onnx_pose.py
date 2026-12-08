"""CPU DWPose whole-body inference adapted to VITON's BODY_25 coordinates."""
import cv2
import numpy as np
from PIL import Image

from .errors import ModelUnavailable

# COCO-WholeBody includes both feet; neck and pelvis are midpoints of paired joints.
BODY25_FROM_COCO = (0, None, 6, 8, 10, 5, 7, 9, None, 12, 14, 16,
                    11, 13, 15, 2, 1, 4, 3, 17, 18, 19, 20, 21, 22)
BODY25_PAIRS = ((1, 8), (1, 2), (1, 5), (2, 3), (3, 4), (5, 6), (6, 7),
                (8, 9), (9, 10), (10, 11), (8, 12), (12, 13), (13, 14),
                (1, 0), (0, 15), (15, 17), (0, 16), (16, 18),
                (14, 19), (19, 20), (14, 21), (11, 22), (22, 23), (11, 24))
BODY25_COLORS = ((255, 0, 85), (255, 0, 0), (255, 85, 0), (255, 170, 0),
                 (255, 255, 0), (170, 255, 0), (85, 255, 0), (0, 255, 0),
                 (255, 0, 0), (0, 255, 85), (0, 255, 170), (0, 255, 255),
                 (0, 170, 255), (0, 85, 255), (0, 0, 255), (255, 0, 170),
                 (170, 0, 255), (255, 0, 255), (85, 0, 255), (0, 0, 255),
                 (0, 0, 255), (0, 0, 255), (0, 255, 255), (0, 255, 255), (0, 255, 255))


def body25_from_wholebody(keypoints, scores):
    keypoints, scores = np.asarray(keypoints), np.asarray(scores)
    if (keypoints.ndim != 3 or keypoints.shape[1:] != (133, 2)
            or scores.shape != keypoints.shape[:2]
            or not np.isfinite(keypoints).all() or not np.isfinite(scores).all()):
        raise ModelUnavailable('DWPose phải trả đủ 133 điểm COCO-WholeBody và confidence.')
    result = np.zeros((len(keypoints), 25, 3), dtype=np.float32)
    for target, source in enumerate(BODY25_FROM_COCO):
        if source is not None:
            result[:, target, :2] = keypoints[:, source]
            result[:, target, 2] = scores[:, source]
    for target, pair in ((1, (5, 6)), (8, (11, 12))):
        result[:, target, :2] = keypoints[:, pair, :].mean(axis=1)
        result[:, target, 2] = scores[:, pair].min(axis=1)
    result[:, :, 2] = result[:, :, 2].clip(0, 1)
    return result


def draw_body25(points, size):
    width, height = size
    canvas = np.zeros((height, width, 3), dtype=np.uint8)
    radius, thickness = max(2, round(height / 180)), max(2, round(height / 160))
    for start, end in BODY25_PAIRS:
        if min(points[start, 2], points[end, 2]) >= .15:
            cv2.line(canvas, tuple(points[start, :2].astype(int)), tuple(points[end, :2].astype(int)),
                     BODY25_COLORS[end], thickness, cv2.LINE_AA)
    for index, (x, y, confidence) in enumerate(points):
        if confidence >= .15:
            cv2.circle(canvas, (round(float(x)), round(float(y))), radius, BODY25_COLORS[index], -1, cv2.LINE_AA)
    return Image.fromarray(canvas)


class OnnxWholebodyPose:
    def __init__(self, settings):
        from rtmlib import RTMPose, YOLOX
        # The supplied YOLOX model has 80 COCO classes. Filter class 0 explicitly.
        self.detector = YOLOX(str(settings.detector), det_mode='multiclass', score_thr=.5,
                              backend='onnxruntime', device='cpu')
        self.pose = RTMPose(str(settings.wholebody), model_input_size=(288, 384),
                            to_openpose=False, backend='onnxruntime', device='cpu')

    def people(self, person):
        bgr = cv2.cvtColor(np.asarray(person), cv2.COLOR_RGB2BGR)
        boxes, classes = self.detector(bgr)
        boxes = boxes[classes == 0]
        if len(boxes) != 1:
            # Do not invoke RTMPose's full-image fallback when no person is detected.
            return [{} for _ in boxes]
        keypoints, scores = self.pose(bgr, bboxes=boxes)
        points = body25_from_wholebody(keypoints, scores)
        return [{'pose_keypoints_2d': item.ravel().tolist()} for item in points]

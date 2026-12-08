"""OpenPose BODY_25 + a local ONNX human parser with the LIP 20-class label map."""
import json
import logging
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image

from .errors import InputError, ModelUnavailable
from .images import normalize_person

logger = logging.getLogger(__name__)


@dataclass
class PreparedPerson:
    person: Image.Image
    parsing: Image.Image
    pose: Image.Image
    keypoints: np.ndarray
    framing: str


def check_pose(people, width, height):
    if len(people) != 1:
        raise InputError('Ảnh phải có đúng một người. Hãy đứng riêng trong khung hình.')
    try:
        points = np.asarray(people[0]['pose_keypoints_2d'], dtype=np.float32).reshape(25, 3)
    except (KeyError, ValueError, TypeError) as exc:
        raise ModelUnavailable('OpenPose phải xuất pose_keypoints_2d theo BODY_25, tọa độ pixel.') from exc
    if not np.isfinite(points).all():
        raise InputError('Không nhận diện được tư thế hợp lệ.')
    visible = (points[:, 2] >= .15) & (points[:, 0] > 0) & (points[:, 0] < width) & (points[:, 1] > 0) & (points[:, 1] < height)
    if not any(visible[i] for i in (0, 15, 16)):
        raise InputError('Ảnh cần thấy rõ khuôn mặt.')
    if not all(visible[i] for i in (1, 2, 5, 9, 12)):
        raise InputError('Ảnh cần thấy rõ cổ, hai vai và hai bên hông; ảnh cận mặt chưa hỗ trợ.')
    if np.linalg.norm(points[2, :2] - points[5, :2]) < 15 or np.linalg.norm(points[9, :2] - points[12, :2]) < 10:
        raise InputError('Tư thế quá nghiêng hoặc thân người quá nhỏ. Hãy chụp chính diện và gần hơn.')
    # The upstream agnostic-image builder uses (0, 0) to represent invisible joints.
    points[~visible] = 0
    framing = 'full_body' if all(visible[i] for i in (10, 11, 13, 14)) else 'half_body'
    return points, framing


class PersonPreprocessor:
    def __init__(self, settings):
        self.settings = settings
        self.parser = None
        self.wholebody_pose = None

    def _dwpose(self, person):
        from .onnx_pose import OnnxWholebodyPose, draw_body25
        if self.wholebody_pose is None:
            self.wholebody_pose = OnnxWholebodyPose(self.settings)
        points, framing = check_pose(self.wholebody_pose.people(person), person.width, person.height)
        return points, draw_body25(points, person.size), framing

    def _openpose(self, person):
        # No shell expansion; temporary user images are deleted on success and failure.
        with tempfile.TemporaryDirectory(prefix='forme-viton-') as directory:
            root = Path(directory)
            inputs, output = root / 'input', root / 'output'
            inputs.mkdir()
            output.mkdir()
            person.save(inputs / 'person.png')
            command = [str(self.settings.openpose), '--image_dir', str(inputs), '--model_folder',
                       str(self.settings.openpose_models), '--model_pose', 'BODY_25', '--display', '0',
                       '--render_pose', '1', '--disable_blending', '--keypoint_scale', '0',
                       '--write_json', str(output), '--write_images', str(output), '--write_images_format', 'png']
            try:
                result = subprocess.run(command, cwd=self.settings.openpose.parent, capture_output=True,
                                        timeout=self.settings.pose_timeout, check=False)
            except (OSError, subprocess.TimeoutExpired) as exc:
                raise ModelUnavailable('Không chạy được OpenPose BODY_25. Kiểm tra binary, thư viện CUDA và thời gian xử lý.') from exc
            json_path, pose_path = output / 'person_keypoints.json', output / 'person_rendered.png'
            if result.returncode != 0 or not json_path.is_file() or not pose_path.is_file():
                logger.error('OpenPose exit %s: %s', result.returncode, (result.stderr or result.stdout)[-3000:].decode('utf-8', errors='replace'))
                raise ModelUnavailable('OpenPose chưa xuất đủ JSON và ảnh khung xương BODY_25. Kiểm tra log/cấu hình OpenPose.')
            people = json.loads(json_path.read_text(encoding='utf-8'))['people']
            points, framing = check_pose(people, person.width, person.height)
            with Image.open(pose_path) as image:
                pose = image.convert('RGB')
            if pose.size != person.size:
                raise ModelUnavailable('Ảnh OpenPose phải giữ nguyên kích thước ảnh đầu vào.')
            return points, pose, framing

    def _parse(self, person):
        import cv2
        import onnxruntime as ort
        if self.parser is None:
            options = ort.SessionOptions()
            options.intra_op_num_threads = 4
            options.inter_op_num_threads = 1
            self.parser = ort.InferenceSession(str(self.settings.parser), sess_options=options,
                                              providers=['CPUExecutionProvider'])
        inputs = self.parser.get_inputs()
        if len(inputs) != 1 or len(inputs[0].shape) != 4 or inputs[0].shape[1] != 3:
            raise ModelUnavailable('LIP parser ONNX phải nhận một tensor float32 NCHW gồm 3 kênh BGR.')
        shape = inputs[0].shape
        height = shape[2] if isinstance(shape[2], int) and shape[2] > 0 else 473
        width = shape[3] if isinstance(shape[3], int) and shape[3] > 0 else 473
        scale = min(width / person.width, height / person.height)
        resized_w, resized_h = round(person.width * scale), round(person.height * scale)
        left, top = (width - resized_w) // 2, (height - resized_h) // 2
        bgr = cv2.cvtColor(np.asarray(person), cv2.COLOR_RGB2BGR)
        canvas = np.zeros((height, width, 3), dtype=np.float32)
        canvas[top:top + resized_h, left:left + resized_w] = cv2.resize(bgr, (resized_w, resized_h)) / 255.0
        canvas = (canvas - np.array([.406, .456, .485], np.float32)) / np.array([.225, .224, .229], np.float32)
        outputs = self.parser.run(None, {inputs[0].name: canvas.transpose(2, 0, 1)[None]})
        candidates = [item for item in outputs if item.ndim == 4 and item.shape[:2] == (1, 20)]
        logits = candidates[0] if len(candidates) == 1 else None
        if logits is None or not np.isfinite(logits).all():
            raise ModelUnavailable('LIP parser phải trả logits [1,20,H,W] theo nhãn LIP, không dùng nhãn ATR/Dress Code.')
        logits = cv2.resize(logits[0].transpose(1, 2, 0), (width, height), interpolation=cv2.INTER_LINEAR)
        logits = logits[top:top + resized_h, left:left + resized_w]
        labels = cv2.resize(logits, person.size, interpolation=cv2.INTER_LINEAR).argmax(axis=2).astype(np.uint8)
        if (labels != 0).mean() < .05 or np.isin(labels, [5, 6, 7]).mean() < .01:
            raise InputError('Không nhận diện được thân người và vùng áo. Chọn ảnh rõ người, nền đơn giản.')
        return Image.fromarray(labels)

    def prepare(self, image, keep_background=True):
        missing = self.settings.missing(prepare_only=True)
        if missing:
            raise ModelUnavailable('Thiếu tài nguyên chuẩn bị ảnh: ' + ', '.join(missing))
        person = normalize_person(image, (self.settings.width, self.settings.height))
        points, pose, framing = self._dwpose(person) if self.settings.pose_backend == 'dwpose' else self._openpose(person)
        parsing = self._parse(person)
        if not keep_background:
            pixels = np.asarray(person).copy()
            pixels[np.asarray(parsing) == 0] = 255
            person = Image.fromarray(pixels)
        return PreparedPerson(person, parsing, pose, points, framing)

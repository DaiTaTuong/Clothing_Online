"""CPU contract tests; detectors are mocked, no weights/network required."""
import os
os.environ['AI_LOAD_MODELS'] = '0'
os.environ.pop('GEMINI_API_KEY', None)

import importlib.util
import unittest
from pathlib import Path
from unittest.mock import patch
import numpy as np
from PIL import Image
from fastapi.testclient import TestClient

spec = importlib.util.spec_from_file_location('vision', Path(__file__).with_name('app.py'))
vision = importlib.util.module_from_spec(spec)
spec.loader.exec_module(vision)


class VisionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(vision.app)
        cls.image = Image.fromarray(np.random.default_rng(14).integers(50, 205, (320, 240, 3), dtype=np.uint8))
        cls.encoded = vision.pil_to_b64(cls.image)

    def test_health(self):
        res = self.client.get('/health')
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.json()['capabilities']['lora_loaded'])

    def test_corrupt_input_400(self):
        for route, payload in [('/api/ai/validate-and-matting', {'image': 'broken'}), ('/api/ai/try-on', {'person_image': 'broken', 'garments': []})]:
            with self.subTest(route=route):
                self.assertEqual(self.client.post(route, json=payload).status_code, 400)

    def test_small_blur_dark_400(self):
        for image in [Image.new('RGB', (100, 100)), Image.new('RGB', (240, 320), 'gray'), Image.fromarray(np.random.default_rng(1).integers(0, 25, (320, 240, 3), dtype=np.uint8))]:
            with self.subTest(size=image.size):
                self.assertEqual(self.client.post('/api/ai/validate-and-matting', json={'image': vision.pil_to_b64(image)}).status_code, 400)

    def test_missing_face_and_multiple_people(self):
        gray = np.zeros((320, 240), dtype=np.uint8)
        for people, kp, faces, expected in [(1, {}, [], 'khuôn mặt'), (2, None, [], '1 người'), (1, {'nose': (10, 10)}, [(1, 1, 40, 40), (60, 1, 40, 40)], '1 người')]:
            with self.subTest(people=people, faces=faces), patch.object(vision, 'detect_pose_keypoints', return_value=(people, kp)), patch.object(vision, 'detect_faces_opencv', return_value=faces):
                _, _, error = vision.analyze_person_and_framing(np.zeros((320, 240, 3), dtype=np.uint8), gray)
                self.assertIn(expected, error)
                res = self.client.post('/api/ai/validate-and-matting', json={'image': self.encoded})
                self.assertEqual(res.status_code, 400)

    def test_three_framings(self):
        cases = [('portrait_upper', {'nose': (120, 30)}), ('half_body', {'nose': (120, 30), 'left_shoulder': (60, 80)}), ('full_body', {'nose': (120, 30), 'left_shoulder': (60, 80), 'left_hip': (60, 180), 'left_ankle': (60, 300)})]
        for framing, kp in cases:
            with self.subTest(framing=framing), patch.object(vision, 'detect_pose_keypoints', return_value=(1, kp)), patch.object(vision, 'detect_faces_opencv', return_value=[]), patch.object(vision, 'extract_person_to_white_bg', return_value=Image.new('RGB', (240, 320), 'white')):
                res = self.client.post('/api/ai/validate-and-matting', json={'image': self.encoded})
                self.assertEqual(res.status_code, 200)
                data = res.json()
                self.assertEqual(data['framing'], framing)
                result = vision.b64_to_pil(data['image'])
                self.assertEqual(result.size, (768, 1024))
                self.assertEqual(result.getpixel((0, 0)), (255, 255, 255))

    def test_cpu_tryon_and_warnings(self):
        anchors = {'kp': {'nose': (120, 30)}, 'faces': [], 'engine': 'mock'}
        with patch.object(vision, 'analyze_person_and_framing', return_value=('portrait_upper', anchors, None)):
            res = self.client.post('/api/ai/try-on', json={'person_image': self.encoded, 'framing': 'portrait_upper', 'method': 'lora', 'garments': [{'id': 'rose-knit', 'category': 'tops', 'slot': 'top', 'garmentImage': '/images/garments/rose-knit.png'}, {'id': 'blue-jeans', 'category': 'bottoms', 'slot': 'bottom'}]})
            self.assertEqual(res.status_code, 200, res.text)
            self.assertEqual(res.json()['engine'], 'pose-face-guided-2d')
            self.assertTrue(any('bỏ qua' in w for w in res.json()['warnings']))
            self.assertTrue(any('LoRA' in w for w in res.json()['warnings']))

    def test_preferred_framing_cannot_invent_full_body(self):
        anchors = {'kp': {}, 'faces': [], 'engine': 'mock'}
        with patch.object(vision, 'analyze_person_and_framing', return_value=('portrait_upper', anchors, None)), patch.object(vision, 'extract_person_to_white_bg', return_value=self.image):
            res = self.client.post('/api/ai/validate-and-matting', json={'image': self.encoded, 'preferred_framing': 'full_body'})
            self.assertEqual(res.json()['framing'], 'portrait_upper')

    def test_keep_background_skips_matting_and_preserves_pixels(self):
        anchors = {'kp': {}, 'faces': [], 'engine': 'mock'}
        with patch.object(vision, 'analyze_person_and_framing', return_value=('half_body', anchors, None)), patch.object(vision, 'extract_person_to_white_bg') as matting:
            res = self.client.post('/api/ai/validate-and-matting', json={'image': self.encoded, 'keep_background': True})
            self.assertEqual(res.status_code, 200, res.text)
            result = res.json()
            self.assertTrue(result['keepBackground'])
            self.assertTrue(result['validationVerified'])
            self.assertEqual(result['engine'], 'mock+keep-bg')
            self.assertEqual(result['warnings'], [])
            matting.assert_not_called()
            expected = vision.ImageOps.pad(self.image, (768, 1024), method=Image.Resampling.LANCZOS, color=(255, 255, 255), centering=(0.5, 1.0))
            np.testing.assert_array_equal(np.array(vision.b64_to_pil(result['image'])), np.array(expected))

    def test_keep_background_still_rejects_missing_face(self):
        with patch.object(vision, 'analyze_person_and_framing', return_value=(None, None, 'Chưa nhận diện rõ khuôn mặt.')), patch.object(vision, 'extract_person_to_white_bg') as matting:
            res = self.client.post('/api/ai/validate-and-matting', json={'image': self.encoded, 'keep_background': True})
            self.assertEqual(res.status_code, 400)
            self.assertIn('khuôn mặt', res.json()['detail'])
            matting.assert_not_called()


if __name__ == '__main__':
    unittest.main()

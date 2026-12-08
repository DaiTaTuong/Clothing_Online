"""Contract and image-preparation tests. No pretrained weights, GPU or training."""
import importlib.util
import sys
import tempfile
import unittest
from types import SimpleNamespace
from dataclasses import replace
from pathlib import Path
from unittest.mock import patch

import httpx
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
import app as vision
from viton.config import Settings
from viton.errors import InputError, ModelUnavailable
from viton.images import decode_image, encode_image, garment_inputs, normalize_person
from viton.preprocessing import PersonPreprocessor, PreparedPerson, check_pose
from viton.runtime import VitonRuntime


def points():
    joints = np.zeros((25, 3), dtype=np.float32)
    for index, xy in {0: (384, 100), 1: (384, 180), 2: (250, 200), 5: (500, 200), 9: (300, 600), 12: (450, 600)}.items():
        joints[index] = [*xy, .9]
    return joints


class ImageTests(unittest.TestCase):
    def test_wholebody_conversion_keeps_hips_feet_and_joint_confidence(self):
        from viton.onnx_pose import body25_from_wholebody
        keypoints = np.arange(266, dtype=np.float32).reshape(1, 133, 2)
        scores = np.full((1, 133), .9, dtype=np.float32)
        scores[0, 5] = .1
        result = body25_from_wholebody(keypoints, scores)
        self.assertEqual(result.shape, (1, 25, 3))
        np.testing.assert_array_equal(result[0, 9, :2], keypoints[0, 12])
        np.testing.assert_array_equal(result[0, 12, :2], keypoints[0, 11])
        np.testing.assert_array_equal(result[0, 19:22, :2], keypoints[0, 17:20])
        np.testing.assert_array_equal(result[0, 22:25, :2], keypoints[0, 20:23])
        np.testing.assert_allclose(result[0, 1, :2], keypoints[0, [5, 6]].mean(0))
        self.assertAlmostEqual(float(result[0, 1, 2]), .1)
        with self.assertRaises(ModelUnavailable):
            body25_from_wholebody(keypoints[:, :17], scores[:, :17])

    def test_wholebody_rejects_no_person_or_multiple_people_before_pose(self):
        from viton.onnx_pose import OnnxWholebodyPose
        processor = object.__new__(OnnxWholebodyPose)
        processor.pose = lambda *args, **kwargs: self.fail('Pose must not run without exactly one person')
        for boxes, classes, expected in ((np.zeros((0, 4)), np.zeros(0), 0),
                                          (np.zeros((2, 4)), np.zeros(2), 2),
                                          (np.zeros((1, 4)), np.array([26]), 0)):
            processor.detector = lambda image: (boxes, classes)
            self.assertEqual(len(processor.people(Image.new('RGB', (200, 300)))), expected)

    def test_decoding_rejects_non_images_and_external_paths(self):
        for invalid in ('broken', '/images/person.png', 'data:image/png;base64,YmFk', 'data:image/svg+xml;base64,PHN2Zz4='):
            with self.subTest(invalid=invalid), self.assertRaises(InputError):
                decode_image(invalid)

    def test_pose_rejects_multiple_people_missing_hips_and_coco18(self):
        valid = {'pose_keypoints_2d': points().ravel().tolist()}
        with self.assertRaises(InputError): check_pose([valid, valid], 768, 1024)
        with self.assertRaises(ModelUnavailable): check_pose([{'pose_keypoints_2d': [0] * 54}], 768, 1024)
        joints = points(); joints[9] = 0
        with self.assertRaises(InputError): check_pose([{'pose_keypoints_2d': joints.ravel().tolist()}], 768, 1024)
        joints, framing = check_pose([valid], 768, 1024)
        self.assertEqual(framing, 'half_body')
        self.assertEqual(joints.shape, (25, 3))

    def test_normalization_preserves_aspect_ratio_and_rejects_tiny_images(self):
        image = normalize_person(Image.new('RGB', (300, 600), 'red'))
        self.assertEqual(image.size, (768, 1024))
        self.assertEqual(image.getpixel((0, 0)), (255, 255, 255))
        with self.assertRaises(InputError): normalize_person(Image.new('RGB', (100, 100)))

    def test_transparent_cloth_and_white_fabric_holes(self):
        rgba = np.zeros((100, 100, 4), dtype=np.uint8)
        rgba[20:80, 20:80] = (245, 245, 245, 255)
        cloth, mask = garment_inputs(Image.fromarray(rgba), size=(100, 100))
        self.assertEqual(mask.getpixel((50, 50)), 255)
        self.assertEqual(mask.getpixel((0, 0)), 0)
        self.assertEqual(cloth.getpixel((0, 0)), (255, 255, 255))
        opaque = np.full((100, 100, 3), 255, dtype=np.uint8)
        opaque[20:80, 20:80] = (50, 100, 200); opaque[40:60, 40:60] = 255
        _, filled = garment_inputs(Image.fromarray(opaque), size=(100, 100))
        self.assertEqual(filled.getpixel((50, 50)), 255)
        with self.assertRaises(InputError): garment_inputs(Image.new('RGB', (100, 100), 'white'))
        with self.assertRaises(InputError): garment_inputs(Image.fromarray(rgba), Image.new('L', (5, 5)))

    def test_prepared_preview_is_reused_and_model_changes_require_restart(self):
        settings = Settings.from_env()
        runtime = VitonRuntime(settings)
        source = Image.new('RGB', (240, 320), 'red')
        prepared = PreparedPerson(Image.new('RGB', (768, 1024), 'pink'), Image.new('L', (768, 1024)), Image.new('RGB', (768, 1024)), points(), 'half_body')
        with patch.object(runtime.preprocessor, 'prepare', return_value=prepared) as prepare:
            runtime.prepare(source, False)
            self.assertIs(runtime.prepare(prepared.person, True), prepared)
            self.assertEqual(prepare.call_count, 1)
        runtime.version = 'changed'
        with self.assertRaises(ModelUnavailable): runtime.prepare(source)

    def test_missing_asset_manifest_and_version(self):
        with tempfile.TemporaryDirectory() as folder:
            base = Path(folder)
            settings = replace(Settings.from_env(), seg=base / 'seg.pth', parser=base / 'parser.onnx')
            version = settings.model_version()
            self.assertIn('seg', settings.missing())
            settings.seg.write_bytes(b'checkpoint')
            self.assertNotEqual(settings.model_version(), version)

    def test_upstream_alias_normalization_runs_on_cpu(self):
        import torch
        source = Settings.from_env().source / 'networks.py'
        spec = importlib.util.spec_from_file_location('test_viton_networks', source)
        networks = importlib.util.module_from_spec(spec); spec.loader.exec_module(networks)
        layer = networks.ALIASNorm('aliasinstance', 4, 7).eval()
        with torch.inference_mode():
            output = layer(torch.zeros(1, 4, 16, 12), torch.zeros(1, 7, 16, 12))
        self.assertEqual(output.device.type, 'cpu')
        self.assertTrue(torch.isfinite(output).all())

    def test_three_stage_tensor_flow_with_lightweight_networks(self):
        # Verifies the adapter, not pretrained visual quality. No checkpoint is loaded.
        import torch
        from viton.engine import VitonEngine, load_source
        settings = replace(Settings.from_env(), width=192, height=256)
        engine = VitonEngine(settings)
        engine.device = torch.device('cpu')
        engine.utils = load_source(settings.source / 'utils.py', 'test_viton_utils')
        dataset_type = load_source(settings.source / 'datasets.py', 'test_viton_datasets').VITONDataset
        engine.dataset = object.__new__(dataset_type)
        engine.dataset.load_width, engine.dataset.load_height = 192, 256
        calls = []
        class Seg(torch.nn.Module):
            def forward(self, x):
                calls.append(('seg', x.shape[1]))
                prediction = torch.zeros(1, 13, 256, 192)
                prediction[:, 3] = 1
                return prediction
        class Gmm(torch.nn.Module):
            def forward(self, x, c):
                calls.append(('gmm', x.shape[1]))
                return None, torch.nn.functional.affine_grid(torch.eye(2, 3)[None], (1, 3, 256, 192), align_corners=False)
        class Alias(torch.nn.Module):
            def forward(self, x, parsing, divided, misalignment):
                calls.append(('alias', x.shape[1]))
                return x[:, 6:9]
        engine.seg, engine.gmm, engine.alias = Seg(), Gmm(), Alias()
        joints = points(); joints[:, :2] /= 4
        prepared = PreparedPerson(Image.new('RGB', (192, 256), 'white'), Image.new('L', (192, 256), 5), Image.new('RGB', (192, 256)), joints, 'half_body')
        rgba = Image.new('RGBA', (100, 100)); rgba.paste((50, 100, 200, 255), (20, 20, 80, 80))
        output = engine.render(prepared, rgba)
        self.assertEqual(calls, [('seg', 21), ('gmm', 7), ('alias', 9)])
        self.assertEqual(output.size, (192, 256))
        np.testing.assert_allclose(output.getpixel((96, 128)), (50, 100, 200), atol=1)

    def test_parser_uses_lip20_bgr_normalization_and_reverses_letterboxing(self):
        processor = PersonPreprocessor(Settings.from_env())
        captured = {}
        logits = np.zeros((1, 20, 100, 100), dtype=np.float32)
        logits[:, 0] = 1
        logits[:, 5, 25:75, 12:87] = 2
        def run(names, inputs):
            captured.update(inputs)
            return [logits]
        processor.parser = SimpleNamespace(get_inputs=lambda: [SimpleNamespace(name='input', shape=[1, 3, 100, 100])], run=run)
        with patch.dict(sys.modules, {'onnxruntime': SimpleNamespace()}):
            result = processor._parse(Image.new('RGB', (768, 1024), 'red'))
            self.assertEqual(result.size, (768, 1024))
            self.assertEqual(result.getpixel((384, 512)), 5)
            self.assertEqual(result.getpixel((384, 0)), 0)
            np.testing.assert_allclose(captured['input'][0, :, 50, 50], [-.406/.225, -.456/.224, (1-.485)/.229], rtol=1e-5)
            processor.parser.run = lambda names, inputs: [np.zeros((1, 18, 100, 100), np.float32)]
            with self.assertRaises(ModelUnavailable): processor._parse(Image.new('RGB', (768, 1024)))

    def test_spectral_norm_offload_preserves_the_next_forward(self):
        import torch
        from viton.engine import VitonEngine
        layer = torch.nn.utils.spectral_norm(torch.nn.Conv2d(3, 4, 3, padding=1)).eval()
        image = torch.ones(1, 3, 8, 8)
        with torch.inference_mode():
            expected = layer(image)
            VitonEngine._offload(layer)
            actual = layer(image)
        torch.testing.assert_close(actual, expected)


class ApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=vision.app), base_url='http://test')
        self.image = encode_image(Image.new('RGB', (240, 320), 'red'))
        rgba = Image.new('RGBA', (100, 100), (0, 0, 0, 0)); rgba.paste((100, 150, 200, 255), (20, 20, 80, 80))
        self.garment = {'id': 'rose-knit', 'garment_image': encode_image(rgba)}

    async def asyncTearDown(self):
        await self.client.aclose()

    async def test_health_is_available_before_installing_weights(self):
        response = await self.client.get('/health')
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data['engine'], vision.runtime.engine_name)
        self.assertFalse(data['capabilities']['training'])
        self.assertEqual(data['capabilities']['supportedSlots'], ['top'])

    async def test_bad_images_and_unsupported_outfits_are_rejected(self):
        response = await self.client.post('/api/ai/validate-and-matting', json={'image': 'broken'})
        self.assertEqual(response.status_code, 422)
        for garments in ([], [self.garment, self.garment], [{**self.garment, 'slot': 'outer'}], [{**self.garment, 'category': 'dresses'}]):
            response = await self.client.post('/api/ai/try-on', json={'person_image': self.image, 'garments': garments})
            self.assertEqual(response.status_code, 422)

    async def test_missing_assets_produce_503_without_a_2d_result(self):
        with patch.object(vision.runtime, 'render', side_effect=ModelUnavailable('Thiếu checkpoint alias.')):
            response = await self.client.post('/api/ai/try-on', json={'person_image': self.image, 'garments': [self.garment]})
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('image', response.json())

    async def test_api_returns_actual_runtime_bytes_and_version(self):
        output = Image.new('RGB', (768, 1024), '#123456')
        with patch.object(vision.runtime, 'render', return_value=(output, 'half_body')):
            response = await self.client.post('/api/ai/try-on', json={'person_image': self.image, 'garments': [self.garment]})
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(data['engine'], vision.runtime.engine_name)
        self.assertEqual(data['modelVersion'], vision.runtime.settings.model_version())
        self.assertEqual(decode_image(data['image']).getpixel((10, 10)), (18, 52, 86))

    async def test_background_option_preserves_prepared_preview_and_verified_contract(self):
        prepared = PreparedPerson(Image.new('RGB', (768, 1024), 'blue'), Image.new('L', (768, 1024)), Image.new('RGB', (768, 1024)), points(), 'half_body')
        with patch.object(vision.runtime, 'prepare', return_value=prepared) as prepare:
            response = await self.client.post('/api/ai/validate-and-matting', json={'image': self.image, 'keep_background': True})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()['validationVerified'])
        self.assertTrue(prepare.call_args.kwargs['keep_background'])
        self.assertEqual(decode_image(response.json()['image']).getpixel((0, 0)), (0, 0, 255))


if __name__ == '__main__':
    unittest.main()

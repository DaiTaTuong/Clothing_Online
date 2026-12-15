"""Contract and image-preparation tests. No pretrained weights, GPU or training."""
import importlib.util
import os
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
# These API tests pin the legacy one-top contract (VITON-HD, gen 1). CatVTON is the default engine;
# its contract is covered by test_catvton_contract_limits_items_and_slots and EngineLifecycleTests.
os.environ.setdefault('VTON_ENGINE', 'viton-hd')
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



class TunnelDeploymentTests(unittest.IsolatedAsyncioTestCase):
    """Behind a tunnel (Vercel gateway -> local GPU): shared token, short job requests, one render at a time."""

    async def asyncSetUp(self):
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=vision.app), base_url='http://test')
        self.body = {'person_image': encode_image(Image.new('RGB', (240, 320), 'red')),
                     'garments': [{'id': 'rose-knit', 'garment_image': encode_image(Image.new('RGBA', (100, 100), (1, 2, 3, 255)))}]}

    async def asyncTearDown(self):
        await self.client.aclose()

    async def wait_for(self, job_id):
        import asyncio
        for _ in range(200):
            response = await self.client.get(f'/api/ai/jobs/{job_id}')
            if response.status_code != 200 or response.json()['status'] == 'completed':
                return response
            await asyncio.sleep(0.01)
        self.fail('job did not finish')

    async def test_token_is_required_on_every_route_when_configured(self):
        with patch.dict(os.environ, {'AI_SERVICE_TOKEN': 's3cret'}):
            for headers in ({}, {'X-AI-Token': 'wrong'}):
                with self.subTest(headers=headers):
                    self.assertEqual((await self.client.get('/health', headers=headers)).status_code, 401)
                    response = await self.client.post('/api/ai/try-on/jobs', json=self.body, headers=headers)
                    self.assertEqual(response.status_code, 401)
            self.assertEqual((await self.client.get('/health', headers={'X-AI-Token': 's3cret'})).status_code, 200)
        self.assertEqual((await self.client.get('/health')).status_code, 200)

    async def test_health_advertises_async_jobs(self):
        self.assertTrue((await self.client.get('/health')).json()['asyncJobs'])

    async def test_job_returns_at_once_and_is_polled_for_the_render(self):
        import threading
        release = threading.Event()
        output = Image.new('RGB', (768, 1024), '#123456')
        def slow_render(*_):
            release.wait(5)
            return output, 'half_body'
        with patch.object(vision.runtime, 'render', side_effect=slow_render):
            submitted = await self.client.post('/api/ai/try-on/jobs', json=self.body)
            self.assertEqual(submitted.status_code, 202)
            job_id = submitted.json()['jobId']
            pending = await self.client.get(f'/api/ai/jobs/{job_id}')
            self.assertIn(pending.json()['status'], ('queued', 'running'))
            self.assertNotIn('image', pending.json())
            release.set()
            done = await self.wait_for(job_id)
        self.assertEqual(done.status_code, 200)
        self.assertEqual(done.json()['status'], 'completed')
        self.assertEqual(done.json()['modelVersion'], vision.runtime.settings.model_version())
        self.assertEqual(decode_image(done.json()['image']).getpixel((10, 10)), (18, 52, 86))
        # A lost response can be asked for again; finished jobs go away after the TTL.
        self.assertEqual((await self.client.get(f'/api/ai/jobs/{job_id}')).json()['status'], 'completed')
        with patch.object(vision, 'JOB_TTL_SECONDS', -1), patch.object(vision.runtime, 'render', return_value=(output, 'half_body')):
            await self.client.post('/api/ai/try-on/jobs', json=self.body)
        self.assertEqual((await self.client.get(f'/api/ai/jobs/{job_id}')).status_code, 404)

    async def test_photo_check_is_available_as_a_job(self):
        prepared = PreparedPerson(Image.new('RGB', (768, 1024), 'blue'), Image.new('L', (768, 1024)), Image.new('RGB', (768, 1024)), points(), 'half_body')
        with patch.object(vision.runtime, 'prepare', return_value=prepared):
            submitted = await self.client.post('/api/ai/validate-and-matting/jobs', json={'image': self.body['person_image']})
            done = await self.wait_for(submitted.json()['jobId'])
        self.assertEqual(submitted.status_code, 202)
        self.assertTrue(done.json()['validationVerified'])
        broken = await self.client.post('/api/ai/validate-and-matting/jobs', json={'image': 'broken'})
        self.assertEqual((await self.wait_for(broken.json()['jobId'])).status_code, 422)

    async def test_job_errors_keep_their_status_and_message(self):
        with patch.object(vision.runtime, 'render', side_effect=ModelUnavailable('Thiếu checkpoint alias.')):
            job_id = (await self.client.post('/api/ai/try-on/jobs', json=self.body)).json()['jobId']
            done = await self.wait_for(job_id)
        self.assertEqual(done.status_code, 503)
        self.assertEqual(done.json()['detail'], 'Thiếu checkpoint alias.')
        self.assertEqual((await self.client.post('/api/ai/try-on/jobs', json={**self.body, 'garments': []})).status_code, 422)
        outer = [{**self.body['garments'][0], 'slot': 'outer'}]
        bad = await self.client.post('/api/ai/try-on/jobs', json={**self.body, 'garments': outer})
        self.assertEqual((await self.wait_for(bad.json()['jobId'])).status_code, 422)

    async def test_queue_is_bounded_by_ai_max_queue(self):
        import threading
        release = threading.Event()
        with patch.dict(os.environ, {'AI_MAX_QUEUE': '2'}), \
                patch.object(vision.runtime, 'render', side_effect=lambda *_: (release.wait(5), (Image.new('RGB', (768, 1024)), 'half_body'))[1]):
            accepted = [await self.client.post('/api/ai/try-on/jobs', json=self.body) for _ in range(2)]
            full = await self.client.post('/api/ai/try-on/jobs', json=self.body)
            release.set()
            for response in accepted:
                self.assertEqual((await self.wait_for(response.json()['jobId'])).status_code, 200)
        self.assertEqual(full.status_code, 503)
        self.assertIn('đang đầy', full.json()['detail'])

    async def test_renders_never_overlap(self):
        import threading, time
        active, peak, lock = [0], [0], threading.Lock()
        def render(*_):
            with lock:
                active[0] += 1
                peak[0] = max(peak[0], active[0])
            time.sleep(0.05)
            with lock:
                active[0] -= 1
            return Image.new('RGB', (768, 1024)), 'half_body'
        with patch.object(vision.runtime, 'render', side_effect=render):
            ids = [(await self.client.post('/api/ai/try-on/jobs', json=self.body)).json()['jobId'] for _ in range(3)]
            for job_id in ids:
                self.assertEqual((await self.wait_for(job_id)).status_code, 200)
        self.assertEqual(peak[0], 1)

def raw_uri(data, mime='png'):
    import base64
    return f'data:image/{mime};base64,' + base64.b64encode(data).decode('ascii')


def image_bytes(image, fmt):
    import io
    stream = io.BytesIO()
    image.save(stream, format=fmt)
    return stream.getvalue()


class EngineLifecycleTests(unittest.TestCase):
    def load_app(self, engine):
        environment = {key: value for key, value in os.environ.items() if key != 'VTON_ENGINE'}
        if engine is not None:
            environment['VTON_ENGINE'] = engine
        spec = importlib.util.spec_from_file_location(f'app_lifecycle_{engine}', Path(__file__).with_name('app.py'))
        module = importlib.util.module_from_spec(spec)
        with patch.dict(os.environ, environment, clear=True):
            spec.loader.exec_module(module)
        return module

    def test_catvton_is_the_default_and_older_engines_stay_selectable(self):
        for engine, expected in ((None, 'catvton'), ('unknown', 'catvton'), (' CatVTON ', 'catvton'),
                                 ('hr-viton', 'hr-viton'), ('viton-hd', 'viton-hd')):
            with self.subTest(engine=engine):
                self.assertEqual(self.load_app(engine).runtime.engine_name, expected)


class InputSecurityTests(unittest.IsolatedAsyncioTestCase):
    """Hostile or unusable uploads end in a clear 4xx before any model runs; failures never take the service down."""

    async def asyncSetUp(self):
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=vision.app), base_url='http://test')
        self.person = encode_image(Image.new('RGB', (240, 320), 'red'))
        rgba = Image.new('RGBA', (100, 100), (0, 0, 0, 0)); rgba.paste((100, 150, 200, 255), (20, 20, 80, 80))
        self.garment = {'id': 'rose-knit', 'garment_image': encode_image(rgba)}

    async def asyncTearDown(self):
        await self.client.aclose()

    async def prepare(self, image, **patched):
        with patch.object(vision.runtime, 'prepare', **patched) as prepare:
            response = await self.client.post('/api/ai/validate-and-matting', json={'image': image})
        return response, prepare

    async def try_on(self, person, garments):
        with patch.object(vision.runtime, 'render', side_effect=AssertionError('model must not run')) as render:
            response = await self.client.post('/api/ai/try-on', json={'person_image': person, 'garments': garments})
        self.assertFalse(render.called)
        return response

    async def test_spoofed_mime_and_non_image_bytes_are_rejected_before_the_model(self):
        gif = image_bytes(Image.new('RGB', (240, 320), 'red'), 'GIF')
        payloads = {
            'gif labelled png': raw_uri(gif, 'png'),
            'php script labelled jpeg': raw_uri(b'<?php system($_GET["c"]); ?>', 'jpeg'),
            'html labelled webp': raw_uri(b'<html><script>alert(1)</script></html>', 'webp'),
            'svg': raw_uri(b'<svg xmlns="http://www.w3.org/2000/svg"/>', 'svg+xml'),
            'truncated png': raw_uri(image_bytes(Image.new('RGB', (240, 320)), 'PNG')[:60]),
            'not base64': 'data:image/png;base64,***',
            'remote url': 'https://example.com/person.png',
            'local path': 'C:/Windows/win.ini',
        }
        for name, image in payloads.items():
            with self.subTest(name):
                response, prepare = await self.prepare(image, side_effect=AssertionError('model must not run'))
                self.assertEqual(response.status_code, 422)
                self.assertFalse(prepare.called)
                self.assertNotIn('image', response.json())
                self.assertEqual(response.status_code, (await self.try_on(image, [self.garment])).status_code)
        self.assertEqual((await self.try_on(self.person, [{**self.garment, 'garment_image': payloads['gif labelled png']}])).status_code, 422)

    async def test_the_real_format_decides_not_the_declared_mime(self):
        # A JPEG sent as image/png is still a supported image; the bytes, not the label, are checked.
        jpeg = raw_uri(image_bytes(Image.new('RGB', (240, 320), 'blue'), 'JPEG'), 'png')
        self.assertEqual(decode_image(jpeg).size, (240, 320))

    async def test_oversized_uploads_and_pixel_bombs_are_rejected(self):
        bomb = image_bytes(Image.new('1', (6000, 5000)), 'PNG')  # 30 MP, yet only a few KB on the wire
        self.assertLess(len(bomb), 200_000)
        too_long = 'data:image/png;base64,' + 'A' * 14_000_000
        for name, image in (('pixel bomb', raw_uri(bomb)), ('payload over 10 MB', too_long)):
            with self.subTest(name):
                response, prepare = await self.prepare(image, side_effect=AssertionError('model must not run'))
                self.assertEqual(response.status_code, 422)
                self.assertFalse(prepare.called)
        self.assertIn('25 triệu', (await self.prepare(raw_uri(bomb)))[0].json()['detail'])
        with self.assertRaises(InputError): normalize_person(Image.new('RGB', (199, 400)))
        with self.assertRaises(InputError): normalize_person(Image.new('RGB', (1900, 1000)))

    async def test_request_shape_is_strict(self):
        cases = {
            'unknown field': {'image': self.person, 'callback_url': 'http://attacker.test'},
            'missing image': {},
            'wrong type': {'image': 123},
            'bad framing': {'image': self.person, 'preferred_framing': 'portrait_close'},
        }
        for name, body in cases.items():
            with self.subTest(name):
                with patch.object(vision.runtime, 'prepare', side_effect=AssertionError('model must not run')):
                    self.assertEqual((await self.client.post('/api/ai/validate-and-matting', json=body)).status_code, 422)
        too_many = [{**self.garment, 'id': f'item-{index}'} for index in range(5)]
        for garments in (too_many, [{**self.garment, 'id': ''}], [{**self.garment, 'id': 'x' * 101}]):
            self.assertEqual((await self.try_on(self.person, garments)).status_code, 422)
        response = await self.client.post('/api/ai/try-on', content=b'{not json', headers={'Content-Type': 'application/json'})
        self.assertEqual(response.status_code, 422)

    async def test_several_people_or_no_visible_face_get_a_reason_and_no_image(self):
        person = {'pose_keypoints_2d': points().ravel().tolist()}
        no_face = points(); no_face[[0, 15, 16]] = 0
        close_up = points(); close_up[[9, 12]] = 0
        cases = {
            'two people': ([person, person], 'đúng một người'),
            'nobody': ([], 'đúng một người'),
            'face hidden': ([{'pose_keypoints_2d': no_face.ravel().tolist()}], 'khuôn mặt'),
            'close-up without hips': ([{'pose_keypoints_2d': close_up.ravel().tolist()}], 'hai bên hông'),
        }
        for name, (people, reason) in cases.items():
            with self.subTest(name):
                response, _ = await self.prepare(self.person, side_effect=lambda *args, people=people, **kwargs: check_pose(people, 768, 1024))
                self.assertEqual(response.status_code, 422)
                self.assertIn(reason, response.json()['detail'])
                self.assertNotIn('image', response.json())

    async def test_catvton_contract_limits_items_and_slots(self):
        from unittest.mock import Mock
        output = Image.new('RGB', (768, 1024), '#204060')
        prepared = PreparedPerson(Image.new('RGB', (768, 1024), 'white'), Image.new('L', (768, 1024)), Image.new('RGB', (768, 1024)), points(), 'full_body')
        catvton = SimpleNamespace(engine_name='catvton', label='CatVTON', render_items=Mock(return_value=(output, 'full_body')),
                                  prepare=Mock(return_value=prepared),
                                  settings=SimpleNamespace(model_version=lambda: 'catvton-test', preprocessing_version='seg-test'))
        item = lambda **fields: {**self.garment, **fields}
        with patch.object(vision, 'runtime', catvton):
            response = await self.client.post('/api/ai/validate-and-matting', json={'image': self.person})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()['engine'], 'segformer-b2-clothes')
            self.assertEqual((response.json()['maxGarments'], response.json()['supportedSlots']), (3, ['top', 'outer', 'bottom', 'dress']))
            for garments in ([item(id=f'item-{index}') for index in range(4)], [item(slot='hat')]):
                response = await self.client.post('/api/ai/try-on', json={'person_image': self.person, 'garments': garments})
                self.assertEqual(response.status_code, 422)
            self.assertFalse(catvton.render_items.called)
            garments = [item(id='tee', slot=''), item(id='skirt', slot='', category='bottoms'),
                        item(id='blazer', slot='', cut='blazer')]
            response = await self.client.post('/api/ai/try-on', json={'person_image': self.person, 'garments': garments})
            self.assertEqual(response.status_code, 200)
            self.assertEqual((response.json()['engine'], response.json()['modelVersion']), ('catvton', 'catvton-test'))
            self.assertEqual([entry['slot'] for entry in catvton.render_items.call_args.args[1]], ['top', 'bottom', 'outer'])
            dress = [item(id='dress', slot='', category='dresses')]
            await self.client.post('/api/ai/try-on', json={'person_image': self.person, 'garments': dress})
            self.assertEqual(catvton.render_items.call_args.args[1][0]['slot'], 'dress')
            catvton.prepare.side_effect = ModelUnavailable('Thiếu trọng số SegFormer.')
            response = await self.client.post('/api/ai/validate-and-matting', json={'image': self.person})
            self.assertEqual((response.status_code, response.json()['detail']), (503, 'Thiếu trọng số SegFormer.'))

    async def test_unexpected_failures_return_503_without_internals_and_the_service_keeps_serving(self):
        secret = RuntimeError(r'CUDA out of memory at C:\Users\someone\models\gen.pth')
        with self.assertLogs('app', 'ERROR'):
            response, _ = await self.prepare(self.person, side_effect=secret)
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('gen.pth', response.text)
        self.assertNotIn('Traceback', response.text)
        with patch.object(vision.runtime, 'render', side_effect=MemoryError()), self.assertLogs('app', 'ERROR'):
            response = await self.client.post('/api/ai/try-on', json={'person_image': self.person, 'garments': [self.garment]})
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('image', response.json())
        self.assertEqual((await self.client.get('/health')).status_code, 200)
        prepared = PreparedPerson(Image.new('RGB', (768, 1024), 'white'), Image.new('L', (768, 1024)), Image.new('RGB', (768, 1024)), points(), 'half_body')
        response, _ = await self.prepare(self.person, return_value=prepared)
        self.assertEqual(response.status_code, 200)


if __name__ == '__main__':
    unittest.main()

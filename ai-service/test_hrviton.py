"""HR-VITON adapter tests. No trained checkpoint or GPU: upstream networks run with random weights."""
import os
import sys
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import httpx

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).parent))
from hrviton import densepose
from hrviton.config import HrVitonSettings
from hrviton.engine import HrVitonEngine, keep_original
from hrviton.runtime import HrVitonRuntime
from viton.engine import load_source
from viton.images import decode_image, encode_image
from viton.preprocessing import PreparedPerson

JOINTS = {0: (384, 120), 1: (384, 230), 2: (280, 250), 3: (250, 420), 4: (240, 580),
          5: (488, 250), 6: (518, 420), 7: (528, 580), 8: (384, 560), 9: (330, 560), 12: (438, 560)}


def front_person():
    """A front-facing LIP20 parse with matching BODY_25 keypoints, 768 x 1024."""
    keypoints = np.zeros((25, 3), np.float32)
    for index, xy in JOINTS.items():
        keypoints[index] = [*xy, .9]
    parse = Image.new('L', (768, 1024), 0)
    draw = ImageDraw.Draw(parse)
    draw.rectangle((280, 250, 488, 600), fill=5)                      # upper clothes
    for side in ((2, 3, 4), (5, 6, 7)):                                # bare arms
        draw.line([JOINTS[index] for index in side], fill=14, width=40)
    draw.ellipse((330, 60, 438, 200), fill=13)                         # face
    draw.rectangle((215, 270, 235, 330), fill=2)                       # hair over the shoulder
    return parse, keypoints


class PseudoDensePoseTests(unittest.TestCase):
    def test_parts_follow_bones_and_sides(self):
        parse, keypoints = front_person()
        parts = densepose.part_index(parse, keypoints)
        self.assertEqual(parts[400, 384], densepose.TORSO)
        self.assertEqual(parts[335, 265], 16)    # person's right upper arm (image left)
        self.assertEqual(parts[500, 245], 22)    # person's right forearm
        self.assertEqual(parts[335, 503], 15)    # person's left upper arm
        self.assertEqual(parts[500, 523], 21)
        self.assertEqual(parts[130, 350], densepose.HEAD_RIGHT)
        self.assertEqual(parts[130, 420], densepose.HEAD_LEFT)
        self.assertEqual(parts[300, 225], 0)     # hair below the neck is not body
        self.assertEqual(parts[900, 100], 0)

    def test_render_uses_detectron2_parula_colours(self):
        parse, keypoints = front_person()
        image = densepose.render(parse, keypoints)
        self.assertEqual(image.size, (768, 1024))
        np.testing.assert_allclose(image.getpixel((384, 400)), (20, 80, 194), atol=3)
        self.assertEqual(image.getpixel((5, 5)), (0, 0, 0))

    def test_half_body_photo_without_knees_still_maps_the_hips(self):
        parse, keypoints = front_person()
        ImageDraw.Draw(parse).rectangle((300, 600, 470, 1023), fill=9)     # trousers to the frame edge
        parts = densepose.part_index(parse, keypoints)
        self.assertEqual(parts[800, 340], 9)     # right thigh continues the torso axis
        self.assertEqual(parts[800, 430], 10)


class DensePoseModelTests(unittest.TestCase):
    @staticmethod
    def fake_export(boxes):
        import torch

        def run(image):
            count = len(boxes)
            coarse = torch.zeros(count, 2, 112, 112)
            coarse[:, 1, :, :56] = 1                      # body on the left half of each box
            fine = torch.zeros(count, 25, 112, 112)
            fine[:, 2] = 1                                 # torso everywhere the body is
            uv = torch.zeros(count, 25, 112, 112)
            return torch.tensor(boxes, dtype=torch.float32).reshape(-1, 4), coarse, fine, uv, uv
        return run

    def test_parts_are_the_fine_index_where_the_coarse_map_says_body_inside_the_box(self):
        model = densepose.DensePoseModel(Path('unused.torchscript'))
        model._model = self.fake_export([[100, 200, 300, 600]])
        parts = model.part_index(Image.new('RGB', (768, 1024)))
        self.assertEqual(parts.shape, (1024, 768))
        self.assertEqual(parts[400, 150], densepose.TORSO)
        self.assertEqual(parts[400, 250], 0)              # right half of the box is background
        self.assertEqual(parts[100, 150], 0)              # above the box

    def test_no_person_found_returns_none_and_the_engine_falls_back_to_the_approximation(self):
        model = densepose.DensePoseModel(Path('unused.torchscript'))
        model._model = self.fake_export([])
        self.assertIsNone(model.part_index(Image.new('RGB', (768, 1024))))
        engine = HrVitonEngine(replace(HrVitonSettings.from_env(), densepose=None))
        engine.densepose = model
        parse, keypoints = front_person()
        prepared = PreparedPerson(Image.new('RGB', (768, 1024)), parse, Image.new('RGB', (768, 1024)), keypoints, 'half_body')
        np.testing.assert_array_equal(engine.part_index(prepared), densepose.part_index(parse, keypoints))

    def test_settings_use_the_model_file_when_present_and_version_records_it(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'densepose.torchscript'
            settings = replace(HrVitonSettings.from_env(), densepose=path)
            self.assertIsNone(settings.densepose_model())
            pseudo = settings.model_version()
            path.write_bytes(b'torchscript')
            self.assertEqual(settings.densepose_model(), path)
            self.assertNotEqual(settings.model_version(), pseudo)
            with patch.dict(os.environ, {'HRVITON_DENSEPOSE': 'pseudo'}):
                self.assertIsNone(settings.densepose_model())
                self.assertEqual(settings.model_version(), pseudo)


class KeepOriginalTests(unittest.TestCase):
    def test_only_the_old_and_new_garment_come_from_the_generator(self):
        parse, _ = front_person()
        ImageDraw.Draw(parse).rectangle((290, 601, 480, 1000), fill=9)    # trousers
        ImageDraw.Draw(parse).rectangle((360, 250, 408, 450), fill=0)     # deep neckline, longer than 15 % of the height
        photo = Image.new('RGB', (768, 1024), (200, 30, 30))
        generated = Image.new('RGB', (384, 512), (30, 30, 200))
        new_cloth = np.zeros((512, 384), bool)
        new_cloth[300:400, 100:300] = True                                # the new top runs lower than the old one
        new_cloth[200:300, 20:30] = True                                  # a sleeve strip warped off the body
        result = np.asarray(keep_original(photo, parse, generated, new_cloth))
        for x, y in ((300, 400), (384, 700), (384, 225), (384, 440)):     # old top, new top below it, neck, neckline
            self.assertEqual(tuple(result[y, x]), (30, 30, 200))
        for x, y in ((384, 120), (240, 560), (40, 40), (384, 950), (50, 500)):  # face, hand, background, legs, strip
            self.assertEqual(tuple(result[y, x]), (200, 30, 30))
        edge = result[803, 384]                                           # seam at the bottom of the new top is blended
        self.assertTrue(30 < edge[0] < 200 and 30 < edge[2] < 200)

    def test_turning_it_off_changes_the_model_version(self):
        settings = HrVitonSettings.from_env()
        with patch.dict(os.environ, {'HRVITON_KEEP_PHOTO': '1'}):
            kept = settings.model_version()
        with patch.dict(os.environ, {'HRVITON_KEEP_PHOTO': '0'}):
            self.assertNotEqual(settings.model_version(), kept)


class HrVitonAdapterTests(unittest.TestCase):
    def test_manifest_lists_hr_viton_weights_and_version_follows_them(self):
        with tempfile.TemporaryDirectory() as folder:
            settings = replace(HrVitonSettings.from_env(), tocg=Path(folder) / 'tocg.pth', gen=Path(folder) / 'gen.pth')
            self.assertEqual(set(settings.inference_assets()),
                             {'networks', 'network_generator', 'dataset', 'parse_agnostic', 'tocg', 'gen'})
            missing = settings.missing(inference_only=True)
            self.assertIn('tocg', missing)
            self.assertNotIn('networks', missing)
            version = settings.model_version()
            settings.gen.write_bytes(b'checkpoint')
            self.assertNotEqual(settings.model_version(), version)
            status = HrVitonRuntime(settings).status()
            self.assertEqual(status['engine'], 'hr-viton')
            self.assertFalse(status['ready'])
            self.assertEqual(status['capabilities']['supportedSlots'], ['top'])

    def test_model_version_comes_from_installed_model_json_unless_overridden(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / 'model.json').write_text('{"version": "kaggle-gen4-step20000"}', encoding='utf-8')
            with patch.dict(os.environ, {'HRVITON_CHECKPOINT_DIR': folder, 'HRVITON_MODEL_VERSION': ''}):
                self.assertEqual(HrVitonSettings.from_env().revision, 'kaggle-gen4-step20000')
            with patch.dict(os.environ, {'HRVITON_CHECKPOINT_DIR': folder, 'HRVITON_MODEL_VERSION': 'manual'}):
                self.assertEqual(HrVitonSettings.from_env().revision, 'manual')
            with patch.dict(os.environ, {'HRVITON_CHECKPOINT_DIR': str(Path(folder) / 'none'), 'HRVITON_MODEL_VERSION': ''}):
                self.assertEqual(HrVitonSettings.from_env().revision, '')

    def test_upstream_networks_run_the_test_generator_flow_on_cpu(self):
        # Verifies the adapter wiring with small random networks, not visual quality.
        import torch
        settings = replace(HrVitonSettings.from_env(), fine_width=192, fine_height=256, device='cpu', densepose=None)
        source = settings.source
        networks = load_source(source / 'networks.py', 'test_hrviton_networks')
        generators = load_source(source / 'network_generator.py', 'test_hrviton_generator')
        opt = SimpleNamespace(cuda=False, warp_feature='T1', out_layer='relu', semantic_nc=13, output_nc=13,
                              gen_semantic_nc=7, fine_width=192, fine_height=256, num_upsampling_layers='most',
                              ngf=8, norm_G='spectralaliasinstance', init_type='xavier', init_variance=.02)
        engine = HrVitonEngine(settings)
        engine.device, engine.opt, engine.networks = torch.device('cpu'), opt, networks
        engine.dataset = load_source(source / 'cp_dataset_test.py', 'test_hrviton_dataset').CPDatasetTest
        engine.parse_agnostic = load_source(source / 'get_parse_agnostic.py', 'test_hrviton_parse').get_im_parse_agnostic
        engine.tocg = networks.ConditionGenerator(opt, input1_nc=4, input2_nc=16, output_nc=13, ngf=8,
                                                  norm_layer=torch.nn.BatchNorm2d).eval()
        opt.semantic_nc = 7
        engine.generator = generators.SPADEGenerator(opt, 9).eval()
        seen = []
        engine.tocg.register_forward_pre_hook(lambda module, args: seen.append(('tocg', args[1].shape[1], args[2].shape[1])))
        engine.generator.register_forward_pre_hook(lambda module, args: seen.append(('gen', args[0].shape[1], args[1].shape[1])))
        parse, keypoints = front_person()
        prepared = PreparedPerson(Image.new('RGB', (768, 1024), 'pink'), parse, Image.new('RGB', (768, 1024)), keypoints, 'half_body')
        garment = Image.new('RGBA', (300, 400), (0, 0, 0, 0))
        garment.paste((50, 100, 200, 255), (40, 40, 260, 360))
        output = engine.render(prepared, garment)
        self.assertEqual(seen, [('tocg', 4, 16), ('gen', 9, 7)])
        self.assertEqual(output.size, (768, 1024))
        self.assertEqual(output.mode, 'RGB')


class HrVitonApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        import app as vision
        self.vision = vision
        self.runtime = HrVitonRuntime(HrVitonSettings.from_env())
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=vision.app), base_url='http://test')
        self.image = encode_image(Image.new('RGB', (240, 320), 'red'))
        garment = Image.new('RGBA', (100, 100), (0, 0, 0, 0)); garment.paste((100, 150, 200, 255), (20, 20, 80, 80))
        self.garment = {'id': 'rose-knit', 'garment_image': encode_image(garment)}

    async def asyncTearDown(self):
        await self.client.aclose()

    async def test_try_on_reports_hr_viton_engine_and_its_model_version(self):
        output = Image.new('RGB', (768, 1024), '#123456')
        with patch.object(self.vision, 'runtime', self.runtime),              patch.object(self.runtime, 'render', return_value=(output, 'full_body')):
            health = (await self.client.get('/health')).json()
            response = await self.client.post('/api/ai/try-on', json={'person_image': self.image, 'garments': [self.garment]})
            dress = await self.client.post('/api/ai/try-on', json={'person_image': self.image,
                                                                    'garments': [{**self.garment, 'category': 'dresses'}]})
        self.assertEqual(health['engine'], 'hr-viton')
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual((data['engine'], data['modelVersion']), ('hr-viton', self.runtime.settings.model_version()))
        self.assertEqual(decode_image(data['image']).size, (768, 1024))
        self.assertEqual(dress.status_code, 422)
        self.assertIn('HR-VITON', dress.json()['detail'])


if __name__ == '__main__':
    unittest.main()

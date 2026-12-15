import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import numpy as np
from PIL import Image

AI_DIR = Path(__file__).resolve().parent
if str(AI_DIR) not in sys.path:
    sys.path.insert(0, str(AI_DIR))

from catvton.config import CatVtonSettings, PREPROCESSING_VERSION
from catvton.masking import (
    FACE,
    HAIR,
    LEFT_ARM,
    LEFT_LEG,
    LEFT_SHOE,
    PANTS,
    PreparedCatVtonPerson,
    RIGHT_LEG,
    RIGHT_SHOE,
    UPPER_CLOTHES,
    _split_arm_and_hand,
    build_slot_mask_pair,
    estimate_dress_length,
)
from catvton.pipeline import _compose_result
from catvton.runtime import CatVtonRuntime


class CatVtonQualityOptimizationTests(unittest.TestCase):
    def test_default_settings_use_ddim_30_steps_and_support_dpmpp_override(self):
        with patch.dict('os.environ', {}, clear=False):
            settings = CatVtonSettings.from_env()
            self.assertEqual(settings.scheduler, 'ddim')
            self.assertEqual(settings.steps, 30)
            self.assertEqual(settings.eta, 0.0)
            self.assertEqual(settings.preprocessing_version, PREPROCESSING_VERSION)
            self.assertEqual(PREPROCESSING_VERSION, 'segformer-b2-clothes-v4')

        with patch.dict('os.environ', {'CATVTON_SCHEDULER': 'dpm++'}, clear=False):
            dpm_settings = CatVtonSettings.from_env()
            self.assertEqual(dpm_settings.scheduler, 'dpm++')
            self.assertEqual(dpm_settings.steps, 20)
            self.assertNotEqual(dpm_settings.model_version(), settings.model_version())

    def test_split_arm_and_hand_protects_raised_horizontal_hand(self):
        torso = np.zeros((200, 200), dtype=np.uint8)
        torso[60:140, 70:110] = 1
        arm = np.zeros((200, 200), dtype=np.uint8)
        # Arm raised horizontally to the right (shoulder at x=110, hand at x=180)
        arm[70:90, 110:185] = 1

        proximal, hand = _split_arm_and_hand(arm, torso_mask=torso, keep_ratio=0.85)
        self.assertGreater(proximal.sum(), 0)
        self.assertGreater(hand.sum(), 0)
        # Far right pixels (distal hand) must be classified as hand, near shoulder as proximal
        self.assertEqual(hand[80, 180], 1)
        self.assertEqual(proximal[80, 180], 0)
        self.assertEqual(proximal[80, 115], 1)
        self.assertEqual(hand[80, 115], 0)

    def test_build_slot_mask_pair_and_compose_hard_protect_face_and_hands(self):
        labels = np.zeros((256, 192), dtype=np.uint8)
        labels[20:55, 76:116] = FACE
        labels[10:30, 72:120] = HAIR
        labels[60:150, 66:126] = UPPER_CLOTHES
        labels[65:155, 42:66] = LEFT_ARM
        labels[150:240, 68:124] = PANTS

        inpaint_mask, protect_mask = build_slot_mask_pair(labels, slot='top')
        inpaint_arr = np.asarray(inpaint_mask)
        protect_arr = np.asarray(protect_mask)

        # Inpaint mask must be crisp binary (0 or 255) and never overlap protected face/hand pixels
        self.assertTrue(set(np.unique(inpaint_arr)).issubset({0, 255}))
        self.assertEqual(inpaint_arr[35, 96], 0)
        self.assertEqual(protect_arr[35, 96], 255)
        self.assertEqual(inpaint_arr[150, 54], 0)
        self.assertEqual(protect_arr[150, 54], 255)

        person = Image.new('RGB', (192, 256), (20, 40, 200))
        generated = Image.new('RGB', (192, 256), (220, 30, 30))
        composed = _compose_result(generated, person, inpaint_mask, protect_mask)

        # Face and distal hand must preserve 100% original person pixels
        self.assertEqual(composed.getpixel((96, 35)), (20, 40, 200))
        self.assertEqual(composed.getpixel((54, 150)), (20, 40, 200))
        # Center of torso must take the generated garment pixels
        self.assertEqual(composed.getpixel((96, 105)), (220, 30, 30))

    def test_dress_mask_extends_below_knees_across_legs_while_protecting_shoes(self):
        labels = np.zeros((320, 192), dtype=np.uint8)
        labels[20:55, 76:116] = FACE
        labels[60:140, 68:124] = UPPER_CLOTHES
        # Person originally wearing shorts (ending at y=180) with bare lower legs down to y=285
        labels[140:180, 70:122] = PANTS
        labels[180:285, 72:88] = LEFT_LEG
        labels[180:285, 104:120] = RIGHT_LEG
        labels[285:310, 70:90] = LEFT_SHOE
        labels[285:310, 102:122] = RIGHT_SHOE

        inpaint_mask, protect_mask = build_slot_mask_pair(labels, slot='dress')
        inpaint_arr = np.asarray(inpaint_mask)
        protect_arr = np.asarray(protect_mask)

        # Must cover below-knee legs AND the gap between legs so long dresses aren't cut at the knee
        self.assertEqual(inpaint_arr[240, 80], 255)
        self.assertEqual(inpaint_arr[240, 112], 255)
        self.assertEqual(inpaint_arr[240, 96], 255)
        # Shoes and face remain strictly protected
        self.assertEqual(inpaint_arr[298, 80], 0)
        self.assertEqual(protect_arr[298, 80], 255)
        self.assertEqual(inpaint_arr[35, 96], 0)

    def test_short_dress_auto_detection_preserves_lower_calves(self):
        short_mask = np.zeros((400, 300), dtype=np.uint8)
        short_mask[80:260, 70:230] = 255  # 180x160 -> ratio 1.125 (< 1.45 => short)
        long_mask = np.zeros((400, 300), dtype=np.uint8)
        long_mask[40:360, 80:220] = 255   # 320x140 -> ratio 2.29 (>= 1.45 => long)
        self.assertEqual(estimate_dress_length(short_mask), 'short')
        self.assertEqual(estimate_dress_length(long_mask), 'long')

        labels = np.zeros((320, 192), dtype=np.uint8)
        labels[20:55, 76:116] = FACE
        labels[60:140, 68:124] = UPPER_CLOTHES
        labels[140:180, 70:122] = PANTS
        labels[180:285, 72:88] = LEFT_LEG
        labels[180:285, 104:120] = RIGHT_LEG
        labels[285:310, 70:90] = LEFT_SHOE
        labels[285:310, 102:122] = RIGHT_SHOE

        inpaint_mask, protect_mask = build_slot_mask_pair(labels, slot='dress', dress_length='short')
        inpaint_arr = np.asarray(inpaint_mask)
        protect_arr = np.asarray(protect_mask)

        # Upper thigh/knee is inpainted, while lower calves (y=260) stay protected
        self.assertEqual(inpaint_arr[200, 80], 255)
        self.assertEqual(inpaint_arr[260, 80], 0)
        self.assertEqual(protect_arr[260, 80], 255)

    def test_render_items_parses_person_once_and_preserves_layer_order(self):
        settings = CatVtonSettings.from_env()
        runtime = CatVtonRuntime(settings)
        person = Image.new('RGB', (192, 256), 'white')
        garment = Image.new('RGB', (192, 256), 'black')
        base_prepared = PreparedCatVtonPerson(
            person=person,
            labels=np.zeros((256, 192), dtype=np.uint8),
            upper_mask=Image.new('L', (192, 256), 0),
            framing='full_body',
        )
        seen_slots = []

        def fake_render(prepared, g, mask=None, slot='top'):
            seen_slots.append(slot)
            self.assertIs(prepared.labels, base_prepared.labels)
            return Image.new('RGB', (192, 256), (10 * len(seen_slots), 0, 0))

        with patch.object(CatVtonSettings, 'missing', return_value=[]), \
             patch.object(runtime, 'prepare', return_value=base_prepared) as prepare_mock, \
             patch.object(runtime.engine, 'render', side_effect=fake_render):
            out, framing = runtime.render_items(person, [
                {'slot': 'outer', 'garment': garment},
                {'slot': 'bottom', 'garment': garment},
                {'slot': 'top', 'garment': garment},
            ])

        self.assertEqual(prepare_mock.call_count, 1)
        self.assertEqual(seen_slots, ['bottom', 'top', 'outer'])
        self.assertEqual(framing, 'full_body')
        self.assertEqual(out.getpixel((0, 0)), (30, 0, 0))


class CatVtonAcceleratorTests(unittest.TestCase):
    """GPU-stack choices that must not change the image: attention chunking and offloading."""

    def test_chunked_attention_matches_one_fused_call(self):
        import torch
        import torch.nn.functional as F
        from catvton.pipeline import chunked_attention
        generator = torch.Generator().manual_seed(0)
        query, key, value = (torch.randn(2, 4, 300, 40, generator=generator) for _ in range(3))
        expected = F.scaled_dot_product_attention(query, key, value)
        for chunk in (0, 64, 128, 299, 300, 1024):
            with self.subTest(chunk=chunk):
                torch.testing.assert_close(chunked_attention(query, key, value, chunk), expected, rtol=1e-5, atol=1e-5)
        mask = torch.randn(2, 4, 300, 300, generator=generator)
        torch.testing.assert_close(chunked_attention(query, key, value, 64, attn_mask=mask),
                                   F.scaled_dot_product_attention(query, key, value, attn_mask=mask), rtol=1e-5, atol=1e-5)
        keep = torch.rand(2, 1, 300, 300, generator=generator) > 0.2
        torch.testing.assert_close(chunked_attention(query, key, value, 64, attn_mask=keep),
                                   F.scaled_dot_product_attention(query, key, value, attn_mask=keep), rtol=1e-5, atol=1e-5)

    def test_accelerator_settings_come_from_the_environment(self):
        with patch.dict('os.environ', {'CATVTON_OFFLOAD': ' 0 ', 'CATVTON_ATTENTION_CHUNK': '512'}):
            settings = CatVtonSettings.from_env()
        self.assertEqual((settings.offload, settings.attention_chunk), ('0', '512'))
        with patch.dict('os.environ', {}, clear=True):
            settings = CatVtonSettings.from_env()
        self.assertEqual((settings.offload, settings.attention_chunk), ('auto', 'auto'))

    def test_offload_and_chunk_choices(self):
        import torch
        from catvton.pipeline import CatVtonEngine
        engine = CatVtonEngine(CatVtonSettings.from_env())
        engine.device, engine.dtype = torch.device('cpu'), torch.float32
        self.assertFalse(engine._wants_offload())
        self.assertEqual(engine._attention_chunk(), 0)
        engine.device = torch.device('cuda')
        small, big = (MagicMock(total_memory=gigabytes * 2**30) for gigabytes in (6, 16))
        for offload, memory, expected in (('auto', small, True), ('auto', big, False), ('1', big, True), ('0', small, False)):
            engine.settings = CatVtonSettings(**{**engine.settings.__dict__, 'offload': offload})
            with patch('torch.cuda.get_device_properties', return_value=memory):
                self.assertEqual(engine._wants_offload(), expected, (offload, memory.total_memory))
        for available, expected in ((True, 0), (False, 1024)):
            with patch('catvton.pipeline.fused_attention_available', return_value=available):
                self.assertEqual(engine._attention_chunk(), expected)
        engine.settings = CatVtonSettings(**{**engine.settings.__dict__, 'attention_chunk': '256'})
        self.assertEqual(engine._attention_chunk(), 256)


class CatVtonVaeTilingTests(unittest.TestCase):
    """The VAE sees the whole image; tiles (which shift colours) are only a low-memory fallback."""

    def engine(self, vae_tiling='auto'):
        from catvton.pipeline import CatVtonEngine
        engine = CatVtonEngine(CatVtonSettings(Path('.'), Path('.'), Path('.'), Path('.'), vae_tiling=vae_tiling))
        engine.vae = MagicMock(use_tiling=False)
        engine.vae.enable_tiling.side_effect = lambda: setattr(engine.vae, 'use_tiling', True)
        return engine

    def test_whole_image_is_used_when_memory_is_enough(self):
        import torch
        engine, seen = self.engine(), []
        before = torch.backends.cudnn.benchmark
        torch.backends.cudnn.benchmark = True
        try:
            self.assertEqual(engine._run_vae(lambda: seen.append(torch.backends.cudnn.benchmark) or 'ok'), 'ok')
            self.assertTrue(torch.backends.cudnn.benchmark)
        finally:
            torch.backends.cudnn.benchmark = before
        self.assertEqual(seen, [False])
        engine.vae.enable_tiling.assert_not_called()

    def test_auto_retries_once_with_512_px_tiles_after_running_out_of_memory(self):
        import torch
        engine = self.engine()
        call = MagicMock(side_effect=[torch.OutOfMemoryError('full image'), 'tiled'])
        with self.assertLogs('catvton.pipeline', 'WARNING'):
            self.assertEqual(engine._run_vae(call), 'tiled')
        self.assertEqual((engine.vae.tile_sample_min_size, engine.vae.tile_latent_min_size), (512, 64))
        again = MagicMock(side_effect=torch.OutOfMemoryError('tiles do not fit either'))
        with self.assertRaises(torch.OutOfMemoryError):
            engine._run_vae(again)
        self.assertEqual(again.call_count, 1)

    def test_never_tiles_when_disabled(self):
        import torch
        engine = self.engine('0')
        with self.assertRaises(torch.OutOfMemoryError):
            engine._run_vae(MagicMock(side_effect=torch.OutOfMemoryError('full image')))
        engine.vae.enable_tiling.assert_not_called()

    def test_setting_comes_from_the_environment_and_changes_the_model_version(self):
        with patch.dict('os.environ', {}, clear=True):
            auto = CatVtonSettings.from_env()
        with patch.dict('os.environ', {'CATVTON_VAE_TILING': '1'}, clear=True):
            tiled = CatVtonSettings.from_env()
        self.assertEqual((auto.vae_tiling, tiled.vae_tiling), ('auto', '1'))
        self.assertNotEqual(auto.model_version(), tiled.model_version())


if __name__ == '__main__':
    unittest.main()

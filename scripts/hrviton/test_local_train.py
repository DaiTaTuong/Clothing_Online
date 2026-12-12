import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import local_train  # noqa: E402
import pipeline  # noqa: E402

# The upstream lines the Kaggle and local patches rewrite, laid out like train_condition.py.
FAKE_UPSTREAM = {
    'train_condition.py': '''import os
import time
import numpy as np
from tqdm import tqdm
from networks import make_grid as mkgrid


def train(opt, train_loader, tocg, D):
    for step in tqdm(range(opt.load_step, opt.keep_step)):
        iter_start_time = time.time()
        inputs = train_loader.next_batch()
        x = inputs.astype(np.float)
        out = tocg(input1, input2)
        grid = mkgrid(N, iH, iW)


def main(opt, tocg, D):
    if not opt.tocg_checkpoint == '' and os.path.exists(opt.tocg_checkpoint):
        load_checkpoint(tocg, opt.tocg_checkpoint)
    train(opt, None, tocg, D)
''',
    'utils.py': 'import numpy as np\nx = [1].astype(np.int)\n',
    'cp_dataset.py': 'a = dict(interpolation=2)\nb = dict(interpolation=0)\n',
    'networks.py': ('net = models.vgg19(pretrained=True)\n'
                    'def load_checkpoint(model, checkpoint_path, opt):\n'
                    '    log = model.load_state_dict(torch.load(checkpoint_path), strict=False)\n'),
}


def fake_upstream(folder):
    for name, text in FAKE_UPSTREAM.items():
        (folder / name).write_text(text, encoding='utf-8')
    return folder


def fake_dataset(base):
    root = base / 'zalando'
    for split in ('train', 'test'):
        for name in local_train.DATA_DIRS:
            (root / split / name).mkdir(parents=True)
    (root / 'train_pairs.txt').write_text('a.jpg a.jpg\n')
    return root


class PatchTests(unittest.TestCase):
    def test_patched_train_condition_stops_on_time_and_resumes_the_discriminator(self):
        with tempfile.TemporaryDirectory() as tmp:
            upstream = Path(tmp) / 'src'
            upstream.mkdir()
            source = local_train.prepare_source(fake_upstream(upstream), Path(tmp) / 'run' / 'HR-VITON')
            text = (source / 'train_condition.py').read_text(encoding='utf-8')
            compile(text, 'train_condition.py', 'exec')
            self.assertIn("_MAX_SEC = float(os.environ.get('MAX_TRAIN_SECONDS', 'inf'))", text)
            self.assertIn('dung o step {step}', text)
            self.assertIn("load_checkpoint(D, os.environ['D_CHECKPOINT'], opt)", text)
            self.assertIn('tocg(opt, input1, input2)', text)
            self.assertIn("print('loaded'", (source / 'networks.py').read_text(encoding='utf-8'))

    def test_prepare_source_starts_from_a_fresh_copy(self):
        with tempfile.TemporaryDirectory() as tmp:
            upstream = Path(tmp) / 'src'
            upstream.mkdir()
            fake_upstream(upstream)
            target = Path(tmp) / 'run' / 'HR-VITON'
            local_train.prepare_source(upstream, target)
            local_train.prepare_source(upstream, target)    # a second run patches a new copy, not the patched one
            self.assertEqual((target / 'train_condition.py').read_text(encoding='utf-8').count('_MAX_SEC = '), 1)


class RunTests(unittest.TestCase):
    def test_last_step_prefers_the_time_limit_message(self):
        log = 'step:     5100, time: 1.0\nstep:     5200, time: 1.0\n'
        self.assertEqual(local_train.last_step(log), 5200)
        self.assertEqual(local_train.last_step(log + 'Het thoi gian train (8.00h), dung o step 5234\n'), 5234)
        self.assertIsNone(local_train.last_step('nothing yet'))

    def test_find_dataroot_checks_every_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = fake_dataset(Path(tmp))
            self.assertEqual(local_train.find_dataroot(tmp), root)
            (root / 'test' / 'image-densepose').rmdir()
            with self.assertRaisesRegex(local_train.LocalTrainError, 'test/image-densepose'):
                local_train.find_dataroot(tmp)

    def test_resume_point_reads_weights_and_step_of_a_pulled_kernel(self):
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            out = pipeline.output_dir('hr-viton-train-2', work)
            (out / 'checkpoints' / 'kaggle_tocg').mkdir(parents=True)
            (out / 'checkpoints' / 'kaggle_tocg' / 'tocg_final.pth').write_bytes(b'tocg')
            (out / 'checkpoints' / 'kaggle_tocg' / 'D_final.pth').write_bytes(b'd')
            (out / 'train.log').write_text('step:     4900, time: 1\nstep:     5000, time: 1\nFinished training\n')
            tocg, dis, step = local_train.resume_point('hr-viton-train-2', work)
            self.assertEqual((tocg.name, dis.name, step), ('tocg_final.pth', 'D_final.pth', 5000))
            # a local run records where it stopped; that wins over the log
            kernel = pipeline.kernel_dir('hr-viton-train-2', work)
            kernel.mkdir(parents=True)
            (kernel / 'pipeline.json').write_text(json.dumps({'stop_step': 7000}))
            self.assertEqual(local_train.resume_point('hr-viton-train-2', work)[2], 7000)

    def test_command_resumes_from_the_loaded_step(self):
        argv = local_train.command('py', Path('src'), Path('data'), Path('runs/x'), 'kaggle_tocg', 8, 4,
                                   5000, 105000, 2000, 5000, tocg=Path('tocg_final.pth'))
        joined = ' '.join(argv)
        for part in ('--load_step 5000', '--keep_step 105000', '--val_count 5000', '-b 8',
                     '--tocg_checkpoint tocg_final.pth', '--occlusion'):
            self.assertIn(part, joined)


STOP_LOG = 'step:    13500, time: 1' + chr(10) + 'Het thoi gian train (6.00h), dung o step 13520' + chr(10)


class GeneratorTests(unittest.TestCase):
    def test_gen_resume_point_reads_both_networks_and_the_kaggle_stop_step(self):
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            out = pipeline.output_dir('hr-viton-gen-3', work)
            (out / 'checkpoints' / 'kaggle_gen').mkdir(parents=True)
            (out / 'checkpoints' / 'kaggle_gen' / 'gen_model_final.pth').write_bytes(b'g')
            with self.assertRaisesRegex(local_train.LocalTrainError, 'dis_model_final.pth'):
                local_train.gen_resume_point('hr-viton-gen-3', work)
            (out / 'checkpoints' / 'kaggle_gen' / 'dis_model_final.pth').write_bytes(b'd')
            (out / 'train_gen.log').write_text(STOP_LOG)
            gen, dis, step = local_train.gen_resume_point('hr-viton-gen-3', work)
            self.assertEqual((gen.name, dis.name, step), ('gen_model_final.pth', 'dis_model_final.pth', 13520))

    def test_gen_command_matches_the_kaggle_notebook(self):
        argv = local_train.gen_command('py', Path('data'), Path('runs/g'), 'kaggle_gen', 4, 4, Path('tocg.pth'),
                                       13520, 2000, 2500, gen=Path('gen.pth'), dis=Path('dis.pth'))
        joined = ' '.join(argv)
        for part in ('train_generator.py', '--fine_height 512', '--fine_width 384', '--keep_step 100000',
                     '--decay_step 100000', '--tocg_checkpoint tocg.pth', '--gen_checkpoint gen.pth',
                     '--dis_checkpoint dis.pth', '--load_step 13520', '--lpips_count 2500', '--occlusion', '-b 4'):
            self.assertIn(part, joined)
        fresh = ' '.join(local_train.gen_command('py', Path('data'), Path('runs/g'), 'kaggle_gen', 4, 4,
                                                 Path('tocg.pth'), 0, 2000, 2500))
        self.assertNotIn('--gen_checkpoint', fresh)

    def test_gen_command_decays_the_learning_rate_from_the_resume_step(self):
        joined = ' '.join(local_train.gen_command('py', Path('data'), Path('runs/g'), 'kaggle_gen', 4, 4, Path('tocg.pth'),
                                                  18000, 2000, 2500, gen=Path('gen.pth'), dis=Path('dis.pth'), decay=6000))
        self.assertIn('--keep_step 18000', joined)
        self.assertIn('--decay_step 6000', joined)
        self.assertNotIn('--G_lr', joined)
        scaled = ' '.join(local_train.gen_command('py', Path('data'), Path('runs/g'), 'kaggle_gen', 4, 4, Path('tocg.pth'),
                                                  22000, 2000, 2500, gen=Path('gen.pth'), dis=Path('dis.pth'),
                                                  decay=4000, lr_scale=.25))
        self.assertIn('--G_lr 2.5e-05', scaled)
        self.assertIn('--D_lr 0.0001', scaled)


if __name__ == '__main__':
    unittest.main()

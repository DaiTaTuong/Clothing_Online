import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import notebooks  # noqa: E402
import pipeline  # noqa: E402


def code_cells(notebook):
    return [cell['source'] for cell in notebook['cells'] if cell['cell_type'] == 'code']


def compiles(source):
    """Notebook cells are Python apart from IPython `!` shell lines."""
    python = '\n'.join('pass' if line.lstrip().startswith('!') else line for line in source.splitlines())
    compile(python, '<cell>', 'exec')


class NotebookTests(unittest.TestCase):
    def test_every_code_cell_is_valid_python(self):
        for notebook in (notebooks.condition_notebook(), notebooks.generator_notebook('tocg'),
                         notebooks.generator_notebook('tocg', resume_from='gen-a'),
                         notebooks.evaluation_notebook('tocg', 'gen-b', ['gen-a'])):
            for source in code_cells(notebook):
                compiles(source)

    def test_generator_resumes_only_when_asked(self):
        fresh = '\n'.join(code_cells(notebooks.generator_notebook('tocg')))
        resumed = '\n'.join(code_cells(notebooks.generator_notebook('tocg', resume_from='hr-viton-gen-3', max_hours=4)))
        self.assertNotIn('--load_step', fresh)
        self.assertIn('--gen_checkpoint {GEN_CKPT} --dis_checkpoint {DIS_CKPT} --load_step {LOAD_STEP}', resumed)
        self.assertIn('MAX_HOURS   = 4', resumed)
        self.assertIn('dung o step', resumed)

    def test_evaluation_reads_the_named_kernels(self):
        source = '\n'.join(code_cells(notebooks.evaluation_notebook('hr-viton-train-2', 'hr-viton-gen-3',
                                                                    ['hr-viton-gen', 'hr-viton-gen-2'])))
        self.assertIn('GEN_SLUG = "hr-viton-gen-3"', source)
        self.assertIn("GEN_LINEAGE = ['hr-viton-gen', 'hr-viton-gen-2', 'hr-viton-gen-3']", source)


class PipelineTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.work = Path(self.folder.name)

    def tearDown(self):
        self.folder.cleanup()

    def test_build_writes_kernel_and_follows_the_resume_chain_for_eval(self):
        pipeline.build('gen', 'hr-viton-gen-3', 'someone', self.work, resume_from='hr-viton-gen-2')
        pipeline.build('gen', 'hr-viton-gen-4', 'someone', self.work, resume_from='hr-viton-gen-3')
        target = pipeline.kernel_dir('hr-viton-gen-4', self.work)
        metadata = json.loads((target / 'kernel-metadata.json').read_text(encoding='utf-8'))
        self.assertEqual(metadata['id'], 'someone/hr-viton-gen-4')
        self.assertEqual(metadata['code_file'], 'hr-viton-gen-4.ipynb')
        self.assertEqual(metadata['kernel_sources'], ['someone/hr-viton-train-2', 'someone/hr-viton-gen-3'])
        self.assertEqual(metadata['dataset_sources'], [notebooks.DATASET])
        json.loads((target / 'hr-viton-gen-4.ipynb').read_text(encoding='utf-8'))

        self.assertEqual(pipeline.lineage('hr-viton-gen-4', self.work), ['hr-viton-gen-2', 'hr-viton-gen-3'])
        pipeline.build('eval', 'hr-viton-eval', 'someone', self.work, gen='hr-viton-gen-4')
        metadata = json.loads((pipeline.kernel_dir('hr-viton-eval', self.work) / 'kernel-metadata.json').read_text())
        self.assertEqual(metadata['kernel_sources'], ['someone/hr-viton-train-2', 'someone/hr-viton-gen-2',
                                                      'someone/hr-viton-gen-3', 'someone/hr-viton-gen-4'])

    def test_status_parsing_and_wait(self):
        self.assertEqual(pipeline.parse_status('a/b has status "KernelWorkerStatus.RUNNING"'), 'RUNNING')
        self.assertEqual(pipeline.parse_status('a/b has status "complete"'), 'COMPLETE')
        states = iter(['QUEUED', 'RUNNING', 'COMPLETE'])
        sleeps = []
        state = pipeline.wait('k', 'o', interval=5, check=lambda *_: next(states), sleep=sleeps.append)
        self.assertEqual((state, sleeps), ('COMPLETE', [5, 5]))
        with self.assertRaises(pipeline.PipelineError):
            pipeline.wait('k', 'o', check=lambda *_: 'ERROR', sleep=lambda _: None)

    def test_install_copies_weights_and_writes_the_model_version(self):
        tocg = pipeline.output_dir('hr-viton-train-2', self.work) / 'checkpoints' / 'kaggle_tocg'
        gen = pipeline.output_dir('hr-viton-gen-4', self.work) / 'checkpoints' / 'kaggle_gen'
        tocg.mkdir(parents=True)
        gen.mkdir(parents=True)
        (tocg / 'tocg_final.pth').write_bytes(b'tocg')
        (gen / 'gen_model_final.pth').write_bytes(b'gen')
        (gen.parents[1] / 'train_gen.log').write_text('...\nHet thoi gian train (6.00h), dung o step 20431\n')
        checkpoints = self.work / 'checkpoints'
        model = pipeline.install('hr-viton-gen-4', work=self.work, checkpoints=checkpoints)
        self.assertEqual(model['version'], 'kaggle-gen4-step20431')
        self.assertEqual((checkpoints / 'gen_model_final.pth').read_bytes(), b'gen')
        self.assertEqual((checkpoints / 'tocg_final.pth').read_bytes(), b'tocg')
        self.assertEqual(json.loads((checkpoints / 'model.json').read_text())['gen_kernel'], 'hr-viton-gen-4')

    def test_install_without_pulled_output_says_what_to_do(self):
        with self.assertRaisesRegex(pipeline.PipelineError, 'run pull first'):
            pipeline.install('hr-viton-gen-9', work=self.work, checkpoints=self.work / 'checkpoints')

    def test_kernel_title_slugifies_back_to_the_slug(self):
        slugify = lambda title: '-'.join(title.lower().split())
        for slug in ('hr-viton-gen-4', 'hr-viton-eval', 'hr-viton-train-3', 'my-run'):
            self.assertEqual(slugify(pipeline.kernel_title(slug)), slug)
        self.assertEqual(pipeline.kernel_title('hr-viton-gen-3'), 'HR-VITON gen 3')

    def test_model_version_matches_the_current_naming(self):
        self.assertEqual(pipeline.model_version('hr-viton-gen-2', 9121), 'kaggle-gen2-step9121')
        self.assertEqual(pipeline.model_version('hr-viton-gen', None), 'kaggle-gen')


if __name__ == '__main__':
    unittest.main()

"""Source patches applied inside the Kaggle notebooks to sangyun884/HR-VITON.

Upstream targets PyTorch 1.8; Kaggle ships current PyTorch, numpy and torchvision. Each string
below is the code of one notebook cell and runs after the repository is cloned to REPO_DIR.
The `patch` helper fails loudly when a target line is missing, so an upstream change is noticed.
"""

HELPER = r'''
import pathlib, shutil, glob, importlib.util
ROOT = pathlib.Path(REPO_DIR)

def patch(fname, pairs):
    p = ROOT / fname
    s = p.read_text()
    for old, new in pairs:
        assert s.count(old) > 0, f"{fname}: khong tim thay {old!r}"
        s = s.replace(old, new)
    p.write_text(s)
    print(f"patched {fname}")
'''.strip()

CONDITION = r'''
# numpy >= 1.24 da bo np.float / np.int
patch("train_condition.py", [(".astype(np.float)", ".astype(float)")])
patch("utils.py", [(".astype(np.int)", ".astype(int)")])
# torchvision moi: interpolation phai la InterpolationMode
patch("cp_dataset.py", [
    ("interpolation=2)", "interpolation=transforms.InterpolationMode.BILINEAR)"),
    ("interpolation=0)", "interpolation=transforms.InterpolationMode.NEAREST)"),
])
# torchvision moi: pretrained=True -> weights=
patch("networks.py", [("models.vgg19(pretrained=True)", 'models.vgg19(weights="IMAGENET1K_V1")')])
# bug goc: load_checkpoint thieu tham so opt (chi dung khi resume)
patch("train_condition.py", [("load_checkpoint(tocg, opt.tocg_checkpoint)", "load_checkpoint(tocg, opt.tocg_checkpoint, opt)")])
# bug goc: ConditionGenerator.forward(self, opt, input1, input2) nhung train_condition goi thieu opt
patch("train_condition.py", [("tocg(input1, input2)", "tocg(opt, input1, input2)"),
                             ("mkgrid(N, iH, iW)", "mkgrid(N, iH, iW, opt)")])
'''.strip()

GENERATOR = r'''
# --- giong giai doan 1: numpy / torchvision moi ---
patch("utils.py", [(".astype(np.int)", ".astype(int)")])
for f in ["cp_dataset.py", "cp_dataset_test.py"]:
    patch(f, [("interpolation=2)", "interpolation=transforms.InterpolationMode.BILINEAR)"),
              ("interpolation=0)", "interpolation=transforms.InterpolationMode.NEAREST)")])
patch("networks.py", [("models.vgg19(pretrained=True)", 'models.vgg19(weights="IMAGENET1K_V1")')])
patch("eval_models/pretrained_networks.py", [("(pretrained=pretrained)", '(weights="DEFAULT" if pretrained else None)')])

# --- train_generator.py ---
patch("train_generator.py", [
    # torchgeometry da bo -> GaussianBlur cua torchvision; them gioi han thoi gian train
    ("import torchgeometry as tgm",
     "_T0 = time.time()\n_MAX_SEC = float(os.environ.get('MAX_TRAIN_SECONDS', 'inf'))"),
    ("gauss = tgm.image.GaussianBlur((15, 15), (3, 3))", "gauss = transforms.GaussianBlur(15, 3)"),
    # 1 GPU: bo DataParallel cua sync_batchnorm (code cu, khong can)
    ("from sync_batchnorm import DataParallelWithCallback",
     "DataParallelWithCallback = lambda m, device_ids=None: m  # chay 1 GPU"),
    ("save_checkpoint(generator.module,", "save_checkpoint(generator,"),
    ("save_checkpoint(discriminator.module,", "save_checkpoint(discriminator,"),
    # bug goc: forward/load_checkpoint can opt
    ("tocg(input1, input2)", "tocg(opt, input1, input2)"),
    ("load_checkpoint(tocg, opt.tocg_checkpoint)", "load_checkpoint(tocg, opt.tocg_checkpoint, opt)"),
    ("load_checkpoint(generator, opt.gen_checkpoint)", "load_checkpoint(generator, opt.gen_checkpoint, opt)"),
    ("load_checkpoint(discriminator, opt.dis_checkpoint)", "load_checkpoint(discriminator, opt.dis_checkpoint, opt)"),
    (".astype(np.float)", ".astype(float)"),
    # PyTorch moi: betas cua Adam phai cung la float
    ("betas=(0, 0.9)", "betas=(0.0, 0.9)"),
    # dung train khi het thoi gian -> main() van luu checkpoint final
    ("        iter_start_time = time.time()\n        inputs = train_loader.next_batch()",
     "        iter_start_time = time.time()\n"
     "        if iter_start_time - _T0 > _MAX_SEC:\n"
     "            print(f'Het thoi gian train ({_MAX_SEC/3600:.2f}h), dung o step {step}', flush=True)\n"
     "            break\n"
     "        inputs = train_loader.next_batch()"),
])

# trong so LPIPS (alex.pth) lay tu goi pip `lpips`
src = pathlib.Path(importlib.util.find_spec("lpips").origin).parent / "weights" / "v0.1" / "alex.pth"
dst = ROOT / "eval_models" / "weights" / "v0.1"
dst.mkdir(parents=True, exist_ok=True)
shutil.copy(src, dst / "alex.pth")
print("copied LPIPS weights", src)
'''.strip()

# Upstream loads with strict=False, so a wrong checkpoint would load silently: print the key counts.
LOAD_LOG = r'''
# in so key khop khi nap checkpoint (code goc dung strict=False, nap sai se im lang)
patch("networks.py", [("log = model.load_state_dict(torch.load(checkpoint_path), strict=False)",
    "log = model.load_state_dict(torch.load(checkpoint_path), strict=False)\n    print('loaded', checkpoint_path, '| missing', len(log.missing_keys), '| unexpected', len(log.unexpected_keys), flush=True)")])
'''.strip()

TEST_GENERATOR = r'''
# --- test_generator.py (suy luan) ---
patch("test_generator.py", [
    ("import torchgeometry as tgm", "import torchvision.transforms as transforms"),
    ("gauss = tgm.image.GaussianBlur((15, 15), (3, 3))", "gauss = transforms.GaussianBlur(15, 3)"),
    (".astype(np.float)", ".astype(float)"),
    # chi luu anh ket qua, khong ghi luoi debug vao ./output
    ("                save_image(grid, os.path.join(grid_dir, unpaired_name))\n", ""),
])
'''.strip()

# The generator log line written by the time limit patch; `install` and the resume cell read it.
STOP_STEP_PATTERN = r"dung o step ([0-9]+)"

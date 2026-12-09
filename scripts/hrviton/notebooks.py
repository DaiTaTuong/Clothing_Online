"""Kaggle notebooks of the HR-VITON pipeline: condition generator, image generator, evaluation.

Each builder returns a notebook dict; `kernel_metadata` gives the matching kernel-metadata.json.
The notebooks clone sangyun884/HR-VITON, patch it for current PyTorch (`kaggle_patches.py`),
read VITON-HD from the attached Kaggle dataset (Google Drive download as a fallback) and write
everything to /kaggle/working, which `kaggle kernels output` downloads.
"""
import kaggle_patches as patches

DATASET = "marquis03/high-resolution-viton-zalando-dataset"
GDRIVE_ID = "1tLx8LRp-sxDp0EcYmYoV_vXdSc-jJ79w"          # zalando-hd-resized.zip, VITON-HD README
UPSTREAM = "https://github.com/sangyun884/HR-VITON.git"
EVAL_SCRIPT = "https://raw.githubusercontent.com/DaiTaTuong/Clothing_Online/main/scripts/eval/eval_vton.py"
FINE_H, FINE_W = 512, 384                                    # upstream trains at 1024 x 768


class Notebook:
    def __init__(self):
        self.cells = []

    def md(self, source):
        self.cells.append({"cell_type": "markdown", "metadata": {}, "source": source})

    def code(self, source):
        self.cells.append({"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [],
                           "source": source.strip()})

    def build(self):
        return {"cells": self.cells,
                "metadata": {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
                             "language_info": {"name": "python"},
                             "kaggle": {"accelerator": "nvidiaTeslaT4", "isInternetEnabled": True,
                                        "isGpuEnabled": True}},
                "nbformat": 4, "nbformat_minor": 4}


def kernel_metadata(owner, slug, title, kernel_sources):
    return {"id": f"{owner}/{slug}", "title": title, "code_file": f"{slug}.ipynb",
            "language": "python", "kernel_type": "notebook", "is_private": True, "enable_gpu": True,
            "enable_tpu": False, "enable_internet": True, "machine_shape": "NvidiaTeslaT4",
            "dataset_sources": [DATASET], "competition_sources": [], "model_sources": [],
            "kernel_sources": list(dict.fromkeys(f"{owner}/{source}" for source in kernel_sources))}


ENVIRONMENT_CHECK = """
import torch, subprocess, shutil, urllib.request, glob, os
try:
    urllib.request.urlopen("https://github.com", timeout=10); internet = True
except Exception:
    internet = False
print("internet:", internet, "| torch", torch.__version__, "| cuda:", torch.cuda.is_available())
if shutil.which("nvidia-smi"):
    print(subprocess.run(["nvidia-smi", "-L"], capture_output=True, text=True).stdout)
assert torch.cuda.is_available(), ("Không có GPU: Settings -> Accelerator -> GPU T4 x2; "
                                   "tài khoản Kaggle phải xác minh số điện thoại mới dùng được GPU/Internet")
assert internet, "Không có Internet: Settings -> Internet On"
"""

def _dataset(extra=()):
    return DATASET_TEMPLATE.replace("EXTRA_DIRS", "".join(f', "{d}"' for d in extra))


DATASET_TEMPLATE = """
import zipfile

def find_root(base):
    hits = glob.glob(os.path.join(base, "**", "train_pairs.txt"), recursive=True)
    return os.path.dirname(hits[0]) if hits else None

DATAROOT = find_root("/kaggle/input") or find_root(DATA_TMP)
if DATAROOT is None:
    import gdown
    os.makedirs(DATA_TMP, exist_ok=True)
    zpath = os.path.join(DATA_TMP, "zalando-hd-resized.zip")
    if not os.path.exists(zpath):
        gdown.download(id=GDRIVE_ID, output=zpath, quiet=True)
    assert os.path.getsize(zpath) > 1e9, "Tải lỗi (Google Drive có thể hết quota) - hãy gắn dataset VITON-HD qua Add Input"
    with zipfile.ZipFile(zpath) as z:
        z.extractall(DATA_TMP)
    os.remove(zpath)
    DATAROOT = find_root(DATA_TMP)
print("DATAROOT =", DATAROOT)
for split in ["train", "test"]:
    for d in ["image", "cloth", "cloth-mask", "image-parse-v3", "image-parse-agnostic-v3.2",
              "openpose_img", "openpose_json", "image-densepose"EXTRA_DIRS]:
        assert os.path.isdir(os.path.join(DATAROOT, split, d)), f"Thiếu {split}/{d}"
print("dataset OK")
"""

PATHS = f"""
REPO_DIR = "/kaggle/working/HR-VITON"
DATA_TMP = "/kaggle/tmp/vitonhd"          # ngoài /kaggle/working để không chiếm quota output
OUT_DIR  = "/kaggle/working"
GDRIVE_ID = "{GDRIVE_ID}"
"""


def _clone(packages):
    return f"""
!pip install -q {packages}
!rm -rf {{REPO_DIR}} && git clone -q {UPSTREAM} {{REPO_DIR}}
!cd {{REPO_DIR}} && git log -1 --format='HR-VITON commit %h %cd'
"""


def _results(run_name, tags, prefix):
    return f"""
import numpy as np, matplotlib.pyplot as plt, io
from PIL import Image
from tensorboard.backend.event_processing.event_accumulator import EventAccumulator

ea = EventAccumulator(os.path.join(OUT_DIR, "tensorboard", "{run_name}"), size_guidance={{"images": 0, "scalars": 0}})
ea.Reload()
tags = [t for t in {tags!r} if t in ea.Tags()["scalars"]]
fig, axes = plt.subplots(1, len(tags), figsize=(4 * len(tags), 3))
for ax, t in zip(np.atleast_1d(axes), tags):
    ev = ea.Scalars(t)
    ax.plot([e.step for e in ev], [e.value for e in ev], marker="." if len(ev) < 5 else None)
    ax.set_title(t); ax.set_xlabel("step")
plt.tight_layout(); plt.savefig(os.path.join(OUT_DIR, "{prefix}loss_curves.png"), dpi=120); plt.show()

for t in sorted(ea.Tags()["images"]):
    last = ea.Images(t)[-1]
    img = Image.open(io.BytesIO(last.encoded_image_string))
    fn = os.path.join(OUT_DIR, "{prefix}" + t.replace("/", "_") + f"_step{{last.step}}.png")
    img.save(fn); print("saved", fn)
    plt.figure(figsize=(8, 10)); plt.imshow(img); plt.axis("off"); plt.title(f"{{t}} @ step {{last.step}}"); plt.show()

# xoá repo clone khỏi output cho gọn
shutil.rmtree(REPO_DIR, ignore_errors=True)
"""


def condition_notebook(steps=5000, batch=8, save_every=1000):
    """Stage 1: try-on condition generator (tocg) at 256 x 192."""
    nb = Notebook()
    nb.md(f"""# HR-VITON giai đoạn 1: condition generator trên Kaggle

Train **try-on condition generator** (warp áo theo pose + dự đoán parse, 256×192) trên VITON-HD.

* Cài đặt: **GPU T4 x2** (chỉ dùng 1 GPU), **Internet On**. Notebook do `scripts/hrviton/pipeline.py` tạo.
* {steps:,} bước (bản gốc 300.000). Kết quả `checkpoints/kaggle_tocg/tocg_final.pth`.
""")
    nb.code(f"""
# ==== Cấu hình ====
STEPS       = {steps}      # số bước train (bản gốc: 300000)
BATCH       = {batch}
SAVE_EVERY  = {save_every}      # lưu checkpoint mỗi N bước
RUN_NAME    = "kaggle_tocg"
{PATHS}""")
    nb.code(ENVIRONMENT_CHECK)
    nb.code(_clone("tensorboardX gdown"))
    nb.md("Vá code gốc (viết cho PyTorch 1.8) để chạy được trên PyTorch / numpy / torchvision mới của Kaggle.")
    nb.code(patches.HELPER + "\n\n" + patches.CONDITION)
    nb.md("## Dataset VITON-HD")
    nb.code(_dataset())
    nb.md("## Train")
    nb.code("""
cmd = f\"\"\"cd {REPO_DIR} && python -u train_condition.py --cuda True --gpu_ids 0 \\
  --name {RUN_NAME} -b {BATCH} -j 4 --shuffle \\
  --dataroot {DATAROOT} --test_dataroot {DATAROOT} \\
  --keep_step {STEPS} --save_count {SAVE_EVERY} --val_count {STEPS} \\
  --tensorboard_count 250 --display_count 100 \\
  --checkpoint_dir {OUT_DIR}/checkpoints --tensorboard_dir {OUT_DIR}/tensorboard \\
  --Ddownx2 --Ddropout --lasttvonly --interflowloss --occlusion \\
  2>&1 | tee {OUT_DIR}/train.log\"\"\"
print(cmd)
rc = subprocess.run(["bash", "-o", "pipefail", "-c", cmd]).returncode
assert rc == 0, f"Train lỗi (exit {rc}) - xem {OUT_DIR}/train.log"
!ls -lh {OUT_DIR}/checkpoints/{RUN_NAME}
""")
    nb.md("## Kết quả: đường loss và ảnh mẫu trên tập test")
    nb.code(_results("kaggle_tocg", ["Loss/G", "Loss/G/CE", "Loss/G/l1_cloth", "Loss/G/vgg", "Loss/D", "val/iou"], ""))
    nb.md("""Mỗi ảnh mẫu là lưới 3×4: áo gốc, mask áo, parse agnostic, densepose / áo trên người (GT), mask GT, **áo đã warp**, mask warp /
parse GT, **parse dự đoán**, ảnh người, vùng lệch (misalign).""")
    return nb.build()


def generator_notebook(tocg_slug, resume_from=None, max_hours=6.0, save_every=3000, lpips_every=2500):
    """Stage 2: SPADE image generator at 512 x 384, optionally continuing an earlier generator kernel."""
    nb = Notebook()
    resume = (f"\n**Train tiếp** từ `gen_model_final.pth` / `dis_model_final.pth` của kernel `{resume_from}` "
              "(gắn vào làm Input), đếm step nối tiếp.\n" if resume_from else "")
    nb.md(f"""# HR-VITON giai đoạn 2: image generator trên Kaggle

Dùng checkpoint **condition generator** của kernel `{tocg_slug}` (gắn vào làm Input) để train
**image generator** (SPADE/ALIAS) tạo ảnh người mặc áo mới.
{resume}
* Độ phân giải {FINE_H}×{FINE_W} (bản gốc 1024×768) để vừa GPU T4 16 GB và quota miễn phí.
* Train theo **giới hạn thời gian** (`MAX_HOURS`), hết giờ thì tự dừng và lưu checkpoint `gen_model_final.pth`.
* Cài đặt: **GPU T4 x2** (chỉ dùng 1 GPU), **Internet On**. Notebook do `scripts/hrviton/pipeline.py` tạo.
""")
    nb.code(f"""
# ==== Cấu hình ====
MAX_HOURS   = {max_hours}             # thời gian train tối đa (Kaggle giới hạn 12h/phiên)
FINE_H, FINE_W = {FINE_H}, {FINE_W}     # bản gốc: 1024 x 768
BATCH_TRY   = [4, 2, 1]       # thử batch lớn trước, hết VRAM thì giảm
SAVE_EVERY  = {save_every}
LPIPS_EVERY = {lpips_every}
RUN_NAME    = "kaggle_gen"
{PATHS}""")
    checkpoints = f"""
TOCG_CKPT = (glob.glob("/kaggle/input/**/tocg_final.pth", recursive=True) or [None])[0]
print("TOCG_CKPT =", TOCG_CKPT)
assert TOCG_CKPT, "Chưa gắn output của kernel {tocg_slug} (Add Input -> Your Work)"
"""
    if resume_from:
        checkpoints += f"""
import re
GEN_CKPT = (glob.glob("/kaggle/input/**/gen_model_final.pth", recursive=True) or [None])[0]
assert GEN_CKPT, "Chưa gắn output của kernel {resume_from} (Add Input -> Your Work)"
DIS_CKPT = os.path.join(os.path.dirname(GEN_CKPT), "dis_model_final.pth")
assert os.path.exists(DIS_CKPT), DIS_CKPT
# step đã train ở lần trước: đọc từ train_gen.log của kernel đó
LOAD_STEP = 0
for lg in glob.glob("/kaggle/input/**/train_gen.log", recursive=True):
    m = re.findall(r"{patches.STOP_STEP_PATTERN}", open(lg, errors="ignore").read())
    if m: LOAD_STEP = max(LOAD_STEP, int(m[-1]))
assert LOAD_STEP > 0, "Không đọc được step của lần train trước"
print("GEN_CKPT =", GEN_CKPT, "| DIS_CKPT =", DIS_CKPT, "| LOAD_STEP =", LOAD_STEP)
"""
    nb.code(ENVIRONMENT_CHECK + checkpoints)
    nb.code(_clone("tensorboardX gdown lpips"))
    nb.md("Vá code gốc cho PyTorch / numpy / torchvision mới, bỏ `torchgeometry` + `apex` (không còn dùng được), "
          "thêm giới hạn thời gian train.")
    nb.code(patches.HELPER + "\n\n" + patches.GENERATOR + "\n\n" + patches.LOAD_LOG)
    nb.md("## Dataset VITON-HD")
    nb.code(_dataset(["agnostic-v3.2"]))
    nb.md("## Train (tự giảm batch nếu hết VRAM)")
    resume_flags = ("      --gen_checkpoint {GEN_CKPT} --dis_checkpoint {DIS_CKPT} --load_step {LOAD_STEP} \\\n"
                    if resume_from else "")
    nb.code(f"""
env = dict(os.environ, MAX_TRAIN_SECONDS=str(int(MAX_HOURS * 3600)))
for B in BATCH_TRY:
    log = f"{{OUT_DIR}}/train_gen.log"
    cmd = f\"\"\"cd {{REPO_DIR}} && python -u train_generator.py --cuda True --gpu_ids 0 \\
      --name {{RUN_NAME}} -b {{B}} -j 4 --shuffle --occlusion \\
      --fine_height {{FINE_H}} --fine_width {{FINE_W}} \\
      --tocg_checkpoint {{TOCG_CKPT}} \\
{resume_flags}      --dataroot {{DATAROOT}} --test_dataroot {{DATAROOT}} \\
      --keep_step 100000 --decay_step 100000 \\
      --save_count {{SAVE_EVERY}} --lpips_count {{LPIPS_EVERY}} --tensorboard_count 500 --display_count 100 \\
      --checkpoint_dir {{OUT_DIR}}/checkpoints --tensorboard_dir {{OUT_DIR}}/tensorboard \\
      2>&1 | tee {{log}}\"\"\"
    print(f"=== batch {{B}} ===", flush=True)
    rc = subprocess.run(["bash", "-o", "pipefail", "-c", cmd], env=env).returncode
    if rc == 0:
        break
    if "out of memory" in open(log, errors="ignore").read().lower():
        print(f"Hết VRAM với batch {{B}}, thử batch nhỏ hơn", flush=True)
        shutil.rmtree(f"{{OUT_DIR}}/tensorboard/{{RUN_NAME}}", ignore_errors=True)
        torch.cuda.empty_cache()
        continue
    raise RuntimeError(f"Train lỗi (exit {{rc}}) - xem {{log}}")
assert rc == 0, "Hết VRAM với mọi batch size"
print("BATCH dùng:", B)
!ls -lh {{OUT_DIR}}/checkpoints/{{RUN_NAME}}
""")
    nb.md("## Kết quả")
    nb.code(_results("kaggle_gen", ["Loss/gen", "Loss/gen/vgg", "Loss/gen/feat", "Loss/dis", "test/LPIPS"], "gen_"))
    nb.md("""Lưới ảnh `train_images`: áo, mask áo, densepose, parse agnostic / **áo đã warp**, ảnh agnostic, pose, **parse dự đoán** /
**ảnh sinh ra**, ảnh thật. Train càng lâu ảnh sinh ra càng giống ảnh thật.""")
    return nb.build()


def evaluation_notebook(tocg_slug, gen_slug, history=()):
    """Full VITON-HD test set: SSIM (paired), FID and CLIP Score (paired, unpaired), loss curves, Before/After."""
    lineage = [*history, gen_slug]
    nb = Notebook()
    nb.md(f"""# HR-VITON: đánh giá trên tập test VITON-HD

* Model: `tocg_final.pth` (`{tocg_slug}`) + `gen_model_final.pth` (`{gen_slug}`), {FINE_H}×{FINE_W}.
* **paired** (người mặc lại đúng áo của mình, có ảnh thật để so): SSIM.
* **unpaired** (áo khác, theo `test_pairs.txt`, giống cách dùng thật): FID và CLIP Score.
* Script đo: `scripts/eval/eval_vton.py` của repo Clothing_Online.
* Xuất thêm: Training Loss Curve của 2 giai đoạn (generator qua các kernel {", ".join(f"`{s}`" for s in lineage)}), ảnh Before/After cho slide.
""")
    nb.code(f"""
FINE_H, FINE_W = {FINE_H}, {FINE_W}
TOCG_SLUG = "{tocg_slug}"
GEN_SLUG = "{gen_slug}"
GEN_LINEAGE = {lineage!r}
REPO_DIR = "/kaggle/working/HR-VITON"
OUT_DIR  = "/kaggle/working"
EVAL_SCRIPT = "{EVAL_SCRIPT}"

import torch, subprocess, shutil, glob, os, json
assert torch.cuda.is_available(), "Không có GPU"
TOCG_CKPT = glob.glob(f"/kaggle/input/**/{{TOCG_SLUG}}/**/tocg_final.pth", recursive=True)[0]
GEN_CKPT  = glob.glob(f"/kaggle/input/**/{{GEN_SLUG}}/**/gen_model_final.pth", recursive=True)[0]
DATAROOT  = os.path.dirname(glob.glob("/kaggle/input/**/test_pairs.txt", recursive=True)[0])
print("TOCG_CKPT =", TOCG_CKPT, "\\nGEN_CKPT  =", GEN_CKPT, "\\nDATAROOT  =", DATAROOT)
""")
    nb.code(f"""
!pip install -q tensorboardX lpips "torchmetrics[image]" torch-fidelity scikit-image
!rm -rf {{REPO_DIR}} && git clone -q {UPSTREAM} {{REPO_DIR}}
!wget -q -O /kaggle/working/eval_vton.py {{EVAL_SCRIPT}} && head -3 /kaggle/working/eval_vton.py
""")
    nb.code(patches.HELPER + "\n\n" + patches.GENERATOR + "\n\n" + patches.TEST_GENERATOR)
    nb.md("## Suy luận paired và unpaired trên toàn bộ tập test")
    nb.code("""
pairs = [l.split() for l in open(f"{DATAROOT}/test_pairs.txt") if l.strip()]
print(len(pairs), "cặp test")
PAIRS_FILE = f"{OUT_DIR}/test_pairs.txt"
shutil.copy(f"{DATAROOT}/test_pairs.txt", PAIRS_FILE)

def run(setting, out):
    cmd = f\"\"\"cd {REPO_DIR} && python -u test_generator.py --cuda True --gpu_ids 0 -b 8 -j 4 --occlusion \\\\
      --fine_height {FINE_H} --fine_width {FINE_W} --dataroot {DATAROOT} --data_list {PAIRS_FILE} \\\\
      --datasetting {setting} --tocg_checkpoint {TOCG_CKPT} --gen_checkpoint {GEN_CKPT} --output_dir {out} 2>&1 | tail -n 3\"\"\"
    rc = subprocess.run(["bash", "-o", "pipefail", "-c", cmd]).returncode
    assert rc == 0, f"test_generator {setting} lỗi"
    print(setting, len(os.listdir(out)), "ảnh")

PAIRED, UNPAIRED = "/kaggle/tmp/paired", "/kaggle/tmp/unpaired"
run("paired", PAIRED)
run("unpaired", UNPAIRED)

# unpaired: đổi tên <người>_<áo>.png -> <người>.png để so cả tập với ảnh thật (FID) và gắn câu mô tả (CLIP)
UNPAIRED_BY_PERSON = "/kaggle/tmp/unpaired_by_person"
os.makedirs(UNPAIRED_BY_PERSON, exist_ok=True)
for p, c in pairs:
    shutil.copy(f"{UNPAIRED}/{p[:-4]}_{c[:-4]}.png", f"{UNPAIRED_BY_PERSON}/{p[:-4]}.png")
META = f"{OUT_DIR}/test_meta.jsonl"
with open(META, "w") as f:
    for p, _ in pairs:
        f.write(json.dumps({"file": p, "category": "tops"}) + "\\n")
""")
    nb.md("## SSIM / FID / CLIP Score")
    nb.code("""
GT = f"{DATAROOT}/test/image"
def evaluate(pred, metrics, out):
    cmd = ["python", "/kaggle/working/eval_vton.py", "--pred_dir", pred, "--gt_dir", GT, "--meta", META,
           "--metrics", metrics, "--size", f"{FINE_W}x{FINE_H}", "--out", out]
    rc = subprocess.run(cmd).returncode
    assert rc == 0, f"eval {pred} lỗi"
    return json.load(open(f"{out}/metrics.json"))

paired_m   = evaluate(PAIRED, "ssim,fid,clip", f"{OUT_DIR}/metrics/paired")
unpaired_m = evaluate(UNPAIRED_BY_PERSON, "fid,clip", f"{OUT_DIR}/metrics/unpaired")
summary = {"model": {"tocg": TOCG_CKPT, "gen": GEN_CKPT, "gen_kernel": GEN_SLUG, "resolution": f"{FINE_W}x{FINE_H}"},
           "paired": paired_m, "unpaired": unpaired_m}
json.dump(summary, open(f"{OUT_DIR}/metrics/summary.json", "w"), indent=2)
table = ("| Chỉ số | Paired | Unpaired |\\n| :--- | ---: | ---: |\\n"
         f"| SSIM ↑ | {paired_m['ssim']:.4f} | – |\\n"
         f"| FID ↓ | {paired_m['fid']:.2f} | {unpaired_m['fid']:.2f} |\\n"
         f"| CLIP Score ↑ | {paired_m['clip_score']:.2f} | {unpaired_m['clip_score']:.2f} |\\n\\n"
         f"{paired_m['pairs']} ảnh test VITON-HD, {FINE_W}×{FINE_H}.\\n")
open(f"{OUT_DIR}/metrics/summary.md", "w").write(table)
print(table)
""")
    nb.md("## Training Loss Curve (gộp các lần train)")
    nb.code("""
import numpy as np, matplotlib.pyplot as plt
from tensorboard.backend.event_processing.event_accumulator import EventAccumulator

def scalars(patterns, tags):
    out = {t: {} for t in tags}
    dirs = sorted({os.path.dirname(f) for pattern in patterns for f in glob.glob(pattern, recursive=True)})
    for d in dirs:
        ea = EventAccumulator(d, size_guidance={"scalars": 0}); ea.Reload()
        for t in tags:
            if t in ea.Tags()["scalars"]:
                for e in ea.Scalars(t):
                    out[t][e.step] = e.value   # lần train sau ghi đè bước trùng
    return {t: sorted(v.items()) for t, v in out.items() if v}

def smooth(y, w=5):
    y = np.asarray(y, float)
    return np.array([y[max(0, i - w + 1):i + 1].mean() for i in range(len(y))])

events = lambda slug: f"/kaggle/input/**/{slug}/**/events.out.tfevents.*"
s1_all = glob.glob(events(TOCG_SLUG), recursive=True)
s1 = {}
if s1_all:
    ea = EventAccumulator(os.path.dirname(s1_all[0]), size_guidance={"scalars": 0}); ea.Reload()
    s1_tags = [t for t in ea.Tags()["scalars"] if "loss" in t.lower()][:4]
    print("stage 1 tags:", ea.Tags()["scalars"])
    s1 = scalars([events(TOCG_SLUG)], s1_tags)
s2 = scalars([events(slug) for slug in GEN_LINEAGE], ["Loss/gen", "Loss/dis", "Loss/gen/vgg", "test/LPIPS"])
print({k: len(v) for k, v in {**s1, **s2}.items()})

fig, axes = plt.subplots(1, 3, figsize=(16, 4.2))
for t, pts in s1.items():
    x, y = zip(*pts); axes[0].plot(x, smooth(y), label=t)
axes[0].set_title("Giai đoạn 1: condition generator"); axes[0].set_xlabel("step"); axes[0].legend(fontsize=8)
for t in ["Loss/gen", "Loss/dis", "Loss/gen/vgg"]:
    if t in s2:
        x, y = zip(*s2[t]); axes[1].plot(x, smooth(y), label=t)
axes[1].set_title("Giai đoạn 2: image generator"); axes[1].set_xlabel("step"); axes[1].legend(fontsize=8)
if "test/LPIPS" in s2:
    x, y = zip(*s2["test/LPIPS"]); axes[2].plot(x, y, marker="o")
    for xi, yi in zip(x, y): axes[2].annotate(f"{yi:.3f}", (xi, yi), textcoords="offset points", xytext=(0, 6), ha="center", fontsize=8)
axes[2].set_title("LPIPS trên 500 ảnh test (↓)"); axes[2].set_xlabel("step")
for ax in axes: ax.grid(alpha=0.3)
plt.tight_layout(); plt.savefig(f"{OUT_DIR}/loss_curve.png", dpi=150); plt.show()
json.dump({k: v for k, v in {**s1, **s2}.items()}, open(f"{OUT_DIR}/loss_history.json", "w"))
""")
    nb.md("## Ảnh Before / After cho slide")
    nb.code("""
from PIL import Image, ImageDraw, ImageFont
import random
random.seed(3)
pick = random.sample(pairs, 4)
W, H = FINE_W, FINE_H
def load(path): return Image.open(path).convert("RGB").resize((W, H), Image.BICUBIC)
head = 34
canvas = Image.new("RGB", (3 * W * 2 + 20, 2 * H + head), "white")
d = ImageDraw.Draw(canvas)
try: font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 18)
except Exception: font = ImageFont.load_default()
for k, (p, c) in enumerate(pick):
    x0 = (k % 2) * (3 * W + 20); y0 = head + (k // 2) * H
    for j, img in enumerate([load(f"{DATAROOT}/test/image/{p}"), load(f"{DATAROOT}/test/cloth/{c}"),
                             load(f"{UNPAIRED}/{p[:-4]}_{c[:-4]}.png")]):
        canvas.paste(img, (x0 + j * W, y0))
for k in range(2):
    for j, label in enumerate(["Before", "Áo", "After"]):
        d.text((k * (3 * W + 20) + j * W + W // 2, 8), label, fill="black", font=font, anchor="mt")
canvas.save(f"{OUT_DIR}/before_after.png")
plt.figure(figsize=(16, 10)); plt.imshow(canvas); plt.axis("off"); plt.show()
shutil.rmtree(REPO_DIR, ignore_errors=True)
""")
    return nb.build()

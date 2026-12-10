# Pipeline HR-VITON trên Kaggle

Phụ trách: **An Đức Minh Trí**. Pipeline này tạo notebook Kaggle, chạy train/đánh giá trên GPU T4 miễn phí, tải kết quả về rồi cài weights cho AI service (`VTON_ENGINE=hr-viton`). Mã mạng lấy từ [sangyun884/HR-VITON](https://github.com/sangyun884/HR-VITON) (CC BY-NC 4.0), xem [models/HR-VITON/README.md](../../models/HR-VITON/README.md).

```
tocg (giai đoạn 1)  ──►  gen (giai đoạn 2)  ──►  gen train tiếp …  ──►  eval  ──►  install vào models/HR-VITON/checkpoints
condition generator      image generator          --resume-from          SSIM/FID/CLIP, Loss Curve, Before/After
```

| Bước | Kernel Kaggle | Đầu ra |
| --- | --- | --- |
| `tocg` | train `train_condition.py`, 256×192, mặc định 5.000 bước | `checkpoints/kaggle_tocg/tocg_final.pth`, `train.log`, TensorBoard |
| `gen` | train `train_generator.py`, 512×384, theo giới hạn giờ (`--hours`, mặc định 6) | `checkpoints/kaggle_gen/gen_model_final.pth` + `dis_model_final.pth`, `train_gen.log` |
| `gen --resume-from <kernel>` | train tiếp generator của kernel trước, đếm step nối tiếp | như trên |
| `eval` | `test_generator.py` paired + unpaired trên toàn bộ tập test, đo bằng `scripts/eval/eval_vton.py` | `metrics/summary.json`, `summary.md`, `loss_curve.png`, `loss_history.json`, `before_after.png` |

Notebook tự clone HR-VITON, vá cho PyTorch/numpy/torchvision mới (`kaggle_patches.py`), đọc VITON-HD từ dataset Kaggle `marquis03/high-resolution-viton-zalando-dataset` (dự phòng: tải `zalando-hd-resized.zip` từ Google Drive), và tự giảm batch khi hết VRAM.

## Chuẩn bị

1. Cài Kaggle CLI và đăng nhập: `pip install kaggle`, rồi `kaggle auth login` (hoặc đặt `kaggle.json`). Tài khoản phải xác minh số điện thoại để dùng GPU và Internet.
2. Kernel thuộc tài khoản `ancminhtr` theo mặc định; dùng tài khoản khác thì truyền `--owner <user>` hoặc đặt `HRVITON_KAGGLE_OWNER`.
3. Trên Windows đặt `$env:PYTHONUTF8='1'` trước khi chạy (notebook có tiếng Việt).

## Dùng

```powershell
$env:PYTHONUTF8='1'

# Train tiếp generator từ gen-3, chờ xong, tải về và cài vào AI service
.venv/Scripts/python.exe scripts/hrviton/pipeline.py run gen --slug hr-viton-gen-4 --resume-from hr-viton-gen-3 --install

# Đánh giá generator đó trên tập test VITON-HD
.venv/Scripts/python.exe scripts/hrviton/pipeline.py run eval --gen hr-viton-gen-4
```

`run` = `build` → `push` → `wait` → `pull`. Có thể chạy từng bước:

| Lệnh | Việc |
| --- | --- |
| `build <tocg\|gen\|eval> --slug <kernel> [...]` | Ghi notebook + `kernel-metadata.json` vào `.runtime/hrviton-pipeline/kernels/<kernel>/` |
| `push <kernel>` | `kaggle kernels push`; Kaggle bắt đầu chạy ngay |
| `status <kernel>` | `QUEUED`, `RUNNING`, `COMPLETE`, `ERROR`… |
| `wait <kernel> [--interval 180]` | Hỏi trạng thái tới khi xong; báo lỗi nếu kernel `ERROR` |
| `pull <kernel>` | Tải output về `.runtime/hrviton-pipeline/outputs/<kernel>/` |
| `install --gen <kernel> [--tocg hr-viton-train-2]` | Chép weights vào `models/HR-VITON/checkpoints/`, ghi `model.json` |

Tuỳ chọn của `build`/`run`:

* `--tocg` (mặc định `hr-viton-train-2`): kernel condition generator mà `gen` và `eval` dùng.
* `--steps` (`tocg`), `--hours` (`gen`): độ dài train.
* `eval --gen <kernel>`: các kernel generator trước đó (để vẽ Loss Curve nối tiếp) lấy tự động từ các lần `build` có `--resume-from`; với kernel không do pipeline tạo, truyền `--history hr-viton-gen,hr-viton-gen-2`.

Tên kernel nên bắt đầu bằng `hr-viton-`: tiêu đề kernel được suy ra từ tên (`hr-viton-gen-4` → *HR-VITON gen 4*) vì Kaggle tạo slug kernel mới từ tiêu đề. Kaggle cho chạy tối đa 2 phiên GPU cùng lúc và khoảng 30 giờ GPU mỗi tuần.

## Phiên bản model

`install` ghi `models/HR-VITON/checkpoints/model.json`, ví dụ:

```json
{"version": "kaggle-gen2-step9121", "tocg_kernel": "hr-viton-train-2", "gen_kernel": "hr-viton-gen-2", "gen_step": 9121}
```

AI service lấy `version` làm phiên bản model khi `HRVITON_MODEL_VERSION` để trống; đặt biến này thì nó thắng `model.json`. Khởi động lại AI service sau khi cài weights mới. Phiên bản model nằm trong khoá cache của gateway, nên ảnh thử đồ của weights cũ không bị dùng lại.

## Train trên GPU máy mình (AMD/NVIDIA)

`local_train.py` train condition generator (tocg) ngay trên máy thay vì Kaggle: chép mã HR-VITON gốc, vá giống notebook Kaggle, thêm giới hạn thời gian và train tiếp cả discriminator. Bản PyTorch ROCm vẫn dùng API `torch.cuda`, nên các lệnh `.cuda()` của mã gốc chạy được trên GPU AMD mà không phải sửa.

Đã chạy trên AMD Radeon RX 9060 XT 16 GB (gfx1200, Windows 11 25H2, Adrenalin 26.11.2) với PyTorch 2.15.0 + ROCm 10.2.0: khoảng 0,85–1 giây/step ở batch 8 (T4 trên Kaggle: 2,2 giây/step).

```powershell
# Môi trường riêng (Python 3.12) với PyTorch ROCm cho gfx1200, đặt ngoài ổ C
py -3.12 -m venv F:/hrviton-amd/venv
F:/hrviton-amd/venv/Scripts/python.exe -m pip install --index-url https://stable.repo.amd.com/rocm/whl-next/ "torch[device-gfx1200]==2.15.0+rocm10.2.0" "torchvision[device-gfx1200]==0.29.2+rocm10.2.0"
F:/hrviton-amd/venv/Scripts/python.exe -m pip install tensorboardX tensorboard opencv-python-headless tqdm matplotlib

# Dataset VITON-HD (4,4 GB zip, 5,2 GB giải nén) và mã gốc
kaggle datasets download marquis03/high-resolution-viton-zalando-dataset -p F:/hrviton-amd/data
git clone https://github.com/sangyun884/HR-VITON.git F:/hrviton-amd/HR-VITON-src

# Train tiếp tocg từ hr-viton-train-2 (cần D_final.pth: pull hoặc kaggle kernels output ... --file-pattern D_final)
$env:PYTHONUTF8='1'
.venv/Scripts/python.exe scripts/hrviton/local_train.py tocg --slug hr-viton-tocg-local-1 --resume-from hr-viton-train-2 `
    --hours 8 --batch 8 --python F:/hrviton-amd/venv/Scripts/python.exe `
    --data F:/hrviton-amd/data --runs F:/hrviton-amd/runs --upstream F:/hrviton-amd/HR-VITON-src
```

Checkpoint trung gian, TensorBoard và `train.log` nằm trong `--runs/<slug>/`; khi xong, `tocg_final.pth`, `D_final.pth` và `train.log` được chép vào `.runtime/hrviton-pipeline/outputs/<slug>/` để `install --tocg <slug>` dùng. Generator được train với một tocg cố định, nên đổi tocg thì cần train tiếp generator trên tocg mới trước khi cài.

Generator (cần thêm `lpips` trong venv F:) train tiếp trên tocg mới, batch 4, khoảng 2,5 giây/step:

```powershell
F:/hrviton-amd/venv/Scripts/python.exe scripts/hrviton/local_train.py gen --slug hr-viton-gen-local-3 `
    --tocg-from hr-viton-tocg-local-1 --resume-from hr-viton-gen-local-2-s18000 --decay 6000 --hours 4.5 `
    --python F:/hrviton-amd/venv/Scripts/python.exe --data F:/hrviton-amd/data --runs F:/hrviton-amd/runs `
    --upstream F:/hrviton-amd/HR-VITON-src
```

Không có `--decay`, learning rate giữ nguyên như notebook Kaggle; khi đó chất lượng cao nhất quanh step 18000 rồi giảm. `--decay N` hạ learning rate tuyến tính về 0 trong N step kể từ điểm train tiếp. Chạy script bằng Python của venv F: (bản vá lấy trọng số LPIPS từ gói `lpips`).

## Kernel đã chạy

| Kernel | Lệnh tương đương |
| --- | --- |
| `hr-viton-train-2` | `build tocg --slug hr-viton-train-2` |
| `hr-viton-gen` | `build gen --slug hr-viton-gen` |
| `hr-viton-gen-2` | `build gen --slug hr-viton-gen-2 --resume-from hr-viton-gen` |
| `hr-viton-gen-3` | `build gen --slug hr-viton-gen-3 --resume-from hr-viton-gen-2` |
| `hr-viton-eval` | `build eval --gen hr-viton-gen-3 --history hr-viton-gen,hr-viton-gen-2` (bản 1 chấm gen-2, đã huỷ) |

## Kiểm thử

```powershell
.venv/Scripts/python.exe -m unittest discover -s scripts/hrviton -p "test_*.py"
```

Các test kiểm tra mọi ô code của notebook là Python hợp lệ, metadata kernel, chuỗi train tiếp, đọc trạng thái Kaggle, bước `install`, và các bản vá, thư mục dataset, điểm train tiếp của `local_train.py`; không gọi Kaggle hay GPU.

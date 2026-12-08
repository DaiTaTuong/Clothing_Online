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

Các test kiểm tra mọi ô code của notebook là Python hợp lệ, metadata kernel, chuỗi train tiếp, đọc trạng thái Kaggle và bước `install`; không gọi Kaggle.

# Huấn luyện VITON-HD

Luồng hiện tại dùng kiến trúc tại `models/VITON-HD/`. Xem [hướng dẫn đầy đủ](../../docs/AI_TRAINING_GUIDE.md). `train_lora.py` và notebook LoRA thuộc pipeline Diffusers cũ, không tương thích VITON-HD.

Chạy từ thư mục gốc dự án, với Python/CUDA đã cài theo `docs/VITON_HD.md`:

```powershell
.venv/Scripts/python.exe -X utf8 -m pip install -r scripts/train/requirements-viton.txt

# Tải checkpoint và lấy tập nhỏ từ VITON-HD.
.venv/Scripts/python.exe -X utf8 scripts/train/prepare_viton_training.py

# Nếu lần chuẩn bị trên báo thiếu OpenPose, bổ sung annotation rồi dựng lại manifest.
.venv/Scripts/python.exe -X utf8 scripts/train/complete_viton_annotations.py
.venv/Scripts/python.exe -X utf8 scripts/train/prepare_viton_training.py
.venv/Scripts/python.exe -X utf8 scripts/train/prepare_viton_training.py --perceptual-only

.venv/Scripts/python.exe -X utf8 scripts/train/viton_finetune.py cache
.venv/Scripts/python.exe -X utf8 scripts/train/viton_finetune.py train --epochs 3
.venv/Scripts/python.exe -X utf8 scripts/train/viton_finetune.py evaluate
```

Nếu dữ liệu và cache đã đầy đủ, chỉ chạy hai lệnh `train` và `evaluate`. Mặc định: batch size 1, tích lũy gradient 4 ảnh, FP16, AdamW với learning rate `1e-5`, loss L1 + `0.1 × VGG19 perceptual`. Chỉ `up_3`, `up_4`, `conv_img` của ALIAS được cập nhật; Seg/GMM giữ nguyên.

Kết quả ở `.runtime/viton-finetune/`: checkpoint tốt nhất theo validation, trạng thái optimizer, loss, chỉ số test, ảnh so sánh và biểu đồ. Chọn `--output` khác để chạy thử nghiệm mới.

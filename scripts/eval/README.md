# Đo chỉ số & vẽ Loss Curve (Tuần 14, mục 2.5)

Phụ trách: **An Đức Minh Trí**. Dùng cho bằng chứng kỹ thuật trong slide/báo cáo.

## Cài đặt

```bash
pip install -r requirements.txt -r ai-service/requirements-dev.txt
pip install "torchmetrics[image]" torch-fidelity transformers   # cho FID và CLIP
pip install tensorboard                                                     # nếu log HR-VITON là TensorBoard
```

## 1. Training Loss Curve

Tải log huấn luyện từ Kaggle (CSV/JSON hoặc thư mục TensorBoard) rồi chạy:

```bash
python scripts/eval/plot_loss.py --log <log> --out docs/tuan-14/loss_curve.png
```

Dùng `--keys` để chọn đường loss (ví dụ `--keys loss_G,loss_D`) và `--smooth` để chỉnh độ mượt.

## 2. SSIM / FID / CLIP Score

1. Chạy mô hình trên tập test (VITON-HD / Dress Code hoặc `dataset/test`).
2. Lưu ảnh sinh **trùng tên** với ảnh người thật tương ứng.
3. Chạy:

```bash
python scripts/eval/eval_vton.py --pred_dir <ảnh sinh> --gt_dir dataset/test/person \
  --meta dataset/test/meta.jsonl --metrics ssim,fid,clip --out docs/tuan-14/metrics
```

Kết quả nằm ở `metrics.json` và bảng `metrics.md` để dán vào slide.

**Lưu ý khi đọc số liệu:**
- SSIM và CLIP càng cao càng tốt; FID càng thấp càng tốt.
- FID cần ít nhất khoảng 50 ảnh mới đáng tin.
- Nên chạy cùng lệnh cho bộ ghép 2D dự phòng để có mốc so sánh.

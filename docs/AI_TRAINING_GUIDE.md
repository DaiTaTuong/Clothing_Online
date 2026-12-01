# Hướng dẫn Train & Tích hợp AI Virtual Try-On (Phi thương mại)

**Cập nhật 30/11/2026:** Đã chạy một thí nghiệm CatVTON + LoRA thật trên GPU 6GB, có adapter và ảnh so sánh trước/sau. Xem [hướng dẫn và kết quả local](VTON_LOCAL.md). Script dùng cặp người–áo là `scripts/train/catvton_experiment.py`; script `train_lora.py` cũ chỉ học ảnh/caption, không nên dùng để xác nhận model đã biết VTON.

> Áp dụng cho đồ án **Clothing_Online (SOA)** — Mục đích học tập / nghiên cứu (phi thương mại).

---

## 1. Nguyên tắc cốt lõi
1. **Không train từ đầu (from scratch):** Dùng mô hình Virtual Try-On (VTON) đã pre-trained, sau đó chỉ **fine-tune bằng LoRA** nếu cần tối ưu riêng cho sản phẩm của shop.
2. **Sửa đầu vào & pipeline trước:**
   - **Framing chuẩn:**
     - `top` / `outer`: Ảnh người phải thấy rõ từ đầu đến **hông** (`half_body` hoặc `full_body`).
     - `dress` / `bottom`: Ảnh người bắt buộc phải thấy **tới đầu gối / bắp chân** (`full_body`). Đã cập nhật trong `ai-service/app.py` (`FRAMING_META`).
   - **Dữ liệu sản phẩm sạch:** Đảm bảo đúng `slot` (`top`, `bottom`, `dress`, `outer`) và ảnh sản phẩm nền sạch, không bị nhầm lẫn giữa quần/váy/áo.

---

## 2. Chọn mô hình nền (Base Model — Phi thương mại)
Vì dự án **không dùng cho mục đích thương mại**, bạn có thể chọn:
- **IDM-VTON** hoặc **CatVTON** (CC BY-NC-SA 4.0): Phổ biến, cộng đồng lớn, phù hợp đồ án và nghiên cứu.
- **FASHN VTON v1.5** (Apache-2.0): Không cần mask, chạy tốt trên GPU phổ thông — nên **test zero-shot trước** với 1 ảnh toàn thân + 1 ảnh đầm nền sạch; nếu kết quả đã đạt yêu cầu thì tích hợp thẳng vào `ai-service` mà chưa cần train.

---

## 3. Chuẩn bị Dataset (Nếu muốn fine-tune LoRA)
Tạo cấu trúc thư mục:
```text
dataset/
  train/
    person/0001.jpg    # Ảnh người mặc đúng món đồ đó (target)
    garment/0001.jpg   # Ảnh sản phẩm rõ nét, nền sạch
    meta.jsonl         # {"file": "0001.jpg", "category": "top|bottom|dress|outer"}
  test/                # Bộ ảnh sản phẩm tách riêng để đánh giá, không trùng train
```
- **Số lượng khởi điểm:** 200–300 cặp ảnh thật (đa dạng dáng người, góc chụp, ánh sáng điện thoại).
- **Dataset công khai tham khảo:** VITON-HD, DressCode (chỉ dùng cho học tập/phi thương mại).

---

## 4. Cấu hình Train LoRA
- **Phần cứng:** GPU >= 24 GB VRAM (có thể thuê cloud GPU như RunPod / Vast.ai).
- **Thông số khởi điểm:**
  - Chỉ train **LoRA** (không full fine-tune).
  - `rank = 32`
  - `learning_rate ≈ 5e-5`
  - `steps = 2,000 – 6,000` (lưu checkpoint mỗi **500 steps** để test trên tập `test/`).
- **Tích hợp vào dự án:** Lưu file weights LoRA sau khi train vào `ai-service/weights/` để `ai-service/app.py` nạp khi gọi `method="lora"`.

---

## 5. Đánh giá & Hậu xử lý
- **Baseline:** Chạy model gốc trên 50–100 cặp `test/` trước khi train để làm mốc so sánh.
- **Chỉ số:** SSIM, LPIPS (khi có ảnh đích) hoặc FID/KID + kiểm tra trực quan (màu sắc, họa tiết, độ dài váy/áo, khuôn mặt, bàn tay).
- **Giữ nguyên khuôn mặt:** Dùng **human parsing** để cắt và dán lại vùng mặt từ ảnh gốc sau khi VTON sinh ảnh.
- **Tư vấn size:** Không dùng ảnh VTON để đoán vừa size (XS/S/M/L); việc chọn size phải dựa vào **bảng size + số đo cơ thể**.

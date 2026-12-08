# Kết quả fine-tune VITON-HD — 08/12/2026

Đã hoàn tất huấn luyện mô hình trong `models/VITON-HD/` trên RTX 3050 Laptop 6 GB. Đây là fine-tune có giám sát các block cuối ALIASGenerator; SegGenerator, GMM và các tham số ALIAS bị đóng băng giữ nguyên. Không dùng trainer LoRA/Diffusers cũ.

## Cấu hình và bằng chứng

- 126 ảnh train, 15 validation, 16 test riêng; không trùng ID hoặc pixel ảnh người/áo giữa các tập.
- 3 epoch, 96 lần cập nhật optimizer, 378 lượt ảnh train. Checkpoint được chọn tại epoch 3 bằng loss validation.
- Độ phân giải 768 × 1024, batch size 1, tích lũy gradient 4 ảnh, FP16; AdamW, LR 1e-5.
- Cập nhật 1.469.059 / 100.498.115 tham số ALIAS tại `up_3`, `up_4`, `conv_img`.
- Loss L1 + 0,1 × VGG19 perceptual; thời gian 20.05 phút, peak tensor CUDA 5457 MiB (5.33 GiB).
- Hash tham số đóng băng trước/sau khớp; hash tham số được train thay đổi. 942 tệp dữ liệu và nguồn cache đã được kiểm tra SHA-256.

Validation total loss: **0.128283 → 0.120255**, giảm **6.26%**.

## Test giữ riêng

| Chỉ số | Pretrained | Fine-tuned |
| --- | ---: | ---: |
| SSIM ↑ | 0.888177 | 0.898130 |
| LPIPS ↓ | 0.114533 | 0.116300 |
| PSNR (dB) ↑ | 21.093467 | 21.450698 |
| MAE [0,1] ↓ | 0.031291 | 0.029022 |

SSIM, PSNR, MAE tính ở 768 × 1024. LPIPS dùng AlexNet ở 288 × 384. Hai checkpoint dùng cùng seed noise theo ảnh. Checkpoint được chọn theo validation trước khi đo test. Có thêm bốn ảnh đổi sang áo khác để kiểm tra trực quan; các ảnh này không có ground truth.

SSIM, PSNR và MAE cải thiện, nhưng LPIPS tăng 1.54% (kém hơn). Chưa thể kết luận checkpoint fine-tuned tốt hơn toàn diện. Ảnh đổi áo giữ được khuôn mặt và màu/dáng áo nhìn chung; chữ in và chi tiết vải vẫn có thể mờ hoặc biến dạng.

Đã nạp checkpoint qua `VitonEngine.render` của service, dùng một ảnh người và áo khác với annotation gốc: xuất RGB 768 × 1024 trong 4.36 giây, peak tensor CUDA 2704 MiB. Đây là inference với đầu vào đã chuẩn bị, không bao gồm thời gian chạy OpenPose/parser. So sánh state dict xác nhận chỉ 66 tensor thuộc ba block được chọn thay đổi; 198 tensor còn lại giữ nguyên.

## Tệp kết quả

- Checkpoint: `models/VITON-HD/checkpoints/alias_finetuned.pth`.
- SHA-256: `1d294339e9d6e0681cabdbce64dc5b69c6266f66d7fa5088b9272a6491cde1f8`.
- Báo cáo, chỉ số từng ảnh, loss, fingerprint dữ liệu, biểu đồ và ảnh so sánh: `models/VITON-HD/training/20261208-alias-partial/`.
- Model cuối và optimizer để tiếp tục train: `.runtime/viton-finetune/last_training.pt`.
- Hướng dẫn lặp lại và nạp checkpoint: [AI_TRAINING_GUIDE.md](../../../../docs/AI_TRAINING_GUIDE.md).

## Phạm vi kết luận

Đây là thử nghiệm nhỏ trên VITON-HD mà pretrained vốn đã học, chưa chứng minh chất lượng trên ảnh khách hàng hoặc toàn bộ dataset. Chỉ hỗ trợ áo thân trên. Service chưa được đổi cấu hình tự động; ảnh tải lên vẫn cần OpenPose BODY_25 và parser LIP20 cài riêng. Xem thêm `evaluation.json` và ảnh đổi áo trước khi quyết định dùng checkpoint.

# Fine-tune VITON-HD cho Clothing_Online

Mô hình dùng mã nguồn `models/VITON-HD/` và ba checkpoint pretrained trong `models/VITON-HD/checkpoints/`. `models/dress-code/` cung cấp bộ đọc dữ liệu, không có mô hình sinh ảnh để huấn luyện trực tiếp. Trainer Diffusers/LoRA cũ không tương thích VITON-HD.

Lượt chạy ngày 08/12/2026 đã hoàn tất 3 epoch; xem [kết quả, chỉ số và vị trí checkpoint](VITON_TRAINING_RESULT.md).

## Phương pháp

- Giữ nguyên SegGenerator và GMM; tính trước đầu vào ALIAS để giảm bộ nhớ và thời gian.
- Huấn luyện có giám sát trên cặp ảnh người mặc đúng chiếc áo tham chiếu.
- Chỉ cập nhật `up_3`, `up_4`, `conv_img`: 1.469.059 / 100.498.115 tham số ALIAS.
- Độ phân giải 768 × 1024, batch size 1, tích lũy gradient 4 ảnh, CUDA FP16 autocast với tham số FP32.
- AdamW, learning rate `1e-5`, weight decay `1e-4`, gradient clipping 1.0.
- Loss L1 + `0.1 ×` trung bình L1 feature VGG19 tại relu1_2, relu2_2, relu3_4, relu4_4; VGG tính ở 288 × 384.
- Chọn checkpoint theo tổng loss validation. Test không dùng để cập nhật hoặc chọn checkpoint.

Đây là fine-tune một phần ALIAS pretrained, không phải LoRA hay train từ đầu. Lượt chạy thử đã thực hiện backward, cập nhật trọng số và lưu checkpoint trên RTX 3050 Laptop 6 GB, dùng khoảng 5,32 GiB bộ nhớ tensor CUDA.

## Dữ liệu và nguồn

Archive khoảng 5,30 GB từ mirror `zhengchong/VITON-HD`, revision `a17ac6e997defeb6b7b4c6e76fc3a08f98cc8383`, được kiểm tra SHA-256. Checkpoint từ `known57/viton-hd`, revision `167577dada05f8d78905ed7c442d44a7b7bf95f7`, được kiểm tra SHA-256 từng file.

Archive trên thiếu OpenPose. Annotation BODY_25 được lấy từ `skush1/viton-hd`, revision `8db34210047a3ccd5b45a2d1365c91a60bd2c6b1`, qua HTTP Range, kiểm tra CRC từng thành viên và ghi SHA-256. Sáu ảnh gốc được đối chiếu pixel giữa hai mirror trước khi ghép annotation. Toàn bộ ZIP bổ sung không được tải hay xác minh SHA-256 toàn archive.

| Tập | Trước kiểm tra pose | Sau kiểm tra |
| --- | ---: | ---: |
| Train | 128 | 126 |
| Validation | 16 | 15 |
| Test | 16 | 16 |

Train/validation lấy từ train chính thức; test lấy từ test chính thức. Ba mẫu bị loại vì không đạt kiểm tra cổ, vai và hông. Cache kiểm tra trùng pixel ảnh người/áo giữa các tập. Tập nhỏ lấy từ các thành viên đầu archive rồi xáo trộn seed 42, không đại diện ngẫu nhiên toàn dataset. `manifest.json`, `annotations-source.json`, `index.json` trong `.runtime/` lưu nguồn và fingerprint.

## Chạy huấn luyện

Môi trường inference: [VITON_HD.md](VITON_HD.md). Lệnh tải dữ liệu và tạo cache: [scripts/train/README.md](../scripts/train/README.md). Khi cache đã đầy đủ:

```powershell
.venv/Scripts/python.exe -X utf8 scripts/train/viton_finetune.py train --epochs 3 --output .runtime/viton-finetune
.venv/Scripts/python.exe -X utf8 scripts/train/viton_finetune.py evaluate --output .runtime/viton-finetune
```

Trainer không ghi đè lượt có `training.json`; dùng thư mục `--output` mới cho thử nghiệm mới.

| File trong output | Nội dung |
| --- | --- |
| `training.json` | Cấu hình, baseline, epoch tốt nhất, thời gian, VRAM, hash tham số trước/sau |
| `loss.jsonl` | Loss và gradient norm theo lần cập nhật |
| `validation.json` | Điểm validation từng epoch |
| `alias_finetuned.pth` | ALIAS state dict có validation tốt nhất trong các epoch đã train |
| `last_training.pt` | Model cuối, optimizer, scaler và trạng thái tiếp tục |
| `evaluation.json` | SSIM, LPIPS, PSNR, MAE pretrained/fine-tuned trên test |
| `loss_curve.png` | Biểu đồ loss train/validation |
| `comparisons/` | Ảnh cùng áo có ground truth và ảnh đổi sang áo khác |

Checkpoint tốt nhất trong các epoch fine-tune vẫn có thể kém pretrained; xem cả baseline và chỉ số test. SSIM/PSNR/MAE tính ở 768 × 1024; LPIPS/AlexNet ở 288 × 384. Hai model dùng cùng seed noise theo ảnh. Ảnh đổi áo không có ground truth, chỉ đánh giá trực quan.

## Nạp checkpoint vào service

Checkpoint sau huấn luyện vẫn là ALIASGenerator, tương thích loader hiện tại. Giữ `seg_final.pth` và `gmm_final.pth`; đặt `VITON_ALIAS_CHECKPOINT` tới checkpoint đã chọn rồi khởi động lại service. Ví dụ sau khi đã lưu bản được đánh giá vào thư mục model:

```dotenv
VITON_ALIAS_CHECKPOINT=models/VITON-HD/checkpoints/alias_finetuned.pth
VITON_MODEL_VERSION=alias-partial-20261208
VITON_PRECISION=fp16
```

Huấn luyện bằng annotation có sẵn không cài OpenPose/parser cho ảnh tải lên. Kiểm tra `scripts/check_viton.py` riêng trước khi dùng website.

## Giới hạn

126 mẫu và 3 epoch là thử nghiệm local xác nhận quy trình và mức thay đổi chất lượng. Pretrained vốn đã học VITON-HD; fine-tune tiếp trên bộ này không chứng minh tổng quát hóa cho ảnh khách hàng. Cần dữ liệu người–áo thực tế, tập kiểm tra lớn hơn và đánh giá đổi áo để kết luận cải thiện cho website.

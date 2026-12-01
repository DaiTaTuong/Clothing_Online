# Chạy demo CatVTON và LoRA đã train thử

Đã chạy CatVTON nhận ảnh người, ảnh trang phục và mask từ bộ phân đoạn quần áo. Model đã được fine-tune LoRA ngắn trên RTX 3050 Laptop 6GB, lưu adapter thật và nạp lại vào một model mới để sinh ảnh. Bản demo hoạt động với **một áo hoặc áo khoác**; chưa triển khai VTON quần, đầm và phối nhiều món.

## Xem ngay trên máy

- Trang ảnh so sánh: **http://127.0.0.1:5174/vton-demo/index.html**.
- Thử tương tác: **http://127.0.0.1:5174/fitting-room?item_id=rose-knit**.
- Kiểm tra AI service: **http://127.0.0.1:5002/health**. `capabilities.catvton.configured=true`; `lora_loaded` chuyển thành true sau lượt chạy model đầu tiên.

Hai tiến trình demo được mở riêng ở cổng 5002 và 5174. Gateway demo dùng `.runtime/vton-demo.sqlite`, không dùng database bán hàng hiện có. Khi khởi động lại máy, mở hai terminal từ thư mục gốc:

```powershell
# Terminal 1: AI service, chạy với adapter đã train
powershell -NoProfile -File scripts/start_vton.ps1

# Terminal 2: web demo, chỉ chấp nhận kết quả từ model
powershell -NoProfile -File scripts/start_vton_demo.ps1
```

Chọn ảnh người trong trang demo, tải về, rồi tải lên phòng thử. Chọn “Nửa người”, hoàn tất Bước 1 và chạy Bước 2. Chỉ để một áo trong các slot; giao diện vô hiệu hóa nút thử nếu chọn nhiều món hoặc quần/đầm. Ảnh gốc và kết quả đều được lưu để mở lại Before/After.

## Kết quả train thực tế

| Nội dung | Giá trị |
| --- | --- |
| Thiết bị | NVIDIA GeForce RTX 3050 6GB Laptop GPU, RAM hệ thống 16GB |
| Base | CatVTON attention `mix-48k-1024` + Stable Diffusion Inpainting UNet + VAE `sd-vae-ft-mse` |
| Cơ chế VTON | Nối latent ảnh người bị che vùng áo và latent ảnh áo; bỏ cross-attention văn bản |
| Cơ chế mask | SegFormer phân đoạn trang phục, loại trừ mặt và tóc |
| LoRA | Rank 4, alpha 4; các projection trong self-attention; backbone được đóng băng |
| Train thử | 16 cặp từ `dataset/train/`, 60 optimizer steps, batch 1, LR 5e-5 |
| Độ phân giải train | 256×384, gradient checkpointing, fp16 autocast |
| Tập giữ lại | Hai cặp 0213/0214 từ `dataset/test/`, không dùng cập nhật trọng số |
| MSE nhiễu trên tập giữ lại | 0.0220759 → 0.0204963; seed cố định cho phép đối chiếu |
| Bộ nhớ GPU PyTorch cấp phát cao nhất của experiment | Khoảng 1,874MB; không bao gồm toàn bộ mức dùng GPU của hệ điều hành |
| Thời gian experiment | Khoảng 112 giây, không tính tải model và cài thư viện |
| Trọng số | `ai-service/weights/catvton-lora-demo/adapter_model.safetensors`, khoảng 1.6MB |
| SHA-256 của adapter | `ad54f9c40a608c85f17800481a1e11c0d757a5e73d3cdb75492e09ad92e4f9fc` |
| API ảnh Shop | Sinh ảnh 384×512, khoảng 29 giây ở lượt đầu |
| Luồng website | Khoảng 16 giây ở lượt đã nạp model; lần kiểm tra lại từ tiến trình mới khoảng 25 giây, không dùng cache; engine `catvton-lora-smoke` |

Ảnh so sánh `frontend/public/vton-demo/demo-comparison.jpg` gồm ảnh người, áo tham chiếu, pretrained và sau LoRA. Áo lấy từ cặp test khác để kiểm tra thay đồ thực sự; không lấy ảnh người đang mặc đúng áo tham chiếu rồi gọi đó là đổi đồ.

Ảnh `shop-rose-result.png` được sinh từ API với ảnh sản phẩm `rose-knit` trong catalog. Có thay màu và một phần họa tiết nhưng **cổ áo, chiều dài tay và đường viền chưa bám đúng thiết kế**. Thử nghiệm 60 bước chưa chứng minh LoRA cải thiện chất lượng ảnh so với pretrained. MSE này là lỗi dự đoán nhiễu trên hai cặp; không phải SSIM/LPIPS và không thay thế đánh giá chất lượng hoặc hội tụ.

## Những gì thay đổi

| Đường dẫn | Mục đích |
| --- | --- |
| `ai-service/vton/pipeline.py` | Pipeline CatVTON có ảnh trang phục làm điều kiện; nạp checkpoint đúng cấu trúc; tách CFG thành hai lần forward và chuyển VAE/UNet giữa CPU/GPU để giảm VRAM |
| `ai-service/vton/assets.py` | Ghim revision các model và tải vào `.runtime/vton-models/`; dùng local directory để không cần quyền symlink trên Windows |
| `ai-service/vton/masking.py` | Sinh mask theo phân đoạn quần áo thay vì một hình chữ nhật; tránh sửa mặt/tóc |
| `ai-service/vton/runtime.py` | Nạp adapter lười, kiểm soát đồng thời bằng khóa, giới hạn một áo và trả trạng thái model rõ ràng |
| `ai-service/app.py` | Chọn CatVTON khi bật `VTON_ENGINE`; giữ các nhánh cũ cho cấu hình cũ; health phản ánh model/adapter; bảo toàn lỗi 422/503 |
| `scripts/train/catvton_experiment.py` | Train cặp người–áo với target ảnh người; cache latent; loss/validation; lưu safetensors; khởi tạo model mới nạp adapter rồi sinh demo |
| `scripts/train/train_lora.py` | Thêm cảnh báo đây là script legacy học ảnh sản phẩm/caption, không phải huấn luyện VTON theo cặp |
| `scripts/setup_vton.py` | Tải các weights nền công khai, đúng revision; không upload ảnh hoặc dùng API tạo ảnh trả phí |
| `requirements-vton.txt` | Môi trường ML riêng, phiên bản tương thích Python 3.12/CUDA |
| `scripts/start_vton.ps1`, `scripts/start_vton_demo.ps1` | Khởi động AI và Gateway riêng, không sửa `.env` đang dùng; demo không lặng lẽ chuyển sang ghép 2D khi model lỗi |
| `scripts/publish_vton_demo.py` | Giữ adapter nhỏ trong thư mục weights, sao chép ảnh và log thật sang trang review có thể mở trong trình duyệt |
| `backend/src/routes/ai-vision.routes.mjs` | Timeout cấu hình được, lỗi model trả về UI, cache có namespace model/version, không gọi Gemini trong chế độ CatVTON |
| `backend/src/modules/tryon/providers.mjs` | Session công bố giới hạn một món/slot của demo để UI biết trạng thái |
| `frontend/src/features/fitting-room/Fitting.jsx` | Hiển thị CatVTON local và giới hạn một áo, chặn lựa chọn chưa hỗ trợ; bỏ lời khẳng định chất lượng tuyệt đối |
| `tests/vton-gateway.test.mjs` | Kiểm tra lỗi model không thành ảnh 2D, cache theo version và lưu ảnh model trả về |
| `frontend/public/vton-demo/` | Ảnh thực tế, loss, metadata và trang HTML tự xem lại được |

## Cài môi trường trên máy khác

Yêu cầu Python **3.12**, driver NVIDIA phù hợp CUDA 12.4 và dung lượng trống để tải khoảng 2.5GB weights nền cùng thư viện CUDA. `.venv` hiện tại đã được tạo trong repo; không phụ thuộc Python 3.14 mặc định của Windows.

```powershell
py -3.12 -m venv .venv
.venv/Scripts/python.exe -m pip install torch==2.6.0 torchvision==0.21.0 --index-url https://download.pytorch.org/whl/cu124
.venv/Scripts/python.exe -m pip install -r requirements-vton.txt
.venv/Scripts/python.exe scripts/setup_vton.py
```

Cài các lệnh pip **tuần tự** vào cùng môi trường để tránh xung đột file. Model lớn/cache đặt trong `.runtime`, không đưa vào Git. Adapter nhỏ và metadata được giữ trong `ai-service/weights/catvton-lora-demo/`. Script Gateway lấy SHA-256 của adapter làm version cache khi khởi động.

## Chạy lại train thử

```powershell
.venv/Scripts/python.exe -u scripts/train/catvton_experiment.py --steps 60 --samples 16 --width 256 --height 384 --inference-steps 25
```

Để tăng dữ liệu/số bước, dùng một thư mục output mới, ví dụ `--samples 128 --steps 1000 --output .runtime/vton-experiment-1000`. Tăng số bước chưa bảo đảm hết lỗi mask/cổ áo; cần đánh giá các ảnh test riêng trước khi thay adapter demo. Script không tự thay adapter đang chạy.

Không gọi file `fashion_lora.safetensors` cũ là CatVTON adapter: kiến trúc, tên tensor và dữ liệu huấn luyện khác nhau. Để thử pretrained trong service, chạy `scripts/start_vton.ps1 -Adapter ''`; không báo `lora_loaded` khi chưa nạp adapter.

## Kiểm chứng

- `npm.cmd test`: 16/16 PASS, gồm test Gateway CatVTON.
- Python compile và `pip check`: PASS.
- API thật: HTTP 200, engine `catvton-lora-smoke`, ảnh PNG sinh từ model; log tại `frontend/public/vton-demo/api-result.json`.
- Website thật: chọn áo → upload → Bước 1 → Bước 2 → Gateway → CatVTON → lưu → Before/After; không có page error. Gửi nhiều món trả 422, không chuyển thành fallback 2D. Log tại `frontend/public/vton-demo/web-result.json`.
- Bước 1 trong môi trường AI riêng hiện dùng OpenCV dự phòng, chưa có rembg/YOLO trong `.venv`; kết quả test này không xác nhận khả năng tách nền/pose SOTA.

## Nguồn và phạm vi sử dụng

- CatVTON: https://huggingface.co/zhengchong/CatVTON — CC BY-NC-SA 4.0. Kiến trúc dựa trên bài CatVTON (ICLR 2025), tham chiếu mã tại HF Space revision `24a6952918a8c6168b89ae32ad61e7e447e3987b`; không cần chạy mã remote tùy ý.
- UNet nền: https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-inpainting .
- VAE: https://huggingface.co/stabilityai/sd-vae-ft-mse .
- Bộ phân đoạn: https://huggingface.co/mattmdjaga/segformer_b2_clothes .

Revision cụ thể nằm trong `ai-service/vton/assets.py`; chỉ tải weights công khai, dùng cho demo học tập hiện tại. Không dùng kết quả để xác định size vừa thật hoặc khẳng định sản phẩm sẽ mặc giống hoàn toàn.

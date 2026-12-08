# Tích hợp VITON-HD vào FORME

Luồng hiện tại: React → Node Gateway → hàng đợi job → FastAPI → BODY_25 + LIP20 → SegGenerator → GMM → ALIASGenerator → ảnh kết quả. Tư thế dùng OpenPose native hoặc DWPose ONNX được chuyển sang BODY_25. Dịch vụ mới thay các nhánh thử đồ Gemini, Diffusers/LoRA và ghép 2D tự động. AI Stylist vẫn dùng module riêng.

Chỉ hỗ trợ **một áo thân trên**, ảnh chính diện một người thấy rõ mặt, hai vai, tay và hông. Quần, đầm, áo khoác và phối nhiều món bị từ chối. Fine-tune ALIASGenerator được thực hiện bằng [trainer VITON-HD riêng](AI_TRAINING_GUIDE.md). Kết quả không dùng để xác nhận size vừa thực tế.

## Tài nguyên bắt buộc

Thư mục `models/` chứa mã nguồn. Ba checkpoint pretrained được tải riêng vào `models/VITON-HD/checkpoints/` và không được Git quản lý. Chạy `scripts/check_viton.py` để kiểm tra cả checkpoint lẫn OpenPose/parser cần cho ảnh tải lên; dữ liệu có annotation sẵn dùng cho training không thay thế các bộ tiền xử lý này.

| Tài nguyên | Đường dẫn mặc định | Định dạng |
| --- | --- | --- |
| Mã VITON-HD | `models/VITON-HD/` | `networks.py`, `datasets.py`, `utils.py` |
| Mạng phân vùng | `models/VITON-HD/checkpoints/seg_final.pth` | PyTorch state dict |
| Mạng biến dạng áo | `models/VITON-HD/checkpoints/gmm_final.pth` | PyTorch state dict |
| Mạng sinh ảnh | `models/VITON-HD/checkpoints/alias_final.pth` | PyTorch state dict |
| Human parser | `.runtime/viton-assets/lip-parser.onnx` | LIP20 ONNX, hợp đồng bên dưới |
| OpenPose | `.runtime/openpose/bin/OpenPoseDemo.exe` | Binary và các DLL/runtime tương ứng |
| Mô hình pose | `.runtime/openpose/models/pose/body_25/` | `pose_iter_584000.caffemodel`, `pose_deploy.prototxt` |

Lấy ba checkpoint pretrained theo [README upstream VITON-HD](../models/VITON-HD/README.md#pre-trained-networks). Nếu bộ phát hành dùng tên `.pkl` hoặc tên khác, đặt `VITON_SEG_CHECKPOINT`, `VITON_GMM_CHECKPOINT`, `VITON_ALIAS_CHECKPOINT` tới file tương ứng; loader dùng `torch.load(..., weights_only=True)` và kiểm tra chính xác kiến trúc. Không dùng checkpoint LoRA/Diffusers thay thế.

OpenPose: cài/build từ [CMU OpenPose](https://github.com/CMU-Perceptual-Computing-Lab/openpose), kèm pretrained BODY_25 và runtime phù hợp máy. Service gọi binary qua danh sách đối số, `shell=False`, `--model_pose BODY_25`, tọa độ pixel, ảnh skeleton trên nền đen. Thư mục ảnh tạm được xóa khi request kết thúc. `VITON_DEVICE` điều khiển PyTorch; bản OpenPose phải được build phù hợp CUDA/CPU độc lập.

Human parsing: dùng pretrained parser theo hệ nhãn **LIP 20 lớp**, chẳng hạn [SCHP](https://github.com/PeikeLi/Self-Correction-Human-Parsing) bản LIP. Cần có bản export ONNX theo hợp đồng sau; file checkpoint SCHP `.pth` không thể đổi đuôi thành `.onnx`. Repo này chưa kèm checkpoint, mã SCHP hoặc bộ export của nó.

- Một input float32 `[1,3,H,W]` (mặc định 473×473 nếu kích thước động).
- Ảnh BGR trong khoảng 0–1, mean `[0.406,0.456,0.485]`, std `[0.225,0.224,0.229]`. Service giữ tỷ lệ và pad vào giữa ảnh input; model không tự chuẩn hóa lần hai.
- Đúng một output logits LIP20 float `[1,20,Hout,Wout]`, chưa argmax (có thể có output phụ khác số kênh). Export cần trả logits cuối cùng, không phải nhiều feature map 20 kênh trung gian.
- Nhãn LIP: 0 nền, 1 mũ, 2 tóc, 3 găng, 4 kính, 5 áo, 6 đầm, 7 áo khoác, 8 tất, 9 quần, 10 jumpsuit, 11 khăn, 12 váy, 13 mặt, 14/15 tay trái/phải, 16/17 chân trái/phải, 18/19 giày trái/phải.

Parser theo nhãn ATR 18 lớp của Dress Code và YOLO 17 keypoints không thay trực tiếp được các đầu vào trên. `models/dress-code` là bộ nạp dữ liệu, không có model sinh ảnh.

## Môi trường và chạy dịch vụ

### Chạy local trên Windows bằng DWPose

Không cần build OpenPose khi chọn backend ONNX. Cài `requirements.txt`, rồi chạy:

```powershell
.venv/Scripts/python.exe -X utf8 scripts/prepare_viton_assets.py
```

Script tải YOLOX, DWPose và SCHP LIP20 từ các revision cố định, kiểm tra SHA-256, tách output logits LIP20 cuối cùng khỏi các output phụ của bản export upstream. Nguồn được ghi trong `.runtime/viton-assets/sources.json`. Trọng số SCHP lấy từ mirror OOTDiffusion (CC BY-NC-SA 4.0), DWPose từ mirror yzd-v (Apache-2.0).

Đặt trong `.env`:

```dotenv
DATABASE_URL=.runtime/forme-ai-test.sqlite
AI_SERVICE_URL=http://127.0.0.1:5001
VITON_POSE_BACKEND=dwpose
VITON_ALIAS_CHECKPOINT=models/VITON-HD/checkpoints/alias_finetuned.pth
VITON_DEVICE=cuda
VITON_PRECISION=fp16
VITON_MODEL_VERSION=alias-partial-20261208
```

`DATABASE_URL` có thể là đường dẫn SQLite cho lần test local, hoặc URL PostgreSQL cho môi trường chính. Mở hai terminal ở gốc dự án:

```powershell
# Terminal 1
powershell -NoProfile -File scripts/start_viton.ps1
# Terminal 2
npm.cmd run dev
```

Phòng thử: `http://127.0.0.1:5173/fitting-room?item_id=rose-knit`. Tải ảnh chính diện có vai, tay, hông → Bước 1 → Bước 2. Một lượt thực tế qua Gateway, nhận diện người, phân vùng và sinh ảnh đã hoàn tất khoảng 11 giây trên máy local; thời gian phụ thuộc ảnh và lần nạp model.

DWPose nhận đủ 133 điểm COCO-WholeBody, gồm ngón chân/gót chân. Adapter giữ đúng bên trái/phải, tính cổ và giữa hông từ hai khớp tương ứng, rồi vẽ skeleton BODY_25 trên nền đen. Detector lọc lớp người trước, từ chối không có hoặc nhiều người; không đoán pose trên ảnh trống. Đây là backend tiền xử lý khác OpenPose native, có thể làm chất lượng ảnh khác so với annotation dùng khi train. JSON chuẩn bị ảnh ghi đúng `engine=dwpose-body25+lip20`; backend OpenPose vẫn dùng `openpose-body25+lip20`.

### Môi trường dùng OpenPose native

Python 3.12, Node.js 24+. Với GPU NVIDIA, cài torch/torchvision CUDA phù hợp driver trước:

```powershell
py -3.12 -m venv .venv
.venv/Scripts/python.exe -X utf8 -m pip install torch==2.6.0 torchvision==0.21.0 --index-url https://download.pytorch.org/whl/cu124
.venv/Scripts/python.exe -X utf8 -m pip install -r requirements.txt
```

Cấu hình `.env` theo `.env.example`. Ngoài tài nguyên AI, backend hiện cần `DATABASE_URL` PostgreSQL/Supabase; có thể dùng PostgreSQL local trong `docker-compose.yml`.

```powershell
# Kiểm tra file và dependency; exit 1 nếu thiếu, không tải model.
.venv/Scripts/python.exe -X utf8 scripts/check_viton.py

# Terminal 1; /health vẫn mở khi thiếu assets.
powershell -NoProfile -File scripts/start_viton.ps1

# Terminal 2
npm.cmd run dev
```

Mở phòng thử đồ, chọn một áo, tải ảnh → Bước 1 → Bước 2. Khi thiếu tài nguyên, UI hiển thị dịch vụ chưa sẵn sàng; nút “Kiểm tra lại dịch vụ” đọc lại trạng thái. Bước 1 có thể chạy khi đã cài OpenPose/parser dù còn thiếu checkpoint VITON-HD.

Đầu ra gốc là 768×1024. Mạng được nạp lười, lưu trên CPU và lần lượt đưa lên GPU theo ba giai đoạn. `VITON_PRECISION=fp16` bật autocast CUDA; mặc định `fp32`. Lượt fine-tune local và inference bằng checkpoint thật trên RTX 3050 6GB đã được kiểm tra: một lần `VitonEngine.render` với annotation sẵn chạy FP16 khoảng 4,36 giây, peak tensor CUDA 2704 MiB; số đo này không gồm OpenPose/parser và không phải benchmark toàn bộ website. Xem [kết quả huấn luyện](VITON_TRAINING_RESULT.md). `VITON_DEVICE=cpu` cho phép inference CPU; có thể rất chậm.

## API và vòng đời job

- `GET /api/ai/status`: trạng thái dịch vụ và khả năng hỗ trợ.
- `POST /api/ai/validate-and-matting`: `{image, keepBackground, preferredFraming?}` → ảnh PNG đã chuẩn bị, `validationVerified=true`, `supportedSlots=["top"]`.
- `POST /api/ai/try-on`: `{personImage, items:[{id}], framing?, forceRefresh?}` → HTTP 202 với `jobId`, `status=queued/processing`; HTTP 200 nếu có kết quả cache. Gateway lấy thông tin sản phẩm từ catalog, chuyển ảnh áo thành Data URI để service không phụ thuộc thư mục frontend.
- `GET /api/jobs/{id}`: polling tới `completed` hoặc `failed`; lỗi ở `error/errorCode`. Chỉ `completed` mới có `imageUrl`; `sourceImageUrl` lưu ảnh trước khi thử.
- `PATCH /api/try-ons/{id}` lưu kết quả và gia hạn cả hai ảnh. Khách: 24 giờ; tài khoản: 30 ngày. Khi khách đăng ký/đăng nhập, ảnh nguồn và kết quả đã lưu cùng chuyển owner.

Cache bao gồm owner, nội dung ảnh người/áo, sản phẩm, framing, URL service, phiên bản model và preprocessing. Request trùng đang chạy dùng cùng job; `forceRefresh` tạo lượt mới sau khi request trước đã đăng ký xong. Node xếp hàng tuần tự, giới hạn `AI_MAX_QUEUE`, tôn trọng `AI_DAILY_LIMIT`. Python cũng có khóa tuần tự bảo vệ model và OpenPose. Chỉ chạy một process Gateway và một worker Python cho thiết kế hàng đợi trong bộ nhớ này; mở rộng nhiều process cần hàng đợi dùng chung.

Gateway dùng timeout `AI_TRYON_TIMEOUT_MS` (mặc định 10 phút). UI polling tối đa 15 phút và dừng khi rời trang/đổi ảnh/đổi áo; việc dừng polling không hủy job đã đăng ký. Job đang chạy bị đánh dấu thất bại khi Gateway khởi động lại. Service không tạo ảnh 2D khi model lỗi. Luồng phôi minh họa 2D cũ của `/api/avatars` và `/api/try-ons` vẫn là minh họa riêng; các chế độ AI/face trên các endpoint đó yêu cầu chuyển sang upload ảnh thật.

Thay checkpoint/parser/binary cần khởi động lại Python. Có thể đặt `VITON_MODEL_VERSION` là revision phát hành; fingerprint còn có kích thước/mtime tài nguyên và phiên bản preprocessing. File thay đổi trong lúc service đang chạy sẽ bị từ chối tới khi khởi động lại.

## Kiểm thử và chạy mẫu offline

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run test:viton-browser
.venv/Scripts/python.exe -X utf8 -m pip install -r ai-service/requirements-dev.txt
.venv/Scripts/python.exe -X utf8 -m unittest discover -s ai-service -p test_app.py
```

Test Gateway/browser dùng upstream giả lập; Python kiểm tra hợp đồng, ảnh, cache chuẩn bị và ba giai đoạn với mạng nhỏ thay thế. Các test này không xác nhận chất lượng pretrained hoặc độ chính xác OpenPose/parser trên ảnh thật.

Sau khi có ba checkpoint, có thể chạy bộ mẫu VITON-HD đã chuẩn bị sẵn mà chưa cần OpenPose/parser local:

```powershell
.venv/Scripts/python.exe -X utf8 scripts/viton_infer.py --person path/image.jpg --cloth path/cloth.jpg --cloth-mask path/cloth-mask.jpg --parsing path/image-parse.png --pose path/openpose-rendered.png --keypoints path/openpose-keypoints.json --output .runtime/viton-result.png
```

Tất cả ảnh người/parse/skeleton và tọa độ phải cùng khung 768×1024; JSON là BODY_25. Đây chỉ là inference. Mã upstream được thay một dòng trong `networks.py` để noise theo đúng device của tensor, hỗ trợ CPU/offload. Giữ giấy phép và attribution gốc trong `models/VITON-HD/LICENSE`; tham khảo điều kiện sử dụng pretrained/dataset từ nguồn phát hành.

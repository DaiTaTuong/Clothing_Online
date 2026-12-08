# Bàn giao Tuần 14 — Nguyễn Phúc Thành — AI Vision

> **Bản ghi lịch sử trước khi đồng bộ `origin/main`:** các ảnh/log CPU và hướng dẫn
> YOLO/OpenCV/2D bên dưới thuộc phiên bản cũ (được lưu trong commit `e556be3`).
> Sau khi đồng bộ, ứng dụng dùng pipeline CatVTON/VITON-HD và job bất đồng bộ;
> không dùng script `demo-vision.mjs` cũ để xác nhận hành vi phiên bản hiện tại.
> Xem `README.md`, `docs/VITON_HD.md` và `npm.cmd run test:checkout` cho luồng mới.

Ngày kiểm tra: **07/12/2026 (Asia/Saigon)**. Nhánh: `feat/tuan-14-thanh-ai-vision`.

## 1. Phạm vi và yêu cầu

Tài liệu phân công có mâu thuẫn: bảng tổng hợp giao Thành Media/Jobs/Fitting Room,
nhưng **mục 2.5**, **Luồng 5 Swagger** và **phần trình bày số 5** cùng giao Thành
AI Vision. Bàn giao này theo mục 2.5 và hướng dẫn trình bày; giữ nguyên tài liệu phân
công gốc để nhóm trưởng xác nhận lại tên người phụ trách.

| Yêu cầu mục 2.5 | Sản phẩm và trạng thái |
| --- | --- |
| Bước 1: kích thước, nét/sáng, đúng một người, rõ mặt, ba framing, nền trắng 768×1024 | Đã sửa và test. Chạy thật CPU: YOLOv8-Pose + OpenCV fallback. BiRefNet ưu tiên qua `REMBG_MODEL`, chưa chạy với trọng số BiRefNet tại máy này. |
| Bước 2: Diffusers/LoRA và fallback theo framing | Có tích hợp Diffusers/LoRA sẵn, bổ sung cảnh báo khi chưa nạp LoRA. Chạy thật Pose-Guided 2D. Chưa kiểm chứng GPU/LoRA; không có CatVTON trong code hiện tại. |
| Gateway timeout, lỗi tiếng Việt và cache | Đã sửa 25s/35s, giữ lỗi AI thành HTTP 400, validate mất service trả 503, try-on lỗi service dùng 2D có cảnh báo. Cache hash nội dung ảnh, owner, framing, method, service và trang phục. |
| API test happy path / cache / ảnh lỗi | Node integration với AI upstream giả lập; Python contract với detector giả lập; smoke HTTP thật với YOLO trên ảnh dataset. |
| OpenAPI request/response, ví dụ thành công/400 | `docs/api/05-ai-vision.json` và bản hợp nhất `docs/api/openapi.json`, có cả 413/429/503. |
| Loss curve, SSIM/CLIP, ảnh Before/After | Có script xuất biểu đồ từ log thật và tính chỉ số từ dữ liệu thật. Có ảnh CPU Before/After. Chưa có log huấn luyện/ảnh đích/CLIP local nên chỉ số để trống, không điền kết quả giả. |
| AI Service khởi động ổn định trên máy demo | Đã chạy HTTP local trên CPU với YOLO có sẵn và tắt tải mô hình matting; có phương án demo dự phòng. |

## 2. Những lỗi đã sửa

- Lỗi `400 detail` từ FastAPI từng bị Gateway bỏ qua, sau đó fallback Sharp báo ảnh hợp lệ.
  Gateway giữ lỗi thiếu mặt/nhiều người; lỗi dịch vụ ở bước 1 trả `503 AI_UNAVAILABLE`.
- Ảnh hỏng trước đây có thể thành 500; hiện kiểm tra ảnh tại Gateway và FastAPI, trả 400 tiếng Việt.
- Chuẩn hóa đầu vào item và slot, chặn đường dẫn trang phục ra ngoài thư mục public.
- Gateway timeout Try-On từ 45s về 35s. Validate giữ 25s.
- Cache trước đây chỉ dựa trên id/layer, có thể tái sử dụng kết quả khi ảnh trang phục thay đổi.
  Khóa mới bao gồm hash bytes trang phục, metadata và ảnh người; vẫn tách theo owner và TTL.
- Bản cache giữ framing và warnings của kết quả thực tế. Lịch sử chỉ ghi món đã áp dụng,
  không ghi quần/đầm bị bỏ qua vì khung hình nửa người/cận vai.
- Đồng bộ nửa người chỉ hỗ trợ `top/outer`. Người dùng không thể ép ảnh cận mặt thành toàn thân.
- Detector thiếu keypoints không còn phát sinh lỗi `NoneType`; nhiều khuôn mặt bị từ chối
  ngay cả khi YOLO chỉ trả một box. Không dùng tỷ lệ ảnh để tự xác nhận có người khi thiếu detector.
- Endpoint Python dùng threadpool FastAPI cho tính toán đồng bộ; khóa dùng chung bảo vệ YOLO/Diffusers.
  Console Windows dùng UTF-8 để tránh lỗi lúc in thông báo tiếng Việt.
- Chế độ Sharp không có AI Service trả `validationVerified=false` và warnings.
  Đây chỉ là chuẩn hóa canvas, không xác thực người/mặt hoặc tách nền AI.

## 3. Kiểm thử và bằng chứng

| Kiểm tra | Kết quả |
| --- | --- |
| `npm.cmd test` | 21/21 pass, 0 fail; gồm 13 ca con Gateway mới và các test dự án hiện có. |
| `python -X utf8 -m unittest discover -s ai-service -p test_app.py -v` | 7/7 pass; detector/matting giả lập, không đo chất lượng mô hình. |
| `npm.cmd run openapi:export` | Xuất thành công OpenAPI 3.0.3, 25 paths. |
| `npm.cmd run build` | Vite build thành công. |
| `npm.cmd run demo:vision -- dataset/test/person/0213.jpg docs/tuan-14/evidence/ai-vision` | HTTP thật qua Node Gateway → FastAPI: validate → try-on → cache hit → save/history; ảnh hai người và ảnh cắt mất mặt đều 400. SQLite in-memory cho phiên demo, không kiểm chứng PostgreSQL. |

Các file bằng chứng trong [evidence/ai-vision](evidence/ai-vision/):

- `node-tests.txt`, `python-tests.txt`: stdout/stderr của lần kiểm tra.
- `smoke.json`: health, engine thực tế, hai response cache, lưu/lịch sử và hai lỗi ảnh.
- `before.png`, `after.png`, `comparison-01.jpg`: đầu vào sau bước 1 và đầu ra thử đồ CPU.
- `pairs.json`, `metrics.csv`, `evaluation.json`: manifest và tình trạng đánh giá.

![Before/After CPU dự phòng](evidence/ai-vision/comparison-01.jpg)

Ảnh CPU chỉ chứng minh pipeline chạy được. Ghép 2D còn viền áo, sai tỷ lệ và có thể
che tay/thân; ảnh garment hiện có có thể không khớp tên sản phẩm. Không dùng ảnh này
để khẳng định chất lượng CatVTON/LoRA hoặc bảo toàn cơ thể tuyệt đối.

Các `jobId/imageUrl` trong `smoke.json` thuộc DB in-memory đã đóng; mở PNG đính kèm
để xem lại bằng chứng, hoặc chạy lại smoke để tạo phiên mới.

## 4. Chạy demo local và phương án dự phòng

Từ thư mục gốc, cài dependency Node/Python theo README. Môi trường kiểm tra sẵn có
là `.venv-ai`; trên máy mới có thể tạo `.venv` rồi thay đường dẫn Python tương ứng.

**Terminal 1 — CPU offline với YOLO đã có trong repository:**

```powershell
$env:AI_LOAD_MATTING='0'
$env:ENABLE_DIFFUSERS_TRYON='0'
$env:AI_PORT='5002'
$env:AI_HOST='127.0.0.1'
.venv-ai/Scripts/python.exe -X utf8 ai-service/app.py
```

`AI_LOAD_MATTING=0` bỏ qua tải BiRefNet/Rembg; YOLO vẫn phải chạy. Kiểm tra
`http://127.0.0.1:5002/health`: `pose_validation=yolov8-pose`, `lora_loaded=false`.
Nếu `/health` báo `person_validation_available=false`, sửa môi trường detector trước
khi demo; không trình bày chế độ đó là xác thực ảnh thành công.

**Terminal 2 — demo tự động và xuất ảnh báo cáo:**

```powershell
$env:AI_SERVICE_URL='http://127.0.0.1:5002'
npm.cmd run demo:vision -- dataset/test/person/0213.jpg .runtime/qa/vision
.venv-ai/Scripts/python.exe -X utf8 scripts/evaluate_vision.py --pairs .runtime/qa/vision/pairs.json --output .runtime/qa/vision/report
```

Smoke tự tạo Gateway/SQLite riêng ở cổng ngẫu nhiên và đóng sau khi kiểm tra; không
đụng dữ liệu DB dùng chung. Script bỏ qua Gemini, chọn `method=lora` để đi qua AI
Service local, chấp nhận fallback được công bố qua engine/warnings.

**Demo Web/Swagger:** đặt `AI_SERVICE_URL=http://127.0.0.1:5002` cho tiến trình Gateway
(hoặc `.env`), chạy ứng dụng theo README. Upload `dataset/test/person/0213.jpg`, chọn
`rose-knit` và `navy-blazer`, chạy bước 1/2, so sánh và lưu. Trên Swagger dùng base64
thật của ảnh, không gửi chuỗi placeholder trong ví dụ OpenAPI. Giữ cookie cùng phiên
và gọi try-on hai lần cùng payload để thấy `cached=false` → `true`.

**Nếu GPU/mạng lỗi:** dùng CPU như trên và công bố engine Pose-Guided 2D. Nếu không
thể chạy service, dùng `smoke.json` cùng Before/After để trình bày kết quả đã ghi.
Nếu bỏ `AI_SERVICE_URL`, Gateway chỉ cho demo Sharp/2D có warnings; bước 1 không còn
xác thực mặt. Nếu URL đã cấu hình nhưng service chết, bước 1 trả 503 đúng thiết kế.
Không có video quay sẵn trong bàn giao này; ảnh + log và script local là phương án dự phòng.

## 5. Bằng chứng học thuật cần bổ sung trên máy GPU

Máy kiểm tra báo `torch.cuda.is_available() = False`. Thư mục `ai-service/weights`
không có `fashion_lora.safetensors` và `loss_log.json`. Bộ dữ liệu test hiện có ảnh
người/garment nhưng không có ảnh đích người đó mặc đúng garment thử mới để đo SSIM.

| Bằng chứng | Hiện trạng | Cách tạo |
| --- | --- | --- |
| Loss curve | Chưa có log thật | Huấn luyện thật theo `scripts/train/README.md`, rồi chạy evaluator với `--loss-log`. |
| SSIM | Chưa có target hợp lệ | Manifest thêm `target` là ảnh ground truth đã căn chỉnh, đúng kích thước prediction; evaluator không tự resize để che sai lệch. |
| CLIP cosine | Chưa có model local | Manifest thêm `caption`; tải CLIP theo môi trường nhóm rồi truyền thư mục `--clip-model`. Không tự gọi mạng. Chỉ số này là cosine ảnh-văn bản, không phải SSIM. |
| CatVTON/LoRA GPU | Chưa kiểm chứng | Hiện backend có Diffusers inpainting/LoRA + fallback; nếu yêu cầu CatVTON cụ thể thì cần bổ sung adapter/trọng số và benchmark riêng. |

```powershell
# Trên máy GPU, sau khi có trọng số/log và manifest đánh giá thật:
python -X utf8 scripts/evaluate_vision.py --loss-log ai-service/weights/loss_log.json --pairs path/to/pairs.json --clip-model path/to/local-clip --output .runtime/qa/vision-gpu
```

Manifest JSON có dạng:

```json
[
  {
    "id": "sample-01",
    "before": "before.png",
    "prediction": "after.png",
    "target": "aligned-ground-truth.png",
    "caption": "A person wearing a pink knit top and a navy blazer",
    "engine": "diffusers-lora"
  }
]
```

Đường dẫn ảnh tính từ thư mục chứa manifest. `target` và `caption` tùy chọn. Script
ghi `null/unavailable` khi thiếu dữ liệu, không tạo loss giảm giả hoặc lấy ảnh trước
làm ground truth cho thử đồ mới. `training-loss.png` chỉ được xuất khi có log loss thật.

## 6. Nội dung trình bày khoảng 2 phút

1. **30 giây:** Gateway nhận camelCase, proxy FastAPI bằng snake_case; bước 1 kiểm tra
   nét/sáng và YOLO đúng một người có mặt; kết quả 768×1024 cùng framing/supportedSlots.
2. **30 giây:** bước 2 chỉ áp dụng slot phù hợp; Diffusers/LoRA khi đủ điều kiện, fallback
   Pose-Guided trên CPU. Chỉ trực tiếp `engine`, `warnings`, `lora_loaded`.
3. **40 giây:** chạy script hoặc Swagger hai lần; chỉ `cached=false/true`, cùng `jobId`;
   mở response lỗi nhiều người/thiếu mặt với `requestId` và Before/After.
4. **20 giây:** test pass và giới hạn bằng chứng: CPU đã chạy thật, chưa có trọng số/log
   LoRA hoặc SSIM/CLIP. Không trình bày kết quả dự phòng là kết quả huấn luyện GPU.

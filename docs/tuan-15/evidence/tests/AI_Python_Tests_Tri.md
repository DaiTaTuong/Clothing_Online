# Kiểm thử AI Microservice & Gateway AI — An Đức Minh Trí (Tuần 15)

Phần ghép cho `Test_Report.md` (Tùng) và `Security_Review.md` (Lợi). Đo ngày 15/12/2026 trên máy dev: Windows 11, Python 3.12.10 (`.venv`, torch CPU), Node v26.7.0. Không cần GPU hay trọng số model: các test thay model bằng đối tượng giả hoặc mạng nhẹ, nên chạy được trên CI.

## 1. Kết quả

| Bộ test | Số test | Pass | Fail | Thời gian | Log |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `ai-service/test_app.py` (hợp đồng API, ảnh đầu vào, bảo mật, engine mặc định, job thử đồ) | 32 | 32 | 0 | 3.5 s | [python-ai-service-tests.txt](python-ai-service-tests.txt) |
| `ai-service/test_hrviton.py` (adapter HR-VITON, ghép ảnh gốc) | 12 | 12 | 0 | 3.5 s | như trên |
| `ai-service/test_catvton.py` (CatVTON runtime, chia khúc attention, offload GPU, chia ô VAE) | 13 | 13 | 0 | < 0.1 s | như trên |
| **Tổng Python (`unittest discover`)** | **57** | **57** | **0** | **6.0 s** | |
| `tests/ai-gateway-resilience.test.mjs` (Gateway → AI service) + `tests/ai-engines.test.mjs` (vòng đời model) | 11 | 11 | 0 | 0.48 s | [ai-gateway-resilience-test.txt](ai-gateway-resilience-test.txt) |

Dòng điền sẵn cho bảng §1 của `Test_Report.md`:

```
| **AI Python Microservice** | `ai-service/test_*.py` *(An Đức Minh Trí)* | 57 | 57 | 0 | 0 | 6.0 s | Coverage nhánh 66% toàn ai-service, `app.py` 86%, `viton/images.py` 97%; MIME giả, pixel bomb, nhiều người/thiếu mặt, lỗi model không lộ chi tiết |
| **Gateway AI Resilience & Model Lifecycle** | `tests/ai-gateway-resilience.test.mjs`, `tests/ai-engines.test.mjs` *(An Đức Minh Trí)* | 11 | 11 | 0 | 0 | 0.48 s | Timeout → 503, mất kết nối → 503 + `ready:false`, AI 400/422 → 422, AI 5xx → 503, không fallback ảnh giả; CatVTON mặc định, engine cũ chọn lại được |
```

## 2. Coverage (`coverage run --branch`)

Chi tiết từng dòng: [python-ai-service-coverage.txt](python-ai-service-coverage.txt).

| File | Trước | Sau | Phần chưa phủ |
| :--- | :---: | :---: | :--- |
| `app.py` (API) | 59% | **86%** | Chỉ còn mã khởi động: đọc `.env`, tự chuyển sang `.venv`/`AI_PYTHON`, `uvicorn.run` |
| `viton/images.py` (giải mã, kiểm tra ảnh) | 91% | **97%** | Dùng mask áo do client gửi kèm (đúng kích thước) |
| `viton/schemas.py`, `viton/errors.py`, `hrviton/config.py`, `viton/conditioning.py` | — | 100% | |
| Toàn `ai-service` | 63% | **66%** | Thấp nhất `catvton/pipeline.py` 30%: phần suy luận diffusion cần trọng số CatVTON + GPU; được kiểm tra bằng chạy thật trên GPU (benchmark), không bằng unit test |

## 3. Ca kiểm thử bảo mật đầu vào (cho `Security_Review.md`)

| # | Ca | Kết quả mong đợi | Test |
| :---: | :--- | :--- | :--- |
| 1 | MIME giả: GIF/PHP/HTML gắn nhãn `image/png`, `image/jpeg`, `image/webp`; SVG; PNG bị cắt; base64 hỏng; URL ngoài; đường dẫn file | `422`, model **không chạy**, không trả ảnh | `test_spoofed_mime_and_non_image_bytes_are_rejected_before_the_model` |
| 2 | Định dạng thật quyết định, không tin nhãn MIME (JPEG gửi dưới nhãn PNG vẫn đọc đúng là JPEG) | Pillow kiểm tra byte thật, chỉ nhận PNG/JPEG/WebP | `test_the_real_format_decides_not_the_declared_mime` |
| 3 | Pixel bomb 30 MP (PNG chỉ vài KB), payload > 10 MB, ảnh < 200 px hoặc quá ngang | `422` "vượt giới hạn 25 triệu điểm ảnh", model không chạy | `test_oversized_uploads_and_pixel_bombs_are_rejected` |
| 4 | Trường lạ (`callback_url`), thiếu/sai kiểu trường, `framing` không hợp lệ, > 4 món, `id` rỗng hoặc > 100 ký tự, JSON hỏng | `422` (Pydantic `extra='forbid'`) | `test_request_shape_is_strict` |
| 5 | Hai người, không có người, che mặt, ảnh cận thiếu hông (engine VITON-HD/HR-VITON, dùng nhận dạng tư thế). **CatVTON chặn ảnh không có người và không thấy đầu, nhưng chưa chặn ảnh nhiều người** | `422` kèm lý do tiếng Việt, không trả ảnh | `test_several_people_or_no_visible_face_get_a_reason_and_no_image` |
| 6 | CatVTON: 4 món, loại `hat`; suy luận đúng slot (đầm, quần, blazer) | `422` trước khi chạy model; slot đúng | `test_catvton_contract_limits_items_and_slots` |
| 7 | Model lỗi bất ngờ (hết VRAM, `MemoryError`) | `503` thông điệp chung, **không lộ** đường dẫn checkpoint/traceback; `/health` và request sau vẫn chạy | `test_unexpected_failures_return_503_without_internals_and_the_service_keeps_serving` |
| 8 | AI service treo quá hạn | Gateway hủy request (`AbortSignal.timeout`), trả `503 AI_UNAVAILABLE`, request sau vẫn chạy | `ai-gateway-resilience.test.mjs` |
| 9 | AI service tắt hoặc chưa cấu hình `AI_SERVICE_URL` | `503 AI_UNAVAILABLE`; `/api/ai/status` trả `ready:false` | như trên |
| 10 | AI service trả `400`/`422` | Gateway trả `422 AI_VALIDATION_ERROR`, giữ lý do cho người dùng | như trên |
| 11 | AI service trả `5xx` hoặc HTML thay vì JSON | `503`, không chuyển chi tiết nội bộ ra client | như trên |
| 12 | Engine lạ (`gateway-2d-fallback`, `gemini`) hoặc sai `modelVersion` | Từ chối, job `failed`, **không** có ảnh giả thay thế | như trên + `ai-vision.test.mjs` |

## 4. Khác biệt so với bản phân công

- **Ảnh nhiều người (engine cũ)/thiếu mặt trả `422`, không phải `400`.** AI service dùng `422 Unprocessable Entity` cho ảnh đúng định dạng nhưng không dùng được. Gateway giữ `422 AI_VALIDATION_ERROR`. `400 INVALID_IMAGE` chỉ dùng ở Gateway cho ảnh sai định dạng/hỏng/< 200 px trước khi gọi AI.
- **Timeout Gateway không phải 25 s/35 s.** `AI_TRYON_TIMEOUT_MS` mặc định 600 000 ms (10 phút), giới hạn 30 s – 15 phút; `/health` dùng 5 s. Test khóa các giá trị này.
- **Không có fallback tạo ảnh.** Khi AI lỗi, job đánh dấu `failed` và báo lỗi rõ ràng. Fallback chỉ nằm ở `/api/ai/status` (trả `ready:false` thay vì lỗi) để giao diện ẩn nút thử đồ.

## 5. Chạy lại

```powershell
cd ai-service
..\.venv\Scripts\python.exe -m coverage run --branch --source=. --omit="test_*.py" -m unittest discover -p "test_*.py" -v
..\.venv\Scripts\python.exe -m coverage report -m --sort=cover
cd ..
node --test --test-reporter=spec tests/ai-gateway-resilience.test.mjs
```

`coverage` nằm trong `ai-service/requirements-dev.txt` (`pip install -r ai-service/requirements-dev.txt`).

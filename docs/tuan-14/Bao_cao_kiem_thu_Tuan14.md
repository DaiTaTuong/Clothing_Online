# BÁO CÁO KIỂM THỬ TUẦN 14 — TECHNICAL EVALUATION (GIAI ĐOẠN 1)

**Dự án:** FORME° Studio — Hệ thống Thương mại Điện tử Thời trang SOA tích hợp AI Stylist & Virtual Try-On  
**Phạm vi:** Tuần 14 — Technical Evaluation (Giai đoạn 1, `SOA-report-T14.pdf` Mục A.3 & B.4)  
**Repository:** `https://github.com/DaiTaTuong/Clothing_Online` · **OpenAPI:** `docs/api/openapi.json` *(27 paths)*

---

## 1. TỔNG HỢP KẾT QUẢ KIỂM THỬ THEO CÁC MỐC TUẦN 14

Trong Tuần 14, cả 5 phân hệ SOA đều có automated test, API test qua Swagger UI và kiểm thử E2E/Browser độc lập:

| Bộ kiểm thử / Lệnh chạy | Phạm vi kiểm tra | Kết quả | Thời gian / Ghi chú |
| :--- | :--- | :---: | :--- |
| **`npm.cmd run openapi:export`** | Hợp nhất 5 file spec phân hệ + `common-schemas.json` thành `docs/api/openapi.json` | **PASS** | 27 paths (OpenAPI 3.0.3), Swagger UI `/api/docs` |
| **`npm.cmd test` (Mốc báo cáo tiến độ 08/12)** | `tests/soa.test.mjs` + `tests/demo.test.mjs`: 5 phân hệ SOA, Checkout `/api/orders`, 20 kịch bản Stylist, Media/Jobs 202, AI 2 bước & Cache | **16/16 PASS** | 0 fail, 0 skipped (~1.73 s) |
| **`npm.cmd test` (Mốc E2E kiểm tra bổ sung)** | Mở rộng thêm ca kiểm tra thêm set nguyên tử, mất đơn khi gộp phiên, quay lại fitting room | **19/19 PASS** | Theo `Kich_ban_demo_E2E_da_kiem_tra.md` §5 |
| **`npm.cmd test` (Mốc bàn giao AI Vision)** | Bao gồm 13 ca con AI Vision gateway contract & cache (`evidence/ai-vision/node-tests.txt`) | **21/21 PASS** | 0 fail, 0 skipped (`915.8 ms`) |
| **`npm.cmd run test:e2e`** | Chrome + Gateway + SQLite thật (AI giả lập): Login → Search → Stylist → Fitting → Job → Lưu → COD → Lịch sử | **PASS** | Chụp đủ 7 ảnh màn hình E2E |
| **`npm.cmd run test:checkout`** | Checkout trên Desktop, Tablet (`768px`), Mobile (`390px`): size, giỏ sẵn, giảm giá combo 5%, hết hàng | **PASS** | Không lỗi layout / trùng đặt hàng |
| **`npm.cmd run test:browser`** | Browser smoke với AI upstream giả lập (job, cache, lịch sử & báo lỗi) | **PASS** | Chạy tự động với Playwright |
| **Python `test_app.py` (CPU mock & mở rộng)** | Kiểm tra input validation (ảnh 1×1, nhiều người, thiếu mặt, `400`), 3 framing, `health`, `hr-viton` | **7/7 → 24/24 PASS** | 7/7 CPU (`0.295s`, `python-tests.txt`); 17–24 tests trên nhánh Trí |
| **`npm.cmd run build`** | Build production Frontend (`Vite v7.3.8` + React) | **PASS** | 1588 modules transformed, 0 lỗi |

---

## 2. ĐỘ PHỦ CHỨC NĂNG, TRẠNG THÁI HTTP & KẾT QUẢ KỸ THUẬT AI

### 2.1. Độ phủ HTTP Status Codes & Nghiệp vụ 5 Phân hệ
* **Phân hệ 01 — Identity, Session, Profile & DB (Doãn Duy Lợi):**
  * Kiểm chứng `GET /api/health`, Security Headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`), `GET /api/openapi.json` (resolve `$ref`), RBAC `403 FORBIDDEN` (Guest/Member gọi `/api/admin/overview`), Auth `401 INVALID_LOGIN`, Register `201` + `mergeSession`, Profile `422 INVALID_PROFILE` (`height: 250`) → `200`, đủ **7 bảng PostgreSQL** (`accounts`, `sessions`, `states`, `media`, `jobs`, `usage`, `orders`) và `store.sweep()` dọn TTL 24h.
* **Phân hệ 02 — Catalog, Search, Cart & Checkout (Nguyễn Xuân Tường):**
  * Kiểm chứng phân trang `/api/products`, lọc `category`, tìm kiếm `POST /api/search`, chi tiết `200`/`404`, chặn vượt tồn kho giỏ hàng `422 INVALID_CART`, Checkout `POST /api/orders` (`422 EMPTY_CART`, `422 INVALID_SHIPPING`, `422 INVALID_PAYMENT`, `201 Created` + header `Location` + ưu đãi combo 5% + xóa giỏ nguyên tử) và `GET /api/orders`.
* **Phân hệ 03 — AI Stylist & Layering (Hoàng Lâm Tùng):**
  * Vượt qua **20/20 kịch bản tư vấn tiếng Việt** (`ranked`), câu hỏi nối tiếp (`followup`), tư vấn cổ áo theo `faceShape`, gợi ý size theo số đo, `validate-outfit` (`422 INVALID_OUTFIT`, xung đột Đầm ↔ Áo/Quần, sắp thứ tự `layer_level 1 → 2`, combo 5%), `409 CHAT_BUSY` và fallback mượt `llm.mjs ↔ rules.mjs`.
* **Phân hệ 04 — Media, Async Jobs & Fitting Room (Nguyễn Phúc Thành):**
  * Kiểm chứng upload/stream/delete theo `owner`, Async `202 Accepted` + Polling `GET /api/jobs/:id`, gia hạn lưu trữ 30 ngày (`PATCH /api/try-ons/:id`), lỗi `404`, `413` và `429`.
* **Phân hệ 05 — AI Vision Microservice (An Đức Minh Trí & Nguyễn Phúc Thành):**
  * Gateway Proxy + Cache Hash SHA-256 (`cached: false → true`), tách 3 framing (`full_body`, `half_body`, `portrait_upper`), chặn ảnh nhiều người/thiếu mặt (`400`/`422`), `503 AI_UNAVAILABLE` khi mất service ở Bước 1.
  * Đánh giá mô hình **HR-VITON tự train** trên 2.032 cặp ảnh test VITON-HD (`384×512`): **gen-3 đạt SSIM 0,8554**, **FID paired/unpaired 15,66 / 17,48**, **CLIP Score 26,29 / 27,92**; **CatVTON** chạy thực tế trên NVIDIA RTX 3050 6GB (`fp16` + sequential offload) xuất ảnh `768×1024` giữ nền gốc.

---

## 3. DANH SÁCH CÁC LỖI ĐÃ PHÁT HIỆN & KHẮC PHỤC TRONG TUẦN 14

| # | Lỗi phát hiện | Cách khắc phục đã triển khai | Kiểm chứng |
| :-: | :--- | :--- | :--- |
| 1 | Truy vấn *"đầm sơ mi dưới 750k"* bị nhận nhầm thành áo sơ mi (`cut = 'shirt'`) | Đưa từ khóa `shirtdress \| dam so mi \| vay so mi` lên trước `so mi \| shirt` trong `rules.mjs` | `tests/demo.test.mjs` PASS |
| 2 | Màu `"Đen"` (`den`) khớp nhầm vào sản phẩm `"Xanh denim"` (`denim`) | Chuyển so khớp màu trong `rules.mjs` sang kiểm tra ranh giới từ thay cho `.includes()` | `tests/demo.test.mjs` PASS |
| 3 | Thêm cả bộ vào giỏ có thể thêm dở dang món đầu khi món sau hết hàng | API kiểm tra tồn kho toàn bộ set trước khi lưu vào giỏ hàng | `tests/soa.test.mjs` PASS |
| 4 | Mất đơn hàng của khách (`g:*`) sau khi đăng ký/đăng nhập | Bổ sung chuyển quyền sở hữu bảng `orders` trong `mergeSession()` | `tests/soa.test.mjs` + E2E PASS |
| 5 | Quay lại Phòng thử đồ từ Checkout bị mất danh sách món đang chọn | Giữ tham số danh sách sản phẩm ở liên kết quay lại phòng thử đồ | `npm.cmd run test:checkout` PASS |
| 6 | Bấm gửi đặt hàng liên tiếp trên Cart Drawer gây tạo đơn trùng | Thêm khóa chống double-submit ở UI trong lúc chờ request Checkout | `npm.cmd run test:checkout` PASS |
| 7 | Lỗi `400` thiếu mặt/nhiều người từ FastAPI từng bị Gateway bỏ qua và fallback Sharp | Gateway giữ nguyên mã lỗi tiếng Việt từ AI service; lỗi service Bước 1 trả `503` | `tests/ai-vision.test.mjs` PASS |
| 8 | Cache Try-On cũ chỉ dùng ID/layer, trả nhầm khi đổi ảnh trang phục | Mở rộng khóa cache SHA-256 gồm hash ảnh người, hash trang phục, framing & phiên bản model | `evidence/ai-vision/smoke.json` |

---

## 4. BẰNG CHỨNG CHỤP MÀN HÌNH & MINH HỌA THỰC TẾ (`docs/tuan-14/evidence/`)

### 4.1. Terminal Automated Tests & Vite Production Build
![Kết quả chạy test và build frontend Tuần 14](evidence/07_terminal_tests_build.png)

### 4.2. Tài liệu Swagger UI (`/api/docs`) & Thực thi Request Thành công / Lỗi (`200` vs `422`)
![Tổng quan Swagger UI 27 endpoints](evidence/01_swagger_overview.png)

![Thực thi API thành công trên Swagger UI (200 OK)](evidence/02_swagger_tryit_200.png)

![Thực thi API báo lỗi validation trên Swagger UI (422)](evidence/02b_swagger_tryit_422.png)

### 4.3. Giao diện Chatbot AI Stylist, Before/After Try-On & Checkout / Lịch sử đơn hàng
![Tư vấn phối đồ trên AI Stylist Chat](evidence/05_stylist_chat.png)

![Kết quả thử đồ Before/After trên Fitting Room](evidence/06_ai_tryon_before_after.png)

![Ảnh so sánh thử nghiệm AI CPU dự phòng](evidence/ai-vision/comparison-01.jpg)

![Giỏ hàng & Checkout trên Shop](evidence/03_shop_checkout_drawer.png)

![Lịch sử đơn hàng trong trang Tài khoản](evidence/04_account_orders.png)

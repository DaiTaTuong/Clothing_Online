# PHÂN CÔNG NHIỆM VỤ REPORT TUẦN 14 — TECHNICAL EVALUATION (GIAI ĐOẠN 1)

**Dự án:** Hệ thống Thương mại Điện tử Thời trang tích hợp AI Stylist & Virtual Try-On 2 bước (**FORME Studio**)  
**Mục tiêu Tuần 14:** Hoàn thành phạm vi MVP đã cam kết, đánh giá chất lượng thiết kế & triển khai, chuẩn hóa tài liệu API (OpenAPI 3.0), tổng hợp bằng chứng kiểm thử ban đầu và sẵn sàng demo/vấn đáp trực tiếp.

---

## 1. BẢNG TỔNG HỢP PHÂN CÔNG THEO THÀNH VIÊN

| Thành viên | Phân hệ phụ trách | Đầu việc trọng tâm Tuần 14 (Code + API + Test + Tài liệu) | Sản phẩm bàn giao & Bằng chứng |
| :--- | :--- | :--- | :--- |
| **Doãn Duy Lợi** | Gateway, Identity (Cognito), Session, Profile, DB, Privacy & UI giao diện (`01-identity-profile.json`, `common-schemas.json`) | Chốt kiến trúc Gateway & **PostgreSQL (Supabase/Docker)** (kèm bảng `orders`), tích hợp **Amazon Cognito** cho Auth/Session, phát triển **UI giao diện chung** cho cả nhóm, chuẩn hóa error response (`ErrorResponse`), hoàn thiện TTL 24h `sweep()` & Cache Hash, kiểm thử Auth/Profile/RBAC/OpenAPI, giải thích kiến trúc SOA & trade-offs | • `backend/src/routes/identity.routes.mjs`, `store.mjs` & tích hợp Amazon Cognito ổn định<br>• UI giao diện chung (`frontend/`) cho cả nhóm<br>• `docs/api/common-schemas.json`, `01-identity-profile.json`, `GET /api/openapi.json` khớp 100%<br>• Kết quả `tests/soa.test.mjs`, `tests/demo.test.mjs` (pass/fail)<br>• Mục Kiến trúc SOA, Error handling, Trade-offs trong Slide & Báo cáo |
| **Nguyễn Xuân Tường** *(Nhóm trưởng)* | Catalog, Search, Cart, Checkout & Shop UI (`02-catalog-cart.json`) | Hoàn thiện pagination/filtering/validation (`stock[size]`), **giao diện Tính tiền (Checkout) + API `POST/GET /api/orders`**, nối Widget Chat → *"Phối cả set này"* → Fitting Room → Cart → Checkout, viết/chạy test Catalog/Cart/Order, tổng hợp **Báo cáo tiến độ 1–2 trang**, ghép **Slide 7–10 trang** & **README** | • `backend/src/routes/catalog-cart.routes.mjs` & `Shop.jsx`, `Chat.jsx`, Checkout UI<br>• `docs/api/02-catalog-cart.json` có ví dụ request/response (kèm `/api/orders`)<br>• Test Catalog/Cart/Checkout (happy path + `422` vượt tồn kho)<br>• File Báo cáo tiến độ 1–2 trang, Slide 7–10 trang, `README.md` hoàn chỉnh |
| **Hoàng Lâm Tùng** | AI Stylist, Layering & Dataset 24 SP (`03-stylist-chat.json`) | Hoàn thiện `validateAndOrderOutfit` (giải quyết xung đột slot & phân tầng layer), quy tắc giá/combo set đồ cho Checkout, concurrency/fallback (`chatBusy` `409`, `llm.mjs` ↔ `rules.mjs`), test 20 kịch bản Stylist & API `validate-outfit`/`chat`, phân tích pattern & thuật toán Layering | • `backend/src/routes/stylist.routes.mjs`, `rules.mjs`, `llm.mjs`, `data/catalog.mjs`<br>• `docs/api/03-stylist-chat.json` có ví dụ request/response<br>• Báo cáo 20 kịch bản test Stylist + unit/API test `validate-outfit`<br>• Mục Thuật toán Layering & Dataset 24 SP trong Slide/Báo cáo |
| **Nguyễn Phúc Thành** | Media, Async Try-On Jobs & Fitting Room (`04-media-tryon-jobs.json`) | Hoàn thiện luồng Fitting Room 3 cột (`Fitting.jsx`), Camera Guide + Countdown 3s/5s, Before/After `clip-path`, nối Lưu & Lịch sử (`?look=<jobId>`) + nút **Thêm cả bộ vào giỏ / Mua ngay (Checkout)**, viết API test `/api/media`, `/api/try-ons`, `/api/jobs/:id`, chuẩn bị **môi trường & kịch bản demo dự phòng** | • `backend/src/routes/media-jobs.routes.mjs` & `Fitting.jsx`<br>• `docs/api/04-media-tryon-jobs.json` có ví dụ request/response<br>• API test Media/Jobs/Try-ons (happy path + `404`/`413`/`429`)<br>• Kịch bản demo use case hoàn chỉnh + video/dữ liệu mẫu dự phòng |
| **An Đức Minh Trí** | AI Vision Microservice & HR-VITON (`05-ai-vision.json`) | Hoàn thiện Bước 1 (`validate-and-matting`: YOLOv8-Pose + BiRefNet nền `#FFFFFF`) & Bước 2 (`try-on`: **HR-VITON / VITON-HD + Dress Code trên Kaggle** + fallback + `warnings`), nối Gateway Proxy + Cache + gắn `tryOnJobId` vào đơn hàng, viết API test AI Vision, tổng hợp **Loss Curve / SSIM / FID / CLIP Score** | • `ai-service/app.py`, `backend/src/routes/ai-vision.routes.mjs`, Kaggle [HR-VITON train 2](https://www.kaggle.com/code/ancminhtr/hr-viton-train-2/notebook)<br>• `docs/api/05-ai-vision.json` có ví dụ request/response<br>• API test `/api/ai/validate-and-matting` & `/api/ai/try-on` (hit cache + lỗi `400`)<br>• Đồ thị Loss Curve, bảng SSIM/FID/CLIP Score cho Slide & Báo cáo |

---

## 2. CHI TIẾT NHIỆM VỤ THEO TỪNG THÀNH VIÊN

### 2.1. Doãn Duy Lợi — Backend API Gateway, Identity (Cognito), DB, Privacy & UI giao diện chung
* **Hoàn thiện chức năng & Chất lượng code (Mục A.1, A.2):**
  * Rà soát toàn bộ endpoint thuộc `backend/src/routes/identity.routes.mjs` (`/api/health`, `/api/session`, `/api/auth/register`, `/api/auth/login`, `/api/auth/logout`, `/api/profile`, `/api/admin/overview`).
  * Tích hợp và cấu hình **Amazon Cognito** cho luồng xác thực, quản lý phiên đăng nhập/token dùng chung cho toàn hệ thống.
  * Xây dựng và hoàn thiện **UI giao diện chung** (`frontend/`) cho cả nhóm.
  * Đảm bảo **chuẩn hóa cấu trúc `ErrorResponse`** (`{ code, message, requestId }`) thống nhất toàn hệ thống, xử lý edge cases (CSRF `Origin` `403`, rate-limit `429`, RBAC `403 FORBIDDEN`, merge guest session) và logging cơ bản.
  * Đảm bảo cơ chế `store.sweep()` (TTL 24h), Cache Hash (`SHA-256`), kết nối **PostgreSQL (Supabase)** và **bảng `orders` + `store.createOrder()`/`listOrders()`** hoạt động ổn định trong `backend/src/platform/store.mjs` (`DATABASE_URL`, `npm.cmd run db:seed`).
  * Chuẩn bị phần giải thích **tổ chức module/service/data access** (hạn chế phụ thuộc giữa 5 router SOA) và **trade-offs** (VD: dùng Adapter hỗ trợ cả PostgreSQL trên Supabase/Docker cho môi trường chạy thật và SQLite `:memory:` cho automated test nhanh; chọn Cookie `HttpOnly` + Guest ID `g:<uuid>`).
* **Tài liệu & Kiểm thử (Mục A.3):**
  * Kiểm tra `docs/api/common-schemas.json`, `docs/api/01-identity-profile.json` và đầu ra hợp nhất `GET /api/openapi.json` khớp 100% với code thực tế.
  * Chạy và tổng hợp kết quả từ `tests/soa.test.mjs` và `tests/demo.test.mjs` (bao gồm happy path, input validation `422`, unauthorized `401`, forbidden `403`).
* **Demo & Vấn đáp (Mục C):** Sẵn sàng giải thích và demo trực tiếp các endpoint Auth/Profile/RBAC/Cache/TTL khi giảng viên chỉ định ngẫu nhiên.

### 2.2. Nguyễn Xuân Tường *(Nhóm trưởng)* — Catalog, Search, Cart, Checkout & Tổng hợp nộp bài
* **Hoàn thiện chức năng & API Design (Mục A.1):**
  * Rà soát `backend/src/routes/catalog-cart.routes.mjs`: kiểm tra pagination (`page`, `limit`), filtering/search (`/api/products`, `/api/recommendations`, `/api/search`), và validation tồn kho `stock[size]` khi thêm/cập nhật giỏ hàng (`/api/cart/items`).
  * Bổ sung API **`POST /api/orders`** & **`GET /api/orders`** (tạo đơn hàng lưu bảng `orders` trên Supabase, kiểm tra giỏ rỗng/tồn kho, xóa giỏ) và **Giao diện Tính tiền (Checkout)** + lịch sử đơn hàng trong `Account.jsx`.
  * Đảm bảo luồng Shop (`frontend/src/features/shop/Shop.jsx`) → Chatbot (`Chat.jsx`) → nút *"Thử ngay"* / *"Phối cả set này"* → Fitting Room → Giỏ hàng → **Thanh toán (Checkout)** chạy thông suốt.
* **Tài liệu & Kiểm thử (Mục A.3, A.4):**
  * Cập nhật `docs/api/02-catalog-cart.json` (bao gồm `/api/orders`) kèm đầy đủ ví dụ request/response thực tế.
  * Viết và chạy API test cho Catalog, Cart & Order (bao gồm happy path, lọc/phân trang, lỗi không tìm thấy `404`, lỗi vượt tồn kho/giỏ rỗng `422`).
  * Hoàn thiện **`README.md`** ở thư mục gốc: hướng dẫn cài đặt, cấu hình `.env`, khởi tạo DB, seed 24 sản phẩm, khởi động Backend/Frontend/AI Service và lệnh chạy test (`npm.cmd test`, `npm.cmd run build`).
* **Tổng hợp sản phẩm nộp trước buổi học (Mục B, E):**
  * Soạn **Báo cáo tiến độ Tuần 14 (1–2 trang)**: ghi rõ việc đã làm, việc chưa xong, vấn đề cần hỗ trợ, kế hoạch tuần tới, thành viên chịu trách nhiệm và đính kèm bằng chứng (commit/PR, ảnh chụp API response, test results).
  * Ghép **Slide thuyết trình (7–10 slide)** nhấn mạnh kết quả kỹ thuật từ đóng góp của cả 5 thành viên.
  * Kiểm tra link GitHub repository sạch sẽ, đầy đủ file trước khi nộp.

### 2.3. Hoàng Lâm Tùng — AI Stylist, Thuật toán Layering & Dataset 24 Sản phẩm
* **Hoàn thiện chức năng & API Design Pattern (Mục A.1, A.2):**
  * Rà soát `backend/src/routes/stylist.routes.mjs`, `rules.mjs`, `llm.mjs`: đảm bảo `POST /api/stylist/validate-outfit` xử lý đúng xung đột slot (`top`, `bottom`, `outer`, `dress`) và thứ tự lớp (`bottom` → `top` → `dress` → `outer`).
  * Kiểm tra xử lý edge cases & concurrency: `chatBusy` (`409`), `SESSION_CHANGED` (`409`), rate-limit (`20 req/phút`), fallback mượt `llm.mjs` ↔ `rules.mjs` (Gemini API free + chống hallucination `productId`).
  * Chuẩn hóa quy tắc **tính giá / giảm giá combo theo set đồ** cho luồng Checkout và kiểm tra nhất quán `stock[size]` trong `data/catalog.mjs`.
  * Chuẩn bị phần phân tích **API Design Pattern** đã áp dụng (ví dụ: *Strategy / Fallback Pattern* giữa LLM và Rule-based Engine, hoặc *Pipeline / Validation Pattern* cho `validateAndOrderOutfit`) kèm lý do kỹ thuật rõ ràng.
* **Tài liệu & Kiểm thử (Mục A.3):**
  * Cập nhật `docs/api/03-stylist-chat.json` khớp implementation, kèm ví dụ request/response (cả trường hợp có xung đột slot và trả `notifications`).
  * Chạy 20 kịch bản kiểm thử tư vấn tiếng Việt và viết unit/API test cho `validate-outfit` và `chat` (happy path, `409`, `422`), tổng hợp số lượng test cases & danh sách lỗi đã sửa.

### 2.4. Nguyễn Phúc Thành — Media, Async Try-On Jobs, Phòng Phối Đồ & Kịch bản Demo
* **Hoàn thiện chức năng & API Design Pattern (Mục A.1, A.2):**
  * Rà soát `backend/src/routes/media-jobs.routes.mjs`: upload/stream/delete ảnh theo `owner`, cơ chế **Asynchronous Request-Reply (`202 Accepted` + Polling `GET /api/jobs/:id`)**, lưu lịch sử và gia hạn TTL (`PATCH /api/try-ons/:id`).
  * Đảm bảo giao diện `frontend/src/features/fitting-room/Fitting.jsx` chạy mượt: Camera Silhouette Guide + đếm ngược 3s/5s, tùy chọn **Giữ nền gốc / Tách nền trắng (`keepBackground`)**, thanh kéo Before/After `clip-path`, nhận `?items=...` từ Chatbot, mở lại lịch sử `?look=<jobId>`, nút *"Thêm cả bộ vào giỏ"* và nút **"Mua ngay cả bộ (Đi tới Tính tiền)"**.
  * Chuẩn bị phân tích **API Design Pattern** cho phân hệ của mình (*Async Request-Reply / Polling Pattern* với `202 Accepted` cho tác vụ AI nặng).
* **Tài liệu, Kiểm thử & Môi trường Demo (Mục A.3, A.4, C):**
  * Cập nhật `docs/api/04-media-tryon-jobs.json` kèm ví dụ request/response.
  * Viết và chạy API test cho `/api/media`, `/api/avatars`, `/api/try-ons`, `/api/jobs/:id` (happy path + lỗi `404`, `413` quá dung lượng, `429`).
  * Chuẩn bị **kịch bản demo 1 use case hoàn chỉnh** (Shop/Chat → Camera/Upload → Bước 1 giữ nền gốc hoặc tách nền → Bước 2 Try-On → Before/After → Lưu & Thanh toán Checkout), dữ liệu mẫu khôi phục nhanh và **video/phương án demo dự phòng** nếu mạng hoặc GPU gặp sự cố.

### 2.5. An Đức Minh Trí — AI Vision Microservice, Gateway Proxy & Huấn luyện HR-VITON (Kaggle)
* **Hoàn thiện chức năng & Xử lý lỗi (Mục A.1, A.2):**
  * Rà soát `ai-service/app.py` và `backend/src/routes/ai-vision.routes.mjs`:
    * Bước 1 (`POST /api/ai/validate-and-matting`): kiểm tra kích thước, độ nét, độ sáng, YOLOv8-Pose đúng 1 người + rõ mặt, phân loại 3 framing (`full_body`, `half_body`, `portrait_upper`), tùy chọn giữ nền gốc hoặc BiRefNet/Rembg tách nền `#FFFFFF` (`keep_background`, `768×1024`).
    * Bước 2 (`POST /api/ai/try-on`): tích hợp mô hình **HR-VITON / VITON-HD** huấn luyện trên Kaggle ([HR-VITON train 2](https://www.kaggle.com/code/ancminhtr/hr-viton-train-2/notebook)) với tập **VITON-HD** & **Dress Code** (kèm fallback Pose/Face-Guided và mảng `warnings` khi món đồ không hợp framing), Gateway timeout 25s/35s, cache và gắn `tryOnJobId` vào đơn hàng Checkout.
  * Đảm bảo trả lỗi tiếng Việt rõ ràng (`400`) khi ảnh thiếu mặt, nhiều người, quá tối/mờ.
* **Tài liệu, Kiểm thử & Bằng chứng kỹ thuật (Mục A.3, A.4):**
  * Cập nhật `docs/api/05-ai-vision.json` khớp implementation, có ví dụ request/response (cả thành công và lỗi `400`).
  * Viết/chạy API test cho `/api/ai/validate-and-matting` và `/api/ai/try-on` (happy path, cache hit, ảnh lỗi nhiều người/thiếu mặt).
  * Xuất **Training Loss Curve**, bảng định lượng **SSIM / FID / CLIP Score** trên tập test VITON-HD & Dress Code và ảnh mẫu Before/After để đưa vào slide/báo cáo chứng minh kết quả kỹ thuật.
  * Đảm bảo AI Microservice (`ai-service/app.py`) khởi động ổn định trên máy demo hoặc qua tunnel/local trước giờ bảo vệ.

---

## 3. CHECKLIST CHUNG CẢ NHÓM TRƯỚC BUỔI HỌC (NỘP BÀI & DEMO)

### 3.1. Bộ sản phẩm bắt buộc phải nộp (Mục B & E)
- [ ] **Repository:** Code đã merge đầy đủ 5 phân hệ, `npm.cmd test` và `npm.cmd run build` chạy xanh.
- [ ] **OpenAPI & README:** 6 file JSON trong `docs/api/` khớp code + `GET /api/openapi.json` hợp lệ; `README.md` đủ bước cài đặt, DB, seed, chạy service, chạy test.
- [ ] **Báo cáo kiểm thử (Test Report):** Tổng hợp số lượng unit/integration/API test cases, tỉ lệ pass/fail, coverage (nếu đo được) và danh sách lỗi đã sửa (kèm ảnh chụp/log chạy test).
- [ ] **Báo cáo tiến độ (1–2 trang):** Nêu rõ việc đã làm (kèm bằng chứng commit/PR, API response, test results), việc chưa xong, vấn đề cần hỗ trợ, kế hoạch tuần tới và tên thành viên phụ trách.
- [ ] **Slide thuyết trình (7–10 slide):** Nhấn mạnh kiến trúc SOA, API design pattern, error handling, trade-offs, kết quả kiểm thử và kết quả kỹ thuật/AI.
- [ ] **Database thật (PostgreSQL / Supabase):** Cả nhóm dùng chung `DATABASE_URL` (Supabase Session Pooler hoặc Docker), đã chạy `npm.cmd run db:seed` tạo đủ **7 bảng** (`accounts`, `sessions`, `states`, `media`, `jobs`, `usage`, `orders`).
- [ ] **Môi trường demo & Phương án dự phòng:** Service chạy ổn định, dữ liệu mẫu khôi phục được, có sẵn script/video dự phòng.

### 3.2. Kịch bản Demo & Vấn đáp trên lớp (Mục C)
1. **Demo Use Case hoàn chỉnh:** Shop → Chatbot (*"Phối cả set này"*) → Fitting Room (Upload/Camera) → Bước 1 (Validate & Giữ nền gốc / Tách nền `#FFFFFF`) → Bước 2 (Try-On đa lớp + Before/After) → Lưu kết quả → Thêm giỏ hàng → **Thanh toán (Checkout) lưu bảng `orders`**.
2. **Demo Swagger UI (`/api/docs`) + DB thật song song:** Gọi live các API trên Swagger UI (`Try it out`, giữ cookie qua `withCredentials: true`) kết hợp mở **Supabase Table Editor** (hoặc DBeaver) để chứng minh dữ liệu được ghi/cập nhật thật trong PostgreSQL.
3. **Minh họa API Design Pattern thực tế:** Chỉ trực tiếp trong code/OpenAPI (`202 Accepted` Async Job Polling của Thành + Strategy/Fallback LLM↔Rules của Tùng + Gateway Cache/ErrorResponse của Lợi).
4. **Thực hiện request thành công & request lỗi:** Demo `200/201/202` và các case lỗi điển hình (`400` ảnh nhiều người/thiếu mặt, `401/403` auth/RBAC, `422` validation/vượt tồn kho).
5. **Chạy một phần automated test suite:** Chạy trực tiếp lệnh `npm.cmd test` trên terminal để chứng minh kết quả thật.
6. **Chuẩn bị vấn đáp cá nhân:** Cả 5 thành viên nắm rõ endpoint, schema và code phần mình phụ trách để sẵn sàng khi giảng viên chỉ định ngẫu nhiên 1 endpoint phân tích và thử trực tiếp.

# HƯỚNG DẪN CHẠY CODE, TEST SWAGGER UI & TRÌNH BÀY USE CASE (REPORT TUẦN 14)

> Cập nhật 08/12/2026: dùng [Kịch bản demo E2E đã kiểm tra](Kich_ban_demo_E2E_da_kiem_tra.md) để diễn tập theo code hiện tại và xem giới hạn AI thật. Hướng dẫn bên dưới có một số nội dung cũ về số bảng, mã lỗi và luồng AI; đối chiếu OpenAPI hiện tại trước khi trình bày.

Tài liệu này giúp cả 5 thành viên nhóm **FORME Studio** chạy đúng hệ thống với **PostgreSQL**, kiểm thử toàn bộ luồng nghiệp vụ trên **Swagger UI**, và biết chính xác **mỗi người phải trình bày gì trước thầy** trong buổi đánh giá Tuần 14.

---

## PHẦN 1. CHẠY HỆ THỐNG & AUTOMATED TESTS

### 1.1. Chuẩn bị Database thật (PostgreSQL)
Chọn **1 trong 2 cách**:
* **Cách A — Dùng chung Supabase (Khuyên dùng cho cả nhóm):**
  1. Dán chuỗi `DATABASE_URL` (Session Pooler, port `5432`) vào file `.env` ở thư mục gốc.
  2. Mở trình duyệt vào **Supabase Dashboard → Table Editor** để sẵn sàng cho thầy xem dữ liệu live.
* **Cách B — Dùng Docker local:**
  1. Bật **Docker Desktop**, chạy: `docker compose up -d`
  2. Đảm bảo `.env` có: `DATABASE_URL=postgres://group8:12345678@127.0.0.1:5432/forme_studio`
  3. Mở **DBeaver / pgAdmin 4** kết nối tới `127.0.0.1:5432` (db `forme_studio`, user `group8`, pass `12345678`).

### 1.2. Khởi tạo dữ liệu, chạy Test & bật Server
Chạy lần lượt các lệnh sau tại thư mục gốc dự án:
```powershell
# 1. Tạo 7 bảng PostgreSQL & seed 2 tài khoản mẫu (admin + member)
npm.cmd run db:seed

# 2. Chạy toàn bộ automated test suite (bằng chứng kiểm thử cho Report 14)
npm.cmd test

# 3. Kiểm tra build frontend (nếu cần chứng minh build xanh)
npm.cmd run build

# 4. Khởi động Backend API Gateway + Frontend
npm.cmd run dev
```
* Khi terminal hiện `FORME Studio (postgres): http://127.0.0.1:5173` là thành công.
* Mở **Web App:** `http://127.0.0.1:5173`
* Mở **Swagger UI:** `http://127.0.0.1:5173/api/docs`
* *(Tùy chọn nếu demo AI Microservice riêng)*: chạy `python ai-service/app.py` trên máy có GPU/Python và đặt `AI_SERVICE_URL=http://127.0.0.1:5001` trong `.env`.

---

## PHẦN 2. HƯỚNG DẪN TEST CÁC LUỒNG NGHIỆP VỤ TRÊN SWAGGER UI (`/api/docs`)

> **Lưu ý quan trọng:** Swagger UI của dự án đã cấu hình sẵn `withCredentials: true`, nên sau khi bạn gọi `POST /api/auth/login` hoặc `GET /api/session`, cookie phiên `forme_sid` sẽ **tự động đi kèm** ở mọi request tiếp theo trên cùng tab trình duyệt.

### Luồng 1: Health Check, OpenAPI & Đăng nhập / Hồ sơ (Doãn Duy Lợi)
1. **`GET /api/health`** → Bấm **Try it out → Execute**
   * Kết quả mong đợi: `200 OK` `{ "status": "ok" }`.
2. **`GET /api/openapi.json`** → Giới thiệu endpoint hợp nhất 5 file đặc tả JSON trong `docs/api/`.
3. **`POST /api/auth/login`** *(Happy Path)*:
   ```json
   {
     "email": "member@forme.demo",
     "password": "FormeMember2026!"
   }
   ```
   * Kết quả: `200 OK`, trả về `user`, `profile`, `cart`. Mở **Supabase / DBeaver** kiểm tra bảng `sessions` đã có dòng mới.
4. **`PUT /api/profile`** *(Test Validation Lỗi `422` → Thành công `200`)*:
   * **Case lỗi (`422 INVALID_PROFILE`):**
     ```json
     { "height": 250, "weight": 52, "bust": 84, "waist": 64, "hip": 90, "tone": 2, "style": "minimal", "faceShape": "oval" }
     ```
   * **Case thành công (`200 OK`):** đổi `"height": 165` rồi bấm Execute → kiểm tra bảng `states` trong DB đã tăng `profileVersion`.
5. **`GET /api/admin/overview`** *(Test RBAC `403` → `200`)*:
   * Đang đăng nhập bằng `member@forme.demo` → gọi endpoint này → trả **`403 FORBIDDEN`**.
   * Gọi lại `POST /api/auth/login` với `"email": "studio@forme.demo"`, `"password": "FormeStudio2026!"` → gọi lại `/api/admin/overview` → trả **`200 OK`** kèm số lượng `accounts`, `jobs` thật từ PostgreSQL.

---

### Luồng 2: Catalog, Tìm kiếm & Giỏ hàng (Nguyễn Xuân Tường)
1. **`GET /api/products`** với `page=1`, `limit=6` → `200 OK`, trả về danh sách phân trang + `total`.
2. **`GET /api/products/{id}`**:
   * Nhập `rose-knit` → `200 OK` trả chi tiết sản phẩm.
   * Nhập `khong-ton-tai` → **`404 NOT_FOUND`** đúng chuẩn `ErrorResponse`.
3. **`POST /api/search`**:
   ```json
   { "category": "tops", "maxPrice": 900000 }
   ```
   * Kết quả: `200 OK`, danh sách sản phẩm xếp hạng theo hồ sơ người dùng.
4. **`POST /api/cart/items`** *(Happy Path + Test vượt tồn kho `422`)*:
   * **Case thành công (`200 OK`):**
     ```json
     { "productId": "rose-knit", "size": "M", "quantity": 1 }
     ```
   * **Case lỗi (`422 INVALID_CART`):** gọi `PATCH /api/cart/items` với `"quantity": 999` → trả `422` báo không đủ tồn kho.

---

### Luồng 3: AI Stylist & Thuật toán Xếp tầng Layering (Hoàng Lâm Tùng)
1. **`POST /api/stylist/validate-outfit`** *(Minh họa giải quyết xung đột Slot & Layering)*:
   * **Case 1 — Trùng slot quần & xếp lớp Áo + Blazer (`200 OK`):**
     ```json
     { "productIds": ["navy-blazer", "blue-jeans", "black-trouser", "sage-tee"] }
     ```
     * Kết quả: tự bỏ `blue-jeans` (giữ `black-trouser`), sắp thứ tự `black-trouser` (`layer_level: 1`) → `sage-tee` (`layer_level: 1`) → `navy-blazer` (`layer_level: 2`), kèm mảng `notifications`.
   * **Case 2 — Đầm xung đột với Áo/Quần (`200 OK`):**
     ```json
     { "productIds": ["sage-tee", "black-trouser", "olive-dress"] }
     ```
     * Kết quả: giữ `olive-dress` và thông báo đã thay thế áo và quần.
   * **Case lỗi (`422 INVALID_OUTFIT`):** gửi `{ "productIds": [] }`.
2. **`POST /api/chat`** *(Tư vấn Stylist)*:
   ```json
   { "message": "Phối set đi làm dưới 1,2 triệu", "page": "shop" }
   ```
   * Kết quả: `200 OK`, trả về `messages` kèm thẻ sản phẩm gợi ý (`cards`) không bị hallucination `productId`.

---

### Luồng 4: Media, Async Try-On Jobs (`202 Accepted`) & Lịch sử (An Đức Minh Trí)
1. **`POST /api/try-ons`** *(Minh họa Async Request-Reply Pattern)*:
   ```json
   { "productId": "rose-knit", "profileVersion": 1, "mode": "2d" }
   ```
   *(Lưu ý: `profileVersion` phải khớp với giá trị hiện tại từ `GET /api/session`; nếu lệch sẽ trả `409 STALE_PROFILE` — có thể dùng luôn để demo lỗi `409`!).*
   * Kết quả: trả ngay **`202 Accepted`** kèm `jobId` và `status: "queued"`.
2. **`GET /api/jobs/{id}`**:
   * Dán `jobId` vừa nhận vào → `200 OK`, thấy `status: "completed"`, `imageUrl: "/api/media/..."`. Mở bảng `jobs` và `media` trên PostgreSQL để thấy dữ liệu BLOB/BYTEA thật.
3. **`PATCH /api/try-ons/{id}`** → `200 OK`, đánh dấu `saved: true` và gia hạn `expires` lên 30 ngày trong PostgreSQL.
4. **`GET /api/try-ons`** → `200 OK`, trả danh sách lịch sử thử đồ đã lưu.

---

### Luồng 5: AI Vision 2 Bước & Cache (Nguyễn Phúc Thành)
1. **`POST /api/ai/validate-and-matting`** *(Bước 1)*:
   * Truyền `image` (base64 ảnh người dùng) và `preferredFraming`: `"auto"`.
   * **Case lỗi (`400`):** truyền ảnh không hợp lệ / thiếu mặt / nhiều người → trả thông báo lỗi tiếng Việt rõ ràng.
   * **Case thành công (`200`):** trả về `framing`, `supportedSlots`, và `image` nền trắng `#FFFFFF` (`768×1024`).
2. **`POST /api/ai/try-on`** *(Bước 2 + Cache Hash)*:
   * Gọi lần 1 với `personImage` + `items`: xử lý phối đồ (`cached: false`), ghi vào bảng `jobs` và `media`.
   * Gọi lại lần 2 y hệt: trả kết quả tức thì với **`cached: true`** (`engine` từ cache).

---

## PHẦN 3. KỊCH BẢN TRÌNH BÀY USE CASE & PHÂN CÔNG NÓI TRƯỚC THẦY (REPORT 14)

Tổng thời gian đề xuất: **10–12 phút** (gồm trình bày kỹ thuật + demo live Swagger/Web/DB + chạy `npm.cmd test`).

### 1. Nguyễn Xuân Tường *(Nhóm trưởng — 2 phút)*
* **Trình bày Slide:** Mở đầu bài toán **FORME Studio**, mục tiêu MVP Tuần 14, kiến trúc tổng quan 5 service SOA.
* **Demo Web & Swagger:**
  * Mở Shop (`http://127.0.0.1:5173`), demo lọc/tìm kiếm sản phẩm và nút *"Thử ngay"*.
  * Mở Swagger (`/api/docs`) chạy nhanh `GET /api/products`, `POST /api/cart/items` (`200`) và case vượt tồn kho (`422`).
* **Điểm nhấn với thầy:** Quy chuẩn `README.md`, báo cáo tiến độ & bằng chứng kiểm thử của cả nhóm.

### 2. Doãn Duy Lợi *(Kiến trúc Gateway, DB & Bảo mật — 2.5 phút)*
* **Trình bày Slide & Code:**
  * Giải thích tổ chức module độc lập: 5 router trong `backend/src/routes/` + tầng dữ liệu `backend/src/platform/store.mjs`.
  * Giải thích **Trade-offs**: dùng Adapter hỗ trợ **PostgreSQL (Supabase/Docker)** cho môi trường chạy thật và SQLite `:memory:` cho test nhanh.
  * Giải thích chuẩn hóa `ErrorResponse { code, message, requestId }` và cơ chế Privacy `store.sweep()` xóa dữ liệu khách sau 24h.
* **Demo Swagger + PostgreSQL song song:**
  * Chạy `POST /api/auth/login` → `PUT /api/profile` (`422` → `200`) → `GET /api/admin/overview` (`403` → `200`).
  * Mở **Supabase Table Editor / DBeaver** chỉ trực tiếp 6 bảng (`accounts`, `sessions`, `states`, `media`, `jobs`, `usage`).

### 3. Hoàng Lâm Tùng *(AI Stylist & Layering — 2 phút)*
* **Trình bày Slide & Code:**
  * Phân tích **API Design Pattern (Strategy / Fallback Pattern)** giữa `llm.mjs` và `rules.mjs` (chống hallucination `productId`).
  * Chỉ code thuật toán `validateAndOrderOutfit` trong `stylist.routes.mjs`: quy tắc `top/bottom/outer/dress` và thứ tự `layer_level`.
* **Demo Swagger & Web:**
  * Chạy `POST /api/stylist/validate-outfit` với set có xung đột (`navy-blazer`, `blue-jeans`, `black-trouser`, `sage-tee`) để thầy thấy `orderedItems` + `notifications`.
  * Demo trên Web: hỏi Chatbot *"Phối set đi làm dưới 1,2 triệu"* → bấm *"Phối cả set này"* nhảy sang Phòng thử đồ.

### 4. Nguyễn Phúc Thành *(Fitting Room & Async Jobs — 2.5 phút)*
* **Trình bày Slide & Code:**
  * Phân tích **API Design Pattern (Async Request-Reply / Polling Pattern)** với `202 Accepted` trong `media-jobs.routes.mjs` & `jobs.mjs`.
* **Demo Use Case hoàn chỉnh trên Web + Swagger:**
  * Trên Web (`/fitting-room`): bật Camera Silhouette Guide / Upload ảnh → chạy Bước 1 → Bước 2 → kéo thanh trượt **Before/After** (`clip-path`) → bấm **Lưu kết quả** → **Thêm cả bộ vào giỏ**.
  * Trên Swagger: chạy `POST /api/try-ons` (`202`) → `GET /api/jobs/{id}` (`completed`) → `PATCH /api/try-ons/{id}` (lưu 30 ngày).

### 5. An Đức Minh Trí *(AI Vision HR-VITON & Kết quả kỹ thuật — 2 phút)*
* **Trình bày Slide & Code:**
  * Giải thích pipeline 2 bước (`ai-service/app.py` + `ai-vision.routes.mjs`): Bước 1 (YOLOv8-Pose + BiRefNet nền `#FFFFFF`), Bước 2 (**HR-VITON / VITON-HD + Dress Code** huấn luyện trên Kaggle `hr-viton-train-2` + fallback + `warnings` theo `framing`).
  * Trình bày kết quả học thuật/kỹ thuật: Training Loss Curve, SSIM / FID / CLIP Score trên tập test VITON-HD & Dress Code.
* **Demo Swagger & Terminal Test:**
  * Chạy `POST /api/ai/try-on` 2 lần để chứng minh `cached: false` → `cached: true` và case ảnh lỗi `400`.
  * Chạy `npm.cmd test` trên terminal cho thầy xem toàn bộ automated test suite **pass xanh** ngay tại chỗ.

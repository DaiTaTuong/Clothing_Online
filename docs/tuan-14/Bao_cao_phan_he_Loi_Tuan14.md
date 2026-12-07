# BÁO CÁO PHÂN HỆ & BẰNG CHỨNG TUẦN 14 — DOÃN DUY LỢI

**Thành viên:** Doãn Duy Lợi  
**Phân hệ phụ trách:** API Gateway, Identity, Session, Profile, Database **Supabase (PostgreSQL)** & Privacy Engine  
**Phạm vi:** Nhiệm vụ Tuần 1 (`30/11/2026 – 06/12/2026`) & Report Tuần 14 (`Technical Evaluation – Giai đoạn 1`)

---

## 1. CÁC ĐẦU VIỆC ĐÃ HOÀN THÀNH (KÈM BẰNG CHỨNG)

### 1.1. Kiến trúc Gateway, Module & Data Access (`backend/src/server.mjs`, `backend/src/routes/identity.routes.mjs`)
* Tổ chức 5 router SOA độc lập trong `backend/src/routes/` (`identity`, `catalog-cart`, `stylist`, `media-jobs`, `ai-vision`), giao tiếp qua context `ctx` thống nhất từ `server.mjs`, không phụ thuộc chéo giữa các router.
* Hoàn thiện toàn bộ 9 endpoints thuộc phân hệ Identity & System:
  * `GET /api/health` (`200`)
  * `GET /api/openapi.json` (`200` — hợp nhất 5 file JSON spec và tự động resolve `$ref` tới `common-schemas.json`)
  * `GET /api/docs` (`200` — Swagger UI v5 bật sẵn `withCredentials: true`)
  * `GET /api/session` (`200`)
  * `POST /api/auth/register` (`201`, `409 EMAIL_EXISTS`, `422`) + gộp dữ liệu phiên khách (`mergeSession`)
  * `POST /api/auth/login` (`200`, `401 INVALID_LOGIN`, `422`) + `mergeSession`
  * `POST /api/auth/logout` (`200`)
  * `GET /api/profile`, `PUT /api/profile` (`200`, `422 INVALID_PROFILE`)
  * `GET /api/admin/overview` (`200`, `403 FORBIDDEN`)

### 1.2. Database Supabase (PostgreSQL) & Bảng `orders` cho Checkout (`backend/src/platform/store.mjs`)
* Chuyển đổi hoàn toàn từ SQLite sang **PostgreSQL trên Supabase** (`pg.Pool` + SSL tự động, chuyển placeholder `?` → `$1..$n`, quản lý transaction qua `AsyncLocalStorage`).
* Khởi tạo đủ **7 bảng** trên Supabase: `accounts`, `sessions`, `states`, `media` (`BYTEA`), `jobs`, `usage` và **`orders`** (lưu `items`, `shipping_info`, `payment_method`, `subtotal`, `discount`, `total`, `status`, `try_on_job_id`, `created`).
* Bổ sung `store.createOrder()` & `store.listOrders()` chạy trong transaction (`txn`) để tạo đơn hàng và xóa giỏ hàng nguyên tử, bàn giao cho **Nguyễn Xuân Tường** làm giao diện & API Checkout.
* Duy trì `store.sweep()` chạy định kỳ 60 giây trong transaction để tự động thu hồi `sessions`, `states` khách (`g:*`), `media` và `jobs` hết hạn TTL 24h.

### 1.3. Chuẩn hóa Error Response, Bảo mật & Edge Cases
* Chuẩn hóa mọi phản hồi lỗi về cấu trúc `ErrorResponse { code, message, requestId }` (`common-schemas.json` + `server.mjs`).
* Bảo mật: Cookie `HttpOnly; SameSite=Lax`, kiểm tra `Origin` chống CSRF (`403 ORIGIN`), rate-limit endpoint xác thực (`429 RATE_LIMIT`), phân quyền RBAC admin (`403 FORBIDDEN`), `scrypt` + `timingSafeEqual` cho mật khẩu.

### 1.4. Tài liệu OpenAPI 3.0 & Trade-offs
* Hoàn thiện `docs/api/common-schemas.json` và `docs/api/01-identity-profile.json`, xuất bản hợp nhất `docs/api/openapi.json` (`25 paths`) qua `npm.cmd run openapi:export`.
* **Trade-offs đã chọn:**
  * *Chuyển sang Supabase (PostgreSQL Cloud + Session Pooler)*: Thay thế SQLite cục bộ để cả 5 thành viên dùng chung 1 DB thật, xem trực tiếp dữ liệu trên Supabase Table Editor khi báo cáo, đồng thời giữ `:memory:` riêng cho automated test chạy độc lập dưới 2 giây không làm bẩn dữ liệu Supabase.
  * *Cookie `HttpOnly` + Guest Session `g:<uuid>`*: Cho phép người dùng trải nghiệm giỏ hàng, chatbot, thử đồ ngay mà không cần đăng nhập, sau đó tự động gộp vào tài khoản `u:<userId>` khi đăng ký/đăng nhập.

---

## 2. KẾT QUẢ KIỂM THỬ (TEST EVIDENCE)

* **Lệnh chạy:** `npm.cmd run openapi:export; npm.cmd test`
* **Kết quả:**
  * `openapi:export`: Exported OpenAPI (**25 paths**) → `docs/api/openapi.json`.
  * `npm.cmd test`: **7/7 tests PASS** (0 fail, 0 skipped), trong đó subtest `Service 01 (Loi)` xác minh:
    * `GET /api/health` + security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`)
    * `GET /api/openapi.json` (25 paths, resolved `$ref`) & `GET /api/docs` (Swagger UI)
    * RBAC `403 FORBIDDEN` cho guest/member và `200` cho admin
    * Auth `401`, Register `201` + `mergeSession`, Logout `200`, Login `200`
    * Profile `422 INVALID_PROFILE` và `200` tăng `profileVersion`
    * Đủ 7 bảng DB (`accounts`, `sessions`, `states`, `media`, `jobs`, `usage`, `orders`), `store.createOrder()` xóa giỏ trong transaction, và `store.sweep()` xóa dữ liệu hết hạn TTL.

---

## 3. PHẦN TRÌNH BÀY CỦA LỢI TRƯỚC THẦY (TUẦN 14)

1. **Slide 3 & Slide 4:** Giải thích kiến trúc 5 router SOA độc lập, `store.mjs` hỗ trợ PostgreSQL (Supabase/Docker), chuẩn `ErrorResponse`, Privacy TTL 24h và Trade-offs.
2. **Demo Swagger UI (`/api/docs`) + PostgreSQL song song:**
   * Gọi `GET /api/health` → `POST /api/auth/login` (`member@forme.demo`) → `PUT /api/profile` (case lỗi `height: 250` → `422`, sửa `165` → `200`) → `GET /api/admin/overview` (`403` → đăng nhập `studio@forme.demo` → `200`).
   * Mở **Supabase Table Editor / DBeaver** chỉ trực tiếp các bảng `accounts`, `sessions`, `states`, `orders` cập nhật dữ liệu thật.

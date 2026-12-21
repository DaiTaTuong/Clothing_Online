# BÁO CÁO RÀ SOÁT BẢO MẬT HỆ THỐNG (SECURITY REVIEW — TUẦN 15)

**Dự án:** FORME° Studio — Hệ thống Thương mại Điện tử Thời trang tích hợp AI Stylist & Virtual Try-On  
**Người phụ trách (Lead Security Review):** Doãn Duy Lợi *(Phân hệ 01: API Gateway, Identity, Session, Profile & Privacy Engine)*  
**Phiên bản đánh giá:** `v1.0.0` (nhánh `Loi_SOA` đồng bộ `main`)  
**Bộ kiểm thử bảo mật tự động:** `tests/security.test.mjs` — **9/9 PASS (0 fail)**

---

## 1. TỔNG QUAN 4 TRỤ CỘT BẢO MẬT

### 1.1. Authentication & Session Management
- **Chế độ Production / Cloud IdP (Amazon Cognito — `backend/src/platform/cognito.mjs`):**
  - Tích hợp **Amazon Cognito User Pool** (`ap-southeast-1_Oj58td0vB`, region Singapore) cho đầy đủ luồng sản phẩm thật: đăng ký gửi mã OTP 6 số xác thực email (`SignUp` / `ConfirmSignUp` / `ResendConfirmationCode`), đăng nhập (`USER_PASSWORD_AUTH` kèm `SECRET_HASH` HMAC-SHA256 phía server), quên/đặt lại mật khẩu qua OTP email (`ForgotPassword` / `ConfirmForgotPassword`), đổi mật khẩu (`ChangePassword`) và thu hồi phiên toàn cục khi đăng xuất (`GlobalSignOut`).
  - Xác minh chữ ký **ID Token JWT** bằng thư viện chính chủ **`aws-jwt-verify`** đối chiếu JWKS (`iss`, `aud`/`client_id`, `token_use`, `exp`) thay vì tự giải mã thủ công.
  - **Không lưu refresh/access token vào `localStorage`** trên trình duyệt (chống đánh cắp token qua XSS): Backend lưu `access_token` trong bảng riêng **`cognito_sessions`** (khóa chính là SHA-256 hash của cookie `forme_sid`) để phục vụ gọi AWS Cognito **`ChangePasswordCommand`** khi user đổi mật khẩu và **`GlobalSignOutCommand`** khi đăng xuất, sau đó tự động xóa hoặc để `store.sweep()` thu hồi khi hết hạn.
- **Chế độ Local Fallback (`backend/src/platform/store.mjs`):**
  - Mật khẩu hash bằng **`scrypt`** với `salt` ngẫu nhiên 16 byte riêng từng tài khoản (`randomBytes(16)`), độ dài khóa 64 byte.
  - So sánh mật khẩu bằng **`timingSafeEqual`** (có kiểm tra độ dài buffer trước khi so sánh) để chống tấn công timing attack.
- **Session Cookie & Rotation (`backend/src/server.mjs`):**
  - Token phiên sinh từ 32 byte ngẫu nhiên (`256-bit` entropy), **chỉ lưu bản hash SHA-256** (`digest(token)`) trong bảng `sessions` — nếu DB bị rò rỉ cũng không lộ token phiên thô.
  - Cookie `forme_sid` gắn cờ **`HttpOnly; SameSite=Lax; Path=/; Max-Age=604800`** (bật thêm `; Secure` khi `COOKIE_SECURE=1` trên HTTPS).
  - Tự động **xoay vòng (rotate) token phiên mới** và xóa token cũ khi đăng nhập, đăng ký, đăng xuất; cookie giả mạo hoặc hết hạn bị từ chối và cấp lại phiên khách mới (`g:<uuid>`).

### 1.2. Authorization (RBAC & Ownership / Anti-IDOR)
- **Role-Based Access Control (RBAC):**
  - Các route quản trị (`GET /api/admin/overview`, `PATCH /api/admin/inventory`, `POST/PATCH/DELETE /api/admin/products`, `GET /api/admin/orders`, `GET /api/metrics`) kiểm tra chặt `s.user?.role === 'admin'`, từ chối Guest lẫn Member thường với **`403 FORBIDDEN`**. Riêng `GET /api/metrics` hỗ trợ thêm header `X-Metrics-Token` (so sánh bằng `timingSafeEqual`) dành cho Prometheus scrape không cần cookie phiên.
  - Khi dùng Cognito, phân quyền admin ánh xạ từ claim `cognito:groups` (`admin`).
- **Owner Isolation (Chống IDOR toàn hệ thống):**
  - Mọi tài nguyên nhạy cảm đều gắn cột `owner` (`g:<uuid>` hoặc `u:<userId>`) và truy vấn SQL luôn ràng buộc điều kiện `WHERE id=? AND owner=?`:
    - **Orders (`GET /api/orders/:id`, `/api/v1/orders/:id`, `/api/v2/orders/:id`):** Trả `404` nếu truy cập đơn hàng của người dùng khác.
    - **Media (`GET /api/media/:id`, `DELETE /api/media/:id`):** Trả `404` khi đọc chéo; `DELETE` chỉ xóa đúng bản ghi thuộc `s.owner`, không thể xóa ảnh của người dùng khác.
    - **Async Jobs & Try-Ons (`GET /api/jobs/:id`, `PATCH /api/try-ons/:id`):** Cách ly hoàn toàn theo `owner`.
    - **Conversations & Profile (`GET /api/conversations/:id`, `GET/PUT /api/profile`):** Không đọc chéo lịch sử hội thoại hay hồ sơ số đo.
  - Trả về `404 NOT_FOUND` thay vì `403` cho tài nguyên theo ID để tránh rò rỉ thông tin tồn tại (resource enumeration).

### 1.3. Input Validation, SQLi Protection & Sensitive Data Privacy
- **Chống SQL Injection 100%:** Toàn bộ truy vấn PostgreSQL/SQLite trong `store.mjs` dùng **parameterized queries** (`$1, $2...` / `?`), không nối chuỗi input trực tiếp vào SQL.
- **Kiểm soát đầu vào & kích thước payload:**
  - Bắt buộc `Content-Type: application/json` cho API JSON (`415 CONTENT_TYPE`).
  - Giới hạn kích thước body (`32 KB` cho JSON thường, `7 MB` cho upload ảnh — vượt ngưỡng trả `413 BODY_LIMIT`).
  - Xác thực chặt email, độ dài mật khẩu (`8–128`), định dạng mã OTP 6 chữ số, khoảng số đo cơ thể (`145–190 cm`, `40–100 kg`...), loại ảnh thực tế bằng `sharp` metadata (chống giả mạo đuôi/header file).
- **Bảo mật dữ liệu nhạy cảm & Privacy TTL 24h:**
  - File `.env` (chứa `DATABASE_URL`, `GEMINI_API_KEY`, `COGNITO_CLIENT_SECRET`) được chặn tuyệt đối trong `.gitignore`, chỉ commit `.env.example`.
  - Chuẩn hóa mọi lỗi theo schema `ErrorResponse { code, message, requestId }`, **không bao giờ lộ stacktrace, tên bảng hay chi tiết nội bộ DB** ra client.
  - **Privacy Engine (`store.sweep()`):** Chạy nền định kỳ mỗi **60 giây** trong transaction để tự động xóa:
    - Session hết hạn (`sessions` & `cognito_sessions`).
    - State khách không còn session (`owner LIKE 'g:%'`).
    - Ảnh người dùng quá hạn **TTL 24 giờ** (`media`) và job hết hạn (`jobs`).

### 1.4. CSRF, Rate Limiting, Security Headers & Logging
- **Chống CSRF:** Kiểm tra `Origin` header cho mọi request thay đổi trạng thái (`POST`, `PUT`, `PATCH`, `DELETE`); request khác nguồn bị chặn với **`403 ORIGIN`**.
- **Rate Limiting:** Áp dụng bộ đếm theo IP/owner và trả **`429 RATE_LIMIT`**:
  - `/api/auth/login`, `/api/auth/register`, `/api/auth/confirm-email`, `/api/auth/reset-password`, `/api/auth/change-password`: `30 req / 15 phút`.
  - `/api/auth/resend-code`, `/api/auth/forgot-password`: `15 req / 15 phút` (chống spam email OTP).
  - `/api/chat`: `20 req / phút`; `/api/media`: `12 req / phút`.
- **HTTP Security & Tracing Headers (tại `backend/src/server.mjs`):**
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: same-origin`
  - `Content-Security-Policy` (chặn `frame-ancestors 'none'`, giới hạn nguồn `default-src 'self'`, có chính sách riêng cho `/api/docs` Swagger UI)
  - `X-Request-Id: <uuid>` gắn trên **mọi** response (`2xx` và lỗi) phục vụ truy vết sự cố
  - `Cache-Control: no-store` cho mọi JSON API / `/api/metrics` và `private, no-store` cho ảnh người dùng (`/api/media/:id`).
- **Logging & Traceability:** Gán `requestId` (UUID) cho mọi request; hỗ trợ structured JSON access logging (`LOG_REQUESTS=1`) chỉ ghi metadata (`ts`, `level`, `requestId`, `method`, `route`, `status`, `durationMs`, `apiVersion`, `errorCode`) và được kiểm chứng tự động trong `tests/monitoring.test.mjs` không bao giờ ghi mật khẩu, cookie `forme_sid`, email hay secret.

---

## 2. BẰNG CHỨNG KIỂM THỬ BẢO MẬT TỰ ĐỘNG (`tests/security.test.mjs`)

Lệnh thực thi:
```bash
node --test --experimental-test-coverage tests/security.test.mjs
```

| # | Kịch bản kiểm thử bảo mật | Kết quả mong đợi | Trạng thái |
| :-: | :--- | :--- | :-: |
| 1 | Security headers, Cookie `HttpOnly`/`SameSite`, `scrypt` password & SHA-256 session hash, chống giả mạo cookie | Header chuẩn, DB không lưu plaintext token/password, cookie giả bị reset | **PASS** |
| 2 | Authentication, đổi mật khẩu (`change-password`) & thu hồi phiên khi logout | Guest `401`, sai mật khẩu cũ `401`, trùng mật khẩu cũ `422`, logout xóa session trong DB | **PASS** |
| 3 | Phân quyền RBAC trên `/api/admin/overview` & `/api/admin/inventory` | Guest & Member thường bị chặn `403 FORBIDDEN`, Admin được phép `200` | **PASS** |
| 4 | Chống truy cập chéo (**IDOR**) trên Orders (v1/v2), Media (GET/DELETE), Jobs, Try-ons, Conversations & Profile | User B & Guest C nhận `404` trên mọi tài nguyên của User A; ảnh/đơn của User A còn nguyên vẹn | **PASS** |
| 5 | Chống CSRF bằng kiểm tra `Origin` | Request từ `https://evil-attacker.example` bị chặn `403 ORIGIN`; cùng origin thành công `200` | **PASS** |
| 6 | Input validation, `Content-Type`, giới hạn kích thước payload & chống SQL Injection | `415`, `400`, `413`, `422`; payload `' OR '1'='1` và `DROP TABLE` bị vô hiệu hóa hoàn toàn | **PASS** |
| 7 | Privacy Engine dọn dữ liệu hết hạn TTL 24h (`store.sweep()`) | Xóa sạch session, `cognito_sessions`, state khách, media và jobs hết hạn | **PASS** |
| 8 | Rate limiting chống brute-force trên `/api/auth/login` | Vượt 30 lần/15 phút trả về `429 RATE_LIMIT` kèm `requestId` | **PASS** |

- **Tổng kết:** `9/9 PASS (0 fail)` trong `~2.15s` (log gốc lưu tại `docs/tuan-15/evidence/tests/security-test-log.txt`).
- **Độ phủ (Coverage) khi chạy toàn bộ test suite (`npm test` + `--experimental-test-coverage`):** Toàn bộ 8 file test Node.js đạt **53/53 PASS (0 fail)**, tổng độ phủ **83.62% line / 81.48% branch / 84.77% function** (chi tiết trong `docs/tuan-15/Test_Report.md`).

---

## 3. BẢNG MA TRẬN RỦI RO BẢO MẬT (RISK MATRIX) & KHUYẾN NGHỊ

| ID | Hạng mục rủi ro còn tồn tại | Mức độ | Khả năng xảy ra | Biện pháp hiện tại | Khuyến nghị khắc phục cho Production |
| :-: | :--- | :-: | :-: | :--- | :--- |
| **R1** | **HTTPS/TLS Termination & HSTS** (hiện chạy local HTTP) | Cao | Trung bình | Có cờ `COOKIE_SECURE=1` sẵn sàng khi chạy sau HTTPS | Đặt Reverse Proxy (Nginx / Cloudflare / AWS ALB) bật TLS 1.3, HSTS (`Strict-Transport-Security`) và `COOKIE_SECURE=1` *(chuyển giao **An Đức Minh Trí** — `v1.1+`)*. |
| **R2** | **Rate-limit lưu trong bộ nhớ tiến trình (`Map`)** | Trung bình | Trung bình | Dọn định kỳ mỗi 60s, hoạt động tốt ở mô hình 1 instance | Khi scale nhiều instance backend, chuyển bộ đếm rate-limit sang **Redis** (sliding window) *(chuyển giao **An Đức Minh Trí** — `v1.1+`)*. |
| **R3** | **Tài khoản quản trị demo mặc định (`DEMO_ADMIN`)** | Cao *(nếu quên tắt)* | Thấp | Bị vô hiệu hóa hoàn toàn khi đặt `DEMO_ADMIN=0` trong `.env` | Bắt buộc đặt `DEMO_ADMIN=0` trên production và phân quyền admin hoàn toàn qua **Cognito Group `admin`**. |
| **R4** | **Siết chặt CSP (bỏ `'unsafe-inline'`) & MFA Admin** | Trung bình | Trung bình | Đã bật `Content-Security-Policy` cơ bản (`default-src 'self'`, `frame-ancestors 'none'`), `HttpOnly`, `X-Frame-Options: DENY`, `nosniff` và Cognito | Siết CSP theo nonce/hash cho production build (bỏ `'unsafe-inline'`); bật **MFA (TOTP)** trên Cognito User Pool cho tài khoản admin *(phụ trách: **Doãn Duy Lợi** — `v1.1+`)*. |
| **R5** | **Xoay vòng bí mật (Secret Rotation)** | Trung bình | Thấp | Bí mật tách hoàn toàn trong `.env` (`.gitignore`), không hardcode | Định kỳ rotate `COGNITO_CLIENT_SECRET`, `GEMINI_API_KEY`, mật khẩu PostgreSQL và chuyển sang AWS Secrets Manager. |
| **R6** | **Public API Consumer Auth (B2B / Mobile)** | Thấp | Trung bình | Đang dùng Cookie Session cho Web SPA | Bổ sung xác thực Bearer JWT trực tiếp (verify Access Token qua `aws-jwt-verify`) hoặc API Key theo gói cho đối tác tích hợp ngoài trình duyệt. |

---

## 4. KỊCH BẢN DEMO LIVE BẢO MẬT (FINAL DEFENSE — 2 PHÚT)

1. **Chạy trực tiếp Security Test Suite (~30 giây):**
   ```bash
   node --test tests/security.test.mjs
   ```
   Chỉ rõ 8 nhóm kiểm thử xanh (`9/9 PASS`): Cookie `HttpOnly` + Hash SHA-256, RBAC `403`, **IDOR `404`**, CSRF `403`, SQLi, TTL 24h `sweep()`, và Rate Limit `429`.
2. **Minh họa trực tiếp Đăng nhập sản phẩm thật với Amazon Cognito (~1 phút):**
   - Mở `http://127.0.0.1:5173` (tự động điều hướng vào `/account` nếu chưa đăng nhập).
   - Giới thiệu luồng đăng ký nhận mã OTP 6 số qua email thật, quên/đặt lại mật khẩu và đổi mật khẩu.
3. **Trình bày Risk Matrix & hướng nâng cấp Production (~30 giây):**
   - Nhấn mạnh việc nhóm chủ động nhận diện rủi ro (HTTPS/HSTS, Redis rate-limit, tắt `DEMO_ADMIN=0`, bật MFA trên Cognito) thay vì khẳng định hệ thống "tuyệt đối an toàn".

# HƯỚNG DẪN CHẠY DEMO TRỰC TIẾP — DOÃN DUY LỢI (TUẦN 15 / FINAL DEFENSE)

**Phân hệ phụ trách:** Gateway, Identity (Amazon Cognito + Local Auth), Session, Profile, Privacy Engine & **Lead Security Review / Ops**  
**Thời lượng trình bày dự kiến:** 4–5 phút chạy live + trả lời vấn đáp

---

## 0. CHUẨN BỊ TRƯỚC KHI LÊN BẢO VỆ (1 PHÚT)

Mở sẵn **2 cửa sổ Terminal** tại thư mục gốc `Clothing_Online`:
- **Terminal 1 (Chạy server):**
  ```powershell
  npm run dev
  ```
  Chờ hiện dòng `FORME Studio (...): http://127.0.0.1:5173`.
- **Terminal 2 (Chạy lệnh test & kiểm chứng live):** giữ trống để gõ các lệnh ở Mục 1–3 bên dưới.
- **Trình duyệt:** Mở sẵn **Tab ẩn danh (`Ctrl + Shift + N`)** (để không dính cookie đăng nhập cũ) và mở sẵn 2 tab:
  1. `http://127.0.0.1:5173` *(tự động chuyển về trang đăng nhập `/account`)*
  2. `http://127.0.0.1:5173/api/docs` *(Swagger UI — 42 paths / 48 operations)*
- **Hộp thư Email thật** (Gmail/Outlook) mở sẵn trên máy hoặc điện thoại để lấy mã OTP 6 số từ Amazon Cognito khi demo.

---

## 1. CHẠY LIVE AUTOMATED SECURITY TESTS & COVERAGE (~1.5 PHÚT)

### Bước 1.1 — Chạy riêng bộ Security Review Suite (`tests/security.test.mjs`)
Gõ tại **Terminal 2**:
```powershell
node --test tests/security.test.mjs
```
**Kết quả mong đợi:** `9/9 PASS (0 fail)` trong ~1.5 giây.

**Ý chính nói với thầy khi màn hình chạy xanh:**
> *"Đây là bộ Security Test tự động gồm 8 nhóm kiểm thử: Security headers & Cookie HttpOnly/SameSite + lưu session dạng hash SHA-256; xác thực & đổi mật khẩu + thu hồi phiên khi logout; RBAC chặn Guest/Member vào `/api/admin/*` (403); chống truy cập chéo dữ liệu IDOR trên Orders v1/v2, Media, Jobs, Try-ons, Conversations và Profile (404); chống CSRF bằng kiểm tra Origin (403); kiểm tra Content-Type/Payload limit/SQL Injection; dọn dữ liệu quá TTL 24h bằng `store.sweep()`; và Rate-limiting chống brute-force (429)."*

### Bước 1.2 — Chạy kèm đo độ phủ (Coverage) hoặc toàn bộ 5 test suite
```powershell
node --test --experimental-test-coverage tests/security.test.mjs
```
Hoặc chạy toàn bộ dự án để chứng minh không làm hỏng phân hệ nào khác:
```powershell
npm test
```
**Kết quả mong đợi:** `53/53 PASS (0 fail)` *(toàn bộ 8 file test Node.js: Security 9, Media 8, Resilience 7, Engines 4, AI Vision 12, SOA 7, Checkout 4, Demo 2)*.

---

## 2. DEMO LIVE ĐĂNG NHẬP SẢN PHẨM THẬT VỚI AMAZON COGNITO (~1.5 PHÚT)

Mở **Tab ẩn danh** → truy cập `http://127.0.0.1:5173`:

1. **Tự động điều hướng vào trang Đăng nhập (`/account`):**
   - Chỉ cho thầy thấy khi chưa đăng nhập, truy cập `/` tự động chuyển sang `/account` (không vào thẳng shop); người dùng vẫn có nút *"Tiếp tục với tư cách khách"* nếu muốn xem trước.
2. **Đăng ký tài khoản thật & Xác thực Email OTP:**
   - Bấm tab **Đăng ký** → nhập Họ tên, Email thật, Mật khẩu (≥ 8 ký tự, gồm chữ hoa, chữ thường, số, ký tự đặc biệt, VD: `FormeDemo2026!`).
   - Hệ thống gọi `POST /api/auth/register` → **Amazon Cognito (`ap-southeast-1_Oj58td0vB`)** gửi mã OTP 6 số về email → giao diện tự chuyển sang màn **Xác thực email**.
   - Nhập mã OTP 6 số từ hộp thư → bấm **Xác thực email** (`POST /api/auth/confirm-email`).
3. **Đăng nhập & Đổi mật khẩu:**
   - Đăng nhập bằng tài khoản vừa xác thực → tự chuyển vào trang bán hàng `/`.
   - Bấm biểu tượng **👤 (Tài khoản)** góc phải trên → bấm **Đổi mật khẩu** (`POST /api/auth/change-password`) → đổi thành công ngay trên Cognito.
4. **Quên mật khẩu & Đăng xuất:**
   - Bấm **Đăng xuất** (`POST /api/auth/logout` — gọi `GlobalSignOut` trên Cognito và xóa session DB).
   - *(Nếu thầy hỏi thêm)* Bấm **Quên mật khẩu?** để minh họa luồng gửi mã OTP đặt lại mật khẩu (`POST /api/auth/forgot-password` → `POST /api/auth/reset-password`).

> **Ghi chú dự phòng (nếu mạng phòng bảo vệ chặn AWS / email về chậm):**
> Dùng ngay nút **"Vào bằng tài khoản quản trị demo"** (`studio@forme.demo` / `FormeStudio2026!`) vẫn hoạt động bình thường song song với Cognito.

---

## 3. DEMO LIVE KIỂM CHỨNG BẢO MẬT & GIÁM SÁT QUA API (~1 PHÚT)

Chạy nhanh các lệnh sau tại **Terminal 2** (khi server đang chạy ở cổng `5173`) để minh họa trực tiếp cho thầy thấy phản hồi thực tế:

### 3.1. Kiểm tra Health Check & Security Headers (`200 OK`)
```powershell
curl.exe -i http://127.0.0.1:5173/api/health
```
Chỉ rõ 3 header bảo mật trong response: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`.

### 3.2. Minh họa chặn truy cập trái phép vào Admin (`403 FORBIDDEN`)
```powershell
curl.exe -i http://127.0.0.1:5173/api/admin/overview
```
Kết quả trả `403` kèm chuẩn `ErrorResponse { code: "FORBIDDEN", message, requestId }` — không lộ stacktrace.

### 3.3. Minh họa chặn CSRF khác Origin (`403 ORIGIN`)
```powershell
curl.exe -i -X POST http://127.0.0.1:5173/api/cart/items -H "Origin: https://evil.example" -H "Content-Type: application/json" -d "{\"productId\":\"rose-knit\",\"size\":\"M\"}"
```
Kết quả trả `403` với `code: "ORIGIN"`.

### 3.4. Kiểm tra OpenAPI 3.0.3 hợp nhất (42 paths / 48 operations)
Mở tab trình duyệt `http://127.0.0.1:5173/api/docs` → mở mục **Identity & Session** để cho thầy thấy đầy đủ 5 API Cognito mới (`/confirm-email`, `/resend-code`, `/forgot-password`, `/reset-password`, `/change-password`) và `/api/profile/skip`.

---

## 4. MỞ CÁC FILE BẰNG CHỨNG KHI THẦY HỎI BÁO CÁO (~30 GIÂY)

Mở sẵn các file sau trong IDE để đối chiếu khi vấn đáp:
1. `docs/tuan-15/Security_Review.md` — 4 trụ cột bảo mật, bảng kết quả `9/9 PASS` và **Risk Matrix (R1–R6)**.
2. `docs/tuan-15/evidence/tests/security-test-log.txt` — log chạy thật kèm bảng coverage.
3. `docs/tuan-15/Lifecycle_Plan.md` (Mục 4) — Quy trình Release, Health Check, Logging `requestId`, `store.sweep()` TTL 24h và Incident Response.
4. `backend/src/platform/cognito.mjs` & `backend/src/platform/store.mjs` — mã nguồn verify JWT bằng `aws-jwt-verify`, `scrypt` + `timingSafeEqual` và parameterized SQL.

---

## 5. CÂU HỎI VẤN ĐÁP THẦY HAY HỎI & GỢI Ý TRẢ LỜI NHANH

1. **Tại sao đã dùng Cognito mà vẫn giữ Cookie `HttpOnly` trên backend?**
   - Vì lưu Refresh/Access Token trong `localStorage` dễ bị đánh cắp nếu có XSS. Backend đóng vai trò BFF (Backend-for-Frontend): verify ID Token từ Cognito bằng `aws-jwt-verify` (JWKS), lưu `access_token` trong bảng riêng `cognito_sessions` ở server và chỉ cấp cho trình duyệt cookie `forme_sid` có `HttpOnly + SameSite=Lax`, đồng thời giữ nguyên luồng gộp giỏ hàng/hồ sơ từ Guest → User.
2. **Nếu lộ Database bảng `sessions` hoặc `accounts`, attacker có chiếm được tài khoản không?**
   - **Không.** Bảng `sessions` chỉ lưu **hash SHA-256** của cookie `forme_sid` (không lưu token gốc). Mật khẩu local lưu bằng **`scrypt` kèm salt 16 byte ngẫu nhiên riêng từng user** và so sánh bằng `timingSafeEqual`. Với tài khoản Cognito, mật khẩu không hề lưu trong DB của ứng dụng.
3. **Làm sao đảm bảo User B không xem/xóa được đơn hàng hay ảnh thử đồ của User A (IDOR)?**
   - Mọi bảng `orders`, `media`, `jobs`, `states` đều gắn cột `owner` (`g:<uuid>` hoặc `u:<userId>`). Mọi câu lệnh SQL đọc/sửa/xóa đều ràng buộc `WHERE id=? AND owner=?` và trả `404` nếu không khớp (chống lộ sự tồn tại ID). Đã chứng minh bằng Test #4 trong `tests/security.test.mjs`.
4. **Ảnh khuôn mặt/toàn thân của khách được bảo vệ quyền riêng tư thế nào?**
   - Mọi ảnh của khách có TTL 24 giờ (`expires = now() + 86400000`) và trả với header `Cache-Control: private, no-store`. Tiến trình nền `store.sweep()` chạy mỗi 60 giây trong transaction để tự động xóa session, media, jobs hết hạn.
5. **Hệ thống còn hạn chế bảo mật nào nếu đưa lên Production thật?**
   - Nhóm đã liệt kê minh bạch 6 rủi ro trong **Risk Matrix** (`Security_Review.md`): cần đặt Reverse Proxy (Nginx/Cloudflare/ALB) bật HTTPS + HSTS + `COOKIE_SECURE=1`; chuyển rate-limit từ `Map` trong RAM sang **Redis** khi scale nhiều node; tắt `DEMO_ADMIN=0`; bật **MFA (TOTP)** trên Cognito cho admin; bổ sung header `CSP` và xoay vòng secret định kỳ.
6. **Bảng `cognito_sessions` trong tổng 10 bảng Database dùng để làm gì?**
   - **`cognito_sessions (token, access_token, expires)`** lưu **Cognito Access Token phía server** (gắn với khóa chính là **SHA-256 hash** của cookie `forme_sid`) theo mô hình BFF — tuyệt đối không đưa Access/Refresh Token xuống trình duyệt/`localStorage`. Token này bắt buộc phải có khi user đăng nhập qua Cognito gọi **`POST /api/auth/change-password`** (`ChangePasswordCommand`) hoặc **`POST /api/auth/logout`** (`GlobalSignOutCommand`), và được `store.sweep()` dọn tự động mỗi 60 giây khi hết hạn. *(Nếu chỉ đăng nhập bằng tài khoản demo local hoặc khách vãng lai thì bảng này chưa có dòng mới).*
   - **Đồng bộ 10 bảng PostgreSQL/Supabase:** Schema DB hiện hành trên Supabase khớp **100% 10 bảng** định nghĩa trong `backend/src/platform/store.mjs` (`accounts`, `sessions`, `cognito_sessions`, `states`, `media`, `jobs`, `usage`, `orders`, `inventory`, `products`), sau khi dọn bỏ bảng thừa `product_listings` cũ từ PR #41 (metadata/ảnh sản phẩm đã lưu thống nhất qua `products.meta` và Supabase Storage).

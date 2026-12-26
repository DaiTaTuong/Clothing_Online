# HƯỚNG DẪN CHẠY DEMO & KẾT QUẢ KIỂM THỬ BẢO MẬT (SECURITY)

**Dự án:** FORME° Studio — Hệ thống Thương mại Điện tử Thời trang tích hợp AI Stylist & Virtual Try-On  
**Phiên bản mã nguồn:** `main` (`2dd9319`)  
**Môi trường Production đã kiểm chứng:** `https://shopping-online-eight.vercel.app`  
**Ngày chạy kiểm chứng:** `22/12/2026`

---

## 1. Tổng quan 4 trụ cột bảo mật của hệ thống

1. **Xác thực & Quản lý phiên (Auth & Session)**
   - Production dùng **Amazon Cognito User Pool** (xác thực email OTP 6 số, xác minh JWT bằng `aws-jwt-verify` đối chiếu JWKS, đăng xuất toàn cục `GlobalSignOut`).
   - Local fallback băm mật khẩu bằng **`scrypt` + salt ngẫu nhiên 16 byte** và so sánh bằng **`timingSafeEqual`**.
   - Cookie phiên `forme_sid` gắn **`HttpOnly; SameSite=Lax`** (thêm **`Secure`** trên HTTPS Vercel), **không lưu token vào `localStorage`**; DB chỉ lưu **SHA-256 hash** của token phiên và tự xoay vòng khi đăng nhập/đăng xuất.
2. **Phân quyền (RBAC & Anti-IDOR)**
   - API quản trị (`/api/admin/*`, `/api/metrics`) kiểm tra chặt vai trò; Guest/Member bị chặn **`403 FORBIDDEN`**. Riêng `/api/metrics` hỗ trợ `X-Metrics-Token` hoặc `Authorization: Bearer` (so sánh bằng `timingSafeEqual`).
   - Cách ly tài nguyên theo `owner` (**IDOR**) trên Orders (v1/v2), Media (GET/DELETE), Jobs, Try-ons, Conversations, Profile → trả **`404 NOT_FOUND`** để chống lộ sự tồn tại của ID.
3. **Kiểm tra đầu vào, SQLi & Quyền riêng tư**
   - 100% **parameterized queries** chống SQL Injection.
   - Bắt buộc `Content-Type: application/json` (`415`), giới hạn body (`32 KB` JSON / `7 MB` ảnh → `413`), kiểm tra ảnh thật bằng `sharp`.
   - Mọi lỗi trả theo schema chuẩn `ErrorResponse { code, message, requestId }`, **không lộ stacktrace**.
   - **Privacy TTL 24h (`store.sweep()`):** Tự động dọn session, ảnh và job hết hạn mỗi 60 giây.
4. **CSRF, Rate Limit, Security Headers & Logging**
   - Kiểm tra header `Origin` trên `POST/PUT/PATCH/DELETE` → khác nguồn trả **`403 ORIGIN`**.
   - Rate limit chống brute-force (`/api/auth/*`: 30 req/15p, `/api/chat`: 20 req/p, `/api/media`: 12 req/p) → **`429 RATE_LIMIT`**.
   - Security Headers: `HSTS`, `CSP`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Cache-Control: no-store`, `X-Request-Id` (UUIDv4, tự sanitize nếu client gửi giá trị lạ).
   - Access log có cấu trúc, không ghi mật khẩu, cookie, email hay secret.

---

## 2. Cách chạy Demo Live (2–3 phút trước giảng viên)

> **Lưu ý an toàn:** Không chạy flood/DoS/fuzz mạnh hay dùng dữ liệu phá hủy lên URL Vercel production. Chỉ chạy probe kiểm chứng an toàn, đọc/validate không thay đổi dữ liệu thật.

### Bước 1 — Chạy bộ test bảo mật tự động (Local, ~3 giây)
```powershell
node --test tests/security.test.mjs
```
Mở rộng thêm (tùy chọn, ~5 giây):
```powershell
node --test --experimental-test-coverage tests/security.test.mjs tests/cognito-rbac.test.mjs tests/rbac-roles.test.mjs tests/monitoring.test.mjs
npm run test:chaos
npm run test:contract
npm run test:blackbox
```

### Bước 2 — Demo kiểm chứng trực tiếp trên hệ thống đã deploy (Vercel, ~13 giây)
Chạy nhanh 1 request để thầy thấy ngay security headers & chặn `/api/metrics`:
```powershell
curl.exe -s -i https://shopping-online-eight.vercel.app/api/metrics
```
Hoặc chạy full probe an toàn (**28 check** trên production):
```powershell
node "C:\Users\GF63\.gemini\antigravity\brain\f30635c0-bb12-48bb-82ed-9c2f65aa8916\scratch\live-sec-probe.mjs"
```

### Bước 3 — Các lệnh quét DevSecOps & Hợp đồng API (nếu thầy muốn xem lại)
```powershell
gitleaks detect --config .gitleaks.toml --verbose --redact
trivy fs --severity HIGH,CRITICAL --ignore-unfixed .
npm audit --omit=dev --audit-level=high
npm run lint:openapi
```

---

## 3. Kết quả kiểm thử thực tế đã chạy (22/12/2026)

### 3.1. Tổng hợp Local / CI & DevSecOps

| Hạng mục | Lệnh | Kết quả | Ghi chú |
| :--- | :--- | :---: | :--- |
| **Security + RBAC + Monitoring** | `node --test --experimental-test-coverage tests/security.test.mjs tests/cognito-rbac.test.mjs tests/rbac-roles.test.mjs tests/monitoring.test.mjs` | **22/22 PASS** | Coverage chung `66.62%` line (`server.mjs` `84.82%`, `metrics.mjs` `96.08%`, `store.mjs` `81.18%`, `media-jobs.routes.mjs` `87.27%`) |
| **Chaos Fail-Closed** | `npm run test:chaos` | **3/3 PASS** | Dừng thật DB & AI → trả `503` an toàn, không lộ stacktrace |
| **Contract & Fuzz** | `npm run test:contract` | **1/1 PASS** | 120+ fuzzed requests, **0 lỗi `5xx`**, đúng schema `ErrorResponse` |
| **Black-Box EP/BVA** | `npm run test:blackbox` | **41/41 PASS** | Phủ toàn bộ UC-01 → UC-35 |
| **OpenAPI Lint (Spectral)** | `npm run lint:openapi` | **PASS (0 lỗi)** | 1 warning nhỏ: `components.schemas.PaginationMeta` không dùng |
| **Gitleaks (Secret Scan)** | `gitleaks detect --config .gitleaks.toml --verbose --redact` | **0 leak báo ra** | Quét 125 commits (~7.54 MB) — **bỏ sót** token hardcode trong `monitoring/prometheus.yml` |
| **npm audit (production)** | `npm audit --omit=dev --audit-level=high` | **1 HIGH** | `sharp <=0.35.5-rc.1` (cần nâng lên `0.35.6`) |
| **Trivy FS (CVE)** | `trivy fs --severity HIGH,CRITICAL --ignore-unfixed .` | **4 HIGH, 0 CRITICAL** | 3 ở `package-lock.json` (`sharp 0.34.5`), 1 ở `requirements.txt` (`torch 2.6.0`) |

### 3.2. Kết quả Probe trực tiếp trên Production (`https://shopping-online-eight.vercel.app`)

**Tổng kết: `28/28 PASS, 0 FAIL`** *(an toàn, không phá hủy, không flood/DoS)*

| Nhóm kiểm chứng | Số check | Chi tiết kết quả thực tế |
| :--- | :---: | :--- |
| **Security Headers & `X-Request-Id`** | **9/9 PASS** | `GET /api/health` → `200`; `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`; `CSP` có `frame-ancestors 'none'`; `X-Content-Type-Options: nosniff`; `X-Frame-Options: DENY`; `Referrer-Policy: same-origin`; `Cache-Control: no-store`; tự sinh `X-Request-Id` UUIDv4 và **tự thay thế** khi client gửi giá trị không phải UUID |
| **Session & Cookie Security** | **3/3 PASS** | Cookie `forme_sid` đủ cờ `HttpOnly; SameSite=Lax; Secure`; guest có `user=null`; cookie giả mạo (`0000...`) bị **reset về guest** và cấp cookie mới |
| **Auth / RBAC / Metrics Token** | **8/8 PASS** | Guest gọi `GET /api/admin/overview`, `GET /api/admin/orders`, `PATCH /api/admin/inventory`, `POST /api/admin/accounts`, `GET /api/metrics` đều trả **`403 FORBIDDEN`**; `POST /api/auth/change-password` trả **`401 UNAUTHORIZED`**. Sai `X-Metrics-Token` và sai `Authorization: Bearer` trên `/api/metrics` đều trả **`403 FORBIDDEN`** |
| **CSRF (`Origin` Check)** | **1/1 PASS** | `POST /api/cart/items` từ `https://evil-attacker.example` bị chặn **`403 ORIGIN`** |
| **Input Validation & Body Limit** | **4/4 PASS** | Sai `Content-Type` → **`415 CONTENT_TYPE`**; JSON hỏng → **`400 INVALID_JSON`**; body > 32KB → **`413 BODY_LIMIT`**; số đo ngoài biên → **`422 INVALID_PROFILE`** |
| **Exposure & Anti-Stacktrace** | **3/3 PASS** | `GET /.env` không lộ secret (trả SPA fallback `index.html`, `leaked=false`); `GET /api/.env` trả **`404`**; `GET /api/orders/<uuid-fake>` trả **`404 NOT_FOUND`** JSON sạch |

*(Ghi nhận nhỏ: `HEAD /api/health` trên live Vercel trả `404`, trong khi `GET /api/health` trả `200 OK`.)*

---

## 4. Phát hiện thật & Hạn chế cần nâng cấp ở bản `v1.1` (Risk Matrix)

| Mức độ | Hạng mục | Thực trạng / Bằng chứng | Hướng xử lý (`v1.1`) |
| :---: | :--- | :--- | :--- |
| **HIGH** | **Hardcoded Monitoring Token** | `monitoring/prometheus.yml` chứa `credentials: "forme-metrics-prod-2026"` cho live Vercel; Gitleaks mặc định bỏ sót | Rotate `METRICS_TOKEN` trên Vercel, chuyển sang `credentials_file` trong Prometheus, bổ sung custom rule vào `.gitleaks.toml` |
| **HIGH** | **Lỗ hổng `sharp 0.34.5`** | 3 advisories (`GHSA-f88m-g3jw-g9cj`, `GHSA-rgj7-g3m4-5g8c`, `GHSA-wq5f-xc86-pv6w`) từ `Trivy` & `npm audit` | Nâng cấp `sharp` lên `>=0.35.6` (breaking change, test lại `test:media` & `test:blackbox`) |
| **HIGH** | **Lỗ hổng `torch 2.6.0`** | `CVE-2026-24747` (Arbitrary code execution qua checkpoint độc hại) trong `requirements.txt` | Nâng cấp `torch` lên `>=2.10.0` và chỉ nạp checkpoint tin cậy (`weights_only=True`) |
| **MEDIUM** | **Rate-limit in-memory trên Serverless** | Bộ đếm lưu trong `Map` (RAM tiến trình), không đồng bộ giữa các instance trên Vercel serverless | Chuyển sang **Redis / Upstash / Vercel WAF** khi mở rộng production |
| **MEDIUM** | **CSP, MFA & `DEMO_ADMIN`** | CSP còn `'unsafe-inline'`; tài khoản admin cần MFA | Bỏ `'unsafe-inline'` bằng nonce/hash, bật **MFA (TOTP)** trên Cognito, đảm bảo `DEMO_ADMIN=0` trên production |
| **LOW** | **`HEAD /api/health` trả `404`** | `GET /api/health` bình thường (`200 OK`), `HEAD` trả `404` | Bổ sung xử lý `HEAD` cho `/api/health` để tương thích uptime monitor |

---

## 5. Gợi ý trả lời phản biện nhanh

- **Vì sao chống IDOR trả `404` thay vì `403`?** → Để chống **resource enumeration** (không lộ ID có tồn tại trong hệ thống hay không).
- **Vì sao dùng Cookie `HttpOnly` thay vì `localStorage`?** → Chống đánh cắp token qua **XSS** (JS không đọc được cookie `HttpOnly`); nguy cơ CSRF được chặn bằng `SameSite=Lax` + kiểm tra `Origin`.
- **Khi DB hoặc AI sập thì có lộ thông tin nội bộ không?** → Không. `tests/chaos.test.mjs` chứng minh hệ thống **fail-closed `503`** với `ErrorResponse` chuẩn, không lộ stacktrace hay tên bảng.
- **Nhóm đã chứng minh bảo mật trên bản deploy thật như thế nào?** → Kết hợp 3 lớp: (1) test tự động local/CI (`22/22`, `3/3`, `41/41`, `120+` fuzz), (2) quét DevSecOps (`Gitleaks`, `Trivy`, `npm audit`), và (3) probe an toàn trực tiếp trên Vercel production (**`28/28 PASS`**).

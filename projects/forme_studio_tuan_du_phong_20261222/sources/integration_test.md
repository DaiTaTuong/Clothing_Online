# integration_test

![integration_test_p1_0.png](integration_test_files/integration_test_p1_0.png)

**SERVICE-ORIENTED ARCHITECTURE (SOA) • CROSS-SERVICE VERIFICATION**

# INTEGRATION & CONTRACT TEST REPORT — FORME° STUDIO

Kiểm thử Tích hợp Liên dịch vụ, OpenAPI Contract/Fuzz, Postman Newman, Chaos Resilience & Production Live **Hệ thống:**5 SOA Routers + FastAPI AI Vision + Supabase **Ngày lập báo cáo:**22/12/2026 PG **OpenAPI Contract:**3.0.3 (48 paths • Spectral 0 errors) **Production Live:**https://shopping-online- eight.vercel.app

## 145 / 145 51 / 51 16 ms 0 Errors

Contract & Fuzz (0 lỗi 5xx) Newman Assertions PASS Chaos AI Recovery MTTR Spectral OpenAPI Lint

### 1. Kiến trúc Tích hợp Liên dịch vụ (SOA Integration Topology)

Hệ thống được tích hợp theo mô hình API Gateway tập trung định tuyến tới 5 phân hệ dịch vụ độc lập, kết nối tới 3 hệ thống ngoài:

**Gateway ↔ Amazon Cognito (ap-southeast-1):**Xác thực OTP 6 số, kiểm tra chữ ký JWT bằngaws-jwt- verify, ánh xạ nhóm quyềncognito:groups( tech_admin,store_staff,store_owner,member).

**Gateway ↔ Supabase PostgreSQL (Transaction Pooler):**10 bảng lõi ( accounts, sessions, cognito_sessions, states, media, jobs, usage, orders, inventory, products), trừ/hoàn kho nguyên tử trong transaction.

**Gateway ↔ AI Vision Microservice (FastAPI GPU qua Cloudflare Tunnel):**Luồng bất đồng bộ 2 bước ( POST /api/ai/validate-and-matting/jobsvàPOST /api/ai/try-on/jobstrả202 Accepted+ pollingGET /api/jobs/:id), xác thực bằng headerX-AI-Token, bảo vệ bằng cacheSHA-256.

### 2. Kiểm thử Hợp đồng & Fuzzing (Contract & Fuzz Testing)

Thực thi tự động bằngnpm run test:contract( tests/contract-fuzz.test.mjs) đối chiếu trực tiếp toàn bộ**48** **paths**trongdocs/api/openapi.jsonvới payload hợp lệ, thiếu trường, sai kiểu dữ liệu và biên cực trị:

|Tiêu chí kiểm tra|Giá trị đo|Đánh giá|
|---|---|---|
|Tổng số endpoint trong OpenAPI 3.0.3|48 paths|Spectral CLI: 0 errors, 1 warning nhỏ (unused<br>schema)|
|Tổng số request fuzz & contract gửi đi|145<br>requests|Bao phủ toàn bộ GET/POST/PUT/PATCH/DELETE|
|Lỗi 5xx không mong đợi (Crash / Unhandled Exception)|0|PASS Không có bất kỳ crash nào|
|Vi phạm cấu trúc ErrorResponse { code, message,<br>requestId }|0|PASS 100% lỗi tuân thủ contract|

FORME° Studio (SOA) — integration_test

Trang 1 / 2

<!-- Page 2 -->

**Phân bố mã HTTP thu được trên 145 request:** 200 OK (33) • 201 Created (3) • 400 Bad Request (20) • 401

|||•||•||•|||•||
|---|---|---|---|---|---|---|---|---|---|---|
||Unauthorized (6)||403 Forbidden (18)||404 Not Found (25)|||409 Conflict (4)||415 Unsupported Media|
||•|||•||||||.|
|Type (2)|||422 Unprocessable Entity (22)|3. Kiểm thử Tích hợp API End-to-End bằng Postman / Newman|||503 Service Unavailable (12 — kịch bản AI tắt)||||

Thực thi tự động quanpm run test:newman( scripts/run-newman.mjs) sử dụng docs/postman/FORME_Studio_API.postman_collection.json:

|Chỉ số Newman CLI|Thực thi|Thất bại|Kết quả|
|---|---|---|---|
|Iterations|1|0|PASS|
|API Requests (Luồng A1→A2→A3, v1→v2, Stylist, Try-On, Checkout)|25|0|PASS|
|Assertions (Schema, Status Code, Headers, Business Rules)|51|0|PASS|

### 4. Kiểm thử Khả năng Chịu lỗi & Phục hồi (Chaos & Resilience Testing)

Thực thi tự động quanpm run test:chaos( tests/chaos.test.mjs) vàtests/ai-gateway-resilience.test.mjs:

|Kịch bản Chaos|Hành vi mô phỏng|Kết quả quan sát thực tế|Trạng<br>thái|
|---|---|---|---|
|Chaos 1: AI Service<br>Shutdown & Fault<br>Isolation|Ngắt đột ngột tiến trình<br>AI Vision Microservice<br>giữa chừng|Try-On trả 503 VTON_UNAVAILABLE (fail-closed, không ảnh<br>giả); GET /api/products & GET /api/cart vẫn trả 200<br>OK ; khi AI bật lại, hệ thống tự phục hồi với MTTR = 16 ms.|PASS|
|Chaos 2: Database<br>Outage (Liveness vs<br>Readiness)|Mô phỏng mất kết nối<br>Database|Liveness GET /api/health giữ 200 OK ; Readiness GET<br>/api/health/ready lập tức chuyển 503 ( db.status:<br>"down" ); API stateful trả lỗi chuẩn INTERNAL .|PASS|
|Resilience 3:<br>Model Version<br>Mismatch Guard|AI đổi engine/model<br>giữa lúc job đang chạy|Gateway phát hiện sai lệch và đánh dấu job failed<br>( VTON_VERSION_MISMATCH ), không trả nhầm ảnh cache cũ.|PASS|

### 5. Kiểm chứng Tích hợp Thực tế trên Production (22/12/2026)

**Kết quả kiểm tra live trên**https://shopping-online-eight.vercel.app **:** GET /api/health/ready→**HTTP 200**:db.status = "ok" (postgres) ,cognitoEnabled = true .

GET /api/ai/status→**HTTP 200**:engine = "catvton" ,ready = true ,accelerator = "NVIDIA GeForce RTX 3050 6GB Laptop GPU (cuda)"kết nối qua Cloudflare Tunnel ( asyncJobs: true ).

GET /api/metrics(kèm Bearer token từ Prometheus Docker) →**HTTP 200**, targetforme-studio-verceltrạng thái**UP (1/1)**.

FORME° Studio (SOA) — integration_test

Trang 2 / 2

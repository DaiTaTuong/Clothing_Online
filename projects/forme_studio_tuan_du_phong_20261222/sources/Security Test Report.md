# Security Test Report

![Security_Test_Report_p1_0.png](Security Test Report_files/Security_Test_Report_p1_0.png)

**SERVICE-ORIENTED ARCHITECTURE (SOA) • SECURITY & DEVSECOPS**

# SECURITY TEST REPORT — FORME° STUDIO

Báo cáo Kiểm thử Bảo mật, Rà soát 4 Trụ cột, Phân quyền 3 tầng RBAC, DevSecOps CI/CD & Ma trận Rủi ro **Hệ thống:**FORME° Studio (Amazon Cognito + API Gateway **Ngày lập báo cáo:**22/12/2026 + PostgreSQL) **Bộ test bảo mật:**security.test.mjs • cognito-rbac • rbac- **DevSecOps CI:**Spectral • Gitleaks • Trivy • npm audit roles • monitoring • contract-fuzz (GitHub Actions)

## 9 / 9 3 Tầng 0 Leaks 0 IDOR

Kịch bản Bảo mật PASS Admin RBAC (A3 / A4 / A5) Gitleaks Secret Scan Cách ly dữ liệu theo chủ sở hữu (404)

### 1. Kiểm soát 4 Trụ cột Bảo mật

**Authentication & Session:**Tích hợp Amazon Cognito User Pool ( ap-southeast-1 ) với mã OTP 6 chữ số, SECRET_HASHHMAC-SHA256 và xác minh chữ ký JWT bằngaws-jwt-verify ; không lưu token vàolocalStorage .

Chế độ Local Fallback băm mật khẩu bằngscrypt(salt 16 byte) và so sánh quatimingSafeEqual . Cookie forme_sidsinh với độ ngẫu nhiên 256-bit, chỉ lưu bản băm**SHA-256**trong DB, gắn cờHttpOnly;SameSite=Lax (bật thêmSecurekhiCOOKIE_SECURE=1 ) và tự động cấp mới (rotate) khi đăng nhập hoặc đăng xuất.

**Authorization (RBAC 3 tầng & Chống IDOR):** tech_admin(A3): Toàn quyền kỹ thuật, tạo tài khoản nội bộ (UC-35POST/api/admin/accounts ), xem cấu hình provider và/api/metrics .

store_owner(A4): Chỉ xem báo cáo doanh thu, tổng quan và danh sách đơn hàng (**Read-Only**— bị chặn403 khi sửa sản phẩm, tồn kho hoặc đơn hàng).

store_staff(A5): Quản lý sản phẩm, tồn kho, xử lý & hủy đơn hàng; bị chặn403khi truy cập UC-35 quản lý tài khoản.

**Chống truy cập chéo (Anti-IDOR):**Mọi truy vấn Orders ( v1 / v2 ), Media, Jobs, Try-Ons, Conversations đều ràng buộcWHERE id=?AND owner=?và trả404 NOT_FOUND(tránh lộ sự tồn tại của tài nguyên / enumeration).

**Input Validation, Chống SQLi & Privacy TTL 24 giờ:**100% truy vấn dùng Parameterized SQL; xác thực định dạng ảnh thực tế bằngsharp ; giới hạn kích thước payload32 KB(JSON) và7 MB(Media);store.sweep()chạy nền mỗi 60 giây xóa sạch phiên hết hạn ( sessions ,cognito_sessions ), dữ liệu phiên khách không còn liên kết (orphaned guest state), ảnh người dùng quá hạn 24 giờ và job hết hạn.

**CSRF, Rate Limiting, Security Headers, Service-to-Service Auth & Safe Logging:**Kiểm tra headerOrigincho mọi request ghi (chặn403 ORIGIN ). Áp dụng Rate Limit trả429 RATE_LIMIT :30 req/15p(Auth),15 req/15p(OTP), 20 req/p(Chat),12 req/p(Media),35 req/p(Try-On Jobs),25 req/p(AI Vision). Giao tiếp nội bộ Gateway ↔ AI Service xác thực bằngX-AI-Tokenso sánh quahmac.compare_digest . Gắn đủX-Content-Type-Options:

nosniff ,X-Frame-Options:DENY ,Referrer-Policy:same-origin ,Content-Security-Policy ,Cache- Control:no-storevàX-Request-Id ; log JSON có cấu trúc không bao giờ ghi mật khẩu, cookie hay khóa bí mật.

Trang 1 / 3

FORME° Studio (SOA) — Security Test Report

<!-- Page 2 -->

### 2. Kết quả Thực thi Kiểm thử Bảo mật Tự động

Tổng hợp từ các bộ kiểm thử tự động:tests/security.test.mjs(8 kịch bản cốt lõi),tests/cognito-rbac.test.mjs(5 test ánh xạcognito:groups ),tests/rbac-roles.test.mjs(RBAC 3 tầng A3/A4/A5 & UC-35) và tests/monitoring.test.mjs(bảo vệ/api/metrics& Safe Structured Logging) — toàn bộ**100% PASS**.

**#** **Kịch bản kiểm thử bảo mật** **Kỳ vọng an toàn & Kết quả ghi nhận** **Kết quả** **1** Security Headers, CookieHttpOnly/SameSite , Không lưu mật khẩu hay token dạng plaintext;

cookie giả mạo bị từ chối và cấp lại phiên khách **PASS** băm mật khẩuscrypt& phiênSHA-256 mới **2** Xác thực Auth, đổi mật khẩu ( change-password , Guest trả401 , mật khẩu cũ sai trả401 , trùng gồm kiểm thử biên BVA 129 ký tự) & thu hồi phiên mật khẩu cũ hoặc quá biên trả422 ; logout xóa **PASS** logout phiên khỏi DB **3** Phân quyền RBAC 3 tầng (A3tech_adminvs A4 Chặn403 FORBIDDENđúng ma trận phân quyền store_ownerread-only vs A5store_staffvs và nhómcognito:groups **PASS** Member/Guest) **4** Chống truy cập chéo (**IDOR**) trên Orders (v1/v2), User B / Guest C nhận404 NOT_FOUND ; toàn bộ **PASS** Media, Jobs, Try-ons, Conversations & Profile dữ liệu của User A nguyên vẹn **5** Chống tấn công CSRF qua kiểm tra headerOrigin Request thay đổi dữ liệu từ nguồn lạ bị chặn403 **PASS** ORIGIN **6** Kiểm tra đầu vào,Content-Type , giới hạn Payload Trả415/400/413/422đúng chuẩn; vô hiệu hóa **PASS** & chống SQL Injection payload'OR'1'='1vàDROP TABLE **7** Privacy Engine dọn dữ liệu hết hạn TTL 24 giờ Xóa sạchsessions ,cognito_sessions , dữ ( store.sweep() ) liệu phiên khách không còn liên kết,mediavà **PASS** jobshết hạn **8** Rate Limiting chống tấn công dò mật khẩu (Brute- Vượt ngưỡng 30 req/15 phút trả429 **PASS** force) trên/api/auth/login RATE_LIMITkèm mã truy vếtrequestId **9** Bảo vệ/api/metrics(RBAC Admin,X-Metrics- Từ chối403khi thiếu quyền Admin hoặc token **PASS** Token/Bearer ) & Safe Structured Logging hợp lệ; log truy cập không rò rỉ mật khẩu hay cookie

Trang 2 / 3

FORME° Studio (SOA) — Security Test Report

<!-- Page 3 -->

|3. Kiểm soát DevSecOps trong CI/CD ( .github/workflows/ci.yml )||||||||||
|---|---|---|---|---|---|---|---|---|---|
|Công cụ DevSecOps|||Mục tiêu quét||||Cấu hình & Kết quả|||
|Gitleaks|||Quét khóa bí mật, API key và token rò rỉ<br>trong toàn bộ lịch sử Git commit & mã<br>nguồn||||.gitleaks.toml ( fetch-depth: 0 ) — 0<br>secret rò rỉ trong mã nguồn|||
|Trivy|||Quét lỗ hổng bảo mật CVE & lỗi cấu hình<br>trên dependencies và filesystem||||aquasecurity/trivy-action@master (mức<br>HIGH,CRITICAL , ignore-unfixed: true )|||
|npm audit|||Kiểm tra lỗ hổng bảo mật trong các gói<br>phụ thuộc production của Node.js||||npm audit --omit=dev --audit-|npm audit --omit=dev --audit-||
|||||production của Node.js||||level=high||
|Spectral OpenAPI Lint|||Đảm bảo chuẩn hợp đồng API & schema<br>bảo mật theo OpenAPI 3.0.3||||.spectral.yaml — 0 errors trên toàn bộ 48<br>paths (21 schemas)|||
|Contract Fuzz Suite|||Gửi 145 request sai định dạng/giá trị biên<br>trên toàn bộ 48 endpoints||||0 unexpected 5xx, 0 lỗi vi phạm hợp đồng,<br>không lộ stacktrace hay chi tiết SQL|||
|4. Ma trận Rủi ro Bảo mật (Risk Matrix) & Khuyến nghị Production||||||||||
|ID|Rủi ro còn tồn tại||||Mức độ|Biện pháp hiện tại & Khuyến nghị nâng cấp||||
|R1|HTTPS/TLS & HSTS trên môi trường<br>tự triển khai (self-host)||||Cao|Vercel đã tự động bật HTTPS; khi tự triển khai cần đặt Reverse<br>Proxy (Nginx / Cloudflare / AWS ALB) bật TLS 1.3, HSTS và đặt<br>COOKIE_SECURE=1 .||||
|R2|Bộ đếm Rate-limit lưu trong bộ nhớ<br>tiến trình ( Map ) theo từng instance||||Trung bình|Đang dọn định kỳ mỗi 60 giây, ổn định ở mô hình 1 instance;<br>cần chuyển sang Redis (sliding window) để đồng bộ giới hạn<br>tần suất giữa nhiều Vercel Serverless instances.||||
|R3|CSP vẫn cho phép 'unsafe-<br>inline' & chưa bật MFA cho tài<br>khoản Admin|inline'|||Trung bình|Siết chặt Content-Security-Policy bằng nonce/hash khi<br>build production; bật xác thực đa yếu tố MFA (TOTP) trên<br>AWS Cognito cho nhóm tech_admin .||||
|R4|Định kỳ thay đổi khóa bí mật (Secret<br>Rotation)||||Trung bình|Các khóa bí mật hiện tách riêng trong biến môi trường (chặn<br>bởi .gitignore ). Khuyến nghị định kỳ thay mới<br>VERCEL_TOKEN , COGNITO_CLIENT_SECRET ,<br>AI_SERVICE_TOKEN , METRICS_TOKEN , GEMINI_API_KEY<br>và mật khẩu DATABASE_URL , kết hợp quản lý tập trung qua<br>AWS Secrets Manager.||||
|R5|Xác thực Public API cho đối tác B2B /<br>ứng dụng Mobile||||Thấp|Hiện sử dụng Cookie Session cho Web SPA; cần bổ sung xác<br>thực Bearer JWT trực tiếp (xác minh Access Token qua aws-<br>jwt-verify ) hoặc API Key theo gói cho các ứng dụng tích<br>hợp ngoài trình duyệt.|||aws-|

Trang 3 / 3

FORME° Studio (SOA) — Security Test Report

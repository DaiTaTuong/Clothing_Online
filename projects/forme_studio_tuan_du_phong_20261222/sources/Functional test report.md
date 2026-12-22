# Functional test report

![Functional_test_report_p1_0.png](Functional test report_files/Functional_test_report_p1_0.png)

**SERVICE-ORIENTED ARCHITECTURE (SOA) • QUALITY ASSURANCE**

# FUNCTIONAL TEST REPORT — FORME° STUDIO

Báo cáo Kiểm thử Chức năng Toàn hệ thống (Black-Box EP & BVA, Unit Test Frontend/Backend & AI Python) **Hệ thống:**FORME° Studio (Clothing_Online) **Ngày lập báo cáo:**22/12/2026 **Phạm vi:**35 Use Cases (UC-01 → UC-35) & 5 Tác nhân **Môi trường:**Node.js 26 • Vitest + v8 • Python unittest • (A1–A5) SQLite/PG

## 41 / 41 27 / 27 64 / 64 4 Bugs

Black-Box EP & BVA PASS Frontend Vitest PASS AI Python Unit Tests PASS Phát hiện & Đã khắc phục 100%

### 1. Phương pháp luận & Chiến lược Kiểm thử

**Phân hoạch tương đương theo đầu ra (Output-based Equivalence Partitioning — EP):**Chia lớp kiểm thử dựa trên toàn bộ mã trạng thái HTTP ( 200/201/202/400/401/403/404/409/413/415/422/429/503), mã lỗi ErrorResponse.codevà trạng thái nghiệp vụ theo tài liệu đặc tả 35 Use Cases.

**Phân tích giá trị biên (Boundary Value Analysis — BVA):**Kiểm tra tường minh các điểm biênmin-1,min, max,max+1cho độ dài chuỗi, số đo cơ thể, tồn kho[0..10000], kích thước body ( 32.768 / 32.769 B), độ dài cookie ( 63/64/65), kích thước ảnh ( 63×64,900/901,1850/1851px), giới hạn danh sách địa chỉ ( 0/9/10) và giới hạn lịch sử ( 40/41tin,50/51đơn).

**Unit & Component Testing (Frontend):**Sử dụngVitest+@testing-library/react+@vitest/coverage- v8kiểm thử các hàm tính giá combo 5%, phân loại vóc dáng, chọn size, polling job deadline và UI phân quyền 3 tầng admin.

### 2. Tổng hợp Kết quả Thực thi Bộ Kiểm thử Chức năng

|Nhóm kiểm thử|Lệnh thực thi / File|Tổng|Pass|Fail|Trạng thái|
|---|---|---|---|---|---|
|Black-Box EP & BVA — Vòng 1<br>(Trước khi sửa)|npm run test:blackbox (6 file)|41|37|4|4 BVA<br>BUGS|
|Black-Box EP & BVA — Vòng 2<br>(Sau khi sửa)|npm run test:blackbox (6 file)|41|41|0|PASS<br>100%|
|Backend Core, SOA, RBAC 3|tests/rbac-roles, demo, soa, checkout,|||0|PASS<br>100%|
|||54|54|||
|tầng & Checkout|media-jobs, ai-*|||||
|Frontend Unit & Component<br>(Vitest + v8)|npm run test:frontend (4 file: api, jobs, ui,<br>Account)|27|27|0|PASS<br>100%|
|AI Vision Python Microservice &<br>HR-VITON|ai-service/test_*.py (46) +<br>scripts/hrviton (18)|64|64|0|PASS<br>100%|

FORME° Studio (SOA) — Functional test report

Trang 1 / 3

<!-- Page 2 -->

### 3. Ma trận Bao phủ 35 Use Cases (UC-01 → UC-35) & 5 Tác nhân

|Nhóm Use Case|Phạm vi UC|Tác<br>nhân|File kiểm thử đối ứng|Kết<br>quả|
|---|---|---|---|---|
|Nhóm 1: Định danh, Phiên, Hồ sơ<br>& Địa chỉ|UC-01 →|A1, A2|tests/blackbox/01-identity-profile-|PASS|
||UC-09||address.test.mjs||
|Nhóm 2: Danh mục, Tìm kiếm, Giỏ<br>hàng & Đơn hàng|UC-10 →|A1, A2|tests/blackbox/02-catalog-cart-|PASS<br>PAS|
||UC-18||orders.test.mjs||
|Nhóm 3: AI Stylist, Đa hội thoại &<br>Layering|UC-19 →|A1, A2|tests/blackbox/03-stylist-|PASS<br>PASS|
||UC-23||conversations.test.mjs||
|Nhóm 4: Media TTL, Async Try-On<br>& AI Vision|UC-24 →|A1, A2|tests/blackbox/04-media-tryon-|PASS|
||UC-29||ai.test.mjs||
|Nhóm 5: Quản trị 3 tầng RBAC &<br>Tạo tài khoản (UC-35)|UC-30 →|A3, A4,|tests/blackbox/05-admin-rbac-|PASS<br>PAS|
||UC-35|A5|accounts.test.mjs||
|Biên mở rộng theo đặc tả EP/BVA|Cross-UC|A1–A5|tests/blackbox/user-ep-bva-|PASS|
||BVA||spec.test.mjs||

### 4. Danh sách 4 Lỗi Thực tế Đã Phát hiện (BVA) & Khắc phục

|Mã<br>lỗi|Use Case / Endpoint|Đầu vào biên gây lỗi|Thực tế trước sửa → Sau sửa|Trạng<br>thái|
|---|---|---|---|---|
|BUG-<br>01|UC-06 POST<br>/api/auth/change-<br>password|currentPassword dài 129<br>ký tự ( max+1 )<br>currentP|Trả 401 INVALID_LOGIN → Đã sửa<br>trả đúng 422 INVALID_PASSWORD|FIXED|
|BUG-<br>02|UC-09 PUT<br>/api/addresses|fullName=81 , phone=21 ,<br>address=241 ký tự|Âm thầm .slice() cắt chuỗi & trả<br>200 → Đã sửa trả 422<br>INVALID_ADDRESS|FIXED|
|BUG-<br>03|UC-14 POST /api/orders|shippingInfo.note dài<br>241 ký tự ( max+1 )|Âm thầm cắt còn 240 & tạo đơn 201<br>→ Đã sửa trả 422<br>INVALID_SHIPPING|FIXED|
|BUG-<br>04|UC-31 POST<br>/api/admin/products|defaultStock = -1 hoặc<br>10001<br>de|Âm thầm ép về [0..10000] & trả<br>201 → Đã sửa trả 422<br>INVALID_PRODUCT|FIXED|

### 5. Độ phủ Kiểm thử (Code Coverage) & Phần chưa kiểm thử

|Phân hệ / Module|Line<br>Coverage|Branch<br>Coverage|Ghi chú kỹ thuật|
|---|---|---|---|
|Backend Node.js Core Suite ( node --test )|83.62%|81.48%|84.77% Function coverage|
|Frontend api.js & fitting-room/jobs.js|100.00%|100.00%|Vitest + v8 coverage|

FORME° Studio (SOA) — Functional test report

Trang 2 / 3

<!-- Page 3 -->

|Phân hệ / Module|Line<br>Coverage|Branch<br>Coverage|Ghi chú kỹ thuật|
|---|---|---|---|
|Shared Contracts<br>( shared/contracts/index.mjs )|95.89%|88.46%|Bao phủ combo 5%, size, bodyShape,<br>RBAC|
|Frontend UI Components ( ui/index.jsx )|77.14%|72.00%|Drawer, Modal, Badges, Formatters|
|AI Python Microservice ( ai-service/app.py )|80.00%|65.00%|viton/images.py đạt 97%|

**Phân tích phần chưa phủ bằng Unit Test:**Nhánh kết nối trực tiếp AWS Cognito SDK ( cognito.mjs ), Supabase Storage upload, nhánh gọi API thật của OpenAI/Gemini vàcatvton/pipeline.py(cần GPU & trọng số thật) được kiểm chứng riêng bằng**Integration/E2E trên Vercel Production**và**AI GPU Benchmark**.

FORME° Studio (SOA) — Functional test report

Trang 3 / 3

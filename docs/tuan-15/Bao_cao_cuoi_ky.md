# BÁO CÁO TỔNG KẾT CUỐI KỲ — DỰ ÁN FORME° STUDIO (SOA)

**Môn học:** Kiến trúc Hướng Dịch vụ (Service-Oriented Architecture)  
**Tên dự án:** **FORME° Studio** — Hệ thống Thương mại Điện tử Thời trang tích hợp AI Stylist & Virtual Try-On  
**Giai đoạn:** Tuần 15 — Final Defense (Giai đoạn 2)  
**Người tổng hợp:** Nguyễn Xuân Tường *(Nhóm trưởng)*  
**Phiên bản phát hành:** `v1.0.0`

---

## 1. SO SÁNH YÊU CẦU BAN ĐẦU, PHẠM VI MVP VÀ KẾT QUẢ CUỐI CÙNG

| Hạng mục / Yêu cầu ban đầu (Tuần 12) | Phạm vi MVP cam kết | Kết quả cuối cùng (Tuần 15 — `v1.0.0`) | Đánh giá |
| :--- | :--- | :--- | :--- |
| **Kiến trúc SOA tách biệt dịch vụ** | 5 phân hệ độc lập giao tiếp qua hợp đồng OpenAPI | 5 router độc lập (`identity`, `catalog-cart`, `stylist`, `media-jobs`, `ai-vision`) + AI Vision FastAPI microservice riêng biệt | **Đạt 100%** |
| **Quản lý phiên, xác thực & phân quyền** | Cookie session Guest/Member/Admin, lưu số đo, TTL 24h | Hoàn thiện `HttpOnly`/`SameSite` cookie, RBAC admin, CSRF `Origin`, gộp phiên `mergeSession`, tự động dọn TTL 24h (`sweep()`) | **Đạt 100%** |
| **Danh mục, giỏ hàng & thanh toán** | 24 sản phẩm, lọc/phân trang, giỏ hàng & checkout | Hoàn thiện 24 sản phẩm, tồn kho động trên **PostgreSQL/Supabase** (bảng `inventory`), trừ tồn kho & xóa giỏ nguyên tử khi `POST /api/orders`, `GET /api/orders/:id`, `PATCH /api/admin/inventory` | **Vượt MVP** *(đã có tồn kho động DB & API v2)* |
| **AI Stylist & Thuật toán Layering** | Chat tiếng Việt, kiểm tra xung đột slot, thứ tự lớp | Hoàn thiện `validateAndOrderOutfit` (`bottom → top → dress → outer`), fallback `llm.mjs ↔ rules.mjs`, chống hallucination, tính ưu đãi combo 5%, concurrency `409` & rate-limit `429` | **Đạt 100%** |
| **Media & Virtual Try-On bất đồng bộ** | Upload/Camera, `202 Accepted` + polling, 2 bước AI | Hoàn thiện Fitting Room 3 cột, Before/After `clip-path`, hỗ trợ **VITON-HD / HR-VITON** và **CatVTON** trên GPU 6GB, cache **SHA-256**, gắn `tryOnJobId` vào đơn hàng | **Đạt 100%** |
| **Chuẩn hóa tài liệu & chất lượng API** | OpenAPI 3.0, automated test, security, performance, lifecycle | OpenAPI 3.0.3 (**32 paths**), Swagger UI (`/api/docs`), Postman Collection, `Lifecycle_Plan.md` (có demo live `v1 → v2`), `API_Quickstart_DX.md`, `Test_Report.md`, `Performance_Evidence.md`, `Security_Review.md` | **Đạt 100%** *(sau khi ghép bằng chứng của 4 thành viên)* |

---

## 2. TỔNG HỢP CHẤT LƯỢNG API (BẰNG CHỨNG TUẦN 15)

> *Ghi chú: Phần số liệu dưới đây được cập nhật từ kết quả chạy thực tế; các mục đánh dấu `[Chờ ghép]` sẽ được bổ sung sau khi các Lead hoàn thành phần bằng chứng chi tiết.*

1. **Automated Testing & Coverage** *(Lead: Hoàng Lâm Tùng — chi tiết tại `docs/tuan-15/Test_Report.md`)*
   - Node.js Automated Test Suite (`node --test --experimental-test-coverage tests/*.test.mjs`): **21/21 PASS (0 fail)**, line coverage đạt **>92%**.
   - Python AI Microservice Tests (`ai-service/test_*.py`): **46/46 PASS (0 fail)**, coverage nhánh **65%** toàn `ai-service` (`app.py` **80%**, `viton/images.py` **97%**); gồm 7 ca bảo mật đầu vào (MIME giả, pixel bomb, request sai cấu trúc, nhiều người/thiếu mặt, model lỗi không lộ chi tiết). Gateway AI resilience & vòng đời model (`tests/ai-gateway-resilience.test.mjs`, `tests/ai-engines.test.mjs`): **11/11 PASS**. Chi tiết: [AI_Python_Tests_Tri.md](evidence/tests/AI_Python_Tests_Tri.md).
   - Phần chưa được kiểm thử & hướng khắc phục: `[Chờ Tùng tổng hợp]`.
2. **Performance & Load Testing** *(Lead: Nguyễn Phúc Thành & An Đức Minh Trí — chi tiết tại `docs/tuan-15/Performance_Evidence.md`)*
   - Backend Load Test (Thành): **183.402 requests**, 9 lượt 30s ở 10/25/50 VUs, SQLite local; không có lỗi mạng/5xx/429. Ở 50 VUs: read p95 **40,229ms**, stateful p95 **30,795ms**, riêng upload p95 **756,907ms**. So sánh backoff giảm **82,19%** polling so với fixed 25ms; xem điều kiện, raw logs và giới hạn trong [Performance_Evidence.md](Performance_Evidence.md).
   - AI Vision Benchmark (Trí — CatVTON qua gateway trên **AMD RX 9060 XT 16 GB, ROCm**, fp16, 20 bước, 768×1024; chi tiết tại [AI_Benchmark_Tri.md](evidence/ai-benchmark/AI_Benchmark_Tri.md)): Bước 1 `validate-and-matting` p50 **2,99 s** (8/8 hợp lệ); gateway nhận job `202` trong **53–94 ms**; cache miss đầu-cuối **48,7 s** (1 món) / **98,2 s** (2 món) / **143,0 s** (3 món), tăng tuyến tính khoảng 47 s/món; cache hit SHA-256 **63,8 ms** trung bình, p95 **90,4 ms** (99 request, 0 lỗi), nhanh hơn cache miss khoảng **760 lần**; VRAM đỉnh 5,0 GiB. Bottleneck là 20 bước UNet (khoảng 87% thời gian); đổi attention ROCm sang chia khúc matmul + softmax đã giảm 1 món từ 156,7 s xuống 43,4 s. Chưa đo trên RTX 3050 6 GB.
3. **Security Review** *(Lead: Doãn Duy Lợi — chi tiết tại `docs/tuan-15/Security_Review.md`)*
   - Đánh giá 4 trụ cột bảo mật: Authentication (**Amazon Cognito** xác thực email OTP + verify JWT bằng `aws-jwt-verify` + fallback `scrypt`/`HttpOnly`/`SHA-256` session), Authorization (RBAC & Owner Isolation), Input Validation / Parameterized SQL / Privacy TTL 24h (`store.sweep()`), Rate Limiting (`429`), CSRF `Origin` (`403`) & Logging (`requestId`).
   - Bằng chứng kiểm thử bảo mật tự động (`tests/security.test.mjs`): **9/9 PASS (0 fail)** — đã chứng minh chặn truy cập trái phép (`401`/`403`), chống truy cập chéo (**IDOR** `404` trên Orders v1/v2, Media, Jobs, Try-ons, Conversations, Profile), chống CSRF, chống SQL Injection, dọn TTL 24h và Rate Limiting (`429`). Raw log lưu tại `docs/tuan-15/evidence/tests/security-test-log.txt`.
4. **API Lifecycle & Developer Experience** *(Lead: Nguyễn Xuân Tường — chi tiết tại `docs/tuan-15/Lifecycle_Plan.md` & `docs/tuan-15/API_Quickstart_DX.md`)*
   - Đã triển khai thực tế kịch bản **`v1 → v2`** cho Orders API (`GET /api/v1/orders` & `GET /api/orders/:id` trả header `Deprecation: true`, `Sunset`, `Link`; `GET /api/v2/orders` & `GET /api/v2/orders/:id` trả envelope `{ data, meta, links }` chuẩn hóa tiền tệ `VND` và trạng thái).
   - Cung cấp Quickstart Guide 5 phút, hướng dẫn xác thực Cookie/CSRF, workflow tích hợp E2E và Postman Collection.

---

## 3. LỊCH SỬ THAY ĐỔI QUAN TRỌNG & ĐÓNG GÓP GIT

### 3.1. Các mốc phát triển chính (Tuần 12 → Tuần 15)
* **Tuần 12 (`v0.1.0`):** Thiết kế kiến trúc SOA 5 phân hệ, định nghĩa đặc tả OpenAPI ban đầu (`01..05`), xây dựng dataset 24 sản phẩm thời trang.
* **Tuần 13 (`v0.5.0`):** Triển khai lõi 5 router backend, thuật toán Layering (`validateAndOrderOutfit`), Async Try-On Jobs (`202 Accepted`), Fitting Room UI.
* **Tuần 14 (`v0.9.0`):** Chuyển DB sang PostgreSQL/Supabase (gồm `orders` & tồn kho động `inventory`), hoàn thiện Checkout E2E, tích hợp HR-VITON (Kaggle) & CatVTON trên GPU 6GB, hợp nhất OpenAPI 3.0.3 và bộ test tự động.
* **Tuần 15 (`v1.0.0`):** Bổ sung `GET /api/orders/:id` (fix `Location` header & IDOR), triển khai phiên bản API `v1 → v2` kèm header `Deprecation`/`Sunset`, hoàn thiện tài liệu Lifecycle, Quickstart/DX, Security Review, Test Coverage & Performance Evidence.

### 3.2. Thống kê Git Contributions *(tính đến 10/12/2026 — tổng hợp theo tài khoản Git)*

| Thành viên | Tài khoản Git | Số commits | Phân hệ & Đóng góp chính |
| :--- | :--- | :-: | :--- |
| **Nguyễn Xuân Tường** *(Nhóm trưởng)* | `Nguyen Xuan Tuong`, `DaiTaTuong` | 33+ | Phân hệ 02 (Catalog, Search, Cart, Checkout `POST/GET /api/orders`, `v1 → v2`), Shop/Account UI, `02-catalog-cart.json`, Postman, `Lifecycle_Plan.md`, `API_Quickstart_DX.md`, tổng hợp báo cáo/slide & release `v1.0.0`. |
| **Doãn Duy Lợi** | `DoanLoicode`, `LoiDoancode` | 33+ | Phân hệ 01 (Gateway `server.mjs`, Identity/Auth/RBAC/Profile, `store.mjs` PostgreSQL/SQLite, `common-schemas.json`, `01-identity-profile.json`), Lead Security Review & Ops/Monitoring. |
| **An Đức Minh Trí** | `Her55chers` | 13+ | Phân hệ 05 (`ai-service/app.py`, HR-VITON Kaggle pipeline, CatVTON, Gateway Proxy `ai-vision.routes.mjs`, SHA-256 cache, `05-ai-vision.json`), Lead AI Performance Benchmark & Model Lifecycle. |
| **Hoàng Lâm Tùng** | `hoanglamtung261106` | 11+ | Phân hệ 03 (AI Stylist `stylist.routes.mjs`, `rules.mjs`, `llm.mjs`, `validateAndOrderOutfit`, dataset 24 SP, `03-stylist-chat.json`), Lead Automated Test Report & Coverage Analysis. |
| **Nguyễn Phúc Thành** | `Nguyen Phuc Thanh`, `NguyenPhucThanh206` | 9+ | Phân hệ 04 (`media-jobs.routes.mjs`, `jobs.mjs`, Fitting Room UI `Fitting.jsx`, `04-media-tryon-jobs.json`, E2E smoke scripts), Lead Backend Load Testing (`Performance_Evidence.md`) & Kịch bản Demo. |

*(Lưu ý: số commit sẽ được cập nhật lần cuối sau khi cả 5 thành viên merge PR Tuần 15 vào `main` trước khi gắn tag `v1.0.0`.)*

---

## 4. HẠN CHẾ CÒN LẠI & BÀI HỌC KINH NGHIỆM

### 4.1. Hạn chế còn lại
1. **Hiệu năng AI Try-On trên phần cứng cục bộ (GPU 6GB VRAM):** CatVTON chạy `fp16` với sequential offload tốn khoảng 30–45 giây/món khi Cache Miss; chưa triển khai worker queue phân tán (Redis/BullMQ) và Webhook callback cho môi trường nhiều người dùng đồng thời.
2. **Chất lượng phân vùng bàn tay ở ảnh đời thường:** Mô hình `segformer_b2_clothes` gộp chung cánh tay và bàn tay vào cùng nhãn nên đôi khi ảnh hưởng chi tiết bàn tay khi thử áo tay ngắn.
3. **Tính năng Public API & Quản lý đơn nâng cao:** Chưa có cơ chế hủy đơn hoàn tồn kho (`PATCH /api/v2/orders/:id/cancel`), chưa có API Key/OAuth2 đa tenant và chưa tích hợp cổng thanh toán thật (hiện mô phỏng phương thức `cod/bank_transfer/momo/card`).
4. **Hạ tầng triển khai:** Chưa cấu hình HTTPS/TLS termination qua Reverse Proxy (Nginx/Cloudflare) và hệ thống giám sát tập trung (Prometheus/Grafana) cho môi trường production thực tế.

### 4.2. Bài học kinh nghiệm
* **Contract-first (OpenAPI 3.0) giúp 5 thành viên làm song song ít xung đột:** Khi chuẩn hóa sớm `ErrorResponse`, schema sản phẩm/đơn hàng và file JSON theo từng phân hệ, việc merge code và kiểm thử tích hợp nhanh hơn rất nhiều.
* **Không tin dữ liệu từ client:** Mọi phép tính giá, giảm giá combo 5%, kiểm tra tồn kho, xác định slot trang phục và quyền sở hữu (`owner`) đều phải thực hiện phía server trong transaction để tránh gian lận giá và lỗi IDOR.
* **Tách tác vụ nặng bằng Async Request-Reply (`202 Accepted`) + Cache SHA-256:** Là chìa khóa để một dịch vụ AI nặng (30–45s) vẫn vận hành mượt trong kiến trúc web API mà không làm nghẽn các dịch vụ mua sắm cốt lõi.
* **Chuẩn bị phiên bản & deprecation ngay từ thiết kế:** Việc tuân thủ header chuẩn (`Deprecation`, `Sunset`, `Link`) và envelope nhất quán ở `v2` giúp hệ thống dễ tiến hóa mà không phá vỡ các client đang chạy.

# BÁO CÁO TỔNG KẾT CUỐI KỲ — DỰ ÁN FORME° STUDIO (SOA)

**Môn học:** Kiến trúc Hướng Dịch vụ (Service-Oriented Architecture)  
**Tên dự án:** **FORME° Studio** — Hệ thống Thương mại Điện tử Thời trang tích hợp AI Stylist & Virtual Try-On  
**Giai đoạn:** Tuần 15 — Final Defense (Giai đoạn 2)  
**Người tổng hợp:** Nguyễn Xuân Tường *(Nhóm trưởng)*  
**Phiên bản phát hành:** `v1.0.0` · **Repository:** `https://github.com/DaiTaTuong/Clothing_Online`

---

## 1. SO SÁNH YÊU CẦU BAN ĐẦU, PHẠM VI MVP VÀ KẾT QUẢ CUỐI CÙNG

| Hạng mục / Yêu cầu ban đầu (Tuần 12) | Phạm vi MVP cam kết | Kết quả cuối cùng (Tuần 15 — `v1.0.0`) | Đánh giá |
| :--- | :--- | :--- | :--- |
| **Kiến trúc SOA tách biệt dịch vụ** | 5 phân hệ độc lập giao tiếp qua hợp đồng OpenAPI | 5 router độc lập (`identity`, `catalog-cart`, `stylist`, `media-jobs`, `ai-vision`) + AI Vision FastAPI microservice riêng biệt | **Đạt 100%** |
| **Quản lý phiên, xác thực & phân quyền** | Cookie session Guest/Member/Admin, lưu số đo, TTL 24h | Hoàn thiện **Amazon Cognito OTP/JWT** (`aws-jwt-verify`) + fallback `scrypt`/`HttpOnly`/`SameSite`, RBAC admin, CSRF `Origin`, `mergeSession`, dọn TTL 24h (`sweep()`) | **Vượt MVP** *(tích hợp Cloud IdP Cognito)* |
| **Danh mục, giỏ hàng & thanh toán** | 24 bộ ảnh ban đầu, lọc/phân trang, giỏ hàng & checkout | Chuẩn hóa 17 sản phẩm mẫu (từ 24 bộ ảnh gốc) + Admin CRUD (`products.meta` + Supabase Storage), tồn kho động trên **PostgreSQL/Supabase** (`inventory`), trừ/hoàn kho nguyên tử khi `POST /api/orders` & `PATCH /api/orders/:id/cancel`, API `v1 → v2` | **Vượt MVP** *(tồn kho động DB, Admin CRUD & Orders v2)* |
| **AI Stylist & Thuật toán Layering** | Chat tiếng Việt, kiểm tra xung đột slot, thứ tự lớp | Hoàn thiện `validateAndOrderOutfit` (`bottom → top → dress → outer`), SSE streaming, lịch sử nhiều hội thoại, tư vấn size theo chiều cao/cân nặng/BMI, fallback `llm.mjs ↔ rules.mjs`, combo 5%, `409`/`429` | **Đạt 100%** |
| **Media & Virtual Try-On bất đồng bộ** | Upload/Camera, `202 Accepted` + polling, 2 bước AI | Hoàn thiện Fitting Room 3 cột, Before/After `clip-path`, 3 thế hệ model (`VITON-HD → HR-VITON → CatVTON` `ddim` 30 bước + `VAE fp32` chống lệch màu; HR-VITON SSIM `0.8629`), cache **SHA-256**, gắn `tryOnJobId` vào đơn hàng | **Đạt 100%** |
| **Chuẩn hóa tài liệu & chất lượng API** | OpenAPI 3.0, automated test, security, performance, lifecycle | OpenAPI 3.0.3 (`45 paths / 53 operations`), Swagger UI (`/api/docs`), Postman Collection, `Lifecycle_Plan.md` (demo live `v1 → v2`), `API_Quickstart_DX.md`, `Test_Report.md`, `Performance_Evidence.md` (đã ghép benchmark RX 9060 XT), `Security_Review.md`, `Bao_cao_tien_do_Tuan15.md` & Slide 12 trang | **Đạt 100%** *(riêng RTX 3050 6 GB nêu ở mục hạn chế)* |

---

## 2. TỔNG HỢP CHẤT LƯỢNG API (BẰNG CHỨNG TUẦN 15)

1. **Automated Testing & Coverage** *(Lead: Hoàng Lâm Tùng — chi tiết tại `docs/tuan-15/Test_Report.md`)*
   - **Node.js Automated Test Suite (`tests/*.test.mjs`):** **53/53 PASS (0 fail)** trong `4,33s` (gồm cả Security 9/9, Media 8/8, Resilience 7/7, Engines 4/4, AI Vision 12/12, SOA 7/7, Checkout 4/4, Demo 2/2); độ phủ toàn bộ **83,62% line / 81,48% branch / 84,77% function** (`evidence/tests/node-tests-coverage.txt`; trước khi thêm `cognito.mjs` & Supabase upload đạt 92,85% trên bộ core 29 tests).
   - **Security Test Suite (`tests/security.test.mjs`):** **9/9 PASS (0 fail)** trong `~2,15s` (`evidence/tests/security-test-log.txt`).
   - **AI Python Microservice (`ai-service/test_*.py`):** **46/46 PASS (0 fail)** trong `4,2s`, branch coverage toàn service **65%** (`app.py` **80%**, `viton/images.py` **97%**) + **11/11 PASS** cho `tests/ai-gateway-resilience.test.mjs` và `tests/ai-engines.test.mjs` ([AI_Python_Tests_Tri.md](evidence/tests/AI_Python_Tests_Tri.md)).
   - **Phân tích phần chưa kiểm thử:** Nhánh `cognito.mjs` (20,38%) & Supabase Storage trong `identity.routes.mjs` (76,57%), nhánh `OPENAI_API_KEY` trong `llm.mjs`, adapter PostgreSQL thật (unit test dùng SQLite `:memory:`), và `catvton/pipeline.py` (26% do cần GPU/weights thật; phần suy luận được kiểm chứng bằng benchmark GPU).
2. **Performance & Load Testing** *(Lead: Nguyễn Phúc Thành & An Đức Minh Trí — chi tiết tại `docs/tuan-15/Performance_Evidence.md`)*
   - **Backend Load Test (Thành):** **183.402 requests**, 9 lượt × 30s ở 10/25/50 VUs, SQLite `:memory:` local; **0% lỗi** (network/5xx/429). Ở 50 VUs: Read p95 **40,229 ms** (1.780,5 req/s), Stateful p95 **30,795 ms**, Upload ảnh p95 **756,907 ms** (bottleneck base64 + Sharp). So sánh chính sách polling ở 10 VUs cho thấy backoff (100–1600ms) giảm **82,19%** lượt GET (`842 → 150`), đổi lại tăng 183,9 ms thời gian nhận biết hoàn tất.
   - **Production Load / Stress / Spike Test bằng Locust (Vercel + Supabase PostgreSQL thật, 22/12):** Đo trực tiếp trên bản deploy Vercel ([locust/summary.md](evidence/perf/locust/summary.md), kèm báo cáo HTML & biểu đồ): **Load 10 VUs** đạt **0,00% lỗi** (`3,72` RPS, `p50 = 490 ms`); **Stress 30 VUs** ban đầu ghi nhận lỗi `HTTP 500` (~2%) do cạn pool kết nối Supabase Free, sau khi vá giới hạn `pg.Pool` (`max: 2` trên Vercel trong `store.mjs`) giảm xuống còn **0,44% lỗi** (`10,38` RPS, `p50 = 480 ms`); **Spike 50 VUs** đạt **18,56 RPS**, `p50 = 470 ms`, `p95 = 1.100 ms` (`1,47%` lỗi `500`, riêng `GET /` CDN `0%` lỗi với `p50 = 47 ms`).
   - **AI Vision Benchmark (Trí):** CatVTON đo qua gateway ngày 15/12 trên **AMD RX 9060 XT 16 GB (ROCm)**, UNet fp16, VAE fp32, DDIM 30 bước, 768×1024 ([AI_Benchmark_Tri.md](evidence/ai-benchmark/AI_Benchmark_Tri.md), raw log trong `evidence/ai-benchmark/`): Bước 1 `validate-and-matting` p50 **2,94 s** (8/8 hợp lệ); gateway nhận job `202` trong **52–93 ms**; cache miss đầu-cuối **72,2 s** (1 món) / **139,6 s** (2 món) / **206,4 s** (3 món), tăng tuyến tính khoảng 70 s/món; cache hit SHA-256 **58,5 ms** trung bình, p95 **81,0 ms** (99 request, 0 lỗi), nhanh hơn cache miss khoảng **1.230 lần**; VRAM đỉnh 5,28–5,67 GiB. Bottleneck là 30 bước UNet (khoảng 91% thời gian); đổi attention ROCm sang chia khúc matmul + softmax đã giảm 1 món từ 156,7 s xuống 43,4 s (đo trực tiếp trên runtime với `dpm++` 20 bước). Chất lượng HR-VITON trên 2.032 cặp test VITON-HD: **SSIM 0.8629**, FID **13.75/16.18**, CLIP **26.18/27.79**. *Giới hạn:* chưa đo trên RTX 3050 6 GB (nơi card nhỏ phải offload qua CPU), và PR #49 sau đó chuyển mặc định CatVTON sang `ddim` 30 bước + `VAE fp32` để chống lệch màu.
3. **Security Review** *(Lead: Doãn Duy Lợi — chi tiết tại `docs/tuan-15/Security_Review.md`)*
   - Đánh giá đầy đủ 4 trụ cột: Authentication (Amazon Cognito OTP + `aws-jwt-verify` + fallback `scrypt`/`HttpOnly`/`SHA-256` session), Authorization (RBAC `/api/admin/*` + Owner Isolation chống IDOR trả `404`), Input Validation / Parameterized SQL / Privacy TTL 24h (`store.sweep()` 60s), Rate Limiting (`429`), CSRF `Origin` (`403`) & Logging (`requestId`).
   - Tổng hợp **Ma trận 6 rủi ro Production (R1–R6)** cùng khuyến nghị khắc phục cụ thể (Reverse Proxy TLS/HSTS, Redis rate-limit, tắt `DEMO_ADMIN=0`, CSP/MFA Admin, AWS Secrets Manager, Bearer JWT/API Key cho B2B).
4. **API Lifecycle & Developer Experience** *(Lead: Nguyễn Xuân Tường — chi tiết tại `docs/tuan-15/Lifecycle_Plan.md` & `docs/tuan-15/API_Quickstart_DX.md`)*
   - Triển khai sống kịch bản **`v1 → v2`** cho Orders API (`GET /api/v1/orders` gắn header `Deprecation: true`, `Sunset: Wed, 30 Jun 2027 23:59:59 GMT`, `Link`; `GET /api/v2/orders` trả envelope `{ data, meta, links }`, tiền tệ `VND`, trạng thái `{ code, label }`) cùng lộ trình sunset 60 ngày.
   - Cung cấp Quickstart Guide `< 5 phút`, hướng dẫn xác thực, workflow E2E 6 bước, 5 chỉ số KPIs/SLOs và Postman Collection.

---

## 3. LỊCH SỬ THAY ĐỔI QUAN TRỌNG, PULL REQUESTS & ĐÓNG GÓP GIT

### 3.1. Các mốc phát triển chính (Tuần 12 → Tuần 15)
* **Tuần 12 (`v0.1.0`):** Thiết kế kiến trúc SOA 5 phân hệ, định nghĩa đặc tả OpenAPI ban đầu (`01..05`), xây dựng dataset 24 sản phẩm thời trang.
* **Tuần 13 (`v0.5.0`):** Triển khai lõi 5 router backend, thuật toán Layering (`validateAndOrderOutfit`), Async Try-On Jobs (`202 Accepted`), Fitting Room UI.
* **Tuần 14 (`v0.9.0`):** Chuyển DB sang PostgreSQL/Supabase (gồm `orders` & tồn kho động `inventory`), hoàn thiện Checkout E2E, tích hợp HR-VITON (Kaggle) & CatVTON, hợp nhất OpenAPI 3.0.3 và bộ test tự động.
* **Tuần 15 (`v1.0.0`):** Tích hợp Amazon Cognito OTP/JWT & `tests/security.test.mjs`, triển khai Orders `v1 → v2` kèm header `Deprecation`/`Sunset`, bổ sung Seller/Admin Product UI (PR #41), Body Profile Setup, nâng cấp AI Stylist (SSE streaming, nhiều hội thoại, tư vấn size chiều cao/cân nặng/BMI), tinh chỉnh CatVTON (`ddim` 30 bước, `VAE fp32` chống lệch màu) & `stateCache` trong `store.mjs`, hoàn thiện bộ bằng chứng chất lượng (Test/Coverage, Backend Load Test, AI Benchmark RX 9060 XT, Security Review, Lifecycle Plan, Quickstart DX & Slide 12 trang).

### 3.2. Quy trình Pull Requests & Code Reviews trên GitHub (`origin/main`)
* Toàn bộ mã nguồn được phát triển theo nhánh phân hệ riêng (`Loi_SOA`, `Tuong`, `Tung`, `Tri_Tuan14`/`Tri_Tuan15_*`, `feat/tuan-15-thanh-performance-demo`, `feat/seller-product-ui`) và hợp nhất vào `main` thông qua **49 Pull Requests (`#1` → `#49`)** có rà soát xung đột hợp đồng OpenAPI & chạy kiểm thử tự động trước khi merge.
* Các PR tiêu biểu của giai đoạn Tuần 15:
  * **PR #29** (`feat/tuan-15-thanh-performance-demo`): Script `load-test.mjs`, `Performance_Evidence.md`, `Kich_ban_Demo_Final_Defense.md` & `tests/media-jobs.test.mjs`.
  * **PR #34 & #35** (`Tri_Tuan15_catvton_lifecycle`, `Tri_Tuan15_rocm`): AI Model Lifecycle 3 thế hệ, `ai-service/test_*.py` (46 tests), `ai-gateway-resilience.test.mjs` (7 tests) & benchmark RX 9060 XT.
  * **PR #38 & #42–#43** (`Loi_SOA`): Amazon Cognito OTP/JWT, `tests/security.test.mjs` (9/9 PASS), `Security_Review.md`, mục Ops/Monitoring trong `Lifecycle_Plan.md` & gói nộp bài Tuần 15.
  * **PR #30, #32, #33, #39, #40, #44–#48** (`Tung`): AI Stylist (SSE streaming, đa hội thoại, size theo chiều cao/cân nặng/BMI), bộ test & báo cáo `Test_Report.md`.
  * **PR #27, #28, #31, #41 & #49** (`Tuong`, `feat/seller-product-ui`): Orders `v1 → v2`, `Lifecycle_Plan.md`, `API_Quickstart_DX.md`, Seller/Admin UI, CatVTON `ddim`/`vae-fp32`, `stateCache` & tổng hợp slide/báo cáo cuối kỳ.

### 3.3. Thống kê Git Contributions *(trích xuất trực tiếp `git shortlog -sn HEAD` mốc hợp nhất PR #49 ngày 15/12/2026 — tổng 206 commits)*

| Thành viên | Tài khoản Git | Số commits (`main`) | Phân hệ & Đóng góp chính |
| :--- | :--- | :-: | :--- |
| **Doãn Duy Lợi** | `DoanLoicode` (48), `LoiDoancode` (16) | **64** | Phân hệ 01 (Gateway `server.mjs`, Identity/Cognito OTP/RBAC/Profile, Admin Product CRUD, `store.mjs` PG/SQLite 10 bảng lõi, `common-schemas.json`), Lead Security Review (`tests/security.test.mjs`) & Ops/Monitoring. |
| **Nguyễn Xuân Tường** *(Nhóm trưởng)* | `Nguyen Xuan Tuong` (37), `DaiTaTuong` (7) | **44** | Phân hệ 02 (Catalog, Search, Cart, Checkout `POST/GET /api/orders`, `v1 → v2`), Shop/Account/Seller UI, CatVTON `ddim`/`vae-fp32`, Postman, `Lifecycle_Plan.md`, `API_Quickstart_DX.md`, tổng hợp báo cáo/slide & release `v1.0.0`. |
| **An Đức Minh Trí** | `Her55chers` | **44** | Phân hệ 05 (`ai-service/app.py`, HR-VITON Kaggle, CatVTON, Gateway Proxy `ai-vision.routes.mjs`, SHA-256 cache), 46 Python tests + 7 resilience tests, benchmark RX 9060 XT & AI Model Lifecycle. |
| **Hoàng Lâm Tùng** | `hoanglamtung261106` | **38** | Phân hệ 03 (AI Stylist `stylist.routes.mjs`, `rules.mjs`, `llm.mjs`, `validateAndOrderOutfit`, SSE streaming, BMI/size, dataset 17 SP), Lead Automated Test Report & Coverage Analysis. |
| **Nguyễn Phúc Thành** | `Nguyen Phuc Thanh` (14), `NguyenPhucThanh206` (2) | **16** | Phân hệ 04 (`media-jobs.routes.mjs`, `jobs.mjs`, Fitting Room UI `Fitting.jsx`, `media-jobs.test.mjs`, E2E smoke), Lead Backend Load Testing (`Performance_Evidence.md`) & Kịch bản Demo. |

---

## 4. HẠN CHẾ CÒN LẠI & BÀI HỌC KINH NGHIỆM

### 4.1. Hạn chế còn lại
1. **Hiệu năng AI Try-On trên phần cứng cục bộ (GPU 6GB VRAM) & thiếu log RTX 3050:** CatVTON chạy UNet `fp16` + VAE `fp32` (`ddim` 30 bước) với sequential offload vẫn có độ trễ cao khi Cache Miss; chưa triển khai worker queue phân tán (Redis/BullMQ) và Webhook callback. Hiện đã có benchmark trên **AMD RX 9060 XT 16 GB** (`evidence/ai-benchmark/`, `ddim` 30 bước: 72,2 s/món), còn thiếu log đo thực nghiệm trên **RTX 3050 6 GB**.
2. **Chất lượng phân vùng bàn tay ở ảnh đời thường:** Mô hình `segformer_b2_clothes` gộp chung cánh tay và bàn tay vào cùng nhãn nên đôi khi ảnh hưởng chi tiết bàn tay khi thử áo tay ngắn.
3. **Tính năng Public API & Thanh toán trực tuyến:** Chưa tích hợp cổng thanh toán trực tuyến thật (hiện mô phỏng thanh toán + VietQR/MoMo thủ công), chưa có API Key/OAuth2 đa tenant cho đối tác B2B. *(Lưu ý: Cơ chế hủy đơn chưa thanh toán & hoàn tồn kho `PATCH /api/orders/:id/cancel` và `/api/v2/orders/:id/cancel` đã triển khai hoàn chỉnh).*
4. **Hạ tầng triển khai Production *(chuyển giao cho An Đức Minh Trí — `v1.1+`, riêng MFA Admin do Doãn Duy Lợi phụ trách)*:** Chưa cấu hình HTTPS/TLS termination qua Reverse Proxy (Nginx/Cloudflare), rate-limit dùng Redis, hệ thống giám sát tập trung (Prometheus/Grafana) và MFA (TOTP) cho Admin; load test hiện đo trên SQLite `:memory:` local, chưa đo tải trực tiếp trên PostgreSQL từ xa.

### 4.2. Bài học kinh nghiệm
* **Contract-First (OpenAPI 3.0) giúp 5 thành viên làm song song ít xung đột:** Khi chuẩn hóa sớm `ErrorResponse`, schema sản phẩm/đơn hàng và tách 5 file JSON theo phân hệ, việc review 49 PR và kiểm thử tích hợp diễn ra nhất quán và nhanh hơn rõ rệt.
* **Không tin dữ liệu từ client:** Mọi phép tính giá, giảm giá combo 5%, kiểm tra tồn kho, xác định slot trang phục và quyền sở hữu (`owner`) đều phải thực hiện phía server trong transaction để tránh gian lận giá và lỗi IDOR.
* **Tách tác vụ nặng bằng Async Request-Reply (`202 Accepted`) + Cache SHA-256:** Là chìa khóa để dịch vụ AI nặng vẫn vận hành mượt trong kiến trúc web API mà không làm nghẽn các dịch vụ mua sắm cốt lõi.
* **Chuẩn bị phiên bản hóa & deprecation ngay từ thiết kế:** Việc tuân thủ header chuẩn (`Deprecation`, `Sunset`, `Link`) và envelope nhất quán ở `v2` giúp hệ thống dễ tiến hóa mà không phá vỡ các client đang chạy.

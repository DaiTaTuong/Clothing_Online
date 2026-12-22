# BÁO CÁO KIỂM THỬ TỰ ĐỘNG & ĐỘ PHỦ MÃ NGUỒN (TEST REPORT — TUẦN 15)

**Dự án:** FORME° Studio — Hệ thống Thương mại Điện tử Thời trang tích hợp AI Stylist & Virtual Try-On (SOA)  
**Người tổng hợp (Lead):** Hoàng Lâm Tùng *(tổng hợp kết quả từ Lợi, Thành, Trí, Tường)*  
**Lệnh thực thi chính:** `node --test --experimental-test-coverage tests/*.test.mjs` · `node --test tests/security.test.mjs` · `python -m unittest discover -s ai-service -p "test_*.py"`  
**Thư mục log gốc:** `docs/tuan-15/evidence/tests/` & `docs/tuan-15/evidence/perf/`

---

## 1. TỔNG HỢP KẾT QUẢ KIỂM THỬ THEO NHÓM (ĐÃ HỢP NHẤT ĐẦY ĐỦ)

| Nhóm kiểm thử | Nguồn / Bộ test | Số lượng | Pass | Fail | Skipped | Thời gian | Log bằng chứng & Ghi chú |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Functional & Unit (Stylist Rules)** | `tests/demo.test.mjs` *(gồm 32+ kịch bản Stylist, size theo chiều cao/cân nặng, BMI phom dáng, giá/chống gợi ý bừa & tách biệt phiên)* | 2 | 2 | 0 | 0 | ~1.80 s | Phủ tiếng Việt, size theo chiều cao/cân nặng (`fitSize` & chat), màu, giá trên/khoảng giá, không đưa bừa khi ngoài phạm vi |
| **Integration (Checkout, v1→v2 & Hoàn kho)** | `tests/checkout.test.mjs` *(Đơn cũ, Checkout, Atomic Cart, v1→v2 & Cancel)* | 4 | 4 | 0 | 0 | ~1.50 s | Checkout atomic, tồn kho động, combo 5%, `v1→v2`, hủy đơn hoàn kho (`PATCH /api/orders/:id/cancel`) |
| **SOA 5 Services & Profile/Admin CRUD** | `tests/soa.test.mjs` *(5 phân hệ + Onboarding `ProfileSetup` + Admin CRUD + SSE Stream/Reset Chat)* | 7 *(1 cha + 6 con)* | 7 | 0 | 0 | 3.26 s | Health, Security Headers, OpenAPI 45 paths, Cognito/Profile skip, Stylist SSE/Reset/Multi-chat, Admin CRUD |
| **AI Vision & CatVTON/HR-VITON Jobs** | `tests/ai-vision.test.mjs` | 12 *(1 cha + 11 con)* | 12 | 0 | 0 | 3.08 s | Upstream giả lập, 202 async, cache TTL, queue/quota, guest→user, sản phẩm Admin mới |
| **AI Model Lifecycle (`engines.mjs`)** | `tests/ai-engines.test.mjs` *(An Đức Minh Trí)* | 4 *(1 cha + 3 con)* | 4 | 0 | 0 | 0.01 s | Thứ tự thế hệ `VITON-HD → HR-VITON → CatVTON`, fallback engine lạ về CatVTON |
| **Gateway AI Resilience** | `tests/ai-gateway-resilience.test.mjs` *(An Đức Minh Trí)* | 7 *(1 cha + 6 con)* | 7 | 0 | 0 | 0.51 s | Log: `ai-gateway-resilience-test.txt` — Timeout/offline → `503`, AI 4xx → `422`, không fallback ảnh giả |
| **Media/Jobs Ownership & Quotas** | `tests/media-jobs.test.mjs` *(Nguyễn Phúc Thành)* | 8 *(1 cha + 7 con)* | 8 | 0 | 0 | 2.87 s | IDOR Media/Jobs/Try-ons `404`, `413 BODY_LIMIT`, `422`, `429 RATE_LIMIT` |
| **Security Suite chuyên sâu (IDOR/Auth/CSRF)** | `tests/security.test.mjs` *(Doãn Duy Lợi)* | 9 *(1 cha + 8 con)* | 9 | 0 | 0 | 1.68 s | Log: `security-test-log.txt` — Auth, RBAC `403`, IDOR `404`, CSRF `403`, SQLi, TTL 24h, `429` |
| **Monitoring & Observability** | `tests/monitoring.test.mjs` *(Health, Readiness, Metrics Prometheus/JSON, RBAC `tech_admin`/`X-Metrics-Token`, `X-Request-Id`, CSP, Structured Logs)* | 6 *(1 cha + 5 con)* | 6 | 0 | 0 | 0.57 s | 100% PASS — `/api/metrics` đồng bộ RBAC 3 cấp (`isTechAdmin`), không rò rỉ secret/cookie |
| **PostgreSQL Store Adapter** | `tests/postgres-store.test.mjs` | 1 | 1 | 0 | 0 | 7.73 s | Schema, `toPgSql`, CRUD, transactions & rollback |
| **RBAC 3 cấp quản trị & UC-35** | `tests/rbac-roles.test.mjs` *(`tech_admin`, `store_owner`, `store_staff` & `POST /api/admin/accounts`)* | 1 | 1 | 0 | 0 | 1.02 s | Phân quyền 3 cấp quản trị và tạo tài khoản nội bộ |
| **Vercel + Tunnel Gateway** | `tests/vercel-tunnel.test.mjs` *(Token `X-AI-Token`, async job polling, phục hồi mất mạng, đa instance)* | 8 *(1 cha + 7 con)* | 8 | 0 | 0 | 4.69 s | 100% PASS sau `npm install` (`@vercel/functions`) |
| **Cognito RBAC Mock Suite** | `tests/cognito-rbac.test.mjs` *(Ánh xạ `cognito:groups` → `tech_admin`/`admin`/`store_staff`/`store_owner`/`member`, `cognitoAdminCreateUser`, chuẩn hóa lỗi & logout)* | 6 *(1 cha + 5 con)* | 6 | 0 | 0 | 0.04 s | 100% PASS — mock AWS SDK, không cần mạng; nâng coverage `cognito.mjs` từ `18.40%` → `62.27%` |
| **TỔNG TOÀN BỘ NODE.JS SUITE (`npm test`)** | `node --test --experimental-test-coverage tests/*.test.mjs` *(13 file `tests/*.test.mjs` trên `HEAD` sau vá `/api/metrics`, truyền `X-Request-Id` & thêm Cognito RBAC mock)* | **75** | **75** | **0** | **0** | **8.37 s** | **100% PASS — Line 89.30% · Branch 83.06% · Funcs 90.65%** *(gồm cả `cognito.mjs`, `metrics.mjs`, `background.mjs` & `postgres-store`)* |
| **AI Python Microservice** | `ai-service/test_*.py` *(An Đức Minh Trí)* | **46** | **46** | **0** | **0** | **4.20 s** | Log: `python-ai-service-tests.txt` — coverage nhánh 65% (`app.py` 80%, `viton/images.py` 97%); MIME giả, pixel bomb, nhiều người (chỉ engine cũ)/thiếu mặt, 503 an toàn. Chi tiết: [AI_Python_Tests_Tri.md](evidence/tests/AI_Python_Tests_Tri.md) |
| **Performance / Load Test (Backend)** | `scripts/load-test.mjs` *(Nguyễn Phúc Thành)* | **9 lượt × 30s** | **183.402 req** | **0 lỗi** | **0** | **~5 phút** | Log: `evidence/perf/backend/` — 10/25/50 VUs; 0 network/5xx/429; Backoff giảm 82,19% polling |
| **Frontend Production Build & E2E Smoke** | `npm.cmd run build` + browser smoke | 2 | 2 | 0 | 0 | ~2.88 s | Log: `build.txt` & `evidence/demo/browser-smoke.txt` — 0 lỗi build, 10 ảnh chụp E2E |

---

## 2. BÁO CÁO ĐỘ PHỦ MÃ NGUỒN (CODE COVERAGE)

### 2.1. Backend Node.js (đo trực tiếp `21/12/2026` bằng `node --test --experimental-test-coverage tests/*.test.mjs`)

| File / Module | Line % | Branch % | Funcs % | Uncovered Lines |
| :--- | :---: | :---: | :---: | :--- |
| `backend/src/modules/stylist/llm.mjs` | 67.56% | 57.89% | 92.59% | `60-66, 87-88, 90-102, 142-143, 196-197, 204-209, 220-223, 226-228, 231-306, 401-408, 453-487` *(live stream SSE & OpenAI)* |
| `backend/src/modules/stylist/rules.mjs` | 97.63% | 89.81% | 94.44% | `74-75, 274-275, 277-278, 280-281, 283-284` |
| `backend/src/modules/tryon/client.mjs` | 94.27% | 91.21% | 93.75% | `64-67, 99, 133-134, 155-156` |
| `backend/src/modules/tryon/engines.mjs` | 100.00% | 100.00% | 75.00% | — |
| `backend/src/modules/tryon/jobs.mjs` | 96.90% | 81.60% | 96.97% | `136-139, 142-144, 180-181` |
| `backend/src/modules/tryon/providers.mjs` | 100.00% | 80.00% | 100.00% | — |
| `backend/src/platform/background.mjs` | 100.00% | 100.00% | 100.00% | — |
| `backend/src/platform/cognito.mjs` | 62.27% | 56.92% | 71.43% | `41-42, 67-117, 130-181, 200-205, 275-316` *(đã mock `cognitoSignIn`/`cognitoAdminCreateUser`/`cognitoGlobalSignOut`)* |
| `backend/src/platform/metrics.mjs` | 98.43% | 88.52% | 93.75% | `120-123` |
| `backend/src/platform/store.mjs` | 98.11% | 78.92% | 98.55% | `188-190, 505-506, 588-598, 619-620, 644-645` |
| `backend/src/routes/ai-vision.routes.mjs` | 92.74% | 95.06% | 80.00% | `13-19, 23-24` |
| `backend/src/routes/catalog-cart.routes.mjs` | 100.00% | 93.87% | 100.00% | — |
| `backend/src/routes/identity.routes.mjs` | 79.09% | 87.99% | 60.00% | `147-200, 232-233, 250-270, 339-377, 559-598, 703-750, 798-819` *(Cognito OTP & Supabase Storage)* |
| `backend/src/routes/media-jobs.routes.mjs` | 100.00% | 100.00% | 100.00% | — |
| `backend/src/routes/stylist.routes.mjs` | 96.13% | 81.05% | 96.77% | `29-31, 34-36, 92-94, 278-281, 318-319` |
| `backend/src/server.mjs` | 92.79% | 80.77% | 85.19% | `81-82, 109-110, 117-120, 138-144, 218-219, 405-406, 414-415, 435-436, 449-458` |
| `data/catalog.mjs` | 100.00% | 81.58% | 100.00% | — |
| `shared/contracts/index.mjs` | 94.12% | 79.37% | 80.95% | `63-64, 66-67, 69-71` |
| `shared/contracts/mannequin.mjs` | 100.00% | 45.83% | 100.00% | — |
| **TỔNG NODE.JS (`all files`)** | **89.30%** | **83.06%** | **90.65%** | **75/75 PASS (0 fail, 8.37s)** |

### 2.2. AI Python Microservice (`docs/tuan-15/evidence/tests/python-ai-service-coverage.txt`)

| File / Module (`ai-service/`) | Coverage (`--branch`) | Phần chưa phủ |
| :--- | :---: | :--- |
| `app.py` (FastAPI endpoints & validation) | **80%** | Chỉ còn mã bootstrap `.venv`, đọc `.env`, `uvicorn.run` |
| `viton/images.py` (giải mã, kiểm tra ảnh, chống pixel bomb) | **97%** | Nhánh mask áo do client gửi kèm |
| `viton/schemas.py`, `viton/errors.py`, `hrviton/config.py`, `viton/conditioning.py` | **100%** | — |
| **Toàn bộ `ai-service/`** | **65%** | Thấp nhất `catvton/pipeline.py` (26%) do cần GPU & trọng số thật |

---

## 3. PHÂN TÍCH PHẦN CHƯA ĐƯỢC KIỂM THỬ (UNCOVERED AREAS) & HƯỚNG BỔ SUNG

1. **Nhánh OpenAI & Gemini SSE stream thật trong `llm.mjs`:**
   - *Nguyên nhân:* Test hiện mock `GEMINI_API_KEY` để kiểm tra nhánh Gemini + fallback về `rules.mjs` và test riêng parser SSE (`extractJsonReplyPreview`), chưa mock riêng luồng OpenAI và network chunk stream từ Gemini `:streamGenerateContent`.
   - *Hướng bổ sung:* Thêm 1 test case đặt `OPENAI_API_KEY` (mock `api.openai.com`) và 1 mock `ReadableStream` cho `:streamGenerateContent?alt=sse`.
2. **Adapter PostgreSQL (`store.mjs`), Amazon Cognito SDK (`cognito.mjs`) & Supabase Storage (`identity.routes.mjs`):**
   - *Nguyên nhân:* Bộ automated test chạy với SQLite `:memory:` và local fallback để độc lập mạng/AWS/Supabase và hoàn tất trong ~3.8 giây trên mọi máy CI. Vì vậy các nhánh gọi trực tiếp AWS Cognito (`confirm-email`, `resend-code`, `forgot-password`, `reset-password` — `cognito.mjs` 20.38%) và upload ảnh lên Supabase Storage trong `identity.routes.mjs` (76.57%) chưa chạy qua unit test offline.
   - *Hướng bổ sung:* Đã kiểm chứng kết nối PostgreSQL/Supabase qua `npm.cmd run db:seed` và kiểm thử tay trên Swagger UI / Cognito OTP thật; có thể bổ sung CI job với Docker Postgres và mock `@aws-sdk/client-cognito-identity-provider`.
3. **Suy luận GPU thật (`catvton/pipeline.py`, 26%) & UI Camera trên trình duyệt:**
   - *Nguyên nhân:* Unit test Python & `tests/ai-vision.test.mjs` dùng mô hình giả/upstream giả lập để chạy không cần GPU; `npm.cmd test` không mở camera thật.
   - *Hướng bổ sung:* Đã kết hợp chạy benchmark thực nghiệm trên GPU **AMD RX 9060 XT 16 GB** (`evidence/ai-benchmark/AI_Benchmark_Tri.md`), còn thiếu phép đo riêng trên RTX 3050 6 GB và kiểm thử E2E camera tự động (`npm.cmd run test:e2e`).

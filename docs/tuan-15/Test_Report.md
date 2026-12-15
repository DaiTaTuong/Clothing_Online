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
| **TỔNG TOÀN BỘ NODE.JS SUITE (`npm test`)** | `node-tests-coverage.txt` *(toàn bộ 8 file `tests/*.test.mjs` trên `HEAD`)* | **53** | **53** | **0** | **0** | **4.33 s** | **100% PASS — Line 83.62% · Branch 81.48% · Funcs 84.77%** *(tính cả `cognito.mjs` & SSE Stream)* |
| **AI Python Microservice** | `ai-service/test_*.py` *(An Đức Minh Trí)* | **57** | **57** | **0** | **0** | **6.01 s** | Log: `python-ai-service-tests.txt` — coverage nhánh 66% (`app.py` 86%, `viton/images.py` 97%); MIME giả, pixel bomb, nhiều người (chỉ engine cũ)/thiếu mặt, 503 an toàn. Chi tiết: [AI_Python_Tests_Tri.md](evidence/tests/AI_Python_Tests_Tri.md) |
| **Performance / Load Test (Backend)** | `scripts/load-test.mjs` *(Nguyễn Phúc Thành)* | **9 lượt × 30s** | **183.402 req** | **0 lỗi** | **0** | **~5 phút** | Log: `evidence/perf/backend/` — 10/25/50 VUs; 0 network/5xx/429; Backoff giảm 82,19% polling |
| **Frontend Production Build & E2E Smoke** | `npm.cmd run build` + browser smoke | 2 | 2 | 0 | 0 | ~2.88 s | Log: `build.txt` & `evidence/demo/browser-smoke.txt` — 0 lỗi build, 10 ảnh chụp E2E |

---

## 2. BÁO CÁO ĐỘ PHỦ MÃ NGUỒN (CODE COVERAGE)

### 2.1. Backend Node.js (`docs/tuan-15/evidence/tests/node-tests-coverage.txt`)

| File / Module | Line % | Branch % | Funcs % | Uncovered Lines |
| :--- | :---: | :---: | :---: | :--- |
| `backend/src/modules/stylist/llm.mjs` | 67.56% | 57.89% | 92.59% | `60-66, 87-102, 142-143, 196-209, 220-306, 401-408, 453-487` *(live stream SSE & OpenAI)* |
| `backend/src/modules/stylist/rules.mjs` | 97.63% | 89.81% | 94.44% | `74-75, 274-284` |
| `backend/src/modules/tryon/client.mjs` | 90.48% | 89.83% | 85.71% | `48-51, 60-61, 82-83` |
| `backend/src/modules/tryon/engines.mjs` | 100.00% | 100.00% | 75.00% | — |
| `backend/src/modules/tryon/jobs.mjs` | 96.19% | 79.56% | 93.10% | `93-96, 99-101, 137-138` |
| `backend/src/modules/tryon/providers.mjs` | 100.00% | 80.00% | 100.00% | — |
| `backend/src/platform/cognito.mjs` | 20.38% | 44.44% | 21.43% | `34-264` *(AWS SDK Cognito live)* |
| `backend/src/platform/store.mjs` | 86.47% | 74.57% | 83.82% | `33-55, 188-190, 312-319, 413-426, 680-719` |
| `backend/src/routes/ai-vision.routes.mjs` | 86.18% | 82.61% | 100.00% | `13-19, 23-24, 40-41, 47-48, 51-52, 95-96` |
| `backend/src/routes/catalog-cart.routes.mjs` | 98.65% | 92.21% | 100.00% | `177-181` |
| `backend/src/routes/identity.routes.mjs` | 76.57% | 85.71% | 57.89% | `134-187, 237-257, 326-364, 469-727` *(Cognito OTP & Supabase Storage)* |
| `backend/src/routes/media-jobs.routes.mjs` | 100.00% | 100.00% | 100.00% | — |
| `backend/src/routes/stylist.routes.mjs` | 96.13% | 81.05% | 96.77% | `29-31, 34-36, 92-94, 278-281, 318-319` |
| `backend/src/server.mjs` | 90.00% | 74.56% | 82.61% | `62-63, 78-79, 86-89, 107-113, 187-188, 278-288, 307-308, 321-330` |
| `data/catalog.mjs` | 100.00% | 81.58% | 100.00% | — |
| `shared/contracts/index.mjs` | 93.07% | 77.78% | 78.57% | `45-46, 48-49, 51-53` |
| `shared/contracts/mannequin.mjs` | 100.00% | 45.83% | 100.00% | — |
| **TỔNG NODE.JS (`all files`)** | **83.62%** | **81.48%** | **84.77%** | *(trước khi tích hợp `cognito.mjs` & Supabase upload là **92.85%** trên bộ core 29 tests)* |

### 2.2. AI Python Microservice (`docs/tuan-15/evidence/tests/python-ai-service-coverage.txt`)

| File / Module (`ai-service/`) | Coverage (`--branch`) | Phần chưa phủ |
| :--- | :---: | :--- |
| `app.py` (FastAPI endpoints & validation) | **86%** | Chỉ còn mã bootstrap `.venv`, đọc `.env`, `uvicorn.run` |
| `viton/images.py` (giải mã, kiểm tra ảnh, chống pixel bomb) | **97%** | Nhánh mask áo do client gửi kèm |
| `viton/schemas.py`, `viton/errors.py`, `hrviton/config.py`, `viton/conditioning.py` | **100%** | — |
| **Toàn bộ `ai-service/`** | **66%** | Thấp nhất `catvton/pipeline.py` (30%) do cần GPU & trọng số thật |

---

## 3. PHÂN TÍCH PHẦN CHƯA ĐƯỢC KIỂM THỬ (UNCOVERED AREAS) & HƯỚNG BỔ SUNG

1. **Nhánh OpenAI & Gemini SSE stream thật trong `llm.mjs`:**
   - *Nguyên nhân:* Test hiện mock `GEMINI_API_KEY` để kiểm tra nhánh Gemini + fallback về `rules.mjs` và test riêng parser SSE (`extractJsonReplyPreview`), chưa mock riêng luồng OpenAI và network chunk stream từ Gemini `:streamGenerateContent`.
   - *Hướng bổ sung:* Thêm 1 test case đặt `OPENAI_API_KEY` (mock `api.openai.com`) và 1 mock `ReadableStream` cho `:streamGenerateContent?alt=sse`.
2. **Adapter PostgreSQL (`store.mjs`), Amazon Cognito SDK (`cognito.mjs`) & Supabase Storage (`identity.routes.mjs`):**
   - *Nguyên nhân:* Bộ automated test chạy với SQLite `:memory:` và local fallback để độc lập mạng/AWS/Supabase và hoàn tất trong ~3.8 giây trên mọi máy CI. Vì vậy các nhánh gọi trực tiếp AWS Cognito (`confirm-email`, `resend-code`, `forgot-password`, `reset-password` — `cognito.mjs` 20.38%) và upload ảnh lên Supabase Storage trong `identity.routes.mjs` (76.57%) chưa chạy qua unit test offline.
   - *Hướng bổ sung:* Đã kiểm chứng kết nối PostgreSQL/Supabase qua `npm.cmd run db:seed` và kiểm thử tay trên Swagger UI / Cognito OTP thật; có thể bổ sung CI job với Docker Postgres và mock `@aws-sdk/client-cognito-identity-provider`.
3. **Suy luận GPU thật (`catvton/pipeline.py`, 30%) & UI Camera trên trình duyệt:**
   - *Nguyên nhân:* Unit test Python & `tests/ai-vision.test.mjs` dùng mô hình giả/upstream giả lập để chạy không cần GPU; `npm.cmd test` không mở camera thật.
   - *Hướng bổ sung:* Đã kết hợp chạy benchmark thực nghiệm trên GPU **AMD RX 9060 XT 16 GB** (`evidence/ai-benchmark/AI_Benchmark_Tri.md`), còn thiếu phép đo riêng trên RTX 3050 6 GB và kiểm thử E2E camera tự động (`npm.cmd run test:e2e`).

# BÁO CÁO KIỂM THỬ TỰ ĐỘNG & ĐỘ PHỦ MÃ NGUỒN (TEST REPORT — TUẦN 15)

**Dự án:** FORME° Studio — Hệ thống Thương mại Điện tử Thời trang tích hợp AI Stylist & Virtual Try-On (SOA)  
**Người tổng hợp (Lead):** Hoàng Lâm Tùng *(tổng hợp kết quả từ Lợi, Thành, Trí, Tường)*  
**Lệnh thực thi chính:** `node --test --experimental-test-coverage tests/*.test.mjs` · `node --test tests/security.test.mjs` · `python -m unittest discover -s ai-service -p "test_*.py"`  
**Thư mục log gốc:** `docs/tuan-15/evidence/tests/` & `docs/tuan-15/evidence/perf/`

---

## 1. TỔNG HỢP KẾT QUẢ KIỂM THỬ THEO NHÓM (ĐÃ HỢP NHẤT ĐẦY ĐỦ)

| Nhóm kiểm thử | Nguồn / Bộ test | Số lượng | Pass | Fail | Skipped | Thời gian | Log bằng chứng & Ghi chú |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Functional & Unit (Stylist Rules)** | `tests/demo.test.mjs` (`stylist queries`) | 1 *(20 kịch bản)* | 1 | 0 | 0 | 32.6 ms | Phủ 20 câu hỏi tiếng Việt, size, màu, followup, faceShape |
| **Integration (Guest, Cart, Checkout, v1→v2)** | `tests/checkout.test.mjs` + `tests/demo.test.mjs` + `tests/soa.test.mjs` | 8 | 8 | 0 | 0 | ~1.62 s | Checkout atomic, tồn kho động, combo 5%, `v1→v2`, 5 SOA services |
| **AI Vision & Job Isolation** | `tests/ai-vision.test.mjs` (VITON-HD / HR-VITON) | 11 | 11 | 0 | 0 | 1.25 s | Upstream giả lập, 202 async, cache TTL, queue/quota, guest→user |
| **Media/Jobs Ownership & Quotas** | `tests/media-jobs.test.mjs` *(Nguyễn Phúc Thành)* | 8 *(7 ca con)* | 8 | 0 | 0 | 1.94 s | IDOR Media/Jobs/Try-ons `404`, `413 BODY_LIMIT`, `422`, `429 RATE_LIMIT` |
| **TỔNG NODE.JS CORE + MEDIA SUITE** | `node-tests-coverage.txt` | **29** | **29** | **0** | **0** | **2.25 s** | **100% PASS — Line 92.85% · Branch 80.23% · Funcs 89.70%** |
| **Security Suite chuyên sâu (IDOR/Auth/CSRF)** | `tests/security.test.mjs` *(Doãn Duy Lợi)* | **9** | **9** | **0** | **0** | **~1.80 s** | Log: `security-test-log.txt` — Auth, RBAC `403`, IDOR `404`, CSRF `403`, SQLi, TTL 24h, `429` |
| **Gateway AI Resilience** | `tests/ai-gateway-resilience.test.mjs` *(An Đức Minh Trí)* | **7** | **7** | **0** | **0** | **0.34 s** | Log: `ai-gateway-resilience-test.txt` — Timeout/offline → `503`, AI 4xx → `422`, không fallback ảnh giả |
| **AI Python Microservice** | `ai-service/test_*.py` *(An Đức Minh Trí)* | **42** | **42** | **0** | **0** | **3.70 s** | Log: `python-ai-service-tests.txt` — 24 `test_app` + 12 `test_hrviton` + 6 `test_catvton`; MIME giả, pixel bomb, 503 an toàn |
| **Performance / Load Test (Backend)** | `scripts/load-test.mjs` *(Nguyễn Phúc Thành)* | **9 lượt × 30s** | **183.402 req** | **0 lỗi** | **0** | **~5 phút** | Log: `evidence/perf/backend/` — 10/25/50 VUs; 0 network/5xx/429; Backoff giảm 82,19% polling |
| **Frontend Production Build & E2E Smoke** | `npm.cmd run build` + browser smoke | 2 | 2 | 0 | 0 | ~1.6 s | Log: `build.txt` & `evidence/demo/browser-smoke.txt` — 0 lỗi build, 7 ảnh chụp E2E |

---

## 2. BÁO CÁO ĐỘ PHỦ MÃ NGUỒN (CODE COVERAGE)

### 2.1. Backend Node.js (`docs/tuan-15/evidence/tests/node-tests-coverage.txt`)

| File / Module | Line % | Branch % | Funcs % | Uncovered Lines |
| :--- | :---: | :---: | :---: | :--- |
| `backend/src/modules/stylist/llm.mjs` | 86.96% | 46.15% | 75.00% | `48-53, 63, 67-68` |
| `backend/src/modules/stylist/rules.mjs` | 98.68% | 82.58% | 94.74% | `125-126` |
| `backend/src/modules/tryon/client.mjs` | 85.54% | 78.85% | 85.71% | `25-26, 35-36, 47-50, 59-60, 81-82` |
| `backend/src/modules/tryon/jobs.mjs` | 96.17% | 78.99% | 93.10% | `92-95, 98-100, 136-137` |
| `backend/src/modules/tryon/providers.mjs` | 100.00% | 22.22% | 100.00% | — |
| `backend/src/platform/store.mjs` | 84.19% | 72.50% | 80.95% | `29-51, 214-219, 290-291, 376-415` |
| `backend/src/routes/ai-vision.routes.mjs` | 85.95% | 80.85% | 100.00% | `12-18, 22-23, 39-40, 46-47, 50-51, 93-94` |
| `backend/src/routes/catalog-cart.routes.mjs` | 100.00% | 95.76% | 100.00% | — |
| `backend/src/routes/identity.routes.mjs` | 96.24% | 84.95% | 100.00% | `113-114, 120-121, 141-144` |
| `backend/src/routes/media-jobs.routes.mjs` | 100.00% | 100.00% | 100.00% | — |
| `backend/src/routes/stylist.routes.mjs` | 97.62% | 86.54% | 100.00% | `44-46` |
| `backend/src/server.mjs` | 89.58% | 71.76% | 82.61% | `55-56, 61-62, 76-77, 84-87, 235-238, 244-247, 265-266, 279-288` |
| `data/catalog.mjs` | 100.00% | 100.00% | 100.00% | — |
| `shared/contracts/index.mjs` | 100.00% | 84.85% | 100.00% | — |
| `shared/contracts/mannequin.mjs` | 100.00% | 45.83% | 100.00% | — |
| **TỔNG NODE.JS (`all files`)** | **92.85%** | **80.23%** | **89.70%** | — |

### 2.2. AI Python Microservice (`docs/tuan-15/evidence/tests/python-ai-service-coverage.txt`)

| File / Module (`ai-service/`) | Coverage (`--branch`) | Phần chưa phủ |
| :--- | :---: | :--- |
| `app.py` (FastAPI endpoints & validation) | **79%** | Chỉ còn mã bootstrap `.venv`, đọc `.env`, `uvicorn.run` |
| `viton/images.py` (giải mã, kiểm tra ảnh, chống pixel bomb) | **97%** | Nhánh mask áo do client gửi kèm |
| `viton/schemas.py`, `viton/errors.py`, `hrviton/config.py`, `viton/conditioning.py` | **100%** | — |
| **Toàn bộ `ai-service/`** | **65%** | Thấp nhất `catvton/pipeline.py` (15%) do cần GPU & trọng số thật |

---

## 3. PHÂN TÍCH PHẦN CHƯA ĐƯỢC KIỂM THỬ (UNCOVERED AREAS) & HƯỚNG BỔ SUNG

1. **Nhánh OpenAI fallback trong `llm.mjs` (`48-53, 63, 67-68`):**
   - *Nguyên nhân:* Test hiện mock `GEMINI_API_KEY` để kiểm tra nhánh Gemini + fallback về `rules.mjs`, chưa mock riêng biến `OPENAI_API_KEY`.
   - *Hướng bổ sung:* Thêm 1 test case đặt `OPENAI_API_KEY` (mock `api.openai.com`) để phủ nhánh OpenAI fallback.
2. **Adapter PostgreSQL thực tế trong `store.mjs` (`29-51, 376-415`) & Amazon Cognito live:**
   - *Nguyên nhân:* Bộ automated test chạy với SQLite `:memory:` và local fallback để độc lập mạng và hoàn tất trong ~2–3 giây trên mọi máy CI.
   - *Hướng bổ sung:* Đã kiểm chứng kết nối PostgreSQL/Supabase qua `npm.cmd run db:seed` và kiểm thử tay trên Swagger UI / Cognito OTP thật; có thể bổ sung CI job với Docker Postgres.
3. **Suy luận GPU thật (`catvton/pipeline.py`, 15%) & UI Camera trên trình duyệt:**
   - *Nguyên nhân:* Unit test Python & `tests/ai-vision.test.mjs` dùng mô hình giả/upstream giả lập để chạy không cần GPU; `npm.cmd test` không mở camera thật.
   - *Hướng bổ sung:* Kết hợp chạy benchmark thực nghiệm trên GPU RTX 3050 (`evidence/ai-benchmark/`) và chạy `npm.cmd run test:e2e` (Playwright) trong quy trình nghiệm thu.

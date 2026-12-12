# BÁO CÁO KIỂM THỬ TỰ ĐỘNG & ĐỘ PHỦ MÃ NGUỒN (TEST REPORT — TUẦN 15)

**Dự án:** FORME° Studio — Hệ thống Thương mại Điện tử Thời trang tích hợp AI Stylist & Virtual Try-On (SOA)  
**Người tổng hợp (Lead):** Hoàng Lâm Tùng  
**Lệnh thực thi:** `node --test --experimental-test-coverage tests/*.test.mjs`  
**Log gốc:** `docs/tuan-15/evidence/tests/node-test-coverage.txt`

---

## 1. TỔNG HỢP KẾT QUẢ KIỂM THỬ THEO NHÓM

| Nhóm kiểm thử | Nguồn / Bộ test | Số lượng | Pass | Fail | Skipped | Thời gian | Ghi chú |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **Functional & Unit (Stylist Rules)** | `tests/demo.test.mjs` (`stylist queries`) | 1 *(20 kịch bản)* | 1 | 0 | 0 | 70.7 ms | Phủ 20 câu hỏi tiếng Việt, size, màu, followup, faceShape |
| **Integration (Guest, Cart, Checkout, Try-On)** | `tests/demo.test.mjs` + `tests/soa.test.mjs` | 7 | 7 | 0 | 0 | ~1.50 s | Checkout atomic, tồn kho, combo 5%, merge session, 5 SOA services |
| **AI Vision & Job Isolation** | `tests/ai-vision.test.mjs` (VITON-HD / HR-VITON) | 10 | 10 | 0 | 0 | 1.94 s | Upstream giả lập, 202 async, cache TTL, queue/quota, guest→user |
| **Security & Concurrency (trong SOA suite)** | `Service 01`, `03`, `04` (`soa.test.mjs`) | 2 *(lồng trong suite)* | 2 | 0 | 0 | — | RBAC `403`, Auth `401`, `409 CHAT_BUSY`, `429 RATE_LIMIT`, prompt injection |
| **TỔNG NODE.JS TEST SUITE** | `tests/*.test.mjs` | **20** | **20** | **0** | **0** | **3.09 s** | **100% PASS** |
| **Frontend Production Build** | `npm.cmd run build` (`vite build`) | 1 | 1 | 0 | 0 | ~1.6 s | 0 lỗi build |
| **Security Suite chuyên sâu** | `tests/security.test.mjs` *(Doãn Duy Lợi)* | *(Chờ ghép)* | — | — | — | — | Bổ sung số liệu khi Lợi hoàn tất file `security.test.mjs` |
| **Performance / Load Test** | `scripts/load-test.mjs` *(Nguyễn Phúc Thành)* | *(Chờ ghép)* | — | — | — | — | Bổ sung p50/p95, throughput, error rate từ Thành |
| **AI Python Microservice** | `ai-service/test_*.py` *(An Đức Minh Trí)* | 46 | 46 | 0 | 0 | 4.2 s | Coverage nhánh 65% toàn ai-service, `app.py` 80%, `viton/images.py` 97%; MIME giả, pixel bomb, nhiều người/thiếu mặt, lỗi model không lộ chi tiết. Chi tiết: [AI_Python_Tests_Tri.md](evidence/tests/AI_Python_Tests_Tri.md) |
| **Gateway AI Resilience & Model Lifecycle** | `tests/ai-gateway-resilience.test.mjs`, `tests/ai-engines.test.mjs` *(An Đức Minh Trí)* | 11 | 11 | 0 | 0 | 0.48 s | Timeout/mất kết nối → 503, AI 400/422 → 422, AI 5xx → 503, không fallback ảnh giả; CatVTON mặc định, HR-VITON/VITON-HD chọn lại được |

---

## 2. BÁO CÁO ĐỘ PHỦ MÃ NGUỒN (CODE COVERAGE)

Đo trực tiếp bằng `node --test --experimental-test-coverage tests/*.test.mjs`:

| File / Module | Line % | Branch % | Funcs % | Uncovered Lines |
| :--- | :---: | :---: | :---: | :--- |
| `backend/src/modules/stylist/llm.mjs` | 86.96% | 46.15% | 75.00% | `48-53, 63, 67-68` |
| `backend/src/modules/stylist/rules.mjs` | 98.68% | 82.32% | 94.74% | `125-126` |
| `backend/src/modules/tryon/client.mjs` | 85.54% | 78.85% | 85.71% | `25-26, 35-36, 47-50, 59-60, 81-82` |
| `backend/src/modules/tryon/jobs.mjs` | 94.04% | 65.57% | 93.10% | `23-27, 92-95, 98-100, 136-137` |
| `backend/src/modules/tryon/providers.mjs` | 100.00% | 22.22% | 100.00% | — |
| `backend/src/platform/store.mjs` | 83.42% | 77.42% | 80.56% | `29-51, 243-244, 319-358` |
| `backend/src/routes/ai-vision.routes.mjs` | 90.48% | 82.76% | 100.00% | `14-15, 31-32, 38-39, 42-43, 80-81` |
| `backend/src/routes/catalog-cart.routes.mjs` | 98.97% | 95.83% | 100.00% | `73-74` |
| `backend/src/routes/identity.routes.mjs` | 96.24% | 84.95% | 100.00% | `113-114, 120-121, 141-144` |
| `backend/src/routes/media-jobs.routes.mjs` | 100.00% | 100.00% | 100.00% | — |
| `backend/src/routes/stylist.routes.mjs` | 97.62% | 86.79% | 100.00% | `44-46` |
| `backend/src/server.mjs` | 87.80% | 67.90% | 82.61% | `55-56, 61-62, 75-76, 83-86, 190-194, 234-237, 243-246, 264-265, 278-287` |
| `data/catalog.mjs` | 100.00% | 100.00% | 100.00% | — |
| `shared/contracts/index.mjs` | 100.00% | 84.85% | 100.00% | — |
| `shared/contracts/mannequin.mjs` | 100.00% | 13.89% | 100.00% | — |
| **TỔNG TOÀN BỘ (`all files`)** | **92.34%** | **77.65%** | **89.81%** | — |

---

## 3. PHÂN TÍCH PHẦN CHƯA ĐƯỢC KIỂM THỬ (UNCOVERED AREAS) & HƯỚNG BỔ SUNG

1. **Nhánh OpenAI fallback trong `llm.mjs` (`48-53, 63, 67-68`):**
   - *Nguyên nhân:* Test hiện mock `GEMINI_API_KEY` để kiểm tra nhánh Gemini + fallback về `rules.mjs`, chưa mock riêng biến `OPENAI_API_KEY`.
   - *Hướng bổ sung:* Thêm 1 test case đặt `OPENAI_API_KEY` (mock `api.openai.com`) để phủ nhánh OpenAI fallback.
2. **Adapter PostgreSQL thực tế trong `store.mjs` (`29-51, 319-358`):**
   - *Nguyên nhân:* Bộ automated test chạy với SQLite `:memory:` để độc lập mạng và hoàn tất trong ~3s.
   - *Hướng bổ sung:* Đã kiểm chứng kết nối PostgreSQL/Supabase qua `npm.cmd run db:seed` và test tay trên Swagger UI; có thể bổ sung integration job trên CI với Docker Postgres.
3. **Suy luận GPU thật (VITON-HD / CatVTON / HR-VITON) & UI Camera trình duyệt:**
   - *Nguyên nhân:* `tests/ai-vision.test.mjs` dùng upstream giả lập để chạy được trên máy không có GPU/CUDA; `npm.cmd test` không chạy trình duyệt thật.
   - *Hướng bổ sung:* Kết hợp chạy `ai-service/test_app.py` trên máy có GPU và chạy `npm.cmd run test:browser` (Playwright) trong quy trình nghiệm thu.

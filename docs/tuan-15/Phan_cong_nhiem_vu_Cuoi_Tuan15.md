# PHÂN CÔNG NHIỆM VỤ CUỐI CÙNG — TUẦN 15 (FINAL DEFENSE)

**Dự án:** FORME° Studio — Hệ thống TMĐT Thời trang SOA + AI Stylist & Virtual Try-On  
**Căn cứ yêu cầu:** `SOA-report-T15.pdf` (A.1–A.5, B, C, D, E) & `docs/tuan-15/Phan_cong_nhiem_vu_Report_Tuan15.md`  
**Nhánh điều phối nhiệm vụ:** `docs/tuan-15-nhiem-vu-cuoi`  
**Ngày chốt rà soát:** 21/12/2026

> **Mục tiêu đợt cuối:** Khắc phục triệt để **2 hạng mục giảng viên đã nhắc trực tiếp** (**Monitoring** và **Tiêu chuẩn sinh test**), vá các **lỗ hổng kỹ thuật/quy trình** còn thiếu và **đồng bộ 100% số liệu** giữa code, log bằng chứng, báo cáo `.md`, file nộp `.docx/.pptx` và Git tag trước giờ bảo vệ.

---

## 1. TỔNG HỢP CÁC ĐIỂM CÒN THIẾU (ĐÃ ĐỐI CHIẾU MÃ NGUỒN & TÀI LIỆU)

### 1.1. Hai hạng mục lớn giảng viên đã chỉ ra
1. **Thiếu Monitoring / Observability (Mục A.3)**
   - `GET /api/health` trong `backend/src/server.mjs` (dòng 224) hiện chỉ trả cứng `{ "status": "ok" }`, chưa kiểm tra kết nối DB/AI, latency, memory hay uptime.
   - Chưa có endpoint `/api/metrics` (JSON/Prometheus) theo dõi: số request, latency p50/p95, tỷ lệ lỗi `4xx/5xx/429`, lưu lượng **`v1` vs `v2`**, trạng thái `sweep()` và Try-On cache hit/miss.
   - Chưa có **structured access log** cho từng request (hiện mới `console.error(requestId, error)` khi lỗi `5xx`) và **chưa trả header `X-Request-Id`** trên response.
   - Chưa có ngưỡng cảnh báo (Alerting rules), cấu hình Prometheus/Grafana mẫu và Incident Runbook gắn với metric.
2. **Thiếu Tiêu chuẩn sinh test / Test Design Methodology (Mục A.1)**
   - `docs/tuan-15/Test_Report.md` mới chỉ thống kê Pass/Fail, % coverage và danh sách dòng chưa phủ.
   - Chưa có tài liệu quy định cách sinh test case có hệ thống: **Equivalence Partitioning, Boundary Value Analysis, Decision Table, State Transition, Error Guessing / Negative / Security, Contract-based (từ OpenAPI)**, quy ước `TC-<MODULE>-<TYPE>-<NNN>`, **Ma trận truy vết yêu cầu (RTM)** và **Entry/Exit Criteria**.

### 1.2. Các điểm thiếu kỹ thuật & quy trình khác
| # | Hạng mục còn thiếu | Thực trạng hiện tại trong repo | Mục tiêu xử lý |
| :-: | :--- | :--- | :--- |
| 1 | **Git working tree chưa sạch & tag `v1.0.0` lỗi thời** | Tag `v1.0.0` ở `4fe10e6`; `HEAD` ở `0cc7014`; hiện có 32 file modified + file untracked (`api/`, `vercel.json`, `background.mjs`, `tests/vercel-tunnel.test.mjs`, cập nhật `ai-service/` & `ai-benchmark/`). | Chốt PR rõ ràng, dọn sạch `main`, gắn tag cuối mới (`v1.0.1` hoặc `v1.1.0`). |
| 2 | **Chưa có CI/CD tự động** | Không có `.github/workflows/`. | Tạo CI workflow chạy `openapi:export`, Node tests + coverage, frontend build, Python AI tests. |
| 3 | **Chưa đo/log lưu lượng `v1` vs `v2`** | `Lifecycle_Plan.md` ghi theo dõi consumer còn gọi `v1` ở T-30 ngày nhưng code chưa đếm. | Thêm metric `api_version_requests_total{version}` + log `apiVersion`. |
| 4 | **Thiếu `X-Request-Id` & `Content-Security-Policy`** | `server.mjs` chỉ trả `requestId` khi có lỗi, chưa có CSP header. | Bổ sung `X-Request-Id` cho mọi response & CSP an toàn cho SPA/Swagger. |
| 5 | **Giới hạn Performance Evidence** | Load test mới chạy 1 lần/cấu hình trên SQLite `:memory:` loopback; chưa lặp ≥3 lần, chưa đo PostgreSQL, chưa đo overhead `/api/metrics`. Frontend vẫn poll 1s cố định. | Lặp ≥3 lần (có median/dispersion), đo overhead monitoring, thử đối chứng PostgreSQL Docker (nếu sẵn). |
| 6 | **Hạn chế AI Vision đang mở** | CatVTON chưa chặn ảnh nhiều người; nhánh sửa timeout >300s (`asyncJobs` + `vercel-tunnel`) đang nằm dở chưa commit sạch; chưa có log RTX 3050 6GB và điểm SSIM/FID/CLIP của CatVTON. | Chốt code `asyncJobs`, thêm metrics `/health` FastAPI, ghi nhận trung thực giới hạn còn lại. |
| 7 | **`CHANGELOG.md` & Postman chưa khớp OpenAPI** | OpenAPI thực tế là **45 paths / 53 operations**; `CHANGELOG.md` còn ghi `42 paths / 48 operations`; Postman Collection mới có **29 requests**. | Đồng bộ lại `CHANGELOG.md`, xuất lại `openapi.json`, bổ sung request Monitoring + endpoint mới vào Postman. |

### 1.3. Lệch số liệu giữa các tài liệu nộp bài (phải đồng bộ 100%)
- **Node.js tests & coverage:** `evidence/tests/node-tests-coverage.txt` ghi **54/54 PASS · 85.46% line / 81.38% branch / 87.75% funcs** (có `postgres-store.test.mjs`), nhưng `Test_Report.md`, `Bao_cao_cuoi_ky.md`, `Bao_cao_tien_do_Tuan15.md` vẫn ghi **53/53 · 83.62%**. File `tests/vercel-tunnel.test.mjs` chưa được chạy vào báo cáo coverage.
- **Python AI tests:** `README.md` ghi **57 test cases**; `Test_Report.md`, `Bao_cao_cuoi_ky.md`, `AI_Python_Tests_Tri.md` ghi **46/46**; `Kich_ban_Demo_Final_Defense.md` dòng 11 vẫn ghi cũ **42/42**.
- **Ghi chú lỗi thời về AI Benchmark:** `Kich_ban_Demo_Final_Defense.md` dòng 11 vẫn ghi *"nếu chưa có `evidence/ai-benchmark/` thì trình bày trung thực"* dù đã có kết quả đo RX 9060 XT 16 GB.
- **Thư mục `docs/tuan-15/Nop_Bao_Cao_Tuan15/`:** Các file `.docx` (`01..06`, ngày 12/15) cũ hơn file `.md` gốc (ngày 12/16) và chưa có bản `.docx` cho Monitoring, Tiêu chuẩn sinh test, Kịch bản Demo.
- **Thống kê Git:** `Bao_cao_cuoi_ky.md` mới tính tới PR #49 (`4fe10e6`, 206 commits).

---

## 2. NHIỆM VỤ CHI TIẾT CỦA TỪNG THÀNH VIÊN (5 NGƯỜI)

Quy tắc chung: Mỗi người tạo nhánh riêng từ `main` (hoặc tiếp tục nhánh phân hệ mình), **chỉ sửa file thuộc phạm vi được giao** để tránh xung đột merge.

---

### 2.1. Doãn Duy Lợi — *Lead Monitoring / Observability, Security & Ops*
> **Trọng tâm:** Hoàn thiện dứt điểm **hạng mục thiếu #1 (Monitoring)** và các cải tiến bảo mật nhỏ.

**Nhánh gợi ý:** `feat/tuan-15-monitoring` (từ `main`)

**File phụ trách:**
- Tạo mới: `backend/src/platform/metrics.mjs`
- Sửa: `backend/src/server.mjs`, `backend/src/platform/store.mjs` *(chỉ thêm hàm ping DB nếu cần)*
- Tạo mới: `tests/monitoring.test.mjs`
- Tạo mới: `docs/tuan-15/Monitoring_Observability.md`
- Cập nhật: `docs/api/01-identity-profile.json`, `docs/tuan-15/Security_Review.md`, `docs/tuan-15/Lifecycle_Plan.md` *(§4)*

**Chi tiết công việc:**
1. **Nâng cấp Health Check & Readiness (`backend/src/server.mjs`):**
   - Giữ `GET /api/health` nhẹ phục vụ liveness (`{ status: 'ok', uptimeSec, version }`).
   - Thêm `GET /api/health/ready` kiểm tra phụ thuộc thật:
     - Ping DB (`SELECT 1`) → trả `db: { status: 'ok' | 'down', latencyMs }`.
     - Kiểm tra AI service (gọi `modelStatus()`, timeout ngắn) → `ai: { status: 'ok' | 'degraded' | 'down', engine, ready, queueLength? }`.
     - Kèm `memory: { rssMb, heapUsedMb }`, `cognitoEnabled`, `uptimeSec`, `version`.
     - Trả HTTP `200` khi DB sống (kể cả AI down thì `status: 'degraded'` — chứng minh lỗi AI không làm chết Shop); trả `503` khi DB down.
2. **Xây dựng bộ thu thập Metrics (`backend/src/platform/metrics.mjs`):**
   - Zero-dependency, in-memory (dùng Map + fixed histogram buckets: `10, 25, 50, 100, 250, 500, 1000, 5000` ms).
   - Chuẩn hóa route label (ví dụ `/api/orders/abc` → `/api/orders/:id`, `/api/jobs/xyz` → `/api/jobs/:id`, `/api/media/xyz` → `/api/media/:id`) để tránh nổ cardinality.
   - Thu thập tối thiểu:
     - `http_requests_total{method, route, status}`
     - `http_request_duration_ms` (count, sum, avg, p50, p95, max, buckets)
     - `http_errors_total{code}` (tách rõ `429`, `401`, `403`, `404`, `5xx`)
     - `api_version_requests_total{version}` (đếm **`v1`** vs **`v2`** cho Orders API)
     - `sweep_runs_total`, `sweep_last_run_at`, `sweep_deleted_rows`
     - `tryon_cache_hit_total`, `tryon_cache_miss_total`, `tryon_jobs_total{status}` *(nối hook nhẹ từ `ai-vision.routes.mjs` / `jobs.mjs` sau khi thống nhất với Trí)*
   - Expose `GET /api/metrics`:
     - Mặc định trả text chuẩn **Prometheus (`text/plain; version=0.0.4`)**; hỗ trợ `?format=json` để dễ demo trên trình duyệt/Swagger.
     - **Bảo mật bắt buộc:** Chỉ cho phép **Admin session** (`s.user?.role === 'admin'`) hoặc header `X-Metrics-Token` khớp `process.env.METRICS_TOKEN`; Guest/Member trả `403 FORBIDDEN`.
3. **Structured Access Logging, `X-Request-Id` & CSP (`backend/src/server.mjs`):**
   - Gắn `res.setHeader('X-Request-Id', requestId)` cho **mọi** response (cả thành công và lỗi).
   - Khi `res.on('finish')` và `process.env.LOG_REQUESTS === '1'`, ghi 1 dòng JSON ra stdout: `{ ts, level, requestId, method, route, status, durationMs, apiVersion, errorCode }`. **Tuyệt đối không log** cookie, password, token, email, hay body ảnh.
   - Bổ sung header `Content-Security-Policy` cơ bản (đảm bảo không chặn Vite dev, font nội bộ, ảnh sản phẩm và Swagger UI).
4. **Tài liệu `docs/tuan-15/Monitoring_Observability.md`:**
   - Sơ đồ luồng observability (Request → `X-Request-Id` → Structured Log + Metrics Collector → `/api/metrics` / `/api/health/ready` → Prometheus/Grafana).
   - Bảng SLI/SLO & **Alerting Rules** (ví dụ: `5xx rate > 1%`, `p95 Read > 200ms`, `db down`, `ai down`, `429 spike`, `v1 traffic > 0` khi gần Sunset).
   - Mẫu cấu hình `prometheus.yml` scrape `/api/metrics`.
   - **Incident Runbook** cho 4 sự cố: (1) DB mất kết nối, (2) AI timeout/OOM, (3) Bão rate-limit `429`, (4) Cognito OTP/JWT lỗi.
5. **Kiểm thử tự động `tests/monitoring.test.mjs` & OpenAPI:**
   - Test `GET /api/health` (`200`), `GET /api/health/ready` (`200` khi DB sống, `degraded` khi AI tắt).
   - Test `GET /api/metrics` (`403` Guest/Member, `200` Admin, `200` với `X-Metrics-Token`, đúng format Prometheus & JSON, tăng counter sau khi gọi API, đếm đúng `v1` vs `v2`, không chứa secret/cookie).
   - Test `X-Request-Id` có mặt trên cả `200` và `4xx/5xx`, có `Content-Security-Policy`.
   - Cập nhật `docs/api/01-identity-profile.json`, `Security_Review.md`, `Lifecycle_Plan.md` §4.

**Kiểm tra hoàn thành (DoD):**
- [ ] `node --test tests/monitoring.test.mjs tests/security.test.mjs` — PASS 100%.
- [ ] Demo live được: gọi `/api/v1/orders` & `/api/v2/orders` → gọi `/api/metrics?format=json` (bằng Admin) thấy bộ đếm tăng & latency p50/p95 thật.
- [ ] Có `docs/tuan-15/Monitoring_Observability.md` đủ SLI/SLO, Alerting, Prometheus mẫu & Runbook.

---

### 2.2. Hoàng Lâm Tùng — *Lead Tiêu chuẩn sinh test, Automated Test Report & CI*
> **Trọng tâm:** Hoàn thiện dứt điểm **hạng mục thiếu #2 (Tiêu chuẩn sinh test)**, dựng CI và chốt lại toàn bộ số liệu Test Report.

**Nhánh gợi ý:** `feat/tuan-15-test-standards-ci` (từ `main`)

**File phụ trách:**
- Tạo mới: `docs/tuan-15/Test_Generation_Standards.md`
- Tạo mới: `.github/workflows/ci.yml`
- Cập nhật *(sau khi Lợi & Trí merge)*: `docs/tuan-15/Test_Report.md`, `docs/tuan-15/evidence/tests/node-tests-coverage.txt`
- *(Tùy chọn)* Bổ sung mock test OpenAI/Gemini SSE stream trong `tests/soa.test.mjs` hoặc `tests/stylist-llm.test.mjs` để nâng coverage `llm.mjs` (>67.56%).

**Chi tiết công việc:**
1. **Soạn `docs/tuan-15/Test_Generation_Standards.md`:**
   - **Quy trình 6 bước sinh test case** từ hợp đồng OpenAPI: Đọc spec → Xác định Actor/Precondition → Chọn kỹ thuật thiết kế test → Đặt mã `TC-<MODULE>-<TYPE>-<NNN>` → Viết test theo chuẩn **AAA (Arrange–Act–Assert)** → Cập nhật RTM & kiểm tra coverage.
   - **6 kỹ thuật sinh test chuẩn kèm ví dụ thực tế của dự án:**
     1. *Equivalence Partitioning (Phân vùng tương đương):* input hợp lệ/lỗi của Search, Stylist chat, Profile, định dạng ảnh.
     2. *Boundary Value Analysis (Phân tích giá trị biên):* payload `7.000.000` bytes (`413`), upload lần `12` vs `13` (`429`), avatar+try-on lần `35` vs `36` (`429`), chiều cao `145–190 cm`, mật khẩu `8–128` ký tự, CatVTON `1–3` vs `4` món (`422`), pixel bomb `25 MP`.
     3. *Decision Table (Bảng quyết định):* tổ hợp slot `validateAndOrderOutfit` (`top/bottom/outer/dress`), điều kiện giảm giá **combo 5%** (`≥2` danh mục), ma trận phân quyền **RBAC × Endpoint**.
     4. *State Transition (Chuyển đổi trạng thái):* Job (`queued → processing → completed | failed | expired`), Order (`pending_payment/confirmed → shipped → delivered | cancelled` hoàn kho).
     5. *Error Guessing & Security Negative:* IDOR, CSRF sai `Origin`, SQLi, Prompt Injection Stylist, MIME giả, AI timeout/5xx/sai modelVersion.
     6. *Contract-based Testing (từ OpenAPI):* mã HTTP, schema `ErrorResponse { code, message, requestId }`, header `Deprecation`/`Sunset`/`Link`/`Location`/`X-API-Version`/`X-Request-Id`.
   - **Ma trận truy vết yêu cầu (RTM):** nối từ `SOA-report-T15.pdf` (`A.1..A.4`) + 5 phân hệ OpenAPI (`01..05`) → file test → tên test case → trạng thái PASS/FAIL.
   - **Entry Criteria / Exit Criteria & Defect Severity:** định nghĩa rõ điều kiện bắt đầu test, ngưỡng bắt buộc trước release (100% pass, `0` lỗi Critical/High Security, line coverage Node `≥ 80%`, OpenAPI export + frontend build pass) và quy ước chạy regression.
   - **Mục sinh test cho endpoint mới (template):** minh họa áp dụng tiêu chuẩn này để sinh bộ test cho `/api/health/ready` và `/api/metrics`.
2. **Tạo `.github/workflows/ci.yml`:**
   - Trigger: `push` và `pull_request` vào `main`.
   - Job `node-qa` (Node 24): `npm ci` → `npm run openapi:export` → `node --test --experimental-test-coverage tests/*.test.mjs` → `npm run build`.
   - Job `python-ai-qa` (Python 3.12): cài `ai-service/requirements-dev.txt` → `VTON_ENGINE=viton-hd python -m unittest discover -s ai-service -p "test_*.py"`.
3. **Chốt lại `Test_Report.md` & raw coverage log (sau khi Lợi + Trí merge):**
   - Chạy lại toàn bộ `node --test --experimental-test-coverage tests/*.test.mjs` (bao gồm `postgres-store.test.mjs`, `vercel-tunnel.test.mjs`, `monitoring.test.mjs`).
   - Ghi đè `docs/tuan-15/evidence/tests/node-tests-coverage.txt`.
   - Cập nhật `docs/tuan-15/Test_Report.md`: **xóa sạch lệch `53/54` và `42/46/57`**, ghép số Python AI mới nhất từ Trí, bổ sung link tới `Test_Generation_Standards.md` và cập nhật bảng Uncovered Areas.

**Kiểm tra hoàn thành (DoD):**
- [ ] Có `docs/tuan-15/Test_Generation_Standards.md` đầy đủ 6 kỹ thuật, RTM, Entry/Exit Criteria.
- [ ] Có `.github/workflows/ci.yml` đúng cú pháp YAML.
- [ ] `Test_Report.md` khớp 100% từng con số với `node-tests-coverage.txt` và log Python AI của Trí.

---

### 2.3. An Đức Minh Trí — *Lead AI Vision Monitoring, Python Tests & Chốt nhánh AI*
**Nhánh gợi ý:** `feat/tuan-15-ai-final` (từ `main`)

**File phụ trách:**
- `ai-service/app.py`, `ai-service/catvton/config.py`, `ai-service/catvton/pipeline.py`, `ai-service/test_app.py`, `ai-service/test_catvton.py`
- `backend/src/modules/tryon/client.mjs`, `backend/src/modules/tryon/jobs.mjs`, `backend/src/routes/ai-vision.routes.mjs`, `api/index.mjs`, `backend/src/platform/background.mjs`, `vercel.json`, `.vercelignore`
- `tests/vercel-tunnel.test.mjs`
- `docs/api/05-ai-vision.json`
- `docs/tuan-15/evidence/tests/AI_Python_Tests_Tri.md`, `python-ai-service-tests.txt`, `python-ai-service-coverage.txt`

**Chi tiết công việc:**
1. **Chốt sạch phần `ai-service/` + `vercel-tunnel` đang modified/untracked:**
   - Rà soát và đưa toàn bộ thay đổi `asyncJobs` (xử lý dứt điểm lỗi timeout >300s của Node `fetch`), `api/index.mjs`, `background.mjs`, `tests/vercel-tunnel.test.mjs` vào PR sạch sẽ, không lẫn file thừa.
   - Đảm bảo không làm vỡ các test cũ (`ai-engines`, `ai-gateway-resilience`, `ai-vision`).
2. **Bổ sung Monitoring cho AI Microservice (`ai-service/app.py`):**
   - Mở rộng `/health` và `/api/health` trả thêm: `uptimeSec`, `jobsQueued`, `jobsRunning`, `jobsCompleted`, `jobsFailed`, `lastError` *(chỉ mã lỗi/thông điệp an toàn, không traceback)*, `gpuMemoryAllocatedMb` (`null` nếu CPU).
   - Ghi structured JSON log khi job AI bắt đầu và kết thúc: `{ ts, event, jobId, engine, slots, durationMs, status, errorCode }`.
   - Cập nhật `docs/api/05-ai-vision.json` cho các endpoint async jobs & các trường `/health` mới; thông báo Lợi format JSON `/health` để Gateway `/api/health/ready` đọc trực tiếp.
3. **Thống nhất dứt điểm số lượng Python Tests (`42` vs `46` vs `57`) & chạy lại Coverage:**
   - Chạy lại sau khi hoàn tất `test_app.py` và `test_catvton.py`:
     ```powershell
     $env:VTON_ENGINE='viton-hd'
     .\.venv\Scripts\python.exe -m unittest discover -s ai-service -p "test_*.py" -v
     cd ai-service
     ..\.venv\Scripts\python.exe -m coverage run --branch --source=. --omit="test_*.py" -m unittest discover -p "test_*.py"
     ..\.venv\Scripts\python.exe -m coverage report -m --sort=cover
     cd ..
     ```
   - Lưu raw log mới vào `docs/tuan-15/evidence/tests/python-ai-service-tests.txt` và `python-ai-service-coverage.txt`.
   - Ghi **1 bảng phân tách rõ ràng** trong `AI_Python_Tests_Tri.md` (ví dụ: bao nhiêu test trong `ai-service/`, bao nhiêu test trong `scripts/hrviton/` nếu muốn nhắc tới) để Tùng & Tường cập nhật đồng bộ.
   - Chạy kiểm tra: `node --test tests/vercel-tunnel.test.mjs tests/ai-gateway-resilience.test.mjs tests/ai-engines.test.mjs tests/ai-vision.test.mjs`.
4. **Đánh giá hạn chế CatVTON nhiều người & benchmark:**
   - Nếu kịp: thêm bước đếm người ở Bước 1 cho CatVTON + unit test chặn ảnh nhiều người.
   - Nếu không kịp: ghi rõ **giới hạn & rủi ro** trong `AI_Python_Tests_Tri.md` và `Tong_ket_AI_Van_dap_Tri.md`, giữ trung thực phạm vi số đo **RX 9060 XT 16 GB** (và ghi rõ chưa đo RTX 3050 6 GB / chưa có SSIM-FID của CatVTON).

**Kiểm tra hoàn thành (DoD):**
- [ ] AI `/health` trả metrics vận hành + structured log khi chạy job.
- [ ] Python unit tests + coverage + `vercel-tunnel.test.mjs` PASS 100%, có raw log mới nhất và **1 con số duy nhất**.
- [ ] PR sạch phần `ai-service/` + `tryon/` + `05-ai-vision.json` sẵn sàng merge vào `main`.

---

### 2.4. Nguyễn Phúc Thành — *Lead Performance Evidence & Điều phối Demo*
**Nhánh gợi ý:** `feat/tuan-15-perf-demo-final` (từ `main`)

**File phụ trách:**
- Sửa: `scripts/load-test.mjs`
- Bổ sung raw log: `docs/tuan-15/evidence/perf/` *(repeated runs / postgres nếu chạy được)*
- Cập nhật: `docs/tuan-15/Performance_Evidence.md`
- Cập nhật: `docs/tuan-15/Kich_ban_Demo_Final_Defense.md`
- *(Tùy chọn)* Chạy lại `npm.cmd run test:e2e` xuất ảnh/video dự phòng cho bản cuối.

**Chi tiết công việc:**
1. **Củng cố Performance Evidence (`scripts/load-test.mjs` & `Performance_Evidence.md`):**
   - Thêm tùy chọn lặp nhiều lần (ví dụ `--runs 3`) tính **median / min / max** để khắc phục hạn chế *"chỉ chạy 1 lượt"*.
   - Ghi nhận **memory (RSS/Heap)** và bổ sung workload đo nhanh **overhead của `/api/health/ready` và `/api/metrics?format=json`** (sau khi Lợi merge) để chứng minh Monitoring không làm chậm API chính.
   - Nếu máy có Docker: chạy thêm 1 đợt đối chứng với **PostgreSQL local** (`docker compose up -d`, 10/25 VUs, 30s) và lưu vào `docs/tuan-15/evidence/perf/postgres/`. Nếu không có Docker, giữ số SQLite lặp 3 lần và nêu rõ giới hạn.
   - Giữ ghi chú minh bạch về thí nghiệm polling backoff `100–1600ms` (giảm `82.19%` GET) so với polling `1s` hiện tại của frontend.
2. **Sửa lỗi thông tin cũ & nâng cấp `docs/tuan-15/Kich_ban_Demo_Final_Defense.md`:**
   - **Sửa ngay dòng 11:** bỏ số cũ `42/42 PASS` (cập nhật đúng con số Trí chốt) và bỏ câu *"nếu chưa có `evidence/ai-benchmark/`"*.
   - **Bổ sung 2 phần demo mới** (giữ tổng thời lượng **10–12 phút**):
     - **Monitoring Live (~1 phút — Lợi):** gọi vài request → mở `X-Request-Id` trên header → gọi `GET /api/health/ready` & `GET /api/metrics?format=json` (bằng Admin) thấy bộ đếm request, p50/p95 và `v1` vs `v2`.
     - **Tiêu chuẩn sinh test (~1 phút — Tùng):** mở `Test_Generation_Standards.md` trình bày 1 ví dụ Boundary Value + Decision Table + RTM rồi chạy live test + coverage.
3. **Chủ trì diễn tập Demo (Dry-run) cho cả 5 người:**
   - Bấm giờ đúng 10–12 phút, kiểm tra thứ tự chuyển màn hình & lệnh dự phòng khi mất mạng/GPU.
   - Chạy `npm.cmd run test:e2e` (có thể bật `$env:E2E_RECORD_VIDEO='1'`) lưu bằng chứng dự phòng bản cuối nếu có thay đổi UI/route.

**Kiểm tra hoàn thành (DoD):**
- [ ] `Performance_Evidence.md` có kết quả lặp ≥3 lần + overhead Monitoring (và PostgreSQL nếu chạy được).
- [ ] `Kich_ban_Demo_Final_Defense.md` sạch thông tin cũ (`42/42`, benchmark note) và có kịch bản Monitoring + Tiêu chuẩn sinh test.
- [ ] Cả nhóm đã diễn tập trọn 1 lượt.

---

### 2.5. Nguyễn Xuân Tường *(Nhóm trưởng)* — *Lead Final Release, API Docs/Postman & Đồng bộ Hồ sơ Nộp*
**Nhánh gợi ý:** `chore/tuan-15-final-release` (từ `main`, **thực hiện chốt sau khi 4 bạn trên merge xong**)

**File phụ trách:**
- `docs/api/openapi.json` *(xuất lại bằng script)*, `docs/postman/FORME_Studio_API.postman_collection.json`
- `CHANGELOG.md`, `README.md`
- `docs/tuan-15/Lifecycle_Plan.md` *(liên kết metric `v1` vs `v2`)*
- `docs/tuan-15/Bao_cao_cuoi_ky.md`, `docs/tuan-15/Bao_cao_tien_do_Tuan15.md` *(1–2 trang)*
- `docs/tuan-15/Slide_Tuan15_Final_Defense.pptx` *(8–12 slide)*
- Toàn bộ thư mục nộp: `docs/tuan-15/Nop_Bao_Cao_Tuan15/`

**Chi tiết công việc:**
1. **Dọn sạch Git & quản lý merge:**
   - Rà soát PR của **Lợi → Trí → Tùng → Thành**, xử lý conflict (nếu có) và đảm bảo CI (`.github/workflows/ci.yml`) xanh 100%.
   - Không commit `.env`, secret hoặc file nháp cá nhân; kiểm tra `git status` sạch trên `main`.
2. **Đồng bộ OpenAPI, Postman & `CHANGELOG.md`:**
   - Chạy `npm.cmd run openapi:export` sau khi Lợi + Trí merge để cập nhật số paths/operations mới nhất.
   - Cập nhật `docs/postman/FORME_Studio_API.postman_collection.json` (từ 29 requests hiện tại): thêm thư mục **05. Monitoring & Observability** (`GET /api/health`, `GET /api/health/ready`, `GET /api/metrics?format=json` — 403 Guest & 200 Admin) và các endpoint mới còn thiếu (`PATCH /api/orders/:id/cancel`, `POST /api/chat/stream`, `POST /api/admin/products`).
   - Cập nhật `CHANGELOG.md`: sửa lỗi `42 paths / 48 operations` theo đúng OpenAPI mới, bổ sung mục phát hành **`[1.1.0]`** (hoặc **`[1.0.1]`**) gồm Monitoring, Tiêu chuẩn sinh test, CI, Async Jobs/Vercel tunnel.
   - Bổ sung 1 đoạn ngắn ở `Lifecycle_Plan.md` §2.3 kết nối metric `api_version_requests_total{version="v1"}` vào kế hoạch T-30 ngày giám sát deprecation.
3. **Đồng bộ 100% số liệu & Tái xuất bộ nộp `Nop_Bao_Cao_Tuan15/`:**
   - Chạy `git shortlog -sn HEAD` cập nhật thống kê commits/PR mới nhất.
   - Đồng bộ đúng **1 bộ số duy nhất** (Node tests, Node coverage, Python AI tests, OpenAPI paths/ops, Git commits/PRs, Git tag cuối) vào:
     - `README.md`
     - `Bao_cao_cuoi_ky.md`
     - `Bao_cao_tien_do_Tuan15.md` *(giữ gọn 1–2 trang đúng Mục E)*
     - `Slide_Tuan15_Final_Defense.pptx` *(12 slide: Slide 3 thêm Tiêu chuẩn sinh test, Slide 9 thêm Monitoring `/api/metrics` + `X-Request-Id` + Alerting, Slide 11 cập nhật Git stats + tag)*
   - Xuất lại **tất cả** file `.docx` & `.pptx` trong `docs/tuan-15/Nop_Bao_Cao_Tuan15/` từ bản `.md` mới nhất (hiện các file `.docx` ngày 12/15 bị cũ hơn `.md` 12/16), đồng thời bổ sung tài liệu **Monitoring**, **Tiêu chuẩn sinh test**, **Kịch bản Demo** và cập nhật `00_README_Danh_Muc_Nop_Bai.docx`.
4. **Quality Gate cuối & Gắn Git Release Tag:**
   - Chạy đủ 3 lệnh xanh trên `main`:
     ```powershell
     npm.cmd run openapi:export
     npm.cmd test
     npm.cmd run build
     ```
   - Tạo tag mới (**không force-move `v1.0.0`** nếu đã push công khai):
     ```powershell
     git tag -a v1.1.0 -m "Release v1.1.0 — Final Defense (Monitoring, Test Standards, Synced Evidence)"
     git push origin v1.1.0
     ```

**Kiểm tra hoàn thành (DoD):**
- [ ] `git status` sạch trên `main`, tag `v1.1.0` trỏ đúng commit cuối.
- [ ] **0** mâu thuẫn số liệu giữa `README.md`, `CHANGELOG.md`, `Test_Report.md`, `Bao_cao_cuoi_ky.md`, `Bao_cao_tien_do_Tuan15.md`, `Slide` và `Nop_Bao_Cao_Tuan15/`.
- [ ] `Nop_Bao_Cao_Tuan15/` có đầy đủ `.docx`/`.pptx` mới nhất khớp ngày phát hành cuối.

---

## 3. THỨ TỰ PHỐI HỢP (4 ĐỢT)

```text
Đợt 1 (Song song ngay)
 ├── Lợi:  metrics.mjs + /api/health/ready + X-Request-Id + tests/monitoring.test.mjs + Monitoring_Observability.md
 ├── Trí:  Chốt ai-service/ + vercel-tunnel + FastAPI /health metrics + Python tests/coverage log mới
 └── Tùng: Test_Generation_Standards.md + .github/workflows/ci.yml

Đợt 2 (Sau khi Lợi + Trí merge vào main)
 ├── Tùng: Chạy lại full Node test + coverage -> chốt Test_Report.md & node-tests-coverage.txt
 └── Thành: Chạy load test lặp ≥3 lần (+ overhead /api/metrics, PG Docker nếu có) -> Performance_Evidence.md & Kich_ban_Demo_Final_Defense.md

Đợt 3 (Sau khi 4 bạn merge xong)
 └── Tường: openapi:export -> Postman -> CHANGELOG -> README -> Báo cáo cuối kỳ/tiến độ -> Slide -> xuất lại Nop_Bao_Cao_Tuan15/ -> tag v1.1.0

Đợt 4 (Cả 5 người)
 └── Diễn tập bảo vệ 10–12 phút đúng theo Kich_ban_Demo_Final_Defense.md
```

---

## 4. CHECKLIST NGHIỆM THU CUỐI CÙNG (MỤC B, D, E)

- [ ] **Final release:** `main` sạch, CI xanh, tag cuối (`v1.1.0`) đã push, `README.md` + `CHANGELOG.md` khớp thực tế.
- [ ] **Monitoring (Thầy nhắc #1):** `/api/health`, `/api/health/ready`, `/api/metrics` (RBAC), `X-Request-Id`, structured log, `api_version_requests_total{v1,v2}`, `Monitoring_Observability.md` + Runbook + test pass.
- [ ] **Tiêu chuẩn sinh test (Thầy nhắc #2):** `Test_Generation_Standards.md` (6 kỹ thuật, AAA, RTM, Entry/Exit Criteria) + liên kết từ `Test_Report.md`.
- [ ] **Test report & Performance evidence:** Không còn số lệch (`53/54`, `42/46/57`); có raw log mới nhất của Node, Python, Backend load test và AI benchmark.
- [ ] **API docs & DX:** `openapi.json` mới nhất, Swagger `/api/docs`, Postman cập nhật (có nhóm Monitoring), `API_Quickstart_DX.md`.
- [ ] **Lifecycle plan:** `v1 → v2` + metric theo dõi `v1` + AI Model Lifecycle + Ops/Monitoring/Incident.
- [ ] **Báo cáo cuối kỳ, Tiến độ 1–2 trang & Slide 8–12 trang:** Đã đồng bộ 100% và tái xuất vào `docs/tuan-15/Nop_Bao_Cao_Tuan15/`.

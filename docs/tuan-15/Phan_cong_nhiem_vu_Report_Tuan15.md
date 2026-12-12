# PHÂN CÔNG NHIỆM VỤ REPORT TUẦN 15 — BẢO ĐẢM CHẤT LƯỢNG VÀ BẢO VỆ DỰ ÁN (FINAL DEFENSE – GIAI ĐOẠN 2)

**Dự án:** Hệ thống Thương mại Điện tử Thời trang tích hợp AI Stylist & Virtual Try-On (**FORME° Studio**)  
**Mục tiêu Tuần 15:** Chứng minh chất lượng API về **kiểm thử tự động, bảo mật, hiệu năng và quản lý vòng đời**; tổng kết khả năng sử dụng, duy trì và phát triển API như một sản phẩm hoàn chỉnh. **Lưu ý:** Không chỉ lặp lại demo nghiệp vụ của Tuần 14 — phần lớn thời gian phải dành cho **bằng chứng đánh giá chất lượng**.

---

## 1. BẢNG TỔNG HỢP PHÂN CÔNG THEO THÀNH VIÊN

| Thành viên | Phân hệ kế thừa (Tuần 12–14) | Vai trò trọng tâm Tuần 15 | Đầu việc cốt lõi (A.1 – A.5) | Sản phẩm bàn giao & Bằng chứng |
| :--- | :--- | :--- | :--- | :--- |
| **Doãn Duy Lợi** | Gateway, Identity, Session, Profile, DB & Privacy (`01-identity-profile.json`, `common-schemas.json`) | **Lead Security Review** & Đồng phụ trách **API Ops / Maintenance** | • Rà soát bảo mật toàn hệ thống (Auth, RBAC, CSRF `Origin`, input validation, dữ liệu nhạy cảm, TTL 24h `sweep()`, rate-limit `429`, logging `requestId`)<br>• Viết & chạy **Security Test Suite** chứng minh chặn truy cập trái phép & **truy cập chéo dữ liệu (IDOR)**<br>• Đóng góp phần **Release, Monitoring (`/api/health`), Incident & Maintenance** trong Lifecycle Plan | • `tests/security.test.mjs` + log/ảnh chụp kết quả pass<br>• `docs/tuan-15/Security_Review.md` (kèm bảng rủi ro & khuyến nghị)<br>• Mục Ops/Monitoring/Maintenance trong `Lifecycle_Plan.md`<br>• Bằng chứng commit/PR & đóng góp cá nhân |
| **Nguyễn Xuân Tường** *(Nhóm trưởng)* | Catalog, Search, Cart, Checkout & Shop UI (`02-catalog-cart.json`) | **Lead Final Release, Lifecycle `v1 → v2`, API as a Product** & Tổng hợp **Báo cáo / Slide** | • Thiết kế & minh họa kịch bản thay đổi API **`v1 → v2`** (backward compatibility, breaking change, header `Deprecation`/`Sunset`, migration plan)<br>• Hoàn thiện **API as a Product & DX** (Quickstart, Auth guide, workflow tích hợp, giá trị & KPIs, hướng phát triển)<br>• Gắn **Git Release/Tag `v1.0.0`**, tổng hợp Git contributions, **Báo cáo cuối kỳ**, **Báo cáo tiến độ (1–2 trang)** & **Slide 8–12 trang** | • Git tag `v1.0.0` + `README.md` + `docs/postman/` cập nhật<br>• `docs/tuan-15/Lifecycle_Plan.md` + code/spec minh họa `v1 → v2`<br>• `docs/tuan-15/API_Quickstart_DX.md` + `docs/api/openapi.json`<br>• `Bao_cao_cuoi_ky.md/.docx`, `Bao_cao_tien_do_Tuan15.md` & `Slide_Tuan15_Final_Defense.pptx` (8–12 slide) |
| **Hoàng Lâm Tùng** | AI Stylist, Layering & Dataset 24 SP (`03-stylist-chat.json`) | **Lead Automated Test Report & Coverage Analysis** | • Hoàn thiện test suite cho Stylist (`validate-outfit`, `chat`, concurrency `409`, rate-limit `429`, fallback `llm.mjs ↔ rules.mjs`) & kiểm thử input độc hại/prompt injection<br>• Chạy đo **Test Coverage** (`node --test --experimental-test-coverage`) và **tổng hợp Test Report toàn dự án** (Functional, Integration, Security, Performance + phân tích phần chưa kiểm thử)<br>• Viết ví dụ workflow tích hợp Stylist API cho developer | • `docs/tuan-15/Test_Report.md` (bảng pass/fail, coverage %, phân tích gap)<br>• Log/ảnh chụp coverage (`docs/tuan-15/evidence/`)<br>• Cập nhật test Stylist + `docs/api/03-stylist-chat.json` + mục workflow tích hợp Stylist<br>• Bằng chứng commit/PR & đóng góp cá nhân |
| **Nguyễn Phúc Thành** | Media, Async Try-On Jobs & Fitting Room (`04-media-tryon-jobs.json`) | **Lead Performance / Load Testing (Backend)** & **Kịch bản Demo Bảo vệ** | • Thiết kế & chạy **Performance/Load Test** cho Backend (điều kiện thực nghiệm rõ ràng: môi trường, concurrent users, thời lượng, workload; đo **p50/p95, throughput, error rate**)<br>• Nhận diện **vấn đề hiệu năng & giải pháp cải tiến**, tổng hợp **Performance Evidence** (ghép số liệu AI từ Trí)<br>• Phối hợp test **IDOR** trên Media/Jobs/Try-ons & chuẩn bị **kịch bản Demo Bảo vệ Tuần 15** | • Script load test (`scripts/load-test.mjs`) + raw logs/biểu đồ<br>• `docs/tuan-15/Performance_Evidence.md`<br>• Test IDOR Media/Jobs (`403`/`404`) + `413` + `429`<br>• `docs/tuan-15/Kich_ban_Demo_Final_Defense.md` + dữ liệu/video dự phòng |
| **An Đức Minh Trí** | AI Vision Microservice, Gateway Proxy & CatVTON/VITON-HD (`05-ai-vision.json`) | **Lead AI Performance Benchmark, Resilience & Model Lifecycle** | • Chạy benchmark thực nghiệm AI Vision (RTX 3050 6GB: Bước 1 & Bước 2 CatVTON, so sánh **Cache Miss vs Cache Hit SHA-256**, đo p50/p95, throughput, error rate, VRAM)<br>• Phân tích bottleneck GPU (30–45s/món) & giải pháp cải tiến (Cache Hash, `fp16` offload, đề xuất queue/webhook)<br>• Hoàn thiện Python test suite (`ai-service/test_app.py`) + coverage, kiểm thử input ảnh lỗi/giả mạo MIME & viết mục **Model Versioning (`VITON-HD → CatVTON`)** | • Báo cáo benchmark AI (`docs/tuan-15/evidence/ai-benchmark/`) gửi Thành ghép `Performance_Evidence.md`<br>• Kết quả Python tests + coverage gửi Tùng ghép `Test_Report.md`<br>• Mục AI Model Versioning & Fallback trong `Lifecycle_Plan.md` & `05-ai-vision.json`<br>• Bằng chứng commit/PR & tổng kết kỹ thuật AI |

---

## 2. ÁNH XẠ 7 SẢN PHẨM BẮT BUỘC PHẢI NỘP (MỤC B & E)

| # | Sản phẩm bắt buộc | Yêu cầu cụ thể theo hướng dẫn Tuần 15 | File / Vị trí dự kiến | Phụ trách chính (Lead) | Phối hợp |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **Final release** | Mã nguồn gắn release/tag (`v1.0.0`) và hướng dẫn cài đặt đầy đủ | Git tag `v1.0.0`, `README.md`, `CHANGELOG.md` | **Nguyễn Xuân Tường** | Cả nhóm (merge sạch trước khi tag) |
| 2 | **API docs** | OpenAPI 3.0, quickstart guide, ví dụ request/response, thông tin xác thực, 1 workflow tích hợp | `docs/api/openapi.json`, `/api/docs`, `docs/tuan-15/API_Quickstart_DX.md`, `docs/postman/` | **Nguyễn Xuân Tường** | Lợi (Auth), Tùng (Stylist), Thành (Jobs), Trí (AI) |
| 3 | **Test report** | Functional / Integration / Security / Performance, pass/fail, coverage & phân tích phần chưa kiểm thử | `docs/tuan-15/Test_Report.md` + `docs/tuan-15/evidence/tests/` | **Hoàng Lâm Tùng** | Lợi (Security), Thành (Load), Trí (Python), Tường (Checkout) |
| 4 | **Performance evidence** | Điều kiện thực nghiệm (môi trường, VUs, thời lượng, workload), p50/p95, throughput, error rate, bottleneck & giải pháp | `docs/tuan-15/Performance_Evidence.md` + `scripts/load-test.mjs` + `docs/tuan-15/evidence/perf/` | **Nguyễn Phúc Thành** | **An Đức Minh Trí** (AI benchmark), Lợi (DB/Cache) |
| 5 | **Lifecycle plan** | Versioning strategy, backward compatibility, breaking changes, kịch bản `v1 → v2`, deprecation/migration, release/monitoring/maintenance | `docs/tuan-15/Lifecycle_Plan.md` | **Nguyễn Xuân Tường** & **Doãn Duy Lợi** | Trí (Model versioning), Tùng & Thành (Impact review) |
| 6 | **Báo cáo cuối kỳ** *(+ Báo cáo tiến độ 1–2 trang)* | Tổng kết kỹ thuật, so sánh MVP vs kết quả, hạn chế, bài học, Git contributions & đóng góp cá nhân; kèm báo cáo tiến độ tuần 15 | `docs/tuan-15/Bao_cao_cuoi_ky.md` (xuất `.docx`) & `docs/tuan-15/Bao_cao_tien_do_Tuan15.md` | **Nguyễn Xuân Tường** | Cả nhóm (nộp phần tổng kết cá nhân & bằng chứng) |
| 7 | **Thuyết trình** | 8–12 slide phục vụ bảo vệ Final Defense (tập trung chất lượng API, không lặp lại thuần demo tuần 14) | `docs/tuan-15/Slide_Tuan15_Final_Defense.pptx` | **Nguyễn Xuân Tường** | Cả nhóm (mỗi người phụ trách nội dung 1–2 slide phần mình Lead) |

---

## 3. CHI TIẾT NHIỆM VỤ THEO TỪNG THÀNH VIÊN

### 3.1. Doãn Duy Lợi — Lead Security Review & API Operations / Maintenance
* **Security Review toàn hệ thống (Mục A.2):**
  * Rà soát và lập báo cáo đánh giá tại `docs/tuan-15/Security_Review.md` gồm 4 trụ cột:
    1. **Authentication:** Cookie `HttpOnly`, `SameSite`, cơ chế hash mật khẩu (salt/scrypt/bcrypt), tách biệt Guest (`g:<uuid>`) vs Authenticated User, xử lý logout & session invalidation.
    2. **Authorization (RBAC & Ownership):** Kiểm tra phân quyền `/api/admin/overview` (chỉ admin), kiểm tra quyền sở hữu `owner` trên Profile, Cart, Orders, Media, Try-On Jobs.
    3. **Input Validation & Sensitive Data:** Chống SQL injection (parameterized queries trong `backend/src/platform/store.mjs`), chuẩn hóa `ErrorResponse` không lộ stacktrace/thông tin DB nội bộ, không commit secret `.env`, chính sách bảo vệ ảnh cá nhân người dùng bằng `store.sweep()` (TTL 24h).
    4. **Rate Limiting, CSRF & Logging:** Phân tích cấu hình rate-limit (`429`), kiểm tra `Origin` chống CSRF (`403`), kiểm tra logging có `requestId` để truy vết sự cố nhưng không ghi log mật khẩu/cookie/API key.
  * Tổng hợp **Bảng rủi ro bảo mật (Risk Matrix)** còn tồn tại (VD: HTTPS/TLS termination ở reverse proxy, JWT/API Key cho public consumer, rotation secret) và **khuyến nghị khắc phục**.
* **Automated Security Tests & IDOR Proof (Mục A.1, A.2, C):**
  * Viết và chạy `tests/security.test.mjs` kiểm chứng tự động các kịch bản:
    * Truy cập trái phép không có session (`401`), User thường gọi `/api/admin/overview` (`403 FORBIDDEN`).
    * **Truy cập chéo dữ liệu (IDOR):** User A tạo đơn hàng / upload media / tạo job try-on → User B (hoặc Guest) cố tình đọc/sửa/xóa tài nguyên của User A → hệ thống từ chối (`403`/`404`).
    * Gửi request sai `Origin` (`403`), vượt ngưỡng rate-limit (`429`), payload sai định dạng (`422`).
  * Chạy coverage cho phân hệ Identity/Gateway/Store và gửi kết quả cho Tùng tổng hợp vào `Test_Report.md`.
* **Quản lý vòng đời — Vận hành, Monitoring & Bảo trì (Mục A.3):**
  * Viết phần **Quy trình Release, Vận hành/Monitoring, Khắc phục sự cố (Incident Response) & Bảo trì sau triển khai** trong `docs/tuan-15/Lifecycle_Plan.md`: giám sát `/api/health`, theo dõi error rate/latency, backup & migration PostgreSQL/Supabase, xử lý sự cố DB/AI timeout.
* **Tổng kết & Vấn đáp (Mục A.5, C):** Chuẩn bị chạy live kịch bản **Security / IDOR** khi demo và trả lời câu hỏi về bảo mật, DB, Gateway, Logging.

---

### 3.2. Nguyễn Xuân Tường *(Nhóm trưởng)* — Lead Lifecycle `v1 → v2`, API as a Product, Final Release & Tổng hợp
* **Quản lý vòng đời API & Kịch bản `v1 → v2` (Mục A.3, C):**
  * Chủ trì hoàn thiện `docs/tuan-15/Lifecycle_Plan.md` (ghép phần Ops của Lợi và Model Versioning của Trí):
    * Trình bày **Versioning Strategy** (URL path `/api/v1/...` kết hợp Semantic Versioning `MAJOR.MINOR.PATCH`), phân biệt rõ **non-breaking changes** (thêm field tùy chọn, thêm endpoint) vs **breaking changes** (đổi/xóa field, đổi kiểu dữ liệu, đổi mã lỗi).
    * Xây dựng **01 kịch bản thay đổi `v1 → v2` có thể minh họa thực tế** trên phân hệ Catalog/Orders (ví dụ: nâng cấp `GET /api/products` hoặc `GET /api/orders` từ `v1` lên `v2` — chuẩn hóa cấu trúc tiền tệ `{ amount, currency }` hoặc envelope `{ data, meta, links }` thay cho cấu trúc phẳng cũ):
      * Triển khai (hoặc tạo route demo) hỗ trợ song song `v1` (trả kèm header `Deprecation: true`, `Sunset: <date>`, `Link: <.../v2>; rel="successor-version"`) và `v2`.
      * Viết kế hoạch **Migration / Deprecation timeline** (Thông báo T-60 ngày → Chạy song song & ghi log consumer còn gọi `v1` → Cảnh báo T-14 ngày → Sunset `410 Gone`) và **mẫu thông báo gửi API consumers** (Changelog, Email/Webhook, OpenAPI `deprecated: true`).
* **API as a Product & Developer Experience (Mục A.4):**
  * Biên soạn `docs/tuan-15/API_Quickstart_DX.md` (và liên kết vào `README.md`):
    * Xác định **giá trị cho API consumers** (các cửa hàng thời trang online, đội ngũ Frontend/Mobile, đối tác tích hợp widget Virtual Try-On & AI Stylist), các **trường hợp sử dụng chính** và **chỉ số đánh giá thành công (KPIs/SLOs)** (VD: p95 read API < 200ms, Try-On cache-hit < 150ms, tỷ lệ thành công > 99%, conversion từ Try-On → Checkout).
    * Cung cấp **Quickstart Guide (5 phút chạy thử)**, hướng dẫn Authentication (Cookie session + CSRF `Origin` + tài khoản mẫu), ví dụ `curl` request/response đầy đủ và **01 Workflow tích hợp hoàn chỉnh** (`Auth → Search/Catalog → Stylist Validate → Upload & Async Try-On Polling → Cart → Checkout`).
    * Đề xuất **hướng phát triển tiếp theo & mô hình cung cấp dịch vụ (Public API)**: chuyển sang API Key / OAuth2, phân gói rate-limit (Free / Pro / Enterprise), bổ sung Webhook thay Polling cho job AI, trừ tồn kho động trong DB & hủy đơn (`PATCH /api/orders/:id/cancel`).
  * Cập nhật `docs/api/02-catalog-cart.json`, xuất lại `docs/api/openapi.json` (`npm.cmd run openapi:export`) và cập nhật `docs/postman/FORME_Studio_API.postman_collection.json`.
* **Final Release, Báo cáo cuối kỳ & Slide 8–12 trang (Mục A.5, B, E):**
  * Kiểm tra toàn bộ repo chạy xanh (`npm.cmd test`, `npm.cmd run build`), cập nhật `README.md`, viết `CHANGELOG.md` và tạo **Git Release Tag `v1.0.0`** trên GitHub.
  * Thống kê **Git contributions** (`git shortlog`, các mốc thay đổi quan trọng Tuần 12 → 15, PRs/code reviews) để đưa vào **Báo cáo cuối kỳ** (`docs/tuan-15/Bao_cao_cuoi_ky.md/.docx`) — so sánh yêu cầu ban đầu / phạm vi MVP với kết quả thực tế, hạn chế còn lại và bài học kinh nghiệm.
  * Soạn **Báo cáo tiến độ Tuần 15 (1–2 trang)** (`docs/tuan-15/Bao_cao_tien_do_Tuan15.md`) và ghép **Slide thuyết trình bảo vệ (8–12 slide)** (`docs/tuan-15/Slide_Tuan15_Final_Defense.pptx`).

---

### 3.3. Hoàng Lâm Tùng — Lead Automated Test Report, Coverage Analysis & Stylist Quality
* **Hoàn thiện Automated Test Suite cho Stylist (Mục A.1, A.2):**
  * Rà soát và bổ sung test cases cho `backend/src/routes/stylist.routes.mjs`, `rules.mjs`, `llm.mjs`:
    * `POST /api/stylist/validate-outfit` (đủ các trường hợp xung đột slot `top/bottom/outer/dress`, sai `productId` `422`, sắp xếp thứ tự layer).
    * `POST /api/stylist/chat` (fallback `llm.mjs ↔ rules.mjs` khi thiếu/lỗi Gemini key, chống hallucination sản phẩm ngoài catalog, concurrency `chatBusy` `409`, rate-limit `20 req/phút` `429`, kiểm thử input dài/ký tự đặc biệt/prompt injection cơ bản).
* **Tổng hợp Test Report & Đo Test Coverage toàn dự án (Mục A.1, B):**
  * Chạy toàn bộ test suite Node (`node --test --experimental-test-coverage tests/*.test.mjs`) và tổng hợp thêm kết quả từ:
    * `tests/security.test.mjs` (Lợi), `tests/checkout.test.mjs` (Tường), `tests/ai-vision.test.mjs` + `ai-service/test_app.py` (Trí), test Media/Jobs & Load test (Thành).
  * Soạn `docs/tuan-15/Test_Report.md` gồm:
    * Bảng tổng hợp số lượng test cases theo nhóm (**Functional / Integration / Security / Performance**), tỉ lệ **Pass / Fail / Skipped**, thời gian thực thi.
    * Bảng **Test Coverage** (line / branch / function coverage theo từng module/route) kèm ảnh chụp/log lưu tại `docs/tuan-15/evidence/tests/`.
    * **Phân tích phần chưa được kiểm thử (Uncovered areas):** chỉ rõ nhánh code nào chưa phủ (VD: lỗi mạng bất thường với Gemini API thật, nhánh GPU OOM trực tiếp trong unit test không có GPU, một số nhánh UI tương tác camera trên trình duyệt) và đề xuất hướng bổ sung (mocking, E2E Playwright CI).
* **API Docs & Developer Workflow cho Stylist (Mục A.4):**
  * Kiểm tra `docs/api/03-stylist-chat.json` khớp 100% implementation, viết đoạn hướng dẫn tích hợp nhanh Stylist API (kèm ví dụ JSON request/response có `notifications` xung đột slot) gửi Tường đưa vào `API_Quickstart_DX.md`.
* **Tổng kết & Vấn đáp (Mục A.5, C):** Tổng hợp đóng góp cá nhân, sẵn sàng chạy trực tiếp lệnh `node --test --experimental-test-coverage` khi bảo vệ và giải thích kết quả coverage/gap.

---

### 3.4. Nguyễn Phúc Thành — Lead Performance / Load Testing (Backend) & Kịch bản Demo Bảo vệ
* **Thiết kế & Chạy Performance / Load Tests cho Backend (Mục A.1, B):**
  * Viết script thực nghiệm có thể tái hiện (`scripts/load-test.mjs`, dùng `autocannon` hoặc Node HTTP worker pool) và ghi rõ **điều kiện thực nghiệm**:
    * **Môi trường:** Cấu hình máy chạy (CPU, RAM, OS), phiên bản Node.js, cấu hình DB (PostgreSQL Supabase/Docker hoặc SQLite), chạy local.
    * **Tham số tải:** Số **concurrent users (VUs)** (VD: 10 / 25 / 50 người dùng đồng thời), **thời lượng** (VD: 30s–60s mỗi kịch bản), **workload** cụ thể:
      1. *Read-heavy:* `GET /api/products?page=1&limit=12`, `POST /api/search`.
      2. *Write/Stateful:* `POST /api/cart/items`, `POST /api/stylist/validate-outfit`.
      3. *Media & Async Jobs:* Upload ảnh + Polling `GET /api/jobs/:id` dưới tải đồng thời.
  * Thu thập và báo cáo đầy đủ chỉ số: **Latency p50 / p95 (và p99/max)**, **Throughput (req/s)**, **Error rate (%)** (phân biệt lỗi hệ thống `5xx` vs rate-limit `429` có chủ đích).
  * **Nhận diện ít nhất 01 vấn đề hiệu năng & giải pháp cải tiến** (VD: tần suất polling `GET /api/jobs/:id` dày hoặc payload ảnh base64/multipart lớn làm tăng latency p95 → tối ưu nén/resize ảnh bằng `sharp`, cache header hoặc backoff polling / chuyển sang SSE/Webhook; đo trước và sau cải tiến nếu triển khai trực tiếp).
  * Tổng hợp **`docs/tuan-15/Performance_Evidence.md`** (ghép phần Backend Load Test của Thành + phần AI Vision Benchmark của Trí) kèm raw logs/biểu đồ tại `docs/tuan-15/evidence/perf/`.
* **Phối hợp Security & Test phân hệ Media/Jobs (Mục A.1, A.2):**
  * Đảm bảo có test chứng minh chống truy cập chéo (IDOR) trên `/api/media/:id`, `/api/try-ons/:id`, `/api/jobs/:id` (User B không xem/xóa/gia hạn được tài nguyên của User A), lỗi `413` vượt dung lượng upload và `429` vượt rate-limit.
  * Rà soát `docs/api/04-media-tryon-jobs.json` và gửi ví dụ workflow Async Request-Reply (`202 Accepted` → Polling) cho Tường đưa vào `API_Quickstart_DX.md`.
* **Chuẩn bị Kịch bản Demo Bảo vệ Tuần 15 (Mục C):**
  * Soạn `docs/tuan-15/Kich_ban_Demo_Final_Defense.md` theo đúng yêu cầu Tuần 15 (**dành phần lớn thời gian cho bằng chứng đánh giá chất lượng**, không lặp lại dài dòng demo Tuần 14) + chuẩn bị môi trường chạy ổn định và video/log dự phòng.

---

### 3.5. An Đức Minh Trí — Lead AI Vision Benchmark, Resilience & Model Lifecycle
* **Performance Benchmark & Bottleneck Analysis cho AI Vision (Mục A.1, B):**
  * Chạy thực nghiệm có cấu hình rõ ràng trên máy GPU (`NVIDIA RTX 3050 6GB VRAM`, Python/FastAPI, CatVTON `fp16` sequential offload):
    * Đo **Bước 1 (`POST /api/ai/validate-and-matting`)**: thời gian xử lý trung bình, **p50 / p95**, tỉ lệ lỗi, VRAM đỉnh.
    * Đo **Bước 2 (`POST /api/ai/try-on`)**: so sánh rõ **Cache Miss (1 món vs 2–3 món tuần tự)** và **Cache Hit (SHA-256 tại Gateway)** → chứng minh hiệu quả giảm latency từ `~30–45s` xuống `< 150ms`, tăng throughput rõ rệt.
    * Phân tích **vấn đề hiệu năng cốt lõi** (VRAM 6GB buộc phải sequential offload `VAE ↔ UNet` và chạy tuần tự nhiều món) và **giải pháp cải tiến** (đã áp dụng: SHA-256 Cache, `fp16`, Async `202 Accepted` tách khỏi luồng HTTP đồng bộ; đề xuất production: dedicated GPU worker queue + Redis/BullMQ, TensorRT/quantization, webhook callback).
  * Lưu log/bảng số liệu vào `docs/tuan-15/evidence/ai-benchmark/` và gửi Thành ghép vào `Performance_Evidence.md`.
* **Automated Testing & Security cho AI Microservice (Mục A.1, A.2):**
  * Hoàn thiện và chạy Python test suite (`ai-service/test_app.py`) kèm báo cáo pass/fail & coverage (`pytest --cov` hoặc `coverage run`), kiểm tra thêm các case bảo mật đầu vào: file không phải ảnh/giả mạo header, ảnh vượt kích thước, ảnh nhiều người/thiếu mặt (`400`), timeout Gateway (25s/35s) và cơ chế fallback an toàn không làm sập service. Gửi kết quả cho Tùng ghép `Test_Report.md` và Lợi ghép `Security_Review.md`.
* **AI Model Lifecycle & API Docs (Mục A.3, A.4):**
  * Viết mục **Quản lý vòng đời Model AI** trong `Lifecycle_Plan.md`: cách nâng cấp engine từ `VITON-HD` → `CatVTON` mà vẫn giữ **backward compatibility** cho API contract `/api/ai/try-on` (giữ nguyên schema đầu ra, bổ sung trường tùy chọn `keep_background`, trả mảng `warnings` không gây breaking change cho client).
  * Rà soát `docs/api/05-ai-vision.json` khớp 100% code, cung cấp ví dụ request/response (cả cache hit, warnings và lỗi `400`).
* **Tổng kết kỹ thuật AI & Vấn đáp (Mục A.5, C):** Chốt phần hạn chế kỹ thuật (mask bàn tay `segformer_b2_clothes`, tốc độ GPU 6GB), bài học kinh nghiệm và sẵn sàng trả lời vấn đáp về kiến trúc microservice AI, cache và tối ưu hiệu năng.

---

## 4. CHECKLIST HOÀN THÀNH MỐC & KỊCH BẢN DEMO BẢO VỆ (MỤC C, D, E)

### 4.1. Điều kiện hoàn thành mốc (Mục D) — Cả nhóm tự kiểm tra trước khi nộp
- [ ] **Bằng chứng kiểm thử, hiệu năng & bảo mật đầy đủ:** Có `Test_Report.md` (pass/fail + coverage + phân tích phần chưa kiểm thử), `Performance_Evidence.md` (p50/p95, throughput, error rate, bottleneck & giải pháp) và `Security_Review.md` (kèm bằng chứng test chặn truy cập trái phép & IDOR).
- [ ] **Có Lifecycle Strategy rõ ràng:** `Lifecycle_Plan.md` đầy đủ chiến lược versioning, backward compatibility, kịch bản `v1 → v2` (deprecation/migration/thông báo consumer), quy trình release, monitoring và bảo trì.
- [ ] **Tài liệu hỗ trợ Developer khác sử dụng API (DX):** `docs/api/openapi.json` + Swagger UI (`/api/docs`) + `API_Quickstart_DX.md` + `README.md` + Postman Collection đủ để dev mới chạy và tích hợp được ngay.
- [ ] **Final Release & Tổng kết dự án:** Repo đã gắn tag `v1.0.0`, có `Bao_cao_cuoi_ky` (so sánh MVP vs kết quả, hạn chế, bài học, Git contributions) và `Bao_cao_tien_do_Tuan15.md` (1–2 trang).
- [ ] **Slide thuyết trình 8–12 slide:** Ngắn gọn, giàu số liệu & bằng chứng thực tế, mỗi thành viên nắm chắc phần kỹ thuật mình phụ trách để trả lời vấn đáp.

### 4.2. Cấu trúc gợi ý cho Slide Bảo vệ (10–12 slide)
1. **Slide 1:** Tiêu đề dự án **FORME° Studio** — Final Defense (Giai đoạn 2) & Danh sách 5 thành viên.
2. **Slide 2:** Tổng quan kiến trúc SOA 5 phân hệ & So sánh phạm vi MVP ban đầu vs Kết quả cuối cùng *(Tường + Lợi)*.
3. **Slide 3:** Automated Testing & Coverage Report — Tổng kết pass/fail, độ phủ code & phân tích phần chưa kiểm thử *(Tùng)*.
4. **Slide 4:** Performance & Load Testing (Backend) — Điều kiện thực nghiệm, p50/p95, throughput, error rate *(Thành)*.
5. **Slide 5:** AI Vision Benchmark & Giải quyết Bottleneck — Cache Miss vs Cache Hit SHA-256, tối ưu GPU 6GB & hướng cải tiến *(Trí)*.
6. **Slide 6:** Security Review — Auth, RBAC, CSRF, Input Validation, Privacy TTL 24h, Rate Limiting & Logging *(Lợi)*.
7. **Slide 7:** Minh họa Kiểm thử Bảo mật (IDOR / Truy cập trái phép) & Bảng Rủi ro – Khuyến nghị *(Lợi + Thành)*.
8. **Slide 8:** API Lifecycle Management — Versioning Strategy, Backward Compatibility & Kịch bản Migration `v1 → v2` *(Tường)*.
9. **Slide 9:** Quy trình Release (`v1.0.0`), Vận hành/Monitoring, Fallback & Bảo trì sau triển khai *(Lợi + Trí)*.
10. **Slide 10:** API as a Product & Developer Experience — Giá trị consumer, KPIs/SLOs, Quickstart, Workflow tích hợp & Hướng phát triển *(Tường + Tùng)*.
11. **Slide 11:** Tổng kết dự án — Hạn chế còn lại, Bài học kinh nghiệm, Lịch sử thay đổi & Đóng góp cá nhân (Git stats) *(Tường + Cả nhóm)*.
12. **Slide 12:** Kế hoạch Demo trực tiếp & Q&A.

### 4.3. Kịch bản Demo Bảo vệ Tuần 15 (Mục C — ưu tiên bằng chứng chất lượng)
1. **Demo ngắn luồng nghiệp vụ ổn định (~2 phút — Thành / Tường):** Chạy nhanh 1 luồng E2E gọn (Shop/Stylist → Fitting Room / Cache Hit → Checkout lưu PostgreSQL) để chứng minh hệ thống ổn định, **không lặp lại dài dòng demo Tuần 14**.
2. **Trình bày & Chạy live Automated Tests + Coverage (~2 phút — Tùng):** Chạy trực tiếp `node --test --experimental-test-coverage tests/*.test.mjs` (và show log `ai-service/test_app.py`), chỉ rõ pass/fail và phần coverage.
3. **Live Security Scenario (~2 phút — Lợi):** Chạy trực tiếp `tests/security.test.mjs` (hoặc gọi live trên Swagger/Postman) tái hiện việc hệ thống **chặn truy cập trái phép (`401`/`403`)**, **chặn truy cập chéo dữ liệu người dùng (IDOR)** và **chặn spam bằng rate-limit (`429`)**.
4. **Live Performance Scenario (~2 phút — Thành & Trí):** Chạy nhanh 1 kịch bản load test nhẹ (`scripts/load-test.mjs`) hiển thị live p50/p95/throughput, kết hợp đối chiếu kết quả benchmark **AI Cache Miss vs Cache Hit**.
5. **Minh họa thay đổi API `v1 → v2` ảnh hưởng tới consumer (~2 phút — Tường):** Gọi trực tiếp endpoint `v1` (cho thấy response cũ + header `Deprecation`/`Sunset`) và `v2` (schema mới) để minh họa cách kiểm soát breaking change và hướng dẫn consumer migration.
6. **Vấn đáp cá nhân:** Cả 5 thành viên sẵn sàng mở code, log, commit/PR và giải thích chi tiết phần kỹ thuật mình trực tiếp phụ trách.

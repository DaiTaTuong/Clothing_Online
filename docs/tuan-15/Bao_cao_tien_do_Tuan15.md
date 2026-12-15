# BÁO CÁO TIẾN ĐỘ TUẦN 15 — BẢO ĐẢM CHẤT LƯỢNG VÀ BẢO VỆ DỰ ÁN (FINAL DEFENSE)

**Môn học:** Kiến trúc Hướng Dịch vụ (SOA)  
**Dự án:** **FORME° Studio** — Hệ thống TMĐT Thời trang SOA + AI Stylist & Virtual Try-On  
**Repository:** `https://github.com/DaiTaTuong/Clothing_Online` *(206 commits · 49 Pull Requests)*  
**OpenAPI / Swagger UI:** `docs/api/openapi.json` *(45 paths / 53 operations)* · `http://127.0.0.1:5173/api/docs`  
**Ngày lập báo cáo:** 15/12/2026 · **Phiên bản mục tiêu:** `v1.0.0`

---

## 1. CÔNG VIỆC ĐÃ HOÀN THÀNH TRONG TUẦN 15 (KÈM BẰNG CHỨNG)

| Thành viên | Vai trò Tuần 15 | Công việc đã hoàn thành | Bằng chứng kiểm chứng |
| :--- | :--- | :--- | :--- |
| **Doãn Duy Lợi** | Lead Security Review & Ops/Monitoring | Hoàn thiện rà soát bảo mật 4 trụ cột (Amazon Cognito OTP/JWT, RBAC, Anti-IDOR, SQLi, TTL 24h `sweep()`, CSRF, Rate-limit, Logging); viết & chạy Security Test Suite; lập Risk Matrix R1–R6; hoàn thiện mục Release, Monitoring & Incident Response trong Lifecycle Plan. | `tests/security.test.mjs` (**9/9 PASS**, `evidence/tests/security-test-log.txt`), `Security_Review.md`, `Lifecycle_Plan.md` §4, PR #38. |
| **Nguyễn Xuân Tường** *(Nhóm trưởng)* | Lead Lifecycle `v1→v2`, API as a Product/DX & Tổng hợp | Triển khai thực tế kịch bản nâng cấp Orders API **`v1 → v2`** (`Deprecation`/`Sunset`/`Link` trên `v1`; `{ data, meta, links }` & `VND` trên `v2`); hoàn thiện Quickstart `< 5 phút`, KPIs/SLOs, Postman Collection; tinh chỉnh CatVTON (`ddim` 30 bước, `VAE fp32` chống lệch màu), thêm `stateCache` trong `store.mjs`; tổng hợp Báo cáo cuối kỳ & 12 Slide bảo vệ. | `catalog-cart.routes.mjs`, `catvton/pipeline.py`, `store.mjs`, `Lifecycle_Plan.md`, `API_Quickstart_DX.md`, `Bao_cao_cuoi_ky.md`, `Slide_Tuan15_Final_Defense.pptx`, PR #27, #28, #31, #41, #49. |
| **Hoàng Lâm Tùng** | Lead Automated Test Report & Coverage | Hoàn thiện test Stylist (SSE streaming, lịch sử nhiều hội thoại, tư vấn size theo chiều cao/cân nặng/BMI, fallback `llm ↔ rules`, `409`/`429`, prompt injection); đo độ phủ Node.js (`--experimental-test-coverage`) và tổng hợp Test Report toàn dự án gồm cả phần Uncovered Areas. | `Test_Report.md`, `evidence/tests/node-tests-coverage.txt` (**53/53 PASS**, Line **83,62%**, Branch **81,48%**, Funcs **84,77%**), PR #30, #32, #33, #39, #40, #44–#48. |
| **Nguyễn Phúc Thành** | Lead Backend Load Test & Điều phối Demo | Viết script load test tái hiện được (`scripts/load-test.mjs`), chạy 9 lượt × 30s ở 10/25/50 VUs (**183.402 req**, 0% lỗi); nhận diện bottleneck upload base64/Sharp (p95 756,9 ms); thử nghiệm đối chứng Polling Backoff giảm **82,19%** lượt GET; hoàn thiện `tests/media-jobs.test.mjs` (IDOR/413/429), kịch bản Demo 10 phút, bộ ảnh dự phòng & cập nhật slide Fitting Room/Demo. | `Performance_Evidence.md`, `evidence/perf/` (`summary.json`, `charts.svg`, `requests.csv.gz`), `evidence/demo/` (10 ảnh + `report.json`), `Kich_ban_Demo_Final_Defense.md`, PR #29, #49. |
| **An Đức Minh Trí** | Lead AI Benchmark, Python Tests & Model Lifecycle | Hoàn thiện bộ test Python AI (**46/46 PASS**, `app.py` 80%, `viton/images.py` 97%, chặn MIME giả & pixel bomb >25 MP), Gateway AI Resilience (**7/7 PASS**) và benchmark CatVTON thực tế qua Gateway trên **AMD RX 9060 XT 16 GB** (122 req + 2.304 poll, 0 lỗi; cache hit nhanh hơn 760×); viết mục AI Model Lifecycle 3 thế hệ. | `evidence/tests/AI_Python_Tests_Tri.md`, `python-ai-service-tests.txt`, `ai-gateway-resilience-test.txt`, `evidence/ai-benchmark/AI_Benchmark_Tri.md`, `Lifecycle_Plan.md` §3, PR #34, #35. |

---

## 2. CÔNG VIỆC CHƯA XONG & VẤN ĐỀ CẦN LƯU Ý / HỖ TRỢ

| # | Hạng mục chưa hoàn tất | Mức độ | Nguyên nhân / Vấn đề gặp phải | Người phụ trách |
| :-: | :--- | :-: | :--- | :--- |
| 1 | **Số đo CatVTON trên GPU RTX 3050 6GB & trên cấu hình `ddim` 30 bước mới** | Trung bình | Đã hoàn tất benchmark CatVTON trên **AMD RX 9060 XT 16 GB** (`evidence/ai-benchmark/`, bản `dpm++` 20 bước); chưa đo trên RTX 3050 6GB (nơi buộc sequential offload) và chưa đo lại trên bản `ddim` 30 bước + `VAE fp32` vừa cập nhật. | **An Đức Minh Trí** |
| 2 | **Gắn Git Release Tag `v1.0.0` trên nhánh `main`** | Thấp | Chờ merge đồng bộ các cập nhật hồ sơ nộp bài & slide Tuần 15 vào `main` để tag phản ánh đúng bản cuối cùng. | **Nguyễn Xuân Tường** |
| 3 | **Đồng bộ bộ hồ sơ nộp bài (`Nop_Bao_Cao_Tuan15/`) & Slide 12 trang** | Đã hoàn tất | Đã đồng bộ OpenAPI (**45 paths / 53 ops**), test coverage (**53/53 PASS**), ghép benchmark RX 9060 XT vào `Performance_Evidence.md` & Slide 05, đồng bộ toàn bộ `.docx` và `.pptx`. | **Lợi + Tường + Cả nhóm** |

*Vấn đề cần giảng viên góp ý / hỗ trợ:* Nhóm xin ý kiến đánh giá về chiến lược mở rộng Public API (chuyển từ Cookie Session sang Bearer JWT/API Key và Webhook HMAC-SHA256 thay polling cho tác vụ AI nặng).

---

## 3. KẾ HOẠCH HOÀN TẤT TRƯỚC GIỜ BẢO VỆ & HƯỚNG PHÁT TRIỂN SAU MÔN HỌC

1. **Trước giờ bảo vệ Final Defense (ưu tiên ngay):**
   - **Trí:** Nếu có thêm thời gian trước buổi bảo vệ, chạy bổ sung số đo trên RTX 3050 6GB / cấu hình `ddim` 30 bước; nếu không, giữ nguyên trình bày trung thực số đo **RX 9060 XT 16 GB** đã có và nêu rõ giới hạn phần cứng.
   - **Tường:** Chạy lại `npm.cmd run openapi:export`, `npm.cmd test`, `npm.cmd run build` trên `main`, sau đó tạo **Git tag `v1.0.0`** & GitHub Release.
   - **Cả nhóm (Thành điều phối):** Diễn tập trọn vẹn kịch bản Demo 10 phút trong `Kich_ban_Demo_Final_Defense.md` (dành 80% thời lượng cho Test/Coverage, Security IDOR, Load Test và Orders `v1 → v2`), đảm bảo cả 5 thành viên sẵn sàng mở code/log trả lời vấn đáp cá nhân.
2. **Hướng phát triển tiếp theo (v1.1 / v2.0 sau môn học):**
   - **Chuyển giao cho An Đức Minh Trí (`v1.1+`):** Triển khai Reverse Proxy bật HTTPS/TLS 1.3 + HSTS (Nginx/Cloudflare) và chuyển rate-limit sang Redis *(kèm tắt `DEMO_ADMIN=0` khi lên Production)*.
   - **Doãn Duy Lợi (`v1.1+`):** Bật MFA (TOTP) cho tài khoản Admin trên Amazon Cognito.
   - Bổ sung hàng đợi GPU Worker (`Redis/BullMQ`) + Webhook callback ký số HMAC-SHA256, API Key/OAuth2 đa tenant và đo tải trực tiếp trên PostgreSQL Production.

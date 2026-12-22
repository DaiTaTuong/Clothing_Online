# Performance Evidence — Tuần 15

**Backend & tổng hợp:** Nguyễn Phúc Thành. **AI benchmark:** An Đức Minh Trí (đã ghép tại §7). Backend đo ngày **11/12/2026**, 21:44–21:49 Asia/Saigon (fixed polling đo 21:39–21:40); AI benchmark đo ngày **15/12/2026** trên GPU AMD RX 9060 XT 16 GB. Raw timestamps trong JSON dùng UTC.

## 1. Kết quả chính và phạm vi kết luận

Ma trận Backend gồm **9 lượt × 30 giây**, tổng **183.402 request**, không ghi nhận network error, HTTP 5xx, HTTP 429 hoặc response ngoài kỳ vọng. Ở 50 VUs, read p95 **40,229ms**, stateful p95 **30,795ms**; riêng upload p95 **756,907ms**. Upload/biến đổi ảnh là điểm tăng latency đáng chú ý trong cấu hình local này.

Thử nghiệm polling 10 VUs riêng cho thấy backoff giảm **82,19%** lượt GET so với fixed 25ms (842 → 150), đổi lại p95 thời gian client nhận biết job hoàn tất tăng **183,860ms**. Đây là so sánh chính sách trong công cụ load; **frontend hiện vẫn poll 1 giây**, chưa thay đổi code production.

Các kết quả Backend trên là baseline **HTTP loopback + SQLite in-memory + Sharp render 2D**, không phải benchmark Supabase/PostgreSQL hoặc chứng nhận SLA. Số liệu đo AI GPU thực tế qua Gateway được ghép riêng ở **§7**.

## 2. Điều kiện thực nghiệm

| Thuộc tính | Giá trị thực tế |
| --- | --- |
| CPU | 13th Gen Intel Core i7-13620H; 16 logical CPUs do OS báo cáo |
| RAM | 15,636 GiB |
| OS | Windows_NT 10.0.26300 x64 |
| Runtime | Node v26.13.1, Sharp 0.34.5 |
| DB | SQLite `:memory:`, app/DB mới cho từng lượt; không dùng `.env` hoặc database thật |
| Topology | Client và server trong một process Node; HTTP loopback, port ngẫu nhiên, không Vite/browser |
| VUs | 10 / 25 / 50, mỗi VU một cookie/owner riêng, tối đa một request in-flight |
| Cửa sổ | 2s warmup với phiên riêng, loại mẫu; bootstrap session đo trước cửa sổ; đo 30s |
| Phiên bản nền | HEAD `3af514bf1d803a81a425ce53fb5b198b6cdc7b5a` + các file công việc tuần 15 trong bản bàn giao này |
| Ảnh upload | PNG sinh bằng seed 15015, 512×768 RGB, 1.182.593 bytes; JSON base64 1.576.826 bytes; không chứa ảnh cá nhân |
| AI | Không gọi upstream AI. Job 2D thật chạy Sharp; không giả lập inference để báo thời gian GPU |

**Workload:**

| Nhóm | Request và pacing |
| --- | --- |
| Read-heavy | Xen kẽ `GET /api/products?page=1&limit=12` và `POST /api/search` với `{ q: "áo đi làm", maxPrice: 500000 }`; không think time. |
| Write/stateful | `POST /api/cart/items` (rose-knit/M/1) → `POST /api/stylist/validate-outfit` (rose-knit + black-trouser) → `DELETE /api/cart/items`; chu kỳ tối thiểu 250ms. Xóa để tránh tích lũy vượt stock. |
| Media/Async | `POST /api/media` → `POST /api/try-ons` với `profileVersion` mới → `GET /api/jobs/:id` cho tới terminal → đọc ảnh kết quả. Chu kỳ tối thiểu 6s, tối đa ~10 uploads/phút/owner để không biến phép đo thành quota test (quota 12). Upload mới tăng version nên job mỗi chu kỳ không trúng cache cũ. |

Read chạy closed-loop ở tốc độ tối đa; hai nhóm còn lại có pacing. Vì vậy **không so throughput giữa các nhóm như cùng một phép đo saturation**. Phiên warmup khác phiên đo, không tiêu thụ quota của phép đo. Cookie không được lưu trong raw logs.

## 3. Cách tính chỉ số

- Latency từ ngay trước `fetch` (bao gồm stringify body) đến khi đọc hết JSON/binary response; `performance.now()`. Không bao gồm thời gian pacing giữa request.
- p50/p95/p99 dùng **nearest rank** `ceil(p × N)`, lấy trên từng request, không lấy trung bình percentile của VUs. Gộp mọi response và lỗi mạng; endpoint breakdown nằm trong `summary.json`.
- Throughput = request hoàn tất / thời gian đo thực tế. Ngừng bắt đầu request ở deadline; đợi request đang chạy xong, phần drain này được đưa vào mẫu số. Không đưa sleep pacing còn lại vào mẫu số.
- `errorRatePct` gồm mọi response ngoài mã kỳ vọng và network error; `unexpectedErrorRatePct` loại riêng `429`. Báo `networkErrors`, `system5xx`, `rateLimited429`, histogram status và `flowFailures` riêng.
- HTTP 202 chỉ là nhận job. `jobsObservedCompleted` và `jobObservedLatency` đo từ trước create đến khi polling thấy completed, có chi phí polling/backoff; **không phải GPU inference time** và chưa gồm upload. Job chưa terminal khi cửa sổ kết thúc không tính vào completion samples, được drain trước đóng DB.

## 4. Bảng số liệu đo được

Tất cả latency dưới đây tính bằng **ms**. Max là giá trị lớn nhất quan sát được, không phải upper bound.

| Workload | VUs | Requests | p50 | p95 | p99 | Max | req/s | Non-success |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Read | 10 | 46.939 | 5,849 | 10,253 | 14,239 | 34,426 | 1.564,425 | 0% |
| Read | 25 | 50.782 | 13,910 | 21,936 | 27,555 | 40,884 | 1.692,338 | 0% |
| Read | 50 | 53.450 | 26,502 | 40,229 | 50,441 | 77,821 | 1.780,539 | 0% |
| Stateful | 10 | 3.510 | 3,916 | 9,651 | 15,585 | 23,439 | 117,000 | 0% |
| Stateful | 25 | 8.700 | 8,627 | 18,001 | 21,687 | 36,681 | 290,000 | 0% |
| Stateful | 50 | 17.453 | 17,100 | 30,795 | 36,236 | 52,251 | 581,573 | 0% |
| Media | 10 | 300 | 2,190 | 132,307 | 170,242 | 179,365 | 10,000 | 0% |
| Media | 25 | 750 | 2,831 | 263,820 | 361,758 | 401,362 | 25,000 | 0% |
| Media | 50 | 1.518 | 3,623 | 518,741 | 743,940 | 827,177 | 50,600 | 0% |

Trong cả 9 lượt: **network=0, 5xx=0, 429=0, flowFailures=0**. Status của read/stateful là 200; media gồm upload 201, create 202 và polling/đọc ảnh 200. `0%` là kết quả trong cửa sổ ngắn này, không suy ra độ tin cậy dài hạn.

> **Lưu ý kiểm toán raw data (`backend/summary.json`):** Khi rà soát lại ngày `21/12/2026`, file `evidence/perf/backend/summary.json` trên repo hiện chứa lần chạy lại từ một máy khác (`i5-12450H`, 12 logical CPUs, `Node v24.20.0`, commit `9d3a0884`, `read 10 VUs: 18.960 req, p95 24,522 ms`), trong khi bảng trên và `polling-fixed/summary.json` thuộc lần chạy gốc `11/12/2026` trên `i7-13620H` (`Node v26.13.1`). Để đảm bảo số liệu **khớp 100% với raw JSON trên máy này**, bảng đo lặp 3 lần mới nhất được trình bày ngay ở **§4.1** bên dưới.

### 4.1. Ma trận đo lặp 3 lần (`--runs 3`), Memory RSS, Event-Loop Lag & Health Probe (21/12/2026)

Đo trực tiếp trên **Intel Core i7-13620H / 15,636 GiB RAM / Windows 11 / `Node v26.13.1`** (commit `3a91bbf3`, `15:23–15:30` Asia/Saigon). Cấu hình: **4 scenarios (`read`, `stateful`, `media`, `health`) × 3 mức VUs (`10 / 25 / 50`) × 3 trials (`10s`/trial + `1s` warmup)** = **36 lượt chạy**, tổng **877.553 requests**, **0 lỗi** (`network=0`, `5xx=0`, `429=0`, `unexpected=0`, `flowFailures=0`).

> **Trạng thái Monitoring endpoints lúc đo:** `monitoringEndpointsAvailable = { health: true, healthReady: false, metrics: false }` — tại nhánh hiện tại mới có `GET /api/health`. Khi nhánh Monitoring của Lợi merge vào `main`, script `load-test.mjs` sẽ tự động phát hiện và đo luôn `/api/health/ready` và `/api/metrics?format=json` ở lần chạy lại.

| Workload | VUs | Tổng req (3 lượt) | p50 median (ms) | p95 median (ms) | p95 min–max (ms) | p99 median (ms) | Throughput median (req/s) | RSS peak median (MiB) | Loop lag p95 median (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Read | 10 | 60.829 | 4,312 | 9,164 | 8,435–9,533 | 11,637 | 2.011,297 | 227,824 | 13,509 |
| Read | 25 | 62.769 | 11,193 | 19,641 | 18,635–19,745 | 23,532 | 2.113,732 | 261,793 | 18,088 |
| Read | 50 | 66.088 | 21,922 | 34,588 | 34,171–34,770 | 41,193 | 2.198,461 | 294,723 | 25,838 |
| Stateful | 10 | 3.511 | 3,608 | 7,893 | 7,396–8,062 | 9,837 | 117,000 | 204,473 | 18,907 |
| Stateful | 25 | 8.775 | 7,818 | 16,671 | 14,409–16,866 | 27,034 | 292,500 | 229,980 | 20,234 |
| Stateful | 50 | 17.550 | 17,213 | 30,633 | 30,233–37,062 | 39,171 | 585,000 | 316,738 | 22,790 |
| Media | 10 | 360 | 1,775 | 152,749 | 130,588–157,435 | 170,306 | 12,000 | 305,797 | 16,196 |
| Media | 25 | 900 | 1,988 | 300,368 | 296,196–318,081 | 379,009 | 30,000 | 458,445 | 16,540 |
| Media | 50 | 1.803 | 2,649 | 631,272 | 629,116–657,644 | 783,661 | 60,100 | 684,965 | 16,876 |
| Health | 10 | 224.049 | 0,973 | 3,222 | 3,187–3,278 | 4,691 | 7.291,100 | 406,359 | 11,616 |
| Health | 25 | 224.548 | 2,676 | 6,836 | 6,700–7,074 | 8,600 | 7.481,156 | 494,652 | 13,558 |
| Health | 50 | 206.371 | 6,072 | 13,314 | 13,068–13,616 | 16,691 | 6.855,829 | 565,406 | 16,065 |

![Median p95 và min-max theo 3 lần lặp](evidence/perf/repeated/charts.svg)

**Nhận xét bổ sung từ dữ liệu lặp, RSS và Event-Loop Lag:**
- **Độ ổn định cao giữa 3 lượt:** Khoảng `p95 min–max` hẹp (ví dụ Read 50 VUs chỉ dao động `34,171–34,770 ms`, Health 50 VUs `13,068–13,616 ms`), chứng tỏ kết quả không phải đột biến ngẫu nhiên.
- **Bằng chứng bộ nhớ cho bottleneck upload ảnh:** `RSS peak` tăng mạnh ở kịch bản Media từ **305,797 MiB (10 VUs) → 684,965 MiB (50 VUs)**, cao hơn gấp ~2,3 lần so với Read 50 VUs (**294,723 MiB**), củng cố kết luận decode/resize ảnh base64 + Sharp là điểm tốn tài nguyên nhất.
- **Event-loop lag (đo bằng `monitorEventLoopDelay({ resolution: 10 })`, giá trị nền ≥10 ms):** Read 50 VUs đẩy `loop lag p95` lên **25,838 ms** (so với **13,509 ms** ở 10 VUs) do truy vấn SQLite đồng bộ + JSON serialization dưới tải closed-loop liên tục.
- **Overhead probe sức khỏe cực thấp:** `GET /api/health` đạt **~6.856–7.481 req/s** (`p95` chỉ `3,222–13,314 ms`), không gây nghẽn event loop (`11,6–16,1 ms`). *(Lưu ý: `RSS peak` ở `health` cao do các lượt `media` trước đó chạy chung tiến trình Node chưa giải phóng hết bộ đệm heap/native Sharp.)*

### 4.2. Đo riêng Overhead tầng Monitoring (`/api/health`, `/api/health/ready`, `/api/metrics?format=json` — 21/12/2026)

Sau khi tích hợp tầng Monitoring (`backend/src/platform/metrics.mjs` & `server.mjs`), chạy riêng kịch bản `--scenarios health` lặp 3 lần (`10 / 25 / 50 VUs × 5s × 3 trials`, truyền `X-Metrics-Token` để đo đường đi **`200 OK`** thật thay vì `403`): tổng **70.674 requests**, **100% HTTP `200`**, **0 lỗi** (`evidence/perf/monitoring/`).

| VUs | Tổng req (3 lượt) | Tổng p95 median (ms) | p95 min–max (ms) | `/api/health` p95 (ms) | `/api/health/ready` p95 (ms) | `/api/metrics?format=json` p95 (ms) | Throughput median (req/s) | RSS peak median (MiB) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 21.519 | 11,986 | 10,672–14,247 | 11,313 | 12,361 | 11,993 | 1.446,643 | 205,934 |
| 25 | 23.755 | 24,144 | 23,575–26,037 | 22,673 | 26,440 | 24,138 | 1.588,412 | 230,832 |
| 50 | 25.400 | 42,722 | 36,732–44,667 | 41,423 | 46,071 | 40,777 | 1.698,302 | 242,887 |

- **Kết luận:** Ngay cả dưới tải closed-loop liên tục 50 VUs, cả `/api/health/ready` (có `SELECT 1` ping DB) lẫn `/api/metrics?format=json` (tính `p50/p95/p99` + histogram buckets) đều giữ `p95` trong khoảng **`11–46 ms`**, thông lượng **`1.447–1.698 req/s`** và `RSS peak` ổn định ở **`206–243 MiB`** → tầng Monitoring có overhead rất thấp so với tần suất scrape thực tế (15s/lần của Prometheus).

### 4.3. Kiểm thử tải thực tế trên Vercel + Supabase PostgreSQL bằng Locust (22/12/2026)

Bổ sung phép đo trực tiếp lên hạ tầng **Vercel Serverless (Hobby) + Supabase PostgreSQL thật** bằng **Locust `2.47.0`** (`scripts/locustfile.py`, `wait_time = 1–3s`, target `https://shopping-online-miy66js7j-team-cua-tuong.vercel.app`, 5 endpoint đọc an toàn: `/`, `/api/products`, `/api/health`, `/api/session`, `/api/ai/status`). Readiness trước khi đo (`/api/health/ready`): `db.status = ok` (`postgres`), `cognitoEnabled = true`, `rssMb = 107`, `heapUsedMb = 22,46`.

| Kịch bản | Peak VUs | Ramp-up | Thời lượng | Tổng Req | Lỗi (`500`) | Tỉ lệ lỗi | Throughput (RPS) | p50 (ms) | p95 (ms) | p99 (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1. Load | 10 | 2/s | 45s | 166 | 0 | **0,00%** | 3,72 | 490 | 2.000 | 3.200 |
| 2. Stress | 30 | 3/s | 45s | 459 | 2 | **0,44%** | 10,38 | 480 | 1.900 | 8.700 |
| 3. Spike | 50 | 10/s | 30s | 544 | 8 | **1,47%** | 18,56 | 470 | 1.100 | 4.000 |

- **Phát hiện bottleneck & hiệu quả bản vá `pg.Pool` (`backend/src/platform/store.mjs`):**
  - Trước khi vá (`pg.Pool` mặc định `max: 10`/instance): ở mức `30` VUs trên Vercel + Supabase Free, nhiều Serverless instance mở đồng thời làm cạn pool kết nối DB, gây **10–38 lỗi `HTTP 500`** ở `/api/products` cùng lỗi rải rác ở `/api/session` (2) và `/api/ai/status` (2) (~2% lỗi).
  - Sau khi vá giới hạn **`max: 2` kết nối/instance** trên Vercel (`idleTimeoutMillis: 10_000`, `connectionTimeoutMillis: 10_000`): ở `30` VUs lỗi giảm mạnh xuống còn **2 lỗi (`0,44%`)** trên 459 request (`/api/session` và `/api/ai/status` về **`0` lỗi**), `p50` ổn định ở `480 ms`.
  - Ở **Spike `50` VUs**: `GET /` (CDN) vẫn đạt `p50 = 47 ms`, `p95 = 220 ms`, `0%` lỗi; toàn hệ thống đạt **`18,56` RPS**, `p50 = 470 ms`, `p95 = 1.100 ms`, chỉ còn `1,47%` lỗi `500` do giới hạn kết nối của gói Supabase Free.

![Locust Load Test 10 VUs trên Vercel](evidence/perf/locust/number_of_users_1797915289.339.png)

![Locust Stress Test 30 VUs trên Vercel](evidence/perf/locust/number_of_users_1797915289.575.png)

![Locust Spike Test 50 VUs trên Vercel](evidence/perf/locust/number_of_users_1797915289.412.png)

- **Raw data & báo cáo HTML Locust:** [locust/summary.md](evidence/perf/locust/summary.md) · [load-10u.html](evidence/perf/locust/load-10u.html) · [stress-30u.html](evidence/perf/locust/stress-30u.html) · [spike-50u.html](evidence/perf/locust/spike-50u.html).

![p95 và throughput theo workload/VUs](evidence/perf/backend/charts.svg)

Media có nhiều request GET nhỏ, do đó percentile tổng hợp có thể che khuất upload chậm. Breakdown cần trình bày:

| VUs | Số upload/job hoàn tất | Upload p95 | Poll p95 | Số poll | Client thấy completed p50 / p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 10 | 50 / 50 | 170,741 | 3,693 | 150 | 725,753 / 749,895 |
| 25 | 125 / 125 | 365,646 | 5,232 | 375 | 731,686 / 862,030 |
| 50 | 250 / 250 | 756,907 | 13,531 | 768 | 751,064 / 1.521,922 |

## 5. Bottleneck và cải tiến

### 5.1. Xử lý ảnh và payload JSON

**Quan sát:** upload p95 tăng khoảng 4,43 lần khi concurrency tăng 10 → 50; trong khi poll p95 vẫn 13,531ms ở 50 VUs. Base64 làm payload tăng từ 1,18MB PNG lên khoảng 1,58MB JSON. Backend parse JSON, decode, đọc metadata, rotate/resize/encode PNG bằng Sharp rồi ghi BLOB. Đây là ứng viên bottleneck CPU/Sharp pool/payload, **chưa có profiler để quy toàn bộ độ trễ cho một bước**.

**Giải pháp đề xuất:** nén/resize ảnh phía client trước base64; nếu public API, cân nhắc upload binary/presigned object storage, giới hạn concurrency xử lý ảnh và quan sát queue time. Backend đã resize tới 900×900 sau decode; resize này không giảm bytes đã truyền đến Gateway. Đo lại bằng ảnh thực tế, profiler và PostgreSQL trước khi chọn mức pool hoặc hứa SLO. Chưa triển khai thay đổi upload production trong nhiệm vụ này.

### 5.2. Polling dư thừa — thử nghiệm so sánh tái hiện được

Cùng 10 VUs, media workload/ảnh/30s/2s warmup, 50 jobs hoàn tất, 0 lỗi. Fixed 25ms là tình huống poll quá dày có chủ đích; backoff dùng 100, 200, 400, 800, tối đa 1600ms. Hai lượt nối tiếp nhau trên cùng máy, không phải randomized repeated benchmark.

| Metric | Fixed 25ms | Backoff 100–1600ms |
| --- | ---: | ---: |
| Tổng requests | 992 | 300 |
| GET polling | 842 | 150 |
| Poll/job | 16,84 | 3,00 |
| Poll req/s | 28,067 | 5,000 |
| Poll p95 | 7,298ms | 3,693ms |
| Client thấy completed p95 | 566,035ms | 749,895ms |
| Jobs hoàn tất | 50 | 50 |

Backoff giảm polling **(842−150)/842 = 82,19%**, tổng requests giảm **69,76%**. Đổi lại p95 phát hiện completed tăng 183,860ms. Throughput request thấp hơn ở đây là giảm request dư thừa, không phải giảm số job hoàn tất. Chưa chứng minh giảm thời gian render hoặc hiệu năng GPU.

Frontend hiện poll cố định 1s trong `frontend/src/features/fitting-room/jobs.js`; thử nghiệm này cung cấp bằng chứng chọn chính sách cho consumer mới. Với AI nhiều chục giây, có thể cap backoff 3–5s + jitter và dừng đúng terminal/cancel; hướng dài hạn là queue + webhook có xác thực hoặc SSE. Cần đánh giá UX trước khi thay client hiện tại.

## 6. Bảo mật/quality guard cho Media & Jobs

`tests/media-jobs.test.mjs` có **7 ca con**, runner báo 8 test khi tính test cha. `npm.cmd run test:media` kiểm chứng:

| Ca | Kết quả kỳ vọng đã kiểm tra |
| --- | --- |
| A upload → create 2D → poll → ảnh PNG | 201 → 202 → 200, completed; ảnh private/no-store |
| B và Guest đọc/xóa media A, đọc job A, PATCH save/gia hạn job A | 404 NOT_FOUND + requestId; row media/job trước/sau không đổi; không xuất hiện trong history B/Guest |
| A vẫn đọc và save job sau IDOR | 200; saved=true, TTL user tăng tới khoảng 30 ngày |
| JSON upload >7.000.000 bytes | 413 BODY_LIMIT; không tạo media |
| PNG giả MIME JPEG hoặc bytes hỏng | 422 INVALID_IMAGE; không tạo media |
| Upload 12 lần hợp lệ, lần 13 | 429 RATE_LIMIT; session khác vẫn upload được |
| Avatar/try-on 35 lần, lần 36 (kể cả cache) | 429 RATE_LIMIT; GET job vẫn đọc được |
| Job/media hết hạn | Owner nhận 404; không save/hiện history; xóa ảnh gốc bằng owner thành công |

Tại mốc đo ngày 11/12/2026 (`HEAD 3af514bf`, trước khi gộp thêm Cognito & Security suite), bộ Node suite đạt **29/29 pass**, 0 fail/skip; coverage **92,85% line / 80,23% branch / 89,70% function** (`media-jobs.routes.mjs` đạt 100% cả ba; `jobs.mjs` line 96,17%, branch 78,99%, function 93,10%). Trên `HEAD` hiện hành sau khi gộp đầy đủ 8 file test Node.js, toàn bộ suite đạt **53/53 pass** (chi tiết cập nhật tại [Test_Report.md](Test_Report.md) và [node-tests-coverage.txt](evidence/tests/node-tests-coverage.txt)). Đây không phải coverage Python, browser UI hoặc PostgreSQL; Tùng tổng hợp gap toàn dự án riêng.

## 7. AI Vision Benchmark qua Gateway (An Đức Minh Trí)

Đã ghép số đo thực nghiệm ngày **15/12/2026** từ [`evidence/ai-benchmark/AI_Benchmark_Tri.md`](evidence/ai-benchmark/AI_Benchmark_Tri.md), chạy thật trên GPU qua đúng luồng HTTP Gateway (`Node v26.7.0` + SQLite `:memory:` → FastAPI `:5001`, ảnh test VITON-HD `768×1024`, commit nền `4fe10e6`).

* **Môi trường phần cứng & cấu hình đo:** GPU **AMD Radeon RX 9060 XT 16 GB** (ROCm / PyTorch `2.15.0+rocm10.2.0`), CPU Ryzen 5 7500F / 31,7 GiB RAM / Windows 11; CatVTON `mix-48k-1024`, UNet `fp16` + VAE `fp32`, **DDIM 30 bước**, `guidance 2.5`, `seed 42`, `segformer-b2-clothes-v4`, `CATVTON_OFFLOAD=auto`, `CATVTON_ATTENTION_CHUNK=auto` (chia khúc 1024, `matmul + softmax`).

| Phép đo | n | Trung bình | p50 | p95 | Lỗi | VRAM đỉnh (Process) |
| :--- | :---: | ---: | ---: | ---: | :---: | :---: |
| **Bước 1** `POST /api/ai/validate-and-matting` | 8 | 2,96 s | 2,94 s | 3,11 s | 0 | 4,23 GiB |
| **Bước 2 — Cache miss, 1 món** (nhận job `202`) | 5 | 55 ms | 54 ms | 60 ms | 0 | — |
| **Bước 2 — Cache miss, 1 món** (đầu-cuối) | 5 | **72,2 s** | 72,2 s | 73,4 s | 0 | 5,28 GiB |
| **Bước 2 — Cache miss, 2 món** (áo + quần, đầu-cuối) | 3 | **139,6 s** | 139,5 s | 140,9 s | 0 | 4,71 GiB |
| **Bước 2 — Cache miss, 3 món** (2 áo + quần, đầu-cuối) | 3 | **206,4 s** | 206,2 s | 207,1 s | 0 | 4,71 GiB |
| **Bước 2 — Cache hit SHA-256** (`200`, `cached=true`, tải ảnh) | 99 | **58,5 ms** | 59,3 ms | 81,0 ms | 0 (0%) | — |
| Khởi động lạnh (request đầu: nạp trọng số + MIOpen) | 1 | bước 1: 7,7 s; try-on: 119,3 s | — | — | 0 | 5,67 GiB |

* **Nhận xét & cải tiến đã chứng minh (123 requests chính + 3.188 lượt poll, 0 lỗi):**
  * **Cache hit SHA-256 nhanh hơn cache miss 1 món ~1.230 lần** (`72,2 s → 58,5 ms`, giảm `99,92%`; `17,1 req/s` khi hit so với `0,014 req/s` khi miss). Gateway trả `202 Accepted` trong `52–93 ms`, không bị chặn bởi GPU.
  * **Tối ưu attention trên ROCm Windows:** Chuyển attention từ SDPA `math` (36 GiB OOM nếu không chia khúc; `156,7 s` nếu chia khúc SDPA) sang chia khúc `1024` bằng **`matmul + softmax`** giúp giảm thời gian 1 món xuống **`43,4 s`** (nhanh hơn `3,6×`, VRAM tensor thực tế `3,74 GB`; đo trực tiếp trên runtime ngày 12/12 với `dpm++` 20 bước).
  * **Chất lượng HR-VITON tự train (2.032 cặp VITON-HD, `384×512`):** `SSIM 0.8629`, `FID 13.75 / 16.18`, `CLIP 26.18 / 27.79` (giữ làm engine rollback CPU).
* **Giới hạn & lưu ý phiên bản:**
  * Phép đo dùng **RX 9060 XT 16 GB** (`4fe10e6`), **chưa có log đo trên RTX 3050 6 GB** (nơi GPU buộc sequential offload CPU nên mỗi món sẽ chậm hơn).
  * Bảng trên đo cấu hình mặc định hiện tại, sau khi PR #49 đổi `dpm++` 20 bước sang **`ddim` 30 bước** và **`VAE fp32`**. Đối chứng cùng buổi đo, `dpm++` 20 bước mất `45,9 s`/món, tức cấu hình mới chậm hơn khoảng 57%. Chưa có điểm chất lượng để so hai cấu hình.
  * Render quá 300 s sẽ lỗi `AI_UNAVAILABLE`, vì `fetch` của Node ngắt sau 300 s dù `AI_TRYON_TIMEOUT_MS` đặt cao hơn.
* **Raw data AI:** [AI_Benchmark_Tri.md](evidence/ai-benchmark/AI_Benchmark_Tri.md) · [summary.json](evidence/ai-benchmark/summary.json) · [requests.csv](evidence/ai-benchmark/requests.csv) · [vram.csv](evidence/ai-benchmark/vram.csv) · [rocm-attention-before-after.txt](evidence/ai-benchmark/rocm-attention-before-after.txt).

## 8. Tái hiện và kiểm tra raw data

```powershell
# Tất cả chạy từ root; không cần .env hoặc GPU
npm.cmd run test:media
node scripts/load-test.mjs --help
node scripts/load-test.mjs --vus 10,25,50 --duration 30 --warmup 2 --out .runtime/qa/week15-backend
node scripts/load-test.mjs --vus 10,25,50 --duration 10 --warmup 1 --runs 3 --scenarios read,stateful,media,health --out .runtime/qa/week15-repeated
node scripts/load-test.mjs --vus 10 --duration 30 --warmup 2 --scenarios media --polling fixed --out .runtime/qa/week15-polling-fixed
```

- [Repeated 3-trial summary JSON](evidence/perf/repeated/summary.json), [aggregates CSV](evidence/perf/repeated/aggregates.csv), [per-trial CSV](evidence/perf/repeated/summary.csv), [raw CSV gzip](evidence/perf/repeated/requests.csv.gz), [chart](evidence/perf/repeated/charts.svg).
- [Monitoring overhead 3-trial summary JSON](evidence/perf/monitoring/summary.json), [aggregates CSV](evidence/perf/monitoring/aggregates.csv), [raw CSV gzip](evidence/perf/monitoring/requests.csv.gz), [chart](evidence/perf/monitoring/charts.svg).
- [Backend summary JSON](evidence/perf/backend/summary.json), [CSV](evidence/perf/backend/summary.csv), [raw CSV gzip](evidence/perf/backend/requests.csv.gz), [chart](evidence/perf/backend/charts.svg) *(lưu ý xem ghi chú đối chiếu máy đo tại §4)*.
- [Fixed-poll summary JSON](evidence/perf/polling-fixed/summary.json), [raw CSV gzip](evidence/perf/polling-fixed/requests.csv.gz).
- `requests.csv.gz` có từng request: run (kèm hậu tố `-t1/-t2/-t3` khi `--runs > 1`), VU index, offset, endpoint label (không UUID/cookie), status, latency, expected status, error code. Đọc bằng công cụ gzip hoặc Python `gzip.open(..., 'rt')`.
- UUID trong demo/tests chỉ sống trong DB kiểm thử; không dùng để truy cập lại sau khi script kết thúc.

## 9. Hạn chế và phép đo tiếp theo

1. Đã bổ sung đo lặp **3 lượt (`--runs 3`)** kèm `median [min–max]`, `RSS/Heap peak` và `event-loop lag` (§4.1); tuy nhiên máy Windows vẫn không được cô lập hoàn toàn khỏi ứng dụng nền, chưa có soak test nhiều giờ hoặc load từ máy độc lập. Ngoài ra các scenario chạy nối tiếp trong cùng tiến trình Node nên `RSS peak` của scenario sau chịu ảnh hưởng native buffer từ `media` trước đó.
2. Client và server cùng process, SQLite synchronous, không có mạng Internet/TLS/PostgreSQL. Trên máy đo hiện tại **chưa cài Docker**, nên chưa chạy đối chứng PostgreSQL container (`docker compose up -d`). Chưa xác định năng lực production hoặc DB contention thật.
3. Closed-loop có thể che latency lúc quá tải (coordinated omission); chưa đo arrival rate cố định, queue wait hoặc CPU%. Throughput read `2.011–2.198 req/s` và health `6.856–7.481 req/s` chỉ là quan sát local.
4. Kịch bản `health` trong §4.1 chạy trước khi thêm Monitoring nên chỉ đo `GET /api/health`; §4.2 đã bổ sung đo đầy đủ cả `/api/health`, `/api/health/ready` và `/api/metrics?format=json` (`200 OK` qua `X-Metrics-Token`, 70.674 req, 0 lỗi). Trong môi trường production có PostgreSQL/AI từ xa, cần đo lại `/api/health/ready` khi AI service đang bật.
5. Media dùng ảnh nhiễu xác định và 2D renderer có delay nội bộ 150+320ms; chưa đại diện phân bố ảnh/người dùng hoặc inference GPU thật. Không đánh giá chất lượng hình ảnh từ thử nghiệm này.
6. Quota ở memory theo process; chưa kiểm tra nhiều replicas. GET polling hiện không có rate-limit riêng; cần giới hạn tại Gateway khi mở public API.
7. Không thay code production để tối ưu trong nhiệm vụ này. Cải tiến được đo là lựa chọn lịch polling trong harness; upload optimization, DB từ xa, queue/webhook và benchmark GPU cần đo riêng trước khi release.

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

Đã ghép số đo thực nghiệm ngày **15/12/2026** từ [`evidence/ai-benchmark/AI_Benchmark_Tri.md`](evidence/ai-benchmark/AI_Benchmark_Tri.md), chạy thật trên GPU qua đúng luồng HTTP Gateway (`Node v26.7.0` + SQLite `:memory:` → FastAPI `:5001`, ảnh test VITON-HD `768×1024`, commit nền `9258ad6`).

* **Môi trường phần cứng & cấu hình đo:** GPU **AMD Radeon RX 9060 XT 16 GB** (ROCm / PyTorch `2.15.0+rocm10.2.0`), CPU Ryzen 5 7500F / 31,7 GiB RAM / Windows 11; CatVTON `mix-48k-1024`, UNet `fp16` + VAE `fp32`, **DDIM 30 bước**, `guidance 2.5`, `seed 42`, `segformer-b2-clothes-v4`, `CATVTON_OFFLOAD=auto`, `CATVTON_ATTENTION_CHUNK=auto` (chia khúc 1024, `matmul + softmax`).

| Phép đo | n | Trung bình | p50 | p95 | Lỗi | VRAM đỉnh (Process) |
| :--- | :---: | ---: | ---: | ---: | :---: | :---: |
| **Bước 1** `POST /api/ai/validate-and-matting` | 8 | 4,44 s | 4,39 s | 4,87 s | 0 | 4,83 GiB |
| **Bước 2 — Cache miss, 1 món** (nhận job `202`) | 5 | 58 ms | 56 ms | 72 ms | 0 | — |
| **Bước 2 — Cache miss, 1 món** (đầu-cuối) | 5 | **76,6 s** | 77,0 s | 77,8 s | 0 | 7,43 GiB |
| **Bước 2 — Cache miss, 2 món** (áo + quần, đầu-cuối) | 3 | **146,2 s** | 146,0 s | 148,1 s | 0 | 7,43 GiB |
| **Bước 2 — Cache miss, 3 món** (2 áo + quần, đầu-cuối) | 3 | **216,4 s** | 215,7 s | 218,9 s | 0 | 7,43 GiB |
| **Bước 2 — Cache hit SHA-256** (`200`, `cached=true`, tải ảnh) | 99 | **65,4 ms** | 63,9 ms | 90,4 ms | 0 (0%) | — |
| Khởi động lạnh (request đầu: nạp trọng số + MIOpen) | 1 | bước 1: 9,1 s; try-on: 120,6 s | — | — | 0 | 6,52 GiB |

* **Nhận xét & cải tiến đã chứng minh (123 requests chính + 3.667 lượt poll, 0 lỗi):**
  * **Cache hit SHA-256 nhanh hơn cache miss 1 món ~1.170 lần** (`76,6 s → 65,4 ms`, giảm `99,91%`; `15,3 req/s` khi hit so với `0,013 req/s` khi miss). Gateway trả `202 Accepted` trong `50–108 ms`, không bị chặn bởi GPU.
  * **Tối ưu attention trên ROCm Windows:** Chuyển attention từ SDPA `math` (36 GiB OOM nếu không chia khúc; `156,7 s` nếu chia khúc SDPA) sang chia khúc `1024` bằng **`matmul + softmax`** giúp giảm thời gian 1 món xuống **`43,4 s`** (nhanh hơn `3,6×`, VRAM tensor thực tế `3,74 GB`; đo trực tiếp trên runtime ngày 12/12 với `dpm++` 20 bước).
  * **Chất lượng HR-VITON tự train (2.032 cặp VITON-HD, `384×512`):** `SSIM 0.8629`, `FID 13.75 / 16.18`, `CLIP 26.18 / 27.79` (giữ làm engine rollback CPU).
* **Giới hạn & lưu ý phiên bản:**
  * Phép đo dùng **RX 9060 XT 16 GB** (`9258ad6`), **chưa có log đo trên RTX 3050 6 GB** (nơi GPU buộc sequential offload CPU nên mỗi món sẽ chậm hơn).
  * Bảng trên đo cấu hình mặc định hiện tại, sau khi PR #49 đổi `dpm++` 20 bước sang **`ddim` 30 bước** và **`VAE fp32`**. Đo trực tiếp trên runtime, `dpm++` 20 bước mất `45,7 s`/món so với `67,2 s` của `ddim` 30 bước, tức cấu hình hiện tại chậm hơn khoảng 47%. Chưa có điểm chất lượng để so hai cấu hình.
  * Render quá 300 s trước đây lỗi `AI_UNAVAILABLE` do `fetch` của Node ngắt sau 300 s; PR #51 đã xử lý bằng cách nộp job rồi hỏi kết quả.
* **Raw data AI:** [AI_Benchmark_Tri.md](evidence/ai-benchmark/AI_Benchmark_Tri.md) · [summary.json](evidence/ai-benchmark/summary.json) · [requests.csv](evidence/ai-benchmark/requests.csv) · [vram.csv](evidence/ai-benchmark/vram.csv) · [rocm-attention-before-after.txt](evidence/ai-benchmark/rocm-attention-before-after.txt).

## 8. Tái hiện và kiểm tra raw data

```powershell
# Tất cả chạy từ root; không cần .env hoặc GPU
npm.cmd run test:media
node scripts/load-test.mjs --help
node scripts/load-test.mjs --vus 10,25,50 --duration 30 --warmup 2 --out .runtime/qa/week15-backend
node scripts/load-test.mjs --vus 10 --duration 30 --warmup 2 --scenarios media --polling fixed --out .runtime/qa/week15-polling-fixed
```

- [Backend summary JSON](evidence/perf/backend/summary.json), [CSV](evidence/perf/backend/summary.csv), [raw CSV gzip](evidence/perf/backend/requests.csv.gz), [chart](evidence/perf/backend/charts.svg).
- [Fixed-poll summary JSON](evidence/perf/polling-fixed/summary.json), [raw CSV gzip](evidence/perf/polling-fixed/requests.csv.gz).
- `requests.csv.gz` có từng request: run, VU index, offset, endpoint label (không UUID/cookie), status, latency, expected status, error code. Đọc bằng công cụ gzip hoặc Python `gzip.open(..., 'rt')`.
- UUID trong demo/tests chỉ sống trong DB kiểm thử; không dùng để truy cập lại sau khi script kết thúc.

## 9. Hạn chế và phép đo tiếp theo

1. Một lần chạy cho mỗi cấu hình, máy Windows không được cô lập khỏi ứng dụng nền (browser smoke có chạy trong một phần giai đoạn read), chưa có repeated trials/confidence intervals, soak test nhiều giờ hoặc load từ máy độc lập. Nên lặp ≥3 lần, đổi thứ tự và chốt median/dispersion.
2. Client và server cùng process, SQLite synchronous, không có mạng Internet/TLS/PostgreSQL. Chưa xác định năng lực production hoặc DB contention thật.
3. Closed-loop có thể che latency lúc quá tải (coordinated omission); chưa đo arrival rate cố định, queue wait, CPU/memory peak hoặc event-loop lag. Throughput read 1.564,425–1.780,539 req/s chỉ là quan sát local.
4. Media dùng ảnh nhiễu xác định và 2D renderer có delay nội bộ 150+320ms; chưa đại diện phân bố ảnh/người dùng hoặc inference GPU thật. Không đánh giá chất lượng hình ảnh từ thử nghiệm này.
5. Quota ở memory theo process; chưa kiểm tra nhiều replicas. GET polling hiện không có rate-limit riêng; cần giới hạn tại Gateway khi mở public API.
6. Không thay code production để tối ưu trong nhiệm vụ này. Cải tiến được đo là lựa chọn lịch polling trong harness; upload optimization, DB từ xa, queue/webhook và benchmark GPU cần đo riêng trước khi release.

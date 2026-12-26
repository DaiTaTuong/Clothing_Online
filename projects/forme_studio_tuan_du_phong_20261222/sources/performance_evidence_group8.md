# performance_evidence_group8

![performance_evidence_group8_p1_0.png](performance_evidence_group8_files/performance_evidence_group8_p1_0.png)

**SERVICE-ORIENTED ARCHITECTURE (SOA) • PERFORMANCE & OBSERVABILITY**

# PERFORMANCE EVIDENCE REPORT — FORME° STUDIO

Bằng chứng Hiệu năng Production (Locust trên Vercel + Supabase), 5 Kịch bản Load Test, AI GPU Benchmark & Giám sát Live Grafana/Prometheus **Production Target:**https://shopping-online- **Thời điểm thu thập:**22/12/2026 eight.vercel.app **Công cụ đo:**Locust 2.47 • Node 5-Scenarios • **Hạ tầng:**Vercel Serverless + Supabase PG + GPU (RX Prometheus/Grafana 9060 XT / RTX 3050)

## 18.56 RPS 0.00% 1,738 RPS 58.5 ms

Locust Spike 50 VUs Lỗi ở Load 10 VUs (Vercel) Breakpoint 120 VUs (Local) AI Cache Hit (~1,230× (Vercel) nhanh hơn)

### 1. Số liệu Giám sát Thực tế từ Grafana, Prometheus & Uptime Kuma (22/12/2026)

Hệ thống giám sát 4 Golden Signals chạy trên Docker Desktop ( docker-compose.monitoring.yml) kết nối trực tiếp tớihttps://shopping-online-eight.vercel.app/api/metricsbằng Bearer Token:

|Golden Signal / Chỉ<br>số|Nguồn đo trực tiếp|Giá trị thực tế<br>(22/12/2026)|Đánh giá SLO|
|---|---|---|---|
|Availability (Target|Prometheus up{job="forme-studio-<br>vercel"}|1 (UP)|ĐẠT Scrape duration: 280<br>ms|
|UP)||||
|Uptime 24h & SSL|Uptime Kuma ( /api/health/ready mỗi 60s)|98.58%|SSL hợp lệ đến 2027-01-29|
|Latency p50 / p95 /<br>p99|Prometheus<br>http_request_duration_ms_bucket|6.39 / 3,850 /<br>4,770 ms|ALERT FIRING p95 cao do<br>cold start + DB xuyên vùng|
|Saturation<br>(Memory RSS /<br>Heap)|forme_memory_rss_bytes / heap_used|103.57 / 19.34 MiB|ĐẠT Rất thấp so với<br>ngưỡng 512 MiB|
|Errors (HTTP 5xx<br>Rate)|http_errors_total & Alert<br>FormeHigh5xxErrorRate|0%|INACTIVE Không có lỗi 5xx|

FORME° Studio (SOA) — performance_evidence_group8

Trang 1 / 7

<!-- Page 2 -->

![performance_evidence_group8_p2_1.jpeg](performance_evidence_group8_files/performance_evidence_group8_p2_1.jpeg)

![performance_evidence_group8_p2_2.png](performance_evidence_group8_files/performance_evidence_group8_p2_2.png)

*Hình 1: Dashboard Grafana "FORME° Studio — 4 Golden Signals" truy cập trực tiếp tại http://localhost:3000 ngày 22/12/2026.*

![performance_evidence_group8_p2_3.jpeg](performance_evidence_group8_files/performance_evidence_group8_p2_3.jpeg)

![performance_evidence_group8_p2_4.png](performance_evidence_group8_files/performance_evidence_group8_p2_4.png)

*Hình 2: Prometheus Target (forme-studio-vercel: 1/1 UP) đang scrape trực tiếp từ Vercel Production.*

FORME° Studio (SOA) — performance_evidence_group8

Trang 2 / 7

<!-- Page 3 -->

![performance_evidence_group8_p3_5.jpeg](performance_evidence_group8_files/performance_evidence_group8_p3_5.jpeg)

![performance_evidence_group8_p3_6.png](performance_evidence_group8_files/performance_evidence_group8_p3_6.png)

*Hình 3: Prometheus Alerts — FormeHighP95Latency kích hoạt cảnh báo thực chứng khi p95 vượt ngưỡng SLO 500ms.*

FORME° Studio (SOA) — performance_evidence_group8

Trang 3 / 7

<!-- Page 4 -->

### 2. Load / Stress / Spike Test bằng Locust trên Production (Vercel + Supabase PG)

Thực thi bằngscripts/locustfile.py(Locust2.47.0) trực tiếp vào bản deploy Vercel kết nối Supabase PostgreSQL thật:

|Kịch bản|VUs|Thời lượng|Tổng Req|Lỗi 500|Tỉ lệ lỗi|RPS|p50 (ms)|p95 (ms)|p99 (ms)|
|---|---|---|---|---|---|---|---|---|---|
|1. Load|10|45s|166|0|0.00%|3.72|490|2,000|3,200|
|2. Stress|30|45s|459|2|0.44%|10.38|480|1,900|8,700|
|3. Spike|50|30s|544|8|1.47%|18.56|470|1,100|4,000|

**Hiệu quả tối ưu thực chứng (Bản vá**pg.Pool max: 2**trên Vercel Serverless):**Ở mức Stress 30 VUs, trước khi vá ( max: 10mặc định) ghi nhận 10–38 lỗiHTTP 500(~2.0%) do cạn pool Supabase Free; sau khi giới hạnmax: 2 trongstore.mjs , lỗi giảm còn**0.44%**và/api/session ,/api/ai/statusđạt**0.00% lỗi**. Frontend CDN ( GET / ) giữp50 = 46–47 msvà0%lỗi ở mọi mức tải.

![performance_evidence_group8_p4_7.jpeg](performance_evidence_group8_files/performance_evidence_group8_p4_7.jpeg)

![performance_evidence_group8_p4_8.png](performance_evidence_group8_files/performance_evidence_group8_p4_8.png)

*Hình 4: Biểu đồ Locust — Kịch bản Load 10 VUs (0.00% lỗi, p50 = 490 ms).*

FORME° Studio (SOA) — performance_evidence_group8

Trang 4 / 7

<!-- Page 5 -->

![performance_evidence_group8_p5_9.jpeg](performance_evidence_group8_files/performance_evidence_group8_p5_9.jpeg)

![performance_evidence_group8_p5_10.png](performance_evidence_group8_files/performance_evidence_group8_p5_10.png)

*Hình 5: Biểu đồ Locust — Kịch bản Stress 30 VUs sau bản vá pg.Pool max:2 (0.44% lỗi, 10.38 RPS).*

FORME° Studio (SOA) — performance_evidence_group8

Trang 5 / 7

<!-- Page 6 -->

![performance_evidence_group8_p6_11.jpeg](performance_evidence_group8_files/performance_evidence_group8_p6_11.jpeg)

![performance_evidence_group8_p6_12.png](performance_evidence_group8_files/performance_evidence_group8_p6_12.png)

*Hình 6: Biểu đồ Locust — Kịch bản Spike 50 VUs (18.56 RPS, p50 = 470 ms, p95 = 1,100 ms).*

FORME° Studio (SOA) — performance_evidence_group8

Trang 6 / 7

<!-- Page 7 -->

### 3. Kiểm thử 5 Kịch bản Chuẩn & 4 Golden Signals (Node.js Benchmark)

Thực thi bằngnpm run test:load:5( scripts/load-test-5-scenarios.mjs, 12 CPUs,sqlite:memory) đánh giá năng lực xử lý thuần của API Gateway:

|Kịch bản|Peak|Tổng<br>RPS||p50|p95|p99|Lỗi|CPU|RSS Peak|
|---|---|---|---|---|---|---|---|---|---|
||VUs|Req|(ms)||(ms)|(ms)|5xx|(%)|(MiB)|
|1. Load|25|5,645<br>1,405.05||9.15|15.58|20.88|0|9.14%|191.46|
|2. Stress|80|6,160<br>1,125.28|47.87||101.93|110.43|0|9.01%|214.57|
|3. Spike|90|5,197<br>1,281.67|50.19||77.94|102.93|0|8.03%|217.28|
|4. Soak|25|8,608<br>1,431.60||8.74|14.85|22.75|0|8.70%|212.80|
|5.|120|10,556<br>1,738.03|47.11||67.58|77.11|0|10.08%|215.33|
|Breakpoint|FORME Studio — 5 Performance Scenarios (Blue: RPS \| Orange: p95 Latency ms)<br>101.93ms<br>1738.03<br>1431.6<br>1405.05<br>77.94ms<br>1281.67<br>67.58ms<br>1125.28<br>15.58ms<br>14.85ms|||||||||
||1. Load|2. Stress|||3. Spike|4. Soak||5. Breakpoint||
||Hình 7: Biểu đồ 4 Golden Signals qua|||5 kịch|bản (Load, Stress, Spike, Soak, Breakpoint).|||||
|. AI Vision Benchmark & Hiệu quả Cache SHA-256||||||||||
|Tác vụ AI (CatVTON • DDIM 30 bước • 768×1024|||•||Trung bình||p95|Ghi chú||
|RX 9060 XT 16GB)||||||||||
|Bước 1: validate-and-matting|||||2.94 s (p50)||3.12 s|8/8 ảnh hợp lệ||
|Gateway nhận job bất đồng bộ ( 202 Accepted )|||||52–93 ms|<|100 ms|Không khóa luồng web||
|Bước 2: Cache Miss 1 món /||2 món / 3 món||72.2 / 139.6 /||73.4 /|140.9 /|VRAM đỉnh 5.28–5.67 GiB||
||||||206.4 s||207.1 s|||
|Bước 2: Cache|Hit SHA-256 (99 req, 0 lỗi)||||58.5 ms|81.0 ms||Nhanh hơn cache miss<br>~1,230 lần||

**Tối ưu polling:**Chuyển sang exponential backoff (100–1600ms) ở 10 VUs giảm**82.19%**số lượng request GET

( 842 → 150). Chất lượng HR-VITON tự train đạt**SSIM 0.8629**, FID 13.75/16.18.

FORME° Studio (SOA) — performance_evidence_group8

Trang 7 / 7

# Performance-Test-Report

![Performance-Test-Report_p1_0.png](Performance-Test-Report_files/Performance-Test-Report_p1_0.png)

**FORME° STUDIO (NHÓM 8) • QUALITY ENGINEERING**

# PERFORMANCE TEST REPORT — FORME° STUDIO

Báo cáo Tổng hợp Kiểm thử Hiệu năng: Ma trận Lặp 3 lần (877.553 Req), Overhead Monitoring, Polling Backoff, 5 Kịch bản & Production Locust **Phạm vi đo:**Local Baseline (Node 26) & Production (Vercel **Ngày lập báo cáo:**22/12/2026 + Supabase) **Tổng mẫu đo:**> 1.000.000 HTTP requests (0 lỗi 5xx ở **Giám sát Live:**Prometheus + Grafana (4 Golden Signals) + Baseline) Uptime Kuma

## 877,553 -82.19% 1,698 RPS 0.44%

Requests Ma trận lặp 3 lần (0 Giảm GET Polling nhờ Backoff Monitoring Overhead (p95 Lỗi Stress 30 VUs sau vá lỗi) 42.7ms) pg.Pool

### 1. Mục tiêu & Phương pháp Thực nghiệm

**Tách bạch 3 lớp đo:**(1)*Local Baseline*trên SQLite:memory:để đo giới hạn thuần của API Gateway & Event-Loop;

(2)*Production Cloud*bằng**Locust 2.47**bắn trực tiếp vào Vercel Serverless + Supabase PostgreSQL thật; (3)*AI* *Vision GPU*đo suy luận CatVTON thực tế.

**Thống kê chuẩn xác:**Latency đo bằngperformance.now()từ trướcfetchđến khi đọc xong body; tính p50/p95/p99theo**nearest rank**; đo lặp 3 lần ( --runs 3 ) lấy trung vị (median) & dảimin–max ; ghi nhận đầy đủ**4** **Golden Signals**(Latency, Traffic, Errors, Saturation: CPU%, RSS MiB, Event-Loop Lag).

### 2. Ma trận Kiểm thử Tải Lặp 3 lần (877.553 Requests — 0 Lỗi)

Thực thi trên**Intel Core i7-13620H (16 logical CPUs) / 15.6 GiB RAM / Node v26.13.1**: 4 kịch bản × 3 mức VUs (10/25/50) × 3 lượt (36 lượt chạy,**0 lỗi mạng/5xx/429**):

|Workload|VUs|Tổng Req (3<br>lượt)|p50 (ms)|p95 median<br>(ms)|p95 min–max|RPS<br>median|RSS Peak<br>(MiB)|Loop Lag<br>p95|
|---|---|---|---|---|---|---|---|---|
|Read|10 / 25 /<br>50|189,686|4.3 / 11.2 /<br>21.9|9.2 / 19.6 /<br>34.6|34.2–34.8 (50<br>VU)|2,198.5|294.7|25.8 ms|
|Stateful|10 / 25 /<br>50|29,836|3.6 / 7.8 /<br>17.2|7.9 / 16.7 /<br>30.6|30.2–37.1 (50<br>VU)|585.0|316.7|22.8 ms|
|Media|10 / 25 /<br>50|3,063|1.8 / 2.0 /<br>2.6|152.7 / 300.4 /<br>631.3|629.1–657.6<br>(50 VU)|60.1|685.0|16.9 ms|
|Health|10 / 25 /<br>50|654,968|1.0 / 2.7 /<br>6.1|3.2 / 6.8 / 13.3|13.1–13.6 (50<br>VU)|7,481.2|565.4|16.1 ms|

FORME° Studio (Nhóm 8) — Performance-Test-Report

Trang 1 / 4

<!-- Page 2 -->

FORME Studio - HTTP loopback / SQLite / no GPU (backoff, median of 3 runs) p95 response latency (ms), lower is better Throughput (req/s), workload dependent read / 10 VUs (n=3) 9.164 ms (8.435–9.533) 2011.297 read / 25 VUs (n=3) 19.641 ms (18.635–19.745) 2113.732 read / 50 VUs (n=3) 34.588 ms (34.171–34.77) 2198.461 stateful / 10 VUs (n=3) 7.893 ms (7.396–8.062) 117 stateful / 25 VUs (n=3) 16.671 ms (14.409–16.866) 292.5 stateful / 50 VUs (n=3) 30.633 ms (30.233–37.062) 585 media / 10 VUs (n=3) 152.749 ms (130.588–157.435) 12 media / 25 VUs (n=3) 300.368 ms (296.196–318.081) 30 media / 50 VUs (n=3) 631.272 ms (629.116–657.644) 60.1 health / 10 VUs (n=3) 3.222 ms (3.187–3.278) 7291.1 health / 25 VUs (n=3) 6.836 ms (6.7–7.074) 7481.156 health / 50 VUs (n=3) 13.314 ms (13.068–13.616) 6855.829 *Hình 1: Phân bố p95 median và khoảng min–max qua 3 lượt đo lặp trên 4 kịch bản.*

### 3. Tối ưu Chính sách Polling & Overhead tầng Monitoring

**So sánh Polling (10 VUs):**Exponential backoff (100–1600ms) giảm**82.19%**số requestGET /api/jobs/:id( 842 → 150lượt) so với fixed 25ms, chỉ đánh đổi +183.9 ms độ trễ nhận biết hoàn tất.

**Đo Overhead Monitoring (70.674 requests, 100% HTTP 200):**Gọi đồng thời/api/health ,/api/health/ready (ping DB thật) và/api/metrics?format=jsonở 50 VUs đạt**1,698.3 req/s**,p95 = 42.7 ms , RSS ổn định206–243 MiB → tần suất scrape 15s/lần của Prometheus hầu như không gây tải lên hệ thống.

FORME° Studio (Nhóm 8) — Performance-Test-Report

Trang 2 / 4

<!-- Page 3 -->

### 4. Kiểm thử 5 Kịch bản Chuẩn (Load, Stress, Spike, Soak, Breakpoint)

|Kịch bản ( npm run|Peak<br>VUs|Tổng<br>Req|RPS|p50<br>(ms)|p95<br>(ms)|p99<br>(ms)|Lỗi<br>5xx|CPU<br>(%)|RSS<br>Peak|
|---|---|---|---|---|---|---|---|---|---|
|test:load:5 )||||||||||
|1. Load|25|5,645|1,405.05|9.15|15.58|20.88|0|9.14%|191.5<br>MiB|
|2. Stress|80|6,160|1,125.28|47.87|101.93|110.43|0|9.01%|214.6<br>MiB|
|3. Spike|90|5,197|1,281.67|50.19|77.94|102.93|0|8.03%|217.3<br>MiB|
|4. Soak|25|8,608|1,431.60|8.74|14.85|22.75|0|8.70%|212.8<br>MiB|
|5. Breakpoint|120|10,556|1,738.03|47.11|67.58|77.11|0|10.08%|215.3<br>MiB|

**FORME Studio — 5 Performance Scenarios (Blue: RPS | Orange: p95 Latency ms)** 101.93ms 1738.03 1431.6 1405.05 77.94ms 1281.67 67.58ms 1125.28 15.58ms 14.85ms **1. Load** **2. Stress** **3. Spike** **4. Soak** **5. Breakpoint** *Hình 2: Biểu đồ 4 Golden Signals qua 5 kịch bản Load / Stress / Spike / Soak / Breakpoint.*

### 5. Kiểm thử Production (Locust trên Vercel + Supabase) & Grafana Live

|Kịch bản Production (Locust 2.47)|VUs|Tổng Req|Lỗi 500|Tỉ lệ lỗi|RPS|p50 (ms)|p95 (ms)|
|---|---|---|---|---|---|---|---|
|1. Load (45s)|10|166|0|0.00%|3.72|490|2,000|
|2. Stress (45s, sau vá pg.Pool max:2 )|30|459|2|0.44%|10.38|480|1,900|
|3. Spike (30s, ramp 10/s)|50|544|8|1.47%|18.56|470|1,100|

FORME° Studio (Nhóm 8) — Performance-Test-Report

Trang 3 / 4

<!-- Page 4 -->

![Performance-Test-Report_p4_1.png](Performance-Test-Report_files/Performance-Test-Report_p4_1.png)

*Hình 3: Giám sát realtime trên Grafana (Vercel Production: UP, RSS 103.57 MiB, Heap 19.34 MiB, p50 6.39 ms).*

### 6. Phân tích Điểm nghẽn (Bottlenecks) & Giải pháp Cải tiến

|Điểm nghẽn phát hiện|Bằng chứng số liệu|Giải pháp đã áp dụng / Đề xuất tiếp theo|
|---|---|---|
|1. Cạn Pool kết nối<br>Supabase Free ở tải cao|Stress 30 VUs trên Vercel gây<br>~2% lỗi HTTP 500 trước khi vá|Đã vá: giới hạn pg.Pool max: 2 trên Vercel → lỗi giảm xuống<br>0.44%. Đề xuất đặt DB cùng region với Vercel để giảm p95 từ<br>3.85s xuống <500ms.|
|2. Decode/Resize ảnh<br>base64 + Sharp|Media 50 VUs đẩy p95 = 631<br>ms và RSS = 685 MiB (gấp<br>2.3× Read)|Đã thu nhỏ ảnh phía trình duyệt (1600px JPEG). Đề xuất chuyển<br>sang multipart/presigned URL upload trực tiếp lên Object<br>Storage.|
|3. Suy luận UNet 30<br>bước của CatVTON|Chiếm ~91% thời gian render<br>(72.2s/món) khi cache miss|Đã áp dụng: Cache SHA-256 (58.5ms, nhanh 1,230×), Async 202<br>Accepted , Attention Chunking (3.6×). Đề xuất thêm Redis queue<br>+ Webhook/SSE.|

FORME° Studio (Nhóm 8) — Performance-Test-Report

Trang 4 / 4

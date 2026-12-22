# Báo cáo Load / Stress / Spike Testing bằng Locust trên Vercel + Supabase PostgreSQL

- **Target:** `https://shopping-online-miy66js7j-team-cua-tuong.vercel.app`
- **Hạ tầng:** Vercel Serverless (Hobby) + Supabase PostgreSQL (`pg.Pool` `max: 2` trên Vercel)
- **Công cụ:** Locust `2.47.0` (`scripts/locustfile.py`)
- **Thời điểm đo:** 22/12/2026 (`11:46 – 11:48`)
- **Readiness trước khi đo (`/api/health/ready`):** `db.status = ok` (`postgres`), `cognitoEnabled = true`, `rssMb = 107`, `heapUsedMb = 22.46`.

## 1. Tổng hợp 3 kịch bản trên Production/Vercel

| Kịch bản | Peak VUs | Ramp-up | Thời lượng | Tổng Req | Lỗi (`500`) | Tỉ lệ lỗi | Throughput (RPS) | p50 (ms) | p95 (ms) | p99 (ms) | Báo cáo HTML |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1. Load | 10 | 2/s | 45s | 166 | 0 | **0.00%** | 3.72 | 490 | 2,000 | 3,200 | [load-10u.html](./load-10u.html) |
| 2. Stress | 30 | 3/s | 45s | 459 | 2 | **0.44%** | 10.38 | 480 | 1,900 | 8,700 | [stress-30u.html](./stress-30u.html) |
| 3. Spike | 50 | 10/s | 30s | 544 | 8 | **1.47%** | 18.56 | 470 | 1,100 | 4,000 | [spike-50u.html](./spike-50u.html) |

## 2. So sánh hiệu quả bản vá `pg.Pool` (`max: 2` trên Vercel) ở mức `30` VUs

| Chỉ số (30 VUs) | Trước khi vá (`max: 10` mặc định) | Sau khi vá (`max: 2` trên Vercel) |
|---|---:|---:|
| Lỗi `GET /api/products` (`HTTP 500`) | 10–38 lỗi (~2.0%) | **2 lỗi (0.44%)** |
| Lỗi `GET /api/session` & `/api/ai/status` | 2 + 2 lỗi | **0 lỗi (0.00%)** |
| Độ trễ trung vị `p50` | 480 ms | **480 ms** |

## 3. Biểu đồ thực nghiệm Locust (RPS, Response Times & Number of Users)

*(Mỗi file PNG xuất từ Locust HTML gộp đầy đủ cả 3 biểu đồ: `Total Requests per Second`, `Response Times (ms)` và `Number of Users` cho từng kịch bản.)*

### 3.1. Kịch bản 1 — Load Test (`10` VUs, `45s`, `0.00%` lỗi)
![Locust Load Test 10 VUs](./number_of_users_1797915289.339.png)

### 3.2. Kịch bản 2 — Stress Test (`30` VUs, `45s`, `0.44%` lỗi sau bản vá `max: 2`)
![Locust Stress Test 30 VUs](./number_of_users_1797915289.575.png)

### 3.3. Kịch bản 3 — Spike Test (`50` VUs, `10` users/s, `30s`, `18.56` RPS, `1.47%` lỗi)
![Locust Spike Test 50 VUs](./number_of_users_1797915289.412.png)

## 4. Phân tích & Điểm nghẽn ghi nhận
- **Frontend CDN (`GET /`):** Cực nhanh và ổn định ở mọi mức tải (`p50 = 46–47 ms`, `p95 = 120–220 ms`, `0%` lỗi ngay cả ở Spike `50` VUs).
- **Liveness (`GET /api/health`):** `0%` lỗi ở cả 3 kịch bản (`p50 = 270–280 ms`).
- **Hiệu ứng Cold Start & Warm-up:** Trên biểu đồ Load `10` VUs và Stress `30` VUs, đường `p95` tăng cao trong 10–15 giây đầu do Vercel khởi động instance mới, sau đó ổn định nhanh về `~700–1,200 ms`, còn `p50` giữ vững quanh `470–490 ms`.
- **Điểm nghẽn ở tải đột biến (`30–50` VUs):** Lỗi `HTTP 500` chỉ xuất hiện rải rác ở `GET /api/products` (0.44% ở Stress `30` VUs; 1.47% ở Spike `50` VUs) do giới hạn kết nối đồng thời của gói Supabase Free khi Vercel nhân bản nhiều Serverless instance; hệ thống vẫn duy trì `p50 ~470–480 ms` và đạt `18.56 RPS` ở mức Spike `50` VUs.

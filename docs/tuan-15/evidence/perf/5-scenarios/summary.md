# Báo cáo Load Testing 5 Kịch bản & 4 Golden Signals — FORME Studio

- **Target:** `http://127.0.0.1:52774` | **Database:** `sqlite:memory` | **CPUs:** 12
- **Thời điểm đo:** 2026-12-22T02:04:18.639Z

| Kịch bản | Peak VUs | Tổng Req | Throughput (RPS) | p50 (ms) | p95 (ms) | p99 (ms) | Lỗi 5xx | CPU (%) | RAM RSS Peak (MiB) | Heap Delta (MiB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1. Load | 25 | 1642 | 404.24 | 40.03 | 65.44 | 288.36 | 0 | 8.56% | 156.1 | 30.29 |
| 2. Stress | 80 | 2979 | 427.15 | 137.83 | 378.81 | 391 | 0 | 8.23% | 195.07 | 1.44 |
| 3. Spike | 90 | 2798 | 542.55 | 124.95 | 224.62 | 239.61 | 0 | 8.27% | 214.84 | -12.2 |
| 4. Soak | 25 | 3413 | 565.28 | 29.83 | 52.66 | 66.85 | 0 | 8.17% | 212.22 | 3.7 |
| 5. Breakpoint | 120 | 3496 | 532.54 | 184.7 | 232.09 | 240.27 | 0 | 8.26% | 214.84 | -23.87 |

![5 Scenarios Chart](./charts.svg)
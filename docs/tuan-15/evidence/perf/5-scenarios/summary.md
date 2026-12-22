# Báo cáo Load Testing 5 Kịch bản & 4 Golden Signals — FORME Studio

- **Target:** `http://127.0.0.1:53963` | **Database:** `sqlite:memory` | **CPUs:** 12
- **Thời điểm đo:** 2026-12-22T10:04:30.230Z

| Kịch bản | Peak VUs | Tổng Req | Throughput (RPS) | p50 (ms) | p95 (ms) | p99 (ms) | Lỗi 5xx | CPU (%) | RAM RSS Peak (MiB) | Heap Delta (MiB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 1. Load | 25 | 5645 | 1405.05 | 9.15 | 15.58 | 20.88 | 0 | 9.14% | 191.46 | 52.54 |
| 2. Stress | 80 | 6160 | 1125.28 | 47.87 | 101.93 | 110.43 | 0 | 9.01% | 214.57 | -42.85 |
| 3. Spike | 90 | 5197 | 1281.67 | 50.19 | 77.94 | 102.93 | 0 | 8.03% | 217.28 | 12.52 |
| 4. Soak | 25 | 8608 | 1431.6 | 8.74 | 14.85 | 22.75 | 0 | 8.7% | 212.8 | 6.23 |
| 5. Breakpoint | 120 | 10556 | 1738.03 | 47.11 | 67.58 | 77.11 | 0 | 10.08% | 215.33 | 15.1 |

![5 Scenarios Chart](./charts.svg)
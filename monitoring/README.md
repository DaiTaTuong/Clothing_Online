# Hướng dẫn Chạy Hệ thống Monitoring Trực quan — FORME Studio

Stack giám sát gồm 3 thành phần đóng gói sẵn trong `docker-compose.monitoring.yml`:
1. **Prometheus** (`http://localhost:9090`): Thu thập metrics chuẩn OpenMetrics từ `/api/metrics` + đánh giá 4 luật cảnh báo (`monitoring/alerts.yml`).
2. **Grafana** (`http://localhost:3000`, đăng nhập `admin` / `admin`): Đã nạp sẵn dashboard **FORME Studio — 4 Golden Signals & AI Try-On** (10 biểu đồ).
3. **Uptime Kuma** (`http://localhost:3001`): Giám sát uptime trực quan & cảnh báo cho endpoint `/api/health/ready` trên cả Local và bản deploy Vercel.

---

## 1. Chạy giám sát Local (Backend cổng 5173)

1. Đặt `METRICS_TOKEN=forme-metrics-local-token` trong `.env` và khởi động backend (`npm start`).
2. Bật toàn bộ stack giám sát:
   ```powershell
   docker compose -f docker-compose.monitoring.yml up -d
   ```
3. Truy cập:
   - **Grafana Dashboard:** http://localhost:3000 (`admin` / `admin`) → Dashboard **FORME Studio — 4 Golden Signals & AI Try-On** hiện sẵn ở trang chủ.
   - **Prometheus Targets & Alerts:** http://localhost:9090/targets và http://localhost:9090/alerts.
   - **Uptime Kuma:** http://localhost:3001 → Thêm monitor HTTP(s) trỏ vào `http://host.docker.internal:5173/api/health/ready` (chu kỳ 60s).

---

## 2. Kết nối giám sát trực tiếp bản deploy Vercel Production

1. Mở [monitoring/prometheus.yml](./prometheus.yml), bỏ comment mục `forme-studio-vercel` và điền:
   - `targets`: `["<ten-du-an>.vercel.app"]`
   - `credentials`: giá trị `METRICS_TOKEN` đã cấu hình trên Vercel Environment Variables.
2. Khởi động lại Prometheus:
   ```powershell
   docker compose -f docker-compose.monitoring.yml restart prometheus
   ```
3. Trên **Uptime Kuma** (`http://localhost:3001`), thêm monitor HTTPS trỏ vào:
   - `https://<ten-du-an>.vercel.app/api/health/ready` (chọn kiểm tra chuỗi JSON `"status":"ok"` hoặc `"status":"degraded"`).

---

## 3. Lưu ý Serverless cho buổi bảo vệ (Trade-offs)

Trên Vercel Serverless, mỗi instance chạy độc lập và có thể cold-start nên bộ đếm `http_requests_total` và `Map` rate-limit trong RAM có thể reset khi instance tái tạo. Hướng phát triển ở môi trường production quy mô lớn là đẩy metrics qua **OpenTelemetry / Prometheus Remote Write** và lưu state rate-limit tập trung trên **Upstash Redis**.

# GIÁM SÁT HỆ THỐNG & QUAN SÁT VẬN HÀNH (MONITORING & OBSERVABILITY — TUẦN 15)

**Dự án:** FORME° Studio — Hệ thống TMĐT Thời trang SOA + AI Stylist & Virtual Try-On  
**Phụ trách:** Doãn Duy Lợi *(Phân hệ 01: API Gateway, Identity, Store, Security & Ops)*  
**Tài liệu liên quan:** `backend/src/platform/metrics.mjs`, `backend/src/server.mjs`, `tests/monitoring.test.mjs`, `docs/tuan-15/Lifecycle_Plan.md` §4, `docs/tuan-15/Security_Review.md`

---

## 1. KIẾN TRÚC OBSERVABILITY (3 TRỤ CỘT: METRICS – LOGS – TRACING)

FORME° Studio triển khai tầng Monitoring nội sinh (zero-dependency, không phụ thuộc dịch vụ bên ngoài khi chạy local/CI, đồng thời xuất định dạng chuẩn **Prometheus 0.0.4** sẵn sàng tích hợp production):

```mermaid
flowchart LR
  C["Client / Browser / Postman"] -->|"HTTP Request"| GW["API Gateway (server.mjs)"]
  GW -->|"Gắn X-Request-Id (UUID)"| R["5 SOA Routers"]
  R -->|"res.on('finish')"| M["Metrics Collector (metrics.mjs)"]
  R -->|"LOG_REQUESTS=1"| L["Structured JSON Access Log (stdout)"]
  R -->|"5xx Uncaught"| E["console.error(requestId, err)"]
  M -->|"GET /api/metrics (Prometheus / JSON)"| P["Prometheus / Grafana / Admin"]
  GW -->|"GET /api/health (Liveness)"| H1["Load Balancer / Orchestrator"]
  GW -->|"GET /api/health/ready (Readiness)"| H2["DB ping + AI /health + Memory"]
```

### 1.1. Truy vết yêu cầu (Request Tracing — `X-Request-Id`)
- Mọi request đi qua `backend/src/server.mjs` đều được cấp một `requestId` (UUID v4) và trả về cho client qua header **`X-Request-Id`** trên **cả response thành công (`2xx`) lẫn response lỗi (`4xx`/`5xx`)**.
- Khi xảy ra lỗi, `ErrorResponse { code, message, requestId }` khớp 100% với header `X-Request-Id` và trường `requestId` trong structured access log, cho phép tra cứu nhanh nguyên nhân sự cố mà không lộ stacktrace.

### 1.2. Structured Access Logging (`LOG_REQUESTS=1`)
- Ghi 1 dòng JSON duy nhất trên `stdout` tại sự kiện `res.on('finish')` cho mọi API call (`/api/*`), chuẩn hóa sẵn để ingest vào ELK / Loki / CloudWatch Logs:
```json
{
  "ts": "2026-12-21T10:05:12.345Z",
  "level": "info",
  "requestId": "9f8c2b30-7a4b-4b01-9f32-123456789abc",
  "method": "GET",
  "route": "/api/v2/orders",
  "status": 200,
  "durationMs": 4.215,
  "apiVersion": "v2"
}
```
- **Chính sách bảo mật log (Zero PII/Secret Leakage):** Chỉ ghi metadata vận hành (`ts`, `level`, `requestId`, `method`, `route` đã chuẩn hóa, `status`, `durationMs`, `apiVersion`, `errorCode`). **Tuyệt đối không ghi** `Cookie` (`forme_sid`), mật khẩu, email người dùng, `access_token`, `METRICS_TOKEN`, `DATABASE_URL` hay dữ liệu ảnh base64.

---

## 2. DANH MỤC ENDPOINTS MONITORING & BẢO MẬT TRUY CẬP

| Endpoint | Mục đích | Xác thực | Định dạng & Hành vi |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | **Liveness Probe** (kiểm tra tiến trình Node còn sống) | Công khai | `200 OK`: `{ status: "ok", uptimeSec, version }`. Không gọi DB/AI nên phản hồi cực nhanh (< vài ms). |
| `GET /api/health/ready` | **Readiness Probe** (kiểm tra sẵn sàng phục vụ thật) | Công khai | Ping DB (`SELECT 1` + `latencyMs`), kiểm tra AI service (`/health`), `memory` (`rssMb`, `heapUsedMb`), `cognitoEnabled`. Trả `200` (`ok` nếu DB+AI sống, `degraded` nếu chỉ DB sống — chứng minh lỗi AI không làm chết Shop); trả **`503`** (`down`) nếu DB mất kết nối. |
| `GET /api/metrics` | **Thu thập Metrics** (Prometheus scrape) | **Admin session** hoặc header `X-Metrics-Token` | Mặc định trả `text/plain; version=0.0.4` (chuẩn Prometheus). Guest/Member không có token bị chặn **`403 FORBIDDEN`**. So sánh token bằng `timingSafeEqual`. |
| `GET /api/metrics?format=json` | **Snapshot Metrics dạng JSON** (demo/dashboard nội bộ) | **Admin session** hoặc header `X-Metrics-Token` | Trả JSON gồm `uptimeSec`, `memory`, `http` (theo route, latency `min/avg/p50/p95/p99/max`, histogram buckets, `errors`, `errorRate5xxPct`), `apiVersions`, `sweep`, `tryon`. |

### 2.1. Danh sách Metrics cốt lõi & Chống bùng nổ Cardinality
Mọi đường dẫn có ID động được chuẩn hóa bằng `normalizeRoute()` trong `backend/src/platform/metrics.mjs` (VD: `/api/orders/abc-123` → `/api/orders/:id`, `/api/jobs/xyz` → `/api/jobs/:id`) để tránh tràn RAM bảng metric khi bị quét URL ngẫu nhiên.

| Metric | Kiểu | Nhãn (Labels) | Ý nghĩa vận hành |
| :--- | :---: | :--- | :--- |
| `http_requests_total` | Counter | `method`, `route`, `status` | Lưu lượng và phân bố mã HTTP theo từng API. |
| `http_request_duration_ms` | Histogram | `le` (`10, 25, 50, 100, 250, 500, 1000, 5000, +Inf`) | Độ trễ API (tính `p50`/`p95`/`p99` trên cửa sổ trượt 2.000 mẫu gần nhất cho JSON và Prometheus `histogram_quantile`). |
| `http_errors_total` | Counter | `code` | Thống kê mã lỗi nghiệp vụ/bảo mật (`RATE_LIMIT`, `FORBIDDEN`, `UNAUTHORIZED`, `NOT_FOUND`, `INTERNAL`, `VTON_UNAVAILABLE`). |
| `api_version_requests_total` | Counter | `version` (`v1`, `v2`) | **Giám sát quá trình Deprecation/Migration Orders `v1 → v2`** theo kế hoạch T-30 / T-14 ngày trong `Lifecycle_Plan.md`. |
| `sweep_runs_total` / `sweep_deleted_rows_total` | Counter | — | Giám sát Privacy Engine dọn dữ liệu quá TTL 24h (`store.sweep()` chạy mỗi 60s). |
| `tryon_cache_hit_total` / `tryon_cache_miss_total` | Counter | — | Đo tỷ lệ trúng cache SHA-256 của AI Virtual Try-On. |
| `tryon_jobs_total` | Counter | `status` (`queued`, `completed`, `failed`) | Theo dõi tỷ lệ job Try-On thành công/thất bại. |
| `forme_uptime_seconds`, `forme_memory_rss_bytes`, `forme_memory_heap_used_bytes` | Gauge | — | Theo dõi rò rỉ bộ nhớ và thời gian sống tiến trình. |

---

## 3. SLI / SLO & NGƯỠNG CẢNH BÁO (ALERTING RULES)

| Chỉ số (SLI) | Mục tiêu (SLO) | Ngưỡng Cảnh báo (Alert) | Mức độ | Hành động xử lý |
| :--- | :--- | :--- | :---: | :--- |
| **DB Readiness (`GET /api/health/ready`)** | `200 OK` (`db.status == "ok"`) | Trả `503` liên tiếp `≥ 2` chu kỳ (30s) | **Critical (P1)** | Kích hoạt Runbook §5.1 (kiểm tra PostgreSQL/Supabase pooler). |
| **Tỷ lệ lỗi hệ thống `5xx`** | `< 0.5%` | `5xx / total > 1%` trong 5 phút | **Critical (P1)** | Lọc `level="error"` theo `requestId`, kiểm tra DB/upstream. |
| **Độ trễ Read API (`p95`)** | `< 200 ms` | `p95 > 250 ms` liên tục 5 phút | **Warning (P2)** | Kiểm tra `db.latencyMs`, cache `stateCache`/`stockCache` và tải DB. |
| **Bão Rate-Limit (`429`)** | Bình thường thấp | `http_errors_total{code="RATE_LIMIT"}` tăng `> 50/phút` | **Warning (P2)** | Kích hoạt Runbook §5.3 (kiểm tra brute-force login hoặc spam AI/upload). |
| **AI Service Readiness** | `ai.ready == true` | `ai.status == "down"` > 3 phút khi đã cấu hình | **Warning (P2)** | Kích hoạt Runbook §5.2; Shop/Checkout vẫn chạy bình thường (`degraded`). |
| **Memory RSS Process** | `< 512 MiB` (1 instance) | `forme_memory_rss_bytes > 700 MiB` kéo dài | **Warning (P2)** | Kiểm tra tải upload ảnh Sharp đồng thời, giới hạn concurrency hoặc restart rolling. |
| **Lưu lượng API cũ `v1`** | Giảm dần về `0` trước Sunset | `api_version_requests_total{version="v1"} > 0` tại mốc T-14 ngày | **Info / Notice** | Liên hệ trực tiếp consumer còn gọi `/api/v1/orders` để migrate sang `/api/v2/orders`. |

---

## 4. MẪU CẤU HÌNH PROMETHEUS & GRAFANA CHO PRODUCTION

### 4.1. `prometheus.yml` (Scrape `/api/metrics` bằng `X-Metrics-Token`)
```yaml
global:
  scrape_interval: 15s
  evaluation_interval: 15s

rule_files:
  - alert_rules.yml

scrape_configs:
  - job_name: "forme-studio-gateway"
    metrics_path: "/api/metrics"
    scheme: "https"
    static_configs:
      - targets: ["api.forme-studio.example"]
    http_headers:
      X-Metrics-Token:
        values: ["${METRICS_TOKEN}"]
```

### 4.2. `alert_rules.yml` (PromQL mẫu)
```yaml
groups:
  - name: forme-studio-alerts
    rules:
      - alert: FormeHigh5xxErrorRate
        expr: sum(rate(http_requests_total{status=~"5.."}[5m])) / clamp_min(sum(rate(http_requests_total[5m])), 1) > 0.01
        for: 5m
        labels:
          severity: critical
        annotations:
          summary: "FORME Gateway 5xx error rate > 1%"

      - alert: FormeHighP95Latency
        expr: histogram_quantile(0.95, sum(rate(http_request_duration_ms_bucket[5m])) by (le)) > 250
        for: 5m
        labels:
          severity: warning
        annotations:
          summary: "FORME Gateway p95 latency > 250ms"

      - alert: FormeRateLimitSpike
        expr: increase(http_errors_total{code="RATE_LIMIT"}[1m]) > 50
        for: 2m
        labels:
          severity: warning
        annotations:
          summary: "Spike in HTTP 429 RATE_LIMIT responses"
```

### 4.3. Các Panel khuyến nghị trên Grafana Dashboard
1. **Golden Signals (4 ô chính):** Request Rate (`req/s`), Error Rate `5xx` (`%`), Latency `p50 / p95 / p99` (ms), Memory RSS / Uptime.
2. **API Lifecycle Panel:** So sánh tỷ lệ gọi `api_version_requests_total{version="v1"}` vs `{version="v2"}` theo thời gian.
3. **Security & Privacy Panel:** Biểu đồ `http_errors_total` theo `RATE_LIMIT`, `FORBIDDEN`, `UNAUTHORIZED`, `ORIGIN` + nhịp chạy `sweep_runs_total` / `sweep_deleted_rows_total`.
4. **AI Try-On Efficiency Panel:** Tỷ lệ `tryon_cache_hit_total / (hit + miss)` và trạng thái `tryon_jobs_total{status}`.

---

## 5. INCIDENT RUNBOOK (QUY TRÌNH XỬ LÝ 4 SỰ CỐ TRỌNG YẾU)

### 5.1. Sự cố 1: Database mất kết nối (`GET /api/health/ready` trả `503`, `db.status="down"`)
1. **Phát hiện:** Readiness probe trả `503`; log `level="error"` kèm `requestId`.
2. **Chẩn đoán:** Kiểm tra chuỗi `DATABASE_URL` (ưu tiên Supabase Session/Transaction Pooler cổng `6543`), trạng thái dịch vụ PostgreSQL/Supabase, số kết nối mở trong pool.
3. **Khắc phục:** Kiểm tra firewall/IP allowlist, khởi động lại pool hoặc chuyển sang DB standby; xác nhận lại `GET /api/health/ready` trả `200` và `db.latencyMs < 50 ms`.
4. **Hậu kiểm:** Kiểm tra tính nhất quán bảng `orders` và `inventory` (mọi giao dịch đã bọc `store.txn` nên không bị trừ kho nửa chừng).

### 5.2. Sự cố 2: AI Vision Microservice treo / Timeout / Hết VRAM (`ai.status="down"`, `503 VTON_UNAVAILABLE`)
1. **Phát hiện:** `/api/health/ready` chuyển `status="degraded"`, `ai.status="down"`; metric `http_errors_total{code="VTON_UNAVAILABLE"}` tăng.
2. **Ảnh hưởng:** **Cô lập hoàn toàn** — Shop, Search, Cart, Stylist và Checkout vẫn hoạt động bình thường (`200 OK`).
3. **Khắc phục:** Kiểm tra `GET http://127.0.0.1:5001/health` (hoặc URL tunnel), khởi động lại `ai-service/app.py`; nếu GPU lỗi kéo dài, rollback sang `VTON_ENGINE=hr-viton` (chạy được trên CPU) theo `Lifecycle_Plan.md` §3.4.

### 5.3. Sự cố 3: Bão `429 RATE_LIMIT` (nghi ngờ Brute-Force Login / Spam Upload / Spam Chat)
1. **Phát hiện:** Alert `FormeRateLimitSpike` kích hoạt (`http_errors_total{code="RATE_LIMIT"}` tăng đột biến).
2. **Chẩn đoán:** Đối chiếu `http_requests_total` để xác định route bị đánh (`/api/auth/login`, `/api/media`, `/api/chat` hay `/api/ai/try-on`). Kiểm tra log truy cập theo `route` và `requestId`.
3. **Khắc phục:** Xác nhận bộ giới hạn tại Gateway đang chặn đúng ngưỡng (`30/15m` auth, `12/m` media, `20/m` chat, `25/m` AI). Ở production, chặn IP/ASN tấn công ở Reverse Proxy (Cloudflare WAF / Nginx) và chuyển bộ đếm rate-limit sang Redis khi scale nhiều instance.

### 5.4. Sự cố 4: Amazon Cognito lỗi cấu hình / Hết quota OTP (`COGNITO_ERROR` / `SECRET_HASH_ERROR`)
1. **Phát hiện:** `http_errors_total{code="COGNITO_ERROR"}` tăng; user không nhận được OTP hoặc không đăng nhập được.
2. **Chẩn đoán:** Kiểm tra `cognitoEnabled` trong `/api/health/ready`, đối chiếu `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `COGNITO_CLIENT_SECRET`, và trạng thái vùng AWS `ap-southeast-1`.
3. **Khắc phục:** Cập nhật lại biến môi trường đúng và redeploy. Trong môi trường nội bộ/demo khẩn cấp, có thể bỏ trống `COGNITO_CLIENT_ID` để hệ thống chuyển mượt sang Local Auth (`scrypt` + Cookie session) không làm gián đoạn dịch vụ.

---

## 6. BẰNG CHỨNG KIỂM THỬ & DEMO LIVE MONITORING

- **Automated Test Suite:** `tests/monitoring.test.mjs` (**6/6 PASS** — kiểm chứng `/api/health`, `/api/health/ready` 200/503, bảo vệ RBAC + `X-Metrics-Token` trên `/api/metrics`, định dạng Prometheus & JSON, chuẩn hóa route `:id`, bộ đếm `v1`/`v2`, `store.sweep()`, `X-Request-Id`, `Content-Security-Policy` và structured access log không rò rỉ secret/cookie/mật khẩu).
- **Lệnh kiểm chứng nhanh:**
```powershell
node --test tests/monitoring.test.mjs tests/security.test.mjs
```
- **Lệnh Demo Live (30–60 giây):**
```powershell
# 1. Xem header X-Request-Id & CSP + Liveness
curl.exe -i http://127.0.0.1:5173/api/health

# 2. Xem Readiness (DB ping + AI status + memory)
curl.exe -s http://127.0.0.1:5173/api/health/ready

# 3. Chứng minh Guest bị chặn 403 khi đọc /api/metrics
curl.exe -i http://127.0.0.1:5173/api/metrics

# 4. Đăng nhập Admin -> gọi thử v1 & v2 -> đọc snapshot JSON & Prometheus
curl.exe -s -c cookies.txt -X POST http://127.0.0.1:5173/api/auth/login -H "Content-Type: application/json" -d "{\"email\":\"studio@forme.demo\",\"password\":\"FormeStudio2026!\"}"
curl.exe -s -b cookies.txt http://127.0.0.1:5173/api/v1/orders > $null
curl.exe -s -b cookies.txt http://127.0.0.1:5173/api/v2/orders > $null
curl.exe -s -b cookies.txt "http://127.0.0.1:5173/api/metrics?format=json"
curl.exe -s -b cookies.txt http://127.0.0.1:5173/api/metrics
```

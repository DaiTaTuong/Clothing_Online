# API LIFECYCLE PLAN — FORME° STUDIO (SOA)

- **Dự án:** FORME° Studio — Hệ thống Thương mại Điện tử Thời trang tích hợp AI Stylist & Virtual Try-On
- **Phạm vi:** Quản lý vòng đời API, Versioning (`v1 → v2`), AI Model Lifecycle, CI/CD Release, Monitoring & Incident Response
- **Ngày cập nhật:** 22/12/2026
- **Production URL:** `https://shopping-online-eight.vercel.app`
- **Repository:** `https://github.com/DaiTaTuong/Clothing_Online`
- **OpenAPI Spec:** `docs/api/openapi.json` (OpenAPI 3.0.3 — **48 paths**, Spectral lint **0 errors**)

---

## 1. Chiến lược Phiên bản (Versioning Strategy)

FORME° Studio kết hợp **URL Path Versioning** cho các thay đổi phá vỡ hợp đồng (breaking changes) và **Semantic Versioning (`MAJOR.MINOR.PATCH`)** cho mã nguồn & tài liệu OpenAPI:

| Mức độ | Quy ước | Ví dụ thực tế trong hệ thống | Tác động tới Consumer |
| :--- | :--- | :--- | :--- |
| **MAJOR (`v1 → v2`)** | URL path `/api/v1/...` → `/api/v2/...` | `GET /api/v1/orders` → `GET /api/v2/orders` | Có **breaking change**; vận hành song song (dual-run) trong thời gian chuyển tiếp. |
| **MINOR (`1.x.0`)** | Giữ nguyên URL, tăng `info.version` | Bổ sung RBAC 3 tầng admin (`tech_admin`, `store_owner`, `store_staff`), `GET/POST /api/admin/accounts` (UC-35), `GET /api/metrics` hỗ trợ Bearer token | **Tương thích ngược (backward compatible)**; client cũ không cần sửa code. |
| **PATCH (`1.0.x`)** | Sửa lỗi nội bộ, tối ưu hiệu năng/bảo mật | Sửa 4 lỗi biên BVA (`BUG-01..04`), giới hạn `pg.Pool max: 2` trên Vercel, thêm `stateCache` | Không làm thay đổi hợp đồng API. |

### Phân định Non-breaking vs Breaking Changes
- **Non-breaking (phát hành trực tiếp trên cùng major version):**
  - Thêm endpoint hoặc HTTP method mới.
  - Thêm trường tùy chọn (`optional`) vào request body / query parameter / JSON response.
  - Nâng cấp mô hình AI nội bộ (`VITON-HD → HR-VITON → CatVTON`) giữ nguyên hợp đồng `202 Accepted` + polling.
- **Breaking (bắt buộc nâng major `v2` + quy trình Deprecation):**
  - Đổi tên/xóa trường (`orderId` → `id`).
  - Thay đổi cấu trúc kiểu dữ liệu (`status: "confirmed"` → `status: { code, label }`; giá phẳng → `pricing: { currency, subtotal, discount, total }`).
  - Thay đổi cấu trúc envelope gốc (`{ items, total }` → `{ data, meta, links }`).

---

## 2. Kịch bản Thay đổi `v1 → v2` (Orders API)

- **Mã nguồn:** `backend/src/routes/catalog-cart.routes.mjs`
- **OpenAPI:** `docs/api/02-catalog-cart.json` → `docs/api/openapi.json`
- **Kiểm thử tự động:** `tests/checkout.test.mjs`, `tests/blackbox/02-catalog-cart-orders.test.mjs`

### 2.1. So sánh Hợp đồng `v1` (Deprecated) vs `v2` (Current)

**`GET /api/v1/orders` (và alias `GET /api/orders`) — Headers chuẩn RFC 8594 / RFC 9745:**
```http
HTTP/1.1 200 OK
X-API-Version: 1.0
Deprecation: true
Sunset: Wed, 30 Jun 2027 23:59:59 GMT
Link: </api/v2/orders>; rel="successor-version"
```

**`GET /api/v2/orders?page=1&limit=10` — Current:**
```http
HTTP/1.1 200 OK
X-API-Version: 2.0
```

| Trường ở `v1` | Trường tương ứng ở `v2` | Ý nghĩa chuyển đổi |
| :--- | :--- | :--- |
| `response.items` | `response.data` | Danh sách đơn hàng đã phân trang (`page`, `limit`). |
| `response.total` | `response.meta.total` | Bổ sung `meta: { version, total, page, limit, totalPages }` và `links`. |
| `order.orderId` | `order.id` | Chuẩn hóa tên khóa định danh. |
| `subtotal`, `discount`, `total` | `order.pricing.{subtotal, discount, total}` | Bổ sung `order.pricing.currency = "VND"`. |
| `order.status` *(string)* | `order.status.{code, label}` | Tách mã xử lý nghiệp vụ (`.code`) và nhãn hiển thị (`.label`). |

### 2.2. Lộ trình Migration, Deprecation & Thông báo Consumer

| Giai đoạn | Mốc | Hành động kỹ thuật | Kênh thông báo |
| :--- | :--- | :--- | :--- |
| **1. Dual-run** | `T-60 ngày` | Chạy song song `v1` và `v2`; gắn `deprecated: true` trên OpenAPI và header `Deprecation`, `Sunset`, `Link` trên mọi response `v1`. | `CHANGELOG.md`, Swagger UI (`/api/docs`), email/webhook tới consumer. |
| **2. Theo dõi lưu lượng `v1`** | `T-30 ngày` | Giám sát trực tiếp metric Prometheus `api_version_requests_total{version="v1"}` trên Grafana panel **API Lifecycle — v1 vs v2**. | Cảnh báo trực tiếp các consumer còn lưu lượng `v1`. |
| **3. Nhắc lần cuối** | `T-14 ngày` | Xác nhận 100% frontend nội bộ đã chuyển sang `v2`; gửi nhắc lịch Sunset. | Release notes / email nhắc lần cuối. |
| **4. Sunset** | `30/06/2027` | Endpoint `v1` trả mã **`410 Gone`** kèm `ErrorResponse` hướng dẫn gọi `/api/v2/orders`. | Cập nhật trạng thái Removed trên OpenAPI. |

---

## 3. Quản lý Vòng đời Mô hình AI (AI Model Lifecycle)

Nguồn sự thật duy nhất: `backend/src/modules/tryon/engines.mjs` (`CURRENT_ENGINE = 'catvton'`).

| Thế hệ | Engine (`VTON_ENGINE`) | Trạng thái | Khả năng | Cơ chế Rollback & Bảo vệ |
| :---: | :--- | :--- | :--- | :--- |
| 3 | `catvton` | **Current (Mặc định)** | 1–3 món (`top`, `outer`, `bottom`, `dress`) | UNet `fp16` + VAE `fp32`, `ddim` 30 bước, `segformer-b2-clothes-v4`. Production chạy trên **RTX 3050 6GB (CUDA)** qua Cloudflare Tunnel (`asyncJobs: true`). |
| 2 | `hr-viton` | **Legacy (Dự phòng)** | 1 áo thân trên | Tự train đạt **SSIM 0.8629**; chạy được trên CPU khi GPU gặp sự cố. |
| 1 | `viton-hd` | **Deprecated** | 1 áo thân trên | Checkpoint pretrained gốc, chỉ giữ để đối chứng benchmark. |

### Cơ chế đảm bảo tương thích ngược & an toàn phiên bản AI
1. **Cache Key SHA-256 gắn phiên bản:** Khóa cache tại Gateway bao gồm `engine + modelVersion + preprocessingVersion + hash(personImage) + hash(garments)`. Khi nâng cấp hoặc rollback engine, cache cũ không bao giờ bị trả nhầm.
2. **Chống trộn phiên bản giữa chừng:** Gateway kiểm tra `engine` & `modelVersion` từ `/health` lúc nộp job và lúc hoàn tất; nếu lệch sẽ đánh dấu job `failed` với mã `VTON_VERSION_MISMATCH`.
3. **Rollback 1 biến môi trường:** Đổi `VTON_ENGINE=hr-viton` trong `.env` và restart AI service + Gateway; UI tự động thu hẹp theo `capabilities` trả từ `GET /api/ai/status`.

---

## 4. Quy trình Release & CI/CD DevSecOps

Hệ thống sử dụng **2 GitHub Actions workflows** tự động hóa kiểm soát chất lượng và phát hành:

1. **CI & DevSecOps Gate (`.github/workflows/ci.yml`):**
   - `npm run lint:openapi` (**Spectral CLI** — OpenAPI 3.0.3 lint: **0 errors**).
   - `npm test` + `npm run test:blackbox` (EP/BVA 35 UC) + `npm run test:contract` (145 fuzz requests / 48 paths) + `npm run test:newman` (Postman 51 assertions) + `npm run test:frontend` (Vitest + v8 coverage) + `npm run test:chaos`.
   - `npm run build` (xác minh bản build Vite production).
   - **DevSecOps Scan:** **Gitleaks** (quét secret rò rỉ trong commit/history) + **Trivy** (`aquasecurity/trivy-action`, quét lỗ hổng dependency `HIGH`/`CRITICAL`).
2. **Manual Production Deploy (`.github/workflows/deploy-vercel.yml`):**
   - Kích hoạt chủ động bằng nút **Run workflow (`workflow_dispatch`)** trên GitHub Actions, deploy thẳng lên Vercel (`team-cua-tuong/shopping-online`) bằng `VERCEL_TOKEN`.
3. **Tagging:** Gắn tag chuẩn SemVer (`v1.0.0` → `v1.1.0`) sau khi mọi cổng chất lượng đều xanh.

---

## 5. Vận hành, Giám sát (Monitoring) & Số liệu Thực tế (22/12/2026)

Hệ thống giám sát triển khai bằng Docker Compose (`docker-compose.monitoring.yml`) gồm 3 container hoạt động song song, trỏ trực tiếp vào môi trường Production Vercel (`https://shopping-online-eight.vercel.app`):

| Thành phần | Cổng Local | Vai trò giám sát | Trạng thái thực tế (22/12/2026) |
| :--- | :---: | :--- | :--- |
| **Prometheus** | `:9090` | Scrape `GET /api/metrics` mỗi 15s (xác thực `Authorization: Bearer <METRICS_TOKEN>`), đánh giá 4 Alert Rules | Target `forme-studio-vercel`: **`UP` (1/1)**, `scrape_duration = 0.280s`, `25 samples/scrape` |
| **Grafana** | `:3000` | Dashboard **FORME° Studio — 4 Golden Signals** (10 panels: Status, Uptime, p95, Total Req, RPS by Route, Latency p50/p95/p99, HTTP Errors, RAM RSS/Heap, API Lifecycle v1/v2, AI Jobs) | Đang nhận dữ liệu realtime từ Prometheus (`RSS = 103.57 MiB`, `Heap = 19.34 MiB`, `Uptime = 237.8s`) |
| **Uptime Kuma** | `:3001` | Kiểm tra tính sẵn sàng `GET /api/health/ready` mỗi 60s + theo dõi hạn SSL Certificate | **`UP`**, Uptime 24h: **98.58%**, SSL hết hạn `2027-01-29` (còn 38 ngày) |

### Trạng thái 4 Alert Rules (`monitoring/alerts.yml`) tại thời điểm đo 22/12/2026
| Alert Name | Biểu thức PromQL | Ngưỡng | Trạng thái thực tế | Giải thích kỹ thuật |
| :--- | :--- | :--- | :---: | :--- |
| `FormeGatewayDown` | `up == 0` | `1m` (`critical`) | **INACTIVE** | Gateway Vercel phản hồi ổn định (`up = 1`). |
| `FormeHigh5xxErrorRate` | `rate(5xx) / rate(total) > 0.05` | `2m` (`critical`) | **INACTIVE** | Không phát sinh lỗi `5xx` trong cửa sổ giám sát. |
| `FormeHighP95Latency` | `p95(http_request_duration_ms) > 500` | `2m` (`warning`) | **FIRING (`3850 ms`)** | Đúng thực tế vận hành: `/api/health/ready` gọi DB Supabase xuyên vùng + cold start Serverless; trong khi `p50 = 6.39 ms` rất nhanh. Đây là tín hiệu cảnh báo thực chứng giúp đội ngũ ưu tiên đặt DB cùng region với Vercel ở bản `v1.2`. |
| `FormeHighMemoryRSS` | `forme_memory_rss_bytes > 512MB` | `5m` (`warning`) | **INACTIVE** | RSS thực tế chỉ **103.57 MiB** (rất xa ngưỡng 512 MiB). |

---

## 6. Khắc phục Sự cố (Incident Response) & Bảo trì

| Kịch bản sự cố | Cơ chế cô lập & xử lý tự động | Bằng chứng kiểm chứng |
| :--- | :--- | :--- |
| **AI Microservice tắt / tunnel đứt** | Gateway fail-closed trả `503 VTON_UNAVAILABLE`; toàn bộ luồng Shop/Cart/Checkout vẫn trả `200 OK` (Fault Isolation). Tự phục hồi ngay khi AI bật lại. | `tests/chaos.test.mjs`: **MTTR = 16 ms**, Shop/Cart `200 OK` trong lúc AI down. |
| **Database mất kết nối** | Liveness (`GET /api/health`) vẫn `200 OK`; Readiness (`GET /api/health/ready`) trả **`503`** (`db.status: "down"`) để Uptime Kuma / Load Balancer cắt lưu lượng kịp thời. | `tests/chaos.test.mjs`: Liveness `200` vs Readiness `503` PASS. |
| **Amazon Cognito lỗi / cấu hình sai** | `cognito.mjs` ánh xạ lỗi chuẩn `ErrorResponse`, không làm crash server; hỗ trợ fallback sang Local DB (`scrypt`) khi bỏ trống `COGNITO_CLIENT_ID`. | `tests/cognito-rbac.test.mjs` PASS. |
| **LLM (Gemini) hết quota / timeout** | Tự động chuyển sang rule-based engine `rules.mjs`, đảm bảo `/api/chat` không gián đoạn. | `tests/soa.test.mjs` PASS. |
| **Dọn rác & bảo vệ quyền riêng tư** | `store.sweep()` chạy định kỳ mỗi 60s xóa session hết hạn, guest state mồ côi, ảnh media quá TTL 24h và job hết hạn (`sweep_runs_total`). | `tests/security.test.mjs`, `tests/monitoring.test.mjs` PASS. |

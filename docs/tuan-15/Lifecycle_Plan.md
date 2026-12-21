# KẾ HOẠCH QUẢN LÝ VÒNG ĐỜI API (API LIFECYCLE PLAN)

**Dự án:** FORME° Studio — Hệ thống Thương mại Điện tử Thời trang tích hợp AI Stylist & Virtual Try-On  
**Phạm vi:** Tuần 15 — Final Defense (Mục A.3 & Sản phẩm bắt buộc B.5)  
**Phụ trách chính:** Nguyễn Xuân Tường *(Versioning, Breaking Changes & Migration `v1 → v2`)*  
**Phối hợp:** Doãn Duy Lợi *(Release, Monitoring, Incident & Maintenance)*, An Đức Minh Trí *(AI Model Versioning)*

---

## 1. CHIẾN LƯỢC PHIÊN BẢN (VERSIONING STRATEGY)

FORME° Studio áp dụng kết hợp **URL Path Versioning** cho các thay đổi lớn (breaking changes) và **Semantic Versioning (`MAJOR.MINOR.PATCH`)** cho gói phát hành mã nguồn & hợp đồng OpenAPI:

| Mức độ | Quy ước | Ví dụ áp dụng | Tác động tới API Consumer |
| :--- | :--- | :--- | :--- |
| **MAJOR (`v1 → v2`)** | URL path `/api/v1/...` → `/api/v2/...` | `GET /api/v1/orders` → `GET /api/v2/orders` | Có **breaking change**; chạy song song 2 phiên bản trong thời gian chuyển tiếp (deprecation window). |
| **MINOR (`1.x.0`)** | Giữ nguyên URL path, tăng `info.version` trong OpenAPI | Thêm endpoint `GET /api/orders/{id}`, `PATCH /api/admin/inventory`; thêm trường tùy chọn `tryOnJobId` | **Tương thích ngược (backward compatible)**; client cũ không cần sửa code. |
| **PATCH (`1.0.x`)** | Sửa lỗi nội bộ, tối ưu hiệu năng/bảo mật | Sửa lỗi validation, tối ưu truy vấn DB, thêm cache SHA-256 | Không thay đổi hợp đồng API. |

### 1.1. Phân loại Thay đổi Tương thích ngược vs Breaking Changes
* **Non-breaking changes (được phép phát hành ngay trên cùng major version):**
  * Thêm endpoint mới hoặc method HTTP mới.
  * Thêm field tùy chọn (optional) vào request body hoặc query parameter.
  * Thêm field mới vào JSON response (consumer phải bỏ qua các trường chưa biết).
  * Nâng cấp engine AI nội bộ (`VITON-HD → HR-VITON → CatVTON`, xem §3) nhưng giữ nguyên schema đầu ra và chỉ bổ sung trường không bắt buộc (`warnings`, `lifecycle`).
* **Breaking changes (bắt buộc tạo phiên bản mới `v2` + kích hoạt quy trình Deprecation):**
  * Đổi tên hoặc xóa trường trong response/request (VD: `orderId` → `id`).
  * Thay đổi kiểu dữ liệu hoặc cấu trúc lồng nhau (VD: `subtotal/discount/total` dạng số phẳng → `pricing: { currency, subtotal, discount, total }`; `status` dạng chuỗi → `{ code, label }`).
  * Thay đổi cấu trúc envelope gốc (VD: `{ items, total }` → `{ data, meta, links }`).
  * Thay đổi mã HTTP trả về hoặc thu hẹp điều kiện validation gây từ chối request hợp lệ trước đó.

---

## 2. KỊCH BẢN THAY ĐỔI CỤ THỂ `v1 → v2` (ORDERS API)

### 2.1. Bối cảnh & Động lực thay đổi
Ở phiên bản `v1` (`GET /api/orders` và alias `GET /api/v1/orders`), API trả về danh sách tối đa 50 đơn hàng dưới dạng cấu trúc phẳng không phân trang, giá tiền là số nguyên không kèm mã tiền tệ (`VND`), và trạng thái là chuỗi thô (`"confirmed"`). Khi hệ thống mở rộng sang ứng dụng mobile hoặc đa tiền tệ/đa ngôn ngữ, cấu trúc `v1` bộc lộ 3 hạn chế:
1. Không phân trang (`page`, `limit`) khi số lượng đơn tăng lớn.
2. Không có mã tiền tệ (`currency`), dễ gây nhầm lẫn cho consumer bên thứ ba.
3. Không có nhãn hiển thị trạng thái chuẩn hóa (`status.label`) và thiếu metadata/links điều hướng.

### 2.2. So sánh hợp đồng `v1` vs `v2` (đã triển khai thực tế trong mã nguồn)

* **File triển khai:** `backend/src/routes/catalog-cart.routes.mjs`
* **OpenAPI spec:** `docs/api/02-catalog-cart.json` → hợp nhất tại `docs/api/openapi.json`
* **Automated test:** `tests/checkout.test.mjs` (`orders support Location GET /api/orders/:id with owner isolation and v1 -> v2 lifecycle migration`)

#### Phiên bản `v1` (`GET /api/orders` hoặc `GET /api/v1/orders`) — *Deprecated*
**Response Headers (chuẩn RFC 8594 / RFC 9745):**
```http
HTTP/1.1 200 OK
X-API-Version: 1.0
Deprecation: true
Sunset: Wed, 30 Jun 2027 23:59:59 GMT
Link: </api/v2/orders>; rel="successor-version"
```
**Response Body (`v1`):**
```json
{
  "items": [
    {
      "orderId": "ord-20261210-001",
      "subtotal": 1148000,
      "discount": 57400,
      "total": 1090600,
      "status": "confirmed",
      "paymentMethod": "momo",
      "tryOnJobId": null,
      "createdAt": "2026-12-10T07:30:00.000Z"
    }
  ],
  "total": 1
}
```

#### Phiên bản `v2` (`GET /api/v2/orders?page=1&limit=10`) — *Current*
**Response Headers:**
```http
HTTP/1.1 200 OK
X-API-Version: 2.0
```
**Response Body (`v2`):**
```json
{
  "data": [
    {
      "id": "ord-20261210-001",
      "status": {
        "code": "confirmed",
        "label": "Đã xác nhận"
      },
      "pricing": {
        "currency": "VND",
        "subtotal": 1148000,
        "discount": 57400,
        "total": 1090600
      },
      "paymentMethod": "momo",
      "items": [],
      "shippingInfo": {},
      "tryOnJobId": null,
      "createdAt": "2026-12-10T07:30:00.000Z"
    }
  ],
  "meta": {
    "version": "2.0",
    "total": 1,
    "page": 1,
    "limit": 10,
    "totalPages": 1
  },
  "links": {
    "self": "/api/v2/orders?page=1&limit=10",
    "v1": "/api/v1/orders"
  }
}
```

### 2.3. Kế hoạch Migration, Deprecation & Thông báo Consumer

| Giai đoạn | Mốc thời gian | Hành động kỹ thuật | Kênh thông báo Consumer |
| :--- | :--- | :--- | :--- |
| **1. Phát hành song song (Dual-run)** | **T-60 ngày** | Triển khai `v2` song song với `v1`; đánh dấu `deprecated: true` trong OpenAPI; gắn header `Deprecation: true`, `Sunset`, `Link` trên mọi response `v1`. | Công bố trên `CHANGELOG.md`, Swagger UI (`/api/docs`) và gửi thông báo email/webhook cho đối tác tích hợp kèm hướng dẫn mapping trường `v1 → v2`. |
| **2. Giám sát lưu lượng `v1`** | **T-30 ngày** | Theo dõi access log các consumer vẫn gọi `/api/orders` hoặc `/api/v1/orders`; hỗ trợ kỹ thuật chuyển đổi sang `/api/v2/orders`. | Gửi cảnh báo trực tiếp tới các client có lưu lượng `v1` cao. |
| **3. Cảnh báo lần cuối (Brownout/Notice)** | **T-14 ngày** | Nhắc lại ngày ngưng hỗ trợ chính thức (`Sunset`); kiểm tra toàn bộ frontend nội bộ đã chuyển sang `v2`. | Thông báo nhắc lần cuối qua email/release note. |
| **4. Ngưng hỗ trợ (Sunset)** | **Ngày Sunset (`30/06/2027`)** | Endpoint `v1` trả mã **`410 Gone`** kèm `ErrorResponse` hướng dẫn chuyển sang `/api/v2/orders`. | Cập nhật trạng thái Removed trong OpenAPI & Changelog. |

#### Bảng hướng dẫn chuyển đổi nhanh cho Consumer (`v1 → v2`)
| Trường ở `v1` | Trường tương ứng ở `v2` | Ghi chú chuyển đổi |
| :--- | :--- | :--- |
| `response.items` | `response.data` | Danh sách đơn hàng đã phân trang theo `page`, `limit`. |
| `response.total` | `response.meta.total` | Có thêm `page`, `limit`, `totalPages`, `version`. |
| `order.orderId` | `order.id` | Chuẩn hóa tên định danh duy nhất. |
| `order.subtotal`, `discount`, `total` | `order.pricing.subtotal`, `discount`, `total` | Bổ sung `order.pricing.currency` (`"VND"`). |
| `order.status` *(string)* | `order.status.code` & `order.status.label` | Dùng `.code` cho logic, `.label` cho hiển thị UI. |

---

## 3. QUẢN LÝ VÒNG ĐỜI MÔ HÌNH AI (AI MODEL LIFECYCLE)

*Phụ trách mục này: **An Đức Minh Trí** (AI Model Versioning). Model CatVTON hiện hành do **Nguyễn Xuân Tường** tích hợp.*

### 3.1. Ba thế hệ engine thử đồ

| Thế hệ | Engine (`VTON_ENGINE`) | Trạng thái | Khả năng | Ghi chú |
| :---: | :--- | :--- | :--- | :--- |
| 3 | `catvton` | **Current — mặc định** | 1–3 món: `top`, `outer`, `bottom`, `dress` | Diffusion, UNet `fp16` + VAE `fp32` (chống lệch màu) + sequential offload GPU 6 GB; `ddim` 30 bước; tách vùng `segformer_b2_clothes` |
| 2 | `hr-viton` | **Legacy — giữ để rollback** | 1 áo thân trên | Nhóm tự train (VITON-HD dataset); chạy được trên CPU nên là phương án dự phòng khi không có GPU NVIDIA |
| 1 | `viton-hd` | **Deprecated** | 1 áo thân trên | Checkpoint pretrained gốc; chỉ giữ để so sánh, không phát triển thêm |

Bảng này là nguồn dữ liệu duy nhất trong mã: `backend/src/modules/tryon/engines.mjs` (`CURRENT_ENGINE = 'catvton'`). Gateway dùng nó để công bố khả năng cho giao diện (`providerSettings`), giới hạn số món mỗi lượt và trả `lifecycle` trong `GET /api/ai/status`:

```json
{ "engine": "hr-viton", "ready": true,
  "lifecycle": { "engine": "hr-viton", "label": "HR-VITON", "generation": 2, "stage": "legacy", "current": "catvton" } }
```

AI service (`ai-service/app.py`) cũng mặc định `catvton`; giá trị `VTON_ENGINE` không nhận ra sẽ quay về CatVTON thay vì engine cũ.

### 3.2. Tương thích ngược khi nâng cấp `VITON-HD → HR-VITON → CatVTON`

* **Hợp đồng API không đổi:** vẫn `POST /api/ai/validate-and-matting`, `POST /api/ai/try-on` → `202 Accepted` + `GET /api/jobs/:id`. Client cũ chỉ gửi một áo thân trên vẫn chạy được trên CatVTON.
* **Chỉ thêm, không bỏ trường:** `keep_background` (tùy chọn, mặc định `true`), mảng `warnings`, `capabilities.maxGarments` / `supportedSlots`, và `lifecycle` đều là trường mới không bắt buộc, nên không phải breaking change.
* **Không trả nhầm cache:** khóa cache **SHA-256** tại Gateway gồm `engine`, `modelVersion`, `preprocessingVersion`, digest ảnh người và digest từng món đồ. Đổi engine hoặc checkpoint thì khóa đổi, không bao giờ trả ảnh của phiên bản cũ.
* **Không trộn phiên bản giữa chừng:** Gateway đọc `engine` + `modelVersion` từ `/health` lúc nhận job và so lại với kết quả trả về. Nếu AI service đã đổi model trong lúc job chạy, job bị đánh dấu `failed` với `VTON_VERSION_MISMATCH` thay vì trả ảnh của model khác. Engine lạ (ví dụ `gateway-2d-fallback`) bị từ chối, không có ảnh giả thay thế.
* **Thay đổi duy nhất người dùng thấy:** CatVTON nhận thêm quần, váy, đầm, áo khoác. Đây là mở rộng, không làm hỏng luồng một áo cũ.

### 3.3. Phiên bản trong từng thế hệ

Mỗi engine có `modelVersion` riêng, nằm trong khóa cache:

* **CatVTON:** `CATVTON_MODEL_VERSION` (mặc định `catvton-mix-48k-1024`) + cấu hình `ddim` 30 bước, `vae-fp32` và `preprocessingVersion` `segformer-b2-clothes-v4` *(nâng từ `dpm++` 20 bước / `v3` ở PR #49 để chống lệch màu và cải thiện vùng tay `keep_ratio=0.85`)*.
* **HR-VITON:** đọc từ `models/HR-VITON/checkpoints/model.json`, kèm thẻ tùy chọn hậu xử lý (ví dụ `|keep-photo-v4`). Lịch sử checkpoint tự train (2.032 cặp test VITON-HD, 384×512):

  | Checkpoint | SSIM ↑ | FID paired / unpaired ↓ | CLIP paired / unpaired ↑ |
  | :--- | :---: | :---: | :---: |
  | Kaggle gen-3, step 13.520 | 0.855 | 15.7 / 17.5 | 26.3 / 27.9 |
  | Local gen-4, step 30.000 | 0.8619 | 13.70 / 16.13 | 26.17 / 27.75 |
  | **Local gen-4 EMA, step 30.000 (đang cài)** | **0.8629** | **13.75 / 16.18** | **26.18 / 27.79** |

* **VITON-HD:** `VITON_MODEL_VERSION` (`pretrained-v1`), đóng băng.

Số đo hiệu năng CatVTON đo qua gateway trên **AMD RX 9060 XT 16 GB (ROCm)**, UNet fp16, VAE fp32, DDIM 30 bước, 768×1024 ([AI_Benchmark_Tri.md](evidence/ai-benchmark/AI_Benchmark_Tri.md)):

  | Phép đo | Trung bình (p95) |
  | :--- | :---: |
  | Cache miss 1 món / 2 món / 3 món (đầu-cuối) | 72,2 s (73,4 s) / 139,6 s (140,9 s) / 206,4 s (207,1 s) |
  | Cache hit SHA-256 | 58,5 ms (81,0 ms) |
  | VRAM đỉnh (tiến trình AI service) | 5,3 GiB khi model đã nạp; 5,7 GiB lúc khởi động lạnh |

  Đổi `modelVersion` (hoặc cấu hình `ddim` 30 bước / `vae-fp32` / `segformer-b2-clothes-v4` ở PR #49) làm khoá cache SHA-256 thay đổi, nên sau khi nâng cấp hoặc rollback engine, lượt đầu mỗi ảnh sẽ là cache miss. Đối chứng cùng buổi đo, `dpm++` 20 bước mất 45,9 s/món. Chưa đo trên RTX 3050 6 GB (nơi model phải offload qua CPU).

### 3.4. Chuyển engine và rollback

1. Đặt `VTON_ENGINE` trong `.env` (`catvton`, `hr-viton` hoặc `viton-hd`) rồi khởi động lại AI service **và** Gateway. AI service nạp model theo biến này; Gateway dùng nó để công bố danh mục thử được cho giao diện khi AI service chưa phản hồi.
2. Kiểm tra `GET /api/ai/status`: `ready: true`, `engine` và `lifecycle.stage` đúng như mong đợi.
3. Job đang chạy của model cũ kết thúc `failed` (`AI_UNAVAILABLE` khi AI service khởi động lại giữa chừng, hoặc `VTON_VERSION_MISMATCH`); người dùng bấm thử lại sẽ chạy model mới. Cache cũ không bị dùng lại vì khóa khác, và tự hết hạn theo TTL 24 giờ.
4. **Rollback khi CatVTON gặp sự cố** (thiếu GPU, hết VRAM, lỗi trọng số): chuyển sang `hr-viton`. Giao diện tự thu hẹp còn 1 áo thân trên nhờ `capabilities` trong `/api/ai/status`.

### 3.5. Kế hoạch ngừng hỗ trợ engine cũ

| Engine | Hiện tại | Sau `v1.0.0` | Điều kiện gỡ bỏ |
| :--- | :--- | :--- | :--- |
| `viton-hd` | Deprecated, chỉ để so sánh | Bỏ lựa chọn `VTON_ENGINE=viton-hd` và checkpoint VITON-HD khỏi tài liệu cài đặt | Không còn bài so sánh nào cần. Gói `ai-service/viton/` vẫn giữ: HR-VITON kế thừa `VitonEngine`/`VitonRuntime` và tiền xử lý OpenPose/LIP20, CatVTON dùng chung `viton/images.py` và `viton/errors.py` |
| `hr-viton` | Legacy, engine dự phòng | Giữ tới khi CatVTON có phương án dự phòng khác (GPU thứ hai hoặc cloud) | Hai đợt demo liên tiếp CatVTON ổn định, không phải rollback |

Theo cùng quy trình ở §2.3: ghi `stage` mới vào `engines.mjs`, cập nhật `05-ai-vision.json` và changelog trước khi gỡ.

### 3.6. Kiểm thử bảo vệ vòng đời

* `tests/ai-engines.test.mjs`: thứ tự thế hệ, CatVTON là mặc định, giá trị lạ quay về CatVTON, khả năng công bố theo engine.
* `tests/ai-gateway-resilience.test.mjs`: AI service tắt vẫn báo đúng engine và `lifecycle`; engine lạ hoặc sai phiên bản bị từ chối.
* `ai-service/test_app.py` (`EngineLifecycleTests`): ai-service mặc định CatVTON, hai engine cũ vẫn chọn được.
* `tests/ai-vision.test.mjs`: cache gồm phiên bản model; HR-VITON giữ cùng hợp đồng một áo.

---

## 4. QUY TRÌNH RELEASE, VẬN HÀNH, MONITORING & BẢO TRÌ

> *Đã rà soát & hoàn thiện bởi **Doãn Duy Lợi** (Phân hệ 01: Gateway, Identity/Cognito, Store & Privacy Engine)*

### 4.1. Quy trình Release (`v1.0.0` và các bản sau)
1. **Quality Gate trước khi merge:** Bắt buộc chạy xanh toàn bộ automated tests (`npm.cmd test`, bao gồm `tests/security.test.mjs`), kiểm tra coverage (`node --test --experimental-test-coverage`), xuất lại OpenAPI (`npm.cmd run openapi:export` — 45 paths / 53 operations) và build frontend (`npm.cmd run build`).
2. **Code Review & Merge:** Tạo Pull Request theo phân hệ, kiểm tra không commit `.env`/secret, review xung đột contract/schema trước khi merge vào `main`.
3. **Tagging & Changelog:** Cập nhật `CHANGELOG.md` và gắn Git tag chuẩn SemVer (VD: `git tag -a v1.0.0 -m "Release v1.0.0 — FORME Studio Final"`).

### 4.2. Vận hành & Giám sát (Operations & Monitoring)
> *Chi tiết kiến trúc, SLI/SLO, Alerting Rules, cấu hình Prometheus/Grafana và Incident Runbook xem tại [Monitoring_Observability.md](Monitoring_Observability.md).*

* **Health Check & Readiness (`backend/src/server.mjs`):**
  * `GET /api/health` (**Liveness probe**) trả `200 { status: "ok", uptimeSec, version }` phản hồi tức thì, không gọi DB/AI.
  * `GET /api/health/ready` (**Readiness probe**) kiểm tra kết nối DB thật (`store.ping()` đo `db.latencyMs`), trạng thái AI service (`modelStatus()`), `memory` (`rssMb`, `heapUsedMb`) và `cognitoEnabled`. Trả `200` (`ok` hoặc `degraded` khi AI tắt — chứng minh Shop không chết theo AI), trả `503` (`down`) khi DB mất kết nối.
  * `GET /api/ai/status` (AI Vision Microservice) và `GET /api/session` (`settings.cognitoEnabled`).
* **Metrics & Giám sát Deprecation `v1 → v2` (`backend/src/platform/metrics.mjs`):**
  * `GET /api/metrics` (mặc định chuẩn **Prometheus `text/plain; version=0.0.4`**, hỗ trợ `?format=json`) được bảo vệ bởi **RBAC Admin** hoặc header `X-Metrics-Token` (`timingSafeEqual`).
  * Ghi nhận: `http_requests_total{method,route,status}` (đã chuẩn hóa `:id` chống cardinality explosion), `http_request_duration_ms` (histogram buckets `10..5000ms` + `p50/p95/p99`), `http_errors_total{code}`, **`api_version_requests_total{version="v1"|"v2"}`** (theo dõi trực tiếp lưu lượng consumer còn gọi `v1` trước ngày Sunset), `sweep_runs_total`/`sweep_deleted_rows_total`, `tryon_cache_hit_total`/`tryon_cache_miss_total`.
* **Truy vết sự cố & Structured Access Logging an toàn:**
  * Mọi response (`2xx` và lỗi) đều gắn header **`X-Request-Id`** (UUID) khớp với `ErrorResponse.requestId`.
  * Hỗ trợ structured JSON access log một dòng (`LOG_REQUESTS=1` khi `res.on('finish')`): `{ ts, level, requestId, method, route, status, durationMs, apiVersion, errorCode }`. Kiểm chứng tự động (`tests/monitoring.test.mjs`) không bao giờ ghi log mật khẩu, cookie `forme_sid`, email, `COGNITO_CLIENT_SECRET`, `METRICS_TOKEN` hay `DATABASE_URL`.
* **Dọn dẹp tài nguyên định kỳ (`store.sweep()`):**
  * Chạy nền mỗi **60 giây** (`setInterval(..., 60000).unref()` trong `server.mjs`) trong một transaction nguyên tử để xóa `sessions` hết hạn, `cognito_sessions` hết hạn, `states` của khách mồ côi (`g:%`), `media` quá TTL 24 giờ, `jobs` hết hạn, cập nhật bộ đếm `sweep_runs_total` / `sweep_deleted_rows_total` và dọn entry rate-limit quá chu kỳ trong `attempts`.

### 4.3. Khắc phục sự cố (Incident Response) & Bảo trì sau triển khai
* **Sự cố Identity Provider (Amazon Cognito lỗi / cấu hình sai):**
  * `backend/src/platform/cognito.mjs` ánh xạ rõ mã lỗi (`AUTH_FLOW_DISABLED`, `SECRET_HASH_ERROR`, `RATE_LIMIT`, `COGNITO_ERROR`) trả về `ErrorResponse` chuẩn không làm sập tiến trình Node.js; có thể chuyển sang chế độ local auth dự phòng bằng cách bỏ trống `COGNITO_CLIENT_ID` khi cần khôi phục khẩn cấp môi trường nội bộ/test.
* **Sự cố LLM (Gemini API lỗi/quota):** Hệ thống tự động fallback mượt từ `llm.mjs` sang rule-based engine `rules.mjs`, đảm bảo `/api/chat` không gián đoạn.
* **Sự cố AI Vision Microservice (timeout / GPU quá tải):** Gateway giới hạn hàng đợi, áp dụng timeout và trả lỗi rõ ràng `503 VTON_UNAVAILABLE` (không tạo media mồ côi, không làm ảnh hưởng luồng mua sắm Shop/Cart/Checkout).
* **Bảo trì Database (PostgreSQL / Supabase & SQLite):**
  * Backup định kỳ trước mọi thay đổi schema; thiết kế migration theo hướng **additive & backward-compatible** (ví dụ thêm bảng riêng `cognito_sessions` thay vì sửa phá vỡ bảng `sessions`).
  * Sử dụng transaction (`store.txn` với `AsyncLocalStorage` trên PostgreSQL / `BEGIN IMMEDIATE` trên SQLite) cho thao tác nhạy cảm: trừ tồn kho + tạo đơn hàng + xóa giỏ nguyên tử và gộp phiên `mergeSession`.

### 4.4. Impact review Media/Jobs & performance gate (Thành)

Trước release thay đổi hợp đồng Media/Jobs, chạy `npm.cmd run test:media` và kiểm tra vẫn giữ owner/TTL, `profileVersion`, `202` nhận việc, terminal status khi polling, `413 BODY_LIMIT` và `429 RATE_LIMIT`. Thêm trường tùy chọn vào `JobView` có thể tương thích ngược; đổi tên `jobId`, bỏ `imageUrl`, thay nghĩa `completed` hoặc đổi mã lỗi cần version/migration cho frontend và consumer polling.

Baseline tái hiện: `node scripts/load-test.mjs --vus 10,25,50 --duration 30 --warmup 2 --out .runtime/qa/release-perf`. So sánh với cùng workload, payload, môi trường và pacing trong [Performance_Evidence.md](Performance_Evidence.md); không lấy số SQLite local làm SLA PostgreSQL/GPU. Theo dõi riêng upload latency, polling volume, thời gian hoàn tất job và lỗi terminal; không coi HTTP 202 là job thành công. Khi đổi model/cache, cần thêm benchmark thật của Trí trước khi cam kết SLO AI.

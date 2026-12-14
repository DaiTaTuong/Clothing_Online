# CHANGELOG — FORME° Studio SOA API

Mọi thay đổi quan trọng của dự án **FORME° Studio** được ghi nhận theo chuẩn [Keep a Changelog](https://keepachangelog.com/) và [Semantic Versioning](https://semver.org/).

## [1.0.0] — 2026-12-10 (Final Release — Tuần 15)

### Added
- **API Lifecycle & Versioning (`v1 → v2`):**
  - Bổ sung `GET /api/orders/:id` và `GET /api/v1/orders/:id` (kiểm tra quyền sở hữu `owner`, khớp hoàn toàn với header `Location` của `POST /api/orders` và chặn truy cập chéo IDOR).
  - Bổ sung `GET /api/v1/orders` (alias chuẩn versioning) và gắn header chuẩn RFC 8594/9745 (`X-API-Version: 1.0`, `Deprecation: true`, `Sunset`, `Link: <...>; rel="successor-version"`) trên các endpoint đọc đơn hàng `v1`.
  - Bổ sung `GET /api/v2/orders` (có phân trang `page`, `limit`, bọc envelope `{ data, meta, links }`, chuẩn hóa `pricing: { currency: "VND", subtotal, discount, total }` và `status: { code, label }`) và `GET /api/v2/orders/:id` (`X-API-Version: 2.0`).
- **Tài liệu & Trải nghiệm Developer (DX):**
  - Xuất bản OpenAPI 3.0.3 hợp nhất **42 paths / 48 operations** (`docs/api/openapi.json`) & cập nhật Postman Collection (`docs/postman/FORME_Studio_API.postman_collection.json`) với đầy đủ nhóm **Orders & API Lifecycle (`v1 → v2`)**.
  - Bổ sung `docs/tuan-15/Lifecycle_Plan.md`, `docs/tuan-15/API_Quickstart_DX.md`, `docs/tuan-15/Bao_cao_cuoi_ky.md`.
- **Kiểm thử tự động:**
  - Mở rộng `tests/checkout.test.mjs` kiểm chứng `Location` header, chặn IDOR trên `v1`/`v2`, header `Deprecation`/`Sunset`/`Link` và phân trang `v2`.

## [0.9.0] — 2026-12-09 (Technical Evaluation — Tuần 14)

### Added
- Hoàn thiện 5 phân hệ SOA độc lập (`identity`, `catalog-cart`, `stylist`, `media-jobs`, `ai-vision`).
- Chuyển đổi lưu trữ chính sang **PostgreSQL (Supabase/Docker)** với bảng `orders` và bảng tồn kho động `inventory` (`PATCH /api/admin/inventory`, trừ tồn kho nguyên tử khi `POST /api/orders`).
- Nâng cấp AI Vision hỗ trợ **HR-VITON (Kaggle pipeline)** và **CatVTON** (`segformer_b2_clothes`), hỗ trợ tối đa 3 món/lượt, cache **SHA-256** và gắn `tryOnJobId` vào đơn hàng.
- Hợp nhất OpenAPI 3.0.3 (28 paths), Swagger UI (`/api/docs`) với `withCredentials: true`, hoàn thiện bộ test tự động (Node + Python).

## [0.5.0] — 2026-12-07 (Implementation Review — Tuần 13)

### Added
- Triển khai các router backend cốt lõi, thuật toán phối đồ & giải quyết xung đột slot (`validateAndOrderOutfit`), fallback `llm.mjs ↔ rules.mjs`.
- Triển khai luồng Fitting Room 3 cột, Async Request-Reply (`202 Accepted` + `GET /api/jobs/:id`), TTL 24h `sweep()`.

## [0.1.0] — 2026-11-29 (Project Brief & Design — Tuần 12)

### Added
- Khởi tạo kiến trúc SOA 5 phân hệ, thiết kế đặc tả OpenAPI ban đầu (`docs/api/01..05`), bộ dữ liệu 24 sản phẩm thời trang và khung dự án Node/React/FastAPI.

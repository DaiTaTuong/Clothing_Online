# BÁO CÁO TIẾN ĐỘ TUẦN 14 — TECHNICAL EVALUATION (GIAI ĐOẠN 1)

**Dự án:** Hệ thống Thương mại Điện tử Thời trang tích hợp AI Stylist & Virtual Try-On (**FORME° Studio**)  
**Người tổng hợp:** Nguyễn Xuân Tường *(Nhóm trưởng)*  
**Ngày báo cáo:** 08/12/2026  

---

## 1. TỔNG QUAN TIẾN ĐỘ & CÁC ĐẦU VIỆC ĐÃ HOÀN THÀNH

Nhóm đã hoàn thành đầy đủ phạm vi **MVP 5 phân hệ SOA**, chuẩn hóa hợp đồng **OpenAPI 3.0.3 (27 endpoints)**, chuyển đổi Database sang **PostgreSQL (Supabase/Docker)** với đủ 7 bảng, hoàn thiện luồng **Checkout (`POST/GET /api/orders`)** và nâng cấp **AI Virtual Try-On** sang **CatVTON** chạy thực tế trên GPU RTX 3050 6GB.

| Thành viên | Phân hệ | Công việc đã hoàn thành Tuần 14 | Bằng chứng kỹ thuật |
| :--- | :--- | :--- | :--- |
| **Doãn Duy Lợi** | Gateway, Identity, Profile, DB & Privacy | Chốt kiến trúc 5 router SOA độc lập, PostgreSQL/Supabase (`7 bảng` gồm `orders`), `ErrorResponse` chuẩn `{ code, message, requestId }`, `sweep()` TTL 24h, RBAC, CSRF `Origin`. | `backend/src/platform/store.mjs`, `identity.routes.mjs`, `docs/tuan-14/Bao_cao_phan_he_Loi_Tuan14.md` |
| **Nguyễn Xuân Tường** *(Nhóm trưởng)* | Catalog, Search, Cart, Checkout & Shop UI | Hoàn thiện pagination (`page`, `limit`, `totalPages`), filter/search, validate tồn kho `stock[size]`, **API `POST/GET /api/orders` (`201 Created` + header `Location`, giảm giá combo 5%)**, **Checkout UI** trong Cart Drawer + Lịch sử đơn hàng tại Account, cập nhật `02-catalog-cart.json`, viết API test & hoàn thiện `README.md`, báo cáo, slide. | `backend/src/routes/catalog-cart.routes.mjs`, `frontend/src/features/shop/Account.jsx`, `docs/api/02-catalog-cart.json`, `tests/soa.test.mjs` |
| **Hoàng Lâm Tùng** | AI Stylist, Layering & Catalog | Hoàn thiện `validateAndOrderOutfit` (xử lý xung đột slot `top/bottom/outer/dress`, thứ tự lớp), fallback mượt `llm.mjs ↔ rules.mjs`, chống hallucination `productId`, concurrency `409`. | `backend/src/routes/stylist.routes.mjs`, `rules.mjs`, `llm.mjs`, `docs/api/03-stylist-chat.json` |
| **Nguyễn Phúc Thành** | Media, Async Jobs & Fitting Room | Hoàn thiện Fitting Room 3 cột (`Fitting.jsx`), Camera Guide + đếm ngược, Before/After `clip-path`, Async Request-Reply (`202 Accepted` + Polling `GET /api/jobs/:id`), lưu lịch sử `?look=` và thêm cả bộ vào giỏ. | `backend/src/routes/media-jobs.routes.mjs`, `frontend/src/features/fitting-room/Fitting.jsx`, `docs/api/04-media-tryon-jobs.json` |
| **An Đức Minh Trí** | AI Vision Microservice | Hoàn thiện Gateway Proxy, Cache Hash SHA-256, FastAPI microservice hỗ trợ cả **VITON-HD** và **CatVTON** (`segformer_b2_clothes`, hỗ trợ đủ 4 slot `top/outer/bottom/dress` và phối tối đa 3 món/lượt trên GPU 6GB). | `ai-service/app.py`, `ai-service/catvton/`, `ai-service/viton/`, `backend/src/routes/ai-vision.routes.mjs`, `docs/api/05-ai-vision.json` |

---

## 2. BẰNG CHỨNG KIỂM THỬ & CHẤT LƯỢNG TRIỂN KHAI

1. **Xuất OpenAPI 3.0.3 hợp nhất (`npm.cmd run openapi:export`):**
   - Thành công: **27 paths** hợp nhất từ 5 file spec + `common-schemas.json`, hiển thị trực tiếp trên Swagger UI (`/api/docs`) với `withCredentials: true`.
2. **Automated Backend & SOA Tests (`npm.cmd test`):**
   - Kết quả: **16/16 tests PASS (0 fail, 0 skipped)** trong `~1.73s`.
   - Bao gồm subtest `Service 02 (Tuong)`: phân trang `/api/products`, lọc `category`, tìm kiếm `POST /api/search`, chi tiết `200`/`404`, kiểm tra tồn kho giỏ hàng `422 INVALID_CART`, Checkout `POST /api/orders` (`422 EMPTY_CART`, `422 INVALID_SHIPPING`, `422 INVALID_PAYMENT`, `201 Created` + header `Location` + ưu đãi combo 5% + xóa giỏ nguyên tử) và `GET /api/orders`.
3. **Frontend Production Build (`npm.cmd run build`):**
   - Thành công (`vite v7.3.8`, 1588 modules transformed, 0 lỗi).
4. **AI Microservice Tests:**
   - Python unit tests (`ai-service/test_app.py`): **17/17 tests PASS**.
   - Live GPU inference trên **NVIDIA RTX 3050 6GB**: CatVTON chạy thành công ở `fp16` với cơ chế sequential offload (`VAE ↔ UNet`), trả ảnh `768×1024` giữ nguyên nền gốc.

---

## 3. VIỆC CHƯA XONG, HẠN CHẾ & VẤN ĐỀ CẦN HỖ TRỢ

- **Hạn chế về tốc độ AI Try-On cục bộ:** Trên GPU 6GB VRAM, CatVTON tốn ~30–45 giây cho mỗi món đồ (khi phối 2–3 món chạy tuần tự sẽ nhân thời gian lên tương ứng).
- **Phân vùng bàn tay ở ảnh đời thường:** Bộ phân vùng `segformer_b2_clothes` gộp chung cánh tay và bàn tay vào cùng nhãn `Left-arm/Right-arm`, nên đôi khi bàn tay bị vẽ lại khi thử áo tay ngắn.
- **Tồn kho động sau Checkout:** Hiện `POST /api/orders` kiểm tra tồn kho so với `data/catalog.mjs` và lưu đơn vào bảng `orders`, chưa trừ tồn kho trực tiếp vào một bảng `products` riêng trong DB (vì danh mục sản phẩm đang lưu dạng static module).

---

## 4. KẾ HOẠCH TUẦN TỚI (GIAI ĐOẠN HOÀN THIỆN)

1. **Tối ưu trải nghiệm Checkout & Catalog:** Đưa tồn kho sản phẩm vào bảng DB để trừ tồn kho thực tế sau khi `POST /api/orders`, bổ sung hủy đơn (`PATCH /api/orders/:id/cancel`).
2. **Tối ưu AI Vision:** Tinh chỉnh mask tay/bàn tay cho CatVTON và bổ sung thêm ảnh chụp kết quả so sánh định lượng vào tài liệu bảo vệ cuối kỳ.
3. **Hoàn thiện kiểm thử E2E & Demo:** Quay video demo dự phòng cho kịch bản đầy đủ (Shop → AI Stylist → Fitting Room → Cart → Checkout → Supabase DB) và mở rộng Postman Collection kèm `/api/orders`.

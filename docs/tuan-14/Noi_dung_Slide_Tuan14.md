# NỘI DUNG SLIDE THUYẾT TRÌNH TUẦN 14 — TECHNICAL EVALUATION (9 SLIDES)

**Người tổng hợp:** Nguyễn Xuân Tường *(Nhóm trưởng)*  
**Mục tiêu:** Trình bày rõ kiến trúc SOA, thiết kế API, kiểm thử thực tế và kết quả kỹ thuật của cả 5 thành viên (ghép vào `Slide_Tuan14_Khung_co_ban.pptx`).

---

## Slide 1 — Trang bìa
- **Tiêu đề:** FORME° Studio — Hệ thống Thương mại Điện tử Thời trang SOA tích hợp AI Stylist & Virtual Try-On
- **Phụ đề:** Technical Evaluation — Giai đoạn 1 (Tuần 14)
- **Nhóm thực hiện (5 thành viên):**
  - Nguyễn Xuân Tường *(Nhóm trưởng — Catalog, Search, Cart, Checkout & Shop UI)*
  - Doãn Duy Lợi *(API Gateway, Identity, Profile, PostgreSQL/Supabase & Privacy)*
  - Hoàng Lâm Tùng *(AI Stylist, Layering & Conflict Resolution)*
  - Nguyễn Phúc Thành *(Media TTL, Async Try-On Jobs & Fitting Room UI)*
  - An Đức Minh Trí *(AI Vision Microservice, VITON-HD & CatVTON)*

---

## Slide 2 — Mục tiêu MVP & Kiến trúc tổng thể SOA
- **Sơ đồ 3 tầng:** React/Vite SPA ↔ Node.js API Gateway (5 Router độc lập) ↔ PostgreSQL (Supabase) + Python FastAPI AI Microservice.
- **5 phân hệ tách biệt hoàn toàn:**
  1. `01-identity-profile` (Auth, Session, Profile, RBAC, Privacy TTL)
  2. `02-catalog-cart` (Products, Search, Cart Stock, Checkout Orders)
  3. `03-stylist-chat` (Rule Engine + LLM Fallback, Layering)
  4. `04-media-tryon-jobs` (Media Storage, Async Jobs `202 Accepted`)
  5. `05-ai-vision` (2-step Validate/Matting & Virtual Try-On Proxy)

---

## Slide 3 — API Gateway, Database & Privacy (Doãn Duy Lợi)
- **Database thật (PostgreSQL / Supabase):** 7 bảng (`accounts`, `sessions`, `states`, `media`, `jobs`, `usage`, `orders`) với `txn()` nguyên tử (`AsyncLocalStorage`).
- **Chuẩn hóa `ErrorResponse`:** `{ code, message, requestId }` thống nhất toàn hệ thống.
- **Bảo mật & Privacy:** Cookie `HttpOnly; SameSite=Lax`, chống CSRF (`Origin`), Rate-limit (`429`), RBAC (`403`), mật khẩu `scrypt`, tự động `sweep()` dữ liệu khách & media quá hạn 24h.
- **Trade-offs:** Adapter chạy PostgreSQL trên Supabase cho môi trường thật và SQLite `:memory:` cho automated test chạy trong `< 2s`.

---

## Slide 4 — Catalog, Search, Cart & Checkout Orders (Nguyễn Xuân Tường)
- **Phân trang & Tìm kiếm:** `GET /api/products` (`page`, `limit`, `totalPages`, lọc `category/occasion`), `POST /api/search`, `GET /api/products/:id` (`200`/`404`).
- **Kiểm soát tồn kho giỏ hàng:** `POST/PATCH/DELETE /api/cart/items` đối chiếu `stock[size]`, chặn vượt tồn kho (`422 INVALID_CART`).
- **Checkout chuẩn REST (`POST /api/orders` & `GET /api/orders`):**
  - Trả **`201 Created`** + header `Location: /api/orders/{orderId}`.
  - Tự động tính **ưu đãi phối set 5%** khi đơn có từ 2 danh mục trở lên.
  - Validate thông tin giao hàng (`422 INVALID_SHIPPING`), phương thức thanh toán (`cod/bank_transfer/momo/card`), lưu DB và xóa giỏ nguyên tử trong transaction.
- **Luồng UI liền mạch:** Shop → Chatbot (*"Phối cả set này"*) → Fitting Room → Cart Drawer Checkout → Lịch sử đơn hàng tại Account.

---

## Slide 5 — AI Stylist & Thuật toán Layering (Hoàng Lâm Tùng)
- **API Design Pattern:** *Strategy / Fallback Pattern* (`llm.mjs` ↔ `rules.mjs`) chống hallucination `productId` và đảm bảo hoạt động cả khi không có API key LLM.
- **Thuật toán `validateAndOrderOutfit` & Combo Pricing:**
  - Giải quyết xung đột slot (`dress` xung đột với `top`/`bottom`).
  - Sắp xếp thứ tự lớp mặc chuẩn: `bottom` → `top` → `dress` → `outer`.
  - Chuẩn hóa hàm dùng chung `calculateComboPricing()` (`shared/contracts/index.mjs`) giảm **5%** khi set có `>= 2` danh mục cho cả `validate-outfit` và Checkout `/api/orders`.
- **Xử lý đồng thời & Kiểm thử:** Chống spam/đụng độ bằng `409 CONFLICT` (`chatBusy`, `SESSION_CHANGED`), rate-limit 20 req/phút, và vượt qua **20/20 kịch bản tư vấn tiếng Việt** (`tests/demo.test.mjs`).

---

## Slide 6 — Async Try-On Jobs & Fitting Room UI (Nguyễn Phúc Thành)
- **API Design Pattern:** *Asynchronous Request-Reply (`202 Accepted` + Polling `GET /api/jobs/:id`)* giải quyết bài toán tác vụ AI nặng không chặn HTTP request.
- **Quản lý Media theo chủ sở hữu:** Upload/Stream/Delete có kiểm soát `owner`, giới hạn dung lượng (`413`), gia hạn lưu trữ 30 ngày (`PATCH /api/try-ons/:id`).
- **Fitting Room 3 cột:** Camera Guide + đếm ngược, thanh kéo Before/After `clip-path`, nhận set đồ trực tiếp từ Chatbot (`?items=...`) và mở lại lịch sử (`?look=...`).

---

## Slide 7 — AI Vision Microservice: Từ VITON-HD lên CatVTON (An Đức Minh Trí)
- **Kiến trúc 2 bước tách biệt:**
  - Bước 1 (`POST /api/ai/validate-and-matting`): chuẩn hóa `768×1024`, phân vùng `segformer_b2_clothes` (hoặc DWPose + LIP20).
  - Bước 2 (`POST /api/ai/try-on`): Cache Hash `SHA-256` ở Gateway + Inference trên GPU.
- **Nâng cấp kỹ thuật thực tế:**
  - Phân tích giới hạn **VITON-HD (GAN 2021)** trên ảnh đời thường (mất nền phòng, chỉ hỗ trợ 1 áo thân trên).
  - Tích hợp **CatVTON (Diffusion SD1.5 Inpainting + Attention)** chạy `fp16` + sequential offload trên **RTX 3050 6GB**, hỗ trợ đủ **4 slot (`top`, `outer`, `bottom`, `dress`)** và giữ nguyên 100% nền phòng nhờ kỹ thuật repaint blend.

---

## Slide 8 — OpenAPI 3.0.3 & Bằng chứng kiểm thử (Test Report)
- **Tài liệu hóa 100%:** 6 file spec JSON hợp nhất thành `docs/api/openapi.json` (**27 endpoints**) + Swagger UI tương tác tại `/api/docs`.
- **Kết quả Automated Tests:**
  - **Node.js SOA & API Tests (`npm.cmd test`):** **16/16 PASS** (0 fail, bao gồm **20/20 kịch bản Stylist tiếng Việt**, `K05/06/07/09`, `409 CHAT_BUSY` & combo 5%).
  - **Python AI Microservice Tests (`test_app.py`):** **17/17 PASS**.
  - **Frontend Build (`npm.cmd run build`):** **PASS** (0 lỗi, 1588 modules).
  - **Live GPU Test (RTX 3050 6GB):** CatVTON xuất ảnh `768×1024` thành công.
- **Bao phủ đầy đủ HTTP Status:** `200`, `201 Created`, `202 Accepted`, `400`, `401`, `403`, `404`, `409`, `422`, `429`, `503`.

---

## Slide 9 — Kịch bản Demo trực tiếp & Kế hoạch tuần tới
- **Demo Live (5 phút):**
  1. Shop → AI Stylist (*"Phối cả set này"*) → Fitting Room (Bước 1 + Bước 2 CatVTON + Before/After) → Thêm vào giỏ → Checkout (`POST /api/orders` `201 Created`).
  2. Swagger UI (`/api/docs`) thử live request thành công + request lỗi (`422`, `404`, `403`) song song bảng `orders` trên PostgreSQL/Supabase.
  3. Chạy trực tiếp `npm.cmd test` trên terminal.
- **Kế hoạch tuần tới:** Trừ tồn kho trực tiếp trên bảng DB khi đặt hàng, bổ sung hủy đơn hàng, tinh chỉnh mask bàn tay CatVTON và quay video demo dự phòng.

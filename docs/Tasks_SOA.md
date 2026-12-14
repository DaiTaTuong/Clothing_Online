# TÀI LIỆU THIẾT KẾ KIẾN TRÚC VÀ KẾ HOẠCH PHÂN CÔNG API (SOA & AI)

**Đề tài:** **FORME° Studio** — Hệ thống Thương mại Điện tử Thời trang tích hợp AI Stylist và Virtual Try-On 2 bước  
**Kiến trúc:** Service-Oriented Architecture (SOA — 5 phân hệ Backend Node.js) + AI Microservice (`ai-service/app.py`, FastAPI) + Cloud IdP (**Amazon Cognito**)  
**Chuẩn đặc tả API:** OpenAPI 3.0.3 định dạng JSON (`docs/api/*.json`, hợp nhất tại `docs/api/openapi.json` gồm **42 paths / 48 operations**)  
**Phiên bản phát hành:** `v1.0.0` (Hoàn thiện Tuần 12–15) · **Quy mô phân công:** 5 thành viên (20% khối lượng / người)

---

## 📌 NGUYÊN TẮC THIẾT KẾ VÀ PHẠM VI DỰ ÁN

1. **Phân tách Trách nhiệm Giao diện & Dịch vụ Rõ ràng (5 Thành viên):**
   * **Doãn Duy Lợi** phụ trách **UI giao diện chung** cho cả nhóm (`frontend/src/app/App.jsx`, `components/ui/index.jsx`, `styles.css`, Auth & Onboarding `ProfileSetup`), **Quản trị sản phẩm & tồn kho** (`AddProductDialog`, nút **Sửa**, `POST /api/admin/products`, `PATCH /api/admin/products/:id` với Supabase Storage + `products.meta`), **Backend API Gateway** (`backend/src/server.mjs`), **Database Adapter** PostgreSQL/Supabase & SQLite (`backend/src/platform/store.mjs` — **10 bảng**), tích hợp **Amazon Cognito** (`backend/src/platform/cognito.mjs`), Privacy Engine TTL 24h và **Lead Security Review** (`tests/security.test.mjs`).
   * **Nguyễn Xuân Tường** *(Nhóm trưởng)* phụ trách phân hệ **Catalog, Search, Cart & Checkout Orders** (`catalog-cart.routes.mjs`), giao diện Cửa hàng (`Shop.jsx`), Thanh toán (`Checkout.jsx`), quản lý đơn hàng & tồn kho (`Account.jsx`, `PATCH /api/admin/inventory`), **Orders Lifecycle `v1 → v2`**, tài liệu DX (`API_Quickstart_DX.md`, `Lifecycle_Plan.md`, Postman), Release `v1.0.0` và tổng hợp báo cáo/slide.
   * **Hoàng Lâm Tùng** phụ trách **AI Stylist (AI-First LLM + Rule Ranking)** (`stylist.routes.mjs` qua `assistWithLlm()`, `rules.mjs` theo `stockMap`, `llm.mjs`), thuật toán giải quyết xung đột slot & phân tầng `validateAndOrderOutfit` kèm ưu đãi **combo 5%** (`calculateComboPricing`), chuẩn hóa **Dataset 17 sản phẩm mẫu hiện hành** trong `data/catalog.mjs` (`registerProduct`/`unregisterProduct`) và **Lead Automated Test Report & Coverage Analysis** (`Test_Report.md`).
   * **Nguyễn Phúc Thành** phụ trách **Media TTL & Async Try-On Jobs** (`media-jobs.routes.mjs`, `jobs.mjs` — `202 Accepted` + Polling `GET /api/jobs/:id`), **Giao diện Phòng thử đồ 3 cột** (`Fitting.jsx`, `jobs.js` — Camera Silhouette Guide, đo sáng, đếm ngược `3s/5s`, `keepBackground`, Before/After `clip-path`, lịch sử `?look=`, mua cả bộ), `tests/media-jobs.test.mjs`, **Lead Backend Load Testing** (`scripts/load-test.mjs`, `Performance_Evidence.md`) và kịch bản Demo Bảo vệ.
   * **An Đức Minh Trí** phụ trách **AI Vision Microservice** (`ai-service/app.py`), Gateway Proxy & SHA-256 Cache (`ai-vision.routes.mjs`, `client.mjs`, `engines.mjs`), **3 thế hệ VTON Engine** (`CatVTON` mặc định 1–3 món `top/outer/bottom/dress`, `HR-VITON` tự train trên Kaggle/local để rollback, `VITON-HD` deprecated), hỗ trợ cả **NVIDIA CUDA** và **AMD ROCm**, kiểm thử Python (`ai-service/test_*.py`, `scripts/hrviton/test_*.py`), Gateway Resilience (`tests/ai-gateway-resilience.test.mjs`) và **AI Model Lifecycle**.
2. **Chi phí bên thứ ba = 0 VNĐ & Không dùng ảnh giả fallback:**
   * Tuyệt đối không dùng API thử đồ trả phí (FASHN.ai). Toàn bộ pipeline VTON chạy bằng mô hình mã nguồn mở (`CatVTON`, `SegFormer-B2-Clothes`, `HR-VITON`, `VITON-HD`, `DWPose/OpenPose`, `LIP20`).
   * Gateway tuân thủ hợp đồng nghiêm ngặt: khi AI Microservice offline, lỗi phiên bản (`VTON_VERSION_MISMATCH`) hoặc thiếu model, trả ngay `503 VTON_UNAVAILABLE` / `AI_UNAVAILABLE` — **không sinh ảnh ghép 2D giả mạo**.
3. **Quy chuẩn Pipeline & Khung hình AI Vision (`ai-service/app.py` + `ai-vision.routes.mjs`):**
   * Hỗ trợ 2 chế độ khung hình chuẩn hóa về `768×1024`: `full_body` (Toàn thân) và `half_body` (Thân trên và hông). Ảnh cận mặt (`portrait_upper`) hoặc không thấy rõ mặt/vai/hông bị từ chối với `422` / `400`.
   * Tùy chọn `keepBackground` (mặc định `true` giữ nguyên nền ảnh thật, hoặc `false` để tách nền trắng `#FFFFFF`).
   * **CatVTON** (`VTON_ENGINE=catvton`, mặc định) cho phép thử tối đa **3 món/lượt** thuộc 4 slot (`top`, `outer`, `bottom`, `dress`); **HR-VITON** (`hr-viton`) và **VITON-HD** (`viton-hd`) hỗ trợ **1 áo thân trên (`top`)** để rollback/so sánh.

---

## MỤC LỤC

- **PHẦN 1. BẢN THIẾT KẾ KIẾN TRÚC HỆ THỐNG (SYSTEM ARCHITECTURE & DESIGN)**
  - 1.1. Sơ đồ Kiến trúc Tổng thể (SOA System Blueprint)
  - 1.2. Thiết kế Phòng phối đồ AI & Camera Guide (`Nguyễn Phúc Thành`)
  - 1.3. Thiết kế Backend Gateway, PostgreSQL/SQLite (10 bảng lõi), Amazon Cognito & UI Giao diện chung (`Doãn Duy Lợi`)
  - 1.4. Thiết kế AI Stylist, Thuật toán Layering & Dataset (`Hoàng Lâm Tùng`)
  - 1.5. Thiết kế AI Vision Pipeline 2 Bước & Vòng đời 3 thế hệ VTON (`An Đức Minh Trí`)
  - 1.6. Chuẩn hóa Hợp đồng API Dùng chung (OpenAPI 3.0.3 JSON Specifications)
- **PHẦN 2. KẾ HOẠCH PHÂN CÔNG TOÀN DIỆN (API JSON + WEB + AI + QA) CHO 5 THÀNH VIÊN**
  - 2.1. Cấu trúc sở hữu đặc tả JSON (`docs/api/`), Router SOA và Phân hệ
  - 2.2. Chi tiết đầu việc từng thành viên (Lợi, Tường, Tùng, Thành, Trí)
  - 2.3. Quy chuẩn chung (API Governance) và Đầu việc nhóm
  - 2.4. Tổng hợp phân bổ khối lượng (Cân bằng 20% / thành viên)
- **PHẦN 3. TIẾN ĐỘ, KIỂM THỬ VÀ NGHIỆM THU HỌC THUẬT (TUẦN 12 – TUẦN 15)**
  - 3.1. Kế hoạch phân chia nhiệm vụ theo từng tuần (Tuần 12–15: `v0.1.0 → v1.0.0`) và Ma trận bàn giao
  - 3.2. Các Kịch bản kiểm thử tích hợp & Bảo mật End-to-End (`K01 – K12`)
  - 3.3. Hồ sơ học thuật & Bằng chứng Chất lượng Tuần 15
  - 3.4. Phân chia thuyết trình và kịch bản demo
- **PHẦN 4. TỔNG HỢP ENDPOINT, ĐẢM BẢO THIẾT KẾ API, MÔ HÌNH DỮ LIỆU & ERD**
  - 4.1. Danh sách đầy đủ Endpoint của ứng dụng (Backend Gateway SOA + AI Microservice)
  - 4.2. Cơ chế Đảm bảo Thiết kế API (API Design Assurance & SOA Quality Attributes)
  - 4.3. Mô hình Dữ liệu (10 Bảng PostgreSQL/SQLite + Catalog tĩnh)
  - 4.4. Mô hình Quan hệ Thực thể (ERD)
- **PHẦN 5. ĐẶC TẢ USE CASES & BIỂU ĐỒ TUẦN TỰ (SEQUENCE DIAGRAMS)**
  - 5.1. Các tác nhân (Actors)
  - 5.2. Sơ đồ Use Case Tổng quan (`UC01 – UC11`)
  - 5.3. Bảng đặc tả chi tiết 11 Use Case chính
  - 5.4. Biểu đồ Tuần tự (Sequence Diagrams) cho các Use Case cốt lõi
  - 5.5. Bố cục Slide Thuyết trình Bảo vệ

---

# PHẦN 1. BẢN THIẾT KẾ KIẾN TRÚC HỆ THỐNG (SYSTEM ARCHITECTURE & DESIGN)

### 1.1. Sơ đồ Kiến trúc Tổng thể (SOA System Blueprint)

```text
┌──────────────────────────────────────────────────────────────────────────────────────┐
│                          TẦNG TRÌNH DIỄN (FRONTEND - REACT 19 + VITE 7)              │
│  ┌──────────────────────────────┐  ┌─────────────────────────┐  ┌─────────────────┐ │
│  │  UI Chung, Nav Rail, Auth    │  │ Shop, Search, Checkout, │  │ Fitting Room    │ │
│  │  Cognito OTP & ProfileSetup  │  │ Admin/Seller Product UI │  │ & Camera Guide  │ │
│  │  (Doãn Duy Lợi phụ trách)    │  │ (Nguyễn Xuân Tường)     │  │ (Nguyễn Phúc    │ │
│  └──────────────┬───────────────┘  └────────────┬────────────┘  │  Thành)         │ │
│                 │                               │               └────────┬────────┘ │
└─────────────────┼───────────────────────────────┼────────────────────────┼──────────┘
                  │ HTTP / REST API + Cookie HttpOnly (`forme_sid`)        │
                  ▼                               ▼                        ▼
┌──────────────────────────────────────────────────────────────────────────────────────┐
│                  TẦNG TRUNG TÂM & NỀN TẢNG (BACKEND API GATEWAY - NODE.JS 24+)         │
│                         (Doãn Duy Lợi thiết kế & phát triển lõi)                     │
│  • 5 SOA Routers độc lập: identity | catalog-cart (v1→v2) | stylist | media-jobs | ai │
│  • Amazon Cognito IdP (cognito.mjs, aws-jwt-verify) + Local scrypt fallback          │
│  • Dual DB Store (PostgreSQL/Supabase & SQLite `:memory:`) — 10 bảng đồng bộ         │
│  • Privacy Engine (store.sweep() mỗi 60s dọn TTL 24h), CSRF Origin, Rate-limit       │
│  • Async Try-On Queue (202 Accepted) + Content-Addressed SHA-256 Cache               │
└───────────┬─────────────────────────────┬───────────────────────────────┬────────────┘
            │ AWS SDK                     │ Internal Module               │ HTTP / REST
            ▼                             ▼                               ▼
┌───────────────────────┐  ┌───────────────────────────────┐  ┌────────────────────────┐
│   AMAZON COGNITO      │  │   AI STYLIST ENGINE           │  │  AI VISION SERVICE     │
│  (Doãn Duy Lợi)       │  │  (Hoàng Lâm Tùng)             │  │  (An Đức Minh Trí)     │
│ • OTP Email 6 số      │  │ • Chatbot Rules + Gemini/     │  │  FastAPI (:5001)       │
│ • JWT Verification    │  │   OpenAI JSON Fallback        │  │ • CatVTON (Gen 3, def) │
│ • Forgot/Reset/Change │  │ • Dataset Catalog + Combo 5%  │  │ • HR-VITON (Gen 2)     │
│   Password, SignOut   │  │ • validateAndOrderOutfit      │  │ • VITON-HD (Gen 1)     │
└───────────────────────┘  └───────────────────────────────┘  └────────────────────────┘
```

---

### 1.2. Thiết kế Cơ bản: Giao diện Phòng phối đồ AI & Camera Guide (`Nguyễn Phúc Thành`)

Thành viên **Nguyễn Phúc Thành** phụ trách thiết kế và lập trình giao diện Phòng thử đồ tại `frontend/src/features/fitting-room/Fitting.jsx` và bộ điều phối polling `frontend/src/features/fitting-room/jobs.js`.

#### 1. Cấu trúc Layout 3 Cột (3-Column Layout)
* **Cột 1: Ảnh Người Dùng, Camera Guide & Bước 1 (`fit-profile`)**:
  * Hỗ trợ chụp trực tiếp bằng **Camera Silhouette Guide** (đo độ sáng realtime, đếm ngược `3s / 5s`) hoặc tải ảnh JPG/PNG/WebP tối đa 10 MB.
  * Cho phép chọn chế độ khung hình (`auto` / `full_body` / `half_body`) và tùy chọn **`keepBackground`** (giữ nền gốc hoặc tách nền trắng `#FFFFFF`), chuẩn hóa ảnh đầu ra về kích thước `768×1024`.
  * Nút bấm **Bước 1: Chuẩn bị ảnh** (`POST /api/ai/validate-and-matting`).
* **Cột 2: Khung hình Trung tâm & Trình diễn (`fit-stage`)**:
  * Bộ công cụ so sánh **Before / After** (`Trước (Gốc)`, `Sau (Thử đồ)`, và thanh kéo `So sánh` dùng `clip-path` chồng khít 100%).
  * Các nút chức năng: *"Lưu kết quả"* (`PATCH /api/try-ons/:id`), *"Lịch sử phối đồ đã lưu"* (`GET /api/try-ons`, khôi phục qua `?look=<jobId>`), *"Tải ảnh kết quả"*, khung tạm tính & thông báo **Ưu đãi phối set (5%)** (`calculateComboPricing`), nút *"Thêm cả bộ vào giỏ"* và **"Mua ngay cả bộ (Đi tới Tính tiền)"** (điều hướng tới `/checkout` kèm `tryOnJobId`).
* **Cột 3: Tủ đồ & Quản lý Slot / Phối lớp (`fit-wardrobe`)**:
  * Hiển thị 4 ô slot trực quan kèm chọn size theo từng món: `Áo trong (top)`, `Khoác ngoài (outer)`, `Quần / Váy (bottom)`, `Đầm liền (dress)`.
  * Hiển thị trạng thái năng lực model từ `GET /api/ai/status`: với `CatVTON` chọn tối đa **3 món** (`top`, `outer`, `bottom`, `dress`), với `HR-VITON`/`VITON-HD` giới hạn **1 áo thân trên (`top`)**.
  * Danh sách sản phẩm lấy từ Catalog API (17 sản phẩm mẫu trong `data/catalog.mjs` + sản phẩm mới do Admin/Seller đăng bán); tự động xử lý xung đột slot qua `POST /api/stylist/validate-outfit` và nhận set đồ từ `?items=...` (Chatbot / Favorites Drawer).

#### 2. Máy trạng thái giao diện (State Machine Diagram)
```text
[Khởi tạo: Chưa có ảnh]
         │ (Bấm "Tải ảnh" hoặc "Bật Camera + Hẹn giờ 3s/5s")
         ▼
[Chụp/Chọn ảnh] ──► [Chọn khung hình (auto/full_body/half_body) & keepBackground]
                            │
                            ▼ (Bấm "Bước 1: Chuẩn bị ảnh")
                 [POST /api/ai/validate-and-matting]
                            │
            ┌───────────────┴───────────────┐
            ▼ (Đạt chuẩn 768×1024)          ▼ (Lỗi: Thiếu mặt/nhiều người/mờ/tối)
   [Hiển thị ảnh đã chuẩn bị]       [Hiển thị thông báo lỗi tiếng Việt (400/422)]
            │                              └──► (Yêu cầu chụp/chọn lại)
            ▼ (Chọn 1–3 món theo Engine & Bấm "Bước 2: Bắt đầu thử đồ")
   [POST /api/ai/try-on ➔ 200 Cache Hit hoặc 202 Accepted + Polling GET /api/jobs/:id]
            │
            ▼ (status === 'completed')
   [Before/After clip-path] ──► [Lưu lịch sử / Thêm giỏ / Mua ngay cả bộ -> Checkout]
```

---

### 1.3. Thiết kế Cơ bản: Backend Gateway, Database (10 Bảng lõi), Amazon Cognito & UI Chung (`Doãn Duy Lợi`)

Thành viên **Doãn Duy Lợi** thiết kế và phát triển lõi Backend Gateway (`backend/src/server.mjs`, `backend/src/platform/store.mjs`, `backend/src/platform/cognito.mjs`, `backend/src/routes/identity.routes.mjs`) đồng thời xây dựng **UI giao diện chung cho cả nhóm** (`frontend/src/app/App.jsx`, `frontend/src/components/ui/index.jsx`, `frontend/src/styles.css`, Auth & Onboarding `ProfileSetup`).

#### 1. UI Giao diện chung & Trải nghiệm Xác thực / Onboarding (`frontend/`)
* **App Shell, Băng chuyền Ưu đãi & Navigation Rail (`App.jsx`, `styles.css`):** Thanh điều hướng bên có thể thu gọn/mở rộng trên desktop & drawer trên mobile, thanh tìm kiếm toàn cục, **băng chuyền thông báo ưu đãi đầu trang (`promo-marquee`)** chạy liên tục chính sách giảm 5% phối set, badge giỏ hàng/yêu thích, phím tắt tới Hồ sơ vóc dáng & Chatbot Stylist, Toast thông báo và bảng màu/typography thống nhất (`Be Vietnam Pro` + `Playfair Display`).
* **Shared UI Primitives (`components/ui/index.jsx`):** `Dialog`, `FavoritesDrawer` (lưu yêu thích & nút *"Phối thử các món đã lưu"*), `ProductCard`, `FilterBar`, `Empty`, `IconButton`, `Link`.
* **Luồng Auth Cognito & Profile Onboarding (`Account.jsx`):** Giao diện đăng nhập, đăng ký, nhập **mã OTP 6 chữ số** xác thực email (`verify`), gửi lại mã OTP, quên/đặt lại mật khẩu (`forgot`/`reset`), đổi mật khẩu (`ChangePasswordDialog`), chế độ Guest (`forme.guest`), và màn hình **`ProfileSetup`** (`/onboarding/profile`) sau khi tạo tài khoản mới (`Lưu và vào cửa hàng` hoặc `Để sau` gọi `POST /api/profile/skip`).

#### 2. Tích hợp Amazon Cognito Cloud IdP (`backend/src/platform/cognito.mjs`)
* Sử dụng `@aws-sdk/client-cognito-identity-provider` và `aws-jwt-verify` kết nối tới Amazon Cognito User Pool:
  * **Đăng ký & Xác thực Email:** `SignUpCommand` + `ConfirmSignUpCommand` + `ResendConfirmationCodeCommand` với `SecretHash` HMAC-SHA256 tính phía server.
  * **Đăng nhập & Xác minh JWT:** `InitiateAuthCommand` (`USER_PASSWORD_AUTH`) → xác minh `IdToken` bằng `CognitoJwtVerifier` (JWKS), ánh xạ `cognito:groups` (`admin` / `member`).
  * **Quản lý mật khẩu & Đăng xuất toàn cục:** `ForgotPasswordCommand`, `ConfirmForgotPasswordCommand`, `ChangePasswordCommand`, `GlobalSignOutCommand`.
  * **Bảo mật Token:** `access_token` lưu phía server trong bảng `cognito_sessions` (gắn với SHA-256 hash của cookie `forme_sid`), tuyệt đối **không lưu token vào `localStorage`** trên trình duyệt. Khi không cấu hình biến môi trường Cognito (hoặc tài khoản demo admin), hệ thống tự động fallback sang xác thực nội bộ bằng `scrypt` + `timingSafeEqual`.

#### 3. Lược đồ Cơ sở Dữ liệu Dual-Engine PostgreSQL & SQLite — 10 Bảng lõi (`backend/src/platform/store.mjs`)
`createStore(target)` tự động nhận diện `postgresql://` (Supabase Session Pooler / Docker PostgreSQL dùng `pg` `Pool` + `AsyncLocalStorage` transaction) hoặc SQLite (`.runtime/forme.sqlite` / `:memory:` cho test nhanh):
```sql
-- 1. accounts: Tài khoản người dùng (Cognito sub hoặc UUID) & Quản trị
--    (id PK, email UNIQUE, name, password [scrypt salt:hash | 'cognito:sub'], role)
-- 2. sessions: Phiên làm việc (token [SHA-256 của cookie forme_sid] PK, owner, user_id, expires)
-- 3. cognito_sessions: Lưu Access Token Cognito gắn với hash phiên (token PK, access_token, expires)
-- 4. states: Trạng thái phiên JSON theo owner (owner PK, value JSON, updated)
--    value = { profile, profileSetupPending, profileVersion, faceId, cart, addresses, messages, conversationId }
-- 5. media: Kho ảnh nhị phân PNG (id PK, owner, kind, data BYTEA/BLOB, hash, expires) + INDEX media_exp(expires)
-- 6. jobs: Hàng đợi tác vụ & Cache Hash (id PK, owner, type, cache_key, status, payload, created, expires)
-- 7. usage: Định mức sử dụng AI theo ngày (date PK, count)
-- 8. orders: Đơn hàng Checkout (id PK, owner, items, shipping_info, payment_method, subtotal, discount, total,
--            status, payment_status, estimated_delivery, cancelled_at, try_on_job_id, created)
-- 9. inventory: Tồn kho động theo size (product_id, size, quantity CHECK >= 0, updated; PK(product_id, size))
-- 10. products: Danh mục sản phẩm (17 mẫu seed + sản phẩm Admin thêm/sửa kèm cột JSON meta & URL ảnh Supabase/local)
```
*(Ghi chú: Toàn bộ schema 10 bảng được định nghĩa đồng bộ trong `PG_SCHEMA` và `SQLITE_SCHEMA` tại `backend/src/platform/store.mjs` kèm bộ nhớ đệm 30 giây `cachedLoader` cho catalog/inventory/images/soldCount và tự động `invalidate()` khi đặt/hủy đơn, thêm/sửa sản phẩm hoặc cập nhật kho. Bảng **`cognito_sessions`** lưu `access_token` Cognito phía server gắn với SHA-256 của cookie `forme_sid` để thực hiện `ChangePasswordCommand` và `GlobalSignOutCommand` khi user dùng Cognito mà không lộ token ra trình duyệt.)*

#### 4. Cơ chế Bảo mật Dữ liệu & Tự động Xóa ảnh sau 24h (Privacy Engine)
* Mọi ảnh và lượt thử đồ của phiên khách được gán thời hạn `expires = now() + 86400000` (24 giờ). Khi người dùng đăng nhập và bấm **Lưu kết quả** (hoặc khi `mergeSession()` chuyển dữ liệu khách sang tài khoản), thời hạn được gia hạn lên **30 ngày**.
* Định kỳ mỗi 60 giây, `store.sweep()` chạy trong transaction để thu hồi toàn bộ dữ liệu hết hạn:
  ```javascript
  const sweep = () => txn(async () => {
    const ts = now();
    await run('DELETE FROM sessions WHERE expires<=?', ts);
    await run('DELETE FROM cognito_sessions WHERE expires<=?', ts);
    await run("DELETE FROM states WHERE owner LIKE 'g:%' AND owner NOT IN (SELECT owner FROM sessions)");
    await run('DELETE FROM media WHERE expires<=?', ts);
    await run('DELETE FROM jobs WHERE expires<=?', ts);
  });
  ```

#### 5. Gateway Proxy & Content-Addressed SHA-256 Cache
* Khi nhận `POST /api/ai/try-on`, Gateway kiểm tra trạng thái model từ `GET /health` (`modelStatus()`), xác thực sản phẩm từ DB (`loadCatalog`), chuẩn hóa `slot` phía server (không tin trường `slot` từ client), tính khóa băm:
  `cacheKey = SHA256([engine + '-v1', modelVersion, preprocessingVersion, AI_SERVICE_URL, SHA256(person), garmentDigests, framing])`.
* `jobs.queueAiTryOn(...)` trả ngay:
  * **`200 OK` (`cached: true`)** nếu `cacheKey` đã hoàn tất trong 24h và `forceRefresh !== true`.
  * **`202 Accepted`** kèm `jobId` (`queued` → `processing/inference` → `completed/ready`) để Client polling qua `GET /api/jobs/:id` trong khi hàng đợi tuần tự `aiTail` gọi sang `AI_SERVICE_URL`.

---

### 1.4. Thiết kế Cơ bản: AI Stylist, Layering & Dataset (`Hoàng Lâm Tùng`)

Thành viên **Hoàng Lâm Tùng** thiết kế và lập trình module Stylist tại `backend/src/modules/stylist/rules.mjs`, `llm.mjs` và `backend/src/routes/stylist.routes.mjs`, kết hợp hàm dùng chung `calculateComboPricing` trong `shared/contracts/index.mjs`.

#### 1. Chuẩn hóa Bộ Dataset Sản phẩm (`data/catalog.mjs` & `registerProduct`)
* Bộ ảnh gốc gồm 24 sản phẩm trong `frontend/public/images/`, trong đó `data/catalog.mjs` lọc tự động các sản phẩm có đủ cả ảnh trưng bày (`.webp`) và ảnh trang phục tách nền (`.png`), hiện gồm **17 sản phẩm mẫu hoạt động**:
  * **8 Áo (`tops`)**: gồm áo thun (`tee`), áo sơ mi (`shirt`), áo sát nách/trễ vai (`tank`), áo vạt chéo (`wrap`).
  * **4 Quần dài (`bottoms`)**: quần tây ống loe, quần kaki ống đứng, quần ống rộng, quần ống loe họa tiết (`pants`).
  * **5 Đầm liền (`dresses`)**: đầm ren móc, đầm tulle midi, đầm ôm, đầm maxi (`dress`).
* Hỗ trợ đầy đủ thuộc tính: `gender` (`female` / `male` / `unisex`), bảng size `XS → 3XL`, tồn kho động đồng bộ với bảng `inventory`, dịp mặc (`office`, `casual`, `formal`), tông da (`light`, `medium`, `deep`) và phong cách (`minimal`, `classic`, `relaxed`). Ngoài ra khi khởi động server, `listCustomProducts()` nạp và đăng ký các sản phẩm Admin thêm/sửa từ bảng `products` (cột `meta`, `image_url`, `garment_image_url`) vào catalog qua `registerProduct()`.

#### 2. Thuật toán Tiền xử lý Set đồ, Layering & Combo 5% (`validateAndOrderOutfit`)
* Khi nhận danh sách `productIds`, giải quyết xung đột giữa 4 slot (`top`, `bottom`, `outer`, `dress`):
  * Chọn Đầm (`dress`) sẽ gỡ `top` và `bottom` hiện tại và sinh thông báo vào `notifications`; ngược lại chọn `top`/`bottom` sẽ gỡ `dress`.
  * Chọn cùng slot tự động thay thế món cũ.
  * Sắp xếp theo thứ tự mặc `SLOT_ORDER = { bottom: 1, top: 2, dress: 3, outer: 4 }` và `layer_level` (`1` cho đồ trong, `2` cho `outer` khi `cut === 'blazer'`).
  * Trả về kèm **`pricing: calculateComboPricing(orderedItems)`** — tự động giảm **5% (`COMBO_DISCOUNT_RATE = 0.05`)** khi set đồ có từ **2 danh mục khác nhau trở lên**.

#### 3. Thiết kế AI Stylist Chatbot (`rules.mjs` + `llm.mjs`)
* `rules.mjs` (`parseIntent` + `ranked`): phân tích ngữ cảnh tiếng Việt có/không dấu, nhận diện chính xác giới tính (tránh nhầm `"bộ đồ"` với `"bố"`), ngân sách (`dưới 500k`, `1,2 triệu`), kiểu dáng (`cut`), màu sắc, dịp mặc, tông da và vóc dáng (`bodyShape`), gợi ý size (`fitSize`) dựa trên tồn kho thực.
* `llm.mjs`: khi có `GEMINI_API_KEY` (mặc định `gemini-3.5-flash-lite` / `gemini-flash-latest` với `responseMimeType: 'application/json'`) hoặc `OPENAI_API_KEY`, LLM chọn `productIds` hợp lệ từ danh mục còn hàng và viết lời tư vấn tự nhiên 2–4 câu; chống prompt injection và chống hallucination `productId` ngoài catalog, tự động fallback mượt về `rules.mjs` khi mất mạng/vượt quota.

#### 4. Chính sách Ưu đãi Phối Set 5% & Hiển thị Xuyên suốt (`shared/contracts/index.mjs`)
* **Quy tắc áp dụng duy nhất (`COMBO_DISCOUNT_RATE = 0.05`):**
  * Tự động giảm **5% trên tổng tiền hàng (`subtotal`)** khi giỏ hàng hoặc bộ phối có từ **2 danh mục sản phẩm khác nhau trở lên** trong 3 nhóm `tops`, `bottoms`, `dresses` (ví dụ: `Áo + Quần/Váy`, `Áo + Đầm`, `Quần/Váy + Đầm`).
  * *Lưu ý nghiệp vụ:* Sản phẩm áo khoác (`cut === 'blazer'`) vẫn thuộc `category === 'tops'`, nên 2 món cùng danh mục (ví dụ Áo thun + Blazer) có `categories.size === 1` → **không** kích hoạt ưu đãi 5%.
  * **Công thức & Bảo mật:** `discount = Math.round(subtotal * 0.05)`, `total = Math.max(0, subtotal - discount)` do `calculateComboPricing()` tính toán; `POST /api/orders` luôn tính lại hoàn toàn phía server để chống sửa giá/discount từ client.
* **Hiển thị minh bạch trên Web UI:**
  * **Đầu trang Web (`App.jsx` — Lợi):** Băng chuyền chữ chạy liên tục (`promo-marquee`) thông báo ưu đãi phối set 5% tự động áp dụng, không cần nhập mã.
  * **Cửa hàng & Chatbot (`Shop.jsx`, `rules.mjs`, `llm.mjs` — Tường & Tùng):** Hiển thị thông báo ưu đãi ở tab lọc `Set AI` và trong lời tư vấn phối set của Stylist.
  * **Phòng thử đồ (`Fitting.jsx` — Thành):** Hiển thị trực tiếp tạm tính bộ đồ, số tiền được giảm 5% (nếu đủ >= 2 danh mục) hoặc gợi ý chọn thêm danh mục khác.
  * **Giỏ hàng & Tính tiền (`Account.jsx`, `Checkout.jsx` — Tường):** Hiển thị dòng `Ưu đãi phối set (5%)` khi đạt điều kiện hoặc khung gợi ý chọn thêm danh mục khác khi `discount === 0`.
* **Giới hạn phạm vi hiện tại:** Hệ thống chưa triển khai mã giảm giá (voucher/coupon), khuyến mãi theo bậc tiền hàng hay ưu đãi riêng theo hạng thành viên.

---

### 1.5. Thiết kế Cơ bản: AI Vision Pipeline 2 Bước & Vòng đời 3 Thế hệ VTON (`An Đức Minh Trí`)

Thành viên **An Đức Minh Trí** thiết kế và phát triển AI Microservice tại `ai-service/app.py` (cùng 3 gói engine `catvton/`, `hrviton/`, `viton/`), Gateway Proxy `backend/src/routes/ai-vision.routes.mjs`, `backend/src/modules/tryon/client.mjs` & `engines.mjs`, đồng thời huấn luyện HR-VITON trên Kaggle ([HR-VITON train 2](https://www.kaggle.com/code/ancminhtr/hr-viton-train-2/notebook)) và máy cục bộ.

#### 1. Quản lý Vòng đời 3 Thế hệ Model VTON (`backend/src/modules/tryon/engines.mjs`)

| Thế hệ | Engine (`VTON_ENGINE`) | Trạng thái | Năng lực & Phạm vi | Tiền xử lý & Đặc điểm kỹ thuật |
| :---: | :--- | :--- | :--- | :--- |
| **3** | `catvton` | **Current (Mặc định)** | **1–3 món/lượt**: `top`, `outer`, `bottom`, `dress` | Diffusion (`fp16`), `CATVTON_OFFLOAD=auto`, `CATVTON_ATTENTION_CHUNK=auto` (chạy trên cả **NVIDIA CUDA** & **AMD ROCm**); `SegFormer-B2-Clothes` bảo vệ đầu/tóc/tay/giày |
| **2** | `hr-viton` | **Legacy (Rollback)** | **1 áo thân trên** (`top`) | Nhóm tự train (VITON-HD dataset trên Kaggle + local EMA step 30k); chạy được trên CPU khi thiếu GPU; `DWPose/OpenPose BODY_25 + LIP20` |
| **1** | `viton-hd` | **Deprecated** | **1 áo thân trên** (`top`) | Checkpoint pretrained gốc giữ lại để đối sánh; `OpenPose/DWPose + LIP20` |

#### 2. BƯỚC 1: Kiểm tra Khuôn mặt / Khung hình & Chuẩn bị ảnh (`/api/ai/validate-and-matting`)
* Kiểm tra ảnh đầu vào tại Gateway (`>= 200×200 px`, `W <= 1.85 × H`, <= 10 MB / 25 triệu pixel) rồi gửi sang FastAPI:
  * **CatVTON (`SegFormerClothesParser`):** Kiểm tra tỷ lệ người (`>= 4%`), nhận diện rõ khuôn mặt/tóc, phân loại `full_body` vs `half_body`, bảo vệ vùng đầu/mặt/tay (`_split_arm_and_hand`) và tách nền trắng `#FFFFFF` khi `keep_background=false`, chuẩn hóa `768×1024`.
  * **HR-VITON / VITON-HD (`PersonPreprocessor`):** Dùng **DWPose ONNX** hoặc **OpenPose BODY_25** + **LIP 20-class ONNX parser**, kiểm tra đúng 1 người, rõ mặt, cổ, hai vai và hai hông, phân loại `full_body` / `half_body`.

#### 3. BƯỚC 2: Suy luận Virtual Try-On Đa món & Chống trộn Model (`/api/ai/try-on`)
* Sắp xếp thứ tự ghép trên CatVTON (`bottom → dress → top → outer`) và truyền mask bảo vệ tương ứng từng loại trang phục (xử lý váy ngắn/dài bằng `estimate_dress_length`).
* Gateway kiểm tra nghiêm ngặt `engine` & `modelVersion` giữa `/health` lúc nhận job và phản hồi `/api/ai/try-on`: nếu lệch phiên bản, đánh dấu job `failed` với mã **`VTON_VERSION_MISMATCH`**; kiểm tra ảnh đầu ra đúng PNG `768×1024`.

---

### 1.6. Chuẩn hóa Hợp đồng API Dùng chung (OpenAPI 3.0.3 JSON Specifications)

Toàn bộ API được đặc tả theo chuẩn **OpenAPI 3.0.3 JSON** trong `docs/api/` (tham chiếu `$ref` tới `common-schemas.json`) và tự động hợp nhất tại `GET /api/openapi.json` (cùng giao diện tương tác Swagger UI tại `GET /api/docs` có `withCredentials: true`):

```text
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│        DANH MỤC API DÙNG CHUNG & PHÂN CHIA 5 FILE JSON SPEC (42 PATHS / 48 OPS)          │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│ 0. SCHEMA DÙNG CHUNG (docs/api/common-schemas.json - Cả nhóm thống nhất)                 │
│    ErrorResponse { code, message, requestId }, HealthResponse, PaginationMeta            │
│    GET /api/openapi.json (42 paths / 48 operations) · GET /api/docs (Swagger UI)         │
│                                                                                          │
│ 1. IDENTITY, COGNITO AUTH, PROFILE & ADMIN (01-identity-profile.json - Doãn Duy Lợi)     │
│    [16 ops OpenAPI + 2 route địa chỉ]                                                    │
│    GET /api/health, GET /api/openapi.json, GET /api/session                              │
│    POST /api/auth/{register,login,logout,confirm-email,resend-code,                      │
│                    forgot-password,reset-password,change-password}                       │
│    GET/PUT /api/profile, POST /api/profile/skip, GET/PUT /api/addresses                  │
│    GET /api/admin/overview, PATCH /api/admin/inventory                                   │
│                                                                                          │
│ 2. CATALOG, CART, CHECKOUT & ORDERS v1→v2 (02-catalog-cart.json - Nguyễn Xuân Tường)    │
│    [18 ops OpenAPI + routes quản lý vận đơn]                                             │
│    POST /api/admin/products, GET /api/products/:id/image                                 │
│    GET /api/products, GET /api/products/:id, GET /api/recommendations, POST /api/search  │
│    GET/POST/PATCH/DELETE /api/cart(/items)                                               │
│    GET/POST /api/orders, GET /api/orders/:id, POST /api/orders/:id/payment,              │
│    PATCH /api/orders/:id/cancel, GET /api/v1/orders, GET /api/v2/orders(/:id),           │
│    GET /api/admin/orders, PATCH/POST /api/orders/:id/{status,deliver,confirm-payment}    │
│                                                                                          │
│ 3. AI STYLIST & LAYERING (03-stylist-chat.json - Hoàng Lâm Tùng) [3 ops]                 │
│    GET /api/conversations/:id, POST /api/chat, POST /api/stylist/validate-outfit         │
│                                                                                          │
│ 4. MEDIA & ASYNC TRY-ON JOBS (04-media-tryon-jobs.json - Nguyễn Phúc Thành) [8 ops]      │
│    POST /api/media, GET/DELETE /api/media/:id, POST /api/avatars,                        │
│    GET/POST /api/try-ons, PATCH /api/try-ons/:id, GET /api/jobs/:id                      │
│                                                                                          │
│ 5. AI VISION MICROSERVICE & PROXY (05-ai-vision.json - An Đức Minh Trí) [3 ops + AI]   │
│    Gateway: GET /api/ai/status, POST /api/ai/validate-and-matting, POST /api/ai/try-on   │
│    FastAPI (:5001): GET /health, GET /api/health, POST /api/ai/{validate-and-matting,try-on}│
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

---

# PHẦN 2. KẾ HOẠCH PHÂN CÔNG TOÀN DIỆN (API JSON + WEB + AI + QA) CHO 5 THÀNH VIÊN

Dự án chia đều cho **5 thành viên (20% khối lượng / người)**, kết hợp đủ 3 lớp: **Chuẩn SOA & OpenAPI JSON**, **Triển khai Web / Gateway / AI thực tế**, và **Đảm bảo chất lượng Tuần 15 (Security / Testing / Load Test / Lifecycle / Model Benchmark)**.

### 2.1. Cấu trúc sở hữu đặc tả JSON (`docs/api/`), Router SOA và Phân hệ

| Thành viên | File đặc tả JSON & Router SOA | Phân hệ Web / Hệ thống / AI & QA Tuần 15 | Tỷ trọng |
| :--- | :--- | :--- | :---: |
| **Doãn Duy Lợi** | `docs/api/common-schemas.json`<br>`docs/api/01-identity-profile.json`<br>`backend/src/routes/identity.routes.mjs` | **UI Giao diện chung, API Gateway, Dual DB (10 bảng PG/SQLite), Amazon Cognito & Lead Security Review:** Navigation rail, `ProfileSetup`, Auth OTP/JWT (`cognito.mjs`), `store.mjs` (PG/SQLite), TTL 24h `sweep()`, `tests/security.test.mjs`, `Security_Review.md` & Ops trong `Lifecycle_Plan.md` | **20%** |
| **Nguyễn Xuân Tường** *(Nhóm trưởng)* | `docs/api/02-catalog-cart.json`<br>`backend/src/routes/catalog-cart.routes.mjs` | **Shop, Checkout, Seller/Admin Product UI, Orders `v1 → v2` & Final Release:** Catalog/Search/Cart/Orders, tồn kho động & hủy đơn hoàn kho, `ProductDialog.jsx`, `Deprecation`/`Sunset`/`Link` (`v1→v2`), `Lifecycle_Plan.md`, `API_Quickstart_DX.md`, Postman, tag `v1.0.0`, Báo cáo & Slide | **20%** |
| **Hoàng Lâm Tùng** | `docs/api/03-stylist-chat.json`<br>`backend/src/routes/stylist.routes.mjs` | **AI Stylist, Layering, Dataset & Lead Automated Test Report:** `validateAndOrderOutfit` + combo 5%, `rules.mjs` ↔ `llm.mjs` (Gemini JSON/OpenAI fallback), Dataset 17 SP chuẩn hóa, tổng hợp `Test_Report.md` & phân tích coverage Node.js (`53/53 PASS`, Line `83.16%`, Branch `81.37%`) | **20%** |
| **Nguyễn Phúc Thành** | `docs/api/04-media-tryon-jobs.json`<br>`backend/src/routes/media-jobs.routes.mjs` | **Fitting Room UI, Media/Jobs & Lead Backend Load Testing:** `Fitting.jsx` (Layout 3 cột, Camera Guide, Countdown 3s/5s, `keepBackground`, Before/After `clip-path`, lịch sử `?look=`, mua cả bộ), `tests/media-jobs.test.mjs`, `scripts/load-test.mjs`, `Performance_Evidence.md` & Kịch bản Demo | **20%** |
| **An Đức Minh Trí** | `docs/api/05-ai-vision.json`<br>`backend/src/routes/ai-vision.routes.mjs` | **AI Vision Microservice (FastAPI), 3 thế hệ VTON & Resilience:** `CatVTON` (`SegFormer-B2-Clothes`, CUDA/ROCm), `HR-VITON` (Kaggle/local `SSIM 0.8629`), `VITON-HD`, SHA-256 Cache, `ai-service/test_*.py` (42 tests) + `scripts/hrviton` (18 tests) + `tests/ai-gateway-resilience.test.mjs` (7 tests) & AI Model Lifecycle | **20%** |

---

### 2.2. Chi tiết đầu việc từng thành viên (API + Web/AI + QA)

#### 1. Doãn Duy Lợi — API Gateway, PostgreSQL/SQLite (10 Bảng), Amazon Cognito, UI Giao diện chung & Lead Security
* **L1 (API JSON, Gateway & DB):** Hoàn thiện `common-schemas.json`, `01-identity-profile.json`, `identity.routes.mjs` (16 ops OpenAPI + `/api/docs` + `/api/addresses`), `server.mjs` và `store.mjs` (Dual Adapter PostgreSQL Supabase/Docker & SQLite, 10 bảng đồng bộ, `cachedLoader` 30s).
* **L2 (Amazon Cognito & Bảo mật):** Tích hợp `cognito.mjs` (OTP email 6 số, JWT `aws-jwt-verify`, quên/đặt lại/đổi mật khẩu, `GlobalSignOut`, `cognito_sessions`), Cookie `HttpOnly; SameSite=Lax`, CSRF `Origin` (`403`), Rate-limit (`429`), Merge Guest Session (`mergeSession`), RBAC Admin (`403`) & cập nhật kho `PATCH /api/admin/inventory`.
* **L3 (UI Giao diện chung & Privacy TTL 24h):** Xây dựng App Shell/Navigation Rail (`App.jsx`, `styles.css`), **băng chuyền thông báo ưu đãi đầu trang (`promo-marquee`)**, Shared UI (`components/ui/index.jsx`), giao diện Auth OTP & Onboarding `ProfileSetup` (`/onboarding/profile`); duy trì `store.sweep()` dọn dữ liệu hết hạn mỗi 60s.
* **L4 (Security Review & Kiểm thử):** Viết `tests/security.test.mjs` (**9/9 PASS**, chứng minh Anti-IDOR `404`, Auth, RBAC, CSRF, SQLi, TTL 24h, Rate-limit), lập `docs/tuan-15/Security_Review.md` (Ma trận rủi ro R1–R6) và mục Release/Monitoring/Incident trong `Lifecycle_Plan.md`.

#### 2. Nguyễn Xuân Tường *(Nhóm trưởng)* — Catalog, Checkout, Seller/Admin UI, Orders `v1 → v2` & Final Release
* **Tu1 (Catalog, Cart & Admin Product CRUD):** Hoàn thiện `02-catalog-cart.json`, `catalog-cart.routes.mjs` (lọc/phân trang, `/api/recommendations`, `/api/search`, `/api/cart/items` thêm lẻ/cả bộ), phối hợp với nhánh quản trị sản phẩm (`AddProductDialog`, nút **Sửa**, `POST /api/admin/products`, `PATCH /api/admin/products/:id`).
* **Tu2 (Checkout & Quản lý Đơn hàng):** Xây dựng `Checkout.jsx` và `POST/GET /api/orders` (4 phương thức thanh toán `cod`, `bank_transfer`, `momo`, `card` + VietQR), trừ tồn kho nguyên tử trong DB, hiển thị rõ **ưu đãi phối set 5%** (hoặc gợi ý chọn thêm danh mục khác khi chưa đạt), gắn `tryOnJobId`, hủy đơn hoàn kho (`PATCH /api/orders/:id/cancel`), xác nhận thanh toán & giao hàng (`Account.jsx`, `GET /api/admin/orders`).
* **Tu3 (Orders API Lifecycle `v1 → v2` & DX):** Triển khai song song `GET /api/v1/orders` (gắn header RFC 8594/9745 `X-API-Version: 1.0`, `Deprecation: true`, `Sunset`, `Link`) và `GET /api/v2/orders(/:id)` (envelope `{ data, meta, links }`, `pricing.currency: "VND"`, `status: { code, label }`); biên soạn `Lifecycle_Plan.md`, `API_Quickstart_DX.md`, `FORME_Studio_API.postman_collection.json`.
* **Tu4 (Kiểm thử & Tổng hợp):** Viết `tests/checkout.test.mjs` & `scripts/checkout-smoke.mjs`, chạy `openapi:export`, gắn Git Release `v1.0.0`, tổng hợp `Bao_cao_cuoi_ky.md`, `Bao_cao_tien_do_Tuan14/15`, `README.md` và Slide bảo vệ.

#### 3. Hoàng Lâm Tùng — AI Stylist, Layering, Dataset & Lead Automated Test Report
* **T1 (API JSON & Router):** Hoàn thiện `03-stylist-chat.json` và `stylist.routes.mjs` (`GET /api/conversations/:id`, `POST /api/chat`, `POST /api/stylist/validate-outfit`).
* **T2 (Concurrency & Fallback LLM):** Kiểm soát `chatBusy` (`409`), `SESSION_CHANGED` (`409`), rate-limit (`20 req/phút`), tích hợp Gemini JSON mode / OpenAI fallback mượt về `rules.mjs`, chống prompt injection và hallucination `productId`.
* **T3 (Thuật toán Layering, Combo 5% & Dataset):** Hoàn thiện `validateAndOrderOutfit` (giải quyết xung đột `top/bottom/outer/dress`, sắp xếp `bottom → top → dress → outer`) tích hợp `calculateComboPricing` (giảm 5% khi >= 2 danh mục) và chuẩn hóa 17 sản phẩm mẫu `data/catalog.mjs` (`gender`, `stock[XS..3XL]`, `.webp` & `.png`).
* **T4 (Lead Test Report & Coverage Analysis):** Mở rộng test Stylist (20 kịch bản tiếng Việt, prompt injection), chạy đo độ phủ Node.js (`--experimental-test-coverage`: toàn bộ 8 file **53/53 PASS**, Line **83.16%**, Branch **81.37%**, Funcs **81.67%**) và tổng hợp `docs/tuan-15/Test_Report.md` (bao gồm phân tích uncovered areas).

#### 4. Nguyễn Phúc Thành — Media, Async Try-On Jobs, Fitting Room UI & Lead Load Testing
* **Th1 (API JSON & Router):** Hoàn thiện `04-media-tryon-jobs.json`, `media-jobs.routes.mjs` và `backend/src/modules/tryon/jobs.mjs` (`POST/GET/DELETE /api/media`, Async `202 Accepted` + `GET /api/jobs/:id`, `GET/PATCH /api/try-ons`, gia hạn TTL 30 ngày cho member, hàng đợi `queueAiTryOn` kèm `AI_MAX_QUEUE` & `AI_DAILY_LIMIT`).
* **Th2 (Fitting Room 3 Cột & Camera Guide):** Hoàn thiện `Fitting.jsx` (Camera Silhouette Guide, đo ánh sáng realtime, đếm ngược `3s/5s`, chọn `framing` & `keepBackground`).
* **Th3 (Before/After, Lịch sử & Checkout Flow):** Thanh trượt Before/After `clip-path` chồng khít 100%, khôi phục lịch sử `?look=<jobId>`, nạp set `?items=...`, hiển thị tạm tính & trạng thái **ưu đãi phối set 5%**, nút *"Thêm cả bộ vào giỏ"* và *"Mua ngay cả bộ (Đi tới Tính tiền)"* truyền `tryOnJobId` sang `/checkout`.
* **Th4 (Lead Load Testing & Demo Script):** Viết `tests/media-jobs.test.mjs` (IDOR `404`, `413`, `429`), thiết kế `scripts/load-test.mjs` (chạy 9 lượt × 30s, **183.402 requests**, 0% lỗi; đối chứng Polling Backoff giảm **82,19%** lượt GET), lập `Performance_Evidence.md` và `Kich_ban_Demo_Final_Defense.md` + `scripts/e2e-demo-smoke.mjs`.

#### 5. An Đức Minh Trí — AI Vision Microservice, 3 Thế hệ VTON, Cache & Resilience
* **Tr1 (API JSON, Proxy & SHA-256 Cache):** Hoàn thiện `05-ai-vision.json`, `ai-vision.routes.mjs`, `client.mjs` và `engines.mjs` (Gateway proxy timeout cấu hình tới 600s, kiểm tra MIME/kích thước ảnh bằng `sharp`, cache SHA-256 theo `engine + modelVersion + preprocessingVersion + URL + digests + framing`, kiểm soát `VTON_VERSION_MISMATCH`).
* **Tr2 (Bước 1 — Phân tích Khung hình & Tách nền):** `POST /api/ai/validate-and-matting` hỗ trợ `full_body` / `half_body` (`768×1024`), `keepBackground` (`true` mặc định hoặc tách nền `#FFFFFF`), chạy `SegFormer-B2-Clothes` (CatVTON) hoặc `DWPose/OpenPose BODY_25 + LIP20` (HR-VITON / VITON-HD).
* **Tr3 (Bước 2 — Triển khai 3 Thế hệ VTON & Huấn luyện HR-VITON):** Triển khai `CatVTON` (mặc định, 1–3 món, `fp16` offload/chunk cho CUDA & AMD ROCm), huấn luyện và đánh giá **HR-VITON** trên Kaggle/local (**SSIM 0.8629**, **FID 13.75/16.18**, **CLIP 26.18/27.79** trên 2.032 cặp test VITON-HD) làm engine rollback thế hệ 2, giữ `VITON-HD` thế hệ 1 để đối chiếu.
* **Tr4 (AI Testing, Resilience & Model Lifecycle):** Hoàn thiện **42 tests** Python (`ai-service/test_app.py`, `test_catvton.py`, `test_hrviton.py`, branch coverage `app.py` 79%, `images.py` 97%), **18 tests** `scripts/hrviton/test_*.py`, **7 tests** `tests/ai-gateway-resilience.test.mjs` và viết mục **AI Model Lifecycle** trong `Lifecycle_Plan.md`.

---

### 2.3. Quy chuẩn chung (API Governance) và Đầu việc nhóm

1. **Contract-First với OpenAPI 3.0.3 JSON:** 5 phân hệ độc lập (`01`→`05`) dùng `$ref` tới `common-schemas.json`, hợp nhất tự động qua `npm.cmd run openapi:export` (`42 paths / 48 operations` tại `docs/api/openapi.json`).
2. **Định dạng lỗi thống nhất (`ErrorResponse`):**
   ```json
   {
     "code": "INVALID_PROFILE",
     "message": "Chiều cao phải nằm trong khoảng 145–190.",
     "requestId": "uuid"
   }
   ```
3. **Quy ước mã HTTP & API Versioning Headers:** `200`, `201` (kèm `Location`), `202` (Async Job), `400`, `401`, `403`, `404`, `409`, `413`, `415`, `422`, `429`, `500`, `502`, `503`. Các endpoint `v1` Orders gắn header chuẩn RFC 8594/9745: `X-API-Version: 1.0`, `Deprecation: true`, `Sunset`, `Link: <...>; rel="successor-version"`.
4. **Đầu việc chung của cả 5 thành viên:**
   * **G01:** Thống nhất `common-schemas.json` và `docs/api/openapi.json` trên Swagger UI (`/api/docs`) & Postman Collection.
   * **G02:** Thông luồng E2E: Shop / Seller Product → Chatbot (*"Phối cả set này"*) → Fitting Room (Camera/Upload → Bước 1 → Bước 2 CatVTON/HR-VITON) → Checkout (`POST /api/orders` trừ tồn kho, áp dụng combo 5%, gắn `tryOnJobId`) → Quản lý/Hủy đơn hoàn kho.
   * **G03:** Đảm bảo `npm.cmd test`, `node --test tests/security.test.mjs`, `npm.cmd run build` và Python `unittest` chạy xanh toàn bộ trước khi gắn tag `v1.0.0`.

---

### 2.4. Tổng hợp phân bổ khối lượng (Cân bằng 20% / thành viên)

| Thành viên | File đặc tả JSON & Router | Nhiệm vụ Web / Hệ thống / AI / QA | Tỷ trọng |
| :--- | :--- | :--- | :---: |
| **Doãn Duy Lợi** | `common-schemas.json` + `01-identity-profile.json` + `identity.routes.mjs` | Gateway, PG/SQLite (10 bảng lõi), Amazon Cognito OTP/JWT, UI giao diện chung, TTL 24h, Security Review (`9/9`) & Ops | **20%** |
| **Nguyễn Xuân Tường** | `02-catalog-cart.json` + `catalog-cart.routes.mjs` | Shop UI, Search/Cart, Checkout Orders, Seller/Admin Product UI, Orders `v1→v2`, Lifecycle/DX, Release `v1.0.0` & Báo cáo | **20%** |
| **Hoàng Lâm Tùng** | `03-stylist-chat.json` + `stylist.routes.mjs` | AI Stylist (LLM/Rules), Layering + Combo 5%, Dataset 17 SP, Lead Test Report & Coverage (`53/53 PASS`, `83.16%`) | **20%** |
| **Nguyễn Phúc Thành** | `04-media-tryon-jobs.json` + `media-jobs.routes.mjs` | Fitting Room 3 cột, Camera Guide, Before/After, Async `202`/Polling, Load Test (`183.402` req) & Demo Script | **20%** |
| **An Đức Minh Trí** | `05-ai-vision.json` + `ai-vision.routes.mjs` | AI Microservice (`CatVTON` + `HR-VITON` + `VITON-HD`, CUDA/ROCm), Cache SHA-256, 42 Python + 7 Resilience tests & Model Lifecycle | **20%** |
| **TỔNG** | **6 file JSON OpenAPI + 5 Router Modules + FastAPI** | **Full-stack SOA + Web + AI Vision Pipeline + QA Suite** | **100%** |

---

# PHẦN 3. TIẾN ĐỘ, KIỂM THỬ VÀ NGHIỆM THU HỌC THUẬT (TUẦN 12 – TUẦN 15)

### 3.1. Kế hoạch phân chia nhiệm vụ theo từng tuần (Tuần 12–15: `v0.1.0 → v1.0.0`)

Dự án phát triển qua **4 mốc tuần liên tiếp** (Tuần 12 → Tuần 15, hoàn tất `14/12/2026` với `152 commits` và `41 Pull Requests` trên `main`):
* **Tuần 1 (`v0.1.0`, Tuần 12: `30/11 – 06/12/2026`, N1–N7):** Khởi tạo nền tảng SOA 5 router, chốt OpenAPI JSON ban đầu, triển khai các dịch vụ cốt lõi, Bước 1 AI Vision, Camera Guide và huấn luyện HR-VITON trên Kaggle.
* **Tuần 2 (`v0.5.0`, Tuần 13: `07/12 – 13/12/2026`, N8–N14):** Tích hợp xuyên suốt End-to-End (Bước 2 AI, Gateway Cache & TTL 24h, Amazon Cognito + UI chung, Chatbot → Fitting Room → Cart → Checkout), chạy kiểm thử & báo cáo giai đoạn đầu.
* **Tuần 14 (`v0.9.0`, Technical Evaluation):** Chuyển DB chính sang **PostgreSQL (Supabase/Docker)** kèm bảng `orders` & tồn kho động `inventory`, tích hợp **CatVTON** (`SegFormer-B2-Clothes`, tối đa 3 món/lượt) bên cạnh HR-VITON, hợp nhất OpenAPI 3.0.3 & Swagger UI.
* **Tuần 15 (`v1.0.0`, Final Defense — Chất lượng API & Đóng gói Sản phẩm):** Hoàn thiện **Cognito OTP/JWT** + `ProfileSetup` + Sổ địa chỉ, **Orders `v1 → v2`** (`Deprecation`/`Sunset`/`Link`) + hủy đơn hoàn kho, **Seller/Admin Product UI**, **Security Review** (`9/9` PASS), **Load Testing** (`183.402` req), **Automated Test & Coverage** (`53/53` Node `83.16%` + `42` Python + `7` Resilience), `Lifecycle_Plan.md`, `API_Quickstart_DX.md` và Slide bảo vệ.

#### A. Phân công chi tiết Tuần 1 (Thứ Hai 30/11/2026 – Chủ Nhật 06/12/2026)

| Thành viên | Mã việc | Nhiệm vụ cụ thể theo tiến độ trong Tuần 1 | Đầu ra bắt buộc (Deliverables) | Bàn giao / Phụ thuộc |
| :--- | :---: | :--- | :--- | :--- |
| **Doãn Duy Lợi**<br>*(Backend Gateway, Identity & UI chung)* | **L1, L2** | • **N1–N2 (30/11–01/12):** Khởi tạo DB Schema (`store.mjs` — PostgreSQL & SQLite), khung UI chung (`App.jsx`, `components/ui/`), chốt `common-schemas.json` & `01-identity-profile.json`, dựng `GET /api/openapi.json`.<br>• **N3–N5 (02/12–04/12):** Hoàn thiện `identity.routes.mjs` (Auth/Register/Login/Logout, Cookie `HttpOnly`, CSRF `Origin`, Rate-limit, Merge Guest Session, Profile, RBAC Admin) và Proxy khung gọi AI Microservice.<br>• **N6–N7 (05/12–06/12):** Bổ sung bảng `orders` + transaction tạo đơn hàng/xóa giỏ an toàn trong `store.mjs`; hỗ trợ cả nhóm đấu nối API thật, rà soát hợp đồng JSON trên Swagger/Postman. | • `common-schemas.json`, `01-identity-profile.json`<br>• `identity.routes.mjs` + `store.mjs` (có bảng `orders`)<br>• `GET /api/openapi.json` hợp nhất hợp lệ | Bàn giao Gateway, UI chung & Auth cho **cả nhóm** (N2); bảng `orders` cho **Tường** (N6) |
| **Nguyễn Xuân Tường**<br>*(Catalog, Cart, Checkout & Shop UI)* | **Tu1, Tu2** | • **N1–N2 (30/11–01/12):** Chuẩn hóa layout Shop/Account (`Shop.jsx`, `Account.jsx`); viết đặc tả `docs/api/02-catalog-cart.json`.<br>• **N3–N5 (02/12–04/12):** Hoàn thiện `catalog-cart.routes.mjs` (`/api/products`, `/api/products/:id`, `/api/recommendations`, `/api/search`, `/api/cart`, kiểm tra tồn kho `stock[size]`).<br>• **N6–N7 (05/12–06/12):** Đấu nối UI Shop thật + nút *"Thử ngay"*; xây dựng **Giao diện Tính tiền (`Checkout.jsx`)** + API `POST/GET /api/orders` & lịch sử đơn trong `Account.jsx`. | • `02-catalog-cart.json` (kèm `/api/orders`)<br>• `catalog-cart.routes.mjs`<br>• Giao diện Shop + **Checkout** kết nối API thật | Bàn giao Layout Shop cho **Thành** (N2); vùng gắn Chatbot Widget cho **Tùng** (N6) |
| **Hoàng Lâm Tùng**<br>*(AI Stylist & Dataset)* | **T1, T3** | • **N1–N2 (30/11–01/12):** Chuẩn hóa bộ dataset sản phẩm (`data/catalog.mjs`, ảnh PNG tách nền + `.webp`) bàn giao cho Trí huấn luyện; viết `docs/api/03-stylist-chat.json`.<br>• **N3–N5 (02/12–04/12):** Xây dựng thuật toán `validateAndOrderOutfit` (giải quyết xung đột `top/bottom/outer/dress`, sắp xếp `layer_level 1 → 2`) và `POST /api/stylist/validate-outfit`.<br>• **N6–N7 (05/12–06/12):** Triển khai lõi tư vấn `rules.mjs` + `llm.mjs` cho `POST /api/chat`; chuẩn hóa quy tắc tính giá/giảm giá combo 5% (`calculateComboPricing`) & nhất quán `stock[size]`. | • Bộ dataset (`catalog.mjs` & `garments/*.png`)<br>• `03-stylist-chat.json` + `stylist.routes.mjs`<br>• Quy tắc combo 5% cho Checkout | Bàn giao Dataset cho **Trí** (N2); `validate-outfit` cho **Thành** (N5) |
| **Nguyễn Phúc Thành**<br>*(Fitting Room & Media/Jobs)* | **Th1, Th2** | • **N1–N2 (30/11–01/12):** Thiết kế khung Layout 3 cột Phòng phối đồ (`fit-profile`, `fit-stage`, `fit-wardrobe`) đồng bộ CSS; viết đặc tả `docs/api/04-media-tryon-jobs.json`.<br>• **N3–N5 (02/12–04/12):** Hoàn thiện `media-jobs.routes.mjs` (`/api/media`, `/api/avatars`, `/api/try-ons`, `/api/jobs/:id` `202 Accepted`); lập trình **Camera Silhouette Guide**, đo sáng realtime và đếm ngược `3s / 5s`.<br>• **N6–N7 (05/12–06/12):** Đấu nối UI Bước 1 + 4 slot đồ từ `validate-outfit`; bổ sung nút *"Mua ngay cả bộ (Đi tới Tính tiền)"* chuyển set đồ kèm size sang Checkout. | • `04-media-tryon-jobs.json` + `media-jobs.routes.mjs`<br>• `Fitting.jsx` (Layout 3 cột + Camera Guide + nút Checkout)<br>• Luồng Bước 1 chạy thông suốt trên UI | Nhận Layout từ **Lợi/Tường** (N2), API Bước 1 từ **Trí** & Layering từ **Tùng** (N5) |
| **An Đức Minh Trí**<br>*(AI Vision Pipeline & HR-VITON)* | **Tr1, Tr2, Tr3 (train)** | • **N1–N2 (30/11–01/12):** Thiết lập môi trường GPU & FastAPI `ai-service/app.py`, chuẩn bị notebook [HR-VITON train 2](https://www.kaggle.com/code/ancminhtr/hr-viton-train-2/notebook) + bộ dữ liệu VITON-HD & Dress Code, viết `docs/api/05-ai-vision.json` và `ai-vision.routes.mjs`.<br>• **N3–N5 (02/12–04/12):** Hoàn thiện **Bước 1** (`POST /api/ai/validate-and-matting`): kiểm tra đúng 1 người/rõ mặt, phân loại `full_body`/`half_body`, tách nền `#FFFFFF` (`768×1024`).<br>• **N6–N7 (05/12–06/12):** Chạy huấn luyện **HR-VITON** trên Kaggle GPU, xuất checkpoint weights; gắn `tryOnJobId` vào metadata đơn hàng Checkout. | • `05-ai-vision.json` + `ai-vision.routes.mjs`<br>• API Bước 1 (`/api/ai/validate-and-matting`)<br>• Checkpoint HR-VITON & liên kết `tryOnJobId` | Nhận Dataset từ **Tùng** (N2); bàn giao API Bước 1 cho **Thành & Lợi** (N5) |
| **Cả nhóm (5 TV)** | **G01** | • **Chiều Chủ Nhật 06/12 (Mốc Nghiệm thu Tuần 1):** Review hợp nhất `GET /api/openapi.json`, chạy thử luồng Shop → Fitting Room → Camera Countdown → Bước 1. | Biên bản chốt Milestone 1; OpenAPI JSON hợp lệ | Toàn nhóm cùng nghiệm thu |

#### B. Phân công chi tiết Tuần 2 (Thứ Hai 07/12/2026 – Chủ Nhật 13/12/2026)

| Thành viên | Mã việc | Nhiệm vụ cụ thể theo tiến độ trong Tuần 2 | Đầu ra bắt buộc (Deliverables) | Bàn giao / Kiểm thử |
| :--- | :---: | :--- | :--- | :--- |
| **Doãn Duy Lợi**<br>*(Backend Gateway, Cognito, Privacy & UI)* | **L3, L4** | • **N8–N10 (07/12–09/12):** Hoàn thiện Gateway Dispatcher cho Bước 2, tích hợp **Amazon Cognito** cho Auth/Session dùng chung toàn hệ thống, hoàn thiện **UI giao diện chung** cho cả nhóm, cơ chế **Cache Hash (`SHA-256`)** trả kết quả `< 0.1s` và **Privacy Engine** (`store.sweep()` định kỳ 60s tự động xóa session/cognito_sessions/media/jobs hết hạn TTL 24h).<br>• **N11–N12 (10/12–11/12):** Mở rộng & chạy xanh bộ test Auth/Cognito/Profile/RBAC/OpenAPI/Cache/TTL (`tests/soa.test.mjs`, `tests/demo.test.mjs`), phối hợp kiểm thử **K10**, đóng băng mã nguồn Backend & UI chung.<br>• **N13–N14 (12/12–13/12):** Viết phần kiến trúc SOA, DB/ERD, Auth Cognito, Privacy 24h & UI trong báo cáo/slide và tổng duyệt thuyết trình. | • Tích hợp Amazon Cognito & UI giao diện chung hoàn chỉnh<br>• Cache Hash + TTL 24h `sweep()` hoạt động<br>• Bộ test Backend pass 100%<br>• Slide phần Gateway & tổng kết | Phối hợp **Trí** (K10) & cả nhóm (UI/Cognito); đảm bảo `npm test` xanh toàn bộ |
| **Nguyễn Xuân Tường**<br>*(Shop, Chatbot UI & Nhóm trưởng)* | **Tu3, Tu4** | • **N8–N10 (07/12–09/12):** Tích hợp Widget Chatbot vào Shop (`Chat.jsx`), bổ sung nút *"Phối cả set này"* đẩy danh sách `?items=...` sang Phòng phối đồ; hoàn thiện giỏ hàng hỗ trợ thêm lẻ & thêm cả set kèm kiểm tra tồn kho và đặt hàng Checkout.<br>• **N11–N12 (10/12–11/12):** Kiểm thử responsive Shop/Cart/Checkout/Account, viết & chạy API test Catalog/Cart/Orders (bao gồm vượt tồn kho `422`), phối hợp test **K08, K09**.<br>• **N13–N14 (12/12–13/12):** Tổng hợp toàn bộ báo cáo, ghép slide chung, điều phối quay video demo và tổng duyệt phần mở đầu + demo Shop/Cart/Checkout. | • Luồng Chat → *"Phối cả set này"* → Fitting Room → Cart → Checkout hoàn chỉnh<br>• Test Catalog/Cart/Orders pass 100%<br>• Báo cáo & Slide hoàn chỉnh | Phối hợp **Tùng & Thành** (K08, K09); tổng hợp nộp bài |
| **Hoàng Lâm Tùng**<br>*(AI Stylist & Layering)* | **T2, T4** | • **N8–N10 (07/12–09/12):** Hoàn thiện concurrency guard (`chatBusy` `409`, `SESSION_CHANGED` `409`, rate-limit 20 req/phút), cơ chế fallback mượt `llm.mjs` ↔ `rules.mjs` chống hallucination `productId`, tinh chỉnh gợi ý phối set theo dịp/ngân sách.<br>• **N11–N12 (10/12–11/12):** Chạy 20 kịch bản kiểm thử tư vấn tiếng Việt + unit/API test `validate-outfit` & `chat`; phối hợp nghiệm thu **K05, K06, K07, K09**.<br>• **N13–N14 (12/12–13/12):** Hoàn thiện phần tài liệu & slide thuật toán Layering, Dataset, AI Stylist và tổng duyệt thuyết trình. | • Chatbot ổn định, chống hallucination & race-condition<br>• Báo cáo 20 kịch bản test Stylist + unit test xanh<br>• Slide phần AI Stylist & Layering | Phối hợp **Tường, Thành, Trí** (K05–K07, K09) |
| **Nguyễn Phúc Thành**<br>*(Fitting Room & E2E UX)* | **Th3, Th4** | • **N8–N10 (07/12–09/12):** Nối UI Bước 2 hiển thị kết quả thử đồ đa lớp; hoàn thiện thanh kéo **Before/After (`clip-path` chồng khít 100%)**; nối nút *"Lưu kết quả"*, *"Lịch sử phối đồ"* (`?look=<jobId>`) với DB; hoàn thiện *"Thêm cả bộ vào giỏ"* / *"Mua ngay cả bộ"* (chọn size) và nhận `?items=...` từ Chatbot.<br>• **N11–N12 (10/12–11/12):** Kiểm thử đa màn hình, viết API test `/api/media`, `/api/try-ons`, `/api/jobs/:id`; phối hợp chạy **K01–K09** và fix lỗi UI.<br>• **N13–N14 (12/12–13/12):** Quay demo phần Phòng thử đồ + Camera Guide + Before/After, hoàn thiện slide và tổng duyệt thuyết trình. | • Phòng phối đồ AI hoàn chỉnh (Bước 1 → Bước 2 → Before/After → Lưu → Giỏ hàng/Checkout)<br>• API test Media/Jobs pass<br>• Slide & clip demo Phòng thử đồ | Phối hợp **Trí, Tùng, Tường** (K01–K09) |
| **An Đức Minh Trí**<br>*(AI Try-On Bước 2 & Học thuật)* | **Tr3 (deploy), Tr4** | • **N8–N10 (07/12–09/12):** Triển khai **Bước 2** (`POST /api/ai/try-on`): tích hợp **HR-VITON** (tự train Kaggle/local) & nâng cấp **CatVTON** đa món (`top/outer/bottom/dress`), nối qua Gateway Proxy + cache.<br>• **N11–N12 (10/12–11/12):** Xuất **đồ thị Training Loss Curve**, tính bảng định lượng **SSIM / FID / CLIP Score** trên 2.032 cặp test VITON-HD; viết API test `/api/ai/validate-and-matting` & `/api/ai/try-on`; phối hợp nghiệm thu **K01–K05, K07, K10**.<br>• **N13–N14 (12/12–13/12):** Hoàn thiện mục hồ sơ học thuật (Loss/SSIM/FID/CLIP) trong báo cáo/slide và tổng duyệt thuyết trình chuyên sâu AI Vision. | • AI Bước 2 chạy ổn định cùng checkpoint HR-VITON & CatVTON<br>• Hồ sơ học thuật: Loss Curve, bảng SSIM / FID / CLIP Score<br>• API test AI Vision pass 100% | Phối hợp **Lợi, Thành, Tùng** (K01–K05, K07, K10) |
| **Cả nhóm (5 TV)** | **G02, G03** | • **N10 (09/12):** Ghép luồng MVP xuyên suốt (`G02`) từ Shop → Chatbot → Camera → Bước 1 → Bước 2 → Cache/Lưu → Giỏ hàng/Checkout.<br>• **N12 (11/12):** Chạy xanh `npm.cmd test` & `npm.cmd run build` (`G03`), nghiệm thu đủ **K01–K10**, sẵn sàng bước vào giai đoạn đánh giá chất lượng Tuần 14–15. | Hệ thống hoàn chỉnh, test & build xanh 100% | Toàn nhóm cùng nghiệm thu |

#### C. Phân công Giai đoạn Đánh giá Kỹ thuật & Bảo vệ Cuối kỳ (Tuần 14–15: `v0.9.0 → v1.0.0`)

| Thành viên | Vai trò Tuần 14–15 | Các tính năng mở rộng & Bằng chứng Chất lượng đã triển khai | Sản phẩm bàn giao thực tế |
| :--- | :--- | :--- | :--- |
| **Doãn Duy Lợi** | **Lead Security Review** & Ops/Monitoring | • Bổ sung đầy đủ Cognito endpoints (`confirm-email`, `resend-code`, `forgot-password`, `reset-password`, `change-password`), `ProfileSetup` (`/onboarding/profile` + `POST /api/profile/skip`), Sổ địa chỉ (`GET/PUT /api/addresses`), bảng `cognito_sessions`, cập nhật kho (`PATCH /api/admin/inventory`).<br>• Viết `tests/security.test.mjs` (**9/9 PASS**), đánh giá 4 trụ cột bảo mật + Risk Matrix R1–R6 và mục Ops/Monitoring trong `Lifecycle_Plan.md`. | • `Security_Review.md`, `tests/security.test.mjs`<br>• `Lifecycle_Plan.md` §4 (Ops/Monitoring)<br>• `Huong_dan_chay_demo_Loi_Tuan15.md` |
| **Nguyễn Xuân Tường** *(Nhóm trưởng)* | **Lead Lifecycle `v1 → v2`**, **DX** & **Release `v1.0.0`** | • Triển khai tồn kho động (`inventory`) + trừ/hoàn kho nguyên tử khi đặt/hủy đơn (`PATCH /api/orders/:id/cancel`), trạng thái thanh toán/vận đơn (`GET /api/admin/orders`, `PATCH /api/orders/:id/status`, `POST /api/orders/:id/payment`), quản lý đơn hàng & kho (`Account.jsx`, `PATCH /api/admin/inventory`).<br>• Triển khai live Orders **`v1 → v2`** (`Deprecation`/`Sunset`/`Link`, envelope `{ data, meta, links }`); xuất OpenAPI 3.0.3 (42 paths / 48 ops), Postman Collection, `Lifecycle_Plan.md`, `API_Quickstart_DX.md`, `CHANGELOG.md`, tag `v1.0.0`, `Bao_cao_cuoi_ky.md` & Slide 12 trang. | • `Lifecycle_Plan.md` §1–2, `API_Quickstart_DX.md`<br>• `Bao_cao_cuoi_ky.md`, `Bao_cao_tien_do_Tuan15.md`<br>• `Slide_Tuan15_Final_Defense.pptx`, `openapi.json` |
| **Hoàng Lâm Tùng** | **Lead Automated Test Report & Coverage** | • Hoàn thiện test Stylist (20 kịch bản tiếng Việt, fallback `llm.mjs ↔ rules.mjs`, prompt injection, `409`/`429`).<br>• Chạy đo độ phủ toàn dự án (`node --test --experimental-test-coverage`: **53/53 PASS**, Line **83.16%**, Branch **81.37%**, Funcs **81.67%**) và tổng hợp `Test_Report.md` kèm phân tích phần chưa kiểm thử. | • `Test_Report.md`<br>• `evidence/tests/node-tests-coverage.txt` |
| **Nguyễn Phúc Thành** | **Lead Backend Load Testing** & Demo | • Viết `tests/media-jobs.test.mjs` (IDOR `404`, `413`, `429`), thiết kế `scripts/load-test.mjs` chạy 9 lượt × 30s ở 10/25/50 VUs (**183.402 requests**, 0% lỗi; đối chứng Polling Backoff giảm **82,19%** lượt GET), lập `Performance_Evidence.md`.<br>• Hoàn thiện `scripts/e2e-demo-smoke.mjs`, `Kich_ban_Demo_Final_Defense.md` và bộ 7–10 ảnh chụp E2E (`evidence/demo/`). | • `scripts/load-test.mjs`, `Performance_Evidence.md`<br>• `evidence/perf/` (`charts.svg`, `summary.json`)<br>• `Kich_ban_Demo_Final_Defense.md`, `Ban_giao_Thanh_Tuan15.md` |
| **An Đức Minh Trí** | **Lead AI Python Tests, Resilience & Model Lifecycle** | • Nâng cấp **CatVTON** (`SegFormer-B2-Clothes`, CUDA + AMD ROCm) là engine mặc định thế hệ 3; giữ **HR-VITON** (gen 2) & **VITON-HD** (gen 1) có rollback & kiểm soát `VTON_VERSION_MISMATCH`.<br>• Hoàn thiện **42 tests** Python (`ai-service/test_*.py`, coverage 65%, `app.py` 79%, `images.py` 97%), **18 tests** `scripts/hrviton`, **7 tests** `tests/ai-gateway-resilience.test.mjs` và mục **AI Model Lifecycle** trong `Lifecycle_Plan.md`. | • `AI_Python_Tests_Tri.md`, `python-ai-service-tests.txt`<br>• `ai-gateway-resilience-test.txt`<br>• `Lifecycle_Plan.md` §3 |

---

### 3.2. Các Kịch bản kiểm thử tích hợp & Bảo mật End-to-End (`K01 – K12`)

| Mã | Tên kịch bản | Thao tác thực hiện | Kết quả mong đợi | Phụ trách chính |
| :--- | :--- | :--- | :--- | :--- |
| **K01** | Kiểm tra ảnh lỗi & phân loại khung hình | (a) Tải ảnh `< 200×200`, panorama quá ngang hoặc thiếu mặt; (b) Tải ảnh nửa người (`half_body`) hoặc toàn thân (`full_body`) | (a) Bước 1 chặn lại với `400`/`422` và thông báo tiếng Việt rõ ràng; (b) Ảnh đạt chuẩn trả `768×1024`, phân loại đúng `full_body`/`half_body` và `supportedSlots` | Trí + Thành |
| **K02** | Kiểm tra ảnh có nhiều người | Tải ảnh chụp nhóm 2 người trở lên | Báo lỗi tiếng Việt: *"Ảnh phải có đúng một người. Hãy đứng riêng trong khung hình."* | Trí + Thành |
| **K03** | Chuẩn bị ảnh & tùy chọn nền | Tải ảnh người thật với `keepBackground=true` hoặc `false` | Giữ nguyên khuôn mặt/tóc/da, chuẩn khung `768×1024`; khi `keepBackground=false` tách nền trắng `#FFFFFF` | Trí + Thành |
| **K04** | Phối 1 món & Chuyển engine VTON | Thử 1 áo thân trên với `CatVTON` hoặc rollback sang `HR-VITON` / `VITON-HD` | Ảnh người mặc áo mới sắc nét `768×1024`; nếu đổi model giữa chừng trả `VTON_VERSION_MISMATCH` (`503`), không trả ảnh giả | Trí + Thành |
| **K05** | Phối cả bộ đa tầng (`CatVTON` tối đa 3 món) | Chọn đồng thời Áo trong (`top`), Quần/Váy (`bottom`) và Blazer (`outer`) | `CatVTON` ghép tuần tự đúng thứ tự lớp (`bottom → dress → top → outer`) qua tác vụ async `202` + polling | Trí + Thành + Tùng |
| **K06** | Xử lý trùng slot & xung đột Đầm vs Áo/Quần | (a) Chọn Quần A rồi chọn Quần B; (b) Đang chọn Đầm rồi chọn Áo hoặc Quần | `validate-outfit` tự động gỡ món xung đột, trả thông báo trong `notifications` và cập nhật giá combo 5% (`pricing`) | Tùng + Thành |
| **K07** | Phối nhiều lớp (Layering) | Chọn 1 Áo sơ mi/thun (`layer_level: 1`) và 1 Áo blazer (`layer_level: 2`) | Sắp xếp đúng thứ tự lớp trong trước ngoài sau, áp dụng giảm 5% combo khi đủ >= 2 danh mục | Trí + Tùng |
| **K08** | Khôi phục lịch sử & So sánh Before/After | Lưu kết quả (`PATCH /api/try-ons/:id`), mở lại từ `?look=<jobId>` và kéo thanh trượt | Nạp lại ảnh gốc, ảnh kết quả và slot đồ; thanh trượt `clip-path` chồng khít 100%; member lưu 30 ngày | Thành + Tường |
| **K09** | Tư vấn Chatbot → Fitting Room → Checkout | Hỏi *"Phối set đi làm dưới 1,2 triệu"* → *"Phối cả set này"* → Thử đồ → *"Mua ngay cả bộ"* → Đặt hàng | Tự nạp `/fitting-room?items=...`, chuyển `/checkout` kèm `tryOnJobId`, tạo đơn trừ tồn kho nguyên tử & áp dụng combo 5% | Tùng + Tường + Thành |
| **K10** | Cache Hash SHA-256 & Privacy TTL 24h | Thử lại đúng set đồ và ảnh đã thử; kiểm tra `store.sweep()` khi hết hạn | Lần thử lại trả `200 OK` (`cached: true`) tức thì từ DB/Media; hết 24h `sweep()` xóa sạch session/cognito_sessions/media/jobs khách | Lợi + Trí |
| **K11** | Amazon Cognito OTP, Onboarding & Anti-IDOR | Đăng ký nhận OTP 6 số, thiết lập `ProfileSetup`, User B thử đọc/hủy đơn hoặc xóa ảnh của User A | Xác thực OTP hợp lệ, merge dữ liệu khách sang tài khoản; mọi truy cập chéo (IDOR) trả `404`, sai `Origin` trả `403`, admin RBAC chặn `403` | Lợi |
| **K12** | Seller Product, Tồn kho động, Hủy đơn & Orders `v1→v2` | Admin đăng sản phẩm mới & chỉnh kho, đặt đơn và hủy đơn, gọi `GET /api/v1/orders` vs `GET /api/v2/orders` | Sản phẩm mới hiển thị ở Shop/Fitting Room; hủy đơn hoàn tồn kho tự động; `v1` trả header `Deprecation`/`Sunset`/`Link` và `v2` trả envelope phân trang | Tường + Lợi |

---

### 3.3. Hồ sơ học thuật & Bằng chứng Chất lượng Tuần 15

1. **Đánh giá Định lượng Mô hình HR-VITON (2.032 cặp test VITON-HD, 384×512 — Trí):**
   * **Local gen-4 EMA (step 30.000):** **SSIM = 0.8629** (↑), **FID paired / unpaired = 13.75 / 16.18** (↓), **CLIP Score paired / unpaired = 26.18 / 27.79** (↑).
   * Kết hợp số đo thực nghiệm **CatVTON** tham khảo trên AMD RX 9060 XT (~43s/1 món, ~88s/2 món, VRAM đỉnh 3,7 GB).
2. **Bằng chứng Kiểm thử Tự động & Độ phủ Mã nguồn (`Test_Report.md` — Tùng, Lợi, Thành, Trí, Tường):**
   * **Toàn bộ Node.js Automated Test Suite (`tests/*.test.mjs`):** **53/53 PASS (0 fail)** trong `3,83s`, coverage **83,16% line / 81,37% branch / 81,67% function** (trước khi thêm `cognito.mjs` & Supabase upload đạt 92,85% trên bộ core 29 tests).
   * **Security Test Suite (`tests/security.test.mjs`):** **9/9 PASS (0 fail)** trong `~1,8s` (Auth, RBAC, IDOR, CSRF, SQLi, TTL 24h, Rate-limit).
   * **AI Python Microservice (`ai-service/test_*.py`):** **42/42 PASS (0 fail)** trong `3,7s` (`app.py` 79% branch, `viton/images.py` 97% branch) + **18/18 PASS** `scripts/hrviton` + **7/7 PASS** `tests/ai-gateway-resilience.test.mjs`.
3. **Bằng chứng Hiệu năng & Load Testing (`Performance_Evidence.md` — Thành):**
   * Chạy 9 lượt × 30s ở 10 / 25 / 50 VUs với tổng **183.402 requests**, **0% lỗi** (`5xx`/`429`/network).
   * Ở 50 VUs: Read `p95 = 40,229 ms` (`1.780,5 req/s`), Stateful `p95 = 30,795 ms`, Upload ảnh `p95 = 756,907 ms`; Polling Backoff (100–1600ms) giảm **82,19%** số lượt GET (`842 → 150`) ở 10 VUs.
4. **Hồ sơ Bảo mật & Vòng đời API (`Security_Review.md` & `Lifecycle_Plan.md` — Lợi & Tường):**
   * Ma trận 6 rủi ro Production (`R1–R6`) và kịch bản chuyển đổi thực tế **`Orders v1 → v2`** chuẩn RFC 8594/9745.

---

### 3.4. Phân chia thuyết trình và kịch bản demo

* **Nguyễn Xuân Tường *(Nhóm trưởng)*:** Mở đầu kiến trúc tổng quan SOA, demo luồng Shop → Checkout → Seller Product UI, trình bày **API Lifecycle (`v1 → v2` live)**, **API as a Product & DX** và tổng kết dự án.
* **Doãn Duy Lợi:** Trình bày Kiến trúc Backend Gateway, Dual DB PostgreSQL/SQLite (10 bảng đồng bộ), **Amazon Cognito OTP/JWT**, **UI giao diện chung**, **Security Review (IDOR/CSRF/TTL 24h)** — chạy live `tests/security.test.mjs` (`9/9 PASS`) và mục Ops/Monitoring.
* **Hoàng Lâm Tùng:** Trình bày AI Stylist (`rules.mjs ↔ llm.mjs`), thuật toán Layering `validateAndOrderOutfit` + combo 5%, Dataset và **Automated Test Report + Code Coverage (`53/53 PASS`, `83.16%`)** — chạy live `node --test --experimental-test-coverage`.
* **Nguyễn Phúc Thành:** Trình bày thiết kế Phòng thử đồ 3 cột (`Fitting.jsx`), Camera Silhouette Guide, Async `202 Accepted` + Polling và **Backend Load Testing (`183.402` requests, Polling Backoff `-82,19%`)** — chạy live `scripts/load-test.mjs` & điều phối kịch bản Demo E2E.
* **An Đức Minh Trí:** Trình bày AI Vision Pipeline 2 bước (`SegFormer-B2-Clothes` / `DWPose + LIP20`), vòng đời 3 thế hệ model (**CatVTON → HR-VITON → VITON-HD**), SHA-256 Cache, kiểm thử Python (**42 tests**) + Resilience (**7 tests**) và các chỉ số học thuật (**SSIM 0.8629, FID, CLIP**).

---

# PHẦN 4. TỔNG HỢP ENDPOINT, ĐẢM BẢO THIẾT KẾ API, MÔ HÌNH DỮ LIỆU & ERD

### 4.1. Danh sách đầy đủ Endpoint của ứng dụng

Hệ thống gồm **42 paths / 48 operations** chuẩn hóa trong `docs/api/openapi.json` (cộng các route hỗ trợ vận hành nội bộ/UI trong `backend/src/routes/*.mjs`) và **4 paths** trên AI Microservice (FastAPI).

#### A. Backend API Gateway (`backend/src/server.mjs` & `backend/src/routes/*.mjs`)

| Phân hệ | Method | Endpoint | Mô tả chức năng | HTTP Code |
| :--- | :---: | :--- | :--- | :---: |
| **00. Hệ thống & Spec** | `GET` | `/api/health` | Kiểm tra trạng thái sống của Backend Gateway | `200` |
| **00. Hệ thống & Spec** | `GET` | `/api/openapi.json` | Hợp nhất 5 file đặc tả OpenAPI 3.0.3 JSON (`docs/api/*.json`) | `200` |
| **00. Hệ thống & Spec** | `GET` | `/api/docs` | Giao diện Swagger UI tương tác trực tiếp (`withCredentials: true`) | `200` |
| **01. Identity & Cognito** | `GET` | `/api/session` | Lấy thông tin phiên hiện tại (khách/thành viên), profile, onboarding, giỏ, địa chỉ, settings | `200` |
| **01. Identity & Cognito** | `POST` | `/api/auth/register` | Đăng ký tài khoản (gửi OTP 6 số nếu bật Cognito, hoặc cấp phiên ngay) + merge guest session | `201`, `409`, `422` |
| **01. Identity & Cognito** | `POST` | `/api/auth/login` | Đăng nhập (Cognito `USER_PASSWORD_AUTH` hoặc `scrypt` local) + merge guest session | `200`, `401`, `403`, `422` |
| **01. Identity & Cognito** | `POST` | `/api/auth/logout` | Đăng xuất (`GlobalSignOut` nếu dùng Cognito), xóa phiên & cấp phiên khách mới | `200` |
| **01. Identity & Cognito** | `POST` | `/api/auth/confirm-email` | Xác thực email bằng mã OTP 6 chữ số qua Amazon Cognito | `200`, `400`, `422`, `503` |
| **01. Identity & Cognito** | `POST` | `/api/auth/resend-code` | Gửi lại mã OTP xác thực email qua Cognito | `200`, `422`, `429`, `503` |
| **01. Identity & Cognito** | `POST` | `/api/auth/forgot-password` | Yêu cầu gửi mã OTP đặt lại mật khẩu qua email Cognito | `200`, `422`, `429`, `503` |
| **01. Identity & Cognito** | `POST` | `/api/auth/reset-password` | Xác nhận mã OTP & đặt lại mật khẩu mới trên Cognito | `200`, `400`, `422`, `503` |
| **01. Identity & Cognito** | `POST` | `/api/auth/change-password` | Đổi mật khẩu khi đã đăng nhập (hỗ trợ cả Cognito & local) | `200`, `401`, `422` |
| **01. Profile & Địa chỉ** | `GET` / `PUT` | `/api/profile` | Lấy / cập nhật hồ sơ vóc dáng, giới tính, tông da, phong cách, dáng mặt & `profileVersion` | `200`, `422` |
| **01. Profile & Địa chỉ** | `POST` | `/api/profile/skip` | Bỏ qua bước thiết lập hồ sơ onboarding ban đầu (`profileSetupPending = false`) | `200`, `401` |
| **01. Profile & Địa chỉ** | `GET` / `PUT` | `/api/addresses` | Lấy / cập nhật sổ địa chỉ giao hàng của phiên hiện tại (tối đa 10 địa chỉ) | `200`, `422` |
| **01. Admin & Kho** | `GET` | `/api/admin/overview` | Thống kê sản phẩm, tổng tồn kho, đơn hàng, tài khoản, jobs, cấu hình AI (chỉ `admin`) | `200`, `403` |
| **01. Admin & Kho** | `PATCH` | `/api/admin/inventory` | Đặt số cố định (`quantity`) hoặc tăng/giảm (`delta`) tồn kho theo `(productId, size)` (chỉ `admin`) | `200`, `403`, `404`, `422` |
| **01. Admin Sản phẩm** | `POST` | `/api/admin/products` | Thêm sản phẩm mới (file ảnh, URL ngoài hoặc `garmentImage` tách nền, lưu Supabase Storage/`public/images` + `products.meta`) | `201`, `403`, `409`, `422` |
| **01. Admin Sản phẩm** | `PATCH`/`PUT` | `/api/admin/products/:id` | Sửa thông tin, ảnh hoặc đổi mã `newId` của sản phẩm (hỗ trợ cả Supabase asset move, chỉ `admin`) | `200`, `403`, `404`, `409`, `422` |
| **02. Catalog & Seller** | `GET` | `/api/products` | Danh sách sản phẩm phân trang (`page`, `limit`), lọc & kèm số lượng đã bán (`sold`) | `200` |
| **02. Catalog & Seller** | `GET` | `/api/products/:id` | Lấy thông tin chi tiết 1 sản phẩm theo `id` (kèm tồn kho động & `sold`) | `200`, `404` |
| **02. Catalog & Seller** | `GET` / `POST` | `/api/recommendations`, `/api/search` | Gợi ý theo hồ sơ & tìm kiếm nâng cao theo từ khóa/danh mục/tông da/dịp mặc/ngân sách | `200` |
| **02. Giỏ hàng** | `GET` | `/api/cart` | Lấy chi tiết giỏ hàng, tổng số lượng và tổng tiền | `200` |
| **02. Giỏ hàng** | `POST`/`PATCH`/`DELETE` | `/api/cart/items` | Thêm (1 món hoặc set 1–4 món nguyên tử), sửa số lượng, xóa món có kiểm tra `inventory` | `200`, `422` |
| **02. Orders & v1→v2** | `POST` | `/api/orders` | Đặt hàng Checkout: trừ tồn kho nguyên tử, áp combo 5%, gắn `tryOnJobId`, trả `Location` | `201`, `422` |
| **02. Orders & v1→v2** | `GET` | `/api/orders`, `/api/v1/orders` | Danh sách đơn hàng `v1` (kèm header `Deprecation`, `Sunset`, `Link` tới `/api/v2/orders`) | `200` |
| **02. Orders & v1→v2** | `GET` | `/api/orders/:id`, `/api/v1/orders/:id` | Chi tiết 1 đơn hàng `v1` kiểm tra quyền `owner` chống IDOR | `200`, `404` |
| **02. Orders & v1→v2** | `GET` | `/api/v2/orders`, `/api/v2/orders/:id` | Đơn hàng `v2` (`X-API-Version: 2.0`), phân trang, envelope `{ data, meta, links }`, `pricing` & `status` | `200`, `404` |
| **02. Orders & v1→v2** | `POST`/`PATCH` | `/api/orders/:id/payment`, `/confirm-payment` | Cập nhật/xác nhận trạng thái thanh toán (`unpaid`, `processing`, `paid`, `failed`) | `200`, `404`, `409`, `422` |
| **02. Orders & v1→v2** | `PATCH`/`POST` | `/api/orders/:id/cancel` | Hủy đơn khi còn `confirmed`/`pending_payment` chưa thanh toán và tự động hoàn tồn kho | `200`, `404`, `409` |
| **02. Orders & v1→v2** | `GET` / `PATCH` | `/api/admin/orders`, `/api/orders/:id/status\|deliver` | Admin xem tất cả đơn hàng; cập nhật trạng thái giao vận (`confirmed` → `shipped` → `delivered`) | `200`, `403`, `404`, `409`, `422` |
| **03. AI Stylist** | `GET` | `/api/conversations/:id` | Lấy lịch sử hội thoại AI Stylist của phiên hiện tại | `200`, `404` |
| **03. AI Stylist** | `POST` | `/api/chat` | Gửi câu hỏi tư vấn thời trang (LLM JSON + fallback Rules) và nhận product cards | `200`, `409`, `422`, `429` |
| **03. AI Stylist** | `POST` | `/api/stylist/validate-outfit` | Kiểm tra xung đột slot, sắp xếp thứ tự lớp (`layer_level`) và tính `pricing` combo 5% | `200`, `422` |
| **04. Media & Jobs** | `POST` | `/api/media` | Tải ảnh người dùng lên hệ thống (resize tối đa 900×900 PNG, lưu DB, TTL 24h) | `201`, `413`, `422`, `429` |
| **04. Media & Jobs** | `GET` / `DELETE` | `/api/media/:id` | Đọc ảnh PNG (`private, no-store`) hoặc xóa ảnh theo quyền sở hữu `owner` | `200`, `404` |
| **04. Media & Jobs** | `POST` | `/api/avatars`, `/api/try-ons` | Khởi tạo tác vụ bất đồng bộ 2D / minh họa (`202 Accepted` + kiểm tra `profileVersion`) | `202`, `404`, `409`, `422`, `429` |
| **04. Media & Jobs** | `GET` | `/api/jobs/:id` | Polling trạng thái và tiến trình tác vụ theo `owner` | `200`, `404` |
| **04. Media & Jobs** | `GET` / `PATCH` | `/api/try-ons`, `/api/try-ons/:id` | Lấy lịch sử lượt thử đã lưu; đánh dấu lưu lượt thử và gia hạn TTL 30 ngày cho member | `200`, `404` |
| **05. AI Vision** | `GET` | `/api/ai/status` | Kiểm tra trạng thái kết nối AI service, engine hiện tại, `lifecycle` & `capabilities` | `200` |
| **05. AI Vision** | `POST` | `/api/ai/validate-and-matting` | Bước 1: Kiểm tra khuôn mặt/khung hình (`full_body`/`half_body`) & chuẩn hóa `768×1024` | `200`, `400`, `422`, `503` |
| **05. AI Vision** | `POST` | `/api/ai/try-on` | Bước 2: Hàng đợi AI Try-On (`CatVTON` 1–3 món / `HR-VITON` / `VITON-HD`) + Cache SHA-256 | `200` (cache), `202` (queued), `400`, `422`, `429`, `503` |

#### B. AI Microservice (`ai-service/app.py` — FastAPI `:5001`)

| Method | Endpoint | Mô tả chức năng |
| :---: | :--- | :--- |
| `GET` | `/health`, `/api/health` | Kiểm tra trạng thái AI Microservice, engine (`catvton`/`hr-viton`/`viton-hd`), thiết bị (`cuda`/`rocm`/`cpu`), `modelVersion` & `capabilities` |
| `POST` | `/api/ai/validate-and-matting` | Bước 1: Kiểm tra khuôn mặt/khung hình (`SegFormer-B2-Clothes` hoặc `DWPose/OpenPose + LIP20`), tùy chọn `keep_background` và chuẩn hóa `768×1024` |
| `POST` | `/api/ai/try-on` | Bước 2: Suy luận Virtual Try-On đa món (`CatVTON` 1–3 món theo thứ tự lớp) hoặc 1 áo thân trên (`HR-VITON` / `VITON-HD`) |

---

### 4.2. Cơ chế Đảm bảo Thiết kế API (API Design Assurance & SOA Quality Attributes)

| # | Tiêu chí Đảm bảo Thiết kế API | Cơ chế Triển khai Thực tế trong Dự án | Tệp Mã nguồn & Kiểm chứng |
| :-: | :--- | :--- | :--- |
| **1** | **Contract-First & OpenAPI 3.0.3 Federation** | Toàn bộ **42 paths / 48 operations** được đặc tả trong 5 file (`01`→`05`) dùng `$ref` tới `common-schemas.json`. Gateway tự resolve `$ref` tại `GET /api/openapi.json` và nhúng Swagger UI tại `GET /api/docs`. | `docs/api/*.json`<br>`identity.routes.mjs` (`buildMergedOpenApi`) |
| **2** | **Service Autonomy & Loose Coupling** | 5 router SOA độc lập giao tiếp qua REST/JSON phi trạng thái với **Amazon Cognito**, **AI Microservice (`FastAPI :5001`)**, và **Gemini/OpenAI LLM**. | `backend/src/routes/*.mjs`<br>`ai-service/app.py`, `cognito.mjs` |
| **3** | **RESTful Modeling & Lifecycle Versioning (`v1 → v2`)** | URI theo danh từ số nhiều, trả `Location` trên `201 Created`, triển khai song song Orders `v1` (header RFC 8594/9745 `X-API-Version`, `Deprecation`, `Sunset`, `Link`) và `v2` (envelope `{ data, meta, links }`). | `catalog-cart.routes.mjs`<br>`docs/tuan-15/Lifecycle_Plan.md` |
| **4** | **Chuẩn hóa Error Envelope & Traceability** | 100% lỗi qua `fail(status, code, message)` được bọc tại Gateway kèm `requestId` (UUID v4) mà không lộ stacktrace/SQL ra client. | `backend/src/server.mjs`<br>`docs/api/common-schemas.json` |
| **5** | **Concurrency, Optimistic Lock & Async `202`** | Dùng `profileVersion` chống stale data (`409`), khóa `chatBusy` (`409`), atomic transaction trừ/hoàn kho (`inventory`), và `202 Accepted` + polling `GET /api/jobs/:id` cho tác vụ nặng. | `modules/tryon/jobs.mjs`<br>`platform/store.mjs`, `stylist.routes.mjs` |
| **6** | **Idempotency & Content-Addressed Cache SHA-256** | `cacheKey = SHA256([engine+'-v1', modelVersion, preprocessingVersion, AI_SERVICE_URL, SHA256(person), garmentDigests, framing])`; trúng cache trả ngay `200 OK` (`cached: true`), ngăn trùng lặp tác vụ bằng `registrations` map. | `routes/ai-vision.routes.mjs`<br>`modules/tryon/jobs.mjs` |
| **7** | **Bảo mật Đa lớp (`Defense-in-Depth`) & Anti-IDOR** | Cognito OTP + `aws-jwt-verify` + `cognito_sessions` server-side; local `scrypt` + `timingSafeEqual`; Cookie `HttpOnly; SameSite=Lax` lưu bản hash SHA-256; CSRF `Origin` (`403`); RBAC admin; truy vấn `WHERE id=? AND owner=?` chống IDOR trả `404`; parameterized SQL chống SQLi; kiểm tra MIME thực bằng `sharp`. | `backend/src/server.mjs`<br>`platform/cognito.mjs`, `tests/security.test.mjs` |
| **8** | **Chống trộn Model & Privacy TTL 24h** | Kiểm soát chặt `VTON_VERSION_MISMATCH` giữa `/health` và `/api/ai/try-on` (không trả ảnh giả fallback); `store.sweep()` chạy mỗi 60s xóa vĩnh viễn sessions, `cognito_sessions`, states khách, media & jobs hết hạn 24h. | `modules/tryon/client.mjs`<br>`platform/store.mjs` (`sweep`) |

---

### 4.3. Mô hình Dữ liệu (10 Bảng PostgreSQL/SQLite + Catalog tĩnh)

Hệ thống hỗ trợ song song **PostgreSQL (Supabase / Docker)** cho môi trường thật và **SQLite** (`.runtime/forme.sqlite` / `:memory:`) cho kiểm thử tự động với **10 bảng quan hệ** trong `backend/src/platform/store.mjs`, kết hợp danh mục nền `data/catalog.mjs`:

1. **`accounts`**: `id` (PK), `email` (UNIQUE), `name`, `password` (`salt:scrypt_hash` hoặc `'cognito:sub'`), `role` (`'member' | 'admin'`).
2. **`sessions`**: `token` (PK — SHA-256 của cookie `forme_sid`), `owner` (`'g:<uuid>'` hoặc `'u:<id>'`), `user_id` (FK → `accounts.id`), `expires`.
3. **`cognito_sessions`**: `token` (PK — hash của cookie `forme_sid`), `access_token` (Cognito Access Token lưu server-side), `expires`.
4. **`states`**: `owner` (PK), `updated`, `value` (JSON chứa `profile`, `profileSetupPending`, `profileVersion`, `faceId`, `cart[]`, `addresses[]`, `messages[]`, `conversationId`).
5. **`media`**: `id` (PK), `owner`, `kind` (`'face' | 'avatar' | 'try-on-source' | 'try-on'`), `data` (`BYTEA`/`BLOB`), `hash` (SHA-256), `expires` (24h hoặc 30 ngày).
6. **`jobs`**: `id` (PK), `owner`, `type` (`'avatar' | 'try-on'`), `cache_key` (SHA-256), `status` (`'queued' | 'processing' | 'completed' | 'failed'`), `payload` (JSON: `stage`, `profileVersion`, `productId`, `productIds`, `mode`, `engine`, `modelVersion`, `framing`, `warnings`, `imageId`, `sourceImageId`, `saved`, `errorCode`, `error`), `created`, `expires`.
7. **`usage`**: `date` (PK — `YYYY-MM-DD`), `count` (đếm lượt AI theo ngày so với `AI_DAILY_LIMIT`).
8. **`orders`**: `id` (PK), `owner`, `items` (JSON), `shipping_info` (JSON), `payment_method`, `subtotal`, `discount`, `total`, `status` (`'pending_payment' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled'`), `payment_status` (`'unpaid' | 'processing' | 'paid' | 'failed'`), `estimated_delivery`, `cancelled_at`, `try_on_job_id` (liên kết job thử đồ AI), `created`.
9. **`inventory`**: `(product_id, size)` (PK), `quantity` (`INTEGER CHECK (quantity >= 0)`), `updated` — trừ/hoàn kho nguyên tử trong transaction.
10. **`products`**: `id` (PK), `name`, `category`, `cut`, `color`, `price`, `image_url`, `garment_image_url`, `meta` (JSON `gender`, `occasions`, `tones`, `form`, `badge`, `description`, `hex`, `createdAt`), `updated` — lưu cả 17 sản phẩm mẫu và sản phẩm Admin thêm/sửa.

---

### 4.4. Mô hình Quan hệ Thực thể (ERD)

```mermaid
erDiagram
    ACCOUNTS ||--o{ SESSIONS : "1 tài khoản có nhiều phiên (user_id)"
    SESSIONS ||--o| COGNITO_SESSIONS : "token liên kết Access Token Cognito"
    ACCOUNTS ||--o| STATES : "1 tài khoản có 1 trạng thái (owner = 'u:' + id)"
    SESSIONS }o--|| STATES : "gắn với 1 chủ sở hữu (owner)"
    STATES ||--o{ MEDIA : "sở hữu ảnh chân dung / kết quả (owner)"
    STATES ||--o{ JOBS : "khởi tạo tác vụ thử đồ (owner)"
    STATES ||--o{ ORDERS : "đặt nhiều đơn hàng (owner)"
    JOBS }o--o| MEDIA : "tham chiếu ảnh kết quả (payload.imageId)"
    ORDERS }o--o| JOBS : "gắn lượt thử AI (try_on_job_id)"
    PRODUCTS ||--o{ INVENTORY : "tồn kho từng size (product_id, size)"
    STATES }o--o{ PRODUCTS : "giỏ hàng tham chiếu (cart[].productId)"
    ORDERS }o--o{ PRODUCTS : "đơn hàng trừ/hoàn tồn kho"

    ACCOUNTS {
        TEXT id PK
        TEXT email UK
        TEXT name
        TEXT password
        TEXT role
    }
    SESSIONS {
        TEXT token PK
        TEXT owner
        TEXT user_id FK
        BIGINT expires
    }
    COGNITO_SESSIONS {
        TEXT token PK
        TEXT access_token
        BIGINT expires
    }
    STATES {
        TEXT owner PK
        TEXT value "JSON: profile, cart, addresses, messages"
        BIGINT updated
    }
    MEDIA {
        TEXT id PK
        TEXT owner
        TEXT kind "face | avatar | try-on-source | try-on"
        BYTEA data
        TEXT hash
        BIGINT expires
    }
    JOBS {
        TEXT id PK
        TEXT owner
        TEXT type "avatar | try-on"
        TEXT cache_key
        TEXT status
        TEXT payload
        BIGINT created
        BIGINT expires
    }
    USAGE {
        TEXT date PK
        INTEGER count
    }
    ORDERS {
        TEXT id PK
        TEXT owner
        TEXT items
        TEXT shipping_info
        TEXT payment_method
        INTEGER subtotal
        INTEGER discount
        INTEGER total
        TEXT status
        TEXT payment_status
        TEXT try_on_job_id
        BIGINT created
    }
    PRODUCTS {
        TEXT id PK
        TEXT name
        TEXT category
        TEXT cut
        TEXT color
        INTEGER price
        TEXT image_url
        TEXT garment_image_url
        TEXT meta
    }
    INVENTORY {
        TEXT product_id PK
        TEXT size PK
        INTEGER quantity
        BIGINT updated
    }
```

---

# PHẦN 5. ĐẶC TẢ CÁC USE CASE CHÍNH CỦA HỆ THỐNG

### 5.1. Các tác nhân (Actors)

| Tác nhân | Vai trò & Phạm vi quyền hạn |
| :--- | :--- |
| **Khách vãng lai (Guest)** | Truy cập không cần đăng nhập; xem/tìm kiếm sản phẩm, thiết lập số đo & sổ địa chỉ tạm, chat AI Stylist, thử đồ AI, đặt hàng Checkout (gắn phiên cookie `forme_sid`, dữ liệu AI lưu TTL 24h). |
| **Thành viên (Member)** | Kế thừa toàn bộ quyền Guest; đăng ký/xác thực OTP email qua **Amazon Cognito**, thiết lập hồ sơ onboarding (`ProfileSetup`), quên/đặt lại/đổi mật khẩu, tự động gộp phiên khách (`mergeSession`), lưu lịch sử thử đồ 30 ngày, theo dõi/xác nhận thanh toán/hủy đơn. |
| **Quản trị viên / Người bán (Admin)** | Xem thống kê tổng quan (`/api/admin/overview`), **đăng bán sản phẩm mới** (`/api/admin/products`), điều chỉnh tồn kho từng size (`/api/admin/inventory`), xem và cập nhật trạng thái vận đơn toàn hệ thống (`/api/admin/orders`, `/api/orders/:id/status`). |
| **External Services (Cognito / AI / LLM)** | **Amazon Cognito** (OTP/JWT), **AI Vision FastAPI Service** (`CatVTON` / `HR-VITON` / `VITON-HD`), **Gemini / OpenAI API** (hỗ trợ tư vấn AI Stylist). |

---

### 5.2. Sơ đồ Use Case Tổng quan (`UC01 – UC11`)

```mermaid
flowchart LR
    Guest(["Khách vãng lai (Guest)"])
    Member(["Thành viên (Member)"])
    Admin(["Quản trị viên / Người bán (Admin)"])
    EXT(["External Services: Cognito / AI / LLM"])

    subgraph FORME["Hệ thống FORME° Studio (SOA v1.0.0)"]
        UC01["UC01: Xem, tìm kiếm & lọc sản phẩm"]
        UC02["UC02: Đăng ký/OTP Cognito, Đăng nhập & Gộp phiên"]
        UC03["UC03: Hồ sơ vóc dáng & Sổ địa chỉ"]
        UC04["UC04: Tư vấn AI Stylist & Layering"]
        UC05["UC05: Chụp/Tải ảnh & Chuẩn bị ảnh (Bước 1)"]
        UC06["UC06: Thử đồ ảo AI 202 Async & Cache (Bước 2)"]
        UC07["UC07: Lưu & Khôi phục lịch sử phối đồ"]
        UC08["UC08: Quản lý giỏ hàng (Lẻ / Cả bộ)"]
        UC09["UC09: Thanh toán Checkout, Theo dõi & Hủy đơn"]
        UC10["UC10: Đăng bán sản phẩm & Cập nhật tồn kho"]
        UC11["UC11: Thống kê tổng quan & Quản lý vận đơn"]
    end

    Guest --> UC01
    Guest --> UC02
    Guest --> UC03
    Guest --> UC04
    Guest --> UC05
    Guest --> UC06
    Guest --> UC08
    Guest --> UC09

    Member -.->|Kế thừa| Guest
    Member --> UC07

    Admin -.->|Kế thừa| Member
    Admin --> UC10
    Admin --> UC11

    UC02 --> EXT
    UC04 --> EXT
    UC05 --> EXT
    UC06 --> EXT
```

---

### 5.3. Bảng đặc tả chi tiết 11 Use Case chính

| Mã UC | Tên Use Case & Tác nhân | Điều kiện tiên quyết (Pre) & Kết quả (Post) | Luồng xử lý chính (Main Flow) | Luồng rẽ nhánh / Ngoại lệ (Alt / Exception Flows) | Endpoint API đảm nhiệm |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **UC01** | **Xem, tìm kiếm & lọc sản phẩm**<br>*(Guest, Member)* | • **Pre:** Hệ thống nạp danh mục từ `products` & `inventory`.<br>• **Post:** Trả danh sách sản phẩm kèm `score`, `match`, `recommendedSize`, `sold`, `stock`. | 1. Chọn bộ lọc (danh mục, tông da, dịp mặc, sắp xếp) hoặc nhập từ khóa.<br>2. `parseIntent()` & `ranked()` chấm điểm tương thích.<br>3. Hiển thị thẻ sản phẩm & bảng size có tồn kho thực. | • **E1:** Không khớp trả mảng rỗng.<br>• **E2:** Tab `Set AI` ghép cặp `1 Áo + 1 Quần/Váy` theo ngân sách. | `GET /api/products`<br>`GET /api/products/:id`<br>`GET /api/products/:id/image`<br>`POST /api/search`<br>`GET /api/recommendations` |
| **UC02** | **Đăng ký/OTP Cognito, Đăng nhập & Gộp phiên**<br>*(Guest, Member, Cognito)* | • **Pre:** Đang có phiên khách `g:<uuid>`.<br>• **Post:** Xác thực thành công (OTP/JWT hoặc `scrypt`), xoay vòng cookie `forme_sid` và gọi `mergeSession()`. | 1. Đăng ký tài khoản → Cognito gửi mã OTP 6 số tới email.<br>2. Nhập mã tại `POST /api/auth/confirm-email`.<br>3. Đăng nhập (`InitiateAuth` + `aws-jwt-verify`) → gộp giỏ hàng, địa chỉ, hồ sơ, hội thoại, đơn hàng & lịch sử thử đồ. | • **A1:** Quên/đặt lại/đổi mật khẩu qua `/api/auth/{forgot,reset,change}-password`.<br>• **E1 (`403 EMAIL_NOT_VERIFIED`):** Tự chuyển sang màn nhập OTP.<br>• **E2 (`409 EMAIL_EXISTS` / `401` / `429`).** | `GET /api/session`<br>`POST /api/auth/register`<br>`POST /api/auth/confirm-email`<br>`POST /api/auth/resend-code`<br>`POST /api/auth/login`<br>`POST /api/auth/logout`<br>`POST /api/auth/{forgot,reset,change}-password` |
| **UC03** | **Hồ sơ vóc dáng (Onboarding) & Sổ địa chỉ**<br>*(Guest, Member)* | • **Pre:** Đã có phiên làm việc.<br>• **Post:** Lưu hồ sơ (`profileVersion++`) hoặc bỏ qua onboarding; lưu tối đa 10 địa chỉ nhận hàng. | 1. Sau đăng ký lần đầu vào `/onboarding/profile` (`ProfileSetup`), nhập chiều cao, cân nặng, tông da, phong cách, dáng mặt (hoặc bấm *"Để sau"*).<br>2. Quản lý sổ địa chỉ (mặc định Nhà riêng/Văn phòng) tại `Account.jsx` hoặc khi Checkout. | • **E1 (`422 INVALID_PROFILE` / `INVALID_ADDRESS`):** Chặn giá trị ngoài ngưỡng sinh học hoặc thiếu SĐT/địa chỉ. | `GET/PUT /api/profile`<br>`POST /api/profile/skip`<br>`GET/PUT /api/addresses` |
| **UC04** | **Tư vấn AI Stylist & Chuẩn hóa Layer**<br>*(Guest, Member, LLM)* | • **Pre:** Tin nhắn 1–500 ký tự, không có chat đang chạy.<br>• **Post:** Trả lời tư vấn kèm thẻ sản phẩm thật và nút *"Phối cả set này"*. | 1. Gửi câu hỏi tiếng Việt.<br>2. `rules.mjs` lọc sản phẩm còn kho & tính size; `llm.mjs` gọi Gemini/OpenAI trả JSON hợp lệ.<br>3. Bấm *"Phối cả set này"* → `validate-outfit` sắp lớp `bottom → top → dress → outer` & tính combo 5%. | • **A1:** Không có API key hoặc timeout → fallback `rules.mjs`.<br>• **E1 (`409 CHAT_BUSY` / `429 RATE_LIMIT` / `422 INVALID_OUTFIT`).** | `POST /api/chat`<br>`GET /api/conversations/:id`<br>`POST /api/stylist/validate-outfit` |
| **UC05** | **Chụp/Tải ảnh & Chuẩn bị ảnh (Bước 1)**<br>*(Guest, Member, AI Service)* | • **Pre:** Ảnh PNG/JPG/WebP `>= 200×200 px`, `<= 10 MB`.<br>• **Post:** Trả ảnh chuẩn `768×1024`, xác nhận `framing` (`full_body`/`half_body`) và `supportedSlots`. | 1. Tải ảnh hoặc chụp bằng Camera Silhouette Guide (đo sáng, đếm ngược `3s/5s`), chọn `keepBackground`.<br>2. Gateway kiểm tra kích thước & gọi FastAPI Bước 1.<br>3. `SegFormer-B2-Clothes` (CatVTON) hoặc `DWPose/OpenPose + LIP20` kiểm tra đúng 1 người, rõ mặt. | • **E1 (`400`/`422`):** Ảnh mờ, thiếu mặt/hông, > 1 người.<br>• **E2 (`503 VTON_UNAVAILABLE`):** AI service tắt (không trả ảnh giả). | `GET /api/ai/status`<br>`POST /api/ai/validate-and-matting`<br>`POST /api/media`<br>`GET/DELETE /api/media/:id` |
| **UC06** | **Thử đồ ảo AI `202` Async & Cache SHA-256 (Bước 2)**<br>*(Guest, Member, AI Service)* | • **Pre:** Đã có ảnh từ Bước 1 và chọn 1–3 món (CatVTON) hoặc 1 áo (HR-VITON/VITON-HD).<br>• **Post:** Trả ảnh `768×1024` (Cache Hit `200` hoặc Async `202` + polling) và thanh kéo Before/After. | 1. Chọn đồ theo 4 slot.<br>2. Gateway tính `cacheKey` SHA-256; nếu miss, đẩy vào hàng đợi `aiTail` (`202 Accepted` + `jobId`).<br>3. Client polling `GET /api/jobs/:id`; AI service suy luận theo thứ tự lớp.<br>4. Trả `imageUrl` & `jobId` hiển thị Before/After `clip-path`. | • **A1 (Cache Hit):** Trả ngay `200 OK` (`cached: true`).<br>• **E1 (`429 AI_QUEUE_FULL` / `AI_QUOTA`).**<br>• **E2 (`503 VTON_VERSION_MISMATCH`):** Model đổi giữa chừng. | `POST /api/ai/try-on`<br>`POST /api/try-ons`, `POST /api/avatars`<br>`GET /api/jobs/:id` |
| **UC07** | **Lưu & Khôi phục lịch sử phối đồ**<br>*(Guest, Member)* | • **Pre:** Job try-on trạng thái `completed`.<br>• **Post:** `saved = true`, gia hạn TTL 30 ngày cho Member; mở lại được ảnh & toàn bộ slot. | 1. Bấm Bookmark *"Lưu kết quả"* (`PATCH /api/try-ons/:id`).<br>2. Mở *"Lịch sử phối đồ"* hoặc `/account` bấm vào look để nạp `/fitting-room?look=<jobId>`. | • **E1 (`404 NOT_FOUND`):** Lượt thử hết hạn TTL hoặc thuộc `owner` khác (chống IDOR). | `PATCH /api/try-ons/:id`<br>`GET /api/try-ons`<br>`GET /api/jobs/:id` |
| **UC08** | **Quản lý giỏ hàng (Lẻ & Trọn bộ)**<br>*(Guest, Member)* | • **Pre:** Tồn kho `inventory` của `(productId, size) > 0`.<br>• **Post:** Cập nhật `states.cart` và tổng tiền nguyên tử. | 1. Thêm lẻ từ Cửa hàng hoặc bấm *"Thêm cả bộ"* từ Phòng thử đồ.<br>2. Gateway kiểm tra toàn bộ mảng `items` trước khi ghi (không lưu nửa chừng nếu 1 món hết hàng). | • **E1 (`422 INVALID_CART`):** Vượt quá số lượng trong bảng `inventory`. | `GET /api/cart`<br>`POST/PATCH/DELETE /api/cart/items` |
| **UC09** | **Thanh toán Checkout, Theo dõi & Hủy đơn (`v1 → v2`)**<br>*(Guest, Member)* | • **Pre:** Giỏ hàng (hoặc `items`) hợp lệ, đủ tồn kho, SĐT & địa chỉ hợp lệ.<br>• **Post:** Tạo đơn trong `orders`, trừ tồn kho nguyên tử, áp giảm 5% combo, gắn `tryOnJobId`. | 1. Chọn *"Thanh toán"* (`Checkout.jsx` hoặc drawer Giỏ hàng), chọn địa chỉ & phương thức (`cod`/`bank_transfer`/`momo`/`card`).<br>2. `POST /api/orders` trừ kho & xóa giỏ, trả `201` + `Location` + mã VietQR nếu chuyển khoản/MoMo.<br>3. Theo dõi đơn, xác nhận thanh toán, xác nhận đã nhận hàng hoặc hủy đơn (`PATCH /api/orders/:id/cancel`) để hoàn kho. | • **E1 (`422`):** Giỏ rỗng, SĐT sai, hết kho.<br>• **E2 (`409`):** Đơn đã thanh toán hoặc đã giao không thể hủy.<br>• **E3 (`404`):** Chặn IDOR xem/hủy đơn người khác trên `v1` & `v2`. | `POST /api/orders`<br>`GET /api/orders(/:id)`<br>`GET /api/v1/orders(/:id)`<br>`GET /api/v2/orders(/:id)`<br>`POST /api/orders/:id/payment`<br>`PATCH /api/orders/:id/cancel` |
| **UC10** | **Quản trị sản phẩm & Cập nhật tồn kho**<br>*(Admin)* | • **Pre:** Đăng nhập `role: 'admin'`.<br>• **Post:** Lưu/cập nhật sản phẩm (`products` + ảnh WebP/PNG trên Supabase Storage hoặc `frontend/public/images/`) và đồng bộ `inventory`. | 1. Tại `Account.jsx`, bấm **Thêm sản phẩm mới** hoặc **Sửa** (`AddProductDialog`), chọn ảnh/URL, chỉnh mã/tên/giá/màu/dịp mặc.<br>2. Tại mục *"Sản phẩm và tồn kho"*, sửa số lượng hoặc bấm `+10` (`PATCH /api/admin/inventory`). | • **E1 (`403 FORBIDDEN`):** Chặn Guest/Member thường.<br>• **E2 (`409 PRODUCT_EXISTS` / `422 INVALID_PRODUCT` / `INVALID_INVENTORY`).** | `POST /api/admin/products`<br>`PATCH /api/admin/products/:id`<br>`PATCH /api/admin/inventory` |
| **UC11** | **Thống kê tổng quan & Quản lý vận đơn**<br>*(Admin)* | • **Pre:** Đăng nhập tài khoản `role: 'admin'`.<br>• **Post:** Hiển thị số liệu hệ thống và chuyển trạng thái vận đơn `confirmed → shipped → delivered`. | 1. Mở `Account.jsx`, xem bảng Quản trị demo (`GET /api/admin/overview`).<br>2. Duyệt danh sách *"Quản lý vận đơn (Admin)"* có phân trang và chuyển trạng thái giao hàng. | • **E1 (`403 FORBIDDEN`):** Chặn mọi tài khoản không phải `admin`. | `GET /api/admin/overview`<br>`GET /api/admin/orders`<br>`PATCH /api/orders/:id/status` |

---

### 5.4. Biểu đồ Tuần tự (Sequence Diagrams) cho các Use Case Cốt lõi

#### A. Biểu đồ Tuần tự 1: Tư vấn AI Stylist ➔ Chuẩn hóa Layer + Combo 5% ➔ Phòng Phối Đồ (UC04)

```mermaid
sequenceDiagram
    autonumber
    actor U as Người dùng (Client UI)
    participant GW as API Gateway (stylist.routes.mjs)
    participant ST as Stylist Service (rules.mjs + llm.mjs)
    participant DB as DB Store (PostgreSQL / SQLite)
    participant LLM as Gemini / OpenAI API

    U->>GW: POST /api/chat { message: "Phối set đi làm dưới 1,2 triệu" }
    GW->>GW: Kiểm tra Origin, Cookie Session, Rate-limit & Khóa chatBusy
    GW->>DB: Đọc state(owner) + loadCatalog(store) (tồn kho thực)
    GW->>ST: answer(message, profile, history, catalog) + narrate(...)
    alt Có GEMINI_API_KEY / OPENAI_API_KEY hợp lệ
        ST->>LLM: Yêu cầu JSON { reply, productIds } (Timeout 9s)
        LLM-->>ST: productIds hợp lệ từ catalog + lời tư vấn tiếng Việt
    else Không có khóa hoặc lỗi/quota
        ST-->>ST: Fallback về kết quả & câu trả lời từ rules.mjs
    end
    GW->>DB: Lưu tin nhắn mới vào states.messages (tối đa 40 tin)
    GW-->>U: 200 OK { conversationId, messages }
    U->>U: Bấm "Phối cả set này" -> /fitting-room?items=id1,id2
    U->>GW: POST /api/stylist/validate-outfit { productIds: [id1, id2] }
    GW-->>U: 200 OK { orderedItems: [bottom, top, outer], notifications, pricing (combo -5%) }
```

#### B. Biểu đồ Tuần tự 2: Phối đồ AI `CatVTON/HR-VITON` (`202 Async` + Cache SHA-256) ➔ Checkout (`UC05, UC06, UC09`)

```mermaid
sequenceDiagram
    autonumber
    actor U as Người dùng (Fitting & Checkout UI)
    participant GW as API Gateway (ai-vision & catalog-cart)
    participant DB as DB Store (jobs, media, orders, inventory)
    participant AI as AI Microservice (FastAPI :5001)

    Note over U,AI: BƯỚC 1: KIỂM TRA KHUNG HÌNH & CHUẨN BỊ ẢNH (768×1024)
    U->>GW: POST /api/ai/validate-and-matting { image, keepBackground }
    GW->>AI: POST /api/ai/validate-and-matting
    AI->>AI: SegFormer-B2-Clothes (hoặc DWPose+LIP20) kiểm tra 1 người, rõ mặt, framing
    AI-->>GW: 200 OK { success: true, image (768x1024), framing, supportedSlots, engine }
    GW-->>U: Hiển thị ảnh Bước 1 & kích hoạt slot hợp lệ

    Note over U,AI: BƯỚC 2: PHỐI ĐỒ ĐA TẦNG (202 ASYNC) & CACHE SHA-256
    U->>GW: POST /api/ai/try-on { personImage, items (1-3 món), framing }
    GW->>GW: Đọc slot từ catalog (không tin client) & tính cacheKey SHA-256
    GW->>DB: Kiểm tra cache trong bảng jobs & media
    alt Cache Hit (trùng khóa trong 24h)
        DB-->>GW: Trả job & ảnh PNG đã lưu
        GW-->>U: 200 OK { cached: true, imageUrl, jobId }
    else Cache Miss (chạy hàng đợi bất đồng bộ)
        GW->>DB: Ghi job status='queued' & trừ daily usage
        GW-->>U: 202 Accepted { status: 'queued', jobId }
        GW->>AI: POST /api/ai/try-on { person_image, garments (bottom->dress->top->outer) }
        AI->>AI: CatVTON / HR-VITON suy luận & kiểm khớp modelVersion
        AI-->>GW: 200 OK { image (768x1024 PNG), engine, modelVersion, warnings }
        GW->>DB: Lưu PNG vào media (TTL 24h) & cập nhật job completed
        U->>GW: Polling GET /api/jobs/:jobId
        GW-->>U: 200 OK { status: 'completed', imageUrl, jobId }
    end

    Note over U,DB: BƯỚC 3: LƯU LỊCH SỬ & THANH TOÁN CHECKOUT (TRỪ TỒN KHO NGUYÊN TỬ)
    U->>GW: POST /api/orders { shippingInfo, paymentMethod, tryOnJobId }
    GW->>DB: Transaction: kiểm tra & trừ inventory, tính combo 5%, tạo order, xóa giỏ
    GW-->>U: 201 Created + Location: /api/orders/:id
```

---

### 5.5. Bố cục Slide Thuyết trình Bảo vệ (Tuần 15)

* **Slide 1–2 — Kiến trúc SOA & Kết quả Mở rộng vượt MVP:** Giới thiệu 5 phân hệ SOA + FastAPI AI Microservice + Amazon Cognito + Dual DB PostgreSQL/SQLite (10 bảng đồng bộ), hoàn thiện **42 paths / 48 operations** OpenAPI 3.0.3 và **11 Use Cases**.
* **Slide 3–5 — Bằng chứng Chất lượng (Testing, Load Test & AI Benchmark):**
  * **Test & Coverage (`Test_Report.md`):** Node **53/53 PASS** (**83.16% line / 81.37% branch**), Python AI **42/42 PASS**, HR-VITON **18/18 PASS**, Resilience **7/7 PASS**, Security **9/9 PASS**.
  * **Performance (`Performance_Evidence.md`):** **183.402 requests**, 0% lỗi ở 10–50 VUs; Polling Backoff giảm **82,19%** lượt GET; HR-VITON đạt **SSIM 0.8629**.
* **Slide 6–7 — Bảo mật Đa lớp & Anti-IDOR (`Security_Review.md`):** Amazon Cognito OTP/JWT (`aws-jwt-verify`), `scrypt`, Cookie `HttpOnly` + SHA-256 session, CSRF `Origin`, RBAC, cách ly `owner` chống IDOR (`404`), Privacy TTL 24h (`sweep()`) & Ma trận rủi ro `R1–R6`.
* **Slide 8–10 — API Lifecycle (`v1 → v2`), Model Lifecycle & DX (`Lifecycle_Plan.md`, `API_Quickstart_DX.md`):** Demo live `GET /api/v1/orders` (`Deprecation`/`Sunset`/`Link`) → `GET /api/v2/orders`, vòng đời 3 thế hệ AI (`VITON-HD → HR-VITON → CatVTON`), Quickstart `< 5 phút` & Postman Collection.
* **Slide 11–12 — Tổng kết, Git Contributions & Demo Trực tiếp:** 152 commits / 41 PRs, hạn chế còn lại & kịch bản Demo Tuần 15.

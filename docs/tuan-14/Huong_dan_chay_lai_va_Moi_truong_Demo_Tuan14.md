# HƯỚNG DẪN CHẠY LẠI, OPENAPI & MÔI TRƯỜNG DEMO TUẦN 14

**Dự án:** FORME° Studio — Hệ thống Thương mại Điện tử Thời trang SOA + AI Stylist & Virtual Try-On  
**Phạm vi:** Tuần 14 — Technical Evaluation (`SOA-report-T14.pdf` Mục A.4, B.3, B.5 & C)  
**Repository:** `https://github.com/DaiTaTuong/Clothing_Online`

---

## 1. YÊU CẦU MÔI TRƯỜNG & CÀI ĐẶT TÁI HIỆN

* **Node.js:** `>= 24` (`npm.cmd ci`)
* **Database:** PostgreSQL (**Supabase Session Pooler** hoặc **Docker local** `docker compose up -d`), hoặc SQLite tách riêng cho diễn tập/kiểm thử.
* **Python (tùy chọn khi chạy AI Vision Microservice):** Python 3.11 / 3.12 (`.venv` hoặc `.venv-ai`).

### Bước 1: Cấu hình `.env` & Khởi tạo Database (`7 bảng`)
```powershell
cp .env.example .env
# Điền DATABASE_URL (PostgreSQL Supabase hoặc postgres://group8:12345678@127.0.0.1:5432/forme_studio)

# Tạo 7 bảng (accounts, sessions, states, media, jobs, usage, orders) và nạp dữ liệu mẫu
npm.cmd run db:seed
```
* **Tài khoản mẫu sau khi seed:**
  * **Admin:** `studio@forme.demo` / `FormeStudio2026!`
  * **Member:** `member@forme.demo` / `FormeMember2026!`

### Bước 2: Chạy kiểm thử, Build & Khởi động hệ thống
```powershell
# Chạy toàn bộ automated tests Backend
npm.cmd test

# Xuất OpenAPI 3.0.3 (27 paths) & Build Frontend
npm.cmd run openapi:export
npm.cmd run build

# Khởi động Gateway + Frontend (mặc định http://127.0.0.1:5173)
npm.cmd run dev
```
* **Web App:** `http://127.0.0.1:5173`
* **Swagger UI (tương tác trực tiếp, bật sẵn `withCredentials: true`):** `http://127.0.0.1:5173/api/docs`
* **OpenAPI JSON 3.0.3:** `http://127.0.0.1:5173/api/openapi.json` (file tĩnh: `docs/api/openapi.json`)

*(Nếu bật thêm AI Vision Microservice local bằng HR-VITON CPU hoặc CatVTON GPU ở cổng 5001):*
```powershell
$env:VTON_ENGINE='hr-viton'   # hoặc 'catvton' trên máy GPU
$env:VITON_DEVICE='cpu'       # hoặc 'auto'
$env:AI_PORT='5001'
npm.cmd run ai
```

---

## 2. HỢP ĐỒNG OPENAPI & 5 LUỒNG KIỂM THỬ TRÊN SWAGGER UI

Hệ thống hợp nhất 5 đặc tả phân hệ (`01-identity-profile.json` → `05-ai-vision.json`) + `common-schemas.json` thành `docs/api/openapi.json` (**27 paths**):

1. **Luồng 1 — Health, OpenAPI, Auth & RBAC (Doãn Duy Lợi):**
   * `GET /api/health` (`200`) → `POST /api/auth/login` (`member@forme.demo`) → `PUT /api/profile` (gửi `height: 250` nhận `422 INVALID_PROFILE`, sửa `165` nhận `200 OK`) → `GET /api/admin/overview` (Member nhận `403 FORBIDDEN`, đăng nhập Admin `studio@forme.demo` nhận `200 OK`).
2. **Luồng 2 — Catalog, Search, Cart & Checkout Orders (Nguyễn Xuân Tường):**
   * `GET /api/products?page=1&limit=6` (`200`) → `GET /api/products/khong-ton-tai` (`404 NOT_FOUND`) → `POST /api/cart/items` (`200` / vượt tồn kho `422 INVALID_CART`) → `POST /api/orders` (`201 Created` + header `Location`, giảm combo 5%, xóa giỏ nguyên tử) → `GET /api/orders`.
3. **Luồng 3 — AI Stylist & Layering (Hoàng Lâm Tùng):**
   * `POST /api/stylist/validate-outfit` với `["navy-blazer", "blue-jeans", "black-trouser", "sage-tee"]` → loại bỏ xung đột `blue-jeans`, trả `orderedItems` (`bottom → top → outer`) và `notifications`.
   * `POST /api/chat` với `{"message": "Phối set đi làm dưới 1,2 triệu", "page": "shop"}` → trả tư vấn kèm danh sách sản phẩm thật trong kho.
4. **Luồng 4 — Media & Async Try-On Jobs (Nguyễn Phúc Thành):**
   * `POST /api/try-ons` → trả ngay **`202 Accepted`** + `jobId` → poll `GET /api/jobs/{id}` tới `completed` → `PATCH /api/try-ons/{id}` lưu 30 ngày → `GET /api/try-ons`.
5. **Luồng 5 — AI Vision 2 Bước & Cache SHA-256 (An Đức Minh Trí):**
   * `POST /api/ai/validate-and-matting` (ảnh 1×1 px hoặc thiếu mặt/nhiều người trả `400/422` tiếng Việt; ảnh hợp lệ trả `768×1024`) → `POST /api/ai/try-on` (lần 1 `cached: false`, lần 2 `cached: true`).

---

## 3. KỊCH BẢN DEMO TRỰC TIẾP (6 PHÚT) & PHƯƠNG ÁN DỰ PHÒNG

### 3.1. Luồng Demo E2E hoàn chỉnh trên Web + DB thật
| Thời gian | Thao tác | Kết quả cần chỉ ra |
| :---: | :--- | :--- |
| 0:00–1:00 | Đăng nhập demo, kiểm tra giỏ trống, tìm `áo dệt kim đi làm cho da ngăm dưới 500k` | Có phiên người dùng, tìm thấy **Áo dệt kim Rosé** (`459.000 ₫`) |
| 1:00–2:15 | Mở AI Stylist nhập `Phối set đi làm dưới 1,2 triệu` → bấm **Phối cả set này** → chọn size M | Gợi ý Rosé + Jeans Indigo (`1.038.000 ₫`), mở Phòng thử đồ |
| 2:15–3:30 | Chạy Bước 1 & Bước 2 Try-On (hoặc mở minh chứng GPU nếu demo trên máy CPU) | Tách khung chuẩn, giữ nền gốc, thanh kéo Before/After, cache SHA-256 |
| 3:30–5:00 | Bấm **Mua ngay cả bộ** → Checkout → điền giao hàng & đặt **COD** | Tự giảm combo 5% (`986.100 ₫`), hiện mã đơn, giỏ về 0, kiểm tra bảng `orders` |
| 5:00–6:00 | Mở **Tài khoản** kiểm tra lại đơn & chạy `npm.cmd test` trên terminal | Đơn giữ nguyên sau F5, automated tests xanh |

### 3.2. Khôi phục dữ liệu mẫu & Phương án dự phòng sự cố
* **Khôi phục nhanh dữ liệu mẫu:**
  * Với PostgreSQL dùng chung: chạy `npm.cmd run db:seed` (tạo lại tài khoản mẫu & schema nếu cần), hoặc dùng file SQLite riêng khi diễn tập để không làm bẩn dữ liệu nhóm:
    ```powershell
    $env:DATABASE_URL='.runtime/forme-demo-e2e.sqlite'
    $env:DEMO_ADMIN='1'
    npm.cmd run dev
    ```
* **Dự phòng khi mất mạng hoặc máy demo không có GPU:**
  * **AI Stylist:** Khi mất kết nối/hết quota Gemini API, `llm.mjs` tự động fallback sang `rules.mjs` để tiếp tục tư vấn từ danh mục thật.
  * **AI Vision:** Nếu máy demo không có GPU cho CatVTON, có thể chuyển sang `VTON_ENGINE=hr-viton` chạy CPU (~2–3 giây/ảnh cho 1 áo), hoặc chạy demo nghiệp vụ đầy đủ + trình bày kết quả AI bằng ảnh mẫu đã sinh sẵn trong `docs/tuan-14/evidence/` và `docs/tuan-14/evidence/ai-vision/`.

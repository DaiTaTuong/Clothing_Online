# FORME° Studio — Hệ thống Thương mại Điện tử Thời trang SOA + AI Stylist & Virtual Try-On

Dự án thực hành môn **Service-Oriented Architecture (SOA)** xây dựng hệ thống thương mại điện tử thời trang cá nhân hóa tích hợp **AI Stylist**, **Virtual Try-On 2 bước** (`CatVTON` / `VITON-HD`) và **Checkout / Quản lý đơn hàng**.

- **Frontend:** React 19 + Vite 7 (`frontend/`)
- **Backend API Gateway (5 SOA routers):** Node.js 24+ (`backend/src/server.mjs`, `backend/src/routes/`)
- **Database:** PostgreSQL (Supabase / Docker Compose) cho môi trường chạy thật; SQLite `:memory:` cho automated test nhanh (`backend/src/platform/store.mjs`)
- **AI Microservice:** Python FastAPI (`ai-service/app.py`) hỗ trợ **CatVTON** (mặc định, hỗ trợ áo trong, áo khoác, quần/váy, đầm — tối đa 3 món/lượt), **VITON-HD** (pretrained, 1 áo thân trên) và **HR-VITON** (nhóm tự train trên Kaggle, 1 áo thân trên — xem `models/HR-VITON/README.md`).

---

## 1. Yêu cầu môi trường & Cài đặt

- **Node.js:** phiên bản **24 trở lên**
- **Python (tùy chọn cho AI Try-On):** Python 3.11/3.12 + `.venv` (khuyến nghị GPU NVIDIA CUDA ≥ 6GB VRAM cho CatVTON)
- **PostgreSQL:** Supabase Session Pooler hoặc `docker compose up -d`

### Bước 1: Cài đặt dependencies & cấu hình `.env`
```powershell
npm.cmd ci
Copy-Item .env.example .env
```
Cập nhật `DATABASE_URL` (PostgreSQL/Supabase hoặc `.runtime/forme.sqlite` khi test cục bộ) và `AI_SERVICE_URL=http://127.0.0.1:5001` trong `.env`.

### Bước 2: Khởi tạo Database & Seed dữ liệu mẫu
```powershell
# (Tùy chọn) Chạy PostgreSQL local bằng Docker
docker compose up -d

# Tạo đủ 10 bảng (accounts, sessions, cognito_sessions, states, media, jobs, usage, orders, inventory, products) và seed tài khoản mẫu
npm.cmd run db:seed
```

### Bước 3: Khởi động Backend + Frontend
```powershell
# Chế độ phát triển (Vite + Backend Gateway)
npm.cmd run dev

# Hoặc chạy bản build production
npm.cmd run build

npm.cmd start
```
Mở trình duyệt tại:
- **Website:** `http://127.0.0.1:5173`
- **Swagger UI (OpenAPI 3.0.3):** `http://127.0.0.1:5173/api/docs`
- **OpenAPI JSON hợp nhất:** `http://127.0.0.1:5173/api/openapi.json`

### Bước 4: Khởi động AI Try-On Microservice (cổng 5001)
```powershell
# Cài đặt thư viện Python vào .venv (lần đầu)
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt

# Chạy AI Microservice. Mặc định VTON_ENGINE=catvton (thế hệ 3, hiện hành);
# hr-viton (thế hệ 2) và viton-hd (thế hệ 1) là bản cũ, chọn lại được để rollback/so sánh.
.venv\Scripts\python.exe ai-service/app.py
```
Kiểm tra trạng thái AI service tại `http://127.0.0.1:5001/health`. Trọng số model nằm trong `.runtime/vton-models/` (CatVTON) hoặc `models/VITON-HD/checkpoints/` (VITON-HD), `models/HR-VITON/checkpoints/` (HR-VITON) và không lưu trên Git.

**Chạy trên GPU AMD (ROCm, ví dụ RX 9060 XT 16 GB).** PyTorch bản ROCm dùng chung API `torch.cuda`, nên code không đổi; chỉ cần một venv riêng cài torch ROCm và trỏ `AI_PYTHON` tới nó (đặt trong `.env` hoặc biến môi trường):
```powershell
$env:AI_PYTHON = "F:\hrviton-amd\venv\Scripts\python.exe"   # venv có torch ROCm + requirements.txt
$env:CATVTON_MODEL_DIR = "F:\vton-models"                  # trọng số CatVTON ở ổ còn trống
.venv\Scripts\python.exe ai-service/app.py                 # tự chạy lại bằng AI_PYTHON
```
`/health` báo `accelerator` (tên GPU + phiên bản ROCm/CUDA). Hai tùy chọn tự chọn theo phần cứng: `CATVTON_OFFLOAD=auto` giữ VAE/UNet trên GPU khi VRAM ≥ 10 GB (card 6 GB vẫn chuyển qua lại CPU); `CATVTON_ATTENTION_CHUNK=auto` chia attention thành khúc 1024 query (matmul + softmax) khi PyTorch không có kernel attention tiết kiệm bộ nhớ (trường hợp ROCm trên Windows), tránh lỗi đòi cấp phát ~36 GiB. Đo trên RX 9060 XT (20 bước DPM++, 768×1024): một món ~43 giây, bộ 2 món ~88 giây khi model đã nạp; lần đầu thêm ~50 giây do MIOpen dò thuật toán; VRAM đỉnh 3,7 GB.

### Bước 5 (tùy chọn): Deploy lên Vercel, AI chạy trên máy có GPU qua tunnel
Vercel chạy frontend (CDN) và gateway (`api/index.mjs`, một Vercel Function cho mọi `/api/*`). AI service vẫn chạy trên máy có GPU và được mở ra Internet bằng tunnel:

```
Trình duyệt ──▶ Vercel (dist/ + /api/*) ──HTTPS + X-AI-Token──▶ tunnel ──▶ 127.0.0.1:5001 (AI service, GPU)
                     │
                     └──▶ Supabase PostgreSQL (phiên, job, ảnh kết quả)
```

1. **Trên máy GPU:** tạo token bí mật, đặt vào `.env` (AI service tự đọc), rồi chạy AI service như Bước 4.
   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # chép kết quả vào AI_SERVICE_TOKEN=...
   .venv\Scripts\python.exe ai-service/app.py
   ```
   Khi có `AI_SERVICE_TOKEN`, mọi request tới AI service (kể cả `/health`) phải mang header `X-AI-Token` đúng, nếu không trả `401`.
2. **Mở tunnel tới cổng 5001** (cài một trong hai công cụ):
   ```powershell
   ngrok http --url=<ten-mien-tinh>.ngrok-free.app 5001   # ngrok: tên miền tĩnh miễn phí, URL không đổi
   cloudflared tunnel --url http://127.0.0.1:5001          # Cloudflare quick tunnel: không cần tài khoản, URL đổi mỗi lần chạy
   ```
3. **Trên Vercel** (Project → Settings → Environment Variables), rồi deploy repo (`vercel.json` đã cấu hình build `dist/`, function và rewrite):

   | Biến | Giá trị |
   |---|---|
   | `DATABASE_URL` | Chuỗi kết nối Supabase, nên dùng **pooler** (cổng `6543`) |
   | `AI_SERVICE_URL` | URL HTTPS của tunnel |
   | `AI_SERVICE_TOKEN` | Cùng token với máy GPU |
   | `AI_TRYON_TIMEOUT_MS` | `280000`: thời gian chờ tối đa của Bước 1, dưới giới hạn 300 s của function |
   | `DEMO_ADMIN` | `0`: không tạo tài khoản admin demo có mật khẩu công khai trong repo |
   | `VTON_ENGINE` | `catvton` |
   | Tùy chọn | `COGNITO_*`, `GEMINI_API_KEY`/`OPENAI_API_KEY`, `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` + `SUPABASE_STORAGE_BUCKET` (admin tải ảnh sản phẩm; Vercel không ghi được ổ đĩa) |

   Đổi biến môi trường trên Vercel chỉ có hiệu lực từ lần deploy kế tiếp; với Cloudflare quick tunnel phải cập nhật `AI_SERVICE_URL` và redeploy mỗi lần URL đổi.

**Cách hoạt động.**
- AI service báo `asyncJobs: true` ở `/health`. Khi đó gateway nộp việc vào `POST /api/ai/validate-and-matting/jobs` hoặc `POST /api/ai/try-on/jobs`, rồi hỏi `GET /api/ai/jobs/{id}`. Không request nào phải chờ GPU, nên tunnel không cắt (Cloudflare cắt request sau khoảng 100 giây, bộ 3 món mất ~143 giây).
- Trên Vercel, gateway không chờ render: nộp job, lưu mã job vào database, và mỗi lần trình duyệt gọi `GET /api/jobs/:id` mới hỏi AI service rồi lưu ảnh. Instance nào trả lời cũng được, và render không bị giới hạn 300 giây của function.
- Job chưa xong sau 15 phút (`AI_JOB_DEADLINE_MS`) được báo `failed` với mã `VTON_TIMEOUT`. AI service giữ kết quả 30 phút và nhận tối đa `AI_MAX_QUEUE` việc cùng lúc.

**Giới hạn.**
- Máy GPU tắt hoặc tunnel đứt thì thử đồ AI trả `503`; các chức năng khác vẫn chạy. Nếu đóng trang và sau 15 phút mới mở lại thì kết quả chưa kịp lưu bị mất.
- GPU xử lý từng việc một. Bước 1 (kiểm tra ảnh) vẫn là một request từ trình duyệt và phải chờ lượt render đang chạy; nếu chờ quá `AI_TRYON_TIMEOUT_MS` thì báo lỗi, bấm lại là được.
- Lần chạy đầu sau khi bật AI service chậm hơn nhiều. Trước khi demo nên chạy thử một bộ.
- Ảnh được thu nhỏ trong trình duyệt (cạnh dài 1600 px, JPEG) để request dưới giới hạn 4,5 MB của Vercel Functions. Giới hạn tốc độ (`rate`) tính riêng cho từng instance.
- Trọng số CatVTON dùng giấy phép CC BY-NC-SA: chỉ dùng phi thương mại.

---

## 2. Lệnh kiểm thử & Xuất tài liệu API

```powershell
# Hợp nhất 5 file OpenAPI spec thành docs/api/openapi.json
npm.cmd run openapi:export

# Chạy toàn bộ automated API & SOA tests
npm.cmd test

# Kiểm tra build production frontend
npm.cmd run build

# Chạy unit tests cho AI Python Microservice (57 test cases; coverage: xem docs/tuan-15/evidence/tests/AI_Python_Tests_Tri.md)
$env:VTON_ENGINE='viton-hd'; .venv\Scripts\python.exe -m unittest discover -s ai-service -p "test_*.py" -q

# Unit tests cho pipeline HR-VITON trên Kaggle và train trên máy (scripts/hrviton, 18 test cases)
.venv\Scripts\python.exe -m unittest discover -s scripts/hrviton -p "test_*.py" -q

# Kiểm tra luồng mua cả bộ từ Phòng thử đồ tới trang Tính tiền (desktop/mobile)
npm.cmd run test:checkout
```

---

## 3. Tài khoản Demo & Kịch bản sử dụng

Kịch bản đã diễn tập, lỗi đã sửa và giới hạn AI trên máy hiện tại: [Kịch bản demo E2E đã kiểm tra (08/12/2026)](docs/tuan-14/Kich_ban_demo_E2E_da_kiem_tra.md). Chạy `npm.cmd run test:e2e` để kiểm tra toàn luồng bằng Chrome với AI giả lập; AI thật cần diễn tập riêng theo tài liệu này.

- **Admin demo:** `studio@forme.demo` / `FormeStudio2026!` (vào được `/api/admin/overview`).
- **Hồ sơ vóc dáng** — Sau khi đăng ký, hoặc đăng nhập lần đầu sau khi xác thực email, người dùng mới đến `/onboarding/profile`. Chọn **Lưu và vào cửa hàng** hoặc **Để sau** để hoàn tất. Có thể chỉnh sửa sau trong **Tài khoản → Hồ sơ vóc dáng**.
- **Quản trị sản phẩm (Admin)** — Đăng nhập bằng tài khoản admin (`studio@forme.demo`) rồi vào **Tài khoản → Quản lý sản phẩm & tồn kho** để bấm **Thêm sản phẩm mới** hoặc **Sửa** từng sản phẩm (`AddProductDialog`), hỗ trợ upload ảnh, nhập URL ảnh ngoài, chọn ảnh tách nền (`garmentImage`) và lưu trực tiếp lên Supabase Storage hoặc `frontend/public/images/` cục bộ.
- Kiểm tra luồng thiết lập hồ sơ trên Chrome bằng `npm.cmd run build` rồi `node scripts/profile-setup-smoke.mjs`, hoặc chạy `npm.cmd test` (`node --test tests/*.test.mjs`) bao gồm kiểm thử CRUD sản phẩm & AI Stylist (`tests/demo.test.mjs`). Kịch bản dùng SQLite tạm trong bộ nhớ.
- **Luồng End-to-End (MVP):**
  1. Tìm kiếm / lọc sản phẩm tại Cửa hàng (`/`), hoặc mở **AI Stylist** hỏi *"phối đồ đi làm cho da ngăm dưới 1 triệu"*.
  2. Bấm **Thử ngay** hoặc **Phối cả set này** để sang **Phòng thử đồ** (`/fitting-room`).
  3. Tải ảnh / chụp camera → **Bước 1: Chuẩn bị ảnh** → chọn áo/quần/đầm → **Bước 2: Thử đồ** → so sánh Before/After, lưu lượt thử hoặc **Thêm cả bộ vào giỏ**.
  4. Mở **Giỏ hàng** → **Tiến hành thanh toán (Checkout)** → nhập thông tin giao hàng, phương thức thanh toán (`COD` / `Chuyển khoản` / `MoMo` / `Thẻ`) → xác nhận đặt hàng (`POST /api/orders`, tự động giảm **5% combo phối set** khi đơn có từ 2 danh mục khác nhau trở lên: `Áo` + `Quần/Váy` hoặc `Đầm`, không cần nhập mã) và xem lại đơn tại `/account`.
  5. Tại Phòng thử đồ, chọn size từng món và bấm **Mua ngay cả bộ (Đi tới Tính tiền)** để thêm đủ bộ vào giỏ rồi chuyển thẳng tới `/checkout`. Trang Tính tiền bao gồm toàn bộ giỏ hiện tại, áp dụng ưu đãi combo và cho đặt hàng COD. Khi đặt hàng, hệ thống trừ tồn kho theo size cho cả sản phẩm mẫu và sản phẩm mới đăng.

---

## 4. Phân công nhóm (5 thành viên) & Tài liệu nộp bài

| Thành viên | Phân hệ phụ trách | OpenAPI Spec |
| :--- | :--- | :--- |
| **Doãn Duy Lợi** | API Gateway, PostgreSQL/Supabase Store, Auth/Session (Amazon Cognito), Profile, TTL Privacy & UI giao diện chung | `docs/api/01-identity-profile.json`, `common-schemas.json` |
| **Nguyễn Xuân Tường** *(Nhóm trưởng)* | Catalog, Search, Cart, Checkout Orders (`POST/GET /api/orders`), Shop UI & Tổng hợp báo cáo | `docs/api/02-catalog-cart.json` |
| **Hoàng Lâm Tùng** | AI Stylist (Rules/LLM Fallback), Layering & Conflict Resolution, Dataset | `docs/api/03-stylist-chat.json` |
| **Nguyễn Phúc Thành** | Media TTL, Async Try-On Jobs (`202 Accepted` + Polling) & Fitting Room UI | `docs/api/04-media-tryon-jobs.json` |
| **An Đức Minh Trí** | AI Vision 2 bước, Gateway Proxy, Cache Hash SHA-256 & FastAPI Microservice | `docs/api/05-ai-vision.json` |

### Danh mục tài liệu trong `docs/`
- Xem hợp đồng OpenAPI 3.0.3 tại `docs/api/openapi.json`.
- **Postman Collection:** `docs/postman/FORME_Studio_API.postman_collection.json`
- **Tuần 12 (Design Review):** `docs/tuan-12/`
- **Tuần 13 (Implementation Review):** `docs/tuan-13/`
- **Tuần 14 (Technical Evaluation — Giai đoạn 1):** `docs/tuan-14/` (`Bao_cao_tien_do_Tuan14.md`, `Noi_dung_Slide_Tuan14.md`, `Bao_cao_phan_he_Loi_Tuan14.md`, `Slide_Tuan14_Khung_co_ban.pptx`)

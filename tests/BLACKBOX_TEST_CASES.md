# Danh sách Test Case Kiểm thử Hộp đen (UC-01 → UC-35)

Bộ test case này được thiết kế từ tài liệu SRS của hệ thống **FORME Studio**, áp dụng 2 kỹ thuật:
1. **Phân hoạch tương đương theo đầu ra (Output-based EP)**: Mỗi UC chia theo từng lớp kết quả đầu ra (`O1`, `O2`, `O3`... tương ứng mã HTTP, mã lỗi `code` hoặc trạng thái nghiệp vụ).
2. **Kiểm thử giá trị biên (BVA)**: Kiểm tra các điểm biên `min - 1`, `min`, `max`, `max + 1` (và kiểu dữ liệu biên/ngoại lệ) theo ràng buộc trong SRS.

Lệnh chạy toàn bộ bộ test:
```powershell
npm run test:blackbox
```

---

## Nhóm 1: Định danh, Xác thực, Hồ sơ & Địa chỉ (`01-identity-profile-address.test.mjs`)

### UC-01: Khởi tạo & khôi phục phiên (`GET /api/health`, `GET /api/session`)
- **O1**: `GET /api/health` → `200 { status: "ok" }`
- **O2**: `GET /api/session` (chưa có cookie) → `200`, `user: null`, cấp cookie `forme_sid` 64 ký tự hex
- **O3**: `GET /api/session` (đã có cookie) → `200`, giữ nguyên cookie và `conversationId`

### UC-02: Đăng ký tài khoản mới (`POST /api/auth/register`)
- **BVA `name` (2–60)**: `1` (`422 INVALID_NAME`), `2` (`201`), `60` (`201`), `61` (`422 INVALID_NAME`)
- **BVA `password` (8–128)**: `7` (`422 INVALID_LOGIN`), `8` (`201`), `128` (`201`), `129` (`422 INVALID_LOGIN`)
- **BVA `email` (≤ 200)**: `200` (`201`), `201` (`422 INVALID_LOGIN`)
- **O4**: Email trùng (không phân biệt hoa/thường & khoảng trắng) → `409 EMAIL_EXISTS`

### UC-03 & UC-05: Xác thực OTP & Quên/đặt lại mật khẩu (`Cognito`)
- **O1** (khi tắt Cognito): Cả 4 endpoint (`confirm-email`, `resend-code`, `forgot-password`, `reset-password`) → `503 COGNITO_NOT_CONFIGURED`
- **O2 + BVA** (khi bật Cognito):
  - `confirm-email`: OTP `5` số (`422 INVALID_CODE`), `7` số (`422 INVALID_CODE`), có chữ (`422 INVALID_CODE`)
  - `resend-code`, `forgot-password`: email sai định dạng → `422 INVALID_EMAIL`
  - `reset-password`: OTP `5`/`7` số, `newPassword` `7`/`129` ký tự → `422 INVALID_RESET`

### UC-04: Đăng nhập & gộp dữ liệu Guest (`POST /api/auth/login`)
- **BVA `password` (8–128)**: `7` (`422`), `8` (`200`), `128` (`200`), `129` (`422`)
- **O3**: Sai mật khẩu → `401 INVALID_LOGIN`
- **O1**: Guest có sẵn sản phẩm trong giỏ → đăng nhập → giỏ được gộp vào tài khoản (`cart.count = 1`)

### UC-06: Đổi mật khẩu (`POST /api/auth/change-password`)
- **O2**: Guest gọi → `401 UNAUTHORIZED`
- **BVA `newPassword` (8–128)**: `7` (`422`), `8` (`200`), `128` (`200`), `129` (`422`)
- **BVA `currentPassword` (8–128)**: `7` (`422`), **`129` (kỳ vọng `422 INVALID_PASSWORD` — ĐANG FAIL, thực tế trả `401`)**
- **O5**: `newPassword === currentPassword` → `422 SAME_PASSWORD`
- **O3**: Sai mật khẩu hiện tại → `401 INVALID_LOGIN`

### UC-07: Đăng xuất (`POST /api/auth/logout`)
- **O3**: `Origin` không hợp lệ (`https://evil.example`) → `403 ORIGIN`
- **O2**: Guest đăng xuất → `200`, cấp cookie Guest mới khác cookie cũ

### UC-08: Hồ sơ vóc dáng (`GET/PUT /api/profile`, `POST /api/profile/skip`)
- **O3**: Guest gọi `/skip` → `401 UNAUTHORIZED`
- **O1 + BVA hợp lệ**:
  - Min: `height=145, weight=40, bust=65, waist=50, hip=70, tone=0` → `200`, `profileVersion` tăng +1, giá trị `gender/style/faceShape` sai được chuẩn hóa về `""`
  - Max: `height=190, weight=100, bust=135, waist=125, hip=145, tone=5` → `200`
  - Gửi lại cùng giá trị → `profileVersion` không tăng
  - Member gọi `/skip` → `200`, `profileSetupPending = false`
- **O2 + BVA lỗi (`422 INVALID_PROFILE`)**: `height` (`144`, `191`, `165.5`), `weight` (`39`, `101`), `bust` (`64`, `136`), `waist` (`49`, `126`), `hip` (`69`, `146`), `tone` (`-1`, `6`)

### UC-09: Sổ địa chỉ (`GET/PUT /api/addresses`)
- **BVA số lượng (0–10)**: `0` (`200`), `10` (`200`, tự chuẩn hóa còn đúng 1 `isDefault`), `11` (`422 INVALID_ADDRESS`)
- **BVA min hợp lệ**: `fullName=2, phone=8, address=5, isDefault=false` → `200` (tự đặt phần tử đầu làm mặc định)
- **BVA min-1 lỗi (`422 INVALID_ADDRESS`)**: `fullName=1`, `phone=7`, `address=4`
- **BVA max+1 lỗi (kỳ vọng `422 INVALID_ADDRESS`)**: **`fullName=81`, `phone=21`, `address=241` — ĐANG FAIL, thực tế backend trả `200` và âm thầm cắt chuỗi**

---

## Nhóm 2: Cửa hàng, Tìm kiếm, Yêu thích, Giỏ hàng & Đơn hàng (`02-catalog-cart-orders.test.mjs`)

### UC-10: Danh mục & chi tiết sản phẩm (`GET /api/products`, `/:id`)
- **BVA**: `page=0` (clamp `1`), `limit=1`, `limit=101` (clamp `100`)
- **O2**: `GET /api/products/rose-knit` → `200`
- **O3**: ID không tồn tại → `404 NOT_FOUND`

### UC-11: Tìm kiếm & gợi ý (`GET /api/recommendations`, `POST /api/search`)
- **O1**: `GET /api/recommendations` → `200`, có kết quả
- **O2**: Từ khóa không khớp (`zzzzqqqq9999`) → `200`, `results: []`
- **BVA**: `q` dài `140` ký tự → `200`

### UC-12: Yêu thích (Client-side `localStorage`)
- **O1 / O2 / O3**: Thêm vào đầu mảng, gỡ khỏi mảng, bắt lỗi `localStorage` im lặng không crash

### UC-13: Giỏ hàng (`/api/cart/items`)
- **BVA số món trong bộ (1–4)**: `0` (`422`), `4` (`200`), `5` (`422`)
- **BVA `quantity`**: `0` (`422`), `1` (`200`), `available` (`200`), `available + 1` (`422`)

### UC-14: Đặt hàng & ưu đãi Combo 5% (`POST /api/orders`)
- **O4**: Giỏ trống → `422 EMPTY_CART`
- **O7**: `paymentMethod: 'crypto'` → `422 INVALID_PAYMENT`
- **O6 BVA (`422 INVALID_SHIPPING`)**: `fullName` (`1`, `81`), `phone` (`8` số, `12` số), `address` (`4`, `241`)
- **O1**: Min hợp lệ + 1 danh mục + `cod` → `201`, `confirmed / unpaid`, `discount = 0`, có header `Location`
- **O2 + O3**: Max hợp lệ (`80`, `11` số, `240`) + 2 danh mục + `momo` → `201`, `pending_payment / processing`, giảm đúng **5%**

### UC-15, UC-16, UC-17, UC-18: Vòng đời đơn hàng
- **UC-15**: `v1` có header `Deprecation: true`; `v2` phân trang BVA (`page=0` → `1`, `limit=51` → `50`); user khác xem → `404`
- **UC-16**: `status: 'bogus'` → `422 INVALID_PAYMENT_STATUS`; `paid` tự đổi `pending_payment → confirmed`; hoàn ngược từ `paid` → `409 ALREADY_PAID`
- **UC-17**: Hủy đơn đã `paid` → `409 CANNOT_CANCEL_PAID`; hủy đơn đã `delivered` → `409 CANNOT_CANCEL`; hủy đơn chưa thanh toán → `200 restocked: true`; hủy lại → `409 ALREADY_CANCELLED`
- **UC-18**: Nhận hàng khi `pending_payment` → `409 INVALID_TRANSITION`; khách tự chuyển `shipped` → `403 FORBIDDEN`; nhận hàng khi `confirmed` → `200 delivered / paid`; thao tác trên đơn đã hủy → `409 ORDER_CANCELLED`

---

## Nhóm 3: AI Stylist, Hội thoại & Phối lớp (`03-stylist-conversations.test.mjs`)

### UC-19: Chat AI Stylist (`POST /api/chat`, `/api/chat/stream`)
- **BVA `message` (1–500)**: `0` / chỉ khoảng trắng / `501` → `422 INVALID_MESSAGE`; `1` / `500` → `200`
- **O2**: `/api/chat/stream` → `200 text/event-stream`, có `event: done`
- **O4 BVA rate-limit (20/60s)**: tin `1..20` (`200`), tin `21` (`429 RATE_LIMIT`)

### UC-20, UC-21, UC-22: Quản lý hội thoại
- Tự tạo 1 hội thoại mặc định; tạo mới khi đang ở hội thoại trống thì tái sử dụng; tạo đến hội thoại thứ 11 vẫn giữ tối đa **10**
- `activate` / `GET` / `DELETE` ID không tồn tại → `404`
- `DELETE` không kèm `?remove=1` → giữ ID, xóa tin nhắn; kèm `?remove=1` → xóa hẳn thread

### UC-23: Kiểm tra xung đột & phối lớp (`POST /api/stylist/validate-outfit`)
- **O3**: Mảng rỗng, không phải mảng, mã SP không tồn tại → `422 INVALID_OUTFIT`
- **O1**: `top + bottom` → sắp xếp `['bottom', 'top']`, `comboApplied: true`
- **O2**: `top + bottom + dress` → `200`, có `notifications`, giữ lại `['dress']`

---

## Nhóm 4: Media, Phòng thử đồ 2D & Thử đồ AI (`04-media-tryon-ai.test.mjs`)

### UC-24: Upload, xem & xóa ảnh (`/api/media`)
- **BVA kích thước**: `63x63` (`422 INVALID_IMAGE`), `64x64` (`201`), `1000x1000` (`201`, resize ≤ `900x900`)
- **O4**: Base64 hỏng → `422 INVALID_IMAGE`
- **O5**: User khác GET/DELETE → `404`
- **O3**: Owner DELETE → `200`, GET lại → `404`

### UC-25 & UC-29: Job 2D & lưu lịch sử (`/api/avatars`, `/api/try-ons`, `/api/jobs/:id`)
- **O3**: Sai `profileVersion` → `409 STALE_PROFILE`
- **O4**: `mode: 'ai'` ở endpoint 2D → `422 PHOTO_REQUIRED`
- **O5**: SP/Job không tồn tại → `404`
- **O1 / O2**: Tạo job `202` → `completed`, gọi lại trùng trả cache cùng `jobId`
- **UC-29**: `PATCH` lưu (`saved: true`), user khác lưu → `404`, `GET /api/try-ons` thấy job đã lưu

### UC-26, UC-27, UC-28: AI Status, Validate & Matting, AI Try-On
- **UC-26**: AI tắt → `200 { ready: false }`; AI bật → `200 { ready: true, engine: 'catvton' }`
- **UC-27 BVA**: `199x199` (`400`), `371x200` (tỷ lệ > `1.85` → `400`), `200x200` (`200`), `370x200` (tỷ lệ = `1.85` → `200`), AI trả ảnh sai size `500x500` → `503 VTON_UNAVAILABLE`
- **UC-28 BVA**: Số món CatVTON `0` (`422 UNSUPPORTED_OUTFIT`), `4` (`422 UNSUPPORTED_OUTFIT`), `framing: 'closeup'` (`422 UNSUPPORTED_FRAMING`), mã SP lạ (`400 INVALID_TRYON`), `1` món (`202` → `completed`), gọi lại → `200 cached: true`

---

## Nhóm 5: Quản trị hệ thống 3 cấp & Tài khoản nội bộ (`05-admin-rbac-accounts.test.mjs`)

### UC-30: Tổng quan quản trị (`GET /api/admin/overview`)
- Guest/Member → `403`; A3 → `200` (có `settings`); A4/A5 → `200` (ẩn `settings`)

### UC-31: Thêm sản phẩm (`POST /api/admin/products`)
- **O2**: Guest/Member/A4 → `403`
- **BVA lỗi (`422 INVALID_PRODUCT`)**: `name` (`1`, `81`), `color` (`0`, `41`), `price` (`9999`, `50000001`), danh mục lạ (`shoes`)
- **O5**: Ảnh hỏng → `422 INVALID_IMAGE`
- **BVA hợp lệ**: Min (`name=2, color=1, price=10000, stock=0` → `201`), Max (`name=80, color=40, price=50000000, stock=10000` → `201`)
- **O4**: Trùng `id` → `409 PRODUCT_EXISTS`

### UC-32: Cập nhật sản phẩm & đổi ID (`PATCH /api/admin/products/:id`)
- A4 → `403`; không tồn tại → `404`; `newId` trùng → `409 PRODUCT_EXISTS`
- **BVA `newId` (2–48)**: `1` ký tự / `49` ký tự / ký tự đặc biệt (`422`), `2` ký tự / `48` ký tự (`200`)

### UC-33: Điều chỉnh tồn kho (`PATCH /api/admin/inventory`)
- A4 → `403`; SP hoặc size không tồn tại → `404`
- **BVA lỗi (`422 INVALID_INVENTORY`)**: truyền cả `quantity` & `delta`, thiếu cả 2, `quantity=-1`/`10001`, `delta=0`/`-10001`/`10001`, trừ quá tồn kho hiện có
- **BVA hợp lệ**: `quantity=0`, `quantity=10000`, `delta=-10000` (`200`)

### UC-34: Quản lý toàn bộ đơn hàng & API Docs
- Guest/Member → `403`; A3/A4/A5 xem `GET /api/admin/orders` → `200`
- A4 cập nhật đơn khách → `403`; trạng thái lạ → `422`; không tồn tại → `404`; A5 chuyển `shipped`/`delivered` → `200`
- `GET /api/docs` & `GET /api/openapi.json` → `200`

### UC-35: Tạo tài khoản nội bộ (`POST /api/admin/accounts`)
- **O2**: A1, A2, A4, A5 → `403 FORBIDDEN`
- **O3**: `role` ngoài `{tech_admin, store_owner, store_staff}` (`member`, `admin`, `""`, `superadmin`) → `422 INVALID_ROLE`
- **O4 BVA (`422 INVALID_ACCOUNT`)**: `name` (`1`, `61`), `password` (`7`, `129`), `email` (`201`, sai định dạng)
- **O1 BVA hợp lệ**: `name=2, pw=8` (`201`, ẩn `password`), `name=60, pw=128, email=200` (`201`)
- **O5**: Email trùng (hoa/thường) → `409 EMAIL_EXISTS`

---

## Tổng hợp 2 lỗi thật đang được bộ test bắt ra

| Mã | UC | Input biên lỗi | Kỳ vọng (SRS) | Thực tế (Backend) |
|---|---|---|---|---|
| **BUG-01** | UC-06 | `currentPassword` dài 129 ký tự (`max+1`) | `422 INVALID_PASSWORD` | `401 INVALID_LOGIN` |
| **BUG-02** | UC-09 | `fullName` 81 / `phone` 21 / `address` 241 ký tự (`max+1`) | `422 INVALID_ADDRESS` | `200 OK` (âm thầm cắt chuỗi bằng `.slice()`) |

# Bộ Thiết kế Kiểm thử Hộp đen (EP & BVA) — FORME Studio

Tài liệu này áp dụng đồng thời hai kỹ thuật kiểm thử hộp đen cho toàn bộ **35 Use Cases (`UC-01` → `UC-35`)** của hệ thống **FORME Studio (`Clothing_Online`)**:

* **Phân hoạch tương đương theo đầu ra (Output-based Equivalence Partitioning)**
* **Phân tích giá trị biên (Boundary Value Analysis — BVA)**

## Quy ước chung

* **5 Tác nhân con người:**
  * **A1:** Khách vãng lai (`g:<uuid>`)
  * **A2:** Thành viên (`member`)
  * **A3:** Admin Kỹ thuật (`tech_admin` — quyền cao nhất, kế thừa toàn bộ quyền vận hành & độc quyền `UC-35`)
  * **A4:** Admin Chủ cửa hàng (`store_owner` — chỉ đọc `UC-30` & danh sách đơn `UC-34`)
  * **A5:** Admin Nhân viên cửa hàng (`store_staff` — quản lý sản phẩm, tồn kho & xử lý đơn hàng)
* **Lớp đầu ra bảo mật dùng chung cho mọi API ghi (`POST`/`PUT`/`PATCH`/`DELETE`):** Gửi header `Origin` không khớp `PUBLIC_ORIGIN`/`host` → HTTP `403 ORIGIN`.

---

## Nhóm 1: Định danh, Xác thực, Hồ sơ vóc dáng & Sổ địa chỉ (UC-01 → UC-09)

### UC-01: Khởi tạo và khôi phục phiên làm việc (`GET /api/session`, `GET /api/health`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, khôi phục trạng thái phiên hiện tại (`user`, `profile`, `cart`, `addresses`, `settings`) | Cookie `forme_sid` hợp lệ và còn hạn (`expires > now()`) | Cookie `forme_sid` 64 hex của A1/A2/A3 |
| **O2** | HTTP `200` + cấp `Set-Cookie: forme_sid` mới (`g:<uuid>`, hạn 7 ngày) | Không gửi cookie, cookie sai định dạng, hoặc phiên đã hết hạn | Không kèm cookie / cookie đã quá 7 ngày |
| **O3** | HTTP `500`, UI hiện banner lỗi + nút **Tải lại** | Mất kết nối CSDL (`DATABASE_URL`) | Giả lập DB downtime |

**Phân tích giá trị biên (BVA)**

* **Độ dài cookie `forme_sid` (64 hex):** `63` ký tự → **O2** (tạo mới); `64` ký tự hợp lệ → **O1**; `65` ký tự → **O2**.
* **Thời hạn phiên (7 ngày = 604.800s):** `expires = now + 1s` → **O1**; `expires = now` hoặc `now - 1s` → **O2**.

---

### UC-02: Đăng ký tài khoản mới (`POST /api/auth/register`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `201`, tạo `member`, cấp phiên `u:<userId>`, `profileSetupPending=true`, gộp phiên Guest | Chế độ Local (hoặc Cognito auto-confirm), dữ liệu hợp lệ, email chưa tồn tại | `name="Nguyen An"`, `email="an@test.com"`, `password="Pass12345"` |
| **O2** | HTTP `201`, `{ verificationRequired: true, email, destination }` | Bật AWS Cognito yêu cầu xác thực OTP, dữ liệu hợp lệ | `email="cognito_new@test.com"`, dữ liệu hợp lệ |
| **O3** | HTTP `422 INVALID_LOGIN` | Email sai định dạng / > 200 ký tự, hoặc mật khẩu ngoài `8–128` ký tự | `email="abc@"`, `password="123456"` |
| **O4** | HTTP `422 INVALID_NAME` | `name` (sau trim) < 2 hoặc > 60 ký tự | `name="  A  "` |
| **O5** | HTTP `409 EMAIL_EXISTS` | Email đã đăng ký (không phân biệt hoa thường sau chuẩn hóa) | `email="EXISTING@test.com"` |
| **O6** | HTTP `429 RATE_LIMIT` | IP vượt quá 30 request `auth:*` / 15 phút | Lượt thứ 31 trong 15 phút |
| **O7** | HTTP `413` | Payload JSON vượt quá 32 KB | Body JSON 33 KB |

**Phân tích giá trị biên (BVA)**

* **`name` (sau trim, `2–60`):** `1` (**O4**), `2` (**O1/O2**), `3` (**O1/O2**), `59` (**O1/O2**), `60` (**O1/O2**), `61` (**O4**).
* **`password` (`8–128`):** `7` (**O3**), `8` (**O1/O2**), `9` (**O1/O2**), `127` (**O1/O2**), `128` (**O1/O2**), `129` (**O3**).
* **`email` độ dài (≤ `200`):** `200` ký tự hợp lệ (**O1/O2**), `201` ký tự (**O3**).
* **Rate-limit (`30 / 15 phút`):** Lượt `30` (cho xử lý), lượt `31` (**O6**).
* **Dung lượng body (`32 KB`):** `32.768 bytes` (hợp lệ), `32.769 bytes` (**O7**).

---

### UC-03: Xác thực email bằng OTP & gửi lại mã (`POST /api/auth/confirm-email`, `POST /api/auth/resend-code`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, `{ confirmed: true, email, message }` | Cognito bật, email hợp lệ & OTP 6 số đúng hạn | `email="new@test.com"`, `code="482910"` |
| **O2** | HTTP `200`, `{ sent: true, destination }` | Gọi `resend-code` với email hợp lệ chưa xác thực | `email="new@test.com"` |
| **O3** | HTTP `422 INVALID_CODE` / `INVALID_EMAIL` | Email sai định dạng hoặc `code` không khớp `/^\d{6}$/` | `code="12ab56"` / `email="bad"` |
| **O4** | HTTP `4xx` (chuyển tiếp từ Cognito) | Mã 6 số đúng định dạng nhưng sai giá trị hoặc hết hạn | `code="000000"` |
| **O5** | HTTP `429 RATE_LIMIT` | Vượt ngưỡng `30/15p` (`confirm`) hoặc `15/15p` (`resend`) | Lượt thứ 31 / thứ 16 |
| **O6** | HTTP `503 COGNITO_NOT_CONFIGURED` | Hệ thống tắt AWS Cognito | Môi trường không cấu hình `COGNITO_*` |

**Phân tích giá trị biên (BVA)**

* **Độ dài `code` (6 chữ số):** `5` chữ số (**O3**), `6` chữ số (**O1/O4**), `7` chữ số (**O3**).
* **Rate-limit `confirm-email`:** Lượt `30` (hợp lệ), lượt `31` (**O5**).
* **Rate-limit `resend-code`:** Lượt `15` (**O2**), lượt `16` (**O5**).

---

### UC-04: Đăng nhập & tự động gộp dữ liệu phiên Guest (`POST /api/auth/login`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, cấp phiên `u:<userId>`, gộp dữ liệu Guest trong transaction, xóa phiên Guest cũ | Tài khoản hợp lệ (Local hoặc Cognito), mật khẩu đúng | `email="mem@test.com"`, `password="Pass12345"` |
| **O2** | HTTP `422 INVALID_LOGIN` | Sai định dạng email hoặc `password` ngoài `8–128` ký tự | `email="x"`, `password="123"` |
| **O3** | HTTP `401 INVALID_LOGIN` | Sai mật khẩu, email chưa tồn tại, hoặc admin local khi `DEMO_ADMIN='0'` | `password="WrongPass99"` |
| **O4** | HTTP `429 RATE_LIMIT` | IP vượt 30 lượt / 15 phút | Lượt thứ 31 |

**Phân tích giá trị biên (BVA)**

* **`password` (`8–128`):** `7` (**O2**), `8` (hợp lệ định dạng), `128` (hợp lệ định dạng), `129` (**O2**).
* **Gộp tin nhắn AI Stylist (tối đa `40`):** Tổng Guest + User = `40` tin (giữ đủ 40); tổng = `41` tin (chỉ giữ 40 tin mới nhất).
* **Gộp giỏ hàng (không vượt tồn kho `N`):** `guestQty + userQty = N` (giữ `N`); `guestQty + userQty = N + 1` (cắt về `N`).
* **Rate-limit:** Lượt `30` (hợp lệ), lượt `31` (**O4**).

---

### UC-05: Quên mật khẩu & đặt lại mật khẩu qua OTP (`POST /api/auth/forgot-password`, `POST /api/auth/reset-password`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, `{ sent: true, email, destination }` | Cognito bật, email hợp lệ tồn tại trên Cognito | `email="mem@test.com"` |
| **O2** | HTTP `200`, `{ reset: true, message }` | `email`, `code` 6 số đúng, `newPassword` hợp lệ | `code="654321"`, `newPassword="NewPass123"` |
| **O3** | HTTP `422 INVALID_EMAIL` / `INVALID_RESET` | Email sai định dạng, OTP không khớp `/^\d{6}$/`, hoặc `newPassword` ngoài `8–128` | `code="12345"`, `newPassword="short"` |
| **O4** | HTTP `429 RATE_LIMIT` | Vượt `15/15p` (`forgot`) hoặc `30/15p` (`reset`) | Lượt `16` / lượt `31` |
| **O5** | HTTP `503 COGNITO_NOT_CONFIGURED` | Chưa cấu hình Cognito | Tắt `COGNITO_*` |

**Phân tích giá trị biên (BVA)**

* **`code`:** `5` chữ số (**O3**), `6` chữ số (**O2**), `7` chữ số (**O3**).
* **`newPassword` (`8–128`):** `7` (**O3**), `8` (**O2**), `128` (**O2**), `129` (**O3**).
* **Rate-limit:** `forgot-password` lượt `15` (**O1**) / `16` (**O4**); `reset-password` lượt `30` (**O2**) / `31` (**O4**).

---

### UC-06: Đổi mật khẩu tài khoản (`POST /api/auth/change-password`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, `{ changed: true }`, giữ nguyên phiên | A2–A5 đã đăng nhập, mật khẩu cũ đúng, mật khẩu mới hợp lệ & khác cũ | `current="Pass12345"`, `new="Pass67890"` |
| **O2** | HTTP `401 UNAUTHORIZED` | A1 chưa đăng nhập | Phiên `g:<uuid>` |
| **O3** | HTTP `401 INVALID_LOGIN` | `currentPassword` sai so với DB/Cognito | `current="Wrong1234"` |
| **O4** | HTTP `422 INVALID_PASSWORD` | `currentPassword` hoặc `newPassword` ngoài `8–128` ký tự | `new="1234567"` |
| **O5** | HTTP `422 SAME_PASSWORD` | `newPassword === currentPassword` | `current="Pass12345"`, `new="Pass12345"` |
| **O6** | HTTP `429 RATE_LIMIT` | Quá 30 lượt / 15 phút | Lượt thứ 31 |

**Phân tích giá trị biên (BVA)**

* **`currentPassword` & `newPassword` (`8–128`):** `7` (**O4**), `8` (**O1**), `128` (**O1**), `129` (**O4**).
* **Rate-limit:** Lượt `30` (**O1**), lượt `31` (**O6**).

---

### UC-07: Đăng xuất tài khoản (`POST /api/auth/logout`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, thu hồi Cognito (nếu có), xóa `sessions` + `cognito_sessions`, cấp phiên Guest mới | A2–A5 đang đăng nhập nhấn đăng xuất | Phiên `u:<userId>` (Local & Cognito) |
| **O2** | HTTP `200`, xóa phiên Guest cũ và cấp phiên Guest mới sạch | A1 chưa đăng nhập vẫn gọi endpoint logout | Phiên `g:<uuid>` |

**Phân tích giá trị biên (BVA)**

* Không có tham số miền số/độ dài; kiểm thử biên trạng thái phiên: phiên Local (không có `cognitoAccessToken`) vs phiên Cognito (có `cognitoAccessToken`), và gọi lại API yêu cầu đăng nhập ngay sau khi logout để xác nhận token cũ bị hủy hoàn toàn.

---

### UC-08: Thiết lập, cập nhật và bỏ qua hồ sơ vóc dáng (`GET/PUT /api/profile`, `POST /api/profile/skip`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200` (`GET`), trả `{ profile, profileVersion }` | Mọi tác nhân có phiên hợp lệ | A1/A2 gọi `GET /api/profile` |
| **O2** | HTTP `200` (`PUT`), lưu hồ sơ, `profileSetupPending=false`, tăng `profileVersion + 1` | Tất cả số đo & tông da hợp lệ, có ≥ 1 trường thay đổi | `height=167, weight=63, bust=90, waist=75, hip=95, tone=2` |
| **O3** | HTTP `200` (`PUT`), giữ nguyên `profileVersion` | Dữ liệu hợp lệ trùng khớp 100% hồ sơ hiện tại | Gửi lại nguyên payload cũ |
| **O4** | HTTP `200` (`PUT`), chuẩn hóa trường tùy chọn sai về `''` | Số đo hợp lệ, nhưng `gender`/`style`/`faceShape` ngoài tập hợp lệ | `gender="alien"`, `style="punk"` |
| **O5** | HTTP `200` (`POST /skip`), `profileSetupPending=false` | A2–A5 đã đăng nhập bỏ qua onboarding | A2 gọi `POST /api/profile/skip` |
| **O6** | HTTP `422 INVALID_PROFILE` | Bất kỳ số đo nào ngoài biên, số thực (không nguyên), hoặc `tone` ngoài `0–5` | `height=167.5` hoặc `tone=6` |
| **O7** | HTTP `401 UNAUTHORIZED` | A1 chưa đăng nhập gọi `POST /api/profile/skip` | Phiên `g:<uuid>` |

**Phân tích giá trị biên (BVA)**

* **`height` (int, `145–190`):** `144` (**O6**), `145` (**O2**), `146` (**O2**), `189` (**O2**), `190` (**O2**), `191` (**O6**).
* **`weight` (int, `40–100`):** `39` (**O6**), `40` (**O2**), `41` (**O2**), `99` (**O2**), `100` (**O2**), `101` (**O6**).
* **`bust` (int, `65–135`):** `64` (**O6**), `65` (**O2**), `135` (**O2**), `136` (**O6**).
* **`waist` (int, `50–125`):** `49` (**O6**), `50` (**O2**), `125` (**O2**), `126` (**O6**).
* **`hip` (int, `70–145`):** `69` (**O6**), `70` (**O2**), `145` (**O2**), `146` (**O6**).
* **`tone` (int, `0–5`):** `-1` (**O6**), `0` (**O2**), `5` (**O2**), `6` (**O6**).

---

### UC-09: Quản lý sổ địa chỉ nhận hàng (`GET/PUT /api/addresses`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200` (`GET`), trả danh sách địa chỉ hiện tại | Phiên hợp lệ | A1/A2 gọi `GET /api/addresses` |
| **O2** | HTTP `200` (`PUT`), lưu danh sách rỗng `[]` | Truyền `addresses: []` | `{ addresses: [] }` |
| **O3** | HTTP `200` (`PUT`), lưu mảng chuẩn hóa (`label` ∈ `{Nhà riêng, Văn phòng}`, **duy nhất 1** `isDefault=true`) | Truyền 1–10 địa chỉ hợp lệ | 2 địa chỉ hợp lệ đều có `isDefault=true` (tự giữ phần tử 0) |
| **O4** | HTTP `422 INVALID_ADDRESS` | Không phải mảng, > 10 địa chỉ, hoặc trường `fullName`/`phone`/`address` sai biên | 11 địa chỉ hoặc `phone="12345"` |

**Phân tích giá trị biên (BVA)**

* **Số lượng phần tử (`0–10`):** `0` (**O2**), `1` (**O3**), `9` (**O3**), `10` (**O3**), `11` (**O4**).
* **`fullName` (`2–80`):** `1` (**O4**), `2` (**O3**), `80` (**O3**), `81` (**O4**).
* **`phone` (`8–20`):** `7` (**O4**), `8` (**O3**), `20` (**O3**), `21` (**O4**).
* **`address` (`5–240`):** `4` (**O4**), `5` (**O3**), `240` (**O3**), `241` (**O4**).
* **Số địa chỉ có `isDefault=true`:** `0` (tự gán phần tử 0 là mặc định), `1` (giữ nguyên), `2` (chỉ giữ phần tử đầu tiên).

---

## Nhóm 2: Cửa hàng, Tìm kiếm, Yêu thích, Giỏ hàng & Đơn hàng (UC-10 → UC-18)

### UC-10: Xem danh mục & chi tiết sản phẩm (`GET /api/products`, `GET /api/products/:id`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, `{ items, total, page, limit, totalPages }` kèm `stock`, `image`, `garmentImage`, `sold` live | Gọi `GET /api/products` có hoặc không có bộ lọc | `?category=tops&page=1&limit=20` |
| **O2** | HTTP `200`, chi tiết 1 sản phẩm + bảng size + `fitSize` + tồn kho | Gọi `GET /api/products/:id` với mã tồn tại | `GET /api/products/ao-so-mi-trang` |
| **O3** | HTTP `404 NOT_FOUND` | Truy vấn `:id` không tồn tại trong danh mục | `GET /api/products/khong-ton-tai` |

**Phân tích giá trị biên (BVA)**

* **`limit` (mặc định `50`, tối đa `100`):** `0` / `-1` (chuẩn hóa về giá trị hợp lệ), `1` (**O1**), `50` (**O1**), `100` (**O1**), `101` (cắt về tối đa `100`).
* **`page`:** `0` (chuẩn hóa về `1`), `1` (**O1**), `totalPages` (**O1**), `totalPages + 1` (trả `items: []`).

---

### UC-11: Tìm kiếm & nhận gợi ý sản phẩm cá nhân hóa (`GET /api/recommendations`, `POST /api/search`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, danh sách xếp hạng cá nhân hóa kèm `reasons` và `recommendedSize` | Người dùng đã có hồ sơ vóc dáng & tìm/lọc có kết quả | Hồ sơ đầy đủ + `q="áo sơ mi"` |
| **O2** | HTTP `200`, danh sách lọc theo từ khóa/bộ lọc/tồn kho không báo lỗi | Người dùng chưa thiết lập hồ sơ vóc dáng | Guest mới + `q="quần tây"` |
| **O3** | HTTP `200`, danh sách rỗng (`items: []`) | Từ khóa hoặc tổ hợp bộ lọc không khớp sản phẩm nào | `q="zzzz_khong_co"` |

**Phân tích giá trị biên (BVA)**

* **Độ dài từ khóa tìm kiếm `q` (tối đa `140`):** `0` ký tự (trả toàn bộ danh mục), `1` ký tự (**O1/O2**), `140` ký tự (**O1/O2/O3**), `141` ký tự (cắt/chặn theo giới hạn tìm kiếm).

---

### UC-12: Quản lý danh sách sản phẩm yêu thích (UI `FavoritesDrawer`, `localStorage`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | Chèn `product.id` lên đầu `favoriteIds`, lưu `localStorage`, hiện toast **Đã thêm** | Nhấn tim trên sản phẩm chưa yêu thích | `product.id` chưa nằm trong danh sách |
| **O2** | Gỡ `product.id` khỏi `favoriteIds`, cập nhật `localStorage`, hiện toast **Đã gỡ** | Nhấn tim trên sản phẩm đã yêu thích | `product.id` đã nằm trong danh sách |
| **O3** | Không crash, duy trì danh sách trong bộ nhớ phiên hiện tại | Trình duyệt chặn quyền ghi `localStorage` | Chế độ ẩn danh chặn Storage |

**Phân tích giá trị biên (BVA)**

* **Số lượng món yêu thích:** `0` món (drawer hiện trạng thái trống), thêm từ `0 → 1` món (**O1**), gỡ từ `1 → 0` món (**O2**).

---

### UC-13: Quản lý giỏ hàng (`GET/POST/PATCH/DELETE /api/cart/items`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, trả `{ items, count, total }` | `GET /api/cart` | Phiên có/chưa có giỏ hàng |
| **O2** | HTTP `200`, thêm lẻ hoặc cộng dồn cả bộ (`1–4` món), trả `cartInfo` mới | Mọi sản phẩm/size tồn tại và tổng SL sau cộng dồn `≤ available` | `POST` `{ items: [top, bottom] }` |
| **O3** | HTTP `200`, đặt lại số lượng mới (`PATCH`) hoặc xóa dòng (`DELETE`) | Dòng hợp lệ, `1 ≤ quantity ≤ available` | `PATCH` `{ productId, size:"M", quantity:2 }` |
| **O4** | HTTP `422 INVALID_CART`, **không thay đổi giỏ hàng cũ** (all-or-nothing) | Bộ ngoài `1–4` món, SP/size sai, SL không nguyên dương, hoặc ≥ 1 món vượt tồn kho | Bộ 3 món trong đó món thứ 3 vượt tồn kho |

**Phân tích giá trị biên (BVA)**

* **Số món trong mảng `items` khi thêm bộ (`1–4`):** `0` (**O4**), `1` (**O2**), `4` (**O2**), `5` (**O4**).
* **Số lượng `quantity` với tồn kho `available = N`:** `0` (**O4** với POST/PATCH; UI chuyển sang DELETE), `1` (**O2/O3**), `N` (**O2/O3**), `N + 1` (**O4**).
* **Cộng dồn khi giỏ đã có `k` món:** thêm `N - k` (**O2**), thêm `N - k + 1` (**O4**).

---

### UC-14: Đặt hàng (Checkout) với ưu đãi Combo 5% & gắn lượt thử AI (`POST /api/orders`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `201` + `Location`, `status='confirmed'`, `paymentStatus='unpaid'`, `discount=0`, trừ kho ACID, xóa giỏ | Phương thức `cod`, giỏ có 1 danh mục, thông tin giao hàng hợp lệ | `paymentMethod="cod"`, 2 áo cùng `tops` |
| **O2** | HTTP `201`, `status='pending_payment'`, `paymentStatus='processing'`, `discount=round(subtotal*0.05)` | Phương thức `bank_transfer`/`momo`/`card`, giỏ có ≥ 2 danh mục khác nhau | `paymentMethod="momo"`, 1 `tops` + 1 `bottoms` |
| **O3** | HTTP `201`, gắn `tryOnJobId` nếu hợp lệ; tự đặt `null` nếu job không khớp SP/owner/hạn (không chặn đặt) | Truyền kèm `tryOnJobId` đúng định dạng | `tryOnJobId` hợp lệ vs `tryOnJobId` không khớp SP trong đơn |
| **O4** | HTTP `422 EMPTY_CART` | Giỏ hàng trống và không truyền mảng `items` | Giỏ rỗng |
| **O5** | HTTP `422 INVALID_ORDER` (rollback transaction) | Sản phẩm hết hàng / tranh chấp đồng thời hoặc `tryOnJobId` sai định dạng | Đặt SL > tồn kho thực tế |
| **O6** | HTTP `422 INVALID_SHIPPING` | `fullName`, `phone`, `address`, `note` sai quy tắc | `phone="123456"` |
| **O7** | HTTP `422 INVALID_PAYMENT` | `paymentMethod` ngoài `{cod, bank_transfer, momo, card}` | `paymentMethod="crypto"` |

**Phân tích giá trị biên (BVA)**

* **Số danh mục sản phẩm khác nhau (`tops`/`bottoms`/`dresses`):** `1` danh mục (`discount = 0`), `2` danh mục (`discount = 5%`), `3` danh mục (`discount = 5%`).
* **`fullName` (`2–80`):** `1` (**O6**), `2` (**O1**), `80` (**O1**), `81` (**O6**).
* **`phone` (`/^(+84|0)[0-9]{8,10}$/`):** `0` + 7 số = 8 ký tự (**O6**), `0` + 8 số (**O1**), `0` + 10 số (**O1**), `0` + 11 số (**O6**); tương tự `+84` + 7 / 8 / 10 / 11 số.
* **`address` (`5–240`):** `4` (**O6**), `5` (**O1**), `240` (**O1**), `241` (**O6**).
* **`note` (≤ `240`):** `0` (**O1**), `240` (**O1**), `241` (**O6**).
* **Tồn kho:** `requested = available` (**O1**, tồn kho về `0`), `requested = available + 1` (**O5**, rollback giữ nguyên tồn kho).

---

### UC-15: Xem danh sách & chi tiết đơn hàng (API v1 & v2) (`GET /api/(v1|v2/)?orders(/:id)?`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, danh sách ≤ 50 đơn (hoặc chi tiết đơn) + headers `X-API-Version: 1.0`, `Deprecation: true`, `Sunset`, `Link` | Gọi endpoint v1 cho đơn thuộc `s.owner` | `GET /api/v1/orders` |
| **O2** | HTTP `200`, dữ liệu phân trang (`meta`, `links`, `toOrderV2` tiếng Việt) + header `X-API-Version: 2.0` | Gọi endpoint v2 cho đơn thuộc `s.owner` | `GET /api/v2/orders?page=1&limit=10` |
| **O3** | HTTP `404 NOT_FOUND` | Mã đơn không tồn tại hoặc thuộc `owner` khác | A2 xem `orderId` của người khác |

**Phân tích giá trị biên (BVA)**

* **v2 `page`:** `0` (chuẩn hóa về `1`), `1` (**O2**), `totalPages` (**O2**), `totalPages + 1` (`items: []`).
* **v2 `limit` (`1–50`, mặc định `10`):** `0` (chuẩn hóa), `1` (**O2**), `10` (**O2**), `50` (**O2**), `51` (cắt về `50`).
* **v1 tổng số đơn của user:** `50` đơn (trả đủ 50), `51` đơn (chỉ trả 50 đơn mới nhất).

---

### UC-16: Cập nhật / xác nhận trạng thái thanh toán (`POST/PATCH /api/(v1|v2/)?orders/:id/(payment|confirm-payment)`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, `payment_status='paid'` **và** tự chuyển `status='confirmed'` | Chủ đơn (A1/A2) hoặc A3/A5 xác nhận `paid` cho đơn đang `pending_payment` | `POST .../confirm-payment` |
| **O2** | HTTP `200`, cập nhật `payment_status`, giữ nguyên `status` | Cập nhật sang `unpaid`/`processing`/`failed` (chưa `paid`) hoặc `paid` khi đơn đã `confirmed` | `PATCH .../payment` `{ status:"failed" }` |
| **O3** | HTTP `422 INVALID_PAYMENT_STATUS` | `status` ngoài `{unpaid, processing, paid, failed}` | `{ status:"refunded" }` |
| **O4** | HTTP `403 FORBIDDEN` | **A4** (Admin Chủ cửa hàng) cố sửa trạng thái thanh toán đơn của khách khác | A4 gọi `PATCH` trên đơn của A2 |
| **O5** | HTTP `404 NOT_FOUND` | Đơn không tồn tại hoặc A1/A2 thao tác trên đơn người khác | `orderId` sai / khác owner |
| **O6** | HTTP `409 ALREADY_CANCELLED` | Đơn đã bị hủy (`status='cancelled'`) | Đơn đã hủy |
| **O7** | HTTP `409 ALREADY_PAID` | Đơn đã `paid` nhưng cố chuyển sang trạng thái khác `paid` | `paid → unpaid` |

**Phân tích giá trị biên (BVA)**

* Không có biên số; kiểm thử biên chuyển trạng thái: `pending_payment` + `paid` → tự động `confirmed`; `paid` → `paid` (hợp lệ) vs `paid` → `processing`/`unpaid`/`failed` (**O7**).

---

### UC-17: Hủy đơn hàng & tự động hoàn tồn kho (`POST/PATCH /api/(v1|v2/)?orders/:id/cancel`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, `{ order, restocked: true }`, `status='cancelled'`, cộng hoàn kho ACID, xóa cache | Chủ đơn (A1/A2) hoặc A3/A5 hủy đơn đang `confirmed`/`pending_payment` và `payment_status !== 'paid'` | Đơn COD đang `confirmed` |
| **O2** | HTTP `403 FORBIDDEN` | **A4** cố hủy đơn của khách khác | A4 hủy đơn của A2 |
| **O3** | HTTP `404 NOT_FOUND` | Đơn không tồn tại hoặc A1/A2 hủy đơn người khác | `orderId` không tồn tại |
| **O4** | HTTP `409 ALREADY_CANCELLED` | Đơn đã ở trạng thái `cancelled` | Gọi hủy lần 2 |
| **O5** | HTTP `409 CANNOT_CANCEL` | Đơn đang ở trạng thái `shipped` hoặc `delivered` | Đơn đã giao |
| **O6** | HTTP `409 CANNOT_CANCEL_PAID` | Đơn đã thanh toán (`payment_status='paid'`) | Đơn online đã `paid` |

**Phân tích giá trị biên (BVA)**

* **Biên hoàn kho:** Đơn có `1` dòng SL `1` và đơn có nhiều dòng SL `k` → kiểm tra `inventory_after === inventory_before + k`.
* **Biên trạng thái:** `pending_payment` / `confirmed` (**O1**) vs `shipped` / `delivered` (**O5**).

---

### UC-18: Khách hàng xác nhận đã nhận hàng (`POST/PATCH /api/(v1|v2/)?orders/:id/(deliver|status)`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, `status='delivered'`, tự chuyển `payment_status='paid'`, xóa `soldCache` | Chủ đơn xác nhận nhận hàng khi đơn đang `confirmed` hoặc `shipped` | `POST .../deliver` trên đơn `shipped` |
| **O2** | HTTP `403 FORBIDDEN` | A1/A2 (hoặc A4) gọi `/status` với `confirmed` hoặc `shipped` | A2 gửi `{ status:"shipped" }` |
| **O3** | HTTP `404 NOT_FOUND` | Đơn không tồn tại hoặc không thuộc `s.owner` | `orderId` của người khác |
| **O4** | HTTP `409 ORDER_CANCELLED` | Đơn đã bị hủy | Đơn `cancelled` |
| **O5** | HTTP `409 INVALID_TRANSITION` | Đơn đang ở `pending_payment` | Đơn online chưa thanh toán |

**Phân tích giá trị biên (BVA)**

* Không có biên số; kiểm thử đủ 4 trạng thái biên: `pending_payment` (**O5**), `confirmed` (**O1**), `shipped` (**O1**), `cancelled` (**O4**).

---

## Nhóm 3: AI Stylist, Hội thoại & Kiểm tra phối lớp (UC-19 → UC-23)

### UC-19: Chat tư vấn thời trang với AI Stylist (`POST /api/chat`, `POST /api/chat/stream`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200` JSON / SSE (`status` → `delta*` → `done`), trả tư vấn + ≤ 3 `cards` còn hàng, lưu lịch sử, giải phóng `chatBusy` | LLM hoạt động, tin nhắn hợp lệ, không bận, trong rate-limit | `message="Tư vấn đồ đi làm"` |
| **O2** | HTTP `200` / SSE `done` bằng **Rule-based Fallback** | LLM tắt, timeout hoặc lỗi kết nối | Giả lập LLM timeout |
| **O3** | HTTP `422 INVALID_MESSAGE` | `message` rỗng (sau trim) hoặc > 500 ký tự | `message="   "` |
| **O4** | HTTP `409 CHAT_BUSY` | Gửi request thứ 2 khi request trước trên cùng `s.owner` chưa xong | 2 request gửi đồng thời |
| **O5** | HTTP `409 SESSION_CHANGED` | Đăng xuất / đổi phiên trong khi AI đang sinh câu trả lời | Gọi `/logout` giữa chừng |
| **O6** | HTTP `429 RATE_LIMIT` | Vượt quá 20 tin nhắn / 60 giây trên cùng `s.owner` | Tin thứ 21 trong 60s |
| **O7** | SSE event `error` + đóng luồng sạch, giải phóng `chatBusy` | Lỗi nội bộ phát sinh sau khi đã mở stream `text/event-stream` | Giả lập lỗi DB khi ghi tin nhắn |

**Phân tích giá trị biên (BVA)**

* **`message` (sau trim, `1–500`):** `0` (**O3**), `1` (**O1**), `500` (**O1**), `501` (**O3**).
* **Rate-limit (`20 / 60s`):** Tin thứ `20` (**O1**), tin thứ `21` (**O6**).
* **Số thẻ gợi ý `cards` (`0–3`):** LLM gợi ý `4` SP → cắt còn tối đa `3`.
* **Giới hạn lịch sử (`40` tin):** Hội thoại có `40` tin (giữ 40); thêm 1 cặp thành `42` → cắt giữ `40` tin gần nhất.
* **Tiêu đề tự sinh (≤ `36` ký tự):** Tin đầu `36` ký tự (giữ nguyên), `37` ký tự (cắt còn ≤ `36`).

---

### UC-20: Tạo mới và chuyển đổi luồng hội thoại (`POST /api/conversations`, `POST /api/conversations/:id/activate`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `201`, tạo hội thoại mới đưa lên đầu, giữ tối đa 10 hội thoại | Chưa có hội thoại trống (`messages.length === 0`), không bận | Tất cả hội thoại hiện có đều đã có tin nhắn |
| **O2** | HTTP `201`, tái sử dụng hội thoại trống sẵn có (không tạo trùng) | Đã tồn tại 1 hội thoại trống | Đã có thread `Đoạn chat mới` (0 tin) |
| **O3** | HTTP `200`, chuyển sang hội thoại `:id`, đồng bộ `messages` & `chatPronouns` | `:id` tồn tại thuộc `s.owner`, không bận | `POST /api/conversations/<validId>/activate` |
| **O4** | HTTP `409 CHAT_BUSY` | Stylist đang trả lời trên `s.owner` | Gọi khi `chatBusy` đang khóa |
| **O5** | HTTP `404 NOT_FOUND` | `:id` không tồn tại khi gọi `activate` | `id="conv-khong-ton-tai"` |

**Phân tích giá trị biên (BVA)**

* **Số lượng hội thoại tối đa (`10`):** Đang có `9` hội thoại có tin → tạo mới thành `10`; đang có `10` hội thoại có tin → tạo mới vẫn là `10` (loại thread cũ nhất).
* **Số tin trong hội thoại trống:** `0` tin (**O2** — tái sử dụng), `1` tin (**O1** — tạo mới).

---

### UC-21: Xem danh sách & chi tiết hội thoại (`GET /api/conversations`, `GET /api/conversations/:id`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, trả `{ activeConversationId, conversations }` (tự tạo 1 thread mặc định nếu chưa có) | Gọi `GET /api/conversations` với phiên hợp lệ | Phiên mới chưa từng chat |
| **O2** | HTTP `200`, trả `{ conversationId, messages }` | Gọi `GET /api/conversations/:id` với ID hợp lệ | ID thuộc `s.owner` |
| **O3** | HTTP `404 NOT_FOUND` | ID không tồn tại hoặc thuộc `owner` khác | `id="invalid"` |

**Phân tích giá trị biên (BVA)**

* **Số lượng hội thoại khi tải danh sách:** `0` (tự khởi tạo thành `1`), `1`, `10` (tối đa).

---

### UC-22: Làm mới hoặc xóa hội thoại (`DELETE /api/conversations/:id(?remove=1)`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, giữ nguyên `id`, xóa sạch `messages`, reset tiêu đề `Đoạn chat mới` | Xóa hội thoại đang mở **không** truyền `?remove=1` | `DELETE /api/conversations/<activeId>` |
| **O2** | HTTP `200` kèm `deletedId`, gỡ khỏi danh sách, chuyển sang thread đầu còn lại | Truyền `?remove=1` (hoặc xóa thread không active) khi còn ≥ 2 thread | `DELETE /api/conversations/<id>?remove=1` |
| **O3** | HTTP `200` kèm `deletedId`, gỡ thread cuối & tự sinh 1 thread trống mới | Xóa hẳn khi danh sách chỉ còn duy nhất 1 hội thoại | Danh sách 1 thread + `?remove=1` |
| **O4** | HTTP `404 NOT_FOUND` | Hội thoại `:id` không tồn tại | `id="khong-co"` |
| **O5** | HTTP `409 CHAT_BUSY` | AI Stylist đang xử lý tin nhắn | `chatBusy` đang bật |

**Phân tích giá trị biên (BVA)**

* **Số lượng hội thoại trước khi xóa hẳn (`?remove=1`):** `1` (**O3** — còn `1` thread mới), `2` (**O2** — còn `1` thread cũ).

---

### UC-23: Kiểm tra xung đột & sắp xếp thứ tự phối lớp (`POST /api/stylist/validate-outfit`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, `orderedItems` đúng thứ tự `bottom → top → dress → outer`, `notifications=[]`, `discount=0` | 1 món hoặc nhiều món không xung đột trong 1 danh mục | `[topId, blazerId]` |
| **O2** | HTTP `200`, `orderedItems` chuẩn lớp, `notifications=[]`, `discount=5%` | ≥ 2 danh mục khác nhau, không xung đột khe | `[outerId, topId, bottomId]` (gửi ngược thứ tự) |
| **O3** | HTTP `200`, tự gỡ món xung đột, trả kèm `notifications` giải thích | Chọn `dress` kèm `top`/`bottom`, hoặc chọn 2 món trùng khe | `[topId, bottomId, dressId]` |
| **O4** | HTTP `422 INVALID_OUTFIT` | `productIds` rỗng, không phải mảng, hoặc không có mã nào tồn tại | `{ productIds: [] }` / `["fake-id"]` |

**Phân tích giá trị biên (BVA)**

* **Số mã hợp lệ trong `productIds`:** `0` (**O4**), `1` (**O1**), `2` khác danh mục (**O2** — kích hoạt combo 5%), `3` món (`bottom + top + outer` — 0 xung đột), thêm món thứ `4` là `dress` (**O3** — gỡ `bottom` & `top`, giữ `dress + outer`).

---

## Nhóm 4: Quản lý Media, Phòng thử đồ 2D & Thử đồ AI (UC-24 → UC-29)

### UC-24: Tải lên, xem và xóa ảnh người dùng (`POST /api/media`, `GET /api/media/:id`, `DELETE /api/media/:id`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `201` (`POST`), chuẩn hóa PNG ≤ `900×900`, xóa `faceId`/job cũ, lưu 24h, `profileVersion + 1` | Ảnh PNG/JPEG/WebP hợp lệ, trong rate-limit & kích thước chuẩn | Ảnh JPEG `800×800`, 500 KB |
| **O2** | HTTP `200` `image/png` (`GET`), `Cache-Control: private, no-store` | Ảnh tồn tại, thuộc `s.owner`, còn hạn 24h | `GET /api/media/<validId>` |
| **O3** | HTTP `200` (`DELETE`), xóa ảnh `face` + job liên quan, `faceId=null`, `profileVersion + 1` | Xóa ảnh thuộc `s.owner` có `kind === 'face'` | `DELETE /api/media/<faceId>` |
| **O4** | HTTP `422 INVALID_IMAGE` | Sai định dạng (SVG/GIF/giả mạo), < `64×64`, > 25M pixel, hoặc ảnh > \~5 MB | Ảnh `50×50` hoặc file `.txt` đổi đuôi `.png` |
| **O5** | HTTP `413` | Dung lượng body > 7 MB | Body `7.5 MB` |
| **O6** | HTTP `404 NOT_FOUND` | Không tìm thấy, quá hạn, khác `owner`, hoặc `DELETE` ảnh không phải `face` | `DELETE` ảnh `kind='try-on'` |
| **O7** | HTTP `429 RATE_LIMIT` | Vượt 12 lượt tải / 60 giây | Lượt thứ 13 |

**Phân tích giá trị biên (BVA)**

* **Kích thước ảnh (px):** `63×64` / `64×63` (**O4**), `64×64` (**O1**), `900×900` (**O1**, giữ nguyên), `901×901` (**O1**, tự thu gọn ≤ `900×900`).
* **Tổng pixel (≤ `25.000.000`):** `5000×5000` (**O1**), `5001×5000` (**O4**).
* **Dung lượng body (`7 MB`):** `7 MB` (hợp lệ), `7 MB + 1 byte` (**O5**).
* **Rate-limit (`12 / 60s`):** Lượt `12` (**O1**), lượt `13` (**O7**).
* **Hạn dùng (`24h`):** `24h - 1s` (**O2**), `24h + 1s` (**O6**).

---

### UC-25: Tạo phôi vóc dáng 2D & thử đồ 2D bất đồng bộ (`POST /api/avatars`, `POST /api/try-ons`, `GET /api/jobs/:id`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `202` (`queued`), poll `GET /api/jobs/:id` ra `completed` + `imageUrl` | `mode='2d'`, `profileVersion` khớp, chưa có cache | `POST /api/try-ons` mới hoàn toàn |
| **O2** | HTTP `200`/`202`, tái sử dụng job cũ không vẽ lại | Trùng `cache_key` của job đang chạy hoặc đã hoàn tất còn ảnh | Gửi lặp cấu hình y hệt |
| **O3** | Poll trả `status='failed'` kèm lỗi | Quá trình dựng ảnh nền gặp sự cố | Giả lập lỗi `sharp` |
| **O4** | HTTP `409 STALE_PROFILE` | `profileVersion` gửi lên khác `state.profileVersion` | `profileVersion` cũ hơn 1 đơn vị |
| **O5** | HTTP `409 STALE_AVATAR` | `avatarId` cũ, hết hạn hoặc chưa `completed` | `avatarId` của `profileVersion` cũ |
| **O6** | HTTP `422 PHOTO_REQUIRED` | Truyền `mode='ai'` hoặc `useFace=true` vào endpoint 2D | `{ mode:"ai", productId }` |
| **O7** | HTTP `404 NOT_FOUND` | `productId` hoặc `jobId` không tồn tại / khác `owner` | `jobId="fake"` |
| **O8** | HTTP `429 RATE_LIMIT` | Vượt 35 job / 60 giây | Job thứ 36 |

**Phân tích giá trị biên (BVA)**

* **`profileVersion` (giả sử server = `V`):** `V - 1` (**O4**), `V` (**O1**), `V + 1` (**O4**).
* **Rate-limit (`35 / 60s`):** Job thứ `35` (**O1**), job thứ `36` (**O8**).

---

### UC-26: Kiểm tra trạng thái sẵn sàng của dịch vụ AI Try-On (`GET /api/ai/status`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, `{ ready: true, engine: 'catvton', maxGarments: 3, ... }` | AI Service online chạy CatVTON, token đúng | Môi trường CatVTON mặc định |
| **O2** | HTTP `200`, \`{ ready: true, engine: 'hr-viton' | 'viton-hd', maxGarments: 1, ... }\` | AI Service online chạy engine rollback |
| **O3** | HTTP `200`, `{ ready: false, message }` (không trả HTTP 500) | AI Service tắt, timeout, hoặc sai `X-AI-Token` | Ngắt `AI_SERVICE_URL` / sai token |

**Phân tích giá trị biên (BVA)**

* Không có biên đầu vào số; kiểm thử biên cấu hình (`maxGarments = 3` vs `1`) và biên kết nối (online / timeout / sai token).

---

### UC-27: Xác thực & chuẩn bị ảnh người thật (`POST /api/ai/validate-and-matting`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, ảnh chuẩn hóa đúng **`768×1024 px`**, `framing` (`full_body`/`half_body`), `supportedSlots`, `maxGarments` | AI Service `ready`, ảnh rõ người (mặt, vai, tay, hông), kích thước & tỷ lệ hợp lệ | Ảnh toàn thân `768×1024` rõ nét |
| **O2** | HTTP `400 INVALID_IMAGE` | Ảnh < `200×200`, tỷ lệ quá rộng (`width > height * 1.85`), hoặc hỏng | Ảnh `150×150` hoặc ảnh panorama |
| **O3** | HTTP `413` | Dung lượng body > 15 MB | Payload 16 MB |
| **O4** | HTTP `422` | Ảnh đủ kích thước nhưng AI từ chối (cận mặt, không có người, nhiều người lỗi phân vùng) | Ảnh phong cảnh / selfie cận mặt |
| **O5** | HTTP `429 RATE_LIMIT` | Vượt 25 lượt / 60 giây nhóm `ai:*` | Lượt thứ 26 |
| **O6** | HTTP `503 VTON_UNAVAILABLE` | AI Service tắt, lỗi phân vùng hoặc trả ảnh sai kích thước `768×1024` | Mock AI trả ảnh `512×512` |

**Phân tích giá trị biên (BVA)**

* **Kích thước tối thiểu (`200×200 px`):** `199×200` (**O2**), `200×199` (**O2**), `200×200` (**O1**), `201×201` (**O1**).
* **Tỷ lệ khung hình `width / height ≤ 1.85` (với `height = 1000`):** `width = 1850` (**O1**), `width = 1851` (**O2**).
* **Dung lượng body (`15 MB`):** `15 MB` (hợp lệ), `15 MB + 1 byte` (**O3**).
* **Kích thước đầu ra AI Service:** `768×1024` (**O1**), `767×1024` hoặc `768×1023` (**O6**).
* **Rate-limit (`25 / 60s`):** Lượt `25` (**O1**), lượt `26` (**O5**).

---

### UC-28: Thử đồ AI trên ảnh người thật & Polling Job (`POST /api/ai/try-on`, `GET /api/jobs/:id`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, `{ cached: true, reused: true }`, không tốn GPU | Trùng `cacheKey` còn hạn và `forceRefresh !== true` | Gửi lặp cùng ảnh người + cùng bộ đồ |
| **O2** | HTTP `202` (`queued`) → poll ra `completed` + `imageUrl` (gộp promise nếu gửi song song) | Chưa có cache (hoặc `forceRefresh=true`), AI `ready`, đủ quota & hàng đợi | CatVTON 2 món (`top` + `bottom`) |
| **O3** | Poll giữ nguyên `processing` (chờ poll tiếp) | Môi trường Serverless gặp `AI_UNAVAILABLE` thoáng qua khi thu ảnh | Giả lập đứt tunnel tạm thời |
| **O4** | Poll trả `failed` (`VTON_TIMEOUT` / lỗi suy luận), không có ảnh giả | Quá hạn `AI_JOB_DEADLINE_MS` / `HANDOVER_MS` hoặc AI trả lỗi | Giả lập AI treo quá deadline |
| **O5** | HTTP `400 INVALID_TRYON` | Mã sản phẩm sai, ảnh trang phục không khớp catalog/DB hoặc hỏng | `productId="khong-co"` |
| **O6** | HTTP `422 UNSUPPORTED_FRAMING` / `UNSUPPORTED_OUTFIT` | `framing` cận mặt, sai loại đồ (HR-VITON chọn quần/váy/blazer), hoặc vượt số món tối đa | CatVTON gửi 4 món; VITON gửi `bottom` |
| **O7** | HTTP `429 RATE_LIMIT` / `AI_QUEUE_FULL` / `AI_QUOTA` | Vượt 25 lượt/phút, hàng đợi đầy (`AI_MAX_QUEUE=16`), hoặc hết `AI_DAILY_LIMIT` | Lượt vượt ngưỡng tương ứng |
| **O8** | HTTP `503 VTON_UNAVAILABLE` | AI Service `ready === false` | AI Service offline |

**Phân tích giá trị biên (BVA)**

* **Số món `items` (CatVTON, `1–3`):** `0` (**O6**), `1` (**O2**), `2` (**O2**), `3` (**O2**), `4` (**O6**).
* **Số món `items` (HR-VITON / VITON-HD, đúng `1` áo `slot='top', layer_level=1`):** `0` (**O6**), `1` áo thường (**O2**), `1` blazer/quần/váy (**O6**), `2` áo (**O6**).
* **Hàng đợi (`AI_MAX_QUEUE = 16`):** `pendingCount = 15` (**O2**), `pendingCount = 16` (**O7** `AI_QUEUE_FULL`).
* **Hạn mức ngày (`AI_DAILY_LIMIT = D`):** Lượt thứ `D` (**O2**), lượt thứ `D + 1` (**O7** `AI_QUOTA`).
* **Rate-limit (`25 / 60s`):** Lượt `25` (**O2**), lượt `26` (**O7**).

---

### UC-29: Lưu kết quả thử đồ & xem lịch sử (`PATCH /api/try-ons/:id`, `GET /api/try-ons`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200` (`PATCH`), `saved=true`, gia hạn job + ảnh nguồn/kết quả **30 ngày** | **A2–A5** lưu job `try-on` đã `completed` của chính mình | A2 gọi `PATCH /api/try-ons/<id>` |
| **O2** | HTTP `200` (`PATCH`), `saved=true`, gia hạn **1 ngày (24h)** | **A1** lưu job `try-on` đã `completed` của phiên mình | A1 gọi `PATCH /api/try-ons/<id>` |
| **O3** | HTTP `200` (`GET`), trả tối đa **80** lượt đã lưu còn hạn, mới nhất trước | Mọi tác nhân xem lịch sử | `GET /api/try-ons` |
| **O4** | HTTP `404 NOT_FOUND` | Job không tồn tại, khác `owner`, chưa `completed`, là `avatar`, hoặc hết hạn | Lưu job đang `processing` / job người khác |

**Phân tích giá trị biên (BVA)**

* **Số lượng kết quả khi xem lịch sử (`80`):** `0` (`items: []`), `80` (trả đủ 80), `81` (chỉ trả 80 mới nhất).
* **Thời hạn lưu trữ:** Guest tại `24h - 1s` (hiển thị) vs `24h + 1s` (hết hạn); Member tại `30 ngày - 1s` (hiển thị) vs `30 ngày + 1s` (hết hạn).

---

## Nhóm 5: Quản trị hệ thống & Tài liệu API (UC-30 → UC-35)

### UC-30: Xem bảng tổng quan quản trị hệ thống (`GET /api/admin/overview`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, trả `products`, `accounts`, `jobs`, `orders`, `inventoryUnits`, `settings` | Tác nhân thuộc nhóm quản trị (**A3**, **A4**, **A5**) | Đăng nhập A3, A4 hoặc A5 |
| **O2** | HTTP `403 FORBIDDEN` | Tác nhân không có quyền quản trị (**A1**, **A2**) | Khách vãng lai hoặc Thành viên thường |

**Phân tích giá trị biên (BVA)**

* **Biên dữ liệu thống kê:** Hệ thống rỗng (`orders = 0`, `jobs = 0`, `inventoryUnits = 0`) vs có dữ liệu dương.
* **Biên phân quyền 5 tác nhân:** A1 (**O2**), A2 (**O2**), A3 (**O1**), A4 (**O1**), A5 (**O1**).

---

### UC-31: Thêm sản phẩm mới & xử lý lưu ảnh (`POST /api/admin/products`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `201`, tối ưu ảnh `webp` (≤ `840×1120`) + `garment png` (≤ `1024×1024`), lưu Storage/Local, ghi `products` & `inventory` ACID, xóa cache | **A3** hoặc **A5** gửi dữ liệu & ảnh hợp lệ (có hoặc tự sinh `id`) | A5 thêm áo sơ mi, `price=450000`, ảnh base64 PNG |
| **O2** | HTTP `403 FORBIDDEN` | **A1**, **A2**, hoặc **A4** (Admin Chủ cửa hàng chỉ có quyền xem sổ sách) | A4 gọi `POST /api/admin/products` |
| **O3** | HTTP `422 INVALID_PRODUCT` | Sai biên `name`/`color`/`price`/`category`/tồn kho | `price=5000` hoặc `category="shoes"` |
| **O4** | HTTP `422 INVALID_IMAGE` | Thiếu ảnh, ảnh hỏng, URL lỗi/timeout 15s, đường dẫn không hợp lệ | `image="https://broken.url/a.png"` |
| **O5** | HTTP `409 PRODUCT_EXISTS` | Truyền `id` tường minh trùng sản phẩm đã có | `id="existing-shirt"` |
| **O6** | HTTP `413 BODY_LIMIT` | Body JSON > 12 MB hoặc ảnh từ URL > 10 MB | Ảnh URL 11 MB |

**Phân tích giá trị biên (BVA)**

* **`name` (`2–80`):** `1` (**O3**), `2` (**O1**), `80` (**O1**), `81` (**O3**).
* **`color` (`1–40`):** `0` (**O3**), `1` (**O1**), `40` (**O1**), `41` (**O3**).
* **`price` (`10.000–50.000.000` ₫):** `9.999` (**O3**), `10.000` (**O1**), `50.000.000` (**O1**), `50.000.001` (**O3**).
* **Tồn kho khởi tạo từng size (`0–10.000`):** `-1` (**O3**), `0` (**O1**), `10.000` (**O1**), `10.001` (**O3**).
* **Dung lượng:** Body `12 MB` (**O1**) vs `12 MB + 1 byte` (**O6**); ảnh URL `10 MB` (**O1**) vs `10 MB + 1 byte` (**O6**).

---

### UC-32: Cập nhật thông tin sản phẩm, ảnh & đổi mã ID (`PATCH/PUT /api/admin/products/:id`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, cập nhật thuộc tính/ảnh, tăng `imageVersion`, xóa `imagesCache` | **A3** hoặc **A5** sửa SP tồn tại, giữ nguyên `id` | A5 đổi `price=520000` |
| **O2** | HTTP `200`, di chuyển file Storage (nếu không đổi ảnh), đổi đồng bộ `products.id` & `inventory.product_id` ACID, gỡ mã cũ | **A3** hoặc **A5** truyền `newId` hợp lệ chưa tồn tại | `newId="ao-so-mi-v2"` |
| **O3** | HTTP `403 FORBIDDEN` | **A1**, **A2**, hoặc **A4** | A4 cố sửa giá sản phẩm |
| **O4** | HTTP `404 NOT_FOUND` | Sản phẩm `:id` không tồn tại | `:id="khong-ton-tai"` |
| **O5** | HTTP `409 PRODUCT_EXISTS` | `newId` trùng mã sản phẩm khác | `newId` đã tồn tại |
| **O6** | HTTP `422 INVALID_PRODUCT` / `INVALID_IMAGE` | `newId` sai `/^[a-z0-9-]{2,48}$/` hoặc trường/ảnh cập nhật không hợp lệ | `newId="UPPER_CASE"` |
| **O7** | HTTP `413 BODY_LIMIT` | Payload > 12 MB hoặc ảnh URL > 10 MB | Ảnh mới 11 MB |

**Phân tích giá trị biên (BVA)**

* **`newId` (`/^[a-z0-9-]{2,48}$/`):** `1` ký tự (**O6**), `2` ký tự hợp lệ (**O2**), `48` ký tự hợp lệ (**O2**), `49` ký tự (**O6**).
* **`name` (`2–80`), `color` (`1–40`), `price` (`10.000–50.000.000`):** Áp dụng cùng bộ điểm biên như `UC-31`.

---

### UC-33: Điều chỉnh tồn kho theo từng size (`PATCH /api/admin/inventory`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, đặt tồn kho mới bằng `quantity`, xóa `stockCache`, trả `{ previous, quantity, stock }` | **A3** hoặc **A5** truyền duy nhất `quantity` hợp lệ | `{ productId, size:"M", quantity:25 }` |
| **O2** | HTTP `200`, tăng/giảm tương đối theo `delta` trong transaction (`previous + delta ≥ 0`) | **A3** hoặc **A5** truyền duy nhất `delta` hợp lệ | `{ productId, size:"M", delta:-3 }` |
| **O3** | HTTP `403 FORBIDDEN` | **A1**, **A2**, hoặc **A4** | A4 điều chỉnh tồn kho |
| **O4** | HTTP `404 NOT_FOUND` | `productId` hoặc `size` không tồn tại | `size="9XL"` |
| **O5** | HTTP `422 INVALID_INVENTORY` | Truyền cả `quantity` & `delta`, không truyền cả hai, `delta=0`, vượt biên, hoặc giảm âm kho | `{ quantity:5, delta:1 }` hoặc `delta=-(previous+1)` |

**Phân tích giá trị biên (BVA)**

* **`quantity` (`0–10.000`):** `-1` (**O5**), `0` (**O1**), `10.000` (**O1**), `10.001` (**O5**).
* **`delta` (`-10.000..10.000`, `≠ 0`):** `-10.001` (**O5**), `-10.000` (**O2** nếu `previous ≥ 10.000`), `-1` (**O2** nếu `previous ≥ 1`), `0` (**O5**), `+1` (**O2**), `+10.000` (**O2**), `+10.001` (**O5**).
* **Tồn kho sau `delta` (với `previous = P`):** `delta = -P` (tồn kho về `0` → **O2**), `delta = -(P + 1)` (về `-1` → **O5**).

---

### UC-34: Quản lý toàn bộ đơn hàng (Admin) & Tra cứu tài liệu API (`GET /api/admin/orders`, `PATCH /api/orders/:id/status`, `GET /api/docs`, `GET /api/openapi.json`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `200`, trả tối đa 50 đơn hàng mới nhất toàn hệ thống (`{ items, total }`) | **A3**, **A4**, hoặc **A5** gọi `GET /api/admin/orders` | A4 xem sổ sách đơn hàng |
| **O2** | HTTP `200`, cập nhật `status` sang `confirmed`/`shipped`/`delivered` (nếu `delivered` tự đặt `payment_status='paid'` & xóa `soldCache`) | **A3** hoặc **A5** cập nhật đơn hợp lệ chưa hủy | A5 chuyển `confirmed → shipped` |
| **O3** | HTTP `200`, hiển thị Swagger UI (`/api/docs`) hoặc JSON OpenAPI 3.0.3 (`/api/openapi.json`) | Mọi tác nhân (**A1–A5**) truy cập tài liệu API | `GET /api/docs` |
| **O4** | HTTP `403 FORBIDDEN` | **A1/A2** gọi `/api/admin/orders` hoặc chuyển `confirmed`/`shipped`; **A4** cố thay đổi trạng thái đơn của khách khác | A4 gọi `PATCH /api/orders/<id>/status` |
| **O5** | HTTP `422 INVALID_ORDER_STATUS` | `status` ngoài `{confirmed, shipped, delivered}` | `{ status:"returning" }` |
| **O6** | HTTP `404 NOT_FOUND` | Mã đơn hàng không tồn tại | `:id="ord-404"` |
| **O7** | HTTP `409 ORDER_CANCELLED` | Cố cập nhật trạng thái cho đơn đã hủy | Đơn `cancelled` |

**Phân tích giá trị biên (BVA)**

* **Số đơn trả về (`GET /api/admin/orders`, tối đa `50`):** `0` đơn (`items: []`), `50` đơn (trả đủ 50), `51` đơn (chỉ trả 50 đơn mới nhất).
* **Biên phân quyền 5 tác nhân:** A1/A2 (**O4** với quản trị), A4 (**O1** xem được, **O4** khi sửa), A3/A5 (**O1** & **O2**).

---

### UC-35: Tạo tài khoản quản trị & nhân viên mới (`POST /api/admin/accounts`)

**Phân hoạch tương đương theo đầu ra**

| Lớp | Kết quả đầu ra kỳ vọng (Output) | Điều kiện kích hoạt | Dữ liệu đại diện |
| --- | --- | --- | --- |
| **O1** | HTTP `201`, tạo tài khoản nội bộ trong `accounts` (và đồng bộ nhóm quyền Cognito nếu bật), ẩn mật khẩu trong response, giữ nguyên phiên A3 | **A3 (`tech_admin`)** truyền `name`, `email`, `password`, `role` hợp lệ và `email` chưa tồn tại | `role="store_staff"`, `email="staff1@forme.demo"` |
| **O2** | HTTP `403 FORBIDDEN` | Chưa đăng nhập hoặc người gọi là **A1**, **A2**, **A4**, **A5** | A4 hoặc A5 gọi `POST /api/admin/accounts` |
| **O3** | HTTP `422 INVALID_ACCOUNT` | `email` sai định dạng, `name` ngoài `2–60`, hoặc `password` ngoài `8–128` | `name="A"`, `password="12345"` |
| **O4** | HTTP `422 INVALID_ROLE` | `role` ngoài tập `{ tech_admin, store_owner, store_staff }` | `role="member"` hoặc `role="superadmin"` |
| **O5** | HTTP `409 EMAIL_EXISTS` | `email` đã tồn tại trong bảng `accounts` | `email="existing_admin@forme.demo"` |

**Phân tích giá trị biên (BVA)**

* **`name` (`2–60`):** `1` (**O3**), `2` (**O1**), `60` (**O1**), `61` (**O3**).
* **`password` (`8–128`):** `7` (**O3**), `8` (**O1**), `128` (**O1**), `129` (**O3**).
* **`email` độ dài (≤ `200`):** `200` ký tự hợp lệ (**O1**), `201` ký tự (**O3**).
* **Biên phân quyền 5 tác nhân:** A1 (**O2**), A2 (**O2**), **A3 (`O1`)**, A4 (**O2**), A5 (**O2**).
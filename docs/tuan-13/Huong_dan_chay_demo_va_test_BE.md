# Hướng dẫn chạy Demo & Test Backend (Theo Báo cáo Tuần 13)

Tài liệu tổng hợp các bước khởi chạy ứng dụng **FORME° Studio**, kịch bản demo theo [01_Bao_cao_tien_do_Tuan13.docx](./01_Bao_cao_tien_do_Tuan13.docx) và bộ lệnh test Backend trên Windows PowerShell.

---

## 1. Yêu cầu môi trường
- **Node.js:** `>= 24` (theo cấu hình `engines` trong `package.json`)
- **PowerShell** (chạy tại thư mục gốc dự án `Clothing_Online`)

---

## 2. Khởi tạo & Chạy ứng dụng

Chạy lần lượt 3 lệnh sau:

```powershell
npm.cmd ci
npm.cmd run db:seed
npm.cmd run dev
```

### Kết quả sau khi chạy:
- **Database SQLite:** Khởi tạo 6 bảng (`accounts`, `sessions`, `states`, `media`, `jobs`, `usage`) tại `.runtime/forme.sqlite`.
- **Tài khoản mẫu được seed:**
  - **Admin:** `studio@forme.demo` / `FormeStudio2026!`
  - **Member:** `member@forme.demo` / `FormeMember2026!` (kèm hồ sơ vóc dáng & giỏ hàng mẫu)
- **Web UI:** `http://127.0.0.1:5173`
- **Swagger UI:** `http://127.0.0.1:5173/api/docs`

---

## 3. Chạy Automated Tests (Kiểm thử tự động Backend)

Chạy toàn bộ test suite (`7/7` test cases):

```powershell
npm.cmd test
```

Hoặc chạy riêng từng file test:

```powershell
# Test luồng nghiệp vụ cơ bản & stylist rules
node --test tests/demo.test.mjs

# Test 5 dịch vụ SOA, Swagger UI, Auth/RBAC, 401/403/422/404/400
node --test tests/soa.test.mjs
```

---

## 4. Test API thủ công bằng `curl.exe` (Kịch bản Demo Tuần 13)

Mở **2 cửa sổ PowerShell**:
- **Terminal 1:** chạy `npm.cmd run dev` để giữ server hoạt động ở `http://127.0.0.1:5173`.
- **Terminal 2:** chạy các lệnh `curl.exe` dưới đây (dùng `cookies.txt` để giữ cookie phiên `forme_sid`).

### A. Health check & Luồng chính (Happy Path)

```powershell
# 1. Kiểm tra server sống -> 200 OK
curl.exe -s http://127.0.0.1:5173/api/health

# 2. Cập nhật hồ sơ khách (Guest) -> 200 OK
curl.exe -i -c cookies.txt -b cookies.txt -X PUT http://127.0.0.1:5173/api/profile -H "Content-Type: application/json" -d "{\"height\":165,\"weight\":54,\"bust\":86,\"waist\":69,\"hip\":93,\"tone\":2,\"style\":\"minimal\",\"faceShape\":\"oval\"}"

# 3. Kiểm tra phối đồ & layering -> 200 OK
curl.exe -i -c cookies.txt -b cookies.txt -X POST http://127.0.0.1:5173/api/stylist/validate-outfit -H "Content-Type: application/json" -d "{\"productIds\":[\"navy-blazer\",\"blue-jeans\",\"black-trouser\",\"sage-tee\"]}"

# 4. Chat với AI Stylist -> 200 OK
curl.exe -i -c cookies.txt -b cookies.txt -X POST http://127.0.0.1:5173/api/chat -H "Content-Type: application/json" -d "{\"message\":\"Gợi ý giúp mình set đồ đi làm thanh lịch\"}"

# 5. Thêm sản phẩm vào giỏ hàng phiên khách -> 200 OK
curl.exe -i -c cookies.txt -b cookies.txt -X POST http://127.0.0.1:5173/api/cart/items -H "Content-Type: application/json" -d "{\"productId\":\"rose-knit\",\"size\":\"M\",\"quantity\":1}"
```

### B. Kiểm tra lỗi & Phân quyền (Negative Cases)

```powershell
# 6. Guest gọi API Admin -> 403 FORBIDDEN
curl.exe -i -b cookies.txt http://127.0.0.1:5173/api/admin/overview

# 7. Đăng nhập sai mật khẩu -> 401 INVALID_LOGIN
curl.exe -i -X POST http://127.0.0.1:5173/api/auth/login -H "Content-Type: application/json" -d "{\"email\":\"studio@forme.demo\",\"password\":\"sai-mat-khau\"}"

# 8. Số đo không hợp lệ (height = 250, ngoài khoảng 145–190) -> 422 INVALID_PROFILE
curl.exe -i -b cookies.txt -X PUT http://127.0.0.1:5173/api/profile -H "Content-Type: application/json" -d "{\"height\":250,\"weight\":54,\"bust\":86,\"waist\":69,\"hip\":93,\"tone\":2,\"style\":\"minimal\",\"faceShape\":\"oval\"}"
```

### C. Đăng nhập Admin (Gộp phiên) & Gọi API Admin

```powershell
# 9. Đăng nhập tài khoản Admin -> 200 OK (tự động gộp giỏ hàng/hội thoại từ phiên khách)
curl.exe -i -c cookies.txt -b cookies.txt -X POST http://127.0.0.1:5173/api/auth/login -H "Content-Type: application/json" -d "{\"email\":\"studio@forme.demo\",\"password\":\"FormeStudio2026!\"}"

# 10. Gọi lại API Admin với cookie Admin -> 200 OK
curl.exe -i -b cookies.txt http://127.0.0.1:5173/api/admin/overview
```

---

## 5. Công cụ test trực quan khác
- **Swagger UI:** Truy cập `http://127.0.0.1:5173/api/docs` để xem toàn bộ 25 endpoints và bấm **Try it out**.
- **Postman:** Import file `docs/postman/FORME_Studio_API.postman_collection.json` (gồm 12 request Happy Path + 7 request Negative/Security Cases có sẵn `pm.test`).

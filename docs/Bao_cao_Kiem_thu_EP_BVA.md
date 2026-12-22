# Báo cáo Kiểm thử Hộp đen (EP & BVA) & Theo dõi Lỗi — FORME Studio

* **Hệ thống:** FORME Studio (`Clothing_Online`) — Kiến trúc hướng dịch vụ (5 phân hệ API + AI Vision)
* **Phạm vi kiểm thử:** Toàn bộ **35 Use Cases (`UC-01` → `UC-35`)** và **5 Tác nhân (`A1` → `A5`)**
* **Tài liệu thiết kế kiểm thử:** `tests/bộ-thiết-kế-kiểm-thử-ep-bva---forme-studio.md`
* **Kỹ thuật áp dụng:**
  1. **Phân hoạch tương đương theo đầu ra (Output-based Equivalence Partitioning — EP):** Chia lớp tương đương dựa trên toàn bộ mã trạng thái HTTP, mã lỗi `code` và trạng thái nghiệp vụ đầu ra theo SRS.
  2. **Phân tích giá trị biên (Boundary Value Analysis — BVA):** Kiểm tra đầy đủ các điểm biên `min - 1`, `min`, `max`, `max + 1`, kiểu dữ liệu biên (số thực, chuỗi rỗng, vượt dung lượng byte, tỷ lệ ảnh, giới hạn rate-limit, TTL).
* **Môi trường chạy:** Node.js Test Runner (`node --test`), HTTP server thật (`createApp({ file: ':memory:', demo: true })`), xử lý ảnh `sharp` thật, Mock AI Service chuẩn hợp đồng.

---

## 1. Tóm tắt Kết quả Kiểm thử (Trước & Sau khi sửa lỗi)

| Đợt chạy | Bộ kiểm thử | Tổng số test | Pass | Fail | Kết luận |
|---|---|---:|---:|---:|---|
| **Vòng 1 (Phát hiện lỗi)** | `npm run test:blackbox` (EP & BVA — 6 file) | 41 | 37 | **4** | Phát hiện **4 lỗi kiểm tra biên đầu vào (BVA)** thực tế trong Backend |
| **Vòng 2 (Sau khi sửa lỗi)** | `npm run test:blackbox` (EP & BVA — 6 file) | 41 | **41** | **0** | 100% đạt sau khi khắc phục cả 4 lỗi biên |
| **Kiểm thử hồi quy (Regression)** | 9 bộ test hệ thống (`rbac-roles`, `soa`, `demo`, `security`, `checkout`, `media-jobs`, `ai-*`) | 54 | **54** | **0** | Không phát sinh lỗi hồi quy trên các chức năng hiện có |

---

## 2. Danh sách 4 Lỗi Chức năng Đã Bắt được & Khắc phục

### BUG-01 — UC-06 (`POST /api/auth/change-password`): Bỏ sót kiểm tra biên trên của `currentPassword`
* **Mức độ:** Trung bình (Validation / Security)
* **Kỹ thuật phát hiện:** BVA (`max + 1`)
* **Dữ liệu đầu vào gây lỗi:** Gửi `currentPassword` dài **129 ký tự** (`'a'.repeat(129)`) kèm `newPassword` hợp lệ.
* **Kỳ vọng theo SRS (UC-06):** HTTP `422`, `code: "INVALID_PASSWORD"` (mật khẩu hiện tại và mới đều phải trong đoạn `8–128` ký tự).
* **Thực tế trước khi sửa:** HTTP `401`, `code: "INVALID_LOGIN"` (backend bỏ qua bước kiểm tra độ dài tối đa của `currentPassword` và vẫn mang chuỗi 129 ký tự đi đối chiếu hash `scrypt`).
* **Nguyên nhân gốc rễ:** Tại `backend/src/routes/identity.routes.mjs`, điều kiện kiểm tra chỉ viết `currentPassword.length < 8 || newPassword.length < 8 || newPassword.length > 128`, thiếu `currentPassword.length > 128`.
* **Cách khắc phục:** Bổ sung `currentPassword.length > 128` vào điều kiện trả `422 INVALID_PASSWORD`.
* **Trạng thái sau Re-test:** **FIXED & PASS**.

---

### BUG-02 — UC-09 (`PUT /api/addresses`): Âm thầm cắt chuỗi khi vượt biên độ dài thay vì báo lỗi `422`
* **Mức độ:** Trung bình (Data Integrity / Validation)
* **Kỹ thuật phát hiện:** BVA (`max + 1`)
* **Dữ liệu đầu vào gây lỗi:**
  * `fullName` dài **81 ký tự** (biên SRS: `2–80`)
  * `phone` dài **21 ký tự** (biên SRS: `8–20`)
  * `address` dài **241 ký tự** (biên SRS: `5–240`)
* **Kỳ vọng theo SRS (UC-09):** HTTP `422`, `code: "INVALID_ADDRESS"`.
* **Thực tế trước khi sửa:** HTTP `200 OK`, dữ liệu người dùng bị âm thầm cắt cụt (`truncate`) mà không có cảnh báo.
* **Nguyên nhân gốc rễ:** Tại `backend/src/routes/identity.routes.mjs`, code gọi `.trim().slice(0, 80)`, `.slice(0, 20)`, `.slice(0, 240)` trước khi kiểm tra độ dài, làm cho mọi chuỗi vượt biên đều biến thành hợp lệ.
* **Cách khắc phục:** Bỏ `.slice(...)` và kiểm tra tường minh `fullName.length > 80 || phone.length > 20 || address.length > 240` → trả `422 INVALID_ADDRESS`.
* **Trạng thái sau Re-test:** **FIXED & PASS**.

---

### BUG-03 — UC-14 (`POST /api/orders`): Âm thầm cắt `shippingInfo.note` khi vượt 240 ký tự
* **Mức độ:** Thấp–Trung bình (Data Integrity / Validation)
* **Kỹ thuật phát hiện:** BVA (`max + 1`)
* **Dữ liệu đầu vào gây lỗi:** `shippingInfo.note` dài **241 ký tự** (biên SRS: `≤ 240`).
* **Kỳ vọng theo SRS (UC-14):** HTTP `422`, `code: "INVALID_SHIPPING"`.
* **Thực tế trước khi sửa:** HTTP `201 Created`, hệ thống tạo đơn và tự cắt mất phần ghi chú từ ký tự thứ 241 trở đi.
* **Nguyên nhân gốc rễ:** Tại `backend/src/routes/catalog-cart.routes.mjs`, dòng xử lý dùng `String(rawShip.note || '').trim().slice(0, 240)` thay vì kiểm tra độ dài.
* **Cách khắc phục:** Bỏ `.slice(0, 240)` và thêm kiểm tra `if (note.length > 240) throw fail(422, 'INVALID_SHIPPING', ...)`.
* **Trạng thái sau Re-test:** **FIXED & PASS**.

---

### BUG-04 — UC-31 (`POST /api/admin/products`): Âm thầm ép giá trị tồn kho khởi tạo ngoài biên `[0, 10000]`
* **Mức độ:** Trung bình (Business Logic / Validation)
* **Kỹ thuật phát hiện:** BVA (`min - 1`, `max + 1`)
* **Dữ liệu đầu vào gây lỗi:** `defaultStock = -1` hoặc `defaultStock = 10001` (hoặc `stock[size]` ngoài `0–10.000`).
* **Kỳ vọng theo SRS (UC-31):** HTTP `422`, `code: "INVALID_PRODUCT"`.
* **Thực tế trước khi sửa:** HTTP `201 Created`, backend âm thầm ép `-1` thành `0` và `10001` thành `10000`, đồng thời tạo sản phẩm mới thành công.
* **Nguyên nhân gốc rễ:** Tại `backend/src/routes/identity.routes.mjs`, code dùng `Math.max(0, Math.min(10000, ...))` thay vì từ chối đầu vào sai biên.
* **Cách khắc phục:** Kiểm tra `Number.isInteger(...) && >= 0 && <= 10000` cho cả `defaultStock` và từng `stock[size]`; nếu sai biên thì ném `422 INVALID_PRODUCT`.
* **Trạng thái sau Re-test:** **FIXED & PASS**.

---

## 3. Danh mục File Kiểm thử Hộp đen Đã Triển khai

1. `tests/blackbox/01-identity-profile-address.test.mjs` — Nhóm 1 (`UC-01` → `UC-09`)
2. `tests/blackbox/02-catalog-cart-orders.test.mjs` — Nhóm 2 (`UC-10` → `UC-18`)
3. `tests/blackbox/03-stylist-conversations.test.mjs` — Nhóm 3 (`UC-19` → `UC-23`)
4. `tests/blackbox/04-media-tryon-ai.test.mjs` — Nhóm 4 (`UC-24` → `UC-29`)
5. `tests/blackbox/05-admin-rbac-accounts.test.mjs` — Nhóm 5 (`UC-30` → `UC-35`)
6. `tests/blackbox/user-ep-bva-spec.test.mjs` — Các ca biên mở rộng theo tài liệu EP/BVA (`cookie 63/64/65`, `body 32.768/32.769B`, `merge 41→40 tin`, `note=241`, `title 36/37`, `ảnh 63x64/900/901`, `1850/1851px`, `HR-VITON`, `defaultStock -1/10001`, `51→50 orders`)

---

## 4. Lệnh Chạy Lại Kiểm chứng

```powershell
# Chạy toàn bộ bộ kiểm thử hộp đen EP & BVA (41 tests)
npm run test:blackbox

# Chạy kiểm thử hồi quy toàn bộ các phân hệ Backend (54 tests)
node --test tests/rbac-roles.test.mjs tests/demo.test.mjs tests/security.test.mjs tests/soa.test.mjs tests/checkout.test.mjs tests/media-jobs.test.mjs tests/ai-vision.test.mjs tests/ai-engines.test.mjs tests/ai-gateway-resilience.test.mjs
```

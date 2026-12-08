# BÁO CÁO PHÂN HỆ & BẰNG CHỨNG TUẦN 14 — HOÀNG LÂM TÙNG

**Thành viên:** Hoàng Lâm Tùng  
**Phân hệ phụ trách:** AI Stylist, Thuật toán Layering & Dataset Sản phẩm  
**Phạm vi:** Nhiệm vụ Tuần 14 (`Technical Evaluation – Giai đoạn 1`)

---

## 1. CÁC ĐẦU VIỆC ĐÃ HOÀN THÀNH (KÈM BẰNG CHỨNG)

### 1.1. Router & API AI Stylist (`backend/src/routes/stylist.routes.mjs`)
* Hoàn thiện và đồng bộ async với `store` (PostgreSQL Supabase / SQLite `:memory:` cho test) trên cả 3 endpoints:
  * `GET /api/conversations/{id}` (`200`, `404 NOT_FOUND` khi sai hoặc khác phiên sở hữu)
  * `POST /api/chat` (`200`, `422 INVALID_MESSAGE` cho tin nhắn rỗng hoặc > 500 ký tự, `409 CHAT_BUSY`, `409 SESSION_CHANGED`, `429 RATE_LIMIT` giới hạn 20 req/phút)
  * `POST /api/stylist/validate-outfit` (`200`, `422 INVALID_OUTFIT` khi `productIds` rỗng, sai kiểu hoặc không khớp sản phẩm nào)

### 1.2. API Design Patterns (`rules.mjs`, `llm.mjs`, `validateAndOrderOutfit`)
* **Strategy / Fallback Pattern (`POST /api/chat`):**
  * `backend/src/modules/stylist/rules.mjs` chuẩn hóa câu hỏi tiếng Việt, lọc sản phẩm còn tồn kho (`stock > 0`) theo danh mục, kiểu dáng, dịp mặc, ngân sách, tông da, size (`fitSize`), ghi nhận ngữ cảnh câu hỏi nối tiếp (`followup`) và chốt danh sách thẻ sản phẩm `cards` có thật trong catalog.
  * `backend/src/modules/stylist/llm.mjs` (Gemini API → OpenAI API) chỉ nhận danh sách sản phẩm đã chọn để trau chuốt câu tư vấn tiếng Việt; khi không có API key hoặc upstream lỗi/timeout sẽ tự fallback về `reply.text` từ `rules.mjs`, chống hallucination `productId`.
* **Validation / Layering Pipeline & Combo Pricing (`validateAndOrderOutfit`, `calculateComboPricing`):**
  * Phân bổ 4 vị trí mặc (`bottom`, `top`, `dress`, `outer` cho `blazer`), xử lý xung đột trùng slot (món mới thay thế món cũ) và xung đột giữa `dress` với `top`/`bottom`, đồng thời trả về mảng `notifications` và sắp xếp đúng thứ tự mặc lớp `layer_level: 1 → 2` (`bottom → top → dress → outer`).
  * Chuẩn hóa hàm dùng chung `calculateComboPricing()` tại `shared/contracts/index.mjs` cho cả `POST /api/stylist/validate-outfit` và Checkout `POST /api/orders` (`catalog-cart.routes.mjs`): tự động giảm **5%** (`COMBO_DISCOUNT_RATE = 0.05`) khi set đồ có từ **2 danh mục (`category`) khác nhau trở lên**.

### 1.3. Dataset & Các lỗi đã kiểm tra và sửa
* Chuẩn hóa bộ catalog **17 sản phẩm active** (`data/catalog.mjs`) kèm đủ ảnh thẻ `.webp` (`frontend/public/images/products/`) và ảnh tách nền `.png` (`frontend/public/images/garments/`).
* Sửa 2 lỗi phát hiện khi kiểm thử `backend/src/modules/stylist/rules.mjs`:
  1. Đưa nhận diện `shirtdress | dam so mi | vay so mi` lên trước `so mi | shirt` để truy vấn *"đầm sơ mi dưới 750k"* không bị bắt nhầm thành `cut = 'shirt'`.
  2. Chuyển so khớp màu sản phẩm từ `.includes(color)` sang kiểm tra ranh giới từ để màu `"Đen"` (`den`) không khớp nhầm vào `"Xanh denim"` (`denim`).

### 1.4. Tài liệu OpenAPI 3.0 & Slide Tuần 14
* Cập nhật `docs/api/03-stylist-chat.json` bổ sung ví dụ request/response thực tế cho `/api/chat` và `/api/stylist/validate-outfit` (bao gồm cả trường hợp trùng slot trả `notifications`, trường hợp Đầm thay Áo/Quần và cấu trúc `pricing` giảm giá combo 5%), chạy `npm.cmd run openapi:export` đồng bộ `docs/api/openapi.json` (**27 paths**).
* Hoàn thiện nội dung của Tùng trên `docs/tuan-14/Slide_Tuan14_Khung_co_ban.pptx`:
  * **Slide 5:** Thêm ví dụ JSON `orderedItems` và `notifications` thực tế.
  * **Slide 7:** Cập nhật kết quả `20/20 Stylist PASS · K05/06/07/09 API PASS` và 2 lỗi `rules.mjs` đã sửa.

---

## 2. KẾT QUẢ KIỂM THỬ (TEST EVIDENCE)

* **Lệnh chạy:** `npm.cmd run openapi:export; npm.cmd test; npm.cmd run build`
* **Kết quả thực tế:**
  * `openapi:export`: Exported OpenAPI (**27 paths**) → `docs/api/openapi.json`.
  * `npm.cmd test`: **16/16 tests PASS** (`0 fail`, `0 skipped`), trong đó:
    * `tests/demo.test.mjs`: Kiểm chứng **20 kịch bản tư vấn tiếng Việt** (`ranked`), câu hỏi nối tiếp (`followup`), tư vấn cổ áo theo `faceShape`, gợi ý size theo số đo và luồng `POST /api/chat`.
    * `tests/soa.test.mjs` — `Service 03 (Tung)`: Kiểm chứng `422 INVALID_OUTFIT` (mảng rỗng, sai kiểu, ID không tồn tại), sắp xếp `layer_level: 1 → 2`, tính giá & giảm giá combo 5% (`pricing`), xung đột Đầm ↔ Áo/Quần (`K06`), `422 INVALID_MESSAGE` (rỗng / > 500 ký tự), `409 CHAT_BUSY` + fallback từ Gemini lỗi sang `rules.mjs`, và `GET /api/conversations/:id` (`200` / `404`).
  * `npm.cmd run build`: `vite build` thành công, không lỗi.

---

## 3. PHẦN TRÌNH BÀY CỦA TÙNG TRƯỚC THẦY (TUẦN 14)

1. **Slide 5 & Code (`stylist.routes.mjs`, `rules.mjs`, `llm.mjs`):**
   * Giải thích **Strategy / Fallback Pattern** (Rules chọn sản phẩm thật trong kho, LLM chỉ diễn đạt và tự fallback về Rules nếu lỗi) và thuật toán `validateAndOrderOutfit`.
2. **Demo Swagger UI (`/api/docs`) & Web App:**
   * Trên Swagger: chạy `POST /api/stylist/validate-outfit` với `["navy-blazer", "blue-jeans", "black-trouser", "sage-tee"]` để minh họa `orderedItems` (`layer_level 1 → 2`) và mảng `notifications`.
   * Trên Web: hỏi Chatbot *"Phối set đi làm dưới 1,2 triệu"* → bấm *"Phối cả set này"* điều hướng sang Phòng phối đồ AI.

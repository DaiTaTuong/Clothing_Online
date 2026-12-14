# API AS A PRODUCT & DEVELOPER EXPERIENCE (QUICKSTART GUIDE)

**Dự án:** FORME° Studio — Fashion E-Commerce, AI Stylist & Virtual Try-On API  
**Phạm vi:** Tuần 15 — Final Defense (Mục A.4 & Sản phẩm bắt buộc B.2)  
**Phụ trách chính:** Nguyễn Xuân Tường *(Catalog, Checkout & DX)*  
**Tài liệu liên quan:** `docs/api/openapi.json`, Swagger UI (`GET /api/docs`), `docs/postman/FORME_Studio_API.postman_collection.json`

---

## 1. GIÁ TRỊ SẢN PHẨM API (API AS A PRODUCT)

### 1.1. Giá trị mang lại cho API Consumers
Thay vì chỉ phục vụ một giao diện web đơn lẻ, bộ API SOA của **FORME° Studio (42 paths / 48 operations)** được thiết kế để có thể tích hợp lại như một sản phẩm dịch vụ cho nhiều nhóm consumer:
* **Đội ngũ Frontend / Mobile App (Web, iOS, Android):** Sử dụng trọn bộ 5 phân hệ (Identity, Catalog/Checkout, AI Stylist, Media/Jobs, AI Vision) mà không cần xử lý nghiệp vụ kiểm kho, tính giảm giá combo, hay quản lý GPU.
* **Các cửa hàng thời trang bên thứ ba (B2B / Partner Shops):** Có thể nhúng riêng phân hệ **AI Stylist (`/api/chat`, `/api/stylist/validate-outfit`)** hoặc **Virtual Try-On (`/api/ai/validate-and-matting`, `/api/ai/try-on`)** vào trang chi tiết sản phẩm của họ để tăng tỷ lệ chốt đơn và giảm tỷ lệ hoàn hàng do chọn sai kiểu/size.
* **Hệ thống quản trị vận hành (Back-office / ERP):** Đồng bộ tồn kho theo thời gian thực qua `PATCH /api/admin/inventory` và giám sát số liệu hệ thống qua `GET /api/admin/overview`, `GET /api/health`.

### 1.2. Các trường hợp sử dụng chính (Core Use Cases)
1. **Mua sắm không cần đăng nhập trước (Guest-first Commerce):** Khách vãng lai được cấp phiên `g:<uuid>` ngay lần gọi đầu, có thể lưu số đo, chat stylist, thêm giỏ hàng, thử đồ và đặt hàng; khi đăng ký/đăng nhập, toàn bộ giỏ hàng, đơn hàng và lịch sử thử đồ được gộp nguyên tử sang tài khoản (`mergeSession`).
2. **Tư vấn phối đồ & kiểm tra xung đột tự động:** Gọi `POST /api/chat` hoặc `POST /api/stylist/validate-outfit` để sắp xếp thứ tự lớp (`bottom → top → dress → outer`), loại bỏ xung đột slot và tự động tính ưu đãi combo 5%.
3. **Thử đồ ảo bất đồng bộ (Async Virtual Try-On):** Chuẩn hóa ảnh người dùng ở Bước 1, đẩy yêu cầu thử đồ ở Bước 2 nhận ngay `202 Accepted` + `jobId`, sau đó poll `GET /api/jobs/:id` (hoặc nhận ngay `200 OK` khi trúng cache SHA-256).

### 1.3. Chỉ số đánh giá thành công (KPIs & SLOs)

| Nhóm chỉ số | Chỉ số cụ thể | Mục tiêu (Target / SLO) | Cách đo kiểm |
| :--- | :--- | :--- | :--- |
| **Hiệu năng (Performance)** | Latency `p95` cho Read/Checkout APIs | `< 200 ms` | Load test (`scripts/load-test.mjs`) |
| **Hiệu năng AI Cache** | Latency `p95` cho Try-On **Cache Hit** | `< 150 ms` | Benchmark Gateway SHA-256 Cache |
| **Độ tin cậy (Reliability)** | Error rate (`5xx`) cho core APIs | `< 0.5%` | Automated test + Load test |
| **Chuyển đổi (Business)** | Tỷ lệ chuyển đổi Try-On → Checkout (`tryOnJobId != null`) | Theo dõi qua cột `try_on_job_id` bảng `orders` | Truy vấn DB / Admin overview |
| **Trải nghiệm Dev (DX)** | Time-to-First-Call (TTFC) cho developer mới | `< 5 phút` từ lúc clone repo | Quickstart Guide & Postman Collection |

---

## 2. QUICKSTART GUIDE (5 PHÚT CHẠY THỬ)

### Bước 1: Cài đặt & Khởi động hệ thống
```bash
# 1. Cài đặt dependencies (yêu cầu Node.js >= 24)
npm install

# 2. Cấu hình môi trường (.env có DATABASE_URL tới PostgreSQL/Supabase)
cp .env.example .env

# 3. Khởi tạo bảng & nạp dữ liệu mẫu (17 sản phẩm mẫu chuẩn hóa + tồn kho động)
npm run db:seed

# 4. Build frontend & chạy Gateway (mặc định http://127.0.0.1:5173)
npm run build
npm start
```
* **Swagger UI (tương tác trực tiếp):** `http://127.0.0.1:5173/api/docs`
* **OpenAPI JSON 3.0.3:** `http://127.0.0.1:5173/api/openapi.json`
* **Health Check:** `GET http://127.0.0.1:5173/api/health` → `{ "status": "ok" }`

---

## 3. HƯỚNG DẪN XÁC THỰC & BẢO MẬT (AUTHENTICATION)

Hệ thống sử dụng **Cookie Session (`forme_sid`)** với cờ `HttpOnly; SameSite=Lax` (và `Secure` khi `COOKIE_SECURE=1`), kết hợp kiểm tra header `Origin` chống CSRF cho các request ghi (`POST`, `PUT`, `PATCH`, `DELETE`).

| Loại phiên | Cách nhận diện | Quyền hạn |
| :--- | :--- | :--- |
| **Guest (`g:<uuid>`)** | Tự động cấp cookie `forme_sid` ở bất kỳ lệnh gọi API đầu tiên nào (VD: `GET /api/session`). | Xem sản phẩm, lưu số đo, chat stylist, thêm giỏ, thử đồ (TTL 24h), đặt hàng. |
| **Member (`u:<uuid>`)** | `POST /api/auth/register` hoặc `POST /api/auth/login`. | Toàn bộ quyền của Guest + lưu lịch sử thử đồ lâu dài (30 ngày) + đồng bộ đa thiết bị. |
| **Admin (`role: admin`)** | Đăng nhập tài khoản quản trị demo (`studio@forme.demo` / `FormeStudio2026!`, bật `DEMO_ADMIN=1`). | Quyền Member + `GET /api/admin/overview` + `PATCH /api/admin/inventory`. |

> **Lưu ý khi dùng `curl`:** Dùng cờ `-c cookies.txt -b cookies.txt` để tự động lưu và gửi lại cookie phiên `forme_sid`. Nếu gửi từ trình duyệt/origin khác, cần khớp `Origin: http://127.0.0.1:5173` (hoặc cấu hình `PUBLIC_ORIGIN`).

---

## 4. WORKFLOW TÍCH HỢP HOÀN CHỈNH (END-TO-END INTEGRATION)

Dưới đây là 1 workflow tích hợp hoàn chỉnh bằng `curl` cho developer bên thứ ba, đi từ khởi tạo phiên → tìm kiếm → kiểm tra phối đồ → thêm giỏ hàng → đặt đơn → đọc đơn hàng theo chuẩn `v2`:

### 4.1. Khởi tạo phiên & kiểm tra trạng thái hệ thống
```bash
curl -s -c cookies.txt http://127.0.0.1:5173/api/session
```

### 4.2. Lấy danh sách sản phẩm có phân trang & tồn kho thực tế
```bash
curl -s -b cookies.txt "http://127.0.0.1:5173/api/products?page=1&limit=4&category=tops"
```
**Ví dụ Response (`200 OK`):**
```json
{
  "items": [
    {
      "id": "rose-knit",
      "name": "Áo dệt kim Rosé",
      "category": "tops",
      "price": 459000,
      "stock": { "S": 6, "M": 8, "L": 5 }
    }
  ],
  "total": 12,
  "page": 1,
  "limit": 4,
  "totalPages": 3
}
```

### 4.3. Gọi AI Stylist kiểm tra xung đột slot & thứ tự lớp (`validate-outfit`)
```bash
curl -s -b cookies.txt -X POST http://127.0.0.1:5173/api/stylist/validate-outfit \
  -H "Content-Type: application/json" \
  -d '{"productIds": ["rose-knit", "tailored-trouser", "navy-blazer"]}'
```
**Ví dụ Response (`200 OK`):** trả về `orderedItems` đã sắp xếp `bottom → top → outer`, `notifications: []` và `pricing` (áp dụng giảm giá combo 5%).

### 4.4. Thêm cả bộ vào giỏ hàng nguyên tử (Atomic Outfit Add)
```bash
curl -s -b cookies.txt -X POST http://127.0.0.1:5173/api/cart/items \
  -H "Content-Type: application/json" \
  -d '{"items": [{"productId": "rose-knit", "size": "M", "quantity": 1}, {"productId": "tailored-trouser", "size": "M", "quantity": 1}]}'
```

### 4.5. Tạo đơn hàng (Checkout) — Trừ tồn kho & xóa giỏ nguyên tử
```bash
curl -i -s -b cookies.txt -X POST http://127.0.0.1:5173/api/orders \
  -H "Content-Type: application/json" \
  -d '{
    "shippingInfo": {
      "fullName": "Nguyễn Xuân Tường",
      "phone": "0901234567",
      "address": "123 Cầu Giấy, Hà Nội",
      "note": "Giao giờ hành chính"
    },
    "paymentMethod": "momo"
  }'
```
**Ví dụ Response (`201 Created`):** trả kèm header `Location: /api/orders/<orderId>` và object `order` đã tính giá server-side.

### 4.6. Đọc danh sách đơn hàng bằng phiên bản `v2` (khuyến nghị)
```bash
curl -i -s -b cookies.txt "http://127.0.0.1:5173/api/v2/orders?page=1&limit=10"
```
**Ví dụ Response (`200 OK`, header `X-API-Version: 2.0`):** trả về envelope `{ data, meta, links }` với `pricing.currency = "VND"` và `status = { code, label }`.

### 4.7. Media & Async Request-Reply (Thành)

Giữ cùng cookie `forme_sid` trong toàn bộ workflow. Upload dùng **JSON data URI base64**, không dùng multipart. Request ghi từ trình duyệt phải có `Origin` trùng server (hoặc `PUBLIC_ORIGIN` đã cấu hình).

**Luồng 2D để kiểm tra tích hợp khi không có GPU:**

```javascript
// Chạy trong console trên website FORME đang mở; chọn ảnh JPEG/PNG/WebP >=64×64.
const file = await new Promise(resolve => {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp';
  input.onchange = () => resolve(input.files[0]); input.click();
});
const image = await new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result); reader.onerror = reject;
  reader.readAsDataURL(file);
});
async function request(path, body, method = body === undefined ? 'GET' : 'POST') {
  const response = await fetch(path, { method, credentials: 'same-origin',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw Error(`${response.status}: ${data.code} - ${data.message}`);
  return { status: response.status, data };
}
const uploaded = await request('/api/media', { image }); // 201
let queued = await request('/api/try-ons', { // 202; ảnh minh họa 2D
  productId: 'rose-knit', profileVersion: uploaded.data.profileVersion, mode: '2d'
});
let job = queued.data, interval = 500;
const deadline = Date.now() + 15 * 60 * 1000;
while (['queued', 'processing'].includes(job.status)) {
  if (Date.now() > deadline) throw Error('Hết thời gian chờ job');
  await new Promise(resolve => setTimeout(resolve, interval));
  job = (await request(`/api/jobs/${encodeURIComponent(job.jobId)}`)).data;
  interval = Math.min(5000, interval * 2);
}
if (job.status !== 'completed' || !job.imageUrl) throw Error(job.error || 'Job failed');
console.log(job.imageUrl); // GET bằng cùng cookie -> PNG private, no-store
await request(`/api/try-ons/${encodeURIComponent(job.jobId)}`, {}, 'PATCH');
console.log((await request('/api/try-ons')).data.items);
```

**Luồng AI người thật:** thay upload/khởi tạo 2D bằng `POST /api/ai/validate-and-matting` (`{ image, keepBackground: true, preferredFraming: "full_body" }`), rồi `POST /api/ai/try-on` (`{ personImage: prepared.image, framing: prepared.framing, items: [{ id: "rose-knit" }] }`). Chỉ dùng món/slot được bước chuẩn bị ảnh hỗ trợ. AI trả **202** cho job mới/đang chạy hoặc **200** cùng `cached: true` cho cache đã hoàn tất; dùng chung vòng polling ở trên. Khi checkout gửi `tryOnJobId: job.jobId` để server liên kết đúng lượt thử thuộc owner và sản phẩm trong đơn.

Ví dụ trạng thái: `202 { "jobId": "<uuid>", "status": "queued", "imageUrl": null }` → `GET /api/jobs/<uuid>` trả `200 { "status": "processing", ... }` → `200 { "status": "completed", "imageUrl": "/api/media/<uuid>", ... }`. HTTP `200` của polling chỉ xác nhận đọc thành công; nếu `status: "failed"` phải dừng và hiển thị `error`/`errorCode`.

| Tình huống | Hành vi consumer |
| --- | --- |
| Upload vượt JSON 7.000.000 bytes | `413 BODY_LIMIT`; nén/resize trước khi base64. |
| Ảnh hỏng, giả MIME, nhỏ hơn 64×64 hoặc base64 quá 6.991.000 ký tự | `422 INVALID_IMAGE`; yêu cầu chọn lại ảnh. |
| Upload lần 13/phút; avatar + try-on lần 36/phút/owner | `429 RATE_LIMIT`; dừng spam, chờ qua cửa sổ 60 giây. Không tạo cookie mới để né quota. |
| Job/media của người khác, không tồn tại hoặc hết TTL | `404 NOT_FOUND`; dừng polling. |
| Upload/profile thay đổi trước khi tạo job | `409 STALE_PROFILE`; đọc lại session hoặc dùng `profileVersion` mới nhất từ upload. |

Media/job mặc định TTL 24 giờ. Lưu job hoàn tất gia hạn 30 ngày cho user, 24 giờ cho Guest. Bằng chứng kiểm thử: [media-jobs.test.mjs](../../tests/media-jobs.test.mjs); số liệu tải và giới hạn thực nghiệm: [Performance_Evidence.md](Performance_Evidence.md).

---

## 5. HƯỚNG PHÁT TRIỂN TIẾP THEO & MÔ HÌNH PUBLIC API

Để phát triển FORME° Studio từ hệ thống nội bộ lên nền tảng **Public API / SaaS** cho đối tác thương mại điện tử:
1. **Cơ chế xác thực đối tác:** Bổ sung **API Key / OAuth 2.0 Client Credentials** bên cạnh Cookie Session, tách riêng tenant (`tenant_id`) ở tầng database.
2. **Mô hình phân tầng dịch vụ (Service Tiers & Rate-Limit):**
   * **Free / Sandbox:** 60 req/phút cho Catalog/Stylist, 20 lượt Try-On/ngày (watermark hoặc độ phân giải tiêu chuẩn).
   * **Pro (B2B Shop):** 600 req/phút, 1.000 lượt Try-On/ngày, ưu tiên GPU queue, SLA `99.5%`.
   * **Enterprise:** Dedicated GPU workers, custom catalog embedding, Webhook callback & SLA `99.9%`.
3. **Nâng cấp kiến trúc bất đồng bộ & trải nghiệm tích hợp:**
   * Bổ sung **Webhook (`POST <partner_callback_url>`)** kèm chữ ký HMAC-SHA256 để thay thế polling `GET /api/jobs/:id`.
   * Bổ sung **Idempotency-Key** cho `POST /api/orders` và hoàn thiện bộ tích hợp SDK / B2B webhooks.
   * Xuất bản **SDK nhẹ (TypeScript/Python)** sinh tự động từ `docs/api/openapi.json`.

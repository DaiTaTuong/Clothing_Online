# Kịch bản Demo Final Defense — Tuần 15

**Điều phối:** Nguyễn Phúc Thành. **Thời lượng:** khoảng 10 phút + Q&A. Phần lớn thời gian dành cho chất lượng API. Số liệu chỉ đọc từ bằng chứng đi kèm, không dùng mục tiêu SLO thay kết quả đo.

## 1. Chuẩn bị trước buổi bảo vệ

- Terminal ở thư mục gốc repo; Node >=24, dependencies đã cài bằng `npm.cmd ci`. Build bằng `npm.cmd run build`.
- Mở sẵn `Performance_Evidence.md`, `evidence/perf/backend/charts.svg`, `evidence/tests/` và `evidence/demo/`.
- Website thật: cấu hình `.env` theo README rồi `npm.cmd run dev:ai`. Kiểm tra `/api/health`, `/api/ai/status` và readiness trước khi chọn demo GPU. Không mở `.env`, cookie hoặc dữ liệu người thật lên màn hình chiếu.
- Demo/test tự động dùng SQLite in-memory riêng; không cần kết nối Supabase và không ghi vào database thật. AI giả lập trong browser smoke phải được giới thiệu đúng là kiểm tra hợp đồng/workflow, không phải CatVTON thật.
- Tùng/Lợi/Trí chuẩn bị kết quả phân hệ của mình. Lưu ý: `tests/security.test.mjs` (9/9 PASS) và `ai-service/test_*.py` (42/42 PASS) đã được merge vào repo; riêng thư mục benchmark GPU RTX 3050 tuần 15 (`evidence/ai-benchmark/`) nếu chưa có thì trình bày trung thực như giới hạn còn lại, không khẳng định đã đo GPU.

## 2. Phân vai và timeline

| Phút | Người trình bày | Thao tác | Bằng chứng cần chỉ ra |
| --- | --- | --- | --- |
| 0–2 | Thành + Tường | Shop → Stylist → thử đồ → checkout; dùng ảnh/cache đã chuẩn bị, tránh chờ inference dài. | Đơn có `tryOnJobId`, giỏ rỗng, restore lịch sử. Ảnh AI thật chỉ trình bày khi service sẵn sàng. |
| 2–4 | Tùng | Chạy test + coverage hoặc mở log từ lần chạy đã lưu. | Pass/fail, độ phủ từng module và phần chưa kiểm thử; không nhầm số test runner với số kịch bản nghiệp vụ. |
| 4–6 | Lợi + Thành | Chạy `npm.cmd run test:media`; mở test IDOR. Lợi nối tiếp Auth/RBAC/CSRF bằng suite của Lợi khi đã merge. | User A sở hữu tài nguyên; B/Guest GET/DELETE/PATCH bị 404, DB không đổi; A vẫn đọc/lưu được; `413` và `429` đúng biên quota. |
| 6–8 | Thành + Trí | Chạy load ngắn bên dưới, đối chiếu bảng 30s và polling experiment. Trí trình bày benchmark GPU độc lập. | p50/p95/p99, req/s, số mẫu; tách 5xx/network/429; nêu SQLite + loopback + không GPU. |
| 8–10 | Tường | Gọi Orders v1/v2 với cùng cookie trên Swagger/Postman hoặc browser console. | v1 có `Deprecation`, `Sunset`, `Link`; v2 đổi envelope/tiền tệ/trạng thái; migration và DX. |
| Sau đó | Cả nhóm | Q&A, mở file code/test/commit tương ứng. | Mỗi người giải thích phần mình phụ trách và giới hạn của bằng chứng. |

## 3. Lệnh chạy live

Test Media/Jobs mất vài giây, có đủ ownership, payload size, quota và TTL:

```powershell
npm.cmd run test:media
```

Test toàn dự án và coverage (Tùng giải thích số liệu):

```powershell
node --test --experimental-test-coverage tests/*.test.mjs
```

Load demo nhẹ, **không ghi đè bằng chứng 30s đã chốt**:

```powershell
node scripts/load-test.mjs --vus 10 --duration 10 --warmup 1 --scenarios read --out .runtime/qa/week15-live-load
Get-Content .runtime/qa/week15-live-load/summary.csv
```

Chạy lại toàn bộ ma trận đã dùng cho báo cáo (khoảng 5 phút):

```powershell
node scripts/load-test.mjs --vus 10,25,50 --duration 30 --warmup 2 --out .runtime/qa/week15-recheck
```

Minh họa v1/v2 trên website đã có phiên và ít nhất một đơn hàng:

```javascript
const v1 = await fetch('/api/v1/orders');
console.log(v1.status, v1.headers.get('Deprecation'), v1.headers.get('Sunset'), v1.headers.get('Link'), await v1.json());
const v2 = await fetch('/api/v2/orders?page=1&limit=10');
console.log(v2.status, v2.headers.get('X-API-Version'), await v2.json());
```

## 4. Dự phòng khi mất mạng/GPU hoặc demo chậm

| Sự cố | Hành động ngay |
| --- | --- |
| Supabase/mạng lỗi | Dừng ghi dữ liệu thật; chuyển sang log/screenshot `evidence/demo/` hoặc browser smoke cô lập. Nêu rõ DB trong smoke là SQLite. |
| GPU chưa sẵn sàng/OOM/timeout | Show response lỗi và tính độc lập của Shop/Checkout; mở benchmark/ảnh AI thật do Trí cung cấp khi có. Không lấy ảnh 2D hoặc ảnh mock để nhận là CatVTON. |
| Load live dao động vì máy đang trình chiếu | Mở `summary.json`, raw CSV nén và chart lần đo 30s. Giải thích CPU và client/server dùng chung máy. |
| Test live lỗi | Đọc tên test/requestId, mở log đã chốt để đối chiếu; ghi nhận fail mới, không bỏ qua hoặc sửa số pass trên slide. |

Browser smoke tái hiện được từ mã có sẵn (Chrome/Playwright đã cài; AI upstream giả lập):

```powershell
npm.cmd run build
npm.cmd run test:e2e
# Report + ảnh: .runtime/qa/e2e-demo/
```

Muốn quay video cho buổi tập tiếp theo:

```powershell
$env:E2E_RECORD_VIDEO='1'
npm.cmd run test:e2e
Remove-Item Env:E2E_RECORD_VIDEO
# Video .webm: .runtime/qa/e2e-demo/video/
```

Bộ dự phòng bàn giao gồm report JSON và ảnh màn hình từ lần chạy thật của browser smoke. Không có video inference GPU tuần 15 trong bộ này. UUID trong report thuộc DB đã đóng; mở ảnh đi kèm hoặc chạy lại script thay vì gọi lại URL cũ.

Mở trực tiếp [report](evidence/demo/report.json), [log browser smoke](evidence/demo/browser-smoke.txt), [trước/sau (ảnh mock)](evidence/demo/04-before-after.png), [checkout](evidence/demo/05-checkout.png), [đơn thành công](evidence/demo/06-order-success.png) và [khôi phục lịch sử](evidence/demo/07-restored-history.png). Browser smoke đã được đồng bộ tên sản phẩm theo catalog hiện tại, không còn chờ tên áo cũ.

## 5. Nội dung nói của Thành (~90 giây)

“Em phụ trách đánh giá tải Backend và kiểm thử Media/Jobs. Em dùng worker pool HTTP với 10, 25, 50 phiên riêng, mỗi phiên chỉ có một request đang chạy. Mỗi kịch bản đo 30 giây sau warmup; DB SQLite cô lập. Em đo thời gian đến khi đọc hết response, lưu raw samples để kiểm tra lại percentile và throughput.

Tải đọc không có think time; tải ghi có chu kỳ 250ms và tải media tối thiểu 6 giây, nên không so req/s của chúng như cùng một phép đo sức chịu tải. Em tách lỗi 5xx, lỗi mạng và 429 do quota. Với job, 202 chỉ là nhận việc; 200 khi polling vẫn phải kiểm tra completed/failed.

Polling quá dày sinh nhiều lượt GET không làm render nhanh hơn. Em so fixed 25ms với backoff trong cùng điều kiện; bảng báo cáo cho biết mức giảm request và độ trễ phát hiện hoàn tất. Đây là thử nghiệm chính sách client, không phải số liệu GPU. Phần GPU/VRAM/cache miss-hit do Trí đo riêng.

Em cũng kiểm tra user B và Guest không đọc/xóa media, không đọc hay gia hạn job của user A; sau yêu cầu bị từ chối thì dữ liệu không đổi. Payload quá lớn và quota có ca kiểm thử ở đúng ngưỡng.”

## 6. Câu hỏi dự kiến

- **Vì sao benchmark không dùng Supabase?** Để tái hiện offline và tách chi phí Backend khỏi mạng/DB từ xa. Cần đo thêm PostgreSQL trước khi cam kết năng lực triển khai thật.
- **429 có phải lỗi hệ thống?** Không; vẫn tính vào tổng non-success, đồng thời báo riêng với 5xx và lỗi mạng. Tải media chính được pace để không cố tình đo quota thay hiệu năng xử lý.
- **Backoff có làm chậm kết quả?** Có thể tăng thời gian nhận biết sau khi render xong; báo cả số polling lẫn observed completion latency. GPU 30–45s nên cân nhắc cap vài giây hoặc webhook có xác thực.
- **Tại sao IDOR trả 404?** Không tiết lộ tài nguyên của người khác có tồn tại. Điều kiện owner và TTL được kiểm tra khi đọc; PATCH/DELETE dùng cùng ràng buộc.
- **Có chứng minh cả hệ thống an toàn không?** Các test chỉ chứng minh những luồng và trạng thái đã nêu; Lợi phụ trách review rộng hơn, TLS và vận hành production là phần riêng.

# Kịch bản Demo Final Defense — Tuần 15

**Điều phối:** Nguyễn Phúc Thành. **Thời lượng:** khoảng 12 phút + Q&A. Phần lớn thời gian dành cho bằng chứng đánh giá chất lượng API (kiểm thử, bảo mật, **monitoring**, hiệu năng và lifecycle). Số liệu chỉ đọc từ bằng chứng đi kèm, không dùng mục tiêu SLO thay kết quả đo.

## 1. Chuẩn bị trước buổi bảo vệ

- Terminal ở thư mục gốc repo; Node >=24, dependencies đã cài bằng `npm.cmd ci`. Build bằng `npm.cmd run build`.
- Mở sẵn `Performance_Evidence.md`, `Test_Generation_Standards.md`, `Monitoring_Observability.md` *(sau khi Lợi/Tùng merge)*, `evidence/perf/backend/charts.svg`, `evidence/perf/repeated/charts.svg`, `evidence/tests/`, `evidence/ai-benchmark/` và `evidence/demo/`.
- Website thật: cấu hình `.env` theo README rồi `npm.cmd run dev:ai`. Kiểm tra `/api/health`, `/api/ai/status` và readiness trước khi chọn demo GPU. Không mở `.env`, cookie hoặc dữ liệu người thật lên màn hình chiếu.
- Demo/test tự động dùng SQLite in-memory riêng; không cần kết nối Supabase và không ghi vào database thật. AI giả lập trong browser smoke phải được giới thiệu đúng là kiểm tra hợp đồng/workflow, không phải CatVTON thật.
- Trạng thái bằng chứng hiện tại (đối chiếu trước giờ bảo vệ để khớp số cuối sau khi Tùng/Trí/Lợi merge PR): `tests/security.test.mjs` (**9/9 PASS**), `tests/media-jobs.test.mjs` (**8/8 PASS**), Node suite gần nhất trong `node-tests-coverage.txt` (**54/54 PASS** — Tùng sẽ chạy lại sau khi gộp `vercel-tunnel.test.mjs` và `monitoring.test.mjs`), Python AI trong `AI_Python_Tests_Tri.md` (**46/46 PASS** — Trí cập nhật lại sau khi sửa `test_app.py`/`test_catvton.py`), và **benchmark CatVTON thực tế trên AMD RX 9060 XT 16 GB** đã có tại `evidence/ai-benchmark/` (lưu ý trung thực: chưa có log đo trên RTX 3050 6 GB).

## 2. Phân vai và timeline

| Phút | Người trình bày | Thao tác | Bằng chứng cần chỉ ra |
| --- | --- | --- | --- |
| 0–2 | Thành + Tường | Shop → Stylist → thử đồ → checkout; dùng ảnh/cache đã chuẩn bị, tránh chờ inference dài. | Đơn có `tryOnJobId`, giỏ rỗng, restore lịch sử. Ảnh AI thật chỉ trình bày khi service sẵn sàng. |
| 2–4 | Tùng | Mở `Test_Generation_Standards.md` chỉ 1 ví dụ **Boundary Value + Decision Table + RTM**, sau đó chạy test + coverage (hoặc mở log đã chốt). | Tiêu chuẩn sinh test rõ ràng, pass/fail, độ phủ từng module và phần chưa kiểm thử; không nhầm số test runner với số kịch bản nghiệp vụ. |
| 4–6 | Lợi + Thành | Chạy `npm.cmd run test:media` và `node --test tests/security.test.mjs`; nối tiếp **Demo Monitoring Live** (`X-Request-Id`, `/api/health/ready`, `/api/metrics?format=json`). | User A sở hữu tài nguyên; B/Guest GET/DELETE/PATCH bị `404`, DB không đổi; `413` và `429` đúng biên quota; header `X-Request-Id`, bộ đếm request, latency p50/p95 và lưu lượng `v1`/`v2`. |
| 6–9 | Thành + Trí | Chạy load ngắn bên dưới, đối chiếu ma trận lặp 3 lần (`repeated/`) và thí nghiệm polling backoff. Trí trình bày benchmark GPU RX 9060 XT (`evidence/ai-benchmark/`). | Median/min/max p50/p95/p99, req/s, RSS peak, event-loop lag, overhead `/api/health`; tách 5xx/network/429; nêu rõ giới hạn SQLite loopback và chưa có RTX 3050. |
| 9–11 | Tường | Gọi Orders `v1`/`v2` với cùng cookie trên Swagger/Postman hoặc browser console (và đối chiếu bộ đếm `v1`/`v2` nếu `/api/metrics` đã merge). | `v1` có `Deprecation`, `Sunset`, `Link`; `v2` đổi envelope/tiền tệ/trạng thái; migration và DX. |
| 11–12 | Cả nhóm | Q&A, mở file code/test/commit tương ứng. | Mỗi người giải thích phần mình phụ trách và giới hạn của bằng chứng. |

## 3. Lệnh chạy live

Test Media/Jobs mất ~2 giây, có đủ ownership, payload size, quota và TTL:

```powershell
npm.cmd run test:media
```

Test toàn dự án và coverage (Tùng giải thích tiêu chuẩn sinh test & số liệu):

```powershell
node --test --experimental-test-coverage tests/*.test.mjs
```

Demo **Monitoring** (Lợi — kiểm tra header `X-Request-Id`, health và metrics khi server đang chạy):

```powershell
curl.exe -i http://127.0.0.1:5173/api/health
# Sau khi PR Monitoring của Lợi merge vào main:
curl.exe -i http://127.0.0.1:5173/api/health/ready
curl.exe -s -b cookies.txt "http://127.0.0.1:5173/api/metrics?format=json"
```

Load demo nhẹ, **không ghi đè bằng chứng đã chốt**:

```powershell
node scripts/load-test.mjs --vus 10 --duration 10 --warmup 1 --scenarios read,health --out .runtime/qa/week15-live-load
Get-Content .runtime/qa/week15-live-load/summary.csv
```

Chạy lại ma trận lặp 3 lần (có median/min/max, RSS peak & event-loop lag):

```powershell
node scripts/load-test.mjs --vus 10,25,50 --duration 10 --warmup 1 --runs 3 --scenarios read,stateful,media,health --out .runtime/qa/week15-repeated-recheck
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

## 5. Nội dung nói của Thành (~90–120 giây)

“Em phụ trách đánh giá tải Backend, kiểm thử Media/Jobs và điều phối demo bảo vệ. Em dùng worker pool HTTP độc lập với 10, 25, 50 phiên riêng, mỗi phiên chỉ có một request in-flight. Ngoài baseline 30 giây, em bổ sung chế độ **lặp nhiều lần (`--runs 3`)** để báo **median cùng khoảng min–max**, đồng thời đo thêm **peak RSS/Heap, event-loop lag (`monitorEventLoopDelay`)** và **overhead của `/api/health`** *(tự động nhận diện thêm `/api/health/ready` và `/api/metrics?format=json` ngay khi nhánh Monitoring merge)*.

Tải đọc chạy closed-loop không think time; tải ghi có chu kỳ 250ms và tải media tối thiểu 6 giây nên không so throughput giữa các nhóm như cùng một phép đo saturation. Em tách riêng lỗi 5xx, lỗi mạng và 429 do quota; với job bất đồng bộ, `202` chỉ là nhận việc, `200` khi polling vẫn phải kiểm tra trạng thái `completed`/`failed`.

Trong thử nghiệm chính sách polling ở 10 VUs, backoff `100–1600ms` giảm **82,19%** lượt GET so với fixed `25ms` (`842 → 150`), đổi lại tăng `183,86ms` độ trễ nhận biết hoàn tất. Frontend hiện vẫn poll cố định `1s` — số đo này là cơ sở để nâng cấp client hoặc chuyển sang webhook/SSE. Phần GPU/VRAM/cache miss-hit do Trí đo riêng trên RX 9060 XT 16 GB.

Về bảo mật Media/Jobs, user B và Guest không đọc/xóa media, không đọc hay gia hạn job của user A (trả `404` và DB không đổi); JSON vượt `7 MB` trả `413`, giả MIME trả `422`, và quota upload (`12/phút`) / tạo job (`35/phút`) trả `429` đúng biên.”

## 6. Câu hỏi dự kiến

- **Vì sao benchmark không dùng Supabase/PostgreSQL?** Để tái hiện offline, cô lập chi phí Backend khỏi độ trễ mạng/DB từ xa. Trên máy này hiện chưa cài Docker nên chưa chạy đối chứng PostgreSQL container; nhóm ghi rõ đây là baseline SQLite local, không dùng làm SLA PostgreSQL production.
- **Tại sao phải chạy lặp 3 lần (`--runs 3`)?** Máy Windows chạy chung ứng dụng nền nên 1 lượt đo dễ nhiễu. Lặp 3 lần báo `median [min–max]` giúp nhận diện dao động và đáng tin cậy hơn chỉ lấy 1 con số đơn lẻ.
- **429 có phải lỗi hệ thống?** Không; vẫn tính vào tổng non-success, đồng thời báo riêng với 5xx và lỗi mạng. Tải media chính được pace để không cố tình đo quota thay hiệu năng xử lý.
- **Backoff có làm chậm kết quả?** Có thể tăng thời gian nhận biết sau khi render xong (`+183,86ms` ở mô hình 2D); báo cả số polling lẫn observed completion latency. Với AI nhiều chục giây nên cap backoff 3–5s + jitter hoặc dùng webhook HMAC-SHA256 / SSE.
- **Tại sao IDOR trả 404 thay vì 403?** Không tiết lộ tài nguyên của người khác có tồn tại (chống resource enumeration). Điều kiện `owner` và TTL (`expires > now()`) được kiểm tra trực tiếp trong truy vấn SQL khi GET/PATCH/DELETE.
- **Tại sao số liệu `evidence/perf/backend/` từng khác với `Performance_Evidence.md`?** Đã phát hiện khi rà soát cuối: `backend/summary.json` cũ do một lần chạy trên máy `i5-12450H` (`Node v24.20.0`) ghi đè lên lần chạy gốc `i7-13620H` (`Node v26.13.1`). Nhóm đã chuẩn hóa bằng thư mục `evidence/perf/repeated/` đo trực tiếp trên `i7-13620H` (`Node v26.13.1`) và ghi rõ nguồn gốc từng file bằng chứng.
- **Event-loop lag là gì và đo thế nào?** Là độ trễ giữa lúc timer đáng lẽ chạy và lúc event loop thực sự thực thi nó (đo bằng `monitorEventLoopDelay`). Nếu lag p95 tăng cao chứng tỏ tác vụ đồng bộ (parse JSON lớn, SQLite sync, Sharp) đang chặn thread chính của Node.
- **Có chứng minh cả hệ thống an toàn không?** Test Media/Jobs chỉ chứng minh ownership, biên payload, MIME và quota cho phân hệ 04; Lợi phụ trách review toàn hệ thống (`tests/security.test.mjs`, Cognito, CSRF, Risk Matrix).

# Kịch bản demo E2E đã kiểm tra — 08/12/2026

## 1. Kết luận để chốt buổi demo

**Chốt demo trên máy hiện tại: chạy trực tiếp nghiệp vụ tìm đồ → Stylist → chọn set/size → Mua ngay cả bộ → COD → xem đơn; trình bày phần sinh ảnh AI bằng minh chứng GPU đã có.** Chỉ chuyển sang sinh ảnh AI trực tiếp sau khi chạy thử thành công trên dịch vụ thật trước buổi trình bày.

Đã kiểm tra trên nhánh `feat/tuan-14-thanh-ai-vision`, sau commit `b77b349`, bao gồm các bản sửa chưa commit của lần rà soát này. Gateway, frontend và SQLite chạy thật trong kiểm thử. Luồng trình duyệt đầy đủ, bao gồm sinh ảnh/lưu/cache, đã qua với **AI upstream giả lập**; kết quả này xác nhận kết nối và nghiệp vụ, không xác nhận chất lượng hay khả năng chạy model thật.

Máy kiểm tra có PyTorch `2.6.0+cpu`, không có CUDA. Với VITON-HD + DWPose:

- Chuẩn bị ảnh `dataset/test/person/0213.jpg` thành công trong **5,81 giây**, xác minh ảnh toàn thân, engine `dwpose-body25+lip20`.
- Yêu cầu thử áo được Gateway nhận bằng `202 Accepted`, nhưng sau **37,53 giây** job chuyển sang `failed`, mã `AI_UNAVAILABLE`; tiến trình Python thoát trong lúc inference, chưa có ảnh đầu ra.
- Chưa xác định nguyên nhân tiến trình thoát. Không kết luận đã hết RAM chỉ từ hiện tượng này.
- `/health` báo `ready=true`, `preprocessingReady=true`, nhưng `modelLoaded=false` trước lượt thử. Health/preflight không thay thế một lượt sinh ảnh thành công.
- CatVTON chưa có model cục bộ. VITON-HD chỉ thử **một áo thân trên**, không sinh ảnh cả set áo + quần.

**Điểm còn chặn demo AI trực tiếp:** chưa có một lượt inference hoàn tất trên cấu hình CPU hiện tại. Không dùng ảnh giả lập làm minh chứng AI thật.

## 2. Chuẩn bị trước buổi demo

Chạy từ thư mục gốc bằng PowerShell. Ví dụ dưới đây dùng file SQLite riêng để diễn tập, không cần sửa database dùng chung:

```powershell
$env:DATABASE_URL='.runtime/forme-demo-e2e.sqlite'
$env:AI_SERVICE_URL='http://127.0.0.1:5001'
$env:DEMO_ADMIN='1'
$env:PORT='5173'
npm.cmd run dev
```

Mở `http://127.0.0.1:5173`. Vào **Tài khoản → Vào bằng tài khoản quản trị demo**; tài khoản `studio@forme.demo` / `FormeStudio2026!`. Trước khi bắt đầu, xóa hết món trong giỏ. Không cần chạy `db:seed` cho kịch bản này; seed có thể tạo sẵn món trong giỏ làm lệch tổng tiền.

Nếu chuẩn bị dịch vụ AI ở terminal khác, môi trường đã có trên máy này là `.venv-ai` (launcher cũng nhận `.venv`):

```powershell
$env:VTON_ENGINE='viton-hd'
$env:VITON_POSE_BACKEND='dwpose'
$env:VITON_DEVICE='cpu'
$env:VITON_PRECISION='fp32'
$env:PYTHONDONTWRITEBYTECODE='1'
$env:AI_PORT='5001'
npm.cmd run ai
```

Đây là lệnh tái hiện cấu hình CPU đã kiểm tra, **chưa đủ điều kiện dùng cho demo sinh ảnh thành công**. Trên máy GPU cần cài PyTorch CUDA, model và các thành phần chuẩn bị ảnh tương ứng, cấu hình thiết bị phù hợp, rồi chạy thử đầy đủ. Môi trường PostgreSQL/Supabase chưa được kiểm thử trực tiếp trong lần này; nếu buổi demo yêu cầu PostgreSQL, cấu hình database đó và diễn tập lại trước.

## 3. Kịch bản chính trên máy hiện tại — khoảng 6 phút

| Thời gian | Thao tác | Kết quả cần chỉ ra |
| --- | --- | --- |
| 0:00–0:30 | Đăng nhập demo, xác nhận giỏ trống. | Có phiên người dùng, mở được cửa hàng và tài khoản. |
| 0:30–1:00 | Tìm `áo dệt kim đi làm cho da ngăm dưới 500k`. | Có **Áo dệt kim Rosé**, giá **459.000 ₫**. |
| 1:00–1:45 | Mở AI Stylist, nhập `Phối set đi làm dưới 1,2 triệu`. | Gợi ý **Rosé + Jeans ống đứng Indigo**, tổng niêm yết **1.038.000 ₫**. Chọn **Phối cả set này**. Stylist có chế độ luật/fallback, không mặc định tuyên bố đây là phản hồi LLM. |
| 1:45–2:15 | Trong phòng thử đồ chọn size **M** cho cả hai món. | Set có `rose-knit` và `blue-jeans`, mỗi món một chiếc. Đây là lựa chọn mua hàng; chưa tuyên bố AI đã tạo ảnh hai món. |
| 2:15–3:00 | Giới thiệu hai bước chuẩn bị ảnh và thử đồ; mở minh chứng GPU ở mục 6. | Nói rõ ảnh đã được sinh ở lần chạy GPU trước. Trên CPU hiện tại, chuẩn bị ảnh đã qua nhưng sinh ảnh còn lỗi. Không bấm chờ inference trong kịch bản chính. |
| 3:00–4:00 | Quay lại phòng thử đồ, bấm **Mua ngay cả bộ (Đi tới Tính tiền)**. | Sang `/checkout`, đủ hai món size M, tạm tính **1.038.000 ₫**, giảm combo 5% **51.900 ₫**, còn **986.100 ₫**. Giỏ có sẵn món khác sẽ được tính cùng, vì vậy cần giỏ trống lúc bắt đầu. |
| 4:00–4:45 | Điền thông tin mẫu và đặt **COD**. | Hiện **Đặt hàng thành công**, có mã đơn, giỏ về 0. |
| 4:45–5:30 | Vào **Tài khoản**, kiểm tra đơn vừa tạo, tải lại trang. | Đơn vẫn còn và đúng tổng tiền. Ở kịch bản không sinh ảnh, không kỳ vọng nhãn đã thử AI hay `tryOnJobId`. |
| 5:30–6:00 | Chỉ ra báo cáo kiểm thử E2E và ảnh chụp ở mục 6. | Phân biệt phần nghiệp vụ chạy thật, AI giả lập trong bài test, và minh chứng model GPU có sẵn. |

Thông tin giao hàng mẫu: **Nguyễn Phúc Thành**, **0901234567**, **12 Nguyễn Trãi, TP.HCM**. Đây là dữ liệu diễn tập.

Chỉ chọn COD. Hệ thống hiện ghi nhận đơn hàng, chưa tích hợp giao dịch thanh toán trực tuyến; catalog/tồn kho là dữ liệu tĩnh, chưa trừ kho sau đặt hàng.

## 4. Kịch bản AI trực tiếp — chỉ dùng sau khi diễn tập đạt

### VITON-HD: thử một áo, mua set ở bước riêng

1. Chọn riêng `rose-knit`, size M; dùng ảnh đã chạy thử thành công trên đúng dịch vụ sắp trình bày.
2. **Bước 1: Chuẩn bị ảnh** → **Bước 2: Thử đồ**. Chỉ đi tiếp khi job `completed` và ảnh kết quả tải được.
3. **Lưu kết quả**, mở so sánh trước/sau, kéo thanh so sánh. Gửi lại cùng yêu cầu để chỉ ra cache.
4. **Mua ngay cả bộ** lúc này chỉ mua áo đang chọn; tổng **459.000 ₫**, không có giảm combo. Đặt COD, xem đơn và liên kết lượt thử.
5. Mở lịch sử đã lưu, tải lại trang, kiểm tra ảnh gốc và kết quả còn hiển thị. Sau đó demo set hai món theo mục 3, nói rõ đây là nghiệp vụ mua set.

### CatVTON: luồng set hai món đầy đủ

Chỉ dùng khi dịch vụ CatVTON thật đã cài model, báo hỗ trợ nhiều món và đã chạy thử thành công. Với Rosé + Indigo, thực hiện mục 3 nhưng thêm chuẩn bị ảnh → sinh ảnh hai món → lưu → so sánh → cache trước khi mua. Đơn **986.100 ₫** phải liên kết đúng lượt thử hoàn tất; mở lại lịch sử để kiểm tra khả năng khôi phục ảnh sau tải lại.

Không đem giới hạn nhiều món của CatVTON áp vào VITON-HD.

## 5. Kiểm thử đã thực hiện và lỗi đã sửa

| Kiểm tra | Kết quả | Phạm vi |
| --- | --- | --- |
| `npm.cmd test` | **19/19 qua** | API, phiên, checkout, nghiệp vụ và hồi quy. |
| Python `unittest` | **17/17 qua** | Unit test AI, không thay thế inference model thật. |
| `npm.cmd run build` | **Qua** | Build frontend. |
| `npm.cmd run test:e2e` | **Qua** | Chrome + Gateway + SQLite thật; AI giả lập. Login → search → Stylist → set → chuẩn bị → async job → lưu/so sánh/cache → mua → COD → liên kết đơn → khôi phục lịch sử. |
| `npm.cmd run test:checkout` | **Qua** | Desktop, tablet 768px, mobile 390px; size, giỏ có sẵn, giảm giá, tải lại, hết hàng và quay lại phòng thử đồ. |
| `npm.cmd run test:browser` | **Qua** | Browser smoke với upstream AI giả lập, gồm job/cache/lịch sử và lỗi. |
| `npm.cmd run openapi:export` | **Qua**, 27 paths | Cập nhật spec API thêm cả bộ vào giỏ. |
| AI thật trên CPU | **Chuẩn bị qua, sinh ảnh thất bại** | Chưa đủ điều kiện demo AI trực tiếp. |

Các bản sửa trong lần rà soát:

- **Thêm set dang dở:** trước đây món đầu có thể vào giỏ trước khi món sau báo hết hàng. API nay kiểm tra cả bộ trước khi lưu; lỗi một món giữ nguyên giỏ, tránh thêm lặp khi thử lại.
- **Mất đơn khách sau đăng ký/đăng nhập:** chuyển quyền sở hữu đơn cùng phiên khi gộp tài khoản; đã có hồi quy đăng ký sau đặt hàng.
- **Quay lại phòng thử đồ mất món chọn:** link từ checkout giữ danh sách sản phẩm trong giỏ.
- **Gửi đặt hàng lặp ở giỏ dạng drawer:** thêm khóa trong lúc chờ request. Đây là bảo vệ thao tác phía giao diện, chưa phải idempotency cho mọi request API.
- **Launcher bỏ sót Python cục bộ:** nhận cả `.venv` và `.venv-ai`.

Nếu cần minh họa lỗi có kiểm soát, chọn một trường hợp ngắn: thêm số lượng `999` vào giỏ trả `422`, hoặc đơn thiếu thông tin giao hàng không được tạo. Với AI cần phân biệt lỗi đầu vào tại Gateway (`400`) và lỗi xác minh ảnh từ upstream (`422`); job lỗi không có ảnh kết quả. Không dùng lỗi AI đang chặn làm nhánh chính của buổi trình bày.

## 6. Lệnh chạy lại và minh chứng

```powershell
npm.cmd run build
npm.cmd run test:e2e
npm.cmd run test:checkout
npm.cmd run test:browser
```

Test E2E dùng database SQLite `:memory:` tách biệt, khởi chạy dịch vụ ở cổng tự chọn rồi đóng khi xong. Cần Chrome cài trên máy; có thể đổi channel bằng `PLAYWRIGHT_CHANNEL`. Không cần server đang mở cho ba bài browser trên. Báo cáo/ảnh được ghi vào `.runtime` và không đưa lên Git.

- [Báo cáo E2E giả lập AI](../../.runtime/qa/e2e-demo/report.json).
- Ảnh trong [thư mục E2E](../../.runtime/qa/e2e-demo/): `01-shop-search.png`, `02-stylist.png`, `03-prepared.png`, `04-before-after.png`, `05-checkout.png`, `06-order-success.png`, `07-restored-history.png`.
- [Báo cáo lần chạy AI thật thất bại](../../.runtime/qa/e2e-live/report.json).
- [Ảnh so sánh model đã chạy trên GPU](../../models/VITON-HD/training/20261208-alias-partial/comparisons/overview.jpg) và [ảnh inference qua engine của service](../../models/VITON-HD/training/20261208-alias-partial/service-inference.png).
- [Bối cảnh và giới hạn của kết quả GPU](../../models/VITON-HD/training/20261208-alias-partial/README.md): inference 4,36 giây là đầu vào đã chuẩn bị, không bao gồm toàn bộ pipeline upload/pose/parser. Đây là lần chạy trước, không phải kết quả CPU trong đợt kiểm tra này.

Muốn diễn tập với AI thật, khởi chạy service, chạy một lượt warm-up thành công rồi dùng:

```powershell
$env:AI_SERVICE_URL='http://127.0.0.1:5001'
$env:E2E_PERSON_IMAGE='dataset/test/person/0213.jpg'
npm.cmd run test:e2e -- --live-ai
```

Chế độ `--live-ai` hiện diễn tập **một áo**, ghi vào `.runtime/qa/e2e-live-browser/`. Nếu thất bại, giữ báo cáo lỗi và quay về kịch bản chính ở mục 3. Các URL media/job của bài test in-memory không còn dùng được sau khi test đóng; dùng ảnh chụp và JSON để trình bày lại. Mặc định không quay video; tùy chọn `E2E_RECORD_VIDEO=1` cần FFmpeg của Playwright.

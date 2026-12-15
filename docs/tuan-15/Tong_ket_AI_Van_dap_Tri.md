# Tổng kết kỹ thuật AI & chuẩn bị vấn đáp — An Đức Minh Trí

Phần của mục A.5 và C trong [bản phân công](Phan_cong_nhiem_vu_Report_Tuan15.md) §3.5. Số liệu lấy từ [AI_Benchmark_Tri.md](evidence/ai-benchmark/AI_Benchmark_Tri.md) và [AI_Python_Tests_Tri.md](evidence/tests/AI_Python_Tests_Tri.md).

## 1. Tóm tắt 60 giây

> Em phụ trách phân hệ 05, AI Vision. Đây là một service Python/FastAPI riêng, gateway Node gọi qua HTTP. Người dùng tải ảnh, service tách vùng quần áo bằng SegFormer, rồi CatVTON vẽ lại vùng đó theo món đồ đã chọn. Một món mất khoảng 77 giây nên gateway trả `202` trong khoảng 0,1 giây và chạy job nền; trình duyệt hỏi trạng thái. Gửi lại đúng yêu cầu cũ thì cache SHA-256 trả trong 65 mili giây, nhanh hơn khoảng 1.170 lần. Em đo trên RX 9060 XT 16 GB; chưa có số đo trên RTX 3050 6 GB.

| Con số cần nhớ | Giá trị |
| :--- | :--- |
| Bước 1, chuẩn bị ảnh | p50 4,39 s · p95 4,87 s |
| Cache miss 1 / 2 / 3 món (đầu-cuối) | 76,6 s / 146,2 s / 216,4 s |
| Cache hit | 65,4 ms · p95 90,4 ms (99 request, 0 lỗi) |
| VRAM đỉnh | 7,4 GiB (tensor thực dùng khoảng 4,2 GiB) |
| Tối ưu attention trên ROCm | 1 món 156,7 s → 43,4 s (đo trực tiếp trên runtime, DPM++ 20 bước) |
| Cấu hình đang chạy | DDIM 30 bước; đo trực tiếp trên runtime: 67,2 s/món, DPM++ 20 bước 45,7 s, DPM++ 15 bước 33,5 s |
| HR-VITON tự train | SSIM 0,8629 · FID 13,75 / 16,18 (2.032 cặp) |
| Test | Python 57/57 · gateway AI 11/11 · coverage nhánh toàn service 66% |

## 2. Luồng một lượt thử đồ

1. `POST /api/ai/validate-and-matting`: gateway kiểm tra ảnh thật (`sharp`), AI service đưa về 768×1024 và tách vùng.
2. `POST /api/ai/try-on`: gateway tự xác định loại món từ catalog, tính khoá cache. Trúng cache trả `200`; chưa có thì tạo job và trả `202`.
3. Hàng đợi trong gateway gửi từng job sang AI service. Nhiều món chạy nối tiếp: quần, đầm, áo, áo khoác; ảnh ra của món trước là ảnh vào của món sau.
4. Trình duyệt hỏi `GET /api/jobs/:id` mỗi giây, xong thì tải `GET /api/media/:id`. Ảnh tự xoá sau 24 giờ, hoặc 30 ngày nếu người dùng đã đăng nhập và bấm lưu.

## 3. Hạn chế kỹ thuật

| # | Hạn chế | Nguyên nhân | Hướng xử lý |
| :-: | :--- | :--- | :--- |
| 1 | **Viền bàn tay, cổ tay đôi khi bị vẽ lại** | `segformer_b2_clothes` chỉ có nhãn "tay", không tách bàn tay. Code coi 15% xa vai nhất là bàn tay và giữ nguyên phần đó. Tư thế gập tay làm ước lượng lệch | Dùng keypoint cổ tay (DWPose, đã có trong HR-VITON) hoặc model phân vùng có nhãn bàn tay |
| 2 | **Chậm khi cache miss**, khoảng 72–77 s mỗi món | 30 bước UNet chiếm khoảng 86% thời gian | DPM++ 15 bước nhanh gấp đôi, nhìn tương đương trên 3 cặp ảnh; cần thử thêm ảnh trước khi đổi mặc định; TensorRT hoặc MIGraphX |
| 3 | **GPU 6 GB phải chuyển VAE ↔ UNet qua CPU** | Không đủ VRAM giữ cả hai | Ép offload trên RX 9060 XT (DPM++ 20 bước): 46,1 s thay vì 43,4 s. **Chưa đo trên RTX 3050**, không suy ra số cho card đó |
| 4 | **CatVTON không chặn ảnh nhiều người** | Luồng CatVTON chỉ kiểm tra có người và có đầu. Đã thử ảnh ghép hai người: vẫn được chấp nhận. Chỉ HR-VITON và VITON-HD chặn, nhờ nhận dạng tư thế | Đếm người ở Bước 1 trước khi tách vùng |
| 5 | **Phối nhiều món dùng chung một bản đồ vùng** | Vùng cơ thể tách một lần từ ảnh gốc, không tách lại sau mỗi món | Tách vùng lại sau từng món, thêm khoảng 3 s mỗi món |
| 6 | **Chưa có điểm chất lượng của CatVTON** | SSIM, FID, CLIP trong báo cáo là của HR-VITON | Chạy CatVTON trên cùng 2.032 cặp |
| 7 | **Hàng đợi nằm trong RAM của gateway** | Một tiến trình, một hàng đợi; khởi động lại thì job đang chạy thành `failed` | Redis/BullMQ và GPU worker riêng |
| 8 | **Render quá 300 giây từng báo lỗi `AI_UNAVAILABLE`** | `fetch` của Node tự ngắt sau 300 s, dù `AI_TRYON_TIMEOUT_MS` đặt 600 s | **Đã xử lý ở PR #51:** nộp job rồi hỏi kết quả bằng request ngắn; một lượt 458 s đã chạy xong |
| 9 | **Ảnh chỉ để tham khảo, không xác nhận size** | Model vẽ ảnh 2D, không biết số đo | Đã ghi trong `warnings` của mỗi kết quả |

## 4. Bài học

- **Đo trước khi tối ưu.** Tăng chunk attention từ 1024 lên 4096 tưởng sẽ nhanh hơn; đo ra chậm hơn (17,8 s so với 6,8 s mỗi bước). Thứ giúp nhanh gấp 4 phần attention là đổi phép tính sang matmul + softmax.
- **Cùng API không có nghĩa cùng hiệu năng.** PyTorch ROCm dùng chung `torch.cuda`, nhưng trên Windows thiếu kernel attention tiết kiệm bộ nhớ nên đòi 36 GiB. Code phải dò khả năng thật lúc chạy, không đoán theo tên card.
- **Khoá cache phải chứa phiên bản model.** Thiếu nó, nâng cấp model xong vẫn trả ảnh cũ.
- **Báo lỗi rõ tốt hơn trả ảnh giả.** AI lỗi thì job `failed` kèm lý do, không thay bằng ảnh 2D.
- **Test đạt không có nghĩa là mọi engine đều đạt.** Ca "nhiều người" chạy trên engine cũ nên không phát hiện hạn chế số 4 ở CatVTON.

## 5. Câu hỏi vấn đáp dự kiến

**Vì sao tách AI thành service riêng?**
Model cần Python, PyTorch và GPU, còn gateway là Node. Tách ra thì AI hết bộ nhớ hay tắt, cửa hàng và thanh toán vẫn chạy: gateway trả `503` riêng cho thử đồ. Đổi engine cũng không phải sửa gateway.
*Mở:* `ai-service/app.py`, `backend/src/modules/tryon/client.mjs`.

**Vì sao trả `202` mà không giữ kết nối?**
Render 72–207 giây, giữ kết nối lâu dễ bị trình duyệt hoặc proxy cắt. `202` nghĩa là đã nhận việc, chưa phải đã xong; client phải hỏi `/api/jobs/:id` và kiểm tra `completed` hay `failed`.
*Mở:* `queueAiTryOn` trong `backend/src/modules/tryon/jobs.mjs`.

**Khoá cache gồm những gì? Hai người dùng có dùng chung không?**
Engine, phiên bản model, phiên bản tiền xử lý, địa chỉ AI service, ảnh người, từng món (mã, loại, ảnh) và khung hình. Không dùng chung: truy vấn luôn kèm `owner`, vì kết quả chứa ảnh của người dùng.
*Mở:* biến `key` trong `backend/src/routes/ai-vision.routes.mjs`.

**Con số 1.170 lần có công bằng không?**
Đó là 76,6 s chia 65,4 ms, cho cùng một yêu cầu gửi lại. Nó không có nghĩa hệ thống nhanh hơn 1.170 lần với ảnh mới: ảnh mới luôn là cache miss.

**Vì sao không đo trên RTX 3050 như phân công?**
Máy của em là RX 9060 XT. Em ghi đúng phần cứng đã đo, không quy đổi. Script `npm run bench:ai` chạy lại được trên máy RTX 3050.

**Hai người cùng bấm thử thì sao?**
Job xếp hàng, GPU chạy từng job một, nên người sau chờ thêm. Hàng đợi tối đa 16 job (`AI_MAX_QUEUE`), đầy thì trả `429 AI_QUEUE_FULL`. Benchmark chỉ đo một request đồng thời.

**Chia khúc attention có làm đổi kết quả không?**
Không đổi công thức: mỗi khúc query vẫn nhân với toàn bộ key và value, chỉ khác cách chia bộ nhớ. Có test so với hàm gốc của PyTorch.
*Mở:* `chunked_attention` trong `ai-service/catvton/pipeline.py`, `CatVtonAcceleratorTests` trong `ai-service/test_catvton.py`.

**Đổi model lúc job đang chạy thì sao?**
Gateway ghi `modelVersion` lúc nhận job và so với kết quả trả về. Lệch thì job `failed` với `VTON_VERSION_MISMATCH`. Muốn quay lại engine cũ: đặt `VTON_ENGINE=hr-viton` rồi khởi động lại.
*Mở:* `inferTryOn` trong `client.mjs`, `engines.mjs`, [Lifecycle_Plan.md](Lifecycle_Plan.md) §3.

**File giả ảnh hoặc ảnh cực lớn thì sao?**
Không tin nhãn MIME: gateway và AI service đều đọc byte thật, chỉ nhận PNG, JPEG, WebP, tối đa 25 triệu điểm ảnh. Có test với GIF, PHP, HTML đội lốt ảnh và ảnh 30 triệu điểm ảnh nặng vài KB.

**Coverage `pipeline.py` chỉ 26%, vì sao?**
Phần còn lại cần trọng số và GPU nên không chạy trong unit test. Phần đó được kiểm chứng bằng benchmark chạy thật: 123 request, 0 lỗi. Đây là bằng chứng chạy được, không thay cho unit test.

**Vì sao 1 món từ 49 giây lên 72 giây?**
Nhóm đổi mặc định từ DPM++ 20 bước sang DDIM 30 bước, VAE chạy fp32 để tránh lệch màu. Đo đối chứng cùng buổi, DPM++ 20 bước vẫn là 45,9 s. Chưa có điểm chất lượng để chứng minh phần chậm thêm là đáng.
*Mở:* `CatVtonSettings` trong `ai-service/catvton/config.py`.

**CatVTON khác HR-VITON thế nào?**
HR-VITON bẻ cong ảnh áo theo dáng rồi ghép (GAN), chỉ một áo trên, nhóm tự train. CatVTON là mô hình khuếch tán, đặt ảnh người cạnh ảnh món đồ và vẽ lại vùng che; hỗ trợ 4 loại món, dùng trọng số có sẵn (giấy phép phi thương mại CC BY-NC-SA).

## 6. Trước giờ demo

1. Bật AI service sớm và chạy thử một bộ: lượt đầu mất khoảng 2 phút, các lượt sau khoảng 72 s mỗi món. Tắt game và ứng dụng nặng.
2. Mở `GET /api/ai/status`, kiểm tra `ready: true` và `engine: catvton`.
3. Chuẩn bị sẵn một lượt đã render để bấm lại, cho thấy cache hit.
4. Dùng ảnh một người, thấy rõ mặt và hai tay buông; tránh ảnh nhiều người (hạn chế số 4).
5. Nếu mọi lượt render đều lỗi: khởi động lại AI service (lỗi GPU không tự phục hồi). Vẫn lỗi thì mở `evidence/ai-benchmark/`, không dùng ảnh 2D thay thế.

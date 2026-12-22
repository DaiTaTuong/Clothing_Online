# AI service

![AI_service_p1_0.png](AI service_files/AI_service_p1_0.png)

**FORME° STUDIO (NHÓM 8) • SERVICE-ORIENTED ARCHITECTURE**

# AI SERVICE ARCHITECTURE, BENCHMARK & QUALITY REPORT

Báo cáo Phân hệ AI Vision Virtual Try-On (CatVTON / HR-VITON / VITON-HD) & AI Stylist (LLM/Rules) **Microservice:**FastAPI Python ( ai-service/app.py , cổng **Ngày cập nhật:**22/12/2026 **Engine hiện hành:**CatVTON ( mix-48k-1024 , DDIM 30 **Triển khai Live:**RTX 3050 6GB (CUDA) qua Cloudflare Tunnel bước)

## ~1,230× 64 / 64 0.8629 16 ms

Tăng tốc nhờ Cache SHA-256 Python Unit Tests PASS HR-VITON SSIM (Tự train) Chaos Recovery MTTR

### 1. Kiến trúc AI Microservice & Tích hợp SOA

Trong kiến trúc SOA của FORME° Studio, năng lực AI được tách thành 2 dịch vụ độc lập có khả năng chịu lỗi (fault- isolated):

**AI Vision Virtual Try-On Microservice (** ai-service/app.py **):**Viết bằng Python FastAPI, giao tiếp với API Gateway ( backend/src/routes/ai-vision.routes.mjs ) qua HTTP/HTTPS có bảo vệ headerX-AI-Token . Quy trình gồm 2 bước:

```
1. **Bước 1 — Validate & Matting (** POST /api/ai/validate-and-matting/jobs **):**Kiểm tra hợp lệ ảnh người,
```

chuẩn hóa khung hình768×1024và phân vùng quần áo bằngsegformer_b2_clothes .

```
2. **Bước 2 — Virtual Try-On (** POST /api/ai/try-on/jobs **):**Trả về202 Acceptedngay trong**52–93 ms**, chạy
```

suy luận nền trên GPU, client/gateway poll trạng thái quaGET /api/jobs/:id(hỗ trợasyncJobs: trueđể không bị Cloudflare Tunnel 100s hay Vercel 300s ngắt kết nối).

**AI Stylist Service (** backend/src/routes/stylist.routes.mjs**):**Hỗ trợ chat tiếng Việt SSE streaming, đa hội thoại, tư vấn size theo chiều cao/cân nặng/BMI, thuật toán kiểm tra xung đột & sắp xếp lớpvalidateAndOrderOutfit ( bottom → top → dress → outer ), tự động fallback mượtllm.mjs (Gemini/OpenAI) ↔ rules.mjskhi hết quota hoặc lỗi mạng.

### 2. Quản lý Vòng đời 3 Thế hệ Mô hình AI (AI Model Lifecycle)

|Thế<br>hệ|Engine<br>( VTON_ENGINE )|Trạng thái|Phạm vi hỗ trợ||Đặc điểm kỹ thuật & Chất lượng||
|---|---|---|---|---|---|---|
|3|catvton|CURRENT|1–3 món ( top,||Diffusion mix-48k-1024 , UNet fp16 + VAE fp32 (chống<br>lệch màu), DDIM 30 bước, segformer-b2-clothes-v4 , hỗ<br>trợ sequential offload cho GPU 6GB.||
|||||top,|Diffusion|mix-4|
||||outer, bottom,<br>dress )||l||
|2|hr-viton|LEGACY|1 áo thân trên||Nhóm tự train (EMA step 30.000 trên 2.032 cặp VITON-HD):<br>SSIM 0.8629, FID 13.75/16.18, CLIP 26.18/27.79. Giữ làm<br>phương án rollback CPU/GPU.||
|1|viton-hd|DEPRECATED|1 áo thân trên||Checkpoint pretrained gốc, chỉ giữ để đối chứng benchmark.||

FORME° Studio (Nhóm 8) — AI service

Trang 1 / 2

<!-- Page 2 -->

**Cơ chế bảo vệ phiên bản & Cache SHA-256:**Khóa cache bao gồmengine + modelVersion + preprocessingVersion +

||DDIM 30 bước + 768×1024 (tổng 123 request chính + 3.188 lượt poll, 0 lỗi):|3. Benchmark Hiệu năng GPU Thực tế (CatVTON qua Gateway)|hash(person) + hash(garments) . Đổi model làm cache cũ tự vô hiệu. Nếu AI service đổi model giữa lúc job chạy, Gateway<br>phát hiện và hủy job với mã VTON_VERSION_MISMATCH , tuyệt đối không trả ảnh giả ( gateway-2d-fallback bị cấm).<br>Đo trực tiếp trên AMD Radeon RX 9060 XT 16 GB (PyTorch ROCm), cấu hình mặc định UNet fp16 + VAE fp32 +||||||
|---|---|---|---|---|---|---|---|---|
|Phép đo thực nghiệm|||Mẫu (n)|Trung bình|p50|p95|VRAM đỉnh|Lỗi|

|Phép đo thực nghiệm|Mẫu (n)|Trung bình|p50|p95|VRAM đỉnh|Lỗi|
|---|---|---|---|---|---|---|
|Bước 1: POST /api/ai/validate-and-matting|8|2.96 s|2.94 s|3.11 s|4.23 GiB|0|
|Bước 2: Gateway nhận job ( 202 Accepted )|5|55 ms|54 ms|60 ms|—|0|
|Bước 2: Cache Miss — 1 món (đầu-cuối)|5|72.2 s|72.2 s|73.4 s|5.28 GiB|0|
|Bước 2: Cache Miss — 2 món (áo + quần)|3|139.6 s|139.5 s|140.9 s|4.71 GiB|0|
|Bước 2: Cache Miss — 3 món (2 áo + quần)|3|206.4 s|206.2 s|207.1 s|4.71 GiB|0|
|Bước 2: Cache Hit SHA-256 ( 200 cached=true )|99|58.5 ms|59.3 ms|81.0 ms|—|0|

**3.1. Tối ưu Attention Chunking trên ROCm (Giảm 3.6× thời gian & Tránh OOM 36 GiB)**

|Cấu hình Attention (DPM++ 20 bước)|1 món|2<br>món|Mỗi bước<br>UNet|VRAM tensor<br>đỉnh|
|---|---|---|---|---|
|Không chia khúc (SDPA math mặc định)|OOM (đòi 36<br>GiB)|—|—|> 16 GB (Crash)|
|Chia khúc 1024, SDPA math|156.7 s|304.4<br>s|~7.5 s|5.63 GB|
|Chia khúc 1024, matmul + softmax<br>( CATVTON_ATTENTION_CHUNK=auto )|43.4 s (3.6×)|87.7 s|~2.1 s|3.74 GB|

### 4. Kiểm thử Tự động, Resilience & Triển khai Production Live

|Bộ kiểm thử AI & Resilience||Kết quả|Độ phủ / Ghi chú|
|---|---|---|---|
|ai-service/test_*.py (FastAPI, Lifecycle, Images, Errors)||46 / 46<br>PASS|Branch coverage 65% ( app.py 80%,<br>viton/images.py 97%)|
|scripts/hrviton/test_*.py (Training & Kaggle Pipeline)||18 / 18<br>PASS|Kiểm thử tiền xử lý & checkpoint pipeline|
|tests/ai-vision.test.mjs , ai-engines.test.mjs , ai-<br>gateway-resilience.test.mjs|||SHA-256 cache, engine fallback, version mismatch<br>guard|
||ai-|23 / 23<br>PASS|SHA-256 cach|
|tests/chaos.test.mjs (AI Shutdown & Fault Isolation)||PASS|Fail-closed 503 VTON_UNAVAILABLE ; Shop/Cart<br>giữ 200 OK ; MTTR = 16 ms|

**Trạng thái Live Production (22/12/2026):** GET https://shopping-online-eight.vercel.app/api/ai/statustrả về

ready: true ,engine: "catvton" ,accelerator: "NVIDIA GeForce RTX 3050 6GB Laptop GPU (cuda)" ,asyncJobs:

truequa Cloudflare Tunnel.

FORME° Studio (Nhóm 8) — AI service

Trang 2 / 2

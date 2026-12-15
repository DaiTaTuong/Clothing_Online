# Benchmark AI Vision — CatVTON qua Gateway (An Đức Minh Trí, Tuần 15)

Phần ghép cho `Performance_Evidence.md` §7 (Thành) và `Bao_cao_cuoi_ky.md` §2.2. Đo ngày 15/12/2026, chạy thật trên GPU qua đúng luồng HTTP mà frontend dùng: không giả lập model, không dùng số tuần 14.

> **Vì sao đo lại:** PR #49 đổi mặc định của CatVTON từ DPM++ 20 bước sang **DDIM 30 bước**, VAE chạy fp32. Số đo ngày 12/12 (48,7 / 98,2 / 143,0 s) là của cấu hình cũ, không còn dùng; bản cũ nằm trong lịch sử git của file này.

## 1. Kết quả chính

| Phép đo | n | Trung bình | p50 | p95 | Lỗi | VRAM đỉnh* |
| :--- | :---: | ---: | ---: | ---: | :---: | :---: |
| **Bước 1** `POST /api/ai/validate-and-matting` (8 ảnh đầu) | 8 | 2,96 s | 2,94 s | 3,11 s | 0 | 4,23 GiB |
| **Bước 2 — Cache miss, 1 món** (nhận job `202`) | 5 | 55 ms | 54 ms | 60 ms | 0 | |
| **Bước 2 — Cache miss, 1 món** (đến khi tải xong ảnh kết quả) | 5 | **72,2 s** | 72,2 s | 73,4 s | 0 | 5,28 GiB |
| **Bước 2 — Cache miss, 2 món** (áo + quần), đầu-cuối | 3 | **139,6 s** | 139,5 s | 140,9 s | 0 | 4,71 GiB |
| **Bước 2 — Cache miss, 3 món** (2 áo + quần), đầu-cuối | 3 | **206,4 s** | 206,2 s | 207,1 s | 0 | 4,71 GiB |
| **Bước 2 — Cache hit SHA-256** (trả `200`, `cached=true`, tải ảnh) | 99 | **58,5 ms** | 59,3 ms | 81,0 ms | 0 (0%) | — |
| Khởi động lạnh (request đầu: nạp trọng số + MIOpen dò thuật toán) | 1 | bước 1: 7,7 s; try-on: 119,3 s | | | 0 | 5,67 GiB |

\* VRAM đỉnh = bộ đếm Windows `GPU Process Memory → Dedicated Usage` của tiến trình AI service, lấy mẫu 500 ms; có tính cả bộ nhớ PyTorch giữ sẵn (caching allocator). Bộ nhớ tensor thực sự cấp phát (`torch.cuda.max_memory_allocated`) là 3,9 GB ([`ddim30-step-timing.txt`](ddim30-step-timing.txt)).

- **Cache hit nhanh hơn cache miss 1 món khoảng 1.230 lần** (72,2 s → 58,5 ms, giảm 99,92%). Thông lượng tuần tự đạt 17,1 request/s khi hit, so với khoảng 0,014 request/s khi miss (GPU xử lý tuần tự từng job).
- **Gateway nhận job trong 52–93 ms** (`202 Accepted`), dù suy luận kéo dài 71–207 s: HTTP không bị chặn theo GPU. Thời gian nhận job tăng theo số món, do gateway đọc ảnh trang phục, mã hoá PNG và băm SHA-256 từng món.
- **Thời gian tăng tuyến tính theo số món, khoảng 70 s mỗi món** (2 món = 1,93×, 3 món = 2,86× so với 1 món), vì mỗi món là một lượt khuếch tán 30 bước, chạy nối tiếp lên ảnh của món trước.
- **Cấu hình mới chậm hơn khoảng 57%:** cùng máy, cùng buổi đo, cùng mã nguồn, DPM++ 20 bước mất trung bình 45,9 s/món (n = 3, [`control-dpm20-requests.csv`](control-dpm20-requests.csv)) so với 72,2 s của DDIM 30 bước.
- 123 request chính (12 bước 1, 12 lượt miss gồm khởi động lạnh, 99 cache hit) và 3.188 lượt poll, **0 lỗi** (0 lỗi mạng, 0 phản hồi 5xx, 0 job `failed`). Mỗi cache hit đều được kiểm tra: trả `200`, `cached=true`, đúng `jobId` của lần miss, ảnh kết quả tải được.

## 2. Điều kiện thực nghiệm

| Hạng mục | Giá trị |
| :--- | :--- |
| GPU | **AMD Radeon RX 9060 XT 16 GB**, driver 32.0.32029.2010 |
| Nền tảng GPU | PyTorch `2.15.0+rocm10.2.0`, HIP 7.17.26434 (Windows) |
| CPU / RAM / OS | AMD Ryzen 5 7500F (12 luồng) / 31,7 GiB / Windows 11 (10.0.26200) |
| Model | CatVTON `mix-48k-1024` trên SD-1.5 inpainting, `modelVersion 9ec20e81419c036d47837639`; parser `segformer-b2-clothes-v4` |
| Cấu hình suy luận | UNet fp16, VAE fp32, DDIM 30 bước, guidance 2.5, seed 42, 768×1024; `CATVTON_OFFLOAD=auto` (giữ model trên GPU vì ≥ 10 GB), `CATVTON_ATTENTION_CHUNK=auto` (chia khúc 1024, matmul + softmax) |
| Gateway | Node v26.7.0, `createApp` trong cùng tiến trình với client benchmark, SQLite `:memory:`; AI service qua HTTP loopback `127.0.0.1:5001` |
| Đồng thời | 1 (hàng đợi GPU của gateway xử lý tuần tự; cache hit gửi tuần tự) |
| Ảnh người | 12 ảnh nửa người, tập test VITON-HD (`00006_00.jpg` … `00069_00.jpg`, khởi động lạnh: `14679_00.jpg`); không đưa vào repo |
| Trang phục | 1 món: `rose-knit`; 2 món: `sage-tee` + `blue-jeans`; 3 món: `sage-tee` + `blue-jeans` + `navy-blazer` |
| Mã nguồn | commit `4fe10e6` (`main` sau PR #49) |

## 3. Cách đo

Script: [`scripts/ai-benchmark.mjs`](../../../../scripts/ai-benchmark.mjs). Mỗi ảnh dùng một phiên (owner) mới, đi đúng luồng của frontend:

1. `POST /api/ai/validate-and-matting` với ảnh gốc → ảnh đã chuẩn bị 768×1024 (**Bước 1**, đo đến khi đọc xong phản hồi).
2. `POST /api/ai/try-on` với ảnh đã chuẩn bị → `202` (**thời gian nhận job**) → poll `GET /api/jobs/:id` mỗi 250 ms → `GET /api/media/:id` tải ảnh kết quả (**thời gian đầu-cuối**, tính từ lúc gửi POST).
3. **Cache hit:** gửi lại đúng request đó 9 lần trên cùng phiên (11 phiên × 9 = 99 request), sau khi cả 11 lượt miss xong.

Request đầu tiên của AI service được tách riêng thành "khởi động lạnh", không tính vào thống kê. Percentile theo nearest rank. Một lượt đo trước đó cùng ngày đã bị loại, vì có game chạy trên cùng máy: 1 món tăng dần từ 84 lên 119 s, và cả 3 lượt 3 món đều lỗi (xem §5). Bảng trên là lượt đo lại từ đầu sau khi tắt game.

Số liệu thô: [`summary.json`](summary.json), từng request: [`requests.csv`](requests.csv), mẫu VRAM: [`vram.csv`](vram.csv).

Tái hiện (AI service đang chạy ở cổng 5001):

```powershell
node scripts/ai-benchmark.mjs --images <thư mục ảnh người> --python F:\hrviton-amd\venv\Scripts\python.exe
```

## 4. Bottleneck và cải tiến

**Bottleneck chính là UNet khuếch tán:** 30 bước × khoảng 2,2 s = 66 s, chiếm khoảng 91% thời gian một món ([`ddim30-step-timing.txt`](ddim30-step-timing.txt)). Phần còn lại gồm chuẩn bị ảnh (SegFormer khoảng 3 s), VAE và truyền ảnh base64.

**Cải tiến đã đo trong tuần này (ROCm trên Windows):** PyTorch ROCm cho Windows không có kernel attention tiết kiệm bộ nhớ. Kernel "math" mặc định đòi cấp phát cả ma trận attention 24k × 24k (36 GiB) nên hết bộ nhớ. Đã chia attention thành khúc 1024 query và tính bằng matmul + softmax. Số đo ngày 12/12 trực tiếp trên runtime, với DPM++ 20 bước (không qua gateway, [`rocm-attention-before-after.txt`](rocm-attention-before-after.txt)):

| | Không chia khúc | Chia khúc, SDPA math | **Chia khúc, matmul + softmax** |
| :--- | :---: | :---: | :---: |
| 1 món (model đã nạp) | lỗi hết bộ nhớ (36 GiB) | 156,7 s | **43,4 s** (nhanh hơn 3,6×) |
| 2 món | — | 304,4 s | **87,7 s** |
| Thời gian mỗi bước UNet | — | khoảng 7,5 s | **khoảng 2,1 s** |
| VRAM tensor đỉnh | — | 5,63 GB | **3,74 GB** |

Thử chunk lớn hơn không nhanh hơn: chunk 4096 mất 17,8 s attention/bước (13,8 GB); chunk 8192 cần 27 GB, vượt 16 GB VRAM.

**Các cải tiến khác đang áp dụng:**

- Cache SHA-256 tại gateway, khoá gồm engine, model version, preprocessing version, ảnh người, từng món và khung hình. Đổi model thì cache tự mất hiệu lực.
- Trả `202 Accepted` kèm job bất đồng bộ.
- fp16 cho UNet (VAE chạy fp32 để tránh lệch màu).
- Tự chọn offload theo VRAM: card ≥ 10 GB giữ model trên GPU; card 6 GB như RTX 3050 vẫn chuyển VAE ↔ UNet qua CPU. Ép offload trên cùng card (đo 12/12, DPM++ 20 bước): 1 món 46,1 s thay vì 43,4 s.
- Cache latent của ảnh trang phục trong engine.

**Đề xuất tiếp theo (chưa đo):**

- So chất lượng DDIM 30 bước với DPM++ 20 bước trên cùng bộ ảnh. Nếu tương đương thì quay lại DPM++ (`CATVTON_SCHEDULER=dpm++`) để giảm khoảng 36% thời gian.
- Render nhiều món trong một lượt khuếch tán, thay vì nối tiếp từng món.
- Tách GPU worker riêng với hàng đợi (Redis/BullMQ), đẩy kết quả qua SSE/webhook thay vì polling.
- Biên dịch model: TensorRT trên NVIDIA, MIGraphX trên AMD.
- Dùng flash attention khi PyTorch ROCm cho Windows hỗ trợ.

## 5. Giới hạn

- **Phần cứng khác phân công:** đo trên RX 9060 XT 16 GB (ROCm), **không phải RTX 3050 6 GB**. Trên card 6 GB, model phải offload, nên mỗi món dự kiến chậm hơn. Chưa có số đo trên máy RTX 3050.
- Mẫu nhỏ (5/3/3 lượt miss) trên một máy, chỉ một request đồng thời. Chưa đo nhiều người dùng cùng gửi request miss; GPU xử lý tuần tự nên thời gian chờ sẽ cộng dồn.
- **Render quá 300 s sẽ lỗi `AI_UNAVAILABLE`:** `fetch` của Node ngắt sau 300 s chờ phản hồi (`UND_ERR_HEADERS_TIMEOUT`, thử riêng: ngắt ở giây 303), dù `AI_TRYON_TIMEOUT_MS` đặt 600 s. Máy rảnh thì 3 món mất 207 s nên chưa chạm ngưỡng; máy bận hoặc GPU yếu hơn có thể vượt.
- **Lỗi GPU không tự phục hồi:** lượt đối chứng của lần đo bị loại gặp `hipErrorLaunchFailure`, hai lượt render ngay sau cũng lỗi; khởi động lại AI service thì chạy bình thường. Chưa rõ nguyên nhân.
- Ảnh VITON-HD đều là ảnh nửa người, nên món quần chỉ phủ phần thân thấy được. Benchmark chỉ đo hiệu năng, không đánh giá chất lượng ảnh. SSIM/FID/CLIP trong `Lifecycle_Plan.md` §3.3 là của HR-VITON; CatVTON chưa có số đo chất lượng. Xem bằng mắt một ảnh (người mặc áo đen dài tay) thấy bàn tay bị phủ thành tay áo và màu áo loang, ở cả cấu hình cũ lẫn mới.
- Cache chỉ trúng khi cùng owner, cùng ảnh, cùng món và cùng model. Ảnh người khác nhau luôn là cache miss.
- Bộ đếm VRAM của Windows tính cả bộ nhớ PyTorch giữ sẵn, nên cao hơn lượng tensor thực dùng.

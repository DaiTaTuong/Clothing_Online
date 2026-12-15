# Benchmark AI Vision — CatVTON qua Gateway (An Đức Minh Trí, Tuần 15)

Phần ghép cho `Performance_Evidence.md` §7 (Thành) và `Bao_cao_cuoi_ky.md` §2.2. Đo ngày 15/12/2026, chạy thật trên GPU qua đúng luồng HTTP mà frontend dùng: không giả lập model, không dùng số tuần 14.

> **Vì sao đo lại:** PR #49 đổi mặc định của CatVTON sang **DDIM 30 bước**, VAE fp32. PR #51 cho VAE xử lý cả ảnh một lần thay vì chia ô (hết loang màu, tốn VRAM hơn) và đổi cách gateway gọi AI service sang nộp job rồi hỏi kết quả. Bảng dưới đo lại sau hai thay đổi này; các số cũ nằm trong lịch sử git của file.

## 1. Kết quả chính

| Phép đo | n | Trung bình | p50 | p95 | Lỗi | VRAM đỉnh* |
| :--- | :---: | ---: | ---: | ---: | :---: | :---: |
| **Bước 1** `POST /api/ai/validate-and-matting` (8 ảnh đầu) | 8 | 4,44 s | 4,39 s | 4,87 s | 0 | 4,83 GiB |
| **Bước 2 — Cache miss, 1 món** (nhận job `202`) | 5 | 58 ms | 56 ms | 72 ms | 0 | |
| **Bước 2 — Cache miss, 1 món** (đến khi tải xong ảnh kết quả) | 5 | **76,6 s** | 77,0 s | 77,8 s | 0 | 7,43 GiB |
| **Bước 2 — Cache miss, 2 món** (áo + quần), đầu-cuối | 3 | **146,2 s** | 146,0 s | 148,1 s | 0 | 7,43 GiB |
| **Bước 2 — Cache miss, 3 món** (2 áo + quần), đầu-cuối | 3 | **216,4 s** | 215,7 s | 218,9 s | 0 | 7,43 GiB |
| **Bước 2 — Cache hit SHA-256** (trả `200`, `cached=true`, tải ảnh) | 99 | **65,4 ms** | 63,9 ms | 90,4 ms | 0 (0%) | — |
| Khởi động lạnh (request đầu: nạp trọng số + MIOpen dò thuật toán) | 1 | bước 1: 9,1 s; try-on: 120,6 s | | | 0 | 6,52 GiB |

\* VRAM đỉnh = bộ đếm Windows `GPU Process Memory → Dedicated Usage` của tiến trình AI service, lấy mẫu 500 ms; có tính cả bộ nhớ PyTorch giữ sẵn (caching allocator). Bộ nhớ tensor thực sự cấp phát (`torch.cuda.max_memory_allocated`) là khoảng 4,2 GiB.

- **Cache hit nhanh hơn cache miss 1 món khoảng 1.170 lần** (76,6 s → 65,4 ms, giảm 99,91%). Thông lượng tuần tự đạt 15,3 request/s khi hit, so với khoảng 0,013 request/s khi miss (GPU xử lý tuần tự từng job).
- **Gateway nhận job trong 50–108 ms** (`202 Accepted`), dù suy luận kéo dài 75–219 s: HTTP không bị chặn theo GPU. Thời gian nhận job tăng theo số món, do gateway đọc ảnh trang phục, mã hoá PNG và băm SHA-256 từng món.
- **Thời gian tăng tuyến tính theo số món, khoảng 72–77 s mỗi món** (2 món = 1,91×, 3 món = 2,82× so với 1 món), vì mỗi món là một lượt khuếch tán 30 bước, chạy nối tiếp lên ảnh của món trước.
- **Chậm hơn lượt đo trước PR #51 khoảng 4 s mỗi món, bước 1 chậm hơn 1,5 s.** Gateway giờ hỏi AI service 2 s một lần nên biết kết quả trễ hơn; phần còn lại chưa xác định. Đổi lại, render quá 300 s không còn bị ngắt.
- **DDIM 30 bước chậm hơn DPM++ 20 bước khoảng 47%:** đo trực tiếp trên runtime, 67,2 s so với 45,7 s mỗi món (n = 3, xem §4).
- 123 request chính (12 bước 1, 12 lượt miss gồm khởi động lạnh, 99 cache hit) và 3.667 lượt poll, **0 lỗi** (0 lỗi mạng, 0 phản hồi 5xx, 0 job `failed`). Mỗi cache hit đều được kiểm tra: trả `200`, `cached=true`, đúng `jobId` của lần miss, ảnh kết quả tải được.

## 2. Điều kiện thực nghiệm

| Hạng mục | Giá trị |
| :--- | :--- |
| GPU | **AMD Radeon RX 9060 XT 16 GB**, driver 32.0.32029.2010 |
| Nền tảng GPU | PyTorch `2.15.0+rocm10.2.0`, HIP 7.17.26434 (Windows) |
| CPU / RAM / OS | AMD Ryzen 5 7500F (12 luồng) / 31,7 GiB / Windows 11 (10.0.26200) |
| Model | CatVTON `mix-48k-1024` trên SD-1.5 inpainting, `modelVersion 0d7baeaa63a5d7c89e0d1e15`; parser `segformer-b2-clothes-v4` |
| Cấu hình suy luận | UNet fp16, VAE fp32, DDIM 30 bước, guidance 2.5, seed 42, 768×1024; `CATVTON_OFFLOAD=auto` (giữ model trên GPU vì ≥ 10 GB), `CATVTON_ATTENTION_CHUNK=auto` (chia khúc 1024, matmul + softmax), `CATVTON_VAE_TILING=auto` (không chia ô; chỉ chia khi hết bộ nhớ) |
| Gateway | Node v26.7.0, `createApp` trong cùng tiến trình với client benchmark, SQLite `:memory:`; AI service qua HTTP loopback `127.0.0.1:5001` |
| Đồng thời | 1 (hàng đợi GPU của gateway xử lý tuần tự; cache hit gửi tuần tự) |
| Ảnh người | 12 ảnh nửa người, tập test VITON-HD (`00006_00.jpg` … `00069_00.jpg`, khởi động lạnh: `14679_00.jpg`); không đưa vào repo |
| Trang phục | 1 món: `rose-knit`; 2 món: `sage-tee` + `blue-jeans`; 3 món: `sage-tee` + `blue-jeans` + `navy-blazer` |
| Mã nguồn | commit `9258ad6` (`main` sau PR #51) |

## 3. Cách đo

Script: [`scripts/ai-benchmark.mjs`](../../../../scripts/ai-benchmark.mjs). Mỗi ảnh dùng một phiên (owner) mới, đi đúng luồng của frontend:

1. `POST /api/ai/validate-and-matting` với ảnh gốc → ảnh đã chuẩn bị 768×1024 (**Bước 1**, đo đến khi đọc xong phản hồi).
2. `POST /api/ai/try-on` với ảnh đã chuẩn bị → `202` (**thời gian nhận job**) → poll `GET /api/jobs/:id` mỗi 250 ms → `GET /api/media/:id` tải ảnh kết quả (**thời gian đầu-cuối**, tính từ lúc gửi POST).
3. **Cache hit:** gửi lại đúng request đó 9 lần trên cùng phiên (11 phiên × 9 = 99 request), sau khi cả 11 lượt miss xong.

Request đầu tiên của AI service được tách riêng thành "khởi động lạnh", không tính vào thống kê. Percentile theo nearest rank. Máy không chạy game trong lúc đo; một lượt đo trước đó có game chạy cùng đã bị loại, vì 1 món tăng dần từ 84 lên 119 s và cả 3 lượt 3 món đều lỗi.

Số liệu thô: [`summary.json`](summary.json), từng request: [`requests.csv`](requests.csv), mẫu VRAM: [`vram.csv`](vram.csv).

Tái hiện (AI service đang chạy ở cổng 5001):

```powershell
node scripts/ai-benchmark.mjs --images <thư mục ảnh người> --python F:\hrviton-amd\venv\Scripts\python.exe
```

## 4. Bottleneck và cải tiến

**Bottleneck chính là UNet khuếch tán:** 30 bước × khoảng 2,2 s = 66 s, chiếm khoảng 86% thời gian một món ([`ddim30-step-timing.txt`](ddim30-step-timing.txt)). Phần còn lại gồm chuẩn bị ảnh (SegFormer khoảng 3 s), VAE và truyền ảnh base64.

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

**Thử cấu hình nhanh hơn** (15/12, trực tiếp trên runtime, 3 cặp ảnh, cùng seed, [`speed-configs.csv`](speed-configs.csv)):

| Cấu hình | Trung bình mỗi món | So với mặc định | Nhìn bằng mắt |
| :--- | ---: | ---: | :--- |
| DDIM 30 bước (mặc định) | 67,2 s | 1× | mốc so sánh |
| DPM++ 20 bước | 45,7 s | nhanh hơn 1,5× | tương đương |
| DPM++ 15 bước | 33,5 s | nhanh hơn 2,0× | tương đương |
| DPM++ 20 bước, guidance ở nửa đầu | 33,7 s | nhanh hơn 2,0× | tương đương |
| **DPM++ 15 bước, guidance ở nửa đầu** | **26,2 s** | **nhanh hơn 2,6×** | tương đương |
| DDIM 30 bước, 576×768 | 20,9 s | nhanh hơn 3,2× | **hỏng**: sai màu, tay áo vỡ |

**Cấu hình dùng khi demo (16/12):** máy GPU đặt `CATVTON_SCHEDULER=dpm++`, `CATVTON_STEPS=15`; mặc định trong code vẫn là DDIM 30 bước. Đo qua web đã deploy, từ lúc gửi yêu cầu đến khi có ảnh, 1 món (áo Dot), 3 ảnh người: 57,7 s (lượt đầu), 38,3 s và 40,5 s. Trên ảnh 0214, áo Prune xấu hơn DDIM 30 bước (tay áo bị đứt ở khuỷu); áo Dot và quần Indigo, Camo, Jardin nhìn tương đương.

Mới thử 3 cặp ảnh áo và nhận xét bằng mắt, chưa có điểm chất lượng, nên mặc định chưa đổi. Bỏ guidance ở nửa sau mới có trong bản thử, chưa có trong mã nguồn.

**Đề xuất tiếp theo (chưa đo):**

- So DDIM 30 bước với DPM++ 15–20 bước trên nhiều ảnh hơn, gồm quần và đầm. Nếu vẫn tương đương thì đổi mặc định (`CATVTON_SCHEDULER=dpm++`, `CATVTON_STEPS=15`).
- Render nhiều món trong một lượt khuếch tán, thay vì nối tiếp từng món.
- Tách GPU worker riêng với hàng đợi (Redis/BullMQ), đẩy kết quả qua SSE/webhook thay vì polling.
- Biên dịch model: TensorRT trên NVIDIA, MIGraphX trên AMD.
- Dùng flash attention khi PyTorch ROCm cho Windows hỗ trợ.

## 5. Giới hạn

- **Phần cứng khác phân công:** đo trên RX 9060 XT 16 GB (ROCm), **không phải RTX 3050 6 GB**. Trên card 6 GB, model phải offload, nên mỗi món dự kiến chậm hơn. Chưa có số đo trên máy RTX 3050.
- Mẫu nhỏ (5/3/3 lượt miss) trên một máy, chỉ một request đồng thời. Chưa đo nhiều người dùng cùng gửi request miss; GPU xử lý tuần tự nên thời gian chờ sẽ cộng dồn.
- **Render quá 300 s** trước đây lỗi `AI_UNAVAILABLE` vì `fetch` của Node ngắt sau 300 s. PR #51 đã xử lý bằng cách nộp job rồi hỏi kết quả; đã thử một lượt 458 s chạy xong.
- **Lỗi GPU không tự phục hồi:** lượt đối chứng của lần đo bị loại gặp `hipErrorLaunchFailure`, hai lượt render ngay sau cũng lỗi; khởi động lại AI service thì chạy bình thường. Chưa rõ nguyên nhân.
- Ảnh VITON-HD đều là ảnh nửa người, nên món quần chỉ phủ phần thân thấy được. Benchmark chỉ đo hiệu năng, không đánh giá chất lượng ảnh. SSIM/FID/CLIP trong `Lifecycle_Plan.md` §3.3 là của HR-VITON; CatVTON chưa có số đo chất lượng. Xem bằng mắt một ảnh (người mặc áo đen dài tay) thấy bàn tay bị phủ thành tay áo và màu áo loang, ở lượt đo trước PR #51. PR #51 đã sửa phần loang màu do VAE chia ô; các lỗi kiểu dáng (tay áo, cổ áo) vẫn còn.
- Cache chỉ trúng khi cùng owner, cùng ảnh, cùng món và cùng model. Ảnh người khác nhau luôn là cache miss.
- Bộ đếm VRAM của Windows tính cả bộ nhớ PyTorch giữ sẵn, nên cao hơn lượng tensor thực dùng.

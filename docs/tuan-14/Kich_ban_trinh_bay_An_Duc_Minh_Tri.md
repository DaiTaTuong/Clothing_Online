# Kịch bản trình bày — An Đức Minh Trí (AI Vision HR-VITON & Kết quả kỹ thuật, ~2 phút)

Đã chạy thử toàn bộ phần demo trên máy này ngày 09/12/2026, nhánh `Tri_Tuan14_hrviton` (PR #24), CPU, HR-VITON gen-3 (cài lại lúc 17:35 sau khi so sánh, mục 6). Số liệu và thời gian bên dưới lấy từ lần chạy đó.

> **Lưu ý trước khi nói:** hướng dẫn chung của nhóm ghi "HR-VITON / VITON-HD + Dress Code huấn luyện trên Kaggle `hr-viton-train-2`" và "SSIM / FID / CLIP trên VITON-HD & Dress Code". Hai ý này **không đúng với hiện trạng**: chưa train Dress Code (dataset phải xin cấp bằng email trường và bản ký tay; `models/dress-code` chỉ có mã đọc dữ liệu), số đo chỉ có trên tập test VITON-HD. `hr-viton-train-2` chỉ là giai đoạn 1 (tocg). Nói theo kịch bản dưới đây.

## 1. Chuẩn bị (trước giờ trình bày ~10 phút)

HR-VITON hiện chỉ có trên nhánh của PR #24. Nếu PR chưa được merge vào `main`, chạy demo từ nhánh này:

```powershell
git switch Tri_Tuan14_hrviton
git pull
```

Bật Gateway + AI service với HR-VITON (CPU là đủ, mỗi ảnh 2–3 giây):

```powershell
$env:DATABASE_URL='.runtime/forme-hrviton-local.sqlite'
$env:AI_SERVICE_URL='http://127.0.0.1:5001'
$env:PYTHONUTF8='1'
$env:VTON_ENGINE='hr-viton'
$env:VITON_POSE_BACKEND='dwpose'
$env:VITON_DEVICE='cpu'
node scripts/start-local.mjs
```

Nếu nhóm demo bằng PostgreSQL chung thì thay `DATABASE_URL` bằng chuỗi của nhóm.

Kiểm tra và "làm nóng" model (lần thử đầu tiên mất ~6 giây vì nạp model; các lần sau ~2,3 giây):

1. Mở `http://127.0.0.1:5173/api/ai/status` → phải thấy `"engine":"hr-viton"`, `"ready":true`.
2. Vào Phòng thử đồ, chạy thử một lượt với ảnh khác ảnh sẽ demo (ví dụ `dataset/test/person/0213.jpg`) để model nạp sẵn.

Mở sẵn các tab:

- Slide 9 ("7.1 Kết quả HR-VITON tự train (gen-3)").
- Web: `http://127.0.0.1:5173` → Phòng thử đồ, chọn **Áo dệt kim Rosé** (`rose-knit`), size M.
- Swagger: `http://127.0.0.1:5173/api/docs`, mở sẵn `POST /api/ai/validate-and-matting`.
- Terminal ở thư mục gốc dự án để chạy `npm.cmd test`.
- Ảnh demo: `dataset/test/person/0226.jpg` (áo trắng, quần jeans). Ảnh này cho kết quả đẹp nhất trong 5 ảnh đã thử; dự phòng `0213.jpg`.

## 2. Dòng thời gian 2 phút

| Thời gian | Làm gì | Nói gì (ý chính) |
| --- | --- | --- |
| 0:00–0:25 | Slide 8, ô Bước 2 | Pipeline 2 bước; em phụ trách Bước 2 với HR-VITON tự train. |
| 0:25–1:00 | Slide 9 | Cách train và số đo trên 2.032 cặp ảnh test. |
| 1:00–1:35 | Web: Bước 1 → Bước 2 → bấm lại Bước 2 | Ảnh thật sinh trên CPU; lần 2 lấy từ cache. |
| 1:35–1:45 | Swagger: ảnh 1×1 px | Lỗi đầu vào trả `400` có mã và thông báo tiếng Việt. |
| 1:45–2:00 | Terminal: `npm.cmd test` | 20/20 test xanh. |

## 3. Lời nói mẫu

**[Slide 8 — 0:00]**
"Phần AI Vision chia hai bước. Bước 1 kiểm tra và chuẩn bị ảnh người dùng về khung 768×1024. Bước 2 là thử áo; phần em làm là đưa model **HR-VITON do nhóm tự train** vào service, bật bằng biến `VTON_ENGINE=hr-viton`. Gateway không phải sửa hợp đồng API: vẫn `POST /api/ai/try-on`, trả `202` rồi client hỏi trạng thái job."

**[Slide 9 — 0:25]**
"HR-VITON có hai mạng. Mạng thứ nhất (condition generator) học cách uốn áo theo dáng người và đoán vùng áo, em train 5.000 step trên Kaggle T4. Mạng thứ hai (generator) vẽ ảnh cuối; vì quota GPU miễn phí giới hạn 12 tiếng mỗi phiên nên em train **nối tiếp qua nhiều phiên**, mỗi phiên tiếp tục từ checkpoint phiên trước. Để vừa GPU T4 16 GB, em train ở 384×512 thay vì 1024×768 như bài báo.
Đánh giá trên 2.032 cặp ảnh test VITON-HD: **SSIM 0,855**, **FID 15,7** khi giữ áo gốc và **17,5** khi đổi sang áo khác, CLIP Score khoảng 26–28. Đường loss bên trái giảm và dao động quanh mức ổn định; LPIPS trên tập kiểm tra giảm dần, gen-3 đạt 0,0746."

"Em có train thêm bản gen-4, khoảng 4.000 step nữa. LPIPS trên tập kiểm tra giảm từ 0,0746 xuống 0,0705, nhưng đánh giá trên toàn bộ tập test thì SSIM gần như giữ nguyên (0,8554 → 0,8558) và FID lại tăng khoảng 0,8. Nên em giữ gen-3 làm kết quả báo cáo: train thêm không phải lúc nào cũng tốt hơn, phải đo trên toàn bộ tập test mới biết."

**[Web demo — 1:00]**
"Em demo trực tiếp trên CPU." → Tải ảnh `0226.jpg` → **Bước 1: Chuẩn bị ảnh** (~1 giây, nhận dạng `half_body`) → **Bước 2: Thử đồ** với Áo dệt kim Rosé (~2–3 giây).
"Job đi qua hàng đợi bất đồng bộ của nhóm, hoàn tất và trả ảnh 768×1024." → kéo thanh so sánh trước/sau.
Bấm **Bước 2** lại lần nữa → thông báo *"Đã lấy kết quả thử áo từ bộ nhớ đệm."*
"Lần hai trả ngay vì khóa cache gồm hash ảnh, hash áo và phiên bản model; khi em cài model mới thì khóa đổi nên không lấy nhầm ảnh cũ."

**[Swagger — 1:35]**
`POST /api/ai/validate-and-matting` → Try it out → dán body:

```json
{ "image": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" }
```

Kết quả đã chạy thử: `400`, `{"code":"INVALID_IMAGE","message":"Ảnh cần tối thiểu 200×200 px, thấy rõ mặt, vai, tay và hông.", "requestId": ...}`.
"Ảnh 1×1 px bị chặn ngay ở Gateway với mã lỗi chuẩn chung của nhóm."

**[Terminal — 1:45]**

```powershell
npm.cmd test
```

Kết quả đã chạy: **20/20 pass**. "Toàn bộ test tự động của nhóm xanh, gồm cả test cho engine `hr-viton`. Riêng phần AI Python có thêm 24 unit test." (Lệnh chạy test Python nếu thầy hỏi: `.venv\Scripts\python.exe -m unittest discover -s ai-service -p "test_*.py"`.)

## 4. Kết quả lần chạy thử (09/12/2026, CPU; bảng đo với gen-4, đã chạy lại luồng với gen-3 cho kết quả tương tự)

| Bước | Kết quả |
| --- | --- |
| `GET /api/ai/status` | `engine: hr-viton`, `ready: true`, `device: cpu` |
| Bước 1, ảnh `0226.jpg` | `200`, `dwpose-body25+lip20`, `half_body`, ~0,7 giây |
| Bước 2, `rose-knit` | `202` → job `completed` sau ~2,3 giây (lượt đầu sau khi bật service ~6 giây) |
| Gửi lại cùng yêu cầu | `200`, `cached: true` |
| Ảnh 1×1 px | `400 INVALID_IMAGE` |
| `npm.cmd test` | 20/20 pass |

## 5. Hạn chế — nói thật nếu bị hỏi

- **Viền trắng ở cổ**: mọi ảnh thử đều có một dải trắng ở cổ. Nguyên nhân: bộ phân vùng người (LIP) gán da cổ là nền, nên ảnh DensePose dựng lại bị hở chỗ đó. Đây là lỗi ở bước chuẩn bị ảnh, không phải ở model.
- **DensePose gần đúng**: service không có detectron2, nên DensePose được vẽ lại từ parse + pose. So với DensePose thật trên 2 ảnh test, SSIM giảm 0,014–0,019 (0,934 → 0,915 và 0,787 → 0,773).
- **Độ phân giải**: model sinh ở 384×512 rồi phóng lên 768×1024, nên ảnh hơi mềm; ảnh chụp toàn thân (người nhỏ trong khung) mờ hơn ảnh nửa người.
- **Chỉ một áo thân trên mỗi lượt**; chưa hỗ trợ áo khoác, quần, đầm. Dress Code chưa train.

## 6. Câu hỏi có thể gặp

- **Sao không train full 1024×768?** T4 16 GB và quota 30 giờ GPU/tuần không đủ; 384×512 batch 4 vừa bộ nhớ và cho số step đủ để so sánh giữa các lần train.
- **Paired và unpaired khác gì?** Paired: mặc lại đúng áo gốc của người mẫu, có ảnh thật để so (SSIM, FID). Unpaired: đổi sang áo khác, không có ảnh thật nên chỉ đo FID và CLIP.
- **Làm sao biết model mới có tốt hơn?** Mỗi phiên train đo LPIPS trên tập kiểm tra, rồi có kernel đánh giá chạy lại SSIM/FID/CLIP trên toàn bộ 2.032 cặp test. Ví dụ gen-4 có LPIPS tốt hơn gen-3 nhưng FID kém hơn:

  | Chỉ số | gen-3 | gen-4 |
  | --- | ---: | ---: |
  | SSIM ↑ (paired) | 0,8554 | 0,8558 |
  | FID ↓ paired / unpaired | 15,66 / 17,48 | 16,51 / 18,29 |
  | CLIP ↑ paired / unpaired | 26,29 / 27,92 | 26,34 / 27,87 |
  | LPIPS ↓ (tập kiểm tra khi train) | 0,0746 | 0,0705 |
- **Đã thử ghép tocg train trên máy (GPU AMD, 37.553 step, IoU 0,970) với generator train trên Kaggle chưa?** Có, chấm trên GPU AMD bằng cùng script (bản gốc chấm lại trên máy khớp Kaggle, FID lệch 0,04):

  | Tổ hợp | SSIM ↑ | FID ↓ paired / unpaired | CLIP ↑ paired / unpaired |
  | --- | ---: | ---: | ---: |
  | tocg Kaggle + gen-3 (đang dùng) | **0,8554** | 15,70 / **17,52** | 26,29 / 27,92 |
  | tocg máy + gen-3 | 0,8531 | 15,61 / 17,61 | 26,33 / 27,85 |
  | tocg máy + gen-4 | 0,8536 | 16,59 / 18,65 | 26,39 / 27,81 |

  tocg tốt hơn một mình không đủ: generator đã học trên đầu ra của tocg cũ, nên phải train tiếp generator trên tocg mới thì mới có lợi.
- **Train lại có tái hiện được không?** Có: `scripts/hrviton/pipeline.py` tạo notebook Kaggle, đẩy lên, chờ, tải kết quả và cài vào service, ghi phiên bản vào `models/HR-VITON/checkpoints/model.json`.
- **Bản quyền?** Mã HR-VITON là CC BY-NC 4.0 và dataset VITON-HD CC BY-NC-SA 4.0, chỉ dùng cho đồ án không thương mại; README ghi rõ nguồn.

## 7. Dự phòng

- AI service không lên hoặc job lỗi: không chờ trên sân khấu. Mở slide 9 (ảnh Before/After) và ảnh đã sinh sẵn trong lần diễn tập.
- Ảnh `0226.jpg` báo lỗi framing: dùng `0213.jpg`.
- Swagger không mở được: bỏ qua ca lỗi `400`, chỉ chạy `npm.cmd test` (trong đó `tests/ai-vision.test.mjs` có test cho engine `hr-viton`).

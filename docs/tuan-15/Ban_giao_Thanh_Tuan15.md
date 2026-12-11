# Bàn giao Tuần 15 — Nguyễn Phúc Thành

## Phạm vi hoàn thành

| Phân công | Sản phẩm |
| --- | --- |
| Backend load testing | `scripts/load-test.mjs`; ba workload read/stateful/media, 10/25/50 VUs, 30s/run, warmup, HTTP worker pool với cookie riêng. Không thêm dependency. |
| Raw logs và biểu đồ | `evidence/perf/backend/` và `evidence/perf/polling-fixed/`: metadata, summary JSON/CSV, raw request CSV gzip và SVG. |
| Performance evidence | [Performance_Evidence.md](Performance_Evidence.md): điều kiện đo, p50/p95/p99/max, throughput, lỗi, bottleneck và so sánh chính sách polling. |
| Security Media/Jobs | `tests/media-jobs.test.mjs`: A/B là hai tài khoản thật trong DB kiểm thử, thêm Guest; IDOR GET/DELETE/PATCH, DB không đổi sau truy cập chéo, TTL, 413, giả MIME và 429 đúng ngưỡng. |
| Contract & DX | `docs/api/04-media-tryon-jobs.json`, bản merged `openapi.json`; mục 4.7 trong `API_Quickstart_DX.md` có ví dụ chạy được và xử lý terminal/error/cache. |
| Demo bảo vệ | [Kich_ban_Demo_Final_Defense.md](Kich_ban_Demo_Final_Defense.md): timeline/phân vai, lệnh live, Q&A, dự phòng mạng/GPU và dữ liệu browser smoke. |

Đã sửa browser smoke cũ bị lệch catalog: tìm kiếm `Rosé`, lấy tên nút sản phẩm từ `byId` thay tên hardcode cũ và sửa câu hỏi live sang áo sơ mi. Đã chạy lại E2E pass, lưu report + 7 screenshot mới trong `evidence/demo/`. Đây là dữ liệu dự phòng tuần 15 với AI upstream giả lập có ghi nhãn; không sử dụng các ảnh tuần 14 để xác nhận lần chạy mới.

Script load dùng SQLite in-memory và render 2D bằng Sharp, không kết nối database của `.env`, không đo chất lượng hay tốc độ CatVTON. Kết quả validation/load không thay thế review toàn hệ thống của Lợi hoặc báo cáo coverage tổng hợp của Tùng.

## Bàn giao cho các thành viên

- **Tùng:** log toàn bộ Node test + coverage và log Media/Jobs ở `evidence/tests/`; suite Media/Jobs có 7 ca con, Node runner báo 8 test khi tính cả test cha. Phần load không phải unit test và có raw samples riêng.
- **Lợi:** IDOR dùng tài khoản A/B + Guest, kiểm tra không thay payload/TTL khi PATCH trái owner; media delete không xóa tài nguyên A. `413` đo giới hạn JSON transport; `422` đo MIME/ảnh lỗi; `429` kiểm tra quota theo owner. Chưa kiểm chứng rate-limit phân tán nhiều instance.
- **Tường:** workflow ở mục 4.7, link báo cáo hiệu năng và nội dung slide bên dưới. Không tạo release/tag/commit thay nhóm trưởng. Logs + screenshot trong `evidence/demo/` dùng dự phòng; ảnh mock được ghi rõ.
- **Trí:** chưa có raw benchmark GPU tuần 15 tại thời điểm bàn giao. Cần gửi manifest môi trường/model/engine, từng sample cache miss/hit, completion latency, p50/p95/p99, throughput, lỗi, peak VRAM và số mẫu ở `evidence/ai-benchmark/`. Báo cáo hiệu năng đã có mục để ghép; không dùng số CPU/2D/mock thay GPU.

## Nội dung đề xuất đưa vào slide

**Slide 4 — Backend Performance (Thành):**

- Closed-loop HTTP, 10/25/50 VUs, 30s/run + 2s warmup; mỗi VU một phiên riêng.
- CPU/RAM/Node/SQLite trong metadata; client/server cùng process nên kết quả là baseline local.
- Dùng bảng và chart `evidence/perf/backend/`; nói cả p95 và số mẫu, không chỉ average.
- Tách lỗi hệ thống, rate-limit và hiệu ứng pacing; upload ảnh và polling là hai nguồn chi phí khác nhau.
- Polling experiment là so sánh fixed 25ms với backoff 100–1600ms trong script; frontend hiện poll 1s, chưa áp dụng một thay đổi hiệu năng production.

**Slide 7 — Media/Jobs IDOR (Lợi + Thành):**

- User A upload và tạo job; user B/Guest cố GET media/job, DELETE media và PATCH save → 404.
- So sánh row DB trước/sau: không đổi, A vẫn đọc/lưu/gia hạn thành công.
- JSON vượt 7.000.000 bytes → 413; upload 13/phút → 429; avatar + try-on 36/phút → 429.
- TTL hết hạn bị 404 cả với owner; GET polling hiện chưa có rate-limit riêng, cần cân nhắc gateway policy khi public API.

**Đóng góp cá nhân để ghép báo cáo cuối kỳ:** thiết kế và chạy load test tái hiện được, lưu raw data/biểu đồ, phân tích bottleneck xử lý ảnh và polling; bổ sung kiểm thử ownership/quota/payload Media/Jobs; đồng bộ OpenAPI, workflow async và chuẩn bị demo chất lượng API cùng dữ liệu dự phòng.

Kết quả kiểm tra cụ thể, số liệu và hạn chế được ghi tại `Performance_Evidence.md` và các log gốc. Commit công việc này được thực hiện sau khi người dùng xem kết quả; không đưa một SHA chưa tồn tại vào báo cáo.

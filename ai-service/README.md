# VITON-HD inference service

Dịch vụ thử một áo thân trên bằng VITON-HD pretrained. Mã xử lý ảnh và inference ở `viton/`, kiến trúc mạng gốc ở `../models/VITON-HD/`.

Đọc [hướng dẫn tích hợp và tài nguyên cần cài](../docs/VITON_HD.md). Không có quá trình train hoặc tự tải trọng số khi khởi động.

Windows có thể dùng `VITON_POSE_BACKEND=dwpose`: chạy `scripts/prepare_viton_assets.py` để tải model ONNX và SCHP LIP20. Backend này chuyển 133 keypoint sang BODY_25, chạy tiền xử lý trên CPU và sinh ảnh VITON-HD trên GPU theo cấu hình.

Từ thư mục gốc dự án:

```powershell
.venv/Scripts/python.exe -X utf8 scripts/check_viton.py
powershell -NoProfile -File scripts/start_viton.ps1
```

`GET /health` luôn phản hồi; `ready=false` và `missing` liệt kê tài nguyên còn thiếu. `preprocessingReady` phản ánh OpenPose/LIP20; `modelLoaded` chỉ thành true sau khi nạp thành công ba checkpoint. Kiểm tra tài nguyên tồn tại chưa xác nhận chất lượng hoặc khả năng chạy trên GPU cụ thể.

`POST /api/ai/validate-and-matting` nhận ảnh Data URI và `keep_background`. `POST /api/ai/try-on` nhận `person_image`, đúng một phần tử `garments` chứa `garment_image` Data URI, tùy chọn `garment_mask`. Chỉ hỗ trợ `category=tops`, `slot=top`, `layer_level=1`. Backend Node quản lý job, owner, cache và lưu ảnh; Python xử lý một request model mỗi lượt.

Kiểm thử không tải model:

```powershell
.venv/Scripts/python.exe -X utf8 -m pip install -r ai-service/requirements-dev.txt
.venv/Scripts/python.exe -X utf8 -m unittest discover -s ai-service -p test_app.py
```

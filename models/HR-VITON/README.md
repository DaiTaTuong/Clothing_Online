# HR-VITON trong FORME

Mã mạng lấy từ [sangyun884/HR-VITON](https://github.com/sangyun884/HR-VITON) (commit `2715bdd`), bài báo *High-Resolution Virtual Try-On with Misalignment and Occlusion-Handled Conditions* (Lee và cộng sự, ECCV 2022). Bản quyền gốc: **CC BY-NC 4.0**, chỉ dùng phi thương mại; dự án môn học FORME dùng đúng điều kiện này.

```
@article{lee2022hrviton,
  title={High-Resolution Virtual Try-On with Misalignment and Occlusion-Handled Conditions},
  author={Lee, Sangyun and Gu, Gyojung and Park, Sunghyun and Choi, Seunghwan and Choo, Jaegul},
  journal={arXiv preprint arXiv:2206.14180},
  year={2022}
}
```

## Tệp trong thư mục

| Tệp | Nguồn | Thay đổi |
| --- | --- | --- |
| `networks.py` | upstream | giữ nguyên (`ConditionGenerator`, `make_grid`) |
| `network_generator.py` | upstream | giữ nguyên (`SPADEGenerator`) |
| `cp_dataset_test.py` | upstream | `interpolation=2/0` đổi thành `InterpolationMode.BILINEAR/NEAREST` cho torchvision mới; service chỉ dùng `get_agnostic` |
| `get_parse_agnostic.py` | upstream | `import tqdm` chuyển vào khối `__main__` để service dùng `get_im_parse_agnostic` mà không cần tqdm |
| `checkpoints/` | tự train | không lưu trên Git |

## Trọng số

Cả hai giai đoạn được train lại trên Kaggle (T4) với VITON-HD/Zalando, không dùng checkpoint phát hành của tác giả:

| Tệp | Kernel Kaggle | Ghi chú |
| --- | --- | --- |
| `checkpoints/tocg_final.pth` | `ancminhtr/hr-viton-train-2` | condition generator, 192 × 256 |
| `checkpoints/gen_model_final.pth` | `ancminhtr/hr-viton-gen-3` | SPADE generator 384 × 512, train tiếp từ gen-2 (step 9121) tới step 13520; LPIPS 0.0746 tại step 12500 (gen-2: 0.0779 tại step 7500) |

Tải về và cài bằng pipeline (`scripts/hrviton/`, xem [README](../../scripts/hrviton/README.md)):

```powershell
$env:PYTHONUTF8='1'
.venv/Scripts/python.exe scripts/hrviton/pipeline.py pull hr-viton-train-2
.venv/Scripts/python.exe scripts/hrviton/pipeline.py pull hr-viton-gen-3
.venv/Scripts/python.exe scripts/hrviton/pipeline.py install --gen hr-viton-gen-3
```

`install` chép `tocg_final.pth` và `gen_model_final.pth` vào `checkpoints/` và ghi `checkpoints/model.json`; AI service lấy phiên bản model (`kaggle-gen3-step13520`) từ tệp này khi `HRVITON_MODEL_VERSION` để trống. Thay generator mới (ví dụ `hr-viton-gen-4`): `pull hr-viton-gen-4`, `install --gen hr-viton-gen-4`, rồi khởi động lại AI service. Phiên bản model còn đổi theo kích thước và thời gian sửa tệp, nên ảnh cache của checkpoint cũ không bị dùng lại.

## DensePose xấp xỉ

HR-VITON cần ảnh DensePose (detectron2, tô màu parula theo chỉ số 24 phần cơ thể). Service không có DensePose nên `ai-service/hrviton/densepose.py` vẽ lại ảnh này từ parse LIP20 và khớp BODY_25 mà bước chuẩn bị ảnh VITON-HD đã có: mỗi điểm trên người lấy phần của xương gần nhất (vai–khuỷu, khuỷu–cổ tay, …), đầu chia trái/phải theo trục cổ–mũi. Đầu chỉ lấy hình elip quanh mặt và đỉnh đầu (DensePose không vẽ phần tóc dài xõa hai bên). Parser LIP gán phần da cổ là nền, nên dải từ cằm tới khớp cổ được tô lại là thân người: nửa trên là đầu, nửa dưới là thân.

So với DensePose thật trên hai ảnh test Zalando (paired, cùng checkpoint gen-2):

| Ảnh | SSIM với DensePose thật | SSIM với DensePose xấp xỉ |
| --- | ---: | ---: |
| `00006_00` | 0.934 | 0.917 |
| `00008_00` | 0.787 | 0.777 |

Hai ảnh là kiểm tra nhanh, chưa phải đánh giá trên toàn bộ tập test. Mặt trước và mặt sau của tay/chân không được tách; tay áo dài che tay vẫn được gán theo xương tay.

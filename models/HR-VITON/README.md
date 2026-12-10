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

## DensePose

HR-VITON cần ảnh DensePose (detectron2, tô màu parula theo chỉ số 24 phần cơ thể). Service chạy DensePose thật khi có tệp `models/densepose/densepose_r50_fpn_dl.torchscript`: bản export TorchScript của detectron2 DensePose R50-FPN-DL (Hugging Face `LayerNorm/DensePose-TorchScript-with-hint-image`, 265 MB, sha256 `4f7260da…5878`), chỉ cần `torch` + `torchvision`, chạy trên CPU khoảng 2 giây/ảnh. Đặt tệp ở chỗ khác bằng `HRVITON_DENSEPOSE_MODEL`; `HRVITON_DENSEPOSE=pseudo` buộc dùng bản xấp xỉ. Máy dev để tệp trên ổ F: và nối `models/densepose` tới đó bằng junction:

```powershell
cmd /c mklink /J models\densepose F:\hrviton-amd\models\densepose
```

Không có tệp, hoặc model không thấy người trong ảnh, `ai-service/hrviton/densepose.py` vẽ ảnh xấp xỉ từ parse LIP20 và khớp BODY_25: mỗi điểm trên người lấy phần của xương gần nhất (vai–khuỷu, khuỷu–cổ tay, …), cổ được lấp giữa mặt và vai, đầu chia trái/phải theo trục cổ–mũi. LIP không có nhãn cổ và quần áo che đường viền cơ thể, nên bản xấp xỉ làm cổ áo bị dải trắng và tay áo dễ thành cánh tay.

Đo trên 100 ảnh test VITON-HD (paired, 384 × 512, tocg local-1 + generator step 18000):

| DensePose | SSIM ↑ | LPIPS ↓ |
| --- | ---: | ---: |
| Xấp xỉ, bản đầu | 0.8509 | 0.1345 |
| Xấp xỉ, có lấp cổ | 0.8514 | 0.1330 |
| Model TorchScript chạy từ ảnh | 0.8654 | 0.1206 |
| Ảnh DensePose có sẵn của dataset | 0.8678 | 0.1194 |

Phần cơ thể model gán khớp 88 % điểm ảnh với ảnh DensePose của dataset (98,6 % khớp người/nền) khi đưa ảnh RGB; đưa BGR kém hơn.

## Ưu tiên ống tay

tocg giữ cánh tay trần của ảnh gốc là "tay" ngay cả khi đã kéo ống tay áo dài tới đó; bước che khuất sau đó cắt ống tay và generator vẽ da. Với áo có ống tay dài (nhận ra từ mask áo: hàng ở 55–85 % chiều cao cắt qua ống tay, thân, ống tay), `engine.py` cho áo đã warp thắng nhãn "tay" trên vùng bắp tay và cẳng tay của DensePose, chỉ ở bên tay mà tocg đã phủ áo ít nhất 50 % bắp tay; bàn tay giữ nguyên. Áo ngắn tay hoặc không tay không bị đổi. Tắt bằng `HRVITON_SLEEVE_PRIORITY=0`.

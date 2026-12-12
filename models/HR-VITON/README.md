# HR-VITON trong FORME

> **Vòng đời model:** HR-VITON là **thế hệ 2, trạng thái legacy**. Engine hiện hành của FORME là CatVTON (thế hệ 3, `VTON_ENGINE=catvton`, mặc định). HR-VITON được giữ lại làm engine dự phòng (chạy được trên CPU) và để so sánh; bật bằng `VTON_ENGINE=hr-viton`. Xem `docs/tuan-15/Lifecycle_Plan.md` §3.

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

Cả hai giai đoạn được train lại với VITON-HD/Zalando, không dùng checkpoint phát hành của tác giả: Kaggle (T4) tới generator step 13520, sau đó trên GPU AMD RX 9060 XT ở máy (`scripts/hrviton/local_train.py`).

Model đang cài (`checkpoints/model.json`: `local-gen4-ema-step30000`):

| Tệp | Nguồn | Ghi chú |
| --- | --- | --- |
| `checkpoints/tocg_final.pth` | `hr-viton-tocg-local-1` | condition generator 192 × 256, train tiếp trên máy tới step 37553 |
| `checkpoints/gen_model_final.pth` | `hr-viton-gen-local-4`, `gen_ema_step_030000.pth` | SPADE generator 384 × 512, trọng số EMA 0.999; train tiếp từ step 22000 với learning rate từ 1/3 hạ dần về gần 0 tới step 30000 |

Chấm trên 2032 cặp test VITON-HD (384 × 512, cùng tocg):

| Generator | SSIM ↑ | FID paired ↓ | FID unpaired ↓ | CLIP paired ↑ | CLIP unpaired ↑ |
| --- | ---: | ---: | ---: | ---: | ---: |
| gen-3 (Kaggle, step 13520) | 0.8531 | 15.61 | 17.61 | **26.33** | **27.85** |
| local step 18000 | 0.8617 | 14.42 | 16.60 | 26.22 | 27.81 |
| local step 22000 | 0.8591 | 14.27 | 16.62 | 26.30 | 27.83 |
| local-4 step 30000 | 0.8619 | **13.70** | **16.13** | 26.17 | 27.75 |
| **local-4 step 30000 EMA (đang dùng)** | **0.8629** | 13.75 | 16.18 | 26.18 | 27.79 |

Trọng số train trên máy không có trên Kaggle: chép `tocg_final.pth`, `gen_model_final.pth` và `model.json` từ máy train vào `checkpoints/`. Các bản Kaggle cũ vẫn tải và cài được bằng pipeline (`scripts/hrviton/`, xem [README](../../scripts/hrviton/README.md)):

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

## Giữ ảnh gốc ngoài vùng áo

Generator vẽ lại cả khung ảnh. Với ảnh tạo dáng (giơ tay, chống hông) tocg có thể làm mất hẳn một cánh tay cong và generator nhoè nó vào nền; quanh người còn có quầng xanh xám, nền trắng chuyển xám. `keep_original` trong `engine.py` chỉ lấy ảnh sinh ra ở vùng áo cũ (nhãn LIP 5, 6, 7) cộng vùng áo mới (nhãn áo mà dưới đó có áo đã warp), nới 0,4 % chiều rộng và làm mềm mép; mặt, tóc, tay trần, quần và nền lấy nguyên từ ảnh gốc. Tắt bằng `HRVITON_KEEP_PHOTO=0`.

Giới hạn còn lại: khi tocg không dựng được ống tay cho cánh tay cong, áo dài tay sẽ thiếu ống tay ở bên đó (tay trần của ảnh gốc được giữ); chỗ ống tay áo cũ rộng hơn áo mới vẫn do generator vẽ da và có thể hơi nhợt.

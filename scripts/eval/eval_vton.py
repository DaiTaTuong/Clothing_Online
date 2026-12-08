"""
Đo chỉ số định lượng cho ảnh thử đồ (Tuần 14, mục 2.5 — An Đức Minh Trí).

  SSIM : so từng cặp ảnh sinh với ảnh thật cùng tên (cao hơn là tốt hơn, tối đa 1).
  FID  : khoảng cách phân phối giữa tập ảnh sinh và tập ảnh thật (thấp hơn là tốt hơn).
  CLIP : mức khớp giữa ảnh sinh và câu mô tả món đồ (cao hơn là tốt hơn).

Ví dụ (sau khi chạy HR-VITON trên tập test, ảnh sinh đặt tên trùng ảnh thật):
  python scripts/eval/eval_vton.py --pred_dir outputs/hrviton --gt_dir dataset/test/person \
      --meta dataset/test/meta.jsonl --metrics ssim,fid,clip --out docs/tuan-14/metrics

Cài đặt: pip install scikit-image "torchmetrics[image]" torch-fidelity transformers
FID và CLIP tải trọng số Inception / CLIP ở lần chạy đầu. FID cần nhiều ảnh (nên >= 50 cặp) mới có ý nghĩa.
"""

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

EXTS = {".png", ".jpg", ".jpeg", ".webp"}
CATEGORY_TEXT = {
    "top": "a top", "tops": "a top", "upper_body": "a top",
    "bottom": "trousers or a skirt", "bottoms": "trousers or a skirt", "lower_body": "trousers or a skirt",
    "dress": "a dress", "dresses": "a dress",
    "outer": "a jacket", "outerwear": "a jacket",
}


def parse_args(argv=None):
    p = argparse.ArgumentParser(description="Tính SSIM / FID / CLIP Score cho kết quả thử đồ")
    p.add_argument("--pred_dir", required=True, help="Thư mục ảnh sinh")
    p.add_argument("--gt_dir", required=True, help="Thư mục ảnh thật, cùng tên tệp (không tính phần mở rộng)")
    p.add_argument("--meta", help="meta.jsonl {'file', 'category'} để tạo câu mô tả cho CLIP")
    p.add_argument("--metrics", default="ssim", help="Danh sách cách nhau bởi dấu phẩy: ssim,fid,clip")
    p.add_argument("--size", default="768x1024", help="Kích thước chuẩn hóa RỘNGxCAO")
    p.add_argument("--clip_model", default="openai/clip-vit-base-patch16")
    p.add_argument("--out", help="Thư mục ghi metrics.json và metrics.md")
    return p.parse_args(argv)


def index_images(folder: Path):
    found = {}
    for f in sorted(folder.iterdir()):
        if f.suffix.lower() in EXTS:
            if f.stem in found:
                raise SystemExit(f"[!] Trùng tên ảnh '{f.stem}' trong {folder} ({found[f.stem].name}, {f.name}).")
            found[f.stem] = f
    return found


def person_key(stem: str) -> str:
    """HR-VITON đặt tên ảnh sinh là <người>_<áo>; ở chế độ paired hai nửa trùng nhau (00001_00_00001_00 -> 00001_00)."""
    n = (len(stem) - 1) // 2
    if len(stem) % 2 == 1 and stem[n] == "_" and stem[:n] == stem[n + 1:]:
        return stem[:n]
    return stem


def pair_images(pred_dir: Path, gt_dir: Path):
    pred, gt = index_images(pred_dir), index_images(gt_dir)
    renamed = {}
    for k, v in pred.items():
        key = k if k in gt else person_key(k)
        if key in renamed:
            raise SystemExit(f"[!] Hai ảnh sinh cùng ứng với ảnh thật '{key}': {renamed[key].name}, {v.name}.")
        renamed[key] = v
    pred = renamed
    pairs = [(pred[k], gt[k]) for k in sorted(pred) if k in gt]
    if not pairs:
        raise SystemExit(f"[!] Không có ảnh nào trùng tên giữa {pred_dir} và {gt_dir}.")
    missing = len(gt) - len(pairs)
    if missing:
        # Thiếu ảnh sinh (vd. mô hình lỗi ở ảnh khó) làm chỉ số đẹp hơn thực tế
        print(f"[!] Cảnh báo: {missing}/{len(gt)} ảnh thật không có ảnh sinh tương ứng, không được tính.")
    return pairs


def load(path: Path, size):
    return np.asarray(Image.open(path).convert("RGB").resize(size, Image.Resampling.BICUBIC))


def captions(pairs, meta_path):
    categories = {}
    if meta_path:
        for line in Path(meta_path).read_text(encoding="utf-8").splitlines():
            if line.strip():
                row = json.loads(line)
                categories[Path(row["file"]).stem] = row.get("category", "")
    return [f"a photo of a person wearing {CATEGORY_TEXT.get(categories.get(p.stem, ''), 'clothes')}" for p, _ in pairs]


def ssim_score(pairs, size):
    from skimage.metrics import structural_similarity
    # Cấu hình SSIM chuẩn của Wang et al. (cửa sổ Gauss sigma 1.5), như các paper VITON
    scores = [structural_similarity(load(p, size), load(g, size), channel_axis=2, data_range=255,
                                    gaussian_weights=True, sigma=1.5, use_sample_covariance=False) for p, g in pairs]
    return float(np.mean(scores))


def to_tensor(arrays):
    import torch
    return torch.from_numpy(np.stack(arrays)).permute(0, 3, 1, 2).contiguous()  # uint8 NCHW


def fid_score(pairs, size, batch=16):
    from torchmetrics.image.fid import FrechetInceptionDistance
    fid = FrechetInceptionDistance(feature=2048)
    for i in range(0, len(pairs), batch):
        chunk = pairs[i:i + batch]
        fid.update(to_tensor([load(g, size) for _, g in chunk]), real=True)
        fid.update(to_tensor([load(p, size) for p, _ in chunk]), real=False)
    return max(0.0, float(fid.compute()))


def clip_score(pairs, size, texts, model_name, batch=16):
    """CLIP Score = 100 × max(cos(ảnh, câu mô tả), 0), lấy trung bình (công thức của torchmetrics).

    Gọi thẳng transformers vì CLIPScore của torchmetrics lỗi với transformers 5.x.
    """
    import torch
    from transformers import CLIPModel, CLIPProcessor
    model = CLIPModel.from_pretrained(model_name).eval()
    processor = CLIPProcessor.from_pretrained(model_name)
    scores = []
    with torch.no_grad():
        for i in range(0, len(pairs), batch):
            images = [Image.fromarray(load(p, size)) for p, _ in pairs[i:i + batch]]
            inputs = processor(text=texts[i:i + batch], images=images, return_tensors="pt", padding=True, truncation=True)
            out = model(**inputs)
            img = out.image_embeds / out.image_embeds.norm(dim=-1, keepdim=True)
            txt = out.text_embeds / out.text_embeds.norm(dim=-1, keepdim=True)
            scores.append((100 * (img * txt).sum(dim=-1)).clamp(min=0))
    return float(torch.cat(scores).mean())


def main(argv=None):
    for stream in (sys.stdout, sys.stderr):  # in tiếng Việt khi chuyển hướng ra file trên Windows
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    args = parse_args(argv)
    size = tuple(int(v) for v in args.size.lower().split("x"))
    wanted = [m.strip().lower() for m in args.metrics.split(",") if m.strip()]
    unknown = set(wanted) - {"ssim", "fid", "clip"}
    if unknown:
        raise SystemExit(f"[!] Chỉ số không hỗ trợ: {', '.join(sorted(unknown))}")

    pairs = pair_images(Path(args.pred_dir), Path(args.gt_dir))
    print(f"[*] {len(pairs)} cặp ảnh, chuẩn hóa {size[0]}x{size[1]}")
    result = {"pairs": len(pairs), "size": f"{size[0]}x{size[1]}"}
    try:
        if "ssim" in wanted:
            result["ssim"] = ssim_score(pairs, size)
        if "fid" in wanted and len(pairs) < 2:
            print("[!] Bỏ qua FID: cần ít nhất 2 cặp ảnh.")
        elif "fid" in wanted:
            if len(pairs) < 50:
                print("[!] Cảnh báo: FID với dưới 50 ảnh dao động rất lớn, chỉ nên dùng tham khảo.")
            result["fid"] = fid_score(pairs, size)
        if "clip" in wanted:
            result["clip_score"] = clip_score(pairs, size, captions(pairs, args.meta), args.clip_model)
            result["clip_model"] = args.clip_model
    except ImportError as exc:
        print(f"[!] Thiếu thư viện: {exc}\n    Chạy: pip install scikit-image \"torchmetrics[image]\" torch-fidelity transformers")
        sys.exit(1)

    rows = [("SSIM ↑", "ssim"), ("FID ↓", "fid"), ("CLIP Score ↑", "clip_score")]
    table = "| Chỉ số | Giá trị |\n| :--- | ---: |\n" + "".join(
        f"| {name} | {result[key]:.4f} |\n" for name, key in rows if key in result)
    table += f"\n{result['pairs']} cặp ảnh, chuẩn hóa {result['size']}.\n"
    print(table)
    if args.out:
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        (out / "metrics.json").write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
        (out / "metrics.md").write_text(table, encoding="utf-8")
        print(f"[✓] Đã ghi {out / 'metrics.json'} và {out / 'metrics.md'}")
    return result


if __name__ == "__main__":
    main()

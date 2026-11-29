"""
Chuẩn bị dataset 200-300 cặp ảnh cho Virtual Try-On (phi thương mại)
theo cấu trúc:
  dataset/
    train/
      person/0001.jpg
      garment/0001.jpg
      meta.jsonl
    test/
      person/0001.jpg
      garment/0001.jpg
      meta.jsonl

Hỗ trợ 2 nguồn:
  1. Từ thư mục ảnh local (--source-dir <path> chứa person/ và garment/)
  2. Tự động tải mẫu 250 cặp từ HuggingFace (ví dụ: VITON-HD / DressCode cho học tập)
"""

import argparse
import json
import random
import shutil
from pathlib import Path


def prepare_from_local(source_dir: Path, out_dir: Path, max_pairs: int = 250, test_ratio: float = 0.15):
    person_src = source_dir / "person"
    garment_src = source_dir / "garment"
    if not person_src.exists() or not garment_src.exists():
        raise FileNotFoundError(f"Cần có thư mục {person_src} và {garment_src}")

    exts = {".jpg", ".jpeg", ".png", ".webp"}
    person_files = {p.stem: p for p in person_src.iterdir() if p.suffix.lower() in exts}
    garment_files = {g.stem: g for g in garment_src.iterdir() if g.suffix.lower() in exts}
    common_stems = sorted(set(person_files) & set(garment_files))

    if not common_stems:
        raise ValueError("Không tìm thấy cặp ảnh trùng tên giữa person/ và garment/")

    random.seed(42)
    random.shuffle(common_stems)
    selected = common_stems[:max_pairs]
    split_idx = max(1, int(len(selected) * (1 - test_ratio)))
    splits = {"train": selected[:split_idx], "test": selected[split_idx:]}

    for split_name, stems in splits.items():
        p_out = out_dir / split_name / "person"
        g_out = out_dir / split_name / "garment"
        p_out.mkdir(parents=True, exist_ok=True)
        g_out.mkdir(parents=True, exist_ok=True)

        meta_path = out_dir / split_name / "meta.jsonl"
        with meta_path.open("w", encoding="utf-8") as mf:
            for idx, stem in enumerate(stems, start=1):
                fname = f"{idx:04d}.jpg"
                shutil.copy2(person_files[stem], p_out / fname)
                shutil.copy2(garment_files[stem], g_out / fname)
                mf.write(json.dumps({"file": fname, "category": "top"}, ensure_ascii=False) + "\n")

    print(f"Hoàn tất! Train: {len(splits['train'])} cặp | Test: {len(splits['test'])} cặp -> {out_dir}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Chuẩn bị dataset VTON 200-300 cặp ảnh")
    parser.add_argument("--source-dir", type=Path, required=True, help="Thư mục gốc chứa person/ và garment/")
    parser.add_argument("--out-dir", type=Path, default=Path("dataset"), help="Thư mục đầu ra")
    parser.add_argument("--max-pairs", type=int, default=250, help="Số cặp ảnh tối đa (200-300)")
    args = parser.parse_args()
    prepare_from_local(args.source_dir, args.out_dir, args.max_pairs)

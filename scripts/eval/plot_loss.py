"""
Vẽ Training Loss Curve cho báo cáo (Tuần 14, mục 2.5 — An Đức Minh Trí).

Đầu vào nhận một trong các dạng:
  - CSV có cột step (hoặc epoch / iter) và một hay nhiều cột loss
  - JSON là mảng [{"step": .., "loss": ..}, ...] hoặc JSONL mỗi dòng một object
  - Thư mục TensorBoard (tệp events.out.tfevents.*) — cần: pip install tensorboard

Ví dụ:
  python scripts/eval/plot_loss.py --log hrviton_logs/ --out docs/tuan-14/loss_curve.png
  python scripts/eval/plot_loss.py --log loss.csv --keys loss_G,loss_D --smooth 100
"""

import argparse
import csv
import json
from pathlib import Path

STEP_KEYS = ("step", "global_step", "iter", "iteration", "epoch")


def parse_args(argv=None):
    p = argparse.ArgumentParser(description="Vẽ đồ thị loss từ log huấn luyện")
    p.add_argument("--log", required=True, help="Tệp CSV/JSON/JSONL hoặc thư mục TensorBoard")
    p.add_argument("--keys", help="Tên các đường loss cần vẽ, cách nhau dấu phẩy (mặc định: mọi cột có chữ 'loss')")
    p.add_argument("--smooth", type=int, default=50, help="Cửa sổ trung bình trượt (1 = không làm mượt)")
    p.add_argument("--title", default="Training Loss")
    p.add_argument("--out", default="loss_curve.png")
    return p.parse_args(argv)


def read_rows(path: Path):
    if path.suffix.lower() == ".csv":
        with path.open(encoding="utf-8") as f:
            return list(csv.DictReader(f))
    text = path.read_text(encoding="utf-8").strip()
    if text.startswith("["):
        return json.loads(text)
    return [json.loads(line) for line in text.splitlines() if line.strip()]


def series_from_rows(rows, keys):
    if not rows:
        raise SystemExit("[!] Log rỗng.")
    step_key = next((k for k in STEP_KEYS if k in rows[0]), None)
    names = keys or [k for k in rows[0] if "loss" in k.lower()]
    if not names:
        raise SystemExit(f"[!] Không thấy cột loss. Các cột có: {', '.join(rows[0])}")
    series = {}
    for name in names:
        points = [(float(r[step_key]) if step_key else i + 1, float(r[name]))
                  for i, r in enumerate(rows) if r.get(name) not in (None, "")]
        series[name] = points
    return series, step_key or "step"


def series_from_tensorboard(folder: Path, keys):
    try:
        from tensorboard.backend.event_processing.event_accumulator import EventAccumulator
    except ImportError:
        raise SystemExit("[!] Đọc log TensorBoard cần: pip install tensorboard")
    acc = EventAccumulator(str(folder), size_guidance={"scalars": 0})
    acc.Reload()
    tags = keys or [t for t in acc.Tags()["scalars"] if "loss" in t.lower()]
    if not tags:
        raise SystemExit(f"[!] Không thấy scalar loss. Có: {', '.join(acc.Tags()['scalars'])}")
    return {t: [(e.step, e.value) for e in acc.Scalars(t)] for t in tags}, "step"


def moving_average(values, window):
    if window <= 1:
        return values
    out, total = [], 0.0
    for i, v in enumerate(values):
        total += v
        if i >= window:
            total -= values[i - window]
        out.append(total / min(i + 1, window))
    return out


def main(argv=None):
    args = parse_args(argv)
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    log = Path(args.log)
    keys = [k.strip() for k in args.keys.split(",")] if args.keys else None
    series, x_label = series_from_tensorboard(log, keys) if log.is_dir() else series_from_rows(read_rows(log), keys)

    fig, ax = plt.subplots(figsize=(8, 4.5))
    for name, points in series.items():
        xs, ys = zip(*points)
        line, = ax.plot(xs, ys, alpha=0.25, linewidth=1)
        ax.plot(xs, moving_average(list(ys), args.smooth), color=line.get_color(), linewidth=2, label=name)
    ax.set_xlabel(x_label)
    ax.set_ylabel("loss")
    ax.set_title(args.title)
    ax.grid(alpha=0.3)
    ax.legend()
    fig.tight_layout()
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(args.out, dpi=150)
    for name, points in series.items():
        print(f"{name}: {len(points)} điểm, đầu {points[0][1]:.4f} → cuối {points[-1][1]:.4f}")
    print(f"[✓] Đã lưu {args.out}")


if __name__ == "__main__":
    main()

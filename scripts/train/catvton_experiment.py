"""Run a real, deliberately small garment-conditioned LoRA experiment and demo.

Train/test stay separate. Results are a smoke experiment, not a converged model.
Never trains the text-to-image garment-photo script as if it were VTON.
"""
import argparse
import hashlib
import json
import random
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ai-service"))
from vton.pipeline import ATTENTION_REVISION, BASE, BASE_REVISION, CatVTON
from vton.masking import ClothesMasker
import numpy as np
import torch
import torch.nn.functional as F
from diffusers import DDPMScheduler
from peft import LoraConfig, get_peft_model
from PIL import Image, ImageDraw, ImageOps


def save_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")


def load_pairs(root, split, limit):
    directory = root / split
    rows = [json.loads(line) for line in (directory / "meta.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    rows = [row for row in rows if row["category"] == "top"][:limit]
    if not rows:
        raise ValueError(f"No top pairs in {directory}")
    return [(row["file"], directory / "person" / row["file"], directory / "garment" / row["file"]) for row in rows]


def preview(path, panels, width=384, height=512):
    grid = Image.new("RGB", (width * len(panels), height + 36), "white")
    draw = ImageDraw.Draw(grid)
    for index, (label, image) in enumerate(panels):
        grid.paste(ImageOps.pad(image.convert("RGB"), (width, height), color="white"), (index * width, 36))
        draw.text((index * width + 8, 10), label, fill="black")
    grid.save(path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", type=Path, default=ROOT / "dataset")
    parser.add_argument("--output", type=Path, default=ROOT / ".runtime" / "vton-experiment")
    parser.add_argument("--steps", type=int, default=100)
    parser.add_argument("--samples", type=int, default=24)
    parser.add_argument("--rank", type=int, default=4)
    parser.add_argument("--width", type=int, default=256)
    parser.add_argument("--height", type=int, default=384)
    parser.add_argument("--inference-steps", type=int, default=30)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--skip-baseline", action="store_true")
    parser.add_argument("--inference-only", action="store_true")
    args = parser.parse_args()
    if args.steps < 1 or args.samples < 1 or args.rank < 1:
        parser.error("steps, samples and rank must be positive")
    args.output.mkdir(parents=True, exist_ok=True)
    cache_dir = args.output / "latents"
    cache_dir.mkdir(exist_ok=True)
    random.seed(args.seed); np.random.seed(args.seed); torch.manual_seed(args.seed)
    torch.set_num_threads(4)
    torch.backends.cuda.matmul.allow_tf32 = True
    torch.cuda.reset_peak_memory_stats()
    started = time.time()
    train_pairs, test_pairs = load_pairs(args.dataset, "train", args.samples), load_pairs(args.dataset, "test", 2)
    if {row[0] for row in train_pairs} & {row[0] for row in test_pairs}:
        raise ValueError("Train/test filenames overlap; inspect dataset before training")
    print(f"[data] {len(train_pairs)} train pairs, {len(test_pairs)} held-out pairs", flush=True)
    adapter = args.output / "adapter"
    model = CatVTON(adapter=adapter if args.inference_only else None)
    masker = ClothesMasker()
    caches = {"train": [], "test": []}
    for split, pairs in [("train", train_pairs), ("test", test_pairs)]:
        for name, person_path, garment_path in pairs:
            file = cache_dir / f"{split}-{name}.pt"
            mask_path = cache_dir / f"{split}-{name}-mask.png"
            if file.exists() and mask_path.exists():
                entry = torch.load(file, map_location="cpu", weights_only=True)
                if entry["masked"].shape[-2:] != (args.height // 8, args.width // 8):
                    raise ValueError("Cached resolution differs; use a new output directory")
            else:
                person, garment = Image.open(person_path).convert("RGB"), Image.open(garment_path).convert("RGB")
                mask = masker.mask(person)
                mask.save(mask_path)
                entry = model.prepare(person, garment, mask, args.width, args.height)
                torch.save(entry, file)
            caches[split].append(entry)
            print(f"[cache] {split}/{name}", flush=True)
    del masker
    test_person = Image.open(test_pairs[0][1]).convert("RGB")
    # Garment from another held-out example: visibly changing clothes, never train leakage.
    test_garment = Image.open(test_pairs[1][2]).convert("RGB")
    test_mask = Image.open(cache_dir / f"test-{test_pairs[0][0]}-mask.png").convert("L")
    test_person.save(args.output / "person.png")
    test_garment.save(args.output / "garment.png")
    test_mask.save(args.output / "mask.png")
    def progress(step, total):
        if step == 1 or step % 5 == 0:
            print(f"[inference] {step}/{total}", flush=True)
    if not args.skip_baseline and not args.inference_only:
        baseline = model.generate(test_person, test_garment, test_mask, steps=args.inference_steps, seed=args.seed, progress=progress)
        baseline.save(args.output / "baseline.png")
        preview(args.output / "baseline-comparison.jpg", [("PERSON", test_person), ("GARMENT", test_garment), ("PRETRAINED CATVTON", baseline)])
    if not args.inference_only:
        target_modules = [name for name, _ in model.unet.named_modules() if ".attn1." in name and name.endswith(("to_q", "to_k", "to_v", "to_out.0"))]
        model.unet = get_peft_model(model.unet, LoraConfig(r=args.rank, lora_alpha=args.rank, target_modules=target_modules, init_lora_weights=True))
        model.unet.enable_gradient_checkpointing()
        model.unet.to(model.device).train()
        params = [param for param in model.unet.parameters() if param.requires_grad]
        optimizer = torch.optim.AdamW(params, lr=5e-5, weight_decay=.01)
        scaler = torch.amp.GradScaler("cuda")
        noise_scheduler = DDPMScheduler.from_config(model.scheduler.config)
        logs = []
        def loss_for(entry, generator=None):
            tensors = {key: tensor.to(model.device, dtype=model.dtype) for key, tensor in entry.items()}
            target = torch.cat([tensors["target"], tensors["condition"]], dim=-2)
            context = torch.cat([tensors["masked"], tensors["condition"]], dim=-2)
            mask = torch.cat([tensors["mask"], torch.zeros_like(tensors["mask"])], dim=-2)
            noise = torch.randn(target.shape, device=model.device, dtype=model.dtype, generator=generator)
            t = torch.randint(0, noise_scheduler.config.num_train_timesteps, (1,), device=model.device, generator=generator)
            noisy = noise_scheduler.add_noise(target, noise, t)
            inputs = torch.cat([noisy, mask, context], dim=1)
            # Checkpointing also needs an input requiring gradients with frozen backbone weights.
            inputs.requires_grad_(True)
            with torch.autocast("cuda", dtype=torch.float16):
                predicted = model.unet(inputs, t, encoder_hidden_states=None, return_dict=False)[0]
            expected = noise if noise_scheduler.config.prediction_type == "epsilon" else noise_scheduler.get_velocity(target, noise, t)
            return F.mse_loss(predicted.float(), expected.float())
        @torch.no_grad()
        def validation_loss():
            model.unet.eval()
            generator = torch.Generator(device=model.device).manual_seed(1234)
            values = [float(loss_for(entry, generator)) for entry in caches["test"]]
            model.unet.train()
            return sum(values) / len(values)
        before = validation_loss()
        print(f"[train] {sum(p.numel() for p in params):,} trainable parameters; heldout before={before:.6f}", flush=True)
        for step in range(1, args.steps + 1):
            optimizer.zero_grad(set_to_none=True)
            entry = caches["train"][(step - 1) % len(caches["train"])]
            loss = loss_for(entry)
            if not torch.isfinite(loss):
                raise RuntimeError("Non-finite training loss; stopping without declaring success")
            scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            grad_norm = torch.nn.utils.clip_grad_norm_(params, 1.0)
            scaler.step(optimizer); scaler.update()
            logs.append({"step": step, "loss": float(loss.detach()), "grad_norm": float(grad_norm), "elapsed_seconds": round(time.time() - started, 2)})
            if step == 1 or step % 5 == 0:
                print(f"[train] {step}/{args.steps} loss={loss.item():.6f} grad={grad_norm:.4f}", flush=True)
                save_json(args.output / "loss_log.json", logs)
        after = validation_loss()
        adapter.mkdir(exist_ok=True)
        model.unet.save_pretrained(adapter, safe_serialization=True)
        metadata = {"architecture": "catvton-concat-v1", "attention_revision": ATTENTION_REVISION, "base_model": BASE, "base_revision": BASE_REVISION,
                    "steps": args.steps, "train_pairs": len(train_pairs), "heldout_pairs": len(test_pairs), "resolution": [args.width, args.height], "rank": args.rank,
                    "learning_rate": 5e-5, "seed": args.seed, "heldout_noise_mse_before": before, "heldout_noise_mse_after": after,
                    "peak_vram_mb": round(torch.cuda.max_memory_allocated() / 1024**2), "gpu": torch.cuda.get_device_name(0),
                    "train_files": [p[0] for p in train_pairs], "test_files": [p[0] for p in test_pairs], "scope": "short smoke fine-tune; not converged or a quality guarantee",
                    "trainable_parameters": sum(p.numel() for p in params), "gradient_checkpointing": True,
                    "data_sha256": {f"{split}/{name}/{kind}": hashlib.sha256(path.read_bytes()).hexdigest()
                                    for split, pairs in [("train", train_pairs), ("test", test_pairs)]
                                    for name, person_path, garment_path in pairs for kind, path in [("person", person_path), ("garment", garment_path)]}}
        save_json(adapter / "experiment.json", metadata)
        save_json(args.output / "loss_log.json", logs)
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        plt.plot([row["step"] for row in logs], [row["loss"] for row in logs], alpha=.7)
        plt.xlabel("Optimizer step"); plt.ylabel("Noise-prediction MSE"); plt.title("CatVTON LoRA smoke experiment")
        plt.tight_layout(); plt.savefig(args.output / "loss_curve.png", dpi=150); plt.close()
        del optimizer, params, scaler
        model.offload(); del model
        # Verify the saved artifact by creating a fresh model and loading the adapter from disk.
        model = CatVTON(adapter=adapter)
        print("[reload] saved adapter loaded into a fresh CatVTON instance", flush=True)
    result = model.generate(test_person, test_garment, test_mask, steps=args.inference_steps, seed=args.seed, progress=progress)
    result.save(args.output / "after-lora.png")
    panels = [("PERSON", test_person), ("GARMENT", test_garment)]
    if (args.output / "baseline.png").exists():
        panels.append(("PRETRAINED", Image.open(args.output / "baseline.png")))
    panels.append(("AFTER SHORT LORA", result))
    preview(args.output / "demo-comparison.jpg", panels)
    adapter_file = adapter / "adapter_model.safetensors"
    summary = {"completed": True, "duration_seconds": round(time.time() - started, 1), "adapter_sha256": hashlib.sha256(adapter_file.read_bytes()).hexdigest(),
               "output": str(args.output), "result": "Generated by CatVTON + reloaded short-run LoRA", "quality_claim": "Inspect images; short training does not imply improvement."}
    save_json(args.output / "result.json", summary)
    print(json.dumps(summary, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()

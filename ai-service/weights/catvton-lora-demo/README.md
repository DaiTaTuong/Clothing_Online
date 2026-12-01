---
license: cc-by-nc-sa-4.0
base_model: zhengchong/CatVTON
tags:
  - virtual-try-on
  - lora
  - educational-demo
---

# CatVTON local smoke adapter

Actual PEFT LoRA adapter trained locally for 60 steps on 16 person–garment pairs.
Rank 4, alpha 4, LR 5e-5; training resolution 256×384. Requires the pinned CatVTON
self-attention checkpoint and UNet loaded by `ai-service/vton/pipeline.py`.
It is incompatible with the legacy garment-caption Stable Diffusion LoRA.

This is a short experiment, not a converged VTON model. The held-out noise MSE
decreased on two pairs, but visual quality was not demonstrably improved. Collar,
sleeve and garment identity errors remain. No fit/size accuracy claim is made.

See `experiment.json`, `docs/VTON_LOCAL.md` and `frontend/public/vton-demo/` for the
actual configuration, inputs, pretrained comparison and generated outputs.
The base CatVTON model is CC BY-NC-SA 4.0 and intended here for educational use.
Upstream: https://huggingface.co/zhengchong/CatVTON

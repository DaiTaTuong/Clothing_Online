# Trọng số cũ

Luồng AI hiện tại dùng VITON-HD và đọc ba checkpoint tại `models/VITON-HD/checkpoints/` hoặc `VITON_CHECKPOINT_DIR`.

`fashion_lora.safetensors` và script train Diffusers cũ không được nạp bởi dịch vụ mới. Fine-tune VITON-HD dùng trainer riêng cho ALIASGenerator; xem [hướng dẫn huấn luyện](../../docs/AI_TRAINING_GUIDE.md) và [hướng dẫn inference](../../docs/VITON_HD.md).

# Model and architecture sources

CatVTON: Concatenation Is All You Need for Virtual Try-On with Diffusion Models,
Zheng Chong et al., ICLR 2025, https://arxiv.org/abs/2407.15886 .

The concatenated latent construction, skipped cross-attention and self-attention
checkpoint layout follow the official CatVTON implementation available at
https://huggingface.co/spaces/zhengchong/CatVTON/tree/24a6952918a8c6168b89ae32ad61e7e447e3987b .
This project implements that architecture with pinned public weights, sequential
classifier-free guidance and staged CPU/GPU placement for a 6GB GPU.

Model: https://huggingface.co/zhengchong/CatVTON — CC BY-NC-SA 4.0.
License text: https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode .

The Stable Diffusion inpainting UNet, VAE and clothes segmentation checkpoints are
separate third-party assets. Exact model IDs and revisions are pinned in
`assets.py`; their model cards and terms apply to those components as well.
No base model weights are committed to this repository; downloaded files stay
under `.runtime/vton-models/`. The small smoke adapter and example outputs are
retained for the course demo.

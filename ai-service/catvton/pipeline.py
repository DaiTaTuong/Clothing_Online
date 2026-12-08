"""Local CatVTON inference engine optimized for 6GB GPUs with sequential offloading."""
import gc
import numpy as np
import torch
from torch.nn import functional as F
from PIL import Image, ImageFilter

from viton.errors import ModelUnavailable
from viton.images import garment_inputs


class SkipAttnProcessor(torch.nn.Module):
    def __init__(self, *args, **kwargs):
        super().__init__()

    def __call__(self, attn, hidden_states, encoder_hidden_states=None, attention_mask=None, temb=None, *args, **kwargs):
        return hidden_states


class AttnProcessor2_0(torch.nn.Module):
    def __init__(self, hidden_size=None, cross_attention_dim=None, **kwargs):
        super().__init__()

    def __call__(self, attn, hidden_states, encoder_hidden_states=None, attention_mask=None, temb=None, *args, **kwargs):
        residual = hidden_states
        if attn.spatial_norm is not None:
            hidden_states = attn.spatial_norm(hidden_states, temb)
        input_ndim = hidden_states.ndim
        if input_ndim == 4:
            batch_size, channel, height, width = hidden_states.shape
            hidden_states = hidden_states.view(batch_size, channel, height * width).transpose(1, 2)
        batch_size, sequence_length, _ = hidden_states.shape if encoder_hidden_states is None else encoder_hidden_states.shape
        if attention_mask is not None:
            attention_mask = attn.prepare_attention_mask(attention_mask, sequence_length, batch_size)
            attention_mask = attention_mask.view(batch_size, attn.heads, -1, attention_mask.shape[-1])
        if attn.group_norm is not None:
            hidden_states = attn.group_norm(hidden_states.transpose(1, 2)).transpose(1, 2)
        query = attn.to_q(hidden_states)
        if encoder_hidden_states is None:
            encoder_hidden_states = hidden_states
        elif attn.norm_cross:
            encoder_hidden_states = attn.norm_encoder_hidden_states(encoder_hidden_states)
        key = attn.to_k(encoder_hidden_states)
        value = attn.to_v(encoder_hidden_states)
        inner_dim = key.shape[-1]
        head_dim = inner_dim // attn.heads
        query = query.view(batch_size, -1, attn.heads, head_dim).transpose(1, 2)
        key = key.view(batch_size, -1, attn.heads, head_dim).transpose(1, 2)
        value = value.view(batch_size, -1, attn.heads, head_dim).transpose(1, 2)
        hidden_states = F.scaled_dot_product_attention(query, key, value, attn_mask=attention_mask, dropout_p=0.0, is_causal=False)
        hidden_states = hidden_states.transpose(1, 2).reshape(batch_size, -1, attn.heads * head_dim).to(query.dtype)
        hidden_states = attn.to_out[0](hidden_states)
        hidden_states = attn.to_out[1](hidden_states)
        if input_ndim == 4:
            hidden_states = hidden_states.transpose(-1, -2).reshape(batch_size, channel, height, width)
        if attn.residual_connection:
            hidden_states = hidden_states + residual
        return hidden_states / attn.rescale_output_factor


def _init_catvton_adapter(unet):
    attn_procs = {}
    for name in unet.attn_processors.keys():
        is_self = name.endswith('attn1.processor')
        if name.startswith('mid_block'):
            hidden_size = unet.config.block_out_channels[-1]
        elif name.startswith('up_blocks'):
            block_id = int(name[len('up_blocks.'):].split('.')[0])
            hidden_size = list(reversed(unet.config.block_out_channels))[block_id]
        else:
            block_id = int(name[len('down_blocks.'):].split('.')[0])
            hidden_size = unet.config.block_out_channels[block_id]
        attn_procs[name] = AttnProcessor2_0(hidden_size=hidden_size) if is_self else SkipAttnProcessor()
    unet.set_attn_processor(attn_procs)
    attn_blocks = torch.nn.ModuleList()
    for name, module in unet.named_modules():
        if 'attn1' in name:
            attn_blocks.append(module)
    return attn_blocks


def _prepare_image_tensor(image):
    arr = np.asarray(image.convert('RGB'), dtype=np.float32) / 255.0
    arr = arr * 2.0 - 1.0
    return torch.from_numpy(arr.transpose(2, 0, 1).copy())[None]


def _prepare_mask_tensor(mask):
    arr = np.asarray(mask.convert('L'), dtype=np.float32) / 255.0
    arr = (arr >= 0.5).astype(np.float32)
    return torch.from_numpy(arr[None, None].copy())


class CatVtonEngine:
    def __init__(self, settings):
        self.settings = settings
        self.scheduler = None
        self.vae = None
        self.unet = None
        self.device = None
        self.dtype = None

    @property
    def loaded(self):
        return self.unet is not None and self.vae is not None and self.scheduler is not None

    def _load(self):
        if self.loaded:
            return
        missing = self.settings.missing(inference_only=True)
        if missing:
            raise ModelUnavailable('Thiếu tài nguyên CatVTON: ' + ', '.join(missing))
        from accelerate import load_checkpoint_in_model
        from diffusers import AutoencoderKL, DDIMScheduler, UNet2DConditionModel

        choice = self.settings.device
        if choice == 'cuda' and not torch.cuda.is_available():
            raise ModelUnavailable('CUDA chưa khả dụng. Cài PyTorch CUDA hoặc đặt CATVTON_DEVICE=cpu.')
        self.device = torch.device('cuda' if choice == 'cuda' or (choice == 'auto' and torch.cuda.is_available()) else 'cpu')
        self.dtype = torch.float16 if (self.device.type == 'cuda' and self.settings.precision == 'fp16') else torch.float32

        if self.device.type == 'cuda':
            torch.set_float32_matmul_precision('high')
            torch.backends.cuda.matmul.allow_tf32 = True

        self.scheduler = DDIMScheduler.from_pretrained(str(self.settings.base_dir), subfolder='scheduler', local_files_only=True)
        self.vae = AutoencoderKL.from_pretrained(str(self.settings.vae_dir), torch_dtype=self.dtype, local_files_only=True)
        self.vae.enable_slicing()
        self.vae.enable_tiling()
        self.vae.eval().requires_grad_(False)

        self.unet = UNet2DConditionModel.from_pretrained(
            str(self.settings.base_dir), subfolder='unet', variant='fp16', torch_dtype=self.dtype, local_files_only=True
        )
        attn_modules = _init_catvton_adapter(self.unet)
        load_checkpoint_in_model(attn_modules, str(self.settings.attention_dir))
        self.unet.to(dtype=self.dtype)
        self.unet.eval().requires_grad_(False)

    def _clear_cuda(self):
        if self.device is not None and self.device.type == 'cuda':
            torch.cuda.empty_cache()

    def _encode_vae(self, tensor):
        tensor = tensor.to(self.device, dtype=self.dtype)
        latent = self.vae.encode(tensor).latent_dist.sample()
        return latent * self.vae.config.scaling_factor

    def render(self, prepared, garment, mask=None, slot='top'):
        try:
            return self._render(prepared, garment, mask, slot=slot)
        except torch.OutOfMemoryError as exc:
            raise ModelUnavailable('Không đủ bộ nhớ GPU cho CatVTON. Hãy đóng ứng dụng tốn VRAM hoặc giảm độ phân giải.') from exc
        finally:
            if self.unet is not None:
                self.unet.to('cpu')
            if self.vae is not None:
                self.vae.to('cpu')
            gc.collect()
            self._clear_cuda()

    def _render(self, prepared, garment, garment_mask=None, slot='top'):
        from diffusers.utils.torch_utils import randn_tensor
        from .masking import build_slot_mask
        self._load()
        width, height = self.settings.width, self.settings.height
        cloth, _ = garment_inputs(garment, garment_mask, (width, height))
        person_img = prepared.person.resize((width, height), Image.Resampling.LANCZOS)
        raw_mask = prepared.upper_mask if slot == 'top' else build_slot_mask(prepared.labels, slot)
        inpaint_mask = raw_mask.resize((width, height), Image.Resampling.LANCZOS)

        image_t = _prepare_image_tensor(person_img)
        cond_t = _prepare_image_tensor(cloth)
        mask_t = _prepare_mask_tensor(inpaint_mask)
        masked_image_t = image_t * (mask_t < 0.5)

        generator = torch.Generator(device=self.device).manual_seed(self.settings.seed)
        concat_dim = -2

        with torch.inference_mode():
            # Stage 1: VAE encode on GPU, then offload VAE to free VRAM for UNet
            self.vae.to(self.device)
            masked_latent = self._encode_vae(masked_image_t)
            condition_latent = self._encode_vae(cond_t)
            self.vae.to('cpu')
            self._clear_cuda()

            mask_latent = F.interpolate(mask_t.to(self.device, dtype=self.dtype), size=masked_latent.shape[-2:], mode='nearest')
            masked_latent_concat = torch.cat([masked_latent, condition_latent], dim=concat_dim)
            mask_latent_concat = torch.cat([mask_latent, torch.zeros_like(mask_latent)], dim=concat_dim)

            latents = randn_tensor(masked_latent_concat.shape, generator=generator, device=self.device, dtype=self.dtype)
            self.scheduler.set_timesteps(self.settings.steps, device=self.device)
            timesteps = self.scheduler.timesteps
            latents = latents * self.scheduler.init_noise_sigma

            do_cfg = self.settings.guidance_scale > 1.0
            if do_cfg:
                masked_latent_concat = torch.cat([
                    torch.cat([masked_latent, torch.zeros_like(condition_latent)], dim=concat_dim),
                    masked_latent_concat,
                ])
                mask_latent_concat = torch.cat([mask_latent_concat] * 2)

            # Stage 2: UNet denoising loop on GPU
            self.unet.to(self.device)
            for t in timesteps:
                latent_in = torch.cat([latents] * 2) if do_cfg else latents
                latent_in = self.scheduler.scale_model_input(latent_in, t)
                unet_in = torch.cat([latent_in, mask_latent_concat, masked_latent_concat], dim=1)
                noise_pred = self.unet(unet_in, t.to(self.device), encoder_hidden_states=None, return_dict=False)[0]
                if do_cfg:
                    uncond, cond = noise_pred.chunk(2)
                    noise_pred = uncond + self.settings.guidance_scale * (cond - uncond)
                latents = self.scheduler.step(noise_pred, t, latents, eta=1.0, generator=generator).prev_sample
            self.unet.to('cpu')
            self._clear_cuda()

            # Stage 3: VAE decode on GPU
            self.vae.to(self.device)
            person_latents = latents.split(latents.shape[concat_dim] // 2, dim=concat_dim)[0]
            decoded = self.vae.decode(person_latents / self.vae.config.scaling_factor).sample
            self.vae.to('cpu')
            self._clear_cuda()

        pixels = ((decoded[0].float().cpu() / 2.0 + 0.5).clamp(0, 1).permute(1, 2, 0).numpy() * 255.0).round().astype(np.uint8)
        generated = Image.fromarray(pixels, mode='RGB')

        # Repaint: keep 100% original background, face, hair, and lower body outside the feathered mask
        blend_mask = inpaint_mask.filter(ImageFilter.GaussianBlur(radius=6))
        return Image.composite(generated, person_img, blend_mask)

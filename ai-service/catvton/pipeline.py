"""Local CatVTON inference engine.

On small GPUs (6 GB) the VAE and UNet take turns on the device (sequential offloading); on larger
GPUs both stay resident. Runs on NVIDIA CUDA and on AMD ROCm builds of PyTorch, which expose
the same torch.cuda API.
"""
from collections import OrderedDict
import gc
import hashlib
import logging
import numpy as np
import torch
from torch.nn import functional as F
from PIL import Image, ImageFilter

from viton.errors import ModelUnavailable
from viton.images import garment_inputs

logger = logging.getLogger(__name__)


class SkipAttnProcessor(torch.nn.Module):
    def __init__(self, *args, **kwargs):
        super().__init__()

    def __call__(self, attn, hidden_states, encoder_hidden_states=None, attention_mask=None, temb=None, *args, **kwargs):
        return hidden_states


# Query rows per attention chunk; 0 = one fused SDPA call. Set by CatVtonEngine._load when the
# PyTorch build has no memory-efficient kernel (AMD ROCm on Windows): SDPA's plain kernel would
# otherwise materialise the full 24k x 24k attention matrix (about 36 GiB at 768x1024).
ATTENTION_CHUNK = 0

VAE_TILE = 512


def chunked_attention(query, key, value, chunk, attn_mask=None):
    if chunk <= 0:
        return F.scaled_dot_product_attention(query, key, value, attn_mask=attn_mask, dropout_p=0.0, is_causal=False)
    # Plain matmul + softmax per chunk. On an RX 9060 XT this is about 4x faster than SDPA's
    # math fallback at the same chunk size (1.6 s vs 6.8 s of attention per UNet step).
    scale = query.shape[-1] ** -0.5
    key_t = key.transpose(-1, -2)
    parts = []
    for start in range(0, query.shape[-2], chunk):
        scores = torch.matmul(query[..., start:start + chunk, :] * scale, key_t)
        if attn_mask is not None:
            mask = attn_mask[..., start:start + chunk, :] if attn_mask.shape[-2] > 1 else attn_mask
            scores = scores.masked_fill(~mask, float('-inf')) if mask.dtype == torch.bool else scores + mask
        parts.append(torch.matmul(scores.softmax(dim=-1), value))
    return torch.cat(parts, dim=-2)


def fused_attention_available(device, dtype):
    """True when SDPA has a flash or memory-efficient kernel for this device and dtype."""
    from torch.nn.attention import SDPBackend, sdpa_kernel
    probe = torch.zeros(1, 1, 64, 40, device=device, dtype=dtype)
    try:
        with sdpa_kernel([SDPBackend.FLASH_ATTENTION, SDPBackend.EFFICIENT_ATTENTION]):
            F.scaled_dot_product_attention(probe, probe, probe)
        return True
    except RuntimeError:
        return False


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
        hidden_states = chunked_attention(query, key, value, ATTENTION_CHUNK, attn_mask=attention_mask)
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


def _compose_result(generated, person_img, inpaint_mask, protect_mask=None):
    """Single-pass feathered composite that hard-protects face, hair, hands and shoes."""
    feather = np.asarray(inpaint_mask.filter(ImageFilter.GaussianBlur(radius=4)), dtype=np.float32) / 255.0
    if protect_mask is not None:
        protect = np.asarray(protect_mask.filter(ImageFilter.GaussianBlur(radius=1.5)), dtype=np.float32) / 255.0
        feather = feather * (1.0 - protect)
    blend = Image.fromarray(np.clip(feather * 255.0, 0, 255).round().astype(np.uint8), mode='L')
    return Image.composite(generated, person_img, blend)


class CatVtonEngine:
    def __init__(self, settings):
        self.settings = settings
        self.scheduler = None
        self.vae = None
        self.unet = None
        self.device = None
        self.dtype = None
        self.offload = True
        self._garment_latent_cache = OrderedDict()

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
        from diffusers import AutoencoderKL, DDIMScheduler, DPMSolverMultistepScheduler, UNet2DConditionModel

        choice = self.settings.device
        if choice == 'cuda' and not torch.cuda.is_available():
            raise ModelUnavailable('CUDA chưa khả dụng. Cài PyTorch CUDA hoặc đặt CATVTON_DEVICE=cpu.')
        self.device = torch.device('cuda' if choice == 'cuda' or (choice == 'auto' and torch.cuda.is_available()) else 'cpu')
        self.dtype = torch.float16 if (self.device.type == 'cuda' and self.settings.precision == 'fp16') else torch.float32

        if self.device.type == 'cuda':
            torch.set_float32_matmul_precision('high')
            torch.backends.cuda.matmul.allow_tf32 = True
            torch.backends.cudnn.benchmark = True

        base_scheduler = DDIMScheduler.from_pretrained(str(self.settings.base_dir), subfolder='scheduler', local_files_only=True)
        if self.settings.scheduler == 'dpm++':
            self.scheduler = DPMSolverMultistepScheduler.from_config(
                base_scheduler.config,
                algorithm_type='dpmsolver++',
                use_karras_sigmas=True,
            )
            self._is_ddim = False
        else:
            self.scheduler = base_scheduler
            self._is_ddim = True
        self.vae = AutoencoderKL.from_pretrained(str(self.settings.vae_dir), torch_dtype=torch.float32, local_files_only=True)
        self.vae.enable_slicing()
        if self.settings.vae_tiling == '1':
            self._tile_vae()
        if self.device.type == 'cuda':
            self.vae.to(memory_format=torch.channels_last)
        self.vae.eval().requires_grad_(False)

        self.unet = UNet2DConditionModel.from_pretrained(
            str(self.settings.base_dir), subfolder='unet', variant='fp16', torch_dtype=self.dtype, local_files_only=True
        )
        attn_modules = _init_catvton_adapter(self.unet)
        load_checkpoint_in_model(attn_modules, str(self.settings.attention_dir))
        if self.device.type == 'cuda':
            self.unet.to(dtype=self.dtype, memory_format=torch.channels_last)
        else:
            self.unet.to(dtype=self.dtype)
        self.unet.eval().requires_grad_(False)
        global ATTENTION_CHUNK
        ATTENTION_CHUNK = self._attention_chunk()
        self.offload = self._wants_offload()
        if not self.offload:
            self.vae.to(self.device)
            self.unet.to(self.device)

    def _attention_chunk(self):
        choice = self.settings.attention_chunk
        if choice != 'auto':
            return max(0, int(choice))
        if self.device.type != 'cuda' or fused_attention_available(self.device, self.dtype):
            return 0
        return 1024

    def _wants_offload(self):
        if self.device.type != 'cuda':
            return False
        choice = self.settings.offload
        if choice in ('0', '1'):
            return choice == '1'
        total = torch.cuda.get_device_properties(self.device).total_memory
        return total < 10 * 2**30

    def _park(self, module):
        if module is not None and self.offload:
            module.to('cpu')

    def _clear_cuda(self):
        if self.device is not None and self.device.type == 'cuda':
            torch.cuda.empty_cache()

    def _to_device(self, tensor, dtype=None):
        target_dtype = self.dtype if dtype is None else dtype
        if self.device is not None and self.device.type == 'cuda' and tensor.device.type == 'cpu':
            tensor = tensor.pin_memory()
            return tensor.to(self.device, dtype=target_dtype, non_blocking=True)
        return tensor.to(self.device, dtype=target_dtype)

    def _tile_vae(self):
        # diffusers defaults to 256 px tiles for this VAE. Each tile is normalised on its own, so
        # colours drift between tiles; 512 px keeps the drift smaller when tiling is unavoidable.
        self.vae.enable_tiling()
        self.vae.tile_sample_min_size = VAE_TILE
        self.vae.tile_latent_min_size = VAE_TILE // 8

    def _run_vae(self, call):
        """Run the VAE on the whole image; in auto mode fall back to tiles when memory runs out.

        cudnn.benchmark stays off here: while it tries convolution algorithms, the first
        768x1024 pass peaks at about 9 GiB instead of 2.6 GiB (RX 9060 XT)."""
        with torch.backends.cudnn.flags(enabled=True, benchmark=False):
            try:
                return call()
            except torch.OutOfMemoryError:
                if self.settings.vae_tiling != 'auto' or self.vae.use_tiling:
                    raise
            logger.warning('Not enough GPU memory for a full-image VAE pass; switching to %d px tiles.', VAE_TILE)
            self._tile_vae()
            self._clear_cuda()
            return call()

    def _encode_vae(self, tensor):
        tensor = self._to_device(tensor, dtype=torch.float32)
        latent = self._run_vae(lambda: self.vae.encode(tensor).latent_dist.sample())
        return (latent * self.vae.config.scaling_factor).to(dtype=self.dtype)

    def render(self, prepared, garment, mask=None, slot='top'):
        try:
            return self._render(prepared, garment, mask, slot=slot)
        except torch.OutOfMemoryError as exc:
            raise ModelUnavailable('Không đủ bộ nhớ GPU cho CatVTON. Hãy đóng ứng dụng tốn VRAM hoặc giảm độ phân giải.') from exc
        finally:
            self._park(self.unet)
            self._park(self.vae)
            if self.offload:
                gc.collect()
                self._clear_cuda()

    def _render(self, prepared, garment, garment_mask=None, slot='top'):
        from diffusers.utils.torch_utils import randn_tensor
        from .masking import build_slot_mask_pair, estimate_dress_length
        self._load()
        width, height = self.settings.width, self.settings.height
        cloth, cloth_mask = garment_inputs(garment, garment_mask, (width, height))
        person_img = prepared.person.resize((width, height), Image.Resampling.LANCZOS)
        dress_length = estimate_dress_length(cloth_mask) if slot == 'dress' else 'long'
        raw_mask, raw_protect = build_slot_mask_pair(prepared.labels, slot, dress_length=dress_length)
        inpaint_mask = raw_mask.resize((width, height), Image.Resampling.NEAREST)
        protect_mask = raw_protect.resize((width, height), Image.Resampling.NEAREST)

        image_t = _prepare_image_tensor(person_img)
        cond_t = _prepare_image_tensor(cloth)
        mask_t = _prepare_mask_tensor(inpaint_mask)
        masked_image_t = image_t * (mask_t < 0.5)

        cloth_key = hashlib.sha256(cloth.tobytes()).hexdigest()
        cached_cond = self._garment_latent_cache.get(cloth_key)

        generator = torch.Generator(device=self.device).manual_seed(self.settings.seed)
        concat_dim = -2

        with torch.inference_mode():
            # Stage 1: VAE encode on GPU, then offload VAE to free VRAM for UNet
            self.vae.to(self.device)
            masked_latent = self._encode_vae(masked_image_t)
            if cached_cond is not None:
                self._garment_latent_cache.move_to_end(cloth_key)
                condition_latent = self._to_device(cached_cond)
            else:
                condition_latent = self._encode_vae(cond_t)
                self._garment_latent_cache[cloth_key] = condition_latent.detach().cpu()
                while len(self._garment_latent_cache) > 24:
                    self._garment_latent_cache.popitem(last=False)
            self._park(self.vae)
            self._clear_cuda()

            mask_latent = F.interpolate(self._to_device(mask_t), size=masked_latent.shape[-2:], mode='nearest')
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
                if getattr(self, '_is_ddim', False):
                    latents = self.scheduler.step(noise_pred, t, latents, eta=self.settings.eta, generator=generator).prev_sample
                else:
                    latents = self.scheduler.step(noise_pred, t, latents).prev_sample
            self._park(self.unet)
            self._clear_cuda()

            # Stage 3: VAE decode on GPU in fp32 to prevent color shift
            self.vae.to(self.device)
            person_latents = latents.split(latents.shape[concat_dim] // 2, dim=concat_dim)[0]
            person_latents = person_latents.to(dtype=torch.float32) / self.vae.config.scaling_factor
            decoded = self._run_vae(lambda: self.vae.decode(person_latents).sample)
            self._park(self.vae)

        pixels = ((decoded[0].float().cpu() / 2.0 + 0.5).clamp(0, 1).permute(1, 2, 0).numpy() * 255.0).round().astype(np.uint8)
        generated = Image.fromarray(pixels, mode='RGB')

        # Single-pass feathered composite with hard-protected face, hair, hands and shoes.
        return _compose_result(generated, person_img, inpaint_mask, protect_mask)

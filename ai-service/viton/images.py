import base64
import binascii
import io
import re
import warnings

import numpy as np
from PIL import Image, ImageOps

from .errors import InputError


def decode_image(value, mode='RGB'):
    if not isinstance(value, str) or len(value) > 14_000_000:
        raise InputError('Ảnh phải là Data URI PNG, JPEG hoặc WebP tối đa 10 MB.')
    match = re.fullmatch(r'data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)', value)
    if not match:
        raise InputError('Ảnh phải là Data URI PNG, JPEG hoặc WebP hợp lệ.')
    try:
        raw = base64.b64decode(match[2], validate=True)
        with warnings.catch_warnings():
            warnings.simplefilter('error', Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as image:
                if image.format not in ('PNG', 'JPEG', 'WEBP') or image.width * image.height > 25_000_000:
                    raise ValueError('image bounds')
                return ImageOps.exif_transpose(image).convert(mode)
    except (ValueError, OSError, binascii.Error, Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise InputError('Ảnh bị hỏng hoặc vượt giới hạn 25 triệu điểm ảnh.') from exc


def encode_image(image):
    stream = io.BytesIO()
    image.save(stream, format='PNG')
    return 'data:image/png;base64,' + base64.b64encode(stream.getvalue()).decode('ascii')


def normalize_person(image, size=(768, 1024)):
    if image.width < 200 or image.height < 200 or image.width > image.height * 1.85:
        raise InputError('Chọn ảnh dọc, rõ một người, tối thiểu 200×200 px và thấy rõ vai, tay, hông.')
    return ImageOps.pad(image.convert('RGB'), size, method=Image.Resampling.LANCZOS, color='white')


def garment_inputs(garment, supplied_mask=None, size=(768, 1024)):
    """Preserve transparency; plain white catalogue backdrops can be masked locally."""
    import cv2
    garment = garment.convert('RGBA')
    rgba = np.asarray(garment)
    if supplied_mask is not None:
        if supplied_mask.size != garment.size:
            raise InputError('Mask áo phải có cùng kích thước với ảnh áo.')
        mask = np.asarray(supplied_mask.convert('L')) >= 128
    elif rgba[:, :, 3].min() < 255:
        mask = rgba[:, :, 3] >= 128
    else:
        mask = np.max(255 - rgba[:, :, :3].astype(np.int16), axis=2) > 25
        mask = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)).astype(bool)
        padded = np.pad(mask.astype(np.uint8), 1)
        flooded = padded.copy()
        cv2.floodFill(flooded, None, (0, 0), 1)
        mask = (padded | (1 - flooded))[1:-1, 1:-1].astype(bool)
    if mask.mean() < .01 or mask.mean() > .98:
        raise InputError('Không tách được áo. Dùng PNG nền trong suốt hoặc cung cấp mask áo chính xác.')
    rgb = np.where(mask[:, :, None], rgba[:, :, :3], 255).astype(np.uint8)
    cloth = ImageOps.pad(Image.fromarray(rgb), size, method=Image.Resampling.LANCZOS, color='white')
    cloth_mask = ImageOps.pad(Image.fromarray((mask * 255).astype(np.uint8)), size, method=Image.Resampling.NEAREST, color=0)
    return cloth, cloth_mask

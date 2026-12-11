import sharp from 'sharp';
import { fail } from '../../platform/store.mjs';

export const modelTimeout = () => Math.max(30000, Math.min(900000, Number(process.env.AI_TRYON_TIMEOUT_MS) || 600000));

export async function serviceRequest(path, body, timeout = modelTimeout()) {
  const base = process.env.AI_SERVICE_URL?.replace(/\/$/, '');
  if (!base) throw fail(503, 'AI_UNAVAILABLE', 'Chưa cấu hình dịch vụ thử đồ VITON-HD.');
  try {
    const response = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeout),
    });
    const result = await response.json();
    if (!response.ok || result.success === false) {
      const detail = result.detail || result.error;
      const message = typeof detail === 'string' ? detail : 'Dữ liệu không phù hợp với VITON-HD.';
      if ([400, 422].includes(response.status) || result.success === false) throw fail(422, 'AI_VALIDATION_ERROR', message);
      throw fail(503, 'VTON_UNAVAILABLE', typeof detail === 'string' ? detail : 'Dịch vụ VITON-HD chưa sẵn sàng.');
    }
    return result;
  } catch (error) {
    if (error.status) throw error;
    throw fail(503, 'AI_UNAVAILABLE', 'Không nhận được phản hồi từ VITON-HD. Kiểm tra AI service và thử lại.');
  }
}

const SUPPORTED_ENGINES = new Set(['viton-hd', 'hr-viton', 'catvton']);

export async function modelStatus() {
  try {
    const status = await serviceRequest('/health', undefined, 5000);
    if (!SUPPORTED_ENGINES.has(status.engine) || typeof status.modelVersion !== 'string') {
      throw fail(503, 'VTON_UNAVAILABLE', 'AI_SERVICE_URL chưa trỏ tới dịch vụ thử đồ AI hợp lệ.');
    }
    return { ...status, configured: true, ready: status.ready === true,
      message: status.ready ? 'Dịch vụ thử đồ sẵn sàng.' : 'Dịch vụ thử đồ đang thiếu trọng số hoặc bộ xử lý ảnh.' };
  } catch (error) {
    const fallbackEngine = (process.env.VTON_ENGINE || 'viton-hd').toLowerCase();
    const isCatvton = fallbackEngine === 'catvton';
    return { configured: Boolean(process.env.AI_SERVICE_URL), ready: false, preprocessingReady: false,
      engine: isCatvton ? 'catvton' : (fallbackEngine === 'hr-viton' ? 'hr-viton' : 'viton-hd'), message: error.message,
      capabilities: { supportedSlots: isCatvton ? ['top', 'outer', 'bottom', 'dress'] : ['top'], maxGarments: isCatvton ? 3 : 1, faceSwap: false } };
  }
}

export async function requireModel() {
  const status = await modelStatus();
  if (!status.ready) throw fail(503, 'VTON_UNAVAILABLE', status.message);
  return status;
}

export async function inferTryOn(personImage, garments, version) {
  const list = Array.isArray(garments) ? garments : [garments];
  const result = await serviceRequest('/api/ai/try-on', { person_image: personImage, garments: list });
  if (!SUPPORTED_ENGINES.has(result.engine) || result.modelVersion !== version || !result.success) {
    throw fail(503, 'VTON_VERSION_MISMATCH', 'Phiên bản model đã thay đổi hoặc kết quả không hợp lệ. Hãy chuẩn bị ảnh và thử lại.');
  }
  if (!['full_body', 'half_body'].includes(result.framing)) {
    throw fail(503, 'INVALID_MODEL_IMAGE', 'Model trả về khung hình chưa được hỗ trợ.');
  }
  let buffer;
  try { buffer = await imageBytes(result.image); }
  catch { throw fail(503, 'INVALID_MODEL_IMAGE', 'VITON-HD trả ảnh không hợp lệ.'); }
  if (buffer.metadata.format !== 'png' || buffer.metadata.width !== 768 || buffer.metadata.height !== 1024) {
    throw fail(503, 'INVALID_MODEL_IMAGE', 'VITON-HD trả ảnh sai kích thước 768×1024.');
  }
  return { buffer: buffer.bytes, engine: result.engine, modelVersion: version,
    framing: result.framing, warnings: Array.isArray(result.warnings) ? result.warnings.filter(v => typeof v === 'string') : [] };
}

export async function imageBytes(image) {
  if (typeof image !== 'string' || image.length > 14_000_000 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) {
    throw fail(400, 'INVALID_IMAGE', 'Chọn ảnh PNG, JPEG hoặc WebP hợp lệ, tối đa 10 MB.');
  }
  try {
    const bytes = Buffer.from(image.split(',')[1], 'base64');
    const metadata = await sharp(bytes, { limitInputPixels: 25_000_000 }).metadata();
    if (!['png', 'jpeg', 'webp'].includes(metadata.format) || !metadata.width || !metadata.height) throw Error();
    return { bytes, metadata };
  } catch {
    throw fail(400, 'INVALID_IMAGE', 'Ảnh bị hỏng hoặc vượt giới hạn 25 triệu điểm ảnh.');
  }
}

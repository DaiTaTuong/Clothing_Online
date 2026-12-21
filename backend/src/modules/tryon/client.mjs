import sharp from 'sharp';
import { setTimeout as delay } from 'node:timers/promises';
import { fail } from '../../platform/store.mjs';
import { configuredEngine, ENGINES, isKnownEngine, lifecycle } from './engines.mjs';

export const modelTimeout = () => Math.max(30000, Math.min(900000, Number(process.env.AI_TRYON_TIMEOUT_MS) || 600000));

// Headers for the AI service. AI_SERVICE_TOKEN is required once the service is reachable
// from the Internet (e.g. through a tunnel for a Vercel deployment). The ngrok header only
// skips ngrok's browser warning page and is ignored everywhere else.
function serviceHeaders(hasBody, requestId = null) {
  const token = process.env.AI_SERVICE_TOKEN?.trim();
  return {
    ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { 'X-AI-Token': token } : {}),
    ...(requestId ? { 'X-Request-Id': String(requestId) } : {}),
    'ngrok-skip-browser-warning': '1',
  };
}

export async function serviceRequest(path, body, timeout = modelTimeout(), requestId = null) {
  const base = process.env.AI_SERVICE_URL?.replace(/\/$/, '');
  if (!base) throw fail(503, 'AI_UNAVAILABLE', 'Chưa cấu hình dịch vụ thử đồ AI (AI_SERVICE_URL).');
  try {
    const response = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: serviceHeaders(body !== undefined, requestId),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(timeout),
    });
    if (response.status === 401) throw fail(503, 'AI_UNAUTHORIZED', 'Gateway và AI service chưa dùng cùng AI_SERVICE_TOKEN.');
    const result = await response.json();
    if (!response.ok || result.success === false) {
      const detail = result.detail || result.error;
      const message = typeof detail === 'string' ? detail : 'Ảnh hoặc món đồ chưa phù hợp với model thử đồ.';
      if ([400, 422].includes(response.status) || result.success === false) throw fail(422, 'AI_VALIDATION_ERROR', message);
      throw fail(503, 'VTON_UNAVAILABLE', typeof detail === 'string' ? detail : 'Dịch vụ thử đồ AI chưa sẵn sàng.');
    }
    return result;
  } catch (error) {
    if (error.status) throw error;
    throw fail(503, 'AI_UNAVAILABLE', 'Không nhận được phản hồi từ dịch vụ thử đồ AI. Kiểm tra AI service và thử lại.');
  }
}

export async function modelStatus(requestId = null) {
  try {
    const status = await serviceRequest('/health', undefined, 5000, requestId);
    if (!isKnownEngine(status.engine) || typeof status.modelVersion !== 'string') {
      throw fail(503, 'VTON_UNAVAILABLE', 'AI_SERVICE_URL chưa trỏ tới dịch vụ thử đồ AI hợp lệ.');
    }
    return { ...status, configured: true, ready: status.ready === true, lifecycle: lifecycle(status.engine),
      message: status.ready ? 'Dịch vụ thử đồ sẵn sàng.' : 'Dịch vụ thử đồ đang thiếu trọng số hoặc bộ xử lý ảnh.' };
  } catch (error) {
    const engine = configuredEngine();
    const { supportedSlots, maxGarments } = ENGINES[engine];
    return { configured: Boolean(process.env.AI_SERVICE_URL), ready: false, preprocessingReady: false,
      engine, lifecycle: lifecycle(engine), message: error.message,
      capabilities: { supportedSlots, maxGarments, faceSwap: false } };
  }
}

export async function requireModel() {
  const status = await modelStatus();
  if (!status.ready) throw fail(503, 'VTON_UNAVAILABLE', status.message);
  return status;
}

// Services that advertise asyncJobs take the work as a job and are polled for it, so no single
// HTTP request lasts as long as the GPU work (tunnels such as Cloudflare cut requests at
// about 100 s, while three garments take over 140 s on a 16 GB GPU).
const MAX_LOST_POLLS = 5;

async function submitJob(path, body, requestId = null) {
  const { jobId } = await serviceRequest(path + '/jobs', body, 30000, requestId);
  if (typeof jobId !== 'string') throw fail(503, 'VTON_UNAVAILABLE', 'AI service không nhận job thử đồ.');
  return jobId;
}

const jobState = (id, requestId = null) => serviceRequest('/api/ai/jobs/' + encodeURIComponent(id), undefined, 30000, requestId);

async function requestByPolling(path, body, timeout = modelTimeout(), requestId = null) {
  const until = Date.now() + timeout;
  const id = await submitJob(path, body, requestId);
  const interval = Math.max(250, Number(process.env.AI_POLL_INTERVAL_MS) || 2000);
  let lost = 0;
  while (Date.now() < until) {
    await delay(Math.min(interval, Math.max(0, until - Date.now())));
    try {
      const state = await jobState(id, requestId);
      if (state.status === 'completed') return state;
      lost = 0;
    } catch (error) {
      // AI_UNAVAILABLE = no usable answer (tunnel hiccup). The work goes on, so ask again;
      // an answer from the AI service itself (failed render, unknown job) is final.
      if (error.code !== 'AI_UNAVAILABLE' || ++lost > MAX_LOST_POLLS) throw error;
    }
  }
  throw fail(503, 'VTON_TIMEOUT', 'Dịch vụ thử đồ AI xử lý quá lâu. Hãy thử lại sau.');
}

export async function preparePhoto(body, requestId = null) {
  const { asyncJobs } = await modelStatus(requestId);
  return asyncJobs === true
    ? requestByPolling('/api/ai/validate-and-matting', body, modelTimeout(), requestId)
    : serviceRequest('/api/ai/validate-and-matting', body, modelTimeout(), requestId);
}

const tryOnBody = (personImage, garments) =>
  ({ person_image: personImage, garments: Array.isArray(garments) ? garments : [garments] });

export async function inferTryOn(personImage, garments, version, { poll = false, requestId = null } = {}) {
  const result = poll
    ? await requestByPolling('/api/ai/try-on', tryOnBody(personImage, garments), modelTimeout(), requestId)
    : await serviceRequest('/api/ai/try-on', tryOnBody(personImage, garments), modelTimeout(), requestId);
  return checkedResult(result, version);
}

// For serverless gateways, where nothing may wait for the render: submit now, collect later.
export const submitTryOn = (personImage, garments, requestId = null) =>
  submitJob('/api/ai/try-on', tryOnBody(personImage, garments), requestId);

export async function collectTryOn(id, version) {
  const state = await jobState(id);
  return state.status === 'completed' ? checkedResult(state, version) : null;
}

async function checkedResult(result, version) {
  if (!isKnownEngine(result.engine) || result.modelVersion !== version || !result.success) {
    throw fail(503, 'VTON_VERSION_MISMATCH', 'Phiên bản model đã thay đổi hoặc kết quả không hợp lệ. Hãy chuẩn bị ảnh và thử lại.');
  }
  if (!['full_body', 'half_body'].includes(result.framing)) {
    throw fail(503, 'INVALID_MODEL_IMAGE', 'Model trả về khung hình chưa được hỗ trợ.');
  }
  let buffer;
  try { buffer = await imageBytes(result.image); }
  catch { throw fail(503, 'INVALID_MODEL_IMAGE', 'Model thử đồ trả ảnh không hợp lệ.'); }
  if (buffer.metadata.format !== 'png' || buffer.metadata.width !== 768 || buffer.metadata.height !== 1024) {
    throw fail(503, 'INVALID_MODEL_IMAGE', 'Model thử đồ trả ảnh sai kích thước 768×1024.');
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

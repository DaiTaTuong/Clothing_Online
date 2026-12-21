import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import sharp from 'sharp';
import { byId } from '../../../data/catalog.mjs';
import { digest, fail } from '../platform/store.mjs';
import { imageBytes, inferTryOn, modelStatus, preparePhoto, submitTryOn } from '../modules/tryon/client.mjs';
import { configuredEngine, ENGINES } from '../modules/tryon/engines.mjs';

async function garmentBytes(root, source, fallbackLocal = null) {
  if (typeof source !== 'string') throw fail(400, 'INVALID_TRYON', 'Thiếu ảnh áo.');
  if (source.startsWith('data:image/')) return (await imageBytes(source)).bytes;
  if (source.startsWith('http://') || source.startsWith('https://')) {
    try {
      const res = await fetch(source, { signal: AbortSignal.timeout(15000) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
    } catch { /* fallback to local backup below */ }
    if (!fallbackLocal) throw fail(400, 'INVALID_TRYON', 'Không tải được ảnh áo từ Supabase Storage.');
    source = fallbackLocal;
  }
  const publicRoot = resolve(root, 'frontend', 'public');
  const path = resolve(publicRoot, '.' + source);
  if (!source.startsWith('/images/garments/') || !path.startsWith(publicRoot + sep)) {
    throw fail(400, 'INVALID_TRYON', 'Đường dẫn ảnh áo không hợp lệ.');
  }
  try { return await readFile(path); }
  catch { throw fail(400, 'INVALID_TRYON', 'Không đọc được ảnh áo.'); }
}

export async function handleAiVisionRoutes(ctx) {
  const { req, res, m, p, s, root, store, jobs, body, json, rate, requestId } = ctx;
  if (p === '/api/ai/status' && m === 'GET') {
    json(res, await modelStatus(requestId));
    return true;
  }
  if (p === '/api/ai/validate-and-matting' && m === 'POST') {
    rate('ai:' + s.owner, 25, 60000);
    const data = await body(req, 15_000_000);
    const image = await imageBytes(data.image);
    if (image.metadata.width < 200 || image.metadata.height < 200 || image.metadata.width > image.metadata.height * 1.85) {
      throw fail(400, 'INVALID_IMAGE', 'Ảnh cần tối thiểu 200×200 px, thấy rõ mặt, vai, tay và hông.');
    }
    const result = await preparePhoto({
      image: data.image, keep_background: data.keepBackground !== false,
      preferred_framing: data.preferredFraming || null,
    }, requestId);
    if (result.success !== true || result.validationVerified !== true || !['openpose-body25+lip20', 'dwpose-body25+lip20', 'segformer-b2-clothes'].includes(result.engine) || !['full_body', 'half_body'].includes(result.framing)) {
      throw fail(503, 'VTON_UNAVAILABLE', 'AI service chưa xác thực và chuẩn bị được ảnh.');
    }
    const prepared = await imageBytes(result.image);
    if (prepared.metadata.width !== 768 || prepared.metadata.height !== 1024) {
      throw fail(503, 'VTON_UNAVAILABLE', 'AI service trả ảnh chuẩn bị sai kích thước.');
    }
    json(res, result);
    return true;
  }
  if (p === '/api/ai/try-on' && m === 'POST') {
    rate('ai:' + s.owner, 25, 60000);
    const data = await body(req, 15_000_000);
    const person = await imageBytes(data.personImage);
    if (data.framing && !['full_body', 'half_body'].includes(data.framing)) {
      throw fail(422, 'UNSUPPORTED_FRAMING', 'Ảnh cần thấy rõ vai, tay và hông. Ảnh cận mặt chưa hỗ trợ.');
    }
    const status = await modelStatus(requestId);
    const engine = status.ready ? status.engine : configuredEngine();
    const { label, maxGarments: maxItems } = ENGINES[engine];
    const isCatvton = engine === 'catvton';
    if (!Array.isArray(data.items) || data.items.length < 1 || data.items.length > maxItems) {
      throw fail(422, 'UNSUPPORTED_OUTFIT', isCatvton ? `Chọn từ 1 đến ${maxItems} món đồ cho mỗi lượt thử.` : `Chọn đúng một áo thân trên cho mỗi lượt thử ${label}.`);
    }
    const payloads = [];
    const products = [];
    const garmentDigests = [];
    for (const raw of data.items) {
      if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !byId.has(raw.id)) {
        throw fail(400, 'INVALID_TRYON', 'Mã sản phẩm không hợp lệ.');
      }
      const product = byId.get(raw.id);
      // Slot lấy từ catalog, không tin client (tránh khai đầm thành áo).
      const slot = product.category === 'dresses' ? 'dress' : product.category === 'bottoms' ? 'bottom' : product.cut === 'blazer' ? 'outer' : 'top';
      // Chỉ nhận đúng ảnh của sản phẩm (local hoặc URL đã lưu trong DB) hoặc ảnh tự tải lên (data URL).
      const dbImages = await store.getProductImages(product.id);
      const clientImage = raw.garmentImage ?? raw.garment_image ?? null;
      if (clientImage !== null && typeof clientImage !== 'string') {
        throw fail(400, 'INVALID_TRYON', 'Đường dẫn ảnh áo không hợp lệ.');
      }
      const isAllowedUrl = clientImage === product.garmentImage || (dbImages?.garmentImage && clientImage === dbImages.garmentImage);
      if (typeof clientImage === 'string' && !clientImage.startsWith('data:image/') && !isAllowedUrl) {
        throw fail(400, 'INVALID_TRYON', `Ảnh áo không khớp sản phẩm ${product.name}.`);
      }
      if (!isCatvton) {
        if (product.category !== 'tops' || product.cut === 'blazer' || (raw.slot && raw.slot !== 'top') || (raw.category && raw.category !== 'tops') || (raw.layer_level && raw.layer_level !== 1)) {
          throw fail(422, 'UNSUPPORTED_OUTFIT', `${label} hiện hỗ trợ một áo thân trên; chưa hỗ trợ áo khoác, quần và đầm.`);
        }
      } else if (!['top', 'outer', 'bottom', 'dress'].includes(slot)) {
        throw fail(422, 'UNSUPPORTED_OUTFIT', `Không hỗ trợ loại trang phục: ${slot}.`);
      }
      const garmentSource = typeof clientImage === 'string' && clientImage.startsWith('data:image/')
        ? clientImage
        : (dbImages?.garmentImage || product.garmentImage);
      const bytes = await garmentBytes(root, garmentSource, product.garmentImage);
      let garment;
      try { garment = await sharp(bytes, { limitInputPixels: 25_000_000 }).rotate().png().toBuffer(); }
      catch { throw fail(400, 'INVALID_TRYON', 'Ảnh áo bị hỏng hoặc quá lớn.'); }
      products.push(product);
      garmentDigests.push([product.id, slot, digest(garment)]);
      payloads.push({
        id: product.id, name: product.name, category: product.category, slot, cut: product.cut || '',
        layer_level: slot === 'outer' ? 2 : 1,
        garment_image: 'data:image/png;base64,' + garment.toString('base64'),
      });
    }
    if (!status.ready) throw fail(503, 'VTON_UNAVAILABLE', status.message);
    const source = await sharp(person.bytes, { limitInputPixels: 25_000_000 }).rotate().png().toBuffer();
    const key = digest(JSON.stringify([status.engine + '-v1', status.modelVersion, status.preprocessingVersion,
      process.env.AI_SERVICE_URL, digest(source), garmentDigests, data.framing || 'auto']));
    const personImage = 'data:image/png;base64,' + source.toString('base64');
    const queued = await jobs.queueAiTryOn(s.owner, key, products[0], source, status.modelVersion,
      () => inferTryOn(personImage, payloads, status.modelVersion, { poll: status.asyncJobs === true, requestId }),
      { submit: status.asyncJobs === true ? () => submitTryOn(personImage, payloads, requestId) : null, forceRefresh: data.forceRefresh === true, framing: data.framing, engine: status.engine, productIds: products.map(item => item.id) });
    json(res, { success: true, ...queued }, queued.status === 'completed' ? 200 : 202);
    return true;
  }
  return false;
}

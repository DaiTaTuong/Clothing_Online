import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import sharp from 'sharp';
import { byId } from '../../../data/catalog.mjs';
import { digest, fail } from '../platform/store.mjs';
import { geminiVirtualTryOn } from '../modules/tryon/providers.mjs';

const SLOT_ORDER = { bottom: 1, top: 2, dress: 3, outer: 4 };

const FRAMING_META = {
  full_body: {
    label: 'Toàn thân',
    supportedSlots: ['top', 'outer', 'bottom', 'dress'],
  },
  half_body: {
    label: 'Nửa người',
    supportedSlots: ['top', 'outer'],
  },
  portrait_upper: {
    label: 'Cận mặt & vai',
    supportedSlots: ['top', 'outer'],
  },
};

function normalizeItems(items) {
  const slots = { top: null, bottom: null, outer: null, dress: null };
  const conflictWarnings = [];

  for (const raw of items) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.id !== 'string' || !raw.id.trim()) {
      throw fail(400, 'INVALID_TRYON', 'Mỗi trang phục cần có mã id hợp lệ.');
    }
    const fromCatalog = byId.get(raw.id) || null;
    // Sản phẩm có trong catalog: slot/loại/kiểu cắt lấy từ catalog, không tin client
    // (tránh khai đầm thành áo để vượt giới hạn khung nửa người).
    const cut = fromCatalog ? (fromCatalog.cut || '') : (raw.cut || '');
    const category = fromCatalog ? fromCatalog.category : (raw.category || 'tops');
    const isOuter = fromCatalog ? cut === 'blazer' : (cut === 'blazer' || raw.layer_level === 2 || raw.slot === 'outer');
    const derivedSlot = isOuter ? 'outer' : (category === 'bottoms' ? 'bottom' : (category === 'dresses' ? 'dress' : 'top'));
    const slot = fromCatalog ? derivedSlot : (raw.slot || derivedSlot);
    if (!Object.hasOwn(SLOT_ORDER, slot)) throw fail(400, 'INVALID_TRYON', 'Vị trí trang phục không hợp lệ.');
    // Ảnh trang phục: với sản phẩm catalog chỉ nhận đúng ảnh của catalog hoặc ảnh người dùng tự tải lên (data URL);
    // không cho mượn đường dẫn ảnh của sản phẩm khác (vd. ảnh đầm dưới id áo).
    const clientImage = raw.garmentImage || raw.garment_image || null;
    if (clientImage !== null && typeof clientImage !== 'string') {
      throw fail(400, 'INVALID_TRYON', 'Ảnh trang phục phải là đường dẫn hoặc data URL.');
    }
    if (fromCatalog && clientImage && !clientImage.startsWith('data:image/') && clientImage !== fromCatalog.garmentImage) {
      throw fail(400, 'INVALID_TRYON', `Ảnh trang phục không khớp sản phẩm ${fromCatalog.name}.`);
    }
    const entry = {
      id: raw.id || fromCatalog?.id || '',
      name: fromCatalog?.name || raw.name || '',
      category,
      cut,
      slot,
      layer_level: isOuter ? 2 : 1,
      garmentImage: clientImage || fromCatalog?.garmentImage || null,
    };

    if (slot === 'dress') {
      if (slots.top || slots.bottom) conflictWarnings.push(`Đầm ${entry.name || entry.id} đã thay thế áo và quần hiện tại.`);
      if (slots.dress && slots.dress.id !== entry.id) conflictWarnings.push(`Đã thay thế ${slots.dress.name} bằng ${entry.name}.`);
      slots.top = null;
      slots.bottom = null;
      slots.dress = entry;
    } else if (slot === 'top' || slot === 'bottom') {
      if (slots.dress) {
        conflictWarnings.push(`Đã bỏ ${slots.dress.name} để phối cùng ${entry.name}.`);
        slots.dress = null;
      }
      if (slots[slot] && slots[slot].id !== entry.id) conflictWarnings.push(`Đã thay thế ${slots[slot].name} bằng ${entry.name}.`);
      slots[slot] = entry;
    } else {
      if (slots.outer && slots.outer.id !== entry.id) conflictWarnings.push(`Đã thay thế ${slots.outer.name} bằng ${entry.name}.`);
      slots.outer = entry;
    }
  }

  const sortedItems = Object.values(slots)
    .filter(Boolean)
    .sort((a, b) => (a.layer_level - b.layer_level) || ((SLOT_ORDER[a.slot] || 9) - (SLOT_ORDER[b.slot] || 9)));

  return { sortedItems, conflictWarnings };
}

async function garmentBytes(root, source) {
  if (typeof source !== 'string') throw Error('Thiếu ảnh trang phục');
  if (source.startsWith('data:image/')) return Buffer.from(source.split(',')[1] || '', 'base64');
  const publicRoot = resolve(root, 'frontend', 'public');
  const path = resolve(publicRoot, '.' + source);
  if (!source.startsWith('/images/garments/') || !path.startsWith(publicRoot + sep)) throw Error('Đường dẫn trang phục không hợp lệ');
  return readFile(path);
}

async function checkImage(image) {
  try {
    const bytes = Buffer.from(image.replace(/^data:image\/[\w.+-]+;base64,/, ''), 'base64');
    const meta = await sharp(bytes, { limitInputPixels: 25_000_000 }).metadata();
    if (!['png', 'jpeg', 'webp'].includes(meta.format) || !meta.width || !meta.height) throw Error();
    return bytes;
  } catch {
    throw fail(400, 'INVALID_IMAGE', 'Ảnh không hợp lệ hoặc bị hỏng. Vui lòng chọn ảnh PNG, JPEG hoặc WebP.');
  }
}

function serviceError(result) {
  const message = result?.error || result?.detail;
  return typeof message === 'string' ? message : 'Ảnh không hợp lệ. Vui lòng chụp rõ một người và khuôn mặt.';
}

/**
 * Service 05: AI Vision Microservice Gateway & 2-Stage Pipeline (Nguyễn Phúc Thành — Tuần 14, mục 2.5)
 * Hỗ trợ linh hoạt: Toàn thân (full_body), Nửa người (half_body) và Cận mặt & vai (portrait_upper).
 */
export async function handleAiVisionRoutes(ctx) {
  const { req, res, m, p, s, root, jobs, body, json, rate } = ctx;

  if (p === '/api/ai/validate-and-matting' && m === 'POST') {
    rate('ai:' + s.owner, 25, 60000);
    const data = await body(req, 15_000_000);
    const rawImage = data.image;
    const preferredFraming = Object.hasOwn(FRAMING_META, data.preferredFraming) ? data.preferredFraming : null;
    const keepBackground = data.keepBackground === true;
    if (!rawImage || typeof rawImage !== 'string') throw fail(400, 'INVALID_IMAGE', 'Thiếu dữ liệu ảnh người dùng.');
    const imgBuffer = await checkImage(rawImage);

    if (process.env.AI_SERVICE_URL) {
      try {
        const aiRes = await fetch(`${process.env.AI_SERVICE_URL.replace(/\/$/, '')}/api/ai/validate-and-matting`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: rawImage, preferred_framing: preferredFraming, keep_background: keepBackground }),
          signal: AbortSignal.timeout(25000),
        });
        const result = await aiRes.json();
        if (aiRes.ok && result.success) {
          json(res, result);
          return true;
        }
        if (aiRes.status === 400 || aiRes.status === 422 || result.success === false) {
          throw fail(400, 'AI_VALIDATION_ERROR', serviceError(result));
        }
        throw fail(503, 'AI_UNAVAILABLE', 'Dịch vụ kiểm tra ảnh chưa sẵn sàng. Vui lòng thử lại.');
      } catch (e) {
        if (e.status) throw e;
        throw fail(503, 'AI_UNAVAILABLE', 'Không kết nối được dịch vụ kiểm tra ảnh trong 25 giây. Vui lòng kiểm tra AI Service.');
      }
    }

    try {
      const meta = await sharp(imgBuffer).metadata();

      if (!meta.height || !meta.width || meta.width < 200 || meta.height < 200) {
        throw fail(400, 'INVALID_IMAGE', 'Ảnh có độ phân giải quá thấp. Vui lòng chụp hoặc tải ảnh rõ khuôn mặt (tối thiểu 200×200 px).');
      }
      if (meta.width > meta.height * 1.85) {
        throw fail(400, 'INVALID_IMAGE', 'Khung ảnh quá ngang. Vui lòng chụp khung dọc, vuông hoặc webcam tiêu chuẩn có rõ khuôn mặt.');
      }

      const ratio = meta.height / meta.width;
      const framing = preferredFraming || (ratio >= 1.32 ? 'full_body' : ratio >= 0.95 ? 'half_body' : 'portrait_upper');
      const framingInfo = FRAMING_META[framing];

      const resized = await sharp(imgBuffer)
        .rotate()
        .resize({
          width: 768,
          height: 1024,
          fit: 'contain',
          position: framing === 'full_body' ? 'centre' : 'south',
          background: '#FFFFFF',
        })
        .flatten({ background: '#FFFFFF' })
        .png()
        .toBuffer();

      json(res, {
        success: true,
        image: `data:image/png;base64,${resized.toString('base64')}`,
        framing,
        framingLabel: framingInfo.label,
        supportedSlots: framingInfo.supportedSlots,
        keepBackground,
        engine: keepBackground ? 'gateway-sharp-keep-bg' : 'gateway-sharp-fallback',
        validationVerified: false,
        warnings: ['Chế độ demo: chỉ chuẩn hóa kích thước và nền ảnh; chưa kiểm tra người/khuôn mặt hoặc tách nền AI.'],
        message: keepBackground
          ? `Đã chuẩn hóa ảnh demo (${framingInfo.label}) về 768×1024, giữ nguyên nền gốc.`
          : `Đã chuẩn hóa ảnh demo (${framingInfo.label}) về 768×1024.`,
      });
      return true;
    } catch (err) {
      if (err.status) throw err;
      throw fail(400, 'INVALID_IMAGE', 'Ảnh không hợp lệ hoặc bị hỏng. Vui lòng chụp lại ảnh có rõ khuôn mặt.');
    }
  }

  if (p === '/api/ai/try-on' && m === 'POST') {
    rate('ai:' + s.owner, 25, 60000);
    const data = await body(req, 15_000_000);
    const { personImage, items } = data;
    const framing = Object.hasOwn(FRAMING_META, data.framing) ? data.framing : 'full_body';
    if (!personImage || typeof personImage !== 'string' || !Array.isArray(items) || items.length === 0) {
      throw fail(400, 'INVALID_TRYON', 'Thiếu ảnh người mẫu hoặc danh sách trang phục.');
    }
    await checkImage(personImage);

    const { sortedItems, conflictWarnings } = normalizeItems(items);
    const supportedSlots = new Set(FRAMING_META[framing].supportedSlots);
    const frameWarnings = [...conflictWarnings];
    const fittingItems = [];
    for (const item of sortedItems) {
      if (!supportedSlots.has(item.slot)) {
        frameWarnings.push(`Ảnh đang ở chế độ ${FRAMING_META[framing].label} nên bỏ qua ${item.name || item.slot}. Hãy chụp toàn thân để thử quần/váy.`);
      } else {
        fittingItems.push(item);
      }
    }
    if (!fittingItems.length) {
      throw fail(400, 'INVALID_TRYON', 'Không có trang phục phù hợp khung hình. Vui lòng chọn áo/áo khoác hoặc dùng ảnh toàn thân.');
    }

    const methodMode = data.method === 'gemini' || data.method === 'lora' ? data.method : 'auto';
    const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
    const personHash = digest(personImage);
    const garmentHashes = await Promise.all(fittingItems.map(async item => {
      try { return digest(await garmentBytes(root, item.garmentImage)); }
      catch { throw fail(400, 'INVALID_TRYON', `Không đọc được ảnh trang phục ${item.name || item.id}.`); }
    }));
    const cacheKey = digest(JSON.stringify(['ai-v3', process.env.AI_SERVICE_URL || 'offline', methodMode,
      hasGeminiKey ? 'g1' : 'g0', framing, personHash, fittingItems, garmentHashes]));

    const hit = !data.forceRefresh ? await jobs.findAiCache(s.owner, cacheKey) : null;
    if (hit) {
      const cachedBytes = Buffer.isBuffer(hit.media.data) ? hit.media.data : Buffer.from(hit.media.data);
      json(res, {
        success: true,
        cached: true,
        framing: hit.framing || framing,
        warnings: [...new Set([...frameWarnings, ...hit.warnings])],
        jobId: hit.job.jobId,
        imageUrl: hit.job.imageUrl,
        image: `data:image/png;base64,${cachedBytes.toString('base64')}`,
        engine: hit.engine,
        message: 'Lấy kết quả phối đồ tức thì từ bộ nhớ đệm.',
      });
      return true;
    }

    // PHƯƠNG PHÁP 2: Sử dụng trực tiếp Google Gemini Multimodal API (Thay thế Train LoRA)
    if (hasGeminiKey && methodMode !== 'lora' && fittingItems.length > 0) {
      const base64Data = personImage.replace(/^data:image\/\w+;base64,/, '');
      const personBuffer = Buffer.from(base64Data, 'base64');
      const geminiResult = await geminiVirtualTryOn(personBuffer, fittingItems, framing, root);
      if (geminiResult) {
        const saved = await jobs.recordAiTryOn(s.owner, cacheKey, fittingItems, geminiResult.buffer, geminiResult.engine, { framing, warnings: frameWarnings });
        json(res, {
          success: true,
          cached: false,
          framing,
          warnings: frameWarnings,
          jobId: saved.job.jobId,
          imageUrl: saved.job.imageUrl,
          image: `data:image/png;base64,${geminiResult.buffer.toString('base64')}`,
          engine: geminiResult.engine,
          message: 'Phối đồ AI bằng Google Gemini hoàn tất.',
        });
        return true;
      }
    }

    // PHƯƠNG PHÁP 1: Gọi sang AI Microservice (FastAPI: Gemini / Diffusers LoRA / Pose-Guided)
    if (process.env.AI_SERVICE_URL) {
      try {
        const aiRes = await fetch(`${process.env.AI_SERVICE_URL.replace(/\/$/, '')}/api/ai/try-on`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ person_image: personImage, garments: fittingItems, framing, method: methodMode }),
          signal: AbortSignal.timeout(35000),
        });
        const result = await aiRes.json();
        if (aiRes.ok && result.success && result.image) {
          const outBuf = Buffer.from(result.image.replace(/^data:image\/\w+;base64,/, ''), 'base64');
          await checkImage(result.image);
          const effectiveFraming = Object.hasOwn(FRAMING_META, result.framing) ? result.framing : framing;
          const appliedItems = fittingItems.filter(item => FRAMING_META[effectiveFraming].supportedSlots.includes(item.slot));
          const warnings = [...new Set([...frameWarnings, ...(Array.isArray(result.warnings) ? result.warnings : [])])];
          const saved = await jobs.recordAiTryOn(s.owner, cacheKey, appliedItems, outBuf, result.engine || 'ai-service', { framing: effectiveFraming, warnings });
          json(res, {
            ...result,
            framing: effectiveFraming,
            warnings,
            cached: false,
            jobId: saved.job.jobId,
            imageUrl: saved.job.imageUrl,
          });
          return true;
        }
        if (aiRes.status === 400 || aiRes.status === 422 || result.success === false) {
          throw fail(400, 'AI_VALIDATION_ERROR', serviceError(result));
        }
      } catch (error) {
        if (error.code === 'AI_VALIDATION_ERROR') throw error;
        // Fallback sang bộ ghép lớp 2D khi AI Microservice offline
      }
    }

    try {
      const base64Data = personImage.replace(/^data:image\/\w+;base64,/, '');
      let currentBuffer = Buffer.from(base64Data, 'base64');
      const baseMeta = await sharp(currentBuffer).metadata();
      const mw = baseMeta.width || 768;
      const mh = baseMeta.height || 1024;
      const supportedSlots = new Set(FRAMING_META[framing].supportedSlots);
      const warnings = [...conflictWarnings, 'Đang dùng ghép ảnh 2D dự phòng; kết quả chưa phải ảnh sinh bởi mô hình LoRA.'];

      for (const item of sortedItems) {
        if (!supportedSlots.has(item.slot)) {
          warnings.push(`Ảnh đang ở chế độ ${FRAMING_META[framing].label} nên bỏ qua ${item.name || item.slot}. Hãy chụp toàn thân để thử quần/váy.`);
          continue;
        }
        if (!item.garmentImage) continue;
        try {
          const garmentBuffer = await garmentBytes(root, item.garmentImage);
          const trimmed = await sharp(garmentBuffer).trim().png().toBuffer();
          const gMeta = await sharp(trimmed).metadata();
          const aspect = (gMeta.height || 1) / Math.max(1, gMeta.width || 1);

          let targetW, targetH, pasteX, pasteY;
          if (framing === 'portrait_upper') {
            const widthRatio = (item.cut === 'blazer' || item.layer_level === 2) ? 0.62 : 0.54;
            targetW = Math.round(mw * widthRatio);
            targetH = Math.round(targetW * aspect);
            pasteX = Math.round(mw * 0.5 - targetW * 0.5);
            pasteY = Math.round(mh * 0.72);
          } else if (framing === 'half_body') {
            const widthRatio = (item.cut === 'blazer' || item.layer_level === 2) ? 0.58 : (item.category === 'dresses' ? 0.54 : 0.50);
            targetW = Math.round(mw * widthRatio);
            targetH = Math.round(targetW * aspect);
            pasteX = Math.round(mw * 0.5 - targetW * 0.5);
            pasteY = Math.round(mh * (item.category === 'dresses' ? 0.48 : 0.52));
          } else if (item.category === 'bottoms') {
            targetW = Math.round(mw * 0.40);
            targetH = Math.round(targetW * aspect);
            pasteX = Math.round(mw * 0.5 - targetW * 0.5);
            pasteY = Math.round(mh * 0.42);
          } else if (item.category === 'dresses') {
            targetW = Math.round(mw * 0.48);
            targetH = Math.round(targetW * aspect);
            const maxH = Math.round(mh * 0.62);
            if (targetH > maxH) {
              targetH = maxH;
              targetW = Math.round(targetH / Math.max(0.2, aspect));
            }
            pasteX = Math.round(mw * 0.5 - targetW * 0.5);
            pasteY = Math.round(mh * 0.20);
          } else if (item.cut === 'blazer' || item.layer_level === 2) {
            targetW = Math.round(mw * 0.54);
            targetH = Math.round(targetW * aspect);
            pasteX = Math.round(mw * 0.5 - targetW * 0.5);
            pasteY = Math.round(mh * 0.19);
          } else {
            targetW = Math.round(mw * 0.48);
            targetH = Math.round(targetW * aspect);
            pasteX = Math.round(mw * 0.5 - targetW * 0.5);
            pasteY = Math.round(mh * 0.20);
          }

          let resizedGarment = await sharp(trimmed)
            .resize(Math.max(10, targetW), Math.max(10, targetH), { fit: 'inside' })
            .png()
            .toBuffer();

          const rMeta = await sharp(resizedGarment).metadata();
          const safeLeft = Math.max(0, pasteX);
          const safeTop = Math.max(0, pasteY);
          const maxW = Math.max(1, mw - safeLeft);
          const maxH = Math.max(1, mh - safeTop);
          if (rMeta.width > maxW || rMeta.height > maxH) {
            resizedGarment = await sharp(resizedGarment)
              .extract({ left: 0, top: 0, width: Math.min(rMeta.width, maxW), height: Math.min(rMeta.height, maxH) })
              .png()
              .toBuffer();
          }

          currentBuffer = await sharp(currentBuffer)
            .composite([{ input: resizedGarment, top: safeTop, left: safeLeft }])
            .png()
            .toBuffer();
        } catch (e) {
          console.error('Lỗi ghép sản phẩm:', item.name, e.message);
        }
      }

      const saved = await jobs.recordAiTryOn(s.owner, cacheKey, fittingItems, currentBuffer, 'gateway-2d-fallback', { framing, warnings });
      json(res, {
        success: true,
        cached: false,
        framing,
        warnings,
        jobId: saved.job.jobId,
        imageUrl: saved.job.imageUrl,
        image: `data:image/png;base64,${currentBuffer.toString('base64')}`,
        engine: 'gateway-2d-fallback',
        message: 'Phối đồ phân tầng nhiều lớp hoàn tất.',
      });
      return true;
    } catch {
      throw fail(500, 'TRYON_ERROR', 'Không thể phối đồ đạt chất lượng. Vui lòng thử lại.');
    }
  }

  return false;
}

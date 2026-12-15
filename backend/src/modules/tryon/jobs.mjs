import sharp from 'sharp';
import { setTimeout as delay } from 'node:timers/promises';
import { byId } from '../../../../data/catalog.mjs';
import { mannequin } from '../../../../shared/contracts/mannequin.mjs';
import { sampleProfile } from '../../../../shared/contracts/index.mjs';
import { day, digest, fail, now, uuid } from '../../platform/store.mjs';
import { collectTryOn } from './client.mjs';
import { configuredEngine } from './engines.mjs';
import { keepAlive, serverless } from '../../platform/background.mjs';

// On Vercel no process outlives a request for long (maxDuration), so a render is submitted to the
// AI service and collected by refresh() whenever the browser polls the job. A job that was
// never handed over dies with its instance; a handed-over one gets AI_JOB_DEADLINE_MS.
const HANDOVER_MS = 120000;
const deadline = () => Math.max(HANDOVER_MS, Number(process.env.AI_JOB_DEADLINE_MS) || 900000);
const expired = (row, p) => serverless && ['queued', 'processing'].includes(row.status)
  && now() - Number(row.created) > (p.aiJobId ? deadline() : HANDOVER_MS);
const STALE_ERROR = 'Tác vụ thử đồ đã quá thời gian xử lý. Hãy thử lại.';

export async function createJobs(store) {
  const { get, all, run } = store;
  let aiTail = Promise.resolve();
  let pendingCount = 0;
  const registrations = new Map();
  // A single server that restarts has lost every running job. Serverless instances start
  // all the time while others are still working, so there only expired jobs are closed.
  if (serverless) await run("UPDATE jobs SET status='failed' WHERE status IN ('queued','processing') AND created<?", now() - deadline());
  else await run("UPDATE jobs SET status='failed' WHERE status IN ('queued','processing')");
  const readMedia = (owner, id) => get('SELECT * FROM media WHERE id=? AND owner=? AND expires>?', id, owner, now());
  const insert = async (owner, kind, data) => {
    const id = uuid(), expires = now() + day;
    await run('INSERT INTO media VALUES (?,?,?,?,?,?)', id, owner, kind, data, digest(data), expires);
    return { id, url: '/api/media/' + id, expiresAt: new Date(expires).toISOString() };
  };
  const invalidateFace = async (owner, faceId) => {
    if (!faceId) return;
    for (const row of await all('SELECT * FROM jobs WHERE owner=?', owner)) {
      const p = JSON.parse(row.payload);
      if (p.faceId !== faceId) continue;
      if (p.imageId) await run('DELETE FROM media WHERE id=? AND owner=?', p.imageId, owner);
      await run('DELETE FROM jobs WHERE id=?', row.id);
    }
    await run('DELETE FROM media WHERE id=? AND owner=?', faceId, owner);
  };
  async function upload(owner, body) {
    const match = typeof body.image === 'string' && body.image.match(/^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/=]+)$/);
    if (!match || match[2].length > 6_991_000) throw fail(422, 'INVALID_IMAGE', 'Chọn ảnh JPEG, PNG hoặc WebP tối đa 5 MB.');
    let data;
    try {
      const input = sharp(Buffer.from(match[2], 'base64'), { limitInputPixels: 25_000_000 });
      const metadata = await input.metadata();
      if (metadata.format !== match[1] || metadata.width < 64 || metadata.height < 64) throw Error();
      data = await input.rotate().resize({ width: 900, height: 900, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    } catch { throw fail(422, 'INVALID_IMAGE', 'Ảnh không hợp lệ hoặc nhỏ hơn 64 × 64 px.'); }
    return store.txn(async () => {
      const s = await store.state(owner);
      await invalidateFace(owner, s.faceId);
      const image = await insert(owner, 'face', data);
      await store.put(owner, { ...s, faceId: image.id, profileVersion: s.profileVersion + 1 });
      return { ...image, profileVersion: s.profileVersion + 1 };
    });
  }
  async function remove(owner, id) {
    const image = await readMedia(owner, id);
    if (!image || image.kind !== 'face') throw fail(404, 'NOT_FOUND', 'Không tìm thấy ảnh.');
    return store.txn(async () => {
      await invalidateFace(owner, id);
      const s = await store.state(owner);
      await store.put(owner, { ...s, faceId: null, profileVersion: s.profileVersion + 1 });
      return { profileVersion: s.profileVersion + 1 };
    });
  }
  function view(row) {
    const p = JSON.parse(row.payload);
    if (expired(row, p)) {
      row = { ...row, status: 'failed' };
      p.error = STALE_ERROR;
      p.errorCode = 'VTON_TIMEOUT';
    }
    return {
      jobId: row.id,
      type: row.type,
      profileVersion: p.profileVersion ?? 0,
      productId: p.productId ?? p.productIds?.[0] ?? null,
      productIds: p.productIds || (p.productId ? [p.productId] : []),
      mode: p.mode,
      status: row.status,
      stage: row.status === 'failed' ? 'failed' : p.stage,
      saved: Boolean(p.saved),
      createdAt: new Date(Number(row.created)).toISOString(),
      imageUrl: p.imageId ? '/api/media/' + p.imageId : null,
      sourceImageUrl: p.sourceImageId ? '/api/media/' + p.sourceImageId : null,
      engine: p.engine || null,
      modelVersion: p.modelVersion || null,
      framing: p.framing || null,
      warnings: p.warnings || [],
      errorCode: p.errorCode || null,
      error: row.status === 'failed' ? p.error || 'Tác vụ đã gián đoạn. Hãy thử lại.' : null,
    };
  }
  const job = (owner, id) => get('SELECT * FROM jobs WHERE id=? AND owner=? AND expires>?', id, owner, now());
  // Reads a job; on Vercel also collects a finished render from the AI service first.
  async function refresh(owner, id) {
    const row = await job(owner, id);
    if (!serverless || row?.status !== 'processing') return row;
    const p = JSON.parse(row.payload);
    if (!p.aiJobId || expired(row, p)) return row;
    let fields, result;
    try {
      result = await collectTryOn(p.aiJobId, p.modelVersion);
      if (!result) return row;
      fields = { stage: 'ready', engine: result.engine, modelVersion: result.modelVersion,
        framing: result.framing || p.framing, warnings: result.warnings || [] };
    } catch (error) {
      if (error.code === 'AI_UNAVAILABLE') return row; // tunnel hiccup: the next poll asks again
      fields = { stage: 'failed', error: error.message, errorCode: error.code || 'VTON_FAILED' };
    }
    await store.txn(async () => {
      if ((await job(owner, id))?.status !== 'processing') return; // another poll was first
      if (result) fields.imageId = (await insert(owner, 'try-on', result.buffer)).id;
      await run("UPDATE jobs SET status=?,payload=? WHERE id=? AND owner=? AND status='processing'",
        result ? 'completed' : 'failed', JSON.stringify({ ...p, ...fields }), id, owner);
    });
    return job(owner, id);
  }
  async function create(owner, type, body) {
    const state = await store.state(owner);
    if (body.profileVersion !== state.profileVersion) throw fail(409, 'STALE_PROFILE', 'Hồ sơ đã thay đổi. Hãy tải lại phiên.');
    const profile = state.profile || sampleProfile;
    const product = type === 'try-on' ? byId.get(body.productId) : null;
    if (type === 'try-on' && !product) throw fail(404, 'NOT_FOUND', 'Sản phẩm không tồn tại.');
    const mode = type === 'avatar' ? (body.useFace === true ? 'face' : '2d') : (body.mode === 'ai' ? 'ai' : '2d');
    if (mode !== '2d') throw fail(422, 'PHOTO_REQUIRED', 'Hãy tải ảnh người thật trong phòng thử đồ để dùng thử đồ AI.');
    let source;
    if (type === 'try-on' && body.avatarId) {
      const avatar = await job(owner, body.avatarId);
      const p = avatar ? JSON.parse(avatar.payload) : null;
      if (!avatar || avatar.type !== 'avatar' || avatar.status !== 'completed' || p.profileVersion !== state.profileVersion || !(source = await readMedia(owner, p.imageId))) throw fail(409, 'STALE_AVATAR', 'Hãy cập nhật lại phôi vóc dáng.');
    }
    const faceId = null;
    const outfitData = body.outfit ? {
      top: byId.get(body.outfit.topId) || null,
      bottom: byId.get(body.outfit.bottomId) || null,
      dress: byId.get(body.outfit.dressId) || null,
    } : null;
    const fullOutfit = outfitData?.top || outfitData?.bottom || outfitData?.dress ? outfitData : product;
    const key = digest(JSON.stringify(['forme-2d-v2', type, state.profileVersion, source?.hash, product?.id, body.outfit?.topId, body.outfit?.bottomId, body.outfit?.dressId, product?.imageVersion, mode]));
    const recent = await all('SELECT * FROM jobs WHERE owner=? AND type=? AND cache_key=? AND expires>? ORDER BY created DESC', owner, type, key, now());
    let cached = null;
    for (const r of recent) {
      if (['queued', 'processing'].includes(r.status) || (r.status === 'completed' && (await readMedia(owner, JSON.parse(r.payload).imageId)))) {
        cached = r;
        break;
      }
    }
    if (cached) return view(cached);
    const p = { stage: 'queued', profileVersion: state.profileVersion, productId: product?.id, mode, faceId };
    const id = uuid();
    await store.txn(async () => {
      await run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?)', id, owner, type, key, 'queued', JSON.stringify(p), now(), now() + day);
    });
    const update = (status, stage, fields = {}) => {
      Object.assign(p, { stage }, fields);
      return run('UPDATE jobs SET status=?,payload=? WHERE id=? AND owner=?', status, JSON.stringify(p), id, owner);
    };
    keepAlive((async () => {
      try {
        await delay(150);
        if (!(await job(owner, id))) return;
        await update('processing', type === 'try-on' ? 'fit' : 'render');
        const render = (outfitParam = null) => sharp(Buffer.from(mannequin(profile, outfitParam || fullOutfit))).png().toBuffer();
        const bytes = await render(fullOutfit);
        await delay(320);
        if (!(await job(owner, id))) return;
        await store.txn(async () => {
          const img = await insert(owner, type, bytes);
          await update('completed', 'ready', { imageId: img.id });
        });
      } catch (err) {
        await update('failed', 'failed', { error: 'Không tạo được ảnh minh họa. Hãy thử lại.' });
      }
    })());
    return view(await job(owner, id));
  }
  async function save(owner, id, user) {
    const row = await job(owner, id);
    if (!row || row.type !== 'try-on' || row.status !== 'completed') throw fail(404, 'NOT_FOUND', 'Không tìm thấy lượt thử.');
    const p = { ...JSON.parse(row.payload), saved: true };
    const expires = now() + day * (user ? 30 : 1);
    await store.txn(async () => {
      await run('UPDATE jobs SET payload=?,expires=? WHERE id=?', JSON.stringify(p), expires, id);
      await run('UPDATE media SET expires=? WHERE id=? AND owner=?', expires, p.imageId, owner);
      if (p.sourceImageId) await run('UPDATE media SET expires=? WHERE id=? AND owner=?', expires, p.sourceImageId, owner);
    });
    return view(await job(owner, id));
  }
  async function queueAiTryOn(owner, cacheKey, product, source, modelVersion, render, options = {}) {
    const registrationKey = owner + ':' + cacheKey;
    if (registrations.has(registrationKey)) return registrations.get(registrationKey);
    const registration = (async () => {
      if (!options.forceRefresh) {
        const rows = await all("SELECT * FROM jobs WHERE owner=? AND type='try-on' AND cache_key=? AND expires>? ORDER BY created DESC", owner, cacheKey, now());
        for (const row of rows) {
          const metadata = JSON.parse(row.payload);
          const current = view(row);
          if (['queued', 'processing'].includes(current.status) || (current.status === 'completed' && await readMedia(owner, metadata.imageId))) {
            return { ...current, cached: current.status === 'completed', reused: true };
          }
        }
      }
      const limit = Math.max(1, Math.min(100, Number(process.env.AI_MAX_QUEUE) || 16));
      if (pendingCount >= limit) throw fail(429, 'AI_QUEUE_FULL', 'Hàng đợi thử đồ đang đầy. Vui lòng thử lại sau.');
      // Reserve before the first await so concurrent owners cannot exceed the queue limit.
      pendingCount++;
      let id;
      try {
        id = uuid();
        const state = await store.state(owner);
        await store.txn(async () => {
          const dailyLimit = Number(process.env.AI_DAILY_LIMIT ?? 99999);
          if (dailyLimit > 0) {
            const date = new Date().toISOString().slice(0, 10);
            if (((await get('SELECT count FROM usage WHERE date=?', date))?.count || 0) >= dailyLimit) throw fail(429, 'AI_QUOTA', 'Đã hết lượt xử lý ảnh AI hôm nay.');
            await run('INSERT INTO usage VALUES (?,1) ON CONFLICT(date) DO UPDATE SET count=usage.count+1', date);
          }
          const media = await insert(owner, 'try-on-source', source);
          const p = { stage: 'queued', profileVersion: state.profileVersion, productId: product.id,
            productIds: options.productIds || [product.id], mode: 'ai', engine: options.engine || configuredEngine(), modelVersion,
            sourceImageId: media.id, framing: options.framing, warnings: [], saved: false };
          await run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?)', id, owner, 'try-on', cacheKey, 'queued', JSON.stringify(p), now(), now() + day);
        });
      } catch (error) {
        pendingCount--;
        throw error;
      }
      const initial = view(await job(owner, id));
      // The AI service queues submitted renders itself, so a handover need not wait its turn here.
      const handover = serverless && options.submit;
      const work = (handover ? Promise.resolve() : aiTail).then(async () => {
        const row = await job(owner, id);
        if (!row) return;
        const p = JSON.parse(row.payload);
        const update = async (status, fields) => {
          Object.assign(p, fields);
          await run('UPDATE jobs SET status=?,payload=? WHERE id=? AND owner=?', status, JSON.stringify(p), id, owner);
        };
        try {
          if (handover) {
            const aiJobId = await options.submit();
            await update('processing', { stage: 'inference', aiJobId });
            return;
          }
          await update('processing', { stage: 'inference' });
          const result = await render();
          if (!(await job(owner, id))) return;
          await store.txn(async () => {
            const image = await insert(owner, 'try-on', result.buffer);
            await update('completed', { stage: 'ready', imageId: image.id, engine: result.engine,
              modelVersion: result.modelVersion, framing: result.framing || p.framing, warnings: result.warnings || [] });
          });
        } catch (error) {
          await update('failed', { stage: 'failed', error: error.message || 'Model thử đồ chưa tạo được kết quả.', errorCode: error.code || 'VTON_FAILED' });
        }
      }).catch(error => console.error('VITON job storage error:', error.message)).finally(() => { pendingCount--; });
      aiTail = Promise.all([aiTail, work]);
      keepAlive(work);
      return { ...initial, cached: false, reused: false };
    })();
    registrations.set(registrationKey, registration);
    try { return await registration; }
    finally { if (registrations.get(registrationKey) === registration) registrations.delete(registrationKey); }
  }
  return {
    create,
    readMedia,
    upload,
    remove,
    save,
    view,
    job,
    refresh,
    invalidateFace,
    queueAiTryOn,
    drain: () => aiTail,
    history: async owner =>
      (await all("SELECT * FROM jobs WHERE owner=? AND type='try-on' AND status='completed' AND expires>? ORDER BY created DESC LIMIT 80", owner, now()))
        .filter(r => JSON.parse(r.payload).saved)
        .map(view),
  };
}

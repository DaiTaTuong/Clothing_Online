import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { startTestServer, createClient, makePngDataUrl, startMockAiServer, waitForJob } from './_helpers.mjs';

const VALID_PROFILE = {
  height: 165, weight: 54, bust: 86, waist: 69, hip: 93, tone: 2,
  gender: 'female', style: 'minimal', faceShape: 'oval',
};

test('Nhóm 4 (UC-24 -> UC-29): Kiểm thử Hộp đen — Phân hoạch tương đương theo đầu ra (EP) & Giá trị biên (BVA)', async t => {
  const app = await startTestServer({ demo: true });
  t.after(app.close);

  // =========================================================================
  // UC-24: Tải lên, xem & xóa ảnh người dùng (POST/GET/DELETE /api/media)
  // Output EP: O1=201 upload PNG (<=900x900) | O2=200 GET image/png | O3=200 DELETE face
  //            O4=422 INVALID_IMAGE | O5=404 NOT_FOUND | O6=429 RATE_LIMIT (13th/60s)
  // BVA: kích thước ảnh 63x63 (422), 64x64 (201), 1000x1000 (201 resize <= 900)
  // =========================================================================
  await t.test('UC-24 [BVA + Output-EP]: /api/media — biên kích thước 63/64/1000px & quyền sở hữu', async () => {
    const owner = createClient(app.origin);
    const other = createClient(app.origin);

    // O4 BVA: 63x63 (min-1) & corrupt base64 -> 422 INVALID_IMAGE
    const small = await owner('/api/media', 'POST', { image: await makePngDataUrl(63, 63) });
    assert.equal(small.status, 422, '63x63 (min-1) must return 422');
    assert.equal(small.data.code, 'INVALID_IMAGE');

    const bad = await owner('/api/media', 'POST', { image: 'data:image/png;base64,bm90LWEtcG5n' });
    assert.equal(bad.status, 422);
    assert.equal(bad.data.code, 'INVALID_IMAGE');

    // O1 BVA: 64x64 (min) -> 201
    const okMin = await owner('/api/media', 'POST', { image: await makePngDataUrl(64, 64) });
    assert.equal(okMin.status, 201);

    // O1 BVA: 1000x1000 (>900) -> 201 & resized <= 900x900
    const okLarge = await owner('/api/media', 'POST', { image: await makePngDataUrl(1000, 1000) });
    assert.equal(okLarge.status, 201);
    const mediaId = okLarge.data.id;

    // O2: Owner GET -> 200 image/png with width/height <= 900
    const img = await owner(`/api/media/${mediaId}`);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/png');
    const meta = await sharp(img.data).metadata();
    assert.ok(meta.width <= 900 && meta.height <= 900);

    // O5: Other user GET/DELETE -> 404 NOT_FOUND
    assert.equal((await other(`/api/media/${mediaId}`)).status, 404);
    assert.equal((await other(`/api/media/${mediaId}`, 'DELETE')).status, 404);

    // O3: Owner DELETE face -> 200 & subsequent GET -> 404
    const del = await owner(`/api/media/${mediaId}`, 'DELETE');
    assert.equal(del.status, 200);
    assert.equal((await owner(`/api/media/${mediaId}`)).status, 404);
  });

  // =========================================================================
  // UC-25 & UC-29: Tạo phôi 2D, thử đồ minh họa 2D & Lưu/Xem lịch sử thử đồ
  // Output EP: O1=202 queued -> 200 completed | O2=202 cache hit | O3=409 STALE_PROFILE
  //            O4=422 PHOTO_REQUIRED | O5=404 NOT_FOUND | O6=200 PATCH save & GET history
  // =========================================================================
  await t.test('UC-25 & UC-29 [Output-EP]: /api/avatars, /api/try-ons, /api/jobs/:id & lưu lịch sử', async () => {
    const guest = createClient(app.origin);
    const other = createClient(app.origin);
    const prof = await guest('/api/profile', 'PUT', VALID_PROFILE);
    const pv = prof.data.profileVersion;

    // O3: Stale profileVersion -> 409 STALE_PROFILE
    const stale = await guest('/api/avatars', 'POST', { profileVersion: pv + 99 });
    assert.equal(stale.status, 409);
    assert.equal(stale.data.code, 'STALE_PROFILE');

    // O4: mode='ai' or useFace=true on 2D endpoint -> 422 PHOTO_REQUIRED
    const aiMode = await guest('/api/try-ons', 'POST', { profileVersion: pv, productId: 'rose-knit', mode: 'ai' });
    assert.equal(aiMode.status, 422);
    assert.equal(aiMode.data.code, 'PHOTO_REQUIRED');

    // O5: Unknown product / unknown job -> 404 NOT_FOUND
    assert.equal((await guest('/api/try-ons', 'POST', { profileVersion: pv, productId: 'khong-ton-tai', mode: '2d' })).status, 404);
    assert.equal((await guest('/api/jobs/khong-ton-tai')).status, 404);

    // O1: Create 2D try-on -> 202 -> poll -> completed
    const created = await guest('/api/try-ons', 'POST', { profileVersion: pv, productId: 'rose-knit', mode: '2d' });
    assert.equal(created.status, 202);
    const done = await waitForJob(guest, created.data.jobId);
    assert.equal(done.data.status, 'completed');

    // O2: Cache hit returns same jobId
    const cached = await guest('/api/try-ons', 'POST', { profileVersion: pv, productId: 'rose-knit', mode: '2d' });
    assert.equal(cached.status, 202);
    assert.equal(cached.data.jobId, created.data.jobId);

    // UC-29: Save job (200), GET history (200), other owner -> 404
    const saved = await guest(`/api/try-ons/${created.data.jobId}`, 'PATCH');
    assert.equal(saved.status, 200);
    assert.equal(saved.data.saved, true);
    assert.equal((await other(`/api/try-ons/${created.data.jobId}`, 'PATCH')).status, 404);

    const hist = await guest('/api/try-ons');
    assert.equal(hist.status, 200);
    assert.ok(hist.data.items.some(j => j.jobId === created.data.jobId));
  });

  // =========================================================================
  // UC-26, UC-27, UC-28: AI Status, Validate & Matting, AI Try-On (CatVTON)
  // Output EP + BVA:
  //   UC-26: O1=200 ready:false (down) | O2=200 ready:true (up)
  //   UC-27: BVA 199x199 (400), 200x200 (200), aspect 371x200 (>1.85 -> 400) vs 370x200 (<=1.85 -> 200), 503 wrong output size
  //   UC-28: BVA CatVTON items count 0 (422), 1 (202), 3 (202), 4 (422); framing='closeup' (422); unknown id (400)
  // =========================================================================
  await t.test('UC-26, UC-27, UC-28 [BVA + Output-EP]: /api/ai/status, /validate-and-matting, /try-on', async () => {
    const prevAiUrl = process.env.AI_SERVICE_URL;
    const prevAiToken = process.env.AI_SERVICE_TOKEN;
    const prevEngine = process.env.VTON_ENGINE;

    const prepared768x1024 = await makePngDataUrl(768, 1024);
    const badSize500 = await makePngDataUrl(500, 500);
    let returnBadSize = false;

    const mockAi = await startMockAiServer((req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          ready: true,
          engine: 'catvton',
          modelVersion: 'catvton-test-v1',
          preprocessingVersion: 'segformer-v1',
          maxGarments: 3,
          asyncJobs: false,
        }));
      }
      if (req.url === '/api/ai/validate-and-matting') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          validationVerified: true,
          engine: 'segformer-b2-clothes',
          framing: 'full_body',
          supportedSlots: ['top', 'bottom', 'dress', 'outer'],
          image: returnBadSize ? badSize500 : prepared768x1024,
        }));
      }
      if (req.url === '/api/ai/try-on') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          engine: 'catvton',
          modelVersion: 'catvton-test-v1',
          framing: 'full_body',
          image: prepared768x1024,
        }));
      }
      res.writeHead(404);
      res.end();
    });

    t.after(async () => {
      await mockAi.close();
      if (prevAiUrl === undefined) delete process.env.AI_SERVICE_URL; else process.env.AI_SERVICE_URL = prevAiUrl;
      if (prevAiToken === undefined) delete process.env.AI_SERVICE_TOKEN; else process.env.AI_SERVICE_TOKEN = prevAiToken;
      if (prevEngine === undefined) delete process.env.VTON_ENGINE; else process.env.VTON_ENGINE = prevEngine;
    });

    const c = createClient(app.origin);

    // UC-26 O1: AI down -> 200 { ready: false } (never 500)
    delete process.env.AI_SERVICE_URL;
    const stDown = await c('/api/ai/status');
    assert.equal(stDown.status, 200);
    assert.equal(stDown.data.ready, false);

    // UC-26 O2: AI up -> 200 { ready: true, engine: 'catvton', maxGarments: 3 }
    process.env.AI_SERVICE_URL = mockAi.url;
    process.env.VTON_ENGINE = 'catvton';
    const stUp = await c('/api/ai/status');
    assert.equal(stUp.status, 200);
    assert.equal(stUp.data.ready, true);
    assert.equal(stUp.data.engine, 'catvton');

    // UC-27 BVA: 199x199 (400), aspect 371x200 (>1.85 -> 400), 200x200 (200), aspect 370x200 (==1.85 -> 200)
    const r199 = await c('/api/ai/validate-and-matting', 'POST', { image: await makePngDataUrl(199, 199) });
    assert.equal(r199.status, 400);
    assert.equal(r199.data.code, 'INVALID_IMAGE');

    const rWide = await c('/api/ai/validate-and-matting', 'POST', { image: await makePngDataUrl(371, 200) });
    assert.equal(rWide.status, 400);
    assert.equal(rWide.data.code, 'INVALID_IMAGE');

    const r200 = await c('/api/ai/validate-and-matting', 'POST', { image: await makePngDataUrl(200, 200) });
    assert.equal(r200.status, 200);

    const rRatioMax = await c('/api/ai/validate-and-matting', 'POST', { image: await makePngDataUrl(370, 200) });
    assert.equal(rRatioMax.status, 200);

    // UC-27 E3: AI returns wrong size != 768x1024 -> 503 VTON_UNAVAILABLE
    returnBadSize = true;
    const rBadSize = await c('/api/ai/validate-and-matting', 'POST', { image: await makePngDataUrl(200, 200) });
    assert.equal(rBadSize.status, 503);
    assert.equal(rBadSize.data.code, 'VTON_UNAVAILABLE');
    returnBadSize = false;

    // UC-28: BVA items count 0 (422), 4 (422), framing='closeup' (422), unknown product (400), 1 item (202)
    const person = prepared768x1024;
    assert.equal((await c('/api/ai/try-on', 'POST', { personImage: person, items: [] })).data.code, 'UNSUPPORTED_OUTFIT');
    assert.equal((await c('/api/ai/try-on', 'POST', { personImage: person, items: [{ id: 'rose-knit' }, { id: 'rose-knit' }, { id: 'rose-knit' }, { id: 'rose-knit' }] })).data.code, 'UNSUPPORTED_OUTFIT');
    assert.equal((await c('/api/ai/try-on', 'POST', { personImage: person, framing: 'closeup', items: [{ id: 'rose-knit' }] })).data.code, 'UNSUPPORTED_FRAMING');
    assert.equal((await c('/api/ai/try-on', 'POST', { personImage: person, items: [{ id: 'khong-ton-tai' }] })).data.code, 'INVALID_TRYON');

    const tryOk = await c('/api/ai/try-on', 'POST', { personImage: person, framing: 'full_body', items: [{ id: 'rose-knit' }] });
    assert.equal(tryOk.status, 202);
    const tryDone = await waitForJob(c, tryOk.data.jobId);
    assert.equal(tryDone.data.status, 'completed');

    // UC-28 A1: Cache hit -> 200 cached: true
    const tryCached = await c('/api/ai/try-on', 'POST', { personImage: person, framing: 'full_body', items: [{ id: 'rose-knit' }] });
    assert.equal(tryCached.status, 200);
    assert.equal(tryCached.data.cached, true);
  });
});

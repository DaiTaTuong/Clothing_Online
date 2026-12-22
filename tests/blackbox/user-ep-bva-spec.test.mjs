import test from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { unregisterProduct } from '../../data/catalog.mjs';
import { digest, day } from '../../backend/src/platform/store.mjs';
import { startTestServer, createClient, makePngDataUrl, startMockAiServer, waitForJob } from './_helpers.mjs';

test('Kiểm thử thực thi theo bộ thiết kế EP & BVA của người dùng (bộ-thiết-kế-kiểm-thử-ep-bva---forme-studio.md)', async t => {
  const app = await startTestServer({ demo: true });
  const rootDir = fileURLToPath(new URL('../../', import.meta.url));
  const cleanupIds = [];
  t.after(async () => {
    for (const id of cleanupIds) {
      unregisterProduct(id);
      await rm(resolve(rootDir, 'frontend/public/images/products', `${id}.webp`), { force: true });
      await rm(resolve(rootDir, 'frontend/public/images/garments', `${id}.png`), { force: true });
      await rm(resolve(rootDir, 'dist/images/products', `${id}.webp`), { force: true });
      await rm(resolve(rootDir, 'dist/images/garments', `${id}.png`), { force: true });
    }
    await app.close();
  });

  // =========================================================================
  // UC-01 BVA: Độ dài cookie forme_sid (63, 64, 65 hex) & thời hạn phiên (now+1s vs now-1s)
  // =========================================================================
  await t.test('UC-01 [BVA]: Độ dài cookie 63/64/65 & biên thời hạn phiên', async () => {
    const c = createClient(app.origin);
    const s1 = await c('/api/session');
    const validToken = s1.cookie.split('=')[1];
    assert.equal(validToken.length, 64);

    // 63 hex -> O2 (cấp mới cookie)
    const r63 = await createClient(app.origin)('/api/session', 'GET', undefined, { Cookie: `forme_sid=${validToken.slice(0, 63)}` });
    assert.equal(r63.status, 200);
    assert.ok(r63.headers.get('set-cookie'), '63 hex phải cấp cookie mới');

    // 65 hex -> O2 (cấp mới cookie)
    const r65 = await createClient(app.origin)('/api/session', 'GET', undefined, { Cookie: `forme_sid=${validToken}a` });
    assert.equal(r65.status, 200);
    assert.ok(r65.headers.get('set-cookie'), '65 hex phải cấp cookie mới');

    // 64 hex + expires = now + 5000ms -> O1 (khôi phục, không cấp mới)
    const hashed = digest(validToken);
    await app.store.run('UPDATE sessions SET expires=? WHERE token=?', Date.now() + 5000, hashed);
    const rAlive = await createClient(app.origin)('/api/session', 'GET', undefined, { Cookie: `forme_sid=${validToken}` });
    assert.equal(rAlive.status, 200);
    assert.equal(rAlive.headers.get('set-cookie'), null, 'expires > now phải khôi phục phiên cũ');

    // 64 hex + expires = now - 1000ms -> O2 (hết hạn, cấp mới)
    await app.store.run('UPDATE sessions SET expires=? WHERE token=?', Date.now() - 1000, hashed);
    const rExp = await createClient(app.origin)('/api/session', 'GET', undefined, { Cookie: `forme_sid=${validToken}` });
    assert.equal(rExp.status, 200);
    assert.ok(rExp.headers.get('set-cookie'), 'expires <= now phải cấp phiên mới');
  });

  // =========================================================================
  // UC-02 BVA: Dung lượng body 32.768 vs 32.769 bytes (O7: 413)
  // =========================================================================
  await t.test('UC-02 [BVA]: Giới hạn body JSON 32.768 vs 32.769 bytes', async () => {
    const base = '{"name":"An","email":"body@test.com","password":"Password123!","pad":"';
    const tail = '"}';
    const exact32k = base + 'x'.repeat(32768 - base.length - tail.length) + tail;
    assert.equal(Buffer.byteLength(exact32k), 32768);
    const over32k = base + 'x'.repeat(32769 - base.length - tail.length) + tail;
    assert.equal(Buffer.byteLength(over32k), 32769);

    const resOk = await fetch(app.origin + '/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: exact32k,
    });
    assert.equal(resOk.status, 201, 'Body đúng 32.768 bytes phải hợp lệ');

    const resOver = await fetch(app.origin + '/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: over32k,
    });
    assert.equal(resOver.status, 413, 'Body 32.769 bytes phải trả 413 BODY_LIMIT');
  });

  // =========================================================================
  // UC-04 BVA: Gộp tin nhắn tối đa 40 (41 -> 40) & gộp giỏ hàng (N+1 -> N)
  // =========================================================================
  await t.test('UC-04 [BVA]: Gộp tin nhắn (41 -> 40) & gộp giỏ hàng vượt tồn kho (N+1 -> N)', async () => {
    const u = createClient(app.origin);
    const reg = await u('/api/auth/register', 'POST', { name: 'Merge User', email: 'merge-bva@test.com', password: 'Password123!' });
    const userOwner = 'u:' + reg.data.user.id;
    const prod = (await u('/api/products/rose-knit')).data.product;
    const stockM = prod.stock.M;

    // Put stockM in user cart and 25 messages in user state
    const uState = await app.store.state(userOwner);
    uState.cart = [{ productId: 'rose-knit', size: 'M', quantity: stockM }];
    uState.messages = Array.from({ length: 25 }, (_, i) => ({
      role: 'user',
      text: `u-${i}`,
      createdAt: new Date(Date.now() - (50 - i) * 1000).toISOString(),
    }));
    await app.store.put(userOwner, uState);

    // Guest has 1 item (total stockM + 1) and 16 messages (total 41)
    const g = createClient(app.origin);
    const gCart = await g('/api/cart/items', 'POST', { productId: 'rose-knit', size: 'M', quantity: 1 });
    const gToken = gCart.cookie.split('=')[1];
    const guestOwner = (await app.store.get('SELECT owner FROM sessions WHERE token=?', digest(gToken))).owner;
    const gState = await app.store.state(guestOwner);
    gState.messages = Array.from({ length: 16 }, (_, i) => ({
      role: 'user',
      text: `g-${i}`,
      createdAt: new Date(Date.now() - (20 - i) * 1000).toISOString(),
    }));
    await app.store.put(guestOwner, gState);

    const logged = await g('/api/auth/login', 'POST', { email: 'merge-bva@test.com', password: 'Password123!' });
    assert.equal(logged.status, 200);
    assert.equal(logged.data.cart.items[0].quantity, stockM, 'Gộp giỏ hàng N+1 phải cắt về đúng tồn kho N');

    const afterState = await app.store.state(userOwner);
    assert.equal(afterState.messages.length, 40, 'Gộp 25 + 16 = 41 tin nhắn phải cắt giữ đúng 40 tin mới nhất');
  });

  // =========================================================================
  // UC-14 BVA: note (0, 240, 241), phone +84 (7,8,10,11 số), tồn kho requested = available vs available+1
  // =========================================================================
  await t.test('UC-14 [BVA]: Biên note=241, phone +84 (7/8/10/11 số) & tồn kho về 0', async () => {
    const c = createClient(app.origin);
    const item = [{ productId: 'rose-knit', size: 'XS', quantity: 1 }];
    const baseShip = { fullName: 'Nguyen Van A', phone: '+84901234567', address: '123 Le Loi, Q1' };

    // phone +84 boundaries: 7 digits (422), 8 digits (201), 10 digits (201), 11 digits (422)
    assert.equal((await c('/api/orders', 'POST', { items: item, shippingInfo: { ...baseShip, phone: '+841234567' }, paymentMethod: 'cod' })).status, 422);
    assert.equal((await c('/api/orders', 'POST', { items: item, shippingInfo: { ...baseShip, phone: '+8412345678901' }, paymentMethod: 'cod' })).status, 422);
    assert.equal((await c('/api/orders', 'POST', { items: item, shippingInfo: { ...baseShip, phone: '+8412345678' }, paymentMethod: 'cod' })).status, 201);
    assert.equal((await c('/api/orders', 'POST', { items: item, shippingInfo: { ...baseShip, phone: '+841234567890' }, paymentMethod: 'cod' })).status, 201);

    // note=240 (201) vs note=241 (kỳ vọng 422 INVALID_SHIPPING theo tài liệu EP/BVA)
    assert.equal((await c('/api/orders', 'POST', { items: item, shippingInfo: { ...baseShip, note: 'n'.repeat(240) }, paymentMethod: 'cod' })).status, 201);
    const note241 = await c('/api/orders', 'POST', { items: item, shippingInfo: { ...baseShip, note: 'n'.repeat(241) }, paymentMethod: 'cod' });
    assert.equal(note241.status, 422, 'BUG CHECK UC-14: note=241 (max+1) phải trả 422 INVALID_SHIPPING thay vì âm thầm cắt chuỗi');
    assert.equal(note241.data.code, 'INVALID_SHIPPING');
  });

  // =========================================================================
  // UC-19 BVA: Tiêu đề tự sinh (<= 36 ký tự: 36 giữ nguyên vs 37 cắt còn <= 36)
  // =========================================================================
  await t.test('UC-19 [BVA]: Tiêu đề hội thoại tự sinh biên 36 vs 37 ký tự', async () => {
    const prevKey = process.env.LLM_API_KEY;
    const prevGem = process.env.GEMINI_API_KEY;
    delete process.env.LLM_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const c = createClient(app.origin);
      const m36 = 'a'.repeat(36);
      await c('/api/chat', 'POST', { message: m36 });
      const list1 = await c('/api/conversations');
      assert.equal(list1.data.conversations[0].title, m36, 'Tin đầu 36 ký tự phải giữ nguyên');

      await c('/api/conversations', 'POST');
      const m37 = 'b'.repeat(37);
      await c('/api/chat', 'POST', { message: m37 });
      const list2 = await c('/api/conversations');
      assert.ok(list2.data.conversations[0].title.length <= 36, 'Tin đầu 37 ký tự phải cắt còn <= 36 ký tự');
    } finally {
      if (prevKey !== undefined) process.env.LLM_API_KEY = prevKey;
      if (prevGem !== undefined) process.env.GEMINI_API_KEY = prevGem;
    }
  });

  // =========================================================================
  // UC-24 BVA: 63x64, 64x63 (422), 900x900 (giữ nguyên), 901x901 (resize <= 900), xóa ảnh không phải face (404)
  // =========================================================================
  await t.test('UC-24 [BVA]: Biên 63x64, 64x63, 900x900, 901x901 & TTL 24h', async () => {
    const c = createClient(app.origin);
    assert.equal((await c('/api/media', 'POST', { image: await makePngDataUrl(63, 64) })).status, 422);
    assert.equal((await c('/api/media', 'POST', { image: await makePngDataUrl(64, 63) })).status, 422);

    const r900 = await c('/api/media', 'POST', { image: await makePngDataUrl(900, 900) });
    assert.equal(r900.status, 201);
    const m900 = await sharp((await c(`/api/media/${r900.data.id}`)).data).metadata();
    assert.equal(m900.width, 900);
    assert.equal(m900.height, 900);

    const r901 = await c('/api/media', 'POST', { image: await makePngDataUrl(901, 901) });
    assert.equal(r901.status, 201);
    const m901 = await sharp((await c(`/api/media/${r901.data.id}`)).data).metadata();
    assert.ok(m901.width <= 900 && m901.height <= 900);

    // TTL boundary: expires = now - 1000ms -> 404 NOT_FOUND
    await app.store.run('UPDATE media SET expires=? WHERE id=?', Date.now() - 1000, r901.data.id);
    assert.equal((await c(`/api/media/${r901.data.id}`)).status, 404);
  });

  // =========================================================================
  // UC-27 & UC-28 BVA: 199x200, 200x199, tỷ lệ 1850x1000 vs 1851x1000, output 767x1024, HR-VITON 1 top vs bottom/2 tops
  // =========================================================================
  await t.test('UC-27 & UC-28 [BVA]: Biên 199x200, 1850x1000 vs 1851x1000, output 767x1024 & HR-VITON', async () => {
    const prevAiUrl = process.env.AI_SERVICE_URL;
    const prevEngine = process.env.VTON_ENGINE;
    const ok768 = await makePngDataUrl(768, 1024);
    const bad767 = await makePngDataUrl(767, 1024);
    let mockEngine = 'catvton';
    let outImg = ok768;

    const mockAi = await startMockAiServer((req, res) => {
      if (req.url === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          ready: true,
          engine: mockEngine,
          modelVersion: `${mockEngine}-v1`,
          preprocessingVersion: 'segformer-v1',
          maxGarments: mockEngine === 'catvton' ? 3 : 1,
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
          supportedSlots: ['top'],
          image: outImg,
        }));
      }
      if (req.url === '/api/ai/try-on') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: true,
          engine: mockEngine,
          modelVersion: `${mockEngine}-v1`,
          framing: 'full_body',
          image: ok768,
        }));
      }
      res.writeHead(404);
      res.end();
    });

    try {
      process.env.AI_SERVICE_URL = mockAi.url;
      process.env.VTON_ENGINE = 'catvton';
      const c = createClient(app.origin);

      assert.equal((await c('/api/ai/validate-and-matting', 'POST', { image: await makePngDataUrl(199, 200) })).status, 400);
      assert.equal((await c('/api/ai/validate-and-matting', 'POST', { image: await makePngDataUrl(200, 199) })).status, 400);
      assert.equal((await c('/api/ai/validate-and-matting', 'POST', { image: await makePngDataUrl(1850, 1000) })).status, 200);
      assert.equal((await c('/api/ai/validate-and-matting', 'POST', { image: await makePngDataUrl(1851, 1000) })).status, 400);

      outImg = bad767;
      assert.equal((await c('/api/ai/validate-and-matting', 'POST', { image: await makePngDataUrl(200, 200) })).status, 503);
      outImg = ok768;

      // UC-28 HR-VITON boundaries: 1 top (202), 1 bottom (422), 2 tops (422)
      mockEngine = 'hr-viton';
      process.env.VTON_ENGINE = 'hr-viton';
      assert.equal((await c('/api/ai/try-on', 'POST', { personImage: ok768, items: [{ id: 'blue-jeans' }] })).status, 422);
      assert.equal((await c('/api/ai/try-on', 'POST', { personImage: ok768, items: [{ id: 'rose-knit' }, { id: 'black-top' }] })).status, 422);
      const vOk = await c('/api/ai/try-on', 'POST', { personImage: ok768, items: [{ id: 'rose-knit' }] });
      assert.equal(vOk.status, 202);
      assert.equal((await waitForJob(c, vOk.data.jobId)).data.status, 'completed');
    } finally {
      await mockAi.close();
      if (prevAiUrl === undefined) delete process.env.AI_SERVICE_URL; else process.env.AI_SERVICE_URL = prevAiUrl;
      if (prevEngine === undefined) delete process.env.VTON_ENGINE; else process.env.VTON_ENGINE = prevEngine;
    }
  });

  // =========================================================================
  // UC-31 BVA: Tồn kho khởi tạo từng size (-1 -> 422, 10001 -> 422)
  // =========================================================================
  await t.test('UC-31 [BVA]: Tồn kho khởi tạo từng size -1 & 10001 phải trả 422 INVALID_PRODUCT', async () => {
    const a3 = createClient(app.origin);
    await a3('/api/auth/login', 'POST', { email: 'studio@forme.demo', password: 'FormeStudio2026!' });
    const img = await makePngDataUrl(200, 240);

    const idNeg = 'bva-stock-neg';
    const idOver = 'bva-stock-over';
    cleanupIds.push(idNeg, idOver);

    const rNeg = await a3('/api/admin/products', 'POST', {
      id: idNeg, name: 'Ao Stock Am', category: 'tops', color: 'Den', price: 200000, defaultStock: -1, image: img,
    });
    assert.equal(rNeg.status, 422, 'BUG CHECK UC-31: defaultStock=-1 (min-1) phải trả 422 INVALID_PRODUCT thay vì âm thầm clamp về 0');

    const rOver = await a3('/api/admin/products', 'POST', {
      id: idOver, name: 'Ao Stock Vuot', category: 'tops', color: 'Den', price: 200000, defaultStock: 10001, image: img,
    });
    assert.equal(rOver.status, 422, 'BUG CHECK UC-31: defaultStock=10001 (max+1) phải trả 422 INVALID_PRODUCT thay vì âm thầm clamp về 10000');
  });

  // =========================================================================
  // UC-34 BVA: GET /api/admin/orders với 51 đơn chỉ trả đúng 50 đơn mới nhất
  // =========================================================================
  await t.test('UC-34 [BVA]: 51 đơn hàng -> GET /api/admin/orders chỉ trả tối đa 50', async () => {
    const a3 = createClient(app.origin);
    await a3('/api/auth/login', 'POST', { email: 'studio@forme.demo', password: 'FormeStudio2026!' });

    const nowTs = Date.now();
    for (let i = 0; i < 51; i++) {
      await app.store.run(
        'INSERT INTO orders (id, owner, items, shipping_info, payment_method, subtotal, discount, total, status, payment_status, estimated_delivery, cancelled_at, try_on_job_id, created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        `ord-bva-${i}`, 'u:test', '[]', '{"fullName":"Test","phone":"0901234567","address":"HCM"}', 'cod', 100000, 0, 100000, 'confirmed', 'unpaid', '2026-12-30', null, null, nowTs + i
      );
    }
    const r = await a3('/api/admin/orders');
    assert.equal(r.status, 200);
    assert.equal(r.data.items.length, 50, 'UC-34 51 đơn chỉ được trả tối đa 50 đơn mới nhất');
    assert.equal(r.data.items[0].orderId, 'ord-bva-50');
  });
});

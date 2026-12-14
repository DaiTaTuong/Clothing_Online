import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';
import { registerProduct, unregisterProduct } from '../data/catalog.mjs';

test('Tác vụ thử đồ AI CatVTON: chuẩn bị ảnh, cô lập phiên, hàng đợi GPU, cache và báo lỗi tường minh', async t => {
  const names = ['AI_SERVICE_URL', 'AI_MAX_QUEUE', 'AI_DAILY_LIMIT', 'GEMINI_API_KEY'];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  delete process.env.GEMINI_API_KEY;
  process.env.AI_DAILY_LIMIT = '99999';
  process.env.AI_MAX_QUEUE = '16';
  const png = await sharp({ create: { width: 768, height: 1024, channels: 3, background: '#987654' } }).png().toBuffer();
  const output = await sharp(png).negate().png().toBuffer();
  const uri = bytes => 'data:image/png;base64,' + bytes.toString('base64');
  const image = uri(png);
  let ready = true, version = 'pretrained-1', prepareStatus = 200, renderStatus = 200;
  let receivedPrepare, receivedGarment, renderCalls = 0, active = 0, peak = 0;
  let wrongEngine = false, wrongVersion = false, wrongSize = false, engine = 'catvton';
  let hold = false;
  const releases = [];
  const ai = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const data = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    let status = 200, result;
    if (req.url === '/health') {
      result = { ready, preprocessingReady: ready, engine, modelVersion: version,
        preprocessingVersion: 'body25-lip20-v1',
        capabilities: { supportedSlots: engine === 'catvton' ? ['top', 'outer', 'bottom', 'dress'] : ['top'], maxGarments: engine === 'catvton' ? 3 : 1 } };
    } else if (req.url === '/api/ai/validate-and-matting') {
      receivedPrepare = data;
      status = prepareStatus;
      result = status === 200 ? { success: true, validationVerified: true, image, framing: 'half_body',
        supportedSlots: ['top'], engine: 'openpose-body25+lip20', warnings: [], keepBackground: data.keep_background } : { detail: 'Ảnh cần thấy rõ hai vai và hông.' };
    } else {
      renderCalls++; active++; peak = Math.max(peak, active);
      receivedGarment = data.garments[0];
      if (hold) await new Promise(resolve => releases.push(resolve));
      status = renderStatus;
      result = status === 200 ? { success: true, image: wrongSize ? uri(await sharp(png).resize(96, 128).png().toBuffer()) : uri(output),
        engine: wrongEngine ? 'gateway-2d-fallback' : engine, modelVersion: wrongVersion ? 'unexpected' : version,
        framing: 'half_body', warnings: ['Ảnh tham khảo.'] } : { detail: 'Checkpoint chưa sẵn sàng.' };
      active--;
    }
    res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(result));
  });
  ai.listen(0, '127.0.0.1'); await once(ai, 'listening');
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${ai.address().port}`;
  const { server, store } = await createApp({ file: ':memory:', demo: false });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    hold = false; for (const release of releases.splice(0)) release();
    for (let i = 0; i < 200 && (await store.get("SELECT count(*) AS n FROM jobs WHERE status IN ('queued','processing')")).n; i++) await pause(10);
    await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => ai.close(resolve));
    await store.close();
    for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name]; }
  });
  function client() {
    let cookie = '';
    return async (path, body, method = body === undefined ? 'GET' : 'POST') => {
      const res = await fetch(base + '/api' + path, { method,
        headers: { Cookie: cookie, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
      return { status: res.status, data: res.headers.get('content-type')?.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
    };
  }
  const a = client(), b = client();
  const payload = { personImage: image, framing: 'half_body', items: [{ id: 'rose-knit' }] };
  async function complete(request, queued) {
    let job = queued.data;
    for (let i = 0; i < 250 && ['queued', 'processing'].includes(job.status); i++) {
      await pause(10); job = (await request('/jobs/' + job.jobId)).data;
    }
    return job;
  }

  await t.test('Chuẩn hóa ảnh hợp lệ và chuyển tiếp tùy chọn nền ảnh', async () => {
    const response = await a('/ai/validate-and-matting', { image, keepBackground: false, preferredFraming: 'half_body' });
    assert.equal(response.status, 200); assert.equal(response.data.validationVerified, true);
    assert.equal(receivedPrepare.keep_background, false); assert.equal(receivedPrepare.preferred_framing, 'half_body');
    assert.deepEqual(response.data.supportedSlots, ['top']);
    prepareStatus = 422;
    assert.equal((await a('/ai/validate-and-matting', { image, keepBackground: true })).status, 422);
    prepareStatus = 503;
    assert.equal((await a('/ai/validate-and-matting', { image })).status, 503);
    prepareStatus = 200;
  });

  await t.test('Thiếu dịch vụ AI hoặc tài nguyên không được tạo ảnh giả hay báo thành công', async () => {
    ready = false;
    assert.equal((await a('/ai/status')).data.ready, false);
    assert.equal((await a('/ai/try-on', payload)).status, 503);
    const url = process.env.AI_SERVICE_URL; delete process.env.AI_SERVICE_URL;
    assert.equal((await a('/ai/validate-and-matting', { image })).status, 503);
    assert.equal((await a('/ai/try-on', payload)).status, 503);
    process.env.AI_SERVICE_URL = url; ready = true;
    assert.equal((await store.get('SELECT count(*) AS n FROM jobs')).n, 0);
  });

  await t.test('Từ chối số lượng món không hợp lệ, danh mục/đường dẫn/ảnh giả mạo trước khi suy luận', async () => {
    const count = renderCalls;
    for (const items of [[], [{ id: 'rose-knit' }, { id: 'sage-tee' }, { id: 'blue-jeans' }, { id: 'black-trouser' }]]) {
      assert.equal((await a('/ai/try-on', { ...payload, items })).status, 422);
    }
    assert.equal((await a('/ai/try-on', { ...payload, framing: 'portrait_upper' })).status, 422);
    for (const item of [null, {}, { id: 'unknown' }, { id: 'rose-knit', garmentImage: '/images/garments/../../../../package.json' }]) {
      assert.equal((await a('/ai/try-on', { ...payload, items: [item] })).status, 400);
    }
    // Client riêng để không chạm giới hạn 25 lượt/phút của client a dùng ở các test sau.
    const c = client();
    for (const garmentImage of ['/images/garments/olive-dress.png', 123, {}]) {
      const res = await c('/ai/try-on', { ...payload, items: [{ id: 'rose-knit', garmentImage }] });
      assert.equal(res.status, 400); assert.equal(res.data.code, 'INVALID_TRYON');
    }
    assert.equal((await a('/ai/try-on', { ...payload, personImage: 'broken' })).status, 400);
    assert.equal(renderCalls, count);
  });

  let first;
  await t.test('Trả 202 ngay lập tức, tái sử dụng yêu cầu trùng và tuần tự hóa tác vụ GPU giữa các chủ sở hữu', async () => {
    await b('/ai/status');
    hold = true;
    const responses = await Promise.all([a('/ai/try-on', payload), a('/ai/try-on', payload), a('/ai/try-on', payload)]);
    first = responses[0];
    assert.ok(responses.every(response => response.status === 202));
    assert.equal(new Set(responses.map(response => response.data.jobId)).size, 1);
    for (let i = 0; i < 100 && releases.length === 0; i++) await pause(10);
    assert.equal((await b('/jobs/' + first.data.jobId)).status, 404);
    assert.equal((await a('/try-ons/' + first.data.jobId, {}, 'PATCH')).status, 404);
    const second = await b('/ai/try-on', payload);
    assert.equal(second.status, 202); assert.notEqual(second.data.jobId, first.data.jobId);
    assert.equal(releases.length, 1);
    hold = false; releases.shift()();
    const result = await complete(a, first), other = await complete(b, second);
    assert.equal(result.status, 'completed'); assert.equal(other.status, 'completed'); assert.equal(peak, 1);
    assert.equal(receivedGarment.slot, 'top'); assert.match(receivedGarment.garment_image, /^data:image\/png;base64,/);
    assert.equal(receivedGarment.garmentImage, undefined);
    assert.equal(result.engine, 'catvton'); assert.deepEqual(result.warnings, ['Ảnh tham khảo.']);
    assert.deepEqual((await a(result.imageUrl.slice(4))).data, output);
    assert.deepEqual((await a(result.sourceImageUrl.slice(4))).data, png);
    assert.equal((await b(result.sourceImageUrl.slice(4))).status, 404);
  });

  await t.test('Cache bao gồm phiên bản model và nội dung trang phục; lưu/khôi phục ảnh gốc đúng TTL', async () => {
    const count = renderCalls;
    const cached = await a('/ai/try-on', payload);
    assert.equal(cached.status, 200); assert.equal(cached.data.cached, true); assert.equal(cached.data.jobId, first.data.jobId);
    assert.equal(renderCalls, count);
    const saved = await a('/try-ons/' + first.data.jobId, {}, 'PATCH');
    assert.equal(saved.data.saved, true);
    const history = await a('/try-ons'); assert.equal(history.data.items[0].sourceImageUrl, saved.data.sourceImageUrl);
    const row = await store.get('SELECT * FROM jobs WHERE id=?', first.data.jobId);
    const source = await store.get('SELECT * FROM media WHERE id=?', JSON.parse(row.payload).sourceImageId);
    assert.equal(source.expires, row.expires);
    const refreshed = await a('/ai/try-on', { ...payload, forceRefresh: true });
    assert.notEqual(refreshed.data.jobId, first.data.jobId); assert.equal((await complete(a, refreshed)).status, 'completed');
    version = 'pretrained-2';
    const changed = await a('/ai/try-on', payload);
    assert.notEqual(changed.data.jobId, refreshed.data.jobId); assert.equal((await complete(a, changed)).modelVersion, version);
    const custom = await a('/ai/try-on', { ...payload, items: [{ id: 'rose-knit', garmentImage: image }] });
    assert.notEqual(custom.data.jobId, changed.data.jobId); await complete(a, custom);
  });

  await t.test('Đơn hàng chỉ gắn kết quả thử đồ AI của đúng chủ sở hữu và đúng sản phẩm đã thử (Thử đồ -> Giỏ -> Đặt hàng)', async () => {
    const shippingInfo = { fullName: 'An Đức Minh Trí', phone: '0901234567', address: '1 Đại Cồ Việt, Hà Nội' };
    const order = async (request, items, tryOnJobId) => {
      for (const productId of items) {
        assert.equal((await request('/cart/items', { productId, size: 'M' })).status, 200);
      }
      return request('/orders', { shippingInfo, paymentMethod: 'cod', tryOnJobId });
    };
    const linked = await order(a, ['rose-knit', 'black-trouser'], first.data.jobId);
    assert.equal(linked.status, 201);
    assert.equal(linked.data.order.tryOnJobId, first.data.jobId);
    assert.equal(linked.data.cart.count, 0);
    const listed = await a('/orders');
    assert.equal(listed.data.items[0].tryOnJobId, first.data.jobId);
    // Lượt thử của người khác, lượt thử không chứa món nào trong đơn, hoặc mã không tồn tại: đơn vẫn tạo nhưng không gắn.
    assert.equal((await order(b, ['rose-knit'], first.data.jobId)).data.order.tryOnJobId, null);
    assert.equal((await order(a, ['black-trouser'], first.data.jobId)).data.order.tryOnJobId, null);
    assert.equal((await order(a, ['rose-knit'], 'missing-job')).data.order.tryOnJobId, null);
    for (const bad of [123, '', 'x'.repeat(101)]) {
      const res = await order(a, ['rose-knit'], bad);
      assert.equal(res.status, 422); assert.equal(res.data.code, 'INVALID_ORDER');
      await a('/cart/items', { productId: 'rose-knit', size: 'M', quantity: 0 }, 'DELETE');
    }
  });

  await t.test('Lỗi dịch vụ, sai engine/phiên bản hoặc ảnh đầu ra lỗi sẽ đánh dấu thất bại không fallback', async () => {
    const c = client();
    renderStatus = 503;
    let job = await complete(c, await c('/ai/try-on', { ...payload, forceRefresh: true }));
    assert.equal(job.status, 'failed'); assert.equal(job.imageUrl, null); assert.equal(job.errorCode, 'VTON_UNAVAILABLE');
    renderStatus = 200;
    for (const mode of ['engine', 'version', 'size']) {
      wrongEngine = mode === 'engine'; wrongVersion = mode === 'version'; wrongSize = mode === 'size';
      job = await complete(c, await c('/ai/try-on', { ...payload, forceRefresh: true }));
      assert.equal(job.status, 'failed'); assert.equal(job.imageUrl, null);
    }
    wrongEngine = wrongVersion = wrongSize = false;
  });

  await t.test('Giới hạn hàng đợi và định mức từ chối tác vụ mới mà không tạo ảnh rác', async () => {
    const c = client();
    process.env.AI_MAX_QUEUE = '1'; hold = true;
    const waiting = await c('/ai/try-on', { ...payload, forceRefresh: true });
    for (let i = 0; i < 100 && releases.length === 0; i++) await pause(10);
    const count = (await store.get('SELECT count(*) AS n FROM media')).n;
    assert.equal((await b('/ai/try-on', { ...payload, forceRefresh: true })).status, 429);
    assert.equal((await store.get('SELECT count(*) AS n FROM media')).n, count);
    hold = false; releases.shift()(); await complete(c, waiting);
    process.env.AI_MAX_QUEUE = '16'; process.env.AI_DAILY_LIMIT = '1';
    const before = (await store.get('SELECT count(*) AS n FROM media')).n;
    assert.equal((await c('/ai/try-on', { ...payload, forceRefresh: true })).status, 429);
    assert.equal((await store.get('SELECT count(*) AS n FROM media')).n, before);
  });

  await t.test('Khách đăng ký tài khoản sẽ chuyển toàn bộ ảnh gốc và kết quả thử đồ đã lưu sang tài khoản mới', async () => {
    const registered = await a('/auth/register', { name: 'Viton tester', email: 'viton-transfer@example.com', password: 'PhotoTest2026!' });
    assert.equal(registered.status, 201);
    const history = await a('/try-ons');
    const saved = history.data.items.find(item => item.jobId === first.data.jobId);
    assert.ok(saved);
    assert.deepEqual((await a(saved.sourceImageUrl.slice(4))).data, png);
    assert.deepEqual((await a(saved.imageUrl.slice(4))).data, output);
    assert.equal((await b(saved.sourceImageUrl.slice(4))).status, 404);
    const row = await store.get('SELECT * FROM jobs WHERE id=?', saved.jobId);
    const media = await store.get('SELECT * FROM media WHERE id=?', JSON.parse(row.payload).sourceImageId);
    assert.equal(media.owner, row.owner); assert.ok(Math.abs(media.expires - row.expires) < 1000);
  });

  await t.test('Chấp nhận engine HR-VITON với cùng hợp đồng thử một áo', async () => {
    process.env.AI_DAILY_LIMIT = '99999';
    engine = 'hr-viton'; version = 'hrviton-gen2';
    const d = client();
    assert.equal((await d('/ai/status')).data.ready, true);
    assert.equal((await d('/ai/try-on', { ...payload, items: [{ id: 'olive-dress' }] })).status, 422);
    const job = await complete(d, await d('/ai/try-on', payload));
    assert.equal(job.status, 'completed'); assert.equal(job.engine, 'hr-viton');
    engine = 'catvton'; version = 'pretrained-1';
  });

  await t.test('Phòng thử đồ gửi ảnh sản phẩm mới đăng cho dịch vụ AI', async () => {
    const customId = 'linen-dress-ai-test';
    const rootDir = fileURLToPath(new URL('../', import.meta.url));
    const garmentPath = resolve(rootDir, 'frontend/public/images/garments', `${customId}.png`);
    t.after(async () => {
      unregisterProduct(customId);
      await rm(garmentPath, { force: true });
    });
    await mkdir(resolve(rootDir, 'frontend/public/images/garments'), { recursive: true });
    await writeFile(garmentPath, png);
    const product = registerProduct({
      id: customId, name: 'Đầm linen', category: 'dresses', cut: 'dress', price: 485000, color: 'Nâu',
      stock: { L: 2 }, image: `/images/products/${customId}.webp`, garmentImage: `/images/garments/${customId}.png`,
    });
    await store.createProduct(product);
    const buyer = client();
    const items = [{ id: product.id, garmentImage: product.garmentImage }];
    const queued = await buyer('/ai/try-on', { ...payload, items });
    assert.equal(queued.status, 202);
    assert.equal((await complete(buyer, queued)).status, 'completed');
    assert.equal(receivedGarment.id, product.id);
    assert.equal(receivedGarment.slot, 'dress');
    assert.equal(receivedGarment.garment_image, image);
  });
});

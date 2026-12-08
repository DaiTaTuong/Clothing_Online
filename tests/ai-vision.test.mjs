import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';

test('VITON-HD photo jobs: preparation, isolation, serialization, cache and explicit failures', async t => {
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
  let wrongEngine = false, wrongVersion = false, wrongSize = false, engine = 'viton-hd';
  let hold = false;
  const releases = [];
  const ai = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const data = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    let status = 200, result;
    if (req.url === '/health') {
      result = { ready, preprocessingReady: ready, engine, modelVersion: version,
        preprocessingVersion: 'body25-lip20-v1', capabilities: { supportedSlots: ['top'], maxGarments: 1 } };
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

  await t.test('prepares a verified photo and forwards background choice', async () => {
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

  await t.test('missing service/assets cannot produce a demo or a successful AI image', async () => {
    ready = false;
    assert.equal((await a('/ai/status')).data.ready, false);
    assert.equal((await a('/ai/try-on', payload)).status, 503);
    const url = process.env.AI_SERVICE_URL; delete process.env.AI_SERVICE_URL;
    assert.equal((await a('/ai/validate-and-matting', { image })).status, 503);
    assert.equal((await a('/ai/try-on', payload)).status, 503);
    process.env.AI_SERVICE_URL = url; ready = true;
    assert.equal((await store.get('SELECT count(*) AS n FROM jobs')).n, 0);
  });

  await t.test('rejects unsupported items, forged categories, paths and images before inference', async () => {
    const count = renderCalls;
    for (const items of [[], [{ id: 'blue-jeans', category: 'tops', slot: 'top' }], [{ id: 'navy-blazer' }], [{ id: 'olive-dress' }], [{ id: 'rose-knit' }, { id: 'sage-tee' }]]) {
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
  await t.test('returns 202 immediately, reuses concurrent requests and serializes GPU jobs across owners', async () => {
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
    assert.equal(result.engine, 'viton-hd'); assert.deepEqual(result.warnings, ['Ảnh tham khảo.']);
    assert.deepEqual((await a(result.imageUrl.slice(4))).data, output);
    assert.deepEqual((await a(result.sourceImageUrl.slice(4))).data, png);
    assert.equal((await b(result.sourceImageUrl.slice(4))).status, 404);
  });

  await t.test('cache includes model and garment contents; saves and restores source with matching TTL', async () => {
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

  await t.test('order links the AI try-on only for its owner and tried products (Try-on -> Cart -> Checkout)', async () => {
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

  await t.test('service errors, wrong engine/version and invalid output fail jobs without fallback', async () => {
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

  await t.test('queue limits and quotas reject new work without creating orphan media', async () => {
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

  await t.test('registering a guest transfers saved source and result to the account', async () => {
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

  await t.test('accepts the HR-VITON engine with the same one-top contract', async () => {
    process.env.AI_DAILY_LIMIT = '99999';
    engine = 'hr-viton'; version = 'hrviton-gen2';
    const d = client();
    assert.equal((await d('/ai/status')).data.ready, true);
    assert.equal((await d('/ai/try-on', { ...payload, items: [{ id: 'olive-dress' }] })).status, 422);
    const job = await complete(d, await d('/ai/try-on', payload));
    assert.equal(job.status, 'completed'); assert.equal(job.engine, 'hr-viton');
    engine = 'viton-hd'; version = 'pretrained-1';
  });
});

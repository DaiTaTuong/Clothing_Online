import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';

test('Tuần 14 — Thành: AI Vision gateway contract and cache', async t => {
  const previous = { AI_SERVICE_URL: process.env.AI_SERVICE_URL, GEMINI_API_KEY: process.env.GEMINI_API_KEY };
  delete process.env.GEMINI_API_KEY;
  let upstreamStatus = 200;
  let upstreamResult;
  let received;
  let calls = 0;
  const upstream = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    received = JSON.parse(Buffer.concat(chunks));
    calls++;
    res.writeHead(upstreamStatus, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(upstreamResult));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${upstream.address().port}`;
  const { server, store } = await createApp({ file: ':memory:', demo: false });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await Promise.all([new Promise(r => server.close(r)), new Promise(r => upstream.close(r))]);
    await store.close();
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const png = await sharp({ create: { width: 240, height: 320, channels: 3, background: '#999999' } }).png().toBuffer();
  const image = `data:image/png;base64,${png.toString('base64')}`;
  const payload = { personImage: image, items: [{ id: 'rose-knit' }], method: 'lora' };
  function client() {
    let cookie = '';
    return async (path, body) => {
      const res = await fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body) });
      if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
      return { status: res.status, data: await res.json() };
    };
  }
  const validate = '/api/ai/validate-and-matting', tryon = '/api/ai/try-on';
  await t.test('proxy accepts a verified image and forwards preferred framing', async () => {
    upstreamResult = { success: true, image, framing: 'half_body', supportedSlots: ['top', 'outer'], validationVerified: true };
    const res = await client()(validate, { image, preferredFraming: 'half_body' });
    assert.equal(res.status, 200);
    assert.equal(res.data.validationVerified, true);
    assert.equal(received.preferred_framing, 'half_body');
    assert.equal(received.keep_background, false);
  });
  await t.test('proxy forwards keepBackground without bypassing image validation', async () => {
    upstreamResult = { success: true, image, framing: 'half_body', keepBackground: true, validationVerified: true, engine: 'yolov8-pose+keep-bg', warnings: [] };
    const res = await client()(validate, { image, keepBackground: true });
    assert.equal(received.keep_background, true);
    assert.equal(res.data.keepBackground, true);
    assert.equal(res.data.validationVerified, true);
    upstreamStatus = 400;
    upstreamResult = { detail: 'Chưa nhận diện rõ khuôn mặt.' };
    const bad = await client()(validate, { image, keepBackground: true });
    assert.equal(bad.status, 400);
    assert.equal(bad.data.code, 'AI_VALIDATION_ERROR');
  });
  for (const message of ['Ảnh có nhiều hơn 1 người.', 'Chưa nhận diện rõ khuôn mặt.']) {
    await t.test(`preserves 400: ${message}`, async () => {
      upstreamStatus = 400;
      upstreamResult = { detail: message };
      const res = await client()(validate, { image });
      assert.equal(res.status, 400);
      assert.equal(res.data.code, 'AI_VALIDATION_ERROR');
      assert.equal(res.data.message, message);
      assert.ok(res.data.requestId);
    });
  }
  await t.test('legacy success:false validation cannot fall through to Sharp', async () => {
    upstreamStatus = 200;
    upstreamResult = { success: false, error: 'Ảnh quá tối.' };
    assert.equal((await client()(validate, { image })).status, 400);
  });
  await t.test('service failure returns 503 for validation', async () => {
    upstreamStatus = 500;
    upstreamResult = { detail: 'internal error' };
    const res = await client()(validate, { image });
    assert.equal(res.status, 503);
    assert.equal(res.data.code, 'AI_UNAVAILABLE');
  });
  await t.test('offline demo explicitly says validation is unverified', async () => {
    const url = process.env.AI_SERVICE_URL;
    delete process.env.AI_SERVICE_URL;
    const res = await client()(validate, { image });
    process.env.AI_SERVICE_URL = url;
    assert.equal(res.status, 200);
    assert.equal(res.data.validationVerified, false);
    assert.ok(res.data.warnings.length);
    const meta = await sharp(Buffer.from(res.data.image.split(',')[1], 'base64')).metadata();
    assert.equal(meta.width, 768);
    assert.equal(meta.height, 1024);
  });
  await t.test('offline keepBackground retains pixels and stays unverified', async () => {
    const url = process.env.AI_SERVICE_URL;
    delete process.env.AI_SERVICE_URL;
    try {
      const res = await client()(validate, { image, keepBackground: true });
      assert.equal(res.status, 200);
      assert.equal(res.data.keepBackground, true);
      assert.equal(res.data.engine, 'gateway-sharp-keep-bg');
      assert.equal(res.data.validationVerified, false);
      assert.ok(res.data.warnings.length);
      const { data, info } = await sharp(Buffer.from(res.data.image.split(',')[1], 'base64')).raw().toBuffer({ resolveWithObject: true });
      const center = ((Math.floor(info.height / 2) * info.width) + Math.floor(info.width / 2)) * info.channels;
      assert.deepEqual([...data.subarray(center, center + 3)], [153, 153, 153]);
    } finally {
      process.env.AI_SERVICE_URL = url;
    }
  });
  await t.test('try-on: cache hit, force refresh, image content and owner isolation', async () => {
    upstreamStatus = 200;
    upstreamResult = { success: true, image, engine: 'mock-pose-guided', warnings: [] };
    const request = client();
    const first = await request(tryon, payload);
    assert.equal(first.status, 200);
    assert.equal(first.data.cached, false);
    const count = calls;
    const second = await request(tryon, payload);
    assert.equal(second.data.cached, true);
    assert.equal(second.data.jobId, first.data.jobId);
    assert.equal(calls, count);
    assert.equal((await request(tryon, { ...payload, forceRefresh: true })).data.cached, false);
    const custom = { ...payload, items: [{ id: 'rose-knit', garmentImage: image }] };
    assert.equal((await request(tryon, custom)).data.cached, false);
    const changedImage = `data:image/png;base64,${(await sharp(png).negate().png().toBuffer()).toString('base64')}`;
    assert.equal((await request(tryon, { ...custom, items: [{ id: 'rose-knit', garmentImage: changedImage }] })).data.cached, false);
    assert.equal((await client()(tryon, payload)).data.cached, false);
  });
  await t.test('half body excludes dress and bottom in proxy and history', async () => {
    const res = await client()(tryon, { ...payload, framing: 'half_body', items: [{ id: 'olive-dress' }, { id: 'navy-blazer' }] });
    assert.equal(res.status, 200);
    assert.equal(res.data.warnings.length, 1);
    assert.deepEqual(received.garments.map(g => g.id), ['navy-blazer']);
    const row = await store.get('SELECT payload FROM jobs WHERE id=?', res.data.jobId);
    assert.deepEqual(JSON.parse(row.payload).productIds, ['navy-blazer']);
  });
  await t.test('catalog item slot cannot be spoofed to bypass framing', async () => {
    const before = calls;
    const res = await client()(tryon, { ...payload, framing: 'half_body', items: [{ id: 'olive-dress', slot: 'top', category: 'tops' }] });
    assert.equal(res.status, 400);
    assert.equal(res.data.code, 'INVALID_TRYON');
    assert.equal(calls, before);
    const borrowed = await client()(tryon, { ...payload, framing: 'half_body', items: [{ id: 'sage-tee', garmentImage: '/images/garments/olive-dress.png' }] });
    assert.equal(borrowed.status, 400);
    assert.equal(borrowed.data.code, 'INVALID_TRYON');
    for (const garmentImage of [123, { path: '/images/garments/sage-tee.png' }]) {
      const malformed = await client()(tryon, { ...payload, framing: 'half_body', items: [{ id: 'sage-tee', garmentImage }] });
      assert.equal(malformed.status, 400);
      assert.equal(malformed.data.code, 'INVALID_TRYON');
    }
    assert.equal(calls, before);
  });
  await t.test('cache retains service framing and fallback warnings', async () => {
    upstreamResult = { success: true, image, engine: 'pose-face-guided-2d', framing: 'portrait_upper', warnings: ['Đang dùng 2D dự phòng.', 'Đã bỏ qua quần.'] };
    const request = client();
    const input = { ...payload, items: [{ id: 'rose-knit' }, { id: 'blue-jeans' }] };
    const first = await request(tryon, input);
    const cached = await request(tryon, input);
    assert.equal(first.data.framing, 'portrait_upper');
    assert.equal(cached.data.cached, true);
    assert.equal(cached.data.framing, first.data.framing);
    assert.deepEqual(cached.data.warnings, first.data.warnings);
    const row = await store.get('SELECT payload FROM jobs WHERE id=?', first.data.jobId);
    assert.deepEqual(JSON.parse(row.payload).productIds, ['rose-knit']);
  });
  await t.test('all items incompatible with framing returns 400', async () => {
    const before = calls;
    const res = await client()(tryon, { ...payload, framing: 'portrait_upper', items: [{ id: 'blue-jeans' }] });
    assert.equal(res.status, 400);
    assert.equal(res.data.code, 'INVALID_TRYON');
    assert.equal(calls, before);
  });
  await t.test('try-on preserves upstream image rejection', async () => {
    upstreamStatus = 400;
    upstreamResult = { detail: 'Ảnh thiếu mặt.' };
    const res = await client()(tryon, payload);
    assert.equal(res.status, 400);
    assert.equal(res.data.message, 'Ảnh thiếu mặt.');
  });
  await t.test('try-on uses 2D fallback when service fails', async () => {
    upstreamStatus = 503;
    upstreamResult = { detail: 'unavailable' };
    const res = await client()(tryon, payload);
    assert.equal(res.status, 200);
    assert.equal(res.data.engine, 'gateway-2d-fallback');
  });
  await t.test('malformed image/items/path return 400', async () => {
    for (const bad of [null, {}, 'x', { id: 'x', slot: 'unknown' }, { id: 'x', garmentImage: '/images/garments/../../../../package.json' }]) {
      assert.equal((await client()(tryon, { ...payload, items: [bad] })).status, 400);
    }
    assert.equal((await client()(tryon, { ...payload, personImage: 'broken' })).status, 400);
    assert.equal((await client()(validate, { image: 'broken' })).status, 400);
  });
});

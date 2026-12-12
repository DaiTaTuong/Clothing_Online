import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { inferTryOn, modelStatus, modelTimeout, serviceRequest } from '../backend/src/modules/tryon/client.mjs';

// Gateway -> AI service: a slow, dead or failing model service must end in a
// clear 4xx/5xx for that request, never a hung connection or a crashed gateway.
test('Gateway AI: timeout, mất kết nối và lỗi từ AI service trả mã lỗi rõ ràng, gateway vẫn phục vụ tiếp', async t => {
  const previous = { url: process.env.AI_SERVICE_URL, timeout: process.env.AI_TRYON_TIMEOUT_MS };
  const pending = new Set();
  let reply = () => ({ status: 200, body: { success: true } });
  const ai = createServer(async (req, res) => {
    for await (const chunk of req) void chunk;
    const { status, body, hang } = reply(req);
    if (hang) { pending.add(res); return; }
    res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body));
  });
  ai.listen(0, '127.0.0.1'); await once(ai, 'listening');
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${ai.address().port}/`;
  t.after(async () => {
    for (const res of pending) res.destroy();
    ai.closeAllConnections?.();
    await new Promise(resolve => ai.close(resolve));
    for (const [name, value] of [['AI_SERVICE_URL', previous.url], ['AI_TRYON_TIMEOUT_MS', previous.timeout]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });

  await t.test('Thời gian chờ model nằm trong khoảng 30 giây – 15 phút, mặc định 10 phút', () => {
    for (const [value, expected] of [[undefined, 600000], ['1000', 30000], ['45000', 45000], ['99999999', 900000], ['abc', 600000]]) {
      if (value === undefined) delete process.env.AI_TRYON_TIMEOUT_MS; else process.env.AI_TRYON_TIMEOUT_MS = value;
      assert.equal(modelTimeout(), expected, `AI_TRYON_TIMEOUT_MS=${value}`);
    }
    delete process.env.AI_TRYON_TIMEOUT_MS;
  });

  await t.test('AI service treo quá hạn: hủy yêu cầu và trả 503 AI_UNAVAILABLE', async () => {
    reply = () => ({ hang: true });
    const started = Date.now();
    await assert.rejects(serviceRequest('/api/ai/try-on', { person_image: 'x' }, 300),
      error => error.status === 503 && error.code === 'AI_UNAVAILABLE');
    assert.ok(Date.now() - started < 3000, 'request must be aborted near the timeout');
    reply = () => ({ status: 200, body: { success: true, value: 1 } });
    assert.deepEqual(await serviceRequest('/next', {}), { success: true, value: 1 });
  });

  await t.test('Không kết nối được AI service hoặc chưa cấu hình: 503, trạng thái chuyển sang chưa sẵn sàng', async () => {
    const url = process.env.AI_SERVICE_URL, engine = process.env.VTON_ENGINE;
    try {
      process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
      await assert.rejects(serviceRequest('/api/ai/try-on', {}), error => error.status === 503 && error.code === 'AI_UNAVAILABLE');
      delete process.env.VTON_ENGINE;
      const status = await modelStatus();
      assert.equal(status.ready, false); assert.equal(status.configured, true);
      // Offline, the gateway still reports the configured engine: CatVTON unless VTON_ENGINE picks an older one.
      assert.equal(status.engine, 'catvton'); assert.equal(status.lifecycle.stage, 'current');
      assert.deepEqual(status.capabilities, { supportedSlots: ['top', 'outer', 'bottom', 'dress'], maxGarments: 3, faceSwap: false });
      process.env.VTON_ENGINE = 'hr-viton';
      const legacy = await modelStatus();
      assert.equal(legacy.lifecycle.stage, 'legacy');
      assert.deepEqual(legacy.capabilities, { supportedSlots: ['top'], maxGarments: 1, faceSwap: false });
      delete process.env.AI_SERVICE_URL;
      await assert.rejects(serviceRequest('/health'), error => error.status === 503 && error.code === 'AI_UNAVAILABLE');
      assert.equal((await modelStatus()).configured, false);
    } finally {
      process.env.AI_SERVICE_URL = url;
      if (engine === undefined) delete process.env.VTON_ENGINE; else process.env.VTON_ENGINE = engine;
    }
  });

  await t.test('Ảnh nhiều người/thiếu mặt (AI trả 400 hoặc 422) thành 422 AI_VALIDATION_ERROR giữ nguyên lý do', async () => {
    for (const status of [400, 422]) {
      reply = () => ({ status, body: { detail: 'Ảnh phải có đúng một người. Hãy đứng riêng trong khung hình.' } });
      await assert.rejects(serviceRequest('/api/ai/validate-and-matting', {}), error =>
        error.status === 422 && error.code === 'AI_VALIDATION_ERROR' && /đúng một người/.test(error.message));
    }
    reply = () => ({ status: 200, body: { success: false } });
    await assert.rejects(serviceRequest('/api/ai/validate-and-matting', {}), error => error.status === 422);
  });

  await t.test('AI service lỗi 5xx hoặc trả dữ liệu không phải JSON: 503, không lộ chi tiết nội bộ', async () => {
    reply = () => ({ status: 500, body: { detail: { trace: 'C:/models/gen.pth' } } });
    await assert.rejects(serviceRequest('/api/ai/try-on', {}), error =>
      error.status === 503 && error.code === 'VTON_UNAVAILABLE' && !error.message.includes('gen.pth'));
    const html = createServer((req, res) => { res.writeHead(502, { 'Content-Type': 'text/html' }); res.end('<h1>Bad Gateway</h1>'); });
    html.listen(0, '127.0.0.1'); await once(html, 'listening');
    const url = process.env.AI_SERVICE_URL;
    process.env.AI_SERVICE_URL = `http://127.0.0.1:${html.address().port}`;
    try {
      await assert.rejects(serviceRequest('/api/ai/try-on', {}), error => error.status === 503 && error.code === 'AI_UNAVAILABLE');
    } finally {
      process.env.AI_SERVICE_URL = url;
      await new Promise(resolve => html.close(resolve));
    }
  });

  await t.test('Không có fallback ảnh giả: engine lạ hoặc /health sai hợp đồng bị từ chối', async () => {
    reply = () => ({ status: 200, body: { success: true, engine: 'gateway-2d-fallback', modelVersion: 'v1', framing: 'half_body', image: 'x' } });
    await assert.rejects(inferTryOn('data:image/png;base64,AA==', [{ id: 'rose-knit' }], 'v1'), error => error.code === 'VTON_VERSION_MISMATCH');
    reply = () => ({ status: 200, body: { ready: true, engine: 'gemini', modelVersion: 'v1' } });
    const status = await modelStatus();
    assert.equal(status.ready, false);
  });
});

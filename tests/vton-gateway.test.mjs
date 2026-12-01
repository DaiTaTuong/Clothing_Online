import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';

test('CatVTON Gateway preserves model errors, namespaces cache, and saves actual model output', async t => {
  const names = ['AI_SERVICE_URL', 'VTON_ENGINE', 'AI_REQUIRE_MODEL', 'VTON_MODEL_VERSION', 'GEMINI_API_KEY'];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  let status = 422, calls = 0;
  const png = await sharp({ create: { width: 96, height: 128, channels: 3, background: '#dfafba' } }).png().toBuffer();
  const image = 'data:image/png;base64,' + png.toString('base64');
  const ai = createServer(async (req, res) => {
    for await (const chunk of req) { /* consume JSON body */ }
    calls++;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(status === 200 ? { success: true, image, engine: 'catvton-lora-smoke', warnings: ['short experiment'] } : { detail: 'Demo chỉ hỗ trợ một áo.' }));
  });
  ai.listen(0, '127.0.0.1'); await once(ai, 'listening');
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${ai.address().port}`;
  process.env.VTON_ENGINE = 'catvton'; process.env.AI_REQUIRE_MODEL = '1';
  process.env.VTON_MODEL_VERSION = 'test-adapter-1';
  delete process.env.GEMINI_API_KEY;
  const { server, store } = await createApp({ file: ':memory:', demo: false });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await new Promise(resolve => ai.close(resolve)); store.db.close();
    for (const name of names) { if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name]; }
  });
  let cookie = '';
  async function request(body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/ai/try-on`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body),
    });
    if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return { status: response.status, data: await response.json() };
  }
  const payload = { personImage: image, framing: 'half_body', method: 'lora', items: [{ id: 'rose-knit' }] };
  const rejected = await request(payload);
  assert.equal(rejected.status, 422);
  assert.equal(rejected.data.code, 'VTON_UNAVAILABLE');
  assert.match(rejected.data.message, /một áo/);
  assert.equal(store.get('SELECT COUNT(*) AS n FROM jobs').n, 0);
  status = 503;
  assert.equal((await request(payload)).status, 503);
  status = 200;
  const completed = await request(payload);
  assert.equal(completed.status, 200);
  assert.equal(completed.data.engine, 'catvton-lora-smoke');
  assert.equal(completed.data.cached, false);
  assert.ok(completed.data.jobId);
  const calledBeforeCache = calls;
  assert.equal((await request(payload)).data.cached, true);
  assert.equal(calls, calledBeforeCache);
  process.env.VTON_MODEL_VERSION = 'test-adapter-2';
  assert.equal((await request(payload)).data.cached, false);
  assert.equal(calls, calledBeforeCache + 1);
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:1';
  const unavailable = await request({ ...payload, forceRefresh: true });
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.data.code, 'VTON_UNAVAILABLE');
});

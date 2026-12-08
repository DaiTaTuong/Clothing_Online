// Historical CPU/2D smoke demo for commit e556be3, before the async VITON merge.
// Current VITON jobs use scripts/browser-viton-smoke.mjs; this preserves the old evidence recipe.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, relative, sep } from 'node:path';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';

process.env.AI_SERVICE_URL ||= 'http://127.0.0.1:5001';
// The smoke run stays on the local service, even if Gemini is configured elsewhere.
delete process.env.GEMINI_API_KEY;
const health = await fetch(`${process.env.AI_SERVICE_URL}/health`).then(r => {
  assert.equal(r.status, 200, 'AI service health');
  return r.json();
});
const output = resolve(process.argv[3] || '.runtime/qa/vision');
const source = resolve(process.argv[2] || 'dataset/test/person/0213.jpg');
await mkdir(output, { recursive: true });
const bytes = await readFile(source);
const { server, store } = await createApp({ file: ':memory:', demo: false });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
let cookie = '';
async function request(path, payload, method = 'POST', expectedStatus = 200) {
  const res = await fetch(origin + path, {
    method,
    headers: { Cookie: cookie, ...(payload ? { 'Content-Type': 'application/json' } : {}) },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  if (res.headers.get('set-cookie')) cookie = res.headers.get('set-cookie').split(';')[0];
  const data = await res.json();
  assert.equal(res.status, expectedStatus, `${path}: ${JSON.stringify(data).slice(0, 500)}`);
  return data;
}
const summarize = ({ image, ...rest }) => rest;
try {
  const step1 = await request('/api/ai/validate-and-matting', { image: `data:image/jpeg;base64,${bytes.toString('base64')}`, preferredFraming: 'auto' });
  assert.equal(step1.validationVerified, true);
  const payload = { personImage: step1.image, framing: step1.framing, items: [{ id: 'rose-knit' }, { id: 'navy-blazer' }], method: 'lora' };
  const first = await request('/api/ai/try-on', payload);
  assert.equal(first.cached, false);
  const second = await request('/api/ai/try-on', payload);
  assert.equal(second.cached, true);
  assert.equal(second.jobId, first.jobId);
  assert.equal(second.image, first.image);
  const saved = await request(`/api/try-ons/${first.jobId}`, {}, 'PATCH');
  assert.equal(saved.saved, true);
  const history = await request('/api/try-ons', undefined, 'GET');
  assert.ok(history.items.some(item => item.jobId === first.jobId));
  const tile = await sharp(bytes).resize(320, 480, { fit: 'contain', background: 'white' }).png().toBuffer();
  const multiple = await sharp({ create: { width: 640, height: 480, channels: 3, background: 'white' } }).composite([{ input: tile, left: 0, top: 0 }, { input: tile, left: 320, top: 0 }]).png().toBuffer();
  const multiplePeopleError = await request('/api/ai/validate-and-matting', { image: `data:image/png;base64,${multiple.toString('base64')}` }, 'POST', 400);
  assert.match(multiplePeopleError.message, /1 người|một người/);
  const metadata = await sharp(bytes).metadata();
  const top = Math.floor(metadata.height * 0.4);
  const noFace = await sharp(bytes).extract({ left: 0, top, width: metadata.width, height: metadata.height - top }).png().toBuffer();
  const missingFaceError = await request('/api/ai/validate-and-matting', { image: `data:image/png;base64,${noFace.toString('base64')}` }, 'POST', 400);
  assert.match(missingFaceError.message, /khuôn mặt|Không phát hiện người/);
  await writeFile(resolve(output, 'before.png'), Buffer.from(step1.image.split(',')[1], 'base64'));
  await writeFile(resolve(output, 'after.png'), Buffer.from(first.image.split(',')[1], 'base64'));
  await writeFile(resolve(output, 'pairs.json'), JSON.stringify([{ id: 'cpu-demo-0213', before: 'before.png', prediction: 'after.png', engine: first.engine, caption: 'A person wearing a pink knit top and a navy blazer' }], null, 2) + '\n');
  const report = { source: relative(process.cwd(), source).split(sep).join('/'), health, step1: summarize(step1), first: summarize(first), second: summarize(second), saved, history, multiplePeopleError, missingFaceError, assertions: 'passed' };
  await writeFile(resolve(output, 'smoke.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} finally {
  await new Promise(r => server.close(r));
  await store.close();
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { inferTryOn, modelStatus, preparePhoto, serviceRequest } from '../backend/src/modules/tryon/client.mjs';

// Deployment on Vercel with the AI service on a local GPU behind a tunnel (README: "Deploy lên Vercel").
test('Vercel + tunnel: token, render qua job ngắn và job đang chạy ở instance khác', async t => {
  const previous = Object.fromEntries(['AI_SERVICE_URL', 'AI_SERVICE_TOKEN', 'AI_POLL_INTERVAL_MS'].map(k => [k, process.env[k]]));
  const seen = [];
  let handle = () => ({ status: 404, body: {} });
  const ai = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    seen.push({ method: req.method, url: req.url, token: req.headers['x-ai-token'] });
    const { status, body, drop } = handle(req, raw);
    if (drop) { req.socket.destroy(); return; }
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  ai.listen(0, '127.0.0.1');
  await once(ai, 'listening');
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${ai.address().port}`;
  process.env.AI_POLL_INTERVAL_MS = '250';
  t.after(async () => {
    ai.closeAllConnections?.();
    await new Promise(resolve => ai.close(resolve));
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });

  await t.test('Gửi X-AI-Token khi có AI_SERVICE_TOKEN; sai token thành 503 AI_UNAUTHORIZED', async () => {
    process.env.AI_SERVICE_TOKEN = 's3cret';
    handle = req => req.headers['x-ai-token'] === 's3cret'
      ? { status: 200, body: { success: true } }
      : { status: 401, body: { detail: 'Thiếu hoặc sai X-AI-Token.' } };
    assert.deepEqual(await serviceRequest('/health'), { success: true });
    process.env.AI_SERVICE_TOKEN = 'wrong';
    await assert.rejects(serviceRequest('/health'), error => error.status === 503 && error.code === 'AI_UNAUTHORIZED');
    delete process.env.AI_SERVICE_TOKEN;
    seen.length = 0;
    await assert.rejects(serviceRequest('/health'));
    assert.equal(seen[0].token, undefined, 'no token header without AI_SERVICE_TOKEN');
  });

  await t.test('asyncJobs: nộp job rồi hỏi kết quả, không request nào giữ kết nối suốt lúc render', async () => {
    const png = (await sharp({ create: { width: 768, height: 1024, channels: 3, background: '#123456' } }).png().toBuffer()).toString('base64');
    let polls = 0;
    handle = req => {
      if (req.url === '/health') return { status: 200, body: { engine: 'catvton', modelVersion: 'v1', ready: true, asyncJobs: true } };
      if (req.method === 'POST' && req.url === '/api/ai/try-on/jobs') return { status: 202, body: { success: true, jobId: 'job-1', status: 'queued' } };
      if (req.url === '/api/ai/jobs/job-1') {
        polls++;
        return polls < 3
          ? { status: 200, body: { success: true, jobId: 'job-1', status: 'running' } }
          : { status: 200, body: { success: true, status: 'completed', engine: 'catvton', modelVersion: 'v1', framing: 'half_body', image: 'data:image/png;base64,' + png, warnings: [] } };
      }
      return { status: 500, body: { detail: 'unexpected ' + req.url } };
    };
    assert.equal((await modelStatus()).asyncJobs, true);
    seen.length = 0;
    const result = await inferTryOn('data:image/png;base64,AA', [{ id: 'rose-knit' }], 'v1', { poll: true });
    assert.equal(result.engine, 'catvton');
    assert.equal(result.buffer.length > 0, true);
    assert.equal(polls, 3);
    assert.deepEqual(seen.map(r => r.url), ['/api/ai/try-on/jobs', ...Array(3).fill('/api/ai/jobs/job-1')]);
  });

  await t.test('Tunnel chập chờn: mất vài lượt hỏi không làm hỏng job, mất liên tục thì báo lỗi', async () => {
    const png = (await sharp({ create: { width: 768, height: 1024, channels: 3, background: '#123456' } }).png().toBuffer()).toString('base64');
    let polls = 0, lostUntil = 2;
    handle = req => {
      if (req.method === 'POST') return { status: 202, body: { success: true, jobId: 'job-3' } };
      if (++polls <= lostUntil) return { drop: true };
      return { status: 200, body: { success: true, status: 'completed', engine: 'catvton', modelVersion: 'v1', framing: 'half_body', image: 'data:image/png;base64,' + png } };
    };
    assert.equal((await inferTryOn('data:image/png;base64,AA', [{}], 'v1', { poll: true })).engine, 'catvton');
    assert.equal(polls, 3);
    polls = 0; lostUntil = Infinity;
    await assert.rejects(inferTryOn('data:image/png;base64,AA', [{}], 'v1', { poll: true }), error => error.code === 'AI_UNAVAILABLE');
    assert.equal(polls, 6);
  });

  await t.test('Lỗi của job (503 có lý do) được giữ nguyên khi hỏi kết quả', async () => {
    handle = req => req.method === 'POST'
      ? { status: 202, body: { success: true, jobId: 'job-2' } }
      : { status: 503, body: { detail: 'CatVTON chưa tạo được kết quả.' } };
    await assert.rejects(inferTryOn('data:image/png;base64,AA', [{}], 'v1', { poll: true }),
      error => error.status === 503 && /CatVTON chưa tạo/.test(error.message));
  });

  await t.test('Bước 1 (kiểm tra ảnh) cũng đi qua job khi AI service hỗ trợ', async () => {
    handle = req => {
      if (req.url === '/health') return { status: 200, body: { engine: 'catvton', modelVersion: 'v1', ready: true, asyncJobs: true } };
      if (req.url === '/api/ai/validate-and-matting/jobs') return { status: 202, body: { success: true, jobId: 'photo' } };
      if (req.url === '/api/ai/jobs/photo') return { status: 200, body: { success: true, status: 'completed', framing: 'half_body' } };
      return { status: 500, body: { detail: 'unexpected ' + req.url } };
    };
    assert.equal((await preparePhoto({ image: 'x' })).framing, 'half_body');
  });

  // serverless is fixed when the module loads, so these run in a child process with VERCEL=1.
  async function onVercel(script) {
    const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', `
      import { createStore } from './backend/src/platform/store.mjs';
      import { createJobs } from './backend/src/modules/tryon/jobs.mjs';
      const store = await createStore(':memory:');
      ${script}
      await store.close();`], { cwd: new URL('..', import.meta.url), env: { ...process.env, VERCEL: '1', AI_JOB_DEADLINE_MS: '' } });
    return JSON.parse(stdout.trim().split('\n').at(-1));
  }

  await t.test('Instance Vercel mới không đánh failed job còn trong hạn; job quá hạn hiện là failed', async () => {
    assert.deepEqual(await onVercel(`
      const add = (id, age, extra) => store.run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?)', id, 'g:1', 'try-on', id, 'processing',
        JSON.stringify({ stage: 'inference', productIds: [], ...extra }), Date.now() - age, Date.now() + 86400000);
      await add('rendering', 400000, { aiJobId: 'a' });
      await add('expired', 1000000, { aiJobId: 'b' });
      await add('never-handed-over', 130000);
      const jobs = await createJobs(store);
      const out = {};
      for (const id of ['rendering', 'expired', 'never-handed-over']) {
        const { status, errorCode } = jobs.view(await jobs.job('g:1', id));
        out[id] = [status, errorCode];
      }
      console.log(JSON.stringify(out));`),
    { rendering: ['processing', null], expired: ['failed', null], 'never-handed-over': ['failed', 'VTON_TIMEOUT'] });
  });

  await t.test('Trên Vercel: nộp job rồi lấy kết quả khi trình duyệt hỏi, ở instance khác, chịu được một lượt mất mạng', async () => {
    const png = (await sharp({ create: { width: 768, height: 1024, channels: 3, background: '#123456' } }).png().toBuffer()).toString('base64');
    let asked = 0;
    handle = req => {
      if (req.url === '/api/ai/try-on/jobs') return { status: 202, body: { success: true, jobId: 'render' } };
      if (req.url !== '/api/ai/jobs/render') return { status: 500, body: { detail: 'unexpected ' + req.url } };
      asked++;
      if (asked === 1) return { status: 200, body: { success: true, status: 'running' } };
      if (asked === 2) return { drop: true };
      return { status: 200, body: { success: true, status: 'completed', engine: 'catvton', modelVersion: 'v1', framing: 'half_body', image: 'data:image/png;base64,' + png } };
    };
    assert.deepEqual(await onVercel(`
      import { submitTryOn } from './backend/src/modules/tryon/client.mjs';
      const a = await createJobs(store);
      const queue = key => a.queueAiTryOn('g:1', key, { id: 'rose-knit' }, Buffer.from('src'), 'v1',
        () => { throw Error('must not wait for the render'); }, { submit: () => submitTryOn('p', [{}]), engine: 'catvton' });
      const { jobId, status } = await queue('k1');
      await a.drain();
      const b = await createJobs(store);
      const seen = [status];
      for (let i = 0; i < 3; i++) seen.push(b.view(await b.refresh('g:1', jobId)).status);
      const done = b.view(await b.refresh('g:1', jobId));
      const image = await b.readMedia('g:1', done.imageUrl.split('/').at(-1));
      // Both polls find the same finished render: only one may store it.
      const second = await queue('k2');
      await a.drain();
      await Promise.all([a.refresh('g:1', second.jobId), b.refresh('g:1', second.jobId)]).catch(() => {});
      const media = await store.all("SELECT id FROM media WHERE kind='try-on'");
      console.log(JSON.stringify({ seen, image: Boolean(image), stored: media.length, other: await b.refresh('g:2', jobId) ?? null }));`),
    { seen: ['queued', 'processing', 'processing', 'completed'], image: true, stored: 2, other: null });
  });
});

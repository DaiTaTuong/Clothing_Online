import { once } from 'node:events';
import { createServer } from 'node:http';
import sharp from 'sharp';
import { createApp } from '../../backend/src/server.mjs';

export async function startTestServer({ demo = true } = {}) {
  const { server, store } = await createApp({ file: ':memory:', demo });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    server,
    store,
    close: async () => {
      await new Promise(resolve => server.close(resolve));
      await store.close();
    },
  };
}

export function createClient(origin) {
  let cookie = '';
  return async (path, method = 'GET', data, extraHeaders = {}) => {
    const res = await fetch(origin + path, {
      method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...extraHeaders,
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const contentType = res.headers.get('content-type') || '';
    let body;
    if (contentType.includes('application/json')) {
      body = await res.json().catch(() => ({}));
    } else if (contentType.includes('image/')) {
      body = Buffer.from(await res.arrayBuffer());
    } else {
      body = await res.text();
    }
    return {
      status: res.status,
      headers: res.headers,
      data: body,
      cookie,
    };
  };
}

export async function makePngDataUrl(width, height, bg = { r: 210, g: 195, b: 185 }) {
  const buf = await sharp({
    create: { width, height, channels: 3, background: bg },
  }).png().toBuffer();
  return 'data:image/png;base64,' + buf.toString('base64');
}

export function makeEmailOfLength(totalLen, suffix = '@e.co') {
  const localLen = totalLen - suffix.length;
  if (localLen < 1) throw new Error('totalLen too small for email');
  return 'a'.repeat(localLen) + suffix;
}

export async function startMockAiServer(handler) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch {}
    await handler(req, res, body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise(resolve => server.close(resolve)),
  };
}

export async function waitForJob(client, jobId, maxTries = 60) {
  for (let i = 0; i < maxTries; i++) {
    const r = await client(`/api/jobs/${jobId}`);
    if (r.status !== 200) return r;
    if (r.data.status === 'completed' || r.data.status === 'failed') return r;
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  throw new Error(`Job ${jobId} did not finish in time`);
}

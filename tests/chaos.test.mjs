import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

async function makePngDataUrl(w, h) {
  const buf = await sharp({ create: { width: w, height: h, channels: 3, background: { r: 210, g: 200, b: 190 } } }).png().toBuffer();
  return 'data:image/png;base64,' + buf.toString('base64');
}

function startAiMock(port = 0, modeRef = { mode: 'ok' }) {
  const srv = createServer((req, res) => {
    if (modeRef.mode === 'unauthorized') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ detail: 'Invalid X-AI-Token' }));
    }
    if (modeRef.mode === '500-html') {
      res.writeHead(500, { 'Content-Type': 'text/html' });
      return res.end('<html><body>Internal Python Traceback</body></html>');
    }
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        ready: true,
        engine: 'catvton',
        modelVersion: 'catvton-chaos-v1',
        preprocessingVersion: 'segformer-v1',
        maxGarments: 3,
        asyncJobs: false,
      }));
    }
    res.writeHead(404);
    res.end();
  });
  return new Promise(resolvePromise => {
    srv.listen(port, '127.0.0.1', () => resolvePromise(srv));
  });
}

test('Chaos Testing (Output-EP & BVA): Dừng thật DB & AI Service — Fail-closed 503, Fault Isolation & Recovery', async t => {
  const prevAiUrl = process.env.AI_SERVICE_URL;
  const prevEngine = process.env.VTON_ENGINE;
  const evidence = {
    generatedAt: new Date().toISOString(),
    scenarios: [],
  };

  t.after(async () => {
    if (prevAiUrl === undefined) delete process.env.AI_SERVICE_URL; else process.env.AI_SERVICE_URL = prevAiUrl;
    if (prevEngine === undefined) delete process.env.VTON_ENGINE; else process.env.VTON_ENGINE = prevEngine;
    const outDir = resolve(ROOT, 'docs/tuan-15/evidence/tests');
    await mkdir(outDir, { recursive: true });
    await writeFile(resolve(outDir, 'chaos-report.json'), JSON.stringify(evidence, null, 2));
  });

  // =========================================================================
  // CHAOS 1: AI Service Shutdown, Fault Isolation & Auto-Recovery (Output-EP)
  // Output EP:
  //   O1: DB up + AI up -> /api/health/ready 200 status='ok'
  //   O2: DB up + AI killed -> /api/health/ready 200 status='degraded', /api/ai/status 200 ready=false,
  //       /api/ai/try-on 503 VTON_UNAVAILABLE (fail-closed), Shop/Cart/Order 200/201 (Fault Isolation)
  //   O3: AI restarted on same port -> auto-recovery to status='ok' + đo MTTR
  // =========================================================================
  await t.test('Chaos 1 [Output-EP]: Dừng thật AI Service -> Fail-closed 503, cô lập lỗi Shop/Cart & tự phục hồi', async () => {
    const modeRef = { mode: 'ok' };
    let aiServer = await startAiMock(0, modeRef);
    const aiPort = aiServer.address().port;
    process.env.AI_SERVICE_URL = `http://127.0.0.1:${aiPort}`;
    process.env.VTON_ENGINE = 'catvton';

    const { server, store } = await createApp({ file: ':memory:', demo: true });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;

    try {
      // O1: Healthy (DB up + AI up)
      const rOk = await (await fetch(`${base}/api/health/ready`)).json();
      assert.equal(rOk.status, 'ok');
      assert.equal(rOk.dependencies.db.status, 'ok');
      assert.equal(rOk.dependencies.ai.status, 'ok');

      // INJECT FAULT: Stop AI Service process completely
      await new Promise(r => aiServer.close(r));
      aiServer = null;

      // O2a: Readiness degrades gracefully (200 degraded, db ok, ai down)
      const readyRes = await fetch(`${base}/api/health/ready`);
      const readyJson = await readyRes.json();
      assert.equal(readyRes.status, 200);
      assert.equal(readyJson.status, 'degraded');
      assert.equal(readyJson.dependencies.ai.status, 'down');
      assert.equal(readyJson.dependencies.ai.ready, false);

      // O2b: /api/ai/status returns 200 { ready: false } (never 500)
      const aiStatusRes = await fetch(`${base}/api/ai/status`);
      const aiStatus = await aiStatusRes.json();
      assert.equal(aiStatusRes.status, 200);
      assert.equal(aiStatus.ready, false);

      // O2c: /api/ai/try-on fails closed with 503 VTON_UNAVAILABLE (no fake fallback)
      const personImg = await makePngDataUrl(768, 1024);
      const tryRes = await fetch(`${base}/api/ai/try-on`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ personImage: personImg, items: [{ id: 'rose-knit' }] }),
      });
      const tryJson = await tryRes.json();
      assert.equal(tryRes.status, 503);
      assert.equal(tryJson.code, 'VTON_UNAVAILABLE');

      // O2d: Fault Isolation — Shop & Cart still 100% operational while AI is dead
      const prodRes = await fetch(`${base}/api/products?limit=5`);
      assert.equal(prodRes.status, 200);
      const cartRes = await fetch(`${base}/api/cart/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId: 'rose-knit', size: 'M', quantity: 1 }),
      });
      assert.equal(cartRes.status, 200);

      // O3: RECOVERY — Restart AI server on same port and measure MTTR
      const t0 = Date.now();
      aiServer = await startAiMock(aiPort, modeRef);
      const recRes = await fetch(`${base}/api/health/ready`);
      const recJson = await recRes.json();
      const mttrMs = Date.now() - t0;
      assert.equal(recRes.status, 200);
      assert.equal(recJson.status, 'ok');
      assert.equal(recJson.dependencies.ai.status, 'ok');

      // BVA Fault Modes: AI returns 401 (bad token) & 500 HTML (no stack leak)
      modeRef.mode = 'unauthorized';
      const unauthStatus = await (await fetch(`${base}/api/ai/status`)).json();
      assert.equal(unauthStatus.ready, false);

      modeRef.mode = '500-html';
      const html500 = await fetch(`${base}/api/ai/try-on`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ personImage: personImg, items: [{ id: 'rose-knit' }] }),
      });
      const html500Json = await html500.json();
      assert.equal(html500.status, 503);
      assert.ok(!String(html500Json.message || '').includes('Traceback'), 'Không được rò rỉ stack trace nội bộ');

      evidence.scenarios.push({
        name: 'AI Service Shutdown, Fault Isolation & Recovery',
        failClosedStatus: tryRes.status,
        failClosedCode: tryJson.code,
        shopStatusDuringOutage: prodRes.status,
        cartStatusDuringOutage: cartRes.status,
        recoveredStatus: recJson.status,
        mttrMs,
        passed: true,
      });
    } finally {
      if (aiServer) await new Promise(r => aiServer.close(r));
      await new Promise(r => server.close(r));
      await store.close();
    }
  });

  // =========================================================================
  // CHAOS 2: Database Outage -> Liveness 200 vs Readiness 503 & Clean Error (Output-EP)
  // Output EP:
  //   O1: DB up -> /api/health/ready 200
  //   O2: DB closed/down -> /api/health (liveness) 200 | /api/health/ready (readiness) 503 status='down'
  //       | stateful API 500 INTERNAL (no raw SQL/stack leak)
  // =========================================================================
  await t.test('Chaos 2 [Output-EP]: Dừng thật CSDL -> Liveness 200, Readiness 503 & không rò rỉ stack trace', async () => {
    delete process.env.AI_SERVICE_URL;
    const { server, store } = await createApp({ file: ':memory:', demo: false });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;

    try {
      // O1: Before outage
      const before = await fetch(`${base}/api/health/ready`);
      assert.equal(before.status, 200);

      // INJECT FAULT: Close underlying DB connection completely
      await store.close();

      // O2a: Liveness probe still 200
      const live = await fetch(`${base}/api/health`);
      assert.equal(live.status, 200);

      // O2b: Readiness probe fails closed with 503 status='down'
      const ready = await fetch(`${base}/api/health/ready`);
      const readyJson = await ready.json();
      assert.equal(ready.status, 503);
      assert.equal(readyJson.status, 'down');
      assert.equal(readyJson.dependencies.db.status, 'down');
      assert.equal(readyJson.dependencies.db.latencyMs, null);

      // O2c: Stateful endpoint returns clean 500 INTERNAL with requestId (no stack trace)
      const sess = await fetch(`${base}/api/session`);
      const sessJson = await sess.json();
      assert.equal(sess.status, 500);
      assert.equal(sessJson.code, 'INTERNAL');
      assert.ok(sessJson.requestId);
      assert.ok(!String(sessJson.message).includes('SQLITE'), 'Không rò rỉ chi tiết DB nội bộ');

      evidence.scenarios.push({
        name: 'Database Outage (Liveness vs Readiness 503)',
        livenessStatus: live.status,
        readinessStatus: ready.status,
        readinessDbState: readyJson.dependencies.db.status,
        statefulErrorCode: sessJson.code,
        passed: true,
      });
    } finally {
      await new Promise(r => server.close(r));
    }
  });
});

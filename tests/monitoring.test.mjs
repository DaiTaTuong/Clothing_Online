import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../backend/src/server.mjs';
import { normalizeRoute } from '../backend/src/platform/metrics.mjs';
import { digest, uuid } from '../backend/src/platform/store.mjs';

function createClient(origin) {
  let cookie = '';
  return {
    getCookie: () => cookie,
    async call(path, method = 'GET', body = undefined, headers = {}) {
      const res = await fetch(origin + path, {
        method,
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body !== undefined && !headers['Content-Type'] ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      const ct = res.headers.get('content-type') || '';
      const data = ct.startsWith('application/json') ? await res.json() : await res.text();
      return { status: res.status, headers: res.headers, data };
    },
  };
}

test('Bộ Kiểm thử Monitoring & Observability (Health, Readiness, Metrics, X-Request-Id, CSP & Structured Logs)', async t => {
  const prevEnv = {
    AI_SERVICE_URL: process.env.AI_SERVICE_URL,
    COGNITO_USER_POOL_ID: process.env.COGNITO_USER_POOL_ID,
    COGNITO_CLIENT_ID: process.env.COGNITO_CLIENT_ID,
    COGNITO_CLIENT_SECRET: process.env.COGNITO_CLIENT_SECRET,
    METRICS_TOKEN: process.env.METRICS_TOKEN,
    LOG_REQUESTS: process.env.LOG_REQUESTS,
  };
  delete process.env.AI_SERVICE_URL;
  delete process.env.COGNITO_USER_POOL_ID;
  delete process.env.COGNITO_CLIENT_ID;
  delete process.env.COGNITO_CLIENT_SECRET;
  process.env.METRICS_TOKEN = 'super-secret-metrics-token-2026';
  delete process.env.LOG_REQUESTS;

  const { server, store } = await createApp({ file: ':memory:', demo: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;

  t.after(async () => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await new Promise(resolve => server.close(resolve));
    await store.close();
  });

  await t.test('1. Liveness /api/health, header X-Request-Id & Content-Security-Policy trên 2xx/4xx/Swagger', async () => {
    const client = createClient(origin);
    const health = await client.call('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');
    assert.equal(typeof health.data.uptimeSec, 'number');
    assert.equal(typeof health.data.version, 'string');
    assert.match(health.headers.get('x-request-id') || '', /^[0-9a-f-]{36}$/i);
    assert.match(health.headers.get('content-security-policy') || '', /default-src 'self'/);
    assert.match(health.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);

    const notFound = await client.call('/api/non-existent-endpoint');
    assert.equal(notFound.status, 404);
    assert.equal(notFound.headers.get('x-request-id'), notFound.data.requestId);
    assert.ok(notFound.headers.get('content-security-policy'));

    const docs = await client.call('/api/docs');
    assert.equal(docs.status, 200);
    assert.match(docs.headers.get('content-security-policy') || '', /unpkg\.com/);
    assert.match(docs.headers.get('x-request-id') || '', /^[0-9a-f-]{36}$/i);
  });

  await t.test('2. Readiness /api/health/ready kiểm tra DB & AI (200 degraded khi AI tắt, 503 khi DB down)', async () => {
    const client = createClient(origin);
    const ready = await client.call('/api/health/ready');
    assert.equal(ready.status, 200);
    assert.equal(ready.data.status, 'degraded');
    assert.equal(ready.data.dependencies.db.status, 'ok');
    assert.equal(ready.data.dependencies.db.kind, 'sqlite');
    assert.equal(typeof ready.data.dependencies.db.latencyMs, 'number');
    assert.equal(ready.data.dependencies.ai.status, 'unconfigured');
    assert.equal(ready.data.dependencies.ai.ready, false);
    assert.equal(typeof ready.data.memory.rssMb, 'number');
    assert.equal(typeof ready.data.cognitoEnabled, 'boolean');

    const origPing = store.ping;
    store.ping = async () => {
      throw new Error('DB connection lost');
    };
    try {
      const down = await client.call('/api/health/ready');
      assert.equal(down.status, 503);
      assert.equal(down.data.status, 'down');
      assert.equal(down.data.dependencies.db.status, 'down');
    } finally {
      store.ping = origPing;
    }
  });

  await t.test('3. Bảo vệ /api/metrics bằng RBAC Admin & X-Metrics-Token', async () => {
    const guest = createClient(origin);
    const guestRes = await guest.call('/api/metrics');
    assert.equal(guestRes.status, 403);
    assert.equal(guestRes.data.code, 'FORBIDDEN');

    const badToken = await guest.call('/api/metrics', 'GET', undefined, { 'X-Metrics-Token': 'wrong-token' });
    assert.equal(badToken.status, 403);

    const member = createClient(origin);
    const reg = await member.call('/api/auth/register', 'POST', {
      name: 'Member Monitor',
      email: 'member-monitor@forme.test',
      password: 'Password123!',
    });
    assert.equal(reg.status, 201);
    const memberRes = await member.call('/api/metrics?format=json');
    assert.equal(memberRes.status, 403);
    assert.equal(memberRes.data.code, 'FORBIDDEN');

    // Valid token allows scrape without session cookie
    const scrapeClient = createClient(origin);
    const promRes = await scrapeClient.call('/api/metrics', 'GET', undefined, {
      'X-Metrics-Token': process.env.METRICS_TOKEN,
    });
    assert.equal(promRes.status, 200);
    assert.match(promRes.headers.get('content-type') || '', /^text\/plain; version=0\.0\.4/);
    assert.match(promRes.data, /# TYPE http_requests_total counter/);
    assert.match(promRes.data, /http_request_duration_ms_bucket\{le="10"\}/);
    assert.ok(!promRes.data.includes(process.env.METRICS_TOKEN), 'Metrics must never leak token');

    // Admin session can access JSON snapshot
    const admin = createClient(origin);
    const login = await admin.call('/api/auth/login', 'POST', {
      email: 'studio@forme.demo',
      password: 'FormeStudio2026!',
    });
    assert.equal(login.status, 200);
    const jsonRes = await admin.call('/api/metrics?format=json');
    assert.equal(jsonRes.status, 200);
    assert.ok(jsonRes.data.http.requestsTotal > 0);
    assert.ok(typeof jsonRes.data.http.latencyMs.p95 === 'number');
  });

  await t.test('4. Theo dõi bộ đếm request, chuẩn hóa route, v1 vs v2 & Privacy sweep()', async () => {
    assert.equal(normalizeRoute('/api/orders/550e8400-e29b-41d4-a716-446655440000'), '/api/orders/:id');
    assert.equal(normalizeRoute('/api/v2/orders/ord-123/cancel'), '/api/v2/orders/:id/cancel');
    assert.equal(normalizeRoute('/api/jobs/job-999'), '/api/jobs/:id');

    const user = createClient(origin);
    assert.equal((await user.call('/api/products?page=1&limit=4')).status, 200);
    assert.equal((await user.call('/api/v1/orders')).status, 200);
    assert.equal((await user.call('/api/orders')).status, 200);
    assert.equal((await user.call('/api/v2/orders?page=1&limit=5')).status, 200);
    assert.equal((await user.call('/api/orders/does-not-exist-123')).status, 404);

    // Seed 1 expired session and run sweep() to verify sweep counters
    await store.run('INSERT INTO sessions (token, owner, user_id, expires) VALUES (?,?,?,?)', digest(uuid()), 'g:' + uuid(), null, 1);
    const sweepRes = await store.sweep();
    assert.ok(sweepRes.deletedRows >= 1);

    const scrape = createClient(origin);
    const snapRes = await scrape.call('/api/metrics?format=json', 'GET', undefined, {
      'X-Metrics-Token': process.env.METRICS_TOKEN,
    });
    assert.equal(snapRes.status, 200);
    const snap = snapRes.data;
    assert.ok(snap.apiVersions.v1 >= 2, `Expected v1 >= 2, got ${snap.apiVersions.v1}`);
    assert.ok(snap.apiVersions.v2 >= 1, `Expected v2 >= 1, got ${snap.apiVersions.v2}`);
    assert.ok(snap.sweep.runsTotal >= 1);
    assert.ok(snap.sweep.deletedRowsTotal >= 1);
    assert.ok(snap.sweep.lastRunAt);
    assert.ok(snap.http.byRoute.some(r => r.route === '/api/orders/:id' && r.status === 404));
    assert.ok(!snap.http.byRoute.some(r => r.route.includes('does-not-exist-123')), 'Dynamic ID must be normalized');
    assert.ok(snap.http.errors.byCode.NOT_FOUND >= 1);

    const promRes = await scrape.call('/api/metrics', 'GET', undefined, {
      'X-Metrics-Token': process.env.METRICS_TOKEN,
    });
    assert.match(promRes.data, /api_version_requests_total\{version="v1"\} [2-9]\d*/);
    assert.match(promRes.data, /api_version_requests_total\{version="v2"\} [1-9]\d*/);
    assert.match(promRes.data, /sweep_runs_total [1-9]\d*/);
  });

  await t.test('5. Structured Access Logging (LOG_REQUESTS=1) không rò rỉ mật khẩu hay cookie', async () => {
    const logs = [];
    const origLog = console.log;
    process.env.LOG_REQUESTS = '1';
    console.log = (...args) => logs.push(args.join(' '));
    try {
      const client = createClient(origin);
      const res = await client.call('/api/auth/login', 'POST', {
        email: 'studio@forme.demo',
        password: 'VerySecretPassword999!',
      });
      assert.equal(res.status, 401);
      const reqId = res.headers.get('x-request-id');
      const v2Res = await client.call('/api/v2/orders');
      assert.equal(v2Res.status, 200);

      const parsed = logs.map(line => JSON.parse(line));
      const loginLog = parsed.find(entry => entry.requestId === reqId);
      assert.ok(loginLog, 'Structured log must include requestId');
      assert.equal(loginLog.level, 'warn');
      assert.equal(loginLog.method, 'POST');
      assert.equal(loginLog.route, '/api/auth/login');
      assert.equal(loginLog.status, 401);
      assert.equal(loginLog.errorCode, 'INVALID_LOGIN');
      assert.equal(typeof loginLog.durationMs, 'number');

      const v2Log = parsed.find(entry => entry.route === '/api/v2/orders');
      assert.ok(v2Log);
      assert.equal(v2Log.apiVersion, 'v2');

      const allText = logs.join('\n');
      assert.ok(!allText.includes('VerySecretPassword999!'), 'Password must never appear in access logs');
      assert.ok(!allText.includes('forme_sid'), 'Session cookie must never appear in access logs');
      assert.ok(!allText.includes('studio@forme.demo'), 'User email must never appear in access logs');
    } finally {
      console.log = origLog;
      delete process.env.LOG_REQUESTS;
    }
  });
});

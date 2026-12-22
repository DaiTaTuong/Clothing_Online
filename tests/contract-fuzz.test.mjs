import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../backend/src/server.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Endpoints documented in OpenAPI to return 503 when external Cognito/AI service is not configured
const ALLOWED_503_PREFIXES = [
  '/api/auth/confirm-email',
  '/api/auth/resend-code',
  '/api/auth/forgot-password',
  '/api/auth/reset-password',
  '/api/ai/',
];

const FUZZ_BODIES = [
  {},
  { unexpected: true, nested: { a: [1, 'x', null] } },
  { email: "' OR 1=1 --", password: '', name: 12345, role: 'root' },
  { height: -999, weight: 'NaN', bust: 1e9, waist: null, hip: [], tone: 99 },
  { items: 'not-an-array', productId: '../../etc/passwd', size: null, quantity: -5 },
  { message: '🔥'.repeat(600), productIds: [null, 123, ''], status: 'invalid_status' },
  { image: 'data:image/png;base64,!!!notbase64!!!', personImage: 12345 },
  { addresses: 'invalid', shippingInfo: null, paymentMethod: 999 },
];

const FUZZ_PARAM_VALUES = ['nonexistent-id-999', '..%2F..%2Fetc%2Fpasswd', '0', 'a'.repeat(120)];

test('Contract & Fuzz Testing (OpenAPI 3.0.3): 120+ fuzzed requests — 0 lỗi 5xx & đúng schema ErrorResponse', async t => {
  const prevAi = process.env.AI_SERVICE_URL;
  const prevPool = process.env.COGNITO_USER_POOL_ID;
  const prevClient = process.env.COGNITO_CLIENT_ID;
  delete process.env.AI_SERVICE_URL;
  delete process.env.COGNITO_USER_POOL_ID;
  delete process.env.COGNITO_CLIENT_ID;

  const { server, store } = await createApp({ file: ':memory:', demo: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    await new Promise(r => server.close(r));
    await store.close();
    if (prevAi !== undefined) process.env.AI_SERVICE_URL = prevAi;
    if (prevPool !== undefined) process.env.COGNITO_USER_POOL_ID = prevPool;
    if (prevClient !== undefined) process.env.COGNITO_CLIENT_ID = prevClient;
  });

  const spec = JSON.parse(await readFile(resolve(ROOT, 'docs/api/openapi.json'), 'utf8'));
  const paths = Object.entries(spec.paths || {});
  assert.ok(paths.length >= 40, `Expected >= 40 OpenAPI paths, got ${paths.length}`);

  // Bootstrap a session cookie so fuzzed requests hit real route handlers
  const boot = await fetch(`${origin}/api/session`);
  const cookie = (boot.headers.get('set-cookie') || '').split(';')[0];

  const stats = {
    generatedAt: new Date().toISOString(),
    openapiVersion: spec.openapi,
    totalPaths: paths.length,
    totalRequests: 0,
    unexpected5xx: [],
    contractViolations: [],
    statusHistogram: {},
  };

  let fuzzIdx = 0;
  for (const [templatePath, methodsObj] of paths) {
    for (const [rawMethod, operation] of Object.entries(methodsObj)) {
      const method = rawMethod.toUpperCase();
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) continue;

      const paramVal = FUZZ_PARAM_VALUES[fuzzIdx % FUZZ_PARAM_VALUES.length];
      const concretePath = templatePath.replace(/\{[^}]+\}/g, encodeURIComponent(paramVal));
      const allow503 = ALLOWED_503_PREFIXES.some(prefix => concretePath.startsWith(prefix));

      // Send 2–3 fuzz variants per operation (valid JSON fuzz + malformed JSON or query fuzz)
      const variants = ['GET', 'DELETE'].includes(method)
        ? [
            { query: '', body: undefined, contentType: null },
            { query: '?page=-1&limit=9999&q=%27%20OR%201%3D1--&remove=1', body: undefined, contentType: null },
          ]
        : [
            { query: '', body: JSON.stringify(FUZZ_BODIES[fuzzIdx % FUZZ_BODIES.length]), contentType: 'application/json' },
            { query: '', body: JSON.stringify(FUZZ_BODIES[(fuzzIdx + 3) % FUZZ_BODIES.length]), contentType: 'application/json' },
            { query: '', body: '{broken-json', contentType: 'application/json' },
          ];

      fuzzIdx++;
      for (const v of variants) {
        stats.totalRequests++;
        const res = await fetch(`${origin}${concretePath}${v.query}`, {
          method,
          headers: {
            Cookie: cookie,
            ...(v.contentType ? { 'Content-Type': v.contentType } : {}),
          },
          body: v.body,
        });
        stats.statusHistogram[res.status] = (stats.statusHistogram[res.status] || 0) + 1;

        if (res.status >= 500 && !(res.status === 503 && allow503)) {
          const text = await res.text().catch(() => '');
          stats.unexpected5xx.push({ method, path: concretePath, status: res.status, body: text.slice(0, 200) });
          continue;
        }

        // Verify ErrorResponse contract on all 4xx JSON responses
        const ct = res.headers.get('content-type') || '';
        if (res.status >= 400 && ct.includes('application/json')) {
          const json = await res.json().catch(() => null);
          if (!json || typeof json.code !== 'string' || typeof json.message !== 'string' || !UUID_RE.test(String(json.requestId || ''))) {
            stats.contractViolations.push({ method, path: concretePath, status: res.status, json });
          }
        } else {
          await res.arrayBuffer();
        }
      }
    }
  }

  // Save fuzz evidence report
  const outDir = resolve(ROOT, 'docs/tuan-15/evidence/tests');
  await mkdir(outDir, { recursive: true });
  await writeFile(resolve(outDir, 'contract-fuzz-report.json'), JSON.stringify(stats, null, 2));

  assert.ok(stats.totalRequests >= 100, `Expected >= 100 fuzz requests, ran ${stats.totalRequests}`);
  assert.deepEqual(stats.unexpected5xx, [], `Phát hiện lỗi 5xx khi fuzz: ${JSON.stringify(stats.unexpected5xx)}`);
  assert.deepEqual(stats.contractViolations, [], `Vi phạm hợp đồng ErrorResponse: ${JSON.stringify(stats.contractViolations)}`);
});

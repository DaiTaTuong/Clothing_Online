// Isolated, closed-loop HTTP load test. Never connects to the application's .env DB.
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';

const help = `Usage: node scripts/load-test.mjs [options]
  --vus 10,25,50          Independent sessions, one in-flight request per VU
  --duration 30          Measurement seconds per scenario/VU combination (1..300)
  --warmup 2             Warmup seconds with separate sessions (0..30)
  --scenarios read,stateful,media
  --polling backoff      backoff (100..1600ms) or fixed (25ms), media only
  --out docs/tuan-15/evidence/perf/backend
Read: alternating catalog/search, no think time.
Stateful: add cart item, validate outfit, delete item; 250ms between cycles.
Media: upload deterministic PNG, create 2D job, poll, fetch result; >=6s/cycle.
SQLite :memory:, HTTP loopback, client and server in one Node process; no GPU.
Outputs: summary.json, requests.csv.gz, summary.csv and charts.svg. HTTP 429 is
reported separately; any network/5xx/unexpected response or failed job exits 1.`;

function options() {
  const values = { vus: '10,25,50', duration: '30', warmup: '2', scenarios: 'read,stateful,media', polling: 'backoff', out: 'docs/tuan-15/evidence/perf/backend' };
  const args = process.argv.slice(2);
  if (args.includes('--help')) { console.log(help); process.exit(0); }
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i].slice(2);
    if (!args[i].startsWith('--') || !Object.hasOwn(values, key) || !args[i + 1] || args[i + 1].startsWith('--')) throw Error(help);
    values[key] = args[i + 1];
  }
  const vus = values.vus.split(',').map(Number), duration = Number(values.duration), warmup = Number(values.warmup);
  const scenarios = values.scenarios.split(',');
  if (!vus.length || vus.some(n => !Number.isInteger(n) || n < 1 || n > 100)
    || !Number.isFinite(duration) || duration < 1 || duration > 300
    || !Number.isFinite(warmup) || warmup < 0 || warmup > 30
    || scenarios.some(s => !['read', 'stateful', 'media'].includes(s))
    || !['fixed', 'backoff'].includes(values.polling)) throw Error(help);
  return { ...values, vus, duration, warmup, scenarios, out: resolve(values.out) };
}
const opt = options();
const round = n => Math.round(n * 1000) / 1000;
const percentile = (sorted, p) => sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] : null;
function stats(samples, elapsedSeconds) {
  const durations = samples.map(s => s.ms).sort((a, b) => a - b);
  const statuses = {};
  for (const s of samples) statuses[s.status] = (statuses[s.status] || 0) + 1;
  const count = predicate => samples.filter(predicate).length;
  return { requests: samples.length, p50Ms: percentile(durations, .5), p95Ms: percentile(durations, .95),
    p99Ms: percentile(durations, .99), maxMs: durations.at(-1) ?? null,
    throughputRps: round(samples.length / elapsedSeconds), statuses,
    networkErrors: count(s => s.status === 0), system5xx: count(s => s.status >= 500),
    rateLimited429: statuses[429] || 0, unexpectedResponses: count(s => !s.ok && s.status !== 429),
    errorRatePct: round(100 * count(s => !s.ok) / (samples.length || 1)),
    unexpectedErrorRatePct: round(100 * count(s => !s.ok && s.status !== 429) / (samples.length || 1)) };
}

// Fixed seed makes the image payload reproducible without personal photos.
let seed = 15015;
const pixels = Buffer.alloc(512 * 768 * 3);
for (let i = 0; i < pixels.length; i++) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; pixels[i] = seed >>> 24; }
const png = await sharp(pixels, { raw: { width: 512, height: 768, channels: 3 } }).png().toBuffer();
const uploadBody = { image: 'data:image/png;base64,' + png.toString('base64') };
const metadata = { startedAt: new Date().toISOString(), node: process.version, os: `${os.type()} ${os.release()} ${os.arch()}`,
  cpu: os.cpus()[0]?.model, logicalCpus: os.cpus().length, ramGiB: round(os.totalmem() / 1024 ** 3),
  database: 'SQLite :memory: (new app per run)', topology: 'client + server, single Node process, HTTP loopback',
  ai: 'none; actual sharp 2D renderer, not CatVTON', image: { width: 512, height: 768, pngBytes: png.length, jsonBytes: Buffer.byteLength(JSON.stringify(uploadBody)) },
  options: opt, percentileMethod: 'nearest rank; complete response body; includes non-2xx and network failures',
  window: 'Stop starting requests at deadline; include in-flight completion in samples and throughput denominator; pacing sleep excluded from drain.',
  warmup: 'same workload, distinct sessions; samples discarded; measured sessions bootstrapped before measurement' };
try { metadata.gitRevision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { metadata.gitRevision = 'unknown'; }
metadata.sharp = sharp.versions.sharp;
const runs = [], raw = ['run,vu,offset_ms,endpoint,status,latency_ms,expected,code'];

async function run(scenario, vus) {
  const { server, store } = await createApp({ file: ':memory:', demo: false });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const samples = [], jobLatencies = [];
  let started = 0, lastEnd = 0, flowFailures = 0, completedCycles = 0, measured = false;
  const id = `${scenario}-${vus}-${opt.polling}`;
  function client(vu) {
    let cookie = '';
    return async (endpoint, path, body, expected = 200, method = body === undefined ? 'GET' : 'POST') => {
      const begin = performance.now();
      let status = 0, code = '', data;
      try {
        const response = await fetch(base + path, { method, signal: AbortSignal.timeout(15000),
          headers: { Cookie: cookie, Origin: base, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
          body: body === undefined ? undefined : JSON.stringify(body) });
        if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
        status = response.status;
        if (response.headers.get('content-type')?.includes('json')) { data = await response.json(); code = data.code || ''; }
        else await response.arrayBuffer();
      } catch (error) { status = 0; code = error.name; }
      const end = performance.now(), ok = status === expected;
      if (measured) {
        lastEnd = Math.max(lastEnd, end);
        const sample = { endpoint, status, ms: round(end - begin), ok };
        samples.push(sample);
        raw.push([id, vu, round(begin - started), endpoint, status, sample.ms, expected, code].join(','));
      }
      return { ok, status, data };
    };
  }
  async function phase(seconds, measurement) {
    const clients = Array.from({ length: vus }, (_, i) => client(i + 1));
    for (const request of clients) {
      if (!(await request('session', '/api/session')).ok) throw Error('Session bootstrap failed');
    }
    const phaseStart = performance.now(), deadline = phaseStart + seconds * 1000;
    if (measurement) { started = phaseStart; lastEnd = started; measured = true; }
    const sleepUntil = async ms => { const left = deadline - performance.now(); if (left > 0) await delay(Math.min(ms, left)); };
    await Promise.all(clients.map(async request => {
      let cycle = 0;
      while (performance.now() < deadline) {
        const begin = performance.now();
        let healthy = true;
        if (scenario === 'read') {
          const result = cycle % 2 ? await request('search', '/api/search', { q: 'áo đi làm', maxPrice: 500000 })
            : await request('products', '/api/products?page=1&limit=12');
          healthy = result.ok;
        } else if (scenario === 'stateful') {
          const added = await request('cart-add', '/api/cart/items', { productId: 'rose-knit', size: 'M', quantity: 1 });
          healthy = added.ok;
          if (performance.now() < deadline) healthy = (await request('validate-outfit', '/api/stylist/validate-outfit', { productIds: ['rose-knit', 'black-trouser'] })).ok && healthy;
          if (performance.now() < deadline) healthy = (await request('cart-delete', '/api/cart/items', { productId: 'rose-knit', size: 'M' }, 200, 'DELETE')).ok && healthy;
          await sleepUntil(Math.max(0, 250 - (performance.now() - begin)));
        } else {
          const uploaded = await request('upload', '/api/media', uploadBody, 201);
          healthy = uploaded.ok;
          if (healthy && performance.now() < deadline) {
            const createdAt = performance.now();
            const queued = await request('create-job', '/api/try-ons', { productId: 'rose-knit', profileVersion: uploaded.data.profileVersion, mode: '2d' }, 202);
            healthy = queued.ok;
            let job = queued.data, interval = opt.polling === 'fixed' ? 25 : 100;
            while (healthy && ['queued', 'processing'].includes(job?.status) && performance.now() < deadline) {
              await sleepUntil(interval);
              if (performance.now() >= deadline) break;
              const polled = await request('poll-job', '/api/jobs/' + encodeURIComponent(job.jobId));
              healthy = polled.ok; job = polled.data;
              if (opt.polling === 'backoff') interval = Math.min(1600, interval * 2);
            }
            if (job?.status === 'failed') healthy = false;
            if (healthy && job?.status === 'completed') {
              if (measurement) jobLatencies.push(round(performance.now() - createdAt));
              if (performance.now() < deadline) healthy = (await request('result-image', job.imageUrl)).ok;
            }
          }
          await sleepUntil(Math.max(0, 6000 - (performance.now() - begin)));
        }
        if (measurement) { if (!healthy) flowFailures++; else completedCycles++; }
        cycle++;
      }
    }));
    measured = false;
    return { windowSeconds: seconds, elapsedSeconds: round(Math.max(seconds, (lastEnd - started) / 1000)) };
  }
  try {
    if (opt.warmup) await phase(opt.warmup, false);
    const window = await phase(opt.duration, true);
    const endpoints = {};
    for (const endpoint of new Set(samples.map(s => s.endpoint))) endpoints[endpoint] = stats(samples.filter(s => s.endpoint === endpoint), window.elapsedSeconds);
    jobLatencies.sort((a, b) => a - b);
    const result = { id, scenario, vus, polling: opt.polling, ...window, ...stats(samples, window.elapsedSeconds), endpoints,
      completedCycles, flowFailures, jobsObservedCompleted: jobLatencies.length,
      jobObservedLatency: { p50Ms: percentile(jobLatencies, .5), p95Ms: percentile(jobLatencies, .95) } };
    runs.push(result);
    console.log(`${id}: ${result.requests} req, p50=${result.p50Ms}ms p95=${result.p95Ms}ms p99=${result.p99Ms}ms, ${result.throughputRps} req/s, 5xx=${result.system5xx}, 429=${result.rateLimited429}, unexpected=${result.unexpectedResponses}, flowFailures=${flowFailures}`);
  } finally {
    // A job accepted at the deadline may still be rendering; drain before closing SQLite.
    const deadline = Date.now() + 20000;
    while ((await store.get("SELECT count(*) AS n FROM jobs WHERE status IN ('queued','processing')")).n) {
      if (Date.now() > deadline) throw Error('Job drain timed out');
      await delay(50);
    }
    await new Promise(resolve => server.close(resolve));
    await store.close();
  }
}

function chart() {
  const width = 1100, row = 55, height = 110 + runs.length * row;
  const maxP95 = Math.max(1, ...runs.map(r => r.p95Ms || 0)), maxRps = Math.max(1, ...runs.map(r => r.throughputRps));
  const bars = runs.map((r, i) => {
    const y = 90 + row * i;
    return `<text x="18" y="${y + 15}">${r.scenario} / ${r.vus} VUs</text><rect x="220" y="${y}" width="${320 * (r.p95Ms || 0) / maxP95}" height="22" fill="#176b87"/><text x="${230 + 320 * (r.p95Ms || 0) / maxP95}" y="${y + 16}">${r.p95Ms} ms</text><rect x="660" y="${y}" width="${300 * r.throughputRps / maxRps}" height="22" fill="#5b8c3a"/><text x="${670 + 300 * r.throughputRps / maxRps}" y="${y + 16}">${r.throughputRps}</text>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" role="img" aria-label="Backend latency and throughput"><rect width="100%" height="100%" fill="white"/><g font-family="Arial,sans-serif" font-size="14" fill="#15283a"><text x="18" y="28" font-size="20">FORME Studio - HTTP loopback / SQLite / no GPU (${opt.polling})</text><text x="220" y="62">p95 response latency (ms), lower is better</text><text x="660" y="62">Throughput (req/s), workload dependent</text>${bars}</g></svg>\n`;
}
await mkdir(opt.out, { recursive: true });
console.log(`Starting isolated load test: ${JSON.stringify({ vus: opt.vus, duration: opt.duration, scenarios: opt.scenarios, polling: opt.polling })}`);
try {
  for (const scenario of opt.scenarios) for (const vus of opt.vus) await run(scenario, vus);
} finally {
  metadata.finishedAt = new Date().toISOString();
  await writeFile(resolve(opt.out, 'summary.json'), JSON.stringify({ metadata, runs }, null, 2) + '\n');
  await writeFile(resolve(opt.out, 'requests.csv.gz'), gzipSync(raw.join('\n') + '\n'));
  const columns = ['scenario', 'vus', 'requests', 'p50Ms', 'p95Ms', 'p99Ms', 'maxMs', 'throughputRps', 'errorRatePct', 'system5xx', 'rateLimited429', 'unexpectedErrorRatePct'];
  await writeFile(resolve(opt.out, 'summary.csv'), [columns.join(','), ...runs.map(r => columns.map(c => r[c]).join(','))].join('\n') + '\n');
  await writeFile(resolve(opt.out, 'charts.svg'), chart());
}
if (runs.some(r => r.unexpectedResponses || r.flowFailures)) process.exitCode = 1;

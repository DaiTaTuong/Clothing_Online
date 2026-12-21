// Isolated, closed-loop HTTP load test. Never connects to the application's .env DB.
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';

const help = `Usage: node scripts/load-test.mjs [options]
  --vus 10,25,50          Independent sessions, one in-flight request per VU
  --duration 30          Measurement seconds per scenario/VU/trial (1..300)
  --warmup 2             Warmup seconds with separate sessions (0..30)
  --runs 1               Repeated trials per scenario/VU (1..10)
  --scenarios read,stateful,media
                         Allowed: read, stateful, media, health
  --polling backoff      backoff (100..1600ms) or fixed (25ms), media only
  --out docs/tuan-15/evidence/perf/backend
Read: alternating catalog/search, no think time.
Stateful: add cart item, validate outfit, delete item; 250ms between cycles.
Media: upload deterministic PNG, create 2D job, poll, fetch result; >=6s/cycle.
Health: GET /api/health (+ /api/health/ready & /api/metrics?format=json when present).
SQLite :memory:, HTTP loopback, client and server in one Node process; no GPU.
Outputs: summary.json, requests.csv.gz, summary.csv, charts.svg (+ aggregates.csv if runs>1).
HTTP 429 is reported separately; any network/5xx/unexpected response or failed job exits 1.`;

function options() {
  const values = { vus: '10,25,50', duration: '30', warmup: '2', runs: '1', scenarios: 'read,stateful,media', polling: 'backoff', out: 'docs/tuan-15/evidence/perf/backend' };
  const args = process.argv.slice(2);
  if (args.includes('--help')) { console.log(help); process.exit(0); }
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i].slice(2);
    if (!args[i].startsWith('--') || !Object.hasOwn(values, key) || !args[i + 1] || args[i + 1].startsWith('--')) throw Error(help);
    values[key] = args[i + 1];
  }
  const vus = values.vus.split(',').map(Number), duration = Number(values.duration), warmup = Number(values.warmup), trials = Number(values.runs);
  const scenarios = values.scenarios.split(',');
  if (!vus.length || vus.some(n => !Number.isInteger(n) || n < 1 || n > 100)
    || !Number.isFinite(duration) || duration < 1 || duration > 300
    || !Number.isFinite(warmup) || warmup < 0 || warmup > 30
    || !Number.isInteger(trials) || trials < 1 || trials > 10
    || scenarios.some(s => !['read', 'stateful', 'media', 'health'].includes(s))
    || !['fixed', 'backoff'].includes(values.polling)) throw Error(help);
  return { ...values, vus, duration, warmup, runs: trials, scenarios, out: resolve(values.out) };
}
const opt = options();
const round = n => Math.round(n * 1000) / 1000;
const toMiB = bytes => round(bytes / 1024 ** 2);
const percentile = (sorted, p) => sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] : null;
const median = values => {
  const sorted = values.filter(v => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : round((sorted[mid - 1] + sorted[mid]) / 2);
};
const dispersion = values => {
  const finite = values.filter(v => Number.isFinite(v));
  if (!finite.length) return null;
  return { min: Math.min(...finite), median: median(finite), max: Math.max(...finite) };
};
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

async function run(scenario, vus, trial = 1) {
  const prevMetricsToken = process.env.METRICS_TOKEN;
  const loadMetricsToken = 'load-test-metrics-token';
  if (scenario === 'health' && !prevMetricsToken) process.env.METRICS_TOKEN = loadMetricsToken;
  const activeMetricsToken = process.env.METRICS_TOKEN || loadMetricsToken;
  const { server, store } = await createApp({ file: ':memory:', demo: false });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const samples = [], jobLatencies = [];
  let started = 0, lastEnd = 0, flowFailures = 0, completedCycles = 0, measured = false;
  const suffix = opt.runs > 1 ? `-t${trial}` : '';
  const id = `${scenario}-${vus}-${opt.polling}${suffix}`;
  const memoryStart = process.memoryUsage();
  let rssPeak = memoryStart.rss, heapPeak = memoryStart.heapUsed;
  const memTimer = setInterval(() => {
    const m = process.memoryUsage();
    if (m.rss > rssPeak) rssPeak = m.rss;
    if (m.heapUsed > heapPeak) heapPeak = m.heapUsed;
  }, 500);
  memTimer.unref();
  const loopDelay = monitorEventLoopDelay({ resolution: 10 });
  const monitoringEndpointsAvailable = { health: true, healthReady: false, metrics: false };
  let metricsExpectedStatus = 200;
  function client(vu) {
    let cookie = '';
    return async (endpoint, path, body, expected = 200, method = body === undefined ? 'GET' : 'POST', extraHeaders = {}) => {
      const begin = performance.now();
      let status = 0, code = '', data;
      try {
        const response = await fetch(base + path, { method, signal: AbortSignal.timeout(15000),
          headers: { Cookie: cookie, Origin: base, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...extraHeaders },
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
    if (scenario === 'health' && measurement) {
      const readyProbe = await fetch(base + '/api/health/ready');
      await readyProbe.arrayBuffer();
      monitoringEndpointsAvailable.healthReady = readyProbe.status === 200;
      const metricsProbe = await fetch(base + '/api/metrics?format=json', { headers: { 'X-Metrics-Token': activeMetricsToken } });
      await metricsProbe.arrayBuffer();
      if (metricsProbe.status !== 404) {
        monitoringEndpointsAvailable.metrics = true;
        metricsExpectedStatus = metricsProbe.status;
      }
    }
    const phaseStart = performance.now(), deadline = phaseStart + seconds * 1000;
    if (measurement) { started = phaseStart; lastEnd = started; measured = true; loopDelay.enable(); }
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
        } else if (scenario === 'health') {
          const steps = [['health', '/api/health', 200, {}]];
          if (monitoringEndpointsAvailable.healthReady) steps.push(['health-ready', '/api/health/ready', 200, {}]);
          if (monitoringEndpointsAvailable.metrics) steps.push(['metrics', '/api/metrics?format=json', metricsExpectedStatus, { 'X-Metrics-Token': activeMetricsToken }]);
          const [ep, path, expected, extraHeaders] = steps[cycle % steps.length];
          healthy = (await request(ep, path, undefined, expected, 'GET', extraHeaders)).ok;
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
    loopDelay.disable();
    return { windowSeconds: seconds, elapsedSeconds: round(Math.max(seconds, (lastEnd - started) / 1000)) };
  }
  try {
    if (opt.warmup) await phase(opt.warmup, false);
    const window = await phase(opt.duration, true);
    const memoryEnd = process.memoryUsage();
    if (memoryEnd.rss > rssPeak) rssPeak = memoryEnd.rss;
    if (memoryEnd.heapUsed > heapPeak) heapPeak = memoryEnd.heapUsed;
    const endpoints = {};
    for (const endpoint of new Set(samples.map(s => s.endpoint))) endpoints[endpoint] = stats(samples.filter(s => s.endpoint === endpoint), window.elapsedSeconds);
    jobLatencies.sort((a, b) => a - b);
    const memory = {
      rssStartMiB: toMiB(memoryStart.rss),
      rssEndMiB: toMiB(memoryEnd.rss),
      rssPeakMiB: toMiB(rssPeak),
      heapUsedEndMiB: toMiB(memoryEnd.heapUsed),
      heapPeakMiB: toMiB(heapPeak),
    };
    const eventLoopLagMs = {
      p50: round(loopDelay.percentile(50) / 1e6),
      p95: round(loopDelay.percentile(95) / 1e6),
      max: round(loopDelay.max / 1e6),
    };
    const result = { id, scenario, vus, trial, polling: opt.polling, ...window, ...stats(samples, window.elapsedSeconds),
      memory, eventLoopLagMs,
      ...(scenario === 'health' ? { monitoringEndpointsAvailable } : {}),
      endpoints,
      completedCycles, flowFailures, jobsObservedCompleted: jobLatencies.length,
      jobObservedLatency: { p50Ms: percentile(jobLatencies, .5), p95Ms: percentile(jobLatencies, .95) } };
    runs.push(result);
    console.log(`${id}: ${result.requests} req, p50=${result.p50Ms}ms p95=${result.p95Ms}ms p99=${result.p99Ms}ms, ${result.throughputRps} req/s, rssPeak=${memory.rssPeakMiB}MiB, loopP95=${eventLoopLagMs.p95}ms, 5xx=${result.system5xx}, 429=${result.rateLimited429}, unexpected=${result.unexpectedResponses}, flowFailures=${flowFailures}`);
  } finally {
    if (prevMetricsToken === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = prevMetricsToken;
    clearInterval(memTimer);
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

function buildAggregates() {
  const groups = new Map();
  for (const r of runs) {
    const key = `${r.scenario}|${r.vus}|${r.polling}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.values()].map(list => ({
    scenario: list[0].scenario,
    vus: list[0].vus,
    polling: list[0].polling,
    trials: list.length,
    totalRequests: list.reduce((sum, r) => sum + r.requests, 0),
    p50Ms: dispersion(list.map(r => r.p50Ms)),
    p95Ms: dispersion(list.map(r => r.p95Ms)),
    p99Ms: dispersion(list.map(r => r.p99Ms)),
    throughputRps: dispersion(list.map(r => r.throughputRps)),
    rssPeakMiB: dispersion(list.map(r => r.memory.rssPeakMiB)),
    heapPeakMiB: dispersion(list.map(r => r.memory.heapPeakMiB)),
    eventLoopLagP95Ms: dispersion(list.map(r => r.eventLoopLagMs.p95)),
    system5xx: list.reduce((sum, r) => sum + r.system5xx, 0),
    rateLimited429: list.reduce((sum, r) => sum + r.rateLimited429, 0),
    unexpectedResponses: list.reduce((sum, r) => sum + r.unexpectedResponses, 0),
    flowFailures: list.reduce((sum, r) => sum + r.flowFailures, 0),
  }));
}

function chart(aggregates) {
  const rows = opt.runs > 1
    ? aggregates.map(a => ({ label: `${a.scenario} / ${a.vus} VUs (n=${a.trials})`, p95: a.p95Ms.median, min: a.p95Ms.min, max: a.p95Ms.max, rps: a.throughputRps.median }))
    : runs.map(r => ({ label: `${r.scenario} / ${r.vus} VUs`, p95: r.p95Ms || 0, min: null, max: null, rps: r.throughputRps }));
  const width = 1140, row = 55, height = 110 + rows.length * row;
  const maxP95 = Math.max(1, ...rows.map(r => r.max ?? r.p95 ?? 0)), maxRps = Math.max(1, ...rows.map(r => r.rps || 0));
  const bars = rows.map((r, i) => {
    const y = 90 + row * i;
    const w = 320 * (r.p95 || 0) / maxP95;
    const range = r.min !== null && r.max !== null
      ? `<line x1="${220 + 320 * r.min / maxP95}" y1="${y + 11}" x2="${220 + 320 * r.max / maxP95}" y2="${y + 11}" stroke="#0b2e3d" stroke-width="2"/>`
      : '';
    const p95Label = r.min !== null ? `${r.p95} ms (${r.min}–${r.max})` : `${r.p95} ms`;
    return `<text x="18" y="${y + 15}">${r.label}</text><rect x="220" y="${y}" width="${w}" height="22" fill="#176b87"/>${range}<text x="${230 + (r.max !== null ? 320 * r.max / maxP95 : w)}" y="${y + 16}">${p95Label}</text><rect x="700" y="${y}" width="${300 * r.rps / maxRps}" height="22" fill="#5b8c3a"/><text x="${710 + 300 * r.rps / maxRps}" y="${y + 16}">${r.rps}</text>`;
  }).join('');
  const title = opt.runs > 1
    ? `FORME Studio - HTTP loopback / SQLite / no GPU (${opt.polling}, median of ${opt.runs} runs)`
    : `FORME Studio - HTTP loopback / SQLite / no GPU (${opt.polling})`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" role="img" aria-label="Backend latency and throughput"><rect width="100%" height="100%" fill="white"/><g font-family="Arial,sans-serif" font-size="14" fill="#15283a"><text x="18" y="28" font-size="20">${title}</text><text x="220" y="62">p95 response latency (ms), lower is better</text><text x="700" y="62">Throughput (req/s), workload dependent</text>${bars}</g></svg>\n`;
}
await mkdir(opt.out, { recursive: true });
console.log(`Starting isolated load test: ${JSON.stringify({ vus: opt.vus, duration: opt.duration, runs: opt.runs, scenarios: opt.scenarios, polling: opt.polling })}`);
let aggregates = [];
try {
  for (const scenario of opt.scenarios) {
    for (const vus of opt.vus) {
      for (let trial = 1; trial <= opt.runs; trial++) await run(scenario, vus, trial);
    }
  }
} finally {
  aggregates = buildAggregates();
  metadata.finishedAt = new Date().toISOString();
  await writeFile(resolve(opt.out, 'summary.json'), JSON.stringify({ metadata, runs, aggregates }, null, 2) + '\n');
  await writeFile(resolve(opt.out, 'requests.csv.gz'), gzipSync(raw.join('\n') + '\n'));
  const columns = ['scenario', 'vus', 'trial', 'requests', 'p50Ms', 'p95Ms', 'p99Ms', 'maxMs', 'throughputRps', 'errorRatePct', 'system5xx', 'rateLimited429', 'unexpectedErrorRatePct', 'rssPeakMiB', 'heapPeakMiB', 'eventLoopLagP95Ms'];
  const csvVal = (r, c) => {
    if (c === 'rssPeakMiB') return r.memory.rssPeakMiB;
    if (c === 'heapPeakMiB') return r.memory.heapPeakMiB;
    if (c === 'eventLoopLagP95Ms') return r.eventLoopLagMs.p95;
    return r[c];
  };
  await writeFile(resolve(opt.out, 'summary.csv'), [columns.join(','), ...runs.map(r => columns.map(c => csvVal(r, c)).join(','))].join('\n') + '\n');
  if (opt.runs > 1) {
    const aggCols = ['scenario', 'vus', 'trials', 'totalRequests', 'p50MedianMs', 'p95MedianMs', 'p95MinMs', 'p95MaxMs', 'p99MedianMs', 'throughputMedianRps', 'rssPeakMedianMiB', 'loopLagP95MedianMs', 'system5xx', 'rateLimited429', 'unexpectedResponses'];
    await writeFile(resolve(opt.out, 'aggregates.csv'), [
      aggCols.join(','),
      ...aggregates.map(a => [a.scenario, a.vus, a.trials, a.totalRequests, a.p50Ms.median, a.p95Ms.median, a.p95Ms.min, a.p95Ms.max, a.p99Ms.median, a.throughputRps.median, a.rssPeakMiB.median, a.eventLoopLagP95Ms.median, a.system5xx, a.rateLimited429, a.unexpectedResponses].join(',')),
    ].join('\n') + '\n');
    console.log('\nAggregates (median [min–max]):');
    for (const a of aggregates) {
      console.log(`  ${a.scenario} ${a.vus} VUs (n=${a.trials}): p95=${a.p95Ms.median}ms [${a.p95Ms.min}–${a.p95Ms.max}], rps=${a.throughputRps.median} [${a.throughputRps.min}–${a.throughputRps.max}], rssPeak=${a.rssPeakMiB.median}MiB, loopP95=${a.eventLoopLagP95Ms.median}ms`);
    }
  }
  await writeFile(resolve(opt.out, 'charts.svg'), chart(aggregates));
}
if (runs.some(r => r.unexpectedResponses || r.flowFailures)) process.exitCode = 1;

/**
 * 5-Scenario Performance & 4 Golden Signals Runner (Load, Stress, Spike, Soak, Breakpoint)
 * Usage:
 *   node scripts/load-test-5-scenarios.mjs                          (embedded local app)
 *   node scripts/load-test-5-scenarios.mjs --quick                  (fast verification run)
 *   node scripts/load-test-5-scenarios.mjs --target http://127.0.0.1:5173 --db-url postgres://...
 */
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import pg from 'pg';
import { createApp } from '../backend/src/server.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const argVal = (flag, fallback = '') => {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const quick = args.includes('--quick');
const externalTarget = argVal('--target', '').replace(/\/$/, '');
const dbUrl = argVal('--db-url', process.env.LOAD_DB_URL || '');
const outDir = resolve(ROOT, argVal('--out', 'docs/tuan-15/evidence/perf/5-scenarios'));

const round = n => Math.round(n * 100) / 100;
const toMiB = b => round(b / 1024 ** 2);
const percentile = (sorted, p) => (sorted.length ? round(sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)]) : 0);

async function queryDbActive(pool) {
  if (!pool) return null;
  try {
    const r = await pool.query("SELECT count(*)::int AS active FROM pg_stat_activity WHERE state = 'active'");
    return r.rows[0]?.active ?? null;
  } catch {
    return null;
  }
}

async function runStage({ base, vus, durationSec, pool }) {
  const samples = [];
  const cpuStart = process.cpuUsage();
  const wallStart = performance.now();
  const heapStart = process.memoryUsage().heapUsed;
  let rssPeak = process.memoryUsage().rss;
  let dbActivePeak = 0;

  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();

  const sampler = setInterval(async () => {
    const m = process.memoryUsage();
    if (m.rss > rssPeak) rssPeak = m.rss;
    const act = await queryDbActive(pool);
    if (act !== null && act > dbActivePeak) dbActivePeak = act;
  }, 400);
  sampler.unref();

  const deadline = performance.now() + durationSec * 1000;
  const endpoints = [
    { method: 'GET', path: '/api/products?page=1&limit=12' },
    { method: 'POST', path: '/api/search', body: JSON.stringify({ q: 'áo' }) },
    { method: 'GET', path: '/api/health' },
  ];

  async function worker(vu) {
    let cookie = '';
    let idx = vu;
    while (performance.now() < deadline) {
      const ep = endpoints[idx++ % endpoints.length];
      const t0 = performance.now();
      let status = 0;
      try {
        const res = await fetch(base + ep.path, {
          method: ep.method,
          headers: {
            ...(cookie ? { Cookie: cookie } : {}),
            ...(ep.body ? { 'Content-Type': 'application/json' } : {}),
          },
          body: ep.body,
        });
        status = res.status;
        const sc = res.headers.get('set-cookie');
        if (sc) cookie = sc.split(';')[0];
        await res.arrayBuffer();
      } catch {
        status = 0;
      }
      samples.push({ status, ms: performance.now() - t0 });
      await delay(5);
    }
  }

  await Promise.all(Array.from({ length: vus }, (_, i) => worker(i)));

  clearInterval(sampler);
  loop.disable();
  const elapsedMs = Math.max(1, performance.now() - wallStart);
  const cpuDelta = process.cpuUsage(cpuStart);
  const cpuTimeMs = (cpuDelta.user + cpuDelta.system) / 1000;
  const cpuPct = round((cpuTimeMs / (elapsedMs * os.cpus().length)) * 100);
  const heapEnd = process.memoryUsage().heapUsed;

  const durations = samples.map(s => s.ms).sort((a, b) => a - b);
  const system5xx = samples.filter(s => s.status >= 500).length;
  const rate429 = samples.filter(s => s.status === 429).length;
  const netErr = samples.filter(s => s.status === 0).length;
  const total = samples.length || 1;

  return {
    vus,
    durationSec: round(elapsedMs / 1000),
    requests: samples.length,
    throughputRps: round(samples.length / (elapsedMs / 1000)),
    p50Ms: percentile(durations, 0.5),
    p95Ms: percentile(durations, 0.95),
    p99Ms: percentile(durations, 0.99),
    maxMs: round(durations.at(-1) || 0),
    system5xx,
    rateLimited429: rate429,
    networkErrors: netErr,
    errorRatePct: round(((system5xx + netErr) / total) * 100),
    cpuPct,
    rssPeakMiB: toMiB(rssPeak),
    heapDeltaMiB: round(toMiB(heapEnd) - toMiB(heapStart)),
    eventLoopP95Ms: round(loop.percentile(95) / 1e6),
    dbActivePeak: pool ? dbActivePeak : null,
  };
}

function buildSvgChart(results) {
  const W = 820, H = 320, padL = 95, padB = 45, padT = 36, padR = 25;
  const maxRps = Math.max(1, ...results.map(r => r.throughputRps));
  const maxP95 = Math.max(1, ...results.map(r => r.p95Ms));
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const groupW = plotW / results.length;

  const bars = results.map((r, i) => {
    const x = padL + i * groupW + 14;
    const bw = Math.max(18, (groupW - 36) / 2);
    const hRps = (r.throughputRps / maxRps) * plotH;
    const hP95 = (r.p95Ms / maxP95) * plotH;
    return `
      <rect x="${x}" y="${padT + plotH - hRps}" width="${bw}" height="${hRps}" fill="#2563eb" rx="3"/>
      <text x="${x + bw / 2}" y="${padT + plotH - hRps - 5}" text-anchor="middle" font-size="10" fill="#1e3a8a">${r.throughputRps}</text>
      <rect x="${x + bw + 6}" y="${padT + plotH - hP95}" width="${bw}" height="${hP95}" fill="#ea580c" rx="3"/>
      <text x="${x + bw + 6 + bw / 2}" y="${padT + plotH - hP95 - 5}" text-anchor="middle" font-size="10" fill="#9a3412">${r.p95Ms}ms</text>
      <text x="${x + bw + 3}" y="${H - 18}" text-anchor="middle" font-size="11" font-weight="600" fill="#111827">${r.scenario}</text>
    `;
  }).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" style="background:#fff;font-family:system-ui,sans-serif">
  <text x="${W / 2}" y="22" text-anchor="middle" font-size="14" font-weight="700" fill="#111827">FORME Studio — 5 Performance Scenarios (Blue: RPS | Orange: p95 Latency ms)</text>
  <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="#d1d5db"/>
  ${bars}
</svg>`;
}

let appObj = null;
let pool = null;
const base = externalTarget || await (async () => {
  appObj = await createApp({ file: dbUrl || ':memory:', demo: false });
  appObj.server.listen(0, '127.0.0.1');
  await once(appObj.server, 'listening');
  return `http://127.0.0.1:${appObj.server.address().port}`;
})();

if (dbUrl && /^postgres/i.test(dbUrl)) {
  pool = new pg.Pool({ connectionString: dbUrl, max: 2 });
}

const d = s => (quick ? Math.max(2, Math.round(s / 5)) : s);

try {
  console.log(`Running 5-scenario load test against ${base} (mode=${quick ? 'quick' : 'full'}, db=${dbUrl ? 'postgres' : 'sqlite:memory'}) ...`);

  const scenarios = [
    { scenario: '1. Load', stages: [{ vus: 25, durationSec: d(20) }] },
    { scenario: '2. Stress', stages: [{ vus: 20, durationSec: d(10) }, { vus: 50, durationSec: d(10) }, { vus: 80, durationSec: d(10) }] },
    { scenario: '3. Spike', stages: [{ vus: 10, durationSec: d(5) }, { vus: 90, durationSec: d(10) }, { vus: 10, durationSec: d(5) }] },
    { scenario: '4. Soak', stages: [{ vus: 25, durationSec: d(30) }] },
    { scenario: '5. Breakpoint', stages: [{ vus: 40, durationSec: d(8) }, { vus: 80, durationSec: d(8) }, { vus: 120, durationSec: d(8) }] },
  ];

  const results = [];
  for (const sc of scenarios) {
    const stageOutputs = [];
    for (const st of sc.stages) {
      const r = await runStage({ base, vus: st.vus, durationSec: st.durationSec, pool });
      stageOutputs.push(r);
    }
    const peak = stageOutputs.reduce((a, b) => (b.vus >= a.vus ? b : a), stageOutputs[0]);
    const totalReqs = stageOutputs.reduce((n, s) => n + s.requests, 0);
    const total5xx = stageOutputs.reduce((n, s) => n + s.system5xx, 0);
    const summary = {
      scenario: sc.scenario,
      peakVus: peak.vus,
      totalRequests: totalReqs,
      throughputRps: peak.throughputRps,
      p50Ms: peak.p50Ms,
      p95Ms: peak.p95Ms,
      p99Ms: peak.p99Ms,
      maxMs: Math.max(...stageOutputs.map(s => s.maxMs)),
      system5xx: total5xx,
      rateLimited429: stageOutputs.reduce((n, s) => n + s.rateLimited429, 0),
      errorRatePct: peak.errorRatePct,
      cpuPct: Math.max(...stageOutputs.map(s => s.cpuPct)),
      rssPeakMiB: Math.max(...stageOutputs.map(s => s.rssPeakMiB)),
      heapDeltaMiB: round(stageOutputs.reduce((n, s) => n + s.heapDeltaMiB, 0)),
      eventLoopP95Ms: Math.max(...stageOutputs.map(s => s.eventLoopP95Ms)),
      dbActivePeak: pool ? Math.max(...stageOutputs.map(s => s.dbActivePeak || 0)) : null,
      stages: stageOutputs,
    };
    results.push(summary);
    console.log(`  ✔ ${summary.scenario}: peak=${summary.peakVus} VUs | ${summary.throughputRps} RPS | p95=${summary.p95Ms}ms | 5xx=${summary.system5xx} | CPU=${summary.cpuPct}% | RSS=${summary.rssPeakMiB}MiB`);
  }

  await mkdir(outDir, { recursive: true });
  const payload = {
    generatedAt: new Date().toISOString(),
    target: base,
    database: dbUrl ? 'postgresql' : 'sqlite:memory',
    mode: quick ? 'quick' : 'full',
    logicalCpus: os.cpus().length,
    results,
  };
  await writeFile(resolve(outDir, 'summary.json'), JSON.stringify(payload, null, 2));
  await writeFile(resolve(outDir, 'charts.svg'), buildSvgChart(results));

  const mdLines = [
    '# Báo cáo Load Testing 5 Kịch bản & 4 Golden Signals — FORME Studio',
    '',
    `- **Target:** \`${base}\` | **Database:** \`${payload.database}\` | **CPUs:** ${payload.logicalCpus}`,
    `- **Thời điểm đo:** ${payload.generatedAt}`,
    '',
    '| Kịch bản | Peak VUs | Tổng Req | Throughput (RPS) | p50 (ms) | p95 (ms) | p99 (ms) | Lỗi 5xx | CPU (%) | RAM RSS Peak (MiB) | Heap Delta (MiB) |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...results.map(r => `| ${r.scenario} | ${r.peakVus} | ${r.totalRequests} | ${r.throughputRps} | ${r.p50Ms} | ${r.p95Ms} | ${r.p99Ms} | ${r.system5xx} | ${r.cpuPct}% | ${r.rssPeakMiB} | ${r.heapDeltaMiB} |`),
    '',
    '![5 Scenarios Chart](./charts.svg)',
  ];
  await writeFile(resolve(outDir, 'summary.md'), mdLines.join('\n'));
  console.log(`Saved evidence -> ${outDir}`);
} finally {
  if (pool) await pool.end();
  if (appObj) {
    await new Promise(r => appObj.server.close(r));
    await appObj.store.close();
  }
}

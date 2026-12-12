// AI Vision benchmark through the real gateway: step 1 (validate-and-matting), cache miss
// (1, 2 and 3 garments) and SHA-256 cache hit, against a running AI service on a GPU.
// The gateway runs in this process on SQLite :memory:; it never touches the app's .env DB.
import { once } from 'node:events';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { basename, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';

const help = `Usage: node scripts/ai-benchmark.mjs --images <dir> [options]
  --images <dir>       Person photos (jpg/png); one fresh session per photo
  --ai http://127.0.0.1:5001   Running AI service (AI_SERVICE_URL)
  --python <exe>       Interpreter of the AI service, only to record torch/settings
  --step1 8            Photos for POST /api/ai/validate-and-matting
  --miss 5,3,3         Cache-miss runs with 1, 2 and 3 garments (one photo each)
  --hits 9             Cache-hit repeats per cache-miss owner
  --out docs/tuan-15/evidence/ai-benchmark
Flow per photo: new session -> validate-and-matting -> try-on with the prepared image
(202) -> poll /api/jobs/:id -> GET result image. A cache hit repeats the same request
from the same session and must return 200 with cached=true and the same jobId.
Peak VRAM: Windows "GPU Process Memory" dedicated usage of the AI service process,
sampled every 500 ms (includes PyTorch's cached allocator blocks).`;

function options() {
  const values = { images: '', ai: 'http://127.0.0.1:5001', python: '', step1: '8', miss: '5,3,3', hits: '9',
    out: 'docs/tuan-15/evidence/ai-benchmark' };
  const args = process.argv.slice(2);
  if (args.includes('--help')) { console.log(help); process.exit(0); }
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i].slice(2);
    if (!args[i].startsWith('--') || !Object.hasOwn(values, key) || !args[i + 1]) throw Error(help);
    values[key] = args[i + 1];
  }
  const miss = values.miss.split(',').map(Number);
  if (!values.images || miss.length !== 3 || miss.some(n => !Number.isInteger(n) || n < 0 || n > 20)) throw Error(help);
  return { ...values, step1: Number(values.step1), hits: Number(values.hits), miss, out: resolve(values.out) };
}
const opt = options();
const round = n => Math.round(n * 10) / 10;
const percentile = (sorted, p) => sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] : null;
function stats(values) {
  const sorted = values.filter(v => v != null).sort((a, b) => a - b);
  if (!sorted.length) return { n: 0 };
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  return { n: sorted.length, meanMs: round(mean), p50Ms: percentile(sorted, .5), p95Ms: percentile(sorted, .95),
    p99Ms: percentile(sorted, .99), minMs: sorted[0], maxMs: sorted.at(-1) };
}
const GARMENTS = [['rose-knit'], ['sage-tee', 'blue-jeans'], ['sage-tee', 'blue-jeans', 'navy-blazer']];

// ---- VRAM sampler (Windows performance counters, any GPU vendor) ----
function aiPid() {
  const port = new URL(opt.ai).port || '80';
  const out = execFileSync('powershell', ['-NoProfile', '-Command',
    `(Get-NetTCPConnection -LocalPort ${port} -State Listen | Select-Object -First 1).OwningProcess`], { encoding: 'utf8' });
  return Number(out.trim()) || null;
}
const vram = [];
function startVramSampler(pid) {
  if (process.platform !== 'win32' || !pid) return null;
  const script = `$ErrorActionPreference='SilentlyContinue'; while ($true) { $s = (Get-Counter "\\GPU Process Memory(pid_${pid}_*)\\Dedicated Usage").CounterSamples | Measure-Object -Property CookedValue -Sum; [Console]::Out.WriteLine("$([DateTimeOffset]::Now.ToUnixTimeMilliseconds()),$([int64]$s.Sum)"); [Console]::Out.Flush(); Start-Sleep -Milliseconds 500 }`;
  const child = spawn('powershell', ['-NoProfile', '-Command', script], { stdio: ['ignore', 'pipe', 'ignore'] });
  let rest = '';
  child.stdout.on('data', chunk => {
    const lines = (rest + chunk).split(/\r?\n/); rest = lines.pop();
    for (const line of lines) { const [t, b] = line.split(',').map(Number); if (t && Number.isFinite(b)) vram.push([t, b]); }
  });
  return child;
}
const gib = bytes => Math.round(bytes / 2 ** 30 * 100) / 100;
const peakVram = (from, to) => {
  const inside = vram.filter(([t]) => t >= from && t <= to).map(([, b]) => b);
  return inside.length ? gib(Math.max(...inside)) : null;
};

// ---- environment ----
const metadata = { startedAt: new Date().toISOString(), node: process.version, os: `${os.type()} ${os.release()} ${os.arch()}`,
  cpu: os.cpus()[0]?.model?.trim(), logicalCpus: os.cpus().length, ramGiB: round(os.totalmem() / 1024 ** 3),
  database: 'SQLite :memory: (gateway in this process)', topology: 'benchmark client + gateway in one Node process -> AI service over HTTP loopback',
  options: { ...opt, out: undefined }, percentileMethod: 'nearest rank',
  timing: { acceptMs: 'POST /api/ai/try-on until the 202/200 response body is read',
    endToEndMs: 'POST /api/ai/try-on until the result image (GET /api/media/:id) is fully read; polling every 250 ms',
    step1Ms: 'POST /api/ai/validate-and-matting until the prepared 768x1024 image is read' } };
try { metadata.gitRevision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { metadata.gitRevision = 'unknown'; }
if (process.platform === 'win32') {
  try {
    metadata.gpuDrivers = JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command',
      'Get-CimInstance Win32_VideoController | Select-Object Name,DriverVersion | ConvertTo-Json -Compress'], { encoding: 'utf8' }));
  } catch { /* optional */ }
}
if (opt.python) {
  try {
    metadata.aiRuntime = JSON.parse(execFileSync(opt.python, ['-c', `import sys, json, torch; sys.path.insert(0, 'ai-service')
from catvton.config import CatVtonSettings
s = CatVtonSettings.from_env()
print(json.dumps({'torch': torch.__version__, 'hip': getattr(torch.version, 'hip', None), 'cuda': torch.version.cuda,
  'scheduler': s.scheduler, 'steps': s.steps, 'guidanceScale': s.guidance_scale, 'seed': s.seed, 'precision': s.precision,
  'resolution': f'{s.width}x{s.height}', 'offload': s.offload, 'attentionChunk': s.attention_chunk}))`], { encoding: 'utf8', env: process.env }).trim().split('\n').at(-1));
  } catch (error) { metadata.aiRuntime = { error: error.message.split('\n')[0] }; }
}

// ---- gateway ----
process.env.AI_SERVICE_URL = opt.ai;
const { createApp } = await import('../backend/src/server.mjs');
const { server } = await createApp({ file: ':memory:', demo: false });
server.listen(0, '127.0.0.1'); await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
const rows = ['phase,photo,items,status,code,accept_ms,end_to_end_ms,polls,cached,job_id'];

function client() {
  let cookie = '';
  return async (path, body, method = body === undefined ? 'GET' : 'POST') => {
    const response = await fetch(base + path, { method, signal: AbortSignal.timeout(900_000),
      headers: { Cookie: cookie, Origin: base, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    const data = response.headers.get('content-type')?.includes('json') ? await response.json() : Buffer.from(await response.arrayBuffer());
    return { status: response.status, data };
  };
}

async function tryOn(request, personImage, items) {
  const begin = performance.now();
  const queued = await request('/api/ai/try-on', { personImage, items: items.map(id => ({ id })) });
  const acceptMs = round(performance.now() - begin);
  let job = queued.data, polls = 0;
  if (![200, 202].includes(queued.status)) return { status: queued.status, code: job.code, acceptMs, polls };
  while (['queued', 'processing'].includes(job.status)) {
    await delay(250); polls++;
    const polled = await request('/api/jobs/' + job.jobId);
    if (polled.status !== 200) return { status: polled.status, code: polled.data.code, acceptMs, polls };
    job = polled.data;
  }
  if (job.status !== 'completed') return { status: queued.status, code: job.errorCode || 'FAILED', acceptMs, polls, job };
  const image = await request(job.imageUrl);
  const endToEndMs = round(performance.now() - begin);
  return { status: queued.status, imageStatus: image.status, acceptMs, endToEndMs, polls, job, cached: queued.data.cached === true };
}

const photos = (await readdir(opt.images)).filter(f => /\.(jpe?g|png)$/i.test(f)).sort();
const needed = Math.max(opt.step1, opt.miss.reduce((a, b) => a + b, 0)) + 1;
if (photos.length < needed) throw Error(`Need ${needed} photos in ${opt.images}, found ${photos.length}`);
const dataUri = async file => `data:image/${/png$/i.test(file) ? 'png' : 'jpeg'};base64,` + (await readFile(resolve(opt.images, file))).toString('base64');

const pid = aiPid();
metadata.aiServicePid = pid;
const sampler = startVramSampler(pid);
await delay(1500);
const results = { metadata, phases: {} };
try {
  const status = (await client()('/api/ai/status')).data;
  if (!status.ready) throw Error('AI service not ready: ' + status.message);
  metadata.aiStatus = { engine: status.engine, modelVersion: status.modelVersion, preprocessingVersion: status.preprocessingVersion,
    device: status.device, accelerator: status.accelerator, offload: status.offload, modelLoadedAtStart: status.modelLoaded };
  console.log('AI service:', metadata.aiStatus.engine, metadata.aiStatus.accelerator, 'pid', pid);

  // Cold start: the first request loads weights and tunes GPU kernels. Reported apart.
  {
    const request = client(); const photo = photos.at(-1);
    const from = Date.now(), t = performance.now();
    const prepared = await request('/api/ai/validate-and-matting', { image: await dataUri(photo), keepBackground: true });
    const step1Ms = round(performance.now() - t);
    const run = await tryOn(request, prepared.data.image, GARMENTS[0]);
    results.phases.coldStart = { photo, step1Ms, ...run, job: undefined, peakVramGiB: peakVram(from, Date.now()) };
    rows.push(['cold', photo, 1, run.status, run.code || '', run.acceptMs, run.endToEndMs ?? '', run.polls, run.cached ?? '', run.job?.jobId ?? ''].join(','));
    console.log('cold start', results.phases.coldStart);
  }

  // Step 1: validate-and-matting, one session per photo.
  const step1 = [], step1Errors = [];
  const prepared = new Map();
  const stepFrom = Date.now();
  for (const photo of photos.slice(0, Math.max(opt.step1, needed - 1))) {
    const request = client();
    const t = performance.now();
    const res = await request('/api/ai/validate-and-matting', { image: await dataUri(photo), keepBackground: true });
    const ms = round(performance.now() - t);
    const ok = res.status === 200 && res.data.validationVerified === true;
    if (step1.length + step1Errors.length < opt.step1) (ok ? step1 : step1Errors).push(ok ? ms : { photo, status: res.status, code: res.data.code });
    if (ok) prepared.set(photo, { request, image: res.data.image, framing: res.data.framing });
    rows.push(['step1', photo, 0, res.status, res.data.code || '', ms, '', '', '', ''].join(','));
  }
  results.phases.step1 = { ...stats(step1), errors: step1Errors.length, errorDetails: step1Errors,
    framings: [...prepared.values()].slice(0, opt.step1).reduce((m, p) => ({ ...m, [p.framing]: (m[p.framing] || 0) + 1 }), {}),
    peakVramGiB: peakVram(stepFrom, Date.now()) };
  console.log('step1', results.phases.step1);

  // Cache miss: 1, 2 and 3 garments, a different photo (and owner) each run.
  const owners = [];
  const usable = [...prepared.keys()];
  let next = 0;
  for (const [index, count] of opt.miss.entries()) {
    const items = GARMENTS[index], accept = [], e2e = [], errors = [];
    const from = Date.now();
    for (let i = 0; i < count; i++) {
      const photo = usable[next++];
      const { request, image } = prepared.get(photo);
      const run = await tryOn(request, image, items);
      rows.push(['miss', photo, items.length, run.status, run.code || '', run.acceptMs, run.endToEndMs ?? '', run.polls, run.cached ?? '', run.job?.jobId ?? ''].join(','));
      if (run.status === 202 && run.imageStatus === 200) {
        accept.push(run.acceptMs); e2e.push(run.endToEndMs); owners.push({ photo, request, image, items, jobId: run.job.jobId });
      } else errors.push({ photo, status: run.status, code: run.code });
      console.log(`miss ${items.length} item(s) ${photo}: ${run.status} ${run.endToEndMs ?? run.code} ms`);
    }
    results.phases[`miss${items.length}`] = { items, accept: stats(accept), endToEnd: stats(e2e), errors: errors.length, errorDetails: errors,
      peakVramGiB: peakVram(from, Date.now()) };
  }

  // Cache hit: same owner, same input, same model -> 200, cached=true, same jobId.
  const hits = [], hitErrors = [];
  const hitFrom = performance.now();
  for (let round_ = 0; round_ < opt.hits; round_++) {
    for (const owner of owners) {
      const run = await tryOn(owner.request, owner.image, owner.items);
      const ok = run.status === 200 && run.cached && run.job?.jobId === owner.jobId && run.imageStatus === 200;
      rows.push(['hit', owner.photo, owner.items.length, run.status, run.code || '', run.acceptMs, run.endToEndMs ?? '', run.polls, run.cached ?? '', run.job?.jobId ?? ''].join(','));
      (ok ? hits : hitErrors).push(ok ? run.endToEndMs : { photo: owner.photo, status: run.status, code: run.code, cached: run.cached });
    }
  }
  const hitSeconds = (performance.now() - hitFrom) / 1000;
  results.phases.hit = { ...stats(hits), errors: hitErrors.length, errorDetails: hitErrors.slice(0, 5),
    errorRatePct: round(100 * hitErrors.length / ((hits.length + hitErrors.length) || 1)),
    throughputRps: round((hits.length + hitErrors.length) / hitSeconds), concurrency: 1,
    note: 'Sequential requests; latency covers the full request incl. result image download.' };
  console.log('hit', results.phases.hit);
} finally {
  sampler?.kill();
  server.close();
}
results.metadata.finishedAt = new Date().toISOString();
results.metadata.vramSamples = vram.length;
results.metadata.peakVramGiBOverall = vram.length ? gib(Math.max(...vram.map(([, b]) => b))) : null;
await mkdir(opt.out, { recursive: true });
await writeFile(resolve(opt.out, 'summary.json'), JSON.stringify(results, null, 2) + '\n');
await writeFile(resolve(opt.out, 'requests.csv'), rows.join('\n') + '\n');
await writeFile(resolve(opt.out, 'vram.csv'), ['epoch_ms,dedicated_bytes', ...vram.map(v => v.join(','))].join('\n') + '\n');
console.log('wrote', basename(opt.out) + '/summary.json, requests.csv, vram.csv');
process.exit(0);

/**
 * Real Docker Chaos Test (PostgreSQL Container Stop/Start)
 * Usage:
 *   1. Ensure `docker compose up -d postgres` and backend server running on http://127.0.0.1:5173
 *   2. Run: node scripts/chaos-docker.mjs [baseUrl]
 */
import { execSync } from 'node:child_process';

const base = (process.argv[2] || 'http://127.0.0.1:5173').replace(/\/$/, '');

async function probe(label) {
  const live = await fetch(`${base}/api/health`);
  const ready = await fetch(`${base}/api/health/ready`);
  const body = await ready.json().catch(() => ({}));
  console.log(`[${label}] /api/health=${live.status} | /api/health/ready=${ready.status} | status=${body.status} | db=${body.dependencies?.db?.status}`);
  return { liveStatus: live.status, readyStatus: ready.status, body };
}

console.log(`=== Docker PostgreSQL Chaos Test against ${base} ===`);
await probe('BEFORE');

console.log('>> Stopping Docker container: postgres ...');
execSync('docker compose stop postgres', { stdio: 'inherit' });
await new Promise(r => setTimeout(r, 1000));
const down = await probe('DURING OUTAGE');
if (down.readyStatus !== 503) {
  console.error(`EXPECTED 503 during DB outage, got ${down.readyStatus}`);
  process.exitCode = 1;
}

console.log('>> Restarting Docker container: postgres ...');
const t0 = Date.now();
execSync('docker compose start postgres', { stdio: 'inherit' });
let recovered = false;
for (let i = 0; i < 20; i++) {
  await new Promise(r => setTimeout(r, 500));
  const check = await probe(`RECOVERY #${i + 1}`);
  if (check.readyStatus === 200) {
    console.log(`>> RECOVERED in ${Date.now() - t0} ms (MTTR)`);
    recovered = true;
    break;
  }
}
if (!recovered) {
  console.error('Database did not recover within timeout.');
  process.exitCode = 1;
}

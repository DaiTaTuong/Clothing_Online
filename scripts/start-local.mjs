// Start both local services using the project's Python and source frontend.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const python = ['.venv', '.venv-ai'].map(dir => resolve(root, process.platform === 'win32' ? `${dir}/Scripts/python.exe` : `${dir}/bin/python`)).find(existsSync);
if (!python) {
  console.error('Missing project .venv. See docs/VITON_HD.md.');
  process.exit(1);
}
const aiUrl = new URL(process.env.AI_SERVICE_URL || 'http://127.0.0.1:5001');
if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(aiUrl.hostname) || aiUrl.protocol !== 'http:') {
  console.error('dev:ai starts a local AI service. Configure AI_SERVICE_URL=http://127.0.0.1:5001.');
  process.exit(1);
}
const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) {
    if (child.exitCode !== null || !child.pid) continue;
    if (process.platform === 'win32') {
      // Stop only the process trees created by this launcher, including Python's venv redirector.
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else child.kill('SIGTERM');
  }
}
function start(command, args, env = process.env) {
  const child = spawn(command, args, { cwd: root, stdio: 'inherit', env });
  children.push(child);
  child.on('error', error => { console.error(error.message); stop(1); });
  child.on('exit', code => { if (!stopping) stop(code ?? 1); });
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
start(python, ['-X', 'utf8', '-u', 'ai-service/app.py'],
  { ...process.env, AI_HOST: aiUrl.hostname, AI_PORT: aiUrl.port || '80' });
start(process.execPath, ['--env-file-if-exists=.env', 'backend/src/server.mjs', '--dev']);
console.log('Starting web + AI. Keep this terminal open; Ctrl+C stops both services.');

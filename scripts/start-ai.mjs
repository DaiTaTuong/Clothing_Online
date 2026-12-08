import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const python = ['.venv', '.venv-ai'].map(dir => resolve(root, process.platform === 'win32' ? `${dir}/Scripts/python.exe` : `${dir}/bin/python`)).find(existsSync);
if (!python) {
  console.error('Missing project .venv. Install the Python environment described in docs/VITON_HD.md first.');
  process.exit(1);
}
const child = spawn(python, ['-X', 'utf8', '-u', 'ai-service/app.py'], { cwd: root, stdio: 'inherit' });
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });

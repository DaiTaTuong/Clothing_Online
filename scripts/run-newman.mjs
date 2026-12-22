import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createApp } from '../backend/src/server.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const collectionRel = 'docs/postman/FORME_Studio_API.postman_collection.json';

// Use deterministic local mode & rule-based stylist fallback during automated contract testing
delete process.env.LLM_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.COGNITO_USER_POOL_ID;
delete process.env.COGNITO_CLIENT_ID;

const { server, store } = await createApp({ file: ':memory:', demo: true });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseUrl = `http://127.0.0.1:${server.address().port}`;

try {
  const cmd = [
    `npx --yes newman run "${collectionRel}"`,
    '--folder "01. Happy Path - End-to-End Flow"',
    '--folder "02. Negative & Security Cases"',
    '--folder "04. Orders & API Lifecycle (v1 -> v2)"',
    `--env-var "baseUrl=${baseUrl}"`,
    '--color off',
  ].join(' ');
  console.log(`Running Newman against ${baseUrl} ...`);
  const child = spawn(cmd, { cwd: ROOT, stdio: 'inherit', shell: true });
  const [code] = await once(child, 'exit');
  if (code !== 0) process.exitCode = code ?? 1;
} finally {
  await new Promise(r => server.close(r));
  await store.close();
}

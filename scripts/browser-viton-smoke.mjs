// Browser contract smoke test with a fake inference upstream; never runs or trains a model.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';

const originalUrl = process.env.AI_SERVICE_URL;
const input = await sharp({ create: { width: 768, height: 1024, channels: 3, background: '#b8a090' } }).png().toBuffer();
const result = await sharp(input).negate().png().toBuffer();
const uri = value => 'data:image/png;base64,' + value.toString('base64');
let inferenceCalls = 0, failInference = false;
const ai = createServer(async (req, res) => {
  const chunks = []; for await (const chunk of req) chunks.push(chunk);
  const request = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
  let status = 200, body;
  if (req.url === '/health') body = { ready: true, preprocessingReady: true, engine: 'viton-hd', modelVersion: 'browser-contract', preprocessingVersion: 'body25-lip20-v1' };
  else if (req.url.endsWith('validate-and-matting')) body = { success: true, validationVerified: true, engine: 'openpose-body25+lip20', image: request.image, framing: 'half_body', framingLabel: 'Thân trên và hông', supportedSlots: ['top'], warnings: [], keepBackground: true };
  else {
    inferenceCalls++;
    status = failInference ? 503 : 200;
    body = failInference ? { detail: 'Checkpoint chưa sẵn sàng.' } : { success: true, image: uri(result), engine: 'viton-hd', modelVersion: 'browser-contract', framing: 'half_body', warnings: ['Ảnh kiểm thử từ upstream giả lập.'] };
  }
  res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body));
});
ai.listen(0, '127.0.0.1'); await once(ai, 'listening');
process.env.AI_SERVICE_URL = `http://127.0.0.1:${ai.address().port}`;
const { server, store } = await createApp({ file: ':memory:', demo: true });
server.listen(0, '127.0.0.1'); await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  await mkdir('.runtime/qa', { recursive: true });
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/fitting-room?item_id=rose-knit');
  await page.getByText('Dịch vụ thử đồ sẵn sàng.', { exact: true }).waitFor();
  await page.locator('input[type=file]').setInputFiles({ name: 'person.png', mimeType: 'image/png', buffer: input });
  await page.getByRole('button', { name: 'Bước 1: Chuẩn bị ảnh', exact: true }).click();
  await page.getByRole('button', { name: 'Đã chuẩn bị ảnh', exact: true }).waitFor();
  const run = page.getByRole('button', { name: 'Bước 2: Thử đồ', exact: true });
  assert.ok(await run.isEnabled());
  const jeans = page.locator('.wardrobe-list button').filter({ hasText: 'Jeans ống đứng Indigo' });
  await jeans.click(); assert.ok(await run.isDisabled());
  await jeans.click(); assert.ok(await run.isEnabled());
  await run.click();
  await page.getByRole('button', { name: 'Lưu kết quả', exact: true }).waitFor();
  assert.equal(inferenceCalls, 1);
  const rendered = await page.getByAltText('Phối đồ AI').getAttribute('src');
  assert.match(rendered, /^\/api\/media\//);
  await page.getByRole('button', { name: 'Lưu kết quả', exact: true }).click();
  await page.getByRole('button', { name: 'Đã lưu', exact: true }).waitFor();
  await page.getByRole('button', { name: /So sánh/ }).click();
  assert.ok(await page.getByRole('slider').count() > 0);
  await page.screenshot({ path: '.runtime/qa/viton-desktop.png' });

  await page.getByRole('button', { name: 'Lượt thử đã lưu', exact: true }).click();
  await page.getByRole('dialog').getByRole('button').filter({ hasText: 'Áo dệt kim Rosé' }).click();
  await page.waitForURL(/look=/);
  await page.reload();
  await page.getByRole('button', { name: 'Đã lưu', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Trước (Gốc)', exact: true }).click();
  const source = await page.getByAltText('Phối đồ AI').getAttribute('src');
  assert.match(source, /^data:image\/png;base64,/); assert.notEqual(source, rendered);
  await page.getByRole('button', { name: 'Bước 2: Thử đồ', exact: true }).click();
  await page.getByRole('button', { name: 'Lưu kết quả', exact: true }).waitFor();
  assert.equal(inferenceCalls, 1, 'Restored inputs should hit the same model cache');

  // Change the image to avoid the successful cache, then exercise a failed async job.
  failInference = true;
  const changed = await sharp(input).modulate({ brightness: .5 }).png().toBuffer();
  await page.locator('input[type=file]').setInputFiles({ name: 'person-2.png', mimeType: 'image/png', buffer: changed });
  await page.getByRole('button', { name: 'Bước 1: Chuẩn bị ảnh', exact: true }).click();
  await page.getByRole('button', { name: 'Đã chuẩn bị ảnh', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Bước 2: Thử đồ', exact: true }).click();
  await page.locator('.stage-error').filter({ hasText: 'Checkpoint chưa sẵn sàng.' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Lưu kết quả', exact: true }).count(), 0);
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `.runtime/qa/viton-${width === 390 ? 'mobile' : 'tablet'}.png` });
  }
  assert.deepEqual(errors, []);
  console.log('VITON browser PASS: upload → prepare → 202 job → result → save → restore Before/After → cache; failed jobs never become 2D. Upstream is mocked.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await new Promise(resolve => ai.close(resolve));
  await store.close();
  if (originalUrl === undefined) delete process.env.AI_SERVICE_URL; else process.env.AI_SERVICE_URL = originalUrl;
}

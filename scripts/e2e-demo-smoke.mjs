// Full browser rehearsal on an isolated SQLite DB. AI is mocked unless --live-ai is supplied.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import sharp from 'sharp';
import {createApp} from '../backend/src/server.mjs';
import {byId} from '../data/catalog.mjs';

const live = process.argv.includes('--live-ai');
const out = `.runtime/qa/e2e-${live ? 'live-browser' : 'demo'}`;
const originalUrl = process.env.AI_SERVICE_URL;
const report = {startedAt: new Date().toISOString(), ai: live ? 'real-local-service' : 'mocked-contract', database: 'sqlite-memory', checkpoints: []};
const input = live ? await readFile(process.env.E2E_PERSON_IMAGE || 'dataset/test/person/0213.jpg')
  : await sharp({create: {width: 768, height: 1024, channels: 3, background: '#b8a090'}}).png().toBuffer();
const mockResult = await sharp({create: {width: 768, height: 1024, channels: 3, background: '#164472'}}).png().toBuffer();
let ai, browser, app, page;
if (!live) {
  ai = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const data = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {};
    const body = req.url === '/health'
      ? {ready: true, preprocessingReady: true, engine: 'catvton', modelVersion: 'e2e-contract', preprocessingVersion: 'e2e-v1', capabilities: {supportedSlots: ['top', 'outer', 'bottom', 'dress'], maxGarments: 3}}
      : req.url.endsWith('validate-and-matting')
        ? {success: true, validationVerified: true, image: data.image, framing: 'full_body', supportedSlots: ['top', 'outer', 'bottom', 'dress'], engine: 'segformer-b2-clothes', maxGarments: 3}
        : {success: true, image: 'data:image/png;base64,' + mockResult.toString('base64'), framing: 'full_body', engine: 'catvton', modelVersion: 'e2e-contract', warnings: ['Ảnh kiểm thử giả lập, không đánh giá chất lượng AI.']};
    res.writeHead(200, {'Content-Type': 'application/json'}); res.end(JSON.stringify(body));
  });
  ai.listen(0, '127.0.0.1'); await once(ai, 'listening');
  process.env.AI_SERVICE_URL = `http://127.0.0.1:${ai.address().port}`;
} else if (!process.env.AI_SERVICE_URL) {
  throw Error('Set AI_SERVICE_URL to a running real AI service before --live-ai.');
}
// Exercise local rules without sending the rehearsal to external narration services.
delete process.env.OPENAI_API_KEY;
delete process.env.GEMINI_API_KEY;
async function checkpoint(name) {
  report.checkpoints.push({name, at: new Date().toISOString()});
  await page.screenshot({path: `${out}/${String(report.checkpoints.length).padStart(2, '0')}-${name}.png`, fullPage: true});
}
try {
  await mkdir(out, {recursive: true});
  app = await createApp({file: ':memory:', demo: true});
  app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening');
  const base = `http://127.0.0.1:${app.server.address().port}`;
  browser = await chromium.launch({channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true});
  const context = await browser.newContext({viewport: {width: 1440, height: 1000}, ...(process.env.E2E_RECORD_VIDEO === '1' ? {recordVideo: {dir: out + '/video', size: {width: 1440, height: 1000}}} : {})});
  page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', async response => {
    if (response.url().endsWith('/api/ai/try-on') && response.request().method() === 'POST') {
      report.tryOnResponses ||= []; report.tryOnResponses.push({status: response.status(), body: await response.json()});
    }
  });
  await page.goto(base + '/account');
  await page.getByLabel('Địa chỉ email').fill('studio@forme.demo');
  await page.getByLabel('Mật khẩu', {exact: true}).fill('FormeStudio2026!');
  await page.getByRole('button', {name: 'Tiếp tục đăng nhập'}).click();
  await page.waitForURL(base + '/');
  await page.getByLabel('Tìm sản phẩm').fill('Rosé');
  await page.getByLabel('Tìm sản phẩm').press('Enter');
  await page.getByRole('button', {name: byId.get('rose-knit').name, exact: true}).waitFor();
  await checkpoint('shop-search');
  await page.getByRole('button', {name: 'Mở AI Stylist'}).click();
  await page.getByLabel('Tin nhắn Stylist').fill(live ? 'áo sơ mi đi làm cho da ngăm dưới 500k' : 'Phối set đi làm dưới 1,2 triệu');
  const chatResponse = page.waitForResponse(r => (r.url().endsWith('/api/chat') || r.url().endsWith('/api/chat/stream')) && r.request().method() === 'POST');
  await page.getByRole('button', {name: 'Gửi tin nhắn'}).click();
  const chatHttp = await chatResponse;
  const chatText = await chatHttp.text();
  report.chat = chatHttp.headers()['content-type']?.includes('text/event-stream')
    ? JSON.parse(chatText.split(/\r?\n\r?\n/).reverse().find(f => /^event:\s*done$/m.test(f)).split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join(''))
    : JSON.parse(chatText);
  const cards = report.chat.messages.at(-1).cards;
  assert.ok(cards.length >= (live ? 1 : 2));
  await (live ? page.getByRole('link', {name: 'Thử ngay', exact: true}).first() : page.getByRole('link', {name: /Phối cả set này/}).last()).waitFor();
  await checkpoint('stylist');
  if (live) await page.getByRole('link', {name: 'Thử ngay', exact: true}).first().click();
  else await page.getByRole('link', {name: /Phối cả set này/}).last().click();
  await page.waitForURL(/\/fitting-room/);
  report.productIds = live ? [cards[0].productId] : cards.map(c => c.productId);
  const catalog = (await (await page.request.get(base + '/api/products')).json()).items;
  for (const id of report.productIds) {
    const product = catalog.find(p => p.id === id);
    await page.getByLabel('Chọn size cho ' + product.name).selectOption('M');
  }
  await page.getByText('Dịch vụ thử đồ sẵn sàng.', {exact: true}).waitFor();
  await page.locator('input[type=file]').setInputFiles({name: live ? '0213.jpg' : 'contract.png', mimeType: live ? 'image/jpeg' : 'image/png', buffer: input});
  const prep = page.waitForResponse(r => r.url().endsWith('/api/ai/validate-and-matting'));
  await page.getByRole('button', {name: 'Bước 1: Chuẩn bị ảnh', exact: true}).click();
  const prepResponse = await prep;
  assert.equal(prepResponse.status(), 200);
  const {image, ...preparation} = await prepResponse.json(); report.preparation = preparation;
  await page.getByRole('button', {name: 'Đã chuẩn bị ảnh', exact: true}).waitFor();
  await checkpoint('prepared');
  const queued = page.waitForResponse(r => r.url().endsWith('/api/ai/try-on') && r.request().method() === 'POST');
  await page.getByRole('button', {name: 'Bước 2: Thử đồ', exact: true}).click();
  assert.equal((await queued).status(), 202);
  await page.getByRole('button', {name: 'Lưu kết quả', exact: true}).waitFor({timeout: live ? 900000 : 30000});
  const savedResponse = page.waitForResponse(r => /\/api\/try-ons\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH');
  await page.getByRole('button', {name: 'Lưu kết quả', exact: true}).click();
  report.saved = await (await savedResponse).json();
  await page.getByRole('button', {name: /So sánh/}).click();
  await page.getByRole('slider', {name: 'Thanh kéo so sánh trước và sau'}).fill('35');
  await checkpoint('before-after');
  const cached = page.waitForResponse(r => r.url().endsWith('/api/ai/try-on') && r.request().method() === 'POST');
  await page.getByRole('button', {name: 'Bước 2: Thử đồ', exact: true}).click();
  const cachedResponse = await cached;
  const cachedBody = await cachedResponse.json();
  assert.equal(cachedResponse.status(), 200); assert.equal(cachedBody.cached, true);
  assert.equal(cachedBody.jobId, report.saved.jobId);
  await page.getByRole('button', {name: 'Lưu kết quả', exact: true}).waitFor();
  await page.getByRole('button', {name: 'Mua ngay cả bộ (Đi tới Tính tiền)', exact: true}).click();
  await page.waitForURL(/\/checkout/);
  await page.getByRole('heading', {name: 'Tính tiền', exact: true}).waitFor();
  report.cart = await (await page.request.get(base + '/api/cart')).json();
  assert.equal(report.cart.count, report.productIds.length);
  assert.ok(report.cart.items.every(item => item.size === 'M' && item.quantity === 1));
  await page.getByLabel('Họ và tên').fill('Nguyễn Phúc Thành');
  await page.getByRole('textbox', {name: 'Số điện thoại'}).fill('0901234567');
  await page.getByRole('textbox', {name: 'Địa chỉ nhận hàng'}).fill('12 Nguyễn Trãi, TP.HCM');
  await checkpoint('checkout');
  const orderResponse = page.waitForResponse(r => r.url().endsWith('/api/orders') && r.request().method() === 'POST');
  await page.getByRole('button', {name: 'Đặt hàng', exact: true}).click();
  const response = await orderResponse; assert.equal(response.status(), 201);
  report.order = (await response.json()).order;
  assert.equal(report.order.tryOnJobId, report.saved.jobId);
  assert.equal(await page.evaluate(() => sessionStorage.getItem('forme.tryOnJobId')), null);
  await page.getByRole('heading', {name: 'Đặt hàng thành công'}).waitFor();
  await page.getByRole('button', {name: 'Giỏ hàng (0)', exact: true}).waitFor();
  await checkpoint('order-success');
  await page.getByRole('link', {name: 'Tài khoản', exact: true}).first().click();
  await page.getByText('Đã thử đồ AI', {exact: false}).waitFor();
  await page.locator('.history-item').first().click();
  await page.waitForURL(/look=/);
  await page.getByRole('button', {name: 'Đã lưu', exact: true}).waitFor();
  await page.reload();
  await page.getByRole('button', {name: 'Đã lưu', exact: true}).waitFor();
  await page.getByRole('button', {name: 'Trước (Gốc)', exact: true}).click();
  const source = await page.getByAltText('Phối đồ AI').getAttribute('src');
  assert.match(source, /^data:image/);
  await checkpoint('restored-history');
  assert.deepEqual(errors, []);
  report.status = 'passed';
  await context.close();
  console.log(`E2E PASS (${report.ai}): login → shop/search → Stylist → fitting → prepare → async AI → save/compare/cache → buy outfit → COD → linked order → restore history.`);
} catch (error) {
  report.status = 'failed'; report.error = error.stack;
  if (page && !page.isClosed()) await page.screenshot({path: out + '/failure.png', fullPage: true}).catch(() => {});
  throw error;
} finally {
  report.finishedAt = new Date().toISOString();
  await writeFile(out + '/report.json', JSON.stringify(report, null, 2));
  await browser?.close();
  if (app) {await new Promise(resolve => app.server.close(resolve)); await app.store.close();}
  if (ai) await new Promise(resolve => ai.close(resolve));
  if (originalUrl === undefined) delete process.env.AI_SERVICE_URL; else process.env.AI_SERVICE_URL = originalUrl;
}

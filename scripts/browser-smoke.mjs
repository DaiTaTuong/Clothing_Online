import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';
import { products } from '../data/catalog.mjs';

// Deterministic demo QA: isolated SQLite and local fallback, with no external AI calls.
for (const key of ['AI_SERVICE_URL', 'GEMINI_API_KEY', 'OPENAI_API_KEY', 'FASHN_API_KEY', 'REPLICATE_API_TOKEN']) delete process.env[key];
const { server, store } = await createApp({ file: ':memory:', demo: true });
server.listen(0, '127.0.0.1'); await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;
const out = '.runtime/qa', errors = [], checks = [];
let browser;

async function noOverflow(page, label) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label);
  const dialog = page.getByRole('dialog');
  if (await dialog.count()) assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1), label + ' dialog');
}
async function productCount(page, count) {
  await page.waitForFunction(n => document.querySelectorAll('.product-grid .product').length === n, count);
}
async function searchAction(page, action) {
  const [response] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/search') && r.request().method() === 'POST'), action()]);
  const result = await response.json();
  if (result.results.length) await productCount(page, result.results.length);
  else await page.getByRole('heading', { name: 'Không có sản phẩm phù hợp' }).waitFor();
  return result;
}
async function cartRequest(page, method, data) {
  const response = await page.request.fetch(base + '/api/cart/items', { method, data });
  assert.equal(response.status(), 200); return response.json();
}
async function register(page, name, email) {
  await page.getByRole('link', { name: 'Tài khoản', exact: true }).click();
  await page.getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await page.getByLabel('Tên của bạn').fill(name);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill('DemoPassword2026');
  await page.locator('form').getByRole('button', { name: 'Đăng ký' }).click();
  await page.getByRole('heading', { name: `Chào ${name}.`, exact: true }).waitFor();
}

try {
  await mkdir(out, { recursive: true });
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1024 }, acceptDownloads: true });
  const page = await context.newPage(); page.setDefaultTimeout(12000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base); await productCount(page, 8);
  await page.getByText(`${products.length} sản phẩm`, { exact: true }).waitFor();
  while (await page.getByRole('button', { name: 'Xem thêm sản phẩm' }).count()) {
    const previous = await page.locator('.product').count();
    const response = page.waitForResponse(r => r.url().endsWith('/api/search') && r.request().postDataJSON()?.page > 1);
    await page.getByRole('button', { name: 'Xem thêm sản phẩm' }).click();
    await productCount(page, previous + (await (await response).json()).results.length);
  }
  assert.equal(new Set(await page.locator('.product-name').allTextContents()).size, products.length);
  checks.push('Desktop: server pagination loads all products without duplicates');
  const budget = await searchAction(page, () => page.getByLabel('Ngân sách tối đa').selectOption('350000'));
  assert.ok(budget.results.every(r => r.product.price <= 350000));
  await searchAction(page, () => page.getByRole('button', { name: 'Đầm liền', exact: true }).click());
  await searchAction(page, () => page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).first().click());
  await searchAction(page, () => page.getByLabel('Ngân sách tối đa').selectOption('500000'));
  await searchAction(page, () => page.getByLabel('Size còn hàng').selectOption('XL'));
  const sorted = await searchAction(page, () => page.getByLabel('Sắp xếp').selectOption('price-asc'));
  assert.ok(sorted.results.every(r => r.product.price <= 500000 && r.product.stock.XL > 0));
  const prices = sorted.results.map(r => r.product.price);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  await page.screenshot({ path: out + '/shop-desktop.png', fullPage: true });
  checks.push('Shop: budget/size filters, sorting, empty result and reset');

  await page.getByRole('button', { name: 'Mở AI Stylist' }).click();
  await page.getByLabel('Tin nhắn Stylist').fill('Phối set đi làm dưới 1,2 triệu');
  await page.getByRole('button', { name: 'Gửi tin nhắn' }).click();
  const setLink = page.getByRole('link', { name: /Phối cả set này/ }); await setLink.waitFor();
  const ids = new URL(await setLink.getAttribute('href'), base).searchParams.get('items').split(',');
  assert.ok(ids.length >= 2); await page.screenshot({ path: out + '/chat-desktop.png' });
  await setLink.click();
  await page.waitForFunction(n => document.querySelectorAll('.fit-wardrobe select[aria-label^="Chọn size"]').length === n, ids.length);
  const sizes = page.locator('.fit-wardrobe select[aria-label^="Chọn size"]');
  await sizes.nth(0).selectOption('S'); await sizes.nth(1).selectOption('M');
  const addSet = page.getByRole('button', { name: /^Thêm cả bộ/ });
  let response = page.waitForResponse(r => r.url().endsWith('/api/cart/items') && r.request().method() === 'POST');
  await addSet.click(); let cart = await (await response).json();
  assert.equal(cart.count, ids.length);
  assert.deepEqual(new Set(cart.items.map(item => item.productId)), new Set(ids));
  assert.deepEqual(new Set(cart.items.map(item => item.size)), new Set(['S', 'M']));
  assert.equal(cart.total, cart.items.reduce((sum, item) => sum + item.product.price * item.quantity, 0));
  await page.getByRole('button', { name: `Giỏ hàng (${ids.length})`, exact: true }).waitFor();
  checks.push('K09: Chat → set → fitting slots → chosen sizes → cart');

  const full = cart.items[0];
  await cartRequest(page, 'PATCH', { productId: full.productId, size: full.size, quantity: full.product.stock[full.size] });
  const before = await (await page.request.get(base + '/api/cart')).json();
  response = page.waitForResponse(r => r.url().endsWith('/api/cart/items') && r.request().method() === 'POST');
  await addSet.click(); assert.equal((await response).status(), 422);
  await page.getByRole('alert').filter({ hasText: 'Giỏ hàng chưa thay đổi' }).waitFor();
  assert.deepEqual(await (await page.request.get(base + '/api/cart')).json(), before);
  for (const item of before.items) await cartRequest(page, 'DELETE', { productId: item.productId, size: item.size });
  await page.reload(); await sizes.nth(1).waitFor();
  response = page.waitForResponse(r => r.url().endsWith('/api/cart/items') && r.request().method() === 'POST');
  await addSet.click(); cart = await (await response).json(); assert.equal(cart.count, ids.length);
  checks.push('Stock rejection adds no partial set and shows an inline error');

  const image = await sharp({ create: { width: 480, height: 720, channels: 3, background: '#dcdcdc' } }).png().toBuffer();
  await page.locator('input[type="file"]').setInputFiles({ name: 'person-demo.png', mimeType: 'image/png', buffer: image });
  await page.getByRole('button', { name: 'Toàn thân', exact: true }).click();
  await page.getByAltText('Ảnh người dùng', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Bước 1: Kiểm tra & Tách nền', exact: true }).click();
  await page.getByRole('button', { name: 'Đã tách nền trắng thành công' }).waitFor();
  response = page.waitForResponse(r => r.url().endsWith('/api/ai/try-on'));
  await page.getByRole('button', { name: 'Bước 2: Bắt đầu phối đồ AI', exact: true }).click();
  assert.equal((await (await response).json()).success, true);
  await page.getByRole('button', { name: 'Lưu kết quả', exact: true }).click();
  await page.getByRole('button', { name: 'Đã lưu', exact: true }).waitFor();
  await page.getByRole('button', { name: 'So sánh', exact: true }).click();
  const slider = page.getByLabel('Thanh kéo so sánh trước và sau');
  await slider.press('Home'); await slider.press('ArrowRight'); assert.equal(await slider.inputValue(), '1');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Tải ảnh kết quả', exact: true }).click()]);
  const metadata = await sharp(await download.path()).metadata(); assert.deepEqual([metadata.width, metadata.height], [768, 1024]);
  await page.screenshot({ path: out + '/fitting-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Lượt thử đã lưu', exact: true }).click();
  await page.getByRole('dialog').locator('button').filter({ has: page.locator('img') }).first().click();
  await page.waitForURL('**/fitting-room?look=*');
  await page.waitForFunction(() => ![...document.querySelectorAll('.stage-tools button')].find(node => node.textContent.includes('So sánh'))?.disabled);
  await page.getByRole('button', { name: 'So sánh', exact: true }).click();
  const sourceBefore = await page.getByAltText('Trước khi thử đồ', { exact: true }).getAttribute('src');
  assert.ok(sourceBefore.startsWith('data:image/png;base64,'));
  assert.notEqual(sourceBefore, await page.getByAltText('Sau khi thử đồ', { exact: true }).getAttribute('src'));
  await register(page, 'Tường QA', 'tuong-browser@example.com');
  await page.locator('.history-item').first().waitFor(); await page.reload();
  await page.locator('.history-item').first().click(); await sizes.nth(1).waitFor();
  await page.getByRole('button', { name: 'So sánh', exact: true }).click();
  assert.equal(await page.getByAltText('Trước khi thử đồ', { exact: true }).getAttribute('src'), sourceBefore);
  checks.push('K08: save/history/account/reload restores outfit and true Before/After; PNG download');

  await page.getByRole('button', { name: `Giỏ hàng (${ids.length})`, exact: true }).click();
  let dialog = page.getByRole('dialog'); await page.screenshot({ path: out + '/cart-desktop.png' });
  await dialog.getByRole('button', { name: 'Tăng số lượng', exact: true }).first().click();
  await dialog.getByRole('heading', { name: `Giỏ hàng (${ids.length + 1})`, exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'Giảm số lượng', exact: true }).first().click();
  await dialog.getByRole('heading', { name: `Giỏ hàng (${ids.length})`, exact: true }).waitFor();
  for (let count = ids.length; count > 0; count--) {
    await dialog.getByRole('button', { name: 'Xóa sản phẩm', exact: true }).first().click();
    await dialog.getByRole('heading', { name: `Giỏ hàng (${count - 1})`, exact: true }).waitFor();
  }
  await dialog.getByRole('heading', { name: 'Giỏ hàng đang trống' }).waitFor();
  await dialog.getByRole('button', { name: 'Đóng', exact: true }).click();
  checks.push('Cart: plus/minus/delete/empty state and account merge');

  for (const width of [390, 768]) {
    const responsiveContext = await browser.newContext({ viewport: { width, height: 844 }, isMobile: width === 390, hasTouch: true });
    const mobile = await responsiveContext.newPage(); mobile.setDefaultTimeout(12000);
    mobile.on('pageerror', error => errors.push(error.message));
    await mobile.goto(base); await productCount(mobile, 8);
    await searchAction(mobile, () => mobile.getByLabel('Ngân sách tối đa').selectOption('500000'));
    await noOverflow(mobile, `${width}: Shop`); await mobile.screenshot({ path: `${out}/shop-${width}.png`, fullPage: true });
    await mobile.locator('.product-actions').first().getByRole('button').click(); dialog = mobile.getByRole('dialog');
    await dialog.getByRole('button', { name: 'S', exact: true }).click();
    await dialog.getByRole('button', { name: 'Thêm vào giỏ', exact: true }).click();
    await mobile.getByRole('button', { name: 'Giỏ hàng (1)', exact: true }).click();
    await noOverflow(mobile, `${width}: Cart`); await mobile.screenshot({ path: `${out}/cart-${width}.png` });
    await mobile.getByRole('dialog').getByRole('button', { name: 'Đóng', exact: true }).click();
    await register(mobile, `Tường ${width}`, `tuong-${width}@example.com`);
    await noOverflow(mobile, `${width}: Account`); await mobile.screenshot({ path: `${out}/account-${width}.png`, fullPage: true });
    await mobile.getByRole('button', { name: 'Giỏ hàng (1)', exact: true }).waitFor();
    await responsiveContext.close(); checks.push(`${width}px: Shop, filters, sizes, Cart and Account; no overflow`);
  }
  const failSearch = route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Tạm thời không tải được sản phẩm.' }) });
  await page.route('**/api/search', failSearch); await page.goto(base);
  await page.getByRole('heading', { name: 'Chưa tải được sản phẩm' }).waitFor();
  await page.unroute('**/api/search', failSearch); await page.getByRole('button', { name: 'Tải lại', exact: true }).click(); await productCount(page, 8);
  await page.route('**/images/products/rose-knit.webp', route => route.abort());
  await page.getByLabel('Tìm sản phẩm').fill('áo dệt kim');
  await searchAction(page, () => page.getByLabel('Tìm sản phẩm').press('Enter'));
  await page.getByText('Ảnh đang cập nhật', { exact: true }).waitFor(); assert.equal(await page.locator('.product').count(), 1);
  await page.locator('.product-actions').getByRole('link', { name: 'Thử đồ', exact: true }).click();
  await page.waitForURL('**/fitting-room?item_id=rose-knit'); await noOverflow(page, 'Desktop fitting');
  checks.push('Shop: retry after API error, missing-image fallback and single-product try-on');
  assert.deepEqual(errors, []);
  await writeFile(out + '/browser-results.json', JSON.stringify({ checkedAt: new Date().toISOString(), result: 'PASS', widths: [1440, 768, 390], checks, pageErrors: errors, aiEngine: 'gateway fallback with synthetic photo' }, null, 2));
  console.log('Browser smoke PASS:\n' + checks.map(check => '  - ' + check).join('\n'));
} finally {
  await browser?.close(); await new Promise(resolve => server.close(resolve)); store.db.close();
}

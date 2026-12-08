import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createApp} from '../backend/src/server.mjs';

const {server, store} = await createApp({file: ':memory:', demo: false});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}`;
const out = '.runtime/qa/checkout';
let browser;
try {
  await mkdir(out, {recursive: true});
  browser = await chromium.launch({channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true});
  const errors = [];
  const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/fitting-room');
  await page.getByRole('heading', {name: 'Phòng thử đồ', exact: true}).waitFor();
  assert.equal(await page.getByRole('button', {name: 'Mua ngay cả bộ (Đi tới Tính tiền)', exact: true}).count(), 0);

  await page.goto(base + '/fitting-room?items=rose-knit,navy-blazer');
  await page.getByLabel('Chọn size cho Áo dệt kim Rosé').selectOption('M');
  await page.getByLabel('Chọn size cho Blazer cổ ve Muse').selectOption('L');
  // The old add-to-cart action stays on the fitting page.
  await page.getByRole('button', {name: 'Thêm cả bộ (2)', exact: true}).click();
  await page.getByRole('button', {name: 'Giỏ hàng (2)', exact: true}).waitFor();
  assert.ok(page.url().includes('/fitting-room'));

  // Preserve a previously added item and apply the existing 5% multi-category discount.
  const preexisting = await page.request.post(base + '/api/cart/items', {data: {productId: 'blue-jeans', size: 'M'}});
  assert.equal(preexisting.status(), 200);

  await page.getByRole('button', {name: 'Mua ngay cả bộ (Đi tới Tính tiền)', exact: true}).click();
  await page.waitForURL('**/checkout');
  await page.getByRole('heading', {name: 'Tính tiền', exact: true}).waitFor();
  // Returning from checkout must restore the products being purchased.
  await page.getByRole('link', {name: 'Quay lại phòng thử đồ', exact: true}).click();
  await page.getByLabel('Chọn size cho Áo dệt kim Rosé').waitFor();
  await page.getByLabel('Chọn size cho Blazer cổ ve Muse').waitFor();
  await page.goBack();
  await page.getByRole('heading', {name: 'Tính tiền', exact: true}).waitFor();
  await page.getByRole('button', {name: 'Giỏ hàng (5)', exact: true}).waitFor();
  const cart = await (await page.request.get(base + '/api/cart')).json();
  assert.equal(cart.items.length, 3);
  assert.deepEqual(cart.items.map(i => [i.productId, i.size, i.quantity]), [['rose-knit', 'M', 2], ['navy-blazer', 'L', 2], ['blue-jeans', 'M', 1]]);
  await page.getByText('Ưu đãi phối set (5%)', {exact: true}).waitFor();
  await page.screenshot({path: out + '/checkout-desktop.png', fullPage: true});
  await page.reload();
  await page.getByRole('heading', {name: 'Tính tiền', exact: true}).waitFor();
  await page.getByLabel('Họ và tên').fill('Nguyễn Văn An');
  await page.getByLabel('Số điện thoại').fill('0901234567');
  await page.getByLabel('Địa chỉ nhận hàng').fill('12 Nguyễn Trãi, TP.HCM');
  const posted = page.waitForResponse(r => r.url().endsWith('/api/orders') && r.request().method() === 'POST');
  await page.getByRole('button', {name: 'Đặt hàng', exact: true}).click();
  assert.equal((await posted).status(), 201);
  await page.getByRole('heading', {name: 'Đặt hàng thành công'}).waitFor();
  await page.getByRole('button', {name: 'Giỏ hàng (0)', exact: true}).waitFor();
  const orders = await (await page.request.get(base + '/api/orders')).json();
  assert.equal(orders.items.length, 1);
  assert.equal(orders.items[0].discount, Math.round(cart.total * 0.05));
  assert.equal(orders.items[0].total, cart.total - Math.round(cart.total * 0.05));

  // A rejected item must not send the user to checkout.
  const failure = await browser.newPage();
  failure.on('pageerror', error => errors.push(error.message));
  await failure.route('**/api/cart/items', async route => {
    await route.fulfill({status: 422, contentType: 'application/json', body: JSON.stringify({code: 'INVALID_CART', message: 'Size hoặc số lượng không còn đủ trong kho.'})});
  });
  await failure.goto(base + '/fitting-room?items=rose-knit,navy-blazer');
  const buy = failure.getByRole('button', {name: 'Mua ngay cả bộ (Đi tới Tính tiền)', exact: true});
  await buy.click();
  await failure.getByRole('status').filter({hasText: 'Size hoặc số lượng không còn đủ trong kho.'}).waitFor();
  assert.ok(failure.url().includes('/fitting-room'));
  await buy.waitFor({state: 'visible'});
  assert.equal(await buy.isEnabled(), true);
  await failure.close();

  // A later out-of-stock item must leave the earlier item unchanged on a retry.
  const atomic = await browser.newPage();
  await atomic.goto(base + '/fitting-room?items=rose-knit,navy-blazer');
  await atomic.getByLabel('Chọn size cho Blazer cổ ve Muse').selectOption('M');
  assert.equal((await atomic.request.post(base + '/api/cart/items', {data: {productId: 'navy-blazer', size: 'M', quantity: 9}})).status(), 200);
  await atomic.getByRole('button', {name: 'Mua ngay cả bộ (Đi tới Tính tiền)', exact: true}).click();
  await atomic.getByRole('status').filter({hasText: 'Size hoặc số lượng không còn đủ trong kho.'}).waitFor();
  const unchanged = await (await atomic.request.get(base + '/api/cart')).json();
  assert.equal(unchanged.count, 9);
  assert.equal(unchanged.items.length, 1);
  assert.ok(atomic.url().includes('/fitting-room'));
  await atomic.close();

  // An empty checkout works directly; the cart also provides an entry point.
  await page.goto(base + '/checkout');
  await page.getByRole('heading', {name: 'Giỏ hàng đang trống'}).waitFor();
  await page.goto(base + '/fitting-room?items=rose-knit');
  await page.getByRole('button', {name: 'Thêm cả bộ (1)', exact: true}).click();
  await page.getByRole('button', {name: 'Giỏ hàng (1)', exact: true}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Đi tới Tính tiền'}).click();
  await page.waitForURL('**/checkout');
  await page.getByRole('heading', {name: 'Tính tiền', exact: true}).waitFor();
  for (const width of [390, 768]) {
    await page.setViewportSize({width, height: 844});
    await page.screenshot({path: `${out}/checkout-${width}.png`, fullPage: true});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('body *')].filter(el => el.getBoundingClientRect().right > innerWidth + 1).slice(0, 8).map(el => ({tag:el.tagName, class:el.className, width:el.getBoundingClientRect().width, text:el.textContent.slice(0,70)})))));
    await page.goto(base + '/fitting-room?items=rose-knit,navy-blazer');
    await page.getByLabel('Chọn size cho Blazer cổ ve Muse').waitFor();
    const button = page.getByRole('button', {name: 'Mua ngay cả bộ (Đi tới Tính tiền)', exact: true});
    await button.scrollIntoViewIfNeeded();
    assert.ok(await button.isVisible());
    await page.screenshot({path: `${out}/fitting-${width}.png`, fullPage: true});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('body *')].filter(el => el.getBoundingClientRect().right > innerWidth + 1).slice(0, 8).map(el => ({tag:el.tagName, class:el.className, width:el.getBoundingClientRect().width, text:el.textContent.slice(0,70)})))));
    await button.click();
    await page.waitForURL('**/checkout');
    await page.getByRole('heading', {name: 'Tính tiền', exact: true}).waitFor();
  }
  assert.deepEqual(errors, []);
  console.log('Checkout browser smoke passed: fitting → both cart actions → checkout → COD order, stock failure, empty cart, reload and mobile/tablet layout.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await store.close();
}

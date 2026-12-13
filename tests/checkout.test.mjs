import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createStore} from '../backend/src/platform/store.mjs';
import {createApp} from '../backend/src/server.mjs';

test('Đơn hàng SQLite cũ có thể xác nhận đã nhận hàng và giữ trạng thái khi mở lại', async context => {
  const directory = await mkdtemp(join(tmpdir(), 'forme-orders-'));
  const file = join(directory, 'orders.sqlite');
  const legacy = new DatabaseSync(file);
  try {
    legacy.exec(`CREATE TABLE orders (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, items TEXT NOT NULL, shipping_info TEXT NOT NULL,
      payment_method TEXT NOT NULL, subtotal INTEGER NOT NULL, discount INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL, status TEXT NOT NULL, try_on_job_id TEXT, created INTEGER NOT NULL
    )`);
    legacy.prepare(`INSERT INTO orders VALUES ('old-order', 'u:buyer', '[]', '{}', 'card', 250000, 0, 250000, 'confirmed', NULL, ?)`).run(Date.now());
  } finally {
    legacy.close();
  }

  const {server, store} = await createApp({file, demo: true});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  context.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, {recursive: true, force: true});
  });
  const original = await store.getOrder('u:buyer', 'old-order');
  assert.equal(original.status, 'confirmed');
  assert.equal(original.paymentStatus, 'unpaid');
  const api = `http://127.0.0.1:${server.address().port}/api`;
  const login = await fetch(api + '/auth/login', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({email: 'studio@forme.demo', password: 'FormeStudio2026!'}),
  });
  assert.equal(login.status, 200);
  const response = await fetch(api + '/orders/old-order/status', {
    method: 'PATCH', headers: {'Content-Type': 'application/json', Cookie: login.headers.get('set-cookie').split(';')[0]},
    body: JSON.stringify({status: 'delivered'}),
  });
  assert.equal(response.status, 200);
  const expected = {...original, status: 'delivered', paymentStatus: 'paid'};
  assert.deepEqual((await response.json()).order, expected);
  await store.close();
  const reopened = await createStore(file);
  try {
    assert.deepEqual(await reopened.getOrder('u:buyer', 'old-order'), expected);
    const row = await reopened.get('SELECT estimated_delivery, cancelled_at FROM orders WHERE id=?', 'old-order');
    assert.equal(row.estimated_delivery, null);
    assert.equal(row.cancelled_at, null);
  } finally {
    await reopened.close();
  }
});

test('Thanh toán kiểm tra giỏ hàng, tính giá phía server, lưu đơn theo chủ sở hữu và xóa giỏ', async t => {
  const {server, store} = await createApp({file: ':memory:', demo: false});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await store.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  function client() {
    let cookie = '';
    return async (path, method = 'GET', data, status = 200) => {
      const response = await fetch(base + path, {
        method, headers: {Cookie: cookie, 'Content-Type': 'application/json'},
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      const value = await response.json();
      assert.equal(response.status, status, JSON.stringify(value));
      return value;
    };
  }
  const buyer = client(), other = client();
  const payload = {shippingInfo: {fullName: ' Nguyễn Văn An ', phone: '0901234567', address: '12 Nguyễn Trãi, TP.HCM'}, paymentMethod: 'cod'};
  assert.equal((await buyer('/orders', 'POST', payload, 422)).code, 'EMPTY_CART');
  const spec = await buyer('/openapi.json');
  assert.ok(spec.paths['/api/orders'].post && spec.paths['/api/orders'].get);
  await buyer('/cart/items', 'POST', {productId: 'rose-knit', size: 'M'});
  const cart = await buyer('/cart/items', 'POST', {productId: 'navy-blazer', size: 'M'});
  assert.equal((await buyer('/orders', 'POST', {...payload, shippingInfo: {...payload.shippingInfo, phone: 'bad'}}, 422)).code, 'INVALID_SHIPPING');
  await buyer('/orders', 'POST', {...payload, paymentMethod: 'bitcoin'}, 422);
  assert.equal((await buyer('/cart')).count, 2);

  const foreignOwner = 'g:foreign';
  const jobId = 'checkout-test-job';
  await store.run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?)', jobId, foreignOwner, 'try-on', 'test', 'completed', JSON.stringify({productIds: ['rose-knit']}), Date.now(), Date.now() + 60000);
  assert.equal((await buyer('/orders', 'POST', {...payload, tryOnJobId: 42}, 422)).code, 'INVALID_ORDER');
  assert.equal((await buyer('/cart')).count, 2);
  assert.equal((await buyer('/orders')).items.length, 0);

  // Even a valid stored cart must be rechecked at checkout, not trusted blindly.
  const owner = (await store.all('SELECT owner FROM states')).find(row => row.owner !== foreignOwner).owner;
  const current = await store.state(owner);
  await store.put(owner, {...current, cart: [{productId: 'rose-knit', size: 'M', quantity: 999}]});
  assert.equal((await buyer('/orders', 'POST', payload, 422)).code, 'INVALID_ORDER');
  await store.put(owner, current);
  await store.run('UPDATE jobs SET owner=? WHERE id=?', owner, jobId);

  const {order, cart: emptied} = await buyer('/orders', 'POST', {
    ...payload, tryOnJobId: jobId, total: 1, discount: 9999999,
  }, 201);
  assert.equal(order.total, cart.total);
  assert.equal(order.discount, 0);
  assert.equal(order.items.length, 2);
  assert.equal(order.shippingInfo.fullName, 'Nguyễn Văn An');
  assert.equal(order.tryOnJobId, jobId);
  assert.equal(order.status, 'confirmed');
  assert.equal(emptied.count, 0);
  assert.equal((await buyer('/cart')).count, 0);
  assert.equal((await buyer('/orders')).items[0].orderId, order.orderId);
  assert.deepEqual((await other('/orders')).items, []);
  await buyer('/orders', 'POST', payload, 422);
  assert.equal((await buyer('/orders')).items.length, 1);

  // Guest purchases must remain visible after upgrading the same session to an account.
  await buyer('/auth/register', 'POST', {name: 'Nguyễn Văn An', email: 'checkout@forme.test', password: 'CheckoutDemo2026!'}, 201);
  assert.equal((await buyer('/orders')).items[0]?.orderId, order.orderId, 'guest orders should transfer on registration');
});

test('Thêm cả bộ trang phục mang tính nguyên tử khi một món phía sau vượt tồn kho', async t => {
  const {server, store} = await createApp({file: ':memory:', demo: false});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => {await new Promise(resolve => server.close(resolve)); await store.close();});
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const session = await fetch(base + '/session');
  const cookie = session.headers.get('set-cookie').split(';')[0];
  const request = (path, data) => fetch(base + path, {method: data ? 'POST' : 'GET', headers: {Cookie: cookie, 'Content-Type': 'application/json'}, body: data ? JSON.stringify(data) : undefined});
  const items = [{productId: 'rose-knit', size: 'M'}, {productId: 'navy-blazer', size: 'M'}];
  const invalid = await request('/cart/items', {items: [items[0], {...items[1], quantity: 999}]});
  assert.equal(invalid.status, 422);
  assert.equal((await (await request('/cart')).json()).count, 0);
  const valid = await request('/cart/items', {items});
  assert.equal(valid.status, 200);
  assert.equal((await valid.json()).count, 2);
  const retry = await request('/cart/items', {items: [items[0], {...items[1], size: 'missing'}]});
  assert.equal(retry.status, 422);
  assert.equal((await (await request('/cart')).json()).count, 2);
});

test('Đơn hàng hỗ trợ header Location GET /api/orders/:id, cô lập chủ sở hữu và nâng cấp vòng đời v1 -> v2', async t => {
  const {server, store} = await createApp({file: ':memory:', demo: false});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await store.close(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const api = origin + '/api';

  function client() {
    let cookie = '';
    return async (urlPath, method = 'GET', data) => {
      const target = urlPath.startsWith('/api') ? origin + urlPath : api + urlPath;
      const response = await fetch(target, {
        method,
        headers: {Cookie: cookie, 'Content-Type': 'application/json'},
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      return {status: response.status, headers: response.headers, body: await response.json()};
    };
  }

  const buyer = client(), intruder = client();
  await buyer('/cart/items', 'POST', {productId: 'rose-knit', size: 'M'});
  await buyer('/cart/items', 'POST', {productId: 'tailored-trouser', size: 'M'});

  const created = await buyer('/orders', 'POST', {
    shippingInfo: {fullName: 'Nguyễn Xuân Tường', phone: '0901234567', address: '123 Cầu Giấy, Hà Nội'},
    paymentMethod: 'momo',
  });
  assert.equal(created.status, 201);
  const location = created.headers.get('location');
  assert.equal(location, `/api/orders/${created.body.order.orderId}`);

  // Follow Location header (v1) + verify Deprecation/Sunset/Link headers
  const detailV1 = await buyer(location);
  assert.equal(detailV1.status, 200);
  assert.equal(detailV1.body.order.orderId, created.body.order.orderId);
  assert.equal(detailV1.headers.get('x-api-version'), '1.0');
  assert.equal(detailV1.headers.get('deprecation'), 'true');
  assert.ok(detailV1.headers.get('sunset'));
  assert.match(detailV1.headers.get('link') || '', /\/api\/v2\/orders\/.+rel="successor-version"/);

  // Cross-user IDOR attempt on v1 and v2 must be rejected with 404
  const idorV1 = await intruder(location);
  assert.equal(idorV1.status, 404);
  assert.equal(idorV1.body.code, 'NOT_FOUND');
  const idorV2 = await intruder(`/api/v2/orders/${created.body.order.orderId}`);
  assert.equal(idorV2.status, 404);
  assert.equal(idorV2.body.code, 'NOT_FOUND');

  // v1 list alias returns flat shape + deprecation headers
  const listV1 = await buyer('/v1/orders');
  assert.equal(listV1.status, 200);
  assert.equal(listV1.body.items.length, 1);
  assert.equal(listV1.headers.get('deprecation'), 'true');
  assert.equal(listV1.headers.get('link'), '</api/v2/orders>; rel="successor-version"');

  // v2 list returns paginated envelope + normalized pricing & status
  const listV2 = await buyer('/v2/orders?page=1&limit=5');
  assert.equal(listV2.status, 200);
  assert.equal(listV2.headers.get('x-api-version'), '2.0');
  assert.equal(listV2.headers.get('deprecation'), null);
  assert.equal(listV2.body.meta.version, '2.0');
  assert.equal(listV2.body.meta.total, 1);
  assert.equal(listV2.body.meta.page, 1);
  assert.equal(listV2.body.meta.limit, 5);
  assert.equal(listV2.body.data.length, 1);
  const v2Order = listV2.body.data[0];
  assert.equal(v2Order.id, created.body.order.orderId);
  assert.equal(v2Order.pricing.currency, 'VND');
  assert.equal(v2Order.pricing.total, created.body.order.total);
  assert.equal(v2Order.pricing.discount, created.body.order.discount);
  assert.equal(v2Order.status.code, 'pending_payment');
  assert.equal(v2Order.status.label, 'Chờ thanh toán');

  // v2 detail endpoint
  const detailV2 = await buyer(`/v2/orders/${created.body.order.orderId}`);
  assert.equal(detailV2.status, 200);
  assert.equal(detailV2.headers.get('x-api-version'), '2.0');
  assert.equal(detailV2.body.data.id, created.body.order.orderId);
  assert.equal(detailV2.body.data.paymentStatus.code, 'processing');
  assert.equal(detailV2.body.data.paymentStatus.label, 'Đang trong giao dịch');
  assert.equal(detailV2.body.links.collection, '/api/v2/orders');

  // Payment status lifecycle: invalid (422), IDOR (404), failed -> paid (200), already paid -> failed (409)
  const orderId = created.body.order.orderId;
  assert.equal((await buyer(`/orders/${orderId}/payment`, 'POST', {status: 'unknown'})).status, 422);
  assert.equal((await intruder(`/orders/${orderId}/payment`, 'POST', {status: 'paid'})).status, 404);

  const failedPay = await buyer(`/orders/${orderId}/payment`, 'POST', {status: 'failed'});
  assert.equal(failedPay.status, 200);
  assert.equal(failedPay.body.order.paymentStatus, 'failed');
  assert.equal(failedPay.body.paymentStatus.label, 'Lỗi giao dịch');

  const confirmedPay = await buyer(`/orders/${orderId}/confirm-payment`, 'POST', {});
  assert.equal(confirmedPay.status, 200);
  assert.equal(confirmedPay.body.order.paymentStatus, 'paid');
  assert.equal(confirmedPay.body.order.status, 'confirmed');
  assert.equal(confirmedPay.body.paymentStatus.label, 'Đã thanh toán');

  const downgrade = await buyer(`/orders/${orderId}/payment`, 'POST', {status: 'failed'});
  assert.equal(downgrade.status, 409);
  assert.equal(downgrade.body.code, 'ALREADY_PAID');

  // Paid order cannot be cancelled directly (409 CANNOT_CANCEL_PAID)
  const cancelPaid = await buyer(`/orders/${orderId}/cancel`, 'PATCH');
  assert.equal(cancelPaid.status, 409);
  assert.equal(cancelPaid.body.code, 'CANNOT_CANCEL_PAID');

  // Newly placed unpaid COD order can be cancelled and atomically restores stock
  const stockBefore = (await buyer('/products/rose-knit')).body.product.stock.M;
  await buyer('/cart/items', 'POST', {productId: 'rose-knit', size: 'M', quantity: 2});
  const codOrder = await buyer('/orders', 'POST', {
    shippingInfo: {fullName: 'Nguyễn Xuân Tường', phone: '0901234567', address: '123 Cầu Giấy, Hà Nội'},
    paymentMethod: 'cod',
  });
  assert.equal(codOrder.status, 201);
  assert.equal(codOrder.body.order.paymentStatus, 'unpaid');
  assert.equal((await buyer('/products/rose-knit')).body.product.stock.M, stockBefore - 2);

  // Intruder cannot cancel buyer's order (404 IDOR)
  assert.equal((await intruder(`/orders/${codOrder.body.order.orderId}/cancel`, 'PATCH')).status, 404);

  const cancelled = await buyer(`/orders/${codOrder.body.order.orderId}/cancel`, 'PATCH');
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.order.status, 'cancelled');
  assert.equal(cancelled.body.restocked, true);
  assert.equal((await buyer('/products/rose-knit')).body.product.stock.M, stockBefore);

  // Cancelling the same order twice returns 409 ALREADY_CANCELLED
  const cancelAgain = await buyer(`/orders/${codOrder.body.order.orderId}/cancel`, 'PATCH');
  assert.equal(cancelAgain.status, 409);
  assert.equal(cancelAgain.body.code, 'ALREADY_CANCELLED');
});

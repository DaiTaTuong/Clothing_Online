import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../backend/src/server.mjs';

test('checkout validates the cart, uses server prices, persists an owner-scoped order and clears the cart', async t => {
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
  const payload = {shippingInfo: {name: ' Nguyễn Văn An ', phone: '0901234567', address: '12 Nguyễn Trãi, TP.HCM'}, paymentMethod: 'cod'};
  assert.equal((await buyer('/orders', 'POST', payload, 422)).code, 'EMPTY_CART');
  const spec = await buyer('/openapi.json');
  assert.ok(spec.paths['/api/orders'].post && spec.paths['/api/orders'].get);
  await buyer('/cart/items', 'POST', {productId: 'rose-knit', size: 'M'});
  const cart = await buyer('/cart/items', 'POST', {productId: 'navy-blazer', size: 'M'});
  assert.equal((await buyer('/orders', 'POST', {...payload, shippingInfo: {...payload.shippingInfo, phone: 'bad'}}, 422)).code, 'INVALID_SHIPPING');
  await buyer('/orders', 'POST', {...payload, paymentMethod: 'card'}, 422);
  assert.equal((await buyer('/cart')).count, 2);

  const foreignOwner = 'g:foreign';
  const jobId = 'checkout-test-job';
  await store.run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?)', jobId, foreignOwner, 'try-on', 'test', 'completed', '{}', Date.now(), Date.now() + 60000);
  assert.equal((await buyer('/orders', 'POST', {...payload, tryOnJobId: jobId}, 404)).code, 'NOT_FOUND');
  assert.equal((await buyer('/cart')).count, 2);
  assert.equal((await buyer('/orders')).items.length, 0);

  // Even a valid stored cart must be rechecked at checkout, not trusted blindly.
  const owner = (await store.all('SELECT owner FROM states')).find(row => row.owner !== foreignOwner).owner;
  const current = await store.state(owner);
  await store.put(owner, {...current, cart: [{productId: 'rose-knit', size: 'M', quantity: 999}]});
  assert.equal((await buyer('/orders', 'POST', payload, 422)).code, 'INVALID_CART');
  await store.put(owner, current);
  await store.run('UPDATE jobs SET owner=? WHERE id=?', owner, jobId);

  const {order, cart: emptied} = await buyer('/orders', 'POST', {
    ...payload, tryOnJobId: jobId, total: 1, discount: 9999999,
    items: [{productId: 'rose-knit', size: 'M', quantity: 1, price: 1}],
  }, 201);
  assert.equal(order.total, cart.total);
  assert.equal(order.discount, 0);
  assert.equal(order.items.length, 2);
  assert.equal(order.shippingInfo.name, 'Nguyễn Văn An');
  assert.equal(order.tryOnJobId, jobId);
  assert.equal(order.status, 'confirmed');
  assert.equal(emptied.count, 0);
  assert.equal((await buyer('/cart')).count, 0);
  assert.equal((await buyer('/orders')).items[0].orderId, order.orderId);
  assert.deepEqual((await other('/orders')).items, []);
  await buyer('/orders', 'POST', payload, 422);
  assert.equal((await buyer('/orders')).items.length, 1);
});

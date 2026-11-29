import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';
import { byId, products } from '../data/catalog.mjs';
import { sampleProfile } from '../shared/contracts/index.mjs';

test('Tuong: catalog filters, cart integrity and saved outfit integration', async t => {
  const { server, store } = await createApp({ file: ':memory:', demo: false });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { await new Promise(resolve => server.close(resolve)); store.db.close(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  function client() {
    let cookie = '';
    return async (path, method = 'GET', body, expected = 200) => {
      const response = await fetch(origin + '/api' + path, {
        method, headers: { Cookie: cookie, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      const result = response.headers.get('content-type')?.startsWith('image/') ? Buffer.from(await response.arrayBuffer()) : await response.json();
      if (Array.isArray(expected)) assert.ok(expected.includes(response.status), `${method} ${path}: unexpected ${response.status}`);
      else assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(result)}`);
      return result;
    };
  }

  await t.test('catalog pagination has no overlaps and search uses the same filters', async () => {
    const call = client(), ids = [];
    for (let page = 1; page <= Math.ceil(products.length / 8); page++) {
      const result = await call(`/products?page=${page}&limit=8`);
      assert.equal(result.total, products.length);
      assert.equal(result.page, page);
      assert.equal(result.limit, 8);
      assert.equal(result.hasMore, page * 8 < products.length);
      ids.push(...result.items.map(item => item.id));
    }
    assert.equal(new Set(ids).size, products.length);
    assert.deepEqual((await call('/products?page=999&limit=8')).items, []);
    const filters = { category: 'tops', tone: 'deep', maxPrice: 500000, size: 'XL', sort: 'price-asc', limit: 2 };
    const result = await call('/search', 'POST', filters);
    assert.ok(result.total > 0);
    for (const { product } of result.results) {
      assert.equal(product.category, 'tops');
      assert.ok(product.price <= filters.maxPrice && product.stock.XL > 0 && product.tones.includes('deep'));
    }
    const recommended = await call('/recommendations?' + new URLSearchParams(filters));
    assert.deepEqual(recommended.results, result.results);
    const listing = await call('/products?' + new URLSearchParams(filters));
    assert.deepEqual(listing.items, result.results.map(item => item.product));
    const all = await call('/recommendations?outfit=false');
    assert.equal(all.results.length, products.length);
    const outfit = await call('/recommendations?outfit=true&maxPrice=1200000');
    assert.equal(outfit.results.length, 2);
    assert.ok(outfit.results.reduce((total, item) => total + item.product.price, 0) <= 1200000);
  });

  await t.test('profile affects recommendations; empty results and missing details are explicit', async () => {
    const call = client();
    await call('/profile', 'PUT', sampleProfile);
    const result = await call('/search', 'POST', { q: 'áo dệt kim đi làm cho da ngăm dưới 500k' });
    assert.deepEqual(result.results.map(item => item.productId), ['rose-knit']);
    assert.ok(result.results[0].recommendedSize);
    assert.ok(result.results[0].reasons.some(reason => reason.includes('size')));
    const empty = await call('/search', 'POST', { maxPrice: 1 });
    assert.equal(empty.total, 0);
    assert.deepEqual(empty.results, []);
    assert.equal(empty.hasMore, false);
    assert.equal((await call('/products/not-a-product', 'GET', undefined, 404)).code, 'NOT_FOUND');
    assert.equal((await call('/products/rose-knit')).product.id, 'rose-knit');
  });

  await t.test('invalid filters return 422 with requestId rather than being silently ignored', async () => {
    const call = client();
    for (const query of ['page=0', 'page=1.5', 'limit=25', 'limit=NaN', 'limit=Infinity', 'maxPrice=-1', 'outfit=no', 'tone=invalid', 'sort=unknown']) {
      const result = await call('/products?' + query, 'GET', undefined, 422);
      assert.equal(result.code, 'INVALID_FILTER');
      assert.ok(result.requestId);
    }
    for (const filters of [{ q: [] }, { q: 'x'.repeat(501) }, { maxPrice: null }, { maxPrice: true }, { limit: [] }, { size: 'INVALID' }, { outfit: 1 }]) {
      assert.equal((await call('/search', 'POST', filters, 422)).code, 'INVALID_FILTER');
    }
  });

  await t.test('single-item cart sums by size, validates quantity, and stays isolated per session', async () => {
    const call = client(), other = client();
    const item = { productId: 'rose-knit', size: 'M', quantity: 1 };
    await call('/cart/items', 'POST', item);
    assert.equal((await call('/cart/items', 'POST', item)).count, 2);
    const cart = await call('/cart/items', 'POST', { ...item, size: 'S' });
    assert.equal(cart.items.length, 2);
    assert.equal(cart.total, byId.get(item.productId).price * 3);
    assert.equal((await other('/cart')).count, 0);
    for (const quantity of [0, -1, 1.5, '2', null, 999, Number.MAX_SAFE_INTEGER]) {
      assert.equal((await call('/cart/items', 'PATCH', { ...item, quantity }, 422)).code, 'INVALID_CART');
      assert.deepEqual(await call('/cart'), cart);
    }
    assert.equal((await call('/cart/items', 'PATCH', { ...item, quantity: 3 })).count, 4);
    await call('/cart/items', 'DELETE', item);
    assert.equal((await call('/cart/items', 'DELETE', item)).count, 1);
  });

  await t.test('whole sets commit once; errors or duplicate lines exceeding stock leave the cart unchanged', async () => {
    const call = client();
    const top = { productId: 'rose-knit', size: 'M', quantity: 1 };
    const bottom = { productId: 'black-trouser', size: 'S', quantity: 1 };
    const initial = await call('/cart/items', 'POST', { items: [top, bottom, top] });
    assert.equal(initial.count, 3);
    assert.equal(initial.items.find(item => item.productId === top.productId).quantity, 2);
    assert.equal(initial.total, byId.get(top.productId).price * 2 + byId.get(bottom.productId).price);
    const tooMany = { ...top, quantity: byId.get(top.productId).stock.M - 2 };
    for (const payload of [
      { items: [bottom, { ...top, size: 'NO' }] },
      { items: [tooMany, top] },
      { items: [bottom, { ...top, productId: 'missing' }] },
      { items: [] }, { items: null }, { items: [null] },
      { items: Array(25).fill(top) }, { items: [top], productId: top.productId },
    ]) {
      assert.equal((await call('/cart/items', 'POST', payload, 422)).code, 'INVALID_CART');
      assert.deepEqual(await call('/cart'), initial);
    }
    await call('/cart/items', 'PATCH', { items: [top] }, 422);
    assert.deepEqual(await call('/cart'), initial);
  });

  await t.test('concurrent additions cannot exceed stock or lose a successful addition', async () => {
    const call = client();
    await call('/session');
    const stock = byId.get('rose-knit').stock.M;
    const item = { productId: 'rose-knit', size: 'M', quantity: stock - 1 };
    await call('/cart/items', 'POST', item);
    const responses = await Promise.all([
      call('/cart/items', 'POST', { ...item, quantity: 1 }, [200, 422]),
      call('/cart/items', 'POST', { ...item, quantity: 1 }, [200, 422]),
    ]);
    // Either request may arrive first; exactly one succeeds and the final stock limit holds.
    const cart = await call('/cart');
    assert.equal(cart.count, stock);
    assert.equal(cart.total, stock * byId.get('rose-knit').price);
    assert.equal(responses.filter(result => result.code === 'INVALID_CART').length, 1);
    assert.equal(responses.filter(result => result.count === stock).length, 1);
  });

  await t.test('K08/K09: chat set, saved source/result, owner isolation, account merge and TTL', async () => {
    const call = client(), other = client();
    const chat = await call('/chat', 'POST', { message: 'Phối set đi làm dưới 1,2 triệu' });
    const ids = chat.messages.at(-1).cards.map(card => card.productId);
    assert.ok(ids.length >= 2);
    const outfit = await call('/stylist/validate-outfit', 'POST', { productIds: ids });
    assert.equal((await call('/ai/try-on', 'POST', { personImage: 'invalid-image', items: outfit.orderedItems }, 400)).code, 'INVALID_TRYON');
    const source = await sharp({ create: { width: 480, height: 720, channels: 3, background: '#dcdcdc' } }).png().toBuffer();
    const job = await call('/ai/try-on', 'POST', { personImage: 'data:image/png;base64,' + source.toString('base64'), items: outfit.orderedItems, framing: 'full_body', method: 'lora' });
    await call(`/try-ons/${job.jobId}`, 'PATCH', {});
    const restored = await call(`/jobs/${job.jobId}`);
    assert.equal(restored.framing, 'full_body');
    assert.deepEqual(new Set(restored.productIds), new Set(ids));
    assert.ok(restored.sourceImageUrl && restored.sourceImageUrl !== restored.imageUrl);
    for (const url of [restored.sourceImageUrl, restored.imageUrl]) {
      const expires = store.get('SELECT expires FROM media WHERE id=?', url.split('/').at(-1)).expires;
      assert.ok(expires > Date.now() && expires <= Date.now() + 86400000);
    }
    assert.equal((await sharp(await call(restored.sourceImageUrl.slice(4))).metadata()).width, 480);
    await other(restored.sourceImageUrl.slice(4), 'GET', undefined, 404);
    await other(restored.imageUrl.slice(4), 'GET', undefined, 404);
    await other(`/jobs/${job.jobId}`, 'GET', undefined, 404);
    await call('/auth/register', 'POST', { name: 'Tường test', email: 'tuong-test@example.com', password: 'DemoPassword2026' }, 201);
    assert.equal((await call('/try-ons')).items[0].jobId, job.jobId);
    await call(restored.sourceImageUrl.slice(4));
    await call(`/try-ons/${job.jobId}`, 'PATCH', {});
    for (const url of [restored.sourceImageUrl, restored.imageUrl]) {
      const id = url.split('/').at(-1);
      assert.ok(store.get('SELECT expires FROM media WHERE id=?', id).expires > Date.now() + 29 * 86400000);
      store.run('UPDATE media SET expires=? WHERE id=?', Date.now() - 1, id);
    }
    store.run('UPDATE jobs SET expires=? WHERE id=?', Date.now() - 1, job.jobId);
    store.sweep();
    await call(restored.sourceImageUrl.slice(4), 'GET', undefined, 404);
    await call(restored.imageUrl.slice(4), 'GET', undefined, 404);
    assert.equal((await call('/try-ons')).items.length, 0);
  });
});

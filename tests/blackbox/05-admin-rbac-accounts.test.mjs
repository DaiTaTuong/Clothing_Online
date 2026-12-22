import test from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unregisterProduct } from '../../data/catalog.mjs';
import { startTestServer, createClient, makePngDataUrl, makeEmailOfLength } from './_helpers.mjs';

test('Nhóm 5 (UC-30 -> UC-35): Kiểm thử Hộp đen — Phân hoạch tương đương theo đầu ra (EP) & Giá trị biên (BVA)', async t => {
  const app = await startTestServer({ demo: true });
  const rootDir = fileURLToPath(new URL('../../', import.meta.url));
  const createdIds = [];

  t.after(async () => {
    for (const id of createdIds) {
      unregisterProduct(id);
      await rm(resolve(rootDir, 'frontend/public/images/products', `${id}.webp`), { force: true });
      await rm(resolve(rootDir, 'frontend/public/images/garments', `${id}.png`), { force: true });
      await rm(resolve(rootDir, 'dist/images/products', `${id}.webp`), { force: true });
      await rm(resolve(rootDir, 'dist/images/garments', `${id}.png`), { force: true });
    }
    await app.close();
  });

  const guest = createClient(app.origin);
  const member = createClient(app.origin);
  const a3 = createClient(app.origin); // tech_admin
  const a4 = createClient(app.origin); // store_owner
  const a5 = createClient(app.origin); // store_staff

  await member('/api/auth/register', 'POST', { name: 'Member A2', email: 'a2-g5@test.com', password: 'Password123!' });
  assert.equal((await a3('/api/auth/login', 'POST', { email: 'studio@forme.demo', password: 'FormeStudio2026!' })).status, 200);

  // Create A4 & A5 via UC-35
  assert.equal((await a3('/api/admin/accounts', 'POST', { name: 'Owner A4', email: 'a4-g5@forme.demo', password: 'Password123!', role: 'store_owner' })).status, 201);
  assert.equal((await a3('/api/admin/accounts', 'POST', { name: 'Staff A5', email: 'a5-g5@forme.demo', password: 'Password123!', role: 'store_staff' })).status, 201);
  assert.equal((await a4('/api/auth/login', 'POST', { email: 'a4-g5@forme.demo', password: 'Password123!' })).status, 200);
  assert.equal((await a5('/api/auth/login', 'POST', { email: 'a5-g5@forme.demo', password: 'Password123!' })).status, 200);

  const img = await makePngDataUrl(200, 260);

  // =========================================================================
  // UC-30: GET /api/admin/overview
  // Output EP: O1=200 A3 (+settings) | O2=200 A4/A5 (no settings) | O3=403 A1/A2
  // =========================================================================
  await t.test('UC-30 [Output-EP]: GET /api/admin/overview theo vai trò A1–A5', async () => {
    assert.equal((await guest('/api/admin/overview')).status, 403);
    assert.equal((await member('/api/admin/overview')).status, 403);
    const r3 = await a3('/api/admin/overview');
    assert.equal(r3.status, 200);
    assert.ok(r3.data.settings);
    const r4 = await a4('/api/admin/overview');
    assert.equal(r4.status, 200);
    assert.equal(r4.data.settings, undefined);
    const r5 = await a5('/api/admin/overview');
    assert.equal(r5.status, 200);
    assert.equal(r5.data.settings, undefined);
  });

  // =========================================================================
  // UC-31: POST /api/admin/products
  // Output EP: O1=201 A3/A5 | O2=403 A1/A2/A4 | O3=422 INVALID_PRODUCT | O4=409 PRODUCT_EXISTS | O5=422 INVALID_IMAGE
  // BVA: name (1,2,80,81), color (0,1,40,41), price (9999,10000,50000000,50000001), defaultStock (-1,0,10000,10001)
  // =========================================================================
  await t.test('UC-31 [BVA + Output-EP]: POST /api/admin/products — biên name, color, price, stock & RBAC', async () => {
    const base = { name: 'Ao Test', category: 'tops', color: 'Den', price: 250000, image: img };

    // O2: RBAC 403 for A1, A2, A4
    assert.equal((await guest('/api/admin/products', 'POST', base)).status, 403);
    assert.equal((await member('/api/admin/products', 'POST', base)).status, 403);
    assert.equal((await a4('/api/admin/products', 'POST', base)).status, 403);

    // O3 BVA invalid: name(1,81), color(0,41), price(9999, 50000001), bad category
    for (const [label, patch] of [
      ['name=1 (min-1)', { name: 'A' }],
      ['name=81 (max+1)', { name: 'A'.repeat(81) }],
      ['color=0 (min-1)', { color: '' }],
      ['color=41 (max+1)', { color: 'C'.repeat(41) }],
      ['price=9999 (min-1)', { price: 9999 }],
      ['price=50000001 (max+1)', { price: 50000001 }],
      ['invalid category', { category: 'shoes' }],
    ]) {
      const r = await a5('/api/admin/products', 'POST', { ...base, ...patch });
      assert.equal(r.status, 422, `UC-31 ${label}`);
      assert.equal(r.data.code, 'INVALID_PRODUCT');
    }

    // O5: Invalid image -> 422 INVALID_IMAGE
    const badImg = await a5('/api/admin/products', 'POST', { ...base, image: 'data:image/png;base64,bm90aW1n' });
    assert.equal(badImg.status, 422);
    assert.equal(badImg.data.code, 'INVALID_IMAGE');

    // O1 BVA valid min & max
    const idMin = 'bb-uc31-min';
    const idMax = 'bb-uc31-max';
    createdIds.push(idMin, idMax);
    const rMin = await a5('/api/admin/products', 'POST', { id: idMin, name: 'Ao', category: 'tops', color: 'D', price: 10000, defaultStock: 0, image: img });
    assert.equal(rMin.status, 201);
    const rMax = await a3('/api/admin/products', 'POST', { id: idMax, name: 'A'.repeat(80), category: 'dresses', color: 'C'.repeat(40), price: 50000000, defaultStock: 10000, image: img });
    assert.equal(rMax.status, 201);

    // O4: Duplicate explicit id -> 409 PRODUCT_EXISTS
    const dup = await a5('/api/admin/products', 'POST', { ...base, id: idMin });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.code, 'PRODUCT_EXISTS');
  });

  // =========================================================================
  // UC-32: PATCH /api/admin/products/:id
  // Output EP: O1=200 | O2=403 A1/A2/A4 | O3=404 NOT_FOUND | O4=409 PRODUCT_EXISTS | O5=422 INVALID_PRODUCT
  // BVA: newId length 1 (422), 2 (200), 48 (200), 49 (422), invalid chars (422)
  // =========================================================================
  await t.test('UC-32 [BVA + Output-EP]: PATCH /api/admin/products/:id — biên newId & RBAC', async () => {
    const idOrig = 'bb-uc32-orig';
    const id2 = 'ab';
    const id48 = 'p' + 'a'.repeat(47);
    createdIds.push(idOrig, id2, id48);
    assert.equal((await a5('/api/admin/products', 'POST', { id: idOrig, name: 'SP 32', category: 'tops', color: 'Trang', price: 200000, image: img })).status, 201);

    // O2: A4 forbidden
    assert.equal((await a4(`/api/admin/products/${idOrig}`, 'PATCH', { name: 'Hack' })).status, 403);
    // O3: Not found
    assert.equal((await a5('/api/admin/products/khong-ton-tai', 'PATCH', { name: 'New' })).status, 404);
    // O4: Existing newId -> 409
    assert.equal((await a5(`/api/admin/products/${idOrig}`, 'PATCH', { newId: 'rose-knit' })).data.code, 'PRODUCT_EXISTS');

    // O5 BVA invalid newId: 1 char, 49 chars, special chars
    for (const badId of ['a', 'p' + 'a'.repeat(48), 'bad_id!']) {
      const r = await a5(`/api/admin/products/${idOrig}`, 'PATCH', { newId: badId });
      assert.equal(r.status, 422, `UC-32 newId="${badId}"`);
      assert.equal(r.data.code, 'INVALID_PRODUCT');
    }

    // O1 BVA valid newId: 2 chars -> 48 chars
    assert.equal((await a5(`/api/admin/products/${idOrig}`, 'PATCH', { newId: id2 })).status, 200);
    assert.equal((await a5(`/api/admin/products/${id2}`, 'PATCH', { newId: id48 })).status, 200);
  });

  // =========================================================================
  // UC-33: PATCH /api/admin/inventory
  // Output EP: O1=200 | O2=403 A1/A2/A4 | O3=404 NOT_FOUND | O4=422 INVALID_INVENTORY
  // BVA: quantity (-1, 0, 10000, 10001), delta (-10001, -10000, 0, 10000, 10001), underflow, both/neither
  // =========================================================================
  await t.test('UC-33 [BVA + Output-EP]: PATCH /api/admin/inventory — biên quantity & delta', async () => {
    assert.equal((await a4('/api/admin/inventory', 'PATCH', { productId: 'rose-knit', size: 'M', quantity: 5 })).status, 403);
    assert.equal((await a5('/api/admin/inventory', 'PATCH', { productId: 'khong-ton-tai', size: 'M', quantity: 5 })).status, 404);
    assert.equal((await a5('/api/admin/inventory', 'PATCH', { productId: 'rose-knit', size: '9XL', quantity: 5 })).status, 404);

    // O4 BVA invalid quantity/delta/mutual exclusion
    for (const [label, body] of [
      ['both quantity & delta', { productId: 'rose-knit', size: 'M', quantity: 5, delta: 1 }],
      ['neither', { productId: 'rose-knit', size: 'M' }],
      ['quantity=-1 (min-1)', { productId: 'rose-knit', size: 'M', quantity: -1 }],
      ['quantity=10001 (max+1)', { productId: 'rose-knit', size: 'M', quantity: 10001 }],
      ['delta=0', { productId: 'rose-knit', size: 'M', delta: 0 }],
      ['delta=-10001 (min-1)', { productId: 'rose-knit', size: 'M', delta: -10001 }],
      ['delta=10001 (max+1)', { productId: 'rose-knit', size: 'M', delta: 10001 }],
    ]) {
      const r = await a5('/api/admin/inventory', 'PATCH', body);
      assert.equal(r.status, 422, `UC-33 ${label}`);
      assert.equal(r.data.code, 'INVALID_INVENTORY');
    }

    // O1 BVA valid: quantity=0, quantity=10000, underflow (-1 from 0 -> 422), exact to 0
    assert.equal((await a5('/api/admin/inventory', 'PATCH', { productId: 'rose-knit', size: 'M', quantity: 0 })).status, 200);
    assert.equal((await a5('/api/admin/inventory', 'PATCH', { productId: 'rose-knit', size: 'M', delta: -1 })).data.code, 'INVALID_INVENTORY');
    assert.equal((await a5('/api/admin/inventory', 'PATCH', { productId: 'rose-knit', size: 'M', quantity: 10000 })).status, 200);
    assert.equal((await a5('/api/admin/inventory', 'PATCH', { productId: 'rose-knit', size: 'M', delta: -10000 })).status, 200);
    assert.equal((await a5('/api/admin/inventory', 'PATCH', { productId: 'rose-knit', size: 'M', quantity: 10 })).status, 200);
  });

  // =========================================================================
  // UC-34: GET /api/admin/orders, PATCH /api/orders/:id/status, /api/docs, /api/openapi.json
  // Output EP: O1=200 A3/A4/A5 view | O2=200 A3/A5 status | O3=403 A1/A2/A4 | O4=422 | O5=404 | O6=409
  // =========================================================================
  await t.test('UC-34 [Output-EP]: Quản lý toàn bộ đơn hàng & API Docs', async () => {
    const order = (await member('/api/orders', 'POST', {
      items: [{ productId: 'rose-knit', size: 'M', quantity: 1 }],
      shippingInfo: { fullName: 'Member A2', phone: '0901234567', address: '123 Le Loi, Q1' },
      paymentMethod: 'cod',
    })).data.order;

    assert.equal((await guest('/api/admin/orders')).status, 403);
    assert.equal((await member('/api/admin/orders')).status, 403);
    assert.equal((await a4('/api/admin/orders')).status, 200);
    assert.equal((await a5('/api/admin/orders')).status, 200);
    assert.equal((await a3('/api/admin/orders')).status, 200);

    // A4 cannot update customer's order
    assert.equal((await a4(`/api/orders/${order.orderId}/status`, 'PATCH', { status: 'shipped' })).status, 403);
    // Invalid status -> 422, unknown order -> 404
    assert.equal((await a5(`/api/orders/${order.orderId}/status`, 'PATCH', { status: 'flying' })).data.code, 'INVALID_ORDER_STATUS');
    assert.equal((await a5('/api/orders/khong-ton-tai/status', 'PATCH', { status: 'shipped' })).status, 404);
    // A5 ships & delivers -> 200
    assert.equal((await a5(`/api/orders/${order.orderId}/status`, 'PATCH', { status: 'shipped' })).status, 200);
    assert.equal((await a5(`/api/orders/${order.orderId}/status`, 'PATCH', { status: 'delivered' })).status, 200);
    // Swagger UI & OpenAPI JSON -> 200
    assert.equal((await a3('/api/docs')).status, 200);
    assert.equal((await a3('/api/openapi.json')).status, 200);
  });

  // =========================================================================
  // UC-35: POST /api/admin/accounts
  // Output EP: O1=201 A3 | O2=403 A1/A2/A4/A5 | O3=422 INVALID_ROLE | O4=422 INVALID_ACCOUNT | O5=409 EMAIL_EXISTS
  // BVA: name (1,2,60,61), password (7,8,128,129), email (200, 201)
  // =========================================================================
  await t.test('UC-35 [BVA + Output-EP]: POST /api/admin/accounts — biên name, password, email, role & RBAC', async () => {
    const valid = { name: 'NV Moi', email: 'nv-uc35@forme.demo', password: 'Password123!', role: 'store_staff' };

    // O2: RBAC 403 for A1, A2, A4, A5
    for (const [who, client] of [['A1', guest], ['A2', member], ['A4', a4], ['A5', a5]]) {
      const r = await client('/api/admin/accounts', 'POST', valid);
      assert.equal(r.status, 403, `UC-35 ${who} must be 403`);
      assert.equal(r.data.code, 'FORBIDDEN');
    }

    // O3: Invalid role -> 422 INVALID_ROLE
    for (const badRole of ['member', 'admin', '', 'superadmin']) {
      const r = await a3('/api/admin/accounts', 'POST', { ...valid, role: badRole });
      assert.equal(r.status, 422, `UC-35 role="${badRole}"`);
      assert.equal(r.data.code, 'INVALID_ROLE');
    }

    // O4 BVA invalid: name(1,61), password(7,129), email(201, invalid) -> 422 INVALID_ACCOUNT
    for (const [label, patch] of [
      ['name=1 (min-1)', { name: 'A' }],
      ['name=61 (max+1)', { name: 'A'.repeat(61) }],
      ['password=7 (min-1)', { password: 'a'.repeat(7) }],
      ['password=129 (max+1)', { password: 'a'.repeat(129) }],
      ['email=201 (max+1)', { email: makeEmailOfLength(201) }],
      ['email invalid', { email: 'not-an-email' }],
    ]) {
      const r = await a3('/api/admin/accounts', 'POST', { ...valid, ...patch });
      assert.equal(r.status, 422, `UC-35 ${label}`);
      assert.equal(r.data.code, 'INVALID_ACCOUNT');
    }

    // O1 BVA valid: name=2 & pw=8, name=60 & pw=128 & email=200
    const rMin = await a3('/api/admin/accounts', 'POST', { name: 'An', email: 'uc35-min@forme.demo', password: 'p'.repeat(8), role: 'tech_admin' });
    assert.equal(rMin.status, 201);
    assert.equal(rMin.data.account.password, undefined);

    const rMax = await a3('/api/admin/accounts', 'POST', { name: 'N'.repeat(60), email: makeEmailOfLength(200), password: 'p'.repeat(128), role: 'store_owner' });
    assert.equal(rMax.status, 201);

    // O5: Duplicate email -> 409 EMAIL_EXISTS
    const dup = await a3('/api/admin/accounts', 'POST', { name: 'Dup', email: 'UC35-MIN@FORME.DEMO', password: 'Password123!', role: 'store_staff' });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.code, 'EMAIL_EXISTS');
  });
});

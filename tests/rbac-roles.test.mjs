import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';
import { unregisterProduct } from '../data/catalog.mjs';

function makeClient(origin) {
  let cookie = '';
  return async (path, method = 'GET', data) => {
    const res = await fetch(origin + path, {
      method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const body = await res.json().catch(() => ({}));
    return { status: res.status, data: body };
  };
}

test('RBAC 3 cấp quản trị (A3 tech_admin, A4 store_owner, A5 store_staff) & UC-35 (POST /api/admin/accounts)', async t => {
  const { server, store } = await createApp({ file: ':memory:', demo: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const rootDir = fileURLToPath(new URL('../', import.meta.url));
  const staffProdId = 'rbac-staff-prod';
  const renamedProdId = 'rbac-staff-prod-v2';

  t.after(async () => {
    unregisterProduct(staffProdId);
    unregisterProduct(renamedProdId);
    for (const id of [staffProdId, renamedProdId]) {
      await rm(resolve(rootDir, 'frontend/public/images/products', `${id}.webp`), { force: true });
      await rm(resolve(rootDir, 'frontend/public/images/garments', `${id}.png`), { force: true });
      await rm(resolve(rootDir, 'dist/images/products', `${id}.webp`), { force: true });
      await rm(resolve(rootDir, 'dist/images/garments', `${id}.png`), { force: true });
    }
    await new Promise(r => server.close(r));
    await store.close();
  });

  const pngBuf = await sharp({ create: { width: 120, height: 160, channels: 3, background: { r: 220, g: 210, b: 200 } } }).png().toBuffer();
  const sampleImg = 'data:image/png;base64,' + pngBuf.toString('base64');

  const guest = makeClient(origin);
  const member = makeClient(origin);
  const techAdmin = makeClient(origin);
  const storeOwner = makeClient(origin);
  const storeStaff = makeClient(origin);

  // A2: Member registers and places 2 orders (1 COD confirmed, 1 online pending_payment)
  const regMember = await member('/api/auth/register', 'POST', {
    name: 'Khach Hang A2',
    email: 'member-rbac@forme.test',
    password: 'Password123!',
  });
  assert.equal(regMember.status, 201);
  assert.equal(regMember.data.user.role, 'member');

  await member('/api/cart/items', 'POST', { productId: 'rose-knit', size: 'M', quantity: 1 });
  const codOrderRes = await member('/api/orders', 'POST', {
    shippingInfo: { fullName: 'Khach Hang A2', phone: '0901234567', address: '10 Le Loi, Q1, TP.HCM' },
    paymentMethod: 'cod',
  });
  assert.equal(codOrderRes.status, 201);
  const codOrderId = codOrderRes.data.order.orderId;

  await member('/api/cart/items', 'POST', { productId: 'rose-knit', size: 'S', quantity: 1 });
  const onlineOrderRes = await member('/api/orders', 'POST', {
    shippingInfo: { fullName: 'Khach Hang A2', phone: '0901234567', address: '10 Le Loi, Q1, TP.HCM' },
    paymentMethod: 'bank_transfer',
  });
  assert.equal(onlineOrderRes.status, 201);
  const onlineOrderId = onlineOrderRes.data.order.orderId;

  // A3: Tech Admin logs in (migrated / seeded as tech_admin)
  const loginA3 = await techAdmin('/api/auth/login', 'POST', {
    email: 'studio@forme.demo',
    password: 'FormeStudio2026!',
  });
  assert.equal(loginA3.status, 200);
  assert.equal(loginA3.data.user.role, 'tech_admin');

  // UC-35: Validation & RBAC for POST /api/admin/accounts
  assert.equal((await guest('/api/admin/accounts', 'POST', { name: 'X', email: 'x@test.com', password: 'Password123!', role: 'store_staff' })).status, 403);
  assert.equal((await member('/api/admin/accounts', 'POST', { name: 'X', email: 'x@test.com', password: 'Password123!', role: 'store_staff' })).status, 403);

  const badRole = await techAdmin('/api/admin/accounts', 'POST', {
    name: 'Invalid Role',
    email: 'badrole@forme.demo',
    password: 'Password123!',
    role: 'member',
  });
  assert.equal(badRole.status, 422);
  assert.equal(badRole.data.code, 'INVALID_ROLE');

  const badAccount = await techAdmin('/api/admin/accounts', 'POST', {
    name: 'A',
    email: 'not-an-email',
    password: '123',
    role: 'store_staff',
  });
  assert.equal(badAccount.status, 422);
  assert.equal(badAccount.data.code, 'INVALID_ACCOUNT');

  // UC-35: A3 creates A4 (store_owner) and A5 (store_staff) without changing A3's session
  const createdOwner = await techAdmin('/api/admin/accounts', 'POST', {
    name: 'Chu Cua Hang A4',
    email: 'owner-rbac@forme.demo',
    password: 'OwnerPassword2026!',
    role: 'store_owner',
  });
  assert.equal(createdOwner.status, 201);
  assert.equal(createdOwner.data.account.role, 'store_owner');
  assert.equal(createdOwner.data.account.password, undefined);

  const createdStaff = await techAdmin('/api/admin/accounts', 'POST', {
    name: 'Nhan Vien A5',
    email: 'staff-rbac@forme.demo',
    password: 'StaffPassword2026!',
    role: 'store_staff',
  });
  assert.equal(createdStaff.status, 201);
  assert.equal(createdStaff.data.account.role, 'store_staff');

  // Duplicate email -> 409 EMAIL_EXISTS
  const dup = await techAdmin('/api/admin/accounts', 'POST', {
    name: 'Dup Staff',
    email: 'staff-rbac@forme.demo',
    password: 'StaffPassword2026!',
    role: 'store_staff',
  });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.code, 'EMAIL_EXISTS');

  // A3 session must remain unchanged
  assert.equal((await techAdmin('/api/session')).data.user.email, 'studio@forme.demo');
  assert.equal((await techAdmin('/api/admin/accounts')).status, 200);

  // Login as A4 (store_owner) and A5 (store_staff)
  const loginA4 = await storeOwner('/api/auth/login', 'POST', {
    email: 'owner-rbac@forme.demo',
    password: 'OwnerPassword2026!',
  });
  assert.equal(loginA4.status, 200);
  assert.equal(loginA4.data.user.role, 'store_owner');

  const loginA5 = await storeStaff('/api/auth/login', 'POST', {
    email: 'staff-rbac@forme.demo',
    password: 'StaffPassword2026!',
  });
  assert.equal(loginA5.status, 200);
  assert.equal(loginA5.data.user.role, 'store_staff');

  // UC-30: Overview role separation
  const ovA3 = await techAdmin('/api/admin/overview');
  assert.equal(ovA3.status, 200);
  assert.equal(ovA3.data.role, 'tech_admin');
  assert.ok(ovA3.data.settings, 'tech_admin sees technical settings');
  assert.ok(ovA3.data.revenue > 0);

  const ovA4 = await storeOwner('/api/admin/overview');
  assert.equal(ovA4.status, 200);
  assert.equal(ovA4.data.role, 'store_owner');
  assert.equal(ovA4.data.settings, undefined, 'store_owner does not see technical settings');
  assert.ok(ovA4.data.revenue > 0);

  const ovA5 = await storeStaff('/api/admin/overview');
  assert.equal(ovA5.status, 200);
  assert.equal(ovA5.data.role, 'store_staff');
  assert.equal(ovA5.data.settings, undefined);

  // UC-35 E1: A4 and A5 cannot create accounts -> 403 FORBIDDEN
  assert.equal((await storeOwner('/api/admin/accounts', 'POST', { name: 'Try', email: 'try1@forme.demo', password: 'Password123!', role: 'store_staff' })).status, 403);
  assert.equal((await storeStaff('/api/admin/accounts', 'POST', { name: 'Try', email: 'try2@forme.demo', password: 'Password123!', role: 'store_staff' })).status, 403);
  assert.equal((await storeOwner('/api/admin/accounts')).status, 403);
  assert.equal((await storeStaff('/api/admin/accounts')).status, 403);

  // UC-31, UC-32, UC-33: A4 (store_owner) is READ-ONLY -> 403 FORBIDDEN
  assert.equal((await storeOwner('/api/admin/products', 'POST', { id: staffProdId, name: 'Test', price: 300000, category: 'tops', color: 'Den', image: sampleImg })).status, 403);
  assert.equal((await storeOwner('/api/admin/products/rose-knit', 'PATCH', { name: 'Hack' })).status, 403);
  assert.equal((await storeOwner('/api/admin/inventory', 'PATCH', { productId: 'rose-knit', size: 'M', delta: 5 })).status, 403);

  // UC-34: A4 (store_owner) CAN view all orders, CANNOT mutate other users' orders -> 403 FORBIDDEN
  const ordersA4 = await storeOwner('/api/admin/orders');
  assert.equal(ordersA4.status, 200);
  assert.ok(ordersA4.data.items.some(o => o.orderId === codOrderId));

  assert.equal((await storeOwner(`/api/orders/${codOrderId}/status`, 'PATCH', { status: 'shipped' })).status, 403);
  assert.equal((await storeOwner(`/api/orders/${onlineOrderId}/confirm-payment`, 'POST', {})).status, 403);
  assert.equal((await storeOwner(`/api/orders/${codOrderId}/cancel`, 'PATCH')).status, 403);

  // UC-31, UC-32, UC-33, UC-34: A5 (store_staff) CAN manage products, inventory, and customer orders
  const prodCreated = await storeStaff('/api/admin/products', 'POST', {
    id: staffProdId,
    name: 'Ao So Mi Staff',
    price: 450000,
    category: 'tops',
    color: 'Trang',
    image: sampleImg,
  });
  assert.equal(prodCreated.status, 201);

  const prodEdited = await storeStaff(`/api/admin/products/${staffProdId}`, 'PATCH', {
    newId: renamedProdId,
    name: 'Ao So Mi Staff V2',
  });
  assert.equal(prodEdited.status, 200);
  assert.equal(prodEdited.data.product.id, renamedProdId);

  const invUpdated = await storeStaff('/api/admin/inventory', 'PATCH', {
    productId: renamedProdId,
    size: 'M',
    delta: 3,
  });
  assert.equal(invUpdated.status, 200);
  assert.equal(invUpdated.data.quantity, invUpdated.data.previous + 3);

  // A5 processes customer orders (payment confirm, ship, deliver, cancel)
  const ordersA5 = await storeStaff('/api/admin/orders');
  assert.equal(ordersA5.status, 200);
  const payRes = await storeStaff(`/api/orders/${onlineOrderId}/confirm-payment`, 'POST', {});
  assert.equal(payRes.status, 200);
  assert.equal(payRes.data.order.status, 'confirmed');
  assert.equal(payRes.data.order.paymentStatus, 'paid');

  const shipRes = await storeStaff(`/api/orders/${codOrderId}/status`, 'PATCH', { status: 'shipped' });
  assert.equal(shipRes.status, 200);
  assert.equal(shipRes.data.order.status, 'shipped');

  const delivRes = await storeStaff(`/api/orders/${codOrderId}/status`, 'PATCH', { status: 'delivered' });
  assert.equal(delivRes.status, 200);
  assert.equal(delivRes.data.order.paymentStatus, 'paid');

  // Verify A4 can place & confirm delivery of THEIR OWN order (UC-18)
  await storeOwner('/api/cart/items', 'POST', { productId: 'rose-knit', size: 'L', quantity: 1 });
  const ownerSelfOrder = await storeOwner('/api/orders', 'POST', {
    shippingInfo: { fullName: 'Chu Cua Hang', phone: '0909876543', address: '99 Nguyen Hue, Q1' },
    paymentMethod: 'cod',
  });
  assert.equal(ownerSelfOrder.status, 201);
  const ownId = ownerSelfOrder.data.order.orderId;
  // A4 still cannot set 'shipped' even on own order -> 403
  assert.equal((await storeOwner(`/api/orders/${ownId}/status`, 'PATCH', { status: 'shipped' })).status, 403);
  // A4 CAN confirm delivery of own order -> 200
  const ownDelivered = await storeOwner(`/api/orders/${ownId}/deliver`, 'POST');
  assert.equal(ownDelivered.status, 200);
  assert.equal(ownDelivered.data.order.status, 'delivered');
});

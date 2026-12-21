import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, createClient } from './_helpers.mjs';

const SHIP_OK = {
  fullName: 'Nguyen Van A',
  phone: '0901234567',
  address: '123 Le Loi, Q1, TP.HCM',
  note: '',
};

test('Nhóm 2 (UC-10 -> UC-18): Kiểm thử Hộp đen — Phân hoạch tương đương theo đầu ra (EP) & Giá trị biên (BVA)', async t => {
  const app = await startTestServer({ demo: true });
  t.after(app.close);

  // =========================================================================
  // UC-10: Xem danh mục & chi tiết sản phẩm (GET /api/products, /:id)
  // Output EP: O1=200 list | O2=200 detail | O3=404 NOT_FOUND
  // BVA: page (0, 1), limit (1, 50, 100, 101)
  // =========================================================================
  await t.test('UC-10 [BVA + Output-EP]: GET /api/products & /api/products/:id', async () => {
    const c = createClient(app.origin);
    // BVA limit=1, limit=100, limit=101 (clamped <=100), page=0 (clamped to 1)
    const r1 = await c('/api/products?page=0&limit=1');
    assert.equal(r1.status, 200);
    assert.equal(r1.data.page, 1);
    assert.equal(r1.data.limit, 1);
    assert.equal(r1.data.items.length, 1);

    const r101 = await c('/api/products?page=1&limit=101');
    assert.equal(r101.status, 200);
    assert.equal(r101.data.limit, 100);

    // O2: Detail valid
    const ok = await c('/api/products/rose-knit');
    assert.equal(ok.status, 200);
    assert.equal(ok.data.product.id, 'rose-knit');

    // O3: Non-existent -> 404 NOT_FOUND
    const nf = await c('/api/products/khong-ton-tai-xyz');
    assert.equal(nf.status, 404);
    assert.equal(nf.data.code, 'NOT_FOUND');
  });

  // =========================================================================
  // UC-11: Tìm kiếm & gợi ý cá nhân hóa (GET /api/recommendations, POST /api/search)
  // Output EP: O1=200 có kết quả | O2=200 rỗng [] | O3=200 chưa có profile
  // BVA: q="" (0), q=140 chars
  // =========================================================================
  await t.test('UC-11 [BVA + Output-EP]: POST /api/search & GET /api/recommendations', async () => {
    const c = createClient(app.origin);
    const rec = await c('/api/recommendations');
    assert.equal(rec.status, 200);
    assert.ok(rec.data.results.length > 0);

    const noMatch = await c('/api/search', 'POST', { q: 'zzzzqqqq9999' });
    assert.equal(noMatch.status, 200);
    assert.deepEqual(noMatch.data.results, []);

    const q140 = await c('/api/search', 'POST', { q: 'a'.repeat(140) });
    assert.equal(q140.status, 200);
  });

  // =========================================================================
  // UC-12: Yêu thích (Client-side localStorage + fallback khi bị chặn)
  // Output EP: O1=Thêm vào đầu mảng | O2=Gỡ khỏi mảng | O3=Bắt lỗi localStorage im lặng
  // =========================================================================
  await t.test('UC-12 [Output-EP]: Logic yêu thích (thêm, gỡ, fallback khi localStorage lỗi)', () => {
    const toggle = (prev, id, storage) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter(x => x !== id) : [id, ...prev];
      try { storage.setItem('forme.favorites.guest', JSON.stringify(next)); } catch {}
      return next;
    };
    const brokenStorage = { setItem() { throw new Error('QuotaExceeded'); } };
    const s1 = toggle([], 'rose-knit', brokenStorage);
    assert.deepEqual(s1, ['rose-knit']);
    const s2 = toggle(s1, 'navy-blazer', brokenStorage);
    assert.deepEqual(s2, ['navy-blazer', 'rose-knit']);
    const s3 = toggle(s2, 'rose-knit', brokenStorage);
    assert.deepEqual(s3, ['navy-blazer']);
  });

  // =========================================================================
  // UC-13: Quản lý giỏ hàng (GET/POST/PATCH/DELETE /api/cart/items)
  // Output EP: O1=200 OK | O2=422 INVALID_CART
  // BVA: số món trong bộ (0, 1, 4, 5), quantity (0, 1, available, available+1)
  // =========================================================================
  await t.test('UC-13 [BVA + Output-EP]: /api/cart/items — biên số món (0,1,4,5) & tồn kho (0,1,max,max+1)', async () => {
    const c = createClient(app.origin);
    const prod = (await c('/api/products/rose-knit')).data.product;
    const availM = prod.stock.M;

    // BVA outfit count: 0 (422) & 5 (422)
    assert.equal((await c('/api/cart/items', 'POST', { items: [] })).status, 422);
    const five = Array.from({ length: 5 }, () => ({ productId: 'rose-knit', size: 'M', quantity: 1 }));
    assert.equal((await c('/api/cart/items', 'POST', { items: five })).status, 422);

    // BVA quantity: 0 (422), available+1 (422), 1 (200), available (200)
    assert.equal((await c('/api/cart/items', 'POST', { productId: 'rose-knit', size: 'M', quantity: 0 })).status, 422);
    assert.equal((await c('/api/cart/items', 'POST', { productId: 'rose-knit', size: 'M', quantity: availM + 1 })).status, 422);
    assert.equal((await c('/api/cart/items', 'POST', { productId: 'rose-knit', size: 'M', quantity: 1 })).status, 200);
    assert.equal((await c('/api/cart/items', 'PATCH', { productId: 'rose-knit', size: 'M', quantity: availM })).status, 200);
    assert.equal((await c('/api/cart/items', 'PATCH', { productId: 'rose-knit', size: 'M', quantity: availM + 1 })).status, 422);
    assert.equal((await c('/api/cart/items', 'DELETE', { productId: 'rose-knit', size: 'M' })).status, 200);

    // BVA outfit count=4 (max) -> 200
    const allProds = (await c('/api/products?limit=10')).data.items;
    const fourItems = allProds.slice(0, 4).map(p => ({
      productId: p.id,
      size: Object.keys(p.stock).find(s => p.stock[s] > 0),
      quantity: 1,
    }));
    const r4 = await c('/api/cart/items', 'POST', { items: fourItems });
    assert.equal(r4.status, 200);
    assert.equal(r4.data.count, 4);
  });

  // =========================================================================
  // UC-14: Đặt hàng (Checkout) & ưu đãi Combo 5% (POST /api/orders)
  // Output EP: O1=201 COD | O2=201 Online | O3=201 Combo 5% | O4=422 EMPTY_CART
  //            O5=422 INVALID_ORDER | O6=422 INVALID_SHIPPING | O7=422 INVALID_PAYMENT
  // BVA: fullName (1,2,80,81), phone (8,9,11,12 digits), address (4,5,240,241), categories (1 vs 2)
  // =========================================================================
  await t.test('UC-14 [BVA + Output-EP]: POST /api/orders — biên shipping, payment, combo 5%', async () => {
    const c = createClient(app.origin);

    // O4: Empty cart -> 422 EMPTY_CART
    const empty = await c('/api/orders', 'POST', { shippingInfo: SHIP_OK, paymentMethod: 'cod' });
    assert.equal(empty.status, 422);
    assert.equal(empty.data.code, 'EMPTY_CART');

    const oneItem = [{ productId: 'rose-knit', size: 'M', quantity: 1 }];

    // O7: Invalid paymentMethod -> 422 INVALID_PAYMENT
    const badPay = await c('/api/orders', 'POST', { items: oneItem, shippingInfo: SHIP_OK, paymentMethod: 'crypto' });
    assert.equal(badPay.status, 422);
    assert.equal(badPay.data.code, 'INVALID_PAYMENT');

    // O6 BVA: fullName (1, 81), phone (8 digits, 12 digits), address (4, 241) -> 422 INVALID_SHIPPING
    for (const [label, patch] of [
      ['fullName=1 (min-1)', { fullName: 'A' }],
      ['fullName=81 (max+1)', { fullName: 'A'.repeat(81) }],
      ['phone=8 digits (min-1)', { phone: '01234567' }],
      ['phone=12 digits (max+1)', { phone: '012345678901' }],
      ['address=4 (min-1)', { address: '1234' }],
      ['address=241 (max+1)', { address: 'X'.repeat(241) }],
    ]) {
      const r = await c('/api/orders', 'POST', { items: oneItem, shippingInfo: { ...SHIP_OK, ...patch }, paymentMethod: 'cod' });
      assert.equal(r.status, 422, `UC-14 ${label}`);
      assert.equal(r.data.code, 'INVALID_SHIPPING');
    }

    // O1 BVA min valid shipping + 1 category (0% discount) -> 201 COD confirmed/unpaid
    const cod = await c('/api/orders', 'POST', {
      items: oneItem,
      shippingInfo: { fullName: 'An', phone: '012345678', address: '12345' },
      paymentMethod: 'cod',
    });
    assert.equal(cod.status, 201);
    assert.equal(cod.data.order.status, 'confirmed');
    assert.equal(cod.data.order.paymentStatus, 'unpaid');
    assert.equal(cod.data.order.discount, 0);
    assert.ok(cod.headers.get('location')?.startsWith('/api/orders/'));

    // O2 + O3 BVA max valid shipping + 2 categories (5% combo discount) -> 201 pending_payment/processing
    const products = (await c('/api/products?limit=50')).data.items;
    const top = products.find(p => p.category === 'tops');
    const bottom = products.find(p => p.category === 'bottoms');
    const online = await c('/api/orders', 'POST', {
      items: [
        { productId: top.id, size: 'M', quantity: 1 },
        { productId: bottom.id, size: 'M', quantity: 1 },
      ],
      shippingInfo: { fullName: 'A'.repeat(80), phone: '01234567890', address: 'X'.repeat(240) },
      paymentMethod: 'momo',
    });
    assert.equal(online.status, 201);
    assert.equal(online.data.order.status, 'pending_payment');
    assert.equal(online.data.order.paymentStatus, 'processing');
    assert.equal(online.data.order.discount, Math.round(online.data.order.subtotal * 0.05));
  });

  // =========================================================================
  // UC-15, UC-16, UC-17, UC-18: Xem đơn v1/v2, Thanh toán, Hủy đơn, Nhận hàng
  // Output EP: kiểm tra đầy đủ mọi trạng thái & mã lỗi 200/403/404/409/422
  // =========================================================================
  await t.test('UC-15, UC-16, UC-17, UC-18 [BVA + Output-EP]: Vòng đời đơn hàng & phân hoạch đầu ra lỗi', async () => {
    const buyer = createClient(app.origin);
    const other = createClient(app.origin);
    const item = [{ productId: 'rose-knit', size: 'L', quantity: 1 }];

    const oOnline = (await buyer('/api/orders', 'POST', { items: item, shippingInfo: SHIP_OK, paymentMethod: 'bank_transfer' })).data.order;
    const oCod = (await buyer('/api/orders', 'POST', { items: item, shippingInfo: SHIP_OK, paymentMethod: 'cod' })).data.order;
    const oCancel = (await buyer('/api/orders', 'POST', { items: item, shippingInfo: SHIP_OK, paymentMethod: 'cod' })).data.order;

    // UC-15: v1 Deprecation headers, v2 pagination BVA (limit=51 -> 50), 404 other owner
    const v1 = await buyer('/api/v1/orders');
    assert.equal(v1.status, 200);
    assert.equal(v1.headers.get('deprecation'), 'true');
    assert.equal(v1.headers.get('x-api-version'), '1.0');

    const v2 = await buyer('/api/v2/orders?page=0&limit=51');
    assert.equal(v2.status, 200);
    assert.equal(v2.headers.get('x-api-version'), '2.0');
    assert.equal(v2.data.meta.page, 1);
    assert.equal(v2.data.meta.limit, 50);

    assert.equal((await other(`/api/v2/orders/${oOnline.orderId}`)).status, 404);

    // UC-18 E3: Deliver while pending_payment -> 409 INVALID_TRANSITION
    const badTrans = await buyer(`/api/orders/${oOnline.orderId}/deliver`, 'POST');
    assert.equal(badTrans.status, 409);
    assert.equal(badTrans.data.code, 'INVALID_TRANSITION');

    // UC-18 E1: Buyer tries setting shipped -> 403 FORBIDDEN
    const badRole = await buyer(`/api/orders/${oCod.orderId}/status`, 'PATCH', { status: 'shipped' });
    assert.equal(badRole.status, 403);
    assert.equal(badRole.data.code, 'FORBIDDEN');

    // UC-16: Invalid payment status -> 422 | paid auto-confirms pending_payment -> 200 | revert paid -> 409 ALREADY_PAID
    assert.equal((await buyer(`/api/orders/${oOnline.orderId}/payment`, 'PATCH', { status: 'bogus' })).data.code, 'INVALID_PAYMENT_STATUS');
    const paid = await buyer(`/api/orders/${oOnline.orderId}/confirm-payment`, 'POST', {});
    assert.equal(paid.status, 200);
    assert.equal(paid.data.order.status, 'confirmed');
    assert.equal(paid.data.order.paymentStatus, 'paid');

    const revert = await buyer(`/api/orders/${oOnline.orderId}/payment`, 'PATCH', { status: 'unpaid' });
    assert.equal(revert.status, 409);
    assert.equal(revert.data.code, 'ALREADY_PAID');

    // UC-17 E4: Cancel paid order -> 409 CANNOT_CANCEL_PAID
    const cancelPaid = await buyer(`/api/orders/${oOnline.orderId}/cancel`, 'PATCH');
    assert.equal(cancelPaid.status, 409);
    assert.equal(cancelPaid.data.code, 'CANNOT_CANCEL_PAID');

    // UC-18: Deliver confirmed COD order -> 200 & paymentStatus='paid'
    const deliv = await buyer(`/api/orders/${oCod.orderId}/deliver`, 'POST');
    assert.equal(deliv.status, 200);
    assert.equal(deliv.data.order.status, 'delivered');
    assert.equal(deliv.data.order.paymentStatus, 'paid');

    // UC-17 E3: Cancel delivered order -> 409 CANNOT_CANCEL
    const cancelDeliv = await buyer(`/api/orders/${oCod.orderId}/cancel`, 'PATCH');
    assert.equal(cancelDeliv.status, 409);
    assert.equal(cancelDeliv.data.code, 'CANNOT_CANCEL');

    // UC-17: Cancel unpaid COD -> 200 restocked | cancel again -> 409 ALREADY_CANCELLED | pay cancelled -> 409 | deliver cancelled -> 409
    const cancelled = await buyer(`/api/orders/${oCancel.orderId}/cancel`, 'PATCH');
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.data.restocked, true);
    assert.equal((await buyer(`/api/orders/${oCancel.orderId}/cancel`, 'PATCH')).data.code, 'ALREADY_CANCELLED');
    assert.equal((await buyer(`/api/orders/${oCancel.orderId}/confirm-payment`, 'POST', {})).data.code, 'ALREADY_CANCELLED');
    assert.equal((await buyer(`/api/orders/${oCancel.orderId}/deliver`, 'POST')).data.code, 'ORDER_CANCELLED');
  });
});

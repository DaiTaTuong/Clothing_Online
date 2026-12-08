import { byId } from '../../../data/catalog.mjs';
import { fail } from '../platform/store.mjs';
import { ranked } from '../modules/stylist/rules.mjs';

const PAYMENT_METHODS = new Set(['cod', 'bank_transfer', 'momo', 'card']);

/**
 * Service 02: Catalog, Search, Cart & Checkout Orders (Nguyễn Xuân Tường)
 */
export async function handleCatalogCartRoutes(ctx) {
  const { req, res, m, p, params, s, store, state, body, json, cartInfo } = ctx;

  if (p === '/api/products' && m === 'GET') {
    const { results } = ranked(params, (await state()).profile);
    const limit = Math.max(1, Math.min(24, Number(params.limit) || 24));
    const page = Math.max(1, Math.floor(Number(params.page) || 1));
    const total = results.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    json(res, {
      items: results.slice((page - 1) * limit, page * limit).map(r => r.product),
      total,
      page,
      limit,
      totalPages,
    });
    return true;
  }

  if (p.startsWith('/api/products/') && m === 'GET') {
    const product = byId.get(p.split('/').at(-1));
    if (!product) throw fail(404, 'NOT_FOUND', 'Sản phẩm không tồn tại.');
    json(res, { product });
    return true;
  }

  if ((p === '/api/recommendations' && m === 'GET') || (p === '/api/search' && m === 'POST')) {
    const filters = m === 'POST' ? await body(req) : params;
    json(res, ranked(filters, (await state()).profile));
    return true;
  }

  if (p === '/api/cart' && m === 'GET') {
    json(res, cartInfo((await state()).cart));
    return true;
  }

  if (p === '/api/cart/items' && ['POST', 'PATCH', 'DELETE'].includes(m)) {
    const d = await body(req), item = byId.get(d.productId), current = await state(), cart = current.cart;
    const index = cart.findIndex(l => l.productId === d.productId && l.size === d.size);
    if (m === 'DELETE') {
      if (index >= 0) cart.splice(index, 1);
    } else {
      const n = d.quantity ?? 1;
      const quantity = n + (m === 'POST' ? (cart[index]?.quantity || 0) : 0);
      if (!item || !Object.hasOwn(item.stock, d.size) || !Number.isInteger(n) || n < 1 || quantity > item.stock[d.size]) {
        throw fail(422, 'INVALID_CART', 'Size hoặc số lượng không còn đủ trong kho.');
      }
      const line = { productId: item.id, size: d.size, quantity };
      if (index < 0) cart.push(line);
      else cart[index] = line;
    }
    await store.put(s.owner, current);
    json(res, cartInfo(cart));
    return true;
  }

  if (p === '/api/orders' && m === 'GET') {
    const items = await store.listOrders(s.owner);
    json(res, { items, total: items.length });
    return true;
  }

  if (p === '/api/orders' && m === 'POST') {
    const d = await body(req);
    const current = await state();
    const useExplicitItems = Array.isArray(d.items) && d.items.length > 0;
    const sourceLines = useExplicitItems ? d.items : current.cart;

    if (!sourceLines.length) {
      throw fail(422, 'EMPTY_CART', 'Giỏ hàng đang trống. Vui lòng thêm sản phẩm trước khi đặt hàng.');
    }

    const orderItems = [];
    const categories = new Set();
    let subtotal = 0;

    for (const line of sourceLines) {
      const product = byId.get(line?.productId);
      const size = typeof line?.size === 'string' ? line.size : '';
      const quantity = Number(line?.quantity);
      if (!product || !Object.hasOwn(product.stock, size) || !Number.isInteger(quantity) || quantity < 1 || quantity > product.stock[size]) {
        throw fail(422, 'INVALID_ORDER', `Sản phẩm ${product?.name || line?.productId || ''} (size ${size || '?'}) không còn đủ tồn kho.`);
      }
      const lineSubtotal = product.price * quantity;
      subtotal += lineSubtotal;
      categories.add(product.category);
      orderItems.push({
        productId: product.id,
        name: product.name,
        color: product.color,
        image: product.image,
        size,
        quantity,
        unitPrice: product.price,
        subtotal: lineSubtotal,
      });
    }

    const rawShip = d.shippingInfo && typeof d.shippingInfo === 'object' ? d.shippingInfo : {};
    const fullName = String(rawShip.fullName || '').trim();
    const phone = String(rawShip.phone || '').replace(/\s+/g, '');
    const address = String(rawShip.address || '').trim();
    const note = String(rawShip.note || '').trim().slice(0, 240);

    if (fullName.length < 2 || fullName.length > 80) {
      throw fail(422, 'INVALID_SHIPPING', 'Họ tên người nhận cần từ 2 đến 80 ký tự.');
    }
    if (!/^(\+84|0)[0-9]{8,10}$/.test(phone)) {
      throw fail(422, 'INVALID_SHIPPING', 'Số điện thoại nhận hàng không hợp lệ (VD: 0901234567).');
    }
    if (address.length < 5 || address.length > 240) {
      throw fail(422, 'INVALID_SHIPPING', 'Địa chỉ giao hàng cần từ 5 đến 240 ký tự.');
    }

    const paymentMethod = String(d.paymentMethod || 'cod').toLowerCase();
    if (!PAYMENT_METHODS.has(paymentMethod)) {
      throw fail(422, 'INVALID_PAYMENT', 'Phương thức thanh toán không hợp lệ (chấp nhận: cod, bank_transfer, momo, card).');
    }

    // Chỉ gắn lượt thử AI đã hoàn tất, còn hạn, của chính người đặt và có ít nhất một món trong đơn.
    // Lượt thử hết hạn hoặc không khớp thì bỏ qua (tryOnJobId = null), không chặn việc đặt hàng.
    if (d.tryOnJobId != null && (typeof d.tryOnJobId !== 'string' || !d.tryOnJobId.trim() || d.tryOnJobId.length > 100)) {
      throw fail(422, 'INVALID_ORDER', 'Mã lượt thử đồ không hợp lệ.');
    }
    let tryOnJobId = null;
    if (d.tryOnJobId) {
      const job = await store.get("SELECT id, payload FROM jobs WHERE id=? AND owner=? AND type='try-on' AND status='completed' AND expires>?",
        d.tryOnJobId.trim(), s.owner, Date.now());
      const meta = job ? JSON.parse(job.payload) : null;
      const tried = meta ? (meta.productIds?.length ? meta.productIds : [meta.productId]) : [];
      if (orderItems.some(item => tried.includes(item.productId))) tryOnJobId = job.id;
    }
    // Combo set discount: 5% off when ordering items from 2+ categories
    const discount = categories.size >= 2 ? Math.round(subtotal * 0.05) : 0;
    const total = Math.max(0, subtotal - discount);

    const order = await store.createOrder(s.owner, {
      items: orderItems,
      shippingInfo: { fullName, phone, address, note },
      paymentMethod,
      subtotal,
      discount,
      total,
      tryOnJobId,
      clearCart: !useExplicitItems,
    });

    res.setHeader('Location', `/api/orders/${order.orderId}`);
    json(res, { order, cart: cartInfo((await state()).cart) }, 201);
    return true;
  }

  return false;
}

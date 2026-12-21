import { byId } from '../../../data/catalog.mjs';
import { calculateComboPricing, canManageStore, isAnyAdmin, isStoreOwner } from '../../../shared/contracts/index.mjs';
import { fail } from '../platform/store.mjs';
import { ranked } from '../modules/stylist/rules.mjs';

const PAYMENT_METHODS = new Set(['cod', 'bank_transfer', 'momo', 'card']);
const PAYMENT_STATUSES = new Set(['unpaid', 'processing', 'paid', 'failed']);
const ORDER_V1_SUNSET = 'Wed, 30 Jun 2027 23:59:59 GMT';
const ORDER_STATUS_LABELS = {
  pending_payment: 'Chờ thanh toán',
  confirmed: 'Đã xác nhận',
  cancelled: 'Đã hủy',
  shipped: 'Đang giao hàng',
  delivered: 'Đã giao',
};
const PAYMENT_STATUS_LABELS = {
  unpaid: 'Chưa thanh toán',
  processing: 'Đang trong giao dịch',
  paid: 'Đã thanh toán',
  failed: 'Lỗi giao dịch',
};

const withLiveProduct = (product, stockMap, imagesMap, soldMap) => {
  const liveStock = stockMap?.get(product.id);
  const liveImages = imagesMap?.get(product.id);
  return {
    ...product,
    sold: soldMap ? (soldMap.get(product.id) || 0) : (Number(product.sold) || 0),
    ...(liveImages?.image ? { image: liveImages.image } : {}),
    ...(liveImages?.garmentImage ? { garmentImage: liveImages.garmentImage } : {}),
    ...(liveStock ? { stock: { ...product.stock, ...liveStock } } : {}),
  };
};

const setV1DeprecationHeaders = (res, successorPath) => {
  res.setHeader('X-API-Version', '1.0');
  res.setHeader('Deprecation', 'true');
  res.setHeader('Sunset', ORDER_V1_SUNSET);
  res.setHeader('Link', `<${successorPath}>; rel="successor-version"`);
};

const toOrderV2 = order => ({
  id: order.orderId,
  status: {
    code: order.status,
    label: ORDER_STATUS_LABELS[order.status] || order.status,
  },
  pricing: {
    currency: 'VND',
    subtotal: order.subtotal,
    discount: order.discount,
    total: order.total,
  },
  paymentMethod: order.paymentMethod,
  paymentStatus: {
    code: order.paymentStatus || 'unpaid',
    label: PAYMENT_STATUS_LABELS[order.paymentStatus || 'unpaid'] || order.paymentStatus,
  },
  items: order.items,
  shippingInfo: order.shippingInfo,
  estimatedDelivery: order.estimatedDelivery || null,
  cancelledAt: order.cancelledAt || null,
  tryOnJobId: order.tryOnJobId,
  createdAt: order.createdAt,
});

/**
 * Service 02: Catalog, Search, Cart & Checkout Orders (Nguyễn Xuân Tường)
 */
export async function handleCatalogCartRoutes(ctx) {
  const { req, res, m, p, params, s, store, state, body, json, cartInfo } = ctx;

  if (p === '/api/products' && m === 'GET') {
    const [current, stockMap, imagesMap, soldMap] = await Promise.all([
      state(),
      store.getStockMap(),
      store.getProductImagesMap(),
      store.getSoldMap(),
    ]);
    const { results } = ranked(params, current.profile, false, stockMap);
    const limit = Math.max(1, Math.min(100, Number(params.limit) || 50));
    const page = Math.max(1, Math.floor(Number(params.page) || 1));
    const total = results.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    json(res, {
      items: results.slice((page - 1) * limit, page * limit).map(r => withLiveProduct(r.product, stockMap, imagesMap, soldMap)),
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
    const [liveStock, liveImages, soldMap] = await Promise.all([
      store.getProductStock(product.id),
      store.getProductImages(product.id),
      store.getSoldMap(),
    ]);
    json(res, {
      product: {
        ...product,
        sold: soldMap.get(product.id) || 0,
        ...(liveImages?.image ? { image: liveImages.image } : {}),
        ...(liveImages?.garmentImage ? { garmentImage: liveImages.garmentImage } : {}),
        ...(liveStock ? { stock: { ...product.stock, ...liveStock } } : {}),
      },
    });
    return true;
  }

  if ((p === '/api/recommendations' && m === 'GET') || (p === '/api/search' && m === 'POST')) {
    const filters = m === 'POST' ? await body(req) : params;
    const [current, stockMap, imagesMap, soldMap] = await Promise.all([
      state(),
      store.getStockMap(),
      store.getProductImagesMap(),
      store.getSoldMap(),
    ]);
    const out = ranked(filters, current.profile, false, stockMap);
    json(res, {
      ...out,
      results: out.results.map(r => ({ ...r, product: withLiveProduct(r.product, stockMap, imagesMap, soldMap) })),
    });
    return true;
  }

  if (p === '/api/cart' && m === 'GET') {
    json(res, cartInfo((await state()).cart));
    return true;
  }

  if (p === '/api/cart/items' && ['POST', 'PATCH', 'DELETE'].includes(m)) {
    const d = await body(req), current = await state();
    const cart = current.cart.map(line => ({ ...line }));
    if (m === 'DELETE') {
      const index = cart.findIndex(l => l.productId === d.productId && l.size === d.size);
      if (index >= 0) cart.splice(index, 1);
    } else {
      const lines = m === 'POST' && Object.hasOwn(d, 'items') ? d.items : [d];
      if (!Array.isArray(lines) || lines.length < 1 || lines.length > 4) {
        throw fail(422, 'INVALID_CART', 'Chọn từ 1 đến 4 món cho một bộ trang phục.');
      }
      // Validate every item against a copy; a failed outfit never leaves a partial cart.
      for (const line of lines) {
        const item = byId.get(line?.productId);
        const size = line?.size;
        const index = cart.findIndex(l => l.productId === line?.productId && l.size === size);
        const n = line?.quantity ?? 1;
        const quantity = n + (m === 'POST' ? (cart[index]?.quantity || 0) : 0);
        const dbStock = item && typeof size === 'string' ? await store.getAvailableStock(item.id, size) : null;
        const available = dbStock ?? (item && Object.hasOwn(item.stock, size) ? item.stock[size] : null);
        if (!item || available === null || !Number.isInteger(n) || n < 1 || quantity > available) {
          throw fail(422, 'INVALID_CART', 'Size hoặc số lượng không còn đủ trong kho.');
        }
        const next = { productId: item.id, size, quantity };
        if (index < 0) cart.push(next);
        else cart[index] = next;
      }
    }
    await store.put(s.owner, { ...current, cart });
    json(res, cartInfo(cart));
    return true;
  }

  if ((p === '/api/orders' || p === '/api/v1/orders') && m === 'GET') {
    const items = await store.listOrders(s.owner);
    setV1DeprecationHeaders(res, '/api/v2/orders');
    json(res, { items, total: items.length });
    return true;
  }

  if (p === '/api/admin/orders' && m === 'GET') {
    if (!isAnyAdmin(s.user?.role)) throw fail(403, 'FORBIDDEN', 'Trang này chỉ dành cho quản trị viên.');
    const items = await store.listAllOrders(50);
    json(res, { items, total: items.length });
    return true;
  }

  const statusMatch = p.match(/^\/api\/(?:v[12]\/)?orders\/([^/]+)\/(?:status|deliver)$/);
  if (statusMatch && ['PATCH', 'POST'].includes(m)) {
    const orderId = statusMatch[1];
    const isDeliverShortcut = p.endsWith('/deliver');
    const isEmptyBody = req.headers['content-length'] === '0' || (!req.headers['content-type'] && !req.headers['content-length']);
    const raw = isEmptyBody ? {} : await body(req);
    const nextStatus = String(raw.status || (isDeliverShortcut ? 'delivered' : '')).trim().toLowerCase();
    if (!['confirmed', 'shipped', 'delivered'].includes(nextStatus)) {
      throw fail(422, 'INVALID_ORDER_STATUS', 'Trạng thái đơn không hợp lệ (chấp nhận: confirmed, shipped, delivered).');
    }
    const updated = await store.updateOrderStatus(s.owner, orderId, nextStatus, {
      isAdmin: canManageStore(s.user?.role),
      isReadOnlyAdmin: isStoreOwner(s.user?.role),
    });
    if (!updated) throw fail(404, 'NOT_FOUND', 'Đơn hàng không tồn tại.');
    json(res, { order: updated });
    return true;
  }

  const cancelMatch = p.match(/^\/api\/(?:v[12]\/)?orders\/([^/]+)\/cancel$/);
  if (cancelMatch && ['PATCH', 'POST'].includes(m)) {
    const orderId = cancelMatch[1];
    const cancelled = await store.cancelOrder(s.owner, orderId, {
      isAdmin: canManageStore(s.user?.role),
      isReadOnlyAdmin: isStoreOwner(s.user?.role),
    });
    if (!cancelled) throw fail(404, 'NOT_FOUND', 'Đơn hàng không tồn tại.');
    json(res, { order: cancelled, restocked: true });
    return true;
  }

  const paymentMatch = p.match(/^\/api\/(?:v[12]\/)?orders\/([^/]+)\/(?:payment|confirm-payment)$/);
  if (paymentMatch && ['POST', 'PATCH'].includes(m)) {
    const orderId = paymentMatch[1];
    const isConfirmShortcut = p.endsWith('/confirm-payment');
    const isEmptyBody = req.headers['content-length'] === '0' || (!req.headers['content-type'] && !req.headers['content-length']);
    const raw = isEmptyBody ? {} : await body(req);
    const nextStatus = String(raw.status || (isConfirmShortcut ? 'paid' : '')).trim().toLowerCase();
    if (!PAYMENT_STATUSES.has(nextStatus)) {
      throw fail(422, 'INVALID_PAYMENT_STATUS', 'Trạng thái thanh toán không hợp lệ (chấp nhận: unpaid, processing, paid, failed).');
    }
    const updated = await store.updatePaymentStatus(s.owner, orderId, nextStatus, {
      isAdmin: canManageStore(s.user?.role),
      isReadOnlyAdmin: isStoreOwner(s.user?.role),
    });
    if (!updated) throw fail(404, 'NOT_FOUND', 'Đơn hàng không tồn tại.');
    json(res, {
      order: updated,
      paymentStatus: {
        code: updated.paymentStatus,
        label: PAYMENT_STATUS_LABELS[updated.paymentStatus],
      },
    });
    return true;
  }

  if ((p.startsWith('/api/orders/') || p.startsWith('/api/v1/orders/')) && m === 'GET') {
    const orderId = p.split('/').at(-1);
    const order = await store.getOrder(s.owner, orderId);
    if (!order) throw fail(404, 'NOT_FOUND', 'Đơn hàng không tồn tại.');
    setV1DeprecationHeaders(res, `/api/v2/orders/${order.orderId}`);
    json(res, { order });
    return true;
  }

  if (p === '/api/v2/orders' && m === 'GET') {
    const allOrders = await store.listOrders(s.owner);
    const limit = Math.max(1, Math.min(50, Math.floor(Number(params.limit) || 10)));
    const page = Math.max(1, Math.floor(Number(params.page) || 1));
    const total = allOrders.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const slice = allOrders.slice((page - 1) * limit, page * limit).map(toOrderV2);
    res.setHeader('X-API-Version', '2.0');
    json(res, {
      data: slice,
      meta: { version: '2.0', total, page, limit, totalPages },
      links: { self: `/api/v2/orders?page=${page}&limit=${limit}`, v1: '/api/v1/orders' },
    });
    return true;
  }

  if (p.startsWith('/api/v2/orders/') && m === 'GET') {
    const orderId = p.split('/').at(-1);
    const order = await store.getOrder(s.owner, orderId);
    if (!order) throw fail(404, 'NOT_FOUND', 'Đơn hàng không tồn tại.');
    res.setHeader('X-API-Version', '2.0');
    json(res, {
      data: toOrderV2(order),
      meta: { version: '2.0' },
      links: { self: `/api/v2/orders/${order.orderId}`, collection: '/api/v2/orders' },
    });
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

    const stockMap = await store.getStockMap();
    const orderItems = [];
    const pricingLines = [];

    for (const line of sourceLines) {
      const product = byId.get(line?.productId);
      const size = typeof line?.size === 'string' ? line.size : '';
      const quantity = Number(line?.quantity);
      const liveStock = product ? stockMap.get(product.id) : null;
      const available = liveStock && Object.hasOwn(liveStock, size)
        ? liveStock[size]
        : (product && Object.hasOwn(product.stock, size) ? product.stock[size] : null);
      if (!product || available === null || !Number.isInteger(quantity) || quantity < 1 || quantity > available) {
        throw fail(422, 'INVALID_ORDER', `Sản phẩm ${product?.name || line?.productId || ''} (size ${size || '?'}) không còn đủ tồn kho.`);
      }
      const lineSubtotal = product.price * quantity;
      pricingLines.push({ category: product.category, unitPrice: product.price, quantity });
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
    const note = String(rawShip.note || '').trim();

    if (fullName.length < 2 || fullName.length > 80) {
      throw fail(422, 'INVALID_SHIPPING', 'Họ tên người nhận cần từ 2 đến 80 ký tự.');
    }
    if (!/^(\+84|0)[0-9]{8,10}$/.test(phone)) {
      throw fail(422, 'INVALID_SHIPPING', 'Số điện thoại nhận hàng không hợp lệ (VD: 0901234567).');
    }
    if (address.length < 5 || address.length > 240) {
      throw fail(422, 'INVALID_SHIPPING', 'Địa chỉ giao hàng cần từ 5 đến 240 ký tự.');
    }
    if (note.length > 240) {
      throw fail(422, 'INVALID_SHIPPING', 'Ghi chú giao hàng tối đa 240 ký tự.');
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
    const { subtotal, discount, total } = calculateComboPricing(pricingLines);

    const isCod = paymentMethod === 'cod';
    const orderStatus = isCod ? 'confirmed' : 'pending_payment';
    const paymentStatus = isCod ? 'unpaid' : 'processing';
    const order = await store.createOrder(s.owner, {
      items: orderItems,
      shippingInfo: { fullName, phone, address, note },
      paymentMethod,
      status: orderStatus,
      paymentStatus,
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

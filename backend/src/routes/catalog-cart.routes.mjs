import { byId } from '../../../data/catalog.mjs';
import { fail } from '../platform/store.mjs';
import { ranked } from '../modules/stylist/rules.mjs';

/**
 * Service 02: Catalog, Search & Cart (Nguyễn Xuân Tường)
 */
export async function handleCatalogCartRoutes(ctx) {
  const { req, res, m, p, params, s, store, state, body, json, cartInfo } = ctx;

  if (p === '/api/products' && m === 'GET') {
    const { results } = ranked(params, (await state()).profile);
    const limit = Math.max(1, Math.min(24, Number(params.limit) || 24));
    const page = Math.max(1, Math.floor(Number(params.page) || 1));
    json(res, { items: results.slice((page - 1) * limit, page * limit).map(r => r.product), total: results.length, page });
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
    json(res, { items: await store.listOrders(s.owner) });
    return true;
  }

  if (p === '/api/orders' && m === 'POST') {
    const d = await body(req);
    const shippingInfo = Object.fromEntries(['name', 'phone', 'address'].map(key => [
      key, typeof d.shippingInfo?.[key] === 'string' ? d.shippingInfo[key].trim() : '',
    ]));
    if (!shippingInfo.name || shippingInfo.name.length > 100 ||
        !/^[+\d ()-]{9,20}$/.test(shippingInfo.phone) ||
        shippingInfo.phone.replace(/\D/g, '').length < 9 ||
        shippingInfo.address.length < 5 || shippingInfo.address.length > 300) {
      throw fail(422, 'INVALID_SHIPPING', 'Vui lòng nhập đầy đủ họ tên, số điện thoại và địa chỉ nhận hàng hợp lệ.');
    }
    if (d.paymentMethod !== 'cod') {
      throw fail(422, 'INVALID_PAYMENT', 'Vui lòng chọn thanh toán khi nhận hàng (COD).');
    }
    const current = await state();
    if (!current.cart.length) throw fail(422, 'EMPTY_CART', 'Giỏ hàng đang trống. Vui lòng chọn sản phẩm trước.');
    const items = current.cart.map(line => {
      const product = byId.get(line.productId);
      if (!product || !Object.hasOwn(product.stock, line.size) ||
          !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > product.stock[line.size]) {
        throw fail(422, 'INVALID_CART', 'Size hoặc số lượng không còn đủ trong kho. Vui lòng kiểm tra lại giỏ hàng.');
      }
      return {
        productId: product.id, name: product.name, size: line.size,
        quantity: line.quantity, price: product.price, subtotal: product.price * line.quantity,
      };
    });
    const tryOnJobId = d.tryOnJobId ?? null;
    if (tryOnJobId !== null) {
      if (typeof tryOnJobId !== 'string' || !tryOnJobId || tryOnJobId.length > 100) {
        throw fail(422, 'INVALID_TRY_ON', 'Kết quả thử đồ không hợp lệ.');
      }
      const job = await ctx.jobs.job(s.owner, tryOnJobId);
      if (!job || job.type !== 'try-on' || job.status !== 'completed') {
        throw fail(404, 'NOT_FOUND', 'Kết quả thử đồ không còn khả dụng. Vui lòng mở Tính tiền từ giỏ hàng.');
      }
    }
    const subtotal = items.reduce((total, item) => total + item.subtotal, 0);
    const { owner, ...order } = await store.createOrder(s.owner, {
      items, shippingInfo, paymentMethod: 'cod', subtotal, discount: 0, total: subtotal, tryOnJobId,
    });
    json(res, { order, cart: cartInfo([]) }, 201);
    return true;
  }

  return false;
}

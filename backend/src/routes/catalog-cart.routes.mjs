import { byId } from '../../../data/catalog.mjs';
import { fail } from '../platform/store.mjs';
import { ranked } from '../modules/stylist/rules.mjs';

const choices = {
  category: ['tops', 'bottoms', 'dresses'],
  occasion: ['office', 'casual', 'formal'],
  tone: ['light', 'medium', 'deep'],
  size: ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'],
  sort: ['newest', 'price-asc', 'price-desc'],
};

function filtersFrom(input) {
  const filters = {};
  for (const [key, values] of Object.entries(choices)) {
    const value = input[key];
    if (value === undefined || value === '') continue;
    if (!values.includes(value)) throw fail(422, 'INVALID_FILTER', `Bộ lọc ${key} không hợp lệ.`);
    filters[key] = value;
  }
  if (input.q !== undefined) {
    if (typeof input.q !== 'string' || input.q.length > 500) throw fail(422, 'INVALID_FILTER', 'Từ khóa phải là chuỗi tối đa 500 ký tự.');
    filters.q = input.q.trim();
  }
  for (const [key, fallback, min, max] of [['page', 1, 1, Number.MAX_SAFE_INTEGER], ['limit', 24, 1, 24], ['maxPrice', undefined, 0, Number.MAX_SAFE_INTEGER]]) {
    const value = input[key];
    if (value === undefined || value === '') { filters[key] = fallback; continue; }
    if (!['string', 'number'].includes(typeof value) || (typeof value === 'string' && !/^\d+$/.test(value)) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max) {
      throw fail(422, 'INVALID_FILTER', `Bộ lọc ${key} phải là số nguyên từ ${min} đến ${max}.`);
    }
    filters[key] = Number(value);
  }
  if (input.outfit !== undefined) {
    if (![true, false, 'true', 'false'].includes(input.outfit)) throw fail(422, 'INVALID_FILTER', 'Bộ lọc outfit phải là true hoặc false.');
    filters.outfit = input.outfit === true || input.outfit === 'true';
  }
  return filters;
}

function search(input, profile) {
  const filters = filtersFrom(input);
  const { results, intent } = ranked(filters, profile);
  const { page, limit } = filters;
  const offset = (page - 1) * limit;
  return { intent, results: results.slice(offset, offset + limit), total: results.length, page, limit, hasMore: offset + limit < results.length };
}

function invalidCart() {
  return fail(422, 'INVALID_CART', 'Sản phẩm, size hoặc số lượng không hợp lệ hay vượt tồn kho. Giỏ hàng chưa thay đổi.');
}

/**
 * Service 02: Catalog, Search & Cart (Nguyễn Xuân Tường)
 */
export async function handleCatalogCartRoutes(ctx) {
  const { req, res, m, p, params, s, store, state, body, json, cartInfo } = ctx;

  if (p === '/api/products' && m === 'GET') {
    const { results, intent, ...pagination } = search(params, state().profile);
    json(res, { items: results.map(r => r.product), ...pagination });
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
    json(res, search(filters, state().profile));
    return true;
  }

  if (p === '/api/cart' && m === 'GET') {
    json(res, cartInfo(state().cart));
    return true;
  }

  if (p === '/api/cart/items' && ['POST', 'PATCH', 'DELETE'].includes(m)) {
    const d = await body(req);
    const batch = Object.hasOwn(d, 'items');
    if (batch && (m !== 'POST' || !Array.isArray(d.items) || d.items.length < 1 || d.items.length > 24 || ['productId', 'size', 'quantity'].some(key => Object.hasOwn(d, key)))) throw invalidCart();
    // Read and persist once, after every line passes validation. A failed set never adds a partial cart.
    const current = state(), cart = current.cart.map(line => ({ ...line }));
    for (const line of batch ? d.items : [d]) {
      if (!line || typeof line !== 'object' || Array.isArray(line)) throw invalidCart();
      const item = byId.get(line.productId);
      if (!item || typeof line.size !== 'string' || !Object.hasOwn(item.stock, line.size)) throw invalidCart();
      const index = cart.findIndex(l => l.productId === line.productId && l.size === line.size);
      if (m === 'DELETE') {
        if (index >= 0) cart.splice(index, 1);
      } else {
        const n = line.quantity === undefined ? 1 : line.quantity;
        const quantity = n + (m === 'POST' ? (cart[index]?.quantity || 0) : 0);
        if (!Number.isSafeInteger(n) || n < 1 || !Number.isSafeInteger(quantity) || quantity > item.stock[line.size]) throw invalidCart();
        const next = { productId: item.id, size: line.size, quantity };
        if (index < 0) cart.push(next);
        else cart[index] = next;
      }
    }
    current.cart = cart;
    store.put(s.owner, current);
    json(res, cartInfo(cart));
    return true;
  }

  return false;
}

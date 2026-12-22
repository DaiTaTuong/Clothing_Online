import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomBytes, scrypt as derive, timingSafeEqual, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import pg from 'pg';

const scrypt = promisify(derive);
const { Pool } = pg;

export const now = () => Date.now();
export const day = 86400000;
export const uuid = randomUUID;
export const digest = v => createHash('sha256').update(v).digest('hex');
export const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
export const cleanState = () => ({ profile: null, profileVersion: 0, faceId: null, cart: [], addresses: [], messages: [], conversationId: uuid() });

export async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + (await scrypt(password, salt, 64)).toString('hex');
}

export async function checkPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt] = stored.split(':');
  if (!salt) return false;
  const encoded = await hashPassword(password, salt);
  const a = Buffer.from(stored);
  const b = Buffer.from(encoded);
  return a.length === b.length && timingSafeEqual(a, b);
}

function toPgSql(sql) {
  let index = 0;
  let inSingleQuote = false;
  let out = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
    } else if (ch === '?' && !inSingleQuote) {
      index++;
      out += `$${index}`;
    } else {
      out += ch;
    }
  }
  return out;
}

const PG_SCHEMA = `
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    user_id TEXT,
    expires BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS cognito_sessions (
    token TEXT PRIMARY KEY,
    access_token TEXT NOT NULL,
    expires BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS states (
    owner TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    kind TEXT NOT NULL,
    data BYTEA NOT NULL,
    hash TEXT NOT NULL,
    expires BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS media_exp ON media(expires);
  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    type TEXT NOT NULL,
    cache_key TEXT NOT NULL,
    status TEXT NOT NULL,
    payload TEXT NOT NULL,
    created BIGINT NOT NULL,
    expires BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS jobs_cache ON jobs(owner, type, cache_key, created);
  CREATE TABLE IF NOT EXISTS usage (
    date TEXT PRIMARY KEY,
    count INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    items TEXT NOT NULL,
    shipping_info TEXT NOT NULL,
    payment_method TEXT NOT NULL,
    subtotal INTEGER NOT NULL,
    discount INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL,
    status TEXT NOT NULL,
    payment_status TEXT NOT NULL DEFAULT 'unpaid',
    estimated_delivery TEXT,
    cancelled_at BIGINT,
    try_on_job_id TEXT,
    created BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS orders_owner ON orders(owner, created);
  ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'unpaid';
  ALTER TABLE orders ADD COLUMN IF NOT EXISTS estimated_delivery TEXT;
  ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_at BIGINT;
  CREATE TABLE IF NOT EXISTS inventory (
    product_id TEXT NOT NULL,
    size TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity >= 0),
    updated BIGINT NOT NULL,
    PRIMARY KEY (product_id, size)
  );
  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    cut TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '',
    price INTEGER NOT NULL,
    image_url TEXT NOT NULL,
    garment_image_url TEXT NOT NULL,
    meta TEXT,
    updated BIGINT NOT NULL
  );
  ALTER TABLE products ADD COLUMN IF NOT EXISTS meta TEXT;
`;

const SQLITE_SCHEMA = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,name TEXT NOT NULL,password TEXT NOT NULL,role TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY,owner TEXT NOT NULL,user_id TEXT,expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS cognito_sessions (token TEXT PRIMARY KEY,access_token TEXT NOT NULL,expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS states (owner TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY,owner TEXT NOT NULL,kind TEXT NOT NULL,data BLOB NOT NULL,hash TEXT NOT NULL,expires INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS media_exp ON media(expires);
  CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY,owner TEXT NOT NULL,type TEXT NOT NULL,cache_key TEXT NOT NULL,status TEXT NOT NULL,payload TEXT NOT NULL,created INTEGER NOT NULL,expires INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS jobs_cache ON jobs(owner,type,cache_key,created);
  CREATE TABLE IF NOT EXISTS usage (date TEXT PRIMARY KEY,count INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY,owner TEXT NOT NULL,items TEXT NOT NULL,shipping_info TEXT NOT NULL,payment_method TEXT NOT NULL,subtotal INTEGER NOT NULL,discount INTEGER NOT NULL DEFAULT 0,total INTEGER NOT NULL,status TEXT NOT NULL,payment_status TEXT NOT NULL DEFAULT 'unpaid',estimated_delivery TEXT,cancelled_at INTEGER,try_on_job_id TEXT,created INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS orders_owner ON orders(owner,created);
  CREATE TABLE IF NOT EXISTS inventory (product_id TEXT NOT NULL,size TEXT NOT NULL,quantity INTEGER NOT NULL CHECK (quantity >= 0),updated INTEGER NOT NULL,PRIMARY KEY (product_id,size));
  CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY,name TEXT NOT NULL,category TEXT NOT NULL,cut TEXT NOT NULL DEFAULT '',color TEXT NOT NULL DEFAULT '',price INTEGER NOT NULL,image_url TEXT NOT NULL,garment_image_url TEXT NOT NULL,meta TEXT,updated INTEGER NOT NULL);
`;

function buildHelpers({ get, all, run, txn, close, kind, db }) {
  const stateCache = new Map();
  const CATALOG_CACHE_TTL = 30_000;
  const CACHE_TTL_MS = 30_000;
  const cachedLoader = loader => {
    let value = null;
    let expiresAt = 0;
    let inflight = null;
    let version = 0;
    return {
      get: () => {
        if (value && now() < expiresAt) return Promise.resolve(value);
        if (inflight) return inflight;
        const v = version;
        inflight = loader().then(
          res => {
            if (version === v) {
              value = res;
              expiresAt = now() + CACHE_TTL_MS;
            }
            inflight = null;
            return res;
          },
          err => {
            inflight = null;
            throw err;
          }
        );
        return inflight;
      },
      invalidate: () => {
        version++;
        value = null;
        expiresAt = 0;
        inflight = null;
      },
    };
  };
  const imagesCache = cachedLoader(async () => {
    const rows = await all('SELECT id, image_url, garment_image_url FROM products');
    const map = new Map();
    for (const r of rows) {
      map.set(r.id, { image: r.image_url, garmentImage: r.garment_image_url });
    }
    return map;
  });
  const stockCache = cachedLoader(async () => {
    const rows = await all('SELECT product_id, size, quantity FROM inventory');
    const map = new Map();
    for (const r of rows) {
      let entry = map.get(r.product_id);
      if (!entry) {
        entry = {};
        map.set(r.product_id, entry);
      }
      entry[r.size] = Number(r.quantity);
    }
    return map;
  });
  const soldCache = cachedLoader(async () => {
    const rows = await all("SELECT items FROM orders WHERE status != 'cancelled'");
    const map = new Map();
    for (const r of rows) {
      try {
        const list = typeof r.items === 'string' ? JSON.parse(r.items) : r.items;
        if (!Array.isArray(list)) continue;
        for (const item of list) {
          if (!item?.productId) continue;
          map.set(item.productId, (map.get(item.productId) || 0) + (Number(item.quantity) || 0));
        }
      } catch {}
    }
    return map;
  });
  const state = async owner => {
    const cached = stateCache.get(owner);
    if (cached && now() - cached.at < CATALOG_CACHE_TTL) return cached.value;
    const row = await get('SELECT value FROM states WHERE owner=?', owner);
    if (row) {
      const parsed = JSON.parse(row.value);
      stateCache.set(owner, { value: parsed, at: now() });
      return parsed;
    }
    const value = cleanState();
    await put(owner, value);
    return value;
  };
  const put = async (owner, value) => {
    await run(
      'INSERT INTO states (owner, value, updated) VALUES (?,?,?) ON CONFLICT(owner) DO UPDATE SET value=excluded.value, updated=excluded.updated',
      owner,
      JSON.stringify(value),
      now()
    );
    stateCache.set(owner, { value, at: now() });
  };
  const sweep = () =>
    txn(async () => {
      const ts = now();
      const sessions = (await run('DELETE FROM sessions WHERE expires<=?', ts))?.changes || 0;
      const cognitoSessions = (await run('DELETE FROM cognito_sessions WHERE expires<=?', ts))?.changes || 0;
      const states = (await run("DELETE FROM states WHERE owner LIKE 'g:%' AND owner NOT IN (SELECT owner FROM sessions)"))?.changes || 0;
      const media = (await run('DELETE FROM media WHERE expires<=?', ts))?.changes || 0;
      const jobs = (await run('DELETE FROM jobs WHERE expires<=?', ts))?.changes || 0;
      stateCache.clear();
      return {
        deletedRows: sessions + cognitoSessions + states + media + jobs,
        details: { sessions, cognitoSessions, states, media, jobs },
      };
    });
  const ping = async () => {
    const start = performance.now();
    await get('SELECT 1 AS ok');
    return {
      ok: true,
      kind,
      latencyMs: Math.round((performance.now() - start) * 1000) / 1000,
    };
  };
  const seedInventory = async (catalogProducts, { reset = false } = {}) => {
    await txn(async () => {
      const ts = now();
      const params = [];
      const tuples = [];
      for (const product of catalogProducts) {
        for (const [size, qty] of Object.entries(product.stock || {})) {
          tuples.push('(?,?,?,?)');
          params.push(product.id, size, Math.max(0, Number(qty) || 0), ts);
        }
      }
      if (!tuples.length) return;
      const conflict = reset
        ? 'ON CONFLICT(product_id, size) DO UPDATE SET quantity=excluded.quantity, updated=excluded.updated'
        : 'ON CONFLICT(product_id, size) DO NOTHING';
      await run(`INSERT INTO inventory (product_id, size, quantity, updated) VALUES ${tuples.join(',')} ${conflict}`, ...params);
    });
    stockCache.invalidate();
  };
  const seedProducts = async (catalogProducts, { reset = false } = {}) => {
    await txn(async () => {
      const ts = now();
      const params = [];
      const tuples = [];
      for (const p of catalogProducts) {
        tuples.push('(?,?,?,?,?,?,?,?,?)');
        params.push(p.id, p.name, p.category, p.cut || '', p.color || '', Number(p.price) || 0, p.image || '', p.garmentImage || '', ts);
      }
      if (!tuples.length) return;
      const conflict = reset
        ? 'ON CONFLICT(id) DO UPDATE SET name=excluded.name, category=excluded.category, cut=excluded.cut, color=excluded.color, price=excluded.price, image_url=excluded.image_url, garment_image_url=excluded.garment_image_url, updated=excluded.updated'
        : 'ON CONFLICT(id) DO NOTHING';
      await run(`INSERT INTO products (id, name, category, cut, color, price, image_url, garment_image_url, updated) VALUES ${tuples.join(',')} ${conflict}`, ...params);
    });
    imagesCache.invalidate();
  };
  const getProductImagesMap = () => imagesCache.get();
  const getProductImages = async productId => {
    const row = await get('SELECT image_url, garment_image_url FROM products WHERE id=?', productId);
    return row ? { image: row.image_url, garmentImage: row.garment_image_url } : null;
  };
  const setProductImages = async (productId, { imageUrl, garmentImageUrl }) => {
    await run(
      'UPDATE products SET image_url=COALESCE(?, image_url), garment_image_url=COALESCE(?, garment_image_url), updated=? WHERE id=?',
      imageUrl || null,
      garmentImageUrl || null,
      now(),
      productId
    );
    imagesCache.invalidate();
  };
  const createProduct = async product => {
    const ts = now();
    const meta = JSON.stringify({
      gender: product.gender,
      occasions: product.occasions,
      tones: product.tones,
      form: product.form,
      badge: product.badge,
      description: product.description,
      hex: product.hex,
      createdAt: product.createdAt,
    });
    await txn(async () => {
      await run(
        'INSERT INTO products (id, name, category, cut, color, price, image_url, garment_image_url, meta, updated) VALUES (?,?,?,?,?,?,?,?,?,?)',
        product.id,
        product.name,
        product.category,
        product.cut || '',
        product.color || '',
        Number(product.price),
        product.image,
        product.garmentImage,
        meta,
        ts
      );
      for (const [size, qty] of Object.entries(product.stock || {})) {
        await run(
          'INSERT INTO inventory (product_id, size, quantity, updated) VALUES (?,?,?,?) ON CONFLICT(product_id, size) DO UPDATE SET quantity=excluded.quantity, updated=excluded.updated',
          product.id,
          size,
          Math.max(0, Number(qty) || 0),
          ts
        );
      }
    });
    imagesCache.invalidate();
    stockCache.invalidate();
    return product;
  };
  const updateProduct = async product => {
    const ts = now();
    const meta = JSON.stringify({
      gender: product.gender,
      occasions: product.occasions,
      tones: product.tones,
      form: product.form,
      badge: product.badge,
      description: product.description,
      hex: product.hex,
      createdAt: product.createdAt,
    });
    await run(
      `INSERT INTO products (id, name, category, cut, color, price, image_url, garment_image_url, meta, updated)
       VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         name=excluded.name,
         category=excluded.category,
         cut=excluded.cut,
         color=excluded.color,
         price=excluded.price,
         image_url=excluded.image_url,
         garment_image_url=excluded.garment_image_url,
         meta=excluded.meta,
         updated=excluded.updated`,
      product.id,
      product.name,
      product.category,
      product.cut || '',
      product.color || '',
      Number(product.price),
      product.image,
      product.garmentImage,
      meta,
      ts
    );
    imagesCache.invalidate();
    return product;
  };
  const renameProductId = async (oldId, newId) => {
    const ts = now();
    await txn(async () => {
      await run('UPDATE products SET id=?, updated=? WHERE id=?', newId, ts, oldId);
      await run('UPDATE inventory SET product_id=?, updated=? WHERE product_id=?', newId, ts, oldId);
    });
    imagesCache.invalidate();
    stockCache.invalidate();
  };
  const listCustomProducts = async () => {
    const rows = await all('SELECT id, name, category, cut, color, price, image_url, garment_image_url, meta FROM products WHERE meta IS NOT NULL ORDER BY updated DESC');
    const stockMap = await getStockMap();
    return rows.map(r => {
      let extra = {};
      try { extra = JSON.parse(r.meta || '{}'); } catch {}
      return {
        id: r.id,
        name: r.name,
        category: r.category,
        cut: r.cut,
        color: r.color,
        price: Number(r.price),
        image: r.image_url,
        garmentImage: r.garment_image_url,
        stock: stockMap.get(r.id) || undefined,
        ...extra,
      };
    });
  };
  const getStockMap = () => stockCache.get();
  const getProductStock = async productId => {
    const rows = await all('SELECT size, quantity FROM inventory WHERE product_id=?', productId);
    if (!rows.length) return null;
    const stock = {};
    for (const r of rows) stock[r.size] = Number(r.quantity);
    return stock;
  };
  const getAvailableStock = async (productId, size) => {
    const row = await get('SELECT quantity FROM inventory WHERE product_id=? AND size=?', productId, size);
    return row ? Number(row.quantity) : null;
  };
  const getSoldMap = () => soldCache.get();
  const setStock = async (productId, size, quantity) => {
    await run(
      'INSERT INTO inventory (product_id, size, quantity, updated) VALUES (?,?,?,?) ON CONFLICT(product_id, size) DO UPDATE SET quantity=excluded.quantity, updated=excluded.updated',
      productId,
      size,
      Math.max(0, Number(quantity) || 0),
      now()
    );
    stockCache.invalidate();
  };
  const adjustStock = async (productId, size, delta) => {
    const result = await txn(async () => {
      const row = await get('SELECT quantity FROM inventory WHERE product_id=? AND size=?', productId, size);
      if (!row) throw fail(404, 'NOT_FOUND', 'Không tìm thấy tồn kho cho sản phẩm hoặc size này.');
      const previous = Number(row.quantity);
      const quantity = previous + delta;
      if (quantity < 0) {
        throw fail(422, 'INVALID_INVENTORY', `Không thể giảm quá số lượng hiện có (còn ${previous}).`);
      }
      await run('UPDATE inventory SET quantity=?, updated=? WHERE product_id=? AND size=?', quantity, now(), productId, size);
      return { productId, size, previous, quantity };
    });
    stockCache.invalidate();
    return result;
  };
  const createOrder = async (owner, { items, shippingInfo, paymentMethod, subtotal, discount = 0, total, status = 'confirmed', paymentStatus = 'unpaid', tryOnJobId = null, clearCart = true, deductStock = true }) => {
    const result = await txn(async () => {
      const id = uuid();
      const created = now();
      if (deductStock) {
        const requested = new Map();
        for (const item of items) {
          const key = `${item.productId}\0${item.size}`;
          requested.set(key, {
            productId: item.productId,
            size: item.size,
            name: item.name || item.productId,
            quantity: (requested.get(key)?.quantity || 0) + Number(item.quantity || 0),
          });
        }
        for (const reqItem of requested.values()) {
          const updated = await get(
            'UPDATE inventory SET quantity = quantity - ?, updated = ? WHERE product_id = ? AND size = ? AND quantity >= ? RETURNING quantity',
            reqItem.quantity,
            created,
            reqItem.productId,
            reqItem.size,
            reqItem.quantity
          );
          if (!updated) {
            throw fail(422, 'INVALID_ORDER', `Sản phẩm ${reqItem.name} (size ${reqItem.size}) không còn đủ tồn kho.`);
          }
        }
      }
      const estimatedDelivery = new Date(created + 3 * day).toISOString().slice(0, 10);
      await run(
        'INSERT INTO orders (id, owner, items, shipping_info, payment_method, subtotal, discount, total, status, payment_status, estimated_delivery, cancelled_at, try_on_job_id, created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id,
        owner,
        JSON.stringify(items),
        JSON.stringify(shippingInfo),
        paymentMethod,
        subtotal,
        discount,
        total,
        status,
        paymentStatus,
        estimatedDelivery,
        null,
        tryOnJobId,
        created
      );
      if (clearCart) {
        const current = await state(owner);
        await put(owner, { ...current, cart: [] });
      }
      return {
        orderId: id,
        owner,
        items,
        shippingInfo,
        paymentMethod,
        subtotal,
        discount,
        total,
        status,
        paymentStatus,
        estimatedDelivery,
        cancelledAt: null,
        tryOnJobId,
        createdAt: new Date(created).toISOString(),
      };
    });
    stockCache.invalidate();
    soldCache.invalidate();
    return result;
  };
  const mapOrderRow = r => ({
    orderId: r.id,
    items: JSON.parse(r.items),
    shippingInfo: JSON.parse(r.shipping_info),
    paymentMethod: r.payment_method,
    subtotal: Number(r.subtotal),
    discount: Number(r.discount),
    total: Number(r.total),
    status: r.status,
    paymentStatus: r.payment_status || 'unpaid',
    estimatedDelivery: r.estimated_delivery || new Date(Number(r.created) + 3 * day).toISOString().slice(0, 10),
    cancelledAt: r.cancelled_at ? new Date(Number(r.cancelled_at)).toISOString() : null,
    tryOnJobId: r.try_on_job_id || null,
    createdAt: new Date(Number(r.created)).toISOString(),
  });
  const listOrders = async owner => {
    const rows = await all('SELECT * FROM orders WHERE owner=? ORDER BY created DESC LIMIT 50', owner);
    return rows.map(mapOrderRow);
  };
  const listAllOrders = async (limit = 50) => {
    const rows = await all('SELECT * FROM orders ORDER BY created DESC LIMIT ?', Math.max(1, Math.min(100, Number(limit) || 50)));
    return rows.map(mapOrderRow);
  };
  const getOrder = async (owner, orderId) => {
    const row = await get('SELECT * FROM orders WHERE id=? AND owner=?', orderId, owner);
    return row ? mapOrderRow(row) : null;
  };
  const updateOrderStatus = async (owner, orderId, nextStatus, { isAdmin = false, isReadOnlyAdmin = false } = {}) => {
    const result = await txn(async () => {
      const row = isAdmin
        ? await get('SELECT * FROM orders WHERE id=?', orderId)
        : await get('SELECT * FROM orders WHERE id=? AND owner=?', orderId, owner);
      if (!row) {
        if (isReadOnlyAdmin && (await get('SELECT id FROM orders WHERE id=?', orderId))) {
          throw fail(403, 'FORBIDDEN', 'Admin Chủ cửa hàng chỉ có quyền xem sổ sách, không được cập nhật đơn hàng của khách.');
        }
        return null;
      }
      if (row.status === 'cancelled') {
        throw fail(409, 'ORDER_CANCELLED', 'Đơn hàng đã hủy không thể cập nhật trạng thái.');
      }
      if (!isAdmin && nextStatus !== 'delivered') {
        throw fail(403, 'FORBIDDEN', 'Chỉ Admin Kỹ thuật hoặc Nhân viên cửa hàng mới có thể chuyển trạng thái vận chuyển này.');
      }
      if (!isAdmin && !['confirmed', 'shipped'].includes(row.status)) {
        throw fail(409, 'INVALID_TRANSITION', 'Chỉ có thể xác nhận đã nhận hàng khi đơn đã được xác nhận hoặc đang giao.');
      }
      const currentPay = row.payment_status || 'unpaid';
      const nextPay = nextStatus === 'delivered' ? 'paid' : currentPay;
      await run('UPDATE orders SET status=?, payment_status=? WHERE id=?', nextStatus, nextPay, orderId);
      return mapOrderRow({ ...row, status: nextStatus, payment_status: nextPay });
    });
    if (result) soldCache.invalidate();
    return result;
  };
  const updatePaymentStatus = (owner, orderId, nextStatus, { isAdmin = false, isReadOnlyAdmin = false } = {}) =>
    txn(async () => {
      const row = isAdmin
        ? await get('SELECT * FROM orders WHERE id=?', orderId)
        : await get('SELECT * FROM orders WHERE id=? AND owner=?', orderId, owner);
      if (!row) {
        if (isReadOnlyAdmin && (await get('SELECT id FROM orders WHERE id=?', orderId))) {
          throw fail(403, 'FORBIDDEN', 'Admin Chủ cửa hàng chỉ có quyền xem sổ sách, không được cập nhật thanh toán đơn hàng của khách.');
        }
        return null;
      }
      if (row.status === 'cancelled') {
        throw fail(409, 'ALREADY_CANCELLED', 'Đơn hàng đã hủy, không thể cập nhật trạng thái thanh toán.');
      }
      const currentStatus = row.payment_status || 'unpaid';
      if (currentStatus === 'paid' && nextStatus !== 'paid') {
        throw fail(409, 'ALREADY_PAID', 'Đơn hàng đã được thanh toán, không thể chuyển về trạng thái khác.');
      }
      const nextOrderStatus = nextStatus === 'paid' && row.status === 'pending_payment' ? 'confirmed' : row.status;
      await run('UPDATE orders SET payment_status=?, status=? WHERE id=?', nextStatus, nextOrderStatus, orderId);
      return mapOrderRow({ ...row, payment_status: nextStatus, status: nextOrderStatus });
    });
  const cancelOrder = async (owner, orderId, { isAdmin = false, isReadOnlyAdmin = false } = {}) => {
    const result = await txn(async () => {
      const row = isAdmin
        ? await get('SELECT * FROM orders WHERE id=?', orderId)
        : await get('SELECT * FROM orders WHERE id=? AND owner=?', orderId, owner);
      if (!row) {
        if (isReadOnlyAdmin && (await get('SELECT id FROM orders WHERE id=?', orderId))) {
          throw fail(403, 'FORBIDDEN', 'Admin Chủ cửa hàng chỉ có quyền xem sổ sách, không được hủy đơn hàng của khách.');
        }
        return null;
      }
      if (row.status === 'cancelled') {
        throw fail(409, 'ALREADY_CANCELLED', 'Đơn hàng này đã được hủy trước đó.');
      }
      if (!['confirmed', 'pending_payment'].includes(row.status)) {
        throw fail(409, 'CANNOT_CANCEL', 'Chỉ có thể hủy đơn hàng khi mới đặt hoặc đang chờ thanh toán.');
      }
      if ((row.payment_status || 'unpaid') === 'paid') {
        throw fail(409, 'CANNOT_CANCEL_PAID', 'Đơn hàng đã thanh toán không thể hủy trực tiếp.');
      }
      const ts = now();
      const items = JSON.parse(row.items || '[]');
      for (const item of items) {
        await run(
          'UPDATE inventory SET quantity = quantity + ?, updated = ? WHERE product_id = ? AND size = ?',
          Number(item.quantity || 0),
          ts,
          item.productId,
          item.size
        );
      }
      await run("UPDATE orders SET status='cancelled', cancelled_at=? WHERE id=?", ts, orderId);
      return mapOrderRow({ ...row, status: 'cancelled', cancelled_at: ts });
    });
    if (result) {
      stockCache.invalidate();
      soldCache.invalidate();
    }
    return result;
  };
  return {
    kind,
    db,
    get,
    all,
    run,
    txn,
    state,
    put,
    sweep,
    ping,
    seedInventory,
    seedProducts,
    createProduct,
    updateProduct,
    renameProductId,
    listCustomProducts,
    getProductImagesMap,
    getProductImages,
    setProductImages,
    getStockMap,
    getProductStock,
    getAvailableStock,
    getSoldMap,
    setStock,
    adjustStock,
    createOrder,
    listOrders,
    listAllOrders,
    getOrder,
    updatePaymentStatus,
    updateOrderStatus,
    cancelOrder,
    close,
  };
}

export async function createStore(target) {
  const isPg = typeof target === 'string' && /^postgres(ql)?:\/\//i.test(target);
  if (isPg) {
    const isLocalPg = /@(localhost|127\.0\.0\.1)(:|\/)/i.test(target);
    const isServerless = Boolean(process.env.VERCEL);
    const poolMax = Number(process.env.PG_POOL_MAX) || (isServerless ? 2 : 10);
    const pool = new Pool({
      connectionString: target,
      max: poolMax,
      idleTimeoutMillis: isServerless ? 10_000 : 30_000,
      connectionTimeoutMillis: 10_000,
      ...(isLocalPg ? {} : { ssl: { rejectUnauthorized: false } }),
    });
    const txStorage = new AsyncLocalStorage();
    await pool.query(PG_SCHEMA);

    const query = (sql, params) => {
      const client = txStorage.getStore() || pool;
      return client.query(toPgSql(sql), params);
    };
    const get = async (sql, ...params) => (await query(sql, params)).rows[0];
    const all = async (sql, ...params) => (await query(sql, params)).rows;
    const run = async (sql, ...params) => {
      const res = await query(sql, params);
      return { changes: Number(res?.rowCount || 0) };
    };
    const txn = async fn => {
      if (txStorage.getStore()) return fn();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await txStorage.run(client, fn);
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    };
    let closed = false;
    const close = async () => {
      if (closed) return;
      closed = true;
      await pool.end();
    };
    return buildHelpers({ get, all, run, txn, close, kind: 'postgres', db: pool });
  }

  if (target !== ':memory:') mkdirSync(dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  db.exec(SQLITE_SCHEMA);
  try { db.exec('ALTER TABLE products ADD COLUMN meta TEXT'); } catch {}
  const orderColumns = new Set(db.prepare('PRAGMA table_info(orders)').all().map(column => column.name));
  if (!orderColumns.has('payment_status')) db.exec("ALTER TABLE orders ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid'");
  if (!orderColumns.has('estimated_delivery')) db.exec('ALTER TABLE orders ADD COLUMN estimated_delivery TEXT');
  if (!orderColumns.has('cancelled_at')) db.exec('ALTER TABLE orders ADD COLUMN cancelled_at INTEGER');

  const sqliteTxStorage = new AsyncLocalStorage();
  let sqliteTxQueue = Promise.resolve();
  const get = async (sql, ...params) => db.prepare(sql).get(...params);
  const all = async (sql, ...params) => db.prepare(sql).all(...params);
  const run = async (sql, ...params) => {
    const res = db.prepare(sql).run(...params);
    return { changes: Number(res?.changes || 0) };
  };
  const txn = async fn => {
    if (sqliteTxStorage.getStore()) return fn();
    const runTx = async () => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = await sqliteTxStorage.run(true, fn);
        db.exec('COMMIT');
        return result;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    };
    const next = sqliteTxQueue.then(runTx, runTx);
    sqliteTxQueue = next.catch(() => {});
    return next;
  };
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    db.close();
  };
  return buildHelpers({ get, all, run, txn, close, kind: 'sqlite', db });
}

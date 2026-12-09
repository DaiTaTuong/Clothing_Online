import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { byId } from '../../../data/catalog.mjs';
import { measurements, styles, faceShapes } from '../../../shared/contracts/index.mjs';
import { hashPassword, checkPassword, digest, fail, now, uuid } from '../platform/store.mjs';
import { providerSettings } from '../modules/tryon/providers.mjs';

const SPEC_FILES = [
  '01-identity-profile.json',
  '02-catalog-cart.json',
  '03-stylist-chat.json',
  '04-media-tryon-jobs.json',
  '05-ai-vision.json',
];

function rewriteRefs(node) {
  if (Array.isArray(node)) return node.map(rewriteRefs);
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = k === '$ref' && typeof v === 'string' && v.startsWith('./common-schemas.json#/')
        ? '#/' + v.slice('./common-schemas.json#/'.length)
        : rewriteRefs(v);
    }
    return out;
  }
  return node;
}

export async function buildMergedOpenApi(root) {
  const apiDir = resolve(root, 'docs', 'api');
  const common = JSON.parse(await readFile(resolve(apiDir, 'common-schemas.json'), 'utf8'));
  const merged = {
    openapi: '3.0.3',
    info: {
      title: 'FORME Studio SOA API (Merged Specification)',
      version: '3.0.0',
      description: 'Hợp đồng SOA hợp nhất. Phiên bản 3 bổ sung VITON-HD với job bất đồng bộ cho ảnh người thật và loại bỏ fallback trong luồng AI.',
    },
    servers: [
      { url: 'http://127.0.0.1:5173', description: 'Local Development Gateway' },
    ],
    tags: [],
    paths: {},
    components: {
      securitySchemes: common.components?.securitySchemes || {},
      schemas: { ...(common.components?.schemas || {}) },
    },
  };
  for (const name of SPEC_FILES) {
    const spec = rewriteRefs(JSON.parse(await readFile(resolve(apiDir, name), 'utf8')));
    if (Array.isArray(spec.tags)) merged.tags.push(...spec.tags);
    Object.assign(merged.paths, spec.paths || {});
    Object.assign(merged.components.schemas, spec.components?.schemas || {});
  }
  return merged;
}

const SWAGGER_HTML = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>FORME Studio API — Swagger UI</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  <style>body{margin:0;background:#fafafa}</style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({
      url: '/api/openapi.json',
      dom_id: '#swagger-ui',
      presets: [SwaggerUIBundle.presets.apis],
      layout: 'BaseLayout',
      withCredentials: true
    });
  </script>
</body>
</html>`;

/**
 * Service 01: Identity, Session, Profile & Admin (Doãn Duy Lợi)
 */
export async function handleIdentityRoutes(ctx) {
  const { req, res, m, p, s, root, demo, store, state, body, json, rate, startSession, mergeSession, payload } = ctx;
  const { get, run } = store;

  if (p === '/api/docs' && m === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(SWAGGER_HTML);
    return true;
  }

  if (p === '/api/openapi.json' && m === 'GET') {
    json(res, await buildMergedOpenApi(root));
    return true;
  }

  if (p === '/api/session' && m === 'GET') {
    json(res, await payload(s));
    return true;
  }

  if (p.startsWith('/api/auth/') && m === 'POST') {
    if (p === '/api/auth/logout') {
      await run('DELETE FROM sessions WHERE token=?', digest(s.token));
      json(res, await payload(await startSession(res)));
      return true;
    }
    if (p !== '/api/auth/register' && p !== '/api/auth/login') {
      throw fail(404, 'NOT_FOUND', 'Không tìm thấy chức năng.');
    }
    rate('auth:' + req.socket.remoteAddress, 30, 15 * 60000);
    const data = await body(req);
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const password = typeof data.password === 'string' ? data.password : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200 || password.length < 8 || password.length > 128) {
      throw fail(422, 'INVALID_LOGIN', 'Nhập email hợp lệ và mật khẩu từ 8 đến 128 ký tự.');
    }
    let user = await get('SELECT * FROM accounts WHERE email=?', email);
    if (p.endsWith('/register')) {
      const name = typeof data.name === 'string' ? data.name.trim() : '';
      if (name.length < 2 || name.length > 60) throw fail(422, 'INVALID_NAME', 'Tên cần từ 2 đến 60 ký tự.');
      if (user) throw fail(409, 'EMAIL_EXISTS', 'Email này đã được sử dụng.');
      user = { id: uuid(), email, name, role: 'member', password: await hashPassword(password) };
      if (await get('SELECT id FROM accounts WHERE email=?', email)) throw fail(409, 'EMAIL_EXISTS', 'Email này đã được sử dụng.');
      await run('INSERT INTO accounts VALUES (?,?,?,?,?)', user.id, email, name, user.password, user.role);
    } else if (!(await checkPassword(password, user?.password)) || (!demo && user?.role === 'admin')) {
      throw fail(401, 'INVALID_LOGIN', 'Email hoặc mật khẩu chưa đúng.');
    }
    const next = await startSession(res, user);
    await mergeSession(s, next);
    await run('DELETE FROM sessions WHERE token=?', digest(s.token));
    json(res, await payload(next), p.endsWith('/register') ? 201 : 200);
    return true;
  }

  if (p === '/api/profile' && m === 'GET') {
    const current = await state();
    json(res, { profile: current.profile, profileVersion: current.profileVersion });
    return true;
  }

  if (p === '/api/profile' && m === 'PUT') {
    const d = await body(req), old = await state(), profile = {};
    for (const [k, [label, min, max]] of Object.entries(measurements)) {
      if (!Number.isInteger(d[k]) || d[k] < min || d[k] > max) {
        throw fail(422, 'INVALID_PROFILE', `${label} phải nằm trong khoảng ${min}–${max}.`);
      }
      profile[k] = d[k];
    }
    if (!Number.isInteger(d.tone) || d.tone < 0 || d.tone > 5) {
      throw fail(422, 'INVALID_PROFILE', 'Tông da không hợp lệ.');
    }
    Object.assign(profile, {
      tone: d.tone,
      style: Object.hasOwn(styles, d.style) ? d.style : '',
      faceShape: Object.hasOwn(faceShapes, d.faceShape) ? d.faceShape : '',
    });
    const changed = [...Object.keys(measurements), 'tone'].some(k => profile[k] !== old.profile?.[k]);
    await store.put(s.owner, { ...old, profile, profileVersion: old.profileVersion + Number(changed) });
    json(res, await payload(s));
    return true;
  }

  if (p === '/api/admin/overview' && m === 'GET') {
    if (s.user?.role !== 'admin' || !demo) throw fail(403, 'FORBIDDEN', 'Trang này dành cho quản trị demo.');
    json(res, {
      products: byId.size,
      accounts: Number((await get('SELECT count(*) AS n FROM accounts')).n),
      jobs: Number((await get('SELECT count(*) AS n FROM jobs WHERE expires>?', now())).n),
      orders: Number((await get('SELECT count(*) AS n FROM orders')).n),
      inventoryUnits: Number((await get('SELECT COALESCE(SUM(quantity), 0) AS n FROM inventory')).n),
      settings: providerSettings(),
    });
    return true;
  }

  if (p === '/api/admin/inventory' && m === 'PATCH') {
    if (s.user?.role !== 'admin' || !demo) throw fail(403, 'FORBIDDEN', 'Trang này dành cho quản trị demo.');
    const d = await body(req);
    const product = typeof d.productId === 'string' ? byId.get(d.productId.trim()) : null;
    const size = typeof d.size === 'string' ? d.size.trim() : '';
    if (!product || !Object.hasOwn(product.stock, size)) {
      throw fail(404, 'NOT_FOUND', 'Sản phẩm hoặc size không tồn tại.');
    }
    const hasQuantity = d.quantity !== undefined;
    const hasDelta = d.delta !== undefined;
    if (hasQuantity === hasDelta) {
      throw fail(422, 'INVALID_INVENTORY', 'Truyền đúng một trong hai trường: quantity (đặt số cố định) hoặc delta (tăng/giảm).');
    }
    let result;
    if (hasQuantity) {
      if (!Number.isInteger(d.quantity) || d.quantity < 0 || d.quantity > 10000) {
        throw fail(422, 'INVALID_INVENTORY', 'quantity phải là số nguyên từ 0 đến 10000.');
      }
      const previous = (await store.getAvailableStock(product.id, size)) ?? product.stock[size];
      await store.setStock(product.id, size, d.quantity);
      result = { productId: product.id, size, previous, quantity: d.quantity };
    } else {
      if (!Number.isInteger(d.delta) || d.delta === 0 || Math.abs(d.delta) > 10000) {
        throw fail(422, 'INVALID_INVENTORY', 'delta phải là số nguyên khác 0 (trong khoảng -10000 đến 10000).');
      }
      result = await store.adjustStock(product.id, size, d.delta);
    }
    json(res, { ...result, stock: await store.getProductStock(product.id) });
    return true;
  }

  return false;
}

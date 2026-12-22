import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { byId, registerProduct, unregisterProduct } from '../../../data/catalog.mjs';
import {
  measurements,
  styles,
  faceShapes,
  genders,
  sizeGuide,
  INTERNAL_ROLES,
  normalizeRole,
  isTechAdmin,
  isAnyAdmin,
  canManageStore,
  canManageAccounts,
} from '../../../shared/contracts/index.mjs';
import { hashPassword, checkPassword, cleanState, digest, fail, now, uuid } from '../platform/store.mjs';
import {
  isCognitoEnabled,
  cognitoSignUp,
  cognitoConfirmSignUp,
  cognitoResendCode,
  cognitoSignIn,
  cognitoForgotPassword,
  cognitoConfirmForgotPassword,
  cognitoChangePassword,
  cognitoGlobalSignOut,
  cognitoAdminCreateUser,
} from '../platform/cognito.mjs';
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
      await cognitoGlobalSignOut({ accessToken: s.cognitoAccessToken });
      const oldHash = digest(s.token);
      await run('DELETE FROM cognito_sessions WHERE token=?', oldHash);
      await run('DELETE FROM sessions WHERE token=?', oldHash);
      json(res, await payload(await startSession(res)));
      return true;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const normalizeEmail = v => (typeof v === 'string' ? v.trim().toLowerCase() : '');
    const cognitoOn = isCognitoEnabled();

    if (p === '/api/auth/confirm-email') {
      if (!cognitoOn) throw fail(503, 'COGNITO_NOT_CONFIGURED', 'Chức năng xác thực email cần cấu hình Cognito.');
      rate('auth:' + req.socket.remoteAddress, 30, 15 * 60000);
      const data = await body(req);
      const email = normalizeEmail(data.email);
      const code = typeof data.code === 'string' ? data.code.trim() : '';
      if (!emailRegex.test(email) || !/^\d{6}$/.test(code)) {
        throw fail(422, 'INVALID_CODE', 'Nhập email hợp lệ và mã xác thực gồm 6 chữ số.');
      }
      await cognitoConfirmSignUp({ email, code });
      json(res, { confirmed: true, email, message: 'Xác thực email thành công. Bạn có thể đăng nhập ngay.' });
      return true;
    }

    if (p === '/api/auth/resend-code') {
      if (!cognitoOn) throw fail(503, 'COGNITO_NOT_CONFIGURED', 'Chức năng gửi lại mã cần cấu hình Cognito.');
      rate('auth-mail:' + req.socket.remoteAddress, 15, 15 * 60000);
      const data = await body(req);
      const email = normalizeEmail(data.email);
      if (!emailRegex.test(email)) throw fail(422, 'INVALID_EMAIL', 'Nhập email hợp lệ.');
      const result = await cognitoResendCode({ email });
      json(res, { sent: true, destination: result.destination, message: 'Đã gửi lại mã xác thực tới email của bạn.' });
      return true;
    }

    if (p === '/api/auth/forgot-password') {
      if (!cognitoOn) throw fail(503, 'COGNITO_NOT_CONFIGURED', 'Chức năng quên mật khẩu cần cấu hình Cognito.');
      rate('auth-mail:' + req.socket.remoteAddress, 15, 15 * 60000);
      const data = await body(req);
      const email = normalizeEmail(data.email);
      if (!emailRegex.test(email)) throw fail(422, 'INVALID_EMAIL', 'Nhập email hợp lệ.');
      const result = await cognitoForgotPassword({ email });
      json(res, {
        sent: true,
        email,
        destination: result.destination,
        message: 'Đã gửi mã đặt lại mật khẩu tới email của bạn.',
      });
      return true;
    }

    if (p === '/api/auth/reset-password') {
      if (!cognitoOn) throw fail(503, 'COGNITO_NOT_CONFIGURED', 'Chức năng đặt lại mật khẩu cần cấu hình Cognito.');
      rate('auth:' + req.socket.remoteAddress, 30, 15 * 60000);
      const data = await body(req);
      const email = normalizeEmail(data.email);
      const code = typeof data.code === 'string' ? data.code.trim() : '';
      const newPassword = typeof data.newPassword === 'string' ? data.newPassword : '';
      if (!emailRegex.test(email) || !/^\d{6}$/.test(code) || newPassword.length < 8 || newPassword.length > 128) {
        throw fail(422, 'INVALID_RESET', 'Nhập email hợp lệ, mã OTP 6 số và mật khẩu mới từ 8 đến 128 ký tự.');
      }
      await cognitoConfirmForgotPassword({ email, code, newPassword });
      json(res, { reset: true, message: 'Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới.' });
      return true;
    }

    if (p === '/api/auth/change-password') {
      if (!s.user) throw fail(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để đổi mật khẩu.');
      rate('auth:' + req.socket.remoteAddress, 30, 15 * 60000);
      const data = await body(req);
      const currentPassword = typeof data.currentPassword === 'string' ? data.currentPassword : '';
      const newPassword = typeof data.newPassword === 'string' ? data.newPassword : '';
      if (currentPassword.length < 8 || currentPassword.length > 128 || newPassword.length < 8 || newPassword.length > 128) {
        throw fail(422, 'INVALID_PASSWORD', 'Mật khẩu hiện tại và mật khẩu mới cần từ 8 đến 128 ký tự.');
      }
      if (currentPassword === newPassword) {
        throw fail(422, 'SAME_PASSWORD', 'Mật khẩu mới phải khác mật khẩu hiện tại.');
      }
      if (s.cognitoAccessToken) {
        await cognitoChangePassword({
          accessToken: s.cognitoAccessToken,
          previousPassword: currentPassword,
          proposedPassword: newPassword,
        });
      } else {
        const account = await get('SELECT * FROM accounts WHERE id=?', s.user.id);
        if (!(await checkPassword(currentPassword, account?.password))) {
          throw fail(401, 'INVALID_LOGIN', 'Mật khẩu hiện tại chưa đúng.');
        }
        await run('UPDATE accounts SET password=? WHERE id=?', await hashPassword(newPassword), s.user.id);
      }
      json(res, { changed: true, message: 'Đổi mật khẩu thành công.' });
      return true;
    }

    if (p !== '/api/auth/register' && p !== '/api/auth/login') {
      throw fail(404, 'NOT_FOUND', 'Không tìm thấy chức năng.');
    }
    rate('auth:' + req.socket.remoteAddress, 30, 15 * 60000);
    const data = await body(req);
    const email = normalizeEmail(data.email);
    const password = typeof data.password === 'string' ? data.password : '';
    if (!emailRegex.test(email) || email.length > 200 || password.length < 8 || password.length > 128) {
      throw fail(422, 'INVALID_LOGIN', 'Nhập email hợp lệ và mật khẩu từ 8 đến 128 ký tự.');
    }

    let user = await get('SELECT * FROM accounts WHERE email=?', email);
    const isNewAccount = !user;
    let cognitoAccessToken = null;

    if (p.endsWith('/register')) {
      const name = typeof data.name === 'string' ? data.name.trim() : '';
      if (name.length < 2 || name.length > 60) throw fail(422, 'INVALID_NAME', 'Tên cần từ 2 đến 60 ký tự.');
      if (cognitoOn) {
        const signup = await cognitoSignUp({ email, password, name });
        if (!signup.confirmed) {
          json(
            res,
            {
              verificationRequired: true,
              email,
              name,
              destination: signup.destination,
              message: `Đã gửi mã xác thực 6 chữ số tới ${signup.destination}.`,
            },
            201
          );
          return true;
        }
        const signedIn = await cognitoSignIn({ email, password });
        cognitoAccessToken = signedIn.accessToken;
        if (!user) {
          user = { id: signedIn.sub, email: signedIn.email, name: signedIn.name, role: signedIn.role };
          await run('INSERT INTO accounts VALUES (?,?,?,?,?)', user.id, user.email, user.name, 'cognito:' + signedIn.sub, user.role);
        }
      } else {
        if (user) throw fail(409, 'EMAIL_EXISTS', 'Email này đã được sử dụng.');
        user = { id: uuid(), email, name, role: 'member', password: await hashPassword(password) };
        if (await get('SELECT id FROM accounts WHERE email=?', email)) throw fail(409, 'EMAIL_EXISTS', 'Email này đã được sử dụng.');
        await run('INSERT INTO accounts VALUES (?,?,?,?,?)', user.id, email, name, user.password, user.role);
      }
    } else if (cognitoOn && !(demo && email === 'studio@forme.demo' && isTechAdmin(user?.role))) {
      const signedIn = await cognitoSignIn({ email, password });
      cognitoAccessToken = signedIn.accessToken;
      if (!user) {
        user = { id: signedIn.sub, email: signedIn.email, name: signedIn.name, role: signedIn.role };
        await run('INSERT INTO accounts VALUES (?,?,?,?,?)', user.id, user.email, user.name, 'cognito:' + signedIn.sub, user.role);
      } else {
        await run('UPDATE accounts SET name=?, role=? WHERE id=?', signedIn.name, signedIn.role, user.id);
        user = { ...user, name: signedIn.name, role: signedIn.role };
      }
    } else if (!(await checkPassword(password, user?.password)) || (!demo && email === 'studio@forme.demo' && isTechAdmin(user?.role))) {
      throw fail(401, 'INVALID_LOGIN', 'Email hoặc mật khẩu chưa đúng.');
    }

    const next = await startSession(res, user, cognitoAccessToken);
    if (isNewAccount) await store.put(next.owner, { ...cleanState(), profileSetupPending: true });
    await mergeSession(s, next);
    const oldHash = digest(s.token);
    await run('DELETE FROM cognito_sessions WHERE token=?', oldHash);
    await run('DELETE FROM sessions WHERE token=?', oldHash);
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
      gender: Object.hasOwn(genders, d.gender) ? d.gender : '',
      style: Object.hasOwn(styles, d.style) ? d.style : '',
      faceShape: Object.hasOwn(faceShapes, d.faceShape) ? d.faceShape : '',
    });
    const changed = [...Object.keys(measurements), 'tone', 'gender', 'style', 'faceShape'].some(k => profile[k] !== old.profile?.[k]);
    await store.put(s.owner, { ...old, profile, profileSetupPending: false, profileVersion: old.profileVersion + Number(changed) });
    json(res, await payload(s));
    return true;
  }

  if (p === '/api/profile/skip' && m === 'POST') {
    if (!s.user) throw fail(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục.');
    const current = await state();
    if (current.profileSetupPending) await store.put(s.owner, { ...current, profileSetupPending: false });
    json(res, await payload(s));
    return true;
  }

  if (p === '/api/addresses' && m === 'GET') {
    const current = await state();
    json(res, { addresses: Array.isArray(current.addresses) ? current.addresses : [] });
    return true;
  }

  if (p === '/api/addresses' && m === 'PUT') {
    const d = await body(req);
    if (!Array.isArray(d.addresses) || d.addresses.length > 10) {
      throw fail(422, 'INVALID_ADDRESS', 'Danh sách địa chỉ tối đa 10 mục.');
    }
    const cleaned = d.addresses.map((item, idx) => {
      const fullName = String(item?.fullName || '').trim();
      const phone = String(item?.phone || '').trim();
      const address = String(item?.address || '').trim();
      if (
        fullName.length < 2 || fullName.length > 80 ||
        phone.length < 8 || phone.length > 20 ||
        address.length < 5 || address.length > 240
      ) {
        throw fail(422, 'INVALID_ADDRESS', 'Vui lòng nhập họ tên (2–80 ký tự), số điện thoại (8–20 ký tự) và địa chỉ (5–240 ký tự).');
      }
      return {
        id: String(item?.id || `addr_${Date.now()}_${idx}`).slice(0, 48),
        fullName,
        phone,
        address,
        label: item?.label === 'Văn phòng' ? 'Văn phòng' : 'Nhà riêng',
        isDefault: Boolean(item?.isDefault),
      };
    });
    if (cleaned.length && !cleaned.some(a => a.isDefault)) cleaned[0].isDefault = true;
    let seenDefault = false;
    for (const a of cleaned) {
      if (a.isDefault) {
        if (seenDefault) a.isDefault = false;
        seenDefault = true;
      }
    }
    const old = await state();
    await store.put(s.owner, { ...old, addresses: cleaned });
    json(res, await payload(s));
    return true;
  }

  if (p === '/api/admin/overview' && m === 'GET') {
    if (!isAnyAdmin(s.user?.role)) throw fail(403, 'FORBIDDEN', 'Trang này chỉ dành cho quản trị viên.');
    const role = normalizeRole(s.user.role);
    const [accountsRow, jobsRow, ordersRow, invRow, revRow, paidRevRow, cancelledRow, deliveredRow, pendingRow] = await Promise.all([
      get('SELECT count(*) AS n FROM accounts'),
      get('SELECT count(*) AS n FROM jobs WHERE expires>?', now()),
      get('SELECT count(*) AS n FROM orders'),
      get('SELECT COALESCE(SUM(quantity), 0) AS n FROM inventory'),
      get("SELECT COALESCE(SUM(total), 0) AS n FROM orders WHERE status != 'cancelled'"),
      get("SELECT COALESCE(SUM(total), 0) AS n FROM orders WHERE status != 'cancelled' AND payment_status = 'paid'"),
      get("SELECT count(*) AS n FROM orders WHERE status = 'cancelled'"),
      get("SELECT count(*) AS n FROM orders WHERE status = 'delivered'"),
      get("SELECT count(*) AS n FROM orders WHERE status IN ('pending_payment', 'confirmed', 'shipped')"),
    ]);
    const revenue = Number(revRow?.n || 0);
    const paidRevenue = Number(paidRevRow?.n || 0);
    json(res, {
      role,
      products: byId.size,
      accounts: Number(accountsRow?.n || 0),
      jobs: Number(jobsRow?.n || 0),
      orders: Number(ordersRow?.n || 0),
      inventoryUnits: Number(invRow?.n || 0),
      revenue,
      paidRevenue,
      unpaidRevenue: Math.max(0, revenue - paidRevenue),
      deliveredOrders: Number(deliveredRow?.n || 0),
      pendingOrders: Number(pendingRow?.n || 0),
      cancelledOrders: Number(cancelledRow?.n || 0),
      ...(isTechAdmin(role) ? { settings: providerSettings() } : {}),
    });
    return true;
  }

  if (p === '/api/admin/accounts' && m === 'GET') {
    if (!canManageAccounts(s.user?.role)) {
      throw fail(403, 'FORBIDDEN', 'Chức năng này chỉ dành cho Admin Kỹ thuật.');
    }
    const rows = await store.all('SELECT id, email, name, role FROM accounts ORDER BY email ASC');
    const accounts = rows.map(r => ({
      id: r.id,
      email: r.email,
      name: r.name,
      role: normalizeRole(r.role),
    }));
    json(res, { accounts, total: accounts.length });
    return true;
  }

  if (p === '/api/admin/accounts' && m === 'POST') {
    if (!canManageAccounts(s.user?.role)) {
      throw fail(403, 'FORBIDDEN', 'Chức năng này chỉ dành cho Admin Kỹ thuật.');
    }
    const d = await body(req);
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const name = typeof d.name === 'string' ? d.name.trim() : '';
    const email = typeof d.email === 'string' ? d.email.trim().toLowerCase() : '';
    const password = typeof d.password === 'string' ? d.password : '';
    const role = typeof d.role === 'string' ? d.role.trim() : '';

    if (!INTERNAL_ROLES.includes(role)) {
      throw fail(422, 'INVALID_ROLE', 'Vai trò phải thuộc: tech_admin, store_owner hoặc store_staff.');
    }
    if (!emailRegex.test(email) || email.length > 200 || name.length < 2 || name.length > 60 || password.length < 8 || password.length > 128) {
      throw fail(422, 'INVALID_ACCOUNT', 'Nhập tên (2–60 ký tự), email hợp lệ (≤ 200 ký tự) và mật khẩu (8–128 ký tự).');
    }
    if (await get('SELECT id FROM accounts WHERE email=?', email)) {
      throw fail(409, 'EMAIL_EXISTS', 'Email này đã tồn tại trong hệ thống.');
    }

    let created;
    if (isCognitoEnabled()) {
      const cognitoUser = await cognitoAdminCreateUser({ email, password, name, role });
      created = { id: cognitoUser.sub, email: cognitoUser.email, name: cognitoUser.name, role: cognitoUser.role };
      await run('INSERT INTO accounts VALUES (?,?,?,?,?)', created.id, created.email, created.name, 'cognito:' + cognitoUser.sub, created.role);
    } else {
      const id = uuid();
      const hashed = await hashPassword(password);
      await run('INSERT INTO accounts VALUES (?,?,?,?,?)', id, email, name, hashed, role);
      created = { id, email, name, role };
    }

    json(res, { account: created }, 201);
    return true;
  }

  if (p === '/api/admin/inventory' && m === 'PATCH') {
    if (!canManageStore(s.user?.role)) {
      throw fail(403, 'FORBIDDEN', 'Chức năng này chỉ dành cho Admin Kỹ thuật hoặc Nhân viên cửa hàng.');
    }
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

  if (p === '/api/admin/products' && m === 'POST') {
    if (!canManageStore(s.user?.role)) {
      throw fail(403, 'FORBIDDEN', 'Chức năng này chỉ dành cho Admin Kỹ thuật hoặc Nhân viên cửa hàng.');
    }
    const d = await body(req, 12 * 1024 * 1024);
    const name = typeof d.name === 'string' ? d.name.trim() : '';
    const category = typeof d.category === 'string' ? d.category.trim() : '';
    const color = typeof d.color === 'string' ? d.color.trim() : '';
    const price = Math.round(Number(d.price));
    if (name.length < 2 || name.length > 80) throw fail(422, 'INVALID_PRODUCT', 'Tên sản phẩm phải từ 2 đến 80 ký tự.');
    if (!['tops', 'bottoms', 'dresses'].includes(category)) throw fail(422, 'INVALID_PRODUCT', 'Danh mục phải là tops, bottoms hoặc dresses.');
    if (color.length < 1 || color.length > 40) throw fail(422, 'INVALID_PRODUCT', 'Vui lòng nhập màu sắc sản phẩm.');
    if (!Number.isFinite(price) || price < 10000 || price > 50000000) throw fail(422, 'INVALID_PRODUCT', 'Giá sản phẩm phải từ 10.000 đến 50.000.000 ₫.');

    const defaultCut = { tops: 'shirt', bottoms: 'pants', dresses: 'dress' }[category];
    const allowedCuts = new Set(['shirt', 'tee', 'tank', 'wrap', 'blazer', 'pants', 'skirt', 'dress']);
    const cut = typeof d.cut === 'string' && allowedCuts.has(d.cut.trim()) ? d.cut.trim() : defaultCut;
    const gender = ['female', 'male', 'unisex'].includes(d.gender) ? d.gender : (category === 'dresses' ? 'female' : 'unisex');
    const allowedOccasions = new Set(['office', 'casual', 'formal']);
    const occasions = Array.isArray(d.occasions)
      ? [...new Set(d.occasions.filter(o => allowedOccasions.has(o)))]
      : [];
    const form = ['minimal', 'classic', 'relaxed'].includes(d.form) ? d.form : 'classic';
    const badge = typeof d.badge === 'string' ? d.badge.trim().slice(0, 24) : 'Mới';
    const description = typeof d.description === 'string' ? d.description.trim().slice(0, 300) : '';

    const slugBase = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'item';
    const rawId = typeof d.id === 'string' && /^[a-z0-9-]{2,48}$/.test(d.id.trim()) ? d.id.trim() : '';
    let id = rawId || `${slugBase}-${uuid().slice(0, 6)}`;
    if (byId.has(id)) {
      if (rawId) throw fail(409, 'PRODUCT_EXISTS', 'Mã sản phẩm đã tồn tại.');
      id = `${slugBase}-${uuid().slice(0, 8)}`;
    }

    const decodeDataImage = value => {
      if (typeof value !== 'string') return null;
      const match = value.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!match) return null;
      return Buffer.from(match[2], 'base64');
    };

    const imageInput = typeof d.image === 'string' ? d.image.trim() : '';
    const garmentInput = typeof d.garmentImage === 'string' ? d.garmentImage.trim() : '';
    if (!imageInput) throw fail(422, 'INVALID_PRODUCT', 'Vui lòng tải lên ảnh sản phẩm.');

    let imageUrl = imageInput;
    let garmentImageUrl = garmentInput || imageInput;

    const fetchRemoteImage = async url => {
      if (!/^https?:\/\//.test(url)) return null;
      let res;
      try {
        res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      } catch {
        throw fail(422, 'INVALID_IMAGE', 'Không tải được ảnh từ đường dẫn URL đã cung cấp.');
      }
      if (!res.ok) {
        throw fail(422, 'INVALID_IMAGE', `Không tải được ảnh từ URL (HTTP ${res.status}).`);
      }
      const maxBytes = 10 * 1024 * 1024;
      const contentLength = Number(res.headers.get('content-length') || 0);
      if (contentLength > maxBytes) {
        throw fail(413, 'BODY_LIMIT', 'Ảnh từ URL quá lớn (tối đa 10 MB).');
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > maxBytes) {
        throw fail(413, 'BODY_LIMIT', 'Ảnh từ URL quá lớn (tối đa 10 MB).');
      }
      return buf;
    };

    const mainBuf = decodeDataImage(imageInput) || (await fetchRemoteImage(imageInput));
    const garmentBuf = decodeDataImage(garmentInput) || (garmentInput && /^https?:\/\//.test(garmentInput) ? await fetchRemoteImage(garmentInput) : null);
    const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '');
    const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim().replace(/^["'<]+|["'>]+$/g, '');
    const supabaseBucket = (process.env.SUPABASE_STORAGE_BUCKET || 'product-images').trim();

    const uploadToSupabase = async (storagePath, buffer, contentType) => {
      if (!supabaseUrl || !supabaseKey) return null;
      const authHeaders = supabaseKey.startsWith('sb_secret_')
        ? { apikey: supabaseKey }
        : { Authorization: `Bearer ${supabaseKey}`, apikey: supabaseKey };
      const res = await fetch(`${supabaseUrl}/storage/v1/object/${supabaseBucket}/${storagePath}`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': contentType, 'x-upsert': 'true' },
        signal: AbortSignal.timeout(15000),
        body: buffer,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        console.warn(`[admin/products] Supabase upload ${storagePath} failed (${res.status}): ${text.slice(0, 160)}`);
        return null;
      }
      return `${supabaseUrl}/storage/v1/object/public/${supabaseBucket}/${storagePath}`;
    };

    const saveAsset = async (subDir, filename, buffer, contentType) => {
      const storagePath = `${subDir}/${filename}`;
      const remoteUrl = await uploadToSupabase(storagePath, buffer, contentType);
      if (remoteUrl) return remoteUrl;
      const pubDir = resolve(root, 'frontend', 'public', 'images', subDir);
      await mkdir(pubDir, { recursive: true });
      await writeFile(resolve(pubDir, filename), buffer);
      const distDir = resolve(root, 'dist', 'images', subDir);
      if (existsSync(resolve(root, 'dist'))) {
        await mkdir(distDir, { recursive: true });
        await writeFile(resolve(distDir, filename), buffer);
      }
      return `/images/${subDir}/${filename}`;
    };

    if (mainBuf) {
      let webpBuf;
      let pngBuf;
      try {
        webpBuf = await sharp(mainBuf).rotate().resize(840, 1120, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 }).toBuffer();
        pngBuf = garmentBuf
          ? await sharp(garmentBuf).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).png().toBuffer()
          : await sharp(mainBuf).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
      } catch {
        throw fail(422, 'INVALID_IMAGE', 'Ảnh tải lên không hợp lệ (hỗ trợ JPG, PNG, WebP).');
      }
      imageUrl = await saveAsset('products', `${id}.webp`, webpBuf, 'image/webp');
      garmentImageUrl = await saveAsset('garments', `${id}.png`, pngBuf, 'image/png');
    } else if (!imageInput.startsWith('/images/')) {
      throw fail(422, 'INVALID_IMAGE', 'Ảnh sản phẩm phải là tệp ảnh tải lên hoặc đường dẫn ảnh hợp lệ.');
    }

    const rawDefaultStock = d.defaultStock !== undefined ? Number(d.defaultStock) : 5;
    if (!Number.isInteger(rawDefaultStock) || rawDefaultStock < 0 || rawDefaultStock > 10000) {
      throw fail(422, 'INVALID_PRODUCT', 'Tồn kho khởi tạo phải là số nguyên từ 0 đến 10.000.');
    }
    const stock = {};
    for (const sz of Object.keys(sizeGuide)) {
      if (d.stock && d.stock[sz] !== undefined) {
        const v = Number(d.stock[sz]);
        if (!Number.isInteger(v) || v < 0 || v > 10000) {
          throw fail(422, 'INVALID_PRODUCT', `Tồn kho size ${sz} phải là số nguyên từ 0 đến 10.000.`);
        }
        stock[sz] = v;
      } else {
        stock[sz] = rawDefaultStock;
      }
    }

    const product = registerProduct({
      id,
      name,
      category,
      cut,
      color,
      price,
      gender,
      occasions: occasions.length ? occasions : ['casual'],
      form,
      badge: badge || 'Mới',
      description: description || `${name} màu ${color.toLowerCase()}, thiết kế hiện đại dễ phối đồ.`,
      image: imageUrl,
      garmentImage: garmentImageUrl,
      stock,
    });
    await store.createProduct(product);
    json(res, { product }, 201);
    return true;
  }

  const updateProdMatch = p.match(/^\/api\/admin\/products\/([^/]+)$/);
  if (updateProdMatch && ['PATCH', 'PUT'].includes(m)) {
    if (!canManageStore(s.user?.role)) {
      throw fail(403, 'FORBIDDEN', 'Chức năng này chỉ dành cho Admin Kỹ thuật hoặc Nhân viên cửa hàng.');
    }
    const id = decodeURIComponent(updateProdMatch[1]).trim();
    const existing = byId.get(id);
    if (!existing) throw fail(404, 'NOT_FOUND', 'Sản phẩm không tồn tại.');

    const d = await body(req, 12 * 1024 * 1024);
    const rawNewId = d.newId !== undefined ? String(d.newId).trim().toLowerCase() : '';
    const nextId = rawNewId || id;
    if (nextId !== id) {
      if (!/^[a-z0-9-]{2,48}$/.test(nextId)) {
        throw fail(422, 'INVALID_PRODUCT', 'Mã sản phẩm (ID) chỉ gồm chữ thường không dấu, số và dấu gạch ngang (2–48 ký tự).');
      }
      if (byId.has(nextId)) {
        throw fail(409, 'PRODUCT_EXISTS', 'Mã sản phẩm (ID) này đã tồn tại.');
      }
    }
    const name = d.name !== undefined ? String(d.name).trim() : existing.name;
    const category = d.category !== undefined ? String(d.category).trim() : existing.category;
    const color = d.color !== undefined ? String(d.color).trim() : existing.color;
    const price = d.price !== undefined ? Math.round(Number(d.price)) : existing.price;

    if (name.length < 2 || name.length > 80) throw fail(422, 'INVALID_PRODUCT', 'Tên sản phẩm phải từ 2 đến 80 ký tự.');
    if (!['tops', 'bottoms', 'dresses'].includes(category)) throw fail(422, 'INVALID_PRODUCT', 'Danh mục phải là tops, bottoms hoặc dresses.');
    if (color.length < 1 || color.length > 40) throw fail(422, 'INVALID_PRODUCT', 'Vui lòng nhập màu sắc sản phẩm.');
    if (!Number.isFinite(price) || price < 10000 || price > 50000000) throw fail(422, 'INVALID_PRODUCT', 'Giá sản phẩm phải từ 10.000 đến 50.000.000 ₫.');

    const allowedCuts = new Set(['shirt', 'tee', 'tank', 'wrap', 'blazer', 'pants', 'skirt', 'dress']);
    const cut = d.cut !== undefined && allowedCuts.has(String(d.cut).trim()) ? String(d.cut).trim() : existing.cut;
    const gender = d.gender !== undefined && ['female', 'male', 'unisex'].includes(d.gender) ? d.gender : existing.gender;
    const allowedOccasions = new Set(['office', 'casual', 'formal']);
    const occasions = Array.isArray(d.occasions)
      ? [...new Set(d.occasions.filter(o => allowedOccasions.has(o)))]
      : existing.occasions;
    const form = d.form !== undefined && ['minimal', 'classic', 'relaxed'].includes(d.form) ? d.form : existing.form;
    const badge = d.badge !== undefined ? String(d.badge).trim().slice(0, 24) : existing.badge;
    const description = d.description !== undefined ? String(d.description).trim().slice(0, 300) : existing.description;

    const decodeDataImage = value => {
      if (typeof value !== 'string') return null;
      const match = value.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
      if (!match) return null;
      return Buffer.from(match[2], 'base64');
    };
    const fetchRemoteImage = async url => {
      if (!/^https?:\/\//.test(url)) return null;
      let res;
      try {
        res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      } catch {
        throw fail(422, 'INVALID_IMAGE', 'Không tải được ảnh từ đường dẫn URL đã cung cấp.');
      }
      if (!res.ok) throw fail(422, 'INVALID_IMAGE', `Không tải được ảnh từ URL (HTTP ${res.status}).`);
      const maxBytes = 10 * 1024 * 1024;
      if (Number(res.headers.get('content-length') || 0) > maxBytes) {
        throw fail(413, 'BODY_LIMIT', 'Ảnh từ URL quá lớn (tối đa 10 MB).');
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > maxBytes) throw fail(413, 'BODY_LIMIT', 'Ảnh từ URL quá lớn (tối đa 10 MB).');
      return buf;
    };
    const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '');
    const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim().replace(/^["'<]+|["'>]+$/g, '');
    const supabaseBucket = (process.env.SUPABASE_STORAGE_BUCKET || 'product-images').trim();
    const saveAsset = async (subDir, filename, buffer, contentType) => {
      const storagePath = `${subDir}/${filename}`;
      if (supabaseUrl && supabaseKey) {
        const authHeaders = supabaseKey.startsWith('sb_secret_')
          ? { apikey: supabaseKey }
          : { Authorization: `Bearer ${supabaseKey}`, apikey: supabaseKey };
        const up = await fetch(`${supabaseUrl}/storage/v1/object/${supabaseBucket}/${storagePath}`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': contentType, 'x-upsert': 'true' },
          signal: AbortSignal.timeout(15000),
          body: buffer,
        });
        if (up.ok) return `${supabaseUrl}/storage/v1/object/public/${supabaseBucket}/${storagePath}`;
      }
      const pubDir = resolve(root, 'frontend', 'public', 'images', subDir);
      await mkdir(pubDir, { recursive: true });
      await writeFile(resolve(pubDir, filename), buffer);
      if (existsSync(resolve(root, 'dist'))) {
        const distDir = resolve(root, 'dist', 'images', subDir);
        await mkdir(distDir, { recursive: true });
        await writeFile(resolve(distDir, filename), buffer);
      }
      return `/images/${subDir}/${filename}`;
    };

    let imageUrl = existing.image;
    let garmentImageUrl = existing.garmentImage;
    const imageInput = typeof d.image === 'string' ? d.image.trim() : '';
    const garmentInput = typeof d.garmentImage === 'string' ? d.garmentImage.trim() : '';
    const imageChanged = Boolean(imageInput && imageInput !== existing.image);
    const garmentChanged = Boolean(garmentInput && garmentInput !== existing.garmentImage);

    if (imageChanged) {
      const mainBuf = decodeDataImage(imageInput) || (await fetchRemoteImage(imageInput));
      if (mainBuf) {
        try {
          const webpBuf = await sharp(mainBuf).rotate().resize(840, 1120, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 }).toBuffer();
          imageUrl = await saveAsset('products', `${nextId}.webp`, webpBuf, 'image/webp');
          if (!garmentChanged) {
            const pngBuf = await sharp(mainBuf).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
            garmentImageUrl = await saveAsset('garments', `${nextId}.png`, pngBuf, 'image/png');
          }
        } catch {
          throw fail(422, 'INVALID_IMAGE', 'Ảnh tải lên không hợp lệ (hỗ trợ JPG, PNG, WebP).');
        }
      } else if (imageInput.startsWith('/images/')) {
        imageUrl = imageInput;
      } else {
        throw fail(422, 'INVALID_IMAGE', 'Ảnh sản phẩm phải là tệp ảnh tải lên hoặc đường dẫn ảnh hợp lệ.');
      }
    }

    if (garmentChanged) {
      const gBuf = decodeDataImage(garmentInput) || (await fetchRemoteImage(garmentInput));
      if (gBuf) {
        try {
          const pngBuf = await sharp(gBuf).rotate().resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
          garmentImageUrl = await saveAsset('garments', `${nextId}.png`, pngBuf, 'image/png');
        } catch {
          throw fail(422, 'INVALID_IMAGE', 'Ảnh trang phục không hợp lệ (hỗ trợ JPG, PNG, WebP).');
        }
      } else if (garmentInput.startsWith('/images/')) {
        garmentImageUrl = garmentInput;
      } else {
        throw fail(422, 'INVALID_IMAGE', 'Đường dẫn ảnh trang phục không hợp lệ.');
      }
    }

    const moveSupabaseAsset = async (currentUrl, subDir, ext) => {
      if (!supabaseUrl || !supabaseKey || typeof currentUrl !== 'string') return currentUrl;
      const prefix = `${supabaseUrl}/storage/v1/object/public/${supabaseBucket}/`;
      if (!currentUrl.startsWith(prefix)) return currentUrl;
      const sourceKey = currentUrl.slice(prefix.length).split('?')[0];
      const destinationKey = `${subDir}/${nextId}.${ext}`;
      if (sourceKey === destinationKey) return currentUrl;
      const authHeaders = supabaseKey.startsWith('sb_secret_')
        ? { apikey: supabaseKey }
        : { Authorization: `Bearer ${supabaseKey}`, apikey: supabaseKey };
      try {
        const mv = await fetch(`${supabaseUrl}/storage/v1/object/move`, {
          method: 'POST',
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({ bucketId: supabaseBucket, sourceKey, destinationKey }),
        });
        if (mv.ok) return `${prefix}${destinationKey}`;
        const text = await mv.text().catch(() => '');
        console.warn(`[admin/products] Supabase move ${sourceKey} -> ${destinationKey} failed (${mv.status}): ${text.slice(0, 160)}`);
      } catch (err) {
        console.warn(`[admin/products] Supabase move error: ${err?.message || err}`);
      }
      return currentUrl;
    };

    if (nextId !== id) {
      if (!imageChanged) imageUrl = await moveSupabaseAsset(imageUrl, 'products', 'webp');
      if (!garmentChanged) garmentImageUrl = await moveSupabaseAsset(garmentImageUrl, 'garments', 'png');
    }

    const liveStock = await store.getProductStock(id);
    if (nextId !== id) {
      await store.renameProductId(id, nextId);
      unregisterProduct(id);
    }
    const updated = registerProduct({
      ...existing,
      id: nextId,
      name,
      category,
      cut,
      color,
      price,
      gender,
      occasions: occasions.length ? occasions : ['casual'],
      form,
      badge,
      description,
      image: imageUrl,
      garmentImage: garmentImageUrl,
      imageVersion: String(Date.now()),
      stock: liveStock || existing.stock,
    });
    await store.updateProduct(updated);
    json(res, { product: updated });
    return true;
  }

  return false;
}

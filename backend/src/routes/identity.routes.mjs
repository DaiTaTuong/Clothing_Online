import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadCatalog } from '../modules/catalog.mjs';
import { measurements, styles, faceShapes, genders } from '../../../shared/contracts/index.mjs';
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
      if (currentPassword.length < 8 || newPassword.length < 8 || newPassword.length > 128) {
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
    } else if (cognitoOn && !(demo && email === 'studio@forme.demo' && user?.role === 'admin')) {
      const signedIn = await cognitoSignIn({ email, password });
      cognitoAccessToken = signedIn.accessToken;
      if (!user) {
        user = { id: signedIn.sub, email: signedIn.email, name: signedIn.name, role: signedIn.role };
        await run('INSERT INTO accounts VALUES (?,?,?,?,?)', user.id, user.email, user.name, 'cognito:' + signedIn.sub, user.role);
      } else {
        await run('UPDATE accounts SET name=?, role=? WHERE id=?', signedIn.name, signedIn.role, user.id);
        user = { ...user, name: signedIn.name, role: signedIn.role };
      }
    } else if (!(await checkPassword(password, user?.password)) || (!demo && user?.role === 'admin')) {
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
      const fullName = String(item?.fullName || '').trim().slice(0, 80);
      const phone = String(item?.phone || '').trim().slice(0, 20);
      const address = String(item?.address || '').trim().slice(0, 240);
      if (fullName.length < 2 || phone.length < 8 || address.length < 5) {
        throw fail(422, 'INVALID_ADDRESS', 'Vui lòng nhập đầy đủ họ tên, số điện thoại (tối thiểu 8 số) và địa chỉ.');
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
    if (s.user?.role !== 'admin') throw fail(403, 'FORBIDDEN', 'Trang này chỉ dành cho quản trị viên.');
    json(res, {
      products: (await loadCatalog(store)).size,
      accounts: Number((await get('SELECT count(*) AS n FROM accounts')).n),
      jobs: Number((await get('SELECT count(*) AS n FROM jobs WHERE expires>?', now())).n),
      orders: Number((await get('SELECT count(*) AS n FROM orders')).n),
      inventoryUnits: Number((await get('SELECT COALESCE(SUM(quantity), 0) AS n FROM inventory')).n),
      settings: providerSettings(),
    });
    return true;
  }

  if (p === '/api/admin/inventory' && m === 'PATCH') {
    if (s.user?.role !== 'admin') throw fail(403, 'FORBIDDEN', 'Trang này chỉ dành cho quản trị viên.');
    const d = await body(req);
    const productId = typeof d.productId === 'string' ? d.productId.trim() : '';
    const product = (await loadCatalog(store, [productId])).get(productId);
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

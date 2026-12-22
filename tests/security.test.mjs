import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';
import { digest, now, uuid } from '../backend/src/platform/store.mjs';
import { sampleProfile } from '../shared/contracts/index.mjs';

async function makeTestPngBase64() {
  const buf = await sharp({
    create: { width: 320, height: 420, channels: 3, background: { r: 220, g: 205, b: 195 } },
  })
    .png()
    .toBuffer();
  return 'data:image/png;base64,' + buf.toString('base64');
}

function createClient(origin) {
  let cookie = '';
  return {
    getCookie: () => cookie,
    setCookie: c => {
      cookie = c;
    },
    async call(path, method = 'GET', body = undefined, headers = {}) {
      const res = await fetch(origin + path, {
        method,
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body !== undefined && !headers['Content-Type'] ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body:
          body === undefined
            ? undefined
            : typeof body === 'string'
              ? body
              : JSON.stringify(body),
      });
      const setCookie = res.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      const ct = res.headers.get('content-type') || '';
      const data = ct.startsWith('application/json') ? await res.json() : await res.text();
      return { status: res.status, headers: res.headers, setCookie, data };
    },
  };
}

test('Bộ Kiểm thử Bảo mật', async t => {
  const prevEnv = {
    AI_SERVICE_URL: process.env.AI_SERVICE_URL,
    COGNITO_USER_POOL_ID: process.env.COGNITO_USER_POOL_ID,
    COGNITO_CLIENT_ID: process.env.COGNITO_CLIENT_ID,
    COGNITO_CLIENT_SECRET: process.env.COGNITO_CLIENT_SECRET,
  };
  delete process.env.AI_SERVICE_URL;
  delete process.env.COGNITO_USER_POOL_ID;
  delete process.env.COGNITO_CLIENT_ID;
  delete process.env.COGNITO_CLIENT_SECRET;

  const { server, store } = await createApp({ file: ':memory:', demo: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;

  t.after(async () => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await new Promise(resolve => server.close(resolve));
    await store.close();
  });

  await t.test('1. Header bảo mật, Cookie HttpOnly/SameSite, hash mật khẩu scrypt & phiên SHA-256', async () => {
    const client = createClient(origin);
    const sRes = await client.call('/api/session');
    assert.equal(sRes.status, 200);
    assert.equal(sRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(sRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(sRes.headers.get('referrer-policy'), 'same-origin');
    assert.equal(sRes.headers.get('permissions-policy'), 'camera=(self), microphone=(), geolocation=()');
    assert.equal(sRes.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(sRes.headers.get('cross-origin-embedder-policy'), 'credentialless');
    assert.match(sRes.setCookie || '', /forme_sid=[a-f0-9]{64}/);
    assert.match(sRes.setCookie || '', /HttpOnly/);
    assert.match(sRes.setCookie || '', /SameSite=Lax/);

    const rawToken = client.getCookie().replace('forme_sid=', '');
    const byRaw = await store.get('SELECT * FROM sessions WHERE token=?', rawToken);
    const byHash = await store.get('SELECT * FROM sessions WHERE token=?', digest(rawToken));
    assert.equal(byRaw, undefined, 'Raw session token must never be stored in DB');
    assert.ok(byHash, 'Hashed session token must be stored in DB');

    const reg = await client.call('/api/auth/register', 'POST', {
      name: 'User A Security',
      email: 'sec-user-a@forme.test',
      password: 'PasswordA123!',
    });
    assert.equal(reg.status, 201);
    const acc = await store.get('SELECT * FROM accounts WHERE email=?', 'sec-user-a@forme.test');
    assert.ok(acc.password.includes(':'), 'Password must be stored as salt:hash');
    assert.notEqual(acc.password, 'PasswordA123!', 'Plaintext password must never be stored');

    // Forged session cookie cannot hijack or escalate
    const forged = createClient(origin);
    forged.setCookie('forme_sid=' + 'a'.repeat(64));
    const forgedRes = await forged.call('/api/session');
    assert.equal(forgedRes.status, 200);
    assert.equal(forgedRes.data.user, null);
    assert.notEqual(forged.getCookie(), 'forme_sid=' + 'a'.repeat(64));
  });

  await t.test('2. Xác thực đăng nhập, đổi mật khẩu & thu hồi phiên khi đăng xuất', async () => {
    const guest = createClient(origin);
    const guestPw = await guest.call('/api/auth/change-password', 'POST', {
      currentPassword: 'PasswordA123!',
      newPassword: 'PasswordA456!',
    });
    assert.equal(guestPw.status, 401);
    assert.equal(guestPw.data.code, 'UNAUTHORIZED');
    assert.ok(guestPw.data.requestId);

    const user = createClient(origin);
    const login = await user.call('/api/auth/login', 'POST', {
      email: 'sec-user-a@forme.test',
      password: 'PasswordA123!',
    });
    assert.equal(login.status, 200);
    const tokenBeforeLogout = user.getCookie().replace('forme_sid=', '');

    const wrongCur = await user.call('/api/auth/change-password', 'POST', {
      currentPassword: 'WrongPassword1!',
      newPassword: 'PasswordA456!',
    });
    assert.equal(wrongCur.status, 401);

    const samePw = await user.call('/api/auth/change-password', 'POST', {
      currentPassword: 'PasswordA123!',
      newPassword: 'PasswordA123!',
    });
    assert.equal(samePw.status, 422);
    assert.equal(samePw.data.code, 'SAME_PASSWORD');

    const okPw = await user.call('/api/auth/change-password', 'POST', {
      currentPassword: 'PasswordA123!',
      newPassword: 'PasswordA456!',
    });
    assert.equal(okPw.status, 200);
    assert.equal(okPw.data.changed, true);

    const logout = await user.call('/api/auth/logout', 'POST');
    assert.equal(logout.status, 200);
    assert.equal(logout.data.user, null);
    assert.equal(
      await store.get('SELECT * FROM sessions WHERE token=?', digest(tokenBeforeLogout)),
      undefined,
      'Logged-out session must be invalidated in DB'
    );

    const oldPwLogin = await user.call('/api/auth/login', 'POST', {
      email: 'sec-user-a@forme.test',
      password: 'PasswordA123!',
    });
    assert.equal(oldPwLogin.status, 401);

    const newPwLogin = await user.call('/api/auth/login', 'POST', {
      email: 'sec-user-a@forme.test',
      password: 'PasswordA456!',
    });
    assert.equal(newPwLogin.status, 200);
  });

  await t.test('3. Phân quyền RBAC cho API quản trị (Khách/Thành viên -> 403, Admin -> 200)', async () => {
    const guest = createClient(origin);
    assert.equal((await guest.call('/api/admin/overview')).status, 403);
    assert.equal(
      (await guest.call('/api/admin/inventory', 'PATCH', { productId: 'rose-knit', size: 'M', delta: 1 })).status,
      403
    );

    const member = createClient(origin);
    await member.call('/api/auth/register', 'POST', {
      name: 'User B Member',
      email: 'sec-user-b@forme.test',
      password: 'PasswordB123!',
    });
    const mOverview = await member.call('/api/admin/overview');
    assert.equal(mOverview.status, 403);
    assert.equal(mOverview.data.code, 'FORBIDDEN');
    const mInv = await member.call('/api/admin/inventory', 'PATCH', {
      productId: 'rose-knit',
      size: 'M',
      delta: 1,
    });
    assert.equal(mInv.status, 403);

    const admin = createClient(origin);
    const aLogin = await admin.call('/api/auth/login', 'POST', {
      email: 'studio@forme.demo',
      password: 'FormeStudio2026!',
    });
    assert.equal(aLogin.status, 200);
    assert.equal((await admin.call('/api/admin/overview')).status, 200);
  });

  await t.test('4. Chống truy cập chéo dữ liệu (IDOR) trên Đơn hàng, Ảnh, Jobs, Try-ons, Hội thoại & Hồ sơ', async () => {
    const userA = createClient(origin);
    const aLogin = await userA.call('/api/auth/login', 'POST', {
      email: 'sec-user-a@forme.test',
      password: 'PasswordA456!',
    });
    assert.equal(aLogin.status, 200);
    const ownerA = 'u:' + aLogin.data.user.id;

    // User A creates Profile, Order, Media, Conversation & Job
    assert.equal((await userA.call('/api/profile', 'PUT', sampleProfile)).status, 200);
    assert.equal((await userA.call('/api/cart/items', 'POST', { productId: 'rose-knit', size: 'M', quantity: 1 })).status, 200);
    const orderRes = await userA.call('/api/orders', 'POST', {
      shippingInfo: {
        fullName: 'User A',
        phone: '0901234567',
        address: '123 Duong Le Loi, Q1, TP.HCM',
      },
      paymentMethod: 'cod',
    });
    assert.equal(orderRes.status, 201);
    const orderId = orderRes.data.order.orderId;

    const mediaRes = await userA.call('/api/media', 'POST', { image: await makeTestPngBase64() });
    assert.equal(mediaRes.status, 201);
    const mediaId = mediaRes.data.id;

    const chatRes = await userA.call('/api/chat', 'POST', { message: 'Gợi ý áo đi làm' });
    assert.equal(chatRes.status, 200);
    const convId = aLogin.data.conversationId;

    const jobId = uuid();
    await store.run(
      'INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?)',
      jobId,
      ownerA,
      'try-on',
      digest('idor-job-' + jobId),
      'completed',
      JSON.stringify({ stage: 'completed', productId: 'rose-knit', imageId: mediaId, saved: false }),
      now(),
      now() + 86400000
    );

    // User B (authenticated) and Guest C try to access User A's resources
    const userB = createClient(origin);
    await userB.call('/api/auth/login', 'POST', {
      email: 'sec-user-b@forme.test',
      password: 'PasswordB123!',
    });
    const guestC = createClient(origin);
    await guestC.call('/api/session');

    for (const attacker of [userB, guestC]) {
      assert.equal((await attacker.call(`/api/orders/${orderId}`)).status, 404);
      assert.equal((await attacker.call(`/api/v1/orders/${orderId}`)).status, 404);
      assert.equal((await attacker.call(`/api/v2/orders/${orderId}`)).status, 404);
      assert.equal((await attacker.call(`/api/media/${mediaId}`)).status, 404);
      // DELETE is scoped to owner: must not delete User A's media
      await attacker.call(`/api/media/${mediaId}`, 'DELETE');
      assert.equal((await userA.call(`/api/media/${mediaId}`)).status, 200, 'Attacker DELETE must never remove User A media');
      assert.equal((await attacker.call(`/api/jobs/${jobId}`)).status, 404);
      assert.equal((await attacker.call(`/api/try-ons/${jobId}`, 'PATCH', { saved: true })).status, 404);
      assert.equal((await attacker.call(`/api/conversations/${convId}`)).status, 404);
      const prof = await attacker.call('/api/profile');
      assert.equal(prof.status, 200);
      assert.equal(prof.data.profile, null, 'Attacker must never see User A profile');
    }

    // Verify User A's resources are still intact
    assert.equal((await userA.call(`/api/orders/${orderId}`)).status, 200);
    assert.equal((await userA.call(`/api/media/${mediaId}`)).status, 200);
    assert.equal((await userA.call(`/api/jobs/${jobId}`)).status, 200);
  });

  await t.test('5. Chống CSRF bằng kiểm tra Origin (chặn yêu cầu khác nguồn -> 403)', async () => {
    const client = createClient(origin);
    await client.call('/api/session');

    const evilPost = await client.call(
      '/api/cart/items',
      'POST',
      { productId: 'rose-knit', size: 'M', quantity: 1 },
      { Origin: 'https://evil-attacker.example' }
    );
    assert.equal(evilPost.status, 403);
    assert.equal(evilPost.data.code, 'ORIGIN');

    const goodPost = await client.call(
      '/api/cart/items',
      'POST',
      { productId: 'rose-knit', size: 'M', quantity: 1 },
      { Origin: origin }
    );
    assert.equal(goodPost.status, 200);
  });

  await t.test('6. Kiểm tra đầu vào, Content-Type, giới hạn kích thước & chống SQL Injection', async () => {
    const client = createClient(origin);

    const badCt = await client.call('/api/auth/login', 'POST', 'raw-text', { 'Content-Type': 'text/plain' });
    assert.equal(badCt.status, 415);
    assert.equal(badCt.data.code, 'CONTENT_TYPE');

    const badJson = await client.call('/api/auth/login', 'POST', '{bad-json', { 'Content-Type': 'application/json' });
    assert.equal(badJson.status, 400);
    assert.equal(badJson.data.code, 'INVALID_JSON');

    const huge = await client.call('/api/profile', 'PUT', { pad: 'x'.repeat(40000) });
    assert.equal(huge.status, 413);
    assert.equal(huge.data.code, 'BODY_LIMIT');

    const badProfile = await client.call('/api/profile', 'PUT', {
      height: 999,
      weight: 50,
      bust: 85,
      waist: 65,
      hip: 90,
      tone: 2,
    });
    assert.equal(badProfile.status, 422);
    assert.equal(badProfile.data.code, 'INVALID_PROFILE');

    // SQL injection payloads must not bypass auth or drop tables
    const sqliLogin = await client.call('/api/auth/login', 'POST', {
      email: "admin@forme.demo' OR '1'='1",
      password: 'AnyPassword123!',
    });
    assert.ok([401, 422].includes(sqliLogin.status));

    const sqliSearch = await client.call('/api/search', 'POST', {
      query: "'; DROP TABLE accounts; --",
    });
    assert.equal(sqliSearch.status, 200);
    const accCount = Number((await store.get('SELECT count(*) AS n FROM accounts')).n);
    assert.ok(accCount >= 3, 'Parameterized queries must prevent SQL injection');
  });

  await t.test('7. Bảo vệ quyền riêng tư TTL 24 giờ & tự động dọn dữ liệu hết hạn (store.sweep)', async () => {
    const expiredOwner = 'g:expired-' + uuid();
    const expiredTok = digest('expired-token-' + uuid());
    const expiredMediaId = uuid();
    const expiredJobId = uuid();

    await store.run('INSERT INTO sessions VALUES (?,?,?,?)', expiredTok, expiredOwner, null, 1);
    await store.run('INSERT INTO cognito_sessions VALUES (?,?,?)', expiredTok, 'fake-access-token', 1);
    await store.state(expiredOwner);
    await store.run('INSERT INTO media VALUES (?,?,?,?,?,?)', expiredMediaId, expiredOwner, 'face', Buffer.from('x'), 'h', 1);
    await store.run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?)', expiredJobId, expiredOwner, 'try-on', 'k', 'completed', '{}', 1, 1);

    await store.sweep();

    assert.equal(await store.get('SELECT * FROM sessions WHERE token=?', expiredTok), undefined);
    assert.equal(await store.get('SELECT * FROM cognito_sessions WHERE token=?', expiredTok), undefined);
    assert.equal(await store.get('SELECT * FROM states WHERE owner=?', expiredOwner), undefined);
    assert.equal(await store.get('SELECT * FROM media WHERE id=?', expiredMediaId), undefined);
    assert.equal(await store.get('SELECT * FROM jobs WHERE id=?', expiredJobId), undefined);
  });

  await t.test('8. Giới hạn tần suất đăng nhập (Rate Limiting -> 429 RATE_LIMIT)', async () => {
    const client = createClient(origin);
    let hit429 = false;
    for (let i = 0; i < 35; i++) {
      const res = await client.call('/api/auth/login', 'POST', {
        email: 'nonexistent@forme.test',
        password: 'WrongPassword123!',
      });
      if (res.status === 429) {
        assert.equal(res.data.code, 'RATE_LIMIT');
        assert.ok(res.data.requestId);
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true, 'Auth endpoint must enforce 429 RATE_LIMIT');
  });
});

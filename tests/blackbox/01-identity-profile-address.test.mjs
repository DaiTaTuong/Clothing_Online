import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, createClient, makeEmailOfLength } from './_helpers.mjs';

const VALID_PROFILE = {
  height: 165, weight: 54, bust: 86, waist: 69, hip: 93, tone: 2,
  gender: 'female', style: 'minimal', faceShape: 'oval',
};

const VALID_ADDR = {
  fullName: 'Nguyen Van A',
  phone: '0901234567',
  address: '123 Le Loi, Q1, TP.HCM',
  label: 'Nhà riêng',
  isDefault: true,
};

test('Nhóm 1 (UC-01 -> UC-09): Kiểm thử Hộp đen — Phân hoạch tương đương theo đầu ra (EP) & Giá trị biên (BVA)', async t => {
  const app = await startTestServer({ demo: true });
  t.after(app.close);

  // =========================================================================
  // UC-01: Khởi tạo & khôi phục phiên làm việc (GET /api/health, /api/session)
  // Output EP: O1=200 health ok | O2=200 cấp mới Guest | O3=200 khôi phục phiên
  // =========================================================================
  await t.test('UC-01 [Output-EP]: GET /api/health & GET /api/session', async () => {
    const c = createClient(app.origin);
    // O1: Health 200
    const health = await c('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');

    // O2: Cấp mới Guest session cookie forme_sid
    const s1 = await c('/api/session');
    assert.equal(s1.status, 200);
    assert.equal(s1.data.user, null);
    assert.match(s1.cookie, /^forme_sid=[a-f0-9]{64}$/);
    const firstCookie = s1.cookie;

    // O3: Khôi phục phiên cũ không cấp đè cookie
    const s2 = await c('/api/session');
    assert.equal(s2.status, 200);
    assert.equal(s2.cookie, firstCookie);
    assert.equal(s2.data.conversationId, s1.data.conversationId);
  });

  // =========================================================================
  // UC-02: Đăng ký tài khoản mới (POST /api/auth/register)
  // Output EP: O1=201 Created | O2=422 INVALID_NAME | O3=422 INVALID_LOGIN | O4=409 EMAIL_EXISTS
  // BVA: name (1,2,60,61), password (7,8,128,129), email (200, 201)
  // =========================================================================
  await t.test('UC-02 [BVA + Output-EP]: POST /api/auth/register — biên name, password, email & lớp đầu ra', async () => {
    const appUc02 = await startTestServer({ demo: true });
    t.after(appUc02.close);

    // BVA name: 1 (422), 2 (201), 60 (201), 61 (422)
    for (const [label, name, expStatus, expCode] of [
      ['name=1 (min-1)', 'A', 422, 'INVALID_NAME'],
      ['name=2 (min)', 'An', 201, null],
      ['name=60 (max)', 'N'.repeat(60), 201, null],
      ['name=61 (max+1)', 'N'.repeat(61), 422, 'INVALID_NAME'],
    ]) {
      const c = createClient(appUc02.origin);
      const r = await c('/api/auth/register', 'POST', {
        name,
        email: `uc02-${label.replace(/[^a-z0-9]/gi, '')}@test.com`,
        password: 'Password123!',
      });
      assert.equal(r.status, expStatus, `UC-02 ${label}: expected ${expStatus}, got ${r.status} (${JSON.stringify(r.data)})`);
      if (expCode) assert.equal(r.data.code, expCode, `UC-02 ${label}`);
      if (expStatus === 201) {
        assert.equal(r.data.user.role, 'member');
        assert.equal(r.data.profileSetupPending, true);
      }
    }

    // BVA password: 7 (422), 8 (201), 128 (201), 129 (422)
    for (const [label, password, expStatus, expCode] of [
      ['pw=7 (min-1)', 'a'.repeat(7), 422, 'INVALID_LOGIN'],
      ['pw=8 (min)', 'a'.repeat(8), 201, null],
      ['pw=128 (max)', 'a'.repeat(128), 201, null],
      ['pw=129 (max+1)', 'a'.repeat(129), 422, 'INVALID_LOGIN'],
    ]) {
      const c = createClient(appUc02.origin);
      const r = await c('/api/auth/register', 'POST', {
        name: 'Test User',
        email: `uc02-${label.replace(/[^a-z0-9]/gi, '')}@test.com`,
        password,
      });
      assert.equal(r.status, expStatus, `UC-02 ${label}: expected ${expStatus}, got ${r.status}`);
      if (expCode) assert.equal(r.data.code, expCode);
    }

    // BVA email length: 200 (201), 201 (422) & invalid format (422)
    const c200 = createClient(appUc02.origin);
    const r200 = await c200('/api/auth/register', 'POST', {
      name: 'Email Max',
      email: makeEmailOfLength(200),
      password: 'Password123!',
    });
    assert.equal(r200.status, 201, 'email length=200 (max) must succeed');

    const c201 = createClient(appUc02.origin);
    const r201 = await c201('/api/auth/register', 'POST', {
      name: 'Email Over',
      email: makeEmailOfLength(201),
      password: 'Password123!',
    });
    assert.equal(r201.status, 422, 'email length=201 (max+1) must return 422');
    assert.equal(r201.data.code, 'INVALID_LOGIN');

    // O4: Duplicate email -> 409 EMAIL_EXISTS (case-insensitive)
    const dup = await createClient(appUc02.origin)('/api/auth/register', 'POST', {
      name: 'Dup User',
      email: '  UC02-NAME2MIN@TEST.COM  ',
      password: 'Password123!',
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.code, 'EMAIL_EXISTS');
  });

  // =========================================================================
  // UC-03 & UC-05: Xác thực OTP & Quên/đặt lại mật khẩu (Cognito)
  // Output EP: O1=503 COGNITO_NOT_CONFIGURED (khi tắt Cognito) | O2=422 INVALID_CODE/INVALID_EMAIL/INVALID_RESET (khi bật Cognito)
  // BVA: OTP code 5 số, 7 số, chữ cái; newPassword 7, 129
  // =========================================================================
  await t.test('UC-03 & UC-05 [BVA + Output-EP]: Cognito endpoints (503 khi tắt, 422 biên OTP/password khi bật)', async () => {
    const prevPool = process.env.COGNITO_USER_POOL_ID;
    const prevClient = process.env.COGNITO_CLIENT_ID;
    try {
      // O1: Cognito disabled -> 503 COGNITO_NOT_CONFIGURED
      delete process.env.COGNITO_USER_POOL_ID;
      delete process.env.COGNITO_CLIENT_ID;
      const c = createClient(app.origin);
      for (const [path, body] of [
        ['/api/auth/confirm-email', { email: 'a@b.com', code: '123456' }],
        ['/api/auth/resend-code', { email: 'a@b.com' }],
        ['/api/auth/forgot-password', { email: 'a@b.com' }],
        ['/api/auth/reset-password', { email: 'a@b.com', code: '123456', newPassword: 'Password123!' }],
      ]) {
        const r = await c(path, 'POST', body);
        assert.equal(r.status, 503, `${path} without Cognito`);
        assert.equal(r.data.code, 'COGNITO_NOT_CONFIGURED');
      }

      // O2 + BVA: Cognito env set -> validation runs before network call
      process.env.COGNITO_USER_POOL_ID = 'ap-southeast-1_FakePool';
      process.env.COGNITO_CLIENT_ID = 'fakeclientid123';

      for (const [label, code] of [['5 digits (min-1)', '12345'], ['7 digits (max+1)', '1234567'], ['alpha', '12345a']]) {
        const r = await c('/api/auth/confirm-email', 'POST', { email: 'a@b.com', code });
        assert.equal(r.status, 422, `UC-03 confirm-email ${label}`);
        assert.equal(r.data.code, 'INVALID_CODE');
      }
      assert.equal((await c('/api/auth/resend-code', 'POST', { email: 'bad-email' })).data.code, 'INVALID_EMAIL');
      assert.equal((await c('/api/auth/forgot-password', 'POST', { email: 'bad-email' })).data.code, 'INVALID_EMAIL');

      for (const [label, body] of [
        ['code 5 digits', { email: 'a@b.com', code: '12345', newPassword: 'Password123!' }],
        ['code 7 digits', { email: 'a@b.com', code: '1234567', newPassword: 'Password123!' }],
        ['newPassword=7 (min-1)', { email: 'a@b.com', code: '123456', newPassword: 'a'.repeat(7) }],
        ['newPassword=129 (max+1)', { email: 'a@b.com', code: '123456', newPassword: 'a'.repeat(129) }],
      ]) {
        const r = await c('/api/auth/reset-password', 'POST', body);
        assert.equal(r.status, 422, `UC-05 reset-password ${label}`);
        assert.equal(r.data.code, 'INVALID_RESET');
      }
    } finally {
      if (prevPool === undefined) delete process.env.COGNITO_USER_POOL_ID; else process.env.COGNITO_USER_POOL_ID = prevPool;
      if (prevClient === undefined) delete process.env.COGNITO_CLIENT_ID; else process.env.COGNITO_CLIENT_ID = prevClient;
    }
  });

  // =========================================================================
  // UC-04: Đăng nhập & gộp dữ liệu phiên Guest (POST /api/auth/login)
  // Output EP: O1=200 OK (+merge) | O2=422 INVALID_LOGIN | O3=401 INVALID_LOGIN
  // BVA: password (7, 8, 128, 129)
  // =========================================================================
  await t.test('UC-04 [BVA + Output-EP]: POST /api/auth/login — biên password, sai mật khẩu, gộp Guest', async () => {
    const appUc04 = await startTestServer({ demo: true });
    t.after(appUc04.close);

    const reg = createClient(appUc04.origin);
    await reg('/api/auth/register', 'POST', { name: 'Login Min', email: 'minpw@test.com', password: '1'.repeat(8) });
    await createClient(appUc04.origin)('/api/auth/register', 'POST', { name: 'Login Max', email: 'maxpw@test.com', password: '9'.repeat(128) });

    // BVA password length
    assert.equal((await createClient(appUc04.origin)('/api/auth/login', 'POST', { email: 'minpw@test.com', password: '1'.repeat(7) })).status, 422);
    assert.equal((await createClient(appUc04.origin)('/api/auth/login', 'POST', { email: 'minpw@test.com', password: '1'.repeat(8) })).status, 200);
    assert.equal((await createClient(appUc04.origin)('/api/auth/login', 'POST', { email: 'maxpw@test.com', password: '9'.repeat(128) })).status, 200);
    assert.equal((await createClient(appUc04.origin)('/api/auth/login', 'POST', { email: 'maxpw@test.com', password: '9'.repeat(129) })).status, 422);

    // O3: Wrong password -> 401 INVALID_LOGIN
    const wrong = await createClient(appUc04.origin)('/api/auth/login', 'POST', { email: 'minpw@test.com', password: 'WrongPassword!' });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.data.code, 'INVALID_LOGIN');

    // O1: Guest adds cart item -> login -> merged into account
    const guest = createClient(appUc04.origin);
    await guest('/api/cart/items', 'POST', { productId: 'rose-knit', size: 'M', quantity: 1 });
    const merged = await guest('/api/auth/login', 'POST', { email: 'minpw@test.com', password: '1'.repeat(8) });
    assert.equal(merged.status, 200);
    assert.equal(merged.data.cart.count, 1);
  });

  // =========================================================================
  // UC-06: Đổi mật khẩu (POST /api/auth/change-password)
  // Output EP: O1=200 | O2=401 UNAUTHORIZED | O3=401 INVALID_LOGIN | O4=422 INVALID_PASSWORD | O5=422 SAME_PASSWORD
  // BVA: currentPassword (7, 129), newPassword (7, 8, 128, 129)
  // =========================================================================
  await t.test('UC-06 [BVA + Output-EP]: POST /api/auth/change-password', async () => {
    const appUc06 = await startTestServer({ demo: true });
    t.after(appUc06.close);

    // O2: Guest -> 401 UNAUTHORIZED
    const g = createClient(appUc06.origin);
    const unauth = await g('/api/auth/change-password', 'POST', { currentPassword: 'Password1!', newPassword: 'Password2!' });
    assert.equal(unauth.status, 401);
    assert.equal(unauth.data.code, 'UNAUTHORIZED');

    const u = createClient(appUc06.origin);
    await u('/api/auth/register', 'POST', { name: 'Pw User', email: 'pwuser@test.com', password: 'OldPassword1!' });

    // O4 BVA: newPassword=7 (min-1), newPassword=129 (max+1), currentPassword=7 (min-1), currentPassword=129 (max+1)
    assert.equal((await u('/api/auth/change-password', 'POST', { currentPassword: 'OldPassword1!', newPassword: 'a'.repeat(7) })).status, 422);
    assert.equal((await u('/api/auth/change-password', 'POST', { currentPassword: 'OldPassword1!', newPassword: 'a'.repeat(129) })).status, 422);
    assert.equal((await u('/api/auth/change-password', 'POST', { currentPassword: 'a'.repeat(7), newPassword: 'NewPassword1!' })).status, 422);
    // SRS UC-06: "độ dài 8–128 ký tự" cho mật khẩu hiện tại và mật khẩu mới
    const overCur = await u('/api/auth/change-password', 'POST', { currentPassword: 'a'.repeat(129), newPassword: 'NewPassword1!' });
    assert.equal(overCur.status, 422, 'BUG CHECK: currentPassword=129 (max+1) phải trả 422 INVALID_PASSWORD theo SRS');
    assert.equal(overCur.data.code, 'INVALID_PASSWORD');

    // O5: Same password -> 422 SAME_PASSWORD
    const same = await u('/api/auth/change-password', 'POST', { currentPassword: 'OldPassword1!', newPassword: 'OldPassword1!' });
    assert.equal(same.status, 422);
    assert.equal(same.data.code, 'SAME_PASSWORD');

    // O3: Wrong currentPassword -> 401 INVALID_LOGIN
    const wrong = await u('/api/auth/change-password', 'POST', { currentPassword: 'WrongCurrent1!', newPassword: 'NewPassword1!' });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.data.code, 'INVALID_LOGIN');

    // O1 BVA: newPassword=8 (min) & newPassword=128 (max) -> 200
    const okMin = await u('/api/auth/change-password', 'POST', { currentPassword: 'OldPassword1!', newPassword: 'b'.repeat(8) });
    assert.equal(okMin.status, 200);
    assert.equal(okMin.data.changed, true);

    const okMax = await u('/api/auth/change-password', 'POST', { currentPassword: 'b'.repeat(8), newPassword: 'c'.repeat(128) });
    assert.equal(okMax.status, 200);
  });

  // =========================================================================
  // UC-07: Đăng xuất (POST /api/auth/logout)
  // Output EP: O1=200 member->guest | O2=200 guest->new guest | O3=403 ORIGIN
  // =========================================================================
  await t.test('UC-07 [Output-EP]: POST /api/auth/logout', async () => {
    const c = createClient(app.origin);
    // O3: Bad Origin -> 403 ORIGIN
    const badOrigin = await c('/api/auth/logout', 'POST', undefined, { Origin: 'https://evil.example' });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.data.code, 'ORIGIN');

    // O2: Guest logout -> new clean guest cookie
    const s1 = await c('/api/session');
    const c1 = s1.cookie;
    const outG = await c('/api/auth/logout', 'POST');
    assert.equal(outG.status, 200);
    assert.notEqual(outG.cookie, c1);
    assert.equal(outG.data.user, null);
  });

  // =========================================================================
  // UC-08: Hồ sơ vóc dáng (GET/PUT /api/profile, POST /api/profile/skip)
  // Output EP: O1=200 GET/PUT/skip | O2=422 INVALID_PROFILE | O3=401 UNAUTHORIZED (guest skip)
  // BVA: height(144,145,190,191,float), weight(39,40,100,101), bust(64,65,135,136),
  //      waist(49,50,125,126), hip(69,70,145,146), tone(-1,0,5,6)
  // =========================================================================
  await t.test('UC-08 [BVA + Output-EP]: /api/profile & /api/profile/skip — đủ 6 trục biên số đo', async () => {
    const g = createClient(app.origin);

    // O3: Guest skip -> 401 UNAUTHORIZED
    const gSkip = await g('/api/profile/skip', 'POST');
    assert.equal(gSkip.status, 401);
    assert.equal(gSkip.data.code, 'UNAUTHORIZED');

    // BVA min & max valid boundaries
    const minOk = await g('/api/profile', 'PUT', { height: 145, weight: 40, bust: 65, waist: 50, hip: 70, tone: 0, gender: 'invalid', style: 'bad', faceShape: 'bad' });
    assert.equal(minOk.status, 200);
    assert.equal(minOk.data.profile.gender, '', 'optional invalid gender normalized to empty string');
    assert.equal(minOk.data.profileVersion, 1);

    const maxOk = await g('/api/profile', 'PUT', { height: 190, weight: 100, bust: 135, waist: 125, hip: 145, tone: 5 });
    assert.equal(maxOk.status, 200);
    assert.equal(maxOk.data.profileVersion, 2);

    // Same values -> profileVersion unchanged
    const sameOk = await g('/api/profile', 'PUT', { height: 190, weight: 100, bust: 135, waist: 125, hip: 145, tone: 5 });
    assert.equal(sameOk.status, 200);
    assert.equal(sameOk.data.profileVersion, 2);

    // O2 BVA: all out-of-range & non-integer boundaries -> 422 INVALID_PROFILE
    const invalidCases = [
      ['height=144', { height: 144 }],
      ['height=191', { height: 191 }],
      ['height=165.5 (float)', { height: 165.5 }],
      ['weight=39', { weight: 39 }],
      ['weight=101', { weight: 101 }],
      ['bust=64', { bust: 64 }],
      ['bust=136', { bust: 136 }],
      ['waist=49', { waist: 49 }],
      ['waist=126', { waist: 126 }],
      ['hip=69', { hip: 69 }],
      ['hip=146', { hip: 146 }],
      ['tone=-1', { tone: -1 }],
      ['tone=6', { tone: 6 }],
    ];
    for (const [label, patch] of invalidCases) {
      const r = await g('/api/profile', 'PUT', { ...VALID_PROFILE, ...patch });
      assert.equal(r.status, 422, `UC-08 ${label} must return 422`);
      assert.equal(r.data.code, 'INVALID_PROFILE');
    }

    // O1: Member skip onboarding -> 200 & profileSetupPending=false
    const m = createClient(app.origin);
    await m('/api/auth/register', 'POST', { name: 'Skip User', email: 'skip-uc08@test.com', password: 'Password123!' });
    const skipped = await m('/api/profile/skip', 'POST');
    assert.equal(skipped.status, 200);
    assert.equal(skipped.data.profileSetupPending, false);
  });

  // =========================================================================
  // UC-09: Sổ địa chỉ nhận hàng (GET/PUT /api/addresses)
  // Output EP: O1=200 GET/PUT | O2=200 mảng rỗng/chuẩn hóa isDefault | O3=422 INVALID_ADDRESS
  // BVA: số lượng (0, 1, 10, 11), fullName (1,2,80,81), phone (7,8,20,21), address (4,5,240,241)
  // =========================================================================
  await t.test('UC-09 [BVA + Output-EP]: GET/PUT /api/addresses — biên số lượng & độ dài các trường', async () => {
    const c = createClient(app.origin);

    // BVA count=0 (empty clears)
    assert.equal((await c('/api/addresses', 'PUT', { addresses: [] })).status, 200);

    // BVA count=10 (max) -> 200 & multi isDefault normalized to 1
    const ten = Array.from({ length: 10 }, (_, i) => ({ ...VALID_ADDR, id: `a${i}`, isDefault: true }));
    const r10 = await c('/api/addresses', 'PUT', { addresses: ten });
    assert.equal(r10.status, 200);
    assert.equal(r10.data.addresses.length, 10);
    assert.equal(r10.data.addresses.filter(a => a.isDefault).length, 1);

    // BVA count=11 (max+1) -> 422 INVALID_ADDRESS
    const eleven = Array.from({ length: 11 }, (_, i) => ({ ...VALID_ADDR, id: `a${i}` }));
    const r11 = await c('/api/addresses', 'PUT', { addresses: eleven });
    assert.equal(r11.status, 422);
    assert.equal(r11.data.code, 'INVALID_ADDRESS');

    // BVA min valid: fullName=2, phone=8, address=5
    const rMin = await c('/api/addresses', 'PUT', {
      addresses: [{ fullName: 'An', phone: '09012345', address: '12345', isDefault: false }],
    });
    assert.equal(rMin.status, 200);
    assert.equal(rMin.data.addresses[0].isDefault, true, '0 defaults auto-normalized to first item');

    // BVA min-1 invalid -> 422
    for (const [label, patch] of [
      ['fullName=1 (min-1)', { fullName: 'A' }],
      ['phone=7 (min-1)', { phone: '0901234' }],
      ['address=4 (min-1)', { address: '1234' }],
    ]) {
      const r = await c('/api/addresses', 'PUT', { addresses: [{ ...VALID_ADDR, ...patch }] });
      assert.equal(r.status, 422, `UC-09 ${label}`);
      assert.equal(r.data.code, 'INVALID_ADDRESS');
    }

    // BVA max+1: SRS UC-09 quy định fullName (2–80), phone (8–20), address (5–240)
    for (const [label, patch] of [
      ['fullName=81 (max+1)', { fullName: 'A'.repeat(81) }],
      ['phone=21 (max+1)', { phone: '0'.repeat(21) }],
      ['address=241 (max+1)', { address: 'X'.repeat(241) }],
    ]) {
      const r = await c('/api/addresses', 'PUT', { addresses: [{ ...VALID_ADDR, ...patch }] });
      assert.equal(r.status, 422, `BUG CHECK UC-09 ${label}: SRS quy định biên trên nhưng hệ thống có thể đang âm thầm cắt chuỗi thay vì báo 422`);
      assert.equal(r.data.code, 'INVALID_ADDRESS');
    }
  });
});

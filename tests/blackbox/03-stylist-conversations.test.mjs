import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, createClient } from './_helpers.mjs';

test('Nhóm 3 (UC-19 -> UC-23): Kiểm thử Hộp đen — Phân hoạch tương đương theo đầu ra (EP) & Giá trị biên (BVA)', async t => {
  const prevKey = process.env.LLM_API_KEY;
  const prevGem = process.env.GEMINI_API_KEY;
  delete process.env.LLM_API_KEY;
  delete process.env.GEMINI_API_KEY;
  t.after(() => {
    if (prevKey !== undefined) process.env.LLM_API_KEY = prevKey;
    if (prevGem !== undefined) process.env.GEMINI_API_KEY = prevGem;
  });

  const app = await startTestServer({ demo: true });
  t.after(app.close);

  // =========================================================================
  // UC-19: Chat AI Stylist (POST /api/chat, /api/chat/stream)
  // Output EP: O1=200 Sync | O2=200 SSE stream | O3=422 INVALID_MESSAGE | O4=429 RATE_LIMIT (21st/60s)
  // BVA: message length 0 (422), 1 (200), 500 (200), 501 (422); rate-limit 20 (200) vs 21 (429)
  // =========================================================================
  await t.test('UC-19 [BVA + Output-EP]: /api/chat & /api/chat/stream — biên độ dài tin nhắn & rate-limit', async () => {
    const c = createClient(app.origin);

    // BVA message length: 0 (min-1), whitespace-only, 501 (max+1) -> 422 INVALID_MESSAGE
    for (const [label, message] of [['empty (0)', ''], ['spaces', '   '], ['501 chars (max+1)', 'a'.repeat(501)]]) {
      const r = await c('/api/chat', 'POST', { message });
      assert.equal(r.status, 422, `UC-19 ${label}`);
      assert.equal(r.data.code, 'INVALID_MESSAGE');
    }

    // BVA message length: 1 (min) & 500 (max) -> 200 OK
    const rMin = await c('/api/chat', 'POST', { message: 'a' });
    assert.equal(rMin.status, 200);
    assert.ok(rMin.data.reply?.text || rMin.data.messages?.length >= 2);

    const rMax = await c('/api/chat', 'POST', { message: 'x'.repeat(500) });
    assert.equal(rMax.status, 200);

    // O2: SSE stream -> 200 text/event-stream containing status, delta, done
    const sse = await c('/api/chat/stream', 'POST', { message: 'Gợi ý áo đi làm' });
    assert.equal(sse.status, 200);
    assert.ok(sse.headers.get('content-type')?.includes('text/event-stream'));
    assert.ok(sse.data.includes('event: done'));

    // O4 BVA: Rate limit 20/60s -> 21st returns 429 RATE_LIMIT
    const rl = createClient(app.origin);
    for (let i = 1; i <= 20; i++) {
      const r = await rl('/api/chat', 'POST', { message: `tin ${i}` });
      assert.equal(r.status, 200, `message #${i} within limit 20 must succeed`);
    }
    const r21 = await rl('/api/chat', 'POST', { message: 'tin 21' });
    assert.equal(r21.status, 429, '21st message within 60s must return 429');
    assert.equal(r21.data.code, 'RATE_LIMIT');
  });

  // =========================================================================
  // UC-20, UC-21, UC-22: Tạo mới, chuyển đổi, xem, làm mới & xóa hội thoại
  // Output EP: O1=200 GET list/detail | O2=201 create (tối đa 10, tái sử dụng trống)
  //            O3=200 activate | O4=200 reset/delete | O5=404 NOT_FOUND
  // BVA: giới hạn tối đa 10 hội thoại (tạo cái thứ 11 vẫn giữ <= 10)
  // =========================================================================
  await t.test('UC-20, UC-21, UC-22 [BVA + Output-EP]: Vòng đời hội thoại & biên tối đa 10 thread', async () => {
    const c = createClient(app.origin);

    // UC-21: Auto-init 1 default conversation
    const init = await c('/api/conversations');
    assert.equal(init.status, 200);
    assert.equal(init.data.conversations.length, 1);
    const firstId = init.data.activeConversationId;

    // UC-20 A1: Creating when active is already empty reuses same empty thread
    const reused = await c('/api/conversations', 'POST');
    assert.equal(reused.status, 201);
    assert.equal(reused.data.conversationId, firstId);

    // UC-20 BVA: Create 11 non-empty threads -> list capped at 10
    const createdIds = [firstId];
    for (let i = 0; i < 10; i++) {
      await c('/api/chat', 'POST', { message: `Chủ đề ${i}` });
      const next = await c('/api/conversations', 'POST');
      assert.equal(next.status, 201);
      createdIds.push(next.data.conversationId);
    }
    const after11 = await c('/api/conversations');
    assert.equal(after11.data.conversations.length, 10, 'UC-20 max 10 conversations');

    // UC-20 activate valid vs 404
    const targetId = after11.data.conversations[1].id;
    assert.equal((await c(`/api/conversations/${targetId}/activate`, 'POST')).status, 200);
    assert.equal((await c('/api/conversations/khong-ton-tai/activate', 'POST')).status, 404);

    // UC-21 detail valid vs 404
    assert.equal((await c(`/api/conversations/${targetId}`)).status, 200);
    assert.equal((await c('/api/conversations/khong-ton-tai')).status, 404);

    // UC-22: Reset active without remove=1 (keeps id, clears messages)
    const reset = await c(`/api/conversations/${targetId}`, 'DELETE');
    assert.equal(reset.status, 200);
    assert.equal(reset.data.conversationId, targetId);
    assert.deepEqual(reset.data.messages, []);

    // UC-22 A1: Delete with ?remove=1 removes thread; 404 for unknown
    const removed = await c(`/api/conversations/${targetId}?remove=1`, 'DELETE');
    assert.equal(removed.status, 200);
    assert.equal(removed.data.deletedId, targetId);
    assert.equal((await c('/api/conversations/khong-ton-tai', 'DELETE')).status, 404);
  });

  // =========================================================================
  // UC-23: Kiểm tra xung đột & sắp xếp phối lớp (POST /api/stylist/validate-outfit)
  // Output EP: O1=200 hợp lệ không xung đột | O2=200 có xung đột + notifications | O3=422 INVALID_OUTFIT
  // =========================================================================
  await t.test('UC-23 [Output-EP]: POST /api/stylist/validate-outfit', async () => {
    const c = createClient(app.origin);
    const prods = (await c('/api/products?gender=all&limit=50')).data.items;
    const top = prods.find(p => p.category === 'tops' && p.cut !== 'blazer');
    const bottom = prods.find(p => p.category === 'bottoms');
    const dress = prods.find(p => p.category === 'dresses');

    // O3: Empty, non-array, unknown IDs -> 422 INVALID_OUTFIT
    for (const payload of [{ productIds: [] }, { productIds: 'not-array' }, { productIds: ['unknown-id-1'] }]) {
      const r = await c('/api/stylist/validate-outfit', 'POST', payload);
      assert.equal(r.status, 422);
      assert.equal(r.data.code, 'INVALID_OUTFIT');
    }

    // O1: Valid layered outfit (top + bottom) -> sorted bottom -> top + combo 5%
    const ok = await c('/api/stylist/validate-outfit', 'POST', { productIds: [top.id, bottom.id] });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.data.orderedItems.map(i => i.slot), ['bottom', 'top']);
    assert.equal(ok.data.notifications.length, 0);
    assert.equal(ok.data.pricing.comboApplied, true);

    // O2: Conflict (top + bottom then dress) -> 200 with notifications & dress replaces top/bottom
    const conflict = await c('/api/stylist/validate-outfit', 'POST', { productIds: [top.id, bottom.id, dress.id] });
    assert.equal(conflict.status, 200);
    assert.ok(conflict.data.notifications.length >= 1);
    assert.deepEqual(conflict.data.orderedItems.map(i => i.slot), ['dress']);
  });
});

import { byId, products } from '../../../data/catalog.mjs';
import { calculateComboPricing, fitSize, occasionNames } from '../../../shared/contracts/index.mjs';
import { digest, fail, uuid } from '../platform/store.mjs';
import { answer, detectPronouns, ranked, resolveEffectiveProfile } from '../modules/stylist/rules.mjs';
import { assistWithLlm } from '../modules/stylist/llm.mjs';

const SLOT_ORDER = { bottom: 1, top: 2, dress: 3, outer: 4 };
const MAX_CONVERSATIONS = 10;

function makeTitle(messages = []) {
  const firstUser = messages.find(m => m.role === 'user')?.text?.trim();
  if (!firstUser) return 'Đoạn chat mới';
  return firstUser.length > 36 ? firstUser.slice(0, 35) + '…' : firstUser;
}

function ensureConversations(state) {
  const stamp = new Date().toISOString();
  if (!Array.isArray(state.conversations) || state.conversations.length === 0) {
    state.conversations = [{
      id: state.conversationId || uuid(),
      title: makeTitle(state.messages),
      updatedAt: state.messages?.at(-1)?.createdAt || stamp,
      messages: Array.isArray(state.messages) ? state.messages : [],
      ...(state.chatPronouns ? { chatPronouns: state.chatPronouns } : {}),
    }];
  }
  let active = state.conversations.find(c => c.id === state.conversationId);
  if (!active) {
    active = state.conversations[0];
    state.conversationId = active.id;
  }
  // Keep legacy fields synced with active conversation (including post-login guest merges)
  if (Array.isArray(state.messages) && state.messages.length > (active.messages?.length || 0)) {
    active.messages = state.messages;
    active.title = makeTitle(active.messages);
  }
  state.messages = active.messages || [];
  if (active.chatPronouns) state.chatPronouns = active.chatPronouns;
  return active;
}

function summarizeConversations(state) {
  ensureConversations(state);
  return state.conversations.map(c => ({
    id: c.id,
    title: c.title || makeTitle(c.messages),
    updatedAt: c.updatedAt || c.messages?.at(-1)?.createdAt || '',
    messageCount: Array.isArray(c.messages) ? c.messages.length : 0,
  }));
}

function writeSse(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function validateAndOrderOutfit(productIds) {
  const slots = { top: null, bottom: null, outer: null, dress: null };
  const notifications = [];

  for (const id of productIds) {
    const prod = byId.get(id);
    if (!prod) continue;
    const isOuter = prod.cut === 'blazer';
    const slot = isOuter ? 'outer' : (prod.category === 'bottoms' ? 'bottom' : (prod.category === 'dresses' ? 'dress' : 'top'));
    const layer_level = isOuter ? 2 : 1;
    const entry = {
      id: prod.id,
      name: prod.name,
      category: prod.category,
      cut: prod.cut || '',
      price: prod.price,
      slot,
      layer_level,
      garmentImage: prod.garmentImage,
    };

    if (slot === 'dress') {
      if (slots.top || slots.bottom) notifications.push(`Đầm ${prod.name} đã thay thế áo và quần hiện tại.`);
      if (slots.dress) notifications.push(`Đã thay thế ${slots.dress.name} bằng ${prod.name}.`);
      slots.top = null;
      slots.bottom = null;
      slots.dress = entry;
    } else if (slot === 'top' || slot === 'bottom') {
      if (slots.dress) {
        notifications.push(`Đã bỏ ${slots.dress.name} để phối cùng ${prod.name}.`);
        slots.dress = null;
      }
      if (slots[slot]) notifications.push(`Đã thay thế ${slots[slot].name} bằng ${prod.name}.`);
      slots[slot] = entry;
    } else {
      if (slots.outer) notifications.push(`Đã thay thế ${slots.outer.name} bằng ${prod.name}.`);
      slots.outer = entry;
    }
  }

  const orderedItems = Object.values(slots)
    .filter(Boolean)
    .sort((a, b) => (a.layer_level - b.layer_level) || ((SLOT_ORDER[a.slot] || 9) - (SLOT_ORDER[b.slot] || 9)));

  return { orderedItems, notifications, pricing: calculateComboPricing(orderedItems) };
}

/**
 * Service 03: AI Stylist, Conversation & Layering (Hoàng Lâm Tùng)
 */
export async function handleStylistRoutes(ctx) {
  const { req, res, m, p, params, s, store, state, body, json, rate, chatBusy } = ctx;
  const { get } = store;

  if (p === '/api/conversations' && m === 'GET') {
    const current = await state();
    const conversations = summarizeConversations(current);
    json(res, { activeConversationId: current.conversationId, conversations });
    return true;
  }

  if (p === '/api/conversations' && m === 'POST') {
    if (chatBusy.has(s.owner)) throw fail(409, 'CHAT_BUSY', 'Stylist đang trả lời.');
    const current = await state();
    ensureConversations(current);
    const existingEmpty = current.conversations.find(c => !c.messages || c.messages.length === 0);
    let target;
    if (existingEmpty) {
      target = existingEmpty;
      target.updatedAt = new Date().toISOString();
    } else {
      target = {
        id: uuid(),
        title: 'Đoạn chat mới',
        updatedAt: new Date().toISOString(),
        messages: [],
      };
      current.conversations = [target, ...current.conversations].slice(0, MAX_CONVERSATIONS);
    }
    current.conversationId = target.id;
    current.messages = target.messages;
    delete current.chatPronouns;
    await store.put(s.owner, current);
    json(res, { conversationId: target.id, messages: [], conversations: summarizeConversations(current) }, 201);
    return true;
  }

  if (p.startsWith('/api/conversations/') && p.endsWith('/activate') && m === 'POST') {
    if (chatBusy.has(s.owner)) throw fail(409, 'CHAT_BUSY', 'Stylist đang trả lời.');
    const id = p.split('/').at(-2);
    const current = await state();
    ensureConversations(current);
    const target = current.conversations.find(c => c.id === id);
    if (!target) throw fail(404, 'NOT_FOUND', 'Không tìm thấy hội thoại.');
    current.conversationId = target.id;
    current.messages = target.messages || [];
    if (target.chatPronouns) current.chatPronouns = target.chatPronouns;
    else delete current.chatPronouns;
    await store.put(s.owner, current);
    json(res, { conversationId: target.id, messages: current.messages, conversations: summarizeConversations(current) });
    return true;
  }

  if (p.startsWith('/api/conversations/') && m === 'GET') {
    const id = p.split('/').at(-1);
    const current = await state();
    ensureConversations(current);
    const target = current.conversations.find(c => c.id === id);
    if (!target) throw fail(404, 'NOT_FOUND', 'Không tìm thấy hội thoại.');
    json(res, { conversationId: target.id, messages: target.messages || [] });
    return true;
  }

  if (p.startsWith('/api/conversations/') && m === 'DELETE') {
    const id = p.split('/').at(-1);
    const current = await state();
    ensureConversations(current);
    const idx = current.conversations.findIndex(c => c.id === id);
    if (idx < 0) throw fail(404, 'NOT_FOUND', 'Không tìm thấy hội thoại.');
    if (chatBusy.has(s.owner)) throw fail(409, 'CHAT_BUSY', 'Stylist đang trả lời.');

    const removeThread = params?.remove === '1' || current.conversationId !== id;
    if (!removeThread) {
      current.conversations[idx].messages = [];
      current.conversations[idx].title = 'Đoạn chat mới';
      current.conversations[idx].updatedAt = new Date().toISOString();
      delete current.conversations[idx].chatPronouns;
      current.messages = [];
      delete current.chatPronouns;
      await store.put(s.owner, current);
      json(res, { conversationId: current.conversationId, messages: [], conversations: summarizeConversations(current) });
      return true;
    }

    current.conversations.splice(idx, 1);
    if (current.conversations.length === 0) {
      current.conversations.push({
        id: uuid(),
        title: 'Đoạn chat mới',
        updatedAt: new Date().toISOString(),
        messages: [],
      });
    }
    if (current.conversationId === id) {
      const next = current.conversations[0];
      current.conversationId = next.id;
      current.messages = next.messages || [];
      if (next.chatPronouns) current.chatPronouns = next.chatPronouns;
      else delete current.chatPronouns;
    }
    await store.put(s.owner, current);
    json(res, {
      conversationId: current.conversationId,
      messages: current.messages,
      deletedId: id,
      conversations: summarizeConversations(current),
    });
    return true;
  }

  if (p === '/api/stylist/validate-outfit' && m === 'POST') {
    const d = await body(req);
    if (!Array.isArray(d.productIds) || d.productIds.length === 0) {
      throw fail(422, 'INVALID_OUTFIT', 'Cần cung cấp danh sách productIds hợp lệ.');
    }
    const result = validateAndOrderOutfit(d.productIds);
    if (result.orderedItems.length === 0) {
      throw fail(422, 'INVALID_OUTFIT', 'Không tìm thấy sản phẩm hợp lệ trong danh mục.');
    }
    json(res, result);
    return true;
  }

  async function executeChatTurn(d, message, onDelta = null) {
    const [current, stockMap] = await Promise.all([state(), store.getStockMap()]);
    ensureConversations(current);
    const product = byId.get(d.productId);
    const liveCatalog = products.map(item => {
      const liveStock = stockMap.get(item.id);
      return liveStock ? { ...item, stock: liveStock } : item;
    });
    const liveById = new Map(liveCatalog.map(item => [item.id, item]));
    const page = d.page === 'fitting' ? 'fitting' : 'shop';
    const nextPronouns = detectPronouns(message);
    const activePronouns = nextPronouns || current.chatPronouns || { bot: 'mình', user: 'bạn' };
    const fittingItems = Array.isArray(d.outfitIds) ? d.outfitIds.filter(id => typeof id === 'string').slice(0, 6) : [];

    const fallback = answer(message, current.profile, product, current.messages, stockMap, activePronouns);
    const effectiveProfile = resolveEffectiveProfile(current.profile, message, current.messages);
    const rankedReasonById = new Map(
      ranked({ q: message }, effectiveProfile, true, stockMap).results.map(r => [
        r.productId,
        r.reasons.find(reason => !reason.startsWith('Tham khảo size')) || '',
      ])
    );
    const fallbackReasonById = new Map(
      (fallback.cards || []).map(r => [
        r.productId,
        (r.reasons || []).find(reason => !reason.startsWith('Tham khảo size')) || '',
      ])
    );
    const pickReason = prod =>
      fallbackReasonById.get(prod.id)
      || rankedReasonById.get(prod.id)
      || prod.badge
      || occasionNames[prod.occasions?.[0]]
      || '';
    let streamedChunks = false;
    const llmResult = await assistWithLlm({
      message,
      history: current.messages,
      profile: effectiveProfile,
      page,
      current: product ? liveById.get(product.id) || product : null,
      catalog: liveCatalog,
      fallback,
      cart: current.cart,
      pronouns: activePronouns,
      fittingItems,
      onDelta: typeof onDelta === 'function'
        ? chunk => {
            if (!chunk) return;
            streamedChunks = true;
            onDelta(chunk);
          }
        : null,
    });

    let assistantText;
    let cards;
    if (llmResult) {
      assistantText = llmResult.text;
      cards = Array.isArray(llmResult.productIds)
        ? llmResult.productIds
          .map(id => liveById.get(id))
          .filter(prod => prod && Object.values(prod.stock || {}).some(qty => Number(qty) > 0))
          .slice(0, 3)
          .map(prod => ({
            productId: prod.id,
            recommendedSize: fitSize(prod, effectiveProfile),
            reason: pickReason(prod),
          }))
        : fallback.cards.map(r => ({
            productId: r.productId,
            recommendedSize: r.recommendedSize,
            reason: pickReason(r.product),
          }));
    } else {
      assistantText = fallback.text;
      cards = fallback.cards.map(r => ({
        productId: r.productId,
        recommendedSize: r.recommendedSize,
        reason: pickReason(r.product),
      }));
    }

    if (typeof onDelta === 'function' && !streamedChunks && assistantText) {
      onDelta(assistantText);
    }

    if (!(await get('SELECT token FROM sessions WHERE token=?', digest(s.token)))) {
      throw fail(409, 'SESSION_CHANGED', 'Phiên đã thay đổi.');
    }
    const latest = await state(), stamp = new Date().toISOString();
    const activeConv = ensureConversations(latest);
    if (nextPronouns) {
      latest.chatPronouns = nextPronouns;
      activeConv.chatPronouns = nextPronouns;
    }
    const updatedMessages = [
      ...activeConv.messages,
      { id: uuid(), role: 'user', text: message, createdAt: stamp },
      {
        id: uuid(),
        role: 'assistant',
        text: assistantText,
        cards,
        createdAt: stamp,
      },
    ].slice(-40);
    activeConv.messages = updatedMessages;
    activeConv.title = makeTitle(updatedMessages);
    activeConv.updatedAt = stamp;
    latest.messages = updatedMessages;
    await store.put(s.owner, latest);
    return {
      conversationId: latest.conversationId,
      messages: latest.messages,
      conversations: summarizeConversations(latest),
    };
  }

  if ((p === '/api/chat' || p === '/api/chat/stream') && m === 'POST') {
    const isStream = p === '/api/chat/stream';
    const d = await body(req);
    const message = typeof d.message === 'string' ? d.message.trim() : '';
    if (!message || message.length > 500) throw fail(422, 'INVALID_MESSAGE', 'Nhập câu hỏi từ 1 đến 500 ký tự.');
    if (chatBusy.has(s.owner)) throw fail(409, 'CHAT_BUSY', 'Stylist đang trả lời.');
    rate('chat:' + s.owner, 20, 60000);
    chatBusy.add(s.owner);
    try {
      if (!isStream) {
        const result = await executeChatTurn(d, message);
        json(res, result);
        return true;
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });
      writeSse(res, 'status', { text: 'Đang kết nối AI Stylist…' });
      try {
        const result = await executeChatTurn(d, message, delta => writeSse(res, 'delta', { delta }));
        writeSse(res, 'done', result);
      } catch (err) {
        writeSse(res, 'error', {
          code: err?.code || 'INTERNAL',
          message: err?.status ? err.message : 'Có lỗi xảy ra. Vui lòng thử lại.',
        });
      } finally {
        if (!res.writableEnded) res.end();
      }
      return true;
    } finally {
      chatBusy.delete(s.owner);
    }
  }

  return false;
}

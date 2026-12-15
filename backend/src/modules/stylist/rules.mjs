import { products } from '../../../../data/catalog.mjs';
import { bodyShape, calculateComboPricing, categoryNames, fitSize, money, occasionNames, skinGroup, tones } from '../../../../shared/contracts/index.mjs';

export const normalize = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g,'d').replace(/[^a-z0-9.,]+/g,' ').trim();
const find = (q, pattern) => pattern.test(q);

function parseVnd(numStr, unit) {
  if (!numStr) return null;
  const u = normalize(unit || '');
  const isScaled = ['trieu', 'tr', 'nghin', 'ngan', 'k'].includes(u);
  const num = isScaled
    ? Number(String(numStr).replace(',', '.'))
    : Number(String(numStr).replace(/[.,]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;
  const mult = ['trieu', 'tr'].includes(u) ? 1000000 : ['nghin', 'ngan', 'k'].includes(u) ? 1000 : 1;
  return Math.round(num * mult);
}

export function parseIntent(text) {
  const rawLower = String(text ?? '').toLowerCase();
  const q = normalize(text);
  
  // Phân loại danh mục chính xác theo ngữ cảnh tiếng Việt ("quần áo" là đồ nói chung, không ép thành bottoms)
  const qCat = q.replace(/\bquan ao\b/g, ' ');
  const hasChanVay = find(qCat, /\b(chan vay|skirt)\b/);
  const hasBottom = find(qCat, /\b(quan|jeans|shorts|trouser|pants|kaki|ong loe|ong rong|ong dung)\b/) || hasChanVay;
  // Lưu ý: 'váy' đi kèm dự tiệc, dài, liền, midi hoặc không có chữ 'chân' thường là ĐẦM
  const hasDress = find(qCat, /\b(dam|dress)\b/) || (find(qCat, /\bvay\b/) && !hasChanVay && !find(qCat, /\b(ao|quan)\b/));
  const hasTop = find(qCat, /\b(ao|so mi|blazer|tee|polo|tre vai|ao khoac|ao thun|ao phong|ao len|det kim|sat nach|ba lo)\b/);

  const category = hasDress ? 'dresses' : hasBottom ? 'bottoms' : hasTop ? 'tops' : '';
  const occasion = find(q,/\b(di lam|di hoc|cong so|van phong|hop|phong van|lich su)\b/) ? 'office' : find(q,/\b(du tiec|tiec|cuoi|da hoi|su kien|sang trong)\b/) && !q.includes('cuoi tuan') ? 'formal' : find(q,/\b(dao pho|di choi|cuoi tuan|du lich|cafe|ca phe|hen ho|hang ngay)\b/) ? 'casual' : '';
  const tone = find(q,/\bda (ngam|nau|toi)\b/) ? 'deep' : find(q,/\bda sang\b/) ? 'light' : find(q,/\bda trung tinh\b/) ? 'medium' : '';

  // Nhận diện giới tính chính xác (tránh nhầm "bộ đồ"/"mê"/"vỡ" với "bố"/"mẹ"/"vợ")
  const hasMaleRaw = /(?:^|[\s,.!?])(?:bố|ba ruột|chồng)(?=$|[\s,.!?])/u.test(rawLower);
  const hasFemaleRaw = /(?:^|[\s,.!?])(?:mẹ|vợ)(?=$|[\s,.!?])/u.test(rawLower);
  const hasMaleNorm = (find(q, /\b(?:(?:do|ao|quan|set|phoi|cho|ban|phai|thoi trang|kieu|la|gioi tinh|khach|nguoi)\s*nam|nam gioi|con trai|dan ong|em trai|anh trai|ban trai|nam tinh|cho bo|tang bo|chong)\b/) && !find(q, /\b\d+\s*nam\b/)) || hasMaleRaw;
  const hasFemaleNorm = find(q, /\b(?:(?:do|ao|quan|dam|vay|set|phoi|cho|ban|phai|thoi trang|kieu|la|gioi tinh|khach|nguoi)\s*nu|nu gioi|con gai|phu nu|em gai|chi gai|ban gai|nu tinh|cho me|tang me)\b/) || hasFemaleRaw;
  const gender = hasMaleNorm && !hasFemaleNorm ? 'male' : hasFemaleNorm && !hasMaleNorm ? 'female' : '';
  const rawNoAccent = rawLower.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const rangeMatch = q.match(/\b(?:tu\s+)?(\d+(?:[.,]\d+)?)\s*(trieu|tr|nghin|ngan|k|dong|vnd|d)?\s*(?:den|toi)\s*(\d+(?:[.,]\d+)?)\s*(trieu|tr|nghin|ngan|k|dong|vnd|d)?\b/)
    || rawNoAccent.match(/\b(\d+(?:[.,]\d+)?)\s*(trieu|tr|nghin|ngan|k|dong|vnd|d)?\s*[-~–]\s*(\d+(?:[.,]\d+)?)\s*(trieu|tr|nghin|ngan|k|dong|vnd|d)?\b/);
  let minBudget = null;
  let budget = null;
  if (rangeMatch) {
    const firstUnit = rangeMatch[2] || rangeMatch[4];
    minBudget = parseVnd(rangeMatch[1], firstUnit);
    budget = parseVnd(rangeMatch[3], rangeMatch[4]);
    if (minBudget !== null && budget !== null && minBudget > budget) [minBudget, budget] = [budget, minBudget];
  } else {
    const rawMax = q.match(/\b(?:duoi|toi da|ngan sach|khong qua|tam|khoang)\s+(\d+(?:[.,]\d+)?)\s*(trieu|tr|nghin|ngan|k|dong|vnd|d)?\b/)
      || rawNoAccent.match(/(?:<=|<)\s*(\d+(?:[.,]\d+)?)\s*(trieu|tr|nghin|ngan|k|dong|vnd|d)?/);
    const rawMin = q.match(/\b(?:gia\s+)?(?:tren|lon hon|cao hon|it nhat|toi thieu)\s+(\d+(?:[.,]\d+)?)\s*(trieu|tr|nghin|ngan|k|dong|vnd|d)?\b/)
      || q.match(/\btu\s+(\d+(?:[.,]\d+)?)\s*(trieu|tr|nghin|ngan|k|dong|vnd|d)?\s+tro len\b/)
      || rawNoAccent.match(/(?:>=|>)\s*(\d+(?:[.,]\d+)?)\s*(trieu|tr|nghin|ngan|k|dong|vnd|d)?/);
    budget = rawMax ? parseVnd(rawMax[1], rawMax[2]) : null;
    minBudget = rawMin ? parseVnd(rawMin[1], rawMin[2]) : null;
  }
  const requestedSize = q.match(/\bsize (xs|s|m|l|xl|2xl|3xl)\b/)?.[1]?.toUpperCase();
  const sort = find(q, /\b(re nhat|gia re|tiet kiem|binh dan|gia thap|thap nhat)\b/) ? 'price-asc'
    : find(q, /\b(dat nhat|cao cap|gia cao|cao nhat|sang xin)\b/) ? 'price-desc'
    : find(q, /\b(moi nhat|hang moi|mau moi|moi ve|vua ve)\b/) ? 'newest'
    : '';
  const popular = find(q, /\b(ban chay|pho bien|hot|noi bat|ua chuong|best seller|bestseller)\b/);
  const browse = find(q, /\b(san pham|mau nao|goi y|tu van|xem do|shop co|mua gi|mac gi|ton da|mau gi|co ao|khuon mat|co gi)\b/);
  const heightM = rawNoAccent.match(/\b1\s*m\s*(\d{1,2})\b/) || rawNoAccent.match(/\b1[.,](\d{2})\s*m\b/);
  const heightCm = rawNoAccent.match(/(?:\bcao|\bchieu cao)\s*(\d{3})(?:\s*cm)?\b/) || rawNoAccent.match(/\b(\d{3})\s*cm\b/);
  let height = null;
  if (heightM) {
    const tail = heightM[1].length === 1 ? Number(heightM[1]) * 10 : Number(heightM[1]);
    height = 100 + tail;
  } else if (heightCm) {
    height = Number(heightCm[1]);
  }
  if (height !== null && (height < 140 || height > 200)) height = null;

  const weightMatch = rawNoAccent.match(/(\d{2,3}(?:[.,]\d)?)\s*(?:kg|ky|can)\b/)
    || rawNoAccent.match(/\bnang\s*(\d{2,3}(?:[.,]\d)?)\b/);
  let weight = weightMatch ? Math.round(Number(weightMatch[1].replace(',', '.'))) : null;
  if (weight !== null && (weight < 35 || weight > 140)) weight = null;

  // Nhận diện kiểu dáng (Cut) đa dạng từ khóa
  let cut = '';
  if (find(q, /\b(blazer|ao khoac|khoac ngoai|vest)\b/)) cut = 'blazer';
  else if (find(q, /\b(shirtdress|dam so mi|vay so mi)\b/)) cut = 'shirtDress';
  else if (find(q, /\b(so mi|shirt)\b/)) cut = 'shirt';
  else if (find(q, /\b(ao thun|ao phong|polo|tee|tshirt|t shirt)\b/)) cut = 'tee';
  else if (find(q, /\b(ao len|det kim|knit)\b/)) cut = 'knit';
  else if (find(q, /\b(sat nach|ba lo|tre vai|tank)\b/) || (hasTop && !hasDress && find(q, /\b(hai day|2 day)\b/))) cut = 'tank';
  else if (find(q, /\b(jeans|quan bo|jean)\b/)) cut = 'jeans';
  else if (find(q, /\b(chan vay|skirt)\b/)) cut = 'skirt';
  else if (find(q, /\b(shorts|quan short|quan dui|quan lung)\b/)) cut = 'shorts';
  else if (find(q, /\b(quan tay|quan au|quan suong|quan ong rong|quan ong loe|quan ong dung|quan kaki|ong loe|ong rong|ong dung|kaki|pants|trouser)\b/)) cut = 'pants';
  else if (find(q, /\b(slip|hai day|2 day)\b/)) cut = 'slip';
  else if (find(q, /\b(wrap|vat cheo|dam quan|vay quan)\b/)) cut = 'wrap';
  else if (find(q, /\b(dam midi|vay midi|dam suong|vay suong|dam maxi|vay maxi|dam om|vay om|maxi)\b/)) cut = 'dress';

  const outfit = /\b(phoi|set|nguyen bo)\b/.test(q) && (!category || /\b(phoi do|phoi set|ca set|nguyen bo)\b/.test(q));
  return { q, category, occasion, tone, gender, budget, minBudget, cut, requestedSize, outfit, sort, popular, browse, height, weight, tall: /\b(hack chieu cao|chan dai|thap|nho nguoi)\b/.test(q) };
}

export function resolveEffectiveProfile(profile, message = '', history = []) {
  const userHistory = (Array.isArray(history) ? history : []).filter(m => m.role === 'user');
  const cur = parseIntent(message);
  let histH = null;
  let histW = null;
  for (const m of [...userHistory].reverse()) {
    const parsed = parseIntent(m.text);
    if (histH === null && parsed.height !== null) histH = parsed.height;
    if (histW === null && parsed.weight !== null) histW = parsed.weight;
    if (histH !== null && histW !== null) break;
  }
  const height = cur.height ?? histH ?? (profile?.height ?? null);
  const weight = cur.weight ?? histW ?? (profile?.weight ?? null);
  if (!profile && height === null && weight === null) return null;
  const overridesSavedHw = Boolean(
    (cur.height !== null && cur.height !== profile?.height)
    || (cur.weight !== null && cur.weight !== profile?.weight)
    || (!profile && (height !== null || weight !== null))
  );
  if (overridesSavedHw) {
    return {
      ...(profile || {}),
      height,
      weight,
      bust: null,
      waist: null,
      hip: null,
    };
  }
  return profile ? { ...profile, height, weight } : { height, weight };
}

const stop = new Set('tim toi minh cho ban mot chiec cai dep nao can muon cac nhung loai the nao hay voi hop theo do gia mau ton kien tu van nam nu gai trai me bo vo chong xin chao giup ho xem thu goi mac di khong ko dc duoc co phai them lay em anh chi shop oi ad stylist'.split(' '));
const genericNameWords = new Set('tiet hoa tay dai ngan cao rong dung loe moi phoi ban chay pho bien noi bat co ve ong cap lua det kim tron vuong phang cat'.split(' '));

export function ranked(filters = {}, profile = null, chat = false, stockMap = null) {
  const intent = parseIntent(filters.q);
  const base = filters.category || intent.category, event = filters.occasion || intent.occasion, tone = filters.tone || intent.tone;
  const min = filters.minPrice !== undefined && filters.minPrice !== '' && Number.isFinite(Number(filters.minPrice)) ? Number(filters.minPrice) : intent.minBudget;
  const max = filters.maxPrice !== undefined && filters.maxPrice !== '' && Number.isFinite(Number(filters.maxPrice)) ? Number(filters.maxPrice) : intent.budget;
  const sortBy = filters.sort || intent.sort || '';
  const size = filters.size || intent.requestedSize;
  const structured = Boolean(base || event || tone || intent.gender || min !== null || max !== null || size || intent.outfit || intent.tall || intent.sort || intent.popular);
  const words = intent.q.split(' ').filter(w => w.length > 1 && !stop.has(w));
  
  // Danh mục màu sắc phong phú
  const colors = [
    'trang nga','trang den','da sac','xanh duong','xanh bien','xanh da troi','xanh navy','xanh ngoc','xanh reu','xanh sage','xanh phan','xanh la','xanh cay','hong dat','nau dat','do ruou','tim man','cam dat',
    'den','trang','kem','be','nau','xanh','hong','do','cam','tim','xam'
  ];
  const rawLower = String(filters.q ?? '').toLowerCase()
    .replace(/(^|[\s,.!?])(?:tìm|đồ|đó|độ|đến|bẻ|bé)(?=$|[\s,.!?])/g, '$1');
  const queryNoSkin = normalize(rawLower)
    .replace(/da (nau|ngam|toi|sang|trung tinh)/g, '')
    .replace(/^(?:tim|can tim|muon tim)\b/g, '');
  const color = colors.find(c => new RegExp('(?:^| )'+c+'(?: |$)').test(queryNoSkin));
  const applyColor = color && !/\b(mau nao|mau gi|ton da)\b/.test(intent.q) && !intent.outfit;
  const skin = tone || skinGroup(profile), shape = bodyShape(profile);

  const prefGender = filters.gender || intent.gender || profile?.gender || '';
  const results = products.flatMap(rawProd => {
    const liveStock = stockMap?.get(rawProd.id);
    const p = liveStock ? { ...rawProd, stock: liveStock } : rawProd;
    if (chat && !Object.values(p.stock).some(n => n > 0)) return [];
    if ((prefGender === 'male' || prefGender === 'female') && p.gender !== prefGender && p.gender !== 'unisex') return [];
    if (base && !intent.outfit && p.category !== base) return [];
    if (event && !p.occasions.includes(event)) return [];
    if (tone && !p.tones.includes(tone)) return [];
    if (!intent.outfit && min !== null && p.price < min) return [];
    if (max !== null && p.price > max) return [];
    if (size && !p.stock[size]) return [];
    const applyCut = intent.cut && (!intent.outfit || !base || p.category === base);
    if (applyCut && (intent.cut === 'jeans' ? p.id !== 'blue-jeans' : p.cut !== intent.cut)) return [];

    // So khớp màu sắc linh hoạt
    if (applyColor) {
      const prodColorNorm = normalize(p.color);
      let matchesColor = new RegExp('(?:^| )' + color + '(?: |$)').test(prodColorNorm);
      if (!matchesColor) {
        if (color === 'trang' && prodColorNorm.includes('kem')) matchesColor = true;
        if (color === 'kem' && prodColorNorm.includes('trang nga')) matchesColor = true;
        if (color === 'do' && prodColorNorm.includes('do ruou')) matchesColor = true;
        if (color === 'cam' && prodColorNorm.includes('cam dat')) matchesColor = true;
        if (color === 'tim' && prodColorNorm.includes('tim man')) matchesColor = true;
        if (color === 'nau' && (prodColorNorm.includes('nau dat') || prodColorNorm.includes('nau cacao'))) matchesColor = true;
        if (color === 'xanh' && prodColorNorm.includes('xanh')) matchesColor = true;
        if (['xanh duong','xanh bien','xanh da troi'].includes(color) && /(?:xanh duong|xanh bien|xanh da troi|xanh phan|xanh navy)/.test(prodColorNorm)) matchesColor = true;
        if (['xanh la','xanh cay'].includes(color) && /(?:xanh la|xanh reu|xanh ngoc|xanh sage)/.test(prodColorNorm)) matchesColor = true;
        if (color === 'hong' && prodColorNorm.includes('hong dat')) matchesColor = true;
      }
      if (!matchesColor) return [];
    }

    const name = normalize(p.name + ' ' + p.color + ' ' + (p.badge || ''));
    const searchText = `${name} ${normalize(p.description || '')}`;
    const nameTokens = new Set(name.split(' ').filter(t => t.length >= 3 && !genericNameWords.has(t)));
    const nameHits = words.reduce((n,w) => n + (nameTokens.has(w) ? 1 : 0), 0);
    const hits = words.reduce((n,w) => n + (searchText.includes(w) ? 1 : 0), 0);
    const hasRelevance = structured || intent.cut || applyColor || intent.browse || (chat ? nameHits > 0 : hits > 0);
    if (intent.q && !hasRelevance) return [];

    const reasons = [];
    let affinity = 0;
    const badgeNorm = normalize(p.badge || '');
    if (intent.popular && /(ban chay|pho bien|noi bat)/.test(badgeNorm)) {
      affinity += 8;
      reasons.push(`Mẫu ${p.badge.toLowerCase()}`);
    }
    if (prefGender === 'male' || prefGender === 'female') {
      if (p.gender === prefGender) { affinity += 10; reasons.push(prefGender === 'male' ? 'Ưu tiên đồ nam' : 'Ưu tiên đồ nữ'); }
      else if (p.gender === 'unisex') { affinity += 5; reasons.push('Phom unisex dễ mặc'); }
    }
    if (skin && p.tones.includes(skin)) { affinity += 3; reasons.push('Hợp tông da đã chọn'); }
    if (event) { affinity += 3; reasons.push(occasionNames[event]); }
    const recommendedSize = fitSize(p,profile);
    if (recommendedSize) { affinity += 2; reasons.push(`Tham khảo size ${recommendedSize}`); }
    if (profile?.style === p.form) { affinity += 2; reasons.push('Đúng phong cách yêu thích'); }
    if (shape === 'dáng quả lê' && ['shirt','blazer','skirt'].includes(p.cut)) { affinity++; reasons.push('Đường cắt cân đối tỷ lệ'); }
    const profH = Number(profile?.height);
    const profW = Number(profile?.weight);
    const bmi = profH > 0 && profW > 0 ? profW / ((profH / 100) ** 2) : null;
    if ((intent.tall || (profH > 0 && profH < 158)) && ['pants','skirt','wrap'].includes(p.cut)) {
      affinity += 2;
      reasons.push('Đường dọc tạo cảm giác cao hơn');
    } else if (profH >= 172 && ['dress','pants','blazer','shirt'].includes(p.cut)) {
      affinity += 2;
      reasons.push('Tôn dáng người cao');
    }
    if ((bmi !== null && bmi >= 23.5) || profW >= 68) {
      if (p.form === 'relaxed') { affinity += 2; reasons.push('Phom thoải mái cân đối vóc dáng'); }
      else if (p.form === 'classic') { affinity += 1; reasons.push('Phom gọn gàng tôn dáng'); }
    } else if ((bmi !== null && bmi < 18.5) || (profW > 0 && profW <= 47)) {
      if (['classic', 'relaxed'].includes(p.form)) { affinity += 1; reasons.push('Phom đứng dáng giúp đầy đặn hơn'); }
    }

    return [{
      productId: p.id,
      product: p,
      recommendedSize,
      match: affinity > 0 && reasons.length ? (affinity >= 5 ? 'cao' : 'vừa') : '',
      reasons,
      score: affinity + hits * 5 + (name.includes(intent.q) && intent.q ? 12 : 0)
    }];
  });

  results.sort((a,b) => ({
    'price-asc': a.product.price - b.product.price,
    'price-desc': b.product.price - a.product.price,
    newest: b.product.createdAt.localeCompare(a.product.createdAt)
  }[sortBy] ?? b.score - a.score));

  if (filters.outfit !== false && (intent.outfit || filters.outfit)) {
    const floor = min ?? 0;
    const cap = max ?? Infinity;
    for (const top of results.filter(r => r.product.category === 'tops')) {
      const bottom = results.find(r => r.product.category === 'bottoms' && r.product.price + top.product.price >= floor && r.product.price + top.product.price <= cap);
      if (bottom) return { intent, results: [top,bottom] };
    }
    return { intent, results: results.filter(r => r.product.category === 'dresses' && r.product.price >= floor && r.product.price <= cap).slice(0,1) };
  }

  return { intent, results };
}

export function detectPronouns(text) {
  const q = normalize(text);
  if (!/\b(xung|goi|xung ho|cach xung)\b/.test(q)) return null;
  if (/\b(xung em|goi anh|la anh)\b/.test(q) && /\b(anh|em)\b/.test(q) && !/\bchi\b/.test(q)) {
    return { bot: 'em', user: 'anh' };
  }
  if (/\b(xung em|goi chi|la chi)\b/.test(q) && /\bchi\b/.test(q)) {
    return { bot: 'em', user: 'chị' };
  }
  if (/\b(xung em|goi ban|la ban)\b/.test(q) && /\bem\b/.test(q)) {
    return { bot: 'em', user: 'bạn' };
  }
  if (/\b(xung minh|goi ban|mac dinh)\b/.test(q)) {
    return { bot: 'mình', user: 'bạn' };
  }
  if (/\b(goi toi|la toi|xung shop)\b/.test(q)) {
    return { bot: 'shop', user: 'bạn' };
  }
  return null;
}

export function applyPronouns(text, pronouns) {
  if (!text || !pronouns) return text;
  const bot = pronouns.bot || 'mình';
  const user = pronouns.user || 'bạn';
  if (bot === 'mình' && user === 'bạn') return text;
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  return String(text)
    .replace(/(^|[\s.!?,])Mình(?=$|[\s.!?,])/g, `$1${cap(bot)}`)
    .replace(/(^|[\s.!?,])mình(?=$|[\s.!?,])/g, `$1${bot}`)
    .replace(/(^|[\s.!?,])Bạn(?=$|[\s.!?,])/g, `$1${cap(user)}`)
    .replace(/(^|[\s.!?,])bạn(?=$|[\s.!?,])/g, `$1${user}`);
}

export function answer(message, profile, current, history = [], stockMap = null, pronouns = null) {
  const q = normalize(message);
  const replyWith = (text, cards = []) => ({ text: applyPronouns(text, pronouns), cards });
  const curIntent = parseIntent(message);
  const effectiveProfile = resolveEffectiveProfile(profile, message, history);
  const hasShoppingSignal = Boolean(
    curIntent.category || curIntent.occasion || curIntent.cut || curIntent.budget !== null || curIntent.minBudget !== null || curIntent.outfit || curIntent.tall || curIntent.requestedSize || curIntent.sort || curIntent.popular || curIntent.height !== null || curIntent.weight !== null
  );

  const requestedPronouns = detectPronouns(message);
  if (requestedPronouns && !hasShoppingSignal) {
    const active = requestedPronouns;
    return {
      text: applyPronouns(`Dạ vâng, từ giờ mình sẽ xưng "${active.bot}" và gọi bạn là "${active.user}" nhé! Bạn đang muốn tìm đồ hay phối set cho dịp nào ạ?`, active),
      cards: [],
    };
  }
  if (!hasShoppingSignal && /^(?:xin\s+)?(?:chao|hello|hi|alo|hey)(?:\s+(?:shop|em|anh|chi|ban|ad|stylist|nha|nhe|oi|a|ne|voi)){0,3}[ .!?]*$/.test(q)) {
    return replyWith('Chào bạn! Hôm nay bạn muốn tìm đồ hay phối set đi đâu? Cho mình biết giới tính, dịp mặc hoặc ngân sách nhé.');
  }
  if (!hasShoppingSignal && /^(?:cam on|thank|thanks|ok|oke|okay|tam biet|bye)(?:\s+(?:shop|em|anh|chi|ban|ad|stylist|nhieu|lam|nha|nhe|a|ne)){0,4}[ .!?]*$/.test(q)) {
    return replyWith('Không có chi bạn nhé! Khi nào cần tư vấn phối đồ hoặc thử đồ ảo cứ nhắn lại cho mình.');
  }
  if (/\b(doi tra|bao hanh|giao hang|phi ship|van chuyen|thanh toan|dia chi shop|o dau)\b/.test(q) && !/\b(ao|quan|dam|vay|set|phoi)\b/.test(q)) {
    return replyWith('FORME Studio hỗ trợ giao hàng dự kiến khoảng 3 ngày, thanh toán COD, chuyển khoản VietQR, MoMo hoặc thẻ, và bạn có thể hủy đơn chưa thanh toán ngay trong mục Tài khoản. Bạn cần mình gợi ý thêm mẫu đồ nào không?');
  }

  const userHistory = history.filter(m => m.role === 'user');
  const previous = userHistory.at(-1)?.text || '';
  const lastCardsTurn = [...history].reverse().find(m => m.role === 'assistant' && Array.isArray(m.cards) && m.cards.length > 0);
  const prevCardIds = new Set((lastCardsTurn?.cards || []).map(c => c.productId));
  const wantsAlternative = prevCardIds.size > 0 && /\b(khac|xem them|doi mau|doi mon|them mau|ngoai ra|con mau nao|con gi nua)\b/.test(q);
  const historyGender = [...userHistory].reverse().map(m => parseIntent(m.text).gender).find(Boolean) || '';
  const followup = wantsAlternative || /^((con|the|neu) |duoi |tren |tu |tam |khoang |size |thi sao)/.test(q);
  const effectiveGender = curIntent.gender || historyGender || profile?.gender || '';

  const wantsPairWithCurrent = Boolean(
    current && /\b(phoi|mac voi|hop voi|ket hop)\b/.test(q) && (/\b(nay|dang xem|tren)\b/.test(q) || (!curIntent.category && !curIntent.cut))
  );
  if (wantsPairWithCurrent) {
    const pairCategory = curIntent.category || (current.category === 'tops' ? 'bottoms' : 'tops');
    const pairFilters = {
      q: '',
      outfit: false,
      category: pairCategory,
      occasion: curIntent.occasion || current.occasions?.[0] || '',
      tone: curIntent.tone,
      gender: effectiveGender || (current.gender !== 'unisex' ? current.gender : ''),
      maxPrice: curIntent.budget !== null ? Math.max(0, curIntent.budget - current.price) : '',
    };
    const pairMatches = ranked(pairFilters, effectiveProfile, true, stockMap).results.filter(r =>
      r.productId !== current.id && (current.category !== 'dresses' || r.product.cut === 'blazer')
    );
    const currentResult = ranked({ q: current.name }, effectiveProfile, true, stockMap).results.find(r => r.productId === current.id);
    if (currentResult && pairMatches.length > 0) {
      const pairCards = [currentResult, pairMatches[0]];
      const setPricing = calculateComboPricing(pairCards.map(r => r.product));
      const comboNote = setPricing.comboApplied
        ? ` Tổng niêm yết ${money(setPricing.subtotal)}, ưu đãi combo 5% còn ${money(setPricing.total)}.`
        : '';
      return replyWith(`Với ${current.name}, bạn có thể phối cùng ${pairMatches[0].product.name}.${comboNote}`, pairCards);
    }
  }

  let rankedRes;
  if (followup && previous && (curIntent.category || curIntent.cut || wantsAlternative)) {
    const prevIntent = parseIntent(previous);
    rankedRes = ranked({
      q: curIntent.category || curIntent.cut ? message : previous,
      occasion: curIntent.occasion || prevIntent.occasion,
      tone: curIntent.tone || prevIntent.tone,
      minPrice: curIntent.minBudget ?? prevIntent.minBudget ?? '',
      maxPrice: curIntent.budget ?? prevIntent.budget ?? '',
      gender: effectiveGender,
      sort: curIntent.sort || prevIntent.sort || '',
    }, effectiveProfile, true, stockMap);
  } else {
    const question = followup && previous ? `${previous} ${message}` : message;
    rankedRes = ranked({ q: question, gender: effectiveGender }, effectiveProfile, true, stockMap);
  }
  const { results: rawResults, intent } = rankedRes;
  const altResults = wantsAlternative ? rawResults.filter(r => !prevCardIds.has(r.productId)) : rawResults;
  const results = altResults.length > 0 ? altResults : rawResults;
  const wantSize = /\b(size|kich co|vua khong)\b/.test(q);
  const cards = (wantSize && current && !intent.category && !intent.occasion && intent.budget === null ? ranked({ q: current.name }, effectiveProfile, true, stockMap).results.filter(r => r.productId === current.id) : results).slice(0,3);

  const wantMeasureGuide = /\b(co phai|co can|xet|tinh|dua vao|bang size|so do)\b/.test(q) && /\b(chieu cao|can nang|so do|nguc|eo|hong|size)\b/.test(q) && !intent.occasion && intent.budget === null;
  if (wantMeasureGuide) {
    const currentCard = current ? ranked({ q: current.name }, effectiveProfile, true, stockMap).results.filter(r => r.productId === current.id).slice(0, 1) : [];
    const currentSize = currentCard[0]?.recommendedSize ? ` Với ${current.name}, hồ sơ hiện tại đang gợi ý tham khảo size ${currentCard[0].recommendedSize}.` : '';
    return replyWith(
      `Có bạn nhé: hệ thống dùng chiều cao và cân nặng trong Hồ sơ vóc dáng để đối chiếu bảng size chuẩn (XS–3XL) và gợi ý size phù hợp nhất.${currentSize} Gợi ý size chỉ mang tính tham khảo, nếu phân vân giữa 2 size bạn có thể ưu tiên size lớn hơn.`,
      currentCard,
    );
  }
  if (wantSize && !effectiveProfile) return replyWith('Bạn cập nhật số đo chiều cao và cân nặng trong Hồ sơ vóc dáng nhé. Mình sẽ đối chiếu bảng size của từng món, và bạn vẫn có thể tự chọn size khi thêm vào giỏ.', cards);
  if (!cards.length) {
    const hasQueryIntent = Boolean(
      intent.category || intent.occasion || intent.tone || intent.gender || intent.budget !== null || intent.minBudget !== null || intent.cut || intent.requestedSize || intent.outfit || intent.tall || intent.sort || intent.popular || intent.browse || intent.height !== null || intent.weight !== null || wantSize
    );
    if (!hasQueryIntent) {
      return replyWith('Mình chưa hiểu rõ câu hỏi này hoặc nội dung nằm ngoài phạm vi tư vấn thời trang của FORME Studio nên mình không biết câu trả lời chính xác. Bạn có thể cho mình biết loại trang phục (áo, quần, đầm), dịp mặc hoặc tầm giá bạn đang tìm không?', []);
    }
    return replyWith('Mình chưa tìm được món đáp ứng các tiêu chí này. Bạn muốn đổi ngân sách, loại trang phục hay dịp mặc?', []);
  }
  const hasInlineHw = curIntent.height !== null || curIntent.weight !== null;
  const hwNote = hasInlineHw
    ? `theo chiều cao ${effectiveProfile?.height ? `${effectiveProfile.height} cm` : ''}${effectiveProfile?.height && effectiveProfile?.weight ? ' và ' : ''}${effectiveProfile?.weight ? `cân nặng ${effectiveProfile.weight} kg` : ''}`
    : 'theo số đo đã lưu';
  if (wantSize) return replyWith(cards.map(r=>r.recommendedSize ? `${r.product.name}: tham khảo size ${r.recommendedSize} ${hwNote}.` : `${r.product.name}: chưa có size phù hợp còn hàng theo bảng mẫu.`).join(' '), cards);
  const setPricing = intent.outfit && cards.length > 1 ? calculateComboPricing(cards.map(r => r.product)) : null;
  const setup = setPricing
    ? (setPricing.comboApplied
      ? `Phối ${cards[0].product.name} với ${cards[1].product.name}. Tổng niêm yết ${money(setPricing.subtotal)}, ưu đãi combo 5% còn ${money(setPricing.total)}.`
      : `Phối ${cards[0].product.name} với ${cards[1].product.name}. Tổng hai món là ${money(setPricing.total)}.`) :
    intent.outfit ? `Bạn có thể chọn ${cards[0].product.name} làm trang phục một món cho dịp này.` :
    `Mình chọn ${cards.map(r=>r.product.name).join(', ')}${intent.occasion ? ` cho dịp ${occasionNames[intent.occasion].toLowerCase()}` : ''}.`;
  const advice = /\b(mau nao|mau gi|ton da)\b/.test(q) && profile ? ` Với tông ${tones[profile.tone].name.toLowerCase()}, thử ${cards[0].product.color.toLowerCase()} để tạo điểm nhấn.` :
    intent.tall ? ' Cạp cao và đường dọc có thể tạo cảm giác chân dài hơn.' : ` ${cards[0].product.description}`;
  const neck = profile?.faceShape && /\b(co ao|khuon mat|co gi)\b/.test(q) ? (['round','square'].includes(profile.faceShape) ? ' Bạn có thể thử cổ chữ V hoặc cổ mở.' : ' Bạn có thể thử cổ vuông hoặc cổ tròn theo sở thích.') : '';
  return replyWith(setup+advice+neck, cards);
}

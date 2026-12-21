export const tones = [
  { name: 'Sáng hồng', color: '#f3c8b1', group: 'light' }, { name: 'Sáng ấm', color: '#eab99a', group: 'light' },
  { name: 'Trung tính', color: '#ce9673', group: 'medium' }, { name: 'Nâu mật', color: '#b57951', group: 'medium' },
  { name: 'Nâu ấm', color: '#965a3a', group: 'deep' }, { name: 'Nâu sâu', color: '#70432e', group: 'deep' },
];
export const measurements = {
  height: ['Chiều cao', 145, 190, 'cm'], weight: ['Cân nặng', 40, 100, 'kg'],
  bust: ['Vòng ngực', 65, 135, 'cm'], waist: ['Vòng eo', 50, 125, 'cm'], hip: ['Vòng hông', 70, 145, 'cm'],
};
export const sizeGuide = {
  XS:    { height: '148 – 155 cm', weight: '40 – 45 kg' },
  S:     { height: '153 – 160 cm', weight: '45 – 50 kg' },
  M:     { height: '158 – 165 cm', weight: '50 – 56 kg' },
  L:     { height: '163 – 170 cm', weight: '56 – 63 kg' },
  XL:    { height: '168 – 176 cm', weight: '63 – 72 kg' },
  '2XL': { height: '173 – 182 cm', weight: '72 – 82 kg' },
  '3XL': { height: '178 – 188 cm', weight: '82 – 94 kg' },
};
export const sampleProfile = { height: 165, weight: 54, bust: 86, waist: 69, hip: 93, tone: 2, gender: '', style: '', faceShape: '' };
export const genders = { female: 'Nữ', male: 'Nam', unisex: 'Cả hai' };
export const categoryNames = { tops: 'Áo', bottoms: 'Quần & váy', dresses: 'Đầm liền' };
export const occasionNames = { office: 'Đi làm', casual: 'Dạo phố', formal: 'Dự tiệc' };
export const styles = { minimal: 'Tối giản', classic: 'Thanh lịch', relaxed: 'Thoải mái' };
export const faceShapes = { oval: 'Trái xoan', round: 'Tròn', square: 'Vuông', heart: 'Trái tim' };
export const COMBO_DISCOUNT_RATE = 0.05;

export const INTERNAL_ROLES = ['tech_admin', 'store_owner', 'store_staff'];
export const ROLE_LABELS = {
  member: 'Thành viên',
  tech_admin: 'Admin Kỹ thuật',
  store_owner: 'Admin Chủ cửa hàng',
  store_staff: 'Admin Nhân viên cửa hàng',
};
export const normalizeRole = role => (role === 'admin' ? 'tech_admin' : role || 'member');
export const isTechAdmin = role => normalizeRole(role) === 'tech_admin';
export const isStoreOwner = role => normalizeRole(role) === 'store_owner';
export const isStoreStaff = role => normalizeRole(role) === 'store_staff';
export const isAnyAdmin = role => INTERNAL_ROLES.includes(normalizeRole(role));
export const canManageStore = role => {
  const r = normalizeRole(role);
  return r === 'tech_admin' || r === 'store_staff';
};
export const canManageAccounts = role => normalizeRole(role) === 'tech_admin';

/** Compute subtotal, 5% combo discount (when 2+ distinct categories exist), and final total. */
export function calculateComboPricing(items) {
  const categories = new Set();
  let subtotal = 0;
  for (const item of items) {
    if (!item) continue;
    const unitPrice = Number(item.unitPrice ?? item.price) || 0;
    const quantity = Number(item.quantity) || 1;
    subtotal += unitPrice * quantity;
    if (item.category) categories.add(item.category);
  }
  const comboApplied = categories.size >= 2;
  const discount = comboApplied ? Math.round(subtotal * COMBO_DISCOUNT_RATE) : 0;
  const total = Math.max(0, subtotal - discount);
  return { subtotal, discountRate: comboApplied ? COMBO_DISCOUNT_RATE : 0, discount, total, comboApplied };
}
export const money = n => `${new Intl.NumberFormat('vi-VN').format(n)} ₫`;
export function productSold(product) {
  return Math.max(0, Number(product?.sold) || 0);
}
export function productTotalStock(product) {
  return Object.values(product?.stock || {}).reduce((sum, qty) => sum + Math.max(0, Number(qty) || 0), 0);
}
export function formatSold(n) {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace('.', ',')}k`;
  return new Intl.NumberFormat('vi-VN').format(n);
}
export const skinGroup = p => tones[p?.tone ?? 2]?.group;
export function bodyShape(p) {
  if (!p) return '';
  if (p.hip - p.bust > 8) return 'dáng quả lê';
  if (p.bust - p.hip > 8) return 'dáng tam giác ngược';
  return Math.min(p.bust, p.hip) - p.waist >= 21 ? 'dáng đồng hồ cát' : 'dáng thẳng';
}
const SIZE_ORDER = Object.keys(sizeGuide);
const HEIGHT_MAX = { XS: 155, S: 160, M: 165, L: 170, XL: 176, '2XL': 182, '3XL': 188 };
const WEIGHT_MAX = { XS: 45, S: 50, M: 56, L: 63, XL: 72, '2XL': 82, '3XL': 94 };

function sizeIndexFromHeightWeight(profile, form = '') {
  const h = Number(profile?.height);
  const w = Number(profile?.weight);
  const hasH = Number.isFinite(h) && h > 0;
  const hasW = Number.isFinite(w) && w > 0;
  if (!hasH && !hasW) return -1;
  const easeW = form === 'relaxed' ? 2 : 0;
  const idxH = hasH ? SIZE_ORDER.findIndex(s => h <= HEIGHT_MAX[s]) : -1;
  const idxW = hasW ? SIZE_ORDER.findIndex(s => w <= WEIGHT_MAX[s] + easeW) : -1;
  const resolvedH = hasH && idxH < 0 ? SIZE_ORDER.length - 1 : idxH;
  const resolvedW = hasW && idxW < 0 ? SIZE_ORDER.length - 1 : idxW;
  return Math.max(resolvedH, resolvedW);
}

export function fitSize(product, profile) {
  if (!product || !profile) return null;
  const keys = { tops: ['bust'], bottoms: ['waist', 'hip'], dresses: ['bust', 'waist', 'hip'] }[product.category] || [];
  const hasMeasurements = keys.length > 0 && keys.every(k => Number.isFinite(Number(profile[k])) && Number(profile[k]) > 0);
  const measIdx = hasMeasurements
    ? SIZE_ORDER.findIndex(s => product.sizeChart?.[s] && keys.every(k => Number(profile[k]) <= product.sizeChart[s][k]))
    : -1;
  const hwIdx = sizeIndexFromHeightWeight(profile, product.form);

  let targetIdx = -1;
  if (measIdx >= 0 && hwIdx >= 0) {
    // Respect exact 3-ring measurements, while lifting clearly taller/heavier profiles so tall users are not fitted too small.
    targetIdx = Math.max(measIdx, hwIdx - 1);
  } else if (measIdx >= 0) {
    targetIdx = measIdx;
  } else if (hwIdx >= 0) {
    targetIdx = hwIdx;
  }

  if (targetIdx < 0) return null;
  const size = SIZE_ORDER[Math.min(targetIdx, SIZE_ORDER.length - 1)];
  return size && product.stock?.[size] > 0 ? size : null;
}

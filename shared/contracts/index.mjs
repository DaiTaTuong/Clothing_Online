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
export const productCuts = {
  tops: { tee: 'Áo thun', shirt: 'Áo sơ mi', tank: 'Áo sát nách', knit: 'Áo len', wrap: 'Áo vạt chéo', blazer: 'Áo khoác' },
  bottoms: { pants: 'Quần dài', jeans: 'Quần jeans', shorts: 'Quần short', skirt: 'Chân váy' },
  dresses: { dress: 'Đầm liền', shirtDress: 'Đầm sơ mi', slip: 'Đầm hai dây', wrap: 'Đầm vạt chéo' },
};
export const occasionNames = { office: 'Đi làm', casual: 'Dạo phố', formal: 'Dự tiệc' };
export const styles = { minimal: 'Tối giản', classic: 'Thanh lịch', relaxed: 'Thoải mái' };
export const faceShapes = { oval: 'Trái xoan', round: 'Tròn', square: 'Vuông', heart: 'Trái tim' };
export const COMBO_DISCOUNT_RATE = 0.05;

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
export function fitSize(product, profile) {
  const keys = { tops: ['bust'], bottoms: ['waist', 'hip'], dresses: ['bust', 'waist', 'hip'] }[product.category];
  if (!profile || !keys.every(k => Number.isFinite(profile[k]))) return null;
  const size = Object.keys(product.sizeChart).find(s => keys.every(k => profile[k] <= product.sizeChart[s][k]));
  return size && product.stock[size] > 0 ? size : null;
}

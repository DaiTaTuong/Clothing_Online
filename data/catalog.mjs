import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sizeGuide } from '../shared/contracts/index.mjs';

const rows = [
  ['tailored-trouser','Đầm ren móc Đa Sắc','dresses','dress','Đa sắc','#5c8d76',629000,'casual formal','light medium deep','classic','Nổi bật','Đầm ren móc họa tiết sọc ngang nhiều màu, tay ngắn và dáng xòe nhẹ.'],
  ['olive-dress','Đầm tulle midi Emerald','dresses','dress','Xanh ngọc','#167962',789000,'formal casual','light medium deep','classic','Mới','Đầm tulle dáng midi xếp tầng bèo nhún, hai dây mảnh phối tay bèo nhẹ.'],
  ['navy-blazer','Áo nhung vạt chéo Muse','tops','wrap','Xanh navy','#164472',899000,'formal office casual','light medium deep','classic','Bán chạy','Áo nhung mềm cổ chữ V vạt chéo, tay ngắn và dây thắt eo tôn dáng.'],
  ['rose-knit','Áo sơ mi caro Rosé','tops','shirt','Hồng đất','#d69499',459000,'office casual formal','light medium deep','classic','Thanh lịch','Áo sơ mi dài tay họa tiết kẻ caro nhỏ, cổ bẻ và hàng cúc trước.'],
  ['black-top','Áo polo phối màu Sky','tops','tee','Xanh navy','#292738',329000,'casual office formal','light medium deep','minimal','Thiết kế','Áo polo tay ngắn cổ bẻ phối hai tông xanh phấn và xanh navy.'],
  ['sage-tee','Áo sát nách họa tiết Dot','tops','tank','Trắng đen','#2c2c2c',319000,'casual office','light medium deep','relaxed','Mới','Áo sát nách họa tiết chấm bi đen trắng, cổ tròn nhún nhẹ.'],
  ['black-trouser','Đầm ôm hoa đính hạt Noir','dresses','dress','Đen','#252528',599000,'formal office','light medium deep','classic','Bán chạy','Đầm ôm sát nách cổ tròn màu đen với họa tiết hoa trắng nổi bật.'],
  ['blue-jeans','Quần tây ống loe Indigo','bottoms','pants','Xanh navy','#1d4568',579000,'office formal casual','light medium deep','classic','Phổ biến','Quần tây dáng ống loe màu xanh navy, cạp cao phối khóa thắt lưng kim loại.'],
  ['cream-skirt','Quần kaki ống đứng Sable','bottoms','pants','Be cát','#e4dcd0',459000,'office casual formal','light medium deep','minimal','Thanh lịch','Quần dài kaki ống đứng màu be sáng, túi chéo gọn gàng dễ phối.'],
  ['wine-skirt','Áo trễ vai hai dây Midnight','tops','tank','Đen','#24252e',589000,'casual formal','light medium deep','relaxed','Nổi bật','Áo voan trễ vai hai dây mảnh, cổ buộc dây tua rua nhẹ nhàng.'],
  ['ivory-pants','Áo sơ mi họa tiết Lumi','tops','shirt','Trắng ngà','#b6ab9d',649000,'casual','light medium deep','relaxed','Mới','Áo sơ mi tay ngắn cổ bẻ dáng rộng với họa tiết in nghệ thuật.'],
  ['navy-skirt','Áo thun Fuji Prelude','tops','tee','Xanh navy','#1e2138',499000,'casual','light medium deep','relaxed','Bán chạy','Áo thun cotton cổ tròn màu xanh navy in họa tiết núi Phú Sĩ.'],
  ['brick-dress','Đầm maxi xếp ly Flora','dresses','dress','Đa sắc','#a9675d',759000,'formal casual','light medium deep','classic','Nổi bật','Đầm maxi dài tay cổ thắt nơ đen, chân váy xếp ly họa tiết hoa chuyển sắc.'],
  ['cloud-dress','Đầm maxi hoa Cloud','dresses','dress','Xanh phấn','#a0cbee',729000,'casual formal','light medium deep','relaxed','Mới','Đầm maxi nền xanh phấn họa tiết hoa trắng, tay phồng và ngực nhún thun.'],
  ['plum-dress','Áo thun dài tay Prune','tops','tee','Tím mận','#663399',829000,'casual','light medium deep','relaxed','Thanh lịch','Áo thun dài tay cổ tròn màu tím mận in họa tiết graphic mặt trước và tay áo.'],
  ['navy-dress','Quần ống rộng họa tiết Camo','bottoms','pants','Xanh rêu','#5c7c80',869000,'casual','light medium deep','relaxed','Bán chạy','Quần dài ống rộng cạp cao họa tiết camo phối màu xanh và tím.'],
  ['sage-dress','Quần ống loe hoa Jardin','bottoms','pants','Trắng đen','#e8e6e1',699000,'casual office','light medium deep','classic','Mới','Quần dài ống loe nền trắng kem với họa tiết hoa đen chạy dọc thân quần.'],
].filter(([id]) => {
  const pubPng = fileURLToPath(new URL(`../frontend/public/images/garments/${id}.png`, import.meta.url));
  const pubWebp = fileURLToPath(new URL(`../frontend/public/images/products/${id}.webp`, import.meta.url));
  return existsSync(pubPng) && existsSync(pubWebp);
});
export const chart = (category, form) => Object.fromEntries(Object.keys(sizeGuide).map((size, i) => {
  const ease = form === 'relaxed' ? 3 : 0;
  return [size, {
    ...sizeGuide[size],
    bust: 82 + 4*i + ease + (category === 'tops' ? 1 : 0),
    waist: 64 + 5*i + ease,
    hip: 88 + 5*i + ease,
  }];
}));
const genderById = {
  'tailored-trouser': 'female',
  'olive-dress': 'female',
  'navy-blazer': 'female',
  'rose-knit': 'unisex',
  'black-top': 'male',
  'sage-tee': 'female',
  'black-trouser': 'female',
  'blue-jeans': 'female',
  'cream-skirt': 'male',
  'wine-skirt': 'female',
  'ivory-pants': 'male',
  'navy-skirt': 'male',
  'brick-dress': 'female',
  'cloud-dress': 'female',
  'plum-dress': 'male',
  'navy-dress': 'unisex',
  'sage-dress': 'female',
};
export const products = rows.map(([id,name,category,cut,color,hex,price,occasions,tones,form,badge,description], i) => ({
  id, name, category, cut, color, hex, price, occasions: occasions.split(' '), tones: tones.split(' '), form, badge, description,
  gender: genderById[id] || (category === 'dresses' ? 'female' : 'unisex'),
  sold: 0,
  image: `/images/products/${id}.webp`, garmentImage: `/images/garments/${id}.png`, imageVersion: '5',
  createdAt: new Date(Date.UTC(2026, 8, 1 + (i < 4 ? 28 - i : i))).toISOString(),
  stock: { XS: 5, S: 8, M: 9, L: 6, XL: i % 7 === 0 ? 0 : 4, '2XL': 4, '3XL': 3 }, sizeChart: chart(category, form),
}));
export const byId = new Map(products.map(p => [p.id,p]));

export function registerProduct(spec) {
  const form = spec.form || 'classic';
  const defaultStock = Object.fromEntries(Object.keys(sizeGuide).map(size => [size, 5]));
  const stock = { ...defaultStock, ...(spec.stock || {}) };
  for (const size of Object.keys(sizeGuide)) {
    stock[size] = Math.max(0, Number(stock[size]) || 0);
  }
  const product = {
    id: spec.id,
    name: spec.name,
    category: spec.category,
    cut: spec.cut || '',
    color: spec.color || '',
    hex: spec.hex || '#252528',
    price: Number(spec.price),
    occasions: Array.isArray(spec.occasions) && spec.occasions.length ? spec.occasions : ['casual'],
    tones: Array.isArray(spec.tones) && spec.tones.length ? spec.tones : ['light', 'medium', 'deep'],
    form,
    badge: spec.badge ?? 'Mới',
    description: spec.description || '',
    gender: spec.gender || (spec.category === 'dresses' ? 'female' : 'unisex'),
    sold: Number(spec.sold) || 0,
    image: spec.image || `/images/products/${spec.id}.webp`,
    garmentImage: spec.garmentImage || `/images/garments/${spec.id}.png`,
    imageVersion: String(spec.imageVersion || '1'),
    createdAt: spec.createdAt || new Date().toISOString(),
    stock,
    sizeChart: spec.sizeChart || chart(spec.category, form),
  };
  const existingIdx = products.findIndex(p => p.id === product.id);
  if (existingIdx >= 0) products[existingIdx] = product;
  else products.unshift(product);
  byId.set(product.id, product);
  return product;
}

export function unregisterProduct(id) {
  const idx = products.findIndex(p => p.id === id);
  if (idx >= 0) products.splice(idx, 1);
  byId.delete(id);
}

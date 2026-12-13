import sharp from 'sharp';
import { chart, products } from '../../../data/catalog.mjs';
import { genders, occasionNames, productCuts, sizeGuide, styles } from '../../../shared/contracts/index.mjs';
import { fail, uuid } from '../platform/store.mjs';
import { imageBytes } from './tryon/client.mjs';

const sizes = Object.keys(sizeGuide);
const invalid = message => fail(422, 'INVALID_PRODUCT', message);

function listingProduct(fields, details, stock) {
  return {
    ...fields, ...details, stock, sold: 0, badge: 'Mới', tones: ['light', 'medium', 'deep'],
    sizeChart: chart(fields.category, details.form),
  };
}

export async function loadCatalog(store, productIds) {
  const ids = productIds && [...new Set(productIds.filter(id => typeof id === 'string' && id))];
  if (ids && !ids.length) return new Map();
  const [rows, stock] = await Promise.all([store.listCatalogRows(ids), store.getStockMap(ids)]);
  const catalog = new Map();
  const images = new Map();
  for (const row of rows) {
    const { id, name, category, cut, color, price, image_url: image, garment_image_url: garmentImage } = row;
    if (row.details) {
      const quantities = Object.fromEntries(sizes.map(size => [size, stock.get(id)?.[size] ?? 0]));
      catalog.set(id, listingProduct({ id, name, category, cut, color, price, image, garmentImage }, JSON.parse(row.details), quantities));
    } else {
      images.set(id, { ...(image && { image }), ...(garmentImage && { garmentImage }) });
    }
  }
  for (const product of products) {
    if (ids && !ids.includes(product.id)) continue;
    catalog.set(product.id, {
      ...product, ...images.get(product.id), stock: { ...product.stock, ...stock.get(product.id) },
    });
  }
  return catalog;
}

export async function publishProduct(store, data) {
  const name = typeof data.name === 'string' ? data.name.trim() : '';
  const color = typeof data.color === 'string' ? data.color.trim() : '';
  const description = typeof data.description === 'string' ? data.description.trim() : '';
  const { category, cut, price, gender = 'unisex', form = 'classic', occasions = ['casual'], hex = '#82817b' } = data;
  if (name.length < 2 || name.length > 100) throw invalid('Tên sản phẩm cần từ 2 đến 100 ký tự.');
  if (!color || color.length > 40 || typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) throw invalid('Màu sắc không hợp lệ.');
  if (description.length > 500) throw invalid('Mô tả tối đa 500 ký tự.');
  if (!Number.isInteger(price) || price < 1 || price > 2147483647) throw invalid('Giá bán phải là số nguyên từ 1 đến 2.147.483.647 ₫.');
  if (typeof category !== 'string' || !Object.hasOwn(productCuts, category) || typeof cut !== 'string' || !Object.hasOwn(productCuts[category], cut)) {
    throw invalid('Chọn kiểu dáng phù hợp với danh mục.');
  }
  if (typeof gender !== 'string' || !Object.hasOwn(genders, gender) || typeof form !== 'string' || !Object.hasOwn(styles, form)) {
    throw invalid('Giới tính hoặc phong cách không hợp lệ.');
  }
  if (!Array.isArray(occasions) || !occasions.length || occasions.length > Object.keys(occasionNames).length ||
      occasions.some(key => typeof key !== 'string' || !Object.hasOwn(occasionNames, key))) throw invalid('Chọn ít nhất một dịp mặc hợp lệ.');
  if (!data.stock || typeof data.stock !== 'object' || Array.isArray(data.stock) ||
      Object.entries(data.stock).some(([size, qty]) => !sizes.includes(size) || !Number.isInteger(qty) || qty < 0 || qty > 10000)) {
    throw invalid('Số lượng mỗi size phải là số nguyên từ 0 đến 10.000.');
  }
  const stock = Object.fromEntries(sizes.map(size => [size, data.stock[size] ?? 0]));
  if (!Object.values(stock).some(qty => qty > 0)) throw invalid('Nhập số lượng cho ít nhất một size để đăng bán.');

  const { bytes } = await imageBytes(data.image);
  let photo;
  try {
    photo = await sharp(bytes, { limitInputPixels: 25_000_000 }).rotate()
      .resize(900, 1200, { fit: 'contain', background: '#ffffff' }).webp({ quality: 90 }).toBuffer();
  } catch {
    throw invalid('Không đọc được ảnh sản phẩm. Hãy chọn ảnh khác.');
  }
  const id = 'sp-' + uuid().replaceAll('-', '').slice(0, 16);
  const image = '/api/products/' + id + '/image';
  const details = { description, gender, form, occasions, hex, createdAt: new Date().toISOString() };
  const product = listingProduct({ id, name, color, price, category, cut, image, garmentImage: image }, details, stock);
  await store.createListing(product, details, photo);
  return product;
}

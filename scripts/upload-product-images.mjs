import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { products } from '../data/catalog.mjs';
import { createStore } from '../backend/src/platform/store.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const supabaseUrl = (process.env.SUPABASE_URL || '').trim().replace(/^["']|["']$/g, '').replace(/\/+$/, '');
const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim().replace(/^["'<]+|["'>]+$/g, '');
const bucket = (process.env.SUPABASE_STORAGE_BUCKET || 'product-images').trim();
const dbTarget = process.env.DATABASE_URL;

if (!supabaseUrl || !serviceKey) {
  throw new Error('Thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY trong file .env.');
}
if (!dbTarget) {
  throw new Error('Thiếu DATABASE_URL trong file .env.');
}

const mimeTypes = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

async function uploadLocalAsset(relPath) {
  if (!relPath || relPath.startsWith('http://') || relPath.startsWith('https://')) return relPath;
  const cleanRel = relPath.replace(/^\/+/, '');
  const filePath = resolve(root, 'frontend', 'public', cleanRel);
  const bytes = await readFile(filePath);
  const storagePath = cleanRel.replace(/^images\//, '');
  const contentType = mimeTypes[extname(filePath).toLowerCase()] || 'application/octet-stream';

  const authHeaders = serviceKey.startsWith('sb_secret_')
    ? { apikey: serviceKey }
    : { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey };

  const res = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${storagePath}`, {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': contentType,
      'x-upsert': 'true',
    },
    body: bytes,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Upload ${storagePath} thất bại (${res.status}): ${text}`);
  }
  return `${supabaseUrl}/storage/v1/object/public/${bucket}/${storagePath}`;
}

const store = await createStore(dbTarget);
await store.seedProducts(products);

let uploaded = 0;
for (const p of products) {
  const imageUrl = await uploadLocalAsset(p.image);
  const garmentImageUrl = p.garmentImage === p.image ? imageUrl : await uploadLocalAsset(p.garmentImage);
  await store.setProductImages(p.id, { imageUrl, garmentImageUrl });
  uploaded++;
  console.log(`[${uploaded}/${products.length}] ${p.id} -> ${imageUrl}`);
}

await store.close();
console.log(`Hoàn tất upload ${uploaded} sản phẩm lên bucket '${bucket}' và cập nhật bảng products.`);

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { products } from '../data/catalog.mjs';
import { createStore, hashPassword, uuid, cleanState } from '../backend/src/platform/store.mjs';
import { sampleProfile } from '../shared/contracts/index.mjs';

const dbTarget = process.env.DATABASE_URL;
if (!dbTarget) {
  throw new Error('Thiếu DATABASE_URL (Supabase PostgreSQL) trong file .env.');
}
const store = await createStore(dbTarget);
await store.seedInventory(products);
await store.seedProducts(products);

const seedAccounts = [
  { email: 'studio@forme.demo', name: 'Nhóm FORME (Admin Kỹ thuật)', password: 'FormeStudio2026!', role: 'tech_admin' },
  { email: 'owner@forme.demo', name: 'Chủ cửa hàng FORME', password: 'FormeOwner2026!', role: 'store_owner' },
  { email: 'staff@forme.demo', name: 'Nhân viên cửa hàng FORME', password: 'FormeStaff2026!', role: 'store_staff' },
  { email: 'member@forme.demo', name: 'Khách hàng mẫu', password: 'FormeMember2026!', role: 'member' },
];

for (const acc of seedAccounts) {
  let row = await store.get('SELECT id, role FROM accounts WHERE email=?', acc.email);
  if (!row) {
    const id = uuid();
    await store.run('INSERT INTO accounts VALUES (?,?,?,?,?)', id, acc.email, acc.name, await hashPassword(acc.password), acc.role);
    row = { id, role: acc.role };
  } else if (acc.email === 'studio@forme.demo' && row.role === 'admin') {
    await store.run('UPDATE accounts SET role=? WHERE id=?', 'tech_admin', row.id);
  }
  if (acc.role === 'member') {
    const owner = 'u:' + row.id;
    const state = await store.state(owner);
    if (!state.profile) {
      await store.put(owner, {
        ...cleanState(),
        ...state,
        profile: sampleProfile,
        profileVersion: Math.max(1, state.profileVersion),
        cart: state.cart.length ? state.cart : [{ productId: 'rose-knit', size: 'M', quantity: 1 }],
      });
    }
  }
}

const stats = {
  kind: store.kind,
  target: store.kind === 'postgres' ? dbTarget.replace(/\/\/([^:]+):([^@]+)@/, '//$1:***@') : dbTarget,
  accounts: Number((await store.get('SELECT count(*) AS n FROM accounts')).n),
  states: Number((await store.get('SELECT count(*) AS n FROM states')).n),
  jobs: Number((await store.get('SELECT count(*) AS n FROM jobs')).n),
  orders: Number((await store.get('SELECT count(*) AS n FROM orders')).n),
  inventory: Number((await store.get('SELECT count(*) AS n FROM inventory')).n),
  products: Number((await store.get('SELECT count(*) AS n FROM products')).n),
};
await store.close();
console.log(`Seeded ${stats.kind} schema & sample data:`, JSON.stringify(stats));

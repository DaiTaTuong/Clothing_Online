import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createStore, uuid } from '../backend/src/platform/store.mjs';

try { process.loadEnvFile('.env'); } catch {}

async function getTestPgUrl() {
  const baseUrl = process.env.DATABASE_URL;
  if (!baseUrl || !/^postgres(ql)?:\/\//i.test(baseUrl)) return null;
  const adminPool = new pg.Pool({ connectionString: baseUrl, connectionTimeoutMillis: 2000 });
  try {
    const exists = await adminPool.query("SELECT 1 FROM pg_database WHERE datname = 'forme_test'");
    if (exists.rowCount === 0) {
      await adminPool.query('CREATE DATABASE forme_test');
    }
    const u = new URL(baseUrl);
    u.pathname = '/forme_test';
    return u.toString();
  } catch {
    return null;
  } finally {
    await adminPool.end();
  }
}

test('PostgreSQL store adapter: schema, toPgSql, CRUD, transactions and rollback', async t => {
  const testUrl = await getTestPgUrl();
  if (!testUrl) {
    t.skip('PostgreSQL is not configured or reachable in this environment');
    return;
  }

  const store = await createStore(testUrl);
  assert.equal(store.kind, 'postgres');

  try {
    // Verify toPgSql handles ? placeholders and literal '?' inside single-quoted SQL strings
    const quoted = await store.get("SELECT '?' AS q, 'it''s ok' AS s, ?::text AS p", 'pg-ok');
    assert.equal(quoted.q, '?');
    assert.equal(quoted.s, "it's ok");
    assert.equal(quoted.p, 'pg-ok');

    // Product CRUD, stock adjustment, image update and rename
    const pid = `pg-prod-${uuid().slice(0, 8)}`;
    const renamedId = `${pid}-v2`;
    await store.createProduct({
      id: pid,
      name: 'Áo sơ mi PG Test',
      category: 'tops',
      cut: 'regular',
      color: 'Trắng',
      price: 390000,
      image: '/uploads/a.png',
      garmentImage: '/uploads/a-garment.png',
      stock: { M: 5, L: 3 },
      gender: 'unisex',
      occasions: ['work'],
      tones: ['neutral'],
      form: 'regular',
      badge: 'PG',
      description: 'PostgreSQL integration test product',
      hex: '#ffffff',
      createdAt: Date.now(),
    });

    await store.setProductImages(pid, { imageUrl: '/uploads/b.png', garmentImageUrl: '/uploads/b-garment.png' });
    const imgs = await store.getProductImages(pid);
    assert.equal(imgs.image, '/uploads/b.png');
    assert.equal(imgs.garmentImage, '/uploads/b-garment.png');

    await store.updateProduct({
      id: pid,
      name: 'Áo sơ mi PG Test Updated',
      category: 'tops',
      cut: 'slim',
      color: 'Trắng',
      price: 410000,
      image: '/uploads/b.png',
      garmentImage: '/uploads/b-garment.png',
      gender: 'unisex',
      occasions: ['work'],
      tones: ['neutral'],
      form: 'slim',
      badge: 'PG',
      description: 'Updated',
      hex: '#ffffff',
      createdAt: Date.now(),
    });

    const adj = await store.adjustStock(pid, 'M', -2);
    assert.equal(adj.previous, 5);
    assert.equal(adj.quantity, 3);
    const stock = await store.getProductStock(pid);
    assert.equal(stock.M, 3);

    await store.renameProductId(pid, renamedId);
    const customs = await store.listCustomProducts();
    assert.ok(customs.some(p => p.id === renamedId && p.name === 'Áo sơ mi PG Test Updated'));

    // Nested txn + rollback verification
    await store.txn(async () => {
      await store.txn(async () => {
        await store.run('UPDATE products SET price=? WHERE id=?', 450000, renamedId);
      });
    });
    assert.equal(Number((await store.get('SELECT price FROM products WHERE id=?', renamedId)).price), 450000);

    await assert.rejects(
      store.txn(async () => {
        await store.run('UPDATE products SET price=? WHERE id=?', 999999, renamedId);
        throw new Error('force rollback');
      }),
      /force rollback/
    );
    assert.equal(Number((await store.get('SELECT price FROM products WHERE id=?', renamedId)).price), 450000);

    // Clean up test rows in forme_test
    await store.run('DELETE FROM inventory WHERE product_id=?', renamedId);
    await store.run('DELETE FROM products WHERE id=?', renamedId);
  } finally {
    await store.close();
    await store.close(); // idempotent close
  }
});

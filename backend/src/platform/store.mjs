import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomBytes, scrypt as derive, timingSafeEqual, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import pg from 'pg';

const scrypt = promisify(derive);
const { Pool } = pg;

export const now = () => Date.now();
export const day = 86400000;
export const uuid = randomUUID;
export const digest = v => createHash('sha256').update(v).digest('hex');
export const fail = (status, code, message) => Object.assign(new Error(message), { status, code });
export const cleanState = () => ({ profile: null, profileVersion: 0, faceId: null, cart: [], messages: [], conversationId: uuid() });

export async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + (await scrypt(password, salt, 64)).toString('hex');
}

export async function checkPassword(password, stored) {
  const [salt] = (stored || '0'.repeat(32)).split(':');
  const encoded = await hashPassword(password, salt);
  return Boolean(stored) && timingSafeEqual(Buffer.from(stored), Buffer.from(encoded));
}

function toPgSql(sql) {
  let index = 0;
  let inSingleQuote = false;
  let out = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      out += ch;
    } else if (ch === '?' && !inSingleQuote) {
      index++;
      out += `$${index}`;
    } else {
      out += ch;
    }
  }
  return out;
}

const PG_SCHEMA = `
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    user_id TEXT,
    expires BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS states (
    owner TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    kind TEXT NOT NULL,
    data BYTEA NOT NULL,
    hash TEXT NOT NULL,
    expires BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS media_exp ON media(expires);
  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    type TEXT NOT NULL,
    cache_key TEXT NOT NULL,
    status TEXT NOT NULL,
    payload TEXT NOT NULL,
    created BIGINT NOT NULL,
    expires BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS jobs_cache ON jobs(owner, type, cache_key, created);
  CREATE TABLE IF NOT EXISTS usage (
    date TEXT PRIMARY KEY,
    count INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    items TEXT NOT NULL,
    shipping_info TEXT NOT NULL,
    payment_method TEXT NOT NULL,
    subtotal INTEGER NOT NULL,
    discount INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL,
    status TEXT NOT NULL,
    try_on_job_id TEXT,
    created BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS orders_owner ON orders(owner, created);
`;

const SQLITE_SCHEMA = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,name TEXT NOT NULL,password TEXT NOT NULL,role TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY,owner TEXT NOT NULL,user_id TEXT,expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS states (owner TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY,owner TEXT NOT NULL,kind TEXT NOT NULL,data BLOB NOT NULL,hash TEXT NOT NULL,expires INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS media_exp ON media(expires);
  CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY,owner TEXT NOT NULL,type TEXT NOT NULL,cache_key TEXT NOT NULL,status TEXT NOT NULL,payload TEXT NOT NULL,created INTEGER NOT NULL,expires INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS jobs_cache ON jobs(owner,type,cache_key,created);
  CREATE TABLE IF NOT EXISTS usage (date TEXT PRIMARY KEY,count INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY,owner TEXT NOT NULL,items TEXT NOT NULL,shipping_info TEXT NOT NULL,payment_method TEXT NOT NULL,subtotal INTEGER NOT NULL,discount INTEGER NOT NULL DEFAULT 0,total INTEGER NOT NULL,status TEXT NOT NULL,try_on_job_id TEXT,created INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS orders_owner ON orders(owner,created);
`;

function buildHelpers({ get, all, run, txn, close, kind, db }) {
  const state = async owner => {
    const row = await get('SELECT value FROM states WHERE owner=?', owner);
    if (row) return JSON.parse(row.value);
    const value = cleanState();
    await put(owner, value);
    return value;
  };
  const put = (owner, value) =>
    run(
      'INSERT INTO states (owner, value, updated) VALUES (?,?,?) ON CONFLICT(owner) DO UPDATE SET value=excluded.value, updated=excluded.updated',
      owner,
      JSON.stringify(value),
      now()
    );
  const sweep = () =>
    txn(async () => {
      const ts = now();
      await run('DELETE FROM sessions WHERE expires<=?', ts);
      await run("DELETE FROM states WHERE owner LIKE 'g:%' AND owner NOT IN (SELECT owner FROM sessions)");
      await run('DELETE FROM media WHERE expires<=?', ts);
      await run('DELETE FROM jobs WHERE expires<=?', ts);
    });
  const createOrder = (owner, { items, shippingInfo, paymentMethod, subtotal, discount = 0, total, tryOnJobId = null, clearCart = true }) =>
    txn(async () => {
      const id = uuid();
      const created = now();
      await run(
        'INSERT INTO orders (id, owner, items, shipping_info, payment_method, subtotal, discount, total, status, try_on_job_id, created) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        id,
        owner,
        JSON.stringify(items),
        JSON.stringify(shippingInfo),
        paymentMethod,
        subtotal,
        discount,
        total,
        'confirmed',
        tryOnJobId,
        created
      );
      if (clearCart) {
        const current = await state(owner);
        await put(owner, { ...current, cart: [] });
      }
      return {
        orderId: id,
        owner,
        items,
        shippingInfo,
        paymentMethod,
        subtotal,
        discount,
        total,
        status: 'confirmed',
        tryOnJobId,
        createdAt: new Date(created).toISOString(),
      };
    });
  const listOrders = async owner => {
    const rows = await all('SELECT * FROM orders WHERE owner=? ORDER BY created DESC LIMIT 50', owner);
    return rows.map(r => ({
      orderId: r.id,
      items: JSON.parse(r.items),
      shippingInfo: JSON.parse(r.shipping_info),
      paymentMethod: r.payment_method,
      subtotal: Number(r.subtotal),
      discount: Number(r.discount),
      total: Number(r.total),
      status: r.status,
      tryOnJobId: r.try_on_job_id || null,
      createdAt: new Date(Number(r.created)).toISOString(),
    }));
  };
  return { kind, db, get, all, run, txn, state, put, sweep, createOrder, listOrders, close };
}

export async function createStore(target) {
  const isPg = typeof target === 'string' && /^postgres(ql)?:\/\//i.test(target);
  if (isPg) {
    const isLocalPg = /@(localhost|127\.0\.0\.1)(:|\/)/i.test(target);
    const pool = new Pool({
      connectionString: target,
      ...(isLocalPg ? {} : { ssl: { rejectUnauthorized: false } }),
    });
    const txStorage = new AsyncLocalStorage();
    await pool.query(PG_SCHEMA);

    const query = (sql, params) => {
      const client = txStorage.getStore() || pool;
      return client.query(toPgSql(sql), params);
    };
    const get = async (sql, ...params) => (await query(sql, params)).rows[0];
    const all = async (sql, ...params) => (await query(sql, params)).rows;
    const run = async (sql, ...params) => {
      await query(sql, params);
    };
    const txn = async fn => {
      if (txStorage.getStore()) return fn();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await txStorage.run(client, fn);
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    };
    let closed = false;
    const close = async () => {
      if (closed) return;
      closed = true;
      await pool.end();
    };
    return buildHelpers({ get, all, run, txn, close, kind: 'postgres', db: pool });
  }

  if (target !== ':memory:') mkdirSync(dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  db.exec(SQLITE_SCHEMA);

  let inTxn = false;
  const get = async (sql, ...params) => db.prepare(sql).get(...params);
  const all = async (sql, ...params) => db.prepare(sql).all(...params);
  const run = async (sql, ...params) => {
    db.prepare(sql).run(...params);
  };
  const txn = async fn => {
    if (inTxn) return fn();
    inTxn = true;
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = await fn();
      db.exec('COMMIT');
      return result;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    } finally {
      inTxn = false;
    }
  };
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    db.close();
  };
  return buildHelpers({ get, all, run, txn, close, kind: 'sqlite', db });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';

test('Media/Jobs: authenticated ownership, payload limits and per-owner rate limits', async t => {
  const { server, store } = await createApp({ file: ':memory:', demo: false });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    for (let i = 0; i < 200 && (await store.get("SELECT count(*) AS n FROM jobs WHERE status IN ('queued','processing')")).n; i++) await delay(20);
    await new Promise(resolve => server.close(resolve));
    await store.close();
  });
  const png = await sharp({ create: { width: 96, height: 128, channels: 3, background: '#aabbcc' } }).png().toBuffer();
  const image = 'data:image/png;base64,' + png.toString('base64');
  function client() {
    let cookie = '';
    return async (path, body, method = body === undefined ? 'GET' : 'POST') => {
      const response = await fetch(base + '/api' + path, { method, headers: { Cookie: cookie, Origin: base,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
      if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      return { status: response.status, headers: response.headers, data: response.headers.get('content-type')?.includes('json')
        ? await response.json() : Buffer.from(await response.arrayBuffer()) };
    };
  }
  async function completed(request, initial) {
    let job = initial;
    for (let i = 0; i < 200 && ['queued', 'processing'].includes(job.status); i++) {
      await delay(20); const response = await request('/jobs/' + job.jobId); assert.equal(response.status, 200); job = response.data;
    }
    assert.equal(job.status, 'completed'); return job;
  }
  const a = client(), b = client(), guest = client();
  for (const [request, name] of [[a, 'a'], [b, 'b']]) {
    assert.equal((await request('/auth/register', { name: 'Media user ' + name, email: `media-${name}@example.test`, password: 'MediaTest2026!' })).status, 201);
  }
  let upload, job;
  await t.test('owner uploads and completes a real 2D async job (201 -> 202 -> 200)', async () => {
    upload = await a('/media', { image }); assert.equal(upload.status, 201);
    const queued = await a('/try-ons', { productId: 'rose-knit', profileVersion: upload.data.profileVersion });
    assert.equal(queued.status, 202); job = await completed(a, queued.data);
    const media = await a(job.imageUrl.slice(4));
    assert.equal(media.status, 200); assert.equal(media.headers.get('cache-control'), 'private, no-store');
    assert.equal((await sharp(media.data).metadata()).format, 'png');
  });
  await t.test('user B and Guest cannot read/delete A media or read/save/extend A job', async () => {
    const original = await store.get('SELECT * FROM jobs WHERE id=?', job.jobId);
    const originalMedia = await store.get('SELECT * FROM media WHERE id=?', upload.data.id);
    for (const other of [b, guest]) {
      for (const [path, body, method] of [
        ['/media/' + upload.data.id, undefined, 'GET'], ['/media/' + upload.data.id, undefined, 'DELETE'],
        [job.imageUrl.slice(4), undefined, 'GET'], ['/jobs/' + job.jobId, undefined, 'GET'],
        ['/try-ons/' + job.jobId, {}, 'PATCH'],
      ]) {
        const response = await other(path, body, method);
        assert.equal(response.status, 404, `${method} ${path}`); assert.equal(response.data.code, 'NOT_FOUND');
        assert.ok(response.data.requestId); assert.equal(response.data.stack, undefined);
      }
      assert.ok(!(await other('/try-ons')).data.items.some(row => row.jobId === job.jobId));
    }
    assert.deepEqual(await store.get('SELECT * FROM jobs WHERE id=?', job.jobId), original);
    assert.deepEqual(await store.get('SELECT * FROM media WHERE id=?', upload.data.id), originalMedia);
    assert.equal((await a('/media/' + upload.data.id)).status, 200);
    const saved = await a('/try-ons/' + job.jobId, {}, 'PATCH'); assert.equal(saved.status, 200); assert.equal(saved.data.saved, true);
    assert.ok((await a('/try-ons')).data.items.some(row => row.jobId === job.jobId));
    assert.ok((await store.get('SELECT expires FROM jobs WHERE id=?', job.jobId)).expires > original.expires);
  });
  await t.test('oversize JSON is 413 BODY_LIMIT and persists no media', async () => {
    const request = client(), before = (await store.get('SELECT count(*) AS n FROM media')).n;
    const response = await request('/media', { image: 'x'.repeat(7_000_001) });
    assert.equal(response.status, 413); assert.equal(response.data.code, 'BODY_LIMIT');
    assert.equal((await store.get('SELECT count(*) AS n FROM media')).n, before);
  });
  await t.test('forged MIME and corrupt images are 422 without persisted media', async () => {
    const request = client(), before = (await store.get('SELECT count(*) AS n FROM media')).n;
    for (const invalid of [image.replace('image/png', 'image/jpeg'), 'data:image/png;base64,bm90LWFuLWltYWdl']) {
      const response = await request('/media', { image: invalid });
      assert.equal(response.status, 422); assert.equal(response.data.code, 'INVALID_IMAGE');
    }
    assert.equal((await store.get('SELECT count(*) AS n FROM media')).n, before);
  });
  await t.test('upload #13 is 429; another session retains its independent quota', async () => {
    const request = client();
    for (let i = 0; i < 12; i++) assert.equal((await request('/media', { image })).status, 201);
    const response = await request('/media', { image }); assert.equal(response.status, 429); assert.equal(response.data.code, 'RATE_LIMIT');
    assert.equal((await client()('/media', { image })).status, 201);
  });
  await t.test('job submission #36 is 429 even for cached jobs; GET polling remains available', async () => {
    const request = client();
    assert.equal((await request('/session')).status, 200);
    const queued = await request('/avatars', { profileVersion: 0 }); assert.equal(queued.status, 202);
    const avatar = await completed(request, queued.data);
    for (let i = 1; i < 35; i++) {
      const response = await request('/avatars', { profileVersion: 0 }); assert.equal(response.status, 202); assert.equal(response.data.jobId, avatar.jobId);
    }
    const response = await request('/avatars', { profileVersion: 0 }); assert.equal(response.status, 429); assert.equal(response.data.code, 'RATE_LIMIT');
    assert.equal((await request('/jobs/' + avatar.jobId)).status, 200);
    assert.equal((await b('/try-ons', { productId: 'rose-knit', profileVersion: 0 })).status, 202);
  });
  await t.test('expired jobs/media are hidden from their owner and original face can be deleted', async () => {
    await store.run('UPDATE jobs SET expires=0 WHERE id=?', job.jobId);
    await store.run('UPDATE media SET expires=0 WHERE id=?', job.imageUrl.split('/').at(-1));
    assert.equal((await a('/jobs/' + job.jobId)).status, 404);
    assert.equal((await a(job.imageUrl.slice(4))).status, 404);
    assert.equal((await a('/try-ons/' + job.jobId, {}, 'PATCH')).status, 404);
    assert.ok(!(await a('/try-ons')).data.items.some(row => row.jobId === job.jobId));
    assert.equal((await a('/media/' + upload.data.id, undefined, 'DELETE')).status, 200);
    assert.equal((await a('/media/' + upload.data.id)).status, 404);
  });
});

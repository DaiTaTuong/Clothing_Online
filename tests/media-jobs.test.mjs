import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';
import { day } from '../backend/src/platform/store.mjs';

// Test qua HTTP + SQLite thật để kiểm tra cookie owner, trạng thái job và TTL.
test('Service 04: Media ownership, async jobs and saved history', async t => {
  const { server, store } = await createApp({ file: ':memory:', demo: false });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.db.close();
  });
  const origin = 'http://127.0.0.1:' + server.address().port;
  function client() {
    let cookie = '';
    return async (path, method = 'GET', body) => {
      const response = await fetch(origin + '/api' + path, {
        method,
        headers: { Cookie: cookie, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      const data = response.headers.get('content-type')?.includes('application/json')
        ? await response.json() : Buffer.from(await response.arrayBuffer());
      return { status: response.status, headers: response.headers, data };
    };
  }
  async function finish(request, job) {
    for (let i = 0; i < 50 && ['queued', 'processing'].includes(job.status); i++) {
      await delay(50);
      job = (await request('/jobs/' + job.jobId)).data;
    }
    assert.equal(job.status, 'completed', job.error);
    return job;
  }
  function expectError(result, status, code) {
    assert.equal(result.status, status);
    assert.equal(result.data.code, code);
    assert.equal(typeof result.data.message, 'string');
    assert.ok(result.data.requestId);
  }
  const bytes = await sharp({ create: { width: 120, height: 160, channels: 3, background: '#abcabc' } }).png().toBuffer();
  const image = 'data:image/png;base64,' + bytes.toString('base64');

  await t.test('upload/stream/delete isolates owners and invalidates the previous source', async () => {
    const owner = client(), stranger = client();
    const upload = await owner('/media', 'POST', { image });
    assert.equal(upload.status, 201);
    assert.equal(upload.data.profileVersion, 1);
    const streamed = await owner(upload.data.url.slice(4));
    assert.equal(streamed.headers.get('cache-control'), 'private, no-store');
    assert.equal(streamed.headers.get('content-type'), 'image/png');
    assert.equal((await sharp(streamed.data).metadata()).width, 120);
    expectError(await stranger(upload.data.url.slice(4)), 404, 'NOT_FOUND');
    expectError(await stranger(upload.data.url.slice(4), 'DELETE'), 404, 'NOT_FOUND');
    expectError(await owner('/media/nested/' + upload.data.id), 404, 'NOT_FOUND');
    const replacement = await owner('/media', 'POST', { image });
    assert.equal(replacement.data.profileVersion, 2);
    expectError(await owner(upload.data.url.slice(4)), 404, 'NOT_FOUND');
    assert.equal((await owner(replacement.data.url.slice(4), 'DELETE')).data.faceId, null);
    assert.equal((await owner('/session')).data.profileVersion, 3);
    expectError(await owner(replacement.data.url.slice(4)), 404, 'NOT_FOUND');
  });

  await t.test('invalid images and job fields return the documented error envelope', async () => {
    const request = client();
    for (const badImage of ['not-a-data-uri', 'data:image/png;base64,YWJjZA==', image.replace('image/png', 'image/jpeg')]) {
      expectError(await request('/media', 'POST', { image: badImage }), 422, 'INVALID_IMAGE');
    }
    for (const body of [
      {}, { profileVersion: '0', productId: 'rose-knit' },
      { profileVersion: 0, productId: 'rose-knit', mode: 'invalid' },
      { profileVersion: 0, productId: 'rose-knit', consent: 'true' },
      { profileVersion: 0, productId: 'rose-knit', outfit: null },
      { profileVersion: 0, productId: 'rose-knit', outfit: { bottomId: 'rose-knit' } },
    ]) expectError(await request('/try-ons', 'POST', body), 422, 'INVALID_JOB');
    expectError(await request('/try-ons', 'POST', { profileVersion: 0, productId: 'missing' }), 404, 'NOT_FOUND');
    expectError(await request('/avatars', 'POST', { profileVersion: 9 }), 409, 'STALE_PROFILE');
    expectError(await request('/try-ons', 'POST', { profileVersion: 0, productId: 'rose-knit', avatarId: 'missing' }), 409, 'STALE_AVATAR');
  });

  await t.test('202 links to polling; duplicate jobs reuse work; only completed try-ons can be saved', async () => {
    const owner = client(), stranger = client();
    const body = { profileVersion: 0, productId: 'rose-knit', outfit: { topId: 'rose-knit', bottomId: 'blue-jeans' } };
    const queued = await owner('/try-ons', 'POST', body);
    assert.equal(queued.status, 202);
    assert.equal(queued.data.status, 'queued');
    assert.equal(queued.headers.get('location'), '/api/jobs/' + queued.data.jobId);
    assert.equal(queued.headers.get('retry-after'), '1');
    assert.equal((await owner('/jobs/' + queued.data.jobId)).headers.get('retry-after'), '1');
    assert.equal((await owner('/try-ons', 'POST', body)).data.jobId, queued.data.jobId);
    expectError(await owner('/try-ons/' + queued.data.jobId, 'PATCH'), 404, 'NOT_FOUND');
    expectError(await stranger('/jobs/' + queued.data.jobId), 404, 'NOT_FOUND');
    const job = await finish(owner, queued.data);
    assert.deepEqual(job.productIds, ['rose-knit', 'blue-jeans']);
    const png = await owner(job.imageUrl.slice(4));
    const metadata = await sharp(png.data).metadata();
    assert.deepEqual([metadata.width, metadata.height], [768, 1024]);
    assert.deepEqual((await owner('/try-ons')).data.items, []);
    expectError(await stranger('/try-ons/' + job.jobId, 'PATCH'), 404, 'NOT_FOUND');
    const saved = await owner('/try-ons/' + job.jobId, 'PATCH');
    assert.equal(saved.data.saved, true);
    assert.equal((await owner('/try-ons')).data.items[0].jobId, job.jobId);
    const row = store.get('SELECT * FROM jobs WHERE id=?', job.jobId);
    assert.ok(Math.abs(row.expires - Date.now() - day) < 5000);
    assert.equal(store.get('SELECT expires FROM media WHERE id=?', JSON.parse(row.payload).imageId).expires, row.expires);
    assert.equal((await owner('/jobs/' + job.jobId)).headers.get('retry-after'), null);

    // Avatar cũng là async job nhưng không được lẫn vào lịch sử thử đồ đã lưu.
    const avatar = await owner('/avatars', 'POST', { profileVersion: 0 });
    assert.equal(avatar.status, 202);
    const completedAvatar = await finish(owner, avatar.data);
    expectError(await owner('/try-ons/' + completedAvatar.jobId, 'PATCH'), 404, 'NOT_FOUND');
  });

  await t.test('member saves extend both job and media to 30 days; expired data is inaccessible', async () => {
    const owner = client();
    await owner('/auth/register', 'POST', { name: 'Thành', email: 'thanh-media@example.com', password: 'TestPassword2026!' });
    const queued = await owner('/try-ons', 'POST', { profileVersion: 0, productId: 'rose-knit' });
    const completed = await finish(owner, queued.data);
    await owner('/try-ons/' + completed.jobId, 'PATCH');
    const row = store.get('SELECT * FROM jobs WHERE id=?', completed.jobId);
    const mediaId = JSON.parse(row.payload).imageId;
    assert.ok(Math.abs(row.expires - Date.now() - 30 * day) < 5000);
    assert.equal(store.get('SELECT expires FROM media WHERE id=?', mediaId).expires, row.expires);
    store.run('UPDATE jobs SET expires=? WHERE id=?', Date.now() - 1, row.id);
    store.run('UPDATE media SET expires=? WHERE id=?', Date.now() - 1, mediaId);
    expectError(await owner('/jobs/' + row.id), 404, 'NOT_FOUND');
    expectError(await owner('/media/' + mediaId), 404, 'NOT_FOUND');
    expectError(await owner('/try-ons/' + row.id, 'PATCH'), 404, 'NOT_FOUND');
    assert.deepEqual((await owner('/try-ons')).data.items, []);
  });
});

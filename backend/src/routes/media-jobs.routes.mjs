import { fail } from '../platform/store.mjs';

/**
 * Service 04: Media & Async Try-On Jobs (Nguyễn Phúc Thành)
 * Mọi thao tác dùng owner lấy từ cookie phiên; không nhận owner từ client.
 */
export async function handleMediaJobsRoutes(ctx) {
  const { req, res, m, p, s, jobs, body, json, rate, payload } = ctx;

  if (p === '/api/media' && m === 'POST') {
    rate('media:' + s.owner, 12, 60000);
    json(res, await jobs.upload(s.owner, await body(req, 7_000_000)), 201);
    return true;
  }

  if (/^\/api\/media\/[^/]+$/.test(p)) {
    const id = p.split('/').at(-1);
    if (m === 'DELETE') {
      jobs.remove(s.owner, id);
      json(res, payload(s));
      return true;
    }
    if (m === 'GET') {
      const image = jobs.readMedia(s.owner, id);
      if (!image) throw fail(404, 'NOT_FOUND', 'Không tìm thấy ảnh.');
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' });
      res.end(Buffer.isBuffer(image.data) ? image.data : Buffer.from(image.data));
      return true;
    }
  }

  if (m === 'POST' && ['/api/avatars', '/api/try-ons'].includes(p)) {
    rate('job:' + s.owner, 35, 60000);
    const job = jobs.create(s.owner, p === '/api/avatars' ? 'avatar' : 'try-on', await body(req));
    // Trả ngay 202; client dùng Location để polling thay vì giữ kết nối chờ AI.
    res.setHeader('Location', '/api/jobs/' + job.jobId);
    if (['queued', 'processing'].includes(job.status)) res.setHeader('Retry-After', '1');
    json(res, job, 202);
    return true;
  }

  if (/^\/api\/jobs\/[^/]+$/.test(p) && m === 'GET') {
    const row = jobs.job(s.owner, p.split('/').at(-1));
    if (!row) throw fail(404, 'NOT_FOUND', 'Không tìm thấy tác vụ.');
    if (['queued', 'processing'].includes(row.status)) res.setHeader('Retry-After', '1');
    json(res, jobs.view(row));
    return true;
  }

  if (p === '/api/try-ons' && m === 'GET') {
    json(res, { items: jobs.history(s.owner) });
    return true;
  }

  if (/^\/api\/try-ons\/[^/]+$/.test(p) && m === 'PATCH') {
    json(res, jobs.save(s.owner, p.split('/').at(-1), s.user));
    return true;
  }

  return false;
}

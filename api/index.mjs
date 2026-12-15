// Vercel Function entry: every /api/* request is rewritten here (vercel.json).
// The static frontend in dist/ is served by Vercel's CDN; this only runs the gateway.
import { attachDatabasePool } from '@vercel/functions';

// Vercel serves over HTTPS: mark the session cookie Secure and check Origin against https://<host>.
process.env.COOKIE_SECURE ??= '1';

const { createApp } = await import('../backend/src/server.mjs');

let app;
function getApp() {
  // Keep one gateway per instance; retry on the next request if start-up failed (e.g. database down).
  app ??= createApp({ file: process.env.DATABASE_URL }).then(
    created => {
      if (created.store.kind === 'postgres') attachDatabasePool(created.store.db);
      return created;
    },
    error => {
      app = undefined;
      throw error;
    },
  );
  return app;
}

export default async function handler(req, res) {
  let server;
  try {
    ({ server } = await getApp());
  } catch (error) {
    console.error('gateway start-up failed', error);
    res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ code: 'UNAVAILABLE', message: 'Máy chủ chưa sẵn sàng. Vui lòng thử lại sau.' }));
    return;
  }
  // The server's own 'request' listener does routing, sessions and error handling.
  await new Promise(resolve => {
    res.once('finish', resolve);
    res.once('close', resolve);
    server.emit('request', req, res);
  });
}

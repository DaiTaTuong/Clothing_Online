// Short work that outlives the HTTP response (2D renders, handing a try-on job to the AI service).
// A long-running Node server keeps such promises alive on its own. A Vercel Function
// is frozen once the response ends, so there the promise is handed to waitUntil,
// which keeps the invocation running until it settles or maxDuration is reached.
const { waitUntil } = process.env.VERCEL ? await import('@vercel/functions') : {};

export const serverless = Boolean(process.env.VERCEL);

export function keepAlive(promise) {
  waitUntil?.(promise);
  return promise;
}

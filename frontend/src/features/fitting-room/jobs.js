import { api } from '../../app/api.js';

function pause(signal) {
  return new Promise((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, 1000);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
  });
}

export async function waitForTryOn(initial, signal, onUpdate) {
  let job = initial;
  const deadline = Date.now() + 15 * 60 * 1000;
  while (['queued', 'processing'].includes(job.status)) {
    onUpdate(job);
    if (Date.now() > deadline) throw new Error('Tác vụ đang mất nhiều thời gian. Bạn có thể thử kiểm tra lại sau.');
    await pause(signal);
    job = await api('/jobs/' + encodeURIComponent(job.jobId), 'GET', undefined, signal);
  }
  if (job.status !== 'completed' || !job.imageUrl) throw new Error(job.error || 'Model thử đồ chưa tạo được ảnh. Vui lòng thử lại.');
  onUpdate(job);
  return job;
}

export async function sourceImage(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Ảnh trước khi thử đã hết hạn hoặc không còn truy cập được.');
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Không đọc được ảnh nguồn.'));
    reader.readAsDataURL(blob);
  });
}

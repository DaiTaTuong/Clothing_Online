import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { waitForTryOn, sourceImage } from './jobs.js';

describe('frontend/src/features/fitting-room/jobs.js', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('waitForTryOn trả ngay nếu job đã completed và có imageUrl', async () => {
    const onUpdate = vi.fn();
    const initial = { jobId: 'j1', status: 'completed', imageUrl: '/api/media/m1' };
    const result = await waitForTryOn(initial, new AbortController().signal, onUpdate);
    expect(result).toEqual(initial);
    expect(onUpdate).toHaveBeenCalledWith(initial);
  });

  it('waitForTryOn poll từ queued -> processing -> completed', async () => {
    const responses = [
      { status: 'processing', jobId: 'j2' },
      { status: 'completed', jobId: 'j2', imageUrl: '/api/media/m2' },
    ];
    let idx = 0;
    global.fetch = vi.fn().mockImplementation(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(responses[idx++]),
    }));

    const onUpdate = vi.fn();
    const promise = waitForTryOn({ jobId: 'j2', status: 'queued' }, new AbortController().signal, onUpdate);
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(1000);
    const done = await promise;
    expect(done.imageUrl).toBe('/api/media/m2');
    expect(onUpdate).toHaveBeenCalledTimes(3);
  });

  it('waitForTryOn ném lỗi rõ ràng khi job chuyển sang failed hoặc completed nhưng thiếu imageUrl', async () => {
    const onUpdate = vi.fn();
    await expect(
      waitForTryOn({ jobId: 'j3', status: 'failed', error: 'GPU hết bộ nhớ' }, new AbortController().signal, onUpdate)
    ).rejects.toThrow('GPU hết bộ nhớ');

    await expect(
      waitForTryOn({ jobId: 'j3b', status: 'completed', imageUrl: '' }, new AbortController().signal, onUpdate)
    ).rejects.toThrow('Model thử đồ chưa tạo được ảnh');
  });

  it('waitForTryOn [BVA]: quá hạn deadline 15 phút ném lỗi timeout', async () => {
    const nowSpy = vi.spyOn(Date, 'now');
    nowSpy.mockReturnValueOnce(0).mockReturnValueOnce(15 * 60 * 1000 + 1);
    await expect(
      waitForTryOn({ jobId: 'j-timeout', status: 'processing' }, new AbortController().signal, vi.fn())
    ).rejects.toThrow('mất nhiều thời gian');
  });

  it('waitForTryOn hủy ngay với AbortError khi signal đã aborted', async () => {
    const ac = new AbortController();
    ac.abort();
    await expect(waitForTryOn({ jobId: 'j4', status: 'queued' }, ac.signal, vi.fn())).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('sourceImage báo lỗi khi ảnh hết hạn (HTTP 404) và trả DataURL khi thành công', async () => {
    vi.useRealTimers();
    global.fetch = vi.fn().mockResolvedValueOnce({ ok: false, status: 404 });
    await expect(sourceImage('/api/media/expired', new AbortController().signal)).rejects.toThrow('hết hạn');

    const blob = new Blob(['abc'], { type: 'image/png' });
    global.fetch = vi.fn().mockResolvedValueOnce({ ok: true, blob: async () => blob });
    const dataUrl = await sourceImage('/api/media/ok', new AbortController().signal);
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { api, tryUrl, trySetUrl } from './api.js';

describe('frontend/src/app/api.js', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('tryUrl và trySetUrl tạo đường dẫn đúng định dạng và encodeURIComponent', () => {
    expect(tryUrl()).toBe('/fitting-room');
    expect(tryUrl('rose-knit')).toBe('/fitting-room?item_id=rose-knit');
    expect(tryUrl('a b')).toBe('/fitting-room?item_id=a%20b');
    expect(trySetUrl([])).toBe('/fitting-room');
    expect(trySetUrl(['rose-knit', 'blue-jeans'])).toBe('/fitting-room?items=rose-knit%2Cblue-jeans');
  });

  it('api() gửi GET và parse JSON hợp lệ', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ status: 'ok' }),
    });
    const res = await api('/health');
    expect(res).toEqual({ status: 'ok' });
    expect(global.fetch).toHaveBeenCalledWith('/api/health', expect.objectContaining({ method: 'GET' }));
  });

  it('api() gửi POST kèm header Content-Type JSON và body', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      text: async () => JSON.stringify({ id: '1' }),
    });
    const res = await api('/orders', 'POST', { paymentMethod: 'cod' });
    expect(res.id).toBe('1');
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/orders',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentMethod: 'cod' }),
      })
    );
  });

  it('api() ném Error kèm status & code khi response lỗi JSON', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      text: async () => JSON.stringify({ code: 'FORBIDDEN', message: 'Không có quyền.' }),
    });
    await expect(api('/admin/overview')).rejects.toMatchObject({
      message: 'Không có quyền.',
      code: 'FORBIDDEN',
      status: 403,
    });
  });

  it('api() xử lý an toàn khi server trả HTML không phải JSON', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 502,
      text: async () => '<html>Bad Gateway</html>',
    });
    await expect(api('/session')).rejects.toMatchObject({
      status: 502,
      message: 'Lỗi máy chủ (502). Vui lòng thử lại.',
    });
  });
});

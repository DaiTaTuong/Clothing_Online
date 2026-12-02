import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { createApp } from '../backend/src/server.mjs';

// Chạy sau npm run build. Camera giả giúp test được hẹn giờ trên máy không có webcam.
const { server, store } = await createApp({ file: ':memory:', demo: false });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const output = '.runtime/qa/fitting-room';
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  await mkdir(output, { recursive: true });
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1440, height: 1024 } });
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    window.cameraTracks = [];
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await original(constraints);
      window.cameraTracks.push(...stream.getTracks());
      return stream;
    };
  });
  await page.goto(origin + '/fitting-room');
  await page.getByRole('heading', { name: 'Ảnh Của Bạn' }).waitFor();
  for (const selector of ['.fit-profile', '.fit-stage', '.fit-wardrobe']) assert.ok(await page.locator(selector).isVisible());
  assert.ok(await page.getByText('Đầm liền:', { exact: true }).isVisible());
  const profile = page.locator('.fit-profile');
  const wardrobe = page.locator('.fit-wardrobe');
  await page.getByRole('button', { name: 'Bật Camera', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('video')?.readyState >= 2);
  await page.locator('.camera-silhouette').waitFor();
  await page.getByRole('button', { name: '3s', exact: true }).click();
  await page.locator('.camera-countdown').waitFor();
  await page.getByRole('button', { name: 'Hủy hẹn giờ' }).click();
  assert.equal(await page.locator('.camera-countdown').count(), 0);
  const originalDimensions = await page.locator('video').evaluate(video => [video.videoWidth, video.videoHeight]);
  await page.getByRole('button', { name: '3s', exact: true }).click();
  await page.getByAltText('Ảnh người dùng', { exact: true }).waitFor();
  assert.deepEqual(await page.getByAltText('Ảnh người dùng', { exact: true }).evaluate(image => [image.naturalWidth, image.naturalHeight]), originalDimensions);
  assert.ok(await page.evaluate(() => window.cameraTracks.every(track => track.readyState === 'ended')));

  // Xác nhận hẹn giờ 5s được hủy khi đóng camera, không chụp muộn sau unmount.
  await page.getByRole('button', { name: 'Bật Camera', exact: true }).click();
  await page.locator('.camera-feedback').waitFor();
  if (await page.locator('.camera-silhouette').count()) {
    await page.getByRole('button', { name: '5s', exact: true }).click();
    await page.getByRole('button', { name: 'Đóng camera', exact: true }).click();
  } else {
    // Một số Chrome headless không cho cấp lại fake device sau lần capture đầu.
    await page.getByRole('button', { name: 'Tắt Camera', exact: true }).click();
  }
  assert.ok(await page.evaluate(() => window.cameraTracks.every(track => track.readyState === 'ended')));

  // Mock riêng AI để kiểm tra UI không phụ thuộc GPU/mô hình hoặc API bên ngoài.
  const png = await sharp({ create: { width: 768, height: 1024, channels: 3, background: '#dddddd' } }).png().toBuffer();
  await page.route('**/api/ai/validate-and-matting', route => route.fulfill({ json: {
    success: true, image: 'data:image/png;base64,' + png.toString('base64'),
    framing: 'full_body', framingLabel: 'Toàn thân', supportedSlots: ['top', 'bottom', 'outer', 'dress'],
  } }));
  await page.locator('input[type=file]').setInputFiles({ name: 'person.png', mimeType: 'image/png', buffer: png });
  await wardrobe.getByRole('button').filter({ hasText: 'Áo dệt kim Rosé' }).click();
  await profile.getByRole('button', { name: 'Bước 1: Kiểm tra & Tách nền' }).click();
  await profile.getByRole('button', { name: 'Đã tách nền trắng thành công' }).waitFor();
  assert.ok(await wardrobe.getByRole('button', { name: 'Bước 2: Bắt đầu phối đồ AI' }).isEnabled());
  await profile.getByRole('button', { name: 'Nửa người', exact: true }).click();
  assert.ok(await wardrobe.getByRole('button', { name: 'Bước 2: Bắt đầu phối đồ AI' }).isDisabled());
  assert.ok(await profile.getByRole('button', { name: 'Bước 1: Kiểm tra & Tách nền' }).isEnabled());

  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1024 });
    const overflow = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: innerWidth,
      elements: [...document.querySelectorAll('*')].filter(node => node.getBoundingClientRect().right > innerWidth + 1).slice(0, 6).map(node => ({ tag: node.tagName, className: node.className, right: node.getBoundingClientRect().right })) }));
    assert.ok(overflow.scroll <= width, `Overflow at ${width}px: ${JSON.stringify(overflow)}`);
    const frame = await page.getByTestId('model-frame').boundingBox();
    assert.ok(Math.abs(frame.width / frame.height - .75) < .01);
    if (width === 1440) {
      const columns = await Promise.all(['.fit-profile', '.fit-stage', '.fit-wardrobe'].map(selector => page.locator(selector).boundingBox()));
      assert.ok(columns[0].x < columns[1].x && columns[1].x < columns[2].x);
    }
    await page.screenshot({ path: `${output}/${width}.png`, fullPage: true });
  }

  // Từ chối quyền và trình duyệt không hỗ trợ phải có thông báo, không crash.
  for (const unsupported of [false, true]) {
    const fallback = await browser.newPage();
    fallback.on('pageerror', error => errors.push(error.message));
    await fallback.addInitScript(unsupported => {
      if (unsupported) Object.defineProperty(navigator, 'mediaDevices', { value: undefined });
      else navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Denied', 'NotAllowedError'));
    }, unsupported);
    await fallback.goto(origin + '/fitting-room');
    await fallback.getByRole('button', { name: 'Bật Camera', exact: true }).click();
    await fallback.locator('.camera-feedback[role=alert]').waitFor();
    assert.ok(await fallback.getByRole('button', { name: 'Chụp', exact: true }).isDisabled());
    await fallback.close();
  }
  assert.deepEqual(errors, []);
  console.log('Fitting smoke passed: 3 columns, 4 slots, camera capture/countdown/cleanup, permission errors, framing reset and 3 viewport sizes. AI validation was mocked.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  store.db.close();
}

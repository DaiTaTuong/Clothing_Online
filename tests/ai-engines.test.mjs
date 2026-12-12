import test from 'node:test';
import assert from 'node:assert/strict';
import { CURRENT_ENGINE, configuredEngine, ENGINES, lifecycle } from '../backend/src/modules/tryon/engines.mjs';
import { providerSettings } from '../backend/src/modules/tryon/providers.mjs';

test('Vòng đời model thử đồ: CatVTON là engine hiện hành, HR-VITON và VITON-HD là bản cũ chọn lại được', async t => {
  const previous = { engine: process.env.VTON_ENGINE, url: process.env.AI_SERVICE_URL };
  t.after(() => {
    for (const [name, value] of [['VTON_ENGINE', previous.engine], ['AI_SERVICE_URL', previous.url]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });
  const use = engine => { if (engine === undefined) delete process.env.VTON_ENGINE; else process.env.VTON_ENGINE = engine; };

  await t.test('Thứ tự thế hệ và trạng thái của từng engine', () => {
    assert.equal(CURRENT_ENGINE, 'catvton');
    assert.deepEqual(Object.entries(ENGINES).map(([name, info]) => [name, info.generation, info.stage]),
      [['catvton', 3, 'current'], ['hr-viton', 2, 'legacy'], ['viton-hd', 1, 'deprecated']]);
  });

  await t.test('Không cấu hình hoặc cấu hình sai VTON_ENGINE thì dùng CatVTON', () => {
    for (const [value, expected] of [[undefined, 'catvton'], ['', 'catvton'], ['gemini', 'catvton'], [' HR-VITON ', 'hr-viton'], ['viton-hd', 'viton-hd']]) {
      use(value);
      assert.equal(configuredEngine(), expected, `VTON_ENGINE=${value}`);
    }
    use(undefined);
    assert.deepEqual(lifecycle('hr-viton'), { engine: 'hr-viton', label: 'HR-VITON', generation: 2, stage: 'legacy', current: 'catvton' });
    assert.equal(lifecycle('unknown').engine, 'catvton');
  });

  await t.test('Khả năng công bố cho giao diện đi theo engine đang chọn', () => {
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:5001';
    use(undefined);
    assert.deepEqual(providerSettings(), {
      aiCategories: ['tops', 'bottoms', 'dresses'], faceSwap: false, stylist: providerSettings().stylist,
      tryOnMethod: 'catvton', vtonEngine: 'catvton', vtonMaxGarments: 3, vtonSupportedSlots: ['top', 'outer', 'bottom', 'dress'],
    });
    for (const legacy of ['hr-viton', 'viton-hd']) {
      use(legacy);
      const settings = providerSettings();
      assert.equal(settings.vtonEngine, legacy);
      assert.deepEqual([settings.aiCategories, settings.vtonMaxGarments, settings.vtonSupportedSlots], [['tops'], 1, ['top']]);
    }
    delete process.env.AI_SERVICE_URL;
    assert.deepEqual(providerSettings().aiCategories, []);
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OPTION_FONT_SIZE,
  DEFAULT_STEM_FONT_SIZE,
  MAX_OPTION_FONT_SIZE,
  MAX_STEM_FONT_SIZE,
  MIN_OPTION_FONT_SIZE,
  MIN_STEM_FONT_SIZE,
  clampOptionFontSize,
  clampStemFontSize,
  loadPreferences,
  resolvePracticeLayoutMode,
  savePreferences,
} from './storage';
import {
  buildTimeCapsulePackage,
  collectAppLocalStorageSnapshot,
  restoreCapsuleFullOverwrite,
} from './timeCapsuleBackup';

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(k: string) {
      return map.get(k) ?? null;
    },
    key(i: number) {
      return Array.from(map.keys())[i] ?? null;
    },
    removeItem(k: string) {
      map.delete(k);
    },
    setItem(k: string, v: string) {
      map.set(k, v);
    },
  };
}

function withMockWindowStorage<T>(storage: Storage, fn: () => T): T {
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: storage,
  };
  try {
    return fn();
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
}

test('clampStemFontSize and clampOptionFontSize enforce ranges, rounding, and fallbacks', () => {
  assert.equal(clampStemFontSize(Number.NaN), DEFAULT_STEM_FONT_SIZE);
  assert.equal(clampStemFontSize(Number.POSITIVE_INFINITY), DEFAULT_STEM_FONT_SIZE);
  assert.equal(clampStemFontSize(8), MIN_STEM_FONT_SIZE);
  assert.equal(clampStemFontSize(40), MAX_STEM_FONT_SIZE);
  assert.equal(clampStemFontSize(20.6), 21);
  assert.equal(clampStemFontSize(17), 17);

  assert.equal(clampOptionFontSize(Number.NaN), DEFAULT_OPTION_FONT_SIZE);
  assert.equal(clampOptionFontSize(Number.NEGATIVE_INFINITY), DEFAULT_OPTION_FONT_SIZE);
  assert.equal(clampOptionFontSize(5), MIN_OPTION_FONT_SIZE);
  assert.equal(clampOptionFontSize(99), MAX_OPTION_FONT_SIZE);
  assert.equal(clampOptionFontSize(18.4), 18);
  assert.equal(clampOptionFontSize(15), 15);
});

test('resolvePracticeLayoutMode supports three modes and migrates legacy focusMode', () => {
  assert.equal(resolvePracticeLayoutMode('kaoshibao', false), 'kaoshibao');
  assert.equal(resolvePracticeLayoutMode('focus', false), 'focus');
  assert.equal(resolvePracticeLayoutMode('normal', true), 'normal');
  // Legacy users with only focusMode stored
  assert.equal(resolvePracticeLayoutMode(undefined, true), 'focus');
  assert.equal(resolvePracticeLayoutMode(undefined, false), 'normal');
  assert.equal(resolvePracticeLayoutMode(undefined, undefined), 'normal');
  // Invalid value falls back safely to legacy focusMode
  assert.equal(resolvePracticeLayoutMode('unknown', true), 'focus');
  assert.equal(resolvePracticeLayoutMode('unknown', false), 'normal');
});

test('loadPreferences migrates legacy medstats_prefs_v1 and clamps font sizes', () => {
  const legacyStore = createMemoryStorage({
    medstats_prefs_v1: JSON.stringify({
      focusMode: true,
      stemFontSize: 999,
      optionFontSize: 2,
    }),
  });

  const loaded = withMockWindowStorage(legacyStore, () => loadPreferences());
  assert.equal(loaded.practiceLayoutMode, 'focus');
  assert.equal(loaded.focusMode, true);
  assert.equal(loaded.stemFontSize, MAX_STEM_FONT_SIZE);
  assert.equal(loaded.optionFontSize, MIN_OPTION_FONT_SIZE);
  assert.equal(loaded.kaoshibaoShowMascot, false);
});

test('savePreferences and loadPreferences round-trip Kaoshibao mode and custom font sizes', () => {
  const store = createMemoryStorage();
  withMockWindowStorage(store, () => {
    const initial = loadPreferences();
    savePreferences({
      ...initial,
      practiceLayoutMode: 'kaoshibao',
      focusMode: false,
      stemFontSize: 22,
      optionFontSize: 19,
      kaoshibaoShowMascot: true,
    });

    const raw = store.getItem('medstats_prefs_v1');
    assert.ok(raw, 'medstats_prefs_v1 must keep exact legacy key name');

    const reloaded = loadPreferences();
    assert.equal(reloaded.practiceLayoutMode, 'kaoshibao');
    assert.equal(reloaded.focusMode, false);
    assert.equal(reloaded.stemFontSize, 22);
    assert.equal(reloaded.optionFontSize, 19);
    assert.equal(reloaded.kaoshibaoShowMascot, true);
  });
});

test('Time Capsule backup captures and restores font sizes and Kaoshibao mode via medstats_prefs_v1', async () => {
  const sourceStorage = createMemoryStorage({
    medstats_prefs_v1: JSON.stringify({
      theme: 'minimal',
      practiceLayoutMode: 'kaoshibao',
      focusMode: false,
      stemFontSize: 24,
      optionFontSize: 20,
      kaoshibaoShowMascot: true,
    }),
  });

  const snap = collectAppLocalStorageSnapshot({
    storage: sourceStorage,
    includeApiKeys: false,
  });
  const pkg = buildTimeCapsulePackage({
    ...snap,
    includeApiKeys: false,
    includesMedia: false,
  });

  const targetStorage = createMemoryStorage();
  await restoreCapsuleFullOverwrite(
    {
      fileName: 'capsule.json',
      fileSizeBytes: 512,
      isZip: false,
      capsule: pkg,
    },
    targetStorage
  );

  const restored = withMockWindowStorage(targetStorage, () => loadPreferences());
  assert.equal(restored.practiceLayoutMode, 'kaoshibao');
  assert.equal(restored.stemFontSize, 24);
  assert.equal(restored.optionFontSize, 20);
  assert.equal(restored.kaoshibaoShowMascot, true);
});

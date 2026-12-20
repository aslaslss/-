import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SOUND_SETTINGS,
  SOUND_SETTINGS_STORAGE_KEY,
  loadSoundSettings,
  playCardFlip,
  playCorrect,
  playDrawCard,
  playHeartDamage,
  playLevelUp,
  playPatHead,
  playPomodoroChime,
  playSkill,
  playStamp,
  playTickUrgent,
  playWrong,
  sanitizeSoundSettings,
  saveSoundSettings,
  unlockAudioContext,
} from './soundEngine.ts';
import {
  GLOBAL_AUTO_PROPS_ENABLED_KEY,
  resolveActivePaperDollPropsDetailed,
  resolvePaperDollPropViewportLayout,
  viewportDeltaToUncroppedPropDelta,
  type CharacterPaperDollPropsConfig,
} from './paperDollProps.ts';
import { collectAppLocalStorageSnapshot } from './timeCapsuleBackup.ts';

function makeConfig(
  overrides: Partial<CharacterPaperDollPropsConfig> = {}
): CharacterPaperDollPropsConfig {
  return {
    equippedProps: [],
    autoContextEnabled: true,
    unlockAllPreview: false,
    placements: {},
    ...overrides,
  };
}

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

test('sanitizeSoundSettings clamps volume and falls back safely', () => {
  assert.deepEqual(sanitizeSoundSettings(null), DEFAULT_SOUND_SETTINGS);
  assert.deepEqual(sanitizeSoundSettings(undefined), DEFAULT_SOUND_SETTINGS);
  assert.deepEqual(
    sanitizeSoundSettings({ enabled: false, volume: 2.5 }),
    { enabled: false, volume: 1 }
  );
  assert.deepEqual(
    sanitizeSoundSettings({ enabled: true, volume: -0.4 }),
    { enabled: true, volume: 0 }
  );
  assert.deepEqual(
    sanitizeSoundSettings({ enabled: 'yes', volume: 'not-a-number' }),
    DEFAULT_SOUND_SETTINGS
  );
  assert.deepEqual(
    sanitizeSoundSettings({ enabled: false, volume: 0.376 }),
    { enabled: false, volume: 0.38 }
  );
});

test('soundEngine is a silent no-op in Node without window or AudioContext', () => {
  assert.deepEqual(loadSoundSettings(), DEFAULT_SOUND_SETTINGS);
  assert.deepEqual(saveSoundSettings({ enabled: false, volume: 0.8 }), {
    enabled: false,
    volume: 0.8,
  });
  assert.doesNotThrow(() => {
    unlockAudioContext();
    playCorrect(1);
    playCorrect(5);
    playWrong();
    playCardFlip();
    playPatHead();
    playLevelUp();
    playPomodoroChime('focusDone', true);
    playPomodoroChime('breakDone', false);
    playDrawCard();
    playSkill();
    playHeartDamage();
    playStamp();
    playTickUrgent();
  });
});

test('manual catEars keeps headTop slot without mutating config and blocks auto headwear', () => {
  const config = makeConfig({
    equippedProps: ['catEars'],
    placements: {
      catEars: { xPct: 51, yPct: 11, scale: 1.05, rotationDeg: 2 },
    },
  });
  const snapshot = structuredClone(config);

  const night = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 5,
    globalAutoEnabled: true,
    localHour: 2,
  });
  assert.equal(night.activeProps.includes('catEars'), true);
  assert.equal(night.activeProps.includes('sleepCap'), false);
  assert.equal(night.activeProps.includes('coffee'), true);
  assert.equal(night.skippedForSlotConflict.includes('sleepCap'), true);

  const casual = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 5,
    globalAutoEnabled: true,
    isCasualChat: true,
  });
  assert.equal(casual.activeProps.includes('catEars'), true);
  assert.equal(casual.activeProps.includes('headphones'), false);

  const fever = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 5,
    globalAutoEnabled: true,
    isFever: true,
  });
  assert.equal(fever.activeProps.includes('catEars'), true);
  assert.equal(fever.activeProps.includes('crown'), false);
  // Lv.5 fever falls back to sunglasses when crown's headTop slot is occupied
  assert.equal(fever.activeProps.includes('sunglasses'), true);

  assert.deepEqual(config, snapshot);
});

test('manual glasses blocks auto sunglasses/glasses and triggers strict stethoscope fallback', () => {
  const config = makeConfig({
    equippedProps: ['glasses'],
  });

  const strict = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 2,
    globalAutoEnabled: true,
    consecutiveWrongCount: 3,
  });
  assert.equal(strict.activeProps.includes('glasses'), true);
  assert.equal(strict.activeProps.includes('blackboard'), true);
  assert.equal(strict.activeProps.includes('stethoscope'), true);
  assert.equal(
    strict.autoProps.some((p) => p.id === 'glasses'),
    false
  );

  const feverLv3 = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 3,
    globalAutoEnabled: true,
    isFever: true,
  });
  assert.equal(feverLv3.activeProps.includes('glasses'), true);
  assert.equal(feverLv3.activeProps.includes('sunglasses'), false);
  assert.equal(feverLv3.activeProps.includes('crown'), true);
});

test('context triggers obey thresholds, intimacy level, global toggle, and preview overrides', () => {
  const config = makeConfig();

  // consecutiveWrongCount = 2 does NOT trigger strict supervision
  const twoWrong = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 1,
    globalAutoEnabled: true,
    localHour: 14,
    consecutiveWrongCount: 2,
  });
  assert.deepEqual(twoWrong.activeScenarios, []);
  assert.deepEqual(twoWrong.activeProps, []);

  // consecutiveWrongCount = 3 triggers strict supervision
  const threeWrong = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 1,
    globalAutoEnabled: true,
    localHour: 14,
    consecutiveWrongCount: 3,
  });
  assert.deepEqual(threeWrong.activeScenarios, ['strict']);
  assert.equal(threeWrong.activeProps.includes('blackboard'), true);
  assert.equal(threeWrong.activeProps.includes('glasses'), true);

  // isStrictWarning triggers strict supervision even with 0 consecutiveWrongCount
  const reviewerWarn = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 1,
    globalAutoEnabled: true,
    localHour: 14,
    isStrictWarning: true,
  });
  assert.deepEqual(reviewerWarn.activeScenarios, ['strict']);
  assert.equal(reviewerWarn.activeProps.includes('blackboard'), true);

  // Casual chat triggers headphones
  const casual = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 1,
    globalAutoEnabled: true,
    localHour: 14,
    isCasualChat: true,
  });
  assert.deepEqual(casual.activeScenarios, ['casual']);
  assert.deepEqual(casual.activeProps, ['headphones']);

  // Late night (0..5) triggers sleepCap + coffee
  const night = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 1,
    globalAutoEnabled: true,
    localHour: 2,
  });
  assert.deepEqual(night.activeScenarios, ['night']);
  assert.equal(night.activeProps.includes('sleepCap'), true);
  assert.equal(night.activeProps.includes('coffee'), true);

  // Fever gives sunglasses for Lv.1-4 and crown for Lv.5
  const feverLv3 = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 3,
    globalAutoEnabled: true,
    localHour: 14,
    isFever: true,
  });
  assert.deepEqual(feverLv3.activeProps, ['sunglasses']);

  const feverLv5 = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 5,
    globalAutoEnabled: true,
    localHour: 14,
    isFever: true,
  });
  assert.deepEqual(feverLv5.activeProps, ['crown']);

  // globalAutoEnabled=false disables all auto-wear
  const disabled = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 5,
    globalAutoEnabled: false,
    localHour: 2,
    isFever: true,
    isCasualChat: true,
    isStrictWarning: true,
  });
  assert.deepEqual(disabled.activeProps, []);

  // previewContextScenario overrides globalAutoEnabled=false for previewing
  const preview = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 5,
    globalAutoEnabled: false,
    localHour: 14,
    previewContextScenario: 'casual',
  });
  assert.deepEqual(preview.activeScenarios, ['casual']);
  assert.deepEqual(preview.activeProps, ['headphones']);

  // Motion Lab scriptPropOverrides cleanly toggles props on top
  const scripted = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel: 1,
    globalAutoEnabled: true,
    localHour: 14,
    isCasualChat: true,
    scriptPropOverrides: { headphones: false, crown: true },
  });
  assert.deepEqual(scripted.activeProps, ['crown']);
});

test('Time Capsule snapshot includes sound settings and global 2D auto-wear toggle', () => {
  const store = createMemoryStorage({
    [SOUND_SETTINGS_STORAGE_KEY]: JSON.stringify({ enabled: true, volume: 0.7 }),
    [GLOBAL_AUTO_PROPS_ENABLED_KEY]: 'true',
    unrelated_other_key: 'skip',
  });

  const snapshot = collectAppLocalStorageSnapshot({
    storage: store,
    includeApiKeys: false,
  });

  assert.equal(SOUND_SETTINGS_STORAGE_KEY in snapshot.entries, true);
  assert.equal(GLOBAL_AUTO_PROPS_ENABLED_KEY in snapshot.entries, true);
  assert.equal('unrelated_other_key' in snapshot.entries, false);
});

test('2D Paper Doll props auto-fit head bounds cleanly in full-body and stay unclipped & proportional in face close-up', () => {
  const stageMetrics = {
    stageWidthPx: 112,
    stageHeightPx: 128,
    naturalWidth: 512,
    naturalHeight: 768,
    mode: 'sprite' as const,
    reuseScale: 1,
    reuseTranslateY: 0,
  };
  const bunnyHeadBounds = {
    headCenterX: 0.5,
    headTopY: 0.02,
    headHalfW: 0.14,
    headH: 0.18,
    bodyBottomY: 0.96,
    detected: true,
  };

  const fullCrop = { preset: 'full' as const, scale: 1.0, offsetYPct: 0 };
  const faceCrop = { preset: 'face' as const, scale: 2.85, offsetYPct: -1 };

  // Full body: sleepCap & coffee must be much smaller than the old hardcoded 48px / 36px SVGs
  const capFull = resolvePaperDollPropViewportLayout({
    propId: 'sleepCap',
    variant: 'normal',
    headBounds: bunnyHeadBounds,
    cropConfig: fullCrop,
    imageFitMetrics: stageMetrics,
  });
  const coffeeFull = resolvePaperDollPropViewportLayout({
    propId: 'coffee',
    variant: 'normal',
    headBounds: bunnyHeadBounds,
    cropConfig: fullCrop,
    imageFitMetrics: stageMetrics,
  });
  assert.equal(capFull.widthPx < 34, true, `sleepCap full width too big: ${capFull.widthPx}`);
  assert.equal(coffeeFull.widthPx < 24, true, `coffee full width too big: ${coffeeFull.widthPx}`);

  // Face close-up (2.85x): sleepCap must stay proportional (NOT 48 * 2.85 = 137px!) and top edge unclipped
  const capFace = resolvePaperDollPropViewportLayout({
    propId: 'sleepCap',
    variant: 'normal',
    headBounds: bunnyHeadBounds,
    cropConfig: faceCrop,
    imageFitMetrics: stageMetrics,
  });
  const capFaceTopEdgePct =
    capFace.yPct - (capFace.heightPx / 2 / stageMetrics.stageHeightPx) * 100;
  assert.equal(capFace.widthPx > capFull.widthPx, true);
  assert.equal(capFace.widthPx <= stageMetrics.stageWidthPx * 0.56, true);
  assert.equal(capFaceTopEdgePct >= 0.5, true, `sleepCap top edge clipped: ${capFaceTopEdgePct}%`);

  // Side prop (coffee) stays compact & tucked inside visible stage on face close-up
  const coffeeFace = resolvePaperDollPropViewportLayout({
    propId: 'coffee',
    variant: 'normal',
    headBounds: bunnyHeadBounds,
    cropConfig: faceCrop,
    imageFitMetrics: stageMetrics,
  });
  assert.equal(coffeeFace.widthPx <= stageMetrics.stageWidthPx * 0.26, true);
  assert.equal(coffeeFace.xPct >= 75 && coffeeFace.xPct <= 98, true);
  assert.equal(coffeeFace.yPct <= 98, true);

  // Extreme top-edge sprite + negative offsetYPct still never clips sleepCap above viewport
  const extremeTop = resolvePaperDollPropViewportLayout({
    propId: 'sleepCap',
    variant: 'normal',
    headBounds: { ...bunnyHeadBounds, headTopY: 0.0 },
    cropConfig: { preset: 'face', scale: 3.4, offsetYPct: -25 },
    imageFitMetrics: stageMetrics,
  });
  const extremeTopEdgePct =
    extremeTop.yPct -
    (extremeTop.heightPx / 2 / stageMetrics.stageHeightPx) * 100;
  assert.equal(extremeTopEdgePct >= 0.5, true, `extreme top clipped: ${extremeTopEdgePct}%`);

  // Chibi mode ignores normal face crop zoom
  const chibiWithFaceCrop = resolvePaperDollPropViewportLayout({
    propId: 'sleepCap',
    variant: 'chibi',
    headBounds: bunnyHeadBounds,
    cropConfig: faceCrop,
    imageFitMetrics: stageMetrics,
  });
  assert.equal(chibiWithFaceCrop.widthPx, capFull.widthPx);

  // Custom dragged placement projects with crop zoom & caps width safely
  const customGlasses = resolvePaperDollPropViewportLayout({
    propId: 'glasses',
    variant: 'normal',
    headBounds: bunnyHeadBounds,
    cropConfig: faceCrop,
    imageFitMetrics: stageMetrics,
    customPlacement: { xPct: 50, yPct: 24, scale: 1.5, rotationDeg: 4 },
  });
  assert.equal(customGlasses.isAutoFitted, false);
  assert.equal(customGlasses.rotationDeg, 4);
  assert.equal(customGlasses.widthPx <= stageMetrics.stageWidthPx * 0.72, true);

  // Drag delta scales inversely by cropScale so dragging tracks finger 1:1 in close-up
  const deltaFull = viewportDeltaToUncroppedPropDelta(
    28,
    0,
    'normal',
    fullCrop,
    stageMetrics
  );
  const deltaFace = viewportDeltaToUncroppedPropDelta(
    28,
    0,
    'normal',
    faceCrop,
    stageMetrics
  );
  assert.equal(Math.abs(deltaFull.dxPct / deltaFace.dxPct - 2.85) < 0.01, true);
});

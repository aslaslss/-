import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_MOOD_FACE_ANCHOR_OFFSET,
  DEFAULT_MOOD_SYMBOL_OVERRIDE,
  DEFAULT_PAPER_DOLL_HEAD_BOUNDS,
  MOOD_FACE_ANCHOR_STORAGE_KEY,
  MOOD_FACE_ANCHOR_UPDATED_EVENT,
  MOOD_SYMBOL_OVERRIDES_STORAGE_KEY,
  analyzeHeadBoundsFromRgba,
  clampMoodFaceAnchorOffset,
  clampMoodSymbolOverride,
  computeRightSidePresetOffsetForSymbol,
  computeSemanticFaceAnchors,
  loadCharacterMoodSymbolOverrides,
  loadMoodFaceAnchorConfig,
  loadMoodSymbolOverride,
  makeMoodFaceAnchorSlotKey,
  makeMoodSymbolOverrideSlotKey,
  projectCharacterPointToViewport,
  projectSemanticAnchorsToViewport,
  resetMoodFaceAnchorConfig,
  resetMoodSymbolOverride,
  resolveSymbolNormalizedPoint,
  saveMoodFaceAnchorConfig,
  saveMoodSymbolOverride,
  screenDeltaToNormalizedOffsetDelta,
  type ImageFitMetrics,
} from './moodFaceAnchor';
import type { CharacterNormalCropConfig } from './paperDollProps';

function makeRgbaSprite(
  width: number,
  height: number,
  paintRects: Array<{ x0: number; x1: number; y0: number; y1: number; alpha?: number }>
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (const rect of paintRects) {
    const a = rect.alpha ?? 255;
    for (let y = rect.y0; y <= rect.y1; y += 1) {
      if (y < 0 || y >= height) continue;
      for (let x = rect.x0; x <= rect.x1; x += 1) {
        if (x < 0 || x >= width) continue;
        const idx = (y * width + x) * 4;
        data[idx] = 200;
        data[idx + 1] = 180;
        data[idx + 2] = 190;
        data[idx + 3] = a;
      }
    }
  }
  return data;
}

test('analyzeHeadBoundsFromRgba falls back safely on empty or invalid buffers', () => {
  const empty = new Uint8ClampedArray(100 * 100 * 4);
  const resEmpty = analyzeHeadBoundsFromRgba(empty, 100, 100);
  assert.deepEqual(resEmpty, DEFAULT_PAPER_DOLL_HEAD_BOUNDS);
  assert.equal(resEmpty.detected, false);

  const invalid = analyzeHeadBoundsFromRgba(new Uint8ClampedArray(10), 100, 100);
  assert.deepEqual(invalid, DEFAULT_PAPER_DOLL_HEAD_BOUNDS);

  // Faint alpha <= 20 noise should be ignored as background
  const faint = makeRgbaSprite(80, 80, [{ x0: 10, x1: 60, y0: 10, y1: 70, alpha: 18 }]);
  assert.deepEqual(analyzeHeadBoundsFromRgba(faint, 80, 80), DEFAULT_PAPER_DOLL_HEAD_BOUNDS);
});

test('analyzeHeadBoundsFromRgba detects off-center head center, top, width, and body bottom', () => {
  // 100x100 sprite:
  // Head occupies x=[46..73] (center = 60px -> 0.60, full width = 28px -> halfW = 0.14), y=[10..29]
  // Wider torso/skirt occupies x=[32..87], y=[30..89] (body bottom = 90/100 = 0.90)
  const rgba = makeRgbaSprite(100, 100, [
    { x0: 46, x1: 73, y0: 10, y1: 29, alpha: 255 },
    { x0: 32, x1: 87, y0: 30, y1: 89, alpha: 255 },
  ]);
  const bounds = analyzeHeadBoundsFromRgba(rgba, 100, 100);

  assert.equal(bounds.detected, true);
  assert.ok(Math.abs(bounds.headTopY - 0.10) < 0.015, `headTopY=${bounds.headTopY}`);
  assert.ok(Math.abs(bounds.bodyBottomY - 0.90) < 0.015, `bodyBottomY=${bounds.bodyBottomY}`);
  assert.ok(Math.abs(bounds.headCenterX - 0.60) < 0.02, `headCenterX=${bounds.headCenterX}`);
  assert.ok(Math.abs(bounds.headHalfW - 0.14) < 0.02, `headHalfW=${bounds.headHalfW}`);
  assert.ok(Math.abs(bounds.headH - 0.16) < 0.02, `headH=${bounds.headH}`);
});

test('clampMoodFaceAnchorOffset enforces valid offset and spread bounds', () => {
  assert.deepEqual(clampMoodFaceAnchorOffset(undefined), DEFAULT_MOOD_FACE_ANCHOR_OFFSET);
  assert.deepEqual(
    clampMoodFaceAnchorOffset({ offsetX: 0.99, offsetY: -0.99, spread: 3.5 }),
    { offsetX: 0.3, offsetY: -0.3, spread: 1.5 }
  );
  assert.deepEqual(
    clampMoodFaceAnchorOffset({ offsetX: Number.NaN, offsetY: -0.1234, spread: 0.1 }),
    { offsetX: 0, offsetY: -0.123, spread: 0.55 }
  );
});

test('computeSemanticFaceAnchors applies offset, spread, and close-up aura lift', () => {
  const baseBounds = { ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS, detected: true };
  const fullAnchors = computeSemanticFaceAnchors(
    baseBounds,
    { offsetX: 0.05, offsetY: -0.02, spread: 1.25 },
    { preset: 'full', scale: 1 }
  );
  const faceAnchors = computeSemanticFaceAnchors(
    baseBounds,
    { offsetX: 0.05, offsetY: -0.02, spread: 1.25 },
    { preset: 'face', scale: 2.85 }
  );

  assert.ok(Math.abs(fullAnchors.effCenterX - 0.55) < 1e-6);
  assert.ok(Math.abs(fullAnchors.effTopY - 0.06) < 1e-6);
  assert.ok(Math.abs(fullAnchors.effHalfW - 0.14 * 1.25) < 1e-6);

  // Bilateral points widen proportionally with spread
  const defaultAnchors = computeSemanticFaceAnchors(baseBounds, DEFAULT_MOOD_FACE_ANCHOR_OFFSET);
  const wideSpan = fullAnchors.bilateralRight.x - fullAnchors.bilateralLeft.x;
  const defaultSpan = defaultAnchors.bilateralRight.x - defaultAnchors.bilateralLeft.x;
  assert.ok(Math.abs(wideSpan / defaultSpan - 1.25) < 1e-6);

  // Close-up framing shifts auraCenter upward compared with full-body framing
  assert.ok(faceAnchors.auraCenter.y < fullAnchors.auraCenter.y);
});

test('projectCharacterPointToViewport and screenDeltaToNormalizedOffsetDelta match 1:1 across zoom presets', () => {
  const fitMetrics: ImageFitMetrics = {
    stageWidthPx: 196,
    stageHeightPx: 212,
    naturalWidth: 640,
    naturalHeight: 960,
    mode: 'sprite',
  };

  const presets: CharacterNormalCropConfig[] = [
    { preset: 'full', scale: 1.0, offsetYPct: 0 },
    { preset: 'bust', scale: 2.15, offsetYPct: 7 },
    { preset: 'face', scale: 2.85, offsetYPct: 11 },
  ];

  const dxPx = 18;
  const dyPx = -14;

  for (const cropConfig of presets) {
    const p0 = { x: 0.52, y: 0.20 };
    const { dOffsetX, dOffsetY } = screenDeltaToNormalizedOffsetDelta(
      dxPx,
      dyPx,
      cropConfig,
      fitMetrics
    );
    const projected0 = projectCharacterPointToViewport(p0, cropConfig, fitMetrics);
    const projected1 = projectCharacterPointToViewport(
      { x: p0.x + dOffsetX, y: p0.y + dOffsetY },
      cropConfig,
      fitMetrics
    );

    const movedXPx = ((projected1.rawXPct - projected0.rawXPct) / 100) * fitMetrics.stageWidthPx;
    const movedYPx = ((projected1.rawYPct - projected0.rawYPct) / 100) * fitMetrics.stageHeightPx;

    assert.ok(
      Math.abs(movedXPx - dxPx) < 1e-4,
      `preset=${cropConfig.preset} movedXPx=${movedXPx} expected=${dxPx}`
    );
    assert.ok(
      Math.abs(movedYPx - dyPx) < 1e-4,
      `preset=${cropConfig.preset} movedYPx=${movedYPx} expected=${dyPx}`
    );
  }
});

test('computeSemanticFaceAnchors places default side and forehead anchors clearly right of face', () => {
  const anchors = computeSemanticFaceAnchors(
    { ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS, detected: true },
    DEFAULT_MOOD_FACE_ANCHOR_OFFSET
  );
  assert.ok(
    anchors.side.x >= anchors.effCenterX + anchors.effHalfW * 1.25,
    `side.x=${anchors.side.x} should clear right edge of head`
  );
  assert.ok(
    anchors.forehead.x >= anchors.effCenterX + anchors.effHalfW * 0.85,
    `forehead.x=${anchors.forehead.x} should sit at outer right temple`
  );
});

test('projectSemanticAnchorsToViewport clamps extreme coordinates to safe [8..92] viewport bounds', () => {
  const fitMetrics: ImageFitMetrics = {
    stageWidthPx: 196,
    stageHeightPx: 212,
    naturalWidth: 512,
    naturalHeight: 768,
    mode: 'sprite',
  };
  const extremeCrop: CharacterNormalCropConfig = {
    preset: 'face',
    scale: 3.4,
    offsetYPct: -30,
  };
  const anchors = computeSemanticFaceAnchors(
    {
      headCenterX: 0.18,
      headTopY: 0.02,
      headHalfW: 0.30,
      headH: 0.18,
      bodyBottomY: 0.96,
      detected: true,
    },
    { offsetX: -0.25, offsetY: -0.25, spread: 1.5 },
    extremeCrop
  );

  const projected = projectSemanticAnchorsToViewport(anchors, extremeCrop, fitMetrics);
  for (const pt of Object.values(projected)) {
    assert.ok(pt.xPct >= 8 && pt.xPct <= 92, `xPct out of bounds: ${pt.xPct}`);
    assert.ok(pt.yPct >= 8 && pt.yPct <= 92, `yPct out of bounds: ${pt.yPct}`);
  }
});

test('load/save/reset moodFaceAnchorConfig isolates normal, chibi, and live2d slots and fires update events', () => {
  const store = new Map<string, string>();
  const events: Array<{ type: string; detail: unknown }> = [];

  class MockCustomEvent<T = unknown> {
    type: string;
    detail: T;
    constructor(type: string, init?: { detail?: T }) {
      this.type = type;
      this.detail = init?.detail as T;
    }
  }

  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevCustomEvent = (globalThis as { CustomEvent?: unknown }).CustomEvent;

  (globalThis as { CustomEvent?: unknown }).CustomEvent = MockCustomEvent;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
    dispatchEvent: (ev: { type: string; detail: unknown }) => {
      events.push(ev);
      return true;
    },
  };

  try {
    assert.equal(makeMoodFaceAnchorSlotKey('lingxi', 'normal'), 'lingxi_normal');
    assert.equal(makeMoodFaceAnchorSlotKey('lingxi', 'chibi'), 'lingxi_chibi');
    assert.equal(makeMoodFaceAnchorSlotKey('lingxi', 'live2d'), 'lingxi_live2d');

    saveMoodFaceAnchorConfig('lingxi', 'normal', { offsetX: 0.08, offsetY: -0.04, spread: 0.85 });
    saveMoodFaceAnchorConfig('lingxi', 'chibi', { offsetX: -0.06, offsetY: 0.05, spread: 1.2 });
    saveMoodFaceAnchorConfig('lingxi', 'live2d', { offsetX: 0.02, offsetY: 0.09, spread: 1.05 });

    assert.deepEqual(loadMoodFaceAnchorConfig('lingxi', 'normal'), {
      offsetX: 0.08,
      offsetY: -0.04,
      spread: 0.85,
    });
    assert.deepEqual(loadMoodFaceAnchorConfig('lingxi', 'chibi'), {
      offsetX: -0.06,
      offsetY: 0.05,
      spread: 1.2,
    });
    assert.deepEqual(loadMoodFaceAnchorConfig('lingxi', 'live2d'), {
      offsetX: 0.02,
      offsetY: 0.09,
      spread: 1.05,
    });

    assert.ok(store.has(MOOD_FACE_ANCHOR_STORAGE_KEY));
    assert.equal(events.length, 3);
    assert.equal(events[0].type, MOOD_FACE_ANCHOR_UPDATED_EVENT);

    resetMoodFaceAnchorConfig('lingxi', 'normal');
    assert.deepEqual(loadMoodFaceAnchorConfig('lingxi', 'normal'), DEFAULT_MOOD_FACE_ANCHOR_OFFSET);
    // Resetting normal leaves chibi & live2d untouched
    assert.equal(loadMoodFaceAnchorConfig('lingxi', 'chibi').spread, 1.2);
    assert.equal(loadMoodFaceAnchorConfig('lingxi', 'live2d').offsetY, 0.09);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
    (globalThis as { CustomEvent?: unknown }).CustomEvent = prevCustomEvent;
  }
});

test('per-symbol mood overrides clamp, isolate by character/variant/symbol, and compute right-side preset', () => {
  assert.deepEqual(
    clampMoodSymbolOverride({ offsetX: 1.2, offsetY: -1.5, scale: 3.0 }),
    { offsetX: 0.45, offsetY: -0.45, scale: 1.6 }
  );
  assert.deepEqual(
    clampMoodSymbolOverride({ offsetX: Number.NaN, offsetY: 0.05, scale: 0.1 }),
    { offsetX: 0, offsetY: 0.05, scale: 0.45 }
  );

  const sem = computeSemanticFaceAnchors(
    { ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS, detected: true },
    DEFAULT_MOOD_FACE_ANCHOR_OFFSET
  );
  const rightPreset = computeRightSidePresetOffsetForSymbol(sem, 'steam', 'side', 0.85);
  const resolvedRight = resolveSymbolNormalizedPoint(sem, 'steam', 'side', rightPreset);
  assert.ok(
    resolvedRight.x >= sem.effCenterX + sem.effHalfW * 1.3,
    `resolvedRight.x=${resolvedRight.x} should sit right of head`
  );
  assert.equal(rightPreset.scale, 0.85);

  const store = new Map<string, string>();
  const events: Array<{ type: string; detail: unknown }> = [];
  class MockCustomEvent<T = unknown> {
    type: string;
    detail: T;
    constructor(type: string, init?: { detail?: T }) {
      this.type = type;
      this.detail = init?.detail as T;
    }
  }
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevCustomEvent = (globalThis as { CustomEvent?: unknown }).CustomEvent;
  (globalThis as { CustomEvent?: unknown }).CustomEvent = MockCustomEvent;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
    dispatchEvent: (ev: { type: string; detail: unknown }) => {
      events.push(ev);
      return true;
    },
  };

  try {
    assert.equal(
      makeMoodSymbolOverrideSlotKey('lingxi', 'normal', 'sweat'),
      'lingxi_normal_sweat'
    );
    saveMoodSymbolOverride('lingxi', 'normal', 'sweat', {
      offsetX: 0.12,
      offsetY: -0.05,
      scale: 0.8,
    });
    saveMoodSymbolOverride('lingxi', 'normal', 'anger', {
      offsetX: -0.03,
      offsetY: 0.04,
      scale: 1.25,
    });
    saveMoodSymbolOverride('lingxi', 'chibi', 'sweat', {
      offsetX: 0.2,
      offsetY: 0.01,
      scale: 0.9,
    });

    assert.deepEqual(loadMoodSymbolOverride('lingxi', 'normal', 'sweat'), {
      offsetX: 0.12,
      offsetY: -0.05,
      scale: 0.8,
    });
    const normalMap = loadCharacterMoodSymbolOverrides('lingxi', 'normal');
    assert.equal(normalMap.sweat?.scale, 0.8);
    assert.equal(normalMap.anger?.scale, 1.25);
    assert.equal(loadMoodSymbolOverride('lingxi', 'chibi', 'sweat').offsetX, 0.2);

    assert.ok(store.has(MOOD_SYMBOL_OVERRIDES_STORAGE_KEY));
    assert.equal(events.length, 3);

    resetMoodSymbolOverride('lingxi', 'normal', 'sweat');
    assert.deepEqual(
      loadMoodSymbolOverride('lingxi', 'normal', 'sweat'),
      DEFAULT_MOOD_SYMBOL_OVERRIDE
    );
    assert.equal(loadMoodSymbolOverride('lingxi', 'normal', 'anger').scale, 1.25);
    assert.equal(loadMoodSymbolOverride('lingxi', 'chibi', 'sweat').offsetX, 0.2);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
    (globalThis as { CustomEvent?: unknown }).CustomEvent = prevCustomEvent;
  }
});

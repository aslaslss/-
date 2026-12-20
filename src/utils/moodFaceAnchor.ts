import type { CharacterNormalCropConfig } from './paperDollProps';
import type { MotionSymbolPos, MotionSymbolType } from './motionScriptRuntime';

export const MOOD_FACE_ANCHOR_STORAGE_KEY = 'companion_mood_face_anchor_v1';
export const MOOD_SYMBOL_OVERRIDES_STORAGE_KEY = 'companion_mood_symbol_overrides_v1';
export const MOOD_HALO_STORAGE_KEY = 'companion_mood_halo_v1';
export const MOOD_FACE_ANCHOR_UPDATED_EVENT = 'medstats:mood-face-anchor-updated';

export type MoodAnchorVariant = 'normal' | 'chibi' | 'live2d' | '3d';

export interface PaperDollHeadBounds {
  headCenterX: number;
  headTopY: number;
  headHalfW: number;
  headH: number;
  bodyBottomY: number;
  detected: boolean;
}

export const DEFAULT_PAPER_DOLL_HEAD_BOUNDS: PaperDollHeadBounds = {
  headCenterX: 0.5,
  headTopY: 0.08,
  headHalfW: 0.14,
  headH: 0.18,
  bodyBottomY: 0.96,
  detected: false,
};

export interface MoodFaceAnchorOffset {
  /** Normalized face center horizontal offset (-0.30 ~ +0.30) */
  offsetX: number;
  /** Normalized face center vertical offset (-0.30 ~ +0.30) */
  offsetY: number;
  /** Lateral spread multiplier for bilateral/cheek/side symbols (0.55 ~ 1.50) */
  spread: number;
}

export const DEFAULT_MOOD_FACE_ANCHOR_OFFSET: MoodFaceAnchorOffset = {
  offsetX: 0,
  offsetY: 0,
  spread: 1.0,
};

export interface MoodSymbolOverride {
  /** Normalized character coordinate delta X relative to semantic anchor (-0.45 ~ +0.45) */
  offsetX: number;
  /** Normalized character coordinate delta Y relative to semantic anchor (-0.45 ~ +0.45) */
  offsetY: number;
  /** Vector symbol scale multiplier (0.45 ~ 1.60) */
  scale: number;
}

export const DEFAULT_MOOD_SYMBOL_OVERRIDE: MoodSymbolOverride = {
  offsetX: 0,
  offsetY: 0,
  scale: 1.0,
};

export type MoodHaloStyle = 'auto' | 'brand' | 'warm' | 'dreamy' | 'sakura';

export interface MoodHaloConfig {
  enabled: boolean;
  style: MoodHaloStyle;
  /** Ambient halo intensity multiplier (0.25 ~ 1.50) */
  intensity: number;
}

export const DEFAULT_MOOD_HALO_CONFIG: MoodHaloConfig = {
  enabled: true,
  style: 'auto',
  intensity: 1.0,
};

export const MOOD_SYMBOL_LABEL_MAP: Record<MotionSymbolType, string> = {
  anger: '青筋',
  sweat: '冷汗滴',
  blush: '害羞腮红',
  heart: '发光爱心',
  flower: '治愈小花',
  sparkle: '星芒闪烁',
  note: '音符闪光',
  laugh: '爆笑弧线',
  steam: '生气蒸汽',
  dots: '无语省略号',
  alert: '惊叹问号',
};

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface SemanticFaceAnchors {
  effCenterX: number;
  effTopY: number;
  effHalfW: number;
  headH: number;
  forehead: NormalizedPoint;
  side: NormalizedPoint;
  cheekLeft: NormalizedPoint;
  cheekRight: NormalizedPoint;
  bilateralLeft: NormalizedPoint;
  bilateralRight: NormalizedPoint;
  crown: NormalizedPoint;
  auraCenter: NormalizedPoint;
}

export interface ImageFitMetrics {
  stageWidthPx: number;
  stageHeightPx: number;
  naturalWidth: number;
  naturalHeight: number;
  mode: 'sprite' | 'avatar-fallback';
  /** Extra outer stage scale (e.g. cross-variant reuseScale), default 1 */
  reuseScale?: number;
  /** Extra vertical shift in px (e.g. reuseTranslateY), default 0 */
  reuseTranslateY?: number;
}

export interface ViewportAnchorPoint {
  /** Safe viewport percentage horizontally clamped to [8, 92] */
  xPct: number;
  /** Safe viewport percentage vertically clamped to [8, 92] */
  yPct: number;
  /** Unclamped viewport percentage horizontally */
  rawXPct: number;
  /** Unclamped viewport percentage vertically */
  rawYPct: number;
}

export interface ProjectedSemanticAnchors {
  forehead: ViewportAnchorPoint;
  side: ViewportAnchorPoint;
  cheekLeft: ViewportAnchorPoint;
  cheekRight: ViewportAnchorPoint;
  bilateralLeft: ViewportAnchorPoint;
  bilateralRight: ViewportAnchorPoint;
  crown: ViewportAnchorPoint;
  auraCenter: ViewportAnchorPoint;
}

export type CalibrationSampleSymbolId = 'sweat' | 'sparkle' | 'anger';

export const CALIBRATION_SAMPLE_SYMBOLS: ReadonlyArray<{
  id: CalibrationSampleSymbolId;
  label: string;
  symbol: { type: MotionSymbolType; pos: MotionSymbolPos };
}> = [
  {
    id: 'sweat',
    label: '测答错冷汗',
    symbol: { type: 'sweat', pos: 'side' },
  },
  {
    id: 'sparkle',
    label: '测答对星芒',
    symbol: { type: 'sparkle', pos: 'side' },
  },
  {
    id: 'anger',
    label: '额头青筋',
    symbol: { type: 'anger', pos: 'forehead' },
  },
] as const;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function makeMoodFaceAnchorSlotKey(
  characterId: string,
  variant: MoodAnchorVariant
): string {
  return `${characterId}_${variant}`;
}

export function clampMoodFaceAnchorOffset(
  raw: Partial<MoodFaceAnchorOffset> | null | undefined
): MoodFaceAnchorOffset {
  const offsetX =
    typeof raw?.offsetX === 'number' && Number.isFinite(raw.offsetX)
      ? Math.round(clamp(raw.offsetX, -0.3, 0.3) * 1000) / 1000
      : DEFAULT_MOOD_FACE_ANCHOR_OFFSET.offsetX;
  const offsetY =
    typeof raw?.offsetY === 'number' && Number.isFinite(raw.offsetY)
      ? Math.round(clamp(raw.offsetY, -0.3, 0.3) * 1000) / 1000
      : DEFAULT_MOOD_FACE_ANCHOR_OFFSET.offsetY;
  const spread =
    typeof raw?.spread === 'number' && Number.isFinite(raw.spread)
      ? Math.round(clamp(raw.spread, 0.55, 1.5) * 100) / 100
      : DEFAULT_MOOD_FACE_ANCHOR_OFFSET.spread;
  return { offsetX, offsetY, spread };
}

function readAllMoodFaceAnchorMap(): Record<string, MoodFaceAnchorOffset> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MOOD_FACE_ANCHOR_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, MoodFaceAnchorOffset> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        out[key] = clampMoodFaceAnchorOffset(
          val as Partial<MoodFaceAnchorOffset>
        );
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function loadMoodFaceAnchorConfig(
  characterId: string,
  variant: MoodAnchorVariant
): MoodFaceAnchorOffset {
  if (!characterId) return { ...DEFAULT_MOOD_FACE_ANCHOR_OFFSET };
  const all = readAllMoodFaceAnchorMap();
  const entry = all[makeMoodFaceAnchorSlotKey(characterId, variant)];
  return entry
    ? clampMoodFaceAnchorOffset(entry)
    : { ...DEFAULT_MOOD_FACE_ANCHOR_OFFSET };
}

export function saveMoodFaceAnchorConfig(
  characterId: string,
  variant: MoodAnchorVariant,
  config: Partial<MoodFaceAnchorOffset>
): MoodFaceAnchorOffset {
  const clamped = clampMoodFaceAnchorOffset(config);
  if (typeof window === 'undefined' || !characterId) return clamped;
  const key = makeMoodFaceAnchorSlotKey(characterId, variant);
  try {
    const all = readAllMoodFaceAnchorMap();
    all[key] = clamped;
    window.localStorage.setItem(
      MOOD_FACE_ANCHOR_STORAGE_KEY,
      JSON.stringify(all)
    );
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(
    new CustomEvent(MOOD_FACE_ANCHOR_UPDATED_EVENT, {
      detail: { characterId, variant, key },
    })
  );
  return clamped;
}

export function resetMoodFaceAnchorConfig(
  characterId: string,
  variant: MoodAnchorVariant
): MoodFaceAnchorOffset {
  const def = { ...DEFAULT_MOOD_FACE_ANCHOR_OFFSET };
  if (typeof window === 'undefined' || !characterId) return def;
  const key = makeMoodFaceAnchorSlotKey(characterId, variant);
  try {
    const all = readAllMoodFaceAnchorMap();
    delete all[key];
    window.localStorage.setItem(
      MOOD_FACE_ANCHOR_STORAGE_KEY,
      JSON.stringify(all)
    );
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(
    new CustomEvent(MOOD_FACE_ANCHOR_UPDATED_EVENT, {
      detail: { characterId, variant, key },
    })
  );
  return def;
}

export function makeMoodSymbolOverrideSlotKey(
  characterId: string,
  variant: MoodAnchorVariant,
  symbolType: MotionSymbolType
): string {
  return `${characterId}_${variant}_${symbolType}`;
}

export function clampMoodSymbolOverride(
  raw: Partial<MoodSymbolOverride> | null | undefined
): MoodSymbolOverride {
  const offsetX =
    typeof raw?.offsetX === 'number' && Number.isFinite(raw.offsetX)
      ? Math.round(clamp(raw.offsetX, -0.45, 0.45) * 10000) / 10000
      : DEFAULT_MOOD_SYMBOL_OVERRIDE.offsetX;
  const offsetY =
    typeof raw?.offsetY === 'number' && Number.isFinite(raw.offsetY)
      ? Math.round(clamp(raw.offsetY, -0.45, 0.45) * 10000) / 10000
      : DEFAULT_MOOD_SYMBOL_OVERRIDE.offsetY;
  const scale =
    typeof raw?.scale === 'number' && Number.isFinite(raw.scale)
      ? Math.round(clamp(raw.scale, 0.45, 1.6) * 100) / 100
      : DEFAULT_MOOD_SYMBOL_OVERRIDE.scale;
  return { offsetX, offsetY, scale };
}

function readAllMoodSymbolOverrideMap(): Record<string, MoodSymbolOverride> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MOOD_SYMBOL_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, MoodSymbolOverride> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        out[key] = clampMoodSymbolOverride(val as Partial<MoodSymbolOverride>);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function loadMoodSymbolOverride(
  characterId: string,
  variant: MoodAnchorVariant,
  symbolType: MotionSymbolType
): MoodSymbolOverride {
  if (!characterId) return { ...DEFAULT_MOOD_SYMBOL_OVERRIDE };
  const all = readAllMoodSymbolOverrideMap();
  const entry = all[makeMoodSymbolOverrideSlotKey(characterId, variant, symbolType)];
  return entry
    ? clampMoodSymbolOverride(entry)
    : { ...DEFAULT_MOOD_SYMBOL_OVERRIDE };
}

export function loadCharacterMoodSymbolOverrides(
  characterId: string,
  variant: MoodAnchorVariant
): Partial<Record<MotionSymbolType, MoodSymbolOverride>> {
  if (!characterId) return {};
  const prefix = `${characterId}_${variant}_`;
  const all = readAllMoodSymbolOverrideMap();
  const result: Partial<Record<MotionSymbolType, MoodSymbolOverride>> = {};
  for (const [key, val] of Object.entries(all)) {
    if (key.startsWith(prefix)) {
      const symType = key.slice(prefix.length) as MotionSymbolType;
      if (symType in MOOD_SYMBOL_LABEL_MAP) {
        result[symType] = clampMoodSymbolOverride(val);
      }
    }
  }
  return result;
}

export function saveMoodSymbolOverride(
  characterId: string,
  variant: MoodAnchorVariant,
  symbolType: MotionSymbolType,
  config: Partial<MoodSymbolOverride>
): MoodSymbolOverride {
  const clamped = clampMoodSymbolOverride(config);
  if (typeof window === 'undefined' || !characterId) return clamped;
  const key = makeMoodSymbolOverrideSlotKey(characterId, variant, symbolType);
  try {
    const all = readAllMoodSymbolOverrideMap();
    all[key] = clamped;
    window.localStorage.setItem(
      MOOD_SYMBOL_OVERRIDES_STORAGE_KEY,
      JSON.stringify(all)
    );
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(
    new CustomEvent(MOOD_FACE_ANCHOR_UPDATED_EVENT, {
      detail: { characterId, variant, symbolType, key },
    })
  );
  return clamped;
}

export function resetMoodSymbolOverride(
  characterId: string,
  variant: MoodAnchorVariant,
  symbolType: MotionSymbolType
): MoodSymbolOverride {
  const def = { ...DEFAULT_MOOD_SYMBOL_OVERRIDE };
  if (typeof window === 'undefined' || !characterId) return def;
  const key = makeMoodSymbolOverrideSlotKey(characterId, variant, symbolType);
  try {
    const all = readAllMoodSymbolOverrideMap();
    delete all[key];
    window.localStorage.setItem(
      MOOD_SYMBOL_OVERRIDES_STORAGE_KEY,
      JSON.stringify(all)
    );
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(
    new CustomEvent(MOOD_FACE_ANCHOR_UPDATED_EVENT, {
      detail: { characterId, variant, symbolType, key },
    })
  );
  return def;
}

export function clampMoodHaloConfig(
  raw: Partial<MoodHaloConfig> | null | undefined
): MoodHaloConfig {
  const validStyle: MoodHaloStyle =
    raw?.style === 'brand' ||
    raw?.style === 'warm' ||
    raw?.style === 'dreamy' ||
    raw?.style === 'sakura'
      ? raw.style
      : 'auto';
  const intensity =
    typeof raw?.intensity === 'number' && Number.isFinite(raw.intensity)
      ? Math.round(clamp(raw.intensity, 0.25, 1.5) * 100) / 100
      : DEFAULT_MOOD_HALO_CONFIG.intensity;
  return {
    enabled:
      typeof raw?.enabled === 'boolean'
        ? raw.enabled
        : DEFAULT_MOOD_HALO_CONFIG.enabled,
    style: validStyle,
    intensity,
  };
}

function readAllMoodHaloMap(): Record<string, MoodHaloConfig> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MOOD_HALO_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, MoodHaloConfig> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        out[key] = clampMoodHaloConfig(val as Partial<MoodHaloConfig>);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function loadMoodHaloConfig(characterId: string): MoodHaloConfig {
  if (!characterId) return { ...DEFAULT_MOOD_HALO_CONFIG };
  const all = readAllMoodHaloMap();
  const entry = all[characterId];
  return entry ? clampMoodHaloConfig(entry) : { ...DEFAULT_MOOD_HALO_CONFIG };
}

export function saveMoodHaloConfig(
  characterId: string,
  config: Partial<MoodHaloConfig>
): MoodHaloConfig {
  const prev = loadMoodHaloConfig(characterId);
  const next = clampMoodHaloConfig({ ...prev, ...config });
  if (typeof window === 'undefined' || !characterId) return next;
  try {
    const all = readAllMoodHaloMap();
    all[characterId] = next;
    window.localStorage.setItem(MOOD_HALO_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(
    new CustomEvent(MOOD_FACE_ANCHOR_UPDATED_EVENT, {
      detail: { characterId, halo: next },
    })
  );
  return next;
}

export function resetMoodHaloConfig(characterId: string): MoodHaloConfig {
  const def = { ...DEFAULT_MOOD_HALO_CONFIG };
  if (typeof window === 'undefined' || !characterId) return def;
  try {
    const all = readAllMoodHaloMap();
    delete all[characterId];
    window.localStorage.setItem(MOOD_HALO_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(
    new CustomEvent(MOOD_FACE_ANCHOR_UPDATED_EVENT, {
      detail: { characterId, halo: def },
    })
  );
  return def;
}

export function getMoodHaloVisuals(
  config: MoodHaloConfig,
  themePrimaryHex: string,
  themeGlowHex: string
): { background: string; opacity: number } | null {
  if (!config.enabled) return null;
  const intensity = clamp(config.intensity, 0.25, 1.5);
  const style = config.style;
  if (style === 'warm') {
    return {
      background:
        'radial-gradient(circle, rgba(253, 224, 71, 0.50) 0%, rgba(251, 146, 60, 0.20) 52%, transparent 76%)',
      opacity: clamp(0.45 * intensity, 0.12, 0.92),
    };
  }
  if (style === 'dreamy') {
    return {
      background:
        'radial-gradient(circle, rgba(192, 132, 252, 0.44) 0%, rgba(56, 189, 248, 0.18) 54%, transparent 78%)',
      opacity: clamp(0.48 * intensity, 0.12, 0.92),
    };
  }
  if (style === 'sakura') {
    return {
      background:
        'radial-gradient(circle, rgba(244, 114, 182, 0.44) 0%, rgba(251, 207, 232, 0.20) 54%, transparent 78%)',
      opacity: clamp(0.48 * intensity, 0.12, 0.92),
    };
  }
  if (style === 'brand') {
    return {
      background: `radial-gradient(circle, ${themeGlowHex}78 0%, ${themePrimaryHex}2E 54%, transparent 78%)`,
      opacity: clamp(0.50 * intensity, 0.12, 0.95),
    };
  }
  // 'auto': subtle balanced glow
  return {
    background: `radial-gradient(circle, ${themeGlowHex}55 0%, ${themePrimaryHex}1E 54%, transparent 78%)`,
    opacity: clamp(0.32 * intensity, 0.10, 0.85),
  };
}

const headBoundsMemoryCache = new Map<string, PaperDollHeadBounds>();

export function getCachedPaperDollHeadBounds(
  cacheKey?: string | null
): PaperDollHeadBounds | null {
  if (!cacheKey) return null;
  return headBoundsMemoryCache.get(cacheKey) ?? null;
}

/**
 * Pure RGBA buffer analyzer for 2D transparent sprite head region detection.
 * Scans pixels with alpha > 20 to locate body top/bottom and upper-0.22 head width.
 */
export function analyzeHeadBoundsFromRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number
): PaperDollHeadBounds {
  if (!width || !height || data.length < width * height * 4) {
    return { ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS };
  }

  let headTopPx = height;
  let bodyBottomPx = -1;

  for (let y = 0; y < height; y += 1) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      if (data[rowOffset + x * 4 + 3] > 20) {
        if (y < headTopPx) headTopPx = y;
        if (y > bodyBottomPx) bodyBottomPx = y;
      }
    }
  }

  if (bodyBottomPx < 0 || bodyBottomPx - headTopPx < 4) {
    return { ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS };
  }

  const bodySpanPx = bodyBottomPx - headTopPx + 1;
  const headScanBottomPx = Math.min(
    bodyBottomPx,
    headTopPx + Math.max(3, Math.round(bodySpanPx * 0.22))
  );

  const rowCenters: number[] = [];
  const rowHalfWidths: number[] = [];

  for (let y = headTopPx; y <= headScanBottomPx; y += 1) {
    const rowOffset = y * width * 4;
    let minX = width;
    let maxX = -1;
    for (let x = 0; x < width; x += 1) {
      if (data[rowOffset + x * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
    if (maxX >= minX) {
      rowCenters.push((minX + maxX + 1) / (2 * width));
      rowHalfWidths.push((maxX - minX + 1) / (2 * width));
    }
  }

  if (rowCenters.length === 0) {
    return { ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS };
  }

  const sortedCenters = [...rowCenters].sort((a, b) => a - b);
  const sortedHalfW = [...rowHalfWidths].sort((a, b) => a - b);
  const medianCenter = sortedCenters[Math.floor(sortedCenters.length * 0.5)];
  // Use 75th percentile of head-band width so stray hair/ribbons do not over-widen bounds
  const headHalfW = clamp(
    sortedHalfW[Math.min(sortedHalfW.length - 1, Math.floor(sortedHalfW.length * 0.75))],
    0.09,
    0.30
  );
  const headTopY = clamp(headTopPx / height, 0.0, 0.65);
  const bodyBottomY = clamp((bodyBottomPx + 1) / height, headTopY + 0.12, 1.0);
  const bodyH = bodyBottomY - headTopY;
  const headH = clamp(bodyH * 0.20, 0.11, 0.34);

  return {
    headCenterX: clamp(medianCenter, 0.18, 0.82),
    headTopY,
    headHalfW,
    headH,
    bodyBottomY,
    detected: true,
  };
}

/**
 * Automatically detects the real head bounds of a 2D transparent sprite on an
 * offscreen 128px-max canvas. Cached in memory by image source URL and safely
 * falls back to standard portrait proportions on cross-origin or decode issues.
 */
export async function detectPaperDollHeadBounds(
  input: HTMLImageElement | string
): Promise<PaperDollHeadBounds> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS };
  }

  const srcKey =
    typeof input === 'string'
      ? input
      : input.currentSrc || input.src || '';
  if (srcKey && headBoundsMemoryCache.has(srcKey)) {
    return headBoundsMemoryCache.get(srcKey)!;
  }

  try {
    const imgEl =
      typeof input === 'string'
        ? await new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('image_load_failed'));
            img.src = input;
          })
        : input;

    const natW = imgEl.naturalWidth || imgEl.width;
    const natH = imgEl.naturalHeight || imgEl.height;
    if (!natW || !natH) {
      return { ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS };
    }

    const scale = Math.min(1, 128 / Math.max(natW, natH));
    const cw = Math.max(8, Math.round(natW * scale));
    const ch = Math.max(8, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return { ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS };
    }

    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(imgEl, 0, 0, cw, ch);
    const imageData = ctx.getImageData(0, 0, cw, ch);
    const bounds = analyzeHeadBoundsFromRgba(imageData.data, cw, ch);
    if (srcKey) {
      headBoundsMemoryCache.set(srcKey, bounds);
    }
    return bounds;
  } catch {
    return { ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS };
  }
}

/**
 * Computes the 6 semantic head/face/aura anchor groups in normalized [0..1]
 * character coordinates by combining auto-detected head bounds with the user's
 * per-character offset & spread fine-tuning.
 */
export function computeSemanticFaceAnchors(
  headBounds: PaperDollHeadBounds,
  offset: MoodFaceAnchorOffset,
  cropConfig?: Pick<CharacterNormalCropConfig, 'preset' | 'scale'>
): SemanticFaceAnchors {
  const effCenterX = clamp(headBounds.headCenterX + offset.offsetX, 0.08, 0.92);
  const effTopY = clamp(headBounds.headTopY + offset.offsetY, 0.0, 0.78);
  const effHalfW = clamp(headBounds.headHalfW * offset.spread, 0.05, 0.42);
  const headH = headBounds.headH;

  const isCropped =
    cropConfig !== undefined &&
    (cropConfig.preset !== 'full' || cropConfig.scale > 1.05);
  const cropBlend =
    cropConfig === undefined
      ? 0
      : cropConfig.preset !== 'full'
        ? 1
        : clamp((cropConfig.scale - 1.0) / 0.6, 0, 1);

  // Full body places aura around chest/shoulders; close-up blends to head-neck-shoulder center
  const auraYFactor = isCropped ? 1.45 - 0.60 * cropBlend : 1.45;

  return {
    effCenterX,
    effTopY,
    effHalfW,
    headH,
    forehead: {
      x: effCenterX + effHalfW * 0.92,
      y: effTopY + headH * 0.30,
    },
    side: {
      x: effCenterX + effHalfW * 1.32,
      y: effTopY + headH * 0.24,
    },
    cheekLeft: {
      x: effCenterX - effHalfW * 0.48,
      y: effTopY + headH * 0.68,
    },
    cheekRight: {
      x: effCenterX + effHalfW * 0.48,
      y: effTopY + headH * 0.68,
    },
    bilateralLeft: {
      x: effCenterX - effHalfW * 1.22,
      y: effTopY + headH * 0.40,
    },
    bilateralRight: {
      x: effCenterX + effHalfW * 1.28,
      y: effTopY + headH * 0.38,
    },
    crown: {
      x: effCenterX,
      y: effTopY - headH * 0.06,
    },
    auraCenter: {
      x: effCenterX,
      y: clamp(effTopY + headH * auraYFactor, 0.08, 0.72),
    },
  };
}

export type SemanticSymbolAnchorKey =
  | 'forehead'
  | 'side'
  | 'cheekLeft'
  | 'cheekRight'
  | 'bilateralLeft'
  | 'bilateralRight'
  | 'crown';

export function resolveBaseSemanticAnchorKey(
  symbolType: MotionSymbolType,
  pos: MotionSymbolPos
): SemanticSymbolAnchorKey {
  if ((symbolType === 'steam' || symbolType === 'dots') && pos === 'side') {
    return 'bilateralLeft';
  }
  if (pos === 'forehead') return 'forehead';
  if (pos === 'cheek') return 'cheekRight';
  return 'side';
}

export function resolveSymbolNormalizedPoint(
  semanticAnchors: SemanticFaceAnchors,
  symbolType: MotionSymbolType,
  pos: MotionSymbolPos,
  override?: Partial<MoodSymbolOverride> | null
): NormalizedPoint {
  const baseKey = resolveBaseSemanticAnchorKey(symbolType, pos);
  const basePt = semanticAnchors[baseKey];
  const clamped = clampMoodSymbolOverride(override);
  return {
    x: basePt.x + clamped.offsetX,
    y: basePt.y + clamped.offsetY,
  };
}

export function computeRightSidePresetOffsetForSymbol(
  semanticAnchors: SemanticFaceAnchors,
  symbolType: MotionSymbolType,
  pos: MotionSymbolPos,
  currentScale = 1
): MoodSymbolOverride {
  const baseKey = resolveBaseSemanticAnchorKey(symbolType, pos);
  const basePt = semanticAnchors[baseKey];
  const targetX = clamp(
    semanticAnchors.effCenterX + semanticAnchors.effHalfW * 1.38,
    0.12,
    0.88
  );
  const targetY = clamp(
    semanticAnchors.effTopY + semanticAnchors.headH * 0.25,
    0.08,
    0.85
  );
  return clampMoodSymbolOverride({
    offsetX: targetX - basePt.x,
    offsetY: targetY - basePt.y,
    scale: currentScale,
  });
}

export function resolveRenderedImageBox(metrics: ImageFitMetrics) {
  const stageW = Math.max(1, metrics.stageWidthPx);
  const stageH = Math.max(1, metrics.stageHeightPx);
  const padTopPx = 0.06 * stageW;
  const vpW = stageW;
  const vpH = Math.max(1, stageH - padTopPx);

  if (metrics.mode === 'avatar-fallback') {
    const renderedW = 0.82 * vpW;
    const renderedH = 0.82 * vpH;
    const imgLeftInVp = (vpW - renderedW) / 2;
    const imgTopInVp = Math.max(0, vpH - 4 - renderedH);
    return { stageW, stageH, padTopPx, vpW, vpH, imgLeftInVp, imgTopInVp, renderedW, renderedH };
  }

  const boxW = vpW;
  const boxH = 0.82 * vpH;
  const boxTopInVp = vpH - boxH;
  const natW = metrics.naturalWidth > 0 ? metrics.naturalWidth : 512;
  const natH = metrics.naturalHeight > 0 ? metrics.naturalHeight : 768;
  const fitScale = Math.min(boxW / natW, boxH / natH);
  const renderedW = natW * fitScale;
  const renderedH = natH * fitScale;
  const imgLeftInVp = (boxW - renderedW) / 2;
  const imgTopInVp = boxTopInVp + (boxH - renderedH);

  return { stageW, stageH, padTopPx, vpW, vpH, imgLeftInVp, imgTopInVp, renderedW, renderedH };
}

/**
 * Projects a normalized [0..1] point on the character artwork into outer unscaled
 * stage viewport percentage coordinates (xPct, yPct) matching AnimatedPaperDoll2D's
 * exact Normal crop transform (`translate3d(0, offsetYPct%, 0) scale(scale)` around `50% 15%`).
 */
export function projectCharacterPointToViewport(
  normPoint: NormalizedPoint,
  cropConfig: CharacterNormalCropConfig,
  imageFitMetrics: ImageFitMetrics
): ViewportAnchorPoint {
  const {
    stageW,
    stageH,
    padTopPx,
    vpW,
    vpH,
    imgLeftInVp,
    imgTopInVp,
    renderedW,
    renderedH,
  } = resolveRenderedImageBox(imageFitMetrics);

  const pxVp = imgLeftInVp + normPoint.x * renderedW;
  const pyVp = imgTopInVp + normPoint.y * renderedH;

  const isCropped =
    cropConfig.preset !== 'full' ||
    cropConfig.scale > 1.001 ||
    Math.abs(cropConfig.offsetYPct) > 0.01;
  const scale = isCropped ? clamp(cropConfig.scale, 1.0, 4.0) : 1.0;
  const offsetYPct = isCropped ? clamp(cropConfig.offsetYPct, -35, 35) : 0;

  const ox = 0.5 * vpW;
  const oy = 0.15 * vpH;
  const ty = (offsetYPct / 100) * vpH;

  const zoomedXInVp = ox + scale * (pxVp - ox);
  const zoomedYInVp = ty + oy + scale * (pyVp - oy);

  const stageX = zoomedXInVp;
  const stageY = padTopPx + zoomedYInVp;

  const reuseScale = imageFitMetrics.reuseScale ?? 1;
  const reuseTranslateY = imageFitMetrics.reuseTranslateY ?? 0;

  const finalX = stageW / 2 + reuseScale * (stageX - stageW / 2);
  const finalY = stageH + reuseTranslateY + reuseScale * (stageY - stageH);

  const rawXPct = (finalX / stageW) * 100;
  const rawYPct = (finalY / stageH) * 100;

  return {
    xPct: clamp(rawXPct, 8, 92),
    yPct: clamp(rawYPct, 8, 92),
    rawXPct,
    rawYPct,
  };
}

/**
 * Projects all 6 semantic anchor groups into outer viewport coordinates.
 */
export function projectSemanticAnchorsToViewport(
  anchors: SemanticFaceAnchors,
  cropConfig: CharacterNormalCropConfig,
  imageFitMetrics: ImageFitMetrics
): ProjectedSemanticAnchors {
  return {
    forehead: projectCharacterPointToViewport(anchors.forehead, cropConfig, imageFitMetrics),
    side: projectCharacterPointToViewport(anchors.side, cropConfig, imageFitMetrics),
    cheekLeft: projectCharacterPointToViewport(anchors.cheekLeft, cropConfig, imageFitMetrics),
    cheekRight: projectCharacterPointToViewport(anchors.cheekRight, cropConfig, imageFitMetrics),
    bilateralLeft: projectCharacterPointToViewport(anchors.bilateralLeft, cropConfig, imageFitMetrics),
    bilateralRight: projectCharacterPointToViewport(anchors.bilateralRight, cropConfig, imageFitMetrics),
    crown: projectCharacterPointToViewport(anchors.crown, cropConfig, imageFitMetrics),
    auraCenter: projectCharacterPointToViewport(anchors.auraCenter, cropConfig, imageFitMetrics),
  };
}

/**
 * Converts a pointer drag delta (dxPx, dyPx) in screen pixels back into
 * normalized artwork coordinate deltas (dOffsetX, dOffsetY), dividing by the
 * active zoom scale so dragging tracks the finger/cursor 1:1 at any zoom level.
 */
export function screenDeltaToNormalizedOffsetDelta(
  dxPx: number,
  dyPx: number,
  cropConfig: CharacterNormalCropConfig,
  imageFitMetrics: ImageFitMetrics
): { dOffsetX: number; dOffsetY: number } {
  const { renderedW, renderedH } = resolveRenderedImageBox(imageFitMetrics);
  const isCropped =
    cropConfig.preset !== 'full' ||
    cropConfig.scale > 1.001 ||
    Math.abs(cropConfig.offsetYPct) > 0.01;
  const scale = isCropped ? clamp(cropConfig.scale, 1.0, 4.0) : 1.0;
  const reuseScale = imageFitMetrics.reuseScale ?? 1;

  const denomX = Math.max(12, renderedW * scale * reuseScale);
  const denomY = Math.max(12, renderedH * scale * reuseScale);

  return {
    dOffsetX: dxPx / denomX,
    dOffsetY: dyPx / denomY,
  };
}

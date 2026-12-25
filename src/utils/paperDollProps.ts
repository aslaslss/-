import {
  PAPER_DOLL_PROP_IDS,
  type PaperDollPropId,
  type PaperSpriteState,
  type SpriteVariant,
} from '../types/companion';
import {
  DEFAULT_MOOD_FACE_ANCHOR_OFFSET,
  DEFAULT_PAPER_DOLL_HEAD_BOUNDS,
  resolveRenderedImageBox,
  type ImageFitMetrics,
  type MoodFaceAnchorOffset,
  type PaperDollHeadBounds,
} from './moodFaceAnchor';

export const PAPER_DOLL_PROPS_STORAGE_KEY = 'medstats_paper_doll_props_v1';
export const PAPER_DOLL_PROPS_UPDATED_EVENT = 'medstats:paper-doll-props-updated';
export const GLOBAL_AUTO_PROPS_ENABLED_KEY = 'paper2d_auto_props_enabled_v1';

export type PaperDollPropSlot =
  | 'headTop'
  | 'eyes'
  | 'neck'
  | 'sideLeft'
  | 'sideRight';

export type AutoWearScenarioId = 'night' | 'fever' | 'strict' | 'casual';

export const PAPER_DOLL_PROP_SLOTS: Record<PaperDollPropId, PaperDollPropSlot> = {
  sleepCap: 'headTop',
  crown: 'headTop',
  catEars: 'headTop',
  headphones: 'headTop',
  glasses: 'eyes',
  sunglasses: 'eyes',
  stethoscope: 'neck',
  blackboard: 'sideLeft',
  coffee: 'sideRight',
};

export interface AutoWearScenarioMeta {
  id: AutoWearScenarioId;
  emoji: string;
  label: string;
  shortLabel: string;
  description: string;
}

export const AUTO_WEAR_SCENARIOS_META: readonly AutoWearScenarioMeta[] = [
  {
    id: 'night',
    emoji: '🌙',
    label: '深夜修仙',
    shortLabel: '深夜',
    description: '00:00~05:00 自动佩戴小睡帽与热咖啡',
  },
  {
    id: 'fever',
    emoji: '🔥',
    label: 'Fever 连击',
    shortLabel: 'Fever',
    description: '5连对狂热自动佩戴酷墨镜或金皇冠',
  },
  {
    id: 'strict',
    emoji: '📝',
    label: '严厉督学',
    shortLabel: '督学',
    description: '同题连错≥3次或审稿危急态触发小黑板与眼镜/听诊器',
  },
  {
    id: 'casual',
    emoji: '🎧',
    label: '自由闲聊',
    shortLabel: '闲聊',
    description: '打开角色扮演自由闲聊时自动戴上头戴耳机',
  },
] as const;

export function loadGlobalAutoPropsEnabled(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    const raw = window.localStorage.getItem(GLOBAL_AUTO_PROPS_ENABLED_KEY);
    if (raw === null) return true;
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'false' || normalized === '0') return false;
    if (normalized === 'true' || normalized === '1') return true;
    const parsed = JSON.parse(raw);
    return typeof parsed === 'boolean' ? parsed : true;
  } catch {
    return true;
  }
}

export function saveGlobalAutoPropsEnabled(enabled: boolean): boolean {
  const clean = Boolean(enabled);
  if (typeof window === 'undefined') return clean;
  try {
    window.localStorage.setItem(
      GLOBAL_AUTO_PROPS_ENABLED_KEY,
      JSON.stringify(clean)
    );
  } catch {
    // Ignore storage quota / privacy failures
  }
  try {
    window.dispatchEvent(
      new CustomEvent(PAPER_DOLL_PROPS_UPDATED_EVENT, {
        detail: { globalAutoEnabled: clean },
      })
    );
  } catch {
    // Ignore event dispatch failures
  }
  return clean;
}

export interface PaperSpriteStateMeta {
  id: PaperSpriteState;
  label: string;
  shortLabel: string;
  subtitle: string;
  badgeText: string;
  defaultIncrementalPrompt: string;
}

export const PAPER_SPRITE_STATES_META: readonly PaperSpriteStateMeta[] = [
  {
    id: 'idle',
    label: '默认待机 (idle)',
    shortLabel: '默认待机',
    subtitle: '基础全身/Q版站姿，作为缺失差分时的安全回退图',
    badgeText: 'idle · 待机',
    defaultIncrementalPrompt:
      'confident relaxed standing pose, gentle smile, looking at viewer',
  },
  {
    id: 'happy',
    label: '答对 · 开心得意 (happy)',
    shortLabel: '答对开心',
    subtitle: '答对题目时的欢快庆贺或得意微笑表情',
    badgeText: 'happy · 答对',
    defaultIncrementalPrompt:
      'cheerful smug victory smile, sparkling happy eyes, lively celebratory pose, raising one hand happily',
  },
  {
    id: 'angry',
    label: '答错 · 傲娇/吐槽 (angry)',
    shortLabel: '答错吐槽',
    subtitle: '答错题目时的傲娇鼓腮、叉腰或无奈吐槽神态',
    badgeText: 'angry · 答错',
    defaultIncrementalPrompt:
      'tsundere pouting expression, furrowed brows, puffed cheeks, hands on hips or arms crossed, slightly turned head',
  },
  {
    id: 'shy',
    label: '摸头 · 害羞软化 (shy)',
    shortLabel: '摸头害羞',
    subtitle: '连续摸头互动时的脸红羞怯、眼神微躲神态',
    badgeText: 'shy · 摸头',
    defaultIncrementalPrompt:
      'blushing pink cheeks, shy embarrassed smile, glancing aside nervously, cute bashful pose',
  },
  {
    id: 'blink',
    label: '微动画 · 闭眼眨眼帧 (blink)',
    shortLabel: '闭眼眨眼',
    subtitle: '待机每隔 3~5.5 秒自动闪切 120ms 自然眨眼',
    badgeText: 'blink · 眨眼',
    defaultIncrementalPrompt:
      'eyes gently closed, peaceful blinking expression, same standing pose and outfit, consistent framing',
  },
  {
    id: 'talk',
    label: '微动画 · 张嘴说话帧 (talk)',
    shortLabel: '张嘴说话',
    subtitle: 'AI 流式回复或气泡点评时自动与闭嘴帧交替对口型',
    badgeText: 'talk · 说话',
    defaultIncrementalPrompt:
      'mouth slightly open speaking cheerfully, lively talking expression, same standing pose and outfit, consistent framing',
  },
] as const;

export function getPaperSpriteStateMeta(
  state: PaperSpriteState
): PaperSpriteStateMeta {
  return (
    PAPER_SPRITE_STATES_META.find((m) => m.id === state) ??
    PAPER_SPRITE_STATES_META[0]
  );
}

export interface PaperDollPropPlacement {
  /** Horizontal center position as percentage of container width (6 ~ 94) */
  xPct: number;
  /** Vertical center position as percentage of container height (6 ~ 94) */
  yPct: number;
  /** Scale multiplier (0.3 ~ 2.2) */
  scale: number;
  /** Rotation angle in degrees (-180 ~ +180) */
  rotationDeg: number;
}

export interface PaperDollPropMeta {
  id: PaperDollPropId;
  name: string;
  shortName: string;
  unlockLevel: 1 | 2 | 3 | 4 | 5;
  contextHint: string;
  defaultPlacementNormal: PaperDollPropPlacement;
  defaultPlacementChibi: PaperDollPropPlacement;
}

export const PAPER_DOLL_PROPS_CATALOG: readonly PaperDollPropMeta[] = [
  {
    id: 'glasses',
    name: '督学眼镜',
    shortName: '眼镜',
    unlockLevel: 1,
    contextHint: '同一题连错 ≥ 3 次或审稿危急态时自动戴上严厉督学',
    defaultPlacementNormal: { xPct: 50, yPct: 24, scale: 0.95, rotationDeg: 0 },
    defaultPlacementChibi: { xPct: 50, yPct: 33, scale: 1.12, rotationDeg: 0 },
  },
  {
    id: 'coffee',
    name: '提神热咖啡杯',
    shortName: '热咖啡',
    unlockLevel: 1,
    contextHint: '深夜 00:00~05:00 刷题自动陪伴递咖啡',
    defaultPlacementNormal: { xPct: 77, yPct: 56, scale: 0.95, rotationDeg: -6 },
    defaultPlacementChibi: { xPct: 79, yPct: 62, scale: 1.0, rotationDeg: -6 },
  },
  {
    id: 'stethoscope',
    name: '临床听诊器',
    shortName: '听诊器',
    unlockLevel: 2,
    contextHint: '医学伴学经典挂件，Lv.2 解锁常驻；严厉督学备选',
    defaultPlacementNormal: { xPct: 50, yPct: 45, scale: 1.0, rotationDeg: 0 },
    defaultPlacementChibi: { xPct: 50, yPct: 58, scale: 1.02, rotationDeg: 0 },
  },
  {
    id: 'blackboard',
    name: '错题小黑板',
    shortName: '小黑板',
    unlockLevel: 2,
    contextHint: '同一题连错 ≥ 3 次或审稿危急态时自动亮出考点警示板',
    defaultPlacementNormal: { xPct: 23, yPct: 58, scale: 0.96, rotationDeg: 5 },
    defaultPlacementChibi: { xPct: 22, yPct: 63, scale: 0.98, rotationDeg: 5 },
  },
  {
    id: 'sleepCap',
    name: '深夜小睡帽',
    shortName: '小睡帽',
    unlockLevel: 2,
    contextHint: '深夜 00:00~05:00 自动触发暖心熬夜关怀',
    defaultPlacementNormal: { xPct: 53, yPct: 12, scale: 1.0, rotationDeg: 10 },
    defaultPlacementChibi: { xPct: 54, yPct: 16, scale: 1.15, rotationDeg: 10 },
  },
  {
    id: 'headphones',
    name: '专注头戴耳机',
    shortName: '耳机',
    unlockLevel: 3,
    contextHint: '开启角色扮演「自由闲聊」模式时自动戴上耳机陪伴',
    defaultPlacementNormal: { xPct: 50, yPct: 21, scale: 1.02, rotationDeg: 0 },
    defaultPlacementChibi: { xPct: 50, yPct: 29, scale: 1.18, rotationDeg: 0 },
  },
  {
    id: 'catEars',
    name: '萌系猫耳发箍',
    shortName: '猫耳',
    unlockLevel: 3,
    contextHint: '二次元反差萌头饰，Lv.3 默契拍档解锁',
    defaultPlacementNormal: { xPct: 50, yPct: 12, scale: 1.02, rotationDeg: 0 },
    defaultPlacementChibi: { xPct: 50, yPct: 16, scale: 1.16, rotationDeg: 0 },
  },
  {
    id: 'sunglasses',
    name: 'Fever 酷墨镜',
    shortName: '酷墨镜',
    unlockLevel: 4,
    contextHint: '连击 Fever (≥5 连对) 时自动触发酷炫墨镜',
    defaultPlacementNormal: { xPct: 50, yPct: 24, scale: 0.96, rotationDeg: -2 },
    defaultPlacementChibi: { xPct: 50, yPct: 33, scale: 1.12, rotationDeg: -2 },
  },
  {
    id: 'crown',
    name: '连击金皇冠',
    shortName: '金皇冠',
    unlockLevel: 5,
    contextHint: '连击 Fever 或 Lv.5 满绩誓约荣耀加冕',
    defaultPlacementNormal: { xPct: 50, yPct: 10, scale: 0.96, rotationDeg: -4 },
    defaultPlacementChibi: { xPct: 50, yPct: 14, scale: 1.08, rotationDeg: -4 },
  },
] as const;

export function getPaperDollPropMeta(propId: PaperDollPropId): PaperDollPropMeta {
  return (
    PAPER_DOLL_PROPS_CATALOG.find((p) => p.id === propId) ??
    PAPER_DOLL_PROPS_CATALOG[0]
  );
}

export function getDefaultPropPlacement(
  propId: PaperDollPropId,
  variant: SpriteVariant
): PaperDollPropPlacement {
  const meta = getPaperDollPropMeta(propId);
  const src =
    variant === 'chibi'
      ? meta.defaultPlacementChibi
      : meta.defaultPlacementNormal;
  return { ...src };
}

export interface CharacterPaperDollPropsConfig {
  /** Up to 3 persistent equipped props */
  equippedProps: PaperDollPropId[];
  /** Whether contextual auto-trigger (late night / fever / consecutive wrong) is enabled */
  autoContextEnabled: boolean;
  /** Editor preview switch to bypass intimacy level locks */
  unlockAllPreview: boolean;
  /** Custom dragged placements per prop */
  placements: Partial<Record<PaperDollPropId, PaperDollPropPlacement>>;
}

type StoredPropsMap = Record<string, CharacterPaperDollPropsConfig>;

function makePropsStorageSlotKey(
  characterId: string,
  variant: SpriteVariant
): string {
  return `${characterId}_${variant}`;
}

export function snapPropRotation(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let norm = ((deg + 180) % 360 + 360) % 360 - 180;
  if (norm === -180 && deg > 0) norm = 180;
  if (Math.abs(norm) <= 4) return 0;
  return Math.max(-180, Math.min(180, Math.round(norm)));
}

export function clampPropPlacement(
  raw: Partial<PaperDollPropPlacement>,
  fallback: PaperDollPropPlacement
): PaperDollPropPlacement {
  const xPct =
    typeof raw.xPct === 'number' && Number.isFinite(raw.xPct)
      ? Math.max(6, Math.min(94, Math.round(raw.xPct * 10) / 10))
      : fallback.xPct;
  const yPct =
    typeof raw.yPct === 'number' && Number.isFinite(raw.yPct)
      ? Math.max(6, Math.min(94, Math.round(raw.yPct * 10) / 10))
      : fallback.yPct;
  const scale =
    typeof raw.scale === 'number' && Number.isFinite(raw.scale)
      ? Math.max(0.3, Math.min(2.2, Math.round(raw.scale * 100) / 100))
      : fallback.scale;
  const rotationDeg =
    typeof raw.rotationDeg === 'number' && Number.isFinite(raw.rotationDeg)
      ? Math.max(-180, Math.min(180, Math.round(raw.rotationDeg)))
      : fallback.rotationDeg;
  return { xPct, yPct, scale, rotationDeg };
}

export type NormalCropPreset = 'full' | 'half' | 'bust' | 'face';

export interface CharacterNormalCropConfig {
  preset: NormalCropPreset;
  /** Zoom scale (1.00 ~ 4.00) anchored near upper character head/face region */
  scale: number;
  /** Vertical fine-tune offset in percentage (-35 ~ +35) */
  offsetYPct: number;
}

export const NORMAL_CROP_STORAGE_KEY = 'medstats_normal_crop_v1';
export const NORMAL_CROP_UPDATED_EVENT = 'medstats:normal-crop-updated';

export const NORMAL_CROP_PRESETS_META: ReadonlyArray<{
  id: NormalCropPreset;
  label: string;
  shortLabel: string;
  scale: number;
  offsetYPct: number;
}> = [
  { id: 'full', label: '完整全身', shortLabel: '完整全身', scale: 1.0, offsetYPct: 0 },
  {
    id: 'half',
    label: '半身（脸到腰，约顶部 58%）',
    shortLabel: '半身 · 脸到腰',
    scale: 1.6,
    offsetYPct: 0,
  },
  {
    id: 'bust',
    label: '胸像（脸到胸口，约顶部 40%）',
    shortLabel: '胸像 · 脸到胸',
    scale: 2.15,
    offsetYPct: -1,
  },
  {
    id: 'face',
    label: '头像特写（只展示脸，约顶部 28%）',
    shortLabel: '头像特写',
    scale: 2.85,
    offsetYPct: -1,
  },
] as const;

export const DEFAULT_NORMAL_CROP_CONFIG: CharacterNormalCropConfig = {
  preset: 'full',
  scale: 1.0,
  offsetYPct: 0,
};

export function clampNormalCropConfig(
  raw: Partial<CharacterNormalCropConfig> | null | undefined
): CharacterNormalCropConfig {
  const validPresets = new Set<NormalCropPreset>(['full', 'half', 'bust', 'face']);
  const preset: NormalCropPreset =
    raw?.preset && validPresets.has(raw.preset) ? raw.preset : 'full';
  const scale =
    typeof raw?.scale === 'number' && Number.isFinite(raw.scale)
      ? Math.max(1.0, Math.min(4.0, Math.round(raw.scale * 100) / 100))
      : DEFAULT_NORMAL_CROP_CONFIG.scale;
  const offsetYPct =
    typeof raw?.offsetYPct === 'number' && Number.isFinite(raw.offsetYPct)
      ? Math.max(-35, Math.min(35, Math.round(raw.offsetYPct)))
      : DEFAULT_NORMAL_CROP_CONFIG.offsetYPct;
  return { preset, scale, offsetYPct };
}

export function loadCharacterNormalCropConfig(
  characterId: string
): CharacterNormalCropConfig {
  if (typeof window === 'undefined' || !characterId) {
    return { ...DEFAULT_NORMAL_CROP_CONFIG };
  }
  try {
    const raw = window.localStorage.getItem(NORMAL_CROP_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_NORMAL_CROP_CONFIG };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_NORMAL_CROP_CONFIG };
    }
    const entry = parsed[characterId];
    if (!entry || typeof entry !== 'object') {
      return { ...DEFAULT_NORMAL_CROP_CONFIG };
    }
    return clampNormalCropConfig(entry as Partial<CharacterNormalCropConfig>);
  } catch {
    return { ...DEFAULT_NORMAL_CROP_CONFIG };
  }
}

export function saveCharacterNormalCropConfig(
  characterId: string,
  config: CharacterNormalCropConfig
): CharacterNormalCropConfig {
  const clamped = clampNormalCropConfig(config);
  if (typeof window === 'undefined' || !characterId) return clamped;
  try {
    const raw = window.localStorage.getItem(NORMAL_CROP_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const map =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    map[characterId] = clamped;
    window.localStorage.setItem(NORMAL_CROP_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(
    new CustomEvent(NORMAL_CROP_UPDATED_EVENT, { detail: { characterId } })
  );
  return clamped;
}

function readAllStoredPropsMap(): StoredPropsMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PAPER_DOLL_PROPS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as StoredPropsMap;
  } catch {
    return {};
  }
}

export function loadCharacterPaperDollPropsConfig(
  characterId: string,
  variant: SpriteVariant
): CharacterPaperDollPropsConfig {
  const all = readAllStoredPropsMap();
  const slotKey = makePropsStorageSlotKey(characterId, variant);
  const entry = all[slotKey];
  if (!entry || typeof entry !== 'object') {
    return {
      equippedProps: [],
      autoContextEnabled: true,
      unlockAllPreview: false,
      placements: {},
    };
  }

  const validIds = new Set<string>(PAPER_DOLL_PROP_IDS);
  const equippedProps: PaperDollPropId[] = Array.isArray(entry.equippedProps)
    ? entry.equippedProps
        .filter((id): id is PaperDollPropId => typeof id === 'string' && validIds.has(id))
        .slice(0, 3)
    : [];

  const placements: Partial<Record<PaperDollPropId, PaperDollPropPlacement>> = {};
  if (entry.placements && typeof entry.placements === 'object') {
    for (const propId of PAPER_DOLL_PROP_IDS) {
      const rawP = (entry.placements as Record<string, unknown>)[propId];
      if (rawP && typeof rawP === 'object') {
        placements[propId] = clampPropPlacement(
          rawP as Partial<PaperDollPropPlacement>,
          getDefaultPropPlacement(propId, variant)
        );
      }
    }
  }

  return {
    equippedProps,
    autoContextEnabled:
      typeof entry.autoContextEnabled === 'boolean'
        ? entry.autoContextEnabled
        : true,
    unlockAllPreview: Boolean(entry.unlockAllPreview),
    placements,
  };
}

export function saveCharacterPaperDollPropsConfig(
  characterId: string,
  variant: SpriteVariant,
  config: CharacterPaperDollPropsConfig
): CharacterPaperDollPropsConfig {
  const all = readAllStoredPropsMap();
  const slotKey = makePropsStorageSlotKey(characterId, variant);
  const validIds = new Set<string>(PAPER_DOLL_PROP_IDS);
  const sanitizedEquipped = Array.from(
    new Set(config.equippedProps.filter((id) => validIds.has(id)))
  ).slice(0, 3);

  const sanitizedPlacements: Partial<
    Record<PaperDollPropId, PaperDollPropPlacement>
  > = {};
  for (const propId of PAPER_DOLL_PROP_IDS) {
    const p = config.placements?.[propId];
    if (p) {
      sanitizedPlacements[propId] = clampPropPlacement(
        p,
        getDefaultPropPlacement(propId, variant)
      );
    }
  }

  const nextConfig: CharacterPaperDollPropsConfig = {
    equippedProps: sanitizedEquipped,
    autoContextEnabled: Boolean(config.autoContextEnabled),
    unlockAllPreview: Boolean(config.unlockAllPreview),
    placements: sanitizedPlacements,
  };

  all[slotKey] = nextConfig;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        PAPER_DOLL_PROPS_STORAGE_KEY,
        JSON.stringify(all)
      );
    } catch {
      // Ignore storage quota errors
    }
    window.dispatchEvent(
      new CustomEvent(PAPER_DOLL_PROPS_UPDATED_EVENT, {
        detail: { characterId, variant },
      })
    );
  }
  return nextConfig;
}

export interface AutoEquippedPropInfo {
  id: PaperDollPropId;
  scenario: AutoWearScenarioId;
  emoji: string;
  label: string;
}

export interface ResolvedPaperDollPropsDetail {
  activeProps: PaperDollPropId[];
  manualProps: PaperDollPropId[];
  autoProps: AutoEquippedPropInfo[];
  skippedForSlotConflict: PaperDollPropId[];
  activeScenarios: AutoWearScenarioId[];
}

export interface ResolvePaperDollPropsParams {
  config: CharacterPaperDollPropsConfig;
  intimacyLevel?: number;
  globalAutoEnabled?: boolean;
  isFever?: boolean;
  isLateNightCare?: boolean;
  consecutiveWrongCount?: number;
  isStrictWarning?: boolean;
  isCasualChat?: boolean;
  previewContextScenario?: AutoWearScenarioId | null;
  localHour?: number;
  scriptPropOverrides?: Partial<Record<PaperDollPropId, boolean>> | null;
}

/**
 * Resolves effective visible 2D Paper Doll props with ironclad manual-slot priority:
 * 1. Persistent manual `equippedProps` ALWAYS win their anatomical slot (`headTop`, `eyes`, `neck`, `sideLeft`, `sideRight`).
 * 2. Contextual auto-wear rules run when `globalAutoEnabled && config.autoContextEnabled` (or forced via `previewContextScenario`):
 *    - Late night (`00:00 ~ 05:00` or `isLateNightCare`): `sleepCap` (`headTop`) + `coffee` (`sideRight`)
 *    - Fever 5+ combo (`isFever`): `crown` (`headTop`, Lv.5/preview) or `sunglasses` (`eyes`)
 *    - Strict supervision (`consecutiveWrongCount >= 3` or `isStrictWarning`): `blackboard` (`sideLeft`) + `glasses` (`eyes`) / fallback `stethoscope` (`neck`)
 *    - Tavern casual chat (`isCasualChat`): `headphones` (`headTop`)
 * 3. Temporary Motion Lab `ctx.setProp(propId, visible)` overrides apply cleanly on top.
 */
export function resolveActivePaperDollPropsDetailed(
  params: ResolvePaperDollPropsParams
): ResolvedPaperDollPropsDetail {
  const {
    config,
    intimacyLevel = 1,
    globalAutoEnabled,
    isFever = false,
    isLateNightCare = false,
    consecutiveWrongCount = 0,
    isStrictWarning = false,
    isCasualChat = false,
    previewContextScenario = null,
    localHour,
    scriptPropOverrides,
  } = params;

  const manualProps: PaperDollPropId[] = [];
  const activeSet = new Set<PaperDollPropId>();
  const occupiedSlots = new Set<PaperDollPropSlot>();

  // 1. Persistent manual props (never overwritten by auto-context engine)
  for (const id of config.equippedProps) {
    const meta = getPaperDollPropMeta(id);
    if (config.unlockAllPreview || intimacyLevel >= meta.unlockLevel) {
      if (!activeSet.has(id)) {
        activeSet.add(id);
        manualProps.push(id);
        occupiedSlots.add(PAPER_DOLL_PROP_SLOTS[id]);
      }
    }
  }

  const autoProps: AutoEquippedPropInfo[] = [];
  const skippedForSlotConflict: PaperDollPropId[] = [];
  const activeScenarios: AutoWearScenarioId[] = [];

  const tryAddAutoProp = (
    propId: PaperDollPropId,
    scenario: AutoWearScenarioId,
    emoji: string,
    label: string
  ): boolean => {
    if (activeSet.has(propId)) return false;
    const slot = PAPER_DOLL_PROP_SLOTS[propId];
    if (occupiedSlots.has(slot)) {
      skippedForSlotConflict.push(propId);
      return false;
    }
    activeSet.add(propId);
    occupiedSlots.add(slot);
    autoProps.push({ id: propId, scenario, emoji, label });
    return true;
  };

  const effectiveGlobalAuto =
    typeof globalAutoEnabled === 'boolean'
      ? globalAutoEnabled
      : loadGlobalAutoPropsEnabled();
  const shouldRunAuto =
    previewContextScenario !== null ||
    (effectiveGlobalAuto && config.autoContextEnabled);

  if (shouldRunAuto) {
    const hour =
      typeof localHour === 'number'
        ? localHour
        : typeof window !== 'undefined'
          ? new Date().getHours()
          : 12;
    const nightActive =
      previewContextScenario === 'night' ||
      (previewContextScenario === null &&
        (isLateNightCare || (hour >= 0 && hour < 5)));
    const feverActive =
      previewContextScenario === 'fever' ||
      (previewContextScenario === null && isFever);
    const strictActive =
      previewContextScenario === 'strict' ||
      (previewContextScenario === null &&
        (consecutiveWrongCount >= 3 || isStrictWarning));
    const casualActive =
      previewContextScenario === 'casual' ||
      (previewContextScenario === null && isCasualChat);

    // Order prioritizes transient active states (strict/fever/casual) then ambient late-night
    if (strictActive) {
      activeScenarios.push('strict');
      tryAddAutoProp('blackboard', 'strict', '📝', '严厉督学小黑板');
      const woreGlasses = tryAddAutoProp(
        'glasses',
        'strict',
        '👓',
        '严厉督学眼镜'
      );
      if (!woreGlasses) {
        tryAddAutoProp('stethoscope', 'strict', '🩺', '督学听诊器');
      }
    }

    if (feverActive) {
      activeScenarios.push('fever');
      if (config.unlockAllPreview || intimacyLevel >= 5) {
        const woreCrown = tryAddAutoProp(
          'crown',
          'fever',
          '👑',
          '连击金皇冠'
        );
        if (!woreCrown) {
          tryAddAutoProp('sunglasses', 'fever', '😎', 'Fever 酷墨镜');
        }
      } else {
        const woreShades = tryAddAutoProp(
          'sunglasses',
          'fever',
          '😎',
          'Fever 酷墨镜'
        );
        if (!woreShades) {
          tryAddAutoProp('crown', 'fever', '👑', '连击金皇冠');
        }
      }
    }

    if (casualActive) {
      activeScenarios.push('casual');
      tryAddAutoProp('headphones', 'casual', '🎧', '自由闲聊耳机');
    }

    if (nightActive) {
      activeScenarios.push('night');
      tryAddAutoProp('sleepCap', 'night', '🌙', '深夜小睡帽');
      tryAddAutoProp('coffee', 'night', '☕', '深夜热咖啡');
    }
  }

  // 3. Apply temporary Motion Lab ctx.setProp(propId, visible) overrides
  if (scriptPropOverrides) {
    for (const propId of PAPER_DOLL_PROP_IDS) {
      const overrideVal = scriptPropOverrides[propId];
      if (overrideVal === true) {
        activeSet.add(propId);
      } else if (overrideVal === false) {
        activeSet.delete(propId);
      }
    }
  }

  return {
    activeProps: Array.from(activeSet),
    manualProps,
    autoProps,
    skippedForSlotConflict,
    activeScenarios,
  };
}

export function resolveActivePaperDollProps(
  params: ResolvePaperDollPropsParams
): PaperDollPropId[] {
  return resolveActivePaperDollPropsDetailed(params).activeProps;
}

export const PAPER_DOLL_PROP_ASPECT: Record<PaperDollPropId, number> = {
  sleepCap: 60 / 80,
  coffee: 64 / 64,
  sunglasses: 36 / 96,
  crown: 54 / 80,
  glasses: 36 / 96,
  stethoscope: 64 / 88,
  blackboard: 60 / 76,
  catEars: 48 / 96,
  headphones: 64 / 96,
};

interface PropFitSpec {
  /** Base width relative to detected zoomed head span sqrt(headW * headH) */
  headSpanFactor: number;
  /** Minimum width as a fraction of stage width */
  minWidthFrac: number;
  /** Maximum width as a fraction of stage width (prevents giant props in face close-up) */
  maxWidthFrac: number;
  /** Maximum height as a fraction of stage height */
  maxHeightFrac: number;
  /** Slightly tighter head-span ratio when zoomed in close-up */
  closeUpHeadSpanFactor: number;
  /** Default tilt angle in degrees */
  defaultRotationDeg: number;
}

const PROP_FIT_SPECS: Record<PaperDollPropId, PropFitSpec> = {
  sleepCap: {
    headSpanFactor: 1.38,
    closeUpHeadSpanFactor: 1.18,
    minWidthFrac: 0.21,
    maxWidthFrac: 0.54,
    maxHeightFrac: 0.42,
    defaultRotationDeg: 10,
  },
  crown: {
    headSpanFactor: 1.12,
    closeUpHeadSpanFactor: 0.96,
    minWidthFrac: 0.17,
    maxWidthFrac: 0.44,
    maxHeightFrac: 0.34,
    defaultRotationDeg: -4,
  },
  catEars: {
    headSpanFactor: 1.36,
    closeUpHeadSpanFactor: 1.18,
    minWidthFrac: 0.21,
    maxWidthFrac: 0.56,
    maxHeightFrac: 0.32,
    defaultRotationDeg: 0,
  },
  headphones: {
    headSpanFactor: 1.46,
    closeUpHeadSpanFactor: 1.24,
    minWidthFrac: 0.22,
    maxWidthFrac: 0.62,
    maxHeightFrac: 0.44,
    defaultRotationDeg: 0,
  },
  glasses: {
    headSpanFactor: 1.18,
    closeUpHeadSpanFactor: 1.06,
    minWidthFrac: 0.17,
    maxWidthFrac: 0.48,
    maxHeightFrac: 0.24,
    defaultRotationDeg: 0,
  },
  sunglasses: {
    headSpanFactor: 1.2,
    closeUpHeadSpanFactor: 1.08,
    minWidthFrac: 0.17,
    maxWidthFrac: 0.5,
    maxHeightFrac: 0.24,
    defaultRotationDeg: -2,
  },
  stethoscope: {
    headSpanFactor: 1.22,
    closeUpHeadSpanFactor: 1.04,
    minWidthFrac: 0.18,
    maxWidthFrac: 0.48,
    maxHeightFrac: 0.34,
    defaultRotationDeg: 0,
  },
  blackboard: {
    headSpanFactor: 1.18,
    closeUpHeadSpanFactor: 0.88,
    minWidthFrac: 0.18,
    maxWidthFrac: 0.34,
    maxHeightFrac: 0.28,
    defaultRotationDeg: 5,
  },
  coffee: {
    headSpanFactor: 0.96,
    closeUpHeadSpanFactor: 0.72,
    minWidthFrac: 0.14,
    maxWidthFrac: 0.25,
    maxHeightFrac: 0.24,
    defaultRotationDeg: -6,
  },
};

const AVATAR_FALLBACK_HEAD_BOUNDS: PaperDollHeadBounds = {
  headCenterX: 0.5,
  headTopY: 0.06,
  headHalfW: 0.34,
  headH: 0.54,
  bodyBottomY: 0.98,
  detected: false,
};

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getEffectiveCropParams(cropConfig?: CharacterNormalCropConfig | null): {
  isCropped: boolean;
  scale: number;
  offsetYPct: number;
} {
  if (!cropConfig) return { isCropped: false, scale: 1, offsetYPct: 0 };
  const isCropped =
    cropConfig.preset !== 'full' ||
    cropConfig.scale > 1.001 ||
    Math.abs(cropConfig.offsetYPct) > 0.01;
  return {
    isCropped,
    scale: isCropped ? clampNum(cropConfig.scale, 1.0, 4.0) : 1.0,
    offsetYPct: isCropped ? clampNum(cropConfig.offsetYPct, -35, 35) : 0,
  };
}

function applyCropToStagePoint(
  stageX: number,
  stageY: number,
  padTopPx: number,
  vpW: number,
  vpH: number,
  cropScale: number,
  offsetYPct: number
): { x: number; y: number } {
  const pyVp = stageY - padTopPx;
  const ox = 0.5 * vpW;
  const oy = 0.15 * vpH;
  const ty = (offsetYPct / 100) * vpH;
  return {
    x: ox + cropScale * (stageX - ox),
    y: padTopPx + ty + oy + cropScale * (pyVp - oy),
  };
}

export interface PaperDollPropViewportLayout {
  xPct: number;
  yPct: number;
  rawXPct: number;
  rawYPct: number;
  widthPx: number;
  heightPx: number;
  rotationDeg: number;
  /** Uncropped base placement used so dragging/sliders start cleanly without jumps */
  baseUncroppedPlacement: PaperDollPropPlacement;
  /** True when computed automatically from character head bounds (no user override) */
  isAutoFitted: boolean;
}

export interface ResolvePaperDollPropViewportLayoutParams {
  propId: PaperDollPropId;
  variant: SpriteVariant;
  headBounds?: PaperDollHeadBounds | null;
  faceAnchorOffset?: MoodFaceAnchorOffset | null;
  cropConfig?: CharacterNormalCropConfig | null;
  imageFitMetrics?: ImageFitMetrics | null;
  /** Present only if the user explicitly customized this prop's placement */
  customPlacement?: PaperDollPropPlacement | null;
}

/**
 * Computes unscaled outer-viewport position (xPct, yPct) and pixel size (widthPx, heightPx)
 * for a 2D Paper Doll prop matched to the character's actual detected head/body bounds
 * and current Normal crop preset (full / half / bust / face).
 *
 * Guarantees:
 * - Never magnified blindly by crop CSS scale (no giant 2.85x hats in face close-up).
 * - Never sliced/clipped at the top edge or side bounds.
 * - Side props (coffee / blackboard) stay compact and tucked cleanly when zoomed in.
 * - Custom dragged placements still project 1:1 with the character across all crop levels.
 */
export function resolvePaperDollPropViewportLayout(
  params: ResolvePaperDollPropViewportLayoutParams
): PaperDollPropViewportLayout {
  const { propId, variant, customPlacement } = params;
  const spec = PROP_FIT_SPECS[propId];
  const aspect = PAPER_DOLL_PROP_ASPECT[propId];
  const effectiveVariantCrop =
    variant === 'normal' ? params.cropConfig : DEFAULT_NORMAL_CROP_CONFIG;
  const { isCropped, scale: cropScale, offsetYPct } =
    getEffectiveCropParams(effectiveVariantCrop);

  const metrics: ImageFitMetrics = params.imageFitMetrics ?? {
    stageWidthPx: 112,
    stageHeightPx: 128,
    naturalWidth: 512,
    naturalHeight: 768,
    mode: 'sprite',
    reuseScale: 1,
    reuseTranslateY: 0,
  };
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
  } = resolveRenderedImageBox(metrics);

  const rawBounds =
    params.headBounds ??
    (metrics.mode === 'avatar-fallback'
      ? AVATAR_FALLBACK_HEAD_BOUNDS
      : DEFAULT_PAPER_DOLL_HEAD_BOUNDS);
  const effectiveBounds =
    metrics.mode === 'avatar-fallback' && !rawBounds.detected
      ? AVATAR_FALLBACK_HEAD_BOUNDS
      : rawBounds;

  const anchorOffset = params.faceAnchorOffset ?? DEFAULT_MOOD_FACE_ANCHOR_OFFSET;
  const effCenterX = clampNum(
    effectiveBounds.headCenterX + anchorOffset.offsetX,
    0.08,
    0.92
  );
  const effTopY = clampNum(
    effectiveBounds.headTopY + anchorOffset.offsetY,
    0.0,
    0.78
  );
  const effHalfW = clampNum(
    effectiveBounds.headHalfW * anchorOffset.spread,
    0.06,
    0.42
  );
  const headH = clampNum(effectiveBounds.headH, 0.11, 0.6);

  // Detect zoomed head span in screen pixels
  const zoomedHeadW = Math.max(10, effHalfW * 2 * renderedW * cropScale);
  const zoomedHeadH = Math.max(10, headH * renderedH * cropScale);
  const headSpanPx = clampNum(
    Math.sqrt(zoomedHeadW * zoomedHeadH),
    12,
    stageW * 0.78
  );
  const closeBlend = clampNum((cropScale - 1.0) / 1.6, 0, 1);
  const spanFactor =
    spec.headSpanFactor +
    (spec.closeUpHeadSpanFactor - spec.headSpanFactor) * closeBlend;

  // Base fitted pixel dimensions for this character & crop level
  let autoWidthPx = clampNum(
    headSpanPx * spanFactor,
    stageW * spec.minWidthFrac,
    stageW * spec.maxWidthFrac
  );
  const maxHeightPx = stageH * spec.maxHeightFrac;
  if (autoWidthPx * aspect > maxHeightPx) {
    autoWidthPx = maxHeightPx / aspect;
  }

  // Normalized anchor point on the character artwork for each prop
  let normX = effCenterX;
  let normY = effTopY;
  switch (propId) {
    case 'sleepCap':
      normX = effCenterX + effHalfW * 0.18;
      normY = effTopY + headH * 0.05;
      break;
    case 'crown':
      normX = effCenterX;
      normY = effTopY + headH * 0.03;
      break;
    case 'catEars':
      normX = effCenterX;
      normY = effTopY + headH * 0.09;
      break;
    case 'headphones':
      normX = effCenterX;
      normY = effTopY + headH * 0.42;
      break;
    case 'glasses':
    case 'sunglasses':
      normX = effCenterX;
      normY = effTopY + headH * 0.58;
      break;
    case 'stethoscope':
      normX = effCenterX;
      normY = effTopY + headH * 1.24;
      break;
    case 'blackboard':
      normX = effCenterX - effHalfW * 1.6;
      normY = effTopY + headH * 1.85;
      break;
    case 'coffee':
      normX = effCenterX + effHalfW * 1.6;
      normY = effTopY + headH * 1.82;
      break;
  }

  // Uncropped stage coords (used as clean base placement when dragging or adjusting sliders)
  const uncroppedStageX = imgLeftInVp + normX * renderedW;
  const uncroppedStageY = padTopPx + imgTopInVp + normY * renderedH;
  const autoBaseUncropped: PaperDollPropPlacement = clampPropPlacement(
    {
      xPct: (uncroppedStageX / stageW) * 100,
      yPct: (uncroppedStageY / stageH) * 100,
      scale: 1,
      rotationDeg: spec.defaultRotationDeg,
    },
    getDefaultPropPlacement(propId, variant)
  );

  const hasCustom = Boolean(customPlacement);
  const activeCustom = hasCustom
    ? clampPropPlacement(customPlacement!, autoBaseUncropped)
    : null;

  // Apply user scale on top of auto-fitted character size, safely capped for close-ups
  const userScale = activeCustom ? activeCustom.scale : 1;
  let widthPx = clampNum(
    autoWidthPx * userScale,
    stageW * 0.08,
    stageW * 0.72
  );
  let heightPx = widthPx * aspect;
  if (heightPx > stageH * 0.62) {
    heightPx = stageH * 0.62;
    widthPx = heightPx / aspect;
  }

  // Project either user's uncropped placement or character's smart anchor through active crop transform
  const sourceStageX = activeCustom
    ? (activeCustom.xPct / 100) * stageW
    : uncroppedStageX;
  const sourceStageY = activeCustom
    ? (activeCustom.yPct / 100) * stageH
    : uncroppedStageY;

  const projected = isCropped
    ? applyCropToStagePoint(
        sourceStageX,
        sourceStageY,
        padTopPx,
        vpW,
        vpH,
        cropScale,
        offsetYPct
      )
    : { x: sourceStageX, y: sourceStageY };

  const rawXPct = (projected.x / stageW) * 100;
  const rawYPct = (projected.y / stageH) * 100;

  // Clamp cleanly to visible viewport bounds (top edge never sliced, side props stay tucked neatly)
  const halfWPct = (widthPx / 2 / stageW) * 100;
  const halfHPct = (heightPx / 2 / stageH) * 100;
  const safeMinX = Math.min(46, halfWPct + 1.5);
  const safeMaxX = Math.max(54, 100 - halfWPct - 1.5);
  const safeMinY = Math.min(42, halfHPct + 1.5);
  const safeMaxY = Math.max(58, 100 - halfHPct - 1.5);

  let xPct = clampNum(rawXPct, safeMinX, safeMaxX);
  let yPct = clampNum(rawYPct, safeMinY, safeMaxY);

  if (!hasCustom) {
    if (isCropped && cropScale >= 1.45 && propId === 'blackboard') {
      xPct = clampNum(rawXPct, safeMinX, Math.max(safeMinX, 24));
      yPct = clampNum(rawYPct, 24, safeMaxY);
    } else if (isCropped && cropScale >= 1.45 && propId === 'coffee') {
      xPct = clampNum(rawXPct, Math.min(safeMaxX, 76), safeMaxX);
      yPct = clampNum(rawYPct, 24, safeMaxY);
    } else if (propId === 'stethoscope') {
      yPct = clampNum(rawYPct, 18, safeMaxY);
    }
  }

  return {
    xPct,
    yPct,
    rawXPct,
    rawYPct,
    widthPx: Math.round(widthPx * 10) / 10,
    heightPx: Math.round(heightPx * 10) / 10,
    rotationDeg: activeCustom ? activeCustom.rotationDeg : spec.defaultRotationDeg,
    baseUncroppedPlacement: activeCustom ?? autoBaseUncropped,
    isAutoFitted: !hasCustom,
  };
}

/**
 * Converts a pointer drag delta (dxPx, dyPx) inside the unscaled outer viewport
 * back into uncropped percentage deltas so dragging tracks 1:1 at every crop zoom.
 */
export function viewportDeltaToUncroppedPropDelta(
  dxPx: number,
  dyPx: number,
  variant: SpriteVariant,
  cropConfig?: CharacterNormalCropConfig | null,
  imageFitMetrics?: ImageFitMetrics | null
): { dxPct: number; dyPct: number } {
  const stageW = Math.max(1, imageFitMetrics?.stageWidthPx ?? 112);
  const stageH = Math.max(1, imageFitMetrics?.stageHeightPx ?? 128);
  const { scale: cropScale } = getEffectiveCropParams(
    variant === 'normal' ? cropConfig : DEFAULT_NORMAL_CROP_CONFIG
  );
  const denom = Math.max(1, cropScale);
  return {
    dxPct: (dxPx / denom / stageW) * 100,
    dyPct: (dyPx / denom / stageH) * 100,
  };
}



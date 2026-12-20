import {
  PAPER_DOLL_PROP_IDS,
  PAPER_SPRITE_STATE_LIST,
  type CharacterCard,
  type PaperDollPropId,
  type PaperSpriteState,
  type WrongReactionStyle,
} from '../types/companion';
import {
  clampNum,
  resolveLive2dChoreographyProfile,
  type BigExpressionId,
  type Live2dEvaluatedPose,
  type Live2dTemplateId,
  type ReactionMicroRandomness,
} from './live2dChoreography';

export type MotionDisplayMode = 'paper2d' | 'live2d' | '3d';
export type MotionTemplateId = WrongReactionStyle; // 'auto' | 'laugh' | 'comfort' | 'tsundere' | 'strict'
export type MotionTriggerType = 'correct' | 'wrong';
export type MotionSlotKey = `${MotionTemplateId}_${MotionTriggerType}`;

export type MotionEmotionType =
  | 'happy'
  | 'gentle'
  | 'shy'
  | 'angry'
  | 'cold'
  | 'neutral';

export type MotionHandSide = 'left' | 'right' | 'both';

export type MotionHandPose =
  | 'clap'
  | 'coverMouth'
  | 'pat'
  | 'clasp'
  | 'wave'
  | 'fold'
  | 'fist'
  | 'raise'
  | 'down';

export type MotionSymbolType =
  | 'anger'
  | 'sweat'
  | 'blush'
  | 'heart'
  | 'flower'
  | 'sparkle'
  | 'note'
  | 'laugh'
  | 'steam'
  | 'dots'
  | 'alert';

export type MotionSymbolPos = 'forehead' | 'cheek' | 'side';

export type MotionEasingType = 'easeInOut' | 'easeOut' | 'easeOutBack';
export type MotionStoryboardHandSide = 'none' | MotionHandSide;

export interface MotionStoryboardStage {
  id: string;
  label: string;
  /** Integer percentage 0 ~ 100 */
  startPct: number;
  /** Integer percentage 0 ~ 100 */
  endPct: number;
  emotion: MotionEmotionType;
  handSide: MotionStoryboardHandSide;
  handPose: MotionHandPose;
  handStrength: number;
  headX: number;
  headY: number;
  headZ: number;
  bodyX: number;
  bodyY: number;
  bodyZ: number;
  eyeBallX: number;
  eyeBallY: number;
  earTail: number;
  breath: number;
  offsetY: number;
  offsetRot: number;
  symbolType: MotionSymbolType | null;
  symbolPos: MotionSymbolPos;
  easing: MotionEasingType;
  /** Optional 2D Paper Doll differential sprite slot override */
  spriteState?: PaperSpriteState | null;
  /** Optional temporary Paper Doll vector prop shown during this stage */
  tempPropId?: PaperDollPropId | null;
}

export interface MotionSymbolState {
  type: MotionSymbolType;
  pos: MotionSymbolPos;
}

export interface MotionScriptEntry {
  prompt: string;
  code: string;
  stages?: MotionStoryboardStage[];
  updatedAt: number;
}

export type MotionScriptStoreMap = Partial<Record<MotionSlotKey, MotionScriptEntry>>;

export interface MotionScriptCtx {
  setHead: (angles: { x?: number; y?: number; z?: number }) => void;
  setBody: (angles: { x?: number; y?: number; z?: number }) => void;
  setEyeBall: (x: number, y: number) => void;
  setEmotion: (type: MotionEmotionType) => void;
  setHand: (side: MotionHandSide, pose: MotionHandPose, strength?: number) => void;
  setEarTail: (value: number) => void;
  setBreath: (value: number) => void;
  setOffset: (offset: { y?: number; rot?: number }) => void;
  setSymbol: (type: MotionSymbolType | null, pos?: MotionSymbolPos) => void;
  setSprite: (state: PaperSpriteState | null) => void;
  setProp: (propId: PaperDollPropId, visible?: boolean) => void;
  setParam: (paramId: string, value: number) => void;
  clamp: (v: number, min: number, max: number) => number;
  lerp: (a: number, b: number, p: number) => number;
  easeInOut: (p: number) => number;
  easeOut: (p: number) => number;
  easeOutBack: (p: number) => number;
}

export interface MotionScriptFrame {
  head: { x: number; y: number; z: number };
  body: { x: number; y: number; z: number };
  eyeBall: { x: number; y: number } | null;
  emotion: MotionEmotionType;
  armL: number;
  armR: number;
  handL: number;
  handR: number;
  hasHandCommand: boolean;
  earTail: number | null;
  breath: number;
  /**
   * Vertical offset in normalized canvas height units (positive = downward sink,
   * negative = gentle upward lift strictly clamped by renderer to keep >= 6% top headroom).
   */
  offsetY: number;
  /** Gentle tilt rotation in degrees or radians (auto-normalized & clamped) */
  offsetRotRad: number;
  symbol: MotionSymbolState | null;
  /** Optional explicit 2D paper doll differential sprite slot override */
  spriteState: PaperSpriteState | null;
  /** Temporary Paper Doll prop visibility overrides triggered via ctx.setProp */
  propOverrides: Partial<Record<PaperDollPropId, boolean>>;
  rawParams: Record<string, number>;
  /** Smooth envelope so frames naturally return to neutral at progress=0 and progress=1 */
  envelope: number;
}

export type CompiledMotionFn = (
  t: number,
  duration: number,
  progress: number,
  ctx: MotionScriptCtx
) => void;

export const MOTION_SCRIPTS_STORAGE_KEY = 'companion_motion_lab_scripts_v1';
export const MOTION_SCRIPTS_UPDATED_EVENT = 'companion:motion-scripts-updated';
export const DEFAULT_MOTION_DURATION_SEC = 2.4;

export const MOTION_TEMPLATE_OPTIONS: ReadonlyArray<{
  id: MotionTemplateId;
  label: string;
  shortDesc: string;
}> = [
  { id: 'laugh', label: '捧腹嘲笑', shortDesc: '高活力手势 · 鼓掌大笑 / 捂嘴拍桌' },
  { id: 'comfort', label: '温柔安慰', shortDesc: '柔和治愈 · 合手歪头 / 挥手鼓励' },
  { id: 'tsundere', label: '傲娇嗔怪', shortDesc: '干脆反差 · 抱胸偷瞄 / 握拳甩头' },
  { id: 'strict', label: '冷峻审视', shortDesc: '克制沉稳 · 单手认可 / 缓慢摇头' },
  { id: 'auto', label: '按人设自动', shortDesc: '独立 auto 槽位 · 覆盖人设自动模板' },
];

export interface ManualPoseOverride {
  active: boolean;
  headX: number;
  headY: number;
  headZ: number;
  bodyX: number;
  bodyZ: number;
  eyeBallX: number;
  eyeBallY: number;
}

export const DEFAULT_MANUAL_POSE: ManualPoseOverride = {
  active: false,
  headX: 0,
  headY: 0,
  headZ: 0,
  bodyX: 0,
  bodyZ: 0,
  eyeBallX: 0,
  eyeBallY: 0,
};

export const MOTION_PROMPT_QUICK_TAGS: ReadonlyArray<{
  label: string;
  appendText: string;
}> = [
  { label: '+ 鼓掌3拍', appendText: '加入双手节奏感鼓掌 3 拍并配合轻快点头' },
  { label: '+ 额头红青筋💢', appendText: '在额头位置触发经典红青筋怒气符号（anger, forehead）' },
  { label: '+ 脸颊害羞///', appendText: '表情切为害羞脸红并在脸颊展示害羞斜线（blush, cheek）' },
  { label: '+ 单手示意', appendText: '仅右手平稳抬起定格示意，左手保持垂放静止' },
  { label: '+ 动作放慢更稳重', appendText: '整体节奏放慢并减少头部摆动幅度，保持克制沉稳气质' },
];

export const MOTION_PROMPT_QUICK_TAGS_PAPER2D: ReadonlyArray<{
  label: string;
  appendText: string;
}> = [
  { label: '+ 轻快弹跳', appendText: '加入轻快上下弹跳运镜节奏（ctx.setOffset 上下浮动与小幅倾角）' },
  { label: '+ 傲娇侧倾', appendText: '配合害羞表情向一侧轻轻歪头侧倾并在脸颊泛红（blush, cheek）' },
  { label: '+ 额头红青筋💢', appendText: '在额头位置触发经典红青筋怒气符号（anger, forehead）' },
  { label: '+ 临时戴眼镜', appendText: '动作高潮期临时佩戴督学眼镜或墨镜（setProp），结尾自动收起' },
  { label: '+ 治愈发光爱心', appendText: '切换温柔表情并在头侧浮现发光小爱心（heart, side）' },
];

export const MOTION_PROMPT_QUICK_TAGS_3D: ReadonlyArray<{
  label: string;
  appendText: string;
}> = [
  { label: '+ 轻快双点头', appendText: '加入立体感两拍轻快点头并伴随头侧星芒闪烁（sparkle, side）' },
  { label: '+ 缓慢摇头', appendText: '头部与躯干缓慢左右摇摆，并在额头触发冷汗符号（sweat, forehead）' },
  { label: '+ 傲娇侧身转头', appendText: '先害羞向侧边偏转头部与身体，随后轻柔转回正面并浮现小爱心' },
  { label: '+ 额头红青筋💢', appendText: '在额头位置触发经典红青筋怒气符号（anger, forehead）' },
  { label: '+ 动作放慢更稳重', appendText: '整体节奏放慢并减少摇摆幅度，保持沉稳立体感' },
];

export function getMotionPromptQuickTagsForMode(mode: MotionDisplayMode) {
  if (mode === 'paper2d') return MOTION_PROMPT_QUICK_TAGS_PAPER2D;
  if (mode === '3d') return MOTION_PROMPT_QUICK_TAGS_3D;
  return MOTION_PROMPT_QUICK_TAGS;
}

export interface MotionLazyRefineTag {
  id: string;
  label: string;
  appendText: string;
}

export const MOTION_LAZY_REFINE_TAGS: ReadonlyArray<MotionLazyRefineTag> = [
  {
    id: 'bigger-amp',
    label: '幅度更大些',
    appendText: '整体动作幅度再放大约 25%（头部转向、躯干倾斜与手势更有张力，但保持安全范围内不穿帮）',
  },
  {
    id: 'slower-softer',
    label: '动作放慢更柔和',
    appendText: '动作节奏整体放慢并多用 ctx.easeInOut 平滑过渡，收放更轻柔自然',
  },
  {
    id: 'end-hold',
    label: '结尾多停顿0.4秒',
    appendText: '核心姿态结尾多定格停顿约 0.4 秒（多留出约 0.16 的 progress 保持段）再回正',
  },
  {
    id: 'stronger-contrast',
    label: '表情反差更明显',
    appendText: '前后阶段的表情、眼神方向与动漫心情符号反差更鲜明，转折点更出戏',
  },
];

export interface MotionCtxApiSnippet {
  id: string;
  label: string;
  signature: string;
  desc: string;
  snippet: string;
}

export const MOTION_CTX_API_SNIPPETS: ReadonlyArray<MotionCtxApiSnippet> = [
  {
    id: 'setHead',
    label: '头部转向',
    signature: 'ctx.setHead({ x, y, z })',
    desc: '头部三轴转向/倾角（角度制，推荐 -28~28）',
    snippet: 'ctx.setHead({ x: 0, y: -10, z: 8 });',
  },
  {
    id: 'setBody',
    label: '躯干倾斜',
    signature: 'ctx.setBody({ x, y, z })',
    desc: '上半身躯干转向与倾斜（角度制，推荐 -14~14）',
    snippet: 'ctx.setBody({ x: 0, y: -5, z: 5 });',
  },
  {
    id: 'setEyeBall',
    label: '眼球视线',
    signature: 'ctx.setEyeBall(x, y)',
    desc: '眼球落点（-1 ~ 1）',
    snippet: 'ctx.setEyeBall(0.6, 0.1);',
  },
  {
    id: 'setEmotion',
    label: '大表情',
    signature: 'ctx.setEmotion(type)',
    desc: 'happy | gentle | shy | angry | cold | neutral',
    snippet: "ctx.setEmotion('happy');",
  },
  {
    id: 'setHand',
    label: '手部动作',
    signature: 'ctx.setHand(side, pose, strength)',
    desc: 'side: left|right|both; pose: clap|coverMouth|pat|clasp|wave|fold|fist|raise|down',
    snippet: "ctx.setHand('both', 'clap', 0.9);",
  },
  {
    id: 'setEarTail',
    label: '耳尾配饰',
    signature: 'ctx.setEarTail(value)',
    desc: '耳尾/翅膀/配饰摆动（-1 ~ 1）',
    snippet: 'ctx.setEarTail(0.8);',
  },
  {
    id: 'setBreath',
    label: '胸廓呼吸',
    signature: 'ctx.setBreath(value)',
    desc: '呼吸起伏（0 ~ 1）',
    snippet: 'ctx.setBreath(0.5 + 0.35 * Math.sin(progress * Math.PI * 2));',
  },
  {
    id: 'setOffset',
    label: '重心微调',
    signature: 'ctx.setOffset({ y, rot })',
    desc: '克制重心偏移（y: -0.04~0.03，rot: -3~3°；顶部≥6%硬钳位）',
    snippet: 'ctx.setOffset({ y: 0.008, rot: 1.2 });',
  },
  {
    id: 'setSymbol',
    label: '动漫符号',
    signature: 'ctx.setSymbol(type, pos)',
    desc: 'anger|sweat|blush|heart|flower|sparkle|note|laugh|steam|dots|alert · forehead|cheek|side',
    snippet: "ctx.setSymbol('sparkle', 'side');",
  },
  {
    id: 'setProp',
    label: '纸娃娃道具',
    signature: 'ctx.setProp(propId, visible)',
    desc: '动作期间临时开关道具：glasses|sunglasses|crown|coffee|sleepCap|blackboard|stethoscope|catEars|headphones',
    snippet: "ctx.setProp('sunglasses', true);",
  },
  {
    id: 'setParam',
    label: '原生参数',
    signature: 'ctx.setParam(paramId, value)',
    desc: '直驱 Live2D 原始参数 ID（自动按真实 min/max 安全钳位）',
    snippet: "ctx.setParam('ParamCheek', 0.85);",
  },
  {
    id: 'easing',
    label: '缓动工具',
    signature: 'ctx.easeInOut / easeOut / easeOutBack / lerp / clamp',
    desc: '内置平滑数学工具函数',
    snippet: 'const k = ctx.easeInOut(ctx.clamp(progress / 0.25, 0, 1));',
  },
];

const CTX_API_IDS_BY_MODE: Record<MotionDisplayMode, ReadonlySet<string>> = {
  paper2d: new Set(['setEmotion', 'setOffset', 'setSymbol', 'setProp', 'easing']),
  live2d: new Set([
    'setHead',
    'setBody',
    'setEyeBall',
    'setEmotion',
    'setHand',
    'setEarTail',
    'setBreath',
    'setOffset',
    'setSymbol',
    'setParam',
    'easing',
  ]),
  '3d': new Set(['setHead', 'setBody', 'setEmotion', 'setOffset', 'setSymbol', 'easing']),
};

export function getMotionCtxApiSnippetsForMode(
  mode: MotionDisplayMode
): ReadonlyArray<MotionCtxApiSnippet> {
  const allowed = CTX_API_IDS_BY_MODE[mode];
  return MOTION_CTX_API_SNIPPETS.filter((item) => allowed.has(item.id));
}

export interface MotionMacroSnippet {
  id: string;
  label: string;
  hint: string;
  snippet: string;
}

export const MOTION_MACRO_SNIPPETS: ReadonlyArray<MotionMacroSnippet> = [
  {
    id: 'double-nod',
    label: '+ 轻快双点头',
    hint: '带 easeOutBack 弹性起势的两次轻快点头与星芒提示',
    snippet: `// 轻快双点头（平滑起势 + 两拍弹性点头）
{
  const enter = ctx.easeOutBack(ctx.clamp(progress / 0.22, 0, 1));
  const nod = Math.abs(Math.sin(ctx.clamp((progress - 0.12) / 0.62, 0, 1) * Math.PI * 2));
  ctx.setEmotion('happy');
  ctx.setHead({ x: 3 * enter, y: -14 * nod, z: 7 * enter });
  ctx.setBody({ x: 0, y: -4 * nod, z: 3 * enter });
  ctx.setSymbol('sparkle', 'side');
}`,
  },
  {
    id: 'slow-shake',
    label: '+ 缓慢摇头',
    hint: '带 easeInOut 起落缓冲的克制大幅摇头与冷汗',
    snippet: `// 缓慢摇头（easeInOut 缓冲左右摆动 + 轻微垂目）
{
  const env = ctx.easeInOut(ctx.clamp(progress / 0.18, 0, 1)) * (1 - ctx.easeInOut(ctx.clamp((progress - 0.78) / 0.22, 0, 1)));
  const shake = Math.sin(ctx.clamp(progress / 0.78, 0, 1) * Math.PI * 2) * 20 * env;
  ctx.setEmotion('cold');
  ctx.setHead({ x: shake, y: -6 * env, z: -shake * 0.16 });
  ctx.setBody({ x: -shake * 0.2, y: 0, z: -shake * 0.08 });
  ctx.setEyeBall(ctx.clamp(-shake / 42, -0.45, 0.45), 0.05);
  ctx.setSymbol('sweat', 'forehead');
}`,
  },
  {
    id: 'tsundere-peek',
    label: '+ 傲娇斜眼偷瞄',
    hint: '先抱胸扭头装不在意，再 easeInOut 斜眼偷瞄回来害羞脸红',
    snippet: `// 傲娇斜眼偷瞄（先侧头抱胸 -> 眼神滑回偷瞄 + 脸颊害羞）
{
  const turn = ctx.easeOutBack(ctx.clamp(progress / 0.28, 0, 1));
  const peek = ctx.easeInOut(ctx.clamp((progress - 0.42) / 0.26, 0, 1));
  ctx.setEmotion('shy');
  ctx.setHand('both', 'fold', 0.92 * turn);
  ctx.setHead({ x: ctx.lerp(-22, -8, peek) * turn, y: ctx.lerp(8, -5, peek) * turn, z: ctx.lerp(-7, 5, peek) * turn });
  ctx.setBody({ x: ctx.lerp(-12, -5, peek) * turn, z: 5 * turn });
  ctx.setEyeBall(ctx.lerp(-0.65, 0.78, peek), 0.05);
  ctx.setSymbol(peek > 0.5 ? 'heart' : 'blush', peek > 0.5 ? 'side' : 'cheek');
}`,
  },
  {
    id: 'cover-mouth-laugh',
    label: '+ 捂嘴轻笑起伏',
    hint: '左手捂嘴定格，配合 easeInOut 胸肩笑声起伏与爆笑符号',
    snippet: `// 捂嘴轻笑起伏（左手捂嘴 + 胸肩节拍起伏）
{
  const hold = ctx.easeInOut(ctx.clamp(progress / 0.2, 0, 1));
  const giggle = 0.5 - 0.5 * Math.cos(ctx.clamp((progress - 0.18) / 0.64, 0, 1) * Math.PI * 4);
  ctx.setEmotion('happy');
  ctx.setHand('left', 'coverMouth', 0.9 * hold);
  ctx.setHead({ x: -6 * hold, y: (-10 - 6 * giggle) * hold, z: 12 * hold });
  ctx.setBody({ x: -5 * hold, y: (-6 - 3 * giggle) * hold, z: 6 * hold });
  ctx.setBreath(0.45 + 0.48 * giggle);
  ctx.setOffset({ y: 0.01 * giggle, rot: 0.8 * hold });
  ctx.setSymbol('laugh', 'side');
}`,
  },
  {
    id: 'clap-3-beats',
    label: '+ 开心鼓掌3拍',
    hint: '带 easeOutBack 起势的 3 拍节奏鼓掌与随拍歪头音符',
    snippet: `// 开心鼓掌 3 拍（弹性起势 + 三拍节律鼓掌）
{
  const pop = ctx.easeOutBack(ctx.clamp(progress / 0.2, 0, 1));
  const beat = Math.sin(ctx.clamp((progress - 0.14) / 0.68, 0, 1) * Math.PI * 3);
  ctx.setEmotion('happy');
  ctx.setHand('both', 'clap', ctx.clamp((0.6 + 0.36 * Math.abs(beat)) * pop, 0, 1));
  ctx.setHead({ x: 6 * beat, y: -9 * Math.abs(beat), z: 9 * beat });
  ctx.setBody({ x: 0, y: -3 * Math.abs(beat), z: 4 * beat });
  ctx.setEarTail(0.85 * pop);
  ctx.setSymbol('note', 'side');
}`,
  },
  {
    id: 'gentle-tilt-clasp',
    label: '+ 温柔歪头合手',
    hint: '双手胸前轻柔合十，easeInOut 缓慢歪头并浮现粉金爱心',
    snippet: `// 温柔歪头合手（双手轻合 + 舒缓歪头 + 粉金爱心）
{
  const soft = ctx.easeInOut(ctx.clamp(progress / 0.28, 0, 1));
  const sway = Math.sin(progress * Math.PI * 2) * 3 * soft;
  ctx.setEmotion('gentle');
  ctx.setHand('both', 'clasp', 0.88 * soft);
  ctx.setHead({ x: 4 * soft + sway, y: -6 * soft, z: 14 * soft });
  ctx.setBody({ x: 0, y: -4 * soft, z: 7 * soft });
  ctx.setEarTail(0.72 * soft);
  ctx.setSymbol('heart', 'side');
}`,
  },
];

export const MOTION_MACRO_SNIPPETS_PAPER2D: ReadonlyArray<MotionMacroSnippet> = [
  {
    id: 'paper2d-bounce',
    label: '+ 轻快弹跳',
    hint: '使用 2D 垂直弹跳与轻盈倾角运镜搭配闪亮星芒',
    snippet: `// 2D 轻快弹跳（Q弹起跳 + 头侧星芒）
{
  const bounce = Math.abs(Math.sin(ctx.clamp((progress - 0.08) / 0.72, 0, 1) * Math.PI * 2));
  const tilt = Math.sin(progress * Math.PI * 2) * 2.2;
  ctx.setEmotion('happy');
  ctx.setOffset({ y: -0.026 * ctx.easeOutBack(bounce), rot: tilt });
  ctx.setSymbol('sparkle', 'side');
}`,
  },
  {
    id: 'paper2d-tsundere-tilt',
    label: '+ 傲娇侧倾',
    hint: '2D 傲娇歪头侧倾 + 脸颊泛红羞涩贴纸',
    snippet: `// 2D 傲娇侧倾（轻哼歪头 + 害羞脸颊）
{
  const k = ctx.easeOutBack(ctx.clamp(progress / 0.3, 0, 1)) * (1 - ctx.easeInOut(ctx.clamp((progress - 0.76) / 0.24, 0, 1)));
  ctx.setEmotion('shy');
  ctx.setOffset({ y: 0.008 * k, rot: -2.6 * k });
  ctx.setSymbol('blush', 'cheek');
}`,
  },
  {
    id: 'paper2d-sunglasses',
    label: '+ 临时戴墨镜',
    hint: '高潮段临时佩戴酷墨镜挂件并轻轻昂首',
    snippet: `// 2D 临时戴墨镜（期间触发酷墨镜 + 小幅晃动）
{
  const k = ctx.easeInOut(ctx.clamp(progress / 0.24, 0, 1)) * (1 - ctx.easeInOut(ctx.clamp((progress - 0.78) / 0.22, 0, 1)));
  ctx.setEmotion('happy');
  ctx.setOffset({ y: -0.012 * k, rot: 1.8 * k });
  ctx.setProp('sunglasses', k > 0.25);
  ctx.setSymbol('note', 'side');
}`,
  },
  {
    id: 'paper2d-gentle-heart',
    label: '+ 温柔摇曳比心',
    hint: '舒缓左右摇摆运镜搭配治愈爱心与柔和表情',
    snippet: `// 2D 温柔摇曳比心
{
  const env = ctx.easeInOut(ctx.clamp(progress / 0.25, 0, 1)) * (1 - ctx.easeInOut(ctx.clamp((progress - 0.75) / 0.25, 0, 1)));
  const sway = Math.sin(progress * Math.PI * 2) * 1.8 * env;
  ctx.setEmotion('gentle');
  ctx.setOffset({ y: 0.006 * env, rot: sway });
  ctx.setSymbol('heart', 'side');
}`,
  },
  {
    id: 'paper2d-anger-pop',
    label: '+ 额头青筋💢气鼓鼓',
    hint: '答错嗔怪小幅度震动并弹出额头红青筋',
    snippet: `// 2D 气鼓鼓（小幅度急停 + 额头青筋）
{
  const pop = ctx.easeOutBack(ctx.clamp(progress / 0.22, 0, 1)) * (1 - ctx.easeInOut(ctx.clamp((progress - 0.78) / 0.22, 0, 1)));
  ctx.setEmotion('angry');
  ctx.setOffset({ y: 0.014 * pop, rot: Math.sin(progress * Math.PI * 4) * 1.4 * pop });
  ctx.setSymbol('anger', 'forehead');
}`,
  },
];

export const MOTION_MACRO_SNIPPETS_3D: ReadonlyArray<MotionMacroSnippet> = [
  {
    id: '3d-double-nod',
    label: '+ 轻快双点头',
    hint: '3D 头部与躯干协同弹性双点头搭配星芒',
    snippet: `// 3D 轻快双点头（平滑起势 + 两拍弹性点头）
{
  const enter = ctx.easeOutBack(ctx.clamp(progress / 0.22, 0, 1));
  const nod = Math.abs(Math.sin(ctx.clamp((progress - 0.12) / 0.62, 0, 1) * Math.PI * 2));
  ctx.setEmotion('happy');
  ctx.setHead({ x: 4 * enter, y: -14 * nod, z: 7 * enter });
  ctx.setBody({ x: 0, y: -4 * nod, z: 3 * enter });
  ctx.setOffset({ y: -0.018 * nod, rot: 0 });
  ctx.setSymbol('sparkle', 'side');
}`,
  },
  {
    id: '3d-slow-shake',
    label: '+ 缓慢摇头',
    hint: '3D 头部与躯干平滑左右摇头并滑落冷汗',
    snippet: `// 3D 缓慢摇头（easeInOut 缓冲左右摆动 + 额头冷汗）
{
  const env = ctx.easeInOut(ctx.clamp(progress / 0.18, 0, 1)) * (1 - ctx.easeInOut(ctx.clamp((progress - 0.78) / 0.22, 0, 1)));
  const shake = Math.sin(ctx.clamp(progress / 0.78, 0, 1) * Math.PI * 2) * 20 * env;
  ctx.setEmotion('cold');
  ctx.setHead({ x: shake, y: -6 * env, z: -shake * 0.16 });
  ctx.setBody({ x: -shake * 0.25, y: 0, z: -shake * 0.1 });
  ctx.setSymbol('sweat', 'forehead');
}`,
  },
  {
    id: '3d-tsundere-turn',
    label: '+ 傲娇转身侧瞄',
    hint: '3D 身体与头部先害羞扭偏，再缓缓转回正面并泛红心',
    snippet: `// 3D 傲娇转身侧瞄
{
  const turn = ctx.easeOutBack(ctx.clamp(progress / 0.28, 0, 1));
  const back = ctx.easeInOut(ctx.clamp((progress - 0.45) / 0.26, 0, 1));
  ctx.setEmotion('shy');
  ctx.setHead({ x: ctx.lerp(-22, -6, back) * turn, y: ctx.lerp(6, -5, back) * turn, z: ctx.lerp(-7, 6, back) * turn });
  ctx.setBody({ x: ctx.lerp(-12, -4, back) * turn, z: 5 * turn });
  ctx.setSymbol(back > 0.5 ? 'heart' : 'blush', back > 0.5 ? 'side' : 'cheek');
}`,
  },
  {
    id: '3d-happy-hop',
    label: '+ 欢快雀跃起伏',
    hint: '3D 上下欢跃位移搭配温柔摇摆与音符',
    snippet: `// 3D 欢快雀跃起伏
{
  const pop = ctx.easeOutBack(ctx.clamp(progress / 0.2, 0, 1));
  const hop = Math.abs(Math.sin(ctx.clamp((progress - 0.12) / 0.68, 0, 1) * Math.PI * 2));
  ctx.setEmotion('happy');
  ctx.setHead({ x: 5 * Math.sin(progress * Math.PI * 2), y: -10 * hop, z: 8 * pop });
  ctx.setBody({ x: 0, y: -4 * hop, z: 4 * Math.sin(progress * Math.PI * 2) });
  ctx.setOffset({ y: -0.025 * hop, rot: 0.8 * Math.sin(progress * Math.PI * 2) });
  ctx.setSymbol('note', 'side');
}`,
  },
  {
    id: '3d-gentle-tilt',
    label: '+ 温柔歪头鼓励',
    hint: '3D 舒缓歪头配合温柔爱心气氛',
    snippet: `// 3D 温柔歪头鼓励
{
  const soft = ctx.easeInOut(ctx.clamp(progress / 0.28, 0, 1)) * (1 - ctx.easeInOut(ctx.clamp((progress - 0.78) / 0.22, 0, 1)));
  ctx.setEmotion('gentle');
  ctx.setHead({ x: 4 * soft, y: -8 * soft, z: 14 * soft });
  ctx.setBody({ x: 0, y: -4 * soft, z: 6 * soft });
  ctx.setSymbol('heart', 'side');
}`,
  },
];

export function getMotionMacroSnippetsForMode(
  mode: MotionDisplayMode
): ReadonlyArray<MotionMacroSnippet> {
  if (mode === 'paper2d') return MOTION_MACRO_SNIPPETS_PAPER2D;
  if (mode === '3d') return MOTION_MACRO_SNIPPETS_3D;
  return MOTION_MACRO_SNIPPETS;
}

export const MOTION_QUICK_EMOTION_OPTIONS: ReadonlyArray<{
  value: MotionEmotionType;
  label: string;
  snippet: string;
}> = [
  { value: 'happy', label: 'happy · 开心大笑', snippet: "ctx.setEmotion('happy');" },
  { value: 'gentle', label: 'gentle · 温柔微笑', snippet: "ctx.setEmotion('gentle');" },
  { value: 'shy', label: 'shy · 害羞脸红', snippet: "ctx.setEmotion('shy');" },
  { value: 'angry', label: 'angry · 气鼓鼓', snippet: "ctx.setEmotion('angry');" },
  { value: 'cold', label: 'cold · 冷漠无语', snippet: "ctx.setEmotion('cold');" },
  { value: 'neutral', label: 'neutral · 自然中性', snippet: "ctx.setEmotion('neutral');" },
];

export const MOTION_QUICK_HAND_OPTIONS: ReadonlyArray<{
  id: string;
  label: string;
  snippet: string;
}> = [
  { id: 'both-clap', label: '双手鼓掌 (clap)', snippet: "ctx.setHand('both', 'clap', 0.9);" },
  { id: 'left-coverMouth', label: '左手捂嘴 (coverMouth)', snippet: "ctx.setHand('left', 'coverMouth', 0.9);" },
  { id: 'both-clasp', label: '双手合十 (clasp)', snippet: "ctx.setHand('both', 'clasp', 0.88);" },
  { id: 'both-fold', label: '双臂抱胸 (fold)', snippet: "ctx.setHand('both', 'fold', 0.95);" },
  { id: 'both-fist', label: '双手握拳 (fist)', snippet: "ctx.setHand('both', 'fist', 0.92);" },
  { id: 'right-wave', label: '右手轻挥 (wave)', snippet: "ctx.setHand('right', 'wave', 0.85);" },
  { id: 'right-raise', label: '右手抬起 (raise)', snippet: "ctx.setHand('right', 'raise', 0.9);" },
  { id: 'right-pat', label: '右手拍桌 (pat)', snippet: "ctx.setHand('right', 'pat', 0.88);" },
  { id: 'both-down', label: '双手垂放 (down)', snippet: "ctx.setHand('both', 'down', 0.25);" },
];

export const MOTION_QUICK_SYMBOL_OPTIONS: ReadonlyArray<{
  id: string;
  label: string;
  snippet: string;
}> = [
  { id: 'anger', label: '💢 红青筋 (anger · forehead)', snippet: "ctx.setSymbol('anger', 'forehead');" },
  { id: 'sweat', label: '💧 冷汗 (sweat · forehead)', snippet: "ctx.setSymbol('sweat', 'forehead');" },
  { id: 'blush', label: '/// 脸红斜线 (blush · cheek)', snippet: "ctx.setSymbol('blush', 'cheek');" },
  { id: 'heart', label: '❤️ 小爱心 (heart · side)', snippet: "ctx.setSymbol('heart', 'side');" },
  { id: 'flower', label: '🌸 治愈小花 (flower · side)', snippet: "ctx.setSymbol('flower', 'side');" },
  { id: 'sparkle', label: '✨ 闪光星芒 (sparkle · side)', snippet: "ctx.setSymbol('sparkle', 'side');" },
  { id: 'note', label: '🎵 欢快音符 (note · side)', snippet: "ctx.setSymbol('note', 'side');" },
  { id: 'laugh', label: '😆 爆笑弧线 (laugh · side)', snippet: "ctx.setSymbol('laugh', 'side');" },
  { id: 'steam', label: '💨 生气蒸汽 (steam · side)', snippet: "ctx.setSymbol('steam', 'side');" },
  { id: 'dots', label: '… 无语省略号 (dots · side)', snippet: "ctx.setSymbol('dots', 'side');" },
  { id: 'alert', label: '！？惊叹号 (alert · side)', snippet: "ctx.setSymbol('alert', 'side');" },
];

export const MOTION_QUICK_PROP_OPTIONS: ReadonlyArray<{
  id: PaperDollPropId;
  label: string;
  snippet: string;
}> = [
  { id: 'glasses', label: '督学眼镜 (glasses)', snippet: "ctx.setProp('glasses', true);" },
  { id: 'sunglasses', label: '酷墨镜 (sunglasses)', snippet: "ctx.setProp('sunglasses', true);" },
  { id: 'crown', label: '连击金皇冠 (crown)', snippet: "ctx.setProp('crown', true);" },
  { id: 'coffee', label: '热咖啡杯 (coffee)', snippet: "ctx.setProp('coffee', true);" },
  { id: 'sleepCap', label: '深夜小睡帽 (sleepCap)', snippet: "ctx.setProp('sleepCap', true);" },
  { id: 'blackboard', label: '错题小黑板 (blackboard)', snippet: "ctx.setProp('blackboard', true);" },
  { id: 'stethoscope', label: '临床听诊器 (stethoscope)', snippet: "ctx.setProp('stethoscope', true);" },
  { id: 'catEars', label: '萌系猫耳 (catEars)', snippet: "ctx.setProp('catEars', true);" },
  { id: 'headphones', label: '专注耳机 (headphones)', snippet: "ctx.setProp('headphones', true);" },
];

export interface MotionQuickInsertChip {
  id: string;
  label: string;
  hint: string;
  snippet: string;
}

export const MOTION_QUICK_INSERT_CHIPS: ReadonlyArray<MotionQuickInsertChip> = [
  {
    id: 'emotion',
    label: 'setEmotion',
    hint: '切换大表情（happy / gentle / shy / angry / cold）',
    snippet: "ctx.setEmotion('shy');",
  },
  {
    id: 'hand-fist',
    label: 'setHand(fist)',
    hint: '双手握拳动作',
    snippet: "ctx.setHand('both', 'fist', 0.9);",
  },
  {
    id: 'hand-clap',
    label: 'setHand(clap)',
    hint: '双手鼓掌动作',
    snippet: "ctx.setHand('both', 'clap', 0.9);",
  },
  {
    id: 'head',
    label: 'setHead',
    hint: '控制头部左右转(x)、抬头低头(y)、歪头(z)',
    snippet: 'ctx.setHead({ x: -16, y: 8, z: 6 });',
  },
  {
    id: 'body',
    label: 'setBody',
    hint: '控制上半身躯干转向与倾斜',
    snippet: 'ctx.setBody({ x: -10, z: 6 });',
  },
  {
    id: 'symbol-anger',
    label: 'setSymbol(💢)',
    hint: '在额头弹出红色生气青筋',
    snippet: "ctx.setSymbol('anger', 'forehead');",
  },
  {
    id: 'symbol-sweat',
    label: 'setSymbol(💧)',
    hint: '在额角滑落无语冷汗',
    snippet: "ctx.setSymbol('sweat', 'forehead');",
  },
  {
    id: 'symbol-heart',
    label: 'setSymbol(❤️)',
    hint: '在头侧浮现发光小爱心',
    snippet: "ctx.setSymbol('heart', 'side');",
  },
  {
    id: 'eyeball',
    label: 'setEyeBall',
    hint: '控制眼球偷瞄/注视方向（-1 ~ 1）',
    snippet: 'ctx.setEyeBall(0.75, 0.0);',
  },
];

function round1(v: number): number {
  const n = Math.round(v * 10) / 10;
  return Object.is(n, -0) ? 0 : n;
}

function round2(v: number): number {
  const n = Math.round(v * 100) / 100;
  return Object.is(n, -0) ? 0 : n;
}

/**
 * Formats live pose picker angles & eye gaze into clean, paste-ready ctx Engine JS lines.
 */
export function formatPosePickerCode(
  pose: ManualPoseOverride,
  displayMode: MotionDisplayMode = 'live2d'
): string {
  const hx = Math.round(clampNum(pose.headX, -28, 28));
  const hy = Math.round(clampNum(pose.headY, -24, 24));
  const hz = Math.round(clampNum(pose.headZ, -28, 28));
  const bx = Math.round(clampNum(pose.bodyX, -14, 14));
  const bz = Math.round(clampNum(pose.bodyZ, -14, 14));
  const ex = round2(clampNum(pose.eyeBallX, -1, 1));
  const ey = round2(clampNum(pose.eyeBallY, -1, 1));

  const lines: string[] = [];
  const hasHead = hx !== 0 || hy !== 0 || hz !== 0;
  const hasBody = bx !== 0 || bz !== 0;
  const hasEye =
    displayMode !== '3d' && (Math.abs(ex) >= 0.02 || Math.abs(ey) >= 0.02);

  if (hasHead || (!hasBody && !hasEye)) {
    lines.push(`ctx.setHead({ x: ${round1(hx)}, y: ${round1(hy)}, z: ${round1(hz)} });`);
  }
  if (hasBody) {
    lines.push(`ctx.setBody({ x: ${round1(bx)}, z: ${round1(bz)} });`);
  }
  if (hasEye) {
    lines.push(`ctx.setEyeBall(${ex}, ${ey});`);
  }
  return lines.join('\n');
}

/**
 * Appends or removes a lazy refine requirement bullet cleanly inside the prompt textarea.
 */
export function toggleRefinePromptTag(
  currentPrompt: string,
  appendText: string
): { nextPrompt: string; added: boolean } {
  const bulletLine = `- ${appendText}`;
  const lines = currentPrompt
    .split('\n')
    .map((l) => l.trimEnd());
  const exactIdx = lines.findIndex(
    (l) => l.trim() === bulletLine || l.trim() === appendText
  );
  if (exactIdx >= 0) {
    lines.splice(exactIdx, 1);
    return {
      nextPrompt: lines.join('\n').trim(),
      added: false,
    };
  }
  const trimmed = currentPrompt.trim();
  return {
    nextPrompt: trimmed ? `${trimmed}\n${bulletLine}` : bulletLine,
    added: true,
  };
}

export function makeMotionSlotKey(
  templateId: MotionTemplateId,
  triggerType: MotionTriggerType
): MotionSlotKey {
  return `${templateId}_${triggerType}`;
}

// ============================================================================
// Built-in Readable, Well-Commented Pure JS Scripts (5 Templates × 2 Triggers)
// ============================================================================

export const BUILTIN_MOTION_PROMPTS: Record<MotionSlotKey, string> = {
  laugh_correct:
    '【捧腹嘲笑 · 答对】起势瞬间惊喜抬手与头侧惊叹符号（alert），随后切入欢快节奏感鼓掌 3 拍，头部随节拍轻快歪头点头、开心大笑，头侧切出音符（note）并平稳回正。',
  laugh_wrong:
    '【捧腹嘲笑 · 答错】前 0.35 秒微低头憋笑，随后上半身前倾大笑，左手捂嘴定格、右手平稳拍肚/拍桌 2~3 下，伴随 2 轮胸肩笑声起伏与头侧爆笑弧线（laugh）。',
  comfort_correct:
    '【温柔安慰 · 答对】双手在胸前轻柔合拢定格，温柔歪头约 14° 并舒缓双点头，露出闭口温柔微笑，头侧浮现粉金小爱心（heart），整体轻柔温暖。',
  comfort_wrong:
    '【温柔安慰 · 答错】八字温柔眉配缓慢轻摇头，右手平稳抬起轻挥 2 次安慰后缓缓放下，最后给予 1 次鼓励点头与治愈小花（flower），全程不跳动、暖心陪伴。',
  tsundere_correct:
    '【傲娇嗔怪 · 答对】双臂干脆抱胸锁紧、躯干侧转微抬下巴装作不在意，停顿约 0.6 秒后眼球害羞偷瞄回望并小幅度轻点头，脸颊浮现害羞斜线（blush）。',
  tsundere_wrong:
    '【傲娇嗔怪 · 答错】双手握拳绷紧，干脆利落甩头一次带动发丝并伴随单次落地微顿，撇脸生闷气后回头瞪视，露出气鼓鼓表情并在额角弹出脉冲红青筋（anger）。',
  strict_correct:
    '【冷峻审视 · 答对】躯干保持沉稳不动，仅右手缓慢匀速抬至高位定格半秒作推镜/认可示意，同步单次深颔首与克制微笑，头侧闪烁冰蓝星芒（sparkle）。',
  strict_wrong:
    '【冷峻审视 · 答错】双臂干脆收拢垂放静止，极缓慢且具压迫感地大幅摇头一次，眼神冷漠半睁凝视前方并轻叹一口气，额角滑落蓝色冷汗（sweat）。',
  auto_correct:
    '【按人设自动 · 答对默认】明快稳重的通用认可动作：轻快点头、双手胸前轻合鼓舞、柔和微笑并浮现闪光星芒（sparkle）。自定义此槽位将覆盖「按人设自动」角色的答对演出。',
  auto_wrong:
    '【按人设自动 · 答错默认】温和克制的通用提醒动作：轻歪头摇头一次、单手微抬示意稳住心态、露出温柔安抚表情并浮现治愈小花（flower）。自定义此槽位将覆盖「按人设自动」角色的答错演出。',
};

export const BUILTIN_MOTION_SCRIPTS: Record<MotionSlotKey, string> = {
  laugh_correct: `// 捧腹嘲笑 · 答对（惊喜抬手 -> 欢快鼓掌 3 拍 -> 平稳回正）
if (progress < 0.22) {
  // 第 1 阶段：起势惊喜，头侧冒出 ！？
  ctx.setEmotion('happy');
  ctx.setHand('both', 'raise', 0.85);
  ctx.setHead({ x: 0, y: 10, z: -6 });
  ctx.setBody({ x: 0, z: -4 });
  ctx.setEarTail(0.9);
  ctx.setSymbol('alert', 'side');
} else if (progress < 0.82) {
  // 第 2 阶段：欢快节奏鼓掌 3 拍 + 随节拍歪头大笑
  const beat = Math.sin(((progress - 0.22) / 0.6) * Math.PI * 3);
  const clapStrength = 0.62 + 0.34 * Math.abs(beat);
  ctx.setEmotion('happy');
  ctx.setHand('both', 'clap', clapStrength);
  ctx.setHead({ x: 6 * beat, y: -10 * Math.abs(beat), z: 10 * beat });
  ctx.setBody({ x: 0, y: -4, z: 5 * beat });
  ctx.setEarTail(0.85);
  ctx.setBreath(0.6 + 0.3 * Math.abs(beat));
  ctx.setSymbol('note', 'side');
} else {
  // 第 3 阶段：开心回正
  ctx.setEmotion('happy');
  ctx.setHand('both', 'down', 0.2);
  ctx.setHead({ x: 0, y: 0, z: 0 });
  ctx.setBody({ x: 0, y: 0, z: 0 });
}`,

  laugh_wrong: `// 捧腹嘲笑 · 答错（低头憋笑 -> 左手捂嘴+右手拍桌爆笑 -> 收势）
if (progress < 0.22) {
  // 第 1 阶段：微微低头憋笑半拍
  ctx.setEmotion('happy');
  ctx.setHand('left', 'coverMouth', 0.55);
  ctx.setHead({ x: -4, y: -12, z: 6 });
  ctx.setBody({ x: -4, y: -6, z: 4 });
} else if (progress < 0.82) {
  // 第 2 阶段：前倾大笑，左手捂嘴定格，右手拍桌 2~3 下
  const pat = 0.5 - 0.5 * Math.cos(((progress - 0.22) / 0.6) * Math.PI * 5);
  ctx.setEmotion('happy');
  ctx.setHand('left', 'coverMouth', 0.92);
  ctx.setHand('right', 'pat', 0.52 + 0.44 * pat);
  ctx.setHead({ x: -8, y: -14 - 5 * pat, z: 14 });
  ctx.setBody({ x: -8, y: -10 - 3 * pat, z: 8 });
  ctx.setEarTail(0.85);
  ctx.setBreath(0.4 + 0.55 * pat);
  ctx.setOffset({ y: 0.012 * pat, rot: 0.9 });
  ctx.setSymbol('laugh', 'side');
} else {
  // 第 3 阶段：笑完顺气回正
  ctx.setEmotion('gentle');
  ctx.setHand('both', 'down', 0.25);
  ctx.setHead({ x: 0, y: 0, z: 0 });
  ctx.setBody({ x: 0, y: 0, z: 0 });
}`,

  comfort_correct: `// 温柔安慰 · 答对（双手胸前轻合 -> 温柔歪头点头 -> 暖心回正）
if (progress < 0.35) {
  // 第 1 阶段：双手轻柔合拢，露出温柔微笑与小爱心
  ctx.setEmotion('gentle');
  ctx.setHand('both', 'clasp', 0.88);
  ctx.setHead({ x: 4, y: -4, z: 14 });
  ctx.setBody({ x: 0, y: -5, z: 7 });
  ctx.setEarTail(0.8);
  ctx.setSymbol('heart', 'side');
} else if (progress < 0.78) {
  // 第 2 阶段：温柔轻点两下头表示夸奖
  const nod = Math.abs(Math.sin(((progress - 0.35) / 0.43) * Math.PI * 2));
  ctx.setEmotion('gentle');
  ctx.setHand('both', 'clasp', 0.88);
  ctx.setHead({ x: 2, y: -12 * nod, z: 14 });
  ctx.setBody({ x: 0, y: -5, z: 6 });
  ctx.setEarTail(0.8);
  ctx.setSymbol('heart', 'side');
} else {
  // 第 3 阶段：自然回正
  ctx.setEmotion('gentle');
  ctx.setHand('both', 'down', 0.2);
  ctx.setHead({ x: 0, y: 0, z: 0 });
  ctx.setBody({ x: 0, y: 0, z: 0 });
}`,

  comfort_wrong: `// 温柔安慰 · 答错（轻摇头安抚 -> 右手轻挥鼓励 -> 暖心点头）
if (progress < 0.45) {
  // 第 1 阶段：八字眉轻摇头 + 右手抬起轻挥安抚
  const sway = Math.sin((progress / 0.45) * Math.PI * 2);
  ctx.setEmotion('gentle');
  ctx.setHand('right', 'wave', 0.85);
  ctx.setHand('left', 'down', 0.25);
  ctx.setHead({ x: 13 * sway, y: -3, z: 11 });
  ctx.setBody({ x: 0, y: -4, z: 6 + 3 * sway });
  ctx.setSymbol('flower', 'side');
} else if (progress < 0.82) {
  // 第 2 阶段：放慢挥手，给予一次肯定的鼓励点头
  ctx.setEmotion('gentle');
  ctx.setHand('right', 'wave', 0.65);
  ctx.setHead({ x: 0, y: -13, z: 13 });
  ctx.setBody({ x: 0, y: -5, z: 6 });
  ctx.setEarTail(0.5);
  ctx.setSymbol('flower', 'side');
} else {
  // 第 3 阶段：平稳放下手臂回正
  ctx.setEmotion('gentle');
  ctx.setHand('both', 'down', 0.2);
  ctx.setHead({ x: 0, y: 0, z: 0 });
  ctx.setBody({ x: 0, y: 0, z: 0 });
}`,

  tsundere_correct: `// 傲娇嗔怪 · 答对（利落抱胸定格 -> 偷瞄脸红点头 -> 回正）
if (progress < 0.38) {
  // 第 1 阶段：抱胸侧过头去，假装不在意
  ctx.setEmotion('shy');
  ctx.setHand('both', 'fold', 0.95);
  ctx.setHead({ x: -24, y: 10, z: -8 });
  ctx.setBody({ x: -14, z: 6 });
  ctx.setEyeBall(-0.7, 0.1);
  ctx.setSymbol('blush', 'cheek');
} else if (progress < 0.78) {
  // 第 2 阶段：核心转折，眼球偷瞄回来、脸红轻轻点头
  ctx.setEmotion('shy');
  ctx.setHand('both', 'fold', 0.95);
  ctx.setHead({ x: -8, y: -8, z: 4 });
  ctx.setBody({ x: -6, z: 3 });
  ctx.setEyeBall(0.75, 0.0);
  ctx.setEarTail(0.75);
  ctx.setSymbol('heart', 'side');
} else {
  // 第 3 阶段：收回手势，平滑回到待机
  ctx.setEmotion('gentle');
  ctx.setHand('both', 'down', 0.25);
  ctx.setHead({ x: 0, y: 0, z: 0 });
  ctx.setBody({ x: 0, z: 0 });
}`,

  tsundere_wrong: `// 傲娇嗔怪 · 答错（握拳甩头撇脸 -> 回头气鼓鼓瞪视 -> 额头红青筋）
if (progress < 0.28) {
  // 第 1 阶段：双手握拳绷紧，先利落甩头撇向一侧
  ctx.setEmotion('angry');
  ctx.setHand('both', 'fist', 0.92);
  ctx.setHead({ x: -25, y: 6, z: 12 });
  ctx.setBody({ x: -12, z: 7 });
  ctx.setEyeBall(0.65, 0.05);
  ctx.setEarTail(-0.85);
  ctx.setOffset({ y: 0.014, rot: 0.6 });
  ctx.setSymbol('anger', 'forehead');
} else if (progress < 0.78) {
  // 第 2 阶段：转回正面气鼓鼓瞪视，保持额头青筋💢
  ctx.setEmotion('angry');
  ctx.setHand('both', 'fist', 0.92);
  ctx.setHead({ x: 4, y: -6, z: -5 });
  ctx.setBody({ x: 2, z: -2 });
  ctx.setEyeBall(0.0, 0.18);
  ctx.setBreath(0.85);
  ctx.setSymbol('anger', 'forehead');
} else {
  // 第 3 阶段：哼一声松开拳头回正
  ctx.setEmotion('neutral');
  ctx.setHand('both', 'down', 0.25);
  ctx.setHead({ x: 0, y: 0, z: 0 });
  ctx.setBody({ x: 0, z: 0 });
}`,

  strict_correct: `// 冷峻审视 · 答对（躯干沉稳 -> 仅右手平稳抬起+深颔首 -> 收手）
if (progress < 0.28) {
  // 第 1 阶段：保持沉稳姿态，右手缓缓抬起作认可示意
  ctx.setEmotion('gentle');
  ctx.setHand('right', 'raise', 0.9);
  ctx.setHand('left', 'down', 0.1);
  ctx.setHead({ x: 0, y: 2, z: 2 });
  ctx.setBody({ x: 0, y: 0, z: 0 });
  ctx.setSymbol('sparkle', 'side');
} else if (progress < 0.72) {
  // 第 2 阶段：右手定格，给予一次克制的深颔首
  ctx.setEmotion('gentle');
  ctx.setHand('right', 'raise', 0.9);
  ctx.setHand('left', 'down', 0.1);
  ctx.setHead({ x: 0, y: -17, z: 2 });
  ctx.setBody({ x: 0, y: 0, z: 0 });
  ctx.setEarTail(0.35);
  ctx.setSymbol('sparkle', 'side');
} else {
  // 第 3 阶段：沉稳收手回正
  ctx.setEmotion('neutral');
  ctx.setHand('both', 'down', 0.2);
  ctx.setHead({ x: 0, y: 0, z: 0 });
  ctx.setBody({ x: 0, y: 0, z: 0 });
}`,

  strict_wrong: `// 冷峻审视 · 答错（双臂垂放 -> 缓慢摇头+冷汗 -> 低头微叹无语）
if (progress < 0.62) {
  // 第 1 阶段：双臂垂放静止，极缓慢大幅摇头并冒出冷汗💧
  const slowShake = -Math.sin((progress / 0.62) * Math.PI * 2) * 23;
  ctx.setEmotion('cold');
  ctx.setHand('both', 'down', 0.85);
  ctx.setHead({ x: slowShake, y: -5, z: -slowShake * 0.12 });
  ctx.setBody({ x: -slowShake * 0.18, y: 0, z: 0 });
  ctx.setEyeBall(ctx.clamp(-slowShake / 48, -0.45, 0.45), 0.08);
  ctx.setEarTail(-0.8);
  ctx.setSymbol('sweat', 'forehead');
} else if (progress < 0.85) {
  // 第 2 阶段：轻轻叹气低头，头侧浮现无语省略号
  ctx.setEmotion('cold');
  ctx.setHand('both', 'down', 0.85);
  ctx.setHead({ x: 0, y: -10, z: 0 });
  ctx.setBody({ x: 0, y: -3, z: 0 });
  ctx.setBreath(0.15);
  ctx.setSymbol('dots', 'side');
} else {
  // 第 3 阶段：恢复冷静待机
  ctx.setEmotion('neutral');
  ctx.setHead({ x: 0, y: 0, z: 0 });
  ctx.setBody({ x: 0, y: 0, z: 0 });
}`,

  auto_correct: `// 按人设自动 · 答对（明快点头 + 双手轻合鼓舞 + 闪光星芒）
if (progress < 0.35) {
  // 第 1 阶段：双手轻合，开心歪头
  ctx.setEmotion('happy');
  ctx.setHand('both', 'clasp', 0.85);
  ctx.setHead({ x: 4, y: -6, z: 10 });
  ctx.setBody({ x: 0, y: -4, z: 5 });
  ctx.setEarTail(0.75);
  ctx.setSymbol('sparkle', 'side');
} else if (progress < 0.78) {
  // 第 2 阶段：轻快点两下头庆祝
  const nod = Math.abs(Math.sin(((progress - 0.35) / 0.43) * Math.PI * 2));
  ctx.setEmotion('happy');
  ctx.setHand('both', 'clasp', 0.85);
  ctx.setHead({ x: 2, y: -11 * nod, z: 8 });
  ctx.setBody({ x: 0, y: -4, z: 4 });
  ctx.setSymbol('sparkle', 'side');
} else {
  // 第 3 阶段：平滑回正
  ctx.setEmotion('gentle');
  ctx.setHand('both', 'down', 0.2);
  ctx.setHead({ x: 0, y: 0, z: 0 });
  ctx.setBody({ x: 0, y: 0, z: 0 });
}`,

  auto_wrong: `// 按人设自动 · 答错（轻摇头提醒 + 右手轻挥安抚 + 治愈小花）
if (progress < 0.55) {
  // 第 1 阶段：轻柔摇头 + 右手抬起安抚
  const shake = Math.sin((progress / 0.55) * Math.PI * 2) * 14;
  ctx.setEmotion('gentle');
  ctx.setHand('right', 'wave', 0.8);
  ctx.setHead({ x: shake, y: -4, z: 8 });
  ctx.setBody({ x: -shake * 0.15, y: -3, z: 4 });
  ctx.setSymbol('flower', 'side');
} else if (progress < 0.82) {
  // 第 2 阶段：轻点头鼓励继续加油
  ctx.setEmotion('gentle');
  ctx.setHand('right', 'wave', 0.55);
  ctx.setHead({ x: 0, y: -11, z: 9 });
  ctx.setBody({ x: 0, y: -3, z: 4 });
  ctx.setSymbol('flower', 'side');
} else {
  // 第 3 阶段：自然回正
  ctx.setEmotion('gentle');
  ctx.setHand('both', 'down', 0.2);
  ctx.setHead({ x: 0, y: 0, z: 0 });
  ctx.setBody({ x: 0, y: 0, z: 0 });
}`,
};

// ============================================================================
// Built-in Visual Storyboard Presets (3 Default Stages per Slot: 0~35~75~100%)
// & Smooth Deterministic Stage-to-JS Compiler
// ============================================================================

function makeStage(
  id: string,
  label: string,
  startPct: number,
  endPct: number,
  overrides: Partial<MotionStoryboardStage>
): MotionStoryboardStage {
  return {
    id,
    label,
    startPct,
    endPct,
    emotion: 'neutral',
    handSide: 'none',
    handPose: 'down',
    handStrength: 0.85,
    headX: 0,
    headY: 0,
    headZ: 0,
    bodyX: 0,
    bodyY: 0,
    bodyZ: 0,
    eyeBallX: 0,
    eyeBallY: 0,
    earTail: 0,
    breath: 0.5,
    offsetY: 0,
    offsetRot: 0,
    symbolType: null,
    symbolPos: 'side',
    easing: 'easeInOut',
    ...overrides,
  };
}

export const BUILTIN_MOTION_STAGES: Record<MotionSlotKey, MotionStoryboardStage[]> = {
  laugh_correct: [
    makeStage('s1', '起势', 0, 35, {
      emotion: 'happy',
      handSide: 'both',
      handPose: 'raise',
      handStrength: 0.85,
      headX: 0,
      headY: 10,
      headZ: -6,
      bodyZ: -4,
      earTail: 0.9,
      breath: 0.65,
      symbolType: 'alert',
      symbolPos: 'side',
      easing: 'easeOutBack',
    }),
    makeStage('s2', '主动作', 35, 75, {
      emotion: 'happy',
      handSide: 'both',
      handPose: 'clap',
      handStrength: 0.92,
      headX: 8,
      headY: -10,
      headZ: 12,
      bodyY: -4,
      bodyZ: 6,
      earTail: 0.85,
      breath: 0.85,
      symbolType: 'note',
      symbolPos: 'side',
      easing: 'easeInOut',
    }),
    makeStage('s3', '收尾', 75, 100, {
      emotion: 'happy',
      handSide: 'both',
      handPose: 'down',
      handStrength: 0.2,
      headX: 0,
      headY: 0,
      headZ: 0,
      breath: 0.5,
      symbolType: null,
      easing: 'easeInOut',
    }),
  ],
  laugh_wrong: [
    makeStage('s1', '起势', 0, 35, {
      emotion: 'happy',
      handSide: 'left',
      handPose: 'coverMouth',
      handStrength: 0.6,
      headX: -4,
      headY: -12,
      headZ: 6,
      bodyX: -4,
      bodyY: -6,
      bodyZ: 4,
      easing: 'easeInOut',
    }),
    makeStage('s2', '主动作', 35, 75, {
      emotion: 'happy',
      handSide: 'right',
      handPose: 'pat',
      handStrength: 0.92,
      headX: -8,
      headY: -16,
      headZ: 14,
      bodyX: -8,
      bodyY: -10,
      bodyZ: 8,
      earTail: 0.85,
      breath: 0.9,
      offsetY: 0.012,
      offsetRot: 0.9,
      symbolType: 'laugh',
      symbolPos: 'side',
      easing: 'easeOutBack',
    }),
    makeStage('s3', '收尾', 75, 100, {
      emotion: 'gentle',
      handSide: 'both',
      handPose: 'down',
      handStrength: 0.25,
      breath: 0.5,
      symbolType: null,
      easing: 'easeInOut',
    }),
  ],
  comfort_correct: [
    makeStage('s1', '起势', 0, 35, {
      emotion: 'gentle',
      handSide: 'both',
      handPose: 'clasp',
      handStrength: 0.85,
      headX: 4,
      headY: -4,
      headZ: 12,
      bodyY: -3,
      bodyZ: 6,
      earTail: 0.7,
      symbolType: 'heart',
      symbolPos: 'side',
      easing: 'easeInOut',
    }),
    makeStage('s2', '主动作', 35, 75, {
      emotion: 'gentle',
      handSide: 'both',
      handPose: 'clasp',
      handStrength: 0.9,
      headX: 5,
      headY: -12,
      headZ: 14,
      bodyY: -5,
      bodyZ: 7,
      earTail: 0.75,
      breath: 0.65,
      symbolType: 'heart',
      symbolPos: 'side',
      easing: 'easeInOut',
    }),
    makeStage('s3', '收尾', 75, 100, {
      emotion: 'gentle',
      handSide: 'both',
      handPose: 'down',
      handStrength: 0.2,
      symbolType: null,
      easing: 'easeInOut',
    }),
  ],
  comfort_wrong: [
    makeStage('s1', '起势', 0, 35, {
      emotion: 'gentle',
      handSide: 'right',
      handPose: 'wave',
      handStrength: 0.82,
      headX: -12,
      headY: -4,
      headZ: -8,
      bodyX: -4,
      bodyZ: -4,
      symbolType: 'flower',
      symbolPos: 'side',
      easing: 'easeInOut',
    }),
    makeStage('s2', '主动作', 35, 75, {
      emotion: 'gentle',
      handSide: 'right',
      handPose: 'wave',
      handStrength: 0.75,
      headX: 6,
      headY: -10,
      headZ: 10,
      bodyY: -4,
      bodyZ: 5,
      symbolType: 'flower',
      symbolPos: 'side',
      easing: 'easeInOut',
    }),
    makeStage('s3', '收尾', 75, 100, {
      emotion: 'gentle',
      handSide: 'both',
      handPose: 'down',
      handStrength: 0.2,
      symbolType: null,
      easing: 'easeInOut',
    }),
  ],
  tsundere_correct: [
    makeStage('s1', '起势', 0, 35, {
      emotion: 'shy',
      handSide: 'both',
      handPose: 'fold',
      handStrength: 0.92,
      headX: -22,
      headY: 8,
      headZ: -7,
      bodyX: -12,
      bodyZ: 5,
      eyeBallX: -0.65,
      eyeBallY: 0.1,
      symbolType: 'blush',
      symbolPos: 'cheek',
      easing: 'easeOutBack',
    }),
    makeStage('s2', '主动作', 35, 75, {
      emotion: 'shy',
      handSide: 'both',
      handPose: 'fold',
      handStrength: 0.9,
      headX: -10,
      headY: -5,
      headZ: 6,
      bodyX: -6,
      bodyZ: 4,
      eyeBallX: 0.78,
      eyeBallY: 0.05,
      symbolType: 'heart',
      symbolPos: 'side',
      easing: 'easeInOut',
    }),
    makeStage('s3', '收尾', 75, 100, {
      emotion: 'shy',
      handSide: 'both',
      handPose: 'down',
      handStrength: 0.25,
      symbolType: null,
      easing: 'easeInOut',
    }),
  ],
  tsundere_wrong: [
    makeStage('s1', '起势', 0, 35, {
      emotion: 'angry',
      handSide: 'both',
      handPose: 'fist',
      handStrength: 0.95,
      headX: 20,
      headY: -6,
      headZ: -10,
      bodyX: 10,
      bodyZ: -6,
      offsetY: 0.014,
      symbolType: 'anger',
      symbolPos: 'forehead',
      easing: 'easeOutBack',
    }),
    makeStage('s2', '主动作', 35, 75, {
      emotion: 'angry',
      handSide: 'both',
      handPose: 'fist',
      handStrength: 0.9,
      headX: -6,
      headY: -4,
      headZ: 8,
      bodyX: -4,
      bodyZ: 5,
      eyeBallX: 0.55,
      eyeBallY: 0.05,
      symbolType: 'anger',
      symbolPos: 'forehead',
      easing: 'easeOut',
    }),
    makeStage('s3', '收尾', 75, 100, {
      emotion: 'neutral',
      handSide: 'both',
      handPose: 'down',
      handStrength: 0.25,
      symbolType: null,
      easing: 'easeInOut',
    }),
  ],
  strict_correct: [
    makeStage('s1', '起势', 0, 35, {
      emotion: 'gentle',
      handSide: 'right',
      handPose: 'raise',
      handStrength: 0.88,
      headX: 0,
      headY: -4,
      headZ: 3,
      symbolType: 'sparkle',
      symbolPos: 'side',
      easing: 'easeInOut',
    }),
    makeStage('s2', '主动作', 35, 75, {
      emotion: 'gentle',
      handSide: 'right',
      handPose: 'raise',
      handStrength: 0.9,
      headX: 0,
      headY: -13,
      headZ: 4,
      bodyY: -4,
      symbolType: 'sparkle',
      symbolPos: 'side',
      easing: 'easeInOut',
    }),
    makeStage('s3', '收尾', 75, 100, {
      emotion: 'neutral',
      handSide: 'both',
      handPose: 'down',
      handStrength: 0.2,
      symbolType: null,
      easing: 'easeInOut',
    }),
  ],
  strict_wrong: [
    makeStage('s1', '起势', 0, 35, {
      emotion: 'cold',
      handSide: 'both',
      handPose: 'down',
      handStrength: 0.3,
      headX: -18,
      headY: -6,
      headZ: 4,
      bodyX: -5,
      eyeBallX: 0.3,
      breath: 0.25,
      symbolType: 'sweat',
      symbolPos: 'forehead',
      easing: 'easeInOut',
    }),
    makeStage('s2', '主动作', 35, 75, {
      emotion: 'cold',
      handSide: 'both',
      handPose: 'down',
      handStrength: 0.3,
      headX: 16,
      headY: -8,
      headZ: -4,
      bodyX: 4,
      bodyY: -3,
      eyeBallX: -0.25,
      breath: 0.18,
      symbolType: 'dots',
      symbolPos: 'side',
      easing: 'easeInOut',
    }),
    makeStage('s3', '收尾', 75, 100, {
      emotion: 'neutral',
      handSide: 'none',
      handPose: 'down',
      handStrength: 0.2,
      symbolType: null,
      easing: 'easeInOut',
    }),
  ],
  auto_correct: [
    makeStage('s1', '起势', 0, 35, {
      emotion: 'happy',
      handSide: 'both',
      handPose: 'clasp',
      handStrength: 0.85,
      headX: 4,
      headY: -6,
      headZ: 10,
      bodyY: -4,
      bodyZ: 5,
      earTail: 0.75,
      symbolType: 'sparkle',
      symbolPos: 'side',
      easing: 'easeOutBack',
    }),
    makeStage('s2', '主动作', 35, 75, {
      emotion: 'happy',
      handSide: 'both',
      handPose: 'clasp',
      handStrength: 0.88,
      headX: 2,
      headY: -12,
      headZ: 8,
      bodyY: -4,
      bodyZ: 4,
      earTail: 0.75,
      symbolType: 'sparkle',
      symbolPos: 'side',
      easing: 'easeInOut',
    }),
    makeStage('s3', '收尾', 75, 100, {
      emotion: 'gentle',
      handSide: 'both',
      handPose: 'down',
      handStrength: 0.2,
      symbolType: null,
      easing: 'easeInOut',
    }),
  ],
  auto_wrong: [
    makeStage('s1', '起势', 0, 35, {
      emotion: 'gentle',
      handSide: 'right',
      handPose: 'wave',
      handStrength: 0.8,
      headX: -12,
      headY: -4,
      headZ: 8,
      bodyX: -3,
      bodyY: -3,
      bodyZ: 4,
      symbolType: 'flower',
      symbolPos: 'side',
      easing: 'easeInOut',
    }),
    makeStage('s2', '主动作', 35, 75, {
      emotion: 'gentle',
      handSide: 'right',
      handPose: 'wave',
      handStrength: 0.65,
      headX: 0,
      headY: -11,
      headZ: 9,
      bodyY: -3,
      bodyZ: 4,
      symbolType: 'flower',
      symbolPos: 'side',
      easing: 'easeInOut',
    }),
    makeStage('s3', '收尾', 75, 100, {
      emotion: 'gentle',
      handSide: 'both',
      handPose: 'down',
      handStrength: 0.2,
      symbolType: null,
      easing: 'easeInOut',
    }),
  ],
};

export function cloneStoryboardStages(
  stages: ReadonlyArray<MotionStoryboardStage>
): MotionStoryboardStage[] {
  return stages.map((s) => ({ ...s }));
}

const DEFAULT_STAGE_LABELS = ['起势', '主动作', '转折', '收尾'];
const MIN_STAGE_SPAN_PCT = 10;

export function normalizeStoryboardStages(
  rawStages: ReadonlyArray<MotionStoryboardStage>
): MotionStoryboardStage[] {
  const sliced = rawStages.slice(0, 4);
  while (sliced.length < 2) {
    sliced.push(
      makeStage(
        `s${sliced.length + 1}`,
        DEFAULT_STAGE_LABELS[sliced.length] ?? `阶段 ${sliced.length + 1}`,
        sliced.length === 0 ? 0 : 50,
        100,
        {}
      )
    );
  }
  const count = sliced.length;
  const out: MotionStoryboardStage[] = [];
  let cursor = 0;

  for (let i = 0; i < count; i++) {
    const raw = sliced[i];
    const remainingStages = count - 1 - i;
    const maxEnd = 100 - remainingStages * MIN_STAGE_SPAN_PCT;
    const minEnd = cursor + MIN_STAGE_SPAN_PCT;
    const rawEnd =
      i === count - 1
        ? 100
        : Math.round(
            clampNum(
              Number.isFinite(raw.endPct) ? raw.endPct : cursor + Math.floor((100 - cursor) / (remainingStages + 1)),
              minEnd,
              maxEnd
            )
          );

    const validEasing: MotionEasingType =
      raw.easing === 'easeOut' || raw.easing === 'easeOutBack'
        ? raw.easing
        : 'easeInOut';
    const validHandSide: MotionStoryboardHandSide =
      raw.handSide === 'left' || raw.handSide === 'right' || raw.handSide === 'both'
        ? raw.handSide
        : 'none';

    out.push({
      id: raw.id || `s${i + 1}`,
      label:
        (typeof raw.label === 'string' && raw.label.trim()) ||
        (i === 0
          ? '起势'
          : i === count - 1
            ? '收尾'
            : i === 1
              ? '主动作'
              : '转折'),
      startPct: cursor,
      endPct: rawEnd,
      emotion: raw.emotion || 'neutral',
      handSide: validHandSide,
      handPose: raw.handPose || 'down',
      handStrength: round2(clampNum(raw.handStrength ?? 0.85, 0, 1)),
      headX: round1(clampNum(raw.headX ?? 0, -28, 28)),
      headY: round1(clampNum(raw.headY ?? 0, -28, 28)),
      headZ: round1(clampNum(raw.headZ ?? 0, -28, 28)),
      bodyX: round1(clampNum(raw.bodyX ?? 0, -14, 14)),
      bodyY: round1(clampNum(raw.bodyY ?? 0, -14, 14)),
      bodyZ: round1(clampNum(raw.bodyZ ?? 0, -14, 14)),
      eyeBallX: round2(clampNum(raw.eyeBallX ?? 0, -1, 1)),
      eyeBallY: round2(clampNum(raw.eyeBallY ?? 0, -1, 1)),
      earTail: round2(clampNum(raw.earTail ?? 0, -1, 1)),
      breath: round2(clampNum(raw.breath ?? 0.5, 0, 1)),
      offsetY: Math.round(clampNum(raw.offsetY ?? 0, -0.04, 0.03) * 1000) / 1000,
      offsetRot: round1(clampNum(raw.offsetRot ?? 0, -3, 3)),
      symbolType: raw.symbolType ?? null,
      symbolPos:
        raw.symbolPos === 'forehead' || raw.symbolPos === 'cheek'
          ? raw.symbolPos
          : 'side',
      easing: validEasing,
      spriteState:
        raw.spriteState &&
        (PAPER_SPRITE_STATE_LIST as readonly string[]).includes(raw.spriteState)
          ? raw.spriteState
          : null,
      tempPropId:
        raw.tempPropId &&
        (PAPER_DOLL_PROP_IDS as readonly string[]).includes(raw.tempPropId)
          ? raw.tempPropId
          : null,
    });

    cursor = rawEnd;
  }

  return out;
}

/**
 * Returns a deterministic scrub progress (0 ~ 1) inside a given stage where the stage's
 * interpolated target pose is fully reached (`k = 1.0`) and within the active envelope.
 */
export function getStagePreviewProgress(
  stage: Pick<MotionStoryboardStage, 'startPct' | 'endPct'>
): number {
  const start = clampNum(stage.startPct / 100, 0, 1);
  const end = clampNum(stage.endPct / 100, start + 0.05, 1);
  const target = start + (end - start) * 0.72;
  return Math.round(clampNum(target, 0.08, 0.94) * 1000) / 1000;
}

/**
 * Finds the active stage index (0 .. stages.length - 1) for a given progress (0 .. 1).
 */
export function findStageIndexAtProgress(
  stages: ReadonlyArray<Pick<MotionStoryboardStage, 'startPct' | 'endPct'>>,
  progress01: number
): number {
  if (stages.length === 0) return 0;
  const pct = clampNum(progress01, 0, 1) * 100;
  for (let i = 0; i < stages.length; i++) {
    const s = stages[i];
    if (i === stages.length - 1 || pct < s.endPct) {
      return i;
    }
  }
  return stages.length - 1;
}

/**
 * Deterministically compiles 2~4 visual storyboard stages into clean, human-readable
 * ctx Engine JS code using ctx.lerp(prev, next, ctx[easing](localProgress)) so adjacent
 * stages transition smoothly without any sudden frame teleportation.
 */
export function compileStagesToCtxCode(
  rawStages: ReadonlyArray<MotionStoryboardStage>,
  displayMode: MotionDisplayMode = 'live2d'
): string {
  const stages = normalizeStoryboardStages(rawStages);
  const lines: string[] = [
    `// 可视化分镜自动编译脚本（共 ${stages.length} 个阶段 · 可切至「JS 代码」继续精修）`,
  ];

  const neutralStage: MotionStoryboardStage = makeStage('neutral', '待机', 0, 0, {});

  for (let i = 0; i < stages.length; i++) {
    const curr = stages[i];
    const prev = i === 0 ? neutralStage : stages[i - 1];
    const startFrac = round2(curr.startPct / 100);
    const endFrac = round2(curr.endPct / 100);
    const spanFrac = Math.max(0.05, round2(endFrac - startFrac));
    // Reach full target pose at 70% of the stage span so the remaining 30% holds cleanly
    const rampSpan = Math.max(0.04, Math.round(spanFrac * 0.7 * 1000) / 1000);

    const header =
      i === 0
        ? `if (progress < ${endFrac}) {`
        : i < stages.length - 1
          ? `} else if (progress < ${endFrac}) {`
          : `} else {`;
    lines.push(header);
    lines.push(
      `  // 阶段 ${i + 1}：${curr.label} (${curr.startPct}% ~ ${curr.endPct}%)`
    );
    lines.push(
      `  const localP = ctx.clamp((progress - ${startFrac}) / ${rampSpan}, 0, 1);`
    );
    lines.push(`  const k = ctx.${curr.easing}(localP);`);
    lines.push(`  ctx.setEmotion('${curr.emotion}');`);

    if (displayMode === 'live2d') {
      if (curr.handSide !== 'none') {
        const prevStrength =
          prev.handSide === curr.handSide && prev.handPose === curr.handPose
            ? prev.handStrength
            : 0.15;
        lines.push(
          `  ctx.setHand('${curr.handSide}', '${curr.handPose}', ctx.lerp(${prevStrength}, ${curr.handStrength}, k));`
        );
      } else if (prev.handSide !== 'none') {
        lines.push(`  ctx.setHand('both', 'down', ctx.lerp(0.35, 0.15, k));`);
      }
    }

    if (displayMode !== 'paper2d') {
      lines.push(
        `  ctx.setHead({ x: ctx.lerp(${prev.headX}, ${curr.headX}, k), y: ctx.lerp(${prev.headY}, ${curr.headY}, k), z: ctx.lerp(${prev.headZ}, ${curr.headZ}, k) });`
      );
      lines.push(
        `  ctx.setBody({ x: ctx.lerp(${prev.bodyX}, ${curr.bodyX}, k), y: ctx.lerp(${prev.bodyY}, ${curr.bodyY}, k), z: ctx.lerp(${prev.bodyZ}, ${curr.bodyZ}, k) });`
      );
    }

    if (
      displayMode === 'live2d' &&
      (prev.eyeBallX !== 0 ||
        prev.eyeBallY !== 0 ||
        curr.eyeBallX !== 0 ||
        curr.eyeBallY !== 0)
    ) {
      lines.push(
        `  ctx.setEyeBall(ctx.lerp(${prev.eyeBallX}, ${curr.eyeBallX}, k), ctx.lerp(${prev.eyeBallY}, ${curr.eyeBallY}, k));`
      );
    }

    if (displayMode === 'live2d' && (prev.earTail !== 0 || curr.earTail !== 0)) {
      lines.push(
        `  ctx.setEarTail(ctx.lerp(${prev.earTail}, ${curr.earTail}, k));`
      );
    }

    if (displayMode === 'live2d' && (prev.breath !== 0.5 || curr.breath !== 0.5)) {
      lines.push(
        `  ctx.setBreath(ctx.lerp(${prev.breath}, ${curr.breath}, k));`
      );
    }

    if (
      displayMode === 'paper2d' ||
      prev.offsetY !== 0 ||
      prev.offsetRot !== 0 ||
      curr.offsetY !== 0 ||
      curr.offsetRot !== 0
    ) {
      lines.push(
        `  ctx.setOffset({ y: ctx.lerp(${prev.offsetY}, ${curr.offsetY}, k), rot: ctx.lerp(${prev.offsetRot}, ${curr.offsetRot}, k) });`
      );
    }

    if (curr.symbolType) {
      lines.push(`  ctx.setSymbol('${curr.symbolType}', '${curr.symbolPos}');`);
    } else {
      lines.push(`  ctx.setSymbol(null);`);
    }

    if (displayMode === 'paper2d' && curr.tempPropId) {
      lines.push(`  ctx.setProp('${curr.tempPropId}', true);`);
    }
  }

  lines.push('}');
  return lines.join('\n');
}

// ============================================================================
// Static Security Guard + Sandbox Compilation + Dry Run Validation
// ============================================================================

const FORBIDDEN_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  { re: /\bwindow\b/, reason: '禁止访问 window 全局对象' },
  { re: /\bdocument\b/, reason: '禁止访问 document DOM 对象' },
  { re: /\bglobalThis\b|\bself\b/, reason: '禁止访问全局上下文对象' },
  { re: /\bfetch\b|\bXMLHttpRequest\b|\bWebSocket\b/, reason: '禁止在动作脚本中发起网络请求' },
  { re: /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bcookie\b/, reason: '禁止访问浏览器存储或 Cookie' },
  { re: /\beval\b|\bFunction\b/, reason: '禁止嵌套使用 eval 或 Function 构造器' },
  { re: /\bimport\s*\(/, reason: '禁止动态 import' },
  { re: /__proto__|\bprototype\b|\bconstructor\b/, reason: '禁止访问原型链或 constructor 属性' },
  { re: /\bwhile\s*\(\s*(?:true|1)\s*\)/, reason: '检测到潜在死循环 while(true)，已拦截以防卡死页面' },
  { re: /\bfor\s*\(\s*;\s*;\s*\)/, reason: '检测到潜在死循环 for(;;)，已拦截以防卡死页面' },
  { re: /\bsetTimeout\b|\bsetInterval\b|\brequestAnimationFrame\b/, reason: '请直接基于 t / duration / progress 编写每帧逻辑，无需手动开启定时器' },
];

const VALID_EMOTIONS = new Set<MotionEmotionType>([
  'happy',
  'gentle',
  'shy',
  'angry',
  'cold',
  'neutral',
]);

const VALID_HAND_SIDES = new Set<MotionHandSide>(['left', 'right', 'both']);

const VALID_HAND_POSES = new Set<MotionHandPose>([
  'clap',
  'coverMouth',
  'pat',
  'clasp',
  'wave',
  'fold',
  'fist',
  'raise',
  'down',
]);

const VALID_SYMBOLS = new Set<MotionSymbolType>([
  'anger',
  'sweat',
  'blush',
  'heart',
  'flower',
  'sparkle',
  'note',
  'laugh',
  'steam',
  'dots',
  'alert',
]);

const VALID_SYMBOL_POS = new Set<MotionSymbolPos>(['forehead', 'cheek', 'side']);

function stripCodeCommentsForSecurityCheck(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ');
}

export function stripMarkdownCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:javascript|js|ts|typescript)?\s*\n?([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  return trimmed
    .replace(/^```(?:javascript|js|ts|typescript)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
}

function easeInOutQuad(p: number): number {
  const x = clampNum(p, 0, 1);
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
}

function easeOutCubicSafe(p: number): number {
  const x = clampNum(p, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

function easeOutBackSafe(p: number): number {
  const x = clampNum(p, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function safeFinite(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function mapHandPoseToNorm(pose: MotionHandPose, strength: number): { arm: number; hand: number } {
  const s = clampNum(safeFinite(strength, 0.85), 0, 1);
  switch (pose) {
    case 'clap':
      return { arm: 0.92 * s, hand: 0.92 * s };
    case 'coverMouth':
      return { arm: 0.94 * s, hand: 0.88 * s };
    case 'pat':
      return { arm: 0.90 * s, hand: 0.86 * s };
    case 'clasp':
      return { arm: 0.86 * s, hand: 0.84 * s };
    case 'wave':
      return { arm: 0.92 * s, hand: 0.94 * s };
    case 'raise':
      return { arm: 0.95 * s, hand: 0.90 * s };
    case 'fold':
      return { arm: -0.90 * s, hand: 0.82 * s };
    case 'fist':
      return { arm: -0.86 * s, hand: 0.95 * s };
    case 'down':
      return { arm: -0.84 * s, hand: -0.80 * s };
  }
}

function createFrameCollector(progress: number): {
  ctx: MotionScriptCtx;
  buildFrame: () => MotionScriptFrame;
} {
  const p = clampNum(safeFinite(progress, 0), 0, 1);
  // Smooth attack/release envelope so scripts cleanly blend in & out of idle
  const attack = easeInOutQuad(clampNum(p / 0.12, 0, 1));
  const release = p <= 0.84 ? 1 : 1 - easeInOutQuad((p - 0.84) / 0.16);
  const envelope = clampNum(attack * release, 0, 1);

  const head = { x: 0, y: 0, z: 0 };
  const body = { x: 0, y: 0, z: 0 };
  let eyeBall: { x: number; y: number } | null = null;
  let emotion: MotionEmotionType = 'neutral';
  let armL = 0;
  let armR = 0;
  let handL = 0;
  let handR = 0;
  let hasHandCommand = false;
  let earTail: number | null = null;
  let breath = 0.5;
  let offsetY = 0;
  let offsetRotRad = 0;
  let symbol: MotionSymbolState | null = null;
  let spriteState: PaperSpriteState | null = null;
  const propOverrides: Partial<Record<PaperDollPropId, boolean>> = {};
  const rawParams: Record<string, number> = {};

  const ctx: MotionScriptCtx = {
    setHead(angles) {
      if (!angles || typeof angles !== 'object') return;
      if (angles.x !== undefined) head.x = clampNum(safeFinite(angles.x, 0), -32, 32);
      if (angles.y !== undefined) head.y = clampNum(safeFinite(angles.y, 0), -30, 30);
      if (angles.z !== undefined) head.z = clampNum(safeFinite(angles.z, 0), -30, 30);
    },
    setBody(angles) {
      if (!angles || typeof angles !== 'object') return;
      if (angles.x !== undefined) body.x = clampNum(safeFinite(angles.x, 0), -24, 24);
      if (angles.y !== undefined) body.y = clampNum(safeFinite(angles.y, 0), -20, 20);
      if (angles.z !== undefined) body.z = clampNum(safeFinite(angles.z, 0), -20, 20);
    },
    setEyeBall(x, y) {
      eyeBall = {
        x: clampNum(safeFinite(x, 0), -1, 1),
        y: clampNum(safeFinite(y, 0), -1, 1),
      };
    },
    setEmotion(type) {
      if (typeof type !== 'string') return;
      const norm = type.trim().toLowerCase() as MotionEmotionType;
      if (VALID_EMOTIONS.has(norm)) {
        emotion = norm;
      }
    },
    setHand(side, pose, strength = 0.85) {
      if (typeof side !== 'string' || typeof pose !== 'string') return;
      const normSide = side.trim().toLowerCase() as MotionHandSide;
      const rawPose = pose.trim();
      const normPose = (
        rawPose.toLowerCase() === 'covermouth' ? 'coverMouth' : rawPose.toLowerCase()
      ) as MotionHandPose;
      if (
        !VALID_HAND_SIDES.has(normSide) ||
        !VALID_HAND_POSES.has(normPose)
      ) {
        return;
      }
      const mapped = mapHandPoseToNorm(normPose, strength);
      hasHandCommand = true;
      if (normSide === 'left' || normSide === 'both') {
        armL = mapped.arm;
        handL = mapped.hand;
      }
      if (normSide === 'right' || normSide === 'both') {
        armR = mapped.arm;
        handR = mapped.hand;
      }
    },
    setEarTail(value) {
      earTail = clampNum(safeFinite(value, 0), -1, 1);
    },
    setBreath(value) {
      breath = clampNum(safeFinite(value, 0.5), 0, 1);
    },
    setOffset(offset) {
      if (!offset || typeof offset !== 'object') return;
      if (offset.y !== undefined) {
        const rawY = safeFinite(offset.y, 0);
        // Support both normalized fraction (-0.06..0.04) and pixel-like numbers gracefully
        const normalizedY = Math.abs(rawY) > 1 ? rawY / 240 : rawY;
        offsetY = clampNum(normalizedY, -0.05, 0.032);
      }
      if (offset.rot !== undefined) {
        const rawRot = safeFinite(offset.rot, 0);
        // Treat values > 0.25 in magnitude as degrees, smaller as radians, then clamp gently
        const rad = Math.abs(rawRot) > 0.25 ? (rawRot * Math.PI) / 180 : rawRot;
        offsetRotRad = clampNum(rad, -0.07, 0.07);
      }
    },
    setSymbol(type, pos) {
      if (type === null || type === undefined) {
        symbol = null;
        return;
      }
      if (typeof type !== 'string' || !type.trim()) {
        symbol = null;
        return;
      }
      const emojiAliasMap: Record<string, MotionSymbolType> = {
        '💢': 'anger',
        '💧': 'sweat',
        '❤️': 'heart',
        '♥': 'heart',
        '♡': 'heart',
        '🌸': 'flower',
        '✿': 'flower',
        '✨': 'sparkle',
        '✦': 'sparkle',
        '🎵': 'note',
        '♪': 'note',
        '///': 'blush',
        '💨': 'steam',
        '...': 'dots',
        '…': 'dots',
        '!?': 'alert',
        '！？': 'alert',
      };
      const rawType = type.trim();
      const mappedType = (
        emojiAliasMap[rawType] ?? rawType.toLowerCase()
      ) as MotionSymbolType;
      if (VALID_SYMBOLS.has(mappedType)) {
        const defaultPos: MotionSymbolPos =
          mappedType === 'anger' || mappedType === 'sweat'
            ? 'forehead'
            : mappedType === 'blush'
            ? 'cheek'
            : 'side';
        const rawPos = typeof pos === 'string' ? pos.trim().toLowerCase() : '';
        const safePos: MotionSymbolPos = VALID_SYMBOL_POS.has(rawPos as MotionSymbolPos)
          ? (rawPos as MotionSymbolPos)
          : defaultPos;
        symbol = { type: mappedType, pos: safePos };
      }
    },
    setSprite() {
      // Legacy no-op: single-sprite 2D mode
    },
    setProp(propId, visible = true) {
      if (typeof propId !== 'string') return;
      const trimmed = propId.trim() as PaperDollPropId;
      if ((PAPER_DOLL_PROP_IDS as readonly string[]).includes(trimmed)) {
        propOverrides[trimmed] = Boolean(visible);
      }
    },
    setParam(paramId, value) {
      if (typeof paramId !== 'string' || !paramId.trim() || paramId.length > 64) return;
      const v = safeFinite(value, NaN);
      if (!Number.isFinite(v)) return;
      rawParams[paramId.trim()] = v;
    },
    clamp(v, min, max) {
      return clampNum(safeFinite(v, 0), safeFinite(min, -Infinity), safeFinite(max, Infinity));
    },
    lerp(a, b, ratio) {
      const aNum = safeFinite(a, 0);
      const bNum = safeFinite(b, 0);
      const r = safeFinite(ratio, 0);
      return aNum + (bNum - aNum) * r;
    },
    easeInOut: easeInOutQuad,
    easeOut: easeOutCubicSafe,
    easeOutBack: easeOutBackSafe,
  };

  return {
    ctx,
    buildFrame: () => ({
      head,
      body,
      eyeBall,
      emotion,
      armL: clampNum(armL, -1, 1),
      armR: clampNum(armR, -1, 1),
      handL: clampNum(handL, -1, 1),
      handR: clampNum(handR, -1, 1),
      hasHandCommand,
      earTail,
      breath,
      offsetY,
      offsetRotRad,
      symbol,
      spriteState,
      propOverrides,
      rawParams,
      envelope,
    }),
  };
}

export interface CompileMotionResult {
  ok: true;
  fn: CompiledMotionFn;
  cleanedCode: string;
}

export interface CompileMotionError {
  ok: false;
  error: string;
}

const compiledCache = new Map<string, CompiledMotionFn>();

export function compileAndValidateMotionScript(
  rawCode: string
): CompileMotionResult | CompileMotionError {
  const cleanedCode = stripMarkdownCodeFences(rawCode);
  if (!cleanedCode) {
    return { ok: false, error: '动作脚本不能为空，请编写代码或点击「AI 按提示词生成代码」。' };
  }
  if (cleanedCode.length > 16000) {
    return { ok: false, error: '脚本长度超过上限（16,000 字符），请精简代码后再保存。' };
  }

  // 1. Static security inspection (ignoring comments)
  const stripped = stripCodeCommentsForSecurityCheck(cleanedCode);
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.re.test(stripped)) {
      return { ok: false, error: `安全校验未通过：${rule.reason}。` };
    }
  }

  // 2. Compile with strict mode via new Function
  let compiled: CompiledMotionFn;
  try {
    compiled = new Function(
      't',
      'duration',
      'progress',
      'ctx',
      `"use strict";\n${cleanedCode}`
    ) as CompiledMotionFn;
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: `JS 语法错误：${detail}`,
    };
  }

  // 3. Dry Run across 5 points [0, 0.2, 0.5, 0.8, 1] so all if/else stages are validated
  const testPoints = [0, 0.2, 0.5, 0.8, 1];
  const duration = DEFAULT_MOTION_DURATION_SEC;
  for (const prog of testPoints) {
    const collector = createFrameCollector(prog);
    try {
      compiled(prog * duration, duration, prog, collector.ctx);
      collector.buildFrame();
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        error: `干跑测试失败（progress=${prog}）：${detail}`,
      };
    }
  }

  return { ok: true, fn: compiled, cleanedCode };
}

export function getOrCompileMotionScript(
  rawCode: string
): CompileMotionResult | CompileMotionError {
  const cleaned = stripMarkdownCodeFences(rawCode);
  const cached = compiledCache.get(cleaned);
  if (cached) {
    return { ok: true, fn: cached, cleanedCode: cleaned };
  }
  const res = compileAndValidateMotionScript(cleaned);
  if (res.ok) {
    if (compiledCache.size > 48) {
      const firstKey = compiledCache.keys().next().value;
      if (firstKey) compiledCache.delete(firstKey);
    }
    compiledCache.set(res.cleanedCode, res.fn);
  }
  return res;
}

export function evaluateMotionScriptFrame(
  fn: CompiledMotionFn,
  t: number,
  duration: number,
  progress: number
): { ok: true; frame: MotionScriptFrame } | { ok: false; error: string } {
  const safeDur = Math.max(0.2, safeFinite(duration, DEFAULT_MOTION_DURATION_SEC));
  const safeProg = clampNum(safeFinite(progress, 0), 0, 1);
  const safeT = clampNum(safeFinite(t, safeProg * safeDur), 0, safeDur);
  const collector = createFrameCollector(safeProg);
  try {
    fn(safeT, safeDur, safeProg, collector.ctx);
    return { ok: true, frame: collector.buildFrame() };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: `动作脚本运行期异常，已自动熔断回退待机：${detail}`,
    };
  }
}

// ============================================================================
// Convert Evaluated MotionScriptFrame -> Live2dEvaluatedPose
// ============================================================================

function mapEmotionToExpressionValues(
  emotion: MotionEmotionType,
  hasEyeSmile: boolean
): {
  id: BigExpressionId;
  eyeSmile: number;
  eyeOpen: number | null;
  browY: number;
  browAngle: number;
  mouthForm: number;
  mouthOpenY: number;
  cheek: number;
} {
  switch (emotion) {
    case 'happy':
      return {
        id: 'bigLaugh',
        eyeSmile: 1.0,
        eyeOpen: hasEyeSmile ? null : 0.22,
        browY: 0.56,
        browAngle: 0.28,
        mouthForm: 1.0,
        mouthOpenY: 0.72,
        cheek: 0.8,
      };
    case 'gentle':
      return {
        id: 'gentleSmile',
        eyeSmile: 0.85,
        eyeOpen: hasEyeSmile ? null : 0.44,
        browY: 0.35,
        browAngle: 0.48,
        mouthForm: 0.8,
        mouthOpenY: 0,
        cheek: 0.48,
      };
    case 'shy':
      return {
        id: 'shyBlush',
        eyeSmile: 0.2,
        eyeOpen: 0.92,
        browY: -0.2,
        browAngle: 0.42,
        mouthForm: 0.18,
        mouthOpenY: 0.06,
        cheek: 1.0,
      };
    case 'angry':
      return {
        id: 'puffyAngry',
        eyeSmile: 0,
        eyeOpen: 1.0,
        browY: -1.0,
        browAngle: -0.9,
        mouthForm: -1.0,
        mouthOpenY: 0.22,
        cheek: 0.85,
      };
    case 'cold':
      return {
        id: 'coldHalfLidded',
        eyeSmile: 0,
        eyeOpen: 0.4,
        browY: -0.85,
        browAngle: -0.55,
        mouthForm: -0.8,
        mouthOpenY: 0,
        cheek: 0,
      };
    case 'neutral':
    default:
      return {
        id: 'gentleSmile',
        eyeSmile: 0,
        eyeOpen: null,
        browY: 0,
        browAngle: 0,
        mouthForm: 0,
        mouthOpenY: 0,
        cheek: 0,
      };
  }
}

export interface ConvertedLive2dScriptPose {
  pose: Live2dEvaluatedPose;
  /** Signed vertical offset fraction (negative = slight lift, positive = sink); renderer enforces >=6% top headroom */
  signedOffsetYFrac: number;
  symbol: MotionSymbolState | null;
  rawParams: Record<string, number>;
}

export function convertMotionFrameToLive2dPose(
  frame: MotionScriptFrame,
  options: {
    hasArms: boolean;
    hasEyeSmile: boolean;
    amplitudeScale?: number;
    randomness?: ReactionMicroRandomness;
    progress: number;
  }
): ConvertedLive2dScriptPose {
  const amp = clampNum(options.amplitudeScale ?? 1, 0.85, 1.12);
  const tiltScale = clampNum(options.randomness?.headTiltScale ?? 1, 0.9, 1.1);
  const noArmBoost = options.hasArms ? 1.0 : 1.2;
  const w = frame.envelope;
  const p = clampNum(options.progress, 0, 1);

  const stage: Live2dEvaluatedPose['stage'] =
    p < 0.16 ? 'windup' : p < 0.64 ? 'gesture' : p < 0.82 ? 'hold' : 'return';

  const exprBase = mapEmotionToExpressionValues(frame.emotion, options.hasEyeSmile);
  const exprWeight = frame.emotion === 'neutral' ? 0 : w;

  const signedOffsetYFrac = frame.offsetY * w;
  const pressRatio = Math.max(0, signedOffsetYFrac);
  const scaleY = clampNum(1 - pressRatio * 0.85, 0.975, 1.02);
  const scaleX = clampNum(1 + pressRatio * 0.65, 0.98, 1.02);

  const pose: Live2dEvaluatedPose = {
    stage,
    headBody: {
      angleX: frame.head.x * amp * w,
      angleY: frame.head.y * amp * w,
      angleZ: frame.head.z * tiltScale * amp * w,
      bodyAngleX: frame.body.x * noArmBoost * w,
      bodyAngleY: frame.body.y * noArmBoost * w,
      bodyAngleZ: frame.body.z * noArmBoost * w,
      breath: frame.breath,
      weight: w,
    },
    expression: {
      id: exprBase.id,
      weight: exprWeight,
      eyeSmile: exprBase.eyeSmile,
      eyeOpen: exprBase.eyeOpen,
      browY: exprBase.browY,
      browAngle: exprBase.browAngle,
      mouthForm: exprBase.mouthForm,
      mouthOpenY: exprBase.mouthOpenY,
      cheek: exprBase.cheek,
      eyeBallX: frame.eyeBall ? frame.eyeBall.x : null,
      eyeBallY: frame.eyeBall ? frame.eyeBall.y : null,
    },
    limbs: {
      armL: frame.armL,
      armR: frame.armR,
      handL: frame.handL,
      handR: frame.handR,
      accessory: frame.earTail ?? 0,
      weight: frame.hasHandCommand || frame.earTail !== null ? w : 0,
    },
    container: {
      offsetX: 0,
      offsetYFrac: Math.max(0, signedOffsetYFrac),
      scaleX,
      scaleY,
      rotation: clampNum(frame.offsetRotRad * w, -0.055, 0.055),
    },
  };

  return {
    pose,
    signedOffsetYFrac,
    symbol: w > 0.08 ? frame.symbol : null,
    rawParams: frame.rawParams,
  };
}

// ============================================================================
// Persistence (localStorage: companion_motion_lab_scripts_v1) + Live Sync
// ============================================================================

const VALID_TEMPLATES = new Set<MotionTemplateId>([
  'auto',
  'laugh',
  'comfort',
  'tsundere',
  'strict',
]);
const VALID_TRIGGERS = new Set<MotionTriggerType>(['correct', 'wrong']);

function isValidSlotKey(key: string): key is MotionSlotKey {
  const parts = key.split('_');
  if (parts.length !== 2) return false;
  return (
    VALID_TEMPLATES.has(parts[0] as MotionTemplateId) &&
    VALID_TRIGGERS.has(parts[1] as MotionTriggerType)
  );
}

function parseStoredStages(raw: unknown): MotionStoryboardStage[] | undefined {
  if (!Array.isArray(raw) || raw.length < 2) return undefined;
  const validItems = raw.filter(
    (item): item is MotionStoryboardStage =>
      Boolean(item && typeof item === 'object')
  );
  if (validItems.length < 2) return undefined;
  return normalizeStoryboardStages(validItems);
}

export function loadCustomMotionScripts(): MotionScriptStoreMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MOTION_SCRIPTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: MotionScriptStoreMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!isValidSlotKey(k) || !v || typeof v !== 'object') continue;
      const rec = v as Record<string, unknown>;
      if (typeof rec.code !== 'string' || !rec.code.trim()) continue;
      const parsedStages = parseStoredStages(rec.stages);
      out[k] = {
        prompt: typeof rec.prompt === 'string' ? rec.prompt : BUILTIN_MOTION_PROMPTS[k],
        code: rec.code,
        ...(parsedStages ? { stages: parsedStages } : {}),
        updatedAt: typeof rec.updatedAt === 'number' ? rec.updatedAt : Date.now(),
      };
    }
    return out;
  } catch {
    return {};
  }
}

function writeCustomMotionScripts(map: MotionScriptStoreMap): void {
  if (typeof window === 'undefined') return;
  try {
    if (Object.keys(map).length === 0) {
      window.localStorage.removeItem(MOTION_SCRIPTS_STORAGE_KEY);
    } else {
      window.localStorage.setItem(MOTION_SCRIPTS_STORAGE_KEY, JSON.stringify(map));
    }
    window.dispatchEvent(new CustomEvent(MOTION_SCRIPTS_UPDATED_EVENT));
  } catch {
    // Ignore quota errors
  }
}

export function getMotionSlotScript(
  templateId: MotionTemplateId,
  triggerType: MotionTriggerType,
  storeOverride?: MotionScriptStoreMap
): {
  prompt: string;
  code: string;
  stages: MotionStoryboardStage[];
  hasCustomStages: boolean;
  /** True when the slot has custom JS code that was not compiled from the stored visual stages */
  isHandwrittenCustomCode: boolean;
  isCustom: boolean;
  updatedAt: number | null;
} {
  const key = makeMotionSlotKey(templateId, triggerType);
  const store = storeOverride ?? loadCustomMotionScripts();
  const custom = store[key];
  if (custom) {
    const hasCustomStages = Boolean(custom.stages && custom.stages.length >= 2);
    const resolvedStages = hasCustomStages
      ? cloneStoryboardStages(custom.stages!)
      : cloneStoryboardStages(BUILTIN_MOTION_STAGES[key]);
    const isHandwrittenCustomCode =
      !hasCustomStages ||
      custom.code.trim() !== compileStagesToCtxCode(resolvedStages).trim();
    return {
      prompt: custom.prompt,
      code: custom.code,
      stages: resolvedStages,
      hasCustomStages,
      isHandwrittenCustomCode,
      isCustom: true,
      updatedAt: custom.updatedAt,
    };
  }
  return {
    prompt: BUILTIN_MOTION_PROMPTS[key],
    code: BUILTIN_MOTION_SCRIPTS[key],
    stages: cloneStoryboardStages(BUILTIN_MOTION_STAGES[key]),
    hasCustomStages: false,
    isHandwrittenCustomCode: false,
    isCustom: false,
    updatedAt: null,
  };
}

export function saveCustomMotionScript(
  templateId: MotionTemplateId,
  triggerType: MotionTriggerType,
  payload: {
    prompt: string;
    code: string;
    stages?: MotionStoryboardStage[];
  }
): { ok: true; store: MotionScriptStoreMap } | { ok: false; error: string } {
  const compiled = compileAndValidateMotionScript(payload.code);
  if (!compiled.ok) {
    return compiled;
  }
  const key = makeMotionSlotKey(templateId, triggerType);
  const normalizedStages = payload.stages
    ? normalizeStoryboardStages(payload.stages)
    : undefined;
  const next: MotionScriptStoreMap = {
    ...loadCustomMotionScripts(),
    [key]: {
      prompt: payload.prompt.trim() || BUILTIN_MOTION_PROMPTS[key],
      code: compiled.cleanedCode,
      ...(normalizedStages ? { stages: normalizedStages } : {}),
      updatedAt: Date.now(),
    },
  };
  writeCustomMotionScripts(next);
  return { ok: true, store: next };
}

export function resetCustomMotionScript(
  templateId: MotionTemplateId,
  triggerType: MotionTriggerType
): MotionScriptStoreMap {
  const key = makeMotionSlotKey(templateId, triggerType);
  const next = { ...loadCustomMotionScripts() };
  delete next[key];
  writeCustomMotionScripts(next);
  return next;
}

export function exportAllCustomMotionScriptsJson(): string {
  const store = loadCustomMotionScripts();
  return JSON.stringify(
    {
      schema: 'companion_motion_lab_scripts_v1',
      exportedAt: new Date().toISOString(),
      scripts: store,
    },
    null,
    2
  );
}

export function importAllCustomMotionScriptsJson(
  rawJson: string
): {
  ok: true;
  importedCount: number;
  skippedCount: number;
  store: MotionScriptStoreMap;
} | {
  ok: false;
  error: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'JSON 格式解析失败，请确认导入的是动作工坊导出的备份文件。' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'JSON 内容结构无效。' };
  }

  const obj = parsed as Record<string, unknown>;
  const rawScripts =
    obj.scripts && typeof obj.scripts === 'object'
      ? (obj.scripts as Record<string, unknown>)
      : obj;

  const next = { ...loadCustomMotionScripts() };
  let importedCount = 0;
  let skippedCount = 0;

  for (const [key, val] of Object.entries(rawScripts)) {
    if (!isValidSlotKey(key) || !val || typeof val !== 'object') continue;
    const entry = val as Record<string, unknown>;
    if (typeof entry.code !== 'string') {
      skippedCount += 1;
      continue;
    }
    const validation = compileAndValidateMotionScript(entry.code);
    if (!validation.ok) {
      skippedCount += 1;
      continue;
    }
    const parsedStages = parseStoredStages(entry.stages);
    next[key] = {
      prompt:
        typeof entry.prompt === 'string' && entry.prompt.trim()
          ? entry.prompt.trim()
          : BUILTIN_MOTION_PROMPTS[key],
      code: validation.cleanedCode,
      ...(parsedStages ? { stages: parsedStages } : {}),
      updatedAt: Date.now(),
    };
    importedCount += 1;
  }

  if (importedCount === 0) {
    return {
      ok: false,
      error:
        skippedCount > 0
          ? `导入文件中 ${skippedCount} 条脚本未通过安全或语法校验，未修改现有配置。`
          : '未在 JSON 中找到有效的动作脚本槽位。',
    };
  }

  writeCustomMotionScripts(next);
  return { ok: true, importedCount, skippedCount, store: next };
}

/**
 * Resolves the active executable motion script for a character & reaction trigger:
 * - When `requestedStyle === 'auto'`:
 *   - If user has customized `auto_correct` / `auto_wrong`, use that independent `auto` slot!
 *   - Otherwise, resolve the character's persona-matched template (`laugh` | `comfort` | `tsundere` | `strict`)
 *     and use its custom script (if customized) or its built-in JS script.
 * - When an explicit template (`laugh` | `comfort` | `tsundere` | `strict`) is selected:
 *   - Use its custom script (if customized) or its built-in JS script.
 */
export function resolveActiveMotionScript(
  character: Pick<
    CharacterCard,
    'name' | 'title' | 'systemPrompt' | 'greeting' | 'wrongReactionStyle'
  >,
  triggerType: MotionTriggerType,
  styleOverride?: WrongReactionStyle
): {
  slotKey: MotionSlotKey;
  effectiveTemplate: Live2dTemplateId | 'auto';
  amplitudeScale: number;
  code: string;
  isCustom: boolean;
} {
  const store = loadCustomMotionScripts();
  const profile = resolveLive2dChoreographyProfile(character, styleOverride);
  const requestedStyle = profile.requestedStyle;

  if (requestedStyle === 'auto') {
    const autoKey = makeMotionSlotKey('auto', triggerType);
    const customAuto = store[autoKey];
    if (customAuto) {
      return {
        slotKey: autoKey,
        effectiveTemplate: 'auto',
        amplitudeScale: profile.amplitudeScale,
        code: customAuto.code,
        isCustom: true,
      };
    }
    const matchedKey = makeMotionSlotKey(profile.template, triggerType);
    const matchedCustom = store[matchedKey];
    return {
      slotKey: matchedKey,
      effectiveTemplate: profile.template,
      amplitudeScale: profile.amplitudeScale,
      code: matchedCustom ? matchedCustom.code : BUILTIN_MOTION_SCRIPTS[matchedKey],
      isCustom: Boolean(matchedCustom),
    };
  }

  const explicitKey = makeMotionSlotKey(requestedStyle, triggerType);
  const explicitCustom = store[explicitKey];
  return {
    slotKey: explicitKey,
    effectiveTemplate: requestedStyle,
    amplitudeScale: profile.amplitudeScale,
    code: explicitCustom ? explicitCustom.code : BUILTIN_MOTION_SCRIPTS[explicitKey],
    isCustom: Boolean(explicitCustom),
  };
}

import type { CharacterCard, WrongReactionStyle } from '../types/companion';

export type Live2dReactionKind = 'correct' | 'wrong' | 'pat';
export type Live2dTemplateId = 'laugh' | 'comfort' | 'tsundere' | 'strict';
export type PersonaTendency = 'energetic' | 'tsundere' | 'gentle' | 'cool';

export type BigExpressionId =
  | 'bigLaugh'
  | 'gentleSmile'
  | 'shyBlush'
  | 'puffyAngry'
  | 'coldHalfLidded';

export type LimbGroupKind = 'armL' | 'armR' | 'handL' | 'handR' | 'accessory';

export interface RawParamDescriptor {
  id: string;
  min: number;
  max: number;
  def: number;
}

export interface ScannedParamMeta extends RawParamDescriptor {
  side: 'L' | 'R' | 'C';
  group: LimbGroupKind;
  isFistLike: boolean;
  isShoulderLike: boolean;
}

export interface CategorizedLimbParams {
  armL: ScannedParamMeta[];
  armR: ScannedParamMeta[];
  handL: ScannedParamMeta[];
  handR: ScannedParamMeta[];
  accessory: ScannedParamMeta[];
  all: ScannedParamMeta[];
  hasArms: boolean;
  hasHands: boolean;
}

export interface ResolvedLive2dChoreographyProfile {
  requestedStyle: WrongReactionStyle;
  template: Live2dTemplateId;
  tendency: PersonaTendency;
  /** Subtle personality-based amplitude scaling without altering character identity */
  amplitudeScale: number;
}

export interface ReactionMicroRandomness {
  /** Head tilt multiplier strictly within [0.9, 1.1] (±10%) */
  headTiltScale: number;
  /** Emotional hold duration offset strictly within [-100, +100] ms */
  holdDeltaMs: number;
}

export interface Live2dBigExpressionValues {
  id: BigExpressionId;
  /** Overall expression blend envelope [0, 1]; returns smoothly to 0 at end of reaction */
  weight: number;
  eyeSmile: number;
  /** Target eye openness [0, 1.1]; null means keep default open / natural blink */
  eyeOpen: number | null;
  browY: number;
  browAngle: number;
  mouthForm: number;
  mouthOpenY: number;
  cheek: number;
  eyeBallX: number | null;
  eyeBallY: number | null;
}

export interface Live2dLimbTargets {
  /** Normalized targets in [-1, 1] pushed to 75%~95% of real parameter min/max */
  armL: number;
  armR: number;
  handL: number;
  handR: number;
  accessory: number;
  /** Active blend weight [0, 1] returning smoothly to 0 at idle */
  weight: number;
}

export interface Live2dHeadBodyPose {
  angleX: number;
  angleY: number;
  angleZ: number;
  bodyAngleX: number;
  bodyAngleY: number;
  bodyAngleZ: number;
  breath: number;
  weight: number;
}

export interface Live2dContainerKinematics {
  /** Always 0: strictly no horizontal sliding or camera panning */
  offsetX: 0;
  /** Strictly >= 0 (in fraction of canvas height): subtle foot-grounded micro-sink only, NEVER upward leap */
  offsetYFrac: number;
  /** Restrained scale strictly near 1.0 (no paper-cutout zoom) */
  scaleX: number;
  scaleY: number;
  /** Minimal rotation (radians) strictly restrained */
  rotation: number;
}

export interface Live2dEvaluatedPose {
  stage: 'windup' | 'gesture' | 'hold' | 'return';
  headBody: Live2dHeadBodyPose;
  expression: Live2dBigExpressionValues;
  limbs: Live2dLimbTargets;
  container: Live2dContainerKinematics;
}

export type MoodSymbolCueId =
  | 'laugh-correct'
  | 'laugh-wrong'
  | 'comfort-correct'
  | 'comfort-wrong'
  | 'tsundere-correct'
  | 'tsundere-wrong'
  | 'strict-correct'
  | 'strict-wrong'
  | 'pat';

export const ARM_PARAM_REGEX = /(?:arm|shoulder|elbow)/i;
export const HAND_PARAM_REGEX = /(?:hand|wrist|finger|fist)/i;
export const ACCESSORY_PARAM_REGEX = /(?:ear|tail|wing)/i;

const FIST_LIKE_REGEX = /(?:fist|finger|grip|clench|handchange|hand_?type|hand_?mode)/i;
const SHOULDER_LIKE_REGEX = /(?:shoulder|elbow)/i;

export function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clampNum((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function easeInOutCubic(t: number): number {
  const x = clampNum(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  const x = clampNum(t, 0, 1);
  return 1 - Math.pow(1 - x, 3);
}

/** Smooth bell pulse in [0, 1] that starts & ends at 0 with zero discontinuities */
function smoothBell(t: number): number {
  const x = clampNum(t, 0, 1);
  return 0.5 - 0.5 * Math.cos(x * Math.PI * 2);
}

/**
 * Classifies parameter handedness ('L' | 'R' | 'C') across both Cubism 4
 * (`ParamArmLA`, `ParamArmR`, `ParamHandL`, `ParamShoulderLeft`, `ParamEarL`)
 * and Cubism 2 (`PARAM_ARM_L`, `PARAM_ARM_R_A`, `PARAM_HAND_L`, etc.).
 */
export function classifyLimbSide(id: string): 'L' | 'R' | 'C' {
  // Explicit left/right words anywhere
  if (/(?:^|_|(?=[A-Z]))left(?:$|_|[0-9]|[A-Z])/i.test(id) || /Left/i.test(id)) {
    return 'L';
  }
  if (/(?:^|_|(?=[A-Z]))right(?:$|_|[0-9]|[A-Z])/i.test(id) || /Right/i.test(id)) {
    return 'R';
  }

  // Underscore-delimited L / R tokens (Cubism 2 & custom Cubism 4: PARAM_ARM_L, PARAM_ARM_L_A, Param_Hand_R_01)
  if (/(?:^|_)l(?:$|_|[0-9]|a$|b$|c$|x$|y$|z$)/i.test(id)) {
    return 'L';
  }
  if (/(?:^|_)r(?:$|_|[0-9]|a$|b$|c$|x$|y$|z$)/i.test(id)) {
    return 'R';
  }

  // Cubism 4 PascalCase right after limb keyword (e.g., ParamArmLA, ParamArmL, ParamHandR2, ParamWristL)
  if (
    /(?:arm|hand|shoulder|elbow|wrist|finger|fist|ear|wing)L(?:$|_|[0-9]|[A-C]|[X-Z])/.test(
      id
    )
  ) {
    return 'L';
  }
  if (
    /(?:arm|hand|shoulder|elbow|wrist|finger|fist|ear|wing)R(?:$|_|[0-9]|[A-C]|[X-Z])/.test(
      id
    )
  ) {
    return 'R';
  }

  // Fallback case-insensitive direct suffix after limb word (armL, handR)
  if (/(?:arm|hand|shoulder|elbow|wrist|finger|fist|ear|wing)_?l(?:$|_|[0-9]|[abcxyz]$)/i.test(id)) {
    return 'L';
  }
  if (/(?:arm|hand|shoulder|elbow|wrist|finger|fist|ear|wing)_?r(?:$|_|[0-9]|[abcxyz]$)/i.test(id)) {
    return 'R';
  }

  return 'C';
}

/**
 * Categorizes all discovered model parameters into left/right arms, left/right hands,
 * and ear/tail/wing accessories using real min/max/default bounds.
 */
export function categorizeLimbParameters(
  params: RawParamDescriptor[]
): CategorizedLimbParams {
  const armL: ScannedParamMeta[] = [];
  const armR: ScannedParamMeta[] = [];
  const handL: ScannedParamMeta[] = [];
  const handR: ScannedParamMeta[] = [];
  const accessory: ScannedParamMeta[] = [];
  const seen = new Set<string>();

  for (const raw of params) {
    if (!raw.id || seen.has(raw.id)) continue;

    const isHand = HAND_PARAM_REGEX.test(raw.id);
    const isArm = !isHand && ARM_PARAM_REGEX.test(raw.id);
    const isAcc = !isHand && !isArm && ACCESSORY_PARAM_REGEX.test(raw.id);

    if (!isHand && !isArm && !isAcc) continue;
    seen.add(raw.id);

    const safeMin = Number.isFinite(raw.min) ? raw.min : -1;
    const safeMax = Number.isFinite(raw.max) && raw.max > safeMin ? raw.max : safeMin + 2;
    const safeDef = Number.isFinite(raw.def) ? clampNum(raw.def, safeMin, safeMax) : clampNum(0, safeMin, safeMax);
    const side = classifyLimbSide(raw.id);

    let group: LimbGroupKind;
    if (isHand) {
      if (side === 'L') {
        group = 'handL';
      } else if (side === 'R') {
        group = 'handR';
      } else {
        group = handL.length <= handR.length ? 'handL' : 'handR';
      }
    } else if (isArm) {
      if (side === 'L') {
        group = 'armL';
      } else if (side === 'R') {
        group = 'armR';
      } else {
        group = armL.length <= armR.length ? 'armL' : 'armR';
      }
    } else {
      group = 'accessory';
    }

    const meta: ScannedParamMeta = {
      id: raw.id,
      min: safeMin,
      max: safeMax,
      def: safeDef,
      side,
      group,
      isFistLike: FIST_LIKE_REGEX.test(raw.id),
      isShoulderLike: SHOULDER_LIKE_REGEX.test(raw.id),
    };

    if (group === 'armL') armL.push(meta);
    else if (group === 'armR') armR.push(meta);
    else if (group === 'handL') handL.push(meta);
    else if (group === 'handR') handR.push(meta);
    else accessory.push(meta);
  }

  const all = [...armL, ...armR, ...handL, ...handR, ...accessory];
  return {
    armL,
    armR,
    handL,
    handR,
    accessory,
    all,
    hasArms: armL.length > 0 || armR.length > 0,
    hasHands: handL.length > 0 || handR.length > 0,
  };
}

/**
 * Maps a normalized gesture intensity `targetNorm` in [-1, 1] onto the parameter's
 * real [min, max] range relative to its default value so gestures reaching 0.75~0.95
 * visibly drive arms/hands across 75%~95% of their actual effective range.
 */
export function computeEffectiveParamValue(
  param: Pick<ScannedParamMeta, 'min' | 'max' | 'def'>,
  targetNorm: number,
  blendWeight: number
): number {
  const w = clampNum(blendWeight, 0, 1);
  if (w <= 0) return param.def;

  const n = clampNum(targetNorm, -1, 1);
  if (Math.abs(n) <= 1e-4) return param.def;

  const upSpan = param.max - param.def;
  const downSpan = param.def - param.min;

  let target = param.def;
  if (n > 0) {
    if (upSpan > 1e-4) {
      target = param.def + n * upSpan;
    } else if (downSpan > 1e-4) {
      // Parameter default sits at max (e.g. [-1, 0], def=0): drive cleanly into active range
      target = param.def - n * downSpan;
    }
  } else {
    const mag = Math.abs(n);
    if (downSpan > 1e-4) {
      target = param.def - mag * downSpan;
    } else if (upSpan > 1e-4) {
      // Parameter default sits at min (e.g. [0, 1], def=0): drive cleanly into active range
      target = param.def + mag * upSpan;
    }
  }

  const clampedTarget = clampNum(target, param.min, param.max);
  return param.def + (clampedTarget - param.def) * w;
}

const PERSONA_LEXICON: Record<PersonaTendency, Array<{ re: RegExp; weight: number }>> = {
  energetic: [
    { re: /活泼|元气|开朗|阳光|热情|欢脱|乐天|俏皮|调皮|搞怪/g, weight: 2.2 },
    { re: /捧腹|嘲笑|乐子|贱萌|爆笑|打趣|搞笑|沙雕|整活|奶蛙|咕呱|哈哈|嘻嘻/g, weight: 2.6 },
  ],
  tsundere: [
    { re: /傲娇|嘴硬|大小姐|傲气|别扭|嗔怪|才不是|勉强|哼哼|嘴硬心软/g, weight: 2.8 },
    { re: /毒舌|督学|笨蛋|兔耳|轻哼|不服输/g, weight: 1.5 },
  ],
  gentle: [
    { re: /温柔|治愈|耐心|暖心|体贴|软萌|温和|亲切|轻声|安慰|细腻|柔和/g, weight: 2.5 },
    { re: /学姐|仙狐|鼓励|陪伴|微笑|温暖|贴心/g, weight: 1.8 },
  ],
  cool: [
    { re: /高冷|严谨|冷峻|清冷|冰山|严厉|冷漠|肃杀|理性|冷静|克制|冷淡|审视/g, weight: 2.7 },
    { re: /导师|御姐|考官|权威|学术|精准|严苛|客观/g, weight: 1.8 },
  ],
};

function tendencyToTemplate(tendency: PersonaTendency): Live2dTemplateId {
  switch (tendency) {
    case 'energetic':
      return 'laugh';
    case 'tsundere':
      return 'tsundere';
    case 'gentle':
      return 'comfort';
    case 'cool':
      return 'strict';
  }
}

function templateToTendency(template: Live2dTemplateId): PersonaTendency {
  switch (template) {
    case 'laugh':
      return 'energetic';
    case 'tsundere':
      return 'tsundere';
    case 'comfort':
      return 'gentle';
    case 'strict':
      return 'cool';
  }
}

/**
 * Dynamically classifies any character's persona text/tags into one of the 4
 * personality tendencies (活泼元气 / 傲娇毒舌 / 温柔治愈 / 高冷严谨) with ZERO
 * hardcoded character IDs. When an explicit template is selected, uses it directly.
 */
export function resolveLive2dChoreographyProfile(
  character: Pick<CharacterCard, 'name' | 'title' | 'systemPrompt' | 'greeting' | 'wrongReactionStyle'>,
  overrideStyle?: WrongReactionStyle
): ResolvedLive2dChoreographyProfile {
  const requestedStyle: WrongReactionStyle =
    overrideStyle ?? character.wrongReactionStyle ?? 'auto';

  if (requestedStyle !== 'auto') {
    return {
      requestedStyle,
      template: requestedStyle,
      tendency: templateToTendency(requestedStyle),
      amplitudeScale: 1.0,
    };
  }

  const corpus = `${character.name ?? ''} ${character.title ?? ''} ${character.systemPrompt ?? ''} ${character.greeting ?? ''}`;
  const scores: Record<PersonaTendency, number> = {
    energetic: 0,
    tsundere: 0,
    gentle: 0,
    cool: 0,
  };

  (Object.keys(PERSONA_LEXICON) as PersonaTendency[]).forEach((tendency) => {
    for (const rule of PERSONA_LEXICON[tendency]) {
      const matches = corpus.match(rule.re);
      if (matches) {
        scores[tendency] += matches.length * rule.weight;
      }
    }
  });

  // Pick highest scoring tendency (deterministic priority on ties: cool > tsundere > energetic > gentle)
  const order: PersonaTendency[] = ['cool', 'tsundere', 'energetic', 'gentle'];
  let best: PersonaTendency = 'gentle';
  let bestScore = 0;

  for (const t of order) {
    if (scores[t] > bestScore) {
      bestScore = scores[t];
      best = t;
    }
  }

  // If no keywords matched at all, detect lively punctuation vs calm tone
  if (bestScore === 0) {
    const bangs = (corpus.match(/[!！~～]/g) ?? []).length;
    best = bangs >= 2 ? 'energetic' : 'gentle';
  }

  const amplitudeByTendency: Record<PersonaTendency, number> = {
    energetic: 1.06,
    tsundere: 1.0,
    gentle: 0.96,
    cool: 0.88,
  };

  return {
    requestedStyle: 'auto',
    template: tendencyToTemplate(best),
    tendency: best,
    amplitudeScale: amplitudeByTendency[best],
  };
}

/**
 * Generates subtle anti-repetition micro-randomness on each trigger:
 * - head tilt scale: ±10% ([0.90, 1.10])
 * - hold duration delta: ±100ms ([-100, +100])
 */
export function createReactionMicroRandomness(
  rng: () => number = Math.random
): ReactionMicroRandomness {
  const r1 = clampNum(rng(), 0, 1);
  const r2 = clampNum(rng(), 0, 1);
  return {
    headTiltScale: Number((0.9 + r1 * 0.2).toFixed(3)),
    holdDeltaMs: Math.round((r2 * 2 - 1) * 100),
  };
}

/**
 * Computes total duration strictly within ~2.3s ~ 2.6s (plus ±100ms micro-randomness).
 */
export function getReactionDurationMs(
  kind: Live2dReactionKind,
  template: Live2dTemplateId,
  randomness: ReactionMicroRandomness
): number {
  if (kind === 'pat') {
    return 1850 + Math.round(randomness.holdDeltaMs * 0.5);
  }
  const baseByTemplate: Record<Live2dTemplateId, { correct: number; wrong: number }> = {
    laugh: { correct: 2420, wrong: 2480 },
    comfort: { correct: 2420, wrong: 2480 },
    tsundere: { correct: 2480, wrong: 2450 },
    strict: { correct: 2420, wrong: 2500 },
  };
  const base = baseByTemplate[template][kind];
  return clampNum(base + randomness.holdDeltaMs, 2300, 2600);
}

export function getMoodSymbolCueId(
  kind: Live2dReactionKind,
  template: Live2dTemplateId
): MoodSymbolCueId {
  if (kind === 'pat') return 'pat';
  return `${template}-${kind}` as MoodSymbolCueId;
}

/**
 * Evaluates the exact 4-stage Live2D choreography pose at progress p ∈ [0, 1]:
 *   Stage 1 (起势): Wind-up & preparation
 *   Stage 2 (手势与姿态清晰定格): Clear gesture & posture lock
 *   Stage 3 (情绪停顿): Emotional pause / secondary beat
 *   Stage 4 (平滑回正待机): Smooth blend back to neutral idle
 *
 * Guarantees:
 * - Zero horizontal shift (`offsetX === 0`)
 * - Zero upward leaping (`offsetYFrac >= 0` always)
 * - Restrained scale (`scaleX/scaleY ≈ 1`)
 * - Zero high-frequency jitter
 * - Clean start (`p = 0`) and clean return to idle (`p = 1`)
 * - Graceful upper-body fallback when a simplified model lacks arm parameters
 */
export function evaluateLive2dReactionPose(params: {
  kind: Live2dReactionKind;
  template: Live2dTemplateId;
  progress: number;
  hasArms: boolean;
  hasEyeSmile: boolean;
  amplitudeScale?: number;
  randomness?: ReactionMicroRandomness;
}): Live2dEvaluatedPose {
  const {
    kind,
    template,
    hasArms,
    hasEyeSmile,
    amplitudeScale = 1,
    randomness = { headTiltScale: 1, holdDeltaMs: 0 },
  } = params;

  const p = clampNum(params.progress, 0, 1);
  const tiltScale = clampNum(randomness.headTiltScale, 0.9, 1.1);
  const amp = clampNum(amplitudeScale, 0.85, 1.1);
  // Subtle shift of hold-end boundary based on holdDeltaMs (±0.025 normalized)
  const holdShift = clampNum(randomness.holdDeltaMs / 4000, -0.025, 0.025);

  const s1 = 0.16;
  const s2 = clampNum(0.64 + holdShift * 0.4, 0.60, 0.68);
  const s3 = clampNum(0.82 + holdShift, 0.78, 0.86);

  const stage: Live2dEvaluatedPose['stage'] =
    p < s1 ? 'windup' : p < s2 ? 'gesture' : p < s3 ? 'hold' : 'return';

  // Smooth attack & release envelopes (zero snap, strictly 0 at p=0 and p=1)
  const attack = easeInOutCubic(clampNum(p / s1, 0, 1));
  const release = p <= s3 ? 1 : 1 - easeInOutCubic((p - s3) / Math.max(0.001, 1 - s3));
  const masterEnv = attack * release;

  // Fallback torso emphasis when model lacks real arm/hand parameters
  const noArmFallbackBoost = hasArms ? 1.0 : 1.24;

  // Default neutral pose
  let angleX = 0;
  let angleY = 0;
  let angleZ = 0;
  let bodyAngleX = 0;
  let bodyAngleY = 0;
  let bodyAngleZ = 0;
  let breath = 0.5;

  let armL = 0;
  let armR = 0;
  let handL = 0;
  let handR = 0;
  let accessory = 0;

  let offsetYFrac = 0;
  let scaleX = 1;
  let scaleY = 1;
  let rotation = 0;

  let exprId: BigExpressionId = 'gentleSmile';
  let eyeSmile = 0.85;
  let eyeOpen: number | null = null;
  let browY = 0.25;
  let browAngle = 0.2;
  let mouthForm = 0.8;
  let mouthOpenY = 0;
  let cheek = 0.5;
  let eyeBallX: number | null = null;
  let eyeBallY: number | null = null;

  // =========================================================================
  // Double-click head-pat (cozy gentle smile, zero jump)
  // =========================================================================
  if (kind === 'pat') {
    const gentleSway = Math.sin(p * Math.PI * 2) * 12 * tiltScale;
    angleZ = gentleSway;
    angleY = -8 * smoothstep(0.08, 0.25, p);
    bodyAngleZ = gentleSway * 0.45;
    breath = 0.5 + 0.35 * Math.sin(p * Math.PI * 3);

    armL = 0.78;
    armR = 0.78;
    handL = 0.78;
    handR = 0.78;
    accessory = 0.85;

    exprId = 'gentleSmile';
    eyeSmile = 0.92;
    eyeOpen = hasEyeSmile ? null : 0.28;
    browY = 0.35;
    browAngle = 0.25;
    mouthForm = 0.85;
    mouthOpenY = 0;
    cheek = 0.72;

    offsetYFrac = 0.006 * masterEnv;
    scaleY = 1 - 0.009 * masterEnv;
    scaleX = 1 + 0.006 * masterEnv;
  } else if (template === 'laugh') {
    // =======================================================================
    // ② 捧腹嘲笑 (Strongest hand involvement)
    // =======================================================================
    if (kind === 'correct') {
      // 答对：惊讶抬手 → 欢快鼓掌 3 拍 + 开心大笑
      const surprisePhase = p < 0.18 ? smoothBell(p / 0.18) : 0;
      const clapWindow = smoothstep(0.16, 0.22, p) * (1 - smoothstep(0.70, 0.78, p));
      // 3 crisp rhythmic claps (~0.45s each across [0.18, 0.74])
      const clapNorm = clampNum((p - 0.18) / 0.56, 0, 1);
      const clapWave = Math.pow(Math.sin(clapNorm * Math.PI * 3), 2); // 3 smooth peaks [0, 1], zero twitch
      const beatNod = Math.sin(clapNorm * Math.PI * 3);

      // Arms lift in surprise, then clasp symmetrically 3 times toward chest centerline (75%~94%)
      armL = (0.58 + 0.34 * clapWave) * clapWindow + 0.76 * surprisePhase + 0.78 * smoothstep(0.70, 0.78, p);
      armR = armL;
      handL = (0.68 + 0.24 * clapWave) * clapWindow + 0.78 * surprisePhase + 0.80 * smoothstep(0.70, 0.78, p);
      handR = handL;
      accessory = 0.82 + 0.12 * clapWave;

      angleY = (7 * surprisePhase - 9 * clapWave * clapWindow) * amp;
      angleZ = (8 * beatNod * clapWindow + 4 * smoothstep(0.70, 0.78, p)) * tiltScale * amp;
      angleX = 4 * beatNod * clapWindow;
      bodyAngleZ = 4.5 * beatNod * clapWindow * noArmFallbackBoost;
      bodyAngleY = -3.5 * clapWave * clapWindow * noArmFallbackBoost;
      breath = 0.55 + 0.35 * clapWave;

      // Big expression: brief wide-eyed surprise -> Big Laugh (开心大笑)
      const laughBlend = smoothstep(0.15, 0.24, p);
      exprId = 'bigLaugh';
      eyeSmile = 1.0 * laughBlend;
      eyeOpen = laughBlend < 0.5 ? 1.0 : hasEyeSmile ? null : 0.2;
      browY = 0.72 * surprisePhase + 0.58 * laughBlend;
      browAngle = 0.25 * laughBlend;
      mouthForm = 0.25 * surprisePhase + 1.0 * laughBlend;
      mouthOpenY = 0.42 * surprisePhase + (0.68 + 0.2 * clapWave) * laughBlend;
      cheek = 0.75 * laughBlend;

      // Grounded micro-beat sink only (strictly >= 0)
      offsetYFrac = 0.005 * clapWave * masterEnv;
      scaleY = 1 - 0.007 * clapWave * masterEnv;
      scaleX = 1 + 0.005 * clapWave * masterEnv;
      rotation = 0.012 * beatNod * clapWindow * masterEnv;
    } else {
      // 答错：憋笑半拍 → 上半身前倾 + 左手捂嘴定格 + 右手平稳拍肚/拍桌 2~3 下 + 2轮胸肩笑声起伏 + 开心大笑
      const holdBack = p < 0.16 ? easeInOutCubic(p / 0.16) : 1 - smoothstep(0.16, 0.24, p);
      const laughOn = smoothstep(0.15, 0.25, p);
      const laughProg = clampNum((p - 0.18) / 0.62, 0, 1);

      // 2.5 smooth rhythmic right-hand belly/desk pats (never high-frequency jitter!)
      const patWave = 0.5 - 0.5 * Math.cos(laughProg * Math.PI * 5); // 2.5 clean smooth swells
      // 2 smooth chest/shoulder laugh swells
      const chestSwell = 0.5 - 0.5 * Math.cos(laughProg * Math.PI * 4);

      // Left arm lifts high toward mouth side and HOLDS steady (88%~92%)
      armL = 0.90 * laughOn + 0.45 * holdBack;
      handL = 0.86 * laughOn + 0.40 * holdBack;
      // Right arm smoothly pats belly/desk 2~3 times (52% <-> 92%)
      armR = (0.48 + 0.44 * patWave) * laughOn;
      handR = (0.58 + 0.34 * patWave) * laughOn;
      accessory = 0.76 + 0.16 * chestSwell;

      // Hold-back dip -> clear forward lean + 2 smooth laugh swells
      angleY = (-12 * holdBack + (-10 - 6 * chestSwell) * laughOn) * amp;
      angleZ = (11 + 5 * Math.sin(laughProg * Math.PI * 2)) * tiltScale * laughOn * amp;
      angleX = -6 * laughOn;
      bodyAngleY = (-6 * holdBack + (-11 - 3.5 * chestSwell) * laughOn) * noArmFallbackBoost;
      bodyAngleX = -6 * laughOn * noArmFallbackBoost;
      bodyAngleZ = (6 + 4.5 * Math.sin(laughProg * Math.PI * 2)) * laughOn * noArmFallbackBoost;
      breath = 0.35 + 0.6 * chestSwell;

      // Big expression: 开心大笑 (squinted laugh eyes + wide open mouth)
      exprId = 'bigLaugh';
      eyeSmile = 1.0;
      eyeOpen = 0.18; // unmistakable squinted laugh eyes on all models
      browY = 0.52 * laughOn + 0.15 * holdBack;
      browAngle = 0.3;
      mouthForm = 1.0;
      mouthOpenY = 0.16 * holdBack + (0.68 + 0.22 * chestSwell) * laughOn;
      cheek = 0.82;

      // Restrained grounded center-of-gravity sink on forward lean (strictly >= 0)
      offsetYFrac = (0.008 + 0.006 * chestSwell) * laughOn * masterEnv;
      scaleY = 1 - (0.008 + 0.005 * chestSwell) * laughOn * masterEnv;
      scaleX = 1 + (0.006 + 0.004 * chestSwell) * laughOn * masterEnv;
      rotation = 0.014 * Math.sin(laughProg * Math.PI * 2) * laughOn * masterEnv;
    }
  } else if (template === 'comfort') {
    // =======================================================================
    // ③ 温柔安慰 (Soft soothing gestures)
    // =======================================================================
    if (kind === 'correct') {
      // 答对：双手胸前轻合拢定格 + 温柔歪头(AngleZ ≈ +14°) + 舒缓双点头 + 微微前倾 + 温柔微笑
      const nodProg = clampNum((p - 0.16) / 0.60, 0, 1);
      // 2 very smooth, gentle nods
      const doubleNod = Math.pow(Math.sin(nodProg * Math.PI * 2), 2);
      const claspRamp = smoothstep(0.05, 0.24, p);

      armL = 0.84 * claspRamp;
      armR = 0.84 * claspRamp;
      handL = 0.82 * claspRamp;
      handR = 0.82 * claspRamp;
      accessory = 0.78 * claspRamp;

      angleZ = 14 * tiltScale * amp;
      angleY = -10.5 * doubleNod * amp;
      angleX = 3 * Math.sin(nodProg * Math.PI);
      bodyAngleY = -5.5 * noArmFallbackBoost;
      bodyAngleZ = 6.5 * noArmFallbackBoost;
      breath = 0.5 + 0.3 * Math.sin(p * Math.PI * 2);

      // Big expression: 温柔微笑 (mouth closed!)
      exprId = 'gentleSmile';
      eyeSmile = 0.85;
      eyeOpen = hasEyeSmile ? null : 0.42;
      browY = 0.35;
      browAngle = 0.25;
      mouthForm = 0.8;
      mouthOpenY = 0;
      cheek = 0.5;

      offsetYFrac = 0.004 * masterEnv;
      scaleY = 1 - 0.004 * masterEnv;
      scaleX = 1 + 0.003 * masterEnv;
      rotation = 0.012 * masterEnv;
    } else {
      // 答错：八字温柔眉 + 缓慢单次轻摇头 + 单手平稳抬起轻挥 2 次 → 缓慢放下 + 1 次鼓励点头 + 温柔微笑
      const shakeWindow = clampNum((p - 0.14) / 0.42, 0, 1);
      const gentleShake = p >= 0.14 && p <= 0.56 ? Math.sin(shakeWindow * Math.PI * 2) * 13 : 0;

      // Single right arm lifts smoothly, waves left-right gently 2 times, then lowers before end
      const waveEnv = smoothstep(0.10, 0.22, p) * (1 - smoothstep(0.58, 0.76, p));
      const waveProg = clampNum((p - 0.18) / 0.48, 0, 1);
      const waveOsc = Math.sin(waveProg * Math.PI * 4); // 2 gentle left-right waves

      // Final encouraging nod in [0.58, 0.82]
      const encNodProg = clampNum((p - 0.58) / 0.24, 0, 1);
      const encourageNod = p >= 0.58 && p <= 0.82 ? smoothBell(encNodProg) * -12 : 0;

      armR = (0.82 + 0.10 * waveOsc) * waveEnv;
      handR = (0.76 + 0.18 * waveOsc) * waveEnv;
      armL = 0.22 * smoothstep(0.10, 0.25, p); // other arm rests gently
      handL = 0.20 * smoothstep(0.10, 0.25, p);
      accessory = 0.45 * waveEnv;

      angleX = gentleShake * amp;
      angleY = encourageNod * amp;
      angleZ = (11 + 3 * smoothstep(0.56, 0.72, p)) * tiltScale * amp;
      bodyAngleZ = (5.5 + 3.5 * waveOsc * waveEnv) * noArmFallbackBoost;
      bodyAngleY = -4.5 * noArmFallbackBoost;
      breath = 0.45 + 0.25 * Math.sin(p * Math.PI * 2);

      // Big expression: 温柔微笑 + 八字温柔眉
      exprId = 'gentleSmile';
      eyeSmile = 0.85;
      eyeOpen = hasEyeSmile ? null : 0.45;
      browY = 0.35;
      browAngle = 0.72; // 八字温柔眉
      mouthForm = 0.8;
      mouthOpenY = 0;
      cheek = 0.5;

      offsetYFrac = 0.004 * masterEnv;
      scaleY = 1 - 0.004 * masterEnv;
      scaleX = 1 + 0.003 * masterEnv;
      rotation = 0.009 * masterEnv;
    }
  } else if (template === 'tsundere') {
    // =======================================================================
    // ④ 傲娇嗔怪 (Crisp snappy contrast)
    // =======================================================================
    if (kind === 'correct') {
      // 答对：双臂干脆抱胸锁紧(零晃动) + 躯干侧转 + 偏头微抬下巴 → 停顿约0.6s后眼球偷瞄回望 + 小轻点头 + 害羞脸红
      const crossLock = smoothstep(0.06, 0.18, p);
      // Peek-back starts around p = 0.44 (~0.6s after lock at p = 0.18 in a 2.5s timeline)
      const peekBlend = easeInOutCubic(clampNum((p - 0.44) / 0.20, 0, 1));
      const smallNodProg = clampNum((p - 0.58) / 0.22, 0, 1);
      const smallNod = p >= 0.58 && p <= 0.80 ? smoothBell(smallNodProg) * -9.5 : 0;

      // Crossed arms locked crisply & solidly across chest (zero jitter!)
      armL = -0.88 * crossLock;
      armR = -0.88 * crossLock;
      handL = 0.82 * crossLock;
      handR = 0.82 * crossLock;
      accessory = 0.76 * crossLock;

      // Turn away with chin lifted, then turn slightly back + small nod
      angleX = (-24 * (1 - 0.58 * peekBlend)) * amp;
      angleY = (9.5 * (1 - peekBlend) + smallNod) * amp;
      angleZ = (8.5 * (1 - 0.35 * peekBlend)) * tiltScale * amp;
      bodyAngleX = -13 * (1 - 0.35 * peekBlend) * noArmFallbackBoost;
      bodyAngleZ = 5.5 * (1 - 0.3 * peekBlend) * noArmFallbackBoost;
      breath = 0.55;

      // Big expression: 害羞脸红 (full cheek blush, slight brow furrow, pout -> suppressed smile, gaze away -> peek back)
      exprId = 'shyBlush';
      eyeSmile = 0.25 * peekBlend;
      eyeOpen = 0.92;
      browY = -0.22;
      browAngle = 0.42;
      mouthForm = -0.35 * (1 - peekBlend) + 0.62 * peekBlend;
      mouthOpenY = 0.06 * (1 - peekBlend);
      cheek = 1.0;
      eyeBallX = -0.78 * (1 - peekBlend) + 0.76 * peekBlend;
      eyeBallY = 0.12 * (1 - peekBlend);

      offsetYFrac = 0.002 * masterEnv;
      scaleX = 1;
      scaleY = 1;
      rotation = 0.006 * (1 - 0.4 * peekBlend) * masterEnv;
    } else {
      // 答错：双手握拳极值 + 手臂微曲绷紧定格 + 干脆快速甩头一次(带动发丝) → 撇脸 + 单次落地微顿 → 回头瞪视 + 气鼓鼓生气
      const fistLock = smoothstep(0.04, 0.14, p);
      // Single crisp fast left-right head shake in [0.12, 0.34] -> turn away huffily -> glare back in [0.58, 0.82]
      let headYaw = 0;
      if (p < 0.12) {
        headYaw = 0;
      } else if (p < 0.22) {
        headYaw = easeInOutCubic((p - 0.12) / 0.10) * 20;
      } else if (p < 0.36) {
        const u = easeInOutCubic((p - 0.22) / 0.14);
        headYaw = 20 - 46 * u; // +20° -> -26° crisp fling triggers Live2D hair physics!
      } else if (p < 0.58) {
        headYaw = -26; // huffy turn away hold
      } else {
        const back = easeInOutCubic(clampNum((p - 0.58) / 0.14, 0, 1));
        headYaw = -26 * (1 - back) + 4 * back; // turn back to glare straight at user
      }

      const glareBlend = easeInOutCubic(clampNum((p - 0.58) / 0.14, 0, 1));

      // ONE single grounded micro-stomp sink in [0.22, 0.40] (strictly NO repeated shaking, offsetY >= 0)
      const stompPulse = p >= 0.22 && p <= 0.40 ? smoothBell((p - 0.22) / 0.18) : 0;

      // Both hands pushed to clenched fist extreme (92%+) & arms crisply tensed (84%)
      armL = -0.84 * fistLock;
      armR = -0.84 * fistLock;
      handL = 0.94 * fistLock;
      handR = 0.94 * fistLock;
      accessory = -0.82 * fistLock;

      angleX = headYaw * amp;
      angleY = (5 * (1 - glareBlend) - 6 * glareBlend) * amp;
      angleZ = (12 * (1 - glareBlend) - 4 * glareBlend) * tiltScale * amp;
      bodyAngleX = (-12 * (1 - glareBlend) + 2 * glareBlend) * noArmFallbackBoost;
      bodyAngleZ = (7 * (1 - glareBlend) - 2 * glareBlend) * noArmFallbackBoost;
      breath = 0.82;

      // Big expression: 气鼓鼓生气
      exprId = 'puffyAngry';
      eyeSmile = 0;
      eyeOpen = 1.0;
      browY = -1.0;
      browAngle = -0.9;
      mouthForm = -1.0;
      mouthOpenY = 0.22;
      cheek = 0.85;
      eyeBallX = 0.65 * (1 - glareBlend);
      eyeBallY = 0.18 * glareBlend;

      // Single grounded micro-stomp (strictly >= 0, zero leap)
      offsetYFrac = 0.015 * stompPulse * masterEnv;
      scaleY = 1 - 0.014 * stompPulse * masterEnv;
      scaleX = 1 + 0.011 * stompPulse * masterEnv;
      rotation = 0.008 * stompPulse * masterEnv;
    }
  } else {
    // =======================================================================
    // ⑤ 冷峻审视 (Minimalist restrained poise)
    // =======================================================================
    if (kind === 'correct') {
      // 答对：躯干沉稳不动 + 仅单手缓慢匀速抬至高位定格0.5s(推镜/认可示意)后回落 + 单次缓慢深颔首 + 克制温柔微笑
      const raiseUp = easeInOutCubic(clampNum((p - 0.06) / 0.18, 0, 1));
      const holdDown = 1 - easeInOutCubic(clampNum((p - 0.48) / 0.24, 0, 1));
      const singleArmLift = raiseUp * holdDown; // rises [0.06..0.24], holds ~0.58s [0.24..0.48], lowers [0.48..0.72]

      // Single deliberate slow deep nod in [0.22, 0.72]
      const nodProg = clampNum((p - 0.22) / 0.50, 0, 1);
      const deepNod = p >= 0.22 && p <= 0.72 ? smoothBell(nodProg) * -17.5 : 0;

      armR = 0.90 * singleArmLift;
      handR = 0.86 * singleArmLift;
      armL = 0; // Left arm completely still
      handL = 0;
      accessory = 0.35 * singleArmLift;

      // Torso stays completely still to preserve cool aura (minimal fallback nod only if no arms)
      angleX = 0;
      angleY = deepNod * amp;
      angleZ = 2.5 * tiltScale * singleArmLift;
      bodyAngleX = 0;
      bodyAngleY = hasArms ? 0 : deepNod * 0.22;
      bodyAngleZ = 0;
      breath = 0.48;

      // Restrained 温柔微笑 (mouth closed, subtle lifted mouth corners)
      exprId = 'gentleSmile';
      eyeSmile = 0.48;
      eyeOpen = hasEyeSmile ? 0.88 : 0.62;
      browY = 0.18;
      browAngle = 0.12;
      mouthForm = 0.62;
      mouthOpenY = 0;
      cheek = 0.12;

      offsetYFrac = 0;
      scaleX = 1;
      scaleY = 1;
      rotation = 0;
    } else {
      // 答错：双臂干脆收拢垂放静止不动 + 极缓慢极具压迫感大幅摇头一次 + 正视前方凝视 + 微叹气 + 冷漠半睁眼
      const armsStill = smoothstep(0.05, 0.16, p);
      // One very slow, imposing wide shake in [0.16, 0.62]: 0 -> -24° -> +24° -> 0°
      const shakeProg = clampNum((p - 0.16) / 0.46, 0, 1);
      const slowImposingShake =
        p >= 0.16 && p <= 0.62 ? -Math.sin(shakeProg * Math.PI * 2) * 24 : 0;
      // Subtle sigh in [0.66, 0.84]
      const sighProg = clampNum((p - 0.66) / 0.18, 0, 1);
      const sighPulse = p >= 0.66 && p <= 0.84 ? smoothBell(sighProg) : 0;

      // Both arms & hands crisply gather/lower and stay completely motionless
      armL = -0.84 * armsStill;
      armR = -0.84 * armsStill;
      handL = -0.80 * armsStill;
      handR = -0.80 * armsStill;
      accessory = -0.78 * armsStill;

      angleX = slowImposingShake * amp;
      angleY = (-5.5 - 3.5 * sighPulse) * amp;
      angleZ = -slowImposingShake * 0.12 * tiltScale;
      bodyAngleX = -slowImposingShake * 0.18 * noArmFallbackBoost;
      bodyAngleY = -2.5 * sighPulse;
      bodyAngleZ = 0;
      breath = 0.42 - 0.36 * sighPulse;

      // Big expression: 冷漠半睁眼
      exprId = 'coldHalfLidded';
      eyeSmile = 0;
      eyeOpen = 0.4;
      browY = -0.85;
      browAngle = -0.55;
      mouthForm = -0.8;
      mouthOpenY = 0;
      cheek = 0;
      eyeBallX = clampNum(-slowImposingShake / 50, -0.45, 0.45);
      eyeBallY = 0.08;

      // Subtle sigh settle only (strictly >= 0)
      offsetYFrac = 0.005 * sighPulse * masterEnv;
      scaleY = 1 - 0.006 * sighPulse * masterEnv;
      scaleX = 1 + 0.004 * sighPulse * masterEnv;
      rotation = 0;
    }
  }

  return {
    stage,
    headBody: {
      angleX: angleX * masterEnv,
      angleY: angleY * masterEnv,
      angleZ: angleZ * masterEnv,
      bodyAngleX: bodyAngleX * masterEnv,
      bodyAngleY: bodyAngleY * masterEnv,
      bodyAngleZ: bodyAngleZ * masterEnv,
      breath,
      weight: masterEnv,
    },
    expression: {
      id: exprId,
      weight: masterEnv,
      eyeSmile: clampNum(eyeSmile, 0, 1),
      eyeOpen: eyeOpen === null ? null : clampNum(eyeOpen, 0, 1.1),
      browY: clampNum(browY, -1, 1),
      browAngle: clampNum(browAngle, -1, 1),
      mouthForm: clampNum(mouthForm, -1, 1),
      mouthOpenY: clampNum(mouthOpenY, 0, 1),
      cheek: clampNum(cheek, 0, 1),
      eyeBallX: eyeBallX === null ? null : clampNum(eyeBallX, -1, 1),
      eyeBallY: eyeBallY === null ? null : clampNum(eyeBallY, -1, 1),
    },
    limbs: {
      armL: clampNum(armL, -1, 1),
      armR: clampNum(armR, -1, 1),
      handL: clampNum(handL, -1, 1),
      handR: clampNum(handR, -1, 1),
      accessory: clampNum(accessory, -1, 1),
      weight: masterEnv,
    },
    container: {
      offsetX: 0,
      offsetYFrac: Math.max(0, offsetYFrac),
      scaleX: clampNum(scaleX, 0.98, 1.02),
      scaleY: clampNum(scaleY, 0.98, 1.02),
      rotation: clampNum(rotation, -0.025, 0.025),
    },
  };
}

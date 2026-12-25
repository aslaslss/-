import type { PracticeTypeKey } from './sessionPersistence';

export const PRACTICE_TYPE_ORDER: readonly PracticeTypeKey[] = [
  'all',
  'single',
  'multiple',
  'matching',
  'fill_blank',
  'term',
  'short',
  'case',
] as const;

export type PracticeTransitionKind =
  | 'next'
  | 'prev'
  | 'type-next'
  | 'type-prev'
  | 'chapter'
  | 'shuffle'
  | 'jump';

export interface PracticeCardMotionSpec {
  kind: PracticeTransitionKind;
  enterX: number;
  enterY: number;
  exitX: number;
  exitY: number;
  enterScale: number;
  exitScale: number;
  enterDuration: number;
  exitDuration: number;
}

export const PRACTICE_EASE_OUT: [number, number, number, number] = [
  0.16, 1, 0.3, 1,
];
export const PRACTICE_EASE_EXIT: [number, number, number, number] = [
  0.4, 0, 1, 1,
];

const MOTION_SPECS: Record<PracticeTransitionKind, PracticeCardMotionSpec> = {
  next: {
    kind: 'next',
    enterX: 12,
    enterY: 0,
    exitX: -10,
    exitY: 0,
    enterScale: 0.996,
    exitScale: 0.996,
    enterDuration: 0.12,
    exitDuration: 0.08,
  },
  prev: {
    kind: 'prev',
    enterX: -12,
    enterY: 0,
    exitX: 10,
    exitY: 0,
    enterScale: 0.996,
    exitScale: 0.996,
    enterDuration: 0.12,
    exitDuration: 0.08,
  },
  'type-next': {
    kind: 'type-next',
    enterX: 10,
    enterY: 4,
    exitX: -8,
    exitY: -2,
    enterScale: 0.996,
    exitScale: 0.996,
    enterDuration: 0.12,
    exitDuration: 0.08,
  },
  'type-prev': {
    kind: 'type-prev',
    enterX: -10,
    enterY: 4,
    exitX: 8,
    exitY: -2,
    enterScale: 0.996,
    exitScale: 0.996,
    enterDuration: 0.12,
    exitDuration: 0.08,
  },
  chapter: {
    kind: 'chapter',
    enterX: 0,
    enterY: 10,
    exitX: 0,
    exitY: -6,
    enterScale: 0.994,
    exitScale: 0.994,
    enterDuration: 0.12,
    exitDuration: 0.08,
  },
  shuffle: {
    kind: 'shuffle',
    enterX: 0,
    enterY: 8,
    exitX: 0,
    exitY: -6,
    enterScale: 0.994,
    exitScale: 0.994,
    enterDuration: 0.12,
    exitDuration: 0.08,
  },
  jump: {
    kind: 'jump',
    enterX: 0,
    enterY: 6,
    exitX: 0,
    exitY: -4,
    enterScale: 0.996,
    exitScale: 0.996,
    enterDuration: 0.11,
    exitDuration: 0.08,
  },
};

export const SWIPE_MOVE_CANCEL_THRESHOLD_PX = 10;
export const SWIPE_CLICK_LOCK_MS = 160;
export const SWIPE_NAV_THROTTLE_MS = 180;
export const SWIPE_VISUAL_DRAG_THRESHOLD_PX = 24;
export const TOUCH_TAP_MAX_MOVE_PX = 14;
export const TOUCH_TAP_MAX_SCROLL_PX = 6;
export const TOUCH_TAP_MAX_DURATION_MS = 500;

export type PracticeTouchOutcome = 'swipe' | 'tap' | 'scroll_or_cancel';

/**
 * Classifies a completed touch gesture on the practice card stage:
 * - Horizontal swipe (without meaningful vertical page scroll) -> 'swipe'
 * - Short tap on an option button (allowing slight thumb micro-jitter <= 14px) -> 'tap'
 * - Vertical scroll or cancelled drag -> 'scroll_or_cancel'
 */
export function classifyPracticeTouchEnd(params: {
  maxMovePx: number;
  scrollDeltaY: number;
  elapsedMs: number;
  verticalScrollDetected: boolean;
  startedOnOption: boolean;
  swipeDirection: 'next' | 'prev' | null;
}): PracticeTouchOutcome {
  const absScroll = Math.abs(params.scrollDeltaY);
  if (
    params.swipeDirection !== null &&
    !params.verticalScrollDetected &&
    absScroll < 12
  ) {
    return 'swipe';
  }
  if (
    params.startedOnOption &&
    !params.verticalScrollDetected &&
    params.swipeDirection === null &&
    params.maxMovePx <= TOUCH_TAP_MAX_MOVE_PX &&
    absScroll <= TOUCH_TAP_MAX_SCROLL_PX &&
    params.elapsedMs <= TOUCH_TAP_MAX_DURATION_MS
  ) {
    return 'tap';
  }
  return 'scroll_or_cancel';
}

export function resolveTypeSwitchTransition(
  prevType: string,
  nextType: string
): PracticeTransitionKind {
  if (prevType === nextType) return 'jump';
  const prevKey = (prevType.split('+')[0] || 'all') as PracticeTypeKey;
  const nextKey = (nextType.split('+')[0] || 'all') as PracticeTypeKey;
  const prevIdx = PRACTICE_TYPE_ORDER.indexOf(prevKey);
  const nextIdx = PRACTICE_TYPE_ORDER.indexOf(nextKey);
  if (prevIdx < 0 || nextIdx < 0) return 'jump';
  if (nextIdx === prevIdx) return 'jump';
  return nextIdx > prevIdx ? 'type-next' : 'type-prev';
}

export function resolveIndexTransition(
  prevIndex: number,
  nextIndex: number
): PracticeTransitionKind {
  if (nextIndex > prevIndex) return 'next';
  if (nextIndex < prevIndex) return 'prev';
  return 'jump';
}

export function getPracticeCardMotionSpec(
  kind: PracticeTransitionKind
): PracticeCardMotionSpec {
  return MOTION_SPECS[kind] ?? MOTION_SPECS.jump;
}

export function buildPracticeCardTransitionKey(params: {
  questionId: string | null;
  chapterFilter: string;
  typeFilter: string;
  drillWrongOnly: boolean;
  customSessionId: string | null;
  shuffleMode: boolean;
  shuffleSeed: number;
}): string {
  const scope = params.customSessionId
    ? `custom:${params.customSessionId}`
    : params.drillWrongOnly
    ? 'drill:wrong'
    : `ch:${params.chapterFilter}|type:${params.typeFilter}`;
  const orderKey = params.shuffleMode ? `shuf:${params.shuffleSeed}` : 'seq';
  const qKey = params.questionId ?? 'empty';
  return `${scope}|${orderKey}|${qKey}`;
}

/**
 * Render-level spoiler guard: returns true ONLY when the user explicitly chose
 * recite mode OR the submitted answer state genuinely belongs to `currentQuestionId`.
 */
export function shouldRevealQuestionAnswer(params: {
  studyMode: 'quiz' | 'recite' | 'flashcard';
  currentQuestionId: string | null;
  answeredQuestionId: string | null;
  submitted: boolean;
  hasRestoredSavedAttempt: boolean;
}): boolean {
  if (!params.currentQuestionId) return false;
  if (params.studyMode === 'recite') return true;
  if (params.studyMode !== 'quiz') return false;
  if (
    params.submitted &&
    params.answeredQuestionId === params.currentQuestionId
  ) {
    return true;
  }
  return params.hasRestoredSavedAttempt;
}

export function shouldSuppressSwipeClick(params: {
  nowMs: number;
  lockUntilMs: number;
  touchMovedPastThreshold: boolean;
}): boolean {
  return (
    params.touchMovedPastThreshold || params.nowMs < params.lockUntilMs
  );
}


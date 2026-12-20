import type {
  ChapterId,
  Question,
  QuestionType,
  UserStudyState,
} from '../types/quiz';

const PRACTICE_POS_PREFIX = 'medstats_practice_pos_v1_';
const SESSION_DRAFT_PREFIX = 'medstats_session_draft_v1_';

export type PracticeTypeKey = QuestionType | 'all';

export interface BankPracticePosition {
  lastTypeFilter: PracticeTypeKey;
  lastChapterFilter: ChapterId | 'all';
  /** Last visited questionId for each question type filter */
  byType: Partial<Record<PracticeTypeKey, string>>;
  /** Timestamps when each type slot was explicitly visited */
  byTypeUpdatedAt?: Partial<Record<PracticeTypeKey, number>>;
  updatedAt: number;
}

export function loadBankPracticePosition(
  bankId: string | null
): BankPracticePosition | null {
  if (!bankId) return null;
  try {
    const raw = window.localStorage.getItem(`${PRACTICE_POS_PREFIX}${bankId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BankPracticePosition>;
    const validTypes: PracticeTypeKey[] = [
      'all',
      'single',
      'multiple',
      'fill_blank',
      'term',
      'short',
      'case',
    ];
    const lastTypeFilter: PracticeTypeKey =
      parsed.lastTypeFilter && validTypes.includes(parsed.lastTypeFilter)
        ? parsed.lastTypeFilter
        : 'all';
    const lastChapterFilter =
      typeof parsed.lastChapterFilter === 'string' && parsed.lastChapterFilter
        ? parsed.lastChapterFilter
        : 'all';
    const byType: Partial<Record<PracticeTypeKey, string>> = {};
    if (parsed.byType && typeof parsed.byType === 'object') {
      for (const k of validTypes) {
        const val = parsed.byType[k];
        if (typeof val === 'string' && val.trim()) {
          byType[k] = val;
        }
      }
    }
    const byTypeUpdatedAt: Partial<Record<PracticeTypeKey, number>> = {};
    if (parsed.byTypeUpdatedAt && typeof parsed.byTypeUpdatedAt === 'object') {
      for (const k of validTypes) {
        const ts = parsed.byTypeUpdatedAt[k];
        if (typeof ts === 'number' && Number.isFinite(ts)) {
          byTypeUpdatedAt[k] = ts;
        }
      }
    }
    return {
      lastTypeFilter,
      lastChapterFilter,
      byType,
      byTypeUpdatedAt,
      updatedAt:
        typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveBankPracticePosition(
  bankId: string | null,
  update: {
    typeFilter: PracticeTypeKey;
    chapterFilter: ChapterId | 'all';
    questionId: string | null;
    alsoRecordQuestionType?: QuestionType;
  }
): void {
  if (!bankId) return;
  try {
    const prev = loadBankPracticePosition(bankId);
    const now = Date.now();
    const byType: Partial<Record<PracticeTypeKey, string>> = {
      ...(prev?.byType ?? {}),
    };
    const byTypeUpdatedAt: Partial<Record<PracticeTypeKey, number>> = {
      ...(prev?.byTypeUpdatedAt ?? {}),
    };

    if (update.questionId) {
      byType[update.typeFilter] = update.questionId;
      byTypeUpdatedAt[update.typeFilter] = now;
      if (
        update.typeFilter === 'all' &&
        update.alsoRecordQuestionType
      ) {
        byType[update.alsoRecordQuestionType] = update.questionId;
        byTypeUpdatedAt[update.alsoRecordQuestionType] = now;
      }
    }

    const next: BankPracticePosition = {
      lastTypeFilter: update.typeFilter,
      lastChapterFilter: update.chapterFilter,
      byType,
      byTypeUpdatedAt,
      updatedAt: now,
    };
    window.localStorage.setItem(
      `${PRACTICE_POS_PREFIX}${bankId}`,
      JSON.stringify(next)
    );
  } catch {
    // Ignore storage quota errors silently
  }
}

/**
 * Smart target-index resolver for PracticeView:
 * - When returning to the same type/page: restores exact saved questionId.
 * - When switching to a specific type filter (e.g. from 'all' -> 'single'):
 *   inspects `studyState` to locate the latest unanswered question right after the
 *   most recently answered question of that type (or the first unanswered / last interacted one).
 */
export function resolveSmartPracticeIndex(params: {
  displayedQuestions: Question[];
  studyState: UserStudyState;
  savedPos: BankPracticePosition | null;
  typeFilter: PracticeTypeKey;
  isManualTypeSwitch: boolean;
}): number {
  const {
    displayedQuestions,
    studyState,
    savedPos,
    typeFilter,
    isManualTypeSwitch,
  } = params;

  if (displayedQuestions.length === 0) return 0;

  const savedId = savedPos?.byType?.[typeFilter];
  const savedIdx = savedId
    ? displayedQuestions.findIndex((q) => q.id === savedId)
    : -1;

  // Find latest answered question within the current filtered list from studyState
  let latestAnsweredIdx = -1;
  let latestAnsweredAt = 0;
  let firstUnansweredIdx = -1;

  for (let i = 0; i < displayedQuestions.length; i += 1) {
    const q = displayedQuestions[i];
    const prog = studyState.progressById[q.id];
    const answered = Boolean(prog && prog.attempts > 0);
    if (!answered && firstUnansweredIdx === -1) {
      firstUnansweredIdx = i;
    }
    if (answered && prog && prog.lastAnsweredAt > latestAnsweredAt) {
      latestAnsweredAt = prog.lastAnsweredAt;
      latestAnsweredIdx = i;
    }
  }

  // On manual switch into a specific type filter, prioritize studyState progress so users
  // who practiced some questions under "全部题型" land right on the newest uncompleted or last-interacted item.
  if (isManualTypeSwitch && typeFilter !== 'all') {
    if (latestAnsweredIdx >= 0) {
      // Check if there is an unanswered question immediately following the latest answered one
      const nextUnansweredAfterLatest = displayedQuestions.findIndex(
        (q, idx) =>
          idx > latestAnsweredIdx &&
          !(studyState.progressById[q.id]?.attempts > 0)
      );
      if (nextUnansweredAfterLatest >= 0) {
        return nextUnansweredAfterLatest;
      }
      if (firstUnansweredIdx >= 0) {
        return firstUnansweredIdx;
      }
      return latestAnsweredIdx;
    }
    if (savedIdx >= 0) return savedIdx;
    if (firstUnansweredIdx >= 0) return firstUnansweredIdx;
    return 0;
  }

  // Returning to PracticeView or switching back to 'all': restore exact saved position first
  if (savedIdx >= 0) {
    return savedIdx;
  }

  // Fallback to studyState.lastQuestionId if present in this list
  if (studyState.lastQuestionId) {
    const lastIdx = displayedQuestions.findIndex(
      (q) => q.id === studyState.lastQuestionId
    );
    if (lastIdx >= 0) return lastIdx;
  }

  // Fallback to first unanswered, then latest answered, then 0
  if (firstUnansweredIdx >= 0) return firstUnansweredIdx;
  if (latestAnsweredIdx >= 0) return latestAnsweredIdx;
  return 0;
}

// =============================================================================
// Unfinished Session Drafts for Standard Mock Exam & 3 Mini-Games
// =============================================================================

export type SessionDraftKind = 'standard_exam' | 'rogue' | 'paper' | 'ranked';

function getDraftStorageKey(kind: SessionDraftKind, bankId: string): string {
  return `${SESSION_DRAFT_PREFIX}${kind}_${bankId}`;
}

export function saveSessionDraft<T>(
  kind: SessionDraftKind,
  bankId: string | null,
  data: T
): void {
  if (!bankId) return;
  try {
    window.localStorage.setItem(
      getDraftStorageKey(kind, bankId),
      JSON.stringify({
        savedAt: Date.now(),
        data,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSessionDraft<T>(
  kind: SessionDraftKind,
  bankId: string | null
): { savedAt: number; data: T } | null {
  if (!bankId) return null;
  try {
    const raw = window.localStorage.getItem(getDraftStorageKey(kind, bankId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; data?: T };
    if (!parsed || typeof parsed !== 'object' || !parsed.data) return null;
    return {
      savedAt:
        typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
      data: parsed.data,
    };
  } catch {
    return null;
  }
}

export function clearSessionDraft(
  kind: SessionDraftKind,
  bankId: string | null
): void {
  if (!bankId) return;
  try {
    window.localStorage.removeItem(getDraftStorageKey(kind, bankId));
  } catch {
    // Ignore
  }
}

const ALL_DRAFT_KINDS: SessionDraftKind[] = [
  'standard_exam',
  'rogue',
  'paper',
  'ranked',
];

export function clearBankSessionDrafts(bankId: string | null): void {
  if (!bankId) return;
  try {
    window.localStorage.removeItem(`${PRACTICE_POS_PREFIX}${bankId}`);
    for (const kind of ALL_DRAFT_KINDS) {
      window.localStorage.removeItem(getDraftStorageKey(kind, bankId));
    }
  } catch {
    // Ignore
  }
}

export function hasAnyActiveSessionDraft(
  bankId: string | null,
  focusMode = false
): boolean {
  if (!bankId) return false;
  const kinds: SessionDraftKind[] = focusMode
    ? ['standard_exam']
    : ALL_DRAFT_KINDS;
  return kinds.some((kind) => loadSessionDraft(kind, bankId) !== null);
}


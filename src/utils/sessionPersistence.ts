import type {
  ChapterId,
  Question,
  QuestionType,
  UserStudyState,
} from '../types/quiz';

const PRACTICE_POS_PREFIX = 'medstats_practice_pos_v1_';
const WRONG_SESSION_PREFIX = 'medstats_wrong_session_v1_';
const SESSION_DRAFT_PREFIX = 'medstats_session_draft_v1_';

export type PracticeTypeKey = QuestionType | 'all';
export type PracticeStudyMode = 'quiz' | 'recite' | 'flashcard';

export const QUESTION_TYPE_ORDER: readonly QuestionType[] = [
  'single',
  'multiple',
  'matching',
  'fill_blank',
  'term',
  'short',
  'case',
] as const;

const VALID_QUESTION_TYPE_SET = new Set<string>(QUESTION_TYPE_ORDER);

/** Normalizes any input into a deduplicated QuestionType[] sorted by canonical QUESTION_TYPE_ORDER. Empty array means "全部题型". */
export function normalizeSelectedTypes(raw: unknown): QuestionType[] {
  if (!Array.isArray(raw)) return [];
  const picked = new Set<QuestionType>();
  for (const item of raw) {
    if (typeof item === 'string' && VALID_QUESTION_TYPE_SET.has(item)) {
      picked.add(item as QuestionType);
    }
  }
  return QUESTION_TYPE_ORDER.filter((t) => picked.has(t));
}

/** Mutually exclusive toggle: 'all' clears to []; concrete types toggle individually and auto-fallback to [] when empty. */
export function toggleSelectedQuestionType(
  current: readonly QuestionType[],
  target: PracticeTypeKey
): QuestionType[] {
  if (target === 'all') return [];
  const nextSet = new Set<QuestionType>(normalizeSelectedTypes([...current]));
  if (nextSet.has(target)) {
    nextSet.delete(target);
  } else {
    nextSet.add(target);
  }
  return QUESTION_TYPE_ORDER.filter((t) => nextSet.has(t));
}

/** Formats QuestionType[] into a canonical position/transition key: [] -> 'all', ['multiple','single'] -> 'single+multiple'. */
export function formatTypeSelectionKey(
  selectedTypes: readonly QuestionType[]
): string {
  const normalized = normalizeSelectedTypes([...selectedTypes]);
  return normalized.length === 0 ? 'all' : normalized.join('+');
}

/** Parses a canonical type combo key back to QuestionType[]. */
export function parseTypeSelectionKey(raw: string): QuestionType[] {
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'all') return [];
  return normalizeSelectedTypes(trimmed.split('+'));
}

export function normalizeShuffleSeed(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  const intSeed = Math.floor(Math.abs(raw));
  return intSeed >= 1 ? intSeed : undefined;
}

export function generateShuffleSeed(prevSeed?: number): number {
  const base = ((Date.now() % 900_000) + Math.floor(Math.random() * 99_999) + 1) % 999_999;
  const candidate = base >= 1 ? base : 1;
  if (prevSeed && candidate === prevSeed) {
    return (candidate + 137) % 999_999 || 138;
  }
  return candidate;
}

function normalizeStudyMode(raw: unknown): PracticeStudyMode | undefined {
  if (raw === 'quiz' || raw === 'recite' || raw === 'flashcard') return raw;
  return undefined;
}

function isValidTypeComboKey(key: string): boolean {
  if (key === 'all') return true;
  const parsed = parseTypeSelectionKey(key);
  return parsed.length > 0 && formatTypeSelectionKey(parsed) === key;
}

export interface BankPracticePosition {
  lastTypeFilter: PracticeTypeKey;
  /** Canonical multi-select question types ([] = 全部题型) */
  lastTypeFilters?: QuestionType[];
  lastChapterFilter: ChapterId | 'all';
  /** Persistent shuffle seed for this bank so leaving/returning keeps the exact shuffled deck */
  shuffleSeed?: number;
  /** Last active study mode (quiz / recite / flashcard) */
  lastStudyMode?: PracticeStudyMode;
  /** Last visited questionId for each question type or multi-type combo key (e.g. 'all', 'single', 'single+multiple') */
  byType: Partial<Record<string, string>>;
  /** Independent last-parked question ID in wrong-book / Kaoshibao wrong-book mode */
  lastWrongQuestionId?: string;
  /** Timestamps when each type slot was explicitly visited */
  byTypeUpdatedAt?: Partial<Record<string, number>>;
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
    const validLegacyTypes: PracticeTypeKey[] = [
      'all',
      ...QUESTION_TYPE_ORDER,
    ];
    const lastTypeFilter: PracticeTypeKey =
      parsed.lastTypeFilter && validLegacyTypes.includes(parsed.lastTypeFilter)
        ? parsed.lastTypeFilter
        : 'all';
    const lastTypeFilters: QuestionType[] = Array.isArray(parsed.lastTypeFilters)
      ? normalizeSelectedTypes(parsed.lastTypeFilters)
      : lastTypeFilter !== 'all'
      ? [lastTypeFilter]
      : [];
    const lastChapterFilter =
      typeof parsed.lastChapterFilter === 'string' && parsed.lastChapterFilter
        ? parsed.lastChapterFilter
        : 'all';
    const byType: Partial<Record<string, string>> = {};
    if (parsed.byType && typeof parsed.byType === 'object') {
      for (const [k, val] of Object.entries(parsed.byType)) {
        if (isValidTypeComboKey(k) && typeof val === 'string' && val.trim()) {
          byType[k] = val;
        }
      }
    }
    const byTypeUpdatedAt: Partial<Record<string, number>> = {};
    if (parsed.byTypeUpdatedAt && typeof parsed.byTypeUpdatedAt === 'object') {
      for (const [k, ts] of Object.entries(parsed.byTypeUpdatedAt)) {
        if (
          isValidTypeComboKey(k) &&
          typeof ts === 'number' &&
          Number.isFinite(ts)
        ) {
          byTypeUpdatedAt[k] = ts;
        }
      }
    }
    const shuffleSeed = normalizeShuffleSeed(parsed.shuffleSeed);
    const lastStudyMode = normalizeStudyMode(parsed.lastStudyMode);
    const lastWrongQuestionId =
      typeof parsed.lastWrongQuestionId === 'string' &&
      parsed.lastWrongQuestionId.trim()
        ? parsed.lastWrongQuestionId.trim()
        : undefined;
    return {
      lastTypeFilter:
        lastTypeFilters.length === 1 ? lastTypeFilters[0] : 'all',
      lastTypeFilters,
      lastChapterFilter,
      ...(shuffleSeed !== undefined ? { shuffleSeed } : {}),
      ...(lastStudyMode ? { lastStudyMode } : {}),
      ...(lastWrongQuestionId ? { lastWrongQuestionId } : {}),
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
    typeFilter?: PracticeTypeKey;
    typeFilters?: readonly QuestionType[];
    chapterFilter: ChapterId | 'all';
    questionId: string | null;
    alsoRecordQuestionType?: QuestionType;
    shuffleSeed?: number;
    studyMode?: PracticeStudyMode;
  }
): void {
  if (!bankId) return;
  try {
    const prev = loadBankPracticePosition(bankId);
    const now = Date.now();
    const byType: Partial<Record<string, string>> = {
      ...(prev?.byType ?? {}),
    };
    const byTypeUpdatedAt: Partial<Record<string, number>> = {
      ...(prev?.byTypeUpdatedAt ?? {}),
    };

    const resolvedTypes: QuestionType[] = Array.isArray(update.typeFilters)
      ? normalizeSelectedTypes([...update.typeFilters])
      : update.typeFilter && update.typeFilter !== 'all'
      ? [update.typeFilter]
      : update.typeFilter === 'all'
      ? []
      : prev?.lastTypeFilters ?? [];

    const slotKey = formatTypeSelectionKey(resolvedTypes);
    const legacyTypeFilter: PracticeTypeKey =
      resolvedTypes.length === 1 ? resolvedTypes[0] : 'all';

    if (update.questionId) {
      byType[slotKey] = update.questionId;
      byTypeUpdatedAt[slotKey] = now;
      if (slotKey === 'all' && update.alsoRecordQuestionType) {
        byType[update.alsoRecordQuestionType] = update.questionId;
        byTypeUpdatedAt[update.alsoRecordQuestionType] = now;
      }
    }

    const resolvedSeed =
      normalizeShuffleSeed(update.shuffleSeed) ?? prev?.shuffleSeed;
    const resolvedStudyMode =
      normalizeStudyMode(update.studyMode) ?? prev?.lastStudyMode;

    const next: BankPracticePosition = {
      lastTypeFilter: legacyTypeFilter,
      lastTypeFilters: resolvedTypes,
      lastChapterFilter: update.chapterFilter,
      ...(resolvedSeed !== undefined ? { shuffleSeed: resolvedSeed } : {}),
      ...(resolvedStudyMode ? { lastStudyMode: resolvedStudyMode } : {}),
      ...(prev?.lastWrongQuestionId
        ? { lastWrongQuestionId: prev.lastWrongQuestionId }
        : {}),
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
 * Updates only the bank's independent wrong-book resume position (`lastWrongQuestionId`)
 * without mutating normal practice filters, `byType`, `shuffleSeed`, or `lastStudyMode`.
 */
export function saveLastWrongQuestionId(
  bankId: string | null,
  questionId: string | null
): void {
  if (!bankId) return;
  try {
    const prev = loadBankPracticePosition(bankId);
    const next: BankPracticePosition = {
      lastTypeFilter: prev?.lastTypeFilter ?? 'all',
      lastTypeFilters: prev?.lastTypeFilters ?? [],
      lastChapterFilter: prev?.lastChapterFilter ?? 'all',
      ...(prev?.shuffleSeed !== undefined
        ? { shuffleSeed: prev.shuffleSeed }
        : {}),
      ...(prev?.lastStudyMode ? { lastStudyMode: prev.lastStudyMode } : {}),
      ...(questionId && questionId.trim()
        ? { lastWrongQuestionId: questionId.trim() }
        : {}),
      byType: prev?.byType ?? {},
      byTypeUpdatedAt: prev?.byTypeUpdatedAt ?? {},
      updatedAt: prev?.updatedAt ?? Date.now(),
    };
    window.localStorage.setItem(
      `${PRACTICE_POS_PREFIX}${bankId}`,
      JSON.stringify(next)
    );
  } catch {
    // Ignore storage quota errors silently
  }
}

// =============================================================================
// Per-Bank Wrong-Book Practice Session Persistence
// =============================================================================

export interface BankWrongSessionAnswer {
  isCorrect: boolean;
  selectedKeys: string[];
  answeredAt: number;
}

export interface BankWrongSessionState {
  lastWrongQuestionId: string | null;
  answeredById: Record<string, BankWrongSessionAnswer>;
  retainedIds: string[];
  frozenOrderIds: string[];
  filterSignature: string;
  updatedAt: number;
}

export function buildWrongSessionFilterSignature(params: {
  archiveTab: 'active' | 'archived';
  timeRange: string;
  chapterId: string;
  tag: string;
  onlyWithNotes: boolean;
  sortBy: string;
  shuffleMode: boolean;
  shuffleSeed: number;
}): string {
  return [
    params.archiveTab,
    params.timeRange,
    params.chapterId,
    params.tag,
    params.onlyWithNotes ? '1' : '0',
    params.sortBy,
    params.shuffleMode ? String(params.shuffleSeed) : '0',
  ].join('|');
}

function sanitizeUniqueStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function loadBankWrongSession(
  bankId: string | null
): BankWrongSessionState | null {
  if (!bankId) return null;
  try {
    const raw = window.localStorage.getItem(`${WRONG_SESSION_PREFIX}${bankId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BankWrongSessionState>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    if (typeof parsed.filterSignature !== 'string') {
      return null;
    }
    const answeredById: Record<string, BankWrongSessionAnswer> = {};
    if (parsed.answeredById && typeof parsed.answeredById === 'object' && !Array.isArray(parsed.answeredById)) {
      for (const [qid, entry] of Object.entries(parsed.answeredById)) {
        if (!qid.trim() || !entry || typeof entry !== 'object') continue;
        const ans = entry as Partial<BankWrongSessionAnswer>;
        if (typeof ans.isCorrect !== 'boolean') continue;
        const selectedKeys = Array.isArray(ans.selectedKeys)
          ? ans.selectedKeys.map((k) => String(k))
          : [];
        const answeredAt =
          typeof ans.answeredAt === 'number' && Number.isFinite(ans.answeredAt)
            ? ans.answeredAt
            : 0;
        answeredById[qid] = {
          isCorrect: ans.isCorrect,
          selectedKeys,
          answeredAt,
        };
      }
    }
    const lastWrongQuestionId =
      typeof parsed.lastWrongQuestionId === 'string' &&
      parsed.lastWrongQuestionId.trim()
        ? parsed.lastWrongQuestionId.trim()
        : null;
    return {
      lastWrongQuestionId,
      answeredById,
      retainedIds: sanitizeUniqueStringArray(parsed.retainedIds),
      frozenOrderIds: sanitizeUniqueStringArray(parsed.frozenOrderIds),
      filterSignature: parsed.filterSignature,
      updatedAt:
        typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
          ? parsed.updatedAt
          : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveBankWrongSession(
  bankId: string | null,
  session: BankWrongSessionState
): void {
  if (!bankId) return;
  try {
    const safeSession: BankWrongSessionState = {
      lastWrongQuestionId:
        typeof session.lastWrongQuestionId === 'string' &&
        session.lastWrongQuestionId.trim()
          ? session.lastWrongQuestionId.trim()
          : null,
      answeredById: session.answeredById ?? {},
      retainedIds: sanitizeUniqueStringArray(session.retainedIds),
      frozenOrderIds: sanitizeUniqueStringArray(session.frozenOrderIds),
      filterSignature: session.filterSignature ?? '',
      updatedAt:
        typeof session.updatedAt === 'number' && Number.isFinite(session.updatedAt)
          ? session.updatedAt
          : Date.now(),
    };
    window.localStorage.setItem(
      `${WRONG_SESSION_PREFIX}${bankId}`,
      JSON.stringify(safeSession)
    );
  } catch {
    // Ignore storage quota errors silently
  }
}

export function clearBankWrongSession(bankId: string | null): void {
  if (!bankId) return;
  try {
    window.localStorage.removeItem(`${WRONG_SESSION_PREFIX}${bankId}`);
  } catch {
    // Ignore
  }
}

/**
 * Restores a frozen wrong-book ID queue: keeps existing saved IDs that are still live or retained
 * in their exact original order, and gently appends any newly-added wrong question IDs at the tail.
 */
export function restoreWrongOrderIds(
  savedOrderIds: readonly string[],
  liveIds: readonly string[],
  retainedIds: readonly string[] = []
): string[] {
  const validSet = new Set<string>([...liveIds, ...retainedIds]);
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const id of savedOrderIds) {
    if (!validSet.has(id) || seen.has(id)) continue;
    seen.add(id);
    ordered.push(id);
  }
  for (const id of liveIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    ordered.push(id);
  }
  return ordered;
}

/** Resolves the clamped wrong-book resume index by question ID. */
export function resolveWrongSessionIndex(
  orderedIds: readonly string[],
  lastWrongQuestionId: string | null,
  fallbackIndex = 0
): number {
  if (orderedIds.length === 0) return 0;
  if (lastWrongQuestionId) {
    const idx = orderedIds.indexOf(lastWrongQuestionId);
    if (idx >= 0) return idx;
  }
  return Math.max(0, Math.min(orderedIds.length - 1, fallbackIndex));
}

/**
 * Smart target-index resolver for PracticeView:
 * - When returning to the same type/combo/page: restores exact saved questionId.
 * - When manually switching to a specific type filter (or combo key):
 *   inspects `studyState` to locate the latest unanswered question right after the
 *   most recently answered question in that set (or the first unanswered / saved / last interacted one).
 */
export function resolveSmartPracticeIndex(params: {
  displayedQuestions: Question[];
  studyState: UserStudyState;
  savedPos: BankPracticePosition | null;
  typeFilter: string;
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

  // On manual switch into a specific type/combo filter, prefer saved slot if already explicitly visited
  // for combos, or next unanswered after latest answered.
  if (isManualTypeSwitch && typeFilter !== 'all') {
    if (latestAnsweredIdx >= 0) {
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
    window.localStorage.removeItem(`${WRONG_SESSION_PREFIX}${bankId}`);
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


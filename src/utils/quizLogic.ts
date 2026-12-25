import type {
  ChapterId,
  ChapterInfo,
  ChapterStat,
  MatchingSubQuestion,
  OverallStats,
  Question,
  QuestionProgress,
  QuestionType,
  UserStudyState,
} from '../types/quiz';

export const EMPTY_STUDY_STATE: UserStudyState = {
  progressById: {},
  bookmarks: [],
  examHistory: [],
  lastQuestionId: null,
};

export function isSubjectiveQuestion(type: QuestionType): boolean {
  return type === 'term' || type === 'short' || type === 'case';
}

export function isObjectiveQuestion(type: QuestionType): boolean {
  return type === 'single' || type === 'multiple';
}

export function isMatchingQuestion(type: QuestionType): boolean {
  return type === 'matching';
}

export function isFillBlankQuestion(type: QuestionType): boolean {
  return type === 'fill_blank';
}

export function isAutoGradableQuestion(type: QuestionType): boolean {
  return (
    isObjectiveQuestion(type) ||
    isMatchingQuestion(type) ||
    isFillBlankQuestion(type)
  );
}

export function countStemBlanks(stem: string): number {
  const matches = stem.match(/_{3,}/g);
  return matches ? matches.length : 0;
}

export function normalizeFillBlankAnswers(
  question: Pick<Question, 'stem' | 'answers' | 'answerSummary'>
): string[][] {
  const result: string[][] = [];
  if (Array.isArray(question.answers)) {
    for (const entry of question.answers as unknown[]) {
      if (Array.isArray(entry)) {
        const synonyms = entry
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean);
        if (synonyms.length > 0) {
          result.push(Array.from(new Set(synonyms)));
        }
      } else if (typeof entry === 'string' && entry.trim()) {
        result.push([entry.trim()]);
      }
    }
  }

  if (result.length > 0) {
    return result;
  }

  const stemBlanks = countStemBlanks(question.stem);
  const summary = (question.answerSummary ?? '').trim();
  if (summary && summary !== '待补充参考答案') {
    const parts = summary
      .split(/[；;\n]+/)
      .map((s) => s.replace(/^(?:第?\s*\d+\s*空[:：]?\s*)/, '').trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return parts.map((part) => {
        const syns = part
          .split(/[/|｜]/)
          .map((s) => s.trim())
          .filter(Boolean);
        return syns.length > 0 ? syns : [part];
      });
    }
  }

  const fallbackCount = Math.max(1, stemBlanks);
  return Array.from({ length: fallbackCount }, () => []);
}

export function gradeFillBlankItem(
  userInput: string,
  acceptedAnswers: string[]
): boolean {
  const normalizedUser = (userInput ?? '').trim().toLowerCase();
  if (!normalizedUser) return false;
  return acceptedAnswers.some(
    (ans) => ans.trim().toLowerCase() === normalizedUser
  );
}

export function gradeFillBlankQuestion(
  question: Pick<Question, 'stem' | 'answers' | 'answerSummary'>,
  userInputs: string[]
): {
  allCorrect: boolean;
  perBlank: boolean[];
  expected: string[][];
} {
  const expected = normalizeFillBlankAnswers(question);
  const perBlank = expected.map((accepted, idx) =>
    gradeFillBlankItem(userInputs[idx] ?? '', accepted)
  );
  const allCorrect = perBlank.length > 0 && perBlank.every(Boolean);
  return { allCorrect, perBlank, expected };
}

export function normalizeMatchingSubQuestions(
  question: Pick<Question, 'subQuestions' | 'correctAnswers'>
): MatchingSubQuestion[] {
  if (!Array.isArray(question.subQuestions)) return [];
  return question.subQuestions
    .map((sq, idx) => {
      const rawAns =
        (typeof sq?.answer === 'string' && sq.answer.trim()) ||
        (Array.isArray(question.correctAnswers) &&
        typeof question.correctAnswers[idx] === 'string'
          ? question.correctAnswers[idx]
          : '');
      const letterMatch = rawAns.toUpperCase().match(/[A-Z]/);
      return {
        id:
          typeof sq?.id === 'string' && sq.id.trim()
            ? sq.id.trim()
            : `sub-${idx + 1}`,
        stem: typeof sq?.stem === 'string' ? sq.stem.trim() : '',
        answer: letterMatch ? letterMatch[0] : '',
        explanation:
          typeof sq?.explanation === 'string' && sq.explanation.trim()
            ? sq.explanation.trim()
            : undefined,
      };
    })
    .filter((sq) => Boolean(sq.stem));
}

export function gradeMatchingQuestion(
  question: Pick<Question, 'subQuestions' | 'correctAnswers'>,
  userSelections: string[]
): {
  allCorrect: boolean;
  perSub: boolean[];
  expected: string[];
} {
  const subs = normalizeMatchingSubQuestions(question);
  const expected = subs.map((sq) => sq.answer.trim().toUpperCase());
  const perSub = expected.map((exp, idx) => {
    const picked = (userSelections[idx] ?? '').trim().toUpperCase();
    return Boolean(exp) && picked === exp;
  });
  const allCorrect = perSub.length > 0 && perSub.every(Boolean);
  return { allCorrect, perSub, expected };
}

/**
 * Checks whether the user's selected option keys or fill-in-the-blank responses match the correct answers.
 * For subjective questions ('term' | 'short' | 'case'), grading uses explicit self-assessment via `selfAssessedCorrect`.
 */
export function gradeQuestion(
  question: Question,
  selectedKeys: string[],
  selfAssessedCorrect?: boolean
): boolean {
  if (isSubjectiveQuestion(question.type)) {
    return Boolean(selfAssessedCorrect);
  }
  if (isMatchingQuestion(question.type)) {
    return gradeMatchingQuestion(question, selectedKeys).allCorrect;
  }
  if (isFillBlankQuestion(question.type)) {
    return gradeFillBlankQuestion(question, selectedKeys).allCorrect;
  }
  const normalizedSelected = [...new Set(selectedKeys)].sort();
  const normalizedCorrect = [...new Set(question.correctAnswers)].sort();
  if (normalizedSelected.length !== normalizedCorrect.length) {
    return false;
  }
  return normalizedSelected.every((val, idx) => val === normalizedCorrect[idx]);
}

/**
 * Records a user attempt on a question, updating accuracy stats and active wrong-question book.
 * - Wrong answer always adds the question to `inWrongBook`.
 * - Correct answer keeps `inWrongBook` true unless `clearWrongOnCorrect` is true
 *   (or the user explicitly removes it from the wrong book).
 */
export function getLocalStudyDateKey(timestamp = Date.now()): string {
  const d = new Date(timestamp);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isActiveWrongProgress(progress?: QuestionProgress): boolean {
  return Boolean(progress?.inWrongBook && !progress?.archived);
}

export function getWrongTimestamp(progress?: QuestionProgress): number {
  if (!progress) return 0;
  if (typeof progress.lastWrongAt === 'number' && progress.lastWrongAt > 0) {
    return progress.lastWrongAt;
  }
  if (typeof progress.lastAnsweredAt === 'number' && progress.lastAnsweredAt > 0) {
    return progress.lastAnsweredAt;
  }
  return 0;
}

export function getFirstWrongTimestamp(progress?: QuestionProgress): number {
  if (!progress) return 0;
  if (typeof progress.firstWrongAt === 'number' && progress.firstWrongAt > 0) {
    return progress.firstWrongAt;
  }
  if (typeof progress.lastWrongAt === 'number' && progress.lastWrongAt > 0) {
    return progress.lastWrongAt;
  }
  if (typeof progress.lastAnsweredAt === 'number' && progress.lastAnsweredAt > 0) {
    return progress.lastAnsweredAt;
  }
  return 0;
}

export type WrongTimeRange = 'all' | 'today' | '7d' | 'earlier';

export function matchesWrongTimeRange(
  progress: QuestionProgress | undefined,
  range: WrongTimeRange,
  now = Date.now()
): boolean {
  if (range === 'all') return true;
  const ts = getWrongTimestamp(progress);
  if (!ts) {
    return range === 'earlier';
  }
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const todayStartMs = startOfToday.getTime();
  const sevenDaysStartMs = todayStartMs - 6 * 24 * 60 * 60 * 1000;

  if (range === 'today') {
    return ts >= todayStartMs;
  }
  if (range === '7d') {
    return ts >= sevenDaysStartMs;
  }
  return ts < sevenDaysStartMs;
}

export function recordAttempt(
  state: UserStudyState,
  question: Question,
  selectedKeys: string[],
  isCorrect: boolean,
  options?: {
    clearWrongOnCorrect?: boolean;
    /** Number of correct answers across all modes required to auto-remove a question from the wrong book */
    wrongClearThreshold?: number;
    userNote?: string;
    timestamp?: number;
    streakAfterAttempt?: number;
    /** When true (e.g. wrong-book drill), keep existing state.lastQuestionId untouched */
    skipLastQuestionId?: boolean;
  }
): UserStudyState {
  const now = options?.timestamp ?? Date.now();
  const prev = state.progressById[question.id];

  const wasInWrongBook = prev?.inWrongBook ?? false;
  const prevClearStreak = Math.max(0, prev?.wrongClearStreak ?? 0);

  let nextInWrongBook: boolean;
  let nextWrongClearStreak: number;

  if (!isCorrect) {
    nextInWrongBook = true;
    nextWrongClearStreak = 0;
  } else if (!wasInWrongBook) {
    nextInWrongBook = false;
    nextWrongClearStreak = 0;
  } else if (typeof options?.wrongClearThreshold === 'number') {
    const rawThreshold = Math.round(options.wrongClearThreshold);
    if (rawThreshold <= 0) {
      // 0 = 仅手动移除（永不自动移出错题本）
      nextInWrongBook = true;
      nextWrongClearStreak = prevClearStreak + 1;
    } else {
      const candidateStreak = prevClearStreak + 1;
      if (candidateStreak >= rawThreshold) {
        nextInWrongBook = false;
        nextWrongClearStreak = 0;
      } else {
        nextInWrongBook = true;
        nextWrongClearStreak = candidateStreak;
      }
    }
  } else {
    nextInWrongBook = options?.clearWrongOnCorrect ? false : wasInWrongBook;
    nextWrongClearStreak = nextInWrongBook ? prevClearStreak + 1 : 0;
  }

  const nextArchived = !isCorrect
    ? false
    : !nextInWrongBook
    ? false
    : Boolean(prev?.archived);
  const nextArchivedAt = nextArchived ? prev?.archivedAt : undefined;
  const nextLastWrongAt = !isCorrect ? now : prev?.lastWrongAt;
  const nextFirstWrongAt = !nextInWrongBook
    ? undefined
    : !isCorrect && (!wasInWrongBook || !prev?.firstWrongAt)
    ? now
    : prev?.firstWrongAt ?? (!isCorrect ? now : undefined);

  const updated: QuestionProgress = {
    questionId: question.id,
    attempts: (prev?.attempts ?? 0) + 1,
    correctCount: (prev?.correctCount ?? 0) + (isCorrect ? 1 : 0),
    wrongCount: (prev?.wrongCount ?? 0) + (isCorrect ? 0 : 1),
    lastCorrect: isCorrect,
    lastSelected: [...selectedKeys],
    inWrongBook: nextInWrongBook,
    userNote: options?.userNote !== undefined ? options.userNote : prev?.userNote,
    lastAnsweredAt: now,
    lastWrongAt: nextLastWrongAt,
    firstWrongAt: nextFirstWrongAt,
    archived: nextArchived,
    archivedAt: nextArchivedAt,
    wrongClearStreak: nextWrongClearStreak,
  };

  const dateKey = getLocalStudyDateKey(now);
  const prevDaily = state.dailyHistory?.[dateKey];
  const candidateStreak =
    typeof options?.streakAfterAttempt === 'number'
      ? Math.max(0, Math.floor(options.streakAfterAttempt))
      : isCorrect
      ? Math.max(1, prevDaily?.bestStreak ?? 0)
      : prevDaily?.bestStreak ?? 0;

  const nextDailyHistory = {
    ...(state.dailyHistory ?? {}),
    [dateKey]: {
      dateKey,
      attempts: (prevDaily?.attempts ?? 0) + 1,
      correct: (prevDaily?.correct ?? 0) + (isCorrect ? 1 : 0),
      bestStreak: Math.max(prevDaily?.bestStreak ?? 0, candidateStreak),
    },
  };

  return {
    ...state,
    lastQuestionId: options?.skipLastQuestionId
      ? state.lastQuestionId
      : question.id,
    progressById: {
      ...state.progressById,
      [question.id]: updated,
    },
    dailyHistory: nextDailyHistory,
  };
}

export function removeFromWrongBook(
  state: UserStudyState,
  questionId: string
): UserStudyState {
  const prev = state.progressById[questionId];
  if (!prev) return state;
  return {
    ...state,
    progressById: {
      ...state.progressById,
      [questionId]: {
        ...prev,
        inWrongBook: false,
        archived: false,
        archivedAt: undefined,
        wrongClearStreak: 0,
      },
    },
  };
}

export function clearAllWrongBook(state: UserStudyState): UserStudyState {
  const nextProgressById: Record<string, QuestionProgress> = {};
  let changed = false;
  for (const [qId, prog] of Object.entries(state.progressById)) {
    if (prog.inWrongBook || prog.archived || (prog.wrongClearStreak ?? 0) > 0) {
      changed = true;
      nextProgressById[qId] = {
        ...prog,
        inWrongBook: false,
        archived: false,
        archivedAt: undefined,
        wrongClearStreak: 0,
      };
    } else {
      nextProgressById[qId] = prog;
    }
  }
  if (!changed) return state;
  return {
    ...state,
    progressById: nextProgressById,
  };
}

export function setWrongQuestionArchived(
  state: UserStudyState,
  questionId: string,
  archived: boolean,
  timestamp = Date.now()
): UserStudyState {
  const prev = state.progressById[questionId];
  if (!prev || !prev.inWrongBook) return state;
  return {
    ...state,
    progressById: {
      ...state.progressById,
      [questionId]: {
        ...prev,
        archived,
        archivedAt: archived ? timestamp : undefined,
      },
    },
  };
}

export function toggleBookmark(
  state: UserStudyState,
  questionId: string
): UserStudyState {
  const exists = state.bookmarks.includes(questionId);
  return {
    ...state,
    bookmarks: exists
      ? state.bookmarks.filter((id) => id !== questionId)
      : [...state.bookmarks, questionId],
  };
}

export function computeOverallStats(
  questions: Question[],
  state: UserStudyState
): OverallStats {
  let practicedCount = 0;
  let masteredCount = 0;
  let wrongActiveCount = 0;
  let totalAttempts = 0;
  let totalCorrectAttempts = 0;

  for (const q of questions) {
    const p = state.progressById[q.id];
    if (p && isActiveWrongProgress(p)) {
      wrongActiveCount += 1;
    }
    if (p && p.attempts > 0) {
      practicedCount += 1;
      totalAttempts += p.attempts;
      totalCorrectAttempts += p.correctCount;
      if (p.lastCorrect && !isActiveWrongProgress(p)) {
        masteredCount += 1;
      }
    }
  }

  const totalQuestions = questions.length;
  const accuracy =
    totalAttempts > 0 ? Math.round((totalCorrectAttempts / totalAttempts) * 100) : 0;
  const completionRate =
    totalQuestions > 0 ? Math.round((practicedCount / totalQuestions) * 100) : 0;

  return {
    totalQuestions,
    practicedCount,
    masteredCount,
    wrongActiveCount,
    bookmarkCount: state.bookmarks.length,
    totalAttempts,
    accuracy,
    completionRate,
  };
}

export function computeChapterStats(
  chapters: ChapterInfo[],
  questions: Question[],
  state: UserStudyState
): ChapterStat[] {
  return chapters.map((chapter) => {
    const chapterQuestions = questions.filter((q) => q.chapterId === chapter.id);
    let practiced = 0;
    let mastered = 0;
    let wrongActive = 0;
    let attempts = 0;
    let correctAttempts = 0;

    for (const q of chapterQuestions) {
      const p = state.progressById[q.id];
      if (p && isActiveWrongProgress(p)) {
        wrongActive += 1;
      }
      if (p && p.attempts > 0) {
        practiced += 1;
        attempts += p.attempts;
        correctAttempts += p.correctCount;
        if (p.lastCorrect && !isActiveWrongProgress(p)) {
          mastered += 1;
        }
      }
    }

    const total = chapterQuestions.length;
    return {
      chapter,
      total,
      practiced,
      mastered,
      wrongActive,
      accuracy: attempts > 0 ? Math.round((correctAttempts / attempts) * 100) : 0,
      completionRate: total > 0 ? Math.round((practiced / total) * 100) : 0,
    };
  });
}

export interface QuestionFilter {
  chapterId?: ChapterId | 'all';
  type?: QuestionType | 'all';
  /** Multi-select question types; empty array means all types */
  types?: QuestionType[];
  query?: string;
  onlyWrong?: boolean;
  onlyBookmarked?: boolean;
  onlyUnanswered?: boolean;
}

export function filterQuestions(
  questions: Question[],
  state: UserStudyState,
  filter: QuestionFilter
): Question[] {
  const normalizedQuery = (filter.query ?? '').trim().toLowerCase();

  return questions.filter((q) => {
    if (filter.chapterId && filter.chapterId !== 'all' && q.chapterId !== filter.chapterId) {
      return false;
    }
    if (Array.isArray(filter.types)) {
      if (filter.types.length > 0 && !filter.types.includes(q.type)) {
        return false;
      }
    } else if (filter.type && filter.type !== 'all' && q.type !== filter.type) {
      return false;
    }
    if (filter.onlyWrong && !isActiveWrongProgress(state.progressById[q.id])) {
      return false;
    }
    if (filter.onlyBookmarked && !state.bookmarks.includes(q.id)) {
      return false;
    }
    if (filter.onlyUnanswered && (state.progressById[q.id]?.attempts ?? 0) > 0) {
      return false;
    }
    if (normalizedQuery) {
      const haystack = [
        q.stem,
        q.chapterLabel,
        q.keyPoint,
        q.answerSummary,
        q.explanation,
        ...(q.options?.map((o) => o.text) ?? []),
        ...(q.subQuestions?.flatMap((sq) => [
          sq.stem,
          sq.answer,
          sq.explanation ?? '',
        ]) ?? []),
        ...(q.answers?.flat() ?? []),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(normalizedQuery)) {
        return false;
      }
    }
    return true;
  });
}

export function getQuestionTypeLabel(type: QuestionType): string {
  switch (type) {
    case 'single':
      return '单选题';
    case 'multiple':
      return '多选题';
    case 'matching':
      return '配伍题';
    case 'fill_blank':
      return '填空题';
    case 'term':
      return '名词解释';
    case 'short':
      return '简答题';
    case 'case':
      return '综合计算';
  }
}

export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const STRUCTURED_LINE_START_RE =
  /^(?:\d+[\.、\)）]|[（(]\d+[）)]|[①②③④⑤⑥⑦⑧⑨⑩]|[A-H][\.、\)）]|[•·\-—]\s+|注[：:]|提示[：:]|问题[：:]|试问[：:]|表\s*\d+|检查结果[：:]|实验室检查[：:])/;

/**
 * Formats a question stem for natural full-width line flow:
 * - Preserves intentional double-newline (\n\n) paragraph breaks.
 * - Preserves intentional single-newline breaks before structured list/sub-item markers or tabular lines.
 * - Collapses accidental isolated single newlines (common in PDF/PPT imported stems) without adding awkward spaces inside CJK text.
 */
export function formatStemForDisplay(
  stem: string,
  type?: QuestionType
): string {
  if (!stem) return '';
  const normalized = stem.replace(/\r\n?/g, '\n').trim();
  if (!normalized.includes('\n')) return normalized;

  const isMultiLineFriendly = type === 'case' || type === 'short';

  return normalized
    .split(/\n{2,}/)
    .map((paragraph) => {
      const lines = paragraph
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      if (lines.length <= 1) return lines[0] ?? '';

      let out = lines[0];
      for (let i = 1; i < lines.length; i += 1) {
        const prev = lines[i - 1];
        const curr = lines[i];
        const keepNewline =
          STRUCTURED_LINE_START_RE.test(curr) ||
          (isMultiLineFriendly &&
            (prev.includes('|') ||
              curr.includes('|') ||
              prev.includes('\t') ||
              curr.includes('\t')));
        if (keepNewline) {
          out += `\n${curr}`;
        } else {
          const needsSpace =
            /[A-Za-z0-9.,;:!?)]$/.test(prev) && /^[A-Za-z0-9(]/.test(curr);
          out += needsSpace ? ` ${curr}` : curr;
        }
      }
      return out;
    })
    .filter((p) => p.length > 0)
    .join('\n\n');
}

export function selectMockExamQuestions(
  questions: Question[],
  count: number,
  chapterId: ChapterId | 'all' = 'all'
): Question[] {
  const pool =
    chapterId === 'all'
      ? questions.filter((q) => isAutoGradableQuestion(q.type))
      : questions.filter(
          (q) => q.chapterId === chapterId && isAutoGradableQuestion(q.type)
        );

  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, Math.min(count, shuffled.length));
}

/**
 * Deterministic Fisher-Yates shuffle given a numeric seed so question order stays stable
 * across progress/bookmark re-renders until the user explicitly reshuffles or changes filters.
 */
export function shuffleQuestions<T>(items: readonly T[], seed: number): T[] {
  const result = [...items];
  let s = (Math.floor(Math.abs(seed)) || 1) >>> 0;
  const nextRand = () => {
    // Mulberry32 PRNG
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Determines whether a touch gesture represents an intentional horizontal swipe
 * to navigate between questions without interfering with vertical scrolling.
 */
export function resolveSwipeDirection(
  deltaX: number,
  deltaY: number,
  threshold = 56
): 'next' | 'prev' | null {
  if (Math.abs(deltaX) < threshold) return null;
  if (Math.abs(deltaX) <= Math.abs(deltaY) * 1.4) return null;
  return deltaX < 0 ? 'next' : 'prev';
}

export interface RestoredQuestionViewState {
  selectedKeys: string[];
  submitted: boolean;
  lastResult: boolean | null;
  caseAnswerRevealed: boolean;
  caseNote: string;
}

/**
 * Computes the initial interactive state when displaying a question.
 * When `restoreSavedAnswer` is enabled (default) and the question has prior attempts,
 * immediately restores the user's previous choice, grading result, and explanation visibility.
 */
export function getInitialQuestionViewState(
  question: Question | null,
  progress: QuestionProgress | undefined,
  options?: { restoreSavedAnswer?: boolean }
): RestoredQuestionViewState {
  if (!question) {
    return {
      selectedKeys: [],
      submitted: false,
      lastResult: null,
      caseAnswerRevealed: false,
      caseNote: '',
    };
  }

  const shouldRestore =
    options?.restoreSavedAnswer !== false &&
    Boolean(progress && progress.attempts > 0);

  const isFill = isFillBlankQuestion(question.type);
  const isMatching = isMatchingQuestion(question.type);
  const blankCount = isFill ? normalizeFillBlankAnswers(question).length : 0;
  const subCount = isMatching ? normalizeMatchingSubQuestions(question).length : 0;

  if (shouldRestore && progress) {
    const restoredSelected = isFill
      ? Array.from({ length: blankCount }, (_, i) => progress.lastSelected[i] ?? '')
      : isMatching
      ? Array.from({ length: subCount }, (_, i) => progress.lastSelected[i] ?? '')
      : [...progress.lastSelected];
    return {
      selectedKeys: restoredSelected,
      submitted: true,
      lastResult: progress.lastCorrect,
      caseAnswerRevealed: isSubjectiveQuestion(question.type),
      caseNote: progress.userNote ?? '',
    };
  }

  return {
    selectedKeys: isFill
      ? Array.from({ length: blankCount }, () => '')
      : isMatching
      ? Array.from({ length: subCount }, () => '')
      : [],
    submitted: false,
    lastResult: null,
    caseAnswerRevealed: false,
    caseNote: progress?.userNote ?? '',
  };
}

/**
 * Clears current-round answered marks so the user can do a fresh pass,
 * while strictly preserving wrong-book records (active & archived), notes,
 * bookmarks, mock exam history, and daily history.
 */
export function resetAnswerMarks(state: UserStudyState): UserStudyState {
  const nextProgressById: Record<string, QuestionProgress> = {};
  for (const [id, prog] of Object.entries(state.progressById)) {
    if (!prog) continue;
    if (prog.inWrongBook || prog.archived) {
      nextProgressById[id] = {
        ...prog,
        attempts: 0,
        correctCount: 0,
        lastCorrect: false,
        lastSelected: [],
        lastAnsweredAt: 0,
      };
    } else if (prog.userNote && prog.userNote.trim()) {
      nextProgressById[id] = {
        ...prog,
        attempts: 0,
        correctCount: 0,
        wrongCount: 0,
        lastCorrect: false,
        lastSelected: [],
        lastAnsweredAt: 0,
      };
    }
  }
  return {
    ...state,
    progressById: nextProgressById,
    lastQuestionId: null,
  };
}

export type WrongBookSortKey = 'order' | 'wrongCount' | 'recent';

export const DEFAULT_WRONG_SORT_BY: WrongBookSortKey = 'order';

export const WRONG_BOOK_SORT_OPTIONS: ReadonlyArray<{
  id: WrongBookSortKey;
  label: string;
}> = [
  { id: 'order', label: '按题号' },
  { id: 'wrongCount', label: '出错最多' },
  { id: 'recent', label: '最早出错' },
] as const;

export function normalizeWrongSortBy(raw: unknown): WrongBookSortKey {
  if (raw === 'order') return 'order';
  if (raw === 'wrongCount' || raw === 'most_wrong') return 'wrongCount';
  if (raw === 'recent' || raw === 'earliest') return 'recent';
  return DEFAULT_WRONG_SORT_BY;
}

export function normalizeWrongTimeRange(raw: unknown): WrongTimeRange {
  if (raw === 'today' || raw === '7d' || raw === 'earlier' || raw === 'all') {
    return raw;
  }
  return 'all';
}

export function normalizeWrongArchiveTab(raw: unknown): 'active' | 'archived' {
  return raw === 'archived' ? 'archived' : 'active';
}

export interface WrongBookQueueFilterOptions {
  archiveTab: 'active' | 'archived';
  timeRange: WrongTimeRange;
  chapterId: ChapterId | 'all';
  tag: string | 'all';
  onlyWithNotes: boolean;
  /** Precomputed set of question IDs that currently have non-empty pitfall notes */
  questionIdsWithNotes?: ReadonlySet<string>;
  sortBy: WrongBookSortKey;
  now?: number;
}

export function getWrongQuestionTag(question: Question): string {
  const kp = (question.keyPoint ?? '').trim();
  if (kp) return kp;
  const ch = (question.chapterLabel ?? '').trim();
  if (ch) return ch;
  return '综合考点';
}

/**
 * Pure comparator for wrong-book sorting with deterministic question-order tie-breaking.
 */
export function compareWrongEntries(
  a: { question: Question; progress?: QuestionProgress },
  b: { question: Question; progress?: QuestionProgress },
  sortBy: WrongBookSortKey
): number {
  const safeSort = normalizeWrongSortBy(sortBy);
  if (safeSort === 'wrongCount') {
    const diff = (b.progress?.wrongCount ?? 0) - (a.progress?.wrongCount ?? 0);
    if (diff !== 0) return diff;
    return a.question.order - b.question.order;
  }
  if (safeSort === 'recent') {
    const rawA = getFirstWrongTimestamp(a.progress);
    const rawB = getFirstWrongTimestamp(b.progress);
    const tsA = rawA > 0 ? rawA : Number.MAX_SAFE_INTEGER;
    const tsB = rawB > 0 ? rawB : Number.MAX_SAFE_INTEGER;
    const tsDiff = tsA - tsB;
    if (tsDiff !== 0) return tsDiff;
    return a.question.order - b.question.order;
  }
  return a.question.order - b.question.order;
}

/**
 * Pure filter & sort helper shared by WrongBookView, Kaoshibao Wrong-Book mode, Practice drill, and unit tests.
 */
export function filterAndSortWrongQuestions(
  questions: Question[],
  state: UserStudyState,
  options: WrongBookQueueFilterOptions
): Question[] {
  const now = options.now ?? Date.now();
  const matched: Array<{ question: Question; progress: QuestionProgress }> = [];

  for (const q of questions) {
    const p = state.progressById[q.id];
    if (!p || !p.inWrongBook) continue;
    const isArchived = Boolean(p.archived);
    if (options.archiveTab === 'active' && isArchived) continue;
    if (options.archiveTab === 'archived' && !isArchived) continue;
    if (!matchesWrongTimeRange(p, options.timeRange, now)) continue;
    if (options.chapterId !== 'all' && q.chapterId !== options.chapterId) {
      continue;
    }
    if (options.tag !== 'all' && getWrongQuestionTag(q) !== options.tag) {
      continue;
    }
    if (options.onlyWithNotes) {
      const hasNote =
        Boolean(options.questionIdsWithNotes?.has(q.id)) ||
        Boolean(p.userNote && p.userNote.trim());
      if (!hasNote) continue;
    }
    matched.push({ question: q, progress: p });
  }

  matched.sort((a, b) => compareWrongEntries(a, b, options.sortBy));

  return matched.map((item) => item.question);
}

export interface DailyTrendPoint {
  dateKey: string;
  dateLabel: string;
  accuracy: number;
  bestStreak: number;
  attempts: number;
  correct: number;
}

export interface EbbinghausStageStat {
  label: string;
  dayWindow: string;
  dueCount: number;
  retentionHint: string;
}

/**
 * Builds chronological daily accuracy (%) and best streak points from studyState.dailyHistory,
 * gracefully backfilling dates from legacy progressById.lastAnsweredAt & examHistory if needed.
 */
export function buildDailyTrendSeries(
  state: UserStudyState,
  maxDays = 21
): DailyTrendPoint[] {
  const map = new Map<
    string,
    { attempts: number; correct: number; bestStreak: number; explicit: boolean }
  >();

  // 1. Primary explicit dailyHistory entries
  if (state.dailyHistory) {
    for (const [dateKey, entry] of Object.entries(state.dailyHistory)) {
      if (!entry || entry.attempts <= 0) continue;
      map.set(dateKey, {
        attempts: entry.attempts,
        correct: entry.correct,
        bestStreak: entry.bestStreak,
        explicit: true,
      });
    }
  }

  // 2. Backfill legacy dates from progressById where dailyHistory does not already exist
  const backfillBucket = new Map<
    string,
    { items: QuestionProgress[] }
  >();
  for (const prog of Object.values(state.progressById)) {
    if (!prog || prog.attempts <= 0 || !prog.lastAnsweredAt) continue;
    const dk = getLocalStudyDateKey(prog.lastAnsweredAt);
    if (map.has(dk)) continue;
    const bucket = backfillBucket.get(dk) ?? { items: [] };
    bucket.items.push(prog);
    backfillBucket.set(dk, bucket);
  }

  for (const [dk, bucket] of backfillBucket.entries()) {
    bucket.items.sort((a, b) => a.lastAnsweredAt - b.lastAnsweredAt);
    let attempts = 0;
    let correct = 0;
    let runningStreak = 0;
    let bestStreak = 0;
    for (const item of bucket.items) {
      attempts += item.attempts;
      correct += item.correctCount;
      if (item.lastCorrect) {
        runningStreak += 1;
        bestStreak = Math.max(bestStreak, runningStreak);
      } else {
        runningStreak = 0;
      }
    }
    if (attempts > 0) {
      map.set(dk, { attempts, correct, bestStreak, explicit: false });
    }
  }

  // 3. Backfill exam-only days if not already covered
  for (const exam of state.examHistory) {
    if (!exam || !exam.createdAt || exam.totalQuestions <= 0) continue;
    const dk = getLocalStudyDateKey(exam.createdAt);
    if (map.has(dk)) continue;
    map.set(dk, {
      attempts: exam.totalQuestions,
      correct: exam.correctQuestions,
      bestStreak: Math.min(exam.correctQuestions, Math.max(1, Math.round(exam.correctQuestions / 2))),
      explicit: false,
    });
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-maxDays)
    .map(([dateKey, rec]) => {
      const parts = dateKey.split('-');
      const dateLabel =
        parts.length === 3 ? `${Number(parts[1])}/${Number(parts[2])}` : dateKey;
      const accuracy =
        rec.attempts > 0 ? Math.round((rec.correct / rec.attempts) * 100) : 0;
      return {
        dateKey,
        dateLabel,
        accuracy,
        bestStreak: rec.bestStreak,
        attempts: rec.attempts,
        correct: rec.correct,
      };
    });
}

/**
 * Computes Ebbinghaus forgetting-curve review distribution based on days elapsed
 * since each practiced question's lastAnsweredAt.
 */
export function computeEbbinghausReviewStatus(
  state: UserStudyState,
  now = Date.now()
): {
  stages: EbbinghausStageStat[];
  dueNowTotal: number;
  consolidatedCount: number;
} {
  const DAY_MS = 24 * 60 * 60 * 1000;
  let day1 = 0;
  let day2to4 = 0;
  let day7 = 0;
  let day15plus = 0;
  let consolidated = 0;

  for (const prog of Object.values(state.progressById)) {
    if (!prog || prog.attempts <= 0 || !prog.lastAnsweredAt) continue;
    const elapsedDays = Math.max(0, (now - prog.lastAnsweredAt) / DAY_MS);
    if (isActiveWrongProgress(prog)) {
      // Active wrong questions always stay high-priority in Day 1 / Day 2-4 reinforcement
      if (elapsedDays < 2) {
        day1 += 1;
      } else {
        day2to4 += 1;
      }
      continue;
    }
    if (elapsedDays < 1) {
      day1 += 1;
    } else if (elapsedDays < 4) {
      day2to4 += 1;
    } else if (elapsedDays < 10) {
      day7 += 1;
    } else if (elapsedDays < 21) {
      day15plus += 1;
    } else {
      consolidated += 1;
    }
  }

  return {
    stages: [
      {
        label: '1日巩固窗',
        dayWindow: '24h 内',
        dueCount: day1,
        retentionHint: '短时记忆转长时关键期',
      },
      {
        label: '2–4日复现窗',
        dayWindow: '1–4 天',
        dueCount: day2to4,
        retentionHint: '遗忘拐点，建议抽查错题',
      },
      {
        label: '7日强化窗',
        dayWindow: '4–10 天',
        dueCount: day7,
        retentionHint: '一周记忆加固节点',
      },
      {
        label: '15日长时窗',
        dayWindow: '10–21 天',
        dueCount: day15plus,
        retentionHint: '考前长效提取检测',
      },
    ],
    dueNowTotal: day2to4 + day7 + day15plus,
    consolidatedCount: consolidated,
  };
}

export type WrongTopicHeatmapRange = 'today' | '7d' | 'all';

export interface WrongTopicHeatmapItem {
  topic: string;
  shortTopic: string;
  wrongAttempts: number;
  questionCount: number;
  activeWrongCount: number;
  heatScore: number;
  heatLevel: 1 | 2 | 3 | 4;
  typeBreakdown: Array<{ type: QuestionType; label: string; count: number }>;
  lastWrongAt: number;
  questionIds: string[];
}

export interface WrongTopicHeatmapResult {
  items: WrongTopicHeatmapItem[];
  totalWrongQuestions: number;
  countsByRange: Record<WrongTopicHeatmapRange, number>;
}

function truncateTopicLabel(label: string, maxLen = 11): string {
  const clean = label.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function resolveQuestionTopicLabel(q: Question): string {
  const kp = (q.keyPoint ?? '').trim();
  if (kp) return kp;
  const ch = (q.chapterLabel ?? '').trim();
  if (ch) return ch;
  return '综合考点';
}

/**
 * Dynamically aggregates high-frequency wrong-topic distribution from active bank questions
 * and studyState.progressById across 'today', '7d', or 'all' windows.
 */
export function computeWrongTopicHeatmap(
  questions: Question[],
  state: UserStudyState,
  range: WrongTopicHeatmapRange,
  now = Date.now()
): WrongTopicHeatmapResult {
  const countsByRange: Record<WrongTopicHeatmapRange, number> = {
    today: 0,
    '7d': 0,
    all: 0,
  };

  interface TopicBucket {
    topic: string;
    wrongAttempts: number;
    activeWrongCount: number;
    typeCounts: Map<QuestionType, number>;
    lastWrongAt: number;
    questionIds: string[];
  }

  const buckets = new Map<string, TopicBucket>();

  for (const q of questions) {
    const prog = state.progressById[q.id];
    if (!prog) continue;
    const hasMistake = prog.wrongCount > 0 || prog.inWrongBook;
    if (!hasMistake) continue;

    countsByRange.all += 1;
    if (matchesWrongTimeRange(prog, '7d', now)) {
      countsByRange['7d'] += 1;
    }
    if (matchesWrongTimeRange(prog, 'today', now)) {
      countsByRange.today += 1;
    }

    if (!matchesWrongTimeRange(prog, range, now)) {
      continue;
    }

    const topic = resolveQuestionTopicLabel(q);
    const existing = buckets.get(topic) ?? {
      topic,
      wrongAttempts: 0,
      activeWrongCount: 0,
      typeCounts: new Map<QuestionType, number>(),
      lastWrongAt: 0,
      questionIds: [],
    };

    const wrongWeight = Math.max(1, prog.wrongCount || 1);
    existing.wrongAttempts += wrongWeight;
    if (isActiveWrongProgress(prog)) {
      existing.activeWrongCount += 1;
    }
    existing.typeCounts.set(q.type, (existing.typeCounts.get(q.type) ?? 0) + 1);
    existing.lastWrongAt = Math.max(existing.lastWrongAt, getWrongTimestamp(prog));
    existing.questionIds.push(q.id);
    buckets.set(topic, existing);
  }

  const rawItems = Array.from(buckets.values()).map((b) => {
    const heatScore = b.wrongAttempts * 2 + b.activeWrongCount;
    const typeBreakdown = Array.from(b.typeCounts.entries())
      .map(([type, count]) => ({
        type,
        label: getQuestionTypeLabel(type),
        count,
      }))
      .sort((a, b2) => b2.count - a.count);
    return {
      topic: b.topic,
      shortTopic: truncateTopicLabel(b.topic, 12),
      wrongAttempts: b.wrongAttempts,
      questionCount: b.questionIds.length,
      activeWrongCount: b.activeWrongCount,
      heatScore,
      typeBreakdown,
      lastWrongAt: b.lastWrongAt,
      questionIds: b.questionIds,
    };
  });

  rawItems.sort(
    (a, b) =>
      b.heatScore - a.heatScore ||
      b.wrongAttempts - a.wrongAttempts ||
      b.lastWrongAt - a.lastWrongAt
  );

  const maxScore = Math.max(1, rawItems[0]?.heatScore ?? 1);
  const items: WrongTopicHeatmapItem[] = rawItems.slice(0, 10).map((item) => {
    const ratio = item.heatScore / maxScore;
    const heatLevel: 1 | 2 | 3 | 4 =
      ratio >= 0.8 ? 4 : ratio >= 0.55 ? 3 : ratio >= 0.3 ? 2 : 1;
    return { ...item, heatLevel };
  });

  const totalWrongQuestions = rawItems.reduce(
    (sum, item) => sum + item.questionCount,
    0
  );

  return {
    items,
    totalWrongQuestions,
    countsByRange,
  };
}

export type KnowledgeMasteryTier =
  | 'unpracticed'
  | 'weak'
  | 'consolidating'
  | 'mastered';

export interface KnowledgeModuleMasteryItem {
  id: string;
  label: string;
  shortLabel: string;
  chapterId?: ChapterId;
  totalQuestions: number;
  practicedCount: number;
  masteredCount: number;
  activeWrongCount: number;
  wrongAttempts: number;
  coveragePct: number;
  accuracyPct: number;
  masteryScore: number;
  tier: KnowledgeMasteryTier;
  weakQuestionIds: string[];
  allQuestionIds: string[];
}

export interface KnowledgeMasteryOverview {
  modules: KnowledgeModuleMasteryItem[];
  weakestTop3: KnowledgeModuleMasteryItem[];
  distribution: Record<KnowledgeMasteryTier, number>;
  clusterBy: 'keyPoint' | 'chapter';
}

/**
 * Dynamically clusters all questions in the active bank into knowledge modules and
 * computes composite mastery scores combining coverage, accuracy, and wrong counts.
 */
export function computeKnowledgeModuleMastery(
  chapters: ChapterInfo[],
  questions: Question[],
  state: UserStudyState
): KnowledgeMasteryOverview {
  if (questions.length === 0) {
    return {
      modules: [],
      weakestTop3: [],
      distribution: {
        unpracticed: 0,
        weak: 0,
        consolidating: 0,
        mastered: 0,
      },
      clusterBy: 'chapter',
    };
  }

  // Decide dynamically whether keyPoint clustering produces a clean, readable matrix
  const kpGroups = new Map<string, Question[]>();
  for (const q of questions) {
    const kp = (q.keyPoint ?? '').trim();
    if (!kp) continue;
    const list = kpGroups.get(kp) ?? [];
    list.push(q);
    kpGroups.set(kp, list);
  }

  const kpCount = kpGroups.size;
  const kpCoveredCount = Array.from(kpGroups.values()).reduce(
    (sum, list) => sum + list.length,
    0
  );
  const useKeyPointCluster =
    kpCount >= 2 &&
    kpCount <= 30 &&
    kpCoveredCount >= Math.floor(questions.length * 0.7) &&
    (questions.length <= 24 || questions.length / kpCount >= 1.25);

  const clusterBy: 'keyPoint' | 'chapter' = useKeyPointCluster
    ? 'keyPoint'
    : 'chapter';

  const chapterMap = new Map<string, ChapterInfo>();
  for (const ch of chapters) {
    chapterMap.set(ch.id, ch);
  }

  interface RawModule {
    id: string;
    label: string;
    shortLabel: string;
    chapterId?: ChapterId;
    questions: Question[];
  }

  const moduleList: RawModule[] = [];

  if (useKeyPointCluster) {
    const grouped = new Map<string, Question[]>();
    for (const q of questions) {
      const key = resolveQuestionTopicLabel(q);
      const list = grouped.get(key) ?? [];
      list.push(q);
      grouped.set(key, list);
    }
    let idx = 0;
    for (const [label, qs] of grouped.entries()) {
      idx += 1;
      moduleList.push({
        id: `kp-${idx}-${label}`,
        label,
        shortLabel: truncateTopicLabel(label, 12),
        chapterId: qs[0]?.chapterId,
        questions: qs,
      });
    }
  } else {
    const byChapter = new Map<string, Question[]>();
    for (const q of questions) {
      const cid = q.chapterId || q.chapterLabel || 'general';
      const list = byChapter.get(cid) ?? [];
      list.push(q);
      byChapter.set(cid, list);
    }
    const seen = new Set<string>();
    for (const ch of chapters) {
      const qs = byChapter.get(ch.id);
      if (!qs || qs.length === 0) continue;
      seen.add(ch.id);
      moduleList.push({
        id: `ch-${ch.id}`,
        label: ch.title,
        shortLabel: truncateTopicLabel(ch.shortTitle || ch.title, 12),
        chapterId: ch.id,
        questions: qs,
      });
    }
    for (const [cid, qs] of byChapter.entries()) {
      if (seen.has(cid) || qs.length === 0) continue;
      const label = chapterMap.get(cid)?.title || qs[0]?.chapterLabel || '综合章节';
      moduleList.push({
        id: `ch-${cid}`,
        label,
        shortLabel: truncateTopicLabel(label, 12),
        chapterId: qs[0]?.chapterId,
        questions: qs,
      });
    }
  }

  const distribution: Record<KnowledgeMasteryTier, number> = {
    unpracticed: 0,
    weak: 0,
    consolidating: 0,
    mastered: 0,
  };

  const modules: KnowledgeModuleMasteryItem[] = moduleList.map((mod) => {
    let practicedCount = 0;
    let masteredCount = 0;
    let activeWrongCount = 0;
    let wrongAttempts = 0;
    let totalAttempts = 0;
    let totalCorrectAttempts = 0;
    let practicedScoreSum = 0;

    const priorityWeakIds: string[] = [];
    const unpracticedIds: string[] = [];
    const allQuestionIds: string[] = [];

    for (const q of mod.questions) {
      allQuestionIds.push(q.id);
      const p = state.progressById[q.id];
      if (!p || p.attempts <= 0) {
        unpracticedIds.push(q.id);
        continue;
      }

      practicedCount += 1;
      totalAttempts += p.attempts;
      totalCorrectAttempts += p.correctCount;
      wrongAttempts += p.wrongCount;

      const isActiveWrong = isActiveWrongProgress(p);
      const isMastered = p.lastCorrect && !isActiveWrong;

      if (isActiveWrong) {
        activeWrongCount += 1;
      }
      if (isMastered) {
        masteredCount += 1;
        const qAcc = p.attempts > 0 ? p.correctCount / p.attempts : 1;
        const penalty = Math.min(20, p.wrongCount * 5);
        practicedScoreSum += Math.max(60, Math.min(100, 75 + qAcc * 25 - penalty));
      } else {
        priorityWeakIds.push(q.id);
        practicedScoreSum += Math.max(8, 36 - p.wrongCount * 8);
      }
    }

    const totalQuestions = mod.questions.length;
    const coveragePct =
      totalQuestions > 0
        ? Math.round((practicedCount / totalQuestions) * 100)
        : 0;
    const accuracyPct =
      totalAttempts > 0
        ? Math.round((totalCorrectAttempts / totalAttempts) * 100)
        : 0;

    let masteryScore = 0;
    let tier: KnowledgeMasteryTier = 'unpracticed';

    if (practicedCount > 0) {
      const avgPracticedScore = practicedScoreSum / practicedCount;
      masteryScore = Math.max(
        0,
        Math.min(100, Math.round(avgPracticedScore * 0.78 + coveragePct * 0.22))
      );
      if (masteryScore < 55 || (activeWrongCount > 0 && accuracyPct < 60)) {
        tier = 'weak';
      } else if (masteryScore < 82 || activeWrongCount > 0) {
        tier = 'consolidating';
      } else {
        tier = 'mastered';
      }
    }

    distribution[tier] += 1;

    // Prioritize active-wrong / failed questions first, then unpracticed; fall back to full module
    const combinedWeakIds = [...priorityWeakIds, ...unpracticedIds];
    const weakQuestionIds =
      combinedWeakIds.length > 0 ? combinedWeakIds : allQuestionIds;

    return {
      id: mod.id,
      label: mod.label,
      shortLabel: mod.shortLabel,
      chapterId: mod.chapterId,
      totalQuestions,
      practicedCount,
      masteredCount,
      activeWrongCount,
      wrongAttempts,
      coveragePct,
      accuracyPct,
      masteryScore,
      tier,
      weakQuestionIds,
      allQuestionIds,
    };
  });

  // Select Top 3 weakest knowledge modules for immediate targeted redrill
  const tierPriority: Record<KnowledgeMasteryTier, number> = {
    weak: 0,
    consolidating: 1,
    unpracticed: 2,
    mastered: 3,
  };

  const weakestTop3 = [...modules]
    .sort((a, b) => {
      const tp = tierPriority[a.tier] - tierPriority[b.tier];
      if (tp !== 0) return tp;
      if (a.tier === 'unpracticed') {
        return b.totalQuestions - a.totalQuestions;
      }
      if (b.activeWrongCount !== a.activeWrongCount) {
        return b.activeWrongCount - a.activeWrongCount;
      }
      if (a.masteryScore !== b.masteryScore) {
        return a.masteryScore - b.masteryScore;
      }
      return b.wrongAttempts - a.wrongAttempts;
    })
    .slice(0, 3);

  return {
    modules,
    weakestTop3,
    distribution,
    clusterBy,
  };
}



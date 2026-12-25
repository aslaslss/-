import {
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Award,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Eye,
  FastForward,
  Flame,
  Focus,
  Heart,
  RefreshCw,
  RotateCcw,
  Share2,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ActivePracticeContext,
  ActiveTab,
  AiProviderConfig,
  AiTargetedModalSeed,
  ChapterId,
  ChapterInfo,
  CustomPracticeSession,
  PracticeLayoutMode,
  Question,
  QuestionBank,
  QuestionProgress,
  QuestionType,
  UiTheme,
  UserStudyState,
} from '../types/quiz';
import type {
  CharacterBondState,
  CharacterCard,
  DailyFortuneRecord,
  IntimacyLevelInfo,
} from '../types/companion';
import {
  DEFAULT_WRONG_SORT_BY,
  EMPTY_STUDY_STATE,
  compareWrongEntries,
  computeOverallStats,
  filterAndSortWrongQuestions,
  filterQuestions,
  formatStemForDisplay,
  getInitialQuestionViewState,
  getQuestionTypeLabel,
  getWrongQuestionTag,
  gradeFillBlankQuestion,
  gradeMatchingQuestion,
  gradeQuestion,
  isFillBlankQuestion,
  isMatchingQuestion,
  isSubjectiveQuestion,
  normalizeFillBlankAnswers,
  normalizeMatchingSubQuestions,
  resolveSwipeDirection,
  shuffleQuestions,
  type WrongBookSortKey,
  type WrongTimeRange,
} from '../utils/quizLogic';
import {
  buildWrongSessionFilterSignature,
  clearBankWrongSession,
  formatTypeSelectionKey,
  generateShuffleSeed,
  loadBankPracticePosition,
  loadBankWrongSession,
  resolveSmartPracticeIndex,
  resolveWrongSessionIndex,
  restoreWrongOrderIds,
  saveBankPracticePosition,
  saveBankWrongSession,
  saveLastWrongQuestionId,
  toggleSelectedQuestionType,
  type BankWrongSessionAnswer,
  type PracticeStudyMode,
  type PracticeTypeKey,
} from '../utils/sessionPersistence';
import {
  SWIPE_CLICK_LOCK_MS,
  SWIPE_MOVE_CANCEL_THRESHOLD_PX,
  SWIPE_NAV_THROTTLE_MS,
  SWIPE_VISUAL_DRAG_THRESHOLD_PX,
  buildPracticeCardTransitionKey,
  classifyPracticeTouchEnd,
  getPracticeCardMotionSpec,
  resolveIndexTransition,
  resolveTypeSwitchTransition,
  shouldRevealQuestionAnswer,
  shouldSuppressSwipeClick,
  type PracticeTransitionKind,
} from '../utils/practiceTransition';
import {
  AUTO_NEXT_DELAY_PRESETS,
  DEFAULT_AUTO_NEXT_DELAY_MS,
  DEFAULT_WRONG_CLEAR_THRESHOLD,
  clampAutoNextDelayMs,
  getAutoNextPresetIndex,
} from '../utils/storage';
import {
  loadAllQuestionNotes,
  makeQuestionNoteKey,
  useQuestionNotesMap,
} from '../utils/questionNotesStore';
import { StudyCompanionCard } from './StudyCompanionCard';
import { QuestionRepairModal } from './QuestionRepairModal';
import { QuestionNoteCard } from './QuestionNoteCard';
import { KaoshibaoPracticeShell } from './KaoshibaoPracticeShell';
import type { RepairedQuestionSuggestion } from '../utils/questionRepair';
import {
  loadSoundSettings,
  playCardFlip,
  playCorrect,
  subscribeSoundSettings,
  updateSoundSettings,
  type SoundSettings,
} from '../utils/soundEngine';

function useSlidingIndicator(activeKey: string, layoutVersion = 0) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hasMeasuredRef = useRef(false);
  const [indicator, setIndicator] = useState<{
    left: number;
    width: number;
    visible: boolean;
    animate: boolean;
  }>({ left: 0, width: 0, visible: false, animate: false });

  useLayoutEffect(() => {
    const measure = () => {
      const activeEl = itemRefs.current[activeKey];
      if (!activeEl || activeEl.offsetWidth === 0) {
        setIndicator((prev) =>
          prev.visible ? { ...prev, visible: false } : prev
        );
        return;
      }
      const nextLeft = activeEl.offsetLeft;
      const nextWidth = activeEl.offsetWidth;
      const shouldAnimate = hasMeasuredRef.current;
      hasMeasuredRef.current = true;
      setIndicator((prev) =>
        prev.visible &&
        prev.left === nextLeft &&
        prev.width === nextWidth &&
        prev.animate === shouldAnimate
          ? prev
          : {
              left: nextLeft,
              width: nextWidth,
              visible: true,
              animate: shouldAnimate,
            }
      );
    };

    measure();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    return () => ro.disconnect();
  }, [activeKey, layoutVersion]);

  const setItemRef = (key: string) => (el: HTMLButtonElement | null) => {
    itemRefs.current[key] = el;
  };

  return { containerRef, setItemRef, indicator };
}

interface PracticeViewProps {
  bankId: string | null;
  chapters: ChapterInfo[];
  allQuestions: Question[];
  studyState: UserStudyState;
  theme: UiTheme;
  layoutMode?: PracticeLayoutMode;
  focusMode?: boolean;
  stemFontSize?: number;
  optionFontSize?: number;
  kaoshibaoShowMascot?: boolean;
  siteOnlineCount?: number;
  hasStudyChatUnread?: boolean;
  hasUnreadAnnouncements?: boolean;
  onChangeLayoutMode?: (mode: PracticeLayoutMode) => void;
  onChangeTheme?: (theme: UiTheme) => void;
  onChangeStemFontSize?: (size: number) => void;
  onChangeOptionFontSize?: (size: number) => void;
  onToggleKaoshibaoShowMascot?: () => void;
  onOpenBankManager?: () => void;
  onOpenStudyChat?: () => void;
  onOpenAnnouncementHub?: () => void;
  onStartExam?: () => void;
  onSelectTab?: (tab: ActiveTab) => void;
  onToggleFocusMode?: () => void;
  onRemainingCountChange?: (remaining: number) => void;
  shuffleMode: boolean;
  autoNextOnCorrect: boolean;
  autoNextDelayMs?: number;
  onChangeAutoNextDelayMs?: (delayMs: number) => void;
  wrongClearThreshold?: number;
  onChangeWrongClearThreshold?: (threshold: number) => void;
  showComboAnimation?: boolean;
  showAffinityToast?: boolean;
  onToggleShuffle: () => void;
  onToggleAutoNext: () => void;
  onToggleShowComboAnimation?: () => void;
  onToggleShowAffinityToast?: () => void;
  resetVersion: number;
  onResetAnswerMarks: () => void;
  initialChapter?: ChapterId | 'all';
  onConsumeInitialChapter?: () => void;
  initialQuestionId?: string | null;
  initialQuestionForceFresh?: boolean;
  onConsumeInitialQuestion?: () => void;
  drillWrongOnly?: boolean;
  onEnterWrongDrill?: () => void;
  onExitWrongDrill?: () => void;
  onOpenLegacyWrongList?: () => void;
  onClearAllWrong?: () => void;
  onToggleArchiveWrong?: (questionId: string, archived: boolean) => void;
  onLaunchWrongTagExam?: (tagLabel: string, questionIds: string[]) => void;
  wrongSortBy?: WrongBookSortKey;
  onChangeWrongSortBy?: (sort: WrongBookSortKey) => void;
  wrongTimeFilter?: WrongTimeRange;
  onChangeWrongTimeFilter?: (range: WrongTimeRange) => void;
  wrongOnlyWithNotes?: boolean;
  onToggleWrongOnlyWithNotes?: () => void;
  wrongArchiveTab?: 'active' | 'archived';
  onChangeWrongArchiveTab?: (tab: 'active' | 'archived') => void;
  onResetWrongFilterPrefs?: () => void;
  onOpenAiTargetedQuiz?: (seed?: AiTargetedModalSeed) => void;
  customPracticeSession?: CustomPracticeSession | null;
  onExitCustomSession?: () => void;
  onRecordAttempt: (
    question: Question,
    selectedKeys: string[],
    isCorrect: boolean,
    opts?: { clearWrongOnCorrect?: boolean; userNote?: string }
  ) => void;
  onToggleBookmark: (questionId: string) => void;
  onRemoveWrong: (questionId: string) => void;
  onActiveQuestionChange?: (ctx: ActivePracticeContext | null) => void;
  onAskAiCurrent?: () => void;
  onShareQuestionToChat?: (question: Question) => void;
  onShareNoteToChat?: (question: Question, noteContent: string) => void;
  activeCharacter: CharacterCard;
  activeBond: CharacterBondState;
  intimacyLevelInfo: IntimacyLevelInfo;
  currentStreak: number;
  isFever: boolean;
  isLateNightCare: boolean;
  dailyFortune: DailyFortuneRecord | null;
  liveAiComment: boolean;
  onToggleLiveAiComment: () => void;
  equippedTitle: string;
  isGoldTitle: boolean;
  onOpenAchievements: () => void;
  onOpenMemoir: () => void;
  onDrawFortune: () => void;
  onAskAiMnemonic: () => void;
  onOpenCharacterManager: () => void;
  activeBank?: QuestionBank | null;
  aiConfig?: AiProviderConfig;
  onOpenAiSettings?: () => void;
  onApplySingleRepair?: (
    bankId: string,
    suggestion: RepairedQuestionSuggestion
  ) => void;
  onCloneBuiltinAndApply?: (
    builtinBank: QuestionBank,
    suggestionsById: Record<string, RepairedQuestionSuggestion>
  ) => void;
  onOpenBankAudit?: () => void;
}

export function PracticeView({
  bankId,
  chapters,
  allQuestions,
  studyState,
  theme,
  layoutMode = 'normal',
  focusMode = false,
  stemFontSize = 17,
  optionFontSize = 15,
  kaoshibaoShowMascot = false,
  siteOnlineCount = 0,
  hasStudyChatUnread = false,
  hasUnreadAnnouncements = false,
  onChangeLayoutMode,
  onChangeTheme,
  onChangeStemFontSize,
  onChangeOptionFontSize,
  onToggleKaoshibaoShowMascot,
  onOpenBankManager,
  onOpenStudyChat,
  onOpenAnnouncementHub,
  onStartExam,
  onSelectTab,
  onToggleFocusMode,
  onRemainingCountChange,
  shuffleMode,
  autoNextOnCorrect,
  autoNextDelayMs = DEFAULT_AUTO_NEXT_DELAY_MS,
  onChangeAutoNextDelayMs,
  wrongClearThreshold = DEFAULT_WRONG_CLEAR_THRESHOLD,
  onChangeWrongClearThreshold,
  showComboAnimation = true,
  showAffinityToast = true,
  onToggleShuffle,
  onToggleAutoNext,
  onToggleShowComboAnimation,
  onToggleShowAffinityToast,
  resetVersion,
  onResetAnswerMarks,
  initialChapter = 'all',
  onConsumeInitialChapter,
  initialQuestionId = null,
  initialQuestionForceFresh = false,
  onConsumeInitialQuestion,
  drillWrongOnly = false,
  onEnterWrongDrill,
  onExitWrongDrill,
  onOpenLegacyWrongList,
  onClearAllWrong,
  onToggleArchiveWrong,
  onLaunchWrongTagExam,
  wrongSortBy: wrongSortByProp,
  onChangeWrongSortBy,
  wrongTimeFilter: wrongTimeFilterProp,
  onChangeWrongTimeFilter,
  wrongOnlyWithNotes: wrongOnlyWithNotesProp,
  onToggleWrongOnlyWithNotes,
  wrongArchiveTab: wrongArchiveTabProp,
  onChangeWrongArchiveTab,
  onResetWrongFilterPrefs,
  onOpenAiTargetedQuiz,
  customPracticeSession = null,
  onExitCustomSession,
  onRecordAttempt,
  onToggleBookmark,
  onRemoveWrong,
  onActiveQuestionChange,
  onAskAiCurrent,
  onShareQuestionToChat,
  onShareNoteToChat,
  activeCharacter,
  activeBond,
  intimacyLevelInfo,
  currentStreak,
  isFever,
  isLateNightCare,
  dailyFortune,
  liveAiComment,
  onToggleLiveAiComment,
  equippedTitle,
  isGoldTitle,
  onOpenAchievements,
  onOpenMemoir,
  onDrawFortune,
  onAskAiMnemonic,
  onOpenCharacterManager,
  activeBank = null,
  aiConfig,
  onOpenAiSettings,
  onApplySingleRepair,
  onCloneBuiltinAndApply,
  onOpenBankAudit,
}: PracticeViewProps) {
  const [repairModalOpen, setRepairModalOpen] = useState(false);
  const initialHydration = useMemo(() => {
    const saved = loadBankPracticePosition(bankId);
    const resolvedSeed = saved?.shuffleSeed ?? generateShuffleSeed();
    const shouldPersistInitialSeed = shuffleMode && !saved?.shuffleSeed;
    const resolvedStudyMode: PracticeStudyMode = saved?.lastStudyMode ?? 'quiz';

    if (drillWrongOnly) {
      const initialArchiveTab =
        layoutMode === 'kaoshibao' ? (wrongArchiveTabProp ?? 'active') : 'active';
      const initialTimeRange =
        layoutMode === 'kaoshibao' ? (wrongTimeFilterProp ?? 'all') : 'all';
      const initialOnlyWithNotes =
        layoutMode === 'kaoshibao' ? Boolean(wrongOnlyWithNotesProp) : false;
      const initialSortBy = wrongSortByProp ?? DEFAULT_WRONG_SORT_BY;
      const initialNotesMap = loadAllQuestionNotes();
      const initialNotesIds = new Set<string>();
      if (bankId) {
        for (const q of allQuestions) {
          const note = initialNotesMap[makeQuestionNoteKey(bankId, q.id)];
          if (note && note.content.trim()) {
            initialNotesIds.add(q.id);
          }
        }
      }
      const initialWrongQs = filterAndSortWrongQuestions(allQuestions, studyState, {
        archiveTab: initialArchiveTab,
        timeRange: initialTimeRange,
        chapterId: 'all',
        tag: 'all',
        onlyWithNotes: initialOnlyWithNotes,
        questionIdsWithNotes: initialNotesIds,
        sortBy: initialSortBy,
      });
      const liveIds = initialWrongQs.map((q) => q.id);
      const initFilterSig = buildWrongSessionFilterSignature({
        archiveTab: initialArchiveTab,
        timeRange: initialTimeRange,
        chapterId: 'all',
        tag: 'all',
        onlyWithNotes: initialOnlyWithNotes,
        sortBy: initialSortBy,
        shuffleMode,
        shuffleSeed: resolvedSeed,
      });
      const savedSession = loadBankWrongSession(bankId);
      const canRestoreSession =
        Boolean(savedSession) && savedSession!.filterSignature === initFilterSig;
      const restoredFrozenIds = canRestoreSession
        ? restoreWrongOrderIds(
            savedSession!.frozenOrderIds,
            liveIds,
            savedSession!.retainedIds
          )
        : liveIds;
      const restoredAnswers: Record<string, BankWrongSessionAnswer> = canRestoreSession
        ? { ...savedSession!.answeredById }
        : {};
      const restoredRetained: string[] = canRestoreSession
        ? [...savedSession!.retainedIds]
        : [];
      const orderedQuestionsForIdx = restoredFrozenIds
        .map((id) => allQuestions.find((q) => q.id === id))
        .filter((q): q is Question => Boolean(q));
      const orderedIdsForIdx = (
        shuffleMode
          ? shuffleQuestions(orderedQuestionsForIdx, resolvedSeed)
          : orderedQuestionsForIdx
      ).map((q) => q.id);
      const targetWrongId = canRestoreSession
        ? savedSession!.lastWrongQuestionId ?? saved?.lastWrongQuestionId ?? null
        : saved?.lastWrongQuestionId ?? null;
      const resumeIdx = resolveWrongSessionIndex(orderedIdsForIdx, targetWrongId, 0);
      return {
        chapter: 'all' as ChapterId | 'all',
        types: [] as QuestionType[],
        index: resumeIdx,
        shuffleSeed: resolvedSeed,
        studyMode: resolvedStudyMode,
        shouldPersistInitialSeed,
        wrongHydration: {
          filterSignature: initFilterSig,
          frozenOrderIds: restoredFrozenIds,
          answeredById: restoredAnswers,
          retainedIds: restoredRetained,
          lastWrongQuestionId: orderedIdsForIdx[resumeIdx] ?? null,
        },
      };
    }
    if (initialQuestionId) {
      let targetChapter: ChapterId | 'all' = initialChapter;
      let base = filterQuestions(allQuestions, studyState, {
        chapterId: targetChapter,
        types: [],
      });
      let ordered = shuffleMode ? shuffleQuestions(base, resolvedSeed) : base;
      let idx = ordered.findIndex((q) => q.id === initialQuestionId);
      if (idx < 0 && targetChapter !== 'all') {
        targetChapter = 'all';
        base = filterQuestions(allQuestions, studyState, {
          chapterId: 'all',
          types: [],
        });
        ordered = shuffleMode ? shuffleQuestions(base, resolvedSeed) : base;
        idx = ordered.findIndex((q) => q.id === initialQuestionId);
      }
      return {
        chapter: targetChapter,
        types: [] as QuestionType[],
        index: idx >= 0 ? idx : 0,
        shuffleSeed: resolvedSeed,
        studyMode: resolvedStudyMode,
        shouldPersistInitialSeed,
      };
    }
    const validChapterIds = new Set(chapters.map((c) => c.id));
    const resolvedChapter: ChapterId | 'all' =
      initialChapter !== 'all'
        ? initialChapter
        : saved &&
          (saved.lastChapterFilter === 'all' ||
            validChapterIds.has(saved.lastChapterFilter))
        ? saved.lastChapterFilter
        : 'all';
    const resolvedTypes: QuestionType[] =
      initialChapter !== 'all' ? [] : saved?.lastTypeFilters ?? [];
    const base = filterQuestions(allQuestions, studyState, {
      chapterId: resolvedChapter,
      types: resolvedTypes,
    });
    const ordered = shuffleMode ? shuffleQuestions(base, resolvedSeed) : base;
    const idx = resolveSmartPracticeIndex({
      displayedQuestions: ordered,
      studyState,
      savedPos: saved,
      typeFilter: formatTypeSelectionKey(resolvedTypes),
      isManualTypeSwitch: false,
    });
    return {
      chapter: resolvedChapter,
      types: resolvedTypes,
      index: idx,
      shuffleSeed: resolvedSeed,
      studyMode: resolvedStudyMode,
      shouldPersistInitialSeed,
      wrongHydration: null,
    };
    // Only compute once on mount for initial state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [chapterFilter, setChapterFilter] = useState<ChapterId | 'all'>(
    initialHydration.chapter
  );
  const [selectedTypes, setSelectedTypes] = useState<QuestionType[]>(
    initialHydration.types
  );
  const selectedTypesKey = useMemo(
    () => formatTypeSelectionKey(selectedTypes),
    [selectedTypes]
  );
  const [studyMode, setStudyMode] = useState<PracticeStudyMode>(
    initialHydration.studyMode
  );
  const [currentIndex, setCurrentIndex] = useState(initialHydration.index);
  const [transitionKind, setTransitionKind] =
    useState<PracticeTransitionKind>('jump');
  const [shuffleSeed, setShuffleSeed] = useState(initialHydration.shuffleSeed);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [soundSettings, setSoundSettings] = useState<SoundSettings>(() =>
    loadSoundSettings()
  );

  useEffect(() => {
    return subscribeSoundSettings(setSoundSettings);
  }, []);
  const prevBankIdRef = useRef<string | null>(bankId);
  const prevInitialChapterRef = useRef<ChapterId | 'all'>(initialChapter);
  const mountedConsumedChapterRef = useRef(false);
  const prevDrillWrongOnlyRef = useRef(drillWrongOnly);
  const preWrongDrillSnapshotRef = useRef<{
    bankId: string | null;
    chapterFilter: ChapterId | 'all';
    selectedTypes: QuestionType[];
    currentIndex: number;
    questionId: string | null;
  } | null>(null);
  const questionCardRef = useRef<HTMLElement | null>(null);

  const scrollCardIntoViewIfNeeded = (force = false) => {
    window.requestAnimationFrame(() => {
      const el = questionCardRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      // Never steal clicks with smooth scrolling; only jump instantly if card top scrolled above viewport or forced
      if (force || rect.top < 0) {
        el.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    });
  };

  // Single question-ID-bound session state (eliminates 1-frame spoiler leaks across fast swipes)
  const [boundState, setBoundState] = useState<{
    ownerKey: string;
    questionId: string | null;
    selectedKeys: string[];
    submitted: boolean;
    lastResult: boolean | null;
    caseAnswerRevealed: boolean;
    caseNote: string;
    flashcardFlipped: boolean;
    freshAnswerNonce: number;
  }>({
    ownerKey: '',
    questionId: null,
    selectedKeys: [],
    submitted: false,
    lastResult: null,
    caseAnswerRevealed: false,
    caseNote: '',
    flashcardFlipped: false,
    freshAnswerNonce: 0,
  });
  const [autoNextPending, setAutoNextPending] = useState(false);
  const [confirmingResetMarks, setConfirmingResetMarks] = useState(false);
  // Isolated local progress for ephemeral AI-targeted sessions (never pollutes original bank)
  const [tempProgressById, setTempProgressById] = useState<
    Record<string, QuestionProgress>
  >({});

  const isAiTempSession = customPracticeSession?.kind === 'ai_temp';
  const isCustomSession = Boolean(customPracticeSession);

  const toolbarLayoutVersion =
    (drillWrongOnly ? 1 : 0) + (isCustomSession ? 2 : 0);
  const modeIndicator = useSlidingIndicator(studyMode, toolbarLayoutVersion);

  // Track questions answered inside the current wrong-book drill session
  const drillSessionAnsweredRef = useRef<Set<string>>(
    new Set(
      initialHydration.wrongHydration
        ? Object.keys(initialHydration.wrongHydration.answeredById)
        : []
    )
  );
  const isDrillWrongOnlyRef = useRef(drillWrongOnly);
  isDrillWrongOnlyRef.current = drillWrongOnly;
  const wrongSessionRef = useRef<{
    bankId: string | null;
    filterSignature: string;
    answeredById: Record<string, BankWrongSessionAnswer>;
    retainedIds: string[];
    frozenOrderIds: string[];
    lastWrongQuestionId: string | null;
  }>({
    bankId,
    filterSignature: initialHydration.wrongHydration?.filterSignature ?? '',
    answeredById: initialHydration.wrongHydration
      ? { ...initialHydration.wrongHydration.answeredById }
      : {},
    retainedIds: initialHydration.wrongHydration
      ? [...initialHydration.wrongHydration.retainedIds]
      : [],
    frozenOrderIds: initialHydration.wrongHydration
      ? [...initialHydration.wrongHydration.frozenOrderIds]
      : [],
    lastWrongQuestionId:
      initialHydration.wrongHydration?.lastWrongQuestionId ?? null,
  });
  const persistWrongSessionNow = (overrides?: Partial<{
    filterSignature: string;
    answeredById: Record<string, BankWrongSessionAnswer>;
    retainedIds: string[];
    frozenOrderIds: string[];
    lastWrongQuestionId: string | null;
  }>) => {
    if (!bankId || isCustomSession) return;
    const prev = wrongSessionRef.current;
    const next = {
      bankId,
      filterSignature: overrides?.filterSignature ?? prev.filterSignature,
      answeredById: overrides?.answeredById ?? prev.answeredById,
      retainedIds: overrides?.retainedIds ?? prev.retainedIds,
      frozenOrderIds: overrides?.frozenOrderIds ?? prev.frozenOrderIds,
      lastWrongQuestionId:
        overrides && 'lastWrongQuestionId' in overrides
          ? overrides.lastWrongQuestionId ?? null
          : prev.lastWrongQuestionId,
    };
    wrongSessionRef.current = next;
    if (!next.filterSignature) return;
    saveBankWrongSession(bankId, {
      lastWrongQuestionId: next.lastWrongQuestionId,
      answeredById: next.answeredById,
      retainedIds: next.retainedIds,
      frozenOrderIds: next.frozenOrderIds,
      filterSignature: next.filterSignature,
      updatedAt: Date.now(),
    });
    if (next.lastWrongQuestionId) {
      saveLastWrongQuestionId(bankId, next.lastWrongQuestionId);
    }
  };

  // Touch swipe tracking & anti-penetration lock for mobile navigation
  const touchStartRef = useRef<{
    x: number;
    y: number;
    startScrollY: number;
    startTime: number;
    maxMove: number;
    verticalScroll: boolean;
    ignore: boolean;
    movedPastThreshold: boolean;
    optionKey: string | null;
    optionQuestionId: string | null;
  } | null>(null);
  const lastTouchOptionHandledRef = useRef<{
    questionId: string;
    key: string;
    at: number;
  } | null>(null);
  const isSwipingLockRef = useRef(false);
  const swipeLockUntilRef = useRef(0);
  const swipeLockTimerRef = useRef<number | null>(null);
  const lastSwipeNavAtRef = useRef(0);
  const activeQuestionIdRef = useRef<string | null>(null);
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const consumedInitialQuestionRef = useRef<string | null>(null);
  const freshRedoQuestionIdsRef = useRef<Set<string>>(new Set());
  const practicePosTimerRef = useRef<number | null>(null);
  const pendingPracticePosRef = useRef<{
    bankId: string;
    payload: {
      typeFilters: QuestionType[];
      chapterFilter: ChapterId | 'all';
      questionId: string | null;
      alsoRecordQuestionType?: Question['type'];
      shuffleSeed: number;
      studyMode: PracticeStudyMode;
    };
  } | null>(null);
  const flushPendingPracticePosition = () => {
    if (practicePosTimerRef.current !== null) {
      window.clearTimeout(practicePosTimerRef.current);
      practicePosTimerRef.current = null;
    }
    const pending = pendingPracticePosRef.current;
    if (pending) {
      pendingPracticePosRef.current = null;
      saveBankPracticePosition(pending.bankId, pending.payload);
    }
  };
  const [swipeOffset, setSwipeOffset] = useState(0);
  const autoNextTimerRef = useRef<number | null>(null);

  const clearAutoNextTimer = () => {
    if (autoNextTimerRef.current !== null) {
      window.clearTimeout(autoNextTimerRef.current);
      autoNextTimerRef.current = null;
    }
    setAutoNextPending(false);
  };

  const resetBoundInteractiveState = () => {
    setBoundState({
      ownerKey: '',
      questionId: null,
      selectedKeys: [],
      submitted: false,
      lastResult: null,
      caseAnswerRevealed: false,
      caseNote: '',
      flashcardFlipped: false,
      freshAnswerNonce: 0,
    });
  };

  const clearSwipeClickLock = () => {
    isSwipingLockRef.current = false;
    swipeLockUntilRef.current = 0;
    if (swipeLockTimerRef.current !== null) {
      window.clearTimeout(swipeLockTimerRef.current);
      swipeLockTimerRef.current = null;
    }
  };

  const engageSwipeClickLock = (durationMs = SWIPE_CLICK_LOCK_MS) => {
    const now = Date.now();
    // Never repeatedly extend an already-active short lock
    if (now < swipeLockUntilRef.current) {
      return;
    }
    isSwipingLockRef.current = true;
    swipeLockUntilRef.current = now + durationMs;
    if (swipeLockTimerRef.current !== null) {
      window.clearTimeout(swipeLockTimerRef.current);
    }
    swipeLockTimerRef.current = window.setTimeout(() => {
      swipeLockTimerRef.current = null;
      if (Date.now() >= swipeLockUntilRef.current) {
        isSwipingLockRef.current = false;
      }
    }, durationMs + 16);
  };

  const isSwipeClickBlocked = (): boolean => {
    return (
      isSwipingLockRef.current ||
      shouldSuppressSwipeClick({
        nowMs: Date.now(),
        lockUntilMs: swipeLockUntilRef.current,
        touchMovedPastThreshold: Boolean(
          touchStartRef.current?.movedPastThreshold
        ),
      })
    );
  };

  // Immediately persist an auto-generated shuffle seed on mount so leaving and returning keeps the same shuffled order
  useEffect(() => {
    if (!initialHydration.shouldPersistInitialSeed || !bankId) return;
    saveBankPracticePosition(bankId, {
      chapterFilter: initialHydration.chapter,
      typeFilters: initialHydration.types,
      questionId: null,
      shuffleSeed: initialHydration.shuffleSeed,
      studyMode: initialHydration.studyMode,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cleanup timers and flush debounced practice position & wrong-book session synchronously on unmount
  useEffect(() => {
    return () => {
      flushPendingPracticePosition();
      if (isDrillWrongOnlyRef.current && wrongSessionRef.current.bankId && !isCustomSession) {
        persistWrongSessionNow({
          lastWrongQuestionId:
            activeQuestionIdRef.current ??
            wrongSessionRef.current.lastWrongQuestionId,
        });
      }
      if (autoNextTimerRef.current !== null) {
        window.clearTimeout(autoNextTimerRef.current);
      }
      if (swipeLockTimerRef.current !== null) {
        window.clearTimeout(swipeLockTimerRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Snapshot the drill question IDs when entering wrong-question drill so answering a question
  // correctly does not abruptly shift indices mid-question
  const [drillIds, setDrillIds] = useState<string[] | null>(() =>
    drillWrongOnly
      ? initialHydration.wrongHydration?.frozenOrderIds ??
        allQuestions
          .filter((q) => studyState.progressById[q.id]?.inWrongBook)
          .map((q) => q.id)
      : null
  );

  // Session-frozen wrong-book order: snapshotted on entry or explicit sort/filter changes so
  // answering right/wrong mid-session never live-re-sorts or makes the current question jump.
  const [frozenWrongOrderIds, setFrozenWrongOrderIds] = useState<string[] | null>(() => {
    if (!drillWrongOnly) return null;
    if (initialHydration.wrongHydration) {
      return [...initialHydration.wrongHydration.frozenOrderIds];
    }
    if (layoutMode === 'kaoshibao') {
      return filterAndSortWrongQuestions(allQuestions, studyState, {
        archiveTab: wrongArchiveTabProp ?? 'active',
        timeRange: wrongTimeFilterProp ?? 'all',
        chapterId: 'all',
        tag: 'all',
        onlyWithNotes: Boolean(wrongOnlyWithNotesProp),
        sortBy: wrongSortByProp ?? DEFAULT_WRONG_SORT_BY,
      }).map((q) => q.id);
    }
    return allQuestions
      .filter(
        (q) =>
          studyState.progressById[q.id]?.inWrongBook &&
          !studyState.progressById[q.id]?.archived
      )
      .sort((a, b) =>
        compareWrongEntries(
          { question: a, progress: studyState.progressById[a.id] },
          { question: b, progress: studyState.progressById[b.id] },
          wrongSortByProp ?? DEFAULT_WRONG_SORT_BY
        )
      )
      .map((q) => q.id);
  });

  const recomputeWrongOrderSnapshot = (overrides?: {
    archiveTab?: 'active' | 'archived';
    timeRange?: WrongTimeRange;
    chapterId?: ChapterId | 'all';
    tag?: string;
    onlyWithNotes?: boolean;
    sortBy?: WrongBookSortKey;
  }): string[] => {
    if (layoutMode === 'kaoshibao') {
      const next = filterAndSortWrongQuestions(allQuestions, studyState, {
        archiveTab: overrides?.archiveTab ?? wrongArchiveTab,
        timeRange: overrides?.timeRange ?? wrongTimeRange,
        chapterId: overrides?.chapterId ?? wrongChapterFilter,
        tag: overrides?.tag ?? wrongTagFilter,
        onlyWithNotes: overrides?.onlyWithNotes ?? wrongOnlyWithNotes,
        questionIdsWithNotes: activeNotesQuestionIds,
        sortBy: overrides?.sortBy ?? wrongSortBy,
      }).map((q) => q.id);
      setFrozenWrongOrderIds(next);
      return next;
    }
    const baseIds = drillIds
      ? new Set(drillIds)
      : new Set(
          allQuestions
            .filter(
              (q) =>
                studyState.progressById[q.id]?.inWrongBook &&
                !studyState.progressById[q.id]?.archived
            )
            .map((q) => q.id)
        );
    const next = allQuestions
      .filter((q) => baseIds.has(q.id))
      .sort((a, b) =>
        compareWrongEntries(
          { question: a, progress: studyState.progressById[a.id] },
          { question: b, progress: studyState.progressById[b.id] },
          overrides?.sortBy ?? wrongSortBy
        )
      )
      .map((q) => q.id);
    setFrozenWrongOrderIds(next);
    return next;
  };

  useEffect(() => {
    if (!mountedConsumedChapterRef.current) {
      mountedConsumedChapterRef.current = true;
      prevInitialChapterRef.current = initialChapter;
      if (initialChapter !== 'all') {
        onConsumeInitialChapter?.();
      }
      return;
    }
    if (initialChapter === 'all') {
      prevInitialChapterRef.current = 'all';
      return;
    }
    if (prevInitialChapterRef.current !== initialChapter) {
      prevInitialChapterRef.current = initialChapter;
      setTransitionKind('chapter');
      setChapterFilter(initialChapter);
      setSelectedTypes([]);
      const nextBase = filterQuestions(allQuestions, studyState, {
        chapterId: initialChapter,
        types: [],
      });
      const nextList = shuffleMode
        ? shuffleQuestions(nextBase, shuffleSeed)
        : nextBase;
      setCurrentIndex(
        resolveSmartPracticeIndex({
          displayedQuestions: nextList,
          studyState,
          savedPos: loadBankPracticePosition(bankId),
          typeFilter: 'all',
          isManualTypeSwitch: false,
        })
      );
      onConsumeInitialChapter?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialChapter]);

  // Restore saved bank position, shuffleSeed, and studyMode when switching active bank while staying on PracticeView
  useEffect(() => {
    if (prevBankIdRef.current === bankId) return;
    prevBankIdRef.current = bankId;
    if (drillWrongOnly || initialQuestionId) return;
    const saved = loadBankPracticePosition(bankId);
    const validChapterIds = new Set(chapters.map((c) => c.id));
    const nextChapter: ChapterId | 'all' =
      saved &&
      (saved.lastChapterFilter === 'all' ||
        validChapterIds.has(saved.lastChapterFilter))
        ? saved.lastChapterFilter
        : 'all';
    const nextTypes: QuestionType[] = saved?.lastTypeFilters ?? [];
    const nextSeed = saved?.shuffleSeed ?? generateShuffleSeed();
    const nextStudyMode: PracticeStudyMode = saved?.lastStudyMode ?? 'quiz';
    const nextBase = filterQuestions(allQuestions, studyState, {
      chapterId: nextChapter,
      types: nextTypes,
    });
    const nextList = shuffleMode
      ? shuffleQuestions(nextBase, nextSeed)
      : nextBase;
    const nextIdx = resolveSmartPracticeIndex({
      displayedQuestions: nextList,
      studyState,
      savedPos: saved,
      typeFilter: formatTypeSelectionKey(nextTypes),
      isManualTypeSwitch: false,
    });
    if (shuffleMode && !saved?.shuffleSeed && bankId) {
      saveBankPracticePosition(bankId, {
        chapterFilter: nextChapter,
        typeFilters: nextTypes,
        questionId: nextList[nextIdx]?.id ?? null,
        shuffleSeed: nextSeed,
        studyMode: nextStudyMode,
      });
    }
    setTransitionKind('chapter');
    setChapterFilter(nextChapter);
    setSelectedTypes(nextTypes);
    setShuffleSeed(nextSeed);
    setStudyMode(nextStudyMode);
    setCurrentIndex(nextIdx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bankId]);

  // Kaoshibao Wrong-Book Mode filter, sort, & per-round tracking state
  const questionNotesMap = useQuestionNotesMap();
  const [localWrongArchiveTab, setLocalWrongArchiveTab] = useState<'active' | 'archived'>('active');
  const [localWrongTimeRange, setLocalWrongTimeRange] = useState<WrongTimeRange>('all');
  const [localWrongOnlyWithNotes, setLocalWrongOnlyWithNotes] = useState(false);
  const [wrongChapterFilter, setWrongChapterFilter] = useState<ChapterId | 'all'>('all');
  const [wrongTagFilter, setWrongTagFilter] = useState<string | 'all'>('all');
  const [localWrongSortBy, setLocalWrongSortBy] = useState<WrongBookSortKey>(DEFAULT_WRONG_SORT_BY);

  const wrongArchiveTab = wrongArchiveTabProp ?? localWrongArchiveTab;
  const wrongTimeRange = wrongTimeFilterProp ?? localWrongTimeRange;
  const wrongOnlyWithNotes = wrongOnlyWithNotesProp ?? localWrongOnlyWithNotes;
  const wrongSortBy = wrongSortByProp ?? localWrongSortBy;

  const updateWrongArchiveTab = (tab: 'active' | 'archived') => {
    if (onChangeWrongArchiveTab) {
      onChangeWrongArchiveTab(tab);
    } else {
      setLocalWrongArchiveTab(tab);
    }
  };
  const updateWrongTimeRange = (range: WrongTimeRange) => {
    if (onChangeWrongTimeFilter) {
      onChangeWrongTimeFilter(range);
    } else {
      setLocalWrongTimeRange(range);
    }
  };
  const toggleWrongOnlyWithNotes = () => {
    if (onToggleWrongOnlyWithNotes) {
      onToggleWrongOnlyWithNotes();
    } else {
      setLocalWrongOnlyWithNotes((v) => !v);
    }
  };
  const updateWrongSortBy = (sort: WrongBookSortKey) => {
    if (onChangeWrongSortBy) {
      onChangeWrongSortBy(sort);
    } else {
      setLocalWrongSortBy(sort);
    }
  };
  const resetWrongFilterPrefs = () => {
    if (onResetWrongFilterPrefs) {
      onResetWrongFilterPrefs();
    } else {
      setLocalWrongArchiveTab('active');
      setLocalWrongTimeRange('all');
      setLocalWrongOnlyWithNotes(false);
      setLocalWrongSortBy(DEFAULT_WRONG_SORT_BY);
    }
  };

  const [wrongSessionAnswers, setWrongSessionAnswers] = useState<
    Record<string, BankWrongSessionAnswer>
  >(() =>
    initialHydration.wrongHydration
      ? { ...initialHydration.wrongHydration.answeredById }
      : {}
  );
  const [wrongSessionResults, setWrongSessionResults] = useState<Record<string, boolean>>(() => {
    if (!initialHydration.wrongHydration) return {};
    const out: Record<string, boolean> = {};
    for (const [qid, ans] of Object.entries(initialHydration.wrongHydration.answeredById)) {
      out[qid] = ans.isCorrect;
    }
    return out;
  });
  const [wrongSessionRetainedIds, setWrongSessionRetainedIds] = useState<string[]>(() =>
    initialHydration.wrongHydration
      ? [...initialHydration.wrongHydration.retainedIds]
      : []
  );

  const activeNotesQuestionIds = useMemo(() => {
    const set = new Set<string>();
    if (!bankId) return set;
    for (const q of allQuestions) {
      const note = questionNotesMap[makeQuestionNoteKey(bankId, q.id)];
      if (note && note.content.trim()) {
        set.add(q.id);
      }
    }
    return set;
  }, [allQuestions, bankId, questionNotesMap]);

  const { wrongActiveTotalCount, wrongArchivedTotalCount, wrongTagOptions } =
    useMemo(() => {
      let activeCount = 0;
      let archivedCount = 0;
      const tagMap = new Map<string, number>();

      for (const q of allQuestions) {
        const p = studyState.progressById[q.id];
        if (!p || !p.inWrongBook) continue;
        if (p.archived) {
          archivedCount += 1;
        } else {
          activeCount += 1;
        }
        const matchesTab =
          wrongArchiveTab === 'archived' ? Boolean(p.archived) : !p.archived;
        if (matchesTab) {
          const tag = getWrongQuestionTag(q);
          tagMap.set(tag, (tagMap.get(tag) ?? 0) + 1);
        }
      }

      const tagList = Array.from(tagMap.entries())
        .map(([tag, count]) => ({ tag, count }))
        .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));

      return {
        wrongActiveTotalCount: activeCount,
        wrongArchivedTotalCount: archivedCount,
        wrongTagOptions: tagList,
      };
    }, [allQuestions, studyState.progressById, wrongArchiveTab]);

  // If the selected tag no longer exists under the current tab, reset to 'all'
  useEffect(() => {
    if (
      wrongTagFilter !== 'all' &&
      !wrongTagOptions.some((item) => item.tag === wrongTagFilter)
    ) {
      setWrongTagFilter('all');
    }
  }, [wrongTagFilter, wrongTagOptions]);

  useEffect(() => {
    const wasDrillWrongOnly = prevDrillWrongOnlyRef.current;
    prevDrillWrongOnlyRef.current = drillWrongOnly;
    if (wasDrillWrongOnly === drillWrongOnly) return;

    setTransitionKind('chapter');
    if (drillWrongOnly) {
      flushPendingPracticePosition();
      preWrongDrillSnapshotRef.current = {
        bankId,
        chapterFilter,
        selectedTypes: [...selectedTypes],
        currentIndex: currentIndexRef.current,
        questionId: activeQuestionIdRef.current,
      };
      setWrongChapterFilter('all');
      setWrongTagFilter('all');
      const nextArchiveTab = layoutMode === 'kaoshibao' ? wrongArchiveTab : 'active';
      const nextTimeRange = layoutMode === 'kaoshibao' ? wrongTimeRange : 'all';
      const nextOnlyWithNotes = layoutMode === 'kaoshibao' ? wrongOnlyWithNotes : false;
      const nextActiveWrongQs = filterAndSortWrongQuestions(allQuestions, studyState, {
        archiveTab: nextArchiveTab,
        timeRange: nextTimeRange,
        chapterId: 'all',
        tag: 'all',
        onlyWithNotes: nextOnlyWithNotes,
        questionIdsWithNotes: activeNotesQuestionIds,
        sortBy: wrongSortBy,
      });
      const liveIds = nextActiveWrongQs.map((q) => q.id);
      const nextFilterSig = buildWrongSessionFilterSignature({
        archiveTab: nextArchiveTab,
        timeRange: nextTimeRange,
        chapterId: 'all',
        tag: 'all',
        onlyWithNotes: nextOnlyWithNotes,
        sortBy: wrongSortBy,
        shuffleMode,
        shuffleSeed,
      });
      const savedSession = loadBankWrongSession(bankId);
      const canRestoreSession =
        Boolean(savedSession) && savedSession!.filterSignature === nextFilterSig;
      const restoredFrozenIds = canRestoreSession
        ? restoreWrongOrderIds(
            savedSession!.frozenOrderIds,
            liveIds,
            savedSession!.retainedIds
          )
        : liveIds;
      const restoredAnswers: Record<string, BankWrongSessionAnswer> = canRestoreSession
        ? { ...savedSession!.answeredById }
        : {};
      const restoredRetained: string[] = canRestoreSession
        ? [...savedSession!.retainedIds]
        : [];
      const restoredResults: Record<string, boolean> = {};
      for (const [qid, ans] of Object.entries(restoredAnswers)) {
        restoredResults[qid] = ans.isCorrect;
      }

      drillSessionAnsweredRef.current = new Set(Object.keys(restoredAnswers));
      setWrongSessionAnswers(restoredAnswers);
      setWrongSessionResults(restoredResults);
      setWrongSessionRetainedIds(restoredRetained);
      setDrillIds(restoredFrozenIds);
      setFrozenWrongOrderIds(restoredFrozenIds);
      setChapterFilter('all');
      setSelectedTypes([]);

      const orderedQuestionsForIdx = restoredFrozenIds
        .map((id) => allQuestions.find((q) => q.id === id))
        .filter((q): q is Question => Boolean(q));
      const orderedIdsForIdx = (
        shuffleMode
          ? shuffleQuestions(orderedQuestionsForIdx, shuffleSeed)
          : orderedQuestionsForIdx
      ).map((q) => q.id);
      const savedPos = loadBankPracticePosition(bankId);
      const targetWrongId = canRestoreSession
        ? savedSession!.lastWrongQuestionId ?? savedPos?.lastWrongQuestionId ?? null
        : savedPos?.lastWrongQuestionId ?? null;
      const resumeIdx = resolveWrongSessionIndex(orderedIdsForIdx, targetWrongId, 0);
      setCurrentIndex(resumeIdx);
      persistWrongSessionNow({
        filterSignature: nextFilterSig,
        answeredById: restoredAnswers,
        retainedIds: restoredRetained,
        frozenOrderIds: restoredFrozenIds,
        lastWrongQuestionId: orderedIdsForIdx[resumeIdx] ?? null,
      });
    } else {
      // Synchronously flush current wrong-book session before leaving
      if (bankId) {
        persistWrongSessionNow({
          lastWrongQuestionId:
            activeQuestionIdRef.current ??
            wrongSessionRef.current.lastWrongQuestionId,
        });
      }
      drillSessionAnsweredRef.current.clear();
      setWrongSessionAnswers({});
      setWrongSessionResults({});
      setWrongSessionRetainedIds([]);
      setDrillIds(null);
      setFrozenWrongOrderIds(null);
      const snap = preWrongDrillSnapshotRef.current;
      preWrongDrillSnapshotRef.current = null;
      if (!initialQuestionId) {
        const saved = loadBankPracticePosition(bankId);
        const validChapterIds = new Set(chapters.map((c) => c.id));
        const restoredChapter: ChapterId | 'all' =
          snap && snap.bankId === bankId
            ? snap.chapterFilter
            : saved &&
              (saved.lastChapterFilter === 'all' ||
                validChapterIds.has(saved.lastChapterFilter))
            ? saved.lastChapterFilter
            : 'all';
        const restoredTypes: QuestionType[] =
          snap && snap.bankId === bankId
            ? snap.selectedTypes
            : saved?.lastTypeFilters ?? [];
        const restoredSeed = saved?.shuffleSeed ?? shuffleSeed;
        const restoredBase = filterQuestions(allQuestions, EMPTY_STUDY_STATE, {
          chapterId: restoredChapter,
          types: restoredTypes,
        });
        const restoredList = shuffleMode
          ? shuffleQuestions(restoredBase, restoredSeed)
          : restoredBase;
        let restoredIdx = -1;
        if (snap && snap.bankId === bankId && snap.questionId) {
          restoredIdx = restoredList.findIndex((q) => q.id === snap.questionId);
        }
        if (restoredIdx < 0) {
          restoredIdx = resolveSmartPracticeIndex({
            displayedQuestions: restoredList,
            studyState,
            savedPos: saved,
            typeFilter: formatTypeSelectionKey(restoredTypes),
            isManualTypeSwitch: false,
          });
        }
        setChapterFilter(restoredChapter);
        setSelectedTypes(restoredTypes);
        setShuffleSeed(restoredSeed);
        setCurrentIndex(restoredIdx);
      }
    }
    // Intentionally run when drillWrongOnly mode toggles
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drillWrongOnly]);

  // Reset per-round wrong session markers when global answer marks are reset
  useEffect(() => {
    if (resetVersion > 0) {
      clearBankWrongSession(bankId);
      wrongSessionRef.current = {
        bankId,
        filterSignature: '',
        answeredById: {},
        retainedIds: [],
        frozenOrderIds: [],
        lastWrongQuestionId: null,
      };
      drillSessionAnsweredRef.current.clear();
      setWrongSessionAnswers({});
      setWrongSessionResults({});
      setWrongSessionRetainedIds([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetVersion]);

  const resetKsbWrongFilterSession = (overrides?: {
    archiveTab?: 'active' | 'archived';
    timeRange?: WrongTimeRange;
    chapterId?: ChapterId | 'all';
    tag?: string;
    onlyWithNotes?: boolean;
    sortBy?: WrongBookSortKey;
  }) => {
    clearAutoNextTimer();
    clearBankWrongSession(bankId);
    drillSessionAnsweredRef.current.clear();
    setWrongSessionAnswers({});
    setWrongSessionResults({});
    setWrongSessionRetainedIds([]);
    const nextOrderIds = recomputeWrongOrderSnapshot(overrides);
    const nextSig = buildWrongSessionFilterSignature({
      archiveTab: overrides?.archiveTab ?? wrongArchiveTab,
      timeRange: overrides?.timeRange ?? wrongTimeRange,
      chapterId: overrides?.chapterId ?? wrongChapterFilter,
      tag: overrides?.tag ?? wrongTagFilter,
      onlyWithNotes: overrides?.onlyWithNotes ?? wrongOnlyWithNotes,
      sortBy: overrides?.sortBy ?? wrongSortBy,
      shuffleMode,
      shuffleSeed,
    });
    const orderedQs = nextOrderIds
      .map((id) => allQuestions.find((q) => q.id === id))
      .filter((q): q is Question => Boolean(q));
    const firstId = (
      shuffleMode ? shuffleQuestions(orderedQs, shuffleSeed) : orderedQs
    )[0]?.id ?? null;
    persistWrongSessionNow({
      filterSignature: nextSig,
      answeredById: {},
      retainedIds: [],
      frozenOrderIds: nextOrderIds,
      lastWrongQuestionId: firstId,
    });
    resetBoundInteractiveState();
    setSwipeOffset(0);
    setTransitionKind('chapter');
    setCurrentIndex(0);
  };

  const handleResetWrongSessionRound = () => {
    clearAutoNextTimer();
    clearBankWrongSession(bankId);
    drillSessionAnsweredRef.current.clear();
    setWrongSessionAnswers({});
    setWrongSessionResults({});
    setWrongSessionRetainedIds([]);
    const nextOrderIds = recomputeWrongOrderSnapshot();
    const nextSig = buildWrongSessionFilterSignature({
      archiveTab: layoutMode === 'kaoshibao' ? wrongArchiveTab : 'active',
      timeRange: layoutMode === 'kaoshibao' ? wrongTimeRange : 'all',
      chapterId: layoutMode === 'kaoshibao' ? wrongChapterFilter : 'all',
      tag: layoutMode === 'kaoshibao' ? wrongTagFilter : 'all',
      onlyWithNotes: layoutMode === 'kaoshibao' ? wrongOnlyWithNotes : false,
      sortBy: wrongSortBy,
      shuffleMode,
      shuffleSeed,
    });
    setDrillIds(nextOrderIds);
    const orderedQs = nextOrderIds
      .map((id) => allQuestions.find((q) => q.id === id))
      .filter((q): q is Question => Boolean(q));
    const firstId = (
      shuffleMode ? shuffleQuestions(orderedQs, shuffleSeed) : orderedQs
    )[0]?.id ?? null;
    persistWrongSessionNow({
      filterSignature: nextSig,
      answeredById: {},
      retainedIds: [],
      frozenOrderIds: nextOrderIds,
      lastWrongQuestionId: firstId,
    });
    resetBoundInteractiveState();
    setSwipeOffset(0);
    setTransitionKind('chapter');
    setCurrentIndex(0);
  };

  // Reset index and isolated temp progress when entering a new custom targeted session
  useEffect(() => {
    setTransitionKind('chapter');
    if (!customPracticeSession) {
      setTempProgressById({});
      return;
    }
    clearAutoNextTimer();
    setTempProgressById({});
    setCurrentIndex(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customPracticeSession?.id]);

  const effectiveStudyState = useMemo<UserStudyState>(() => {
    if (!isAiTempSession) return studyState;
    return {
      ...studyState,
      progressById: tempProgressById,
      bookmarks: [],
    };
  }, [isAiTempSession, studyState, tempProgressById]);

  const baseFilteredQuestions = useMemo(() => {
    if (customPracticeSession) {
      if (
        customPracticeSession.kind === 'ai_temp' &&
        customPracticeSession.questions
      ) {
        return customPracticeSession.questions;
      }
      if (customPracticeSession.questionIds) {
        const idSet = new Set(customPracticeSession.questionIds);
        return allQuestions.filter((q) => idSet.has(q.id));
      }
    }
    if (drillWrongOnly && layoutMode === 'kaoshibao') {
      const liveFiltered = filterAndSortWrongQuestions(allQuestions, studyState, {
        archiveTab: wrongArchiveTab,
        timeRange: wrongTimeRange,
        chapterId: wrongChapterFilter,
        tag: wrongTagFilter,
        onlyWithNotes: wrongOnlyWithNotes,
        questionIdsWithNotes: activeNotesQuestionIds,
        sortBy: wrongSortBy,
      });
      const liveMap = new Map<string, Question>();
      for (const q of liveFiltered) liveMap.set(q.id, q);
      for (const id of wrongSessionRetainedIds) {
        if (!liveMap.has(id)) {
          const found = allQuestions.find((q) => q.id === id);
          if (found) liveMap.set(id, found);
        }
      }
      if (frozenWrongOrderIds && frozenWrongOrderIds.length > 0) {
        const ordered: Question[] = [];
        const seen = new Set<string>();
        for (const id of frozenWrongOrderIds) {
          const q = liveMap.get(id);
          if (q) {
            ordered.push(q);
            seen.add(id);
          }
        }
        // Append any newly added wrong questions at the tail without shifting existing indices
        for (const q of liveFiltered) {
          if (!seen.has(q.id)) {
            ordered.push(q);
          }
        }
        return ordered;
      }
      return Array.from(liveMap.values());
    }
    if (drillWrongOnly && drillIds) {
      const byId = new Map<string, Question>();
      for (const q of allQuestions) byId.set(q.id, q);
      if (frozenWrongOrderIds && frozenWrongOrderIds.length > 0) {
        const idSet = new Set(drillIds);
        const ordered: Question[] = [];
        const seen = new Set<string>();
        for (const id of frozenWrongOrderIds) {
          if (!idSet.has(id)) continue;
          const q = byId.get(id);
          if (q) {
            ordered.push(q);
            seen.add(id);
          }
        }
        for (const id of drillIds) {
          if (seen.has(id)) continue;
          const q = byId.get(id);
          if (q) ordered.push(q);
        }
        return ordered;
      }
      const idSet = new Set(drillIds);
      return allQuestions
        .filter((q) => idSet.has(q.id))
        .sort((a, b) =>
          compareWrongEntries(
            { question: a, progress: studyState.progressById[a.id] },
            { question: b, progress: studyState.progressById[b.id] },
            wrongSortBy
          )
        );
    }
    // PracticeView only filters by chapterId/types here, so omit studyState dependency
    // to prevent unrelated answer updates from recomputing the list
    return filterQuestions(allQuestions, EMPTY_STUDY_STATE, {
      chapterId: chapterFilter,
      types: selectedTypes,
    });
  }, [
    customPracticeSession,
    allQuestions,
    chapterFilter,
    selectedTypes,
    drillWrongOnly,
    drillIds,
    frozenWrongOrderIds,
    layoutMode,
    studyState,
    wrongArchiveTab,
    wrongTimeRange,
    wrongChapterFilter,
    wrongTagFilter,
    wrongOnlyWithNotes,
    activeNotesQuestionIds,
    wrongSortBy,
    wrongSessionRetainedIds,
  ]);

  const displayedQuestions = useMemo(() => {
    if (!shuffleMode) return baseFilteredQuestions;
    return shuffleQuestions(baseFilteredQuestions, shuffleSeed);
  }, [baseFilteredQuestions, shuffleMode, shuffleSeed]);

  // Jump to requested initialQuestionId ONCE when passed from another view, then immediately consume it
  useEffect(() => {
    if (!initialQuestionId) {
      consumedInitialQuestionRef.current = null;
      return;
    }
    if (consumedInitialQuestionRef.current === initialQuestionId) {
      return;
    }
    const idx = displayedQuestions.findIndex((q) => q.id === initialQuestionId);
    if (idx >= 0) {
      consumedInitialQuestionRef.current = initialQuestionId;
      if (initialQuestionForceFresh) {
        freshRedoQuestionIdsRef.current.add(initialQuestionId);
        resetBoundInteractiveState();
      } else {
        freshRedoQuestionIdsRef.current.delete(initialQuestionId);
      }
      clearAutoNextTimer();
      setSwipeOffset(0);
      setTransitionKind('jump');
      setCurrentIndex(idx);
      scrollCardIntoViewIfNeeded(true);
      onConsumeInitialQuestion?.();
      return;
    }

    const existsInBank = allQuestions.some((q) => q.id === initialQuestionId);
    if (existsInBank && (chapterFilter !== 'all' || selectedTypes.length > 0)) {
      setChapterFilter('all');
      setSelectedTypes([]);
      return;
    }

    consumedInitialQuestionRef.current = initialQuestionId;
    onConsumeInitialQuestion?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    initialQuestionId,
    initialQuestionForceFresh,
    displayedQuestions,
    allQuestions,
    chapterFilter,
    selectedTypesKey,
  ]);

  // Clamp index when filter shrinks list
  useEffect(() => {
    if (
      currentIndex >= displayedQuestions.length &&
      displayedQuestions.length > 0
    ) {
      setCurrentIndex(Math.max(0, displayedQuestions.length - 1));
    }
  }, [currentIndex, displayedQuestions.length]);

  const currentQuestion = displayedQuestions[currentIndex] ?? null;

  // Persist independent wrong-book session & resume position immediately when moving inside wrong-book mode
  useEffect(() => {
    if (!drillWrongOnly || isCustomSession || !bankId || !currentQuestion) return;
    if (prevBankIdRef.current !== bankId) return;
    saveLastWrongQuestionId(bankId, currentQuestion.id);
    if (wrongSessionRef.current.bankId === bankId && wrongSessionRef.current.filterSignature) {
      persistWrongSessionNow({ lastWrongQuestionId: currentQuestion.id });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bankId, drillWrongOnly, isCustomSession, currentQuestion?.id]);

  // Debounce persisting bank + selectedTypes + chapterFilter + questionId + shuffleSeed + studyMode
  useEffect(() => {
    if (drillWrongOnly || isCustomSession || !bankId || !currentQuestion) return;
    if (prevBankIdRef.current !== bankId) return;
    pendingPracticePosRef.current = {
      bankId,
      payload: {
        typeFilters: selectedTypes,
        chapterFilter,
        questionId: currentQuestion.id,
        alsoRecordQuestionType: currentQuestion.type,
        shuffleSeed,
        studyMode,
      },
    };
    if (practicePosTimerRef.current !== null) {
      window.clearTimeout(practicePosTimerRef.current);
    }
    practicePosTimerRef.current = window.setTimeout(() => {
      practicePosTimerRef.current = null;
      const pending = pendingPracticePosRef.current;
      if (pending) {
        pendingPracticePosRef.current = null;
        saveBankPracticePosition(pending.bankId, pending.payload);
      }
    }, 180);
  }, [
    bankId,
    drillWrongOnly,
    isCustomSession,
    selectedTypes,
    selectedTypesKey,
    chapterFilter,
    shuffleSeed,
    studyMode,
    currentQuestion?.id,
    currentQuestion?.type,
  ]);

  const handleChangeStudyMode = (nextMode: PracticeStudyMode) => {
    clearAutoNextTimer();
    patchBoundState({ flashcardFlipped: false });
    setStudyMode(nextMode);
    if (!drillWrongOnly && !isCustomSession && bankId) {
      flushPendingPracticePosition();
      saveBankPracticePosition(bankId, {
        typeFilters: selectedTypes,
        chapterFilter,
        questionId: currentQuestion?.id ?? null,
        shuffleSeed,
        studyMode: nextMode,
      });
    }
  };

  const handleSelectTypeFilter = (targetType: PracticeTypeKey) => {
    clearAutoNextTimer();
    resetBoundInteractiveState();
    setSwipeOffset(0);
    const nextTypes = toggleSelectedQuestionType(selectedTypes, targetType);
    const nextKey = formatTypeSelectionKey(nextTypes);
    const nextBase = filterQuestions(allQuestions, studyState, {
      chapterId: chapterFilter,
      types: nextTypes,
    });
    const nextList = shuffleMode
      ? shuffleQuestions(nextBase, shuffleSeed)
      : nextBase;
    const saved = loadBankPracticePosition(bankId);
    const nextIdx = resolveSmartPracticeIndex({
      displayedQuestions: nextList,
      studyState,
      savedPos: saved,
      typeFilter: nextKey,
      isManualTypeSwitch: nextTypes.length > 0,
    });
    setTransitionKind(resolveTypeSwitchTransition(selectedTypesKey, nextKey));
    setSelectedTypes(nextTypes);
    setCurrentIndex(nextIdx);
  };

  const handleSelectChapterFilter = (nextChapter: ChapterId | 'all') => {
    clearAutoNextTimer();
    resetBoundInteractiveState();
    setSwipeOffset(0);
    const nextBase = filterQuestions(allQuestions, studyState, {
      chapterId: nextChapter,
      types: selectedTypes,
    });
    const nextList = shuffleMode
      ? shuffleQuestions(nextBase, shuffleSeed)
      : nextBase;
    const saved = loadBankPracticePosition(bankId);
    const nextIdx = resolveSmartPracticeIndex({
      displayedQuestions: nextList,
      studyState,
      savedPos: saved,
      typeFilter: selectedTypesKey,
      isManualTypeSwitch: false,
    });
    setTransitionKind('chapter');
    setChapterFilter(nextChapter);
    setCurrentIndex(nextIdx);
  };

  const currentProgress = currentQuestion
    ? effectiveStudyState.progressById[currentQuestion.id]
    : undefined;
  const isBookmarked =
    !isAiTempSession && currentQuestion
      ? studyState.bookmarks.includes(currentQuestion.id)
      : false;

  activeQuestionIdRef.current = currentQuestion?.id ?? null;

  // Render-time hard binding: NEVER read stale answer/flashcard state from another question
  const questionStateOwnerKey = `${bankId ?? activeBank?.id ?? ''}|${
    drillWrongOnly ? 'wrong' : 'std'
  }|${customPracticeSession?.id ?? 'base'}|${resetVersion}|${
    currentQuestion?.id ?? 'empty'
  }`;
  const isForcedFreshCurrent = currentQuestion
    ? freshRedoQuestionIdsRef.current.has(currentQuestion.id) ||
      (initialQuestionForceFresh &&
        initialQuestionId === currentQuestion.id)
    : false;
  const sessionWrongAnswer =
    drillWrongOnly && currentQuestion
      ? wrongSessionAnswers[currentQuestion.id]
      : undefined;
  const shouldRestoreCurrent =
    !isForcedFreshCurrent &&
    (!drillWrongOnly ||
      (currentQuestion
        ? drillSessionAnsweredRef.current.has(currentQuestion.id) ||
          Boolean(sessionWrongAnswer)
        : false));
  const baseRestoredFallback = getInitialQuestionViewState(
    currentQuestion,
    currentProgress,
    { restoreSavedAnswer: shouldRestoreCurrent }
  );
  const restoredFallback =
    shouldRestoreCurrent && sessionWrongAnswer && currentQuestion
      ? {
          ...baseRestoredFallback,
          selectedKeys: [...sessionWrongAnswer.selectedKeys],
          submitted: true,
          lastResult: sessionWrongAnswer.isCorrect,
          caseAnswerRevealed: isSubjectiveQuestion(currentQuestion.type)
            ? true
            : baseRestoredFallback.caseAnswerRevealed,
        }
      : baseRestoredFallback;
  const isStateBoundToCurrent =
    Boolean(currentQuestion) &&
    boundState.ownerKey === questionStateOwnerKey &&
    boundState.questionId === currentQuestion?.id;

  const selectedKeys = isStateBoundToCurrent
    ? boundState.selectedKeys
    : restoredFallback.selectedKeys;
  const submitted = isStateBoundToCurrent
    ? boundState.submitted
    : restoredFallback.submitted;
  const lastResult = isStateBoundToCurrent
    ? boundState.lastResult
    : restoredFallback.lastResult;
  const caseAnswerRevealed = isStateBoundToCurrent
    ? boundState.caseAnswerRevealed
    : restoredFallback.caseAnswerRevealed;
  const caseNote = isStateBoundToCurrent
    ? boundState.caseNote
    : restoredFallback.caseNote;
  const flashcardFlipped = isStateBoundToCurrent
    ? boundState.flashcardFlipped
    : false;
  const freshAnswerNonce = isStateBoundToCurrent
    ? boundState.freshAnswerNonce
    : 0;

  const patchBoundState = (
    patch: Partial<
      Omit<typeof boundState, 'ownerKey' | 'questionId'>
    >
  ) => {
    if (!currentQuestion) return;
    setBoundState((prev) => {
      const same =
        prev.ownerKey === questionStateOwnerKey &&
        prev.questionId === currentQuestion.id;
      const base = same
        ? prev
        : {
            ownerKey: questionStateOwnerKey,
            questionId: currentQuestion.id,
            selectedKeys: restoredFallback.selectedKeys,
            submitted: restoredFallback.submitted,
            lastResult: restoredFallback.lastResult,
            caseAnswerRevealed: restoredFallback.caseAnswerRevealed,
            caseNote: restoredFallback.caseNote,
            flashcardFlipped: false,
            freshAnswerNonce: 0,
          };
      return {
        ...base,
        ...patch,
        ownerKey: questionStateOwnerKey,
        questionId: currentQuestion.id,
      };
    });
  };

  // Explicit render-level guard verifying answered state truly belongs to currentQuestion.id
  const canRevealCurrentAnswer = shouldRevealQuestionAnswer({
    studyMode,
    currentQuestionId: currentQuestion?.id ?? null,
    answeredQuestionId: isStateBoundToCurrent ? boundState.questionId : null,
    submitted: isStateBoundToCurrent ? boundState.submitted : false,
    hasRestoredSavedAttempt: Boolean(
      shouldRestoreCurrent &&
        (sessionWrongAnswer || (currentProgress && currentProgress.attempts > 0))
    ),
  });
  const isCurrentQuestionAnswered =
    Boolean(currentQuestion) &&
    submitted &&
    (isStateBoundToCurrent
      ? boundState.questionId === currentQuestion?.id
      : Boolean(
          shouldRestoreCurrent &&
            (sessionWrongAnswer || (currentProgress && currentProgress.attempts > 0))
        ));

  // Cancel any pending auto-next timer when question, drill mode, session, or reset changes
  useEffect(() => {
    clearAutoNextTimer();
    setSwipeOffset(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentQuestion?.id, drillWrongOnly, customPracticeSession?.id, resetVersion]);

  // Share current visible question & answer state with the root AI tutor (memory only, no API calls)
  useEffect(() => {
    if (!onActiveQuestionChange) return;
    if (!currentQuestion) {
      onActiveQuestionChange(null);
      return;
    }
    onActiveQuestionChange({
      question: currentQuestion,
      submitted: isCurrentQuestionAnswered,
      selectedKeys,
      lastResult,
      source: 'practice',
      wrongCount: currentProgress?.wrongCount ?? 0,
    });
  }, [
    currentQuestion,
    isCurrentQuestionAnswered,
    selectedKeys,
    lastResult,
    currentProgress?.wrongCount,
    onActiveQuestionChange,
  ]);

  const overallStats = useMemo(
    () =>
      computeOverallStats(
        isAiTempSession ? displayedQuestions : allQuestions,
        effectiveStudyState
      ),
    [isAiTempSession, displayedQuestions, allQuestions, effectiveStudyState]
  );

  // Sync remaining questions count to FocusTopBar
  useEffect(() => {
    if (!onRemainingCountChange) return;
    if (displayedQuestions.length === 0) {
      onRemainingCountChange(0);
      return;
    }
    if (drillWrongOnly) {
      const remainingDrill = displayedQuestions.filter(
        (q) => !drillSessionAnsweredRef.current.has(q.id)
      ).length;
      onRemainingCountChange(remainingDrill);
      return;
    }
    const unansweredInQueue = displayedQuestions.filter(
      (q) => (effectiveStudyState.progressById[q.id]?.attempts ?? 0) === 0
    ).length;
    if (unansweredInQueue > 0) {
      onRemainingCountChange(unansweredInQueue);
    } else {
      onRemainingCountChange(
        Math.max(0, displayedQuestions.length - currentIndex - 1)
      );
    }
  }, [
    displayedQuestions,
    currentIndex,
    drillWrongOnly,
    effectiveStudyState.progressById,
    onRemainingCountChange,
  ]);

  const recordPracticeAttempt = (
    question: Question,
    keys: string[],
    isCorrect: boolean,
    opts?: { clearWrongOnCorrect?: boolean; userNote?: string }
  ) => {
    if (isAiTempSession) {
      setTempProgressById((prev) => {
        const old = prev[question.id];
        const now = Date.now();
        return {
          ...prev,
          [question.id]: {
            questionId: question.id,
            attempts: (old?.attempts ?? 0) + 1,
            correctCount: (old?.correctCount ?? 0) + (isCorrect ? 1 : 0),
            wrongCount: (old?.wrongCount ?? 0) + (isCorrect ? 0 : 1),
            lastCorrect: isCorrect,
            lastSelected: [...keys],
            inWrongBook: !isCorrect,
            userNote: opts?.userNote !== undefined ? opts.userNote : old?.userNote,
            lastAnsweredAt: now,
            lastWrongAt: !isCorrect ? now : old?.lastWrongAt,
          },
        };
      });
      return;
    }
    freshRedoQuestionIdsRef.current.delete(question.id);
    if (drillWrongOnly) {
      const answerEntry: BankWrongSessionAnswer = {
        isCorrect,
        selectedKeys: [...keys],
        answeredAt: Date.now(),
      };
      const nextAnswers = {
        ...wrongSessionRef.current.answeredById,
        [question.id]: answerEntry,
      };
      let nextRetained = wrongSessionRef.current.retainedIds;
      if (isCorrect && wrongClearThreshold > 0) {
        const prevProg = studyState.progressById[question.id];
        const prevStreak = Math.max(0, prevProg?.wrongClearStreak ?? 0);
        if (prevProg?.inWrongBook && prevStreak + 1 >= wrongClearThreshold) {
          if (!nextRetained.includes(question.id)) {
            nextRetained = [...nextRetained, question.id];
          }
          setWrongSessionRetainedIds(nextRetained);
        }
      }
      drillSessionAnsweredRef.current.add(question.id);
      setWrongSessionAnswers(nextAnswers);
      setWrongSessionResults((prev) => ({ ...prev, [question.id]: isCorrect }));
      persistWrongSessionNow({
        answeredById: nextAnswers,
        retainedIds: nextRetained,
        lastWrongQuestionId: question.id,
      });
    }
    onRecordAttempt(question, keys, isCorrect, opts);
  };

  const scheduleAutoNextIfEnabled = (isCorrect: boolean) => {
    clearAutoNextTimer();
    if (
      !currentQuestion ||
      !isCorrect ||
      !autoNextOnCorrect ||
      studyMode !== 'quiz' ||
      currentIndex >= displayedQuestions.length - 1
    ) {
      return;
    }
    const scheduledFromQuestionId = currentQuestion.id;
    const delayMs = clampAutoNextDelayMs(autoNextDelayMs);
    setAutoNextPending(true);
    autoNextTimerRef.current = window.setTimeout(() => {
      autoNextTimerRef.current = null;
      setAutoNextPending(false);
      // Abort if user already navigated manually away from the question that triggered auto-next
      if (activeQuestionIdRef.current !== scheduledFromQuestionId) {
        return;
      }
      resetBoundInteractiveState();
      setSwipeOffset(0);
      setTransitionKind('next');
      setCurrentIndex((i) =>
        i < displayedQuestions.length - 1 ? i + 1 : i
      );
    }, delayMs);
  };

  const handleSelectOption = (
    key: string,
    source: 'click' | 'touch' | 'keyboard' = 'click'
  ) => {
    if (!currentQuestion || studyMode !== 'quiz') return;
    if (isCurrentQuestionAnswered) return;

    // Dedupe delayed synthetic click after fast mobile touch tap so multiple-choice never double-toggles
    if (source === 'click') {
      const handled = lastTouchOptionHandledRef.current;
      if (
        handled &&
        handled.questionId === currentQuestion.id &&
        handled.key === key &&
        Date.now() - handled.at < 480
      ) {
        lastTouchOptionHandledRef.current = null;
        return;
      }
      if (isSwipeClickBlocked()) return;
    } else if (source === 'touch') {
      if (isSwipeClickBlocked()) return;
      lastTouchOptionHandledRef.current = {
        questionId: currentQuestion.id,
        key,
        at: Date.now(),
      };
    }

    if (currentQuestion.type === 'single') {
      const nextSelected = [key];
      const isCorrect = gradeQuestion(currentQuestion, nextSelected);
      if (drillWrongOnly) {
        drillSessionAnsweredRef.current.add(currentQuestion.id);
      }
      patchBoundState({
        selectedKeys: nextSelected,
        submitted: true,
        lastResult: isCorrect,
        freshAnswerNonce: freshAnswerNonce + 1,
      });
      recordPracticeAttempt(currentQuestion, nextSelected, isCorrect, {
        clearWrongOnCorrect: drillWrongOnly,
      });
      scheduleAutoNextIfEnabled(isCorrect);
    } else if (currentQuestion.type === 'multiple') {
      patchBoundState({
        selectedKeys: selectedKeys.includes(key)
          ? selectedKeys.filter((k) => k !== key)
          : [...selectedKeys, key],
      });
    }
  };

  const handleSubmitMultiple = () => {
    if (isSwipeClickBlocked()) return;
    if (!currentQuestion || currentQuestion.type !== 'multiple') return;
    if (selectedKeys.length === 0 || isCurrentQuestionAnswered) return;
    const isCorrect = gradeQuestion(currentQuestion, selectedKeys);
    if (drillWrongOnly) {
      drillSessionAnsweredRef.current.add(currentQuestion.id);
    }
    patchBoundState({
      submitted: true,
      lastResult: isCorrect,
      freshAnswerNonce: freshAnswerNonce + 1,
    });
    recordPracticeAttempt(currentQuestion, selectedKeys, isCorrect, {
      clearWrongOnCorrect: drillWrongOnly,
    });
    scheduleAutoNextIfEnabled(isCorrect);
  };

  const handleSubmitFillBlank = () => {
    if (!currentQuestion || !isFillBlankQuestion(currentQuestion.type)) return;
    if (isCurrentQuestionAnswered) return;
    const expected = normalizeFillBlankAnswers(currentQuestion);
    const trimmed = expected.map((_, idx) => (selectedKeys[idx] ?? '').trim());
    if (trimmed.every((v) => v.length === 0)) return;
    const isCorrect = gradeQuestion(currentQuestion, trimmed);
    if (drillWrongOnly) {
      drillSessionAnsweredRef.current.add(currentQuestion.id);
    }
    patchBoundState({
      selectedKeys: trimmed,
      submitted: true,
      lastResult: isCorrect,
      freshAnswerNonce: freshAnswerNonce + 1,
    });
    recordPracticeAttempt(currentQuestion, trimmed, isCorrect, {
      clearWrongOnCorrect: drillWrongOnly,
    });
    scheduleAutoNextIfEnabled(isCorrect);
  };

  const handleSelectMatchingOption = (subIdx: number, optionKey: string) => {
    if (isSwipeClickBlocked()) return;
    if (!currentQuestion || !isMatchingQuestion(currentQuestion.type)) return;
    if (studyMode !== 'quiz' || isCurrentQuestionAnswered) return;
    const subs = normalizeMatchingSubQuestions(currentQuestion);
    const next = Array.from(
      { length: Math.max(subs.length, subIdx + 1) },
      (_, idx) => (idx === subIdx ? optionKey : selectedKeys[idx] ?? '')
    );
    patchBoundState({ selectedKeys: next });
  };

  const handleSubmitMatching = () => {
    if (isSwipeClickBlocked()) return;
    if (!currentQuestion || !isMatchingQuestion(currentQuestion.type)) return;
    if (isCurrentQuestionAnswered) return;
    const subs = normalizeMatchingSubQuestions(currentQuestion);
    if (subs.length === 0) return;
    const normalizedSelections = subs.map((_, idx) =>
      (selectedKeys[idx] ?? '').trim().toUpperCase()
    );
    if (normalizedSelections.some((v) => !v)) return;
    const isCorrect = gradeQuestion(currentQuestion, normalizedSelections);
    if (drillWrongOnly) {
      drillSessionAnsweredRef.current.add(currentQuestion.id);
    }
    patchBoundState({
      selectedKeys: normalizedSelections,
      submitted: true,
      lastResult: isCorrect,
      freshAnswerNonce: freshAnswerNonce + 1,
    });
    recordPracticeAttempt(currentQuestion, normalizedSelections, isCorrect, {
      clearWrongOnCorrect: drillWrongOnly,
    });
    scheduleAutoNextIfEnabled(isCorrect);
  };

  const handleCaseSelfAssess = (mastered: boolean) => {
    if (!currentQuestion || !isSubjectiveQuestion(currentQuestion.type)) return;
    if (mastered && caseNote.trim().length < 4) return;
    if (drillWrongOnly) {
      drillSessionAnsweredRef.current.add(currentQuestion.id);
    }
    freshRedoQuestionIdsRef.current.delete(currentQuestion.id);
    patchBoundState({
      submitted: true,
      lastResult: mastered,
      caseAnswerRevealed: true,
    });
    recordPracticeAttempt(currentQuestion, [], mastered, {
      clearWrongOnCorrect: drillWrongOnly,
      userNote: caseNote,
    });
    scheduleAutoNextIfEnabled(mastered);
  };

  const handleRedoCurrent = () => {
    clearAutoNextTimer();
    if (currentQuestion) {
      drillSessionAnsweredRef.current.delete(currentQuestion.id);
      if (drillWrongOnly) {
        const nextAnswers = { ...wrongSessionRef.current.answeredById };
        delete nextAnswers[currentQuestion.id];
        setWrongSessionAnswers(nextAnswers);
        setWrongSessionResults((prev) => {
          if (!(currentQuestion.id in prev)) return prev;
          const next = { ...prev };
          delete next[currentQuestion.id];
          return next;
        });
        persistWrongSessionNow({
          answeredById: nextAnswers,
          lastWrongQuestionId: currentQuestion.id,
        });
      }
    }
    const resetKeys =
      currentQuestion && isFillBlankQuestion(currentQuestion.type)
        ? Array.from(
            { length: normalizeFillBlankAnswers(currentQuestion).length },
            () => ''
          )
        : currentQuestion && isMatchingQuestion(currentQuestion.type)
        ? Array.from(
            { length: normalizeMatchingSubQuestions(currentQuestion).length },
            () => ''
          )
        : [];
    patchBoundState({
      selectedKeys: resetKeys,
      submitted: false,
      lastResult: null,
      caseAnswerRevealed: false,
      freshAnswerNonce: 0,
      flashcardFlipped: false,
    });
  };

  const handleConfirmResetMarks = () => {
    clearAutoNextTimer();
    drillSessionAnsweredRef.current.clear();
    setConfirmingResetMarks(false);
    resetBoundInteractiveState();
    onResetAnswerMarks();
  };

  const goPrev = (fromSwipe = false) => {
    clearAutoNextTimer();
    lastTouchOptionHandledRef.current = null;
    if (!fromSwipe) {
      clearSwipeClickLock();
    }
    const maxIdx = Math.max(0, displayedQuestions.length - 1);
    if (currentIndexRef.current <= 0) {
      setCurrentIndex(0);
      return;
    }
    const nextIdx = Math.max(0, Math.min(maxIdx, currentIndexRef.current - 1));
    currentIndexRef.current = nextIdx;
    if (drillWrongOnly && !isCustomSession && displayedQuestions[nextIdx]) {
      persistWrongSessionNow({ lastWrongQuestionId: displayedQuestions[nextIdx].id });
    }
    resetBoundInteractiveState();
    setSwipeOffset(0);
    setTransitionKind('prev');
    setCurrentIndex((i) => Math.max(0, Math.min(maxIdx, i - 1)));
    scrollCardIntoViewIfNeeded(false);
  };

  const goNext = (fromSwipe = false) => {
    clearAutoNextTimer();
    lastTouchOptionHandledRef.current = null;
    if (!fromSwipe) {
      clearSwipeClickLock();
    }
    const maxIdx = Math.max(0, displayedQuestions.length - 1);
    if (currentIndexRef.current >= maxIdx) {
      setCurrentIndex(maxIdx);
      return;
    }
    const nextIdx = Math.max(0, Math.min(maxIdx, currentIndexRef.current + 1));
    currentIndexRef.current = nextIdx;
    if (drillWrongOnly && !isCustomSession && displayedQuestions[nextIdx]) {
      persistWrongSessionNow({ lastWrongQuestionId: displayedQuestions[nextIdx].id });
    }
    resetBoundInteractiveState();
    setSwipeOffset(0);
    setTransitionKind('next');
    setCurrentIndex((i) => Math.max(0, Math.min(maxIdx, i + 1)));
    scrollCardIntoViewIfNeeded(false);
  };

  const handleRemoveCurrentWrongInKaoshibao = () => {
    if (!currentQuestion) return;
    clearAutoNextTimer();
    const removedId = currentQuestion.id;
    const nextLength = Math.max(0, displayedQuestions.length - 1);
    const nextIdx =
      nextLength === 0 ? 0 : Math.min(currentIndexRef.current, nextLength - 1);

    drillSessionAnsweredRef.current.delete(removedId);
    const nextAnswers = { ...wrongSessionRef.current.answeredById };
    delete nextAnswers[removedId];
    const nextRetained = wrongSessionRef.current.retainedIds.filter((id) => id !== removedId);
    const nextFrozen = wrongSessionRef.current.frozenOrderIds.filter((id) => id !== removedId);
    const remainingQuestions = displayedQuestions.filter((q) => q.id !== removedId);
    const nextParkedId = remainingQuestions[nextIdx]?.id ?? null;

    setWrongSessionAnswers(nextAnswers);
    setWrongSessionRetainedIds((prev) => prev.filter((id) => id !== removedId));
    setFrozenWrongOrderIds((prev) =>
      prev ? prev.filter((id) => id !== removedId) : prev
    );
    setWrongSessionResults((prev) => {
      if (!(removedId in prev)) return prev;
      const next = { ...prev };
      delete next[removedId];
      return next;
    });
    if (drillWrongOnly && !isCustomSession) {
      persistWrongSessionNow({
        answeredById: nextAnswers,
        retainedIds: nextRetained,
        frozenOrderIds: nextFrozen,
        lastWrongQuestionId: nextParkedId,
      });
    }
    onRemoveWrong(removedId);
    currentIndexRef.current = nextIdx;
    resetBoundInteractiveState();
    setSwipeOffset(0);
    setTransitionKind('next');
    setCurrentIndex(nextIdx);
  };

  const handleClearAllWrongInKaoshibao = () => {
    clearAutoNextTimer();
    clearBankWrongSession(bankId);
    wrongSessionRef.current = {
      bankId,
      filterSignature: wrongSessionRef.current.filterSignature,
      answeredById: {},
      retainedIds: [],
      frozenOrderIds: [],
      lastWrongQuestionId: null,
    };
    drillSessionAnsweredRef.current.clear();
    setWrongSessionAnswers({});
    setWrongSessionResults({});
    setWrongSessionRetainedIds([]);
    setFrozenWrongOrderIds([]);
    resetBoundInteractiveState();
    setSwipeOffset(0);
    setCurrentIndex(0);
    onClearAllWrong?.();
  };

  const handleToggleArchiveCurrentWrongInKaoshibao = () => {
    if (!currentQuestion || !onToggleArchiveWrong) return;
    clearAutoNextTimer();
    const targetId = currentQuestion.id;
    const currentlyArchived = Boolean(currentProgress?.archived);
    const nextLength = Math.max(0, displayedQuestions.length - 1);
    const nextIdx =
      nextLength === 0 ? 0 : Math.min(currentIndexRef.current, nextLength - 1);
    const nextAnswers = { ...wrongSessionRef.current.answeredById };
    delete nextAnswers[targetId];
    const nextRetained = wrongSessionRef.current.retainedIds.filter((id) => id !== targetId);
    const nextFrozen = wrongSessionRef.current.frozenOrderIds.filter((id) => id !== targetId);
    const remainingQuestions = displayedQuestions.filter((q) => q.id !== targetId);
    const nextParkedId = remainingQuestions[nextIdx]?.id ?? null;

    setWrongSessionAnswers(nextAnswers);
    setWrongSessionRetainedIds((prev) => prev.filter((id) => id !== targetId));
    setFrozenWrongOrderIds((prev) =>
      prev ? prev.filter((id) => id !== targetId) : prev
    );
    if (drillWrongOnly && !isCustomSession) {
      persistWrongSessionNow({
        answeredById: nextAnswers,
        retainedIds: nextRetained,
        frozenOrderIds: nextFrozen,
        lastWrongQuestionId: nextParkedId,
      });
    }
    onToggleArchiveWrong(targetId, !currentlyArchived);
    currentIndexRef.current = nextIdx;
    resetBoundInteractiveState();
    setSwipeOffset(0);
    setTransitionKind('next');
    setCurrentIndex(nextIdx);
  };

  const slayLastTriggeredAtRef = useRef(0);
  const handleSlayCurrentQuestion = () => {
    if (!currentQuestion) return;
    const now = Date.now();
    if (now - slayLastTriggeredAtRef.current < 260) return;
    slayLastTriggeredAtRef.current = now;
    clearAutoNextTimer();

    const targetId = currentQuestion.id;
    const isKsbWrong = layoutMode === 'kaoshibao' && drillWrongOnly;

    if (currentProgress?.inWrongBook) {
      setWrongSessionRetainedIds((prev) => prev.filter((id) => id !== targetId));
      setFrozenWrongOrderIds((prev) =>
        prev ? prev.filter((id) => id !== targetId) : prev
      );
      onRemoveWrong(targetId);
    }

    if (!currentProgress || !currentProgress.lastCorrect) {
      let masterKeys: string[] = [];
      if (isMatchingQuestion(currentQuestion.type)) {
        masterKeys = normalizeMatchingSubQuestions(currentQuestion).map((sq) =>
          sq.answer.trim().toUpperCase()
        );
      } else if (isFillBlankQuestion(currentQuestion.type)) {
        masterKeys = normalizeFillBlankAnswers(currentQuestion).map(
          (accepted) => accepted[0] ?? ''
        );
      } else if (!isSubjectiveQuestion(currentQuestion.type)) {
        masterKeys = [...currentQuestion.correctAnswers];
      }
      if (drillWrongOnly && !isKsbWrong) {
        drillSessionAnsweredRef.current.add(targetId);
      }
      onRecordAttempt(currentQuestion, masterKeys, true, {
        clearWrongOnCorrect: true,
      });
    }

    if (isKsbWrong) {
      const nextLength = Math.max(0, displayedQuestions.length - 1);
      const nextIdx =
        nextLength === 0 ? 0 : Math.min(currentIndexRef.current, nextLength - 1);
      const remainingQuestions = displayedQuestions.filter((q) => q.id !== targetId);
      const nextAnswers = { ...wrongSessionRef.current.answeredById };
      delete nextAnswers[targetId];
      const nextRetained = wrongSessionRef.current.retainedIds.filter((id) => id !== targetId);
      const nextFrozen = wrongSessionRef.current.frozenOrderIds.filter((id) => id !== targetId);
      setWrongSessionAnswers(nextAnswers);
      persistWrongSessionNow({
        answeredById: nextAnswers,
        retainedIds: nextRetained,
        frozenOrderIds: nextFrozen,
        lastWrongQuestionId: remainingQuestions[nextIdx]?.id ?? null,
      });
      currentIndexRef.current = nextIdx;
      resetBoundInteractiveState();
      setSwipeOffset(0);
      setTransitionKind('next');
      setCurrentIndex(nextIdx);
      return;
    }

    if (currentIndexRef.current < displayedQuestions.length - 1) {
      goNext(false);
    }
  };

  const handleReshuffle = () => {
    clearAutoNextTimer();
    resetBoundInteractiveState();
    setSwipeOffset(0);
    setTransitionKind('shuffle');
    const nextSeed = generateShuffleSeed(shuffleSeed);
    setShuffleSeed(nextSeed);
    setCurrentIndex(0);
    if (!drillWrongOnly && !isCustomSession && bankId) {
      if (practicePosTimerRef.current !== null) {
        window.clearTimeout(practicePosTimerRef.current);
        practicePosTimerRef.current = null;
      }
      pendingPracticePosRef.current = null;
      const nextList = shuffleQuestions(baseFilteredQuestions, nextSeed);
      saveBankPracticePosition(bankId, {
        typeFilters: selectedTypes,
        chapterFilter,
        questionId: nextList[0]?.id ?? currentQuestion?.id ?? null,
        shuffleSeed: nextSeed,
        studyMode,
      });
    }
  };

  const handleToggleShuffleClick = () => {
    clearAutoNextTimer();
    resetBoundInteractiveState();
    setSwipeOffset(0);
    setTransitionKind('shuffle');
    if (!shuffleMode) {
      const nextSeed = generateShuffleSeed(shuffleSeed);
      setShuffleSeed(nextSeed);
      if (!drillWrongOnly && !isCustomSession && bankId) {
        if (practicePosTimerRef.current !== null) {
          window.clearTimeout(practicePosTimerRef.current);
          practicePosTimerRef.current = null;
        }
        pendingPracticePosRef.current = null;
        const nextList = shuffleQuestions(baseFilteredQuestions, nextSeed);
        saveBankPracticePosition(bankId, {
          typeFilters: selectedTypes,
          chapterFilter,
          questionId: nextList[0]?.id ?? currentQuestion?.id ?? null,
          shuffleSeed: nextSeed,
          studyMode,
        });
      }
    }
    onToggleShuffle();
    setCurrentIndex(0);
  };

  // Mobile touch handlers:
  // - Allow horizontal swiping & smooth vertical scrolling anywhere on option cards
  // - Ignore nav/toolbar buttons & form inputs
  // - Handle crisp first-tap on options immediately on touchend (tolerating natural thumb micro-jitter <= 14px)
  const handleTouchStart = (e: TouchEvent<HTMLElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    const target = e.target as HTMLElement | null;
    const optionBtn = target?.closest?.(
      '[data-practice-option="true"]'
    ) as HTMLButtonElement | null;
    const ignore =
      !optionBtn &&
      Boolean(
        target?.closest?.('button, a, [role="button"], input, textarea, select')
      );
    touchStartRef.current = {
      x: touch.clientX,
      y: touch.clientY,
      startScrollY: window.scrollY,
      startTime: Date.now(),
      maxMove: 0,
      verticalScroll: false,
      ignore,
      movedPastThreshold: false,
      optionKey:
        optionBtn && !optionBtn.disabled
          ? (optionBtn.dataset.optionKey ?? null)
          : null,
      optionQuestionId: currentQuestion?.id ?? null,
    };
  };

  const handleTouchMove = (e: TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    const touch = e.touches[0];
    if (!start || start.ignore || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dist = Math.hypot(dx, dy);
    if (dist > start.maxMove) {
      start.maxMove = dist;
    }
    if (
      !start.verticalScroll &&
      (Math.abs(window.scrollY - start.startScrollY) > 6 ||
        (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 1.15))
    ) {
      start.verticalScroll = true;
      if (swipeOffset !== 0) {
        setSwipeOffset(0);
      }
      return;
    }
    if (
      !start.movedPastThreshold &&
      dist > SWIPE_MOVE_CANCEL_THRESHOLD_PX
    ) {
      start.movedPastThreshold = true;
      clearAutoNextTimer();
    }
    if (
      !start.verticalScroll &&
      Math.abs(dx) > SWIPE_VISUAL_DRAG_THRESHOLD_PX &&
      Math.abs(dx) > Math.abs(dy) * 1.6
    ) {
      clearAutoNextTimer();
      const clamped = Math.max(-20, Math.min(20, dx * 0.22));
      setSwipeOffset(clamped);
    } else if (swipeOffset !== 0) {
      setSwipeOffset(0);
    }
  };

  const handleTouchEnd = (e: TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    setSwipeOffset(0);
    if (!start || start.ignore) return;
    const touch = e.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dist = Math.hypot(dx, dy);
    const maxMovePx = Math.max(start.maxMove, dist);
    const scrollDeltaY = window.scrollY - start.startScrollY;
    const elapsedMs = Date.now() - start.startTime;
    const dir =
      start.verticalScroll || Math.abs(scrollDeltaY) >= 12
        ? null
        : resolveSwipeDirection(dx, dy);

    const outcome = classifyPracticeTouchEnd({
      maxMovePx,
      scrollDeltaY,
      elapsedMs,
      verticalScrollDetected: start.verticalScroll,
      startedOnOption: Boolean(start.optionKey),
      swipeDirection: dir,
    });

    if (outcome === 'swipe' && dir !== null) {
      e.preventDefault();
      clearAutoNextTimer();
      // Only engage short anti-penetration lock when a horizontal swipe page turn actually triggered
      engageSwipeClickLock(SWIPE_CLICK_LOCK_MS);
      const now = Date.now();
      if (now - lastSwipeNavAtRef.current < SWIPE_NAV_THROTTLE_MS) {
        return;
      }
      lastSwipeNavAtRef.current = now;
      if (dir === 'next') {
        goNext(true);
      } else {
        goPrev(true);
      }
      return;
    }

    if (
      outcome === 'tap' &&
      start.optionKey &&
      start.optionQuestionId &&
      start.optionQuestionId === currentQuestion?.id
    ) {
      handleSelectOption(start.optionKey, 'touch');
    }
  };

  const handleTouchCancel = () => {
    touchStartRef.current = null;
    setSwipeOffset(0);
  };

  const handleStageClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    // Never block Prev / Next / Redo navigation buttons
    if (target?.closest?.('[data-practice-nav="true"]')) {
      return;
    }
    if (isSwipeClickBlocked()) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // Keyboard shortcuts: A-E to answer, Enter to submit multi, ArrowLeft/Right to navigate
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        repairModalOpen ||
        (typeof document !== 'undefined' &&
          Boolean(document.querySelector('[role="dialog"][aria-modal="true"]')))
      ) {
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!currentQuestion) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (studyMode === 'flashcard' && e.key === ' ') {
        e.preventDefault();
        playCardFlip();
        patchBoundState({ flashcardFlipped: !flashcardFlipped });
      } else if (
        studyMode === 'quiz' &&
        !isCurrentQuestionAnswered &&
        currentQuestion.options &&
        !isMatchingQuestion(currentQuestion.type)
      ) {
        const upper = e.key.toUpperCase();
        const match = currentQuestion.options.find((o) => o.key === upper);
        if (match) {
          e.preventDefault();
          handleSelectOption(match.key, 'keyboard');
        } else if (
          e.key === 'Enter' &&
          currentQuestion.type === 'multiple' &&
          selectedKeys.length > 0
        ) {
          e.preventDefault();
          handleSubmitMultiple();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    repairModalOpen,
    currentQuestion,
    currentIndex,
    displayedQuestions.length,
    studyMode,
    isCurrentQuestionAnswered,
    selectedKeys,
    flashcardFlipped,
    autoNextOnCorrect,
  ]);

  const isCurrentSubjective = currentQuestion
    ? isSubjectiveQuestion(currentQuestion.type)
    : false;
  const isCurrentFillBlank = currentQuestion
    ? isFillBlankQuestion(currentQuestion.type)
    : false;
  const isCurrentMatching = currentQuestion
    ? isMatchingQuestion(currentQuestion.type)
    : false;
  const expectedBlanks = useMemo(
    () =>
      currentQuestion && isFillBlankQuestion(currentQuestion.type)
        ? normalizeFillBlankAnswers(currentQuestion)
        : [],
    [currentQuestion]
  );
  const fillGrade = useMemo(
    () =>
      currentQuestion &&
      isFillBlankQuestion(currentQuestion.type) &&
      isCurrentQuestionAnswered
        ? gradeFillBlankQuestion(currentQuestion, selectedKeys)
        : null,
    [currentQuestion, isCurrentQuestionAnswered, selectedKeys]
  );
  const matchingSubs = useMemo(
    () =>
      currentQuestion && isMatchingQuestion(currentQuestion.type)
        ? normalizeMatchingSubQuestions(currentQuestion)
        : [],
    [currentQuestion]
  );
  const matchingGrade = useMemo(
    () =>
      currentQuestion &&
      isMatchingQuestion(currentQuestion.type) &&
      isCurrentQuestionAnswered
        ? gradeMatchingQuestion(currentQuestion, selectedKeys)
        : null,
    [currentQuestion, isCurrentQuestionAnswered, selectedKeys]
  );

  const showExplanation =
    studyMode === 'recite' ||
    (studyMode === 'quiz' &&
      (canRevealCurrentAnswer ||
        (isCurrentSubjective &&
          caseAnswerRevealed &&
          (isStateBoundToCurrent || shouldRestoreCurrent))));

  const activeMobileFilterCount =
    selectedTypes.length +
    (shuffleMode ? 1 : 0) +
    (autoNextOnCorrect ? 1 : 0);

  const cardMotionSpec = getPracticeCardMotionSpec(transitionKind);
  const cardSlideStyle = {
    '--card-enter-x': `${cardMotionSpec.enterX}px`,
    '--card-enter-y': `${cardMotionSpec.enterY}px`,
    '--card-enter-scale': String(cardMotionSpec.enterScale),
    '--card-enter-duration': `${Math.round(cardMotionSpec.enterDuration * 1000)}ms`,
  } as CSSProperties;
  const cardTransitionKey = buildPracticeCardTransitionKey({
    questionId: currentQuestion?.id ?? null,
    chapterFilter,
    typeFilter: selectedTypesKey,
    drillWrongOnly,
    customSessionId: customPracticeSession?.id ?? null,
    shuffleMode,
    shuffleSeed,
  });
  const prevCardKeyRef = useRef(cardTransitionKey);
  const hasCardTransitionedRef = useRef(false);
  if (prevCardKeyRef.current !== cardTransitionKey) {
    prevCardKeyRef.current = cardTransitionKey;
    hasCardTransitionedRef.current = true;
  }
  const cardContentFadeClass = hasCardTransitionedRef.current
    ? 'practice-content-fade-in'
    : '';
  const deckScopeKey = `${chapterFilter}|${selectedTypesKey}|${
    drillWrongOnly ? 'wrong' : 'std'
  }|${customPracticeSession?.id ?? 'base'}|${shuffleMode ? shuffleSeed : 0}`;
  const prevDeckScopeRef = useRef(deckScopeKey);
  const hasDeckTransitionedRef = useRef(false);
  if (prevDeckScopeRef.current !== deckScopeKey) {
    prevDeckScopeRef.current = deckScopeKey;
    hasDeckTransitionedRef.current = true;
  }
  const deckEnterClass = hasDeckTransitionedRef.current
    ? 'practice-deck-enter'
    : '';

  const jumpToQuestionIndex = (idx: number) => {
    clearAutoNextTimer();
    const maxIdx = Math.max(0, displayedQuestions.length - 1);
    const clamped = Math.max(0, Math.min(maxIdx, idx));
    const dir = resolveIndexTransition(currentIndexRef.current, clamped);
    currentIndexRef.current = clamped;
    if (drillWrongOnly && !isCustomSession && displayedQuestions[clamped]) {
      persistWrongSessionNow({ lastWrongQuestionId: displayedQuestions[clamped].id });
    }
    resetBoundInteractiveState();
    setSwipeOffset(0);
    setTransitionKind(dir);
    setCurrentIndex(clamped);
  };

  if (layoutMode === 'kaoshibao') {
    return (
      <>
        <KaoshibaoPracticeShell
          bankId={bankId ?? activeBank?.id ?? null}
          bankName={activeBank?.name ?? '当前题库'}
          chapters={chapters}
          allQuestions={allQuestions}
          displayedQuestions={displayedQuestions}
          currentIndex={currentIndex}
          currentQuestion={currentQuestion}
          currentProgress={currentProgress}
          effectiveStudyState={effectiveStudyState}
          overallStats={overallStats}
          theme={theme}
          studyMode={studyMode}
          chapterFilter={chapterFilter}
          selectedTypes={selectedTypes}
          shuffleMode={shuffleMode}
          onReshuffle={handleReshuffle}
          autoNextOnCorrect={autoNextOnCorrect}
          autoNextDelayMs={autoNextDelayMs}
          onChangeAutoNextDelayMs={onChangeAutoNextDelayMs}
          wrongClearThreshold={wrongClearThreshold}
          onChangeWrongClearThreshold={onChangeWrongClearThreshold}
          wrongArchiveTab={wrongArchiveTab}
          wrongTimeRange={wrongTimeRange}
          wrongOnlyWithNotes={wrongOnlyWithNotes}
          wrongChapterFilter={wrongChapterFilter}
          wrongTagFilter={wrongTagFilter}
          wrongSortBy={wrongSortBy}
          wrongActiveTotalCount={wrongActiveTotalCount}
          wrongArchivedTotalCount={wrongArchivedTotalCount}
          wrongTagOptions={wrongTagOptions}
          wrongSessionResults={wrongSessionResults}
          onChangeWrongArchiveTab={(tab) => {
            updateWrongArchiveTab(tab);
            setWrongTagFilter('all');
            resetKsbWrongFilterSession({ archiveTab: tab, tag: 'all' });
          }}
          onChangeWrongTimeRange={(range) => {
            updateWrongTimeRange(range);
            resetKsbWrongFilterSession({ timeRange: range });
          }}
          onToggleWrongOnlyWithNotes={() => {
            const nextNotes = !wrongOnlyWithNotes;
            toggleWrongOnlyWithNotes();
            resetKsbWrongFilterSession({ onlyWithNotes: nextNotes });
          }}
          onChangeWrongChapterFilter={(cid) => {
            setWrongChapterFilter(cid);
            resetKsbWrongFilterSession({ chapterId: cid });
          }}
          onChangeWrongTagFilter={(tag) => {
            setWrongTagFilter(tag);
            resetKsbWrongFilterSession({ tag });
          }}
          onChangeWrongSortBy={(sort) => {
            updateWrongSortBy(sort);
            resetKsbWrongFilterSession({ sortBy: sort });
          }}
          onResetWrongFilters={() => {
            resetWrongFilterPrefs();
            setWrongChapterFilter('all');
            setWrongTagFilter('all');
            resetKsbWrongFilterSession({
              archiveTab: 'active',
              timeRange: 'all',
              chapterId: 'all',
              tag: 'all',
              onlyWithNotes: false,
              sortBy: 'order',
            });
          }}
          onResetWrongSessionRound={
            drillWrongOnly ? handleResetWrongSessionRound : undefined
          }
          onRemoveCurrentWrong={handleRemoveCurrentWrongInKaoshibao}
          onToggleArchiveCurrentWrong={
            onToggleArchiveWrong
              ? handleToggleArchiveCurrentWrongInKaoshibao
              : undefined
          }
          onClearAllWrong={handleClearAllWrongInKaoshibao}
          onLaunchWrongTagExam={onLaunchWrongTagExam}
          onOpenAiTargetedQuiz={onOpenAiTargetedQuiz}
          onEnterWrongDrill={onEnterWrongDrill}
          onOpenLegacyWrongList={onOpenLegacyWrongList}
          showComboAnimation={showComboAnimation}
          showAffinityToast={showAffinityToast}
          stemFontSize={stemFontSize}
          optionFontSize={optionFontSize}
          kaoshibaoShowMascot={kaoshibaoShowMascot}
          soundSettings={soundSettings}
          siteOnlineCount={siteOnlineCount}
          hasStudyChatUnread={hasStudyChatUnread}
          hasUnreadAnnouncements={hasUnreadAnnouncements}
          drillWrongOnly={drillWrongOnly}
          customPracticeSession={customPracticeSession}
          isBookmarked={isBookmarked}
          submitted={submitted}
          selectedKeys={selectedKeys}
          lastResult={lastResult}
          caseNote={caseNote}
          caseAnswerRevealed={caseAnswerRevealed}
          flashcardFlipped={flashcardFlipped}
          isStateBoundToCurrent={isStateBoundToCurrent}
          canRevealCurrentAnswer={canRevealCurrentAnswer}
          showExplanation={showExplanation}
          autoNextPending={autoNextPending}
          freshAnswerNonce={freshAnswerNonce}
          transitionKey={cardTransitionKey}
          transitionClassName={cardContentFadeClass}
          transitionStyle={cardSlideStyle}
          isSwipeClickBlocked={isSwipeClickBlocked}
          onChangeStudyMode={handleChangeStudyMode}
          onSelectChapterFilter={handleSelectChapterFilter}
          onSelectTypeFilter={handleSelectTypeFilter}
          onSelectOption={handleSelectOption}
          onSubmitMultiple={handleSubmitMultiple}
          onSelectMatchingOption={handleSelectMatchingOption}
          onSubmitMatching={handleSubmitMatching}
          onChangeFillBlank={(idx, nextVal) => {
            patchBoundState({
              selectedKeys: expectedBlanks.map((_, i) =>
                i === idx ? nextVal : selectedKeys[i] ?? ''
              ),
            });
          }}
          onSubmitFillBlank={handleSubmitFillBlank}
          onChangeCaseNote={(val) => patchBoundState({ caseNote: val })}
          onRevealCaseAnswer={() => patchBoundState({ caseAnswerRevealed: true })}
          onCaseSelfAssess={handleCaseSelfAssess}
          onSetFlashcardFlipped={(flipped) =>
            patchBoundState({ flashcardFlipped: flipped })
          }
          onRedoCurrent={handleRedoCurrent}
          onGoPrev={() => goPrev(false)}
          onGoNext={() => goNext(false)}
          onJumpToIndex={jumpToQuestionIndex}
          onToggleBookmark={onToggleBookmark}
          onSlayCurrentQuestion={handleSlayCurrentQuestion}
          onOpenRepairModal={() => setRepairModalOpen(true)}
          onAskAiCurrent={onAskAiCurrent}
          onShareQuestionToChat={onShareQuestionToChat}
          onShareNoteToChat={onShareNoteToChat}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onExitWrongDrill={onExitWrongDrill}
          onExitCustomSession={onExitCustomSession}
          onChangeLayoutMode={(mode) => onChangeLayoutMode?.(mode)}
          onChangeTheme={(nextTheme) => onChangeTheme?.(nextTheme)}
          onChangeStemFontSize={(size) => onChangeStemFontSize?.(size)}
          onChangeOptionFontSize={(size) => onChangeOptionFontSize?.(size)}
          onToggleShuffle={handleToggleShuffleClick}
          onToggleAutoNext={onToggleAutoNext}
          onToggleShowComboAnimation={onToggleShowComboAnimation}
          onToggleShowAffinityToast={onToggleShowAffinityToast}
          onToggleKaoshibaoShowMascot={() => onToggleKaoshibaoShowMascot?.()}
          onResetAnswerMarks={handleConfirmResetMarks}
          onOpenBankManager={() => onOpenBankManager?.()}
          onOpenStudyChat={() => onOpenStudyChat?.()}
          onOpenAnnouncementHub={
            onOpenAnnouncementHub ? () => onOpenAnnouncementHub() : undefined
          }
          onStartExam={() => onStartExam?.()}
          onSelectTab={(tab) => onSelectTab?.(tab)}
        />

        {activeBank &&
          aiConfig &&
          onOpenAiSettings &&
          onApplySingleRepair &&
          onCloneBuiltinAndApply &&
          onOpenBankAudit && (
            <QuestionRepairModal
              open={repairModalOpen}
              question={currentQuestion ?? null}
              activeBank={activeBank}
              aiConfig={aiConfig}
              onClose={() => setRepairModalOpen(false)}
              onOpenAiSettings={onOpenAiSettings}
              onApplySingleRepair={onApplySingleRepair}
              onCloneBuiltinAndApply={onCloneBuiltinAndApply}
              onOpenBankAudit={onOpenBankAudit}
            />
          )}
      </>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6 practice-page-enter">
      {/* Workspace Filter & Study Mode Toolbar (Symmetric Two-Zone Layout) */}
      <section
        aria-label="练习筛选与模式控制"
        className="space-y-2.5 pb-3.5 sm:pb-4 border-b border-line"
      >
        {/* Row 1: Left = Scope / Filters, Right = Mode Switcher */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {customPracticeSession ? (
              <div className="flex flex-wrap items-center justify-between gap-2.5 w-full lg:w-auto px-3 py-1.5 bg-brand-soft/75 border border-brand-border rounded-lg">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-brand-text truncate">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{customPracticeSession.title}</span>
                  </div>
                  {customPracticeSession.subtitle && (
                    <p className="text-[11px] text-ink-3 truncate">
                      {customPracticeSession.subtitle}
                    </p>
                  )}
                </div>
                {onExitCustomSession && (
                  <button
                    type="button"
                    onClick={onExitCustomSession}
                    className="h-7 px-2.5 text-xs font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    返回常规题库
                  </button>
                )}
              </div>
            ) : drillWrongOnly ? (
              <div className="flex flex-wrap items-center justify-between gap-2 w-full lg:w-auto px-3 py-1.5 bg-err-bg/70 border border-err-border rounded-lg">
                <span className="text-xs sm:text-sm font-semibold text-err-text">
                  错题专项重练（答对累计达标自动移出）
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-testid="wrong-drill-reset-round-btn"
                    title="仅清空本轮重练对错勾选，错题本题目保留"
                    onClick={handleResetWrongSessionRound}
                    className="h-7 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    重置本轮错题进度
                  </button>
                  {onExitWrongDrill && (
                    <button
                      type="button"
                      onClick={onExitWrongDrill}
                      className="h-7 px-2.5 text-xs font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      退出重练
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 w-full lg:w-auto">
                  <label className="sr-only" htmlFor="practice-chapter-select">
                    按章节筛选
                  </label>
                  <select
                    id="practice-chapter-select"
                    value={chapterFilter}
                    onChange={(e) =>
                      handleSelectChapterFilter(
                        e.target.value as ChapterId | 'all'
                      )
                    }
                    className="flex-1 min-w-0 lg:flex-none lg:w-auto h-9 pl-3 pr-7 text-xs sm:text-sm font-medium text-ink bg-surface border border-line rounded-lg focus:outline-none focus:border-brand cursor-pointer"
                  >
                    <option value="all">全部章节（{allQuestions.length}题）</option>
                    {chapters.map((ch) => {
                      const count = allQuestions.filter(
                        (q) => q.chapterId === ch.id
                      ).length;
                      return (
                        <option key={ch.id} value={ch.id}>
                          {ch.title}（{count}题）
                        </option>
                      );
                    })}
                  </select>

                  {/* Mobile Collapsible Filter & Preference Button */}
                  <button
                    type="button"
                    onClick={() => setMobileToolsOpen((o) => !o)}
                    aria-expanded={mobileToolsOpen}
                    className={`lg:hidden inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      mobileToolsOpen || activeMobileFilterCount > 0
                        ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                        : 'bg-surface border-line text-ink-2 hover:text-ink'
                    }`}
                  >
                    <SlidersHorizontal
                      className="w-3.5 h-3.5"
                      aria-hidden="true"
                    />
                    <span>
                      筛选
                      {activeMobileFilterCount > 0
                        ? `(${activeMobileFilterCount})`
                        : ''}
                    </span>
                  </button>
                </div>

                {/* Desktop Inline Multi-Select Type Filter */}
                <div
                  role="group"
                  aria-label="题型多选筛选"
                  className="hidden lg:inline-flex flex-wrap items-center gap-1 p-1 min-h-9 bg-subtle rounded-lg"
                >
                  {(
                    [
                      { id: 'all', label: '全部题型' },
                      { id: 'single', label: '单选' },
                      { id: 'multiple', label: '多选' },
                      { id: 'matching', label: '配伍' },
                      { id: 'fill_blank', label: '填空' },
                      { id: 'term', label: '名词解释' },
                      { id: 'short', label: '简答题' },
                      { id: 'case', label: '综合计算' },
                    ] as const
                  )
                    .filter((t) => {
                      if (t.id === 'all' || selectedTypes.includes(t.id)) {
                        return true;
                      }
                      return allQuestions.some((q) => q.type === t.id);
                    })
                    .map((t) => {
                      const active =
                        t.id === 'all'
                          ? selectedTypes.length === 0
                          : selectedTypes.includes(t.id);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleSelectTypeFilter(t.id)}
                          className={`inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? 'bg-brand-soft text-brand-text border border-brand-border/80 shadow-xs font-semibold'
                              : 'border border-transparent text-ink-2 hover:text-ink hover:bg-surface/60'
                          }`}
                        >
                          {active && t.id !== 'all' && (
                            <Check
                              className="w-3 h-3 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span>{t.label}</span>
                        </button>
                      );
                    })}
                </div>
              </>
            )}
          </div>

          {/* Right: Mode Segmented Switch (uniform h-9) with Sliding Indicator */}
          <div className="flex items-center justify-between lg:justify-end gap-2 shrink-0">
            <div
              ref={modeIndicator.containerRef}
              role="group"
              aria-label="学习模式切换"
              className="relative grid grid-cols-3 lg:inline-flex items-center gap-1 p-1 h-9 bg-subtle rounded-lg flex-1 lg:flex-none"
            >
              {modeIndicator.indicator.visible && (
                <span
                  aria-hidden="true"
                  style={{
                    width: `${modeIndicator.indicator.width}px`,
                    transform: `translate3d(${modeIndicator.indicator.left}px, 0, 0)`,
                    transition: modeIndicator.indicator.animate
                      ? 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1), width 220ms cubic-bezier(0.16, 1, 0.3, 1)'
                      : 'none',
                  }}
                  className="pointer-events-none absolute left-0 top-1 bottom-1 rounded-md bg-surface shadow-xs z-0 will-change-transform"
                />
              )}
              <button
                ref={modeIndicator.setItemRef('quiz')}
                type="button"
                onClick={() => handleChangeStudyMode('quiz')}
                className={`relative z-10 h-7 px-2.5 sm:px-3 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  studyMode === 'quiz'
                    ? `${
                        modeIndicator.indicator.visible
                          ? 'text-brand-text font-semibold'
                          : 'bg-surface text-brand-text shadow-xs font-semibold'
                      }`
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                刷题自测
              </button>
              <button
                ref={modeIndicator.setItemRef('recite')}
                type="button"
                onClick={() => handleChangeStudyMode('recite')}
                className={`relative z-10 h-7 px-2.5 sm:px-3 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  studyMode === 'recite'
                    ? `${
                        modeIndicator.indicator.visible
                          ? 'text-brand-text font-semibold'
                          : 'bg-surface text-brand-text shadow-xs font-semibold'
                      }`
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                背题解析
              </button>
              <button
                ref={modeIndicator.setItemRef('flashcard')}
                type="button"
                onClick={() => handleChangeStudyMode('flashcard')}
                className={`relative z-10 h-7 px-2.5 sm:px-3 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  studyMode === 'flashcard'
                    ? `${
                        modeIndicator.indicator.visible
                          ? 'text-brand-text font-semibold'
                          : 'bg-surface text-brand-text shadow-xs font-semibold'
                      }`
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                闪卡模式
              </button>
            </div>

            {(drillWrongOnly || isCustomSession) && (
              <button
                type="button"
                onClick={() => setMobileToolsOpen((o) => !o)}
                aria-expanded={mobileToolsOpen}
                className="lg:hidden inline-flex items-center gap-1 h-9 px-2.5 text-xs font-medium text-ink-2 bg-surface border border-line rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                偏好
              </button>
            )}
          </div>
        </div>

        {/* Mobile Expandable Filter & Preferences Panel */}
        {mobileToolsOpen && (
          <div className="lg:hidden p-3 bg-surface border border-line rounded-xl space-y-2.5 shadow-sm practice-panel-reveal">
            {!drillWrongOnly && !isCustomSession && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-medium text-ink-3">
                    按题型筛选
                    <span className="ml-1.5 font-normal text-ink-3/80">
                      可多选
                    </span>
                  </p>
                  <span className="text-[11px] text-ink-3 tabular-nums">
                    共 {displayedQuestions.length} 题
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="移动端题型多选筛选"
                  className="flex flex-wrap gap-1.5"
                >
                  {(
                    [
                      { id: 'all', label: '全部题型' },
                      { id: 'single', label: '单选题' },
                      { id: 'multiple', label: '多选题' },
                      { id: 'matching', label: '配伍题' },
                      { id: 'fill_blank', label: '填空题' },
                      { id: 'term', label: '名词解释' },
                      { id: 'short', label: '简答题' },
                      { id: 'case', label: '综合计算' },
                    ] as const
                  )
                    .filter((t) => {
                      if (t.id === 'all' || selectedTypes.includes(t.id)) {
                        return true;
                      }
                      return allQuestions.some((q) => q.type === t.id);
                    })
                    .map((t) => {
                      const active =
                        t.id === 'all'
                          ? selectedTypes.length === 0
                          : selectedTypes.includes(t.id);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleSelectTypeFilter(t.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                              : 'bg-elevated border-line text-ink-2 hover:text-ink'
                          }`}
                        >
                          {active && t.id !== 'all' && (
                            <Check
                              className="w-3 h-3 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span>{t.label}</span>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-ink-3">刷题偏好</p>
                {shuffleMode && (
                  <button
                    type="button"
                    onClick={handleReshuffle}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-text hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>重新洗牌</span>
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleToggleShuffleClick}
                  aria-pressed={shuffleMode}
                  className={`inline-flex items-center justify-center gap-1.5 h-8 px-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    shuffleMode
                      ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                      : 'bg-elevated border-line text-ink-2'
                  }`}
                >
                  <Shuffle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {shuffleMode ? '乱序已开' : '乱序刷题'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    clearAutoNextTimer();
                    onToggleAutoNext();
                  }}
                  aria-pressed={autoNextOnCorrect}
                  className={`inline-flex items-center justify-center gap-1.5 h-8 px-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    autoNextOnCorrect
                      ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                      : 'bg-elevated border-line text-ink-2'
                  }`}
                >
                  <FastForward className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">答对自动下题</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleShowComboAnimation?.()}
                  aria-pressed={showComboAnimation}
                  className={`inline-flex items-center justify-center gap-1.5 h-8 px-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    showComboAnimation
                      ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                      : 'bg-elevated border-line text-ink-2'
                  }`}
                >
                  <Flame className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">连击 Combo 动效</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleShowAffinityToast?.()}
                  aria-pressed={showAffinityToast}
                  className={`inline-flex items-center justify-center gap-1.5 h-8 px-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    showAffinityToast
                      ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                      : 'bg-elevated border-line text-ink-2'
                  }`}
                >
                  <Heart className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">好感度小提示</span>
                </button>
              </div>

              {/* Compact single-row Web Audio SFX toggle + volume + preview (NOT counted in filter badge) */}
              <div className="flex items-center gap-2 px-2.5 h-9 rounded-lg bg-elevated border border-line">
                <button
                  type="button"
                  onClick={() => {
                    const next = updateSoundSettings({
                      enabled: !soundSettings.enabled,
                    });
                    setSoundSettings(next);
                  }}
                  aria-pressed={soundSettings.enabled}
                  className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    soundSettings.enabled ? 'text-brand-text font-semibold' : 'text-ink-3'
                  }`}
                >
                  {soundSettings.enabled ? (
                    <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>刷题音效</span>
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  disabled={!soundSettings.enabled}
                  value={Math.round(soundSettings.volume * 100)}
                  aria-label="刷题音效音量"
                  onChange={(e) => {
                    const next = updateSoundSettings({
                      volume: Number(e.target.value) / 100,
                    });
                    setSoundSettings(next);
                  }}
                  className="flex-1 min-w-[60px] accent-brand cursor-pointer disabled:opacity-40"
                />
                <button
                  type="button"
                  disabled={!soundSettings.enabled}
                  onClick={() => playCorrect(3)}
                  className="px-2 h-6 text-[11px] font-medium rounded-md border border-line bg-surface text-ink-2 hover:text-ink hover:bg-subtle disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  试听
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-line-soft flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
                {shuffleMode && (
                  <button
                    type="button"
                    onClick={handleReshuffle}
                    className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 bg-elevated border border-line rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    重新洗牌
                  </button>
                )}

                {confirmingResetMarks ? (
                  <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-err-bg border border-err-border rounded-lg w-full">
                    <span className="text-[11px] font-medium text-err-text">
                      清空全部 {overallStats.practicedCount} 题标记？
                    </span>
                    <button
                      type="button"
                      onClick={handleConfirmResetMarks}
                      className="px-2 py-0.5 text-[11px] font-medium text-white bg-err-solid rounded cursor-pointer"
                    >
                      确认重置
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingResetMarks(false)}
                      className="px-2 py-0.5 text-[11px] font-medium text-ink-2 bg-surface border border-line rounded cursor-pointer"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={overallStats.practicedCount === 0}
                    onClick={() => {
                      clearAutoNextTimer();
                      setConfirmingResetMarks(true);
                    }}
                    className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 hover:text-err-text bg-elevated border border-line rounded-lg disabled:opacity-40 whitespace-nowrap cursor-pointer"
                  >
                    <Eraser className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    重置标记
                    {overallStats.practicedCount > 0
                      ? `(${overallStats.practicedCount})`
                      : ''}
                  </button>
                )}
              </div>

              {!confirmingResetMarks && (
                <button
                  type="button"
                  onClick={() => setMobileToolsOpen(false)}
                  className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 hover:text-ink bg-elevated hover:bg-subtle border border-line rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  收起筛选
                </button>
              )}
            </div>
          </div>
        )}

        {/* Desktop Practice Preference Toggles: Symmetric Left (Flow) / Right (Utility) */}
        <div className="hidden lg:flex items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleShuffleClick}
              aria-pressed={shuffleMode}
              className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                shuffleMode
                  ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                  : 'bg-surface border-line text-ink-2 hover:text-ink hover:bg-subtle'
              }`}
            >
              <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
              乱序刷题{shuffleMode ? '：已开' : ''}
            </button>

            {shuffleMode && (
              <button
                type="button"
                onClick={handleReshuffle}
                className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                重新洗牌
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                clearAutoNextTimer();
                onToggleAutoNext();
              }}
              aria-pressed={autoNextOnCorrect}
              className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                autoNextOnCorrect
                  ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                  : 'bg-surface border-line text-ink-2 hover:text-ink hover:bg-subtle'
              }`}
            >
              <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
              答对自动下一题{autoNextOnCorrect ? '：已开' : ''}
            </button>

            {autoNextOnCorrect && onChangeAutoNextDelayMs && (
              <div
                role="group"
                aria-label="自动下一题切换速度"
                className="inline-flex items-center h-8 p-0.5 rounded-lg bg-subtle border border-line shrink-0"
              >
                {AUTO_NEXT_DELAY_PRESETS.map((preset, idx) => {
                  const active = getAutoNextPresetIndex(autoNextDelayMs) === idx;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onChangeAutoNextDelayMs(preset.ms)}
                      title={`答对后 ${preset.ms / 1000} 秒自动切至下一题`}
                      className={`h-7 px-2 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-surface text-brand-text font-semibold shadow-xs'
                          : 'text-ink-3 hover:text-ink'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => onToggleShowComboAnimation?.()}
              aria-pressed={showComboAnimation}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showComboAnimation
                  ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                  : 'bg-surface border-line text-ink-2 hover:text-ink hover:bg-subtle'
              }`}
            >
              <Flame className="w-3.5 h-3.5" aria-hidden="true" />
              Combo 动效
            </button>

            <button
              type="button"
              onClick={() => onToggleShowAffinityToast?.()}
              aria-pressed={showAffinityToast}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showAffinityToast
                  ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                  : 'bg-surface border-line text-ink-2 hover:text-ink hover:bg-subtle'
              }`}
            >
              <Heart className="w-3.5 h-3.5" aria-hidden="true" />
              好感度小提示
            </button>

            <button
              type="button"
              onClick={() => {
                const next = updateSoundSettings({
                  enabled: !soundSettings.enabled,
                });
                setSoundSettings(next);
                if (next.enabled) playCorrect(2);
              }}
              aria-pressed={soundSettings.enabled}
              title={
                soundSettings.enabled
                  ? `刷题音效已开（音量 ${Math.round(soundSettings.volume * 100)}%）`
                  : '刷题音效已静音（点击开启）'
              }
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                soundSettings.enabled
                  ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                  : 'bg-surface border-line text-ink-2 hover:text-ink hover:bg-subtle'
              }`}
            >
              {soundSettings.enabled ? (
                <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>音效</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onToggleFocusMode && (
              <button
                type="button"
                onClick={onToggleFocusMode}
                aria-pressed={focusMode}
                title={
                  focusMode
                    ? '当前已开启专注模式（点击退出）'
                    : '开启专注模式：极简顶栏 + 底部沉浸式番茄钟'
                }
                className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  focusMode
                    ? 'bg-brand text-white border-brand shadow-xs font-semibold'
                    : 'bg-surface border-line text-ink-2 hover:text-ink hover:bg-subtle'
                }`}
              >
                <Focus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{focusMode ? '专注中' : '专注模式'}</span>
              </button>
            )}

            {!isAiTempSession &&
              (confirmingResetMarks ? (
                <div className="flex items-center gap-2 h-8 px-2.5 bg-err-bg border border-err-border rounded-lg">
                  <span className="text-xs font-medium text-err-text whitespace-nowrap">
                    仅重置本轮答题标记，错题本与收藏不受影响
                  </span>
                  <button
                    type="button"
                    onClick={handleConfirmResetMarks}
                    className="h-6 px-2 text-xs font-medium text-white bg-err-solid hover:opacity-90 rounded-md transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    确认
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingResetMarks(false)}
                    className="h-6 px-2 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={overallStats.practicedCount === 0}
                  onClick={() => {
                    clearAutoNextTimer();
                    setConfirmingResetMarks(true);
                  }}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-ink-2 hover:text-err-text bg-surface border border-line hover:border-err-border hover:bg-err-bg disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-surface disabled:hover:border-line disabled:hover:text-ink-2 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
                  重置答题标记
                  {overallStats.practicedCount > 0
                    ? `（${overallStats.practicedCount}）`
                    : ''}
                </button>
              ))}
          </div>
        </div>
      </section>

      {/* Prominent Companion Intimacy Capsule & Equipped Honor Title Strip */}
      {!focusMode && (
      <section
        aria-label="伴学羁绊与荣誉称号"
        className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 bg-surface border border-line rounded-xl"
      >
        <button
          type="button"
          onClick={onOpenMemoir}
          title="查看羁绊回忆录与 5 阶特权"
          className="inline-flex items-center gap-2.5 min-w-0 group cursor-pointer text-left"
        >
          <span
            className={`w-7 h-7 rounded-full overflow-hidden border border-brand-border bg-brand-soft shrink-0 flex items-center justify-center ${
              intimacyLevelInfo.nicknameUnlocked ? 'lv3-avatar-halo' : ''
            }`}
          >
            {activeCharacter.avatarUrl ? (
              <img
                src={activeCharacter.avatarUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-top"
              />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-brand-text" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <span className="font-semibold text-ink group-hover:text-brand-text transition-colors truncate">
                {activeCharacter.name}
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-brand-text tabular-nums">
                <Heart className="w-3 h-3 fill-current" aria-hidden="true" />
                Lv.{intimacyLevelInfo.level} {intimacyLevelInfo.title}
              </span>
              {isFever && (
                <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-brand-text bg-brand-soft border border-brand-border px-1.5 py-0.5 rounded-md tabular-nums">
                  <Flame className="w-3 h-3" aria-hidden="true" />
                  Fever ×1.5
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-1">
              <div className="w-24 sm:w-32 h-1.5 bg-subtle rounded-full overflow-hidden">
                <div
                  className="h-full bg-brand rounded-full transition-all duration-300"
                  style={{ width: `${intimacyLevelInfo.progressPct}%` }}
                />
              </div>
              <span className="text-[10.5px] text-ink-3 font-mono tabular-nums">
                {intimacyLevelInfo.isMax
                  ? `${activeBond.exp} EXP (MAX)`
                  : `${activeBond.exp}/${intimacyLevelInfo.nextExp}`}
              </span>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenAchievements}
          title="查看荣誉成就并切换佩戴称号"
          className="inline-flex items-center shrink-0 cursor-pointer"
        >
          {equippedTitle ? (
            isGoldTitle ? (
              <span className="gold-title-frame">
                <span className="gold-title-inner">
                  <Trophy className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{equippedTitle}</span>
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-star-text bg-star-bg border border-line rounded-full hover:border-brand-border transition-colors">
                <Award className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{equippedTitle}</span>
              </span>
            )
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-ink-3 hover:text-brand-text bg-elevated border border-line hover:border-brand-border rounded-full transition-colors">
              <Trophy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>荣誉称号 · 去佩戴</span>
            </span>
          )}
        </button>
      </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-8 items-start">
        {/* Left Main Stage (8 cols) — Supports Mobile Touch Swipe & Crisp <=120ms Card Fade-In */}
        <div
          className="lg:col-span-8 min-w-0 touch-pan-y"
          onTouchStart={currentQuestion ? handleTouchStart : undefined}
          onTouchMove={currentQuestion ? handleTouchMove : undefined}
          onTouchEnd={currentQuestion ? handleTouchEnd : undefined}
          onTouchCancel={currentQuestion ? handleTouchCancel : undefined}
          onClickCapture={handleStageClickCapture}
          style={
            swipeOffset !== 0
              ? {
                  transform: `translate3d(${swipeOffset}px, 0, 0)`,
                  transition: 'transform 100ms ease-out',
                }
              : undefined
          }
        >
          {!currentQuestion ? (
            <div
              key={`${bankId ?? activeBank?.id ?? 'bank'}_${cardTransitionKey}`}
              style={cardSlideStyle}
              data-transition-kind={transitionKind}
              className={`bg-surface border border-line rounded-xl p-10 sm:p-12 text-center space-y-4 ${cardContentFadeClass}`}
            >
              <p className="text-base font-medium text-ink">
                当前筛选条件下暂无题目
              </p>
              <p className="text-sm text-ink-3">
                {drillWrongOnly
                  ? '错题本目前为空，恭喜你暂未积累未攻克错题。'
                  : '请切换其他章节或题型继续练习。'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setTransitionKind('chapter');
                  if (drillWrongOnly && onExitWrongDrill) {
                    onExitWrongDrill();
                  } else {
                    setChapterFilter('all');
                    setSelectedTypes([]);
                  }
                }}
                className="px-4 py-2 text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
              >
                查看全部题目
              </button>
            </div>
          ) : (
            <article
              ref={questionCardRef}
              aria-label="当前题目"
              data-transition-kind={transitionKind}
              className="scroll-mt-3 bg-surface border border-line rounded-xl p-4 sm:p-7"
            >
              <div
                key={`${bankId ?? activeBank?.id ?? 'bank'}_${cardTransitionKey}`}
                className={`space-y-5 sm:space-y-6 ${cardContentFadeClass}`}
              >
            {/* Unboxed Metadata Row + Utility Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3.5 sm:pb-4 border-b border-line-soft">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3 tabular-nums">
                <span className="font-semibold text-brand-text">
                  {currentQuestion.chapterLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span>{getQuestionTypeLabel(currentQuestion.type)}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {currentIndex + 1}/{displayedQuestions.length}
                </span>
                {currentQuestion.sourceSlide && (
                  <>
                    <span className="hidden sm:inline" aria-hidden="true">
                      ·
                    </span>
                    <span className="hidden sm:inline">
                      {currentQuestion.sourceSlide}
                    </span>
                  </>
                )}
                {shuffleMode && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-brand-text font-medium">乱序</span>
                  </>
                )}
                {currentProgress && currentProgress.attempts > 0 && !submitted && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        currentProgress.inWrongBook
                          ? 'text-err-text font-medium'
                          : 'text-ok-text font-medium'
                      }
                    >
                      {currentProgress.inWrongBook
                        ? `错${currentProgress.wrongCount}次`
                        : '已答对'}
                    </span>
                  </>
                )}
              </div>

              <div
                data-testid="practice-card-actions"
                className="flex flex-nowrap sm:flex-wrap items-center gap-1.5 sm:gap-2"
              >
                {!focusMode && onAskAiCurrent && (
                  <button
                    type="button"
                    onClick={onAskAiCurrent}
                    className="inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 text-xs font-medium text-brand-text bg-brand-soft hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    问AI
                  </button>
                )}
                {!focusMode && onShareQuestionToChat && (
                  <button
                    type="button"
                    onClick={() => onShareQuestionToChat(currentQuestion)}
                    data-testid="practice-share-chat-btn"
                    title="把这道题作为讨论卡或同桌抢答卡分享到自习室"
                    aria-label="分享到自习室"
                    className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 text-xs font-medium text-ink-2 hover:text-brand-text hover:bg-brand-soft/60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="sm:hidden">分享</span>
                    <span className="hidden sm:inline">分享到自习室</span>
                  </button>
                )}
                {activeBank && aiConfig && !isAiTempSession && (
                  <button
                    type="button"
                    onClick={() => setRepairModalOpen(true)}
                    title="手动微调或 AI 闪电修题"
                    className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 sm:py-1.5 text-xs font-medium text-ink-2 hover:text-ink hover:bg-subtle rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Wrench className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    修题
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onToggleBookmark(currentQuestion.id)}
                  aria-pressed={isBookmarked}
                  aria-label={isBookmarked ? '取消收藏本题' : '收藏本题'}
                  className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 sm:py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isBookmarked
                      ? 'text-star-text bg-star-bg'
                      : 'text-ink-2 hover:text-ink hover:bg-subtle'
                  }`}
                >
                  <Bookmark
                    className={`w-3.5 h-3.5 shrink-0 ${isBookmarked ? 'fill-current' : ''}`}
                    aria-hidden="true"
                  />
                  {isBookmarked ? '已藏' : '收藏'}
                </button>
              </div>
            </div>

            {/* Question Stem */}
            <div className="space-y-2">
              <h1
                data-testid="practice-stem-text"
                style={{
                  fontSize: 'var(--quiz-stem-size, 17px)',
                  lineHeight: 1.6,
                }}
                className="font-semibold text-ink whitespace-pre-line break-words [text-wrap:normal]"
              >
                {currentQuestion.order}. {formatStemForDisplay(currentQuestion.stem, currentQuestion.type)}
              </h1>
              {currentQuestion.type === 'multiple' &&
                studyMode === 'quiz' &&
                !submitted && (
                  <p className="text-xs text-ink-3">
                    本题为多项选择题，请选择所有正确选项后点击“提交答案”。
                  </p>
                )}
            </div>

            {/* Flashcard Mode Workspace (Front: Recall Prompt | Back: Answer + Explanation + Highlighted Pitfall Note) */}
            {studyMode === 'flashcard' ? (
              <div
                key={`${bankId ?? activeBank?.id ?? 'bank'}_${currentQuestion.id}_flashcard`}
                className="space-y-4"
                style={{ transform: 'rotateY(0deg)' }}
              >
                {!(isStateBoundToCurrent && flashcardFlipped) ? (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (isSwipeClickBlocked()) return;
                      playCardFlip();
                      patchBoundState({ flashcardFlipped: true });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        playCardFlip();
                        patchBoundState({ flashcardFlipped: true });
                      }
                    }}
                    className="rounded-2xl border border-brand-border/75 bg-elevated hover:border-brand p-4 sm:p-6 space-y-4 transition-colors cursor-pointer text-left"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-brand-text font-semibold">
                      <span>闪卡正面 · 主动回忆</span>
                      <span className="text-[11px] font-normal text-ink-3">
                        点击卡片或按空格翻转查看解析
                      </span>
                    </div>

                    {currentQuestion.options && (
                      <div className="space-y-2">
                        {isCurrentMatching && (
                          <p className="text-[11px] font-semibold text-brand-text">
                            共用备选答案（每个选项可重复选用或不被选用）
                          </p>
                        )}
                        <ul className="space-y-2 text-sm text-ink-2">
                          {currentQuestion.options.map((opt) => (
                            <li
                              key={`${currentQuestion.id}_fc_${opt.key}`}
                              className="flex items-start gap-2.5 px-3 py-2 rounded-lg bg-surface border border-line-soft"
                            >
                              <span className="font-mono font-semibold text-ink-3 shrink-0">
                                {opt.key}.
                              </span>
                              <span
                                style={{
                                  fontSize: 'var(--quiz-option-size, 15px)',
                                  lineHeight: 1.55,
                                }}
                                className="break-words"
                              >
                                {opt.text}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {isCurrentMatching && matchingSubs.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <p className="text-[11px] font-semibold text-ink-3">
                          配伍小题（共 {matchingSubs.length} 题，请先思考每题对应的共用选项）
                        </p>
                        <ol className="space-y-1.5 text-ink">
                          {matchingSubs.map((sq, idx) => (
                            <li
                              key={sq.id}
                              style={{
                                fontSize: 'var(--quiz-stem-size, 17px)',
                                lineHeight: 1.6,
                              }}
                              className="px-3 py-2 rounded-lg bg-surface border border-line-soft break-words"
                            >
                              <span className="font-mono font-semibold text-brand-text mr-1.5">
                                ({idx + 1})
                              </span>
                              {sq.stem}
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}

                    {isCurrentFillBlank && expectedBlanks.length > 0 && (
                      <p className="text-xs text-ink-3">
                        本题共 {expectedBlanks.length} 空，请先在心中默念各空答案，再翻转卡片核对。
                      </p>
                    )}

                    {isCurrentSubjective && (
                      <p className="text-xs text-ink-3">
                        请先在脑海中组织本题的定义、要点或推导过程，再翻转卡片核对采分点。
                      </p>
                    )}

                    <div className="pt-2 flex justify-center">
                      <span className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors">
                        <Eye className="w-4 h-4" aria-hidden="true" />
                        翻转闪卡查看答案与解析
                      </span>
                    </div>
                  </div>
                ) : (
                  <div
                    key={`${currentQuestion.id}_fc_back`}
                    className="rounded-2xl border border-brand-border bg-elevated p-4 sm:p-6 space-y-4 practice-explanation-enter"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-line">
                      <span className="text-xs font-semibold text-brand-text">
                        闪卡背面 · 答案与核心解析
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (isSwipeClickBlocked()) return;
                          playCardFlip();
                          patchBoundState({ flashcardFlipped: false });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        翻回正面
                      </button>
                    </div>

                    <div>
                      <span className="text-sm font-semibold text-ink">参考答案：</span>
                      <span className="text-sm font-semibold text-brand-text">
                        {currentQuestion.answerSummary}
                      </span>
                    </div>

                    {isCurrentMatching && matchingSubs.length > 0 && (
                      <div className="space-y-1.5">
                        {matchingSubs.map((sq, idx) => (
                          <div
                            key={sq.id}
                            className="p-2.5 rounded-lg bg-surface border border-line-soft text-xs space-y-1"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="text-ink">
                                <span className="font-mono font-semibold text-brand-text mr-1">
                                  ({idx + 1})
                                </span>
                                {sq.stem}
                              </span>
                              <span className="font-mono font-bold text-ok-text shrink-0">
                                答案：{sq.answer}
                              </span>
                            </div>
                            {sq.explanation && (
                              <p className="text-ink-3">{sq.explanation}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {isCurrentFillBlank && expectedBlanks.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {expectedBlanks.map((accepted, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs bg-surface border border-ok-border rounded-lg text-ink"
                          >
                            <span className="font-mono text-ok-text font-semibold">
                              空{idx + 1}:
                            </span>
                            <span className="font-medium">
                              {accepted.join(' / ')}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="text-sm leading-relaxed">
                      <p className="font-semibold text-ink mb-1">详细解析：</p>
                      <p className="text-ink-2 whitespace-pre-line leading-7">
                        {currentQuestion.explanation}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-line grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="font-semibold text-ink">核心考点：</span>
                        <span className="text-ink-2">{currentQuestion.keyPoint}</span>
                      </div>
                      {currentQuestion.pitfall && (
                        <div>
                          <span className="font-semibold text-star-text">
                            易错提示：
                          </span>
                          <span className="text-ink-2">{currentQuestion.pitfall}</span>
                        </div>
                      )}
                    </div>

                    {/* Highlighted Personal Pitfall Note on Flashcard Back */}
                    {(bankId ?? activeBank?.id) && (
                      <QuestionNoteCard
                        bankId={bankId ?? activeBank?.id ?? ''}
                        questionId={currentQuestion.id}
                        variant="flashcardBack"
                        onShareNoteToChat={
                          onShareNoteToChat
                            ? (content) => onShareNoteToChat(currentQuestion, content)
                            : undefined
                        }
                      />
                    )}
                  </div>
                )}
              </div>
            ) : (
              <>
            {/* Interactive Options (Single / Multiple Choice) */}
            {!isCurrentMatching && currentQuestion.options && (
              <div
                key={`${bankId ?? activeBank?.id ?? 'bank'}_${currentQuestion.id}_options`}
                className="space-y-3"
                role="group"
                aria-label="选项列表"
              >
                {currentQuestion.options.map((opt) => {
                  const isCorrectOption = currentQuestion.correctAnswers.includes(
                    opt.key
                  );
                  const isSelected = selectedKeys.includes(opt.key);
                  const revealState = canRevealCurrentAnswer;

                  let containerClasses =
                    'border-line bg-surface hover:border-brand-border hover:bg-elevated text-ink';
                  let keyBadgeClasses = 'border-line text-ink-2 bg-elevated';
                  let stateLabel: string | null = null;

                  if (revealState) {
                    if (isCorrectOption) {
                      containerClasses =
                        'border-ok-border bg-ok-bg text-ink';
                      keyBadgeClasses =
                        'border-ok-solid bg-ok-solid text-white';
                      stateLabel = isSelected ? '你选对了' : '正确答案';
                    } else if (isSelected && !isCorrectOption) {
                      containerClasses =
                        'border-err-border bg-err-bg text-ink';
                      keyBadgeClasses =
                        'border-err-solid bg-err-solid text-white';
                      stateLabel = '你的选择（错误）';
                    } else {
                      containerClasses =
                        'border-line bg-surface text-ink-2 opacity-85';
                    }
                  } else if (isSelected) {
                    containerClasses =
                      'border-brand-border bg-brand-soft text-ink';
                    keyBadgeClasses = 'border-brand bg-brand text-white';
                  }

                  const animClass =
                    freshAnswerNonce > 0 && isCurrentQuestionAnswered
                      ? isCorrectOption && (lastResult === true || isSelected)
                        ? 'option-correct-sweep'
                        : isSelected && !isCorrectOption
                        ? 'option-wrong-shake'
                        : ''
                      : '';

                  return (
                    <button
                      key={`${bankId ?? activeBank?.id ?? 'bank'}_${currentQuestion.id}_${opt.key}_${freshAnswerNonce}`}
                      type="button"
                      data-practice-option="true"
                      data-option-key={opt.key}
                      disabled={revealState}
                      onClick={() => handleSelectOption(opt.key, 'click')}
                      aria-pressed={isSelected}
                      className={`w-full min-h-[52px] px-4 py-3.5 text-left border rounded-xl transition-colors flex items-start justify-between gap-3 touch-pan-y select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                        revealState
                          ? 'cursor-default'
                          : 'cursor-pointer active:bg-brand-soft/60 active:border-brand'
                      } ${containerClasses} ${animClass}`}
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-lg border text-xs font-mono font-semibold flex items-center justify-center shrink-0 mt-0.5 ${keyBadgeClasses}`}
                        >
                          {opt.key}
                        </span>
                        <span
                          data-testid="practice-option-text"
                          style={{
                            fontSize: 'var(--quiz-option-size, 15px)',
                            lineHeight: 1.55,
                          }}
                          className="pt-0.5 break-words"
                        >
                          {opt.text}
                        </span>
                      </div>

                      {stateLabel && (
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap shrink-0 mt-1 ${
                            isCorrectOption ? 'text-ok-text' : 'text-err-text'
                          }`}
                        >
                          {isCorrectOption ? (
                            <Check className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <X className="w-4 h-4" aria-hidden="true" />
                          )}
                          {stateLabel}
                        </span>
                      )}
                    </button>
                  );
                })}

                {currentQuestion.type === 'multiple' &&
                  studyMode === 'quiz' &&
                  !submitted && (
                    <div className="pt-2">
                      <button
                        type="button"
                        disabled={selectedKeys.length === 0}
                        onClick={handleSubmitMultiple}
                        className="px-5 py-2.5 text-sm font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
                      >
                        提交多选答案（已选 {selectedKeys.length} 项）
                      </button>
                    </div>
                  )}
              </div>
            )}

            {/* B1 Matching (配伍题) Interactive Workspace */}
            {isCurrentMatching &&
              currentQuestion.options &&
              matchingSubs.length > 0 && (
                <div
                  key={`${bankId ?? activeBank?.id ?? 'bank'}_${currentQuestion.id}_matching`}
                  className="space-y-4"
                  data-testid="practice-matching-workspace"
                >
                  {/* Shared Options Panel */}
                  <div className="rounded-xl border border-brand-border/60 bg-elevated p-3.5 sm:p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-brand-text">
                        共用备选答案（B1 配伍题）
                      </span>
                      <span className="text-[11px] text-ink-3">
                        每个选项可被选用一次、多次或不被选用
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {currentQuestion.options.map((opt) => (
                        <div
                          key={opt.key}
                          className="flex items-start gap-2.5 px-3 py-2 rounded-lg bg-surface border border-line-soft text-sm text-ink"
                        >
                          <span className="w-6 h-6 rounded-md bg-brand-soft border border-brand-border text-brand-text font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                            {opt.key}
                          </span>
                          <span
                            style={{
                              fontSize: 'var(--quiz-option-size, 15px)',
                              lineHeight: 1.55,
                            }}
                            className="pt-0.5 break-words"
                          >
                            {opt.text}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Sub-Questions Matching Rows */}
                  <div className="space-y-3" role="group" aria-label="配伍小题列表">
                    {matchingSubs.map((sq, subIdx) => {
                      const picked = (selectedKeys[subIdx] ?? '').trim().toUpperCase();
                      const expectedKey = sq.answer.trim().toUpperCase();
                      const reveal = canRevealCurrentAnswer;
                      const isSubCorrect =
                        matchingGrade?.perSub[subIdx] ??
                        (Boolean(expectedKey) && picked === expectedKey);

                      const rowClass = reveal
                        ? studyMode === 'recite'
                          ? 'border-ok-border/70 bg-ok-bg/35'
                          : isSubCorrect
                          ? 'border-ok-border bg-ok-bg/50'
                          : 'border-err-border bg-err-bg/50'
                        : picked
                        ? 'border-brand-border bg-surface'
                        : 'border-line bg-surface';

                      return (
                        <div
                          key={sq.id}
                          data-testid={`matching-sub-${subIdx}`}
                          className={`rounded-xl border p-3.5 sm:p-4 space-y-2.5 transition-colors ${rowClass}`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p
                              style={{
                                fontSize: 'var(--quiz-stem-size, 17px)',
                                lineHeight: 1.6,
                              }}
                              className="font-medium text-ink flex-1 min-w-0 break-words"
                            >
                              <span className="font-mono font-bold text-brand-text mr-1.5">
                                ({subIdx + 1})
                              </span>
                              {sq.stem}
                            </p>
                            {reveal && (
                              <span
                                className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0 ${
                                  studyMode === 'recite' || isSubCorrect
                                    ? 'text-ok-text'
                                    : 'text-err-text'
                                }`}
                              >
                                {studyMode === 'recite' ? (
                                  <>正确答案：{expectedKey}</>
                                ) : isSubCorrect ? (
                                  <>
                                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                    正确（{expectedKey}）
                                  </>
                                ) : (
                                  <>
                                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                                    错选 {picked || '未选'} · 正解 {expectedKey}
                                  </>
                                )}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {currentQuestion.options!.map((opt) => {
                              const isOptSelected = picked === opt.key;
                              const isOptAnswer = expectedKey === opt.key;
                              let btnClass =
                                'border-line bg-elevated text-ink-2 hover:border-brand hover:text-ink';
                              if (reveal) {
                                if (isOptAnswer) {
                                  btnClass =
                                    'border-ok-solid bg-ok-solid text-white font-bold';
                                } else if (isOptSelected && !isOptAnswer) {
                                  btnClass =
                                    'border-err-solid bg-err-solid text-white font-bold';
                                } else {
                                  btnClass =
                                    'border-line bg-surface text-ink-3 opacity-60';
                                }
                              } else if (isOptSelected) {
                                btnClass =
                                  'border-brand bg-brand text-white font-bold shadow-xs';
                              }

                              return (
                                <button
                                  key={opt.key}
                                  type="button"
                                  disabled={reveal}
                                  aria-pressed={isOptSelected}
                                  data-testid={`matching-sub-${subIdx}-opt-${opt.key}`}
                                  onClick={() =>
                                    handleSelectMatchingOption(subIdx, opt.key)
                                  }
                                  className={`min-w-[42px] h-9 px-3 rounded-lg border font-mono text-xs sm:text-sm transition-colors ${
                                    reveal ? 'cursor-default' : 'cursor-pointer'
                                  } ${btnClass}`}
                                >
                                  {opt.key}
                                </button>
                              );
                            })}
                          </div>

                          {reveal && sq.explanation && (
                            <p className="text-xs text-ink-2 pt-1 border-t border-line-soft leading-relaxed">
                              <span className="font-semibold text-ink">
                                小题解析：
                              </span>
                              {sq.explanation}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {studyMode === 'quiz' && !submitted && (() => {
                    const answeredSubCount = matchingSubs.filter((_, idx) =>
                      Boolean((selectedKeys[idx] ?? '').trim())
                    ).length;
                    const allPicked = answeredSubCount === matchingSubs.length;
                    return (
                      <div className="pt-1 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          disabled={!allPicked}
                          data-testid="matching-submit-btn"
                          onClick={handleSubmitMatching}
                          className="px-5 py-2.5 text-sm font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
                        >
                          提交配伍题答案（已选 {answeredSubCount}/{matchingSubs.length} 小题）
                        </button>
                        {!allPicked && (
                          <span className="text-xs text-ink-3">
                            请为每道小题选择对应的共用备选答案
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}

            {/* Fill-in-the-Blank Interactive Workspace */}
            {isCurrentFillBlank && expectedBlanks.length > 0 && (
              <div className="space-y-3.5" role="group" aria-label="填空作答区">
                {studyMode === 'quiz' && !submitted && (
                  <p className="text-xs text-ink-3">
                    本题共 {expectedBlanks.length} 空，请依次填写答案后点击“提交填空答案”（支持忽略大小写与全半角符号容错）。
                  </p>
                )}

                <div className="space-y-2.5">
                  {expectedBlanks.map((accepted, idx) => {
                    const value = selectedKeys[idx] ?? '';
                    const isBlankCorrect = fillGrade?.perBlank[idx];

                    if (studyMode === 'recite') {
                      return (
                        <div
                          key={idx}
                          className="flex flex-col sm:flex-row sm:items-center gap-2 p-3 rounded-xl border border-ok-border bg-ok-bg"
                        >
                          <span className="text-xs font-mono font-semibold text-ok-text shrink-0 sm:w-16">
                            第 {idx + 1} 空
                          </span>
                          <span className="text-sm font-semibold text-ink">
                            {accepted.join(' / ')}
                          </span>
                        </div>
                      );
                    }

                    let inputClasses =
                      'border-line bg-elevated focus:bg-surface focus:border-brand text-ink';
                    if (submitted && fillGrade) {
                      inputClasses = isBlankCorrect
                        ? 'border-ok-border bg-ok-bg text-ink'
                        : 'border-err-border bg-err-bg text-ink';
                    }

                    return (
                      <div
                        key={`${currentQuestion.id}_blank_${idx}`}
                        className="space-y-1"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <label
                            htmlFor={`fill-blank-input-${idx}`}
                            className="text-xs font-mono font-semibold text-ink-2 shrink-0 sm:w-16"
                          >
                            第 {idx + 1} 空
                          </label>
                          <div className="relative flex-1">
                            <input
                              id={`fill-blank-input-${idx}`}
                              type="text"
                              value={value}
                              disabled={submitted}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                patchBoundState({
                                  selectedKeys: expectedBlanks.map((_, i) =>
                                    i === idx ? nextVal : selectedKeys[i] ?? ''
                                  ),
                                });
                              }}
                              onKeyDown={(e) => {
                                if (
                                  e.key === 'Enter' &&
                                  !submitted &&
                                  idx === expectedBlanks.length - 1
                                ) {
                                  e.preventDefault();
                                  handleSubmitFillBlank();
                                }
                              }}
                              placeholder={`请输入第 ${idx + 1} 空答案`}
                              className={`w-full h-11 px-3.5 pr-20 text-sm border rounded-xl focus:outline-none transition-colors disabled:cursor-default ${inputClasses}`}
                            />
                            {submitted && fillGrade && (
                              <span
                                className={`absolute right-3 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 text-xs font-semibold ${
                                  isBlankCorrect
                                    ? 'text-ok-text'
                                    : 'text-err-text'
                                }`}
                              >
                                {isBlankCorrect ? (
                                  <>
                                    <Check
                                      className="w-3.5 h-3.5"
                                      aria-hidden="true"
                                    />
                                    正确
                                  </>
                                ) : (
                                  <>
                                    <X
                                      className="w-3.5 h-3.5"
                                      aria-hidden="true"
                                    />
                                    错误
                                  </>
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                        {submitted && fillGrade && !isBlankCorrect && (
                          <p className="text-xs text-ok-text sm:pl-18">
                            参考答案：{accepted.join(' / ')}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                {studyMode === 'quiz' && !submitted && (
                  <div className="pt-1">
                    <button
                      type="button"
                      disabled={expectedBlanks.every(
                        (_, idx) => !(selectedKeys[idx] ?? '').trim()
                      )}
                      onClick={handleSubmitFillBlank}
                      className="px-5 py-2.5 text-sm font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
                    >
                      提交填空答案
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Subjective (Term / Short Answer / Case Calculation) Workspace */}
            {isCurrentSubjective && (
              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="case-scratchpad"
                    className="block text-xs font-medium text-ink-2 mb-1.5"
                  >
                    {currentQuestion.type === 'term'
                      ? '默写定义与关键词（选填，将随答题记录自动保存）'
                      : currentQuestion.type === 'short'
                      ? '列出答题要点（选填，将随答题记录自动保存）'
                      : '解题草稿与计算步骤（选填，将随答题记录自动保存）'}
                  </label>
                  <textarea
                    key={`${currentQuestion.id}_scratchpad`}
                    id="case-scratchpad"
                    rows={4}
                    value={caseNote}
                    onChange={(e) => patchBoundState({ caseNote: e.target.value })}
                    placeholder={
                      currentQuestion.type === 'term'
                        ? '先试着用自己的话默写该医学概念的定义、核心机制及关键词，再核对标准答案与采分点...'
                        : currentQuestion.type === 'short'
                        ? '先分条列出核心要点与适用范围，再核对标准答案与完整解析...'
                        : '先写下核心机制、诊断依据或分步求解过程，再核对标准答案与分步解析...'
                    }
                    className="w-full px-4 py-3 text-sm text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-xl focus:bg-surface focus:outline-none focus:border-brand resize-y"
                  />
                </div>

                {studyMode === 'quiz' && !caseAnswerRevealed && (
                  <button
                    type="button"
                    onClick={() => patchBoundState({ caseAnswerRevealed: true })}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
                  >
                    <Eye className="w-4 h-4" aria-hidden="true" />
                    查看标准答案与解析
                  </button>
                )}

                {studyMode === 'quiz' && caseAnswerRevealed && !submitted && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-xs font-medium text-ink-2">
                        核对完成后请标记掌握情况：
                      </span>
                      <button
                        type="button"
                        disabled={caseNote.trim().length < 4}
                        onClick={() => handleCaseSelfAssess(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-ok-solid hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-opacity cursor-pointer"
                      >
                        <Check className="w-4 h-4" aria-hidden="true" />
                        已掌握（记为正确）
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCaseSelfAssess(false)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-err-text bg-err-bg border border-err-border hover:opacity-90 rounded-lg transition-opacity cursor-pointer"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                        未掌握（加入错题本）
                      </button>
                    </div>
                    {caseNote.trim().length < 4 && (
                      <p className="text-[11px] text-ink-3">
                        默写至少 4 字要点后可标记已掌握
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
              </>
            )}

            {/* Answer & Detailed Explanation Area */}
            {showExplanation && (
              <section
                key={`${bankId ?? activeBank?.id ?? 'bank'}_${currentQuestion.id}_exp`}
                aria-label="答案与解析"
                className="pt-6 border-t border-line space-y-4 practice-explanation-enter"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {submitted && lastResult === true && (
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ok-text">
                        <Check className="w-4 h-4" aria-hidden="true" />
                        回答正确
                      </span>
                    )}
                    {autoNextPending && (
                      <span className="text-xs text-ink-3">
                        即将自动跳转下一题…
                      </span>
                    )}
                    {submitted && lastResult === false && (
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-err-text">
                        <X className="w-4 h-4" aria-hidden="true" />
                        回答错误 · 已记入错题本
                      </span>
                    )}
                    {!submitted && (
                      <span className="text-sm font-semibold text-brand-text">
                        标准答案与解析
                      </span>
                    )}
                  </div>

                  {currentProgress?.inWrongBook &&
                    lastResult === true &&
                    !drillWrongOnly && (
                      <button
                        type="button"
                        onClick={() => onRemoveWrong(currentQuestion.id)}
                        className="text-xs font-medium text-brand-text hover:underline underline-offset-4 cursor-pointer"
                      >
                        已掌握，移出错题本
                      </button>
                    )}
                </div>

                <div className="p-4 sm:p-5 bg-elevated border border-line rounded-xl space-y-3.5 text-sm leading-relaxed">
                  <div>
                    <span className="font-semibold text-ink">参考答案：</span>
                    <span className="font-semibold text-brand-text">
                      {currentQuestion.answerSummary}
                    </span>
                  </div>

                  <div>
                    <p className="font-semibold text-ink mb-1">详细解析：</p>
                    <p className="text-ink-2 whitespace-pre-line leading-7">
                      {currentQuestion.explanation}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-line grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="font-semibold text-ink">核心考点：</span>
                      <span className="text-ink-2">
                        {currentQuestion.keyPoint}
                      </span>
                    </div>
                    {currentQuestion.pitfall && (
                      <div>
                        <span className="font-semibold text-star-text">
                          易错提示：
                        </span>
                        <span className="text-ink-2">
                          {currentQuestion.pitfall}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Personal Pitfall Note Card right below explanation */}
                {(bankId ?? activeBank?.id) && (
                  <QuestionNoteCard
                    bankId={bankId ?? activeBank?.id ?? ''}
                    questionId={currentQuestion.id}
                    variant="practice"
                    onShareNoteToChat={
                      onShareNoteToChat
                        ? (content) => onShareNoteToChat(currentQuestion, content)
                        : undefined
                    }
                  />
                )}
              </section>
            )}

              </div>

            {/* Question Navigation Footer — outside keyed wrapper so buttons never remount or shift */}
            <div className="mt-5 sm:mt-6 pt-4 border-t border-line-soft flex items-center justify-between gap-2 sm:gap-3">
              <button
                type="button"
                data-practice-nav="true"
                onClick={() => goPrev(false)}
                disabled={currentIndex === 0}
                className="inline-flex items-center justify-center gap-1 h-11 px-3.5 sm:px-4 text-xs sm:text-sm font-medium text-ink-2 bg-surface border border-line hover:bg-subtle disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                上一题
              </button>

              <div className="flex items-center justify-center gap-2 min-w-0">
                {submitted && (
                  <button
                    type="button"
                    data-practice-nav="true"
                    onClick={handleRedoCurrent}
                    className="inline-flex items-center gap-1 h-9 px-2.5 sm:px-3 text-xs font-medium text-ink-2 hover:text-ink bg-elevated hover:bg-subtle border border-line rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    重做
                  </button>
                )}
                <span className="hidden sm:inline text-xs text-ink-3 truncate">
                  快捷键：A–E 选答 · ←/→ 切题
                </span>
              </div>

              <button
                type="button"
                data-practice-nav="true"
                onClick={() => goNext(false)}
                disabled={currentIndex >= displayedQuestions.length - 1}
                className="inline-flex items-center justify-center gap-1 h-11 px-3.5 sm:px-4 text-xs sm:text-sm font-medium text-white bg-brand hover:bg-brand-hover disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                下一题
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            </article>
          )}
        </div>

        {/* Right Rail: Active Study Companion + Live Stats + Question Navigator (4 cols) */}
        <aside className="lg:col-span-4 space-y-5">
            {!focusMode && (
              <StudyCompanionCard
                character={activeCharacter}
                levelInfo={intimacyLevelInfo}
                bond={activeBond}
                streak={currentStreak}
                isFever={isFever}
                isLateNightCare={isLateNightCare}
                tripleWrongQuestion={
                  (currentProgress?.wrongCount ?? 0) >= 3 ? currentQuestion : null
                }
                tripleWrongCount={currentProgress?.wrongCount ?? 0}
                dailyFortune={dailyFortune}
                lastResult={lastResult}
                accuracy={overallStats.accuracy}
                practicedCount={overallStats.practicedCount}
                drillWrongOnly={drillWrongOnly}
                liveAiComment={liveAiComment}
                liveAiCommentDisabledByPublicPool={aiConfig?.provider === 'site_free'}
                onToggleLiveAiComment={onToggleLiveAiComment}
                onDrawFortune={onDrawFortune}
                onAskAiMnemonic={onAskAiMnemonic}
                onOpenCharacterManager={onOpenCharacterManager}
              />
            )}

            {/* Compact Progress Strip */}
            <div className="bg-surface border border-line rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-sm font-semibold text-ink shrink-0">学习概况</h2>
                  {!focusMode && equippedTitle && (
                    <span className="text-[11px] font-medium text-brand-text truncate">
                      · {equippedTitle}
                    </span>
                  )}
                </div>
                <span className="text-xs text-ink-3 tabular-nums shrink-0">
                  总计 {overallStats.totalQuestions} 题
                </span>
              </div>

              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="py-2.5 px-2 bg-subtle rounded-lg">
                  <div className="text-lg font-bold text-ink tabular-nums font-mono">
                    {overallStats.practicedCount}/{overallStats.totalQuestions}
                  </div>
                  <div className="text-xs text-ink-3 mt-0.5">已练习</div>
                </div>
                <div className="py-2.5 px-2 bg-subtle rounded-lg">
                  <div className="text-lg font-bold text-brand-text tabular-nums font-mono">
                    {overallStats.accuracy}%
                  </div>
                  <div className="text-xs text-ink-3 mt-0.5">正确率</div>
                </div>
                <div className="py-2.5 px-2 bg-subtle rounded-lg">
                  <div
                    className={`text-lg font-bold tabular-nums font-mono ${
                      overallStats.wrongActiveCount > 0
                        ? 'text-err-text'
                        : 'text-ink'
                    }`}
                  >
                    {overallStats.wrongActiveCount}
                  </div>
                  <div className="text-xs text-ink-3 mt-0.5">待攻克错题</div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-ink-3 tabular-nums">
                  <span>题库完成度</span>
                  <span>{overallStats.completionRate}%</span>
                </div>
                <div className="h-2 bg-subtle rounded-full overflow-hidden">
                  <div
                    className="h-full bg-brand rounded-full transition-all duration-300"
                    style={{ width: `${overallStats.completionRate}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Interactive Question Navigator Grid */}
            <div
              className={`bg-surface border rounded-xl p-5 space-y-4 transition-colors ${
                !focusMode && isFever
                  ? 'fever-card-glow border-brand-border'
                  : 'border-line'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-sm font-semibold text-ink truncate">
                    答题卡{shuffleMode ? '（乱序）' : ''}
                  </h2>
                  {!focusMode && isFever && (
                    <span className="text-[11px] font-semibold text-brand-text bg-brand-soft border border-brand-border px-1.5 py-0.5 rounded-md tabular-nums whitespace-nowrap shrink-0">
                      Fever {currentStreak}连击
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-[11px] text-ink-3 shrink-0">
                  <span>✓ 正确</span>
                  <span>✕ 错题</span>
                  <span>★ 收藏</span>
                </div>
              </div>

              {displayedQuestions.length === 0 ? (
                <p
                  key={deckScopeKey}
                  className={`text-xs text-ink-3 text-center py-4 ${deckEnterClass}`}
                >
                  当前筛选条件下暂无可跳转题号
                </p>
              ) : (
                <div
                  key={deckScopeKey}
                  className={`grid grid-cols-6 gap-2 ${deckEnterClass}`}
                  role="navigation"
                  aria-label="题目跳转答题卡"
                >
                  {displayedQuestions.map((q, idx) => {
                    const prog = effectiveStudyState.progressById[q.id];
                    const isCurrent = idx === currentIndex;
                    const starred =
                      !isAiTempSession && studyState.bookmarks.includes(q.id);

                    let cellClasses =
                      'bg-surface border-line text-ink-2 hover:border-brand';
                    let statusText = '未作答';
                    let symbol = '';

                    if (prog && prog.attempts > 0) {
                      if (!prog.lastCorrect || prog.inWrongBook) {
                        cellClasses = 'bg-err-bg border-err-border text-err-text';
                        statusText = '错题';
                        symbol = '✕';
                      } else {
                        cellClasses = 'bg-ok-bg border-ok-border text-ok-text';
                        statusText = '已答对';
                        symbol = '✓';
                      }
                    }

                    if (isCurrent) {
                      cellClasses +=
                        ' ring-2 ring-brand ring-offset-1 ring-offset-surface font-bold';
                    }

                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          clearAutoNextTimer();
                          resetBoundInteractiveState();
                          setSwipeOffset(0);
                          setTransitionKind(
                            resolveIndexTransition(currentIndex, idx)
                          );
                          setCurrentIndex(idx);
                          scrollCardIntoViewIfNeeded(true);
                        }}
                        aria-current={isCurrent ? 'step' : undefined}
                        aria-label={`第 ${q.order} 题（${statusText}${starred ? '，已收藏' : ''}）`}
                        className={`relative h-10 rounded-lg border text-xs font-mono tabular-nums flex flex-col items-center justify-center transition-colors cursor-pointer ${cellClasses}`}
                      >
                        <span>{q.order}</span>
                        {(symbol || starred) && (
                          <span
                            aria-hidden="true"
                            className="text-[9px] leading-none -mt-0.5"
                          >
                            {starred ? '★' : symbol}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>

        {activeBank &&
          aiConfig &&
          onOpenAiSettings &&
          onApplySingleRepair &&
          onCloneBuiltinAndApply &&
          onOpenBankAudit && (
            <QuestionRepairModal
              open={repairModalOpen}
              question={currentQuestion ?? null}
              activeBank={activeBank}
              aiConfig={aiConfig}
              onClose={() => setRepairModalOpen(false)}
              onOpenAiSettings={onOpenAiSettings}
              onApplySingleRepair={onApplySingleRepair}
              onCloneBuiltinAndApply={onCloneBuiltinAndApply}
              onOpenBankAudit={onOpenBankAudit}
            />
          )}
      </div>
  );
}

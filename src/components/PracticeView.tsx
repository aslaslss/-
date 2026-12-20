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
  AiProviderConfig,
  ChapterId,
  ChapterInfo,
  CustomPracticeSession,
  Question,
  QuestionBank,
  QuestionProgress,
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
  EMPTY_STUDY_STATE,
  computeOverallStats,
  filterQuestions,
  getInitialQuestionViewState,
  getQuestionTypeLabel,
  gradeFillBlankQuestion,
  gradeQuestion,
  isFillBlankQuestion,
  isSubjectiveQuestion,
  normalizeFillBlankAnswers,
  resolveSwipeDirection,
  shuffleQuestions,
} from '../utils/quizLogic';
import {
  loadBankPracticePosition,
  resolveSmartPracticeIndex,
  saveBankPracticePosition,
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
import { StudyCompanionCard } from './StudyCompanionCard';
import { QuestionRepairModal } from './QuestionRepairModal';
import { QuestionNoteCard } from './QuestionNoteCard';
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
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
  onRemainingCountChange?: (remaining: number) => void;
  shuffleMode: boolean;
  autoNextOnCorrect: boolean;
  showComboAnimation?: boolean;
  showAffinityToast?: boolean;
  onToggleShuffle: () => void;
  onToggleAutoNext: () => void;
  onToggleShowComboAnimation?: () => void;
  onToggleShowAffinityToast?: () => void;
  resetVersion: number;
  onResetAnswerMarks: () => void;
  initialChapter?: ChapterId | 'all';
  initialQuestionId?: string | null;
  initialQuestionForceFresh?: boolean;
  onConsumeInitialQuestion?: () => void;
  drillWrongOnly?: boolean;
  onExitWrongDrill?: () => void;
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
  theme: _theme,
  focusMode = false,
  onToggleFocusMode,
  onRemainingCountChange,
  shuffleMode,
  autoNextOnCorrect,
  showComboAnimation = true,
  showAffinityToast = true,
  onToggleShuffle,
  onToggleAutoNext,
  onToggleShowComboAnimation,
  onToggleShowAffinityToast,
  resetVersion,
  onResetAnswerMarks,
  initialChapter = 'all',
  initialQuestionId = null,
  initialQuestionForceFresh = false,
  onConsumeInitialQuestion,
  drillWrongOnly = false,
  onExitWrongDrill,
  customPracticeSession = null,
  onExitCustomSession,
  onRecordAttempt,
  onToggleBookmark,
  onRemoveWrong,
  onActiveQuestionChange,
  onAskAiCurrent,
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
    if (drillWrongOnly) {
      return {
        chapter: 'all' as ChapterId | 'all',
        type: 'all' as PracticeTypeKey,
        index: 0,
      };
    }
    if (initialQuestionId) {
      const targetChapter = initialChapter;
      const base = filterQuestions(allQuestions, studyState, {
        chapterId: targetChapter,
        type: 'all',
      });
      const idx = base.findIndex((q) => q.id === initialQuestionId);
      return {
        chapter: targetChapter,
        type: 'all' as PracticeTypeKey,
        index: idx >= 0 ? idx : 0,
      };
    }
    const saved = loadBankPracticePosition(bankId);
    const validChapterIds = new Set(chapters.map((c) => c.id));
    const resolvedChapter: ChapterId | 'all' =
      initialChapter !== 'all'
        ? initialChapter
        : saved &&
          (saved.lastChapterFilter === 'all' ||
            validChapterIds.has(saved.lastChapterFilter))
        ? saved.lastChapterFilter
        : 'all';
    const resolvedType: PracticeTypeKey =
      initialChapter !== 'all' ? 'all' : saved?.lastTypeFilter ?? 'all';
    const base = filterQuestions(allQuestions, studyState, {
      chapterId: resolvedChapter,
      type: resolvedType,
    });
    const idx = resolveSmartPracticeIndex({
      displayedQuestions: base,
      studyState,
      savedPos: saved,
      typeFilter: resolvedType,
      isManualTypeSwitch: false,
    });
    return {
      chapter: resolvedChapter,
      type: resolvedType,
      index: idx,
    };
    // Only compute once on mount for initial state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [chapterFilter, setChapterFilter] = useState<ChapterId | 'all'>(
    initialHydration.chapter
  );
  const [typeFilter, setTypeFilter] = useState<PracticeTypeKey>(
    initialHydration.type
  );
  const [studyMode, setStudyMode] = useState<'quiz' | 'recite' | 'flashcard'>(
    'quiz'
  );
  const [currentIndex, setCurrentIndex] = useState(initialHydration.index);
  const [transitionKind, setTransitionKind] =
    useState<PracticeTransitionKind>('jump');
  const [shuffleSeed, setShuffleSeed] = useState(() => Date.now() % 1000000);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [soundSettings, setSoundSettings] = useState<SoundSettings>(() =>
    loadSoundSettings()
  );

  useEffect(() => {
    return subscribeSoundSettings(setSoundSettings);
  }, []);
  const prevBankIdRef = useRef<string | null>(bankId);
  const prevInitialChapterRef = useRef<ChapterId | 'all'>(initialChapter);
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
  const typeIndicator = useSlidingIndicator(typeFilter, toolbarLayoutVersion);
  const modeIndicator = useSlidingIndicator(studyMode, toolbarLayoutVersion);

  // Track questions answered inside the current wrong-book drill session
  const drillSessionAnsweredRef = useRef<Set<string>>(new Set());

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
      typeFilter: PracticeTypeKey;
      chapterFilter: ChapterId | 'all';
      questionId: string;
      alsoRecordQuestionType?: Question['type'];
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

  // Cleanup timers and flush debounced practice position on unmount
  useEffect(() => {
    return () => {
      flushPendingPracticePosition();
      if (autoNextTimerRef.current !== null) {
        window.clearTimeout(autoNextTimerRef.current);
      }
      if (swipeLockTimerRef.current !== null) {
        window.clearTimeout(swipeLockTimerRef.current);
      }
    };
  }, []);

  // Snapshot the drill question IDs when entering wrong-question drill so answering a question
  // correctly does not abruptly shift indices mid-question
  const [drillIds, setDrillIds] = useState<string[] | null>(() =>
    drillWrongOnly
      ? allQuestions
          .filter((q) => studyState.progressById[q.id]?.inWrongBook)
          .map((q) => q.id)
      : null
  );

  useEffect(() => {
    if (prevInitialChapterRef.current !== initialChapter) {
      prevInitialChapterRef.current = initialChapter;
      setTransitionKind('chapter');
      setChapterFilter(initialChapter);
      if (initialChapter !== 'all') {
        setTypeFilter('all');
        const nextBase = filterQuestions(allQuestions, studyState, {
          chapterId: initialChapter,
          type: 'all',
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
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialChapter]);

  // Restore saved bank position when switching active bank while staying on PracticeView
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
    const nextType: PracticeTypeKey = saved?.lastTypeFilter ?? 'all';
    const nextBase = filterQuestions(allQuestions, studyState, {
      chapterId: nextChapter,
      type: nextType,
    });
    const nextList = shuffleMode
      ? shuffleQuestions(nextBase, shuffleSeed)
      : nextBase;
    const nextIdx = resolveSmartPracticeIndex({
      displayedQuestions: nextList,
      studyState,
      savedPos: saved,
      typeFilter: nextType,
      isManualTypeSwitch: false,
    });
    setTransitionKind('chapter');
    setChapterFilter(nextChapter);
    setTypeFilter(nextType);
    setCurrentIndex(nextIdx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bankId]);

  useEffect(() => {
    drillSessionAnsweredRef.current.clear();
    setTransitionKind('chapter');
    if (drillWrongOnly) {
      setDrillIds(
        allQuestions
          .filter((q) => studyState.progressById[q.id]?.inWrongBook)
          .map((q) => q.id)
      );
      setChapterFilter('all');
      setTypeFilter('all');
      setCurrentIndex(0);
    } else {
      setDrillIds(null);
    }
    // Intentionally run when drillWrongOnly mode toggles
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drillWrongOnly]);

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
    if (drillWrongOnly && drillIds) {
      const idSet = new Set(drillIds);
      return allQuestions.filter((q) => idSet.has(q.id));
    }
    // PracticeView only filters by chapterId/type here, so omit studyState dependency
    // to prevent unrelated answer updates from recomputing the list
    return filterQuestions(allQuestions, EMPTY_STUDY_STATE, {
      chapterId: chapterFilter,
      type: typeFilter,
    });
  }, [
    customPracticeSession,
    allQuestions,
    chapterFilter,
    typeFilter,
    drillWrongOnly,
    drillIds,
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
    if (existsInBank && (chapterFilter !== 'all' || typeFilter !== 'all')) {
      setChapterFilter('all');
      setTypeFilter('all');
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
    typeFilter,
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

  // Debounce persisting bank + typeFilter + chapterFilter + questionId so rapid clicks never block localStorage
  useEffect(() => {
    if (drillWrongOnly || isCustomSession || !bankId || !currentQuestion) return;
    if (prevBankIdRef.current !== bankId) return;
    pendingPracticePosRef.current = {
      bankId,
      payload: {
        typeFilter,
        chapterFilter,
        questionId: currentQuestion.id,
        alsoRecordQuestionType: currentQuestion.type,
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
    typeFilter,
    chapterFilter,
    currentQuestion?.id,
    currentQuestion?.type,
  ]);

  const handleSelectTypeFilter = (nextType: PracticeTypeKey) => {
    clearAutoNextTimer();
    resetBoundInteractiveState();
    setSwipeOffset(0);
    const nextBase = filterQuestions(allQuestions, studyState, {
      chapterId: chapterFilter,
      type: nextType,
    });
    const nextList = shuffleMode
      ? shuffleQuestions(nextBase, shuffleSeed)
      : nextBase;
    const saved = loadBankPracticePosition(bankId);
    const nextIdx = resolveSmartPracticeIndex({
      displayedQuestions: nextList,
      studyState,
      savedPos: saved,
      typeFilter: nextType,
      isManualTypeSwitch: nextType !== 'all',
    });
    setTransitionKind(resolveTypeSwitchTransition(typeFilter, nextType));
    setTypeFilter(nextType);
    setCurrentIndex(nextIdx);
  };

  const handleSelectChapterFilter = (nextChapter: ChapterId | 'all') => {
    clearAutoNextTimer();
    resetBoundInteractiveState();
    setSwipeOffset(0);
    const nextBase = filterQuestions(allQuestions, studyState, {
      chapterId: nextChapter,
      type: typeFilter,
    });
    const nextList = shuffleMode
      ? shuffleQuestions(nextBase, shuffleSeed)
      : nextBase;
    const saved = loadBankPracticePosition(bankId);
    const nextIdx = resolveSmartPracticeIndex({
      displayedQuestions: nextList,
      studyState,
      savedPos: saved,
      typeFilter,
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
  const shouldRestoreCurrent =
    !isForcedFreshCurrent &&
    (!drillWrongOnly ||
      (currentQuestion
        ? drillSessionAnsweredRef.current.has(currentQuestion.id)
        : false));
  const restoredFallback = getInitialQuestionViewState(
    currentQuestion,
    currentProgress,
    { restoreSavedAnswer: shouldRestoreCurrent }
  );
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
      shouldRestoreCurrent && currentProgress && currentProgress.attempts > 0
    ),
  });
  const isCurrentQuestionAnswered =
    Boolean(currentQuestion) &&
    submitted &&
    (isStateBoundToCurrent
      ? boundState.questionId === currentQuestion?.id
      : Boolean(
          shouldRestoreCurrent &&
            currentProgress &&
            currentProgress.attempts > 0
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
    }, 750);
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
    }
    const resetKeys =
      currentQuestion && isFillBlankQuestion(currentQuestion.type)
        ? Array.from(
            { length: normalizeFillBlankAnswers(currentQuestion).length },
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
    resetBoundInteractiveState();
    setSwipeOffset(0);
    setTransitionKind('next');
    setCurrentIndex((i) => Math.max(0, Math.min(maxIdx, i + 1)));
    scrollCardIntoViewIfNeeded(false);
  };

  const handleReshuffle = () => {
    clearAutoNextTimer();
    resetBoundInteractiveState();
    setSwipeOffset(0);
    setTransitionKind('shuffle');
    setShuffleSeed((prev) => prev + 137 + (Date.now() % 97));
    setCurrentIndex(0);
  };

  const handleToggleShuffleClick = () => {
    clearAutoNextTimer();
    resetBoundInteractiveState();
    setSwipeOffset(0);
    setTransitionKind('shuffle');
    if (!shuffleMode) {
      setShuffleSeed((prev) => prev + 137 + (Date.now() % 97));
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
        currentQuestion.options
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

  const showExplanation =
    studyMode === 'recite' ||
    (studyMode === 'quiz' &&
      (canRevealCurrentAnswer ||
        (isCurrentSubjective &&
          caseAnswerRevealed &&
          (isStateBoundToCurrent || shouldRestoreCurrent))));

  const activeMobileFilterCount =
    (typeFilter !== 'all' ? 1 : 0) +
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
    typeFilter,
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
  const deckScopeKey = `${chapterFilter}|${typeFilter}|${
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

                {/* Desktop Inline Type Filter with Smooth Sliding Indicator */}
                <div
                  ref={typeIndicator.containerRef}
                  role="group"
                  aria-label="题型筛选"
                  className="relative hidden lg:inline-flex items-center gap-1 p-1 h-9 bg-subtle rounded-lg"
                >
                  {typeIndicator.indicator.visible && (
                    <span
                      aria-hidden="true"
                      style={{
                        width: `${typeIndicator.indicator.width}px`,
                        transform: `translate3d(${typeIndicator.indicator.left}px, 0, 0)`,
                        transition: typeIndicator.indicator.animate
                          ? 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1), width 220ms cubic-bezier(0.16, 1, 0.3, 1)'
                          : 'none',
                      }}
                      className="pointer-events-none absolute left-0 top-1 bottom-1 rounded-md bg-surface shadow-xs z-0 will-change-transform"
                    />
                  )}
                  {(
                    [
                      { id: 'all', label: '全部题型' },
                      { id: 'single', label: '单选' },
                      { id: 'multiple', label: '多选' },
                      { id: 'fill_blank', label: '填空' },
                      { id: 'term', label: '名词解释' },
                      { id: 'short', label: '简答题' },
                      { id: 'case', label: '综合计算' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      ref={typeIndicator.setItemRef(t.id)}
                      type="button"
                      onClick={() => handleSelectTypeFilter(t.id)}
                      className={`relative z-10 h-7 px-2.5 text-xs font-medium rounded-md transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                        typeFilter === t.id
                          ? `${
                              typeIndicator.indicator.visible
                                ? 'text-ink font-semibold'
                                : 'bg-surface text-ink shadow-xs font-semibold'
                            }`
                          : 'text-ink-2 hover:text-ink'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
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
                onClick={() => {
                  clearAutoNextTimer();
                  patchBoundState({ flashcardFlipped: false });
                  setStudyMode('quiz');
                }}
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
                onClick={() => {
                  clearAutoNextTimer();
                  patchBoundState({ flashcardFlipped: false });
                  setStudyMode('recite');
                }}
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
                onClick={() => {
                  clearAutoNextTimer();
                  patchBoundState({ flashcardFlipped: false });
                  setStudyMode('flashcard');
                }}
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
                <p className="text-[11px] font-medium text-ink-3">按题型筛选</p>
                <div
                  role="group"
                  aria-label="移动端题型筛选"
                  className="flex flex-wrap gap-1.5"
                >
                  {(
                    [
                      { id: 'all', label: '全部题型' },
                      { id: 'single', label: '单选题' },
                      { id: 'multiple', label: '多选题' },
                      { id: 'fill_blank', label: '填空题' },
                      { id: 'term', label: '名词解释' },
                      { id: 'short', label: '简答题' },
                      { id: 'case', label: '综合计算' },
                    ] as const
                  )
                    .filter((t) => {
                      if (t.id === 'all' || t.id === typeFilter) return true;
                      return allQuestions.some((q) => q.type === t.id);
                    })
                    .map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handleSelectTypeFilter(t.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                          typeFilter === t.id
                            ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                            : 'bg-elevated border-line text-ink-2 hover:text-ink'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-ink-3">刷题偏好</p>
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
                    清空 {overallStats.practicedCount} 题标记？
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
                    setTypeFilter('all');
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

              <div className="flex flex-wrap items-center gap-2">
                {!focusMode && onAskAiCurrent && (
                  <button
                    type="button"
                    onClick={onAskAiCurrent}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-brand-text bg-brand-soft hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    问AI
                  </button>
                )}
                {activeBank && aiConfig && !isAiTempSession && (
                  <button
                    type="button"
                    onClick={() => setRepairModalOpen(true)}
                    title="手动微调或 AI 闪电修题"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ink-2 hover:text-ink hover:bg-subtle rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                    修题
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onToggleBookmark(currentQuestion.id)}
                  aria-pressed={isBookmarked}
                  aria-label={isBookmarked ? '取消收藏本题' : '收藏本题'}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isBookmarked
                      ? 'text-star-text bg-star-bg'
                      : 'text-ink-2 hover:text-ink hover:bg-subtle'
                  }`}
                >
                  <Bookmark
                    className={`w-3.5 h-3.5 ${isBookmarked ? 'fill-current' : ''}`}
                    aria-hidden="true"
                  />
                  {isBookmarked ? '已藏' : '收藏'}
                </button>
              </div>
            </div>

            {/* Question Stem */}
            <div className="space-y-2">
              <h1 className="text-base sm:text-[19px] font-semibold text-ink leading-relaxed whitespace-pre-line">
                {currentQuestion.order}. {currentQuestion.stem}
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
                      <ul className="space-y-2 text-sm text-ink-2">
                        {currentQuestion.options.map((opt) => (
                          <li
                            key={`${currentQuestion.id}_fc_${opt.key}`}
                            className="flex items-start gap-2.5 px-3 py-2 rounded-lg bg-surface border border-line-soft"
                          >
                            <span className="font-mono font-semibold text-ink-3 shrink-0">
                              {opt.key}.
                            </span>
                            <span>{opt.text}</span>
                          </li>
                        ))}
                      </ul>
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
                      />
                    )}
                  </div>
                )}
              </div>
            ) : (
              <>
            {/* Interactive Options (Single / Multiple Choice) */}
            {currentQuestion.options && (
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
                    'border-line bg-surface hover:border-brand hover:bg-elevated text-ink';
                  let keyBadgeClasses = 'border-line text-ink-2 bg-surface';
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
                        'border-line bg-surface text-ink-3 opacity-80';
                    }
                  } else if (isSelected) {
                    containerClasses =
                      'border-brand bg-brand-soft text-ink';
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
                        <span className="text-[15px] leading-relaxed pt-0.5">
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

                    if (prog?.inWrongBook) {
                      cellClasses = 'bg-err-bg border-err-border text-err-text';
                      statusText = '错题';
                      symbol = '✕';
                    } else if (prog && prog.attempts > 0 && prog.lastCorrect) {
                      cellClasses = 'bg-ok-bg border-ok-border text-ok-text';
                      statusText = '已答对';
                      symbol = '✓';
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

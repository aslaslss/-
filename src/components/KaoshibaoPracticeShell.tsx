import {
  type CSSProperties,
  type TouchEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Archive,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Compass,
  Eye,
  Flag,
  FolderKanban,
  GraduationCap,
  ListChecks,
  Megaphone,
  MessageCircle,
  Minus,
  MoreHorizontal,
  PenLine,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Star,
  Target,
  Trash2,
  TrendingUp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ActiveTab,
  AiTargetedModalSeed,
  ChapterId,
  ChapterInfo,
  CustomPracticeSession,
  OverallStats,
  PracticeLayoutMode,
  Question,
  QuestionProgress,
  QuestionType,
  UiTheme,
  UserStudyState,
} from '../types/quiz';
import {
  DEFAULT_WRONG_SORT_BY,
  WRONG_BOOK_SORT_OPTIONS,
  formatStemForDisplay,
  gradeFillBlankQuestion,
  gradeMatchingQuestion,
  isFillBlankQuestion,
  isMatchingQuestion,
  isSubjectiveQuestion,
  normalizeFillBlankAnswers,
  normalizeMatchingSubQuestions,
  type WrongBookSortKey,
  type WrongTimeRange,
} from '../utils/quizLogic';
import type { PracticeTypeKey } from '../utils/sessionPersistence';
import {
  AUTO_NEXT_DELAY_PRESETS,
  DEFAULT_AUTO_NEXT_DELAY_MS,
  DEFAULT_OPTION_FONT_SIZE,
  DEFAULT_STEM_FONT_SIZE,
  DEFAULT_WRONG_CLEAR_THRESHOLD,
  MAX_OPTION_FONT_SIZE,
  MAX_STEM_FONT_SIZE,
  MIN_OPTION_FONT_SIZE,
  MIN_STEM_FONT_SIZE,
  clampOptionFontSize,
  clampStemFontSize,
  getAutoNextPresetIndex,
} from '../utils/storage';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import { QuestionNoteCard } from './QuestionNoteCard';
import {
  playCardFlip,
  updateSoundSettings,
  type SoundSettings,
} from '../utils/soundEngine';

const KSB_THEME_OPTIONS: Array<{ id: UiTheme; label: string }> = [
  { id: 'academic', label: '学术清雅' },
  { id: 'sakura', label: '二次元少女' },
  { id: 'kuromi', label: '暗甜酷洛' },
  { id: 'midnight', label: '黑夜风格' },
  { id: 'butter', label: '明黄风格' },
];

const KSB_TYPE_FILTERS: Array<{ id: PracticeTypeKey; label: string }> = [
  { id: 'all', label: '全部题型' },
  { id: 'single', label: '单选题' },
  { id: 'multiple', label: '多选题' },
  { id: 'matching', label: '配伍题' },
  { id: 'fill_blank', label: '填空题' },
  { id: 'term', label: '名词解释' },
  { id: 'short', label: '简答题' },
  { id: 'case', label: '综合计算' },
];

function getShortTypeBadgeLabel(type: QuestionType): string {
  switch (type) {
    case 'single':
      return '单选';
    case 'multiple':
      return '多选';
    case 'matching':
      return '配伍';
    case 'fill_blank':
      return '填空';
    case 'term':
      return '名解';
    case 'short':
      return '简答';
    case 'case':
      return '综合';
    default:
      return '单选';
  }
}

function formatUserSelectionSummary(
  question: Question,
  selectedKeys: string[],
  lastResult: boolean | null
): string | null {
  if (isSubjectiveQuestion(question.type)) {
    if (lastResult === true) return '已掌握';
    if (lastResult === false) return '未掌握';
    return null;
  }
  if (isMatchingQuestion(question.type)) {
    const cleaned = selectedKeys.map((k, idx) =>
      k?.trim() ? `${idx + 1}.${k.trim().toUpperCase()}` : `${idx + 1}.未选`
    );
    if (cleaned.length === 0 || selectedKeys.every((k) => !k?.trim())) {
      return null;
    }
    return cleaned.join(' ');
  }
  if (isFillBlankQuestion(question.type)) {
    const filled = selectedKeys.map((k) => k.trim()).filter(Boolean);
    if (filled.length === 0) return null;
    return selectedKeys.map((k) => k.trim() || '（空）').join(' / ');
  }
  const picked = selectedKeys.filter(Boolean);
  if (picked.length === 0) return null;
  return [...picked].sort().join('');
}

export interface KaoshibaoPracticeShellProps {
  bankId: string | null;
  bankName: string;
  chapters: ChapterInfo[];
  allQuestions: Question[];
  displayedQuestions: Question[];
  currentIndex: number;
  currentQuestion: Question | null;
  currentProgress?: QuestionProgress;
  effectiveStudyState: UserStudyState;
  overallStats: OverallStats;
  theme: UiTheme;
  studyMode: 'quiz' | 'recite' | 'flashcard';
  chapterFilter: ChapterId | 'all';
  typeFilter?: PracticeTypeKey;
  selectedTypes: QuestionType[];
  shuffleMode: boolean;
  onReshuffle?: () => void;
  autoNextOnCorrect: boolean;
  autoNextDelayMs?: number;
  onChangeAutoNextDelayMs?: (delayMs: number) => void;
  wrongClearThreshold?: number;
  onChangeWrongClearThreshold?: (threshold: number) => void;
  wrongArchiveTab?: 'active' | 'archived';
  wrongTimeRange?: WrongTimeRange;
  wrongOnlyWithNotes?: boolean;
  wrongChapterFilter?: ChapterId | 'all';
  wrongTagFilter?: string | 'all';
  wrongSortBy?: WrongBookSortKey;
  wrongActiveTotalCount?: number;
  wrongArchivedTotalCount?: number;
  wrongTagOptions?: Array<{ tag: string; count: number }>;
  wrongSessionResults?: Record<string, boolean>;
  onChangeWrongArchiveTab?: (tab: 'active' | 'archived') => void;
  onChangeWrongTimeRange?: (range: WrongTimeRange) => void;
  onToggleWrongOnlyWithNotes?: () => void;
  onChangeWrongChapterFilter?: (cid: ChapterId | 'all') => void;
  onChangeWrongTagFilter?: (tag: string | 'all') => void;
  onChangeWrongSortBy?: (sort: WrongBookSortKey) => void;
  onResetWrongFilters?: () => void;
  onResetWrongSessionRound?: () => void;
  onRemoveCurrentWrong?: () => void;
  onToggleArchiveCurrentWrong?: () => void;
  onClearAllWrong?: () => void;
  onLaunchWrongTagExam?: (tagLabel: string, questionIds: string[]) => void;
  onOpenAiTargetedQuiz?: (seed?: AiTargetedModalSeed) => void;
  onEnterWrongDrill?: () => void;
  onOpenLegacyWrongList?: () => void;
  showComboAnimation: boolean;
  showAffinityToast: boolean;
  stemFontSize: number;
  optionFontSize: number;
  kaoshibaoShowMascot: boolean;
  soundSettings: SoundSettings;
  siteOnlineCount: number;
  hasStudyChatUnread?: boolean;
  hasUnreadAnnouncements?: boolean;
  drillWrongOnly: boolean;
  customPracticeSession: CustomPracticeSession | null;
  isBookmarked: boolean;
  submitted: boolean;
  selectedKeys: string[];
  lastResult: boolean | null;
  caseNote: string;
  caseAnswerRevealed: boolean;
  flashcardFlipped: boolean;
  isStateBoundToCurrent: boolean;
  canRevealCurrentAnswer: boolean;
  showExplanation: boolean;
  autoNextPending: boolean;
  freshAnswerNonce: number;
  transitionKey: string;
  transitionClassName: string;
  transitionStyle: CSSProperties;
  isSwipeClickBlocked: () => boolean;
  onChangeStudyMode: (mode: 'quiz' | 'recite' | 'flashcard') => void;
  onSelectChapterFilter: (chapterId: ChapterId | 'all') => void;
  onSelectTypeFilter: (type: PracticeTypeKey) => void;
  onSelectOption: (key: string, source: 'click' | 'touch' | 'keyboard') => void;
  onSubmitMultiple: () => void;
  onSelectMatchingOption: (subIdx: number, optKey: string) => void;
  onSubmitMatching: () => void;
  onChangeFillBlank: (idx: number, val: string) => void;
  onSubmitFillBlank: () => void;
  onChangeCaseNote: (val: string) => void;
  onRevealCaseAnswer: () => void;
  onCaseSelfAssess: (mastered: boolean) => void;
  onSetFlashcardFlipped: (flipped: boolean) => void;
  onRedoCurrent: () => void;
  onGoPrev: () => void;
  onGoNext: () => void;
  onJumpToIndex: (index: number) => void;
  onToggleBookmark: (questionId: string) => void;
  onSlayCurrentQuestion: () => void;
  onOpenRepairModal: () => void;
  onAskAiCurrent?: () => void;
  onShareQuestionToChat?: (question: Question) => void;
  onShareNoteToChat?: (question: Question, noteContent: string) => void;
  onTouchStart: (e: TouchEvent<HTMLElement>) => void;
  onTouchMove: (e: TouchEvent<HTMLElement>) => void;
  onTouchEnd: (e: TouchEvent<HTMLElement>) => void;
  onExitWrongDrill?: () => void;
  onExitCustomSession?: () => void;
  onChangeLayoutMode: (mode: PracticeLayoutMode) => void;
  onChangeTheme: (theme: UiTheme) => void;
  onChangeStemFontSize: (size: number) => void;
  onChangeOptionFontSize: (size: number) => void;
  onToggleShuffle: () => void;
  onToggleAutoNext: () => void;
  onToggleShowComboAnimation?: () => void;
  onToggleShowAffinityToast?: () => void;
  onToggleKaoshibaoShowMascot: () => void;
  onResetAnswerMarks: () => void;
  onOpenBankManager: () => void;
  onOpenStudyChat: () => void;
  onOpenAnnouncementHub?: () => void;
  onStartExam: () => void;
  onSelectTab: (tab: ActiveTab) => void;
}

export function KaoshibaoPracticeShell({
  bankId,
  bankName,
  chapters,
  allQuestions,
  displayedQuestions,
  currentIndex,
  currentQuestion,
  currentProgress,
  effectiveStudyState,
  overallStats: _overallStats,
  theme,
  studyMode,
  chapterFilter,
  selectedTypes,
  shuffleMode,
  onReshuffle,
  autoNextOnCorrect,
  autoNextDelayMs = DEFAULT_AUTO_NEXT_DELAY_MS,
  onChangeAutoNextDelayMs,
  wrongClearThreshold = DEFAULT_WRONG_CLEAR_THRESHOLD,
  onChangeWrongClearThreshold,
  wrongArchiveTab = 'active',
  wrongTimeRange = 'all',
  wrongOnlyWithNotes = false,
  wrongChapterFilter = 'all',
  wrongTagFilter = 'all',
  wrongSortBy = DEFAULT_WRONG_SORT_BY,
  wrongActiveTotalCount = 0,
  wrongArchivedTotalCount = 0,
  wrongTagOptions = [],
  wrongSessionResults = {},
  onChangeWrongArchiveTab,
  onChangeWrongTimeRange,
  onToggleWrongOnlyWithNotes,
  onChangeWrongChapterFilter,
  onChangeWrongTagFilter,
  onChangeWrongSortBy,
  onResetWrongFilters,
  onResetWrongSessionRound,
  onRemoveCurrentWrong,
  onToggleArchiveCurrentWrong,
  onClearAllWrong,
  onLaunchWrongTagExam,
  onOpenAiTargetedQuiz,
  onEnterWrongDrill,
  onOpenLegacyWrongList,
  showComboAnimation,
  showAffinityToast,
  stemFontSize,
  optionFontSize,
  kaoshibaoShowMascot,
  soundSettings,
  siteOnlineCount,
  hasStudyChatUnread = false,
  hasUnreadAnnouncements = false,
  drillWrongOnly,
  customPracticeSession,
  isBookmarked,
  submitted,
  selectedKeys,
  lastResult,
  caseNote,
  caseAnswerRevealed,
  flashcardFlipped,
  isStateBoundToCurrent,
  canRevealCurrentAnswer,
  showExplanation,
  autoNextPending,
  freshAnswerNonce,
  transitionKey,
  transitionClassName,
  transitionStyle,
  isSwipeClickBlocked,
  onChangeStudyMode,
  onSelectChapterFilter,
  onSelectTypeFilter,
  onSelectOption,
  onSubmitMultiple,
  onSelectMatchingOption,
  onSubmitMatching,
  onChangeFillBlank,
  onSubmitFillBlank,
  onChangeCaseNote,
  onRevealCaseAnswer,
  onCaseSelfAssess,
  onSetFlashcardFlipped,
  onRedoCurrent,
  onGoPrev,
  onGoNext,
  onJumpToIndex,
  onToggleBookmark,
  onSlayCurrentQuestion,
  onOpenRepairModal,
  onAskAiCurrent,
  onShareQuestionToChat,
  onShareNoteToChat,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onExitWrongDrill,
  onExitCustomSession,
  onChangeLayoutMode,
  onChangeTheme,
  onChangeStemFontSize,
  onChangeOptionFontSize,
  onToggleShuffle,
  onToggleAutoNext,
  onToggleShowComboAnimation,
  onToggleShowAffinityToast,
  onToggleKaoshibaoShowMascot,
  onResetAnswerMarks,
  onOpenBankManager,
  onOpenStudyChat,
  onOpenAnnouncementHub,
  onStartExam,
  onSelectTab,
}: KaoshibaoPracticeShellProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [modePopoverOpen, setModePopoverOpen] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [confirmingClearAllWrong, setConfirmingClearAllWrong] = useState(false);
  const [noteEditNonce, setNoteEditNonce] = useState(0);
  const [slayToast, setSlayToast] = useState<string | null>(null);
  const slayTimerRef = useRef<number | null>(null);
  const modePopoverRef = useRef<HTMLDivElement | null>(null);

  const anySheetOpen = settingsOpen || moreOpen || sheetOpen;
  useBodyScrollLock(anySheetOpen);

  useEffect(() => {
    return () => {
      if (slayTimerRef.current !== null) {
        window.clearTimeout(slayTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!modePopoverOpen) return;
    const onDown = (e: MouseEvent) => {
      if (
        modePopoverRef.current &&
        !modePopoverRef.current.contains(e.target as Node)
      ) {
        setModePopoverOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModePopoverOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [modePopoverOpen]);

  useEffect(() => {
    if (!anySheetOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
        setMoreOpen(false);
        setSheetOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [anySheetOpen]);

  const isMidnight = theme === 'midnight';
  const isDark = theme === 'kuromi' || isMidnight;
  const ksbBlueBg = isMidnight ? 'bg-[#4F7DF3]' : 'bg-[#3B82F6]';
  const ksbBlueText = isMidnight
    ? 'text-[#8FB2FF]'
    : isDark
    ? 'text-[#60A5FA]'
    : 'text-[#3B82F6]';
  const ksbBlueSoft = isMidnight
    ? 'bg-[#1E273B] border-[#364766] text-[#8FB2FF]'
    : isDark
    ? 'bg-[#1D3557]/75 border-[#3B82F6]/45 text-[#93C5FD]'
    : 'bg-[#EFF6FF] border-[#93C5FD] text-[#3B82F6]';
  const ksbGreenSolid = isMidnight ? 'bg-[#10B981]' : 'bg-[#14C38E]';
  const ksbRedSolid = isMidnight ? 'bg-[#E15566]' : 'bg-[#F55353]';
  const ksbGreenText = isMidnight
    ? 'text-[#10B981]'
    : isDark
    ? 'text-[#34D399]'
    : 'text-[#14C38E]';
  const ksbRedText = isMidnight
    ? 'text-[#E15566]'
    : isDark
    ? 'text-[#F87171]'
    : 'text-[#F55353]';
  const ksbBodyInk = isMidnight
    ? 'text-[#E4E5EA]'
    : isDark
    ? 'text-ink'
    : 'text-[#222222]';
  const ksbSurfaceBg = isMidnight
    ? 'bg-[#141417]'
    : theme === 'academic'
    ? 'bg-white'
    : 'bg-surface';
  const ksbChromeBg = isMidnight ? 'bg-[#1B1B20]' : ksbSurfaceBg;
  const ksbChromeBorder = isMidnight ? 'border-[#2A2A32]' : 'border-line-soft';
  const ksbSheetBorder = isMidnight ? 'border-[#2A2A32]' : 'border-line';
  const ksbUnselectedCircle = isMidnight
    ? 'bg-[#25252B] text-[#C8CAD2] shadow-[0_1px_4px_rgba(0,0,0,0.32)]'
    : isDark
    ? 'bg-elevated text-ink-2 shadow-[0_1px_4px_rgba(0,0,0,0.35)]'
    : 'bg-white text-[#333333] shadow-[0_1px_5px_rgba(15,23,42,0.10)]';
  const ksbRevealedUnselectedCircle = isMidnight
    ? 'bg-[#25252B]/80 text-[#9FA2AE] shadow-[0_1px_4px_rgba(0,0,0,0.28)]'
    : isDark
    ? 'bg-elevated/75 text-ink-3'
    : 'bg-white text-[#555555] shadow-[0_1px_5px_rgba(15,23,42,0.08)]';

  const safeStemSize = clampStemFontSize(stemFontSize);
  const safeOptionSize = clampOptionFontSize(optionFontSize);
  const stemTextStyle: CSSProperties = {
    fontSize: 'var(--quiz-stem-size, 17px)',
    lineHeight: 1.65,
  };
  const optionTextStyle: CSSProperties = {
    fontSize: 'var(--quiz-option-size, 15px)',
    lineHeight: 1.55,
  };

  // Queue-scoped stats (in Wrong-Book mode, track this round's wrong-drill pass; in normal mode, use attempts > 0)
  const { queueDoneCount, queueCorrectCount, queueWrongCount } = useMemo(() => {
    let done = 0;
    let correct = 0;
    let wrong = 0;
    if (drillWrongOnly) {
      for (const q of displayedQuestions) {
        if (!(q.id in wrongSessionResults)) continue;
        done += 1;
        if (wrongSessionResults[q.id]) correct += 1;
        else wrong += 1;
      }
      return {
        queueDoneCount: done,
        queueCorrectCount: correct,
        queueWrongCount: wrong,
      };
    }
    for (const q of displayedQuestions) {
      const p = effectiveStudyState.progressById[q.id];
      if (!p || p.attempts <= 0) continue;
      done += 1;
      if (p.lastCorrect) correct += 1;
      else wrong += 1;
    }
    return {
      queueDoneCount: done,
      queueCorrectCount: correct,
      queueWrongCount: wrong,
    };
  }, [
    drillWrongOnly,
    displayedQuestions,
    wrongSessionResults,
    effectiveStudyState.progressById,
  ]);

  const hasActiveWrongFilter =
    wrongArchiveTab === 'archived' ||
    wrongTimeRange !== 'all' ||
    wrongOnlyWithNotes ||
    wrongChapterFilter !== 'all' ||
    wrongTagFilter !== 'all';
  const totalAllWrongCount = wrongActiveTotalCount + wrongArchivedTotalCount;

  // Available question types inside current chapter (hide 0-count types unless currently selected)
  const visibleTypeOptions = useMemo(() => {
    const chapterScoped =
      chapterFilter === 'all'
        ? allQuestions
        : allQuestions.filter((q) => q.chapterId === chapterFilter);
    const counts: Record<string, number> = { all: chapterScoped.length };
    for (const q of chapterScoped) {
      counts[q.type] = (counts[q.type] ?? 0) + 1;
    }
    return KSB_TYPE_FILTERS.filter(
      (item) =>
        item.id === 'all' ||
        (counts[item.id] ?? 0) > 0 ||
        selectedTypes.includes(item.id)
    ).map((item) => ({
      ...item,
      count: counts[item.id] ?? 0,
    }));
  }, [allQuestions, chapterFilter, selectedTypes]);

  const currentChapterShort = useMemo(() => {
    if (!currentQuestion) return '';
    const found = chapters.find((c) => c.id === currentQuestion.chapterId);
    return found?.shortTitle || found?.title || currentQuestion.chapterLabel || '';
  }, [chapters, currentQuestion]);

  const isCurrentMatching = Boolean(
    currentQuestion && isMatchingQuestion(currentQuestion.type)
  );
  const isCurrentFillBlank = Boolean(
    currentQuestion && isFillBlankQuestion(currentQuestion.type)
  );
  const isCurrentSubjective = Boolean(
    currentQuestion && isSubjectiveQuestion(currentQuestion.type)
  );
  const matchingSubs = useMemo(
    () => (currentQuestion ? normalizeMatchingSubQuestions(currentQuestion) : []),
    [currentQuestion]
  );
  const matchingGrade = useMemo(() => {
    if (!currentQuestion || !isCurrentMatching || !submitted) return null;
    return gradeMatchingQuestion(currentQuestion, selectedKeys);
  }, [currentQuestion, isCurrentMatching, submitted, selectedKeys]);
  const expectedBlanks = useMemo(
    () => (currentQuestion ? normalizeFillBlankAnswers(currentQuestion) : []),
    [currentQuestion]
  );
  const fillGrade = useMemo(() => {
    if (!currentQuestion || !isCurrentFillBlank || !submitted) return null;
    return gradeFillBlankQuestion(currentQuestion, selectedKeys);
  }, [currentQuestion, isCurrentFillBlank, submitted, selectedKeys]);

  const userSelectionText = useMemo(() => {
    if (!currentQuestion || !submitted) return null;
    return formatUserSelectionSummary(currentQuestion, selectedKeys, lastResult);
  }, [currentQuestion, submitted, selectedKeys, lastResult]);

  const personalAttemptCount = currentProgress?.attempts ?? 0;
  const personalAccuracyStr =
    personalAttemptCount > 0
      ? `${(((currentProgress?.correctCount ?? 0) / personalAttemptCount) * 100).toFixed(2)}%`
      : null;

  const showTopToast = (message: string) => {
    if (slayTimerRef.current !== null) {
      window.clearTimeout(slayTimerRef.current);
    }
    setSlayToast(message);
    slayTimerRef.current = window.setTimeout(() => {
      slayTimerRef.current = null;
      setSlayToast(null);
    }, 1800);
  };

  const triggerSlay = () => {
    if (!currentQuestion) return;
    const isLast = currentIndex >= displayedQuestions.length - 1;
    onSlayCurrentQuestion();
    showTopToast(
      drillWrongOnly
        ? '已斩题并移出错题本'
        : isLast
        ? '已斩题并记为已掌握（已是最后一题）'
        : '已斩题并记为已掌握，已切至下一题'
    );
  };

  const triggerRemoveCurrentWrong = () => {
    if (!currentQuestion || !onRemoveCurrentWrong) return;
    onRemoveCurrentWrong();
    showTopToast('已移出错题本');
  };

  return (
    <div
      data-testid="kaoshibao-shell"
      className="min-h-screen w-full bg-canvas text-ink"
    >
      {/* Centered clean single-column container (full-bleed mobile, refined max-w-2xl desktop) */}
      <div
        className={`max-w-2xl mx-auto min-h-screen ${ksbSurfaceBg} sm:border-x ${ksbChromeBorder} flex flex-col relative`}
      >
        {/* 1. Top Minimal Control Bar (50px) */}
        <header
          data-testid="ksb-topbar"
          className={`sticky top-0 z-30 h-[50px] px-2 sm:px-4 ${ksbChromeBg} border-b ${ksbChromeBorder} flex items-center justify-between gap-2`}
        >
          {/* Left: Back (<) + hairline divider + Settings (gear) */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              data-testid="ksb-back-btn"
              onClick={() => {
                if (drillWrongOnly && onExitWrongDrill) {
                  onExitWrongDrill();
                } else {
                  onChangeLayoutMode('normal');
                }
              }}
              aria-label={
                drillWrongOnly
                  ? '退出错题本，返回考试宝刷题'
                  : '退出考试宝模式，返回正常模式'
              }
              title={drillWrongOnly ? '返回考试宝刷题' : '返回正常模式'}
              className="w-9 h-10 flex items-center justify-center text-ink hover:opacity-70 transition-opacity cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
            <span
              aria-hidden="true"
              className="h-4 w-px bg-line mx-0.5 shrink-0"
            />
            <button
              type="button"
              data-testid="ksb-settings-btn"
              onClick={() => {
                setConfirmingReset(false);
                setConfirmingClearAllWrong(false);
                setSettingsOpen(true);
              }}
              aria-label={drillWrongOnly ? '打开错题本规则与刷题设置' : '打开刷题设置'}
              title={
                drillWrongOnly
                  ? '错题规则、多维筛选与刷题设置'
                  : '字号、主题与刷题设置'
              }
              className="relative w-9 h-10 flex items-center justify-center text-ink hover:opacity-70 transition-opacity cursor-pointer"
            >
              <Settings className="w-[18px] h-[18px]" strokeWidth={1.75} aria-hidden="true" />
              {drillWrongOnly && hasActiveWrongFilter && (
                <span
                  aria-hidden="true"
                  className={`absolute top-2 right-1.5 w-1.5 h-1.5 rounded-full ${ksbBlueBg}`}
                />
              )}
            </button>
          </div>

          {/* Center: Crisp Rectangular 3-Segment Switcher 答题 | 背题 | 闪卡 */}
          <div
            role="tablist"
            aria-label="刷题学习模式"
            data-testid="ksb-mode-segmented"
            className={`inline-flex items-stretch rounded-[6px] border overflow-hidden ${
              isMidnight
                ? 'border-[#3A3B44] bg-transparent'
                : isDark
                ? 'border-ink/45 bg-elevated'
                : 'border-[#2B2E34]/75 bg-white'
            }`}
          >
            {(
              [
                { id: 'quiz', label: '答题' },
                { id: 'recite', label: '背题' },
                { id: 'flashcard', label: '闪卡' },
              ] as const
            ).map((seg, idx) => {
              const active = studyMode === seg.id;
              return (
                <button
                  key={seg.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`ksb-seg-${seg.id}`}
                  onClick={() => onChangeStudyMode(seg.id)}
                  className={`h-8 px-3.5 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    idx > 0
                      ? isMidnight
                        ? 'border-l border-[#3A3B44]/85'
                        : isDark
                        ? 'border-l border-ink/25'
                        : 'border-l border-[#2B2E34]/20'
                      : ''
                  } ${
                    active
                      ? isMidnight
                        ? 'bg-[#C9CBD3] text-[#141417] font-semibold'
                        : isDark
                        ? 'bg-ink text-canvas'
                        : 'bg-[#2B2E34] text-white'
                      : isMidnight
                      ? 'text-[#B8BAC4] hover:text-[#E4E5EA] hover:bg-white/[0.04]'
                      : isDark
                      ? 'text-ink-2 hover:text-ink'
                      : 'text-[#2B2E34] hover:bg-black/[0.03]'
                  }`}
                >
                  {seg.label}
                </button>
              );
            })}
          </div>

          {/* Right: More (•••) + Quick Mode Switch (◎) */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              data-testid="ksb-more-btn"
              onClick={() => setMoreOpen(true)}
              aria-label={
                hasStudyChatUnread || hasUnreadAnnouncements
                  ? '更多题库、筛选与导航菜单（有新消息或未读公告）'
                  : '更多题库、筛选与导航菜单'
              }
              title={
                hasUnreadAnnouncements
                  ? '有未读站长公告'
                  : hasStudyChatUnread
                  ? '自习室有新消息'
                  : '题库、章节筛选、自习室、公告仓与导航'
              }
              className="relative w-9 h-10 flex items-center justify-center text-ink hover:opacity-70 transition-opacity cursor-pointer"
            >
              <MoreHorizontal className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
              {(hasStudyChatUnread || hasUnreadAnnouncements) && (
                <span
                  aria-hidden="true"
                  data-testid="ksb-more-unread-dot"
                  className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-surface"
                />
              )}
            </button>

            <div className="relative" ref={modePopoverRef}>
              <button
                type="button"
                data-testid="ksb-mode-switch-btn"
                onClick={() => setModePopoverOpen((v) => !v)}
                aria-expanded={modePopoverOpen}
                aria-haspopup="menu"
                aria-label="快捷切换界面模式"
                title="切换正常模式或专注模式"
                className="w-9 h-10 flex items-center justify-center text-ink hover:opacity-70 transition-opacity cursor-pointer"
              >
                <Target className="w-[18px] h-[18px]" strokeWidth={1.75} aria-hidden="true" />
              </button>

              {modePopoverOpen && (
                <div
                  role="menu"
                  aria-label="切换刷题界面模式"
                  className="absolute right-0 top-full mt-1.5 z-50 w-48 bg-surface border border-line rounded-xl shadow-xl p-1.5 space-y-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="ksb-switch-normal"
                    onClick={() => {
                      setModePopoverOpen(false);
                      onChangeLayoutMode('normal');
                    }}
                    className="w-full px-3 py-2 text-left text-xs font-medium text-ink hover:bg-subtle rounded-lg flex items-center gap-2 cursor-pointer"
                  >
                    <Sparkles
                      className="w-3.5 h-3.5 text-brand-text shrink-0"
                      aria-hidden="true"
                    />
                    <span>切回正常模式</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="ksb-switch-focus"
                    onClick={() => {
                      setModePopoverOpen(false);
                      onChangeLayoutMode('focus');
                    }}
                    className="w-full px-3 py-2 text-left text-xs font-medium text-ink hover:bg-subtle rounded-lg flex items-center gap-2 cursor-pointer"
                  >
                    <Compass
                      className="w-3.5 h-3.5 text-brand-text shrink-0"
                      aria-hidden="true"
                    />
                    <span>切入专注模式</span>
                  </button>
                  <div className="px-3 py-1.5 text-[11px] text-ink-3 border-t border-line-soft flex items-center justify-between">
                    <span>当前：考试宝模式</span>
                    <Check className={`w-3.5 h-3.5 ${ksbBlueText}`} aria-hidden="true" />
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Active custom session notice (AI temp / weak module session; Wrong-Book mode uses quiet inline progress text) */}
        {customPracticeSession && (
          <div className="px-4 sm:px-6 py-2 bg-subtle/70 border-b border-line-soft flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-ink-2 truncate">
              {customPracticeSession.title}
            </span>
            <button
              type="button"
              onClick={onExitCustomSession}
              className="px-2.5 py-1 rounded-full bg-surface border border-line text-ink-2 hover:text-ink font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              退出专项
            </button>
          </div>
        )}

        {/* Slay / Remove toast */}
        {slayToast && (
          <div
            role="status"
            aria-live="polite"
            data-testid="ksb-toast"
            className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-full bg-ink text-surface text-xs font-medium shadow-lg pointer-events-none"
          >
            {slayToast}
          </div>
        )}

        {/* Main Scrollable Content Area */}
        <div
          className="flex-1 flex flex-col px-4 sm:px-7 pt-3 pb-28"
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
          {!currentQuestion ? (
            drillWrongOnly ? (
              <div
                data-testid="ksb-wrong-empty"
                className="flex-1 flex flex-col items-center justify-center text-center py-16 px-4 space-y-4"
              >
                <p className="text-base font-medium text-ink">
                  {wrongArchiveTab === 'archived'
                    ? '暂无已归档错题'
                    : hasActiveWrongFilter
                    ? '当前筛选下暂无待攻克错题 🎉'
                    : '暂无待攻克错题 🎉'}
                </p>
                <p className="text-xs text-ink-3 max-w-xs leading-relaxed">
                  {wrongArchiveTab === 'archived'
                    ? '可在设置中切回「待攻克」队列继续重练，或返回考试宝继续刷题'
                    : hasActiveWrongFilter
                    ? '可打开左上角设置调整时间、标签、笔记或章节筛选条件'
                    : '错题本已清空！继续刷题遇到错题时会自动收入这里'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <button
                    type="button"
                    data-testid="ksb-wrong-empty-return"
                    onClick={() => onExitWrongDrill?.()}
                    className={`px-4 py-2 text-xs font-medium text-white rounded-full ${ksbBlueBg} hover:opacity-90 cursor-pointer`}
                  >
                    返回考试宝刷题
                  </button>
                  <button
                    type="button"
                    data-testid="ksb-wrong-empty-settings"
                    onClick={() => {
                      setConfirmingReset(false);
                      setConfirmingClearAllWrong(false);
                      setSettingsOpen(true);
                    }}
                    className="px-4 py-2 text-xs font-medium text-ink-2 hover:text-ink bg-elevated border border-line rounded-full transition-colors cursor-pointer"
                  >
                    打开错题设置调整筛选
                  </button>
                </div>
                {hasActiveWrongFilter && onResetWrongFilters && (
                  <button
                    type="button"
                    onClick={onResetWrongFilters}
                    className={`text-xs font-medium hover:underline cursor-pointer ${ksbBlueText}`}
                  >
                    重置全部错题筛选
                  </button>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-16 space-y-4">
                <p className="text-base font-medium text-ink">
                  当前筛选条件下暂无题目
                </p>
                <p className="text-xs text-ink-3">
                  可重置章节或题型筛选，恢复查看本库全部题目
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onSelectChapterFilter('all');
                    onSelectTypeFilter('all');
                  }}
                  className={`px-4 py-2 text-xs font-medium text-white rounded-full ${ksbBlueBg} hover:opacity-90 cursor-pointer`}
                >
                  查看全部题目
                </button>
              </div>
            )
          ) : (
            <>
              {/* 2. Low-Profile Compact Progress & 「斩题」 Row */}
              <div className="flex items-center justify-between gap-3 pb-2.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Flag
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isMidnight
                        ? 'text-[#4F7DF3] fill-[#4F7DF3]'
                        : 'text-[#3B82F6] fill-[#3B82F6]'
                    }`}
                    aria-hidden="true"
                  />
                  <span
                    data-testid="ksb-progress-counter"
                    className="text-[13px] font-normal text-ink-3 tabular-nums shrink-0"
                  >
                    {currentIndex + 1} / {displayedQuestions.length}
                  </span>
                  {drillWrongOnly ? (
                    <span
                      data-testid="ksb-wrong-status-hint"
                      className="text-[12px] text-ink-3/80 truncate"
                    >
                      ·{' '}
                      {wrongArchiveTab === 'archived'
                        ? '已归档错题'
                        : wrongClearThreshold <= 0
                        ? '错题本 · 仅手动移除'
                        : `错题本 · 已对 ${currentProgress?.wrongClearStreak ?? 0}/${wrongClearThreshold} 次`}
                    </span>
                  ) : (
                    currentChapterShort && (
                      <span className="text-[12px] text-ink-3/75 truncate">
                        · {currentChapterShort}
                      </span>
                    )
                  )}
                </div>

                <button
                  type="button"
                  data-testid="ksb-slay-btn"
                  onClick={triggerSlay}
                  title={
                    drillWrongOnly
                      ? '标记已掌握并直接移出错题本'
                      : '标记本题已掌握并跳至下一题'
                  }
                  className={`inline-flex items-center justify-center rounded-full border-0 px-3 py-1 text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isMidnight
                      ? 'bg-[#1E273B] text-[#8FB2FF] hover:bg-[#26324B]'
                      : isDark
                      ? 'bg-[#1D3557]/80 text-[#60A5FA] hover:bg-[#1D3557]'
                      : 'bg-[#EFF6FF] text-[#3B82F6] hover:bg-[#DBEAFE]'
                  }`}
                >
                  斩题
                </button>
              </div>

              {/* Animated Question Body Wrapper */}
              <div
                key={transitionKey}
                style={transitionStyle}
                className={`will-change-transform ${transitionClassName}`}
              >
                {/* 3. Frameless Question Stem with Inline Blue Type Badge */}
                <div className="space-y-1.5">
                  <h1
                    data-testid="ksb-stem-text"
                    style={stemTextStyle}
                    className={`font-normal whitespace-pre-line break-words [text-wrap:normal] ${ksbBodyInk}`}
                  >
                    <span
                      className={`inline-block align-middle mr-2 px-1.5 py-[2px] rounded-[4px] ${ksbBlueBg} text-white text-[12px] font-medium leading-snug -translate-y-[1px]`}
                    >
                      {getShortTypeBadgeLabel(currentQuestion.type)}
                    </span>
                    <span>
                      {formatStemForDisplay(
                        currentQuestion.stem,
                        currentQuestion.type
                      )}
                    </span>
                  </h1>
                  {currentQuestion.type === 'multiple' &&
                    studyMode === 'quiz' &&
                    !submitted && (
                      <p className="text-xs text-ink-3">
                        本题为多选题，选择所有正确选项后点击下方按钮提交。
                      </p>
                    )}
                </div>

                {/* Flashcard Mode */}
                {studyMode === 'flashcard' ? (
                  <div className="mt-4 space-y-4">
                    {!(isStateBoundToCurrent && flashcardFlipped) ? (
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          if (isSwipeClickBlocked()) return;
                          playCardFlip();
                          onSetFlashcardFlipped(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            playCardFlip();
                            onSetFlashcardFlipped(true);
                          }
                        }}
                        className="rounded-2xl bg-subtle/50 border border-line-soft p-5 space-y-4 cursor-pointer text-left hover:border-line transition-colors"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className={`font-semibold ${ksbBlueText}`}>
                            闪卡正面 · 主动回忆
                          </span>
                          <span className="text-ink-3">点击或按空格翻面</span>
                        </div>

                        {currentQuestion.options && (
                          <div className="space-y-2.5">
                            {isCurrentMatching && (
                              <p className="text-xs font-medium text-ink-3">
                                共用备选答案（可重复选用）
                              </p>
                            )}
                            <ul className="space-y-2">
                              {currentQuestion.options.map((opt) => (
                                <li
                                  key={`${currentQuestion.id}_ksb_fc_${opt.key}`}
                                  className={`flex items-start gap-3 ${ksbBodyInk}`}
                                >
                                  <span
                                    className={`w-7 h-7 rounded-full text-[13px] font-normal flex items-center justify-center shrink-0 mt-0.5 ${ksbUnselectedCircle}`}
                                  >
                                    {opt.key}
                                  </span>
                                  <span
                                    style={optionTextStyle}
                                    className="pt-0.5 font-normal break-words [text-wrap:normal]"
                                  >
                                    {opt.text}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {isCurrentMatching && matchingSubs.length > 0 && (
                          <div className="space-y-2 pt-2 border-t border-line-soft">
                            {matchingSubs.map((sq, idx) => (
                              <p
                                key={sq.id}
                                style={stemTextStyle}
                                className={`font-normal break-words [text-wrap:normal] ${ksbBodyInk}`}
                              >
                                <span
                                  className={`font-mono font-medium mr-1.5 ${ksbBlueText}`}
                                >
                                  ({idx + 1})
                                </span>
                                {formatStemForDisplay(sq.stem, 'matching')}
                              </p>
                            ))}
                          </div>
                        )}

                        <div className="pt-2 flex justify-center">
                          <span
                            className={`inline-flex items-center gap-1.5 px-5 py-2 text-xs font-medium text-white rounded-full ${ksbBlueBg}`}
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            点击翻转查看解析
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-2xl bg-subtle/50 border border-line-soft p-5 space-y-4 practice-explanation-enter">
                        <div className="flex items-center justify-between pb-2.5 border-b border-line-soft">
                          <span className={`text-xs font-semibold ${ksbGreenText}`}>
                            闪卡背面 · 标准答案与解析
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (isSwipeClickBlocked()) return;
                              playCardFlip();
                              onSetFlashcardFlipped(false);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line rounded-full cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            翻回正面
                          </button>
                        </div>

                        <div className="text-sm font-medium">
                          <span className="text-ink-2 mr-1.5">正确答案</span>
                          <span className={`font-semibold ${ksbGreenText}`}>
                            {currentQuestion.answerSummary}
                          </span>
                        </div>

                        {isCurrentMatching && matchingSubs.length > 0 && (
                          <div className="space-y-2">
                            {matchingSubs.map((sq, idx) => (
                              <div
                                key={sq.id}
                                className="p-2.5 rounded-xl bg-surface text-xs space-y-1"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="text-ink">
                                    ({idx + 1}) {formatStemForDisplay(sq.stem, 'matching')}
                                  </span>
                                  <span
                                    className={`font-mono font-bold shrink-0 ${ksbGreenText}`}
                                  >
                                    {sq.answer}
                                  </span>
                                </div>
                                {sq.explanation && (
                                  <p className="text-ink-3">{sq.explanation}</p>
                                )}
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="text-sm text-ink-2 whitespace-pre-line leading-7">
                          {currentQuestion.explanation}
                        </div>

                        {currentQuestion.keyPoint && (
                          <p className="text-xs text-ink-3 pt-2 border-t border-line-soft">
                            <span className="font-semibold text-ink">
                              核心考点：
                            </span>
                            {currentQuestion.keyPoint}
                          </p>
                        )}

                        {bankId && (
                          <QuestionNoteCard
                            bankId={bankId}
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
                    {/* Single & Multiple Choice: Compact Frameless Soft-Shadow Circle-Letter Option List */}
                    {!isCurrentMatching && currentQuestion.options && (
                      <div
                        key={`${bankId ?? 'bank'}_${currentQuestion.id}_ksb_opts`}
                        role="group"
                        aria-label="选项列表"
                        className="mt-4 space-y-1.5"
                      >
                        {currentQuestion.options.map((opt) => {
                          const isCorrectOpt =
                            currentQuestion.correctAnswers.includes(opt.key);
                          const isSelected = selectedKeys.includes(opt.key);
                          const reveal = canRevealCurrentAnswer;

                          let circleClass = ksbUnselectedCircle;
                          let textClass = ksbBodyInk;
                          let circleContent: 'key' | 'check' | 'x' = 'key';

                          if (reveal) {
                            if (isCorrectOpt) {
                              circleClass = `${ksbGreenSolid} text-white shadow-[0_1px_4px_rgba(16,185,129,0.28)]`;
                              textClass = ksbGreenText;
                              circleContent = 'check';
                            } else if (isSelected && !isCorrectOpt) {
                              circleClass = `${ksbRedSolid} text-white shadow-[0_1px_4px_rgba(225,85,102,0.28)]`;
                              textClass = ksbRedText;
                              circleContent = 'x';
                            } else {
                              circleClass = ksbRevealedUnselectedCircle;
                              textClass = ksbBodyInk;
                            }
                          } else if (isSelected) {
                            circleClass = `${ksbBlueBg} text-white shadow-[0_1px_4px_rgba(79,125,243,0.28)]`;
                            textClass = ksbBlueText;
                          }

                          const animClass =
                            freshAnswerNonce > 0 && submitted
                              ? isCorrectOpt && (lastResult === true || isSelected)
                                ? 'option-correct-sweep'
                                : isSelected && !isCorrectOpt
                                ? 'option-wrong-shake'
                                : ''
                              : '';

                          return (
                            <button
                              key={`${bankId ?? 'bank'}_${currentQuestion.id}_ksb_${opt.key}_${freshAnswerNonce}`}
                              type="button"
                              data-practice-option="true"
                              data-option-key={opt.key}
                              data-testid={`ksb-opt-${opt.key}`}
                              disabled={reveal}
                              onClick={() => onSelectOption(opt.key, 'click')}
                              aria-pressed={isSelected}
                              className={`w-full min-h-[44px] py-2.5 px-1.5 -mx-1.5 rounded-xl text-left flex items-start gap-3 transition-colors touch-pan-y select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                                reveal
                                  ? 'cursor-default'
                                  : 'cursor-pointer hover:bg-subtle/45 active:bg-subtle/80'
                              } ${animClass}`}
                            >
                              <span
                                className={`w-7 h-7 rounded-full text-[13px] font-normal flex items-center justify-center shrink-0 mt-[1px] transition-colors ${circleClass}`}
                              >
                                {circleContent === 'check' ? (
                                  <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                                ) : circleContent === 'x' ? (
                                  <X className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                                ) : (
                                  opt.key
                                )}
                              </span>
                              <span
                                data-testid="ksb-option-text"
                                style={optionTextStyle}
                                className={`flex-1 min-w-0 pt-[2px] font-normal break-words [text-wrap:normal] ${textClass}`}
                              >
                                {opt.text}
                              </span>
                            </button>
                          );
                        })}

                        {currentQuestion.type === 'multiple' &&
                          studyMode === 'quiz' &&
                          !submitted && (
                            <div className="pt-2.5">
                              <button
                                type="button"
                                disabled={selectedKeys.length === 0}
                                onClick={onSubmitMultiple}
                                className={`w-full h-10 text-sm font-medium text-white rounded-full transition-opacity disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${ksbBlueBg} hover:opacity-90`}
                              >
                                提交多选答案（已选 {selectedKeys.length} 项）
                              </button>
                            </div>
                          )}
                      </div>
                    )}

                    {/* B1 Matching (配伍题): Soft Shared Options Bar + Frameless Sub-Questions */}
                    {isCurrentMatching &&
                      currentQuestion.options &&
                      matchingSubs.length > 0 && (
                        <div
                          data-testid="practice-matching-workspace"
                          className="mt-4 space-y-5"
                        >
                          <div className="rounded-2xl bg-subtle/65 px-4 py-3.5 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                              <span className={`font-semibold ${ksbBlueText}`}>
                                共用备选答案（B1 配伍题）
                              </span>
                              <span className="text-ink-3">
                                可重复选用或不被选用
                              </span>
                            </div>
                            <div className="space-y-2">
                              {currentQuestion.options.map((opt) => (
                                <div
                                  key={opt.key}
                                  className="flex items-start gap-2.5 text-ink"
                                >
                                  <span
                                    className={`w-6 h-6 rounded-full text-xs font-mono font-bold flex items-center justify-center shrink-0 mt-0.5 bg-surface border border-line ${ksbBlueText}`}
                                  >
                                    {opt.key}
                                  </span>
                                  <span
                                    style={optionTextStyle}
                                    className="flex-1 min-w-0 break-words"
                                  >
                                    {opt.text}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div
                            className="divide-y divide-line-soft"
                            role="group"
                            aria-label="配伍小题列表"
                          >
                            {matchingSubs.map((sq, subIdx) => {
                              const picked = (selectedKeys[subIdx] ?? '')
                                .trim()
                                .toUpperCase();
                              const expectedKey = sq.answer.trim().toUpperCase();
                              const reveal = canRevealCurrentAnswer;
                              const isSubCorrect =
                                matchingGrade?.perSub[subIdx] ??
                                (Boolean(expectedKey) && picked === expectedKey);

                              return (
                                <div
                                  key={sq.id}
                                  data-testid={`matching-sub-${subIdx}`}
                                  className="py-4 first:pt-1 space-y-3"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                      <p
                                        style={stemTextStyle}
                                        className={`font-normal flex-1 min-w-0 break-words [text-wrap:normal] ${ksbBodyInk}`}
                                      >
                                        <span
                                          className={`font-mono font-medium mr-1.5 ${ksbBlueText}`}
                                        >
                                          ({subIdx + 1})
                                        </span>
                                        {formatStemForDisplay(sq.stem, 'matching')}
                                      </p>
                                    {reveal && (
                                      <span
                                        className={`inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0 mt-1 ${
                                          studyMode === 'recite' || isSubCorrect
                                            ? ksbGreenText
                                            : ksbRedText
                                        }`}
                                      >
                                        {studyMode === 'recite'
                                          ? `答案 ${expectedKey}`
                                          : isSubCorrect
                                          ? `✓ ${expectedKey}`
                                          : `✕ 选${picked || '空'} / 正解${expectedKey}`}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2.5">
                                    {currentQuestion.options!.map((opt) => {
                                      const isOptSelected = picked === opt.key;
                                      const isOptCorrect =
                                        expectedKey === opt.key;
                                      let btnCls = isMidnight
                                        ? 'bg-[#25252B] border-[#34343E] text-[#C8CAD2] hover:border-[#4F7DF3]'
                                        : isDark
                                        ? 'bg-elevated border-line text-ink-2 hover:border-[#3B82F6]'
                                        : 'bg-white border-slate-200 text-slate-700 hover:border-[#2563EB] shadow-2xs';
                                      if (reveal) {
                                        if (isOptCorrect) {
                                          btnCls =
                                            'bg-[#10B981] border-[#10B981] text-white font-bold';
                                        } else if (
                                          isOptSelected &&
                                          !isOptCorrect
                                        ) {
                                          btnCls = isMidnight
                                            ? 'bg-[#E15566] border-[#E15566] text-white font-bold'
                                            : 'bg-[#EF4444] border-[#EF4444] text-white font-bold';
                                        } else {
                                          btnCls =
                                            'bg-subtle/60 border-line-soft text-ink-3 opacity-60';
                                        }
                                      } else if (isOptSelected) {
                                        btnCls = `${ksbBlueBg} border-transparent text-white font-bold`;
                                      }
                                      return (
                                        <button
                                          key={opt.key}
                                          type="button"
                                          disabled={reveal}
                                          aria-pressed={isOptSelected}
                                          data-testid={`matching-sub-${subIdx}-opt-${opt.key}`}
                                          onClick={() =>
                                            onSelectMatchingOption(
                                              subIdx,
                                              opt.key
                                            )
                                          }
                                          className={`w-9 h-9 rounded-full border font-mono text-xs font-semibold flex items-center justify-center transition-colors ${
                                            reveal
                                              ? 'cursor-default'
                                              : 'cursor-pointer'
                                          } ${btnCls}`}
                                        >
                                          {opt.key}
                                        </button>
                                      );
                                    })}
                                  </div>

                                  {reveal && sq.explanation && (
                                    <p className="text-xs text-ink-3 leading-relaxed">
                                      小题解析：{sq.explanation}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {studyMode === 'quiz' && !submitted && (
                            <button
                              type="button"
                              data-testid="matching-submit-btn"
                              disabled={
                                matchingSubs.filter((_, i) =>
                                  Boolean((selectedKeys[i] ?? '').trim())
                                ).length < matchingSubs.length
                              }
                              onClick={onSubmitMatching}
                              className={`w-full h-11 text-sm font-semibold text-white rounded-full transition-opacity disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${ksbBlueBg} hover:opacity-90`}
                            >
                              提交配伍题答案（已选{' '}
                              {
                                matchingSubs.filter((_, i) =>
                                  Boolean((selectedKeys[i] ?? '').trim())
                                ).length
                              }
                              /{matchingSubs.length} 小题）
                            </button>
                          )}
                        </div>
                      )}

                    {/* Fill-in-the-Blank */}
                    {isCurrentFillBlank && expectedBlanks.length > 0 && (
                      <div className="mt-4 space-y-3.5" role="group" aria-label="填空作答区">
                        {expectedBlanks.map((accepted, idx) => {
                          const value = selectedKeys[idx] ?? '';
                          const isBlankCorrect = fillGrade?.perBlank[idx];

                          if (studyMode === 'recite') {
                            return (
                              <div
                                key={idx}
                                className="flex items-center gap-3 py-2.5 border-b border-line-soft"
                              >
                                <span className="text-xs font-mono font-semibold text-ink-3 shrink-0">
                                  空 {idx + 1}
                                </span>
                                <span
                                  style={optionTextStyle}
                                  className={`font-semibold ${ksbGreenText}`}
                                >
                                  {accepted.join(' / ')}
                                </span>
                              </div>
                            );
                          }

                          return (
                            <div key={`${currentQuestion.id}_ksb_blank_${idx}`} className="space-y-1">
                              <div className="flex items-center gap-3">
                                <label
                                  htmlFor={`ksb-blank-${idx}`}
                                  className="text-xs font-mono font-semibold text-ink-3 shrink-0 w-12"
                                >
                                  第{idx + 1}空
                                </label>
                                <div className="relative flex-1">
                                  <input
                                    id={`ksb-blank-${idx}`}
                                    type="text"
                                    value={value}
                                    disabled={submitted}
                                    onChange={(e) =>
                                      onChangeFillBlank(idx, e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (
                                        e.key === 'Enter' &&
                                        !submitted &&
                                        idx === expectedBlanks.length - 1
                                      ) {
                                        e.preventDefault();
                                        onSubmitFillBlank();
                                      }
                                    }}
                                    placeholder={`请输入第 ${idx + 1} 空答案`}
                                    style={optionTextStyle}
                                    className={`w-full py-2.5 px-3.5 pr-16 rounded-xl border bg-subtle/40 focus:bg-surface focus:outline-none transition-colors ${
                                      submitted && fillGrade
                                        ? isBlankCorrect
                                          ? 'border-[#10B981] text-ink'
                                          : isMidnight
                                          ? 'border-[#E15566] text-ink'
                                          : 'border-[#EF4444] text-ink'
                                        : 'border-line focus:border-brand text-ink'
                                    }`}
                                  />
                                  {submitted && fillGrade && (
                                    <span
                                      className={`absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold ${
                                        isBlankCorrect ? ksbGreenText : ksbRedText
                                      }`}
                                    >
                                      {isBlankCorrect ? '✓ 正确' : '✕ 错误'}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {submitted && fillGrade && !isBlankCorrect && (
                                <p className={`text-xs pl-15 ${ksbGreenText}`}>
                                  参考答案：{accepted.join(' / ')}
                                </p>
                              )}
                            </div>
                          );
                        })}

                        {studyMode === 'quiz' && !submitted && (
                          <button
                            type="button"
                            disabled={expectedBlanks.every(
                              (_, idx) => !(selectedKeys[idx] ?? '').trim()
                            )}
                            onClick={onSubmitFillBlank}
                            className={`w-full h-11 text-sm font-semibold text-white rounded-full transition-opacity disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${ksbBlueBg} hover:opacity-90`}
                          >
                            提交填空答案
                          </button>
                        )}
                      </div>
                    )}

                    {/* Subjective (Term / Short / Case) */}
                    {isCurrentSubjective && (
                      <div className="mt-4 space-y-4">
                        <textarea
                          rows={4}
                          value={caseNote}
                          onChange={(e) => onChangeCaseNote(e.target.value)}
                          placeholder="先用自己的话写出核心要点或解题思路，再核对参考答案..."
                          style={optionTextStyle}
                          className="w-full px-4 py-3 text-ink placeholder:text-ink-3 bg-subtle/45 border border-line rounded-2xl focus:bg-surface focus:outline-none focus:border-brand resize-y"
                        />

                        {studyMode === 'quiz' && !caseAnswerRevealed && (
                          <button
                            type="button"
                            onClick={onRevealCaseAnswer}
                            className={`w-full h-11 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white rounded-full ${ksbBlueBg} hover:opacity-90 cursor-pointer`}
                          >
                            <Eye className="w-4 h-4" aria-hidden="true" />
                            查看标准答案与解析
                          </button>
                        )}

                        {studyMode === 'quiz' &&
                          caseAnswerRevealed &&
                          !submitted && (
                            <div className="space-y-2">
                              <div className="grid grid-cols-2 gap-3">
                                <button
                                  type="button"
                                  disabled={caseNote.trim().length < 4}
                                  onClick={() => onCaseSelfAssess(true)}
                                  className="h-10 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold text-white bg-[#10B981] hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed rounded-full cursor-pointer"
                                >
                                  <Check className="w-4 h-4" aria-hidden="true" />
                                  已掌握
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onCaseSelfAssess(false)}
                                  className={`h-10 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold ${ksbRedText} bg-err-bg border border-err-border hover:opacity-90 rounded-full cursor-pointer`}
                                >
                                  <X className="w-4 h-4" aria-hidden="true" />
                                  未掌握（记错题）
                                </button>
                              </div>
                              {caseNote.trim().length < 4 && (
                                <p className="text-[11px] text-ink-3 text-center">
                                  输入至少 4 字要点后可标记为已掌握
                                </p>
                              )}
                            </div>
                          )}
                      </div>
                    )}
                  </>
                )}

                {/* 4. Frameless Answer Check + Full-Bleed Divider Band + 「试题详解」 + 「我的防坑笔记」 */}
                {showExplanation && (
                  <section
                    key={`${bankId ?? 'bank'}_${currentQuestion.id}_ksb_exp`}
                    aria-label="试题详解与防坑笔记"
                    className="mt-5 practice-explanation-enter"
                  >
                    {/* Frameless Two-Line Answer Comparison */}
                    <div
                      data-testid="ksb-answer-compare"
                      className="space-y-1.5"
                    >
                      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[15px]">
                        <span>
                          <span className="text-ink-2 mr-1.5">正确答案</span>
                          <span className={`font-semibold ${ksbGreenText}`}>
                            {(currentQuestion.type === 'single' ||
                              currentQuestion.type === 'multiple') &&
                            currentQuestion.correctAnswers.length > 0
                              ? [...currentQuestion.correctAnswers]
                                  .sort()
                                  .join('')
                              : currentQuestion.answerSummary}
                          </span>
                        </span>
                        {userSelectionText && (
                          <span>
                            <span className="text-ink-2 mr-1.5">您选择</span>
                            <span
                              className={`font-semibold ${
                                lastResult === true ? ksbGreenText : ksbRedText
                              }`}
                            >
                              {userSelectionText}
                            </span>
                          </span>
                        )}
                        {autoNextPending && (
                          <span className="text-xs text-ink-3 ml-auto">
                            即将自动下题…
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-3 tabular-nums">
                        <span>本人作答：{personalAttemptCount}次</span>
                        <span>
                          正确率：{personalAccuracyStr ?? '暂无记录'}
                        </span>
                      </div>
                    </div>

                    {/* Full-Bleed 8px Gray Section Divider Band */}
                    <div
                      aria-hidden="true"
                      className={`h-2 -mx-4 sm:-mx-7 my-5 ${
                        isMidnight
                          ? 'bg-[#101013]'
                          : isDark
                          ? 'bg-canvas'
                          : 'bg-[#F5F6F8]'
                      }`}
                    />

                    {/* Centered Divider: — 试题详解 — + Right-Aligned 纠错 */}
                    <div className="relative flex items-center justify-center mb-3.5">
                      <div className="flex items-center gap-3 w-full">
                        <span className="h-px flex-1 bg-line-soft" />
                        <span className="text-[13px] font-medium text-ink-3 tracking-wide shrink-0">
                          试题详解
                        </span>
                        <span className="h-px flex-1 bg-line-soft" />
                      </div>
                      <button
                        type="button"
                        data-testid="ksb-repair-btn"
                        onClick={onOpenRepairModal}
                        className={`absolute right-0 inline-flex items-center gap-1 pl-2.5 ${ksbSurfaceBg} text-[12px] font-normal text-ink-3 hover:text-ink cursor-pointer`}
                      >
                        <AlertCircle className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>纠错</span>
                      </button>
                    </div>

                    {/* Explanation Body + Core Keypoint & Pitfall */}
                    <div className="space-y-3">
                      <p className="text-[14.5px] text-ink-2 leading-7 whitespace-pre-line break-words [text-wrap:normal]">
                        {currentQuestion.explanation}
                      </p>

                      {(currentQuestion.keyPoint || currentQuestion.pitfall) && (
                        <div className="space-y-1.5 pt-1 text-[13px]">
                          {currentQuestion.keyPoint && (
                            <div className="text-ink-2 leading-relaxed">
                              <span className="font-medium text-ink">
                                核心考点：
                              </span>
                              <span>{currentQuestion.keyPoint}</span>
                            </div>
                          )}
                          {currentQuestion.pitfall && (
                            <div className="text-ink-2 leading-relaxed">
                              <span className="font-medium text-star-text">
                                易错提示：
                              </span>
                              <span>{currentQuestion.pitfall}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Right-Edge Slim Docked AI Deep Analysis Tab (flush right, never obscures text) */}
                      {onAskAiCurrent && (
                        <div className="flex justify-end -mr-4 sm:-mr-7 pt-1">
                          <button
                            type="button"
                            data-testid="ksb-ai-deep-btn"
                            onClick={onAskAiCurrent}
                            className={`inline-flex items-center gap-1 h-8 pl-3 pr-2.5 rounded-l-full border border-r-0 text-[12px] font-medium shadow-[0_2px_8px_rgba(15,23,42,0.16)] transition-transform active:scale-95 cursor-pointer ${
                              isMidnight
                                ? 'bg-[#1E273B] border-[#364766] text-[#8FB2FF] hover:bg-[#253149]'
                                : isDark
                                ? 'bg-[#1D3557]/90 border-[#3B82F6]/45 text-[#93C5FD] hover:bg-[#1D3557]'
                                : 'bg-[#EFF6FF] border-[#BFDBFE] text-[#2563EB] hover:bg-[#DBEAFE]'
                            }`}
                          >
                            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>AI深度解析</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* My Pitfall Notes Area */}
                    {bankId && (
                      <div className="mt-5 pt-4 border-t border-line-soft space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="text-[14px] font-medium text-ink">
                            我的防坑笔记
                          </h2>
                          <button
                            type="button"
                            data-testid="ksb-write-note-btn"
                            onClick={() => setNoteEditNonce((n) => n + 1)}
                            className={`inline-flex items-center gap-1 rounded-full border px-3 py-0.5 text-xs font-medium transition-colors cursor-pointer ${
                              isMidnight
                                ? 'border-[#364766] text-[#8FB2FF] hover:bg-[#1E273B]'
                                : isDark
                                ? 'border-[#60A5FA] text-[#60A5FA] hover:bg-[#1D3557]/50'
                                : 'border-[#3B82F6] text-[#3B82F6] hover:bg-[#EFF6FF]'
                            }`}
                          >
                            <PenLine className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                            <span>写笔记</span>
                          </button>
                        </div>
                        <QuestionNoteCard
                          bankId={bankId}
                          questionId={currentQuestion.id}
                          variant="kaoshibao"
                          externalEditNonce={noteEditNonce}
                          onShareNoteToChat={
                            onShareNoteToChat
                              ? (content) => onShareNoteToChat(currentQuestion, content)
                              : undefined
                          }
                        />
                      </div>
                    )}
                  </section>
                )}
              </div>

              {/* Quiet Text-Only Navigation Footer (unobtrusive at the very bottom; swipe & ←/→ work anywhere) */}
              <div className="mt-8 pt-3 flex items-center justify-between gap-3 text-[12px] text-ink-3">
                <button
                  type="button"
                  data-practice-nav="true"
                  data-testid="ksb-prev-btn"
                  onClick={onGoPrev}
                  disabled={currentIndex === 0}
                  className="inline-flex items-center gap-0.5 py-1.5 px-1 text-ink-3 hover:text-ink disabled:opacity-30 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>上一题</span>
                </button>

                {submitted ? (
                  <button
                    type="button"
                    data-practice-nav="true"
                    data-testid="ksb-redo-btn"
                    onClick={onRedoCurrent}
                    className="inline-flex items-center gap-1 py-1.5 px-2 text-ink-3 hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                    <span>重做本题</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-ink-3/65 select-none">
                    左右滑或 ←/→ 切题
                  </span>
                )}

                <button
                  type="button"
                  data-practice-nav="true"
                  data-testid="ksb-next-btn"
                  onClick={onGoNext}
                  disabled={currentIndex >= displayedQuestions.length - 1}
                  className="inline-flex items-center gap-0.5 py-1.5 px-1 text-ink-3 hover:text-ink disabled:opacity-30 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>下一题</span>
                  <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            </>
          )}
        </div>

        {/* 5. Fixed Bottom Kaoshibao Action Bar (54px + safe-area, strictly 2-row centered) */}
        <nav
          aria-label="考试宝底部快捷操作栏"
          data-testid="ksb-bottom-bar"
          className="fixed bottom-0 left-0 right-0 z-30 pointer-events-none"
        >
          <div
            className={`max-w-2xl mx-auto pointer-events-auto ${ksbChromeBg} border-t ${ksbChromeBorder} sm:border-x px-3.5 sm:px-6 pb-[env(safe-area-inset-bottom)]`}
          >
            <div className="h-[54px] flex items-center">
              {/* Leftmost: Slim Emerald Share Capsule */}
              <button
                type="button"
                data-testid="ksb-share-btn"
                disabled={!currentQuestion || !onShareQuestionToChat}
                onClick={() => {
                  if (currentQuestion && onShareQuestionToChat) {
                    onShareQuestionToChat(currentQuestion);
                  }
                }}
                className={`inline-flex items-center justify-center gap-1.5 h-8 rounded-full bg-[#16C68C] hover:opacity-95 disabled:opacity-45 text-white text-[13px] font-medium transition-opacity whitespace-nowrap shrink-0 cursor-pointer ${
                  drillWrongOnly ? 'px-3 sm:px-4' : 'px-4'
                }`}
              >
                <MessageCircle className="w-3.5 h-3.5" strokeWidth={2} aria-hidden="true" />
                <span>分享</span>
              </button>

              {/* Right Items (4 in normal Kaoshibao, 5 with Remove in Wrong-Book mode): Strictly 2-Row Centered Alignment */}
              <div
                className={`flex items-center justify-around flex-1 ${
                  drillWrongOnly ? 'ml-1.5 sm:ml-3' : 'ml-3'
                }`}
              >
                {/* 1. Bookmark */}
                <button
                  type="button"
                  data-testid="ksb-bookmark-btn"
                  disabled={!currentQuestion}
                  onClick={() => {
                    if (currentQuestion) onToggleBookmark(currentQuestion.id);
                  }}
                  aria-pressed={isBookmarked}
                  className="flex flex-col items-center justify-center min-w-[38px] sm:min-w-[44px] py-1 disabled:opacity-40 transition-opacity hover:opacity-80 cursor-pointer"
                >
                  <span className="h-5 flex items-center justify-center">
                    <Star
                      className={`w-[18px] h-[18px] ${
                        isBookmarked
                          ? 'text-amber-500 fill-amber-400'
                          : 'text-ink-2'
                      }`}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </span>
                  <span
                    className={`text-[11px] leading-none mt-1 ${
                      isBookmarked ? 'text-amber-600 font-medium' : 'text-ink-3'
                    }`}
                  >
                    {isBookmarked ? '已藏' : '收藏'}
                  </span>
                </button>

                {/* 2 (Wrong-Book Mode Only): Direct Remove from Wrong Book */}
                {drillWrongOnly && onRemoveCurrentWrong && (
                  <button
                    type="button"
                    data-testid="ksb-remove-wrong-btn"
                    disabled={!currentQuestion}
                    onClick={triggerRemoveCurrentWrong}
                    title="直接将本题移出错题本"
                    className="flex flex-col items-center justify-center min-w-[38px] sm:min-w-[44px] py-1 disabled:opacity-40 transition-opacity hover:opacity-80 cursor-pointer"
                  >
                    <span className="h-5 flex items-center justify-center">
                      <Trash2
                        className="w-[17px] h-[17px] text-ink-2"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </span>
                    <span className="text-[11px] leading-none mt-1 text-ink-3">
                      移除
                    </span>
                  </button>
                )}

                {/* 3. Queue Correct Count */}
                <div
                  data-testid="ksb-queue-correct"
                  className="flex flex-col items-center justify-center min-w-[34px] sm:min-w-[40px] py-1"
                  title={
                    drillWrongOnly
                      ? `本轮错题重练答对 ${queueCorrectCount} 题`
                      : `当前队列答对 ${queueCorrectCount} 题`
                  }
                >
                  <span className="h-5 flex items-center justify-center">
                    <span
                      className={`w-[18px] h-[18px] rounded-full ${ksbGreenSolid} text-white inline-flex items-center justify-center`}
                    >
                      <Check className="w-3 h-3 stroke-[2.75]" aria-hidden="true" />
                    </span>
                  </span>
                  <span className="text-[12px] leading-none mt-1 text-ink tabular-nums">
                    {queueCorrectCount}
                  </span>
                </div>

                {/* 4. Queue Wrong Count */}
                <div
                  data-testid="ksb-queue-wrong"
                  className="flex flex-col items-center justify-center min-w-[34px] sm:min-w-[40px] py-1"
                  title={
                    drillWrongOnly
                      ? `本轮错题重练答错 ${queueWrongCount} 题`
                      : `当前队列答错 ${queueWrongCount} 题`
                  }
                >
                  <span className="h-5 flex items-center justify-center">
                    <span
                      className={`w-[18px] h-[18px] rounded-full ${ksbRedSolid} text-white inline-flex items-center justify-center`}
                    >
                      <X className="w-3 h-3 stroke-[2.75]" aria-hidden="true" />
                    </span>
                  </span>
                  <span className="text-[12px] leading-none mt-1 text-ink tabular-nums">
                    {queueWrongCount}
                  </span>
                </div>

                {/* 5. Practiced / Queue Total -> Answer Sheet Trigger */}
                <button
                  type="button"
                  data-testid="ksb-answer-sheet-btn"
                  onClick={() => setSheetOpen(true)}
                  className="flex flex-col items-center justify-center min-w-[46px] sm:min-w-[52px] py-1 transition-opacity hover:opacity-80 cursor-pointer"
                >
                  <span className="h-5 flex items-center justify-center text-[13px] font-medium text-ink tabular-nums leading-none">
                    {queueDoneCount}/{displayedQuestions.length}
                  </span>
                  <span className="text-[11px] leading-none mt-1 text-ink-3">
                    已做题
                  </span>
                </button>
              </div>
            </div>
          </div>
        </nav>
      </div>

      {/* Bottom Sheet 1: Kaoshibao Settings Panel (⚙️) */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="考试宝模式刷题设置"
          data-testid="ksb-settings-sheet"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md max-h-[86dvh] ${ksbChromeBg} border-t sm:border ${ksbSheetBorder} rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden`}
          >
            <div
              className={`relative z-10 ${ksbChromeBg} px-5 py-3.5 border-b ${ksbChromeBorder} flex items-center justify-between shrink-0`}
            >
              <span className="text-sm font-bold text-ink">
                {drillWrongOnly ? '错题本规则与刷题设置' : '刷题设置'}
              </span>
              <button
                type="button"
                aria-label="关闭刷题设置"
                onClick={() => setSettingsOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-ink-3 hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pt-5 pb-6 space-y-5">
              {/* Pinned Wrong-Book Rules, Filters & Batch Actions (Visible in Kaoshibao Wrong-Book Mode) */}
              {drillWrongOnly && (
                <div
                  data-testid="ksb-wrong-settings-section"
                  className="pb-5 border-b border-line-soft space-y-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink-3 leading-snug">
                      错题本规则与筛选
                    </span>
                    {hasActiveWrongFilter && onResetWrongFilters && (
                      <button
                        type="button"
                        onClick={onResetWrongFilters}
                        className={`text-xs font-medium hover:underline cursor-pointer ${ksbBlueText}`}
                      >
                        重置筛选
                      </button>
                    )}
                  </div>

                  {/* 1. Auto-Remove Rule */}
                  {onChangeWrongClearThreshold && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-ink">做对自动移出规则</span>
                        <span className="text-[11px] text-ink-3">
                          {wrongClearThreshold <= 0
                            ? '永不自动移出'
                            : `累计做对 ${wrongClearThreshold} 次移出`}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { val: 1, label: '1次' },
                          { val: 2, label: '2次' },
                          { val: 3, label: '3次(默认)' },
                          { val: 4, label: '4次' },
                          { val: 5, label: '5次' },
                          { val: 0, label: '仅手动移除' },
                        ].map((opt) => {
                          const active = wrongClearThreshold === opt.val;
                          return (
                            <button
                              key={opt.val}
                              type="button"
                              data-testid={`ksb-wrong-threshold-${opt.val}`}
                              onClick={() => onChangeWrongClearThreshold(opt.val)}
                              className={`py-1.5 px-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                                active
                                  ? `${ksbBlueSoft} font-semibold`
                                  : 'bg-elevated border-line text-ink-2 hover:text-ink'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 2. Queue Status Tabs: Active vs Archived */}
                  {onChangeWrongArchiveTab && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-elevated border border-line">
                        <button
                          type="button"
                          data-testid="ksb-wrong-tab-active"
                          onClick={() => onChangeWrongArchiveTab('active')}
                          className={`py-1.5 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                            wrongArchiveTab === 'active'
                              ? `${ksbBlueBg} text-white font-semibold`
                              : 'text-ink-2 hover:text-ink'
                          }`}
                        >
                          待攻克 ({wrongActiveTotalCount})
                        </button>
                        <button
                          type="button"
                          data-testid="ksb-wrong-tab-archived"
                          onClick={() => onChangeWrongArchiveTab('archived')}
                          className={`py-1.5 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer tabular-nums ${
                            wrongArchiveTab === 'archived'
                              ? `${ksbBlueBg} text-white font-semibold`
                              : 'text-ink-2 hover:text-ink'
                          }`}
                        >
                          已归档 ({wrongArchivedTotalCount})
                        </button>
                      </div>

                      {currentQuestion && onToggleArchiveCurrentWrong && (
                        <button
                          type="button"
                          onClick={() => {
                            onToggleArchiveCurrentWrong();
                            showTopToast(
                              currentProgress?.archived
                                ? '已恢复至待攻克错题'
                                : '已归档当前错题'
                            );
                          }}
                          className="w-full py-1.5 px-3 rounded-lg bg-elevated border border-line hover:border-brand-border text-xs font-medium text-ink-2 hover:text-ink flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {currentProgress?.archived
                              ? '将当前题恢复至待攻克'
                              : '将当前题移入已归档'}
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* 3. Time Range + Notes Only + Chapter + Tags + Sort */}
                  <div className="space-y-3">
                    {onChangeWrongTimeRange && (
                      <div className="space-y-1.5">
                        <span className="text-xs font-medium text-ink block">
                          出错时间范围
                        </span>
                        <div className="grid grid-cols-4 gap-1.5">
                          {(
                            [
                              { id: 'all', label: '全部时间' },
                              { id: 'today', label: '今日' },
                              { id: '7d', label: '近7天' },
                              { id: 'earlier', label: '更早' },
                            ] as const
                          ).map((item) => {
                            const active = wrongTimeRange === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => onChangeWrongTimeRange(item.id)}
                                className={`py-1.5 px-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                                  active
                                    ? `${ksbBlueSoft} font-semibold`
                                    : 'bg-elevated border-line text-ink-2 hover:text-ink'
                                }`}
                              >
                                {item.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {onToggleWrongOnlyWithNotes && (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={wrongOnlyWithNotes}
                        onClick={onToggleWrongOnlyWithNotes}
                        className="w-full flex items-center justify-between gap-3 py-1 text-left cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-ink">仅看有笔记</p>
                          <p className="text-[11px] text-ink-3">
                            只刷写过防坑笔记或自评心得的错题
                          </p>
                        </div>
                        <span
                          className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                            wrongOnlyWithNotes ? ksbBlueBg : 'bg-line'
                          }`}
                        >
                          <span
                            className={`w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                              wrongOnlyWithNotes ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </span>
                      </button>
                    )}

                    {onChangeWrongChapterFilter && (
                      <div className="space-y-1.5">
                        <label
                          htmlFor="ksb-wrong-chapter-select"
                          className="text-xs font-medium text-ink block"
                        >
                          按章节筛选错题
                        </label>
                        <select
                          id="ksb-wrong-chapter-select"
                          value={wrongChapterFilter}
                          onChange={(e) =>
                            onChangeWrongChapterFilter(
                              e.target.value as ChapterId | 'all'
                            )
                          }
                          className="w-full h-9 px-3 text-xs font-medium text-ink bg-elevated border border-line rounded-xl focus:outline-none focus:border-brand cursor-pointer"
                        >
                          <option value="all">全部章节</option>
                          {chapters.map((ch) => (
                            <option key={ch.id} value={ch.id}>
                              {ch.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {onChangeWrongTagFilter && wrongTagOptions.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="text-xs font-medium text-ink block">
                          考点标签筛选
                        </span>
                        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                          <button
                            type="button"
                            onClick={() => onChangeWrongTagFilter('all')}
                            className={`px-2.5 py-1 rounded-full border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                              wrongTagFilter === 'all'
                                ? `${ksbBlueBg} border-transparent text-white font-semibold`
                                : 'bg-elevated border-line text-ink-2 hover:text-ink'
                            }`}
                          >
                            全部标签
                          </button>
                          {wrongTagOptions.slice(0, 24).map((item) => {
                            const active = wrongTagFilter === item.tag;
                            return (
                              <button
                                key={item.tag}
                                type="button"
                                onClick={() => onChangeWrongTagFilter(item.tag)}
                                className={`px-2.5 py-1 rounded-full border text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                                  active
                                    ? `${ksbBlueBg} border-transparent text-white font-semibold`
                                    : 'bg-elevated border-line text-ink-2 hover:text-ink'
                                }`}
                              >
                                {item.tag} ({item.count})
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {onChangeWrongSortBy && (
                      <div className="space-y-1.5">
                        <span className="text-xs font-medium text-ink block">
                          排序方式
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                          {WRONG_BOOK_SORT_OPTIONS.map((item) => {
                            const active = wrongSortBy === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => onChangeWrongSortBy(item.id)}
                                className={`py-1.5 px-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                                  active
                                    ? `${ksbBlueSoft} font-semibold`
                                    : 'bg-elevated border-line text-ink-2 hover:text-ink'
                                }`}
                              >
                                {item.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 4. Batch Wrong-Book Actions */}
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      {onOpenAiTargetedQuiz && (
                        <button
                          type="button"
                          onClick={() => {
                            setSettingsOpen(false);
                            onOpenAiTargetedQuiz({
                              sourceMode: 'wrong_weak',
                              focusTopic:
                                wrongTagFilter !== 'all'
                                  ? wrongTagFilter
                                  : undefined,
                              focusChapterId:
                                wrongChapterFilter !== 'all'
                                  ? wrongChapterFilter
                                  : undefined,
                            });
                          }}
                          className={`py-2 px-2.5 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${ksbBlueSoft}`}
                        >
                          <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>AI 靶向出题</span>
                        </button>
                      )}

                      {onLaunchWrongTagExam && (
                        <button
                          type="button"
                          disabled={displayedQuestions.length === 0}
                          onClick={() => {
                            const label =
                              wrongTagFilter !== 'all'
                                ? wrongTagFilter
                                : wrongChapterFilter !== 'all'
                                ? chapters.find((c) => c.id === wrongChapterFilter)
                                    ?.shortTitle || '筛选错题'
                                : wrongArchiveTab === 'archived'
                                ? '已归档错题'
                                : '错题本';
                            setSettingsOpen(false);
                            onLaunchWrongTagExam(
                              label,
                              displayedQuestions.map((q) => q.id)
                            );
                          }}
                          className="py-2 px-2.5 rounded-xl bg-elevated border border-line hover:border-brand-border disabled:opacity-40 text-xs font-medium text-ink flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <ClipboardList className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>加入模拟测验</span>
                        </button>
                      )}
                    </div>

                    {onClearAllWrong &&
                      totalAllWrongCount > 0 &&
                      (confirmingClearAllWrong ? (
                        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-err-bg border border-err-border">
                          <span className="text-xs font-medium text-err-text">
                            确认移出全部 {totalAllWrongCount} 道错题？
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setConfirmingClearAllWrong(false)}
                              className="px-2.5 py-1 text-xs rounded-lg bg-surface border border-line text-ink-2 cursor-pointer"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmingClearAllWrong(false);
                                onClearAllWrong();
                                showTopToast('已清空本库错题本');
                              }}
                              className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-err-solid text-white cursor-pointer"
                            >
                              确认移出
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmingClearAllWrong(true)}
                          className="w-full py-2 text-xs font-medium text-err-text bg-err-bg/50 hover:bg-err-bg border border-err-border/70 rounded-xl transition-colors cursor-pointer"
                        >
                          移出所有错题（共 {totalAllWrongCount} 题）
                        </button>
                      ))}

                    {onResetWrongSessionRound && (
                      <div className="space-y-1">
                        <button
                          type="button"
                          data-testid="ksb-wrong-reset-round-btn"
                          onClick={() => {
                            onResetWrongSessionRound();
                            setSettingsOpen(false);
                            showTopToast('已重置本轮错题进度，错题本题目已保留');
                          }}
                          className="w-full py-2 text-xs font-medium text-ink bg-elevated hover:bg-subtle border border-line hover:border-brand-border rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>重置本轮错题进度</span>
                        </button>
                        <p className="text-[11px] text-ink-3 text-center">
                          仅清空本轮重练对错勾选，错题本题目保留
                        </p>
                      </div>
                    )}

                    {onOpenLegacyWrongList && (
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsOpen(false);
                          onOpenLegacyWrongList();
                        }}
                        className="w-full pt-1 text-center text-[11px] text-ink-3 hover:text-ink hover:underline transition-colors cursor-pointer"
                      >
                        切换到传统错题列表管理 →
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Independent Font Size Controls */}
              <div className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-3">字号独立调节</span>
                  {(safeStemSize !== DEFAULT_STEM_FONT_SIZE ||
                    safeOptionSize !== DEFAULT_OPTION_FONT_SIZE) && (
                    <button
                      type="button"
                      onClick={() => {
                        onChangeStemFontSize(DEFAULT_STEM_FONT_SIZE);
                        onChangeOptionFontSize(DEFAULT_OPTION_FONT_SIZE);
                      }}
                      className={`text-xs font-medium hover:underline cursor-pointer ${ksbBlueText}`}
                    >
                      恢复默认字号
                    </button>
                  )}
                </div>

                {/* Stem Font Size */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">题目字号</span>
                    <span className={`font-mono font-bold tabular-nums ${ksbBlueText}`}>
                      {safeStemSize}px
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        onChangeStemFontSize(clampStemFontSize(safeStemSize - 1))
                      }
                      disabled={safeStemSize <= MIN_STEM_FONT_SIZE}
                      aria-label="减小题目字号"
                      className="w-8 h-8 rounded-lg border border-line bg-elevated hover:bg-subtle flex items-center justify-center disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <input
                      type="range"
                      min={MIN_STEM_FONT_SIZE}
                      max={MAX_STEM_FONT_SIZE}
                      step={1}
                      value={safeStemSize}
                      onChange={(e) =>
                        onChangeStemFontSize(
                          clampStemFontSize(Number(e.target.value))
                        )
                      }
                      aria-label="题目字号滑块"
                      className="flex-1 accent-[var(--color-brand)] cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onChangeStemFontSize(clampStemFontSize(safeStemSize + 1))
                      }
                      disabled={safeStemSize >= MAX_STEM_FONT_SIZE}
                      aria-label="增大题目字号"
                      className="w-8 h-8 rounded-lg border border-line bg-elevated hover:bg-subtle flex items-center justify-center disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Option Font Size */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">选项字号</span>
                    <span className={`font-mono font-bold tabular-nums ${ksbBlueText}`}>
                      {safeOptionSize}px
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        onChangeOptionFontSize(
                          clampOptionFontSize(safeOptionSize - 1)
                        )
                      }
                      disabled={safeOptionSize <= MIN_OPTION_FONT_SIZE}
                      aria-label="减小选项字号"
                      className="w-8 h-8 rounded-lg border border-line bg-elevated hover:bg-subtle flex items-center justify-center disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <input
                      type="range"
                      min={MIN_OPTION_FONT_SIZE}
                      max={MAX_OPTION_FONT_SIZE}
                      step={1}
                      value={safeOptionSize}
                      onChange={(e) =>
                        onChangeOptionFontSize(
                          clampOptionFontSize(Number(e.target.value))
                        )
                      }
                      aria-label="选项字号滑块"
                      className="flex-1 accent-[var(--color-brand)] cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onChangeOptionFontSize(
                          clampOptionFontSize(safeOptionSize + 1)
                        )
                      }
                      disabled={safeOptionSize >= MAX_OPTION_FONT_SIZE}
                      aria-label="增大选项字号"
                      className="w-8 h-8 rounded-lg border border-line bg-elevated hover:bg-subtle flex items-center justify-center disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Theme Switcher */}
              <div className="pt-4 border-t border-line-soft space-y-2.5">
                <span className="text-xs font-semibold text-ink-3 block">
                  全局主题风格
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {KSB_THEME_OPTIONS.map((t) => {
                    const active = theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onChangeTheme(t.id)}
                        className={`py-2 px-2.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? `${ksbBlueSoft} font-semibold`
                            : 'bg-elevated border-line text-ink-2 hover:text-ink'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Practice Behavior Toggles */}
              <div className="pt-4 border-t border-line-soft space-y-2.5">
                <span className="text-xs font-semibold text-ink-3 block">
                  刷题习惯与动效
                </span>

                {[
                  {
                    label: '乱序刷题',
                    desc: '随机打乱当前筛选队列出题顺序',
                    checked: shuffleMode,
                    onClick: onToggleShuffle,
                  },
                  {
                    label: '答对自动下一题',
                    desc: '做对后按所选速度自动平滑切至下一题',
                    checked: autoNextOnCorrect,
                    onClick: onToggleAutoNext,
                  },
                  ...(onToggleShowComboAnimation
                    ? [
                        {
                          label: '连击 Combo 动效',
                          desc: '连续答对时展示火焰连击反馈',
                          checked: showComboAnimation,
                          onClick: onToggleShowComboAnimation,
                        },
                      ]
                    : []),
                  ...(onToggleShowAffinityToast
                    ? [
                        {
                          label: '好感度小提示',
                          desc: '答对加好感时在左侧弹出轻提示',
                          checked: showAffinityToast,
                          onClick: onToggleShowAffinityToast,
                        },
                      ]
                    : []),
                  {
                    label: '显示悬浮学伴',
                    desc: '默认关闭保持清爽，可按需在右下角展示',
                    checked: kaoshibaoShowMascot,
                    onClick: onToggleKaoshibaoShowMascot,
                  },
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="switch"
                    aria-checked={item.checked}
                    onClick={item.onClick}
                    className="w-full flex items-center justify-between gap-3 py-2 text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-[13px] font-medium text-ink">
                        {item.label}
                      </p>
                      <p className="text-[11px] text-ink-3">{item.desc}</p>
                    </div>
                    <span
                      className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                        item.checked ? ksbBlueBg : 'bg-line'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                          item.checked ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>
                ))}

                {shuffleMode && onReshuffle && (
                  <div className="flex items-center justify-between gap-3 py-1.5 pl-1 pr-0.5">
                    <span className="text-[11px] text-ink-3">
                      已固定当前乱序序列，退出重进不打乱
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onReshuffle();
                        setSettingsOpen(false);
                      }}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-line bg-elevated hover:border-brand-border text-[11px] font-semibold text-ink cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      <span>重新洗牌</span>
                    </button>
                  </div>
                )}

                {/* 3-Tier Auto-Next Speed Selector */}
                {onChangeAutoNextDelayMs && (
                  <div className="pt-1 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-ink">自动下一题速度</span>
                      <span className="text-[11px] text-ink-3 tabular-nums">
                        {AUTO_NEXT_DELAY_PRESETS[getAutoNextPresetIndex(autoNextDelayMs)].label}
                      </span>
                    </div>
                    <div
                      role="group"
                      aria-label="自动下一题速度档位"
                      data-testid="ksb-autonext-speed"
                      className="grid grid-cols-3 gap-1.5"
                    >
                      {AUTO_NEXT_DELAY_PRESETS.map((preset, idx) => {
                        const active = getAutoNextPresetIndex(autoNextDelayMs) === idx;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => onChangeAutoNextDelayMs(preset.ms)}
                            className={`py-1.5 px-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                              active
                                ? `${ksbBlueSoft} font-semibold`
                                : 'bg-elevated border-line text-ink-2 hover:text-ink'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Sound Settings */}
              <div className="pt-4 border-t border-line-soft space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink-3">刷题音效音量</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateSoundSettings({ enabled: !soundSettings.enabled })
                    }
                    className="inline-flex items-center gap-1 text-ink-2 hover:text-ink cursor-pointer"
                  >
                    {soundSettings.enabled ? (
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {soundSettings.enabled
                        ? `${Math.round(soundSettings.volume * 100)}%`
                        : '已静音'}
                    </span>
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={
                    soundSettings.enabled
                      ? Math.round(soundSettings.volume * 100)
                      : 0
                  }
                  onChange={(e) => {
                    const vol = Number(e.target.value) / 100;
                    updateSoundSettings({
                      enabled: vol > 0,
                      volume: vol > 0 ? vol : soundSettings.volume,
                    });
                  }}
                  aria-label="刷题音效音量"
                  className="w-full accent-[var(--color-brand)] cursor-pointer"
                />
              </div>

              {/* Reset Answer Marks */}
              <div className="pt-4 border-t border-line-soft">
                {confirmingReset ? (
                  <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-err-bg border border-err-border">
                    <span className="text-xs font-medium text-err-text">
                      仅重置本轮答题标记，错题本与收藏不受影响
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmingReset(false)}
                        className="px-2.5 py-1 text-xs rounded-lg bg-surface border border-line text-ink-2 cursor-pointer"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmingReset(false);
                          setSettingsOpen(false);
                          onResetAnswerMarks();
                        }}
                        className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-err-solid text-white cursor-pointer"
                      >
                        确认重置
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmingReset(true)}
                    className="w-full py-2.5 text-xs font-medium text-err-text bg-elevated hover:bg-err-bg border border-line hover:border-err-border rounded-xl transition-colors cursor-pointer"
                  >
                    重置本库答题标记
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sheet 2: More Menu (•••) */}
      {moreOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="更多功能与筛选"
          data-testid="ksb-more-sheet"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setMoreOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-md max-h-[86dvh] ${ksbChromeBg} border-t sm:border ${ksbSheetBorder} rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden`}
          >
            <div
              className={`px-5 py-3.5 border-b ${ksbChromeBorder} flex items-center justify-between shrink-0`}
            >
              <span className="text-sm font-bold text-ink">题库、筛选与快捷导航</span>
              <button
                type="button"
                aria-label="关闭更多菜单"
                onClick={() => setMoreOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-ink-3 hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4 space-y-5">
              {/* Switch Bank */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-ink-3 block">
                  当前题库
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenBankManager();
                  }}
                  className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-elevated border border-line hover:border-brand-border text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FolderKanban
                      className={`w-4 h-4 shrink-0 ${ksbBlueText}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-xs sm:text-[13px] font-semibold text-ink truncate">
                        {bankName}
                      </p>
                      <p className="text-[11px] text-ink-3">
                        共 {allQuestions.length} 题 · 点击切换或导入题库
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-ink-3 shrink-0" aria-hidden="true" />
                </button>
              </div>

              {/* Chapter Filter */}
              <div className="space-y-2">
                <label
                  htmlFor="ksb-chapter-select"
                  className="text-xs font-semibold text-ink-3 block"
                >
                  按章节筛选
                </label>
                <select
                  id="ksb-chapter-select"
                  value={chapterFilter}
                  onChange={(e) => {
                    onSelectChapterFilter(e.target.value as ChapterId | 'all');
                  }}
                  className="w-full h-10 px-3 text-xs sm:text-sm font-medium text-ink bg-elevated border border-line rounded-xl focus:outline-none focus:border-brand cursor-pointer"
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
              </div>

              {/* Type Filter (multi-select, auto-hides 0-question types) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink-3">
                    按题型筛选
                    <span className="ml-1.5 text-[11px] font-normal text-ink-3/80">
                      可多选
                    </span>
                  </span>
                  <span className="text-[11px] font-medium text-ink-2 tabular-nums">
                    当前共 {displayedQuestions.length} 题
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="按题型多选筛选"
                  className="flex flex-wrap gap-2"
                >
                  {visibleTypeOptions.map((item) => {
                    const active =
                      item.id === 'all'
                        ? selectedTypes.length === 0
                        : selectedTypes.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          onSelectTypeFilter(item.id);
                        }}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? `${ksbBlueBg} border-transparent text-white font-semibold`
                            : 'bg-elevated border-line text-ink-2 hover:text-ink'
                        }`}
                      >
                        {active && item.id !== 'all' && (
                          <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {item.label} ({item.count})
                        </span>
                      </button>
                    );
                  })}
                </div>
                {selectedTypes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMoreOpen(false)}
                    className={`w-full h-9 rounded-xl text-xs font-semibold text-white transition-opacity hover:opacity-95 cursor-pointer ${ksbBlueBg}`}
                  >
                    查看这 {displayedQuestions.length} 题
                  </button>
                )}
              </div>

              {/* Study Chat Room & Mock Exam */}
              <div className="pt-3 border-t border-line-soft grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenStudyChat();
                  }}
                  className="flex items-center justify-between gap-2 px-3.5 py-3 rounded-xl bg-elevated border border-line hover:border-brand-border text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink flex items-center gap-1.5">
                      <MessageCircle
                        className="w-3.5 h-3.5 text-[#10B981] shrink-0"
                        aria-hidden="true"
                      />
                      <span>自习聊天室</span>
                      {hasStudyChatUnread && (
                        <span
                          aria-hidden="true"
                          data-testid="ksb-more-chat-unread-dot"
                          className="w-2 h-2 rounded-full bg-rose-500 ring-2 ring-surface shrink-0"
                        />
                      )}
                    </p>
                    <p className="text-[11px] text-ink-3 mt-0.5 tabular-nums">
                      {siteOnlineCount > 0
                        ? `全站 ${siteOnlineCount} 人在线`
                        : '免代理直连'}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    onStartExam();
                  }}
                  className="flex items-center justify-between gap-2 px-3.5 py-3 rounded-xl bg-elevated border border-line hover:border-brand-border text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink flex items-center gap-1.5">
                      <GraduationCap
                        className={`w-3.5 h-3.5 shrink-0 ${ksbBlueText}`}
                        aria-hidden="true"
                      />
                      <span>模拟测验</span>
                    </p>
                    <p className="text-[11px] text-ink-3 mt-0.5">
                      限时模考与趣味挑战
                    </p>
                  </div>
                </button>

                {onOpenAnnouncementHub && (
                  <button
                    type="button"
                    data-testid="ksb-more-hub-btn"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenAnnouncementHub();
                    }}
                    className="col-span-2 flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-elevated border border-line hover:border-brand-border text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink flex items-center gap-1.5">
                        <Megaphone
                          className="w-3.5 h-3.5 text-brand-text shrink-0"
                          aria-hidden="true"
                        />
                        <span>📢 公告与共享仓</span>
                        {hasUnreadAnnouncements && (
                          <span
                            aria-hidden="true"
                            data-testid="ksb-more-hub-unread-dot"
                            className="w-2 h-2 rounded-full bg-rose-500 ring-2 ring-surface shrink-0"
                          />
                        )}
                      </p>
                      <p className="text-[11px] text-ink-3 mt-0.5">
                        查看站长公告 · 浏览并一键导入全站共享题库
                      </p>
                    </div>
                  </button>
                )}
              </div>

              {/* Quick Switch to Other App Tabs */}
              <div className="pt-3 border-t border-line-soft space-y-2">
                <span className="text-xs font-semibold text-ink-3 block">
                  快速跳转模块（随时可一键返回）
                </span>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    data-testid="ksb-more-wrong-btn"
                    onClick={() => {
                      setMoreOpen(false);
                      if (onEnterWrongDrill) {
                        onEnterWrongDrill();
                      } else {
                        onSelectTab('wrong');
                      }
                    }}
                    className="py-2.5 px-2 rounded-xl bg-elevated border border-line hover:border-brand-border flex flex-col items-center gap-1 text-xs font-medium text-ink cursor-pointer"
                  >
                    <ListChecks className={`w-4 h-4 ${ksbRedText}`} aria-hidden="true" />
                    <span>
                      错题本
                      {wrongActiveTotalCount > 0
                        ? ` (${wrongActiveTotalCount})`
                        : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onSelectTab('bank');
                    }}
                    className="py-2.5 px-2 rounded-xl bg-elevated border border-line hover:border-brand-border flex flex-col items-center gap-1 text-xs font-medium text-ink cursor-pointer"
                  >
                    <BookOpen className={`w-4 h-4 ${ksbBlueText}`} aria-hidden="true" />
                    <span>题库与答案</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onSelectTab('progress');
                    }}
                    className="py-2.5 px-2 rounded-xl bg-elevated border border-line hover:border-brand-border flex flex-col items-center gap-1 text-xs font-medium text-ink cursor-pointer"
                  >
                    <TrendingUp className="w-4 h-4 text-[#10B981]" aria-hidden="true" />
                    <span>学习进度</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Sheet 3: Kaoshibao Grid Answer Sheet Drawer (已做题) */}
      {sheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="考试宝网格答题卡"
          data-testid="ksb-answer-sheet-drawer"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSheetOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full sm:max-w-lg max-h-[78dvh] ${ksbChromeBg} border-t sm:border ${ksbSheetBorder} rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden`}
          >
            <div
              className={`px-5 py-3.5 border-b ${ksbChromeBorder} flex items-center justify-between gap-2 shrink-0`}
            >
              <div className="flex items-center gap-3">
                <span className="text-sm font-bold text-ink">答题卡</span>
                <div className="flex items-center gap-2.5 text-[11px] text-ink-3">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#10B981]" />
                    对
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${
                        isMidnight ? 'bg-[#E15566]' : 'bg-[#EF4444]'
                      }`}
                    />
                    错
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-subtle border border-line" />
                    未做
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                    收藏
                  </span>
                </div>
              </div>
              <button
                type="button"
                aria-label="关闭答题卡"
                onClick={() => setSheetOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-ink-3 hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
              <div className="grid grid-cols-6 sm:grid-cols-8 gap-2.5 justify-items-center">
                {displayedQuestions.map((q, idx) => {
                  const prog = effectiveStudyState.progressById[q.id];
                  const isCurrent = idx === currentIndex;
                  const starred = effectiveStudyState.bookmarks.includes(q.id);
                  const answered = drillWrongOnly
                    ? q.id in wrongSessionResults
                    : Boolean(prog && prog.attempts > 0);
                  const isTileCorrect = drillWrongOnly
                    ? Boolean(wrongSessionResults[q.id])
                    : Boolean(prog?.lastCorrect);
                  let tileCls = isMidnight
                    ? 'bg-[#25252B] border-[#32323B] text-[#C8CAD2] hover:border-[#4A4B56]'
                    : 'bg-subtle/60 border-line-soft text-ink-2 hover:border-line';
                  if (answered) {
                    tileCls = isTileCorrect
                      ? isMidnight
                        ? 'bg-[#13241F] border-[#2B6B57] text-[#6EE7B7] font-semibold'
                        : isDark
                        ? 'bg-[#064E3B] border-[#10B981]/60 text-[#6EE7B7] font-semibold'
                        : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#059669] font-semibold'
                      : isMidnight
                      ? 'bg-[#29161B] border-[#7D3646] text-[#FDA4AF] font-semibold'
                      : isDark
                      ? 'bg-[#4C1D24] border-[#EF4444]/60 text-[#FCA5A5] font-semibold'
                      : 'bg-[#FEF2F2] border-[#FECACA] text-[#DC2626] font-semibold';
                  }
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        onJumpToIndex(idx);
                        setSheetOpen(false);
                      }}
                      className={`relative w-10 h-10 rounded-full border text-xs font-mono tabular-nums flex items-center justify-center transition-colors cursor-pointer ${tileCls} ${
                        isCurrent
                          ? isMidnight
                            ? 'ring-2 ring-[#5B82F6] ring-offset-1 ring-offset-[#1B1B20] font-bold'
                            : isDark
                            ? 'ring-2 ring-[#60A5FA] ring-offset-1 ring-offset-surface font-bold'
                            : 'ring-2 ring-[#2563EB] ring-offset-1 ring-offset-surface font-bold'
                          : ''
                      }`}
                    >
                      {idx + 1}
                      {starred && (
                        <span
                          aria-label="已收藏"
                          className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-400 border border-surface"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

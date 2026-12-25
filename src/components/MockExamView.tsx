import {
  type MouseEvent as ReactMouseEvent,
  type TouchEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Activity,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  ScrollText,
  Share2,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { BattleReportPayload } from '../utils/chatRoomClient';
import type {
  ActivePracticeContext,
  AiTargetedModalSeed,
  ChapterId,
  ChapterInfo,
  CustomExamQueue,
  ExamRecord,
  Question,
} from '../types/quiz';
import type {
  CharacterCard,
  GameRecords,
  IntimacyLevelInfo,
} from '../types/companion';
import {
  formatDuration,
  formatStemForDisplay,
  getQuestionTypeLabel,
  gradeQuestion,
  isAutoGradableQuestion,
  isFillBlankQuestion,
  isMatchingQuestion,
  isSubjectiveQuestion,
  normalizeFillBlankAnswers,
  normalizeMatchingSubQuestions,
  resolveSwipeDirection,
  selectMockExamQuestions,
} from '../utils/quizLogic';
import {
  RoguelikeTowerGame,
  type RogueRunSummary,
} from './RoguelikeTowerGame';
import {
  ReviewerDefenseGame,
  type PaperDefenseSummary,
} from './ReviewerDefenseGame';
import {
  HeartbeatRankedGame,
  type HeartbeatRunSummary,
} from './HeartbeatRankedGame';

import {
  clearSessionDraft,
  loadSessionDraft,
  saveSessionDraft,
} from '../utils/sessionPersistence';
import {
  loadSoundSettings,
  playCorrect,
  subscribeSoundSettings,
  toggleSoundMuted,
} from '../utils/soundEngine';
import {
  loadMockExamViewPrefs,
  saveMockExamViewPrefs,
} from '../utils/storage';

type ExamHubMode = 'standard' | 'rogue' | 'paper' | 'ranked';

interface StandardExamDraft {
  scope: 'quick15' | 'all43' | ChapterId;
  examTitle: string;
  questionIds: string[];
  customQuestions?: Question[];
  answers: Record<string, string[]>;
  currentIndex: number;
  elapsedSec: number;
  isWrongQueue?: boolean;
  isAiTempExam?: boolean;
}

interface MockExamViewProps {
  bankId: string | null;
  chapters: ChapterInfo[];
  allQuestions: Question[];
  wrongQuestionIds: string[];
  customExamQueue?: CustomExamQueue | null;
  onConsumeCustomExamQueue?: () => void;
  onOpenAiTargetedQuiz?: (seed?: AiTargetedModalSeed) => void;
  onRemainingCountChange?: (remaining: number) => void;
  focusMode?: boolean;
  activeCharacter: CharacterCard;
  intimacyLevelInfo: IntimacyLevelInfo;
  gameRecords: GameRecords;
  onActiveExamQuestionChange: (ctx: ActivePracticeContext | null) => void;
  onAskAiExam: (mode?: 'help' | 'review') => void;
  onRecordGameAttempt?: (
    question: Question,
    selectedKeys: string[],
    isCorrect: boolean
  ) => void;
  onCompleteRogueRun: (summary: RogueRunSummary) => void;
  onCompletePaperRun: (summary: PaperDefenseSummary) => void;
  onCompleteRankedRun: (summary: HeartbeatRunSummary) => void;
  onLiveGameContextChange?: (ctx: {
    isGameFever: boolean;
    isStrictWarning: boolean;
  }) => void;
  onFinishExam: (
    record: ExamRecord,
    gradedAnswers: Array<{
      question: Question;
      selectedKeys: string[];
      isCorrect: boolean;
    }>,
    meta?: { isWrongQueue?: boolean; isAiTempExam?: boolean }
  ) => void;
  onShareBattleReport?: (report: BattleReportPayload) => void;
  onExit: () => void;
}

type ExamPhase = 'setup' | 'running' | 'result';

const MODE_TABS: Array<{
  id: ExamHubMode;
  label: string;
  shortLabel: string;
  icon: typeof ClipboardCheck;
}> = [
  { id: 'standard', label: '标准模拟考', shortLabel: '标准模拟', icon: ClipboardCheck },
  { id: 'rogue', label: '命运肉鸽冲塔', shortLabel: '肉鸽冲塔', icon: Swords },
  { id: 'paper', label: '审稿人论文保卫战', shortLabel: '论文保卫战', icon: ScrollText },
  { id: 'ranked', label: '极限心跳排位赛', shortLabel: '心跳排位', icon: Activity },
];

export function MockExamView({
  bankId,
  chapters,
  allQuestions,
  wrongQuestionIds,
  customExamQueue = null,
  onConsumeCustomExamQueue,
  onOpenAiTargetedQuiz,
  onRemainingCountChange,
  focusMode = false,
  activeCharacter,
  intimacyLevelInfo,
  gameRecords,
  onActiveExamQuestionChange,
  onAskAiExam,
  onRecordGameAttempt,
  onCompleteRogueRun,
  onCompletePaperRun,
  onCompleteRankedRun,
  onLiveGameContextChange,
  onFinishExam,
  onShareBattleReport,
  onExit,
}: MockExamViewProps) {
  const [soundEnabled, setSoundEnabled] = useState<boolean>(
    () => loadSoundSettings().enabled
  );

  useEffect(() => {
    return subscribeSoundSettings((s) => setSoundEnabled(s.enabled));
  }, []);
  const validChapterIds = useMemo(
    () => new Set(chapters.map((c) => c.id)),
    [chapters]
  );
  const initialMockPrefs = useMemo(
    () => loadMockExamViewPrefs(bankId, validChapterIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bankId]
  );
  const [hubMode, setHubMode] = useState<ExamHubMode>(() =>
    focusMode ? 'standard' : initialMockPrefs.hubMode
  );
  const [phase, setPhase] = useState<ExamPhase>('setup');
  const [scope, setScope] = useState<'quick15' | 'all43' | ChapterId>(
    initialMockPrefs.scope
  );
  const scopeLoadedForBankRef = useRef(bankId);

  useEffect(() => {
    if (scopeLoadedForBankRef.current !== bankId) {
      const next = loadMockExamViewPrefs(bankId, validChapterIds);
      scopeLoadedForBankRef.current = bankId;
      setScope(next.scope);
      return;
    }
    if (
      scope !== 'quick15' &&
      scope !== 'all43' &&
      !validChapterIds.has(scope)
    ) {
      setScope('quick15');
      return;
    }
    saveMockExamViewPrefs(bankId, { scope });
  }, [bankId, scope, validChapterIds]);
  const [examQuestions, setExamQuestions] = useState<Question[]>([]);
  const [examTitle, setExamTitle] = useState('');
  const [isWrongQueueRun, setIsWrongQueueRun] = useState(false);
  const [isAiTempExamRun, setIsAiTempExamRun] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [revealedSubjectiveIds, setRevealedSubjectiveIds] = useState<
    Record<string, boolean>
  >({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [gradedResults, setGradedResults] = useState<
    Array<{ question: Question; selectedKeys: string[]; isCorrect: boolean }>
  >([]);
  const [savedDraft, setSavedDraft] = useState<StandardExamDraft | null>(() => {
    const loaded = loadSessionDraft<StandardExamDraft>('standard_exam', bankId);
    return loaded && loaded.data.questionIds?.length > 0 ? loaded.data : null;
  });
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipeClickBlockedUntilRef = useRef<number>(0);
  const latestExamDraftRef = useRef<StandardExamDraft | null>(null);
  const lastConsumedQueueNonceRef = useRef<number | null>(null);
  const examCardRef = useRef<HTMLElement | null>(null);

  const scrollExamCardIfNeeded = (force = false) => {
    window.requestAnimationFrame(() => {
      const el = examCardRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (force || rect.top < 0) {
        el.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    });
  };

  const objectiveCount = useMemo(
    () => allQuestions.filter((q) => isAutoGradableQuestion(q.type)).length,
    [allQuestions]
  );

  useEffect(() => {
    if (focusMode && hubMode !== 'standard') {
      onActiveExamQuestionChange(null);
      setHubMode('standard');
    }
  }, [focusMode, hubMode, onActiveExamQuestionChange]);

  useEffect(() => {
    const loaded = loadSessionDraft<StandardExamDraft>('standard_exam', bankId);
    setSavedDraft(
      loaded && loaded.data.questionIds?.length > 0 ? loaded.data : null
    );
  }, [bankId, phase]);

  // Auto-launch custom wrong-question or AI-generated exam queue into Standard Mock Exam
  useEffect(() => {
    if (!customExamQueue) return;
    const hasDirect = Boolean(
      customExamQueue.questions && customExamQueue.questions.length > 0
    );
    if (!hasDirect && customExamQueue.questionIds.length === 0) return;
    if (lastConsumedQueueNonceRef.current === customExamQueue.nonce) return;
    lastConsumedQueueNonceRef.current = customExamQueue.nonce;

    const qMap = new Map(allQuestions.map((q) => [q.id, q]));
    const queuedQs = hasDirect
      ? customExamQueue.questions!
      : customExamQueue.questionIds
          .map((id) => qMap.get(id))
          .filter((q): q is Question => Boolean(q));
    if (queuedQs.length === 0) {
      onConsumeCustomExamQueue?.();
      return;
    }

    clearSessionDraft('standard_exam', bankId);
    setSavedDraft(null);
    setHubMode('standard');
    setExamQuestions(queuedQs);
    setExamTitle(customExamQueue.title);
    setIsWrongQueueRun(Boolean(customExamQueue.isWrongQueue));
    setIsAiTempExamRun(Boolean(customExamQueue.isAiTempExam));
    setAnswers({});
    setRevealedSubjectiveIds({});
    setCurrentIndex(0);
    setElapsedSec(0);
    setGradedResults([]);
    setPhase('running');
    onConsumeCustomExamQueue?.();
  }, [customExamQueue, allQuestions, bankId, onConsumeCustomExamQueue]);

  // Keep latest running draft ref updated & persist on meaningful changes + unmount
  useEffect(() => {
    if (hubMode === 'standard' && phase === 'running' && examQuestions.length > 0) {
      const draft: StandardExamDraft = {
        scope,
        examTitle,
        questionIds: examQuestions.map((q) => q.id),
        customQuestions: isAiTempExamRun ? examQuestions : undefined,
        answers,
        currentIndex,
        elapsedSec,
        isWrongQueue: isWrongQueueRun,
        isAiTempExam: isAiTempExamRun,
      };
      latestExamDraftRef.current = draft;
      saveSessionDraft('standard_exam', bankId, draft);
    } else if (phase !== 'running') {
      latestExamDraftRef.current = null;
    }
  }, [
    bankId,
    hubMode,
    phase,
    scope,
    examTitle,
    examQuestions,
    answers,
    currentIndex,
    elapsedSec,
    isWrongQueueRun,
    isAiTempExamRun,
  ]);

  useEffect(() => {
    return () => {
      if (latestExamDraftRef.current) {
        saveSessionDraft('standard_exam', bankId, latestExamDraftRef.current);
      }
    };
  }, [bankId]);

  useEffect(() => {
    if (hubMode !== 'standard' || phase !== 'running') return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hubMode, phase]);

  // Sync current question in Standard Mock Exam to AI Tutor
  useEffect(() => {
    if (hubMode !== 'standard') return;
    if (phase === 'running' && examQuestions[currentIndex]) {
      const q = examQuestions[currentIndex];
      onActiveExamQuestionChange({
        question: q,
        submitted: false,
        selectedKeys: answers[q.id] ?? [],
        lastResult: null,
        source: 'exam',
      });
    } else if (phase === 'setup') {
      onActiveExamQuestionChange(null);
    }
  }, [
    hubMode,
    phase,
    examQuestions,
    currentIndex,
    answers,
    onActiveExamQuestionChange,
  ]);

  // Clear linked exam question when leaving MockExamView
  useEffect(() => {
    return () => onActiveExamQuestionChange(null);
  }, [onActiveExamQuestionChange]);

  const handleSwitchHubMode = (next: ExamHubMode) => {
    if (next === hubMode) return;
    onActiveExamQuestionChange(null);
    setHubMode(next);
    if (!focusMode) {
      saveMockExamViewPrefs(bankId, { hubMode: next });
    }
  };

  const startExam = () => {
    let qs: Question[] = [];
    let title = '';
    if (scope === 'quick15') {
      qs = selectMockExamQuestions(allQuestions, 15, 'all');
      title = '随机 15 题快速测验';
    } else if (scope === 'all43') {
      qs = selectMockExamQuestions(allQuestions, objectiveCount, 'all');
      title = `全套综合模拟（${qs.length}题）`;
    } else {
      const ch = chapters.find((c) => c.id === scope);
      qs = selectMockExamQuestions(allQuestions, 50, scope);
      title = `${ch?.title ?? '章节'}专项测验`;
    }

    clearSessionDraft('standard_exam', bankId);
    setSavedDraft(null);
    setExamQuestions(qs);
    setExamTitle(title);
    setIsWrongQueueRun(false);
    setIsAiTempExamRun(false);
    setAnswers({});
    setRevealedSubjectiveIds({});
    setCurrentIndex(0);
    setElapsedSec(0);
    setGradedResults([]);
    setPhase('running');
  };

  const resumeSavedExam = () => {
    if (!savedDraft) return;
    const qMap = new Map(allQuestions.map((q) => [q.id, q]));
    const restoredQs =
      savedDraft.customQuestions && savedDraft.customQuestions.length > 0
        ? savedDraft.customQuestions
        : savedDraft.questionIds
            .map((id) => qMap.get(id))
            .filter((q): q is Question => Boolean(q));
    if (restoredQs.length === 0) {
      clearSessionDraft('standard_exam', bankId);
      setSavedDraft(null);
      return;
    }
    setScope(savedDraft.scope);
    setExamTitle(savedDraft.examTitle || '模拟测验');
    setIsWrongQueueRun(Boolean(savedDraft.isWrongQueue));
    setIsAiTempExamRun(Boolean(savedDraft.isAiTempExam));
    setExamQuestions(restoredQs);
    setAnswers(savedDraft.answers || {});
    setRevealedSubjectiveIds({});
    setCurrentIndex(
      Math.min(Math.max(0, savedDraft.currentIndex || 0), restoredQs.length - 1)
    );
    setElapsedSec(Math.max(0, savedDraft.elapsedSec || 0));
    setGradedResults([]);
    setPhase('running');
  };

  const discardSavedExam = () => {
    clearSessionDraft('standard_exam', bankId);
    setSavedDraft(null);
  };

  const handleToggleAnswer = (q: Question, key: string) => {
    setAnswers((prev) => {
      const curr = prev[q.id] ?? [];
      if (q.type === 'single') {
        return { ...prev, [q.id]: [key] };
      }
      const next = curr.includes(key)
        ? curr.filter((k) => k !== key)
        : [...curr, key];
      return { ...prev, [q.id]: next };
    });
  };

  const handleChangeFillBlankAnswer = (
    q: Question,
    blankIdx: number,
    value: string
  ) => {
    const blankCount = normalizeFillBlankAnswers(q).length;
    setAnswers((prev) => {
      const curr = prev[q.id] ?? [];
      const next = Array.from(
        { length: Math.max(blankCount, curr.length, blankIdx + 1) },
        (_, i) => (i === blankIdx ? value : curr[i] ?? '')
      );
      return { ...prev, [q.id]: next };
    });
  };

  const handleSelectMatchingAnswer = (
    q: Question,
    subIdx: number,
    optionKey: string
  ) => {
    const subCount = normalizeMatchingSubQuestions(q).length;
    setAnswers((prev) => {
      const curr = prev[q.id] ?? [];
      const next = Array.from(
        { length: Math.max(subCount, curr.length, subIdx + 1) },
        (_, i) => (i === subIdx ? optionKey : curr[i] ?? '')
      );
      return { ...prev, [q.id]: next };
    });
  };

  const isAnswerFilled = (val?: string[], q?: Question) => {
    if (!val || val.length === 0) return false;
    if (q && isMatchingQuestion(q.type)) {
      const subCount = normalizeMatchingSubQuestions(q).length;
      if (subCount > 0) {
        return Array.from({ length: subCount }, (_, i) => val[i] ?? '').every(
          (v) => v.trim().length > 0
        );
      }
    }
    return val.some((v) => v.trim().length > 0);
  };

  // Sync remaining exam question count to FocusTopBar
  useEffect(() => {
    if (!onRemainingCountChange) return;
    if (hubMode === 'standard' && phase === 'running') {
      const remaining = examQuestions.filter(
        (item) => !isAnswerFilled(answers[item.id], item)
      ).length;
      onRemainingCountChange(remaining);
    }
  }, [hubMode, phase, examQuestions, answers, onRemainingCountChange]);

  const handleSubmitExam = () => {
    const results = examQuestions.map((q) => {
      const rawSelected = answers[q.id] ?? [];
      if (isSubjectiveQuestion(q.type)) {
        const selfMastered = rawSelected[0] === '__SELF_OK__';
        return {
          question: q,
          selectedKeys: [],
          isCorrect: gradeQuestion(q, [], selfMastered),
        };
      }
      const isCorrect = gradeQuestion(q, rawSelected);
      return { question: q, selectedKeys: rawSelected, isCorrect };
    });

    const correctCount = results.filter((r) => r.isCorrect).length;
    const accuracy =
      results.length > 0 ? Math.round((correctCount / results.length) * 100) : 0;

    const record: ExamRecord = {
      id: `exam-${Date.now()}`,
      createdAt: Date.now(),
      title: examTitle,
      totalQuestions: results.length,
      correctQuestions: correctCount,
      accuracy,
      durationSec: elapsedSec,
      questionIds: examQuestions.map((q) => q.id),
    };

    latestExamDraftRef.current = null;
    clearSessionDraft('standard_exam', bankId);
    setSavedDraft(null);
    setGradedResults(results);
    setPhase('result');
    onFinishExam(record, results, {
      isWrongQueue: isWrongQueueRun,
      isAiTempExam: isAiTempExamRun,
    });
  };

  const handleExamTouchStart = (e: TouchEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select')) {
      touchStartRef.current = null;
      return;
    }
    const interactive = target?.closest('button, a, [role="button"]');
    if (interactive && !interactive.hasAttribute('data-exam-option')) {
      touchStartRef.current = null;
      return;
    }
    const t = e.touches[0];
    if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleExamTouchEnd = (e: TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dir = resolveSwipeDirection(t.clientX - start.x, t.clientY - start.y);
    if (!dir) return;
    swipeClickBlockedUntilRef.current = Date.now() + 150;
    if (e.cancelable) {
      e.preventDefault();
    }
    if (dir === 'next' && currentIndex < examQuestions.length - 1) {
      setCurrentIndex((i) => i + 1);
      scrollExamCardIfNeeded(false);
    } else if (dir === 'prev' && currentIndex > 0) {
      setCurrentIndex((i) => i - 1);
      scrollExamCardIfNeeded(false);
    }
  };

  const handleExamTouchCancel = () => {
    touchStartRef.current = null;
  };

  const handleExamClickCapture = (e: ReactMouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('[data-exam-nav="true"]')) {
      return;
    }
    if (Date.now() < swipeClickBlockedUntilRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const modeSwitcher = (
    <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-line mb-6">
      {focusMode ? (
        <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-subtle rounded-xl text-xs font-semibold text-brand-text">
          <ClipboardCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>标准模拟考（专注模式）</span>
        </div>
      ) : (
        <div
          role="tablist"
          aria-label="模拟测验与趣味挑战模式切换"
          className="flex flex-wrap items-center gap-1 p-1 bg-subtle rounded-xl"
        >
          {MODE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = hubMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSwitchHubMode(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-surface text-brand-text shadow-xs font-semibold'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">{tab.label}</span>
                <span className="sm:hidden">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            const next = toggleSoundMuted();
            setSoundEnabled(next.enabled);
            if (next.enabled) playCorrect(2);
          }}
          aria-pressed={soundEnabled}
          aria-label={soundEnabled ? '静音音效' : '开启音效'}
          title={soundEnabled ? '关闭刷题与挑战音效' : '开启刷题与挑战音效'}
          className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-colors cursor-pointer ${
            soundEnabled
              ? 'bg-brand-soft border-brand-border text-brand-text hover:opacity-90'
              : 'bg-surface border-line text-ink-3 hover:text-ink hover:bg-subtle'
          }`}
        >
          {soundEnabled ? (
            <Volume2 className="w-4 h-4" aria-hidden="true" />
          ) : (
            <VolumeX className="w-4 h-4" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={onExit}
          className="px-3 py-1.5 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {focusMode ? '退出测验' : '退出测验大厅'}
        </button>
      </div>
    </div>
  );

  if (hubMode === 'rogue') {
    return (
      <div>
        {modeSwitcher}
        <RoguelikeTowerGame
          bankId={bankId}
          allQuestions={allQuestions}
          wrongQuestionIds={wrongQuestionIds}
          activeCharacter={activeCharacter}
          intimacyLevelInfo={intimacyLevelInfo}
          gameRecords={gameRecords}
          onActiveQuestionChange={onActiveExamQuestionChange}
          onAskAi={() => onAskAiExam('help')}
          onRecordQuestionAttempt={onRecordGameAttempt}
          onCompleteRun={onCompleteRogueRun}
          onLiveContextChange={onLiveGameContextChange}
          onShareBattleReport={onShareBattleReport}
          onExit={onExit}
        />
      </div>
    );
  }

  if (hubMode === 'paper') {
    return (
      <div>
        {modeSwitcher}
        <ReviewerDefenseGame
          bankId={bankId}
          allQuestions={allQuestions}
          activeCharacter={activeCharacter}
          intimacyLevelInfo={intimacyLevelInfo}
          gameRecords={gameRecords}
          onActiveQuestionChange={onActiveExamQuestionChange}
          onAskAi={() => onAskAiExam('help')}
          onRecordQuestionAttempt={onRecordGameAttempt}
          onCompleteRun={onCompletePaperRun}
          onLiveContextChange={onLiveGameContextChange}
          onShareBattleReport={onShareBattleReport}
          onExit={onExit}
        />
      </div>
    );
  }

  if (hubMode === 'ranked') {
    return (
      <div>
        {modeSwitcher}
        <HeartbeatRankedGame
          bankId={bankId}
          allQuestions={allQuestions}
          activeCharacter={activeCharacter}
          intimacyLevelInfo={intimacyLevelInfo}
          gameRecords={gameRecords}
          onActiveQuestionChange={onActiveExamQuestionChange}
          onAskAi={() => onAskAiExam('help')}
          onRecordQuestionAttempt={onRecordGameAttempt}
          onCompleteRun={onCompleteRankedRun}
          onLiveContextChange={onLiveGameContextChange}
          onShareBattleReport={onShareBattleReport}
          onExit={onExit}
        />
      </div>
    );
  }

  if (phase === 'setup') {
    const quickCount = Math.min(15, objectiveCount);
    return (
      <div>
        {modeSwitcher}
        <div className="max-w-2xl mx-auto bg-surface border border-line rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-line-soft">
          <div className="space-y-1.5 min-w-0">
            <h1 className="text-2xl font-bold text-ink">限时模拟测验</h1>
            <p className="text-sm text-ink-3">
              测验期间隐藏答案与解析，交卷后自动评分、展示逐题详解，并将错题自动收录进错题本。
            </p>
          </div>
          {onOpenAiTargetedQuiz && (
            <button
              type="button"
              onClick={() =>
                onOpenAiTargetedQuiz({
                  sourceMode: 'both',
                  focusChapterId:
                    scope !== 'quick15' && scope !== 'all43' ? scope : undefined,
                  entryMode: 'mock_exam',
                })
              }
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              AI 靶向出题
            </button>
          )}
        </div>

        {savedDraft && savedDraft.questionIds.length > 0 && (
          <div className="p-4 rounded-xl bg-brand-soft border border-brand-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-brand-text">
                检测到未交卷的测验进度：{savedDraft.examTitle}
              </p>
              <p className="text-xs text-ink-2 tabular-nums">
                已答{' '}
                {
                  savedDraft.questionIds.filter((id) =>
                    isAnswerFilled(savedDraft.answers?.[id])
                  ).length
                }{' '}
                / {savedDraft.questionIds.length} 题 · 已用时{' '}
                {formatDuration(savedDraft.elapsedSec || 0)}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={resumeSavedExam}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
              >
                继续上次对局
              </button>
              <button
                type="button"
                onClick={discardSavedExam}
                className="px-3 py-2 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line rounded-lg transition-colors cursor-pointer"
              >
                重新开始
              </button>
            </div>
          </div>
        )}

        {objectiveCount === 0 ? (
          <div className="p-6 rounded-xl bg-elevated border border-line text-center space-y-3">
            <p className="text-sm font-semibold text-ink">
              当前题库暂无可自动评分题（单选 / 多选 / 配伍 / 填空）
            </p>
            <p className="text-xs text-ink-3">
              可使用「AI 靶向出题」围绕当前题库考点即时命制单选/多选/配伍模拟卷开考，或返回「刷题练习」练习主观题。
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {onOpenAiTargetedQuiz && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenAiTargetedQuiz({
                      sourceMode: 'both',
                      entryMode: 'mock_exam',
                    })
                  }
                  className="inline-flex items-center gap-1.5 h-9 px-4 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  AI 生成模拟卷
                </button>
              )}
              <button
                type="button"
                onClick={onExit}
                className="h-9 px-4 text-sm font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
              >
                返回刷题练习
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-3" role="radiogroup" aria-label="选择测验范围">
              <button
                type="button"
                role="radio"
                aria-checked={scope === 'quick15'}
                onClick={() => setScope('quick15')}
                className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  scope === 'quick15'
                    ? 'border-brand bg-brand-soft'
                    : 'border-line hover:border-brand-border'
                }`}
              >
                <div className="text-sm font-semibold text-ink">
                  随机 {quickCount} 题快速测验（推荐）
                </div>
                <div className="text-xs text-ink-3 mt-1">
                  从全套可自动评分题中随机抽取 {quickCount} 题，快速检验当前掌握度
                </div>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={scope === 'all43'}
                onClick={() => setScope('all43')}
                className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  scope === 'all43'
                    ? 'border-brand bg-brand-soft'
                    : 'border-line hover:border-brand-border'
                }`}
              >
                <div className="text-sm font-semibold text-ink">
                  全套综合模拟（全部 {objectiveCount} 题）
                </div>
                <div className="text-xs text-ink-3 mt-1">
                  覆盖全部单选、多选、配伍与填空题，全面检验考前掌握度
                </div>
              </button>

              <div className="pt-2 space-y-2">
                <p className="text-xs font-medium text-ink-3">或按单章进行专项测验：</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {chapters.map((ch) => {
                    const count = allQuestions.filter(
                      (q) => q.chapterId === ch.id && isAutoGradableQuestion(q.type)
                    ).length;
                    if (count === 0) return null;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        role="radio"
                        aria-checked={scope === ch.id}
                        onClick={() => setScope(ch.id)}
                        className={`text-left px-4 py-3 rounded-xl border text-sm transition-colors cursor-pointer ${
                          scope === ch.id
                            ? 'border-brand bg-brand-soft font-semibold text-brand-text'
                            : 'border-line text-ink-2 hover:border-brand-border'
                        }`}
                      >
                        {ch.title}（{count}题）
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-line-soft flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={onExit}
                className="px-4 py-2 text-sm font-medium text-ink-2 hover:text-ink cursor-pointer"
              >
                取消返回
              </button>
              <button
                type="button"
                onClick={startExam}
                className="px-6 py-2.5 text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
              >
                开始测验
              </button>
            </div>
          </>
        )}
        </div>
      </div>
    );
  }

  if (phase === 'running') {
    const q = examQuestions[currentIndex];
    const answeredCount = examQuestions.filter((item) =>
      isAnswerFilled(answers[item.id], item)
    ).length;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-line">
          <div>
            <h1 className="text-lg font-bold text-ink">{examTitle}</h1>
            <p className="text-xs text-ink-3 mt-0.5 tabular-nums">
              已答 {answeredCount} / {examQuestions.length} 题
            </p>
          </div>

          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5 text-sm font-mono font-semibold text-ink tabular-nums">
              <Clock className="w-4 h-4 text-brand-text" aria-hidden="true" />
              {formatDuration(elapsedSec)}
            </span>
            <button
              type="button"
              onClick={handleSubmitExam}
              className="px-4 py-2 text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
            >
              交卷评分
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <article
            ref={examCardRef}
            onTouchStart={handleExamTouchStart}
            onTouchEnd={handleExamTouchEnd}
            onTouchCancel={handleExamTouchCancel}
            onClickCapture={handleExamClickCapture}
            className="scroll-mt-3 lg:col-span-8 bg-surface border border-line rounded-xl p-6 sm:p-8 space-y-6 touch-pan-y"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3 tabular-nums pb-4 border-b border-line-soft">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-brand-text">
                  {q.chapterLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span>{getQuestionTypeLabel(q.type)}</span>
                <span aria-hidden="true">·</span>
                <span>
                  第 {currentIndex + 1} / {examQuestions.length} 题
                </span>
              </div>
              {!focusMode && (
                <button
                  type="button"
                  onClick={() => onAskAiExam('help')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  问AI求助
                </button>
              )}
            </div>

            <h2
              style={{
                fontSize: 'var(--quiz-stem-size, 17px)',
                lineHeight: 1.6,
              }}
              className="font-semibold text-ink whitespace-pre-line break-words [text-wrap:normal]"
            >
              {currentIndex + 1}. {formatStemForDisplay(q.stem, q.type)}
            </h2>

            {!isMatchingQuestion(q.type) && q.options && (
              <div className="space-y-3">
                {q.options.map((opt) => {
                  const selected = (answers[q.id] ?? []).includes(opt.key);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      data-exam-option="true"
                      onClick={() => handleToggleAnswer(q, opt.key)}
                      aria-pressed={selected}
                      className={`w-full min-h-[52px] px-4 py-3.5 text-left border rounded-xl transition-colors flex items-start gap-3.5 cursor-pointer touch-pan-y select-none active:bg-brand-soft/60 active:border-brand ${
                        selected
                          ? 'border-brand bg-brand-soft text-ink'
                          : 'border-line bg-surface hover:border-brand text-ink'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-lg border text-xs font-mono font-semibold flex items-center justify-center shrink-0 mt-0.5 ${
                          selected
                            ? 'border-brand bg-brand text-white'
                            : 'border-line text-ink-2 bg-surface'
                        }`}
                      >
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
                    </button>
                  );
                })}
              </div>
            )}

            {isMatchingQuestion(q.type) && q.options && (
              <div className="space-y-4">
                <div className="rounded-xl border border-brand-border/60 bg-elevated p-3.5 space-y-2">
                  <p className="text-xs font-semibold text-brand-text">
                    共用备选答案（每个选项可重复选用或不被选用）
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                    {q.options.map((opt) => (
                      <div
                        key={opt.key}
                        className="flex items-start gap-2 px-3 py-2 rounded-lg bg-surface border border-line-soft text-ink"
                      >
                        <span className="font-mono font-bold text-brand-text shrink-0">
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
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  {normalizeMatchingSubQuestions(q).map((sq, subIdx) => {
                    const picked = ((answers[q.id] ?? [])[subIdx] ?? '')
                      .trim()
                      .toUpperCase();
                    return (
                      <div
                        key={sq.id}
                        className="rounded-xl border border-line bg-surface p-3.5 space-y-2.5"
                      >
                        <p
                          style={{
                            fontSize: 'var(--quiz-stem-size, 17px)',
                            lineHeight: 1.6,
                          }}
                          className="font-medium text-ink break-words"
                        >
                          <span className="font-mono font-bold text-brand-text mr-1.5">
                            ({subIdx + 1})
                          </span>
                          {sq.stem}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {q.options!.map((opt) => {
                            const active = picked === opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  handleSelectMatchingAnswer(q, subIdx, opt.key)
                                }
                                className={`min-w-[40px] h-9 px-3 rounded-lg border font-mono text-xs sm:text-sm transition-colors cursor-pointer ${
                                  active
                                    ? 'border-brand bg-brand text-white font-bold'
                                    : 'border-line bg-elevated text-ink-2 hover:border-brand hover:text-ink'
                                }`}
                              >
                                {opt.key}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {isFillBlankQuestion(q.type) && (
              <div className="space-y-3">
                {normalizeFillBlankAnswers(q).map((_, blankIdx) => (
                  <div
                    key={blankIdx}
                    className="flex flex-col sm:flex-row sm:items-center gap-2"
                  >
                    <label
                      htmlFor={`exam-blank-${q.id}-${blankIdx}`}
                      className="text-xs font-mono font-semibold text-ink-2 shrink-0 sm:w-16"
                    >
                      第 {blankIdx + 1} 空
                    </label>
                    <input
                      id={`exam-blank-${q.id}-${blankIdx}`}
                      type="text"
                      value={(answers[q.id] ?? [])[blankIdx] ?? ''}
                      onChange={(e) =>
                        handleChangeFillBlankAnswer(q, blankIdx, e.target.value)
                      }
                      placeholder={`请输入第 ${blankIdx + 1} 空答案`}
                      className="flex-1 h-11 px-3.5 text-sm text-ink bg-elevated border border-line rounded-xl focus:bg-surface focus:outline-none focus:border-brand"
                    />
                  </div>
                ))}
              </div>
            )}

            {isSubjectiveQuestion(q.type) && (
              <div className="space-y-3.5">
                {!revealedSubjectiveIds[q.id] ? (
                  <button
                    type="button"
                    onClick={() =>
                      setRevealedSubjectiveIds((prev) => ({
                        ...prev,
                        [q.id]: true,
                      }))
                    }
                    className="px-4 py-2.5 text-xs sm:text-sm font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-xl transition-opacity cursor-pointer"
                  >
                    先口述或纸面作答，点击核对参考答案并自评
                  </button>
                ) : (
                  <div className="p-4 bg-elevated border border-line rounded-xl space-y-2 text-sm">
                    <p className="font-semibold text-brand-text">
                      参考答案：{q.answerSummary}
                    </p>
                    <p className="text-ink-2 whitespace-pre-line leading-relaxed">
                      {q.explanation}
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setAnswers((prev) => ({
                        ...prev,
                        [q.id]: ['__SELF_OK__'],
                      }))
                    }
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border transition-colors cursor-pointer ${
                      answers[q.id]?.[0] === '__SELF_OK__'
                        ? 'bg-ok-solid border-ok-solid text-white'
                        : 'bg-ok-bg/70 border-ok-border text-ok-text hover:bg-ok-bg'
                    }`}
                  >
                    <Check className="w-4 h-4" aria-hidden="true" />
                    自评已掌握
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setAnswers((prev) => ({
                        ...prev,
                        [q.id]: ['__SELF_ERR__'],
                      }))
                    }
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl border transition-colors cursor-pointer ${
                      answers[q.id]?.[0] === '__SELF_ERR__'
                        ? 'bg-err-solid border-err-solid text-white'
                        : 'bg-err-bg/70 border-err-border text-err-text hover:bg-err-bg'
                    }`}
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                    自评未掌握
                  </button>
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-line-soft flex items-center justify-between">
              <button
                type="button"
                data-exam-nav="true"
                disabled={currentIndex === 0}
                onClick={() => {
                  setCurrentIndex((i) => i - 1);
                  scrollExamCardIfNeeded(false);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-ink-2 bg-surface border border-line hover:bg-subtle disabled:opacity-40 rounded-lg cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                上一题
              </button>

              {currentIndex < examQuestions.length - 1 ? (
                <button
                  type="button"
                  data-exam-nav="true"
                  onClick={() => {
                    setCurrentIndex((i) => i + 1);
                    scrollExamCardIfNeeded(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
                >
                  下一题
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  data-exam-nav="true"
                  onClick={handleSubmitExam}
                  className="px-5 py-2 text-sm font-medium text-white bg-ok-solid hover:opacity-90 rounded-lg cursor-pointer"
                >
                  完成并交卷
                </button>
              )}
            </div>
          </article>

          <aside className="lg:col-span-4 bg-surface border border-line rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-ink">测验答题卡</h2>
            <div className="grid grid-cols-5 gap-2">
              {examQuestions.map((item, idx) => {
                const isAnswered = isAnswerFilled(answers[item.id], item);
                const isCurr = idx === currentIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setCurrentIndex(idx);
                      scrollExamCardIfNeeded(true);
                    }}
                    aria-label={`测验第 ${idx + 1} 题（${isAnswered ? '已答' : '未答'}）`}
                    className={`h-10 rounded-lg border text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                      isAnswered
                        ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                        : 'bg-surface border-line text-ink-2'
                    } ${isCurr ? 'ring-2 ring-brand ring-offset-1 ring-offset-surface' : ''}`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // Result phase
  const correctTotal = gradedResults.filter((r) => r.isCorrect).length;
  const wrongTotal = gradedResults.length - correctTotal;
  const scorePct =
    gradedResults.length > 0
      ? Math.round((correctTotal / gradedResults.length) * 100)
      : 0;

  return (
    <div className="space-y-8">
      {modeSwitcher}
      <section className="bg-surface border border-line rounded-xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2">
          <p className="text-xs font-medium text-brand-text">{examTitle} · 成绩报告</p>
          <h1 className="text-3xl font-bold text-ink font-mono tabular-nums">
            {scorePct} 分
          </h1>
          <p className="text-sm text-ink-2 tabular-nums">
            {isWrongQueueRun
              ? `答对 ${correctTotal} 题（已更新掌握状态）· 答错 ${wrongTotal} 题（保留在错题本）· 用时 ${formatDuration(elapsedSec)}`
              : `答对 ${correctTotal} 题 · 答错 ${wrongTotal} 题（已自动加入错题本）· 用时 ${formatDuration(elapsedSec)}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {onShareBattleReport && (
            <button
              type="button"
              onClick={() =>
                onShareBattleReport({
                  sourceKind: 'mock_exam',
                  title: examTitle || '模拟测验',
                  scoreLabel: `${scorePct} 分`,
                  accuracy: scorePct,
                  detailLabel: `答对 ${correctTotal}/${gradedResults.length} 题 · 用时 ${formatDuration(elapsedSec)}`,
                  streak: 0,
                  rankBadge: scorePct >= 90 ? '优秀' : scorePct >= 60 ? '合格' : '再战',
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer"
            >
              <Share2 className="w-4 h-4" aria-hidden="true" />
              晒到自习室
            </button>
          )}
          <button
            type="button"
            onClick={() => setPhase('setup')}
            className="px-4 py-2 text-sm font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
          >
            再测一次
          </button>
          <button
            type="button"
            onClick={onExit}
            className="px-4 py-2 text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
          >
            返回刷题练习
          </button>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-bold text-ink">逐题答案与解析复盘</h2>
        {gradedResults.map((item, idx) => (
          <article
            key={item.question.id}
            className="bg-surface border border-line rounded-xl p-5 sm:p-6 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                {item.isCorrect ? (
                  <span className="inline-flex items-center gap-1 font-semibold text-ok-text">
                    <Check className="w-4 h-4" aria-hidden="true" />
                    正确
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-semibold text-err-text">
                    <X className="w-4 h-4" aria-hidden="true" />
                    {isSubjectiveQuestion(item.question.type)
                      ? '未掌握（主观自评）'
                      : isMatchingQuestion(item.question.type)
                      ? `错误（你的配伍：${
                          item.selectedKeys.some((v) => v.trim().length > 0)
                            ? item.selectedKeys
                                .map((v, i) => `${i + 1}.${v.trim() || '未选'}`)
                                .join(' ')
                            : '未作答'
                        }）`
                      : isFillBlankQuestion(item.question.type)
                      ? `错误（你的作答：${
                          item.selectedKeys.some((v) => v.trim().length > 0)
                            ? item.selectedKeys
                                .map((v, i) => `空${i + 1}:${v.trim() || '未填'}`)
                                .join('；')
                            : '未作答'
                        }）`
                      : `错误（你的选择：${
                          item.selectedKeys.length > 0
                            ? item.selectedKeys.join(', ')
                            : '未作答'
                        }）`}
                  </span>
                )}
                <span aria-hidden="true" className="text-ink-3">
                  ·
                </span>
                <span className="text-ink-3">
                  {item.question.chapterLabel}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {!focusMode && (
                  <button
                    type="button"
                    onClick={() => {
                      onActiveExamQuestionChange({
                        question: item.question,
                        submitted: true,
                        selectedKeys: item.selectedKeys,
                        lastResult: item.isCorrect,
                        source: 'exam',
                      });
                      onAskAiExam('review');
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-brand-text bg-brand-soft hover:opacity-90 rounded-md cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                    问AI解析
                  </button>
                )}
              </div>
            </div>

            <h3 className="text-base font-semibold text-ink whitespace-pre-line break-words [text-wrap:normal]">
              {idx + 1}. {formatStemForDisplay(item.question.stem, item.question.type)}
            </h3>

            <div className="p-4 bg-elevated border border-line rounded-lg text-sm space-y-1.5">
              <div>
                <span className="font-semibold text-ink">正确答案：</span>
                <span className="font-semibold text-brand-text">
                  {item.question.answerSummary}
                </span>
              </div>
              <p className="text-ink-2 whitespace-pre-line leading-relaxed">
                {item.question.explanation}
              </p>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}

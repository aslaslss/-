import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { BookOpen, FolderKanban, RotateCcw, Sparkles } from 'lucide-react';
import type {
  ActivePracticeContext,
  ActiveTab,
  AiProviderConfig,
  AiTargetedModalSeed,
  ChapterId,
  CustomExamQueue,
  CustomPracticeSession,
  ExamRecord,
  FeynmanGrade,
  MascotProportion,
  MascotViewMode,
  PracticeLayoutMode,
  Question,
  QuestionBank,
  UiTheme,
  UserPreferences,
  UserStudyState,
} from './types/quiz';
import {
  FEYNMAN_GRADE_EXP,
  type CharacterCard,
  type CompanionStoreState,
  type CompanionToastItem,
  type IntimacyLevelInfo,
  type LevelUpCelebrationData,
  type LiveCommentBubbleData,
  type MascotReactionEvent,
  type SavedTheaterRecord,
  type WrongReactionStyle,
} from './types/companion';
import {
  DEFAULT_WRONG_SORT_BY,
  EMPTY_STUDY_STATE,
  clearAllWrongBook,
  computeOverallStats,
  isActiveWrongProgress,
  normalizeWrongArchiveTab,
  normalizeWrongSortBy,
  normalizeWrongTimeRange,
  recordAttempt,
  removeFromWrongBook,
  resetAnswerMarks,
  setWrongQuestionArchived,
  toggleBookmark,
  type WrongBookSortKey,
  type WrongTimeRange,
} from './utils/quizLogic';
import {
  BUILTIN_BANK_ID,
  BUILTIN_CLINICAL_BANK_ID,
  DEFAULT_AUTO_NEXT_DELAY_MS,
  DEFAULT_OPTION_FONT_SIZE,
  DEFAULT_STEM_FONT_SIZE,
  DEFAULT_WRONG_CLEAR_THRESHOLD,
  clampAutoNextDelayMs,
  clampMascotScale,
  clampOptionFontSize,
  clampStemFontSize,
  clampWrongClearThreshold,
  clearBankStudyState,
  createBuiltinBanks,
  deleteBankStudyState,
  isBuiltinBankId,
  loadAiProviderConfig,
  loadBankStore,
  loadBankStudyState,
  loadPreferences,
  resolvePracticeLayoutMode,
  saveAiProviderConfig,
  saveBankStore,
  saveBankStudyState,
  savePreferences,
  type BankStoreState,
} from './utils/storage';
import { cloneBankQuestionNotes } from './utils/questionNotesStore';
import {
  DEFAULT_CHARACTERS,
  FEVER_STREAK_THRESHOLD,
  LATE_NIGHT_QUESTION_THRESHOLD,
  awardIntimacy,
  buildCompanionPromptContext,
  buildLevelUpCongratsQuote,
  computeNextStudyStreak,
  drawDailyFortuneRecord,
  getActiveCharacter,
  getBuiltinDefaultById,
  getCharacterBond,
  getIntimacyLevelInfo,
  getLocalDateKey,
  isEarlyMorningHour,
  isLateNightHour,
  loadCompanionStore,
  saveCompanionStore,
} from './utils/companionStore';
import { findNewlyUnlockedAchievements } from './utils/achievements';
import {
  buildLocalLiveCommentFallback,
  buildQuestionContextPayload,
  callAiSingleResponse,
} from './utils/chatHelpers';
import {
  applyQuestionRepairsToBank,
  clearBankRepairSnapshot,
  cloneBankAsEditableCopy,
  loadBankRepairSnapshot,
  saveBankRepairSnapshot,
  type RepairedQuestionSuggestion,
} from './utils/questionRepair';
import { TopNav } from './components/TopNav';
import { ThemeSwitcherBar } from './components/ThemeSwitcherBar';
import { PracticeView } from './components/PracticeView';
import { WrongBookView } from './components/WrongBookView';
import { QuestionBankView } from './components/QuestionBankView';
import { ProgressView, type ProgressSubTab } from './components/ProgressView';
import { MockExamView } from './components/MockExamView';
import type { RogueRunSummary } from './components/RoguelikeTowerGame';
import type { PaperDefenseSummary } from './components/ReviewerDefenseGame';
import type { HeartbeatRunSummary } from './components/HeartbeatRankedGame';
import {
  clearBankSessionDrafts,
  hasAnyActiveSessionDraft,
} from './utils/sessionPersistence';
import {
  AiTutorWidget,
  type AiAutoActionRequest,
} from './components/AiTutorWidget';
import {
  BankManagerModal,
  type BankMergeApplyPayload,
} from './components/BankManagerModal';
import { AiImportModal } from './components/AiImportModal';
import { ExcelImportModal } from './components/ExcelImportModal';
import { AiTargetedQuizModal } from './components/AiTargetedQuizModal';
import { CharacterManagerModal } from './components/CharacterManagerModal';
import { TimeCapsuleModal } from './components/TimeCapsuleModal';
import {
  AnnouncementAutoPopupModal,
  AnnouncementBannerBar,
  AnnouncementRepoHubModal,
  type HubActiveTab,
} from './components/AnnouncementRepoHubModal';
import {
  fetchPublicAnnouncements,
  getUnreadAnnouncements,
  loadDismissedAnnouncements,
  markAnnouncementDismissed,
  type AnnouncementItem,
} from './utils/hubClient';
import {
  StudyChatRoomDrawer,
  type PendingShareBankRequest,
  type PendingShareBattleReportRequest,
  type PendingShareNoteRequest,
  type PendingShareQuestionRequest,
} from './components/StudyChatRoomDrawer';
import {
  PUBLIC_LOBBY_ROOM_ID,
  buildQuestionCardPayload,
  connectSitePresenceStream,
  getOrCreateChatClientId,
  loadActiveRoom,
  loadRoomLastReadSeq,
  loadStudyChatProfile,
  reportSitePresenceStatus,
  saveRoomLastReadSeq,
  sendRoomMessage,
  type BattleReportPayload,
  type StudyChatProfile,
} from './utils/chatRoomClient';
import {
  CompanionNotificationAnchor,
  type AffinityGainPillPayload,
} from './components/IntimacyToastStack';
import { ComboHud } from './components/ComboHud';
import { AffinityLevelUpModal } from './components/AffinityLevelUpModal';
import {
  FocusPomodoroBar,
  FocusTopBar,
  useFocusPomodoroTimer,
} from './components/FocusModeChrome';
import {
  installSoundEngineUnlock,
  playCorrect,
  playLevelUp,
  playWrong,
} from './utils/soundEngine';

function isWithinExamSprintWindow(examDate?: string): boolean {
  if (!examDate || !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) return false;
  const [y, m, d] = examDate.split('-').map(Number);
  const target = new Date(y, m - 1, d, 0, 0, 0, 0);
  const now = new Date();
  const today = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0
  );
  const diffDays = Math.round(
    (target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000)
  );
  return diffDays >= 0 && diffDays <= 7;
}

function describeLevelUpPrivilege(level: number, charName: string): string {
  switch (level) {
    case 2:
      return '已永久收录「初次认可小纸条」，解锁游戏特权技【排雷】！';
    case 3:
      return '已解锁「专属称呼」、流光头像环与游戏特权技【替身护盾】！';
    case 4:
      return '已解锁「秘密羁绊剧场」、【命运重掷】与费曼亲密度 ×2！';
    case 5:
      return '已缔结「满绩誓约纪念卡」，解锁金色流光称号框与自由语气微调！';
    default:
      return `与${charName}的默契度更进一步`;
  }
}

function evaluateAndRewardAchievements(
  initialStore: CompanionStoreState,
  queuedToasts: Array<Omit<CompanionToastItem, 'id'>>,
  onLevelUp?: (nextLevel: IntimacyLevelInfo) => void
): CompanionStoreState {
  let curr = initialStore;
  const activeChar = getActiveCharacter(curr);

  for (let pass = 0; pass < 3; pass += 1) {
    const newly = findNewlyUnlockedAchievements(curr);
    if (newly.length === 0) break;

    for (const def of newly) {
      const unlockedAt = Date.now();
      curr = {
        ...curr,
        unlockedAchievements: {
          ...curr.unlockedAchievements,
          [def.id]: unlockedAt,
        },
      };

      const reward = awardIntimacy(curr, def.expReward, {
        applyFeverMultiplier: false,
      });
      curr = reward.nextStore;

      queuedToasts.push({
        kind: 'achievement',
        title: `荣誉成就解锁：${def.name}`,
        subtitle: `解锁称号「${def.titleReward}」· ${activeChar.name}亲密度 +${reward.gained}`,
      });

      if (reward.leveledUp) {
        onLevelUp?.(reward.nextLevel);
        queuedToasts.push({
          kind: 'levelup',
          title: `羁绊升级！Lv.${reward.nextLevel.level} ${reward.nextLevel.title}`,
          subtitle: describeLevelUpPrivilege(
            reward.nextLevel.level,
            activeChar.name
          ),
        });
      }
    }
  }

  return curr;
}

export default function App() {
  const [bankStore, setBankStore] = useState<BankStoreState>(() =>
    loadBankStore()
  );
  const [studyState, setStudyState] = useState<UserStudyState>(() =>
    loadBankStudyState(loadBankStore().activeBankId)
  );
  const loadedStudyBankIdRef = useRef<string | null>(bankStore.activeBankId);

  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences());
  const [aiConfig, setAiConfig] = useState<AiProviderConfig>(() =>
    loadAiProviderConfig()
  );

  // Independent companion / character / intimacy / achievement store
  const [companionStore, setCompanionStore] = useState<CompanionStoreState>(
    () => loadCompanionStore()
  );
  const companionStoreRef = useRef<CompanionStoreState>(companionStore);
  companionStoreRef.current = companionStore;
  const [toasts, setToasts] = useState<CompanionToastItem[]>([]);
  const toastTimersRef = useRef<Record<string, number>>({});

  const [activeTab, setActiveTab] = useState<ActiveTab>('practice');
  const [inExamMode, setInExamMode] = useState(false);

  // ProgressView deep-link sub-tab target
  const [progressSubTab, setProgressSubTab] = useState<ProgressSubTab>('stats');
  const [progressSubTabNonce, setProgressSubTabNonce] = useState(0);

  // Modals & AI drawer triggers
  const [bankManagerOpen, setBankManagerOpen] = useState(false);
  const [timeCapsuleOpen, setTimeCapsuleOpen] = useState(false);
  const [aiImportOpen, setAiImportOpen] = useState(false);
  const [excelImportOpen, setExcelImportOpen] = useState(false);
  const [aiTargetedOpen, setAiTargetedOpen] = useState(false);
  const [aiTargetedSeed, setAiTargetedSeed] =
    useState<AiTargetedModalSeed | null>(null);
  const [characterModalOpen, setCharacterModalOpen] = useState(false);
  const [studyChatOpen, setStudyChatOpen] = useState(false);
  const studyChatOpenRef = useRef(studyChatOpen);
  studyChatOpenRef.current = studyChatOpen;
  const [studyChatUnread, setStudyChatUnread] = useState(false);
  const [activeStudyChatRoomId, setActiveStudyChatRoomId] = useState<string>(
    () => loadActiveRoom().roomId
  );
  const [siteOnlineCount, setSiteOnlineCount] = useState<number>(0);
  const [pendingShareQuestion, setPendingShareQuestion] =
    useState<PendingShareQuestionRequest | null>(null);
  const [pendingShareBank, setPendingShareBank] =
    useState<PendingShareBankRequest | null>(null);
  const [pendingShareNote, setPendingShareNote] =
    useState<PendingShareNoteRequest | null>(null);
  const [pendingShareBattleReport, setPendingShareBattleReport] =
    useState<PendingShareBattleReportRequest | null>(null);
  const [isIdleForPresence, setIsIdleForPresence] = useState(false);
  const studyChatMetaRef = useRef<{
    profile: StudyChatProfile;
    roomId: string;
  }>({
    profile: loadStudyChatProfile(),
    roomId: loadActiveRoom().roomId || PUBLIC_LOBBY_ROOM_ID,
  });
  const [openAiNonce, setOpenAiNonce] = useState(0);
  const [openAiPrefillPrompt, setOpenAiPrefillPrompt] = useState('');
  const [openAiSettingsNonce, setOpenAiSettingsNonce] = useState(0);
  const [aiAutoActionRequest, setAiAutoActionRequest] =
    useState<AiAutoActionRequest | null>(null);

  // Cross-view navigation targets
  const [practiceChapter, setPracticeChapter] = useState<ChapterId | 'all'>('all');
  const [practiceQuestionId, setPracticeQuestionId] = useState<string | null>(null);
  const [practiceForceFresh, setPracticeForceFresh] = useState(false);
  const [drillWrongOnly, setDrillWrongOnly] = useState(false);
  const [customPracticeSession, setCustomPracticeSession] =
    useState<CustomPracticeSession | null>(null);
  const [resetVersion, setResetVersion] = useState(0);
  const [activePracticeContext, setActivePracticeContext] =
    useState<ActivePracticeContext | null>(null);
  const [activeExamContext, setActiveExamContext] =
    useState<ActivePracticeContext | null>(null);
  const [activeWrongQuestionId, setActiveWrongQuestionId] = useState<
    string | null
  >(null);
  const [pendingExamQueue, setPendingExamQueue] =
    useState<CustomExamQueue | null>(null);
  const [focusRemainingCount, setFocusRemainingCount] = useState<number | null>(
    null
  );

  const handleActivePracticeContextChange = useCallback(
    (next: ActivePracticeContext | null) => {
      setActivePracticeContext((prev) => {
        if (prev === null && next === null) return prev;
        if (prev === null || next === null) return next;
        if (
          prev.question.id === next.question.id &&
          prev.submitted === next.submitted &&
          prev.lastResult === next.lastResult &&
          prev.source === next.source &&
          prev.wrongCount === next.wrongCount &&
          prev.selectedKeys.length === next.selectedKeys.length &&
          prev.selectedKeys.every((v, idx) => v === next.selectedKeys[idx])
        ) {
          return prev;
        }
        return next;
      });
    },
    []
  );

  const handleActiveExamContextChange = useCallback(
    (next: ActivePracticeContext | null) => {
      setActiveExamContext((prev) => {
        if (prev === null && next === null) return prev;
        if (prev === null || next === null) return next;
        if (
          prev.question.id === next.question.id &&
          prev.submitted === next.submitted &&
          prev.lastResult === next.lastResult &&
          prev.source === next.source &&
          prev.wrongCount === next.wrongCount &&
          prev.selectedKeys.length === next.selectedKeys.length &&
          prev.selectedKeys.every((v, idx) => v === next.selectedKeys[idx])
        ) {
          return prev;
        }
        return next;
      });
    },
    []
  );

  const handleConsumeCustomExamQueue = useCallback(() => {
    setPendingExamQueue(null);
  }, []);

  const handleCloseBankManager = useCallback(() => {
    setBankManagerOpen(false);
  }, []);

  const handleCloseAiImport = useCallback(() => {
    setAiImportOpen(false);
  }, []);

  const handleCloseExcelImport = useCallback(() => {
    setExcelImportOpen(false);
  }, []);

  const handleCloseAiTargeted = useCallback(() => {
    setAiTargetedOpen(false);
  }, []);

  const handleCloseCharacterModal = useCallback(() => {
    setCharacterModalOpen(false);
  }, []);

  // Site-wide Announcements & Public Shared Repository Hub state
  const [hubOpen, setHubOpen] = useState(false);
  const [hubInitialTab, setHubInitialTab] = useState<HubActiveTab>('announcements');
  const [activeAnnouncements, setActiveAnnouncements] = useState<AnnouncementItem[]>([]);
  const [dismissedAnnouncements, setDismissedAnnouncements] = useState<
    Record<string, number>
  >(() => loadDismissedAnnouncements());

  const refreshPublicAnnouncements = useCallback(async () => {
    try {
      const data = await fetchPublicAnnouncements();
      setActiveAnnouncements(data.items);
    } catch {
      // Silent failure when offline or backend unreachable
    }
  }, []);

  useEffect(() => {
    void refreshPublicAnnouncements();
  }, [refreshPublicAnnouncements]);

  const unreadAnnouncements = useMemo(
    () => getUnreadAnnouncements(activeAnnouncements, dismissedAnnouncements),
    [activeAnnouncements, dismissedAnnouncements]
  );
  const unreadModalAnnouncements = useMemo(
    () => unreadAnnouncements.filter((a) => a.displayMode === 'modal'),
    [unreadAnnouncements]
  );
  const unreadBannerAnnouncement = useMemo(
    () => unreadAnnouncements.find((a) => a.displayMode === 'banner') ?? null,
    [unreadAnnouncements]
  );
  const hasUnreadAnnouncements = unreadAnnouncements.length > 0;

  const handleDismissAnnouncement = useCallback((item: AnnouncementItem) => {
    setDismissedAnnouncements(markAnnouncementDismissed(item.id, item.updatedAtMs));
  }, []);

  const handleOpenHub = useCallback((tab: HubActiveTab = 'announcements') => {
    setHubInitialTab(tab);
    setHubOpen(true);
  }, []);

  // Live AI Commentary floating bubble state & concurrency guards
  const [liveBubble, setLiveBubble] = useState<LiveCommentBubbleData | null>(null);
  const [mascotReaction, setMascotReaction] =
    useState<MascotReactionEvent | null>(null);
  const [liveGameContext, setLiveGameContext] = useState<{
    isGameFever: boolean;
    isStrictWarning: boolean;
  }>({ isGameFever: false, isStrictWarning: false });
  const handleLiveGameContextChange = useCallback(
    (ctx: { isGameFever: boolean; isStrictWarning: boolean }) => {
      setLiveGameContext((prev) =>
        prev.isGameFever === ctx.isGameFever &&
        prev.isStrictWarning === ctx.isStrictWarning
          ? prev
          : ctx
      );
    },
    []
  );

  useEffect(() => {
    installSoundEngineUnlock();
  }, []);

  useEffect(() => {
    if (!inExamMode) {
      setLiveGameContext((prev) =>
        prev.isGameFever || prev.isStrictWarning
          ? { isGameFever: false, isStrictWarning: false }
          : prev
      );
    }
  }, [inExamMode]);
  const [comboTriggerNonce, setComboTriggerNonce] = useState(0);
  const [affinityPill, setAffinityPill] =
    useState<AffinityGainPillPayload | null>(null);
  const affinityHoldTimerRef = useRef<number | null>(null);
  const affinityLeaveTimerRef = useRef<number | null>(null);
  const [levelUpCelebration, setLevelUpCelebration] =
    useState<LevelUpCelebrationData | null>(null);
  const liveCommentAbortRef = useRef<AbortController | null>(null);
  const liveCommentSeqRef = useRef(0);
  const liveBubbleTimerRef = useRef<number | null>(null);

  const triggerMobileHaptic = useCallback((pattern: number | number[]) => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      return;
    }
    if (typeof navigator.vibrate !== 'function') return;
    const isReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
    if (isReducedMotion) return;
    const isMobileEnv =
      (window.matchMedia?.('(pointer: coarse)')?.matches ?? false) ||
      /Android|webOS|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    if (!isMobileEnv) return;
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore blocked or unsupported vibration contexts
    }
  }, []);

  const openLevelUpCelebration = useCallback(
    (storeAfter: CompanionStoreState, nextLevel: IntimacyLevelInfo) => {
      const char = getActiveCharacter(storeAfter);
      const bond = getCharacterBond(storeAfter, char.id);
      const nick = nextLevel.nicknameUnlocked ? bond.nickname : '';
      setLevelUpCelebration({
        nonce: Date.now(),
        character: char,
        newLevel: nextLevel,
        congratsQuote: buildLevelUpCongratsQuote(char, nextLevel.level, nick),
        privilegeText: describeLevelUpPrivilege(nextLevel.level, char.name),
      });
    },
    []
  );

  const activeBank = useMemo<QuestionBank | null>(() => {
    if (!bankStore.activeBankId) return bankStore.banks[0] ?? null;
    return (
      bankStore.banks.find((b) => b.id === bankStore.activeBankId) ??
      bankStore.banks[0] ??
      null
    );
  }, [bankStore]);

  const activeBankId = activeBank?.id ?? null;
  const activeChapters = activeBank?.chapters ?? [];
  const activeQuestions = activeBank?.questions ?? [];

  // Persist bank store whenever banks/activeBankId change
  useEffect(() => {
    saveBankStore(bankStore);
  }, [bankStore]);

  // Persist companion store whenever characters / bonds / streak / achievements change
  useEffect(() => {
    saveCompanionStore(companionStore);
  }, [companionStore]);

  // Persist per-bank study state (guarded so bank switches never overwrite the new bank)
  useEffect(() => {
    if (loadedStudyBankIdRef.current !== activeBankId) {
      loadedStudyBankIdRef.current = activeBankId;
      return;
    }
    saveBankStudyState(activeBankId, studyState);
  }, [activeBankId, studyState]);

  useEffect(() => {
    savePreferences(prefs);
    document.documentElement.setAttribute('data-theme', prefs.theme);
  }, [prefs]);

  useEffect(() => {
    saveAiProviderConfig(aiConfig);
  }, [aiConfig]);

  const clearLiveBubbleTimer = useCallback(() => {
    if (liveBubbleTimerRef.current !== null) {
      window.clearTimeout(liveBubbleTimerRef.current);
      liveBubbleTimerRef.current = null;
    }
  }, []);

  const dismissLiveBubble = useCallback(() => {
    clearLiveBubbleTimer();
    setLiveBubble(null);
  }, [clearLiveBubbleTimer]);

  const cancelPendingLiveComment = useCallback(() => {
    liveCommentSeqRef.current += 1;
    liveCommentAbortRef.current?.abort();
    liveCommentAbortRef.current = null;
  }, []);

  // Cancel stale in-flight live comment request whenever the active practice question changes
  const activePracticeQId = activePracticeContext?.question.id ?? null;
  useEffect(() => {
    cancelPendingLiveComment();
  }, [activePracticeQId, cancelPendingLiveComment]);

  // Cleanup toast timers & live comment requests on unmount
  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      Object.values(timers).forEach((t) => window.clearTimeout(t));
      clearLiveBubbleTimer();
      liveCommentAbortRef.current?.abort();
    };
  }, [clearLiveBubbleTimer]);

  const dismissToast = useCallback((id: string) => {
    if (toastTimersRef.current[id]) {
      window.clearTimeout(toastTimersRef.current[id]);
      delete toastTimersRef.current[id];
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearAffinityPillTimers = useCallback(() => {
    if (affinityHoldTimerRef.current !== null) {
      window.clearTimeout(affinityHoldTimerRef.current);
      affinityHoldTimerRef.current = null;
    }
    if (affinityLeaveTimerRef.current !== null) {
      window.clearTimeout(affinityLeaveTimerRef.current);
      affinityLeaveTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearAffinityPillTimers();
    };
  }, [clearAffinityPillTimers]);

  const pushAffinityPill = useCallback(
    (charName: string, gained: number, feverBoosted?: boolean) => {
      clearAffinityPillTimers();
      const id = `aff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setAffinityPill({
        id,
        charName,
        gained,
        feverBoosted,
        leaving: false,
      });
      affinityHoldTimerRef.current = window.setTimeout(() => {
        affinityHoldTimerRef.current = null;
        setAffinityPill((curr) =>
          curr && curr.id === id ? { ...curr, leaving: true } : curr
        );
        affinityLeaveTimerRef.current = window.setTimeout(() => {
          affinityLeaveTimerRef.current = null;
          setAffinityPill((curr) => (curr && curr.id === id ? null : curr));
        }, 230);
      }, 1350);
    },
    [clearAffinityPillTimers]
  );

  const pushToast = useCallback(
    (item: Omit<CompanionToastItem, 'id'>) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { ...item, id }]);
      toastTimersRef.current[id] = window.setTimeout(() => {
        delete toastTimersRef.current[id];
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    []
  );

  // Derived companion & intimacy values
  const activeCharacter = useMemo(
    () => getActiveCharacter(companionStore),
    [companionStore]
  );
  const activeBond = useMemo(
    () => getCharacterBond(companionStore, activeCharacter.id),
    [companionStore, activeCharacter.id]
  );
  const intimacyLevelInfo = useMemo(
    () => getIntimacyLevelInfo(activeBond.exp),
    [activeBond.exp]
  );
  const equippedTitle = companionStore.equippedTitle ?? '';
  const isGoldTitle = intimacyLevelInfo.level >= 5;
  const isFever = companionStore.currentStreak >= FEVER_STREAK_THRESHOLD;
  const todayDateKey = getLocalDateKey();
  const todayDailyFortune =
    companionStore.dailyFortune?.dateKey === todayDateKey
      ? companionStore.dailyFortune
      : null;
  const isLateNightCare =
    isLateNightHour() &&
    companionStore.lateNightDateKey === todayDateKey &&
    companionStore.lateNightCount >= LATE_NIGHT_QUESTION_THRESHOLD;

  const currentTripleWrongCount = useMemo(() => {
    if (activeTab === 'practice' && activePracticeContext) {
      return activePracticeContext.wrongCount ?? 0;
    }
    if (activeTab === 'wrong' && activeWrongQuestionId) {
      return studyState.progressById[activeWrongQuestionId]?.wrongCount ?? 0;
    }
    return 0;
  }, [
    activeTab,
    activePracticeContext,
    activeWrongQuestionId,
    studyState.progressById,
  ]);

  const companionPromptContext = useMemo(
    () => buildCompanionPromptContext(companionStore, currentTripleWrongCount),
    [companionStore, currentTripleWrongCount]
  );

  const switchActiveBank = (nextBankId: string | null) => {
    loadedStudyBankIdRef.current = nextBankId;
    setStudyState(loadBankStudyState(nextBankId));
    setCompanionStore((prev) => ({ ...prev, currentStreak: 0 }));
    setInExamMode(false);
    setDrillWrongOnly(false);
    setCustomPracticeSession(null);
    setPracticeChapter('all');
    setPracticeQuestionId(null);
    setActivePracticeContext(null);
    setActiveExamContext(null);
    setActiveWrongQuestionId(null);
    setPendingExamQueue(null);
    setResetVersion((v) => v + 1);
  };

  const handleSelectBank = (bankId: string) => {
    if (bankId === activeBankId) return;
    setBankStore((prev) => ({ ...prev, activeBankId: bankId }));
    switchActiveBank(bankId);
  };

  const handleRenameBank = (bankId: string, newName: string) => {
    setBankStore((prev) => ({
      ...prev,
      banks: prev.banks.map((b) =>
        b.id === bankId ? { ...b, name: newName, updatedAt: Date.now() } : b
      ),
    }));
  };

  const handleDeleteBank = (bankId: string) => {
    const target = bankStore.banks.find((b) => b.id === bankId);
    const isBuiltin = isBuiltinBankId(bankId) || Boolean(target?.isBuiltin);
    const remaining = bankStore.banks.filter((b) => b.id !== bankId);
    const nextActiveId =
      bankStore.activeBankId === bankId
        ? remaining[0]?.id ?? null
        : bankStore.activeBankId;

    if (!isBuiltin) {
      deleteBankStudyState(bankId);
    }
    clearBankSessionDrafts(bankId);

    const prevDeletedBuiltins = bankStore.deletedBuiltinIds ?? (bankStore.builtinDeleted ? [BUILTIN_BANK_ID] : []);
    const nextDeletedBuiltins = isBuiltin
      ? Array.from(new Set([...prevDeletedBuiltins, bankId]))
      : prevDeletedBuiltins;

    setBankStore({
      banks: remaining,
      activeBankId: nextActiveId,
      builtinDeleted: nextDeletedBuiltins.length > 0,
      deletedBuiltinIds: nextDeletedBuiltins,
    });

    if (bankStore.activeBankId === bankId) {
      switchActiveBank(nextActiveId);
    }
  };

  const handleRestoreBuiltin = () => {
    const builtins = createBuiltinBanks();
    setBankStore((prev) => {
      const existingIds = new Set(prev.banks.map((b) => b.id));
      const missingBuiltins = builtins.filter((b) => !existingIds.has(b.id));
      const nextBanks =
        missingBuiltins.length > 0
          ? [...missingBuiltins, ...prev.banks]
          : prev.banks;
      return {
        banks: nextBanks,
        activeBankId: prev.activeBankId ?? builtins[0]?.id ?? BUILTIN_CLINICAL_BANK_ID,
        builtinDeleted: false,
        deletedBuiltinIds: [],
      };
    });
    if (!activeBankId) {
      switchActiveBank(builtins[0]?.id ?? BUILTIN_CLINICAL_BANK_ID);
    }
  };

  const applyMetricAchievements = useCallback(
    (updater: (prev: CompanionStoreState) => CompanionStoreState) => {
      const queuedToasts: Array<Omit<CompanionToastItem, 'id'>> = [];
      let highestLevelUp: IntimacyLevelInfo | null = null;
      const captureLevelUp = (lvl: IntimacyLevelInfo) => {
        if (!highestLevelUp || lvl.level > highestLevelUp.level) {
          highestLevelUp = lvl;
        }
      };

      const updated = updater(companionStoreRef.current);
      const evaluated = evaluateAndRewardAchievements(
        updated,
        queuedToasts,
        captureLevelUp
      );
      companionStoreRef.current = evaluated;
      setCompanionStore(evaluated);

      if (!prefs.focusMode) {
        queuedToasts.forEach((t) => pushToast(t));
        if (highestLevelUp) {
          playLevelUp();
          openLevelUpCelebration(evaluated, highestLevelUp);
        } else if (queuedToasts.some((t) => t.kind === 'achievement')) {
          playLevelUp();
        }
      }
    },
    [openLevelUpCelebration, prefs.focusMode, pushToast]
  );

  const handleImportJsonBank = (importedBank: QuestionBank) => {
    const nextTotalBanks = bankStore.banks.length + 1;
    setBankStore((prev) => ({
      ...prev,
      banks: [...prev.banks, importedBank],
      activeBankId: importedBank.id,
    }));
    switchActiveBank(importedBank.id);
    setActiveTab('practice');
    applyMetricAchievements((prev) => ({
      ...prev,
      metrics: {
        ...prev.metrics,
        maxBankCount: Math.max(prev.metrics.maxBankCount, nextTotalBanks),
      },
    }));
  };

  const handleSaveNewAiBank = (
    createdBank: QuestionBank,
    switchImmediately: boolean
  ) => {
    const nextTotalBanks = bankStore.banks.length + 1;
    setBankStore((prev) => ({
      ...prev,
      banks: [...prev.banks, createdBank],
      activeBankId:
        switchImmediately || !prev.activeBankId
          ? createdBank.id
          : prev.activeBankId,
    }));
    if (switchImmediately || !activeBankId) {
      switchActiveBank(createdBank.id);
      setActiveTab('practice');
    }
    applyMetricAchievements((prev) => ({
      ...prev,
      metrics: {
        ...prev.metrics,
        maxBankCount: Math.max(prev.metrics.maxBankCount, nextTotalBanks),
      },
    }));
  };

  const handleAppendAiBank = (
    targetBankId: string,
    updatedBank: QuestionBank,
    switchImmediately: boolean
  ) => {
    setBankStore((prev) => ({
      ...prev,
      banks: prev.banks.map((b) => (b.id === targetBankId ? updatedBank : b)),
      activeBankId: switchImmediately ? targetBankId : prev.activeBankId,
    }));
    if (switchImmediately) {
      if (targetBankId !== activeBankId) {
        switchActiveBank(targetBankId);
      }
      setActiveTab('practice');
    }
  };

  const handleApplyBankQuestionRepairs = (
    targetBankId: string,
    suggestionsById: Record<string, RepairedQuestionSuggestion>
  ) => {
    const count = Object.keys(suggestionsById).length;
    if (count === 0) return;

    const target = bankStore.banks.find((b) => b.id === targetBankId);
    if (!target || target.isBuiltin) return;

    saveBankRepairSnapshot(target, count);
    const updatedBank = applyQuestionRepairsToBank(target, suggestionsById);

    setBankStore((prev) => ({
      ...prev,
      banks: prev.banks.map((b) => (b.id === targetBankId ? updatedBank : b)),
    }));

    setActivePracticeContext((prev) => {
      if (!prev) return prev;
      const updatedQ = updatedBank.questions.find(
        (q) => q.id === prev.question.id
      );
      return updatedQ ? { ...prev, question: updatedQ } : prev;
    });

    pushToast({
      kind: 'achievement',
      title: `已无损写回 ${count} 题修复`,
      subtitle: '原有做题进度、错题记录与收藏均已完整保留（支持一键撤销）',
    });
  };

  const handleApplySingleQuestionRepair = (
    targetBankId: string,
    suggestion: RepairedQuestionSuggestion
  ) => {
    handleApplyBankQuestionRepairs(targetBankId, {
      [suggestion.id]: suggestion,
    });
  };

  const handleCloneBuiltinWithRepairs = (
    builtinBank: QuestionBank,
    suggestionsById: Record<string, RepairedQuestionSuggestion>
  ) => {
    const count = Object.keys(suggestionsById).length;
    const cloned = cloneBankAsEditableCopy(builtinBank);
    const repairedCopy = applyQuestionRepairsToBank(cloned, suggestionsById);

    // Migrate per-question study progress, bookmarks, and pitfall notes 1:1 to the editable copy
    saveBankStudyState(repairedCopy.id, studyState);
    cloneBankQuestionNotes(builtinBank.id, repairedCopy.id);
    loadedStudyBankIdRef.current = repairedCopy.id;

    const nextTotalBanks = bankStore.banks.length + 1;
    setBankStore((prev) => ({
      ...prev,
      banks: [...prev.banks, repairedCopy],
      activeBankId: repairedCopy.id,
    }));

    applyMetricAchievements((prev) => ({
      ...prev,
      metrics: {
        ...prev.metrics,
        maxBankCount: Math.max(prev.metrics.maxBankCount, nextTotalBanks),
      },
    }));

    pushToast({
      kind: 'achievement',
      title: `已另存修复副本并应用 ${count} 题改动`,
      subtitle: `已自动切换至「${repairedCopy.name}」，原有进度与收藏完整保留`,
    });
  };

  const handleUndoLastBankRepair = (targetBankId: string) => {
    const snapshot = loadBankRepairSnapshot(targetBankId);
    if (!snapshot) return;

    setBankStore((prev) => ({
      ...prev,
      banks: prev.banks.map((b) =>
        b.id === targetBankId
          ? {
              ...b,
              updatedAt: Date.now(),
              chapters: snapshot.chapters,
              questions: snapshot.questions,
            }
          : b
      ),
    }));
    clearBankRepairSnapshot(targetBankId);

    pushToast({
      kind: 'fortune',
      title: '已撤销上次批量修复',
      subtitle: `题库已恢复至 ${new Date(snapshot.savedAt).toLocaleTimeString()} 修复前版本`,
    });
  };

  const [bankAuditLaunchNonce, setBankAuditLaunchNonce] = useState(0);
  const handleOpenBankAuditFromPractice = () => {
    setInExamMode(false);
    setActiveTab('bank');
    setBankAuditLaunchNonce((n) => n + 1);
  };

  const handleMergeBanks = (payload: BankMergeApplyPayload) => {
    const { mergedBank, targetMode, sourceBankIds, retainSources } = payload;
    const removedIds = retainSources
      ? []
      : sourceBankIds.filter((id) => id !== mergedBank.id);
    const removedSet = new Set(removedIds);

    const removedBuiltinIds: string[] = [];
    for (const id of removedIds) {
      const target = bankStore.banks.find((b) => b.id === id);
      const isBuiltin = isBuiltinBankId(id) || Boolean(target?.isBuiltin);
      if (isBuiltin) {
        removedBuiltinIds.push(id);
      } else {
        deleteBankStudyState(id);
      }
      clearBankSessionDrafts(id);
    }

    const remainingBeforeInsert = bankStore.banks.filter(
      (b) => !removedSet.has(b.id)
    );
    const nextTotalBanks =
      targetMode === 'existing'
        ? remainingBeforeInsert.length
        : remainingBeforeInsert.length + 1;

    setBankStore((prev) => {
      const remaining = prev.banks.filter((b) => !removedSet.has(b.id));
      const nextBanks =
        targetMode === 'existing'
          ? remaining.map((b) => (b.id === mergedBank.id ? mergedBank : b))
          : [...remaining, mergedBank];
      const prevDeleted =
        prev.deletedBuiltinIds ?? (prev.builtinDeleted ? [BUILTIN_BANK_ID] : []);
      const nextDeleted = Array.from(
        new Set([...prevDeleted, ...removedBuiltinIds])
      );
      return {
        banks: nextBanks,
        activeBankId: mergedBank.id,
        builtinDeleted: nextDeleted.length > 0,
        deletedBuiltinIds: nextDeleted,
      };
    });

    if (targetMode === 'existing' && mergedBank.id === activeBankId) {
      setResetVersion((v) => v + 1);
    } else {
      switchActiveBank(mergedBank.id);
    }
    setActiveTab('practice');

    applyMetricAchievements((prev) => ({
      ...prev,
      metrics: {
        ...prev.metrics,
        bankMergeCount: prev.metrics.bankMergeCount + 1,
        maxBankCount: Math.max(prev.metrics.maxBankCount, nextTotalBanks),
      },
    }));
  };

  const overallStats = useMemo(
    () => computeOverallStats(activeQuestions, studyState),
    [activeQuestions, studyState]
  );

  const wrongQuestions = useMemo(
    () =>
      activeQuestions.filter((q) =>
        isActiveWrongProgress(studyState.progressById[q.id])
      ),
    [activeQuestions, studyState.progressById]
  );

  const wrongQuestionIds = useMemo(
    () => wrongQuestions.map((q) => q.id),
    [wrongQuestions]
  );

  const activeWrongContext: ActivePracticeContext | null = useMemo(() => {
    const target =
      (activeWrongQuestionId
        ? activeQuestions.find(
            (q) =>
              q.id === activeWrongQuestionId &&
              studyState.progressById[q.id]?.inWrongBook
          )
        : null) ?? wrongQuestions[0];
    if (!target) return null;
    const prog = studyState.progressById[target.id];
    return {
      question: target,
      submitted: true,
      selectedKeys: prog?.lastSelected ?? [],
      lastResult: false,
      source: 'wrong',
      wrongCount: prog?.wrongCount ?? 1,
    };
  }, [activeQuestions, wrongQuestions, activeWrongQuestionId, studyState.progressById]);

  const layoutMode = resolvePracticeLayoutMode(
    prefs.practiceLayoutMode,
    prefs.focusMode
  );
  const focusMode = layoutMode === 'focus';
  const isKaoshibaoMode = layoutMode === 'kaoshibao';
  const stemFontSize = clampStemFontSize(
    prefs.stemFontSize ?? DEFAULT_STEM_FONT_SIZE
  );
  const optionFontSize = clampOptionFontSize(
    prefs.optionFontSize ?? DEFAULT_OPTION_FONT_SIZE
  );
  const kaoshibaoShowMascot = Boolean(prefs.kaoshibaoShowMascot);

  const [pomodoroOpen, setPomodoroOpen] = useState(false);
  const pomodoroToggleRef = useRef<HTMLButtonElement | null>(null);
  const pomodoroController = useFocusPomodoroTimer(focusMode);

  useEffect(() => {
    if (!focusMode) {
      setPomodoroOpen(false);
    }
  }, [focusMode]);

  const handleChangeTheme = (theme: UiTheme) => {
    // UI theme and study companion are completely decoupled
    setPrefs((prev) => ({ ...prev, theme }));
  };

  const showComboAnimation = prefs.showComboAnimation ?? true;
  const showAffinityToast = prefs.showAffinityToast ?? true;

  // Clear unread indicator whenever the study chat drawer opens
  useEffect(() => {
    if (studyChatOpen) {
      setStudyChatUnread(false);
    }
  }, [studyChatOpen]);

  // Lightweight site-wide online presence & room_unread stream (auto-connected on page load, independent of chat room entry)
  useEffect(() => {
    const clientId = getOrCreateChatClientId();
    const initialRoomId = loadActiveRoom().roomId;
    const disconnect = connectSitePresenceStream({
      clientId,
      activeRoomId: initialRoomId,
      onOnlineCount: (count) => {
        setSiteOnlineCount(count);
      },
      onRoomUnread: (ev) => {
        if (studyChatOpenRef.current) return;
        if (!ev.roomId || ev.seq <= 0) return;
        if (ev.senderClientId && ev.senderClientId === clientId) return;
        const lastRead = loadRoomLastReadSeq(ev.roomId);
        if (ev.isSnapshot) {
          if (lastRead > 0) {
            if (ev.seq > lastRead) setStudyChatUnread(true);
          } else {
            const isRecent24h =
              typeof ev.createdAtMs === 'number' &&
              Date.now() - ev.createdAtMs < 24 * 60 * 60 * 1000;
            if (isRecent24h) {
              setStudyChatUnread(true);
            } else {
              saveRoomLastReadSeq(ev.roomId, ev.seq);
            }
          }
          return;
        }
        if (ev.seq > lastRead) {
          setStudyChatUnread(true);
        }
      },
    });
    return () => {
      disconnect();
    };
  }, []);

  const currentActivityText = useMemo(() => {
    if (isIdleForPresence) return '发呆中';
    const bankShort = activeBank?.name ? activeBank.name.slice(0, 10) : '题库';
    const streak = companionStore.currentStreak ?? 0;
    if (inExamMode) return `冲刺模拟考 · ${bankShort}`;
    if (activeTab === 'wrong' || drillWrongOnly) return `复盘错题本 · ${bankShort}`;
    if (activeTab === 'bank') return `整理题库 · ${bankShort}`;
    if (activeTab === 'progress') return '复盘学习进度';
    if (streak >= 3) return `刷「${bankShort}」· ${streak}连对`;
    return `刷「${bankShort}」`;
  }, [
    isIdleForPresence,
    activeBank?.name,
    companionStore.currentStreak,
    inExamMode,
    activeTab,
    drillWrongOnly,
  ]);

  // Track user idle (>3min without interaction -> '发呆中')
  useEffect(() => {
    let timer = window.setTimeout(() => setIsIdleForPresence(true), 180_000);
    const reset = () => {
      setIsIdleForPresence((prev) => (prev ? false : prev));
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIsIdleForPresence(true), 180_000);
    };
    const events = ['pointerdown', 'keydown', 'scroll'];
    for (const ev of events) window.addEventListener(ev, reset, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, reset);
    };
  }, []);

  // Throttled silent status reporter for dual-layer buddy status strip & active unread room tracking
  const lastReportedPresenceRef = useRef('');
  useEffect(() => {
    const profile = studyChatMetaRef.current.profile;
    const key = `${profile.nickname}|${profile.avatarId}|${equippedTitle}|${isGoldTitle ? 1 : 0}|${currentActivityText}|${activeStudyChatRoomId}`;
    if (key === lastReportedPresenceRef.current) return;
    const timer = window.setTimeout(() => {
      lastReportedPresenceRef.current = key;
      void reportSitePresenceStatus({
        clientId: getOrCreateChatClientId(),
        nickname: profile.nickname,
        avatarId: profile.avatarId,
        equippedTitle: equippedTitle || undefined,
        isGoldTitle,
        activityText: currentActivityText,
        activeRoomId: activeStudyChatRoomId,
      });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [equippedTitle, isGoldTitle, currentActivityText, activeStudyChatRoomId]);

  const handleShareBankToChat = useCallback((bank: QuestionBank) => {
    setBankManagerOpen(false);
    setPendingShareBank({ nonce: Date.now(), bank });
    setStudyChatOpen(true);
  }, []);

  const handleShareNoteToChat = useCallback(
    (question: Question, noteContent: string) => {
      const cleanNote = noteContent.trim();
      if (!cleanNote) return;
      setPendingShareNote({
        nonce: Date.now(),
        payload: {
          questionId: question.id,
          bankName: activeBank?.name ?? '当前题库',
          stemSummary: question.stem.slice(0, 80),
          answerSummary:
            question.answerSummary?.slice(0, 60) ||
            (question.correctAnswers ?? []).join('、') ||
            undefined,
          noteBody: cleanNote.slice(0, 800),
        },
      });
      setStudyChatOpen(true);
    },
    [activeBank?.name]
  );

  const handleShareBattleReportToChat = useCallback(
    (report: BattleReportPayload) => {
      setPendingShareBattleReport({
        nonce: Date.now(),
        payload: {
          ...report,
          equippedTitle: report.equippedTitle || equippedTitle || undefined,
          isGoldTitle: report.isGoldTitle ?? (isGoldTitle || undefined),
        },
      });
      setStudyChatOpen(true);
    },
    [equippedTitle, isGoldTitle]
  );

  const handleChangeLayoutMode = (nextMode: PracticeLayoutMode) => {
    // Always clear stale AI drawer open triggers so switching modes never auto-opens the AI drawer
    setOpenAiNonce(0);
    setOpenAiSettingsNonce(0);
    setOpenAiPrefillPrompt('');
    setAiAutoActionRequest(null);

    if (nextMode === 'focus') {
      setPomodoroOpen(false);
      cancelPendingLiveComment();
      dismissLiveBubble();
      setLevelUpCelebration(null);
      setToasts([]);
      clearAffinityPillTimers();
      setAffinityPill(null);
    } else if (nextMode === 'kaoshibao') {
      setInExamMode(false);
      setActiveTab('practice');
      setPomodoroOpen(false);
      cancelPendingLiveComment();
      dismissLiveBubble();
    }

    setPrefs((prev) => ({
      ...prev,
      practiceLayoutMode: nextMode,
      focusMode: nextMode === 'focus',
    }));
  };

  const handleToggleFocusMode = () => {
    handleChangeLayoutMode(focusMode ? 'normal' : 'focus');
  };

  const handleChangeStemFontSize = (size: number) => {
    setPrefs((prev) => ({ ...prev, stemFontSize: clampStemFontSize(size) }));
  };

  const handleChangeOptionFontSize = (size: number) => {
    setPrefs((prev) => ({
      ...prev,
      optionFontSize: clampOptionFontSize(size),
    }));
  };

  const handleResetScaleAndFonts = () => {
    setPrefs((prev) => ({
      ...prev,
      uiScale: 1,
      stemFontSize: DEFAULT_STEM_FONT_SIZE,
      optionFontSize: DEFAULT_OPTION_FONT_SIZE,
    }));
  };

  const handleToggleKaoshibaoShowMascot = () => {
    setPrefs((prev) => ({
      ...prev,
      kaoshibaoShowMascot: !prev.kaoshibaoShowMascot,
    }));
  };

  const handleToggleShowComboAnimation = () => {
    setPrefs((prev) => ({
      ...prev,
      showComboAnimation: !(prev.showComboAnimation ?? true),
    }));
  };

  const handleToggleShowAffinityToast = () => {
    const nextVal = !(prefs.showAffinityToast ?? true);
    if (!nextVal) {
      clearAffinityPillTimers();
      setAffinityPill(null);
    }
    setPrefs((prev) => ({
      ...prev,
      showAffinityToast: nextVal,
    }));
  };

  const handleChangeMascotViewMode = (mascotViewMode: MascotViewMode) => {
    setPrefs((prev) => ({ ...prev, mascotViewMode }));
  };

  const handleChangeMascotProportion = (mascotProportion: MascotProportion) => {
    setPrefs((prev) => ({ ...prev, mascotProportion }));
  };

  const handleChangeMascotScale = (mascotScale: number) => {
    setPrefs((prev) => ({
      ...prev,
      mascotScale: clampMascotScale(mascotScale),
    }));
  };

  const handleTestMascotReaction = (
    type: 'idle' | 'correct' | 'wrong',
    styleOverride?: WrongReactionStyle
  ) => {
    if (type === 'idle') {
      setMascotReaction(null);
      return;
    }
    setMascotReaction({ nonce: Date.now(), type, styleOverride });
  };

  const handleChangeUiScale = (uiScale: number) => {
    setPrefs((prev) => ({ ...prev, uiScale }));
  };

  const handleToggleLiveAiComment = () => {
    setPrefs((prev) => {
      const next = !prev.liveAiComment;
      if (!next) {
        cancelPendingLiveComment();
        dismissLiveBubble();
      }
      return { ...prev, liveAiComment: next };
    });
  };

  const handleSaveExamSchedule = (nextDate: string, nextLabel: string) => {
    setPrefs((prev) => ({
      ...prev,
      examDate: nextDate,
      examLabel: nextLabel,
    }));
  };

  const wrongClearThreshold =
    prefs.wrongClearThreshold ?? DEFAULT_WRONG_CLEAR_THRESHOLD;

  const handleChangeWrongClearThreshold = (threshold: number) => {
    setPrefs((prev) => ({
      ...prev,
      wrongClearThreshold: clampWrongClearThreshold(threshold),
    }));
  };

  const wrongSortBy: WrongBookSortKey = normalizeWrongSortBy(
    prefs.wrongSortBy ?? DEFAULT_WRONG_SORT_BY
  );
  const wrongTimeFilter: WrongTimeRange = normalizeWrongTimeRange(
    prefs.wrongTimeFilter
  );
  const wrongOnlyWithNotes = Boolean(prefs.wrongOnlyWithNotes);
  const wrongArchiveTab: 'active' | 'archived' = normalizeWrongArchiveTab(
    prefs.wrongArchiveTab
  );

  const handleChangeWrongSortBy = (nextSort: WrongBookSortKey) => {
    setPrefs((prev) => ({
      ...prev,
      wrongSortBy: normalizeWrongSortBy(nextSort),
    }));
  };

  const handleChangeWrongTimeFilter = (nextRange: WrongTimeRange) => {
    setPrefs((prev) => ({
      ...prev,
      wrongTimeFilter: normalizeWrongTimeRange(nextRange),
    }));
  };

  const handleToggleWrongOnlyWithNotes = () => {
    setPrefs((prev) => ({
      ...prev,
      wrongOnlyWithNotes: !prev.wrongOnlyWithNotes,
    }));
  };

  const handleChangeWrongArchiveTab = (nextTab: 'active' | 'archived') => {
    setPrefs((prev) => ({
      ...prev,
      wrongArchiveTab: normalizeWrongArchiveTab(nextTab),
    }));
  };

  const handleResetWrongFilterPrefs = () => {
    setPrefs((prev) => ({
      ...prev,
      wrongSortBy: DEFAULT_WRONG_SORT_BY,
      wrongTimeFilter: 'all',
      wrongOnlyWithNotes: false,
      wrongArchiveTab: 'active',
    }));
  };

  const autoNextDelayMs =
    typeof prefs.autoNextDelayMs === 'number'
      ? clampAutoNextDelayMs(prefs.autoNextDelayMs)
      : DEFAULT_AUTO_NEXT_DELAY_MS;

  const handleChangeAutoNextDelayMs = (delayMs: number) => {
    setPrefs((prev) => ({
      ...prev,
      autoNextDelayMs: clampAutoNextDelayMs(delayMs),
    }));
  };

  const openAiWithPrefill = (prompt: string) => {
    setOpenAiPrefillPrompt(prompt);
    setOpenAiNonce((n) => n + 1);
  };

  const handleAskAiForWrong = (questionId: string) => {
    setActiveWrongQuestionId(questionId);
    const prog = studyState.progressById[questionId];
    const wrongCount = prog?.wrongCount ?? 1;
    const prompt =
      wrongCount >= 2
        ? `这道错题我已经累计做错 ${wrongCount} 次了，请帮我精讲：分析我反复踩坑的原因、逐项对比正确答案与干扰项，并给一个好记的记忆口诀。`
        : '请精讲这道错题：分析为什么容易做错、逐项拆解正确答案与干扰项的区别，并给出核心考点总结与避坑提醒。';
    openAiWithPrefill(prompt);
  };

  const handleAskAiCurrent = () => {
    if (activePracticeContext?.submitted && activePracticeContext.lastResult === false) {
      openAiWithPrefill(
        '这道题我刚做错了，请帮我分析错因、讲清核心考点，并逐项对比正确选项与干扰项。'
      );
      return;
    }
    if (activePracticeContext?.submitted && activePracticeContext.lastResult === true) {
      openAiWithPrefill(
        '这道题我已经做对了，请帮我延伸梳理背后的核心考点、记忆技巧与常见变形考法。'
      );
      return;
    }
    openAiWithPrefill(
      '这道题我拿不太准，请先给我解题思路和关键考点提示，再详细讲解正确答案与干扰项分析。'
    );
  };

  const handleAskAiExam = (mode: 'help' | 'review' = 'help') => {
    if (mode === 'review') {
      openAiWithPrefill(
        '模拟考复盘：请精讲这道题的标准答案依据、核心考点与易错陷阱，帮我彻底弄懂。'
      );
      return;
    }
    openAiWithPrefill(
      '模拟测验求助：请快速点拨本题的审题关键词、核心知识点和排除法思路，帮我理清作答方向。'
    );
  };

  const handleAskAiMnemonic = () => {
    setAiAutoActionRequest({ nonce: Date.now(), action: 'mnemonic' });
  };

  const handleToggleShuffle = () => {
    setPrefs((prev) => ({ ...prev, shuffleMode: !prev.shuffleMode }));
  };

  const handleToggleAutoNext = () => {
    setPrefs((prev) => ({
      ...prev,
      autoNextOnCorrect: !prev.autoNextOnCorrect,
    }));
  };

  const handleSelectTab = (tab: ActiveTab) => {
    setInExamMode(false);
    if (tab !== 'practice') {
      setDrillWrongOnly(false);
      setCustomPracticeSession(null);
    } else {
      setPracticeQuestionId(null);
      setPracticeChapter('all');
      setCustomPracticeSession(null);
    }
    setActiveTab(tab);
  };

  const handleOpenProgressSubTab = (sub: ProgressSubTab) => {
    setInExamMode(false);
    setDrillWrongOnly(false);
    setCustomPracticeSession(null);
    setProgressSubTab(sub);
    setProgressSubTabNonce((n) => n + 1);
    setActiveTab('progress');
  };

  // Non-blocking Live AI Commentary request (strictly guarded by prefs.liveAiComment + AbortController + seq)
  const triggerLiveAiComment = useCallback(
    (
      question: Question,
      selectedKeys: string[],
      isCorrect: boolean,
      nextStreak: number,
      updatedStore: CompanionStoreState
    ) => {
      if (!prefs.liveAiComment) return;
      if (aiConfig.provider === 'site_free') return;

      cancelPendingLiveComment();
      const seq = liveCommentSeqRef.current;
      const controller = new AbortController();
      liveCommentAbortRef.current = controller;

      const char = getActiveCharacter(updatedStore);
      const bond = getCharacterBond(updatedStore, char.id);
      const lvInfo = getIntimacyLevelInfo(bond.exp);
      const promptCtx = buildCompanionPromptContext(updatedStore, 0);
      const qPayload = buildQuestionContextPayload(
        {
          question,
          submitted: true,
          selectedKeys,
          lastResult: isCorrect,
          source: 'practice',
        },
        'live_comment'
      );

      const showBubble = (text: string, isFallback = false) => {
        if (seq !== liveCommentSeqRef.current) return;
        clearLiveBubbleTimer();
        setLiveBubble({
          id: `live-${Date.now()}`,
          questionOrder: question.order,
          characterName: char.name,
          isCorrect,
          text,
          isFallback,
          createdAt: Date.now(),
        });
        liveBubbleTimerRef.current = window.setTimeout(() => {
          liveBubbleTimerRef.current = null;
          setLiveBubble(null);
        }, 7600);
      };

      const userPrompt = isCorrect
        ? `我刚答对了第${question.order}题（当前连对 ${nextStreak} 题）。只用 1 句精炼犀利的点评回应我，严格控制在 20～35 字以内。`
        : `我刚答错了第${question.order}题（选了 ${
            selectedKeys.join(',') || '未掌握'
          }）。只用 1 句精炼犀利的点评点破易错点，严格控制在 20～35 字以内。`;

      void callAiSingleResponse({
        aiConfig,
        theme: prefs.theme,
        bankName: activeBank?.name ?? '医学综合题库',
        actionMode: 'live_comment',
        messages: [{ role: 'user', text: userPrompt }],
        companionContext: promptCtx,
        questionContext: qPayload,
        signal: controller.signal,
        preferLiteBuiltin: aiConfig.provider === 'builtin',
      })
        .then((reply) => {
          const singleLine = reply
            .replace(/[\r\n]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          showBubble(singleLine.slice(0, 68));
        })
        .catch((err) => {
          if ((err as Error)?.name === 'AbortError') return;
          if (seq !== liveCommentSeqRef.current) return;
          const fallback = buildLocalLiveCommentFallback({
            characterId: char.id,
            isCorrect,
            streak: nextStreak,
            nickname: lvInfo.nicknameUnlocked ? bond.nickname : '',
            keyPoint: question.keyPoint,
          });
          showBubble(fallback, true);
        });
    },
    [
      prefs.liveAiComment,
      prefs.theme,
      aiConfig,
      activeBank?.name,
      cancelPendingLiveComment,
      clearLiveBubbleTimer,
    ]
  );

  const handleRecordAttempt = (
    question: Question,
    selectedKeys: string[],
    isCorrect: boolean,
    opts?: { clearWrongOnCorrect?: boolean; userNote?: string }
  ) => {
    // Snapshot previous progress BEFORE updating studyState to compute accurate rewards & metrics
    const prevProg = studyState.progressById[question.id];
    const nextStreak = isCorrect ? companionStore.currentStreak + 1 : 0;
    const nextStudy = recordAttempt(
      studyState,
      question,
      selectedKeys,
      isCorrect,
      {
        ...opts,
        wrongClearThreshold,
        streakAfterAttempt: nextStreak,
        skipLastQuestionId: drillWrongOnly,
      }
    );
    setStudyState(nextStudy);

    const nextOverall = computeOverallStats(activeQuestions, nextStudy);
    const charName = activeCharacter.name;
    const today = getLocalDateKey();
    const isNight = isLateNightHour();
    const isEarlyMorning = isEarlyMorningHour();
    const inSprintWindow = isWithinExamSprintWindow(prefs.examDate);

    let nextStore: CompanionStoreState = { ...companionStore };
    const enteringFever =
      isCorrect &&
      companionStore.currentStreak < FEVER_STREAK_THRESHOLD &&
      nextStreak >= FEVER_STREAK_THRESHOLD;

    const clearedWrongNow =
      isCorrect &&
      Boolean(prevProg?.inWrongBook) &&
      !nextStudy.progressById[question.id]?.inWrongBook;

    // Optional lightweight 1-line broadcast to active same-origin study room (default OFF)
    if (
      (enteringFever || clearedWrongNow) &&
      studyChatMetaRef.current.profile.broadcastActivity
    ) {
      const { profile, roomId } = studyChatMetaRef.current;
      const line = enteringFever
        ? `🔥 ${profile.nickname} 达成 ${nextStreak} 连击，进入 Fever 专注刷题状态！`
        : `✅ ${profile.nickname} 刚刚攻克了一道顽固错题！`;
      void sendRoomMessage(roomId, {
        clientId: getOrCreateChatClientId(),
        senderName: profile.nickname,
        avatarId: profile.avatarId,
        kind: 'system',
        text: line,
      }).catch(() => {
        // Silently ignore offline/network errors
      });
    }

    const clearedStubbornNow = isCorrect && (prevProg?.wrongCount ?? 0) >= 3;
    const nextDailyStreak = computeNextStudyStreak(
      nextStore.metrics.lastStudyDateKey,
      nextStore.metrics.studyStreakDays,
      today
    );

    nextStore = {
      ...nextStore,
      currentStreak: nextStreak,
      bestStreak: Math.max(nextStore.bestStreak, nextStreak),
      metrics: {
        ...nextStore.metrics,
        totalAnswered: nextStore.metrics.totalAnswered + 1,
        wrongClearedTotal:
          nextStore.metrics.wrongClearedTotal + (clearedWrongNow ? 1 : 0),
        maxBankCompletionPct: Math.max(
          nextStore.metrics.maxBankCompletionPct,
          nextOverall.completionRate
        ),
        lateNightTotal: nextStore.metrics.lateNightTotal + (isNight ? 1 : 0),
        stubbornClearedCount:
          nextStore.metrics.stubbornClearedCount + (clearedStubbornNow ? 1 : 0),
        fillBlankCorrectTotal:
          nextStore.metrics.fillBlankCorrectTotal +
          (isCorrect && question.type === 'fill_blank' ? 1 : 0),
        maxBankCount: Math.max(
          nextStore.metrics.maxBankCount,
          bankStore.banks.length
        ),
        studyStreakDays: nextDailyStreak.studyStreakDays,
        lastStudyDateKey: nextDailyStreak.lastStudyDateKey,
        earlyMorningTotal:
          nextStore.metrics.earlyMorningTotal + (isEarlyMorning ? 1 : 0),
        examSprintCount:
          nextStore.metrics.examSprintCount + (inSprintWindow ? 1 : 0),
      },
    };

    const queuedToasts: Array<Omit<CompanionToastItem, 'id'>> = [];
    let highestLevelUp: IntimacyLevelInfo | null = null;
    const captureLevelUp = (lvl: IntimacyLevelInfo) => {
      if (!highestLevelUp || lvl.level > highestLevelUp.level) {
        highestLevelUp = lvl;
      }
    };

    // 1. Question mastery intimacy rewards
    let baseExp = 0;
    if (clearedWrongNow) {
      baseExp = 10;
    } else if (isCorrect && (!prevProg || prevProg.correctCount === 0)) {
      baseExp = 5;
    }

    let pendingExpPill: { gained: number; feverBoosted: boolean } | null = null;
    if (baseExp > 0) {
      const reward = awardIntimacy(nextStore, baseExp, {
        applyFeverMultiplier: true,
        streakOverride: nextStreak,
      });
      nextStore = reward.nextStore;
      pendingExpPill = {
        gained: reward.gained,
        feverBoosted: Boolean(reward.feverBoosted),
      };
      if (reward.leveledUp) {
        captureLevelUp(reward.nextLevel);
        queuedToasts.push({
          kind: 'levelup',
          title: `羁绊升级！Lv.${reward.nextLevel.level} ${reward.nextLevel.title}`,
          subtitle: describeLevelUpPrivilege(reward.nextLevel.level, charName),
        });
      }
    }

    // 2. Fever 5-streak activation toast (only when Combo animation toggle is ON)
    if (enteringFever && showComboAnimation) {
      queuedToasts.push({
        kind: 'fever',
        title: `进入连击狂热 Fever（${nextStreak} 连对）`,
        subtitle: '亲密度获取提升至 1.5 倍，保持连击不要断！',
      });
    }

    // 3. Late-night care trigger (0:00 ~ 5:00, after 5 questions)
    if (isNight) {
      const prevNightCount =
        nextStore.lateNightDateKey === today ? nextStore.lateNightCount : 0;
      const nextNightCount = prevNightCount + 1;
      nextStore = {
        ...nextStore,
        lateNightDateKey: today,
        lateNightCount: nextNightCount,
      };
      if (
        nextNightCount >= LATE_NIGHT_QUESTION_THRESHOLD &&
        nextStore.lateNightRewardedDateKey !== today
      ) {
        const nightReward = awardIntimacy(nextStore, 10, {
          applyFeverMultiplier: false,
        });
        nextStore = {
          ...nightReward.nextStore,
          lateNightRewardedDateKey: today,
        };
        queuedToasts.push({
          kind: 'night',
          title: `深夜伴学慰问 · 亲密度 +${nightReward.gained}`,
          subtitle: `${charName}提醒你：凌晨刷题辛苦啦，记得喝水早点休息！`,
        });
        if (nightReward.leveledUp) {
          captureLevelUp(nightReward.nextLevel);
          queuedToasts.push({
            kind: 'levelup',
            title: `羁绊升级！Lv.${nightReward.nextLevel.level} ${nightReward.nextLevel.title}`,
            subtitle: describeLevelUpPrivilege(
              nightReward.nextLevel.level,
              charName
            ),
          });
        }
      }
    }

    // 4. Evaluate global achievements & reward EXP
    nextStore = evaluateAndRewardAchievements(
      nextStore,
      queuedToasts,
      captureLevelUp
    );

    setCompanionStore(nextStore);

    // Pure Web Audio SFX: immediate answer chime/thud, staggered level-up/achievement fanfare
    if (isCorrect) {
      playCorrect(nextStreak);
    } else {
      playWrong();
    }
    const unlockedAch = queuedToasts.some((t) => t.kind === 'achievement');
    if (highestLevelUp || unlockedAch) {
      window.setTimeout(() => playLevelUp(), 260);
    }

    if (!focusMode) {
      if (pendingExpPill && showAffinityToast) {
        pushAffinityPill(
          charName,
          pendingExpPill.gained,
          pendingExpPill.feverBoosted
        );
      }
      queuedToasts.forEach((t) => pushToast(t));
      if (highestLevelUp) {
        openLevelUpCelebration(nextStore, highestLevelUp);
      }

      // Subtle mobile haptic feedback on bond level-up or 5+ Fever combo streak
      if (highestLevelUp) {
        triggerMobileHaptic([18, 45, 28, 45, 36]);
      } else if (isCorrect && nextStreak >= FEVER_STREAK_THRESHOLD) {
        triggerMobileHaptic([15, 35, 20]);
      }

      // Trigger slide-in fire Combo HUD strictly on correct answers with streak >= 2 (if enabled)
      if (showComboAnimation && isCorrect && nextStreak >= 2) {
        setComboTriggerNonce((n) => n + 1);
      }

      // Trigger floating mascot reaction (multi-state portrait + cheer/laugh/comfort physics)
      setMascotReaction({
        nonce: Date.now(),
        type: isCorrect ? 'correct' : 'wrong',
      });

      // 5. Optional Live AI Commentary (only when user toggled ON)
      if (prefs.liveAiComment) {
        triggerLiveAiComment(
          question,
          selectedKeys,
          isCorrect,
          nextStreak,
          nextStore
        );
      }
    }
  };

  // Daily fortune stick handler (+15 intimacy once per day)
  const handleDrawFortune = () => {
    const today = getLocalDateKey();
    if (companionStore.dailyFortune?.dateKey === today) return;

    const queuedToasts: Array<Omit<CompanionToastItem, 'id'>> = [];
    let highestLevelUp: IntimacyLevelInfo | null = null;
    const captureLevelUp = (lvl: IntimacyLevelInfo) => {
      if (!highestLevelUp || lvl.level > highestLevelUp.level) {
        highestLevelUp = lvl;
      }
    };
    const record = drawDailyFortuneRecord();
    const reward = awardIntimacy(
      { ...companionStore, dailyFortune: record },
      15,
      { applyFeverMultiplier: false }
    );

    queuedToasts.push({
      kind: 'fortune',
      title: `今日考运签：${record.luckLevel} · 亲密度 +${reward.gained}`,
      subtitle: `${record.goodFor} · ${record.avoid}`,
    });
    if (reward.leveledUp) {
      captureLevelUp(reward.nextLevel);
      queuedToasts.push({
        kind: 'levelup',
        title: `羁绊升级！Lv.${reward.nextLevel.level} ${reward.nextLevel.title}`,
        subtitle: describeLevelUpPrivilege(
          reward.nextLevel.level,
          activeCharacter.name
        ),
      });
    }

    const finalStore = evaluateAndRewardAchievements(
      reward.nextStore,
      queuedToasts,
      captureLevelUp
    );
    setCompanionStore(finalStore);
    if (!focusMode) {
      queuedToasts.forEach((t) => pushToast(t));
      if (highestLevelUp) {
        playLevelUp();
        openLevelUpCelebration(finalStore, highestLevelUp);
      } else if (queuedToasts.some((t) => t.kind === 'achievement')) {
        playLevelUp();
      }
    }
  };

  // Feynman grading intimacy reward handler (with Lv.4 x2 privilege!)
  const handleAwardFeynmanGrade = (grade: FeynmanGrade) => {
    const lv4Boost = intimacyLevelInfo.level >= 4;
    const baseExp = FEYNMAN_GRADE_EXP[grade] * (lv4Boost ? 2 : 1);
    const queuedToasts: Array<Omit<CompanionToastItem, 'id'>> = [];
    let highestLevelUp: IntimacyLevelInfo | null = null;
    const captureLevelUp = (lvl: IntimacyLevelInfo) => {
      if (!highestLevelUp || lvl.level > highestLevelUp.level) {
        highestLevelUp = lvl;
      }
    };

    const withMetrics: CompanionStoreState = {
      ...companionStore,
      metrics: {
        ...companionStore.metrics,
        feynmanSCount:
          companionStore.metrics.feynmanSCount + (grade === 'S' ? 1 : 0),
      },
    };

    const reward = awardIntimacy(withMetrics, baseExp, {
      applyFeverMultiplier: true,
    });

    const bonusTags = [
      lv4Boost ? 'Lv.4 费曼×2' : '',
      reward.feverBoosted ? 'Fever 1.5x' : '',
    ].filter(Boolean);

    queuedToasts.push({
      kind: 'fortune',
      title: `费曼反向拷打评级 ${grade} · 亲密度 +${reward.gained}`,
      subtitle:
        bonusTags.length > 0
          ? `讲解扎实 · ${bonusTags.join(' + ')}`
          : `${activeCharacter.name}已把你的讲解记进羁绊档案`,
    });
    if (reward.leveledUp) {
      captureLevelUp(reward.nextLevel);
      queuedToasts.push({
        kind: 'levelup',
        title: `羁绊升级！Lv.${reward.nextLevel.level} ${reward.nextLevel.title}`,
        subtitle: describeLevelUpPrivilege(
          reward.nextLevel.level,
          activeCharacter.name
        ),
      });
    }

    const finalStore = evaluateAndRewardAchievements(
      reward.nextStore,
      queuedToasts,
      captureLevelUp
    );
    setCompanionStore(finalStore);
    if (!focusMode) {
      queuedToasts.forEach((t) => pushToast(t));
      if (highestLevelUp) {
        playLevelUp();
        openLevelUpCelebration(finalStore, highestLevelUp);
      } else if (queuedToasts.some((t) => t.kind === 'achievement')) {
        playLevelUp();
      }
    }
  };

  // Mini-Game Completion Handlers
  const handleCompleteRogueRun = (summary: RogueRunSummary) => {
    const queuedToasts: Array<Omit<CompanionToastItem, 'id'>> = [];
    let highestLevelUp: IntimacyLevelInfo | null = null;
    const captureLevelUp = (lvl: IntimacyLevelInfo) => {
      if (!highestLevelUp || lvl.level > highestLevelUp.level) {
        highestLevelUp = lvl;
      }
    };
    let nextStore: CompanionStoreState = {
      ...companionStore,
      gameRecords: {
        ...companionStore.gameRecords,
        rogueBestFloor: Math.max(
          companionStore.gameRecords.rogueBestFloor,
          summary.floor
        ),
        rogueRuns: companionStore.gameRecords.rogueRuns + 1,
      },
      metrics: {
        ...companionStore.metrics,
        rogueBestFloor: Math.max(
          companionStore.metrics.rogueBestFloor,
          summary.floor
        ),
      },
    };

    if (summary.bonusExp > 0) {
      const reward = awardIntimacy(nextStore, summary.bonusExp, {
        applyFeverMultiplier: false,
      });
      nextStore = reward.nextStore;
      queuedToasts.push({
        kind: 'fortune',
        title: `命运冲塔结算（${summary.floor}层）· 亲密度 +${reward.gained}`,
        subtitle: `${activeCharacter.name}记录了你本次冲塔战绩`,
      });
      if (reward.leveledUp) {
        captureLevelUp(reward.nextLevel);
        queuedToasts.push({
          kind: 'levelup',
          title: `羁绊升级！Lv.${reward.nextLevel.level} ${reward.nextLevel.title}`,
          subtitle: describeLevelUpPrivilege(
            reward.nextLevel.level,
            activeCharacter.name
          ),
        });
      }
    }

    nextStore = evaluateAndRewardAchievements(
      nextStore,
      queuedToasts,
      captureLevelUp
    );
    setCompanionStore(nextStore);
    if (!focusMode) {
      queuedToasts.forEach((t) => pushToast(t));
      if (highestLevelUp) {
        playLevelUp();
        openLevelUpCelebration(nextStore, highestLevelUp);
      } else if (queuedToasts.some((t) => t.kind === 'achievement')) {
        playLevelUp();
      }
    }
  };

  const handleCompletePaperRun = (summary: PaperDefenseSummary) => {
    const queuedToasts: Array<Omit<CompanionToastItem, 'id'>> = [];
    let highestLevelUp: IntimacyLevelInfo | null = null;
    const captureLevelUp = (lvl: IntimacyLevelInfo) => {
      if (!highestLevelUp || lvl.level > highestLevelUp.level) {
        highestLevelUp = lvl;
      }
    };
    const improvedIF = summary.finalIF >= companionStore.gameRecords.paperBestIF;
    let nextStore: CompanionStoreState = {
      ...companionStore,
      gameRecords: {
        ...companionStore.gameRecords,
        paperBestIF: Math.max(
          companionStore.gameRecords.paperBestIF,
          summary.finalIF
        ),
        paperBestRank: improvedIF
          ? summary.rankLabel
          : companionStore.gameRecords.paperBestRank,
      },
      metrics: {
        ...companionStore.metrics,
        paperBestIF: Math.max(
          companionStore.metrics.paperBestIF,
          summary.finalIF
        ),
        paperCnsAchieved:
          companionStore.metrics.paperCnsAchieved || summary.reachedCns,
      },
    };

    const runExp = Math.max(
      5,
      Math.round(summary.finalIF * 2.5 + summary.correctCount * 2)
    );
    const reward = awardIntimacy(nextStore, runExp, {
      applyFeverMultiplier: false,
    });
    nextStore = reward.nextStore;
    queuedToasts.push({
      kind: 'fortune',
      title: `论文保卫战结算（IF ${summary.finalIF.toFixed(1)}）· 亲密度 +${
        reward.gained
      }`,
      subtitle: summary.rankLabel,
    });
    if (reward.leveledUp) {
      captureLevelUp(reward.nextLevel);
      queuedToasts.push({
        kind: 'levelup',
        title: `羁绊升级！Lv.${reward.nextLevel.level} ${reward.nextLevel.title}`,
        subtitle: describeLevelUpPrivilege(
          reward.nextLevel.level,
          activeCharacter.name
        ),
      });
    }

    nextStore = evaluateAndRewardAchievements(
      nextStore,
      queuedToasts,
      captureLevelUp
    );
    setCompanionStore(nextStore);
    if (!focusMode) {
      queuedToasts.forEach((t) => pushToast(t));
      if (highestLevelUp) {
        playLevelUp();
        openLevelUpCelebration(nextStore, highestLevelUp);
      } else if (queuedToasts.some((t) => t.kind === 'achievement')) {
        playLevelUp();
      }
    }
  };

  const handleCompleteRankedRun = (summary: HeartbeatRunSummary) => {
    const queuedToasts: Array<Omit<CompanionToastItem, 'id'>> = [];
    let highestLevelUp: IntimacyLevelInfo | null = null;
    const captureLevelUp = (lvl: IntimacyLevelInfo) => {
      if (!highestLevelUp || lvl.level > highestLevelUp.level) {
        highestLevelUp = lvl;
      }
    };
    const improvedScore =
      summary.score >= companionStore.gameRecords.rankedBestScore;
    let nextStore: CompanionStoreState = {
      ...companionStore,
      gameRecords: {
        ...companionStore.gameRecords,
        rankedBestScore: Math.max(
          companionStore.gameRecords.rankedBestScore,
          summary.score
        ),
        rankedBestRank: improvedScore
          ? summary.rankLabel
          : companionStore.gameRecords.rankedBestRank,
      },
      metrics: {
        ...companionStore.metrics,
        rankedBestScore: Math.max(
          companionStore.metrics.rankedBestScore,
          summary.score
        ),
        rankedKingAchieved:
          companionStore.metrics.rankedKingAchieved || summary.isKing,
      },
    };

    const runExp = Math.max(5, Math.round(summary.score / 85));
    const reward = awardIntimacy(nextStore, runExp, {
      applyFeverMultiplier: false,
    });
    nextStore = reward.nextStore;
    queuedToasts.push({
      kind: 'fortune',
      title: `心跳排位结算（${summary.score}分）· 亲密度 +${reward.gained}`,
      subtitle: `段位定级：${summary.rankLabel}`,
    });
    if (reward.leveledUp) {
      captureLevelUp(reward.nextLevel);
      queuedToasts.push({
        kind: 'levelup',
        title: `羁绊升级！Lv.${reward.nextLevel.level} ${reward.nextLevel.title}`,
        subtitle: describeLevelUpPrivilege(
          reward.nextLevel.level,
          activeCharacter.name
        ),
      });
    }

    nextStore = evaluateAndRewardAchievements(
      nextStore,
      queuedToasts,
      captureLevelUp
    );
    setCompanionStore(nextStore);
    if (!focusMode) {
      queuedToasts.forEach((t) => pushToast(t));
      if (highestLevelUp) {
        playLevelUp();
        openLevelUpCelebration(nextStore, highestLevelUp);
      } else if (queuedToasts.some((t) => t.kind === 'achievement')) {
        playLevelUp();
      }
    }
  };

  const handleAiQuerySent = useCallback(
    (meta: { hasMultimodal: boolean }) => {
      applyMetricAchievements((prev) => ({
        ...prev,
        metrics: {
          ...prev.metrics,
          aiQuestionsAsked: prev.metrics.aiQuestionsAsked + 1,
          aiMultimodalAsked:
            prev.metrics.aiMultimodalAsked + (meta.hasMultimodal ? 1 : 0),
        },
      }));
    },
    [applyMetricAchievements]
  );

  // Equippable Honor Title
  const handleEquipTitle = (title: string) => {
    setCompanionStore((prev) => ({
      ...prev,
      equippedTitle: title,
    }));
    if (title) {
      pushToast({
        kind: 'achievement',
        title: `已佩戴称号：「${title}」`,
        subtitle: '将同步展示在刷题页、战报卡片并注入 AI 对话提示词',
      });
    }
  };

  // Per-character strictly isolated bond updaters
  const handleUpdateNicknameForChar = (charId: string, nickname: string) => {
    setCompanionStore((prev) => {
      const bond = getCharacterBond(prev, charId);
      return {
        ...prev,
        bondsByCharId: {
          ...prev.bondsByCharId,
          [charId]: {
            ...bond,
            nickname,
            updatedAt: Date.now(),
          },
        },
      };
    });
  };

  const handleUpdateNickname = (nickname: string) => {
    handleUpdateNicknameForChar(activeCharacter.id, nickname);
  };

  const handleUpdateToneTweak = (charId: string, toneTweak: string) => {
    setCompanionStore((prev) => {
      const bond = getCharacterBond(prev, charId);
      return {
        ...prev,
        bondsByCharId: {
          ...prev.bondsByCharId,
          [charId]: {
            ...bond,
            toneTweak: toneTweak.slice(0, 260),
            updatedAt: Date.now(),
          },
        },
      };
    });
  };

  const handleSaveTheaterRecord = (
    charId: string,
    record: SavedTheaterRecord
  ) => {
    setCompanionStore((prev) => {
      const bond = getCharacterBond(prev, charId);
      const existingHistory = bond.theaterHistory ?? [];
      return {
        ...prev,
        bondsByCharId: {
          ...prev.bondsByCharId,
          [charId]: {
            ...bond,
            theaterHistory: [record, ...existingHistory].slice(0, 15),
            updatedAt: Date.now(),
          },
        },
      };
    });
  };

  const handleDeleteTheaterRecord = (charId: string, recordId: string) => {
    setCompanionStore((prev) => {
      const bond = getCharacterBond(prev, charId);
      const existingHistory = bond.theaterHistory ?? [];
      return {
        ...prev,
        bondsByCharId: {
          ...prev.bondsByCharId,
          [charId]: {
            ...bond,
            theaterHistory: existingHistory.filter((r) => r.id !== recordId),
            updatedAt: Date.now(),
          },
        },
      };
    });
  };

  const handleUpdateOathMessage = (charId: string, message: string) => {
    setCompanionStore((prev) => {
      const bond = getCharacterBond(prev, charId);
      const existing = bond.oathCard ?? {
        serialNo: `OATH-${new Date().getFullYear()}-0001`,
        unlockedAt: Date.now(),
        message: '',
      };
      return {
        ...prev,
        bondsByCharId: {
          ...prev.bondsByCharId,
          [charId]: {
            ...bond,
            oathCard: {
              ...existing,
              message,
              isAiGenerated: true,
            },
            updatedAt: Date.now(),
          },
        },
      };
    });
  };

  // Character Manager CRUD handlers
  const handleSelectCharacter = (charId: string) => {
    setCompanionStore((prev) => ({
      ...prev,
      activeCharacterId: charId,
    }));
  };

  const handleSaveCharacter = (updatedCard: CharacterCard) => {
    setCompanionStore((prev) => ({
      ...prev,
      characters: prev.characters.map((c) =>
        c.id === updatedCard.id ? updatedCard : c
      ),
    }));
  };

  const handleCreateCharacter = (newCard: CharacterCard) => {
    setCompanionStore((prev) => ({
      ...prev,
      characters: [...prev.characters, newCard],
      activeCharacterId: newCard.id,
    }));
  };

  const handleDeleteCharacter = (charId: string) => {
    setCompanionStore((prev) => {
      const target = prev.characters.find((c) => c.id === charId);
      const isBuiltin =
        Boolean(target?.isBuiltin) ||
        DEFAULT_CHARACTERS.some((d) => d.id === charId);
      const remaining = prev.characters.filter((c) => c.id !== charId);
      const nextActive =
        prev.activeCharacterId === charId
          ? remaining[0]?.id ?? ''
          : prev.activeCharacterId;
      const nextDeletedBuiltins = isBuiltin
        ? Array.from(new Set([...(prev.deletedBuiltinCardIds ?? []), charId]))
        : prev.deletedBuiltinCardIds ?? [];

      return {
        ...prev,
        characters: remaining,
        activeCharacterId: nextActive,
        deletedBuiltinCardIds: nextDeletedBuiltins,
      };
    });
  };

  const handleRestoreBuiltinCharacters = () => {
    setCompanionStore((prev) => {
      const existingIds = new Set(prev.characters.map((c) => c.id));
      const missingDefaults = DEFAULT_CHARACTERS.filter(
        (d) => !existingIds.has(d.id)
      ).map((d) => ({
        ...d,
        intimacyStagePrompts: d.intimacyStagePrompts
          ? { ...d.intimacyStagePrompts }
          : undefined,
      }));
      const nextChars = [...prev.characters, ...missingDefaults];
      const nextActive =
        prev.activeCharacterId &&
        nextChars.some((c) => c.id === prev.activeCharacterId)
          ? prev.activeCharacterId
          : nextChars[0]?.id ?? '';
      return {
        ...prev,
        characters: nextChars,
        activeCharacterId: nextActive,
        deletedBuiltinCardIds: [],
      };
    });
  };

  const handleResetBuiltinCharacter = (charId: string) => {
    const def = getBuiltinDefaultById(charId);
    if (!def) return;
    setCompanionStore((prev) => ({
      ...prev,
      characters: prev.characters.map((c) => (c.id === charId ? def : c)),
    }));
  };

  const handleToggleBookmark = (questionId: string) => {
    setStudyState((prev) => toggleBookmark(prev, questionId));
  };

  const handleRemoveWrong = (questionId: string) => {
    setStudyState((prev) => removeFromWrongBook(prev, questionId));
  };

  const handleClearAllWrong = () => {
    setStudyState((prev) => clearAllWrongBook(prev));
    setActiveWrongQuestionId(null);
  };

  const handleRecordGameAttempt = (
    question: Question,
    selectedKeys: string[],
    isCorrect: boolean
  ) => {
    setStudyState((prev) =>
      recordAttempt(prev, question, selectedKeys, isCorrect, {
        wrongClearThreshold,
      })
    );
  };

  const handleToggleArchiveWrong = (questionId: string, archived: boolean) => {
    setStudyState((prev) => setWrongQuestionArchived(prev, questionId, archived));
  };

  const handleLaunchWrongTagExam = (tagLabel: string, questionIds: string[]) => {
    if (!activeBank || questionIds.length === 0) return;
    setDrillWrongOnly(false);
    setPendingExamQueue({
      nonce: Date.now(),
      title: `${tagLabel} · 错题专项模拟`,
      tagLabel,
      questionIds,
      isWrongQueue: true,
    });
    setInExamMode(true);
  };

  const handleJumpToQuestion = (
    questionId: string,
    opts?: { forceFresh?: boolean }
  ) => {
    setInExamMode(false);
    setDrillWrongOnly(false);
    setCustomPracticeSession(null);
    setPracticeChapter('all');
    setPracticeForceFresh(Boolean(opts?.forceFresh));
    setPracticeQuestionId(questionId);
    setActiveTab('practice');
  };

  const handleConsumeInitialQuestion = () => {
    setPracticeQuestionId(null);
    setPracticeForceFresh(false);
  };

  const handlePracticeChapter = (chapterId: ChapterId) => {
    setInExamMode(false);
    setDrillWrongOnly(false);
    setCustomPracticeSession(null);
    setPracticeChapter(chapterId);
    setPracticeForceFresh(false);
    setPracticeQuestionId(null);
    setActiveTab('practice');
  };

  const handleStartWrongDrill = () => {
    setInExamMode(false);
    setCustomPracticeSession(null);
    setDrillWrongOnly(true);
    setPracticeChapter('all');
    setPracticeForceFresh(false);
    setPracticeQuestionId(null);
    setActiveTab('practice');
  };

  const handleOpenAiTargetedQuiz = (seed?: AiTargetedModalSeed) => {
    setAiTargetedSeed(seed ?? null);
    setAiTargetedOpen(true);
  };

  const handleRedrillModule = (payload: {
    title: string;
    subtitle: string;
    questionIds: string[];
  }) => {
    if (payload.questionIds.length === 0) return;
    setInExamMode(false);
    setDrillWrongOnly(false);
    setPracticeChapter('all');
    setPracticeQuestionId(null);
    setCustomPracticeSession({
      id: `weak-${Date.now()}`,
      kind: 'weak_module',
      title: payload.title,
      subtitle: payload.subtitle,
      questionIds: payload.questionIds,
    });
    setActiveTab('practice');
  };

  const handleStartAiTempPractice = (payload: {
    title: string;
    subtitle: string;
    questions: Question[];
  }) => {
    if (payload.questions.length === 0) return;
    setInExamMode(false);
    setDrillWrongOnly(false);
    setPracticeChapter('all');
    setPracticeQuestionId(null);
    setCustomPracticeSession({
      id: `ai-temp-${Date.now()}`,
      kind: 'ai_temp',
      title: payload.title,
      subtitle: payload.subtitle,
      questions: payload.questions,
    });
    setActiveTab('practice');
  };

  const handleStartAiMockExam = (payload: {
    title: string;
    questions: Question[];
  }) => {
    if (payload.questions.length === 0) return;
    setPendingExamQueue({
      nonce: Date.now(),
      title: payload.title,
      tagLabel: 'AI 模拟卷',
      questionIds: payload.questions.map((q) => q.id),
      questions: payload.questions,
      isWrongQueue: false,
      isAiTempExam: true,
    });
    setInExamMode(true);
  };

  const handleFinishExam = (
    record: ExamRecord,
    gradedAnswers: Array<{
      question: Question;
      selectedKeys: string[];
      isCorrect: boolean;
    }>,
    meta?: { isWrongQueue?: boolean; isAiTempExam?: boolean }
  ) => {
    const bankQuestionIdSet = new Set(activeQuestions.map((q) => q.id));
    setStudyState((prev) => {
      let next = prev;
      let examStreak = 0;
      for (const item of gradedAnswers) {
        examStreak = item.isCorrect ? examStreak + 1 : 0;
        if (meta?.isAiTempExam && !bankQuestionIdSet.has(item.question.id)) {
          continue;
        }
        next = recordAttempt(
          next,
          item.question,
          item.selectedKeys,
          item.isCorrect,
          { streakAfterAttempt: examStreak, wrongClearThreshold }
        );
      }
      return {
        ...next,
        examHistory: [record, ...next.examHistory].slice(0, 30),
      };
    });

    const today = getLocalDateKey();
    const isEarlyMorning = isEarlyMorningHour();
    const inSprintWindow = isWithinExamSprintWindow(prefs.examDate);
    const fillBlankHits = gradedAnswers.filter(
      (item) => item.isCorrect && item.question.type === 'fill_blank'
    ).length;
    const isPerfect = record.accuracy === 100 && record.totalQuestions > 0;

    applyMetricAchievements((prev) => {
      const nextDailyStreak = computeNextStudyStreak(
        prev.metrics.lastStudyDateKey,
        prev.metrics.studyStreakDays,
        today
      );
      return {
        ...prev,
        metrics: {
          ...prev.metrics,
          totalAnswered: prev.metrics.totalAnswered + gradedAnswers.length,
          fillBlankCorrectTotal:
            prev.metrics.fillBlankCorrectTotal + fillBlankHits,
          examBestAccuracy: Math.max(
            prev.metrics.examBestAccuracy,
            record.accuracy
          ),
          examPerfectCount: prev.metrics.examPerfectCount + (isPerfect ? 1 : 0),
          maxBankCount: Math.max(
            prev.metrics.maxBankCount,
            bankStore.banks.length
          ),
          studyStreakDays: nextDailyStreak.studyStreakDays,
          lastStudyDateKey: nextDailyStreak.lastStudyDateKey,
          earlyMorningTotal:
            prev.metrics.earlyMorningTotal +
            (isEarlyMorning ? gradedAnswers.length : 0),
          examSprintCount:
            prev.metrics.examSprintCount +
            (inSprintWindow ? gradedAnswers.length : 0),
        },
      };
    });
  };

  const handleResetAnswerMarks = () => {
    setStudyState((prev) => resetAnswerMarks(prev));
    setCompanionStore((prev) => ({ ...prev, currentStreak: 0 }));
    setResetVersion((v) => v + 1);
  };

  const handleResetProgress = () => {
    clearBankStudyState(activeBankId);
    setStudyState(EMPTY_STUDY_STATE);
    setCompanionStore((prev) => ({ ...prev, currentStreak: 0 }));
    setDrillWrongOnly(false);
    setResetVersion((v) => v + 1);
  };

  const localQuestionIds = useMemo(
    () => new Set(activeQuestions.map((q) => q.id)),
    [activeQuestions]
  );

  const currentChatQuestionPayload = useMemo(() => {
    const q = activePracticeContext?.question;
    if (!q) return null;
    const chapterTitle =
      activeChapters.find((c) => c.id === q.chapterId)?.title ?? '';
    return buildQuestionCardPayload(q, activeBank?.name ?? '当前题库', chapterTitle);
  }, [activePracticeContext?.question, activeChapters, activeBank?.name]);

  const handleShareQuestionToChat = useCallback(
    (question: Question) => {
      const chapterTitle =
        activeChapters.find((c) => c.id === question.chapterId)?.title ?? '';
      const payload = buildQuestionCardPayload(
        question,
        activeBank?.name ?? '当前题库',
        chapterTitle
      );
      setPendingShareQuestion({ nonce: Date.now(), payload });
      setStudyChatOpen(true);
    },
    [activeChapters, activeBank?.name]
  );

  const handleStudyChatProfileChange = useCallback(
    (profile: StudyChatProfile, activeRoomId: string) => {
      studyChatMetaRef.current = { profile, roomId: activeRoomId };
      setActiveStudyChatRoomId((prev) => (prev === activeRoomId ? prev : activeRoomId));
    },
    []
  );

  const handleActiveStudyChatRoomChange = useCallback((activeRoomId: string) => {
    studyChatMetaRef.current.roomId = activeRoomId;
    setActiveStudyChatRoomId((prev) => (prev === activeRoomId ? prev : activeRoomId));
  }, []);

  const isKaoshibaoImmersive =
    isKaoshibaoMode && Boolean(activeBank) && !inExamMode && activeTab === 'practice';
  const showPracticeComboHud =
    !focusMode &&
    showComboAnimation &&
    Boolean(activeBank) &&
    !inExamMode &&
    activeTab === 'practice';
  const hasActiveExamSession = hasAnyActiveSessionDraft(activeBankId, focusMode);
  const resolvedFocusRemaining = inExamMode
    ? focusRemainingCount ?? 0
    : activeTab === 'practice'
    ? focusRemainingCount ??
      Math.max(0, overallStats.totalQuestions - overallStats.practicedCount)
    : activeTab === 'wrong'
    ? overallStats.wrongActiveCount
    : Math.max(0, overallStats.totalQuestions - overallStats.practicedCount);

  const quizFontVarsStyle = {
    '--quiz-stem-size': `${stemFontSize}px`,
    '--quiz-option-size': `${optionFontSize}px`,
  } as CSSProperties;

  return (
    <div
      style={quizFontVarsStyle}
      className="min-h-screen flex flex-col bg-canvas text-ink transition-colors duration-200 overflow-x-clip"
    >
      {!focusMode && !isKaoshibaoImmersive && (
        <TopNav
          activeTab={activeTab}
          wrongCount={overallStats.wrongActiveCount}
          inExamMode={inExamMode}
          hasActiveExamSession={hasActiveExamSession}
          activeBankName={activeBank?.name ?? '暂无题库'}
          activeBankCount={activeQuestions.length}
          masteredCount={overallStats.masteredCount}
          practicedCount={overallStats.practicedCount}
          examDate={prefs.examDate ?? ''}
          examLabel={prefs.examLabel ?? '医学专业考试'}
          onSaveExamSchedule={handleSaveExamSchedule}
          onSelectTab={handleSelectTab}
          onStartExam={() => {
            if (activeBank) {
              setInExamMode((prev) => {
                if (prev) {
                  setPracticeQuestionId(null);
                  setPracticeChapter('all');
                }
                return !prev;
              });
            }
          }}
          onOpenBankManager={() => setBankManagerOpen(true)}
          onOpenStudyChat={() => setStudyChatOpen(true)}
          hasStudyChatUnread={studyChatUnread}
          siteOnlineCount={siteOnlineCount}
          onOpenAnnouncementHub={() => handleOpenHub('announcements')}
          hasUnreadAnnouncements={hasUnreadAnnouncements}
        />
      )}

      <main
        className={
          isKaoshibaoImmersive
            ? 'flex-1 w-full'
            : `flex-1 w-full max-w-[1280px] mx-auto px-3.5 sm:px-6 lg:px-8 py-3.5 sm:py-6 ${
                focusMode && pomodoroOpen ? 'pb-36 sm:pb-32' : ''
              }`
        }
      >
        {focusMode ? (
          <FocusTopBar
            remainingCount={resolvedFocusRemaining}
            remainingLabel={
              inExamMode
                ? '测验剩余'
                : activeTab === 'wrong'
                ? '待攻克'
                : '当前剩余'
            }
            pomodoroOpen={pomodoroOpen}
            pomodoroRunning={pomodoroController.running}
            pomodoroRemainingText={pomodoroController.formattedRemaining}
            pomodoroPhase={pomodoroController.phase}
            pomodoroToggleRef={pomodoroToggleRef}
            onTogglePomodoro={() => setPomodoroOpen((prev) => !prev)}
            onExitFocus={handleToggleFocusMode}
          />
        ) : !isKaoshibaoImmersive ? (
          <>
            <ThemeSwitcherBar
              theme={prefs.theme}
              uiScale={prefs.uiScale}
              stemFontSize={stemFontSize}
              optionFontSize={optionFontSize}
              layoutMode={layoutMode}
              onChangeTheme={handleChangeTheme}
              onChangeUiScale={handleChangeUiScale}
              onChangeStemFontSize={handleChangeStemFontSize}
              onChangeOptionFontSize={handleChangeOptionFontSize}
              onResetScaleAndFonts={handleResetScaleAndFonts}
              onChangeLayoutMode={handleChangeLayoutMode}
            />
            {isKaoshibaoMode && (
              <div className="mb-3 px-3.5 py-2 rounded-xl bg-brand-soft/75 border border-brand-border flex items-center justify-between gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-brand-text">
                  <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>当前为考试宝模式，正临时查看其他模块</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setInExamMode(false);
                    setActiveTab('practice');
                  }}
                  className="px-3 py-1 rounded-full bg-brand text-white font-semibold hover:bg-brand-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  返回考试宝刷题
                </button>
              </div>
            )}
            <AnnouncementBannerBar
              announcement={unreadBannerAnnouncement}
              onOpenHub={() => handleOpenHub('announcements')}
              onDismiss={handleDismissAnnouncement}
            />
          </>
        ) : null}

        {/* Scalable Main Workspace (leaves TopNav, Popovers, Modals, ComboHud & Floating AI Tutor crisp at 100%) */}
        <div
          style={
            isKaoshibaoImmersive
              ? undefined
              : {
                  zoom: prefs.uiScale,
                }
          }
        >
          {!activeBank ? (
            <div className="max-w-xl mx-auto mt-8 bg-surface border border-line rounded-2xl p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-brand-soft border border-brand-border mx-auto flex items-center justify-center">
                <FolderKanban
                  className="w-6 h-6 text-brand-text"
                  aria-hidden="true"
                />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-lg font-bold text-ink">当前暂无可用题库</h1>
                <p className="text-sm text-ink-3">
                  你已移除所有题库。可以通过 AI 智能导题创建新题库、导入 JSON 备份，或一键恢复内置医学示例题库。
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setAiImportOpen(true)}
                  className="inline-flex items-center gap-1.5 h-10 px-4 text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  AI 智能导题
                </button>
                <button
                  type="button"
                  onClick={() => setExcelImportOpen(true)}
                  className="inline-flex items-center gap-1.5 h-10 px-4 text-sm font-medium text-ink bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
                >
                  📊 Excel/CSV 模板导题
                </button>
                <button
                  type="button"
                  onClick={handleRestoreBuiltin}
                  className="inline-flex items-center gap-1.5 h-10 px-4 text-sm font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  恢复内置示例题库
                </button>
                <button
                  type="button"
                  onClick={() => setBankManagerOpen(true)}
                  className="h-10 px-4 text-sm font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
                >
                  打开题库管理
                </button>
              </div>
            </div>
          ) : inExamMode ? (
            <MockExamView
              key={`exam-${activeBank.id}`}
              bankId={activeBank.id}
              chapters={activeChapters}
              allQuestions={activeQuestions}
              wrongQuestionIds={wrongQuestionIds}
              customExamQueue={pendingExamQueue}
              onConsumeCustomExamQueue={handleConsumeCustomExamQueue}
              onOpenAiTargetedQuiz={handleOpenAiTargetedQuiz}
              onRemainingCountChange={setFocusRemainingCount}
              focusMode={focusMode}
              activeCharacter={activeCharacter}
              intimacyLevelInfo={intimacyLevelInfo}
              gameRecords={companionStore.gameRecords}
              onActiveExamQuestionChange={handleActiveExamContextChange}
              onAskAiExam={handleAskAiExam}
              onRecordGameAttempt={handleRecordGameAttempt}
              onCompleteRogueRun={handleCompleteRogueRun}
              onCompletePaperRun={handleCompletePaperRun}
              onCompleteRankedRun={handleCompleteRankedRun}
              onLiveGameContextChange={handleLiveGameContextChange}
              onFinishExam={handleFinishExam}
              onShareBattleReport={handleShareBattleReportToChat}
              onExit={() => {
                setPracticeQuestionId(null);
                setPracticeChapter('all');
                setInExamMode(false);
              }}
            />
          ) : activeTab === 'practice' ? (
            <PracticeView
              key={`practice-${activeBank.id}`}
              bankId={activeBank.id}
              chapters={activeChapters}
              allQuestions={activeQuestions}
              studyState={studyState}
              theme={prefs.theme}
              layoutMode={layoutMode}
              focusMode={focusMode}
              stemFontSize={stemFontSize}
              optionFontSize={optionFontSize}
              kaoshibaoShowMascot={kaoshibaoShowMascot}
              siteOnlineCount={siteOnlineCount}
              hasStudyChatUnread={studyChatUnread}
              hasUnreadAnnouncements={hasUnreadAnnouncements}
              onChangeLayoutMode={handleChangeLayoutMode}
              onChangeTheme={handleChangeTheme}
              onChangeStemFontSize={handleChangeStemFontSize}
              onChangeOptionFontSize={handleChangeOptionFontSize}
              onToggleKaoshibaoShowMascot={handleToggleKaoshibaoShowMascot}
              onOpenBankManager={() => setBankManagerOpen(true)}
              onOpenStudyChat={() => setStudyChatOpen(true)}
              onOpenAnnouncementHub={() => handleOpenHub('announcements')}
              onStartExam={() => setInExamMode(true)}
              onSelectTab={handleSelectTab}
              onToggleFocusMode={handleToggleFocusMode}
              onRemainingCountChange={setFocusRemainingCount}
              shuffleMode={prefs.shuffleMode}
              autoNextOnCorrect={prefs.autoNextOnCorrect}
              autoNextDelayMs={autoNextDelayMs}
              onChangeAutoNextDelayMs={handleChangeAutoNextDelayMs}
              wrongClearThreshold={wrongClearThreshold}
              onChangeWrongClearThreshold={handleChangeWrongClearThreshold}
              wrongSortBy={wrongSortBy}
              onChangeWrongSortBy={handleChangeWrongSortBy}
              wrongTimeFilter={wrongTimeFilter}
              onChangeWrongTimeFilter={handleChangeWrongTimeFilter}
              wrongOnlyWithNotes={wrongOnlyWithNotes}
              onToggleWrongOnlyWithNotes={handleToggleWrongOnlyWithNotes}
              wrongArchiveTab={wrongArchiveTab}
              onChangeWrongArchiveTab={handleChangeWrongArchiveTab}
              onResetWrongFilterPrefs={handleResetWrongFilterPrefs}
              showComboAnimation={showComboAnimation}
              showAffinityToast={showAffinityToast}
              onToggleShuffle={handleToggleShuffle}
              onToggleAutoNext={handleToggleAutoNext}
              onToggleShowComboAnimation={handleToggleShowComboAnimation}
              onToggleShowAffinityToast={handleToggleShowAffinityToast}
              resetVersion={resetVersion}
              onResetAnswerMarks={handleResetAnswerMarks}
              initialChapter={practiceChapter}
              onConsumeInitialChapter={() => setPracticeChapter('all')}
              initialQuestionId={practiceQuestionId}
              initialQuestionForceFresh={practiceForceFresh}
              onConsumeInitialQuestion={handleConsumeInitialQuestion}
              drillWrongOnly={drillWrongOnly}
              onEnterWrongDrill={handleStartWrongDrill}
              onExitWrongDrill={() => setDrillWrongOnly(false)}
              onOpenLegacyWrongList={() => {
                setInExamMode(false);
                setDrillWrongOnly(false);
                setActiveTab('wrong');
              }}
              onClearAllWrong={handleClearAllWrong}
              onToggleArchiveWrong={handleToggleArchiveWrong}
              onLaunchWrongTagExam={handleLaunchWrongTagExam}
              onOpenAiTargetedQuiz={handleOpenAiTargetedQuiz}
              customPracticeSession={customPracticeSession}
              onExitCustomSession={() => setCustomPracticeSession(null)}
              onRecordAttempt={handleRecordAttempt}
              onToggleBookmark={handleToggleBookmark}
              onRemoveWrong={handleRemoveWrong}
              onActiveQuestionChange={handleActivePracticeContextChange}
              onAskAiCurrent={handleAskAiCurrent}
              onShareQuestionToChat={handleShareQuestionToChat}
              onShareNoteToChat={handleShareNoteToChat}
              activeCharacter={activeCharacter}
              activeBond={activeBond}
              intimacyLevelInfo={intimacyLevelInfo}
              currentStreak={companionStore.currentStreak}
              isFever={isFever}
              isLateNightCare={isLateNightCare}
              dailyFortune={todayDailyFortune}
              liveAiComment={prefs.liveAiComment}
              onToggleLiveAiComment={handleToggleLiveAiComment}
              equippedTitle={equippedTitle}
              isGoldTitle={isGoldTitle}
              onOpenAchievements={() => handleOpenProgressSubTab('achievements')}
              onOpenMemoir={() => handleOpenProgressSubTab('memoir')}
              onDrawFortune={handleDrawFortune}
              onAskAiMnemonic={handleAskAiMnemonic}
              onOpenCharacterManager={() => setCharacterModalOpen(true)}
              activeBank={activeBank}
              aiConfig={aiConfig}
              onOpenAiSettings={() => setOpenAiSettingsNonce((n) => n + 1)}
              onApplySingleRepair={handleApplySingleQuestionRepair}
              onCloneBuiltinAndApply={handleCloneBuiltinWithRepairs}
              onOpenBankAudit={handleOpenBankAuditFromPractice}
            />
          ) : activeTab === 'wrong' ? (
            <WrongBookView
              key={`wrong-${activeBank.id}`}
              bankId={activeBank.id}
              chapters={activeChapters}
              allQuestions={activeQuestions}
              studyState={studyState}
              focusMode={focusMode}
              wrongClearThreshold={wrongClearThreshold}
              onChangeWrongClearThreshold={handleChangeWrongClearThreshold}
              sortBy={wrongSortBy}
              onChangeSortBy={handleChangeWrongSortBy}
              timeFilter={wrongTimeFilter}
              onChangeTimeFilter={handleChangeWrongTimeFilter}
              onlyWithNotes={wrongOnlyWithNotes}
              onToggleOnlyWithNotes={handleToggleWrongOnlyWithNotes}
              archiveTab={wrongArchiveTab}
              onChangeArchiveTab={handleChangeWrongArchiveTab}
              activeWrongQuestionId={activeWrongQuestionId}
              onSelectWrongQuestion={setActiveWrongQuestionId}
              onAskAiForWrong={handleAskAiForWrong}
              onStartWrongDrill={handleStartWrongDrill}
              onJumpToQuestion={handleJumpToQuestion}
              onRemoveWrong={handleRemoveWrong}
              onClearAllWrong={handleClearAllWrong}
              onToggleArchiveWrong={handleToggleArchiveWrong}
              onLaunchWrongTagExam={handleLaunchWrongTagExam}
              onGoPractice={() => handleSelectTab('practice')}
              onOpenAiTargetedQuiz={handleOpenAiTargetedQuiz}
              onShareNoteToChat={handleShareNoteToChat}
            />
          ) : activeTab === 'bank' ? (
            <QuestionBankView
              key={`bank-${activeBank.id}`}
              bank={activeBank}
              bankName={activeBank.name}
              chapters={activeChapters}
              allQuestions={activeQuestions}
              studyState={studyState}
              aiConfig={aiConfig}
              initialAuditOpenNonce={bankAuditLaunchNonce}
              onConsumeAuditOpenNonce={() => setBankAuditLaunchNonce(0)}
              onJumpToQuestion={handleJumpToQuestion}
              onToggleBookmark={handleToggleBookmark}
              onOpenBankManager={() => setBankManagerOpen(true)}
              onOpenAiImport={() => setAiImportOpen(true)}
              onOpenExcelImport={() => setExcelImportOpen(true)}
              onOpenAiSettings={() => setOpenAiSettingsNonce((n) => n + 1)}
              onApplyBatchRepairs={handleApplyBankQuestionRepairs}
              onCloneBuiltinAndApply={handleCloneBuiltinWithRepairs}
              onUndoLastRepair={handleUndoLastBankRepair}
              onOpenAiTargetedQuiz={handleOpenAiTargetedQuiz}
            />
          ) : (
            <ProgressView
              key={`progress-${activeBank.id}`}
              chapters={activeChapters}
              allQuestions={activeQuestions}
              studyState={studyState}
              activeBankName={activeBank.name}
              aiConfig={aiConfig}
              theme={prefs.theme}
              focusMode={focusMode}
              companionStore={companionStore}
              equippedTitle={equippedTitle}
              isGoldTitle={isGoldTitle}
              initialSubTab={progressSubTab}
              subTabNonce={progressSubTabNonce}
              onEquipTitle={handleEquipTitle}
              onSelectCharacter={handleSelectCharacter}
              onUpdateNicknameForChar={handleUpdateNicknameForChar}
              onSaveTheaterRecord={handleSaveTheaterRecord}
              onDeleteTheaterRecord={handleDeleteTheaterRecord}
              onUpdateOathMessage={handleUpdateOathMessage}
              onOpenCharacterManager={() => setCharacterModalOpen(true)}
              onPracticeChapter={handlePracticeChapter}
              onRedrillModule={handleRedrillModule}
              onOpenAiTargetedQuiz={handleOpenAiTargetedQuiz}
              onStartExam={() => setInExamMode(true)}
              onResetProgress={handleResetProgress}
              onOpenTimeCapsule={() => setTimeCapsuleOpen(true)}
            />
          )}
        </div>
      </main>

      {!isKaoshibaoImmersive && (
        <footer className="border-t border-line bg-surface mt-10 sm:mt-12">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-ink-3 text-center sm:text-left">
            <span>
              医考精练 · {activeBank?.name ?? '多学科医学刷题平台'}（共{' '}
              {activeQuestions.length} 题 · 共 {bankStore.banks.length} 套题库）
            </span>
            <span>
              {focusMode
                ? '多题库独立存储 · 5大主题 · 专注刷题模式'
                : '多题库独立存储 · 5大主题 · 2D/3D悬浮学伴 · 荣誉成就与三大刷题挑战'}
            </span>
          </div>
        </footer>
      )}

      {/* Practice-only Dynamic Combo HUD (hidden in Focus Mode) */}
      {showPracticeComboHud && (
        <ComboHud
          streak={companionStore.currentStreak}
          isFever={isFever}
          triggerNonce={comboTriggerNonce}
        />
      )}

      {/* Full-Screen Bond Level-Up Celebration Modal */}
      {!focusMode && (
        <AffinityLevelUpModal
          data={levelUpCelebration}
          onClose={() => setLevelUpCelebration(null)}
          onGoMemoir={() => {
            setLevelUpCelebration(null);
            handleOpenProgressSubTab('memoir');
          }}
        />
      )}

      {!focusMode && (
        <CompanionNotificationAnchor
          pill={showAffinityToast ? affinityPill : null}
          toasts={toasts}
          onDismissToast={dismissToast}
        />
      )}

      <BankManagerModal
        open={bankManagerOpen}
        banks={bankStore.banks}
        activeBankId={activeBankId}
        builtinDeleted={bankStore.builtinDeleted}
        onClose={handleCloseBankManager}
        onSelectBank={handleSelectBank}
        onRenameBank={handleRenameBank}
        onDeleteBank={handleDeleteBank}
        onRestoreBuiltin={handleRestoreBuiltin}
        onImportJsonBank={handleImportJsonBank}
        onMergeBanks={handleMergeBanks}
        onOpenAiImport={() => setAiImportOpen(true)}
        onOpenExcelImport={() => setExcelImportOpen(true)}
        onOpenTimeCapsule={() => setTimeCapsuleOpen(true)}
        onShareBankToChat={handleShareBankToChat}
        onOpenPublicRepo={() => handleOpenHub('repo')}
      />

      {!focusMode && !hubOpen && unreadModalAnnouncements.length > 0 && (
        <AnnouncementAutoPopupModal
          announcements={unreadModalAnnouncements}
          onDismiss={handleDismissAnnouncement}
          onOpenFullHub={() => handleOpenHub('announcements')}
          onImportJsonBank={handleImportJsonBank}
          onAdoptCharacter={handleCreateCharacter}
        />
      )}

      <AnnouncementRepoHubModal
        open={hubOpen}
        initialTab={hubInitialTab}
        localBanks={bankStore.banks}
        onClose={() => setHubOpen(false)}
        onGoPractice={() => {
          setHubOpen(false);
          setInExamMode(false);
          setActiveTab('practice');
        }}
        onImportJsonBank={handleImportJsonBank}
        onAdoptCharacter={handleCreateCharacter}
        onAnnouncementsChanged={() => void refreshPublicAnnouncements()}
      />

      <TimeCapsuleModal
        open={timeCapsuleOpen}
        onClose={() => setTimeCapsuleOpen(false)}
        onMergedBanksAndNotes={() => {
          setBankStore(loadBankStore());
        }}
      />

      <AiImportModal
        open={aiImportOpen}
        aiConfig={aiConfig}
        banks={bankStore.banks}
        onClose={handleCloseAiImport}
        onOpenAiSettings={() => setOpenAiSettingsNonce((n) => n + 1)}
        onOpenExcelImport={() => setExcelImportOpen(true)}
        onSaveNewBank={handleSaveNewAiBank}
        onAppendToBank={handleAppendAiBank}
      />

      <ExcelImportModal
        open={excelImportOpen}
        banks={bankStore.banks}
        onClose={handleCloseExcelImport}
        onSaveNewBank={handleSaveNewAiBank}
        onAppendToBank={handleAppendAiBank}
      />

      <AiTargetedQuizModal
        open={aiTargetedOpen}
        seed={aiTargetedSeed}
        aiConfig={aiConfig}
        activeBank={activeBank}
        allBanks={bankStore.banks}
        studyState={studyState}
        onClose={handleCloseAiTargeted}
        onOpenAiSettings={() => setOpenAiSettingsNonce((n) => n + 1)}
        onStartTempPractice={handleStartAiTempPractice}
        onStartMockExam={handleStartAiMockExam}
        onAppendToBank={handleAppendAiBank}
        onSaveNewBank={handleSaveNewAiBank}
      />

      <CharacterManagerModal
        open={characterModalOpen}
        theme={prefs.theme}
        mascotViewMode={prefs.mascotViewMode ?? 'paper2d'}
        mascotProportion={prefs.mascotProportion ?? 'normal'}
        mascotScale={prefs.mascotScale ?? 1}
        characters={companionStore.characters}
        activeCharacterId={activeCharacter.id}
        bondsByCharId={companionStore.bondsByCharId}
        deletedBuiltinCount={(companionStore.deletedBuiltinCardIds ?? []).length}
        aiConfig={aiConfig}
        onOpenAiSettings={() => setOpenAiSettingsNonce((n) => n + 1)}
        onClose={handleCloseCharacterModal}
        onSelectCharacter={handleSelectCharacter}
        onSaveCharacter={handleSaveCharacter}
        onCreateCharacter={handleCreateCharacter}
        onDeleteCharacter={handleDeleteCharacter}
        onResetBuiltinCharacter={handleResetBuiltinCharacter}
        onRestoreBuiltinCharacters={handleRestoreBuiltinCharacters}
        onUpdateToneTweak={handleUpdateToneTweak}
        onChangeMascotViewMode={handleChangeMascotViewMode}
        onChangeMascotProportion={handleChangeMascotProportion}
        onChangeMascotScale={handleChangeMascotScale}
        onTestMascotReaction={handleTestMascotReaction}
      />

      <StudyChatRoomDrawer
        open={studyChatOpen}
        onClose={() => setStudyChatOpen(false)}
        siteOnlineCount={siteOnlineCount}
        activeBankId={activeBank?.id ?? null}
        activeBankName={activeBank?.name ?? '当前题库'}
        activeBankQuestions={activeQuestions}
        equippedTitle={equippedTitle}
        isGoldTitle={isGoldTitle}
        activityText={currentActivityText}
        currentQuestionPayload={currentChatQuestionPayload}
        localQuestionIds={localQuestionIds}
        pendingShareQuestion={pendingShareQuestion}
        onConsumePendingShareQuestion={() => setPendingShareQuestion(null)}
        pendingShareBank={pendingShareBank}
        onConsumePendingShareBank={() => setPendingShareBank(null)}
        pendingShareNote={pendingShareNote}
        onConsumePendingShareNote={() => setPendingShareNote(null)}
        pendingShareBattleReport={pendingShareBattleReport}
        onConsumePendingShareBattleReport={() => setPendingShareBattleReport(null)}
        onJumpToQuestion={(questionId) => {
          handleJumpToQuestion(questionId);
          setStudyChatOpen(false);
        }}
        onImportBank={handleImportJsonBank}
        onAdoptCharacter={handleCreateCharacter}
        onProfileChange={handleStudyChatProfileChange}
        onActiveRoomChange={handleActiveStudyChatRoomChange}
        onUnreadChange={setStudyChatUnread}
      />

      <AiTutorWidget
        theme={prefs.theme}
        activeBankId={activeBank?.id ?? null}
        activeBankName={activeBank?.name ?? '医学综合题库'}
        aiConfig={aiConfig}
        onChangeAiConfig={setAiConfig}
        openSettingsNonce={openAiSettingsNonce}
        chapters={activeChapters}
        allQuestions={activeQuestions}
        studyState={studyState}
        activeTab={activeTab}
        inExamMode={inExamMode}
        activePracticeContext={activePracticeContext}
        activeWrongContext={activeWrongContext}
        activeExamContext={activeExamContext}
        wrongQuestions={wrongQuestions}
        openRequestNonce={openAiNonce}
        openPrefillPrompt={openAiPrefillPrompt}
        autoActionRequest={aiAutoActionRequest}
        onConsumeAutoActionRequest={() => setAiAutoActionRequest(null)}
        activeCharacter={activeCharacter}
        activeBond={activeBond}
        intimacyLevelInfo={intimacyLevelInfo}
        currentStreak={companionStore.currentStreak}
        isFever={isFever || liveGameContext.isGameFever}
        isLateNightCare={isLateNightCare}
        isStrictWarning={liveGameContext.isStrictWarning}
        companionPromptContext={companionPromptContext}
        liveAiComment={prefs.liveAiComment}
        onToggleLiveAiComment={handleToggleLiveAiComment}
        liveBubble={liveBubble}
        onDismissLiveBubble={dismissLiveBubble}
        equippedTitle={equippedTitle}
        isGoldTitle={isGoldTitle}
        onOpenCharacterManager={() => setCharacterModalOpen(true)}
        onUpdateNickname={handleUpdateNickname}
        onAwardFeynmanGrade={handleAwardFeynmanGrade}
        onAiQuerySent={handleAiQuerySent}
        onSelectWrongQuestion={setActiveWrongQuestionId}
        onGoPractice={() => handleSelectTab('practice')}
        mascotViewMode={prefs.mascotViewMode ?? 'paper2d'}
        mascotProportion={prefs.mascotProportion ?? 'normal'}
        mascotScale={prefs.mascotScale ?? 1}
        onChangeMascotViewMode={handleChangeMascotViewMode}
        onChangeMascotProportion={handleChangeMascotProportion}
        onChangeMascotScale={handleChangeMascotScale}
        mascotReaction={mascotReaction}
        suspendLive2d={
          focusMode ||
          characterModalOpen ||
          (isKaoshibaoImmersive && !kaoshibaoShowMascot)
        }
        hideFloatingOrb={
          focusMode || (isKaoshibaoImmersive && !kaoshibaoShowMascot)
        }
      />
      {focusMode && (
        <FocusPomodoroBar
          controller={pomodoroController}
          isOpen={pomodoroOpen}
          onClose={() => setPomodoroOpen(false)}
          toggleButtonRef={pomodoroToggleRef}
        />
      )}
    </div>
  );
}


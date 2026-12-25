import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Dices,
  Eye,
  Flame,
  Heart,
  RotateCcw,
  Share2,
  Shield,
  Sparkles,
  Swords,
  Trophy,
  X,
} from 'lucide-react';
import type { BattleReportPayload } from '../utils/chatRoomClient';
import type {
  ActivePracticeContext,
  Question,
} from '../types/quiz';
import type {
  CharacterCard,
  GameRecords,
  IntimacyLevelInfo,
} from '../types/companion';
import {
  getQuestionTypeLabel,
  gradeQuestion,
  isObjectiveQuestion,
  isSubjectiveQuestion,
} from '../utils/quizLogic';
import {
  clearSessionDraft,
  loadSessionDraft,
  saveSessionDraft,
} from '../utils/sessionPersistence';
import { GamePrivilegeBar } from './GamePrivilegeBar';
import {
  playCorrect,
  playDrawCard,
  playHeartDamage,
  playSkill,
  playWrong,
} from '../utils/soundEngine';

export interface RogueRunSummary {
  floor: number;
  bonusExp: number;
  answeredCorrect: number;
}

interface RoguelikeTowerGameProps {
  bankId: string | null;
  allQuestions: Question[];
  wrongQuestionIds: string[];
  activeCharacter: CharacterCard;
  intimacyLevelInfo: IntimacyLevelInfo;
  gameRecords: GameRecords;
  onActiveQuestionChange: (ctx: ActivePracticeContext | null) => void;
  onAskAi: () => void;
  onRecordQuestionAttempt?: (
    question: Question,
    selectedKeys: string[],
    isCorrect: boolean
  ) => void;
  onCompleteRun: (summary: RogueRunSummary) => void;
  onLiveContextChange?: (ctx: {
    isGameFever: boolean;
    isStrictWarning: boolean;
  }) => void;
  onShareBattleReport?: (report: BattleReportPayload) => void;
  onExit: () => void;
}

type RoguePhase = 'setup' | 'playing' | 'fate' | 'result';

interface FateCard {
  id: string;
  kind: 'buff' | 'gamble' | 'bond';
  title: string;
  badge: string;
  description: string;
  bondQuestion?: string;
  bondChoices?: Array<{
    label: string;
    isBest: boolean;
    reply: string;
  }>;
}

interface ActiveBuffs {
  doubleExp: boolean;
  wrongHeal: boolean;
  autoEliminate: boolean;
  comboBoost: boolean;
  gambleRemaining: number;
}

const EMPTY_BUFFS: ActiveBuffs = {
  doubleExp: false,
  wrongHeal: false,
  autoEliminate: false,
  comboBoost: false,
  gambleRemaining: 0,
};

interface RogueDraft {
  includeSubjective: boolean;
  phase: 'playing' | 'fate';
  hearts: number;
  floor: number;
  clearedFloors: number;
  streak: number;
  bonusExp: number;
  buffs: ActiveBuffs;
  currentQuestionId: string | null;
  usedIds: string[];
  selectedKeys: string[];
  eliminatedKeys: string[];
  submitted: boolean;
  lastResult: boolean | null;
  subjectiveRevealed: boolean;
  eventLog: string;
  eliminateLeft: number;
  shieldLeft: number;
  shieldActive: boolean;
  rerollLeft: number;
  fateCards: FateCard[];
}

function drawNextQuestion(
  pool: Question[],
  usedIds: Set<string>
): Question | null {
  if (pool.length === 0) return null;
  const unused = pool.filter((q) => !usedIds.has(q.id));
  const candidates = unused.length > 0 ? unused : pool;
  return candidates[Math.floor(Math.random() * candidates.length)] ?? null;
}

function buildFateChoices(charName: string): FateCard[] {
  const tacticalPool: FateCard[] = [
    {
      id: 'heal-kit',
      kind: 'buff',
      title: '急诊强心针',
      badge: '即时恢复',
      description: '立刻恢复 +1 点生命值（上限 5 颗心），并额外获得 +10 羁绊经验。',
    },
    {
      id: 'double-exp',
      kind: 'buff',
      title: '双倍亲密度光环',
      badge: '全局增益',
      description: '本局冲塔结算时的羁绊亲密度奖励翻倍（×2）！',
    },
    {
      id: 'wrong-heal',
      kind: 'buff',
      title: '错题雪耻回血',
      badge: '战术词条',
      description: '本局每答对 1 道曾进入错题本的题目，立即回复 +1 点生命值。',
    },
    {
      id: 'auto-eliminate',
      kind: 'buff',
      title: '统计直觉·排雷',
      badge: '战术词条',
      description: '本局后续所有选择题自动为你划掉 1 个错误干扰项！',
    },
    {
      id: 'combo-boost',
      kind: 'buff',
      title: '连击共振器',
      badge: '战术词条',
      description: '每达成 3 连对额外赠送 +15 羁绊经验，连击越稳收益越高。',
    },
  ];

  const gambleCard: FateCard = {
    id: 'risk-gamble',
    kind: 'gamble',
    title: '高危考场赌局',
    badge: '高风险高回报',
    description:
      '接下来 2 题全部答对：立刻回复 +1 心并获 +35 亲密度；若期间答错则额外扣 1 心！',
  };

  const bondCard: FateCard = {
    id: 'bond-event',
    kind: 'bond',
    title: `${charName}的塔间奇遇`,
    badge: '羁绊事件',
    description: `在塔层休息区偶遇 ${charName}，回应 TA 的考前默契提问，答对心意直接回血 +1 心并获 +25 亲密度！`,
    bondQuestion: `${charName}递给你一杯温热饮品：“爬到这一层了，要是考场上遇到一道拿不准的医学综合题，你第一步会先核对什么？”`,
    bondChoices: [
      {
        label: '先抓题干限定条件、排除绝对化干扰项，再回溯核心机制',
        isBest: true,
        reply: `${charName}露出了赞许的神情：“正是如此，前提和限定词不乱，思路绝不会跑偏。拿好这份补给继续登塔！”`,
      },
      {
        label: '闭眼三长一短选最短，全靠考场玄学碰运气',
        isBest: false,
        reply: `${charName}无奈摇头：“这可不行！不过看在你坦诚的份上，送你一点小鼓励，下层认真审题。”`,
      },
    ],
  };

  const shuffledTactical = [...tacticalPool].sort(() => Math.random() - 0.5);
  return [shuffledTactical[0], gambleCard, bondCard].sort(
    () => Math.random() - 0.5
  );
}

export function RoguelikeTowerGame({
  bankId,
  allQuestions,
  wrongQuestionIds,
  activeCharacter,
  intimacyLevelInfo,
  gameRecords,
  onActiveQuestionChange,
  onAskAi,
  onRecordQuestionAttempt,
  onCompleteRun,
  onLiveContextChange,
  onShareBattleReport,
  onExit,
}: RoguelikeTowerGameProps) {
  const objectivePool = useMemo(
    () => allQuestions.filter((q) => isObjectiveQuestion(q.type)),
    [allQuestions]
  );
  const wrongIdSet = useMemo(() => new Set(wrongQuestionIds), [wrongQuestionIds]);

  const [includeSubjective, setIncludeSubjective] = useState(
    objectivePool.length === 0
  );
  const [phase, setPhase] = useState<RoguePhase>('setup');
  const [hearts, setHearts] = useState(3);
  const [floor, setFloor] = useState(1);
  const [clearedFloors, setClearedFloors] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bonusExp, setBonusExp] = useState(0);
  const [buffs, setBuffs] = useState<ActiveBuffs>(EMPTY_BUFFS);

  const [currentQ, setCurrentQ] = useState<Question | null>(null);
  const [usedIds, setUsedIds] = useState<Set<string>>(new Set());
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [eliminatedKeys, setEliminatedKeys] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [lastResult, setLastResult] = useState<boolean | null>(null);
  const [subjectiveRevealed, setSubjectiveRevealed] = useState(false);
  const [eventLog, setEventLog] = useState('');

  // Privilege charges per run
  const [eliminateLeft, setEliminateLeft] = useState(2);
  const [shieldLeft, setShieldLeft] = useState(1);
  const [shieldActive, setShieldActive] = useState(false);
  const [rerollLeft, setRerollLeft] = useState(2);

  // Fate 3-pick modal state
  const [fateCards, setFateCards] = useState<FateCard[]>([]);
  const [activeBondCard, setActiveBondCard] = useState<FateCard | null>(null);
  const [bondReplyText, setBondReplyText] = useState('');
  const [absorbingCardId, setAbsorbingCardId] = useState<string | null>(null);
  const [heartDamageNonce, setHeartDamageNonce] = useState(0);
  const [skillAura, setSkillAura] = useState<{
    kind: 'shield' | 'eliminate';
    nonce: number;
  } | null>(null);
  const auraTimerRef = useRef<number | null>(null);
  const absorbTimerRef = useRef<number | null>(null);
  const [savedDraft, setSavedDraft] = useState<RogueDraft | null>(() => {
    const loaded = loadSessionDraft<RogueDraft>('rogue', bankId);
    return loaded?.data ?? null;
  });

  const triggerSkillAura = (kind: 'shield' | 'eliminate') => {
    if (auraTimerRef.current !== null) {
      window.clearTimeout(auraTimerRef.current);
    }
    setSkillAura({ kind, nonce: Date.now() });
    auraTimerRef.current = window.setTimeout(() => {
      auraTimerRef.current = null;
      setSkillAura(null);
    }, 700);
  };

  const activePool = useMemo(
    () => (includeSubjective ? allQuestions : objectivePool),
    [includeSubjective, allQuestions, objectivePool]
  );

  useEffect(() => {
    if (phase === 'setup') {
      const loaded = loadSessionDraft<RogueDraft>('rogue', bankId);
      setSavedDraft(loaded?.data ?? null);
    }
  }, [bankId, phase]);

  // Auto-save unfinished run draft whenever active state changes
  useEffect(() => {
    if (phase !== 'playing' && phase !== 'fate') return;
    const draft: RogueDraft = {
      includeSubjective,
      phase,
      hearts,
      floor,
      clearedFloors,
      streak,
      bonusExp,
      buffs,
      currentQuestionId: currentQ?.id ?? null,
      usedIds: Array.from(usedIds),
      selectedKeys,
      eliminatedKeys,
      submitted,
      lastResult,
      subjectiveRevealed,
      eventLog,
      eliminateLeft,
      shieldLeft,
      shieldActive,
      rerollLeft,
      fateCards,
    };
    saveSessionDraft('rogue', bankId, draft);
  }, [
    bankId,
    includeSubjective,
    phase,
    hearts,
    floor,
    clearedFloors,
    streak,
    bonusExp,
    buffs,
    currentQ?.id,
    usedIds,
    selectedKeys,
    eliminatedKeys,
    submitted,
    lastResult,
    subjectiveRevealed,
    eventLog,
    eliminateLeft,
    shieldLeft,
    shieldActive,
    rerollLeft,
    fateCards,
  ]);

  // Sync active question with AI Tutor
  useEffect(() => {
    if (phase === 'playing' && currentQ) {
      onActiveQuestionChange({
        question: currentQ,
        submitted,
        selectedKeys,
        lastResult,
        source: 'exam',
      });
    } else {
      onActiveQuestionChange(null);
    }
  }, [phase, currentQ, submitted, selectedKeys, lastResult, onActiveQuestionChange]);

  useEffect(() => {
    if (!onLiveContextChange) return;
    onLiveContextChange({
      isGameFever: (phase === 'playing' || phase === 'fate') && streak >= 5,
      isStrictWarning: false,
    });
  }, [phase, streak, onLiveContextChange]);

  useEffect(() => {
    return () => {
      if (auraTimerRef.current !== null) window.clearTimeout(auraTimerRef.current);
      if (absorbTimerRef.current !== null) window.clearTimeout(absorbTimerRef.current);
      onActiveQuestionChange(null);
      onLiveContextChange?.({ isGameFever: false, isStrictWarning: false });
    };
  }, [onActiveQuestionChange, onLiveContextChange]);

  const computeAutoEliminated = (q: Question, activeAuto: boolean): string[] => {
    if (!activeAuto || !q.options) return [];
    const wrongOpts = q.options
      .map((o) => o.key)
      .filter((k) => !q.correctAnswers.includes(k));
    if (wrongOpts.length <= 1) return [];
    return [wrongOpts[Math.floor(Math.random() * wrongOpts.length)]];
  };

  const loadQuestion = (nextUsed: Set<string>, nextBuffs: ActiveBuffs) => {
    const q = drawNextQuestion(activePool, nextUsed);
    if (!q) return;
    const updated = new Set(nextUsed);
    if (updated.size >= activePool.length) updated.clear();
    updated.add(q.id);
    setUsedIds(updated);
    setCurrentQ(q);
    setSelectedKeys([]);
    setSubmitted(false);
    setLastResult(null);
    setSubjectiveRevealed(false);
    setEliminatedKeys(computeAutoEliminated(q, nextBuffs.autoEliminate));
  };

  const startRun = () => {
    if (activePool.length === 0) return;
    clearSessionDraft('rogue', bankId);
    setSavedDraft(null);
    setHearts(3);
    setFloor(1);
    setClearedFloors(0);
    setStreak(0);
    setBonusExp(0);
    setBuffs(EMPTY_BUFFS);
    setEliminateLeft(2);
    setShieldLeft(1);
    setShieldActive(false);
    setRerollLeft(2);
    setEventLog('');
    setActiveBondCard(null);
    setBondReplyText('');
    const freshUsed = new Set<string>();
    loadQuestion(freshUsed, EMPTY_BUFFS);
    setPhase('playing');
  };

  const resumeSavedRun = () => {
    if (!savedDraft) return;
    const pool = savedDraft.includeSubjective ? allQuestions : objectivePool;
    if (pool.length === 0) {
      clearSessionDraft('rogue', bankId);
      setSavedDraft(null);
      return;
    }
    const restoredUsed = new Set(savedDraft.usedIds || []);
    const restoredQ =
      (savedDraft.currentQuestionId
        ? pool.find((q) => q.id === savedDraft.currentQuestionId)
        : null) ?? drawNextQuestion(pool, restoredUsed);

    setIncludeSubjective(Boolean(savedDraft.includeSubjective));
    setHearts(Math.max(1, savedDraft.hearts || 3));
    setFloor(Math.max(1, savedDraft.floor || 1));
    setClearedFloors(Math.max(0, savedDraft.clearedFloors || 0));
    setStreak(Math.max(0, savedDraft.streak || 0));
    setBonusExp(Math.max(0, savedDraft.bonusExp || 0));
    setBuffs(savedDraft.buffs ?? EMPTY_BUFFS);
    setUsedIds(restoredUsed);
    setCurrentQ(restoredQ);
    setSelectedKeys(savedDraft.selectedKeys ?? []);
    setEliminatedKeys(savedDraft.eliminatedKeys ?? []);
    setSubmitted(Boolean(savedDraft.submitted));
    setLastResult(savedDraft.lastResult ?? null);
    setSubjectiveRevealed(Boolean(savedDraft.subjectiveRevealed));
    setEventLog(savedDraft.eventLog ?? '');
    setEliminateLeft(savedDraft.eliminateLeft ?? 2);
    setShieldLeft(savedDraft.shieldLeft ?? 1);
    setShieldActive(Boolean(savedDraft.shieldActive));
    setRerollLeft(savedDraft.rerollLeft ?? 2);
    setFateCards(
      savedDraft.fateCards?.length
        ? savedDraft.fateCards
        : buildFateChoices(activeCharacter.name)
    );
    setActiveBondCard(null);
    setBondReplyText('');
    setPhase(savedDraft.phase === 'fate' ? 'fate' : 'playing');
  };

  const discardSavedRun = () => {
    clearSessionDraft('rogue', bankId);
    setSavedDraft(null);
  };

  const finishRun = (finalCleared: number, finalBonusExp: number) => {
    clearSessionDraft('rogue', bankId);
    setSavedDraft(null);
    const multiplier = buffs.doubleExp ? 2 : 1;
    const totalExp = (finalCleared * 3 + finalBonusExp) * multiplier;
    setBonusExp(totalExp);
    setPhase('result');
    onCompleteRun({
      floor: finalCleared,
      bonusExp: totalExp,
      answeredCorrect: finalCleared,
    });
  };

  const resolveAnswer = (isCorrect: boolean, keys: string[]) => {
    if (!currentQ || submitted) return;
    setSelectedKeys(keys);
    setSubmitted(true);
    setLastResult(isCorrect);
    onRecordQuestionAttempt?.(currentQ, keys, isCorrect);

    let nextHearts = hearts;
    let nextBonus = bonusExp;
    const nextBuffs = { ...buffs };
    const notes: string[] = [];

    if (isCorrect) {
      const nextStreak = streak + 1;
      playCorrect(nextStreak);
      setStreak(nextStreak);
      setClearedFloors((c) => c + 1);

      if (nextBuffs.wrongHeal && wrongIdSet.has(currentQ.id) && nextHearts < 5) {
        nextHearts += 1;
        notes.push('错题雪耻回血 +1♥');
      }
      if (nextBuffs.comboBoost && nextStreak % 3 === 0) {
        nextBonus += 15;
        notes.push('连击共振 +15 EXP');
      }
      if (nextBuffs.gambleRemaining > 0) {
        nextBuffs.gambleRemaining -= 1;
        if (nextBuffs.gambleRemaining === 0) {
          nextHearts = Math.min(5, nextHearts + 1);
          nextBonus += 35;
          notes.push('高危赌局大胜！+1♥ & +35 EXP');
        } else {
          notes.push('高危赌局进度 1/2');
        }
      }
    } else if (shieldActive) {
      playSkill();
      setShieldActive(false);
      notes.push(`${activeCharacter.name}的【替身护盾】替你挡下本次扣血并保住连击！`);
    } else {
      playWrong();
      setStreak(0);
      let dmg = 1;
      if (nextBuffs.gambleRemaining > 0) {
        dmg += 1;
        nextBuffs.gambleRemaining = 0;
        notes.push('高危赌局失手，额外扣 1♥！');
      }
      nextHearts = Math.max(0, nextHearts - dmg);
      if (nextHearts < hearts) {
        playHeartDamage();
        setHeartDamageNonce((n) => n + 1);
      }
    }

    setHearts(nextHearts);
    setBonusExp(nextBonus);
    setBuffs(nextBuffs);
    setEventLog(notes.join(' · '));
  };

  const handleOptionClick = (key: string) => {
    if (!currentQ || submitted || eliminatedKeys.includes(key)) return;
    if (currentQ.type === 'single') {
      const ok = gradeQuestion(currentQ, [key]);
      resolveAnswer(ok, [key]);
    } else if (currentQ.type === 'multiple') {
      setSelectedKeys((prev) =>
        prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
      );
    }
  };

  const handleNextFloor = () => {
    if (hearts <= 0) {
      finishRun(clearedFloors, bonusExp);
      return;
    }

    const nextFloor = floor + 1;
    setFloor(nextFloor);
    setEventLog('');

    // Open Fate 3-Pick every 3 floors climbed!
    if (clearedFloors > 0 && clearedFloors % 3 === 0 && lastResult === true) {
      setFateCards(buildFateChoices(activeCharacter.name));
      setActiveBondCard(null);
      setBondReplyText('');
      playDrawCard();
      setPhase('fate');
      return;
    }

    loadQuestion(usedIds, buffs);
  };

  const applyFateCard = (card: FateCard) => {
    if (absorbingCardId) return;
    if (card.kind === 'bond') {
      setActiveBondCard(card);
      return;
    }
    setAbsorbingCardId(card.id);
    if (absorbTimerRef.current !== null) {
      window.clearTimeout(absorbTimerRef.current);
    }
    absorbTimerRef.current = window.setTimeout(() => {
      absorbTimerRef.current = null;
      setAbsorbingCardId(null);
      const nextBuffs = { ...buffs };
      if (card.id === 'heal-kit') {
        setHearts((h) => Math.min(5, h + 1));
        setBonusExp((e) => e + 10);
        setEventLog('急诊强心针生效：生命 +1♥，经验 +10');
      } else if (card.id === 'double-exp') {
        nextBuffs.doubleExp = true;
        setEventLog('已激活：双倍亲密度光环！');
      } else if (card.id === 'wrong-heal') {
        nextBuffs.wrongHeal = true;
        setEventLog('已激活：错题雪耻回血！');
      } else if (card.id === 'auto-eliminate') {
        nextBuffs.autoEliminate = true;
        setEventLog('已激活：解题直觉·每题自动排 1 错项！');
      } else if (card.id === 'combo-boost') {
        nextBuffs.comboBoost = true;
        setEventLog('已激活：连击共振器！');
      } else if (card.id === 'risk-gamble') {
        nextBuffs.gambleRemaining = 2;
        setEventLog('高危考场赌局开启：连对 2 题赢大奖！');
      }
      setBuffs(nextBuffs);
      playSkill();
      setPhase('playing');
      loadQuestion(usedIds, nextBuffs);
    }, 280);
  };

  const handleChooseBondReply = (choice: {
    label: string;
    isBest: boolean;
    reply: string;
  }) => {
    setBondReplyText(choice.reply);
    if (choice.isBest) {
      playSkill();
      setHearts((h) => Math.min(5, h + 1));
      setBonusExp((e) => e + 25);
    } else {
      setBonusExp((e) => e + 8);
    }
  };

  // Privilege handlers
  const handleUseEliminate = () => {
    if (!currentQ || !currentQ.options || submitted || eliminateLeft <= 0) return;
    const wrongAvailable = currentQ.options
      .map((o) => o.key)
      .filter(
        (k) => !currentQ.correctAnswers.includes(k) && !eliminatedKeys.includes(k)
      );
    if (wrongAvailable.length === 0) return;
    const countToCross = Math.min(2, wrongAvailable.length);
    const chosen = [...wrongAvailable]
      .sort(() => Math.random() - 0.5)
      .slice(0, countToCross);
    setEliminatedKeys((prev) => [...prev, ...chosen]);
    setSelectedKeys((prev) => prev.filter((k) => !chosen.includes(k)));
    setEliminateLeft((n) => n - 1);
    playSkill();
    triggerSkillAura('eliminate');
  };

  const handleUseShield = () => {
    if (shieldLeft <= 0 || shieldActive || submitted) return;
    setShieldActive(true);
    setShieldLeft((n) => n - 1);
    playSkill();
    triggerSkillAura('shield');
  };

  const handleUseReroll = () => {
    if (rerollLeft <= 0) return;
    if (phase === 'fate') {
      setFateCards(buildFateChoices(activeCharacter.name));
      setActiveBondCard(null);
      setBondReplyText('');
      setRerollLeft((n) => n - 1);
      playDrawCard();
      return;
    }
    if (phase === 'playing' && !submitted) {
      setRerollLeft((n) => n - 1);
      playSkill();
      loadQuestion(usedIds, buffs);
    }
  };

  if (phase === 'setup') {
    return (
      <div className="max-w-2xl mx-auto bg-surface border border-line rounded-xl p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5 pb-4 border-b border-line-soft">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-ink flex items-center gap-2">
              <Swords className="w-5 h-5 text-brand-text" aria-hidden="true" />
              命运肉鸽冲塔
            </h2>
            <span className="text-xs font-mono font-semibold text-brand-text bg-brand-soft border border-brand-border px-2.5 py-1 rounded-lg tabular-nums">
              最高纪录：{gameRecords.rogueBestFloor} 层
            </span>
          </div>
          <p className="text-sm text-ink-3 leading-relaxed">
            初始 3 颗生命值，逐层挑战随机题目。每攀登 3 层开启「命运三选一」抽取战术词条、高危赌局或伴学角色奇遇事件；单局达 15 层即可解锁成就「冲塔狂魔」！
          </p>
        </div>

        {savedDraft && (
          <div className="p-4 rounded-xl bg-brand-soft border border-brand-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-brand-text">
                检测到未结算的冲塔进度：第 {savedDraft.floor} 层
              </p>
              <p className="text-xs text-ink-2 tabular-nums">
                剩余生命 {savedDraft.hearts} 颗心 · 已通关 {savedDraft.clearedFloors} 层
                {savedDraft.phase === 'fate' ? ' · 待选命运词条' : ''}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={resumeSavedRun}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
              >
                继续上次对局
              </button>
              <button
                type="button"
                onClick={discardSavedRun}
                className="px-3 py-2 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line rounded-lg cursor-pointer"
              >
                重新开始
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="p-3 rounded-xl bg-elevated border border-line">
            <div className="text-lg font-bold font-mono text-ink tabular-nums">
              {gameRecords.rogueBestFloor}F
            </div>
            <div className="text-[11px] text-ink-3 mt-0.5">历史最高塔层</div>
          </div>
          <div className="p-3 rounded-xl bg-elevated border border-line">
            <div className="text-lg font-bold font-mono text-brand-text tabular-nums">
              {gameRecords.rogueRuns}
            </div>
            <div className="text-[11px] text-ink-3 mt-0.5">累计冲塔次数</div>
          </div>
          <div className="p-3 rounded-xl bg-elevated border border-line">
            <div className="text-lg font-bold font-mono text-ink tabular-nums">
              {activePool.length}
            </div>
            <div className="text-[11px] text-ink-3 mt-0.5">当前题池题数</div>
          </div>
        </div>

        <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-elevated border border-line cursor-pointer select-none">
          <div>
            <div className="text-xs font-semibold text-ink">包含主观题自评</div>
            <div className="text-[11px] text-ink-3 mt-0.5">
              开启后将混入名词解释、简答题与综合计算题（需自评掌握度）
            </div>
          </div>
          <input
            type="checkbox"
            checked={includeSubjective}
            onChange={(e) => setIncludeSubjective(e.target.checked)}
            className="w-4 h-4 accent-[var(--color-brand)] cursor-pointer"
          />
        </label>

        {activePool.length === 0 ? (
          <p className="text-xs text-err-text">
            当前题库暂无符合条件的题目，请开启“包含主观题自评”或切换题库。
          </p>
        ) : (
          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={onExit}
              className="px-4 py-2 text-sm font-medium text-ink-2 hover:text-ink cursor-pointer"
            >
              返回练习
            </button>
            <button
              type="button"
              onClick={startRun}
              className="inline-flex items-center gap-1.5 px-6 py-2.5 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
            >
              <Swords className="w-4 h-4" aria-hidden="true" />
              开始登塔挑战
            </button>
          </div>
        )}
      </div>
    );
  }

  if (phase === 'result') {
    const isNewRecord = clearedFloors > gameRecords.rogueBestFloor && clearedFloors > 0;
    return (
      <div className="max-w-xl mx-auto bg-surface border border-line rounded-2xl p-6 sm:p-8 text-center space-y-5">
        <div className="w-14 h-14 rounded-2xl bg-brand-soft border border-brand-border mx-auto flex items-center justify-center">
          <Trophy className="w-7 h-7 text-brand-text" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <p className="text-xs font-semibold text-brand-text">
            命运肉鸽冲塔 · 结算报告
          </p>
          <h2 className="text-3xl font-bold font-mono text-ink tabular-nums">
            成功登至第 {clearedFloors} 层
          </h2>
          {isNewRecord && (
            <span className="inline-block px-2.5 py-0.5 text-xs font-semibold text-star-text bg-star-bg rounded-full">
              打破个人最高纪录！
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 text-center">
          <div className="p-3.5 rounded-xl bg-elevated border border-line">
            <div className="text-lg font-bold font-mono text-brand-text tabular-nums">
              +{bonusExp} EXP
            </div>
            <div className="text-xs text-ink-3 mt-0.5">
              {activeCharacter.name} 亲密度收获
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-elevated border border-line">
            <div className="text-lg font-bold font-mono text-ink tabular-nums">
              {clearedFloors >= 15 ? '达成 15 层！' : `距成就差 ${Math.max(0, 15 - clearedFloors)} 层`}
            </div>
            <div className="text-xs text-ink-3 mt-0.5">「冲塔狂魔」目标</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {onShareBattleReport && (
            <button
              type="button"
              onClick={() =>
                onShareBattleReport({
                  sourceKind: 'tower',
                  title: '命运肉鸽冲塔',
                  scoreLabel: `第 ${clearedFloors} 层`,
                  accuracy: clearedFloors > 0 ? Math.min(100, Math.round((clearedFloors / (clearedFloors + 3)) * 100)) : 0,
                  detailLabel: `亲密度 +${bonusExp} EXP${isNewRecord ? ' · 新纪录' : ''}`,
                  streak: streak,
                  rankBadge: isNewRecord ? '刷新纪录' : clearedFloors >= 15 ? '冲塔狂魔' : undefined,
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer"
            >
              <Share2 className="w-4 h-4" aria-hidden="true" />
              晒到自习室
            </button>
          )}
          <button
            type="button"
            onClick={startRun}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            再来一局
          </button>
          <button
            type="button"
            onClick={() => setPhase('setup')}
            className="px-4 py-2.5 text-sm font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
          >
            返回设置
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'fate') {
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <div className="bg-surface border border-brand-border rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-brand-text">
                已连克 {clearedFloors} 层 · 触发塔间奇遇
              </p>
              <h2 className="text-xl font-bold text-ink mt-0.5">
                命运三选一 · 择一增益继续登塔
              </h2>
            </div>
            {intimacyLevelInfo.level >= 4 && rerollLeft > 0 && !activeBondCard && (
              <button
                type="button"
                onClick={handleUseReroll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer"
              >
                <Dices className="w-3.5 h-3.5" aria-hidden="true" />
                命运重掷 · 刷新词条（剩 {rerollLeft}）
              </button>
            )}
          </div>

          {activeBondCard ? (
            <div className="p-5 rounded-xl bg-elevated border border-brand-border space-y-4">
              <div className="flex items-center gap-2 text-sm font-bold text-brand-text">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                {activeBondCard.title}
              </div>
              <p className="text-sm text-ink leading-relaxed">
                {activeBondCard.bondQuestion}
              </p>

              {bondReplyText ? (
                <div className="space-y-3">
                  <p className="p-3.5 rounded-xl bg-surface border border-line text-sm text-ink-2 leading-relaxed">
                    {bondReplyText}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveBondCard(null);
                      setPhase('playing');
                      loadQuestion(usedIds, buffs);
                    }}
                    className="px-5 py-2 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
                  >
                    收下补给，进入第 {floor} 层
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeBondCard.bondChoices?.map((ch, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleChooseBondReply(ch)}
                      className="w-full p-3.5 text-left text-sm font-medium text-ink bg-surface border border-line hover:border-brand hover:bg-brand-soft rounded-xl transition-colors cursor-pointer"
                    >
                      {ch.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 [perspective:900px]">
              {fateCards.map((card, idx) => (
                <button
                  key={`${card.id}-${floor}`}
                  type="button"
                  disabled={Boolean(absorbingCardId)}
                  onClick={() => applyFateCard(card)}
                  style={{
                    animationDelay:
                      absorbingCardId === card.id ? '0ms' : `${idx * 95}ms`,
                  }}
                  className={`p-4 rounded-xl bg-elevated border border-line hover:border-brand hover:bg-brand-soft text-left flex flex-col justify-between gap-3 transition-colors cursor-pointer ${
                    absorbingCardId === card.id
                      ? 'fate-card-absorb border-brand bg-brand-soft'
                      : 'fate-card-fan'
                  }`}
                >
                  <div className="space-y-2">
                    <span
                      className={`inline-block px-2 py-0.5 text-[10.5px] font-semibold rounded-md ${
                        card.kind === 'gamble'
                          ? 'bg-err-bg text-err-text border border-err-border'
                          : card.kind === 'bond'
                          ? 'bg-star-bg text-star-text'
                          : 'bg-brand-soft text-brand-text border border-brand-border'
                      }`}
                    >
                      {card.badge}
                    </span>
                    <h3 className="text-sm font-bold text-ink">{card.title}</h3>
                    <p className="text-xs text-ink-2 leading-relaxed">
                      {card.description}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-brand-text">
                    选择此项 →
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // Playing phase
  const isSubj = currentQ ? isSubjectiveQuestion(currentQ.type) : false;

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      {/* Top Rogue Status Bar */}
      <div className="bg-surface border border-line rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <span
            key={`floor-${floor}`}
            className="floor-roll-up inline-block px-2.5 py-1 text-xs font-mono font-bold text-white bg-brand rounded-lg tabular-nums"
          >
            第 {floor} 层
          </span>
          <div
            key={`hearts-${heartDamageNonce}`}
            className={`flex items-center gap-1 ${
              heartDamageNonce > 0 ? 'heart-shatter' : ''
            }`}
            aria-label={`剩余生命 ${hearts} 颗心`}
          >
            {Array.from({ length: 5 }).map((_, i) => (
              <Heart
                key={i}
                className={`w-4 h-4 transition-transform ${
                  i < hearts
                    ? 'text-err-solid fill-current'
                    : 'text-line'
                }`}
                aria-hidden="true"
              />
            ))}
          </div>
          {streak >= 2 && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand-text tabular-nums">
              <Flame className="w-3.5 h-3.5" aria-hidden="true" />
              {streak} 连克
            </span>
          )}
          {shieldActive && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-ok-text bg-ok-bg border border-ok-border rounded-md">
              <Shield className="w-3 h-3" aria-hidden="true" />
              护盾生效中
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onAskAi}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            问AI求助
          </button>
          <button
            type="button"
            onClick={() => finishRun(clearedFloors, bonusExp)}
            className="px-2.5 py-1.5 text-xs font-medium text-ink-2 hover:text-ink bg-elevated border border-line rounded-lg cursor-pointer"
          >
            结算退场
          </button>
        </div>
      </div>

      {/* Active Buffs Bar */}
      {(buffs.doubleExp ||
        buffs.wrongHeal ||
        buffs.autoEliminate ||
        buffs.comboBoost ||
        buffs.gambleRemaining > 0) && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {buffs.doubleExp && (
            <span className="px-2 py-0.5 rounded-md bg-brand-soft border border-brand-border text-brand-text font-semibold">
              双倍亲密度 ×2
            </span>
          )}
          {buffs.wrongHeal && (
            <span className="px-2 py-0.5 rounded-md bg-ok-bg border border-ok-border text-ok-text font-semibold">
              错题回血
            </span>
          )}
          {buffs.autoEliminate && (
            <span className="px-2 py-0.5 rounded-md bg-elevated border border-line text-ink-2 font-medium">
              直觉排雷
            </span>
          )}
          {buffs.comboBoost && (
            <span className="px-2 py-0.5 rounded-md bg-star-bg text-star-text font-semibold">
              连击共振
            </span>
          )}
          {buffs.gambleRemaining > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-err-bg border border-err-border text-err-text font-semibold">
              高危赌局（剩 {buffs.gambleRemaining} 题）
            </span>
          )}
        </div>
      )}

      {/* Question Card */}
      {currentQ && (
        <article className="relative bg-surface border border-line rounded-xl p-5 sm:p-6 overflow-hidden">
          {skillAura && (
            <div
              key={skillAura.nonce}
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 rounded-xl z-20 ${
                skillAura.kind === 'shield'
                  ? 'skill-aura-shield'
                  : 'skill-aura-eliminate'
              }`}
            />
          )}
          <div
            key={`${currentQ.id}-${floor}`}
            className="space-y-5 question-card-enter"
          >
          <div className="flex items-center gap-2 text-xs text-ink-3 pb-3 border-b border-line-soft">
            <span className="font-semibold text-brand-text">
              {currentQ.chapterLabel}
            </span>
            <span>·</span>
            <span>{getQuestionTypeLabel(currentQ.type)}</span>
            {wrongIdSet.has(currentQ.id) && (
              <>
                <span>·</span>
                <span className="text-err-text font-medium">错题本宿敌</span>
              </>
            )}
          </div>

          <h3 className="text-base sm:text-lg font-semibold text-ink leading-relaxed whitespace-pre-line">
            {currentQ.stem}
          </h3>

          {currentQ.options && (
            <div className="space-y-2.5">
              {currentQ.options.map((opt) => {
                const isCrossed = eliminatedKeys.includes(opt.key);
                const isSelected = selectedKeys.includes(opt.key);
                const isCorrectOpt = currentQ.correctAnswers.includes(opt.key);

                let cls =
                  'border-line bg-surface hover:border-brand text-ink';
                let animCls = '';
                if (isCrossed) {
                  cls =
                    'border-line bg-subtle text-ink-3 line-through opacity-45 cursor-not-allowed';
                } else if (submitted) {
                  if (isCorrectOpt) {
                    cls = 'border-ok-border bg-ok-bg text-ink';
                    if (lastResult === true || isSelected) {
                      animCls = 'option-correct-sweep';
                    }
                  } else if (isSelected) {
                    cls = 'border-err-border bg-err-bg text-ink';
                    animCls = 'option-wrong-shake';
                  } else {
                    cls = 'border-line bg-surface text-ink-3 opacity-75';
                  }
                } else if (isSelected) {
                  cls = 'border-brand bg-brand-soft text-ink';
                }

                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={submitted || isCrossed}
                    onClick={() => handleOptionClick(opt.key)}
                    className={`w-full min-h-[48px] px-4 py-3 text-left border rounded-xl transition-colors flex items-start gap-3 ${
                      submitted || isCrossed ? '' : 'cursor-pointer'
                    } ${cls} ${animCls}`}
                  >
                    <span className="w-6 h-6 rounded-md border border-line text-xs font-mono font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      {opt.key}
                    </span>
                    <span className="text-sm leading-relaxed">{opt.text}</span>
                  </button>
                );
              })}

              {currentQ.type === 'multiple' && !submitted && (
                <button
                  type="button"
                  disabled={selectedKeys.length === 0}
                  onClick={() =>
                    resolveAnswer(
                      gradeQuestion(currentQ, selectedKeys),
                      selectedKeys
                    )
                  }
                  className="px-5 py-2 text-sm font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-40 rounded-lg cursor-pointer"
                >
                  提交多选（已选 {selectedKeys.length} 项）
                </button>
              )}
            </div>
          )}

          {isSubj && !submitted && (
            <div className="space-y-3">
              {!subjectiveRevealed ? (
                <button
                  type="button"
                  onClick={() => setSubjectiveRevealed(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
                >
                  <Eye className="w-4 h-4" aria-hidden="true" />
                  查看参考答案并自评
                </button>
              ) : (
                <div className="space-y-3">
                  <div className="p-4 rounded-xl bg-elevated border border-line text-sm text-ink-2 whitespace-pre-line">
                    <div className="font-semibold text-brand-text mb-1">
                      参考答案：{currentQ.answerSummary}
                    </div>
                    {currentQ.explanation}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => resolveAnswer(true, [])}
                      className="inline-flex items-center gap-1 px-4 py-2 text-xs font-semibold text-white bg-ok-solid rounded-lg cursor-pointer"
                    >
                      <Check className="w-4 h-4" aria-hidden="true" />
                      已掌握（过关）
                    </button>
                    <button
                      type="button"
                      onClick={() => resolveAnswer(false, [])}
                      className="inline-flex items-center gap-1 px-4 py-2 text-xs font-semibold text-err-text bg-err-bg border border-err-border rounded-lg cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                      未掌握（扣血）
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {submitted && (
            <div className="pt-4 border-t border-line space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`text-sm font-bold ${
                    lastResult ? 'text-ok-text' : 'text-err-text'
                  }`}
                >
                  {lastResult
                    ? '本层过关！'
                    : hearts <= 0
                    ? '生命值归零，冲塔结束'
                    : '受到伤害，稳住心态！'}
                </span>
                {eventLog && (
                  <span className="text-xs font-semibold text-brand-text">
                    {eventLog}
                  </span>
                )}
              </div>

              <div className="p-3.5 rounded-xl bg-elevated border border-line text-xs text-ink-2 leading-relaxed">
                <span className="font-semibold text-ink">答案：</span>
                <span className="font-semibold text-brand-text">
                  {currentQ.answerSummary}
                </span>
                <p className="mt-1 whitespace-pre-line">{currentQ.explanation}</p>
              </div>

              <button
                type="button"
                onClick={handleNextFloor}
                className="w-full sm:w-auto px-5 py-2.5 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
              >
                {hearts <= 0 ? '查看结算报告' : '前往下一层 →'}
              </button>
            </div>
          )}
          </div>
        </article>
      )}

      {/* Shared Per-Character Intimacy Privilege Bar */}
      <GamePrivilegeBar
        characterName={activeCharacter.name}
        intimacyLevel={intimacyLevelInfo.level}
        eliminateLeft={eliminateLeft}
        canEliminate={Boolean(currentQ?.options) && !submitted}
        onUseEliminate={handleUseEliminate}
        shieldLeft={shieldLeft}
        shieldActive={shieldActive}
        canShield={!submitted}
        onUseShield={handleUseShield}
        rerollLeft={rerollLeft}
        canReroll={!submitted}
        onUseReroll={handleUseReroll}
      />
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Check,
  FileCheck2,
  RotateCcw,
  ScrollText,
  Share2,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import type { BattleReportPayload } from '../utils/chatRoomClient';
import type { ActivePracticeContext, Question } from '../types/quiz';
import type {
  CharacterCard,
  GameRecords,
  IntimacyLevelInfo,
} from '../types/companion';
import {
  getQuestionTypeLabel,
  gradeQuestion,
  isObjectiveQuestion,
} from '../utils/quizLogic';
import {
  clearSessionDraft,
  loadSessionDraft,
  saveSessionDraft,
} from '../utils/sessionPersistence';
import { GamePrivilegeBar } from './GamePrivilegeBar';
import {
  playCorrect,
  playHeartDamage,
  playSkill,
  playStamp,
  playWrong,
} from '../utils/soundEngine';

export interface PaperDefenseSummary {
  finalIF: number;
  rankLabel: string;
  reachedCns: boolean;
  correctCount: number;
}

interface ReviewerDefenseGameProps {
  bankId: string | null;
  allQuestions: Question[];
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
  onCompleteRun: (summary: PaperDefenseSummary) => void;
  onLiveContextChange?: (ctx: {
    isGameFever: boolean;
    isStrictWarning: boolean;
  }) => void;
  onShareBattleReport?: (report: BattleReportPayload) => void;
  onExit: () => void;
}

type PaperPhase = 'setup' | 'playing' | 'result';

interface PaperDraft {
  impactFactor: number;
  patience: number;
  correctCount: number;
  streak: number;
  currentQuestionId: string | null;
  usedIds: string[];
  selectedKeys: string[];
  eliminatedKeys: string[];
  submitted: boolean;
  lastResult: boolean | null;
  reviewerQuote: string;
  companionComeback: string;
  eliminateLeft: number;
  shieldLeft: number;
  shieldActive: boolean;
  rerollLeft: number;
}

const REVIEWER_2_QUOTES = [
  'Reviewer #2: “作者连这个统计前提都能搞混？建议重新补修基础生物统计学后再投稿。”',
  'Reviewer #2: “该结论的统计学依据存在致命硬伤，我对整篇手稿的严谨性深表怀疑。”',
  'Reviewer #2: “这种低级误判出现在讨论区令人震惊，请给出有说服力的 Rebuttal，否则建议直接拒稿。”',
  'Reviewer #2: “数据本身有点意思，但作者对检验效能和误差的理解显然还需要大修。”',
];

function getJournalTier(impactFactor: number): {
  label: string;
  isCns: boolean;
} {
  if (impactFactor >= 15) return { label: 'CNS 顶刊接收', isCns: true };
  if (impactFactor >= 10) return { label: 'SCI 一区 Top', isCns: false };
  if (impactFactor >= 5) return { label: 'SCI 二区期刊', isCns: false };
  if (impactFactor >= 2.5) return { label: 'SCI 三区期刊', isCns: false };
  return { label: '普刊初审中', isCns: false };
}

function getPatienceLabel(patience: number): string {
  if (patience >= 3) return '小修 (Minor Revision)';
  if (patience === 2) return '大修 (Major Revision)';
  if (patience === 1) return '拒稿边缘 (Reject & Resubmit)';
  return '已拒稿 (Rejected)';
}

export function ReviewerDefenseGame({
  bankId,
  allQuestions,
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
}: ReviewerDefenseGameProps) {
  const objectivePool = useMemo(
    () => allQuestions.filter((q) => isObjectiveQuestion(q.type)),
    [allQuestions]
  );

  const [phase, setPhase] = useState<PaperPhase>('setup');
  const [impactFactor, setImpactFactor] = useState(1.0);
  const [patience, setPatience] = useState(3);
  const [correctCount, setCorrectCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [published, setPublished] = useState(false);

  const [currentQ, setCurrentQ] = useState<Question | null>(null);
  const [usedIds, setUsedIds] = useState<Set<string>>(new Set());
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [eliminatedKeys, setEliminatedKeys] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [lastResult, setLastResult] = useState<boolean | null>(null);
  const [reviewerQuote, setReviewerQuote] = useState('');
  const [companionComeback, setCompanionComeback] = useState('');

  // Privileges
  const [eliminateLeft, setEliminateLeft] = useState(2);
  const [shieldLeft, setShieldLeft] = useState(1);
  const [shieldActive, setShieldActive] = useState(false);
  const [rerollLeft, setRerollLeft] = useState(2);
  const [displayedIF, setDisplayedIF] = useState(1.0);
  const displayedIFRef = useRef(1.0);
  const [stampOverlay, setStampOverlay] = useState<{
    nonce: number;
    label: string;
    sub: string;
  } | null>(null);
  const [critiqueShakeNonce, setCritiqueShakeNonce] = useState(0);
  const stampTimerRef = useRef<number | null>(null);
  const [savedDraft, setSavedDraft] = useState<PaperDraft | null>(() => {
    const loaded = loadSessionDraft<PaperDraft>('paper', bankId);
    return loaded?.data ?? null;
  });

  // Smoothly roll displayed Impact Factor value on changes
  useEffect(() => {
    const from = displayedIFRef.current;
    const to = impactFactor;
    if (Math.abs(to - from) < 0.01) {
      displayedIFRef.current = to;
      setDisplayedIF(to);
      return;
    }
    let rafId = 0;
    const duration = 460;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const val = from + (to - from) * eased;
      displayedIFRef.current = val;
      setDisplayedIF(val);
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        displayedIFRef.current = to;
        setDisplayedIF(to);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [impactFactor]);

  const triggerStampOverlay = (label: string, sub: string) => {
    playStamp();
    if (stampTimerRef.current !== null) {
      window.clearTimeout(stampTimerRef.current);
    }
    setStampOverlay({ nonce: Date.now(), label, sub });
    stampTimerRef.current = window.setTimeout(() => {
      stampTimerRef.current = null;
      setStampOverlay(null);
    }, 1580);
  };

  useEffect(() => {
    if (phase === 'setup') {
      const loaded = loadSessionDraft<PaperDraft>('paper', bankId);
      setSavedDraft(loaded?.data ?? null);
    }
  }, [bankId, phase]);

  useEffect(() => {
    if (phase !== 'playing') return;
    const draft: PaperDraft = {
      impactFactor,
      patience,
      correctCount,
      streak,
      currentQuestionId: currentQ?.id ?? null,
      usedIds: Array.from(usedIds),
      selectedKeys,
      eliminatedKeys,
      submitted,
      lastResult,
      reviewerQuote,
      companionComeback,
      eliminateLeft,
      shieldLeft,
      shieldActive,
      rerollLeft,
    };
    saveSessionDraft('paper', bankId, draft);
  }, [
    bankId,
    phase,
    impactFactor,
    patience,
    correctCount,
    streak,
    currentQ?.id,
    usedIds,
    selectedKeys,
    eliminatedKeys,
    submitted,
    lastResult,
    reviewerQuote,
    companionComeback,
    eliminateLeft,
    shieldLeft,
    shieldActive,
    rerollLeft,
  ]);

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
      isGameFever: phase === 'playing' && streak >= 5,
      isStrictWarning: phase === 'playing' && patience === 1,
    });
  }, [phase, streak, patience, onLiveContextChange]);

  useEffect(() => {
    return () => {
      if (stampTimerRef.current !== null) window.clearTimeout(stampTimerRef.current);
      onActiveQuestionChange(null);
      onLiveContextChange?.({ isGameFever: false, isStrictWarning: false });
    };
  }, [onActiveQuestionChange, onLiveContextChange]);

  const drawQuestion = (prevUsed: Set<string>) => {
    if (objectivePool.length === 0) return;
    const unused = objectivePool.filter((q) => !prevUsed.has(q.id));
    const list = unused.length > 0 ? unused : objectivePool;
    const q = list[Math.floor(Math.random() * list.length)];
    const nextUsed = new Set(unused.length > 0 ? prevUsed : []);
    nextUsed.add(q.id);
    setUsedIds(nextUsed);
    setCurrentQ(q);
    setSelectedKeys([]);
    setEliminatedKeys([]);
    setSubmitted(false);
    setLastResult(null);
    setReviewerQuote('');
    setCompanionComeback('');
  };

  const startDefense = () => {
    if (objectivePool.length === 0) return;
    clearSessionDraft('paper', bankId);
    setSavedDraft(null);
    setImpactFactor(1.0);
    setPatience(3);
    setCorrectCount(0);
    setStreak(0);
    setPublished(false);
    setEliminateLeft(2);
    setShieldLeft(1);
    setShieldActive(false);
    setRerollLeft(2);
    drawQuestion(new Set());
    setPhase('playing');
  };

  const resumeSavedDefense = () => {
    if (!savedDraft || objectivePool.length === 0) {
      clearSessionDraft('paper', bankId);
      setSavedDraft(null);
      return;
    }
    const restoredUsed = new Set(savedDraft.usedIds || []);
    const matchedQ = savedDraft.currentQuestionId
      ? objectivePool.find((q) => q.id === savedDraft.currentQuestionId)
      : null;
    setImpactFactor(Math.max(1.0, savedDraft.impactFactor || 1.0));
    setPatience(Math.max(1, savedDraft.patience || 3));
    setCorrectCount(Math.max(0, savedDraft.correctCount || 0));
    setStreak(Math.max(0, savedDraft.streak || 0));
    setPublished(false);
    setUsedIds(restoredUsed);
    if (matchedQ) {
      setCurrentQ(matchedQ);
      setSelectedKeys(savedDraft.selectedKeys ?? []);
      setEliminatedKeys(savedDraft.eliminatedKeys ?? []);
      setSubmitted(Boolean(savedDraft.submitted));
      setLastResult(savedDraft.lastResult ?? null);
      setReviewerQuote(savedDraft.reviewerQuote ?? '');
      setCompanionComeback(savedDraft.companionComeback ?? '');
    } else {
      drawQuestion(restoredUsed);
    }
    setEliminateLeft(savedDraft.eliminateLeft ?? 2);
    setShieldLeft(savedDraft.shieldLeft ?? 1);
    setShieldActive(Boolean(savedDraft.shieldActive));
    setRerollLeft(savedDraft.rerollLeft ?? 2);
    setPhase('playing');
  };

  const discardSavedDefense = () => {
    clearSessionDraft('paper', bankId);
    setSavedDraft(null);
  };

  const settleDefense = (
    didPublish: boolean,
    finalIF: number,
    totalCorrect: number
  ) => {
    clearSessionDraft('paper', bankId);
    setSavedDraft(null);
    const roundedIF = Number(finalIF.toFixed(1));
    const tier = getJournalTier(roundedIF);
    setPublished(didPublish);
    setPhase('result');
    onCompleteRun({
      finalIF: didPublish ? roundedIF : Math.max(1.0, Number((roundedIF * 0.6).toFixed(1))),
      rankLabel: didPublish ? tier.label : '遗憾拒稿（经验已保留）',
      reachedCns: didPublish && tier.isCns,
      correctCount: totalCorrect,
    });
  };

  const resolveRebuttal = (isCorrect: boolean, keys: string[]) => {
    if (!currentQ || submitted) return;
    setSelectedKeys(keys);
    setSubmitted(true);
    setLastResult(isCorrect);
    onRecordQuestionAttempt?.(currentQ, keys, isCorrect);

    if (isCorrect) {
      const nextStreak = streak + 1;
      playCorrect(nextStreak);
      const gain = Number((1.4 + Math.min(1.6, nextStreak * 0.35)).toFixed(1));
      const prevIF = impactFactor;
      const nextIF = Number((impactFactor + gain).toFixed(1));
      setStreak(nextStreak);
      setCorrectCount((c) => c + 1);
      setImpactFactor(nextIF);
      if (prevIF < 15 && nextIF >= 15) {
        triggerStampOverlay('ACCEPTED · CNS', `突破顶刊线 IF ${nextIF.toFixed(1)}`);
      } else if (prevIF < 10 && nextIF >= 10) {
        triggerStampOverlay('SCI Q1 TOP', `跃升一区 IF ${nextIF.toFixed(1)}`);
      } else if (prevIF < 5 && nextIF >= 5) {
        triggerStampOverlay('ACCEPTED · Q2', `突破 IF ${nextIF.toFixed(1)}`);
      }
      setReviewerQuote(
        `Editor: “Rebuttal 逻辑严密，统计方法无懈可击！影响因子提升 +${gain.toFixed(
          1
        )} → IF ${nextIF.toFixed(1)}！”`
      );
      setCompanionComeback(
        nextIF >= 15
          ? `${activeCharacter.name}：“已经跨过 CNS 顶刊线了！你可以现在见好就收光荣发表，或继续刷高 IF 纪录。”`
          : `${activeCharacter.name}：“漂亮地怼回去了，审稿人哑口无言，趁热打铁！”`
      );
    } else if (shieldActive) {
      playSkill();
      setShieldActive(false);
      setReviewerQuote(
        'Reviewer #2 正准备拍案而起，但你的 Rebuttal 附上了滴水不漏的补充分析！'
      );
      setCompanionComeback(
        `${activeCharacter.name}：“【替身护盾】生效，我替你把审稿人安抚住了，耐心值和连击都没掉！”`
      );
    } else {
      playWrong();
      playHeartDamage();
      setStreak(0);
      const nextPatience = Math.max(0, patience - 1);
      setPatience(nextPatience);
      setCritiqueShakeNonce((n) => n + 1);
      setReviewerQuote(
        REVIEWER_2_QUOTES[Math.floor(Math.random() * REVIEWER_2_QUOTES.length)]
      );
      setCompanionComeback(
        nextPatience === 0
          ? `${activeCharacter.name}：“别气馁，Reviewer #2 本来就爱刁难人！收好这份错题复盘，改稿重投！”`
          : `${activeCharacter.name}：“别被审稿人的阴阳怪气吓到，把这道统计学考点吃透，下一轮把场子找回来！”`
      );
    }
  };

  const handleOptionClick = (key: string) => {
    if (!currentQ || submitted || eliminatedKeys.includes(key)) return;
    if (currentQ.type === 'single') {
      resolveRebuttal(gradeQuestion(currentQ, [key]), [key]);
    } else if (currentQ.type === 'multiple') {
      setSelectedKeys((prev) =>
        prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
      );
    }
  };

  const handleUseEliminate = () => {
    if (!currentQ?.options || submitted || eliminateLeft <= 0) return;
    const wrongAvail = currentQ.options
      .map((o) => o.key)
      .filter(
        (k) => !currentQ.correctAnswers.includes(k) && !eliminatedKeys.includes(k)
      );
    if (wrongAvail.length === 0) return;
    const picked = [...wrongAvail]
      .sort(() => Math.random() - 0.5)
      .slice(0, Math.min(2, wrongAvail.length));
    setEliminatedKeys((prev) => [...prev, ...picked]);
    setSelectedKeys((prev) => prev.filter((k) => !picked.includes(k)));
    setEliminateLeft((n) => n - 1);
    playSkill();
  };

  const handleUseShield = () => {
    if (shieldLeft <= 0 || shieldActive || submitted) return;
    setShieldActive(true);
    setShieldLeft((n) => n - 1);
    playSkill();
  };

  const handleUseReroll = () => {
    if (rerollLeft <= 0 || submitted) return;
    setRerollLeft((n) => n - 1);
    playSkill();
    drawQuestion(usedIds);
  };

  if (phase === 'setup') {
    return (
      <div className="max-w-2xl mx-auto bg-surface border border-line rounded-xl p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5 pb-4 border-b border-line-soft">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-ink flex items-center gap-2">
              <ScrollText className="w-5 h-5 text-brand-text" aria-hidden="true" />
              审稿人论文保卫战
            </h2>
            <span className="text-xs font-mono font-semibold text-brand-text bg-brand-soft border border-brand-border px-2.5 py-1 rounded-lg tabular-nums">
              最高 IF {gameRecords.paperBestIF.toFixed(1)}
            </span>
          </div>
          <p className="text-sm text-ink-3 leading-relaxed">
            手稿从 <strong className="text-ink">IF 1.0</strong> 起投，逐题回应 Reviewer #2 的毒舌统计学质询。答对推高影响因子（冲刺 IF 5.0 → 15.0 → CNS 顶刊接收）；共有 3 格审稿耐心（小修 → 大修 → 拒稿边缘），也可随时「见好就收」光荣发表！
          </p>
        </div>

        {savedDraft && (
          <div className="p-4 rounded-xl bg-brand-soft border border-brand-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-brand-text">
                检测到未发表的手稿进度：IF {savedDraft.impactFactor.toFixed(1)}
              </p>
              <p className="text-xs text-ink-2 tabular-nums">
                当前状态：{getPatienceLabel(savedDraft.patience)} · 已成功回应{' '}
                {savedDraft.correctCount} 条意见
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={resumeSavedDefense}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
              >
                继续上次对局
              </button>
              <button
                type="button"
                onClick={discardSavedDefense}
                className="px-3 py-2 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line rounded-lg cursor-pointer"
              >
                重新开始
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 text-center">
          <div className="p-3.5 rounded-xl bg-elevated border border-line">
            <div className="text-lg font-bold font-mono text-brand-text tabular-nums">
              IF {gameRecords.paperBestIF.toFixed(1)}
            </div>
            <div className="text-[11px] text-ink-3 mt-0.5">历史最高影响因子</div>
          </div>
          <div className="p-3.5 rounded-xl bg-elevated border border-line">
            <div className="text-sm font-bold text-ink truncate">
              {gameRecords.paperBestRank}
            </div>
            <div className="text-[11px] text-ink-3 mt-1">历史最高期刊战绩</div>
          </div>
        </div>

        {objectivePool.length === 0 ? (
          <p className="text-xs text-err-text">
            当前题库暂无客观选择题，请切换包含选择题的题库来迎战 Reviewer #2。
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
              onClick={startDefense}
              className="inline-flex items-center gap-1.5 px-6 py-2.5 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
            >
              <FileCheck2 className="w-4 h-4" aria-hidden="true" />
              提交手稿 · 开始保卫战
            </button>
          </div>
        )}
      </div>
    );
  }

  if (phase === 'result') {
    const tier = getJournalTier(impactFactor);
    return (
      <div className="relative max-w-xl mx-auto bg-surface border border-line rounded-2xl p-6 sm:p-8 text-center space-y-5 overflow-hidden">
        {published && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-5 right-5 stamp-accepted-slam border-[3px] border-ok-solid text-ok-text bg-ok-bg/90 rounded-lg px-3 py-1 font-mono font-black tracking-widest text-xs uppercase shadow-md"
          >
            ACCEPTED
          </div>
        )}
        <div className="w-14 h-14 rounded-2xl bg-brand-soft border border-brand-border mx-auto flex items-center justify-center">
          <Award className="w-7 h-7 text-brand-text" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <p className="text-xs font-semibold text-brand-text">
            {published ? '录用通知 (Decision: Accept)' : '退稿通知 (Decision: Reject)'}
          </p>
          <h2 className="text-3xl font-bold font-mono text-ink tabular-nums">
            {published ? `IF ${impactFactor.toFixed(1)} · ${tier.label}` : '遗憾被 Reviewer #2 拒稿'}
          </h2>
          <p className="text-xs text-ink-3">
            本轮成功回应 {correctCount} 条审稿意见
            {published && tier.isCns ? ' · 已达成「顶刊收割机」成就目标！' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {onShareBattleReport && (
            <button
              type="button"
              onClick={() =>
                onShareBattleReport({
                  sourceKind: 'defense',
                  title: '审稿人论文保卫战',
                  scoreLabel: published ? `IF ${impactFactor.toFixed(1)}` : '遗憾退稿',
                  accuracy: published ? Math.min(100, Math.round((correctCount / (correctCount + 2)) * 100)) : Math.min(80, correctCount * 10),
                  detailLabel: `回应 ${correctCount} 条审稿意见`,
                  streak,
                  rankBadge: published ? tier.label : 'Reject',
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
            onClick={startDefense}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            改稿重投
          </button>
          <button
            type="button"
            onClick={() => setPhase('setup')}
            className="px-4 py-2.5 text-sm font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
          >
            返回大厅
          </button>
        </div>
      </div>
    );
  }

  const tier = getJournalTier(impactFactor);

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      {/* Paper Status Bar */}
      <div className="bg-surface border border-line rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="px-2.5 py-1 text-sm font-mono font-bold text-white bg-brand rounded-lg tabular-nums">
              IF {displayedIF.toFixed(1)}
            </span>
            <span
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg border ${
                tier.isCns
                  ? 'bg-star-bg text-star-text border-brand-border'
                  : 'bg-brand-soft text-brand-text border-brand-border'
              }`}
            >
              {tier.label}
            </span>
            {shieldActive && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-ok-text bg-ok-bg border border-ok-border rounded-md">
                <Shield className="w-3 h-3" aria-hidden="true" />
                护盾生效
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
              disabled={correctCount === 0}
              onClick={() => settleDefense(true, impactFactor, correctCount)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-ok-solid hover:opacity-90 disabled:opacity-40 rounded-lg cursor-pointer"
            >
              <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
              见好就收 · 发表
            </button>
          </div>
        </div>

        {/* Patience Meter & IF Progress */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-ink-3">审稿人耐心</span>
              <span
                className={`font-semibold ${
                  patience <= 1 ? 'text-err-text' : 'text-ink-2'
                }`}
              >
                {getPatienceLabel(patience)}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {[1, 2, 3].map((slot) => (
                <div
                  key={slot}
                  className={`h-2 rounded-full transition-colors ${
                    slot <= patience
                      ? patience === 1
                        ? 'bg-err-solid'
                        : 'bg-brand'
                      : 'bg-subtle'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] tabular-nums">
              <span className="text-ink-3">CNS 顶刊线进度 (IF 15.0)</span>
              <span className="font-mono font-semibold text-brand-text">
                {Math.min(100, Math.round((impactFactor / 15) * 100))}%
              </span>
            </div>
            <div className="h-2 bg-subtle rounded-full overflow-hidden">
              <div
                className="h-full bg-brand rounded-full transition-all duration-300"
                style={{
                  width: `${Math.min(100, Math.round((impactFactor / 15) * 100))}%`,
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Reviewer Question Card */}
      {currentQ && (
        <article className="relative bg-surface border border-line rounded-xl p-5 sm:p-6 overflow-hidden">
          {stampOverlay && (
            <div
              key={stampOverlay.nonce}
              aria-hidden="true"
              className="pointer-events-none absolute top-10 right-6 z-20 stamp-accepted-slam border-[3px] border-ok-solid bg-ok-bg/95 text-ok-text rounded-xl px-4 py-2 shadow-xl text-center"
            >
              <div className="font-mono font-black tracking-widest text-sm uppercase">
                {stampOverlay.label}
              </div>
              <div className="text-[11px] font-semibold mt-0.5">
                {stampOverlay.sub}
              </div>
            </div>
          )}

          <div key={currentQ.id} className="space-y-5 question-card-enter">
          <div className="flex items-center gap-2 text-xs text-ink-3 pb-3 border-b border-line-soft">
            <span className="font-semibold text-err-text">Reviewer #2 质询</span>
            <span>·</span>
            <span>{currentQ.chapterLabel}</span>
            <span>·</span>
            <span>{getQuestionTypeLabel(currentQ.type)}</span>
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

                let cls = 'border-line bg-surface hover:border-brand text-ink';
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
                    resolveRebuttal(
                      gradeQuestion(currentQ, selectedKeys),
                      selectedKeys
                    )
                  }
                  className="px-5 py-2 text-sm font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-40 rounded-lg cursor-pointer"
                >
                  提交 Rebuttal（已选 {selectedKeys.length} 项）
                </button>
              )}
            </div>
          )}

          {submitted && (
            <div className="pt-4 border-t border-line space-y-3">
              <div
                key={`critique-${critiqueShakeNonce}-${lastResult ? 'ok' : 'err'}`}
                className={`p-3.5 rounded-xl border text-xs leading-relaxed space-y-1.5 ${
                  lastResult
                    ? 'bg-ok-bg border-ok-border text-ok-text'
                    : 'bg-err-bg border-err-border text-err-text reviewer-critique-shake'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  {lastResult ? (
                    <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <X className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{reviewerQuote}</span>
                </div>
                {companionComeback && (
                  <p className="text-ink font-medium">{companionComeback}</p>
                )}
              </div>

              <div className="p-3.5 rounded-xl bg-elevated border border-line text-xs text-ink-2">
                <span className="font-semibold text-ink">标准解析：</span>
                <span className="font-semibold text-brand-text">
                  {currentQ.answerSummary}
                </span>
                <p className="mt-1 whitespace-pre-line">{currentQ.explanation}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {patience <= 0 ? (
                  <button
                    type="button"
                    onClick={() => settleDefense(false, impactFactor, correctCount)}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-err-solid rounded-lg cursor-pointer"
                  >
                    查看拒稿复盘报告
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => drawQuestion(usedIds)}
                      className="px-5 py-2.5 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
                    >
                      迎战下一条审稿意见 →
                    </button>
                    {impactFactor >= 15 && (
                      <button
                        type="button"
                        onClick={() =>
                          settleDefense(true, impactFactor, correctCount)
                        }
                        className="px-4 py-2.5 text-sm font-semibold text-white bg-ok-solid rounded-lg cursor-pointer"
                      >
                        立即发表 CNS 顶刊！
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
          </div>
        </article>
      )}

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

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  Award,
  Flame,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Shield,
  Sparkles,
  Timer,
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
  playSkill,
  playTickUrgent,
  playWrong,
} from '../utils/soundEngine';

export interface HeartbeatRunSummary {
  score: number;
  rankLabel: string;
  isKing: boolean;
  correctCount: number;
}

interface HeartbeatRankedGameProps {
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
  onCompleteRun: (summary: HeartbeatRunSummary) => void;
  onLiveContextChange?: (ctx: {
    isGameFever: boolean;
    isStrictWarning: boolean;
  }) => void;
  onShareBattleReport?: (report: BattleReportPayload) => void;
  onExit: () => void;
}

type RankedPhase = 'setup' | 'playing' | 'result';

interface RankedDraft {
  timeLeftMs: number;
  score: number;
  combo: number;
  bestCombo: number;
  correctCount: number;
  answeredCount: number;
  currentQuestionId: string | null;
  usedIds: string[];
  selectedKeys: string[];
  eliminatedKeys: string[];
  timeDeltaTag: string;
  eliminateLeft: number;
  shieldLeft: number;
  shieldActive: boolean;
  rerollLeft: number;
}

export function resolveStatisticalRank(score: number): {
  label: string;
  isKing: boolean;
} {
  if (score >= 2600) {
    return { label: '巅峰医学王者', isKing: true };
  }
  if (score >= 1600) {
    return { label: '极速医学达人', isKing: false };
  }
  if (score >= 800) {
    return { label: '稳健冲刺精英', isKing: false };
  }
  return { label: '潜力医学新星', isKing: false };
}

export function HeartbeatRankedGame({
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
}: HeartbeatRankedGameProps) {
  const objectivePool = useMemo(
    () => allQuestions.filter((q) => isObjectiveQuestion(q.type)),
    [allQuestions]
  );

  const [phase, setPhase] = useState<RankedPhase>('setup');
  const [timeLeftMs, setTimeLeftMs] = useState(60000);
  const [paused, setPaused] = useState(false);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);

  const [currentQ, setCurrentQ] = useState<Question | null>(null);
  const [usedIds, setUsedIds] = useState<Set<string>>(new Set());
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [eliminatedKeys, setEliminatedKeys] = useState<string[]>([]);
  const [flashResult, setFlashResult] = useState<'ok' | 'err' | 'shield' | null>(
    null
  );
  const [timeDeltaTag, setTimeDeltaTag] = useState<string>('');
  const [deltaPop, setDeltaPop] = useState<{
    nonce: number;
    text: string;
    kind: 'ok' | 'err' | 'shield';
  } | null>(null);
  const deltaPopTimerRef = useRef<number | null>(null);

  // Privileges
  const [eliminateLeft, setEliminateLeft] = useState(2);
  const [shieldLeft, setShieldLeft] = useState(1);
  const [shieldActive, setShieldActive] = useState(false);
  const [rerollLeft, setRerollLeft] = useState(2);
  const [savedDraft, setSavedDraft] = useState<RankedDraft | null>(() => {
    const loaded = loadSessionDraft<RankedDraft>('ranked', bankId);
    return loaded && loaded.data.timeLeftMs > 500 ? loaded.data : null;
  });

  const nextTimerRef = useRef<number | null>(null);
  const settledRef = useRef(false);
  const pausedRef = useRef(paused);
  const pendingDrawAfterPauseRef = useRef(false);
  const scoreRef = useRef(0);
  const correctRef = useRef(0);
  const lastDraftSaveAtRef = useRef(0);
  const latestDraftRef = useRef<RankedDraft | null>(null);
  const lastUrgentSecRef = useRef<number | null>(null);
  pausedRef.current = paused;
  scoreRef.current = score;
  correctRef.current = correctCount;

  const clearNextTimer = () => {
    if (nextTimerRef.current !== null) {
      window.clearTimeout(nextTimerRef.current);
      nextTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (phase === 'setup') {
      const loaded = loadSessionDraft<RankedDraft>('ranked', bankId);
      setSavedDraft(
        loaded && loaded.data.timeLeftMs > 500 ? loaded.data : null
      );
    }
  }, [bankId, phase]);

  // Keep latest draft snapshot up to date and throttle localStorage writes (never spam every 100ms)
  useEffect(() => {
    if (phase !== 'playing' || timeLeftMs <= 0 || settledRef.current) {
      latestDraftRef.current = null;
      return;
    }
    const snapshot: RankedDraft = {
      timeLeftMs,
      score,
      combo,
      bestCombo,
      correctCount,
      answeredCount,
      currentQuestionId: currentQ?.id ?? null,
      usedIds: Array.from(usedIds),
      selectedKeys,
      eliminatedKeys,
      timeDeltaTag,
      eliminateLeft,
      shieldLeft,
      shieldActive,
      rerollLeft,
    };
    latestDraftRef.current = snapshot;
    const now = Date.now();
    if (paused || now - lastDraftSaveAtRef.current >= 1800) {
      lastDraftSaveAtRef.current = now;
      saveSessionDraft('ranked', bankId, snapshot);
    }
  }, [
    bankId,
    phase,
    paused,
    timeLeftMs,
    score,
    combo,
    bestCombo,
    correctCount,
    answeredCount,
    currentQ?.id,
    usedIds,
    selectedKeys,
    eliminatedKeys,
    timeDeltaTag,
    eliminateLeft,
    shieldLeft,
    shieldActive,
    rerollLeft,
  ]);

  // Immediately save on meaningful state events (answer/question change/privilege use)
  useEffect(() => {
    if (phase === 'playing' && latestDraftRef.current && !settledRef.current) {
      lastDraftSaveAtRef.current = Date.now();
      saveSessionDraft('ranked', bankId, latestDraftRef.current);
    }
  }, [bankId, phase, answeredCount, currentQ?.id, eliminateLeft, shieldLeft, rerollLeft]);

  useEffect(() => {
    if (!onLiveContextChange) return;
    onLiveContextChange({
      isGameFever: phase === 'playing' && combo >= 5,
      isStrictWarning: false,
    });
  }, [phase, combo, onLiveContextChange]);

  useEffect(() => {
    return () => {
      clearNextTimer();
      if (deltaPopTimerRef.current !== null) {
        window.clearTimeout(deltaPopTimerRef.current);
      }
      if (latestDraftRef.current && !settledRef.current) {
        saveSessionDraft('ranked', bankId, latestDraftRef.current);
      }
      onActiveQuestionChange(null);
      onLiveContextChange?.({ isGameFever: false, isStrictWarning: false });
    };
  }, [bankId, onActiveQuestionChange, onLiveContextChange]);

  // Sync current question with AI tutor
  useEffect(() => {
    if (phase === 'playing' && currentQ) {
      onActiveQuestionChange({
        question: currentQ,
        submitted: flashResult !== null,
        selectedKeys,
        lastResult: flashResult === 'ok' ? true : flashResult === 'err' ? false : null,
        source: 'exam',
      });
    } else {
      onActiveQuestionChange(null);
    }
  }, [phase, currentQ, flashResult, selectedKeys, onActiveQuestionChange]);

  // Pause/resume pending next-question timer so pausing never silently swaps questions
  useEffect(() => {
    if (paused) {
      if (nextTimerRef.current !== null) {
        clearNextTimer();
        pendingDrawAfterPauseRef.current = true;
      }
      return;
    }
    if (pendingDrawAfterPauseRef.current && phase === 'playing' && !settledRef.current) {
      pendingDrawAfterPauseRef.current = false;
      drawQuestion(usedIds);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, phase]);

  // 100ms precision countdown timer + restrained heartbeat tick once per integer second in final 10s
  useEffect(() => {
    if (phase !== 'playing' || paused) {
      lastUrgentSecRef.current = null;
      return;
    }
    const interval = window.setInterval(() => {
      setTimeLeftMs((prev) => {
        const next = Math.max(0, prev - 100);
        const sec = Math.ceil(next / 1000);
        if (next > 0 && sec <= 10 && sec >= 1 && lastUrgentSecRef.current !== sec) {
          lastUrgentSecRef.current = sec;
          playTickUrgent();
        } else if (sec > 10) {
          lastUrgentSecRef.current = null;
        }
        if (next === 0 && !settledRef.current) {
          settledRef.current = true;
          latestDraftRef.current = null;
          clearSessionDraft('ranked', bankId);
          setSavedDraft(null);
          clearNextTimer();
          const finalScore = scoreRef.current;
          const rank = resolveStatisticalRank(finalScore);
          setPhase('result');
          onCompleteRun({
            score: finalScore,
            rankLabel: rank.label,
            isKing: rank.isKing,
            correctCount: correctRef.current,
          });
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(interval);
  }, [bankId, phase, paused, onCompleteRun]);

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
    setFlashResult(null);
  };

  const startRanked = () => {
    if (objectivePool.length === 0) return;
    clearNextTimer();
    clearSessionDraft('ranked', bankId);
    setSavedDraft(null);
    settledRef.current = false;
    setTimeLeftMs(60000);
    setPaused(false);
    setScore(0);
    setCombo(0);
    setBestCombo(0);
    setCorrectCount(0);
    setAnsweredCount(0);
    setTimeDeltaTag('');
    setEliminateLeft(2);
    setShieldLeft(1);
    setShieldActive(false);
    setRerollLeft(2);
    drawQuestion(new Set());
    setPhase('playing');
  };

  const resumeSavedRanked = () => {
    if (!savedDraft || objectivePool.length === 0) {
      clearSessionDraft('ranked', bankId);
      setSavedDraft(null);
      return;
    }
    clearNextTimer();
    settledRef.current = false;
    const restoredUsed = new Set(savedDraft.usedIds || []);
    const matchedQ = savedDraft.currentQuestionId
      ? objectivePool.find((q) => q.id === savedDraft.currentQuestionId)
      : null;
    setTimeLeftMs(Math.max(1000, savedDraft.timeLeftMs || 60000));
    setPaused(true); // Resume paused so player isn't ambushed mid-countdown
    setScore(Math.max(0, savedDraft.score || 0));
    setCombo(Math.max(0, savedDraft.combo || 0));
    setBestCombo(Math.max(0, savedDraft.bestCombo || 0));
    setCorrectCount(Math.max(0, savedDraft.correctCount || 0));
    setAnsweredCount(Math.max(0, savedDraft.answeredCount || 0));
    setTimeDeltaTag(savedDraft.timeDeltaTag ?? '');
    setEliminateLeft(savedDraft.eliminateLeft ?? 2);
    setShieldLeft(savedDraft.shieldLeft ?? 1);
    setShieldActive(Boolean(savedDraft.shieldActive));
    setRerollLeft(savedDraft.rerollLeft ?? 2);
    setUsedIds(restoredUsed);
    if (matchedQ) {
      setCurrentQ(matchedQ);
      setSelectedKeys(savedDraft.selectedKeys ?? []);
      setEliminatedKeys(savedDraft.eliminatedKeys ?? []);
      setFlashResult(null);
    } else {
      drawQuestion(restoredUsed);
    }
    setPhase('playing');
  };

  const discardSavedRanked = () => {
    clearSessionDraft('ranked', bankId);
    setSavedDraft(null);
  };

  const submitAnswer = (isCorrect: boolean, keys: string[]) => {
    if (!currentQ || flashResult !== null || paused) return;
    setSelectedKeys(keys);
    setAnsweredCount((n) => n + 1);
    onRecordQuestionAttempt?.(currentQ, keys, isCorrect);

    const fireDeltaPop = (text: string, kind: 'ok' | 'err' | 'shield') => {
      if (deltaPopTimerRef.current !== null) {
        window.clearTimeout(deltaPopTimerRef.current);
      }
      setDeltaPop({ nonce: Date.now(), text, kind });
      deltaPopTimerRef.current = window.setTimeout(() => {
        deltaPopTimerRef.current = null;
        setDeltaPop(null);
      }, 940);
    };

    if (isCorrect) {
      const nextCombo = combo + 1;
      playCorrect(nextCombo);
      const multiplier = 1 + Math.min(2.0, (nextCombo - 1) * 0.25);
      const gained = Math.round(120 * multiplier);
      setCombo(nextCombo);
      setBestCombo((b) => Math.max(b, nextCombo));
      setCorrectCount((c) => c + 1);
      setScore((s) => s + gained);
      setTimeLeftMs((ms) => Math.min(99000, ms + 4000));
      setFlashResult('ok');
      setTimeDeltaTag(`+4s · +${gained}分`);
      fireDeltaPop('+4s', 'ok');
    } else if (shieldActive) {
      playSkill();
      setShieldActive(false);
      setFlashResult('shield');
      setTimeDeltaTag('护盾生效 · 免扣时保连击');
      fireDeltaPop('护盾抵消', 'shield');
    } else {
      playWrong();
      setCombo(0);
      setTimeLeftMs((ms) => Math.max(0, ms - 5000));
      setFlashResult('err');
      setTimeDeltaTag('-5s · 连击中断');
      fireDeltaPop('-5s', 'err');
    }

    clearNextTimer();
    pendingDrawAfterPauseRef.current = false;
    const advanceDelayMs = isCorrect ? 520 : 1000;
    nextTimerRef.current = window.setTimeout(() => {
      nextTimerRef.current = null;
      if (pausedRef.current) {
        pendingDrawAfterPauseRef.current = true;
        return;
      }
      if (!settledRef.current) {
        drawQuestion(usedIds);
      }
    }, advanceDelayMs);
  };

  const handleOptionClick = (key: string) => {
    if (!currentQ || flashResult !== null || paused || eliminatedKeys.includes(key))
      return;
    if (currentQ.type === 'single') {
      submitAnswer(gradeQuestion(currentQ, [key]), [key]);
    } else if (currentQ.type === 'multiple') {
      setSelectedKeys((prev) =>
        prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
      );
    }
  };

  const handleUseEliminate = () => {
    if (!currentQ?.options || flashResult !== null || eliminateLeft <= 0) return;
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
    if (shieldLeft <= 0 || shieldActive || flashResult !== null) return;
    setShieldActive(true);
    setShieldLeft((n) => n - 1);
    playSkill();
  };

  const handleUseReroll = () => {
    if (rerollLeft <= 0 || flashResult !== null) return;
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
              <Activity className="w-5 h-5 text-brand-text" aria-hidden="true" />
              极限心跳排位赛
            </h2>
            <span className="text-xs font-mono font-semibold text-brand-text bg-brand-soft border border-brand-border px-2.5 py-1 rounded-lg tabular-nums">
              最高 {gameRecords.rankedBestScore} 分
            </span>
          </div>
          <p className="text-sm text-ink-3 leading-relaxed">
            60 秒极速客观题冲刺！答对奖励 <strong className="text-ok-text">+4 秒</strong> 与递增连击倍率分数，答错扣除 <strong className="text-err-text">-5 秒</strong> 并清零连击。冲刺 2600 分以上登顶「巅峰医学王者」！
          </p>
        </div>

        {savedDraft && (
          <div className="p-4 rounded-xl bg-brand-soft border border-brand-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-brand-text">
                检测到未结算的排位赛进度：{savedDraft.score} 分
              </p>
              <p className="text-xs text-ink-2 tabular-nums">
                剩余 {(savedDraft.timeLeftMs / 1000).toFixed(1)}s · 当前{' '}
                {savedDraft.combo} 连击 · 恢复后将先暂停倒计时
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={resumeSavedRanked}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
              >
                继续上次对局
              </button>
              <button
                type="button"
                onClick={discardSavedRanked}
                className="px-3 py-2 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line rounded-lg cursor-pointer"
              >
                重新开始
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center text-xs">
          {[
            { name: '潜力医学新星', range: '0 – 799' },
            { name: '稳健冲刺精英', range: '800+' },
            { name: '极速医学达人', range: '1600+' },
            { name: '巅峰医学王者', range: '2600+' },
          ].map((tier) => (
            <div
              key={tier.name}
              className="p-2.5 rounded-xl bg-elevated border border-line space-y-0.5"
            >
              <div className="font-semibold text-ink">{tier.name}</div>
              <div className="font-mono text-[11px] text-brand-text tabular-nums">
                {tier.range}
              </div>
            </div>
          ))}
        </div>

        <div className="text-xs text-ink-3 flex items-center justify-between bg-elevated border border-line rounded-xl px-4 py-3">
          <span>历史最高段位：{gameRecords.rankedBestRank}</span>
          <span className="font-mono tabular-nums">可用客观题 {objectivePool.length} 道</span>
        </div>

        {objectivePool.length === 0 ? (
          <p className="text-xs text-err-text">
            当前题库暂无客观选择题，请切换包含选择题的题库。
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
              onClick={startRanked}
              className="inline-flex items-center gap-1.5 px-6 py-2.5 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
            >
              <Timer className="w-4 h-4" aria-hidden="true" />
              开始 60 秒排位冲刺
            </button>
          </div>
        )}
      </div>
    );
  }

  if (phase === 'result') {
    const rank = resolveStatisticalRank(score);
    const acc =
      answeredCount > 0 ? Math.round((correctCount / answeredCount) * 100) : 0;
    return (
      <div className="max-w-xl mx-auto bg-surface border border-line rounded-2xl p-6 sm:p-8 text-center space-y-5">
        <div className="w-14 h-14 rounded-2xl bg-brand-soft border border-brand-border mx-auto flex items-center justify-center">
          <Award className="w-7 h-7 text-brand-text" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <p className="text-xs font-semibold text-brand-text">
            极限心跳排位赛 · 段位定级
          </p>
          <h2 className="text-3xl font-bold font-mono text-ink tabular-nums">
            {score} 分
          </h2>
          <p className="text-base font-bold text-brand-text">{rank.label}</p>
        </div>

        <div className="grid grid-cols-3 gap-2.5 text-center">
          <div className="p-3 rounded-xl bg-elevated border border-line">
            <div className="text-base font-bold font-mono text-ink tabular-nums">
              {correctCount}/{answeredCount}
            </div>
            <div className="text-[11px] text-ink-3">答对题数</div>
          </div>
          <div className="p-3 rounded-xl bg-elevated border border-line">
            <div className="text-base font-bold font-mono text-brand-text tabular-nums">
              {acc}%
            </div>
            <div className="text-[11px] text-ink-3">极速正确率</div>
          </div>
          <div className="p-3 rounded-xl bg-elevated border border-line">
            <div className="text-base font-bold font-mono text-ink tabular-nums">
              {bestCombo}
            </div>
            <div className="text-[11px] text-ink-3">最高连击</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {onShareBattleReport && (
            <button
              type="button"
              onClick={() =>
                onShareBattleReport({
                  sourceKind: 'ranked',
                  title: '极限心跳排位赛',
                  scoreLabel: `${score} 分`,
                  accuracy: acc,
                  detailLabel: `答对 ${correctCount}/${answeredCount} 题`,
                  streak: bestCombo,
                  rankBadge: rank.label,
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
            onClick={startRanked}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            再来一局冲分
          </button>
          <button
            type="button"
            onClick={() => setPhase('setup')}
            className="px-4 py-2.5 text-sm font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
          >
            返回排位大厅
          </button>
        </div>
      </div>
    );
  }

  const secondsStr = (timeLeftMs / 1000).toFixed(1);
  const isDangerTime = timeLeftMs <= 10000;
  const currentMultiplier = (1 + Math.min(2.0, combo * 0.25)).toFixed(2);
  const liveRank = resolveStatisticalRank(score);

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      {/* Final-10s Full-Screen Red Edge Pulsing Vignette (portaled to body to escape zoom/transform) */}
      {isDangerTime &&
        !paused &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            aria-hidden="true"
            className="fixed inset-0 pointer-events-none z-20 heartbeat-edge-vignette"
          />,
          document.body
        )}

      {/* Live Countdown & Score HUD */}
      <div
        className={`bg-surface border rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 transition-colors ${
          isDangerTime ? 'border-err-solid heartbeat-pulse' : 'border-line'
        }`}
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative inline-flex items-center">
            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-mono text-lg font-extrabold tabular-nums ${
                isDangerTime
                  ? 'bg-err-bg text-err-text border border-err-border'
                  : 'bg-brand-soft text-brand-text border border-brand-border'
              }`}
            >
              <Timer className="w-4 h-4" aria-hidden="true" />
              {secondsStr}s
            </div>
            {deltaPop && (
              <span
                key={deltaPop.nonce}
                aria-hidden="true"
                className={`pointer-events-none absolute -top-2 -right-3 z-20 font-mono text-sm font-black px-1.5 py-0.5 rounded-md shadow-sm whitespace-nowrap time-delta-float ${
                  deltaPop.kind === 'err'
                    ? 'bg-err-solid text-white'
                    : 'bg-ok-solid text-white'
                }`}
              >
                {deltaPop.text}
              </span>
            )}
          </div>

          <div>
            <div className="flex items-center gap-2">
              <span className="text-lg font-bold font-mono text-ink tabular-nums">
                {score} 分
              </span>
              <span className="text-xs font-semibold text-brand-text bg-brand-soft px-2 py-0.5 rounded-md">
                {liveRank.label}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-ink-3 tabular-nums mt-0.5">
              <span className="inline-flex items-center gap-0.5">
                <Flame className="w-3 h-3 text-brand-text" aria-hidden="true" />
                {combo} 连击（下题倍率 ×{currentMultiplier}）
              </span>
              {timeDeltaTag && (
                <span className="font-semibold text-brand-text">
                  · {timeDeltaTag}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {shieldActive && (
            <span className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-ok-text bg-ok-bg border border-ok-border rounded-md">
              <Shield className="w-3 h-3" aria-hidden="true" />
              护盾中
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setPaused(true);
              onAskAi();
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border rounded-lg cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            问AI（暂停）
          </button>
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ink-2 bg-elevated border border-line rounded-lg cursor-pointer"
          >
            {paused ? (
              <>
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                继续
              </>
            ) : (
              <>
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                暂停
              </>
            )}
          </button>
        </div>
      </div>

      {/* Question Card */}
      {currentQ && (
        <article className="relative bg-surface border border-line rounded-xl p-5 sm:p-6 space-y-5 overflow-hidden">
          {paused && (
            <div className="absolute inset-0 z-10 bg-surface/92 backdrop-blur-xs flex flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-base font-bold text-ink">排位赛计时已暂停</p>
              <p className="text-xs text-ink-3">
                你可以先向 AI 助教求助，准备好后点击继续倒计时
              </p>
              <button
                type="button"
                onClick={() => setPaused(false)}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
              >
                <Play className="w-4 h-4" aria-hidden="true" />
                恢复心跳冲刺
              </button>
            </div>
          )}

          <div key={currentQ.id} className="space-y-5 question-card-enter">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-3 pb-3 border-b border-line-soft">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-brand-text">
                {currentQ.chapterLabel}
              </span>
              <span>·</span>
              <span>{getQuestionTypeLabel(currentQ.type)}</span>
            </div>
            {flashResult && (
              <span
                className={`font-semibold ${
                  flashResult === 'err' ? 'text-err-text' : 'text-ok-text'
                }`}
              >
                {flashResult === 'ok'
                  ? '秒杀正确！+4s'
                  : flashResult === 'shield'
                  ? '护盾抵消！'
                  : '答错 -5s！'}
              </span>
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

                let cls = 'border-line bg-surface hover:border-brand text-ink';
                let animCls = '';
                if (isCrossed) {
                  cls =
                    'border-line bg-subtle text-ink-3 line-through opacity-45 cursor-not-allowed';
                } else if (flashResult !== null) {
                  if (isCorrectOpt) {
                    cls = 'border-ok-border bg-ok-bg text-ink';
                    if (flashResult === 'ok' || isSelected) {
                      animCls = 'option-correct-sweep';
                    }
                  } else if (isSelected) {
                    cls = 'border-err-border bg-err-bg text-ink';
                    animCls = 'option-wrong-shake';
                  }
                } else if (isSelected) {
                  cls = 'border-brand bg-brand-soft text-ink';
                }

                return (
                  <button
                    key={opt.key}
                    type="button"
                    disabled={flashResult !== null || isCrossed || paused}
                    onClick={() => handleOptionClick(opt.key)}
                    className={`w-full min-h-[48px] px-4 py-3 text-left border rounded-xl transition-colors flex items-start gap-3 ${
                      flashResult !== null || isCrossed ? '' : 'cursor-pointer'
                    } ${cls} ${animCls}`}
                  >
                    <span className="w-6 h-6 rounded-md border border-line text-xs font-mono font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      {opt.key}
                    </span>
                    <span className="text-sm leading-relaxed">{opt.text}</span>
                  </button>
                );
              })}

              {currentQ.type === 'multiple' && flashResult === null && (
                <button
                  type="button"
                  disabled={selectedKeys.length === 0 || paused}
                  onClick={() =>
                    submitAnswer(
                      gradeQuestion(currentQ, selectedKeys),
                      selectedKeys
                    )
                  }
                  className="px-5 py-2 text-sm font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-40 rounded-lg cursor-pointer"
                >
                  极速提交多选（已选 {selectedKeys.length} 项）
                </button>
              )}
            </div>
          )}
          </div>
        </article>
      )}

      <GamePrivilegeBar
        characterName={activeCharacter.name}
        intimacyLevel={intimacyLevelInfo.level}
        eliminateLeft={eliminateLeft}
        canEliminate={Boolean(currentQ?.options) && flashResult === null && !paused}
        onUseEliminate={handleUseEliminate}
        shieldLeft={shieldLeft}
        shieldActive={shieldActive}
        canShield={flashResult === null && !paused}
        onUseShield={handleUseShield}
        rerollLeft={rerollLeft}
        canReroll={flashResult === null && !paused}
        onUseReroll={handleUseReroll}
      />
    </div>
  );
}

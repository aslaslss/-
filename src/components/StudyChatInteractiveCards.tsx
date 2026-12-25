import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Crown,
  Dice5,
  Eye,
  EyeOff,
  Flame,
  Pin,
  Shield,
  Sparkles,
  Stethoscope,
  Swords,
  Timer,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import type {
  PkParticipantState,
  PkRaceState,
  StudyChatMessage,
} from '../utils/chatRoomClient';
import { formatChatTime, formatQuestionTypeLabel } from '../utils/chatRoomClient';
import { saveQuestionNote } from '../utils/questionNotesStore';

export function TitleBadgePill({
  title,
  isGold,
  compact = false,
}: {
  title?: string;
  isGold?: boolean;
  compact?: boolean;
}) {
  if (!title) return null;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded px-1 py-0.25 font-medium shrink-0 max-w-[96px] truncate border leading-tight ${
        compact ? 'text-[9.5px]' : 'text-[10px]'
      } ${
        isGold
          ? 'bg-amber-500/12 border-amber-500/35 text-amber-700 dark:text-amber-300'
          : 'bg-elevated border-line-soft text-ink-3'
      }`}
      title={title}
    >
      {isGold && <Crown className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />}
      <span className="truncate">{title}</span>
    </span>
  );
}

/* ============================================================================
 * 1. Random Recall Blind Box Card (抽背盲盒)
 * ========================================================================== */

export function BlindBoxCardBubble({
  message,
  onDiscuss,
}: {
  message: StudyChatMessage;
  onDiscuss?: (stem: string) => void;
}) {
  const payload = message.blindBoxPayload;
  const [revealed, setRevealed] = useState(false);
  const [selfCheck, setSelfCheck] = useState<'remembered' | 'forgot' | null>(null);

  if (!payload) return null;

  return (
    <div className="mt-1 rounded-xl border border-line bg-surface p-3 space-y-2.5 text-left shadow-xs">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1 font-semibold text-brand-text">
          <Dice5 className="w-3.5 h-3.5" aria-hidden="true" />
          抽背盲盒
        </span>
        <span className="text-ink-3 truncate max-w-[160px]">
          {payload.bankName} · {formatQuestionTypeLabel(payload.type)}
        </span>
      </div>

      <p className="text-xs sm:text-[13px] font-medium text-ink leading-relaxed whitespace-pre-line break-words">
        {payload.stem}
      </p>

      {/* Answer reveal box */}
      <button
        type="button"
        onClick={() => setRevealed((v) => !v)}
        className="w-full text-left rounded-lg border border-line-soft bg-elevated/70 p-2.5 transition-colors hover:border-brand-border cursor-pointer"
      >
        <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
          <span className="font-medium text-ink-2">
            {revealed ? '参考答案' : '点击掀开答案（先自己默背 5 秒）'}
          </span>
          {revealed ? (
            <EyeOff className="w-3.5 h-3.5 text-ink-3" aria-hidden="true" />
          ) : (
            <Eye className="w-3.5 h-3.5 text-brand-text" aria-hidden="true" />
          )}
        </div>
        <div
          className={`text-xs text-ink leading-relaxed whitespace-pre-line break-words transition-all duration-200 ${
            revealed ? '' : 'blur-sm select-none opacity-65'
          }`}
        >
          {payload.answerSummary}
          {payload.explanation && payload.explanation !== payload.answerSummary && (
            <div className="mt-1.5 pt-1.5 border-t border-line-soft text-ink-2 text-[11.5px]">
              {payload.explanation}
            </div>
          )}
        </div>
      </button>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setRevealed(true);
              setSelfCheck('remembered');
            }}
            className={`px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
              selfCheck === 'remembered'
                ? 'bg-ok-bg border-ok-border text-ok-text font-medium'
                : 'bg-elevated border-line text-ink-2 hover:text-ink'
            }`}
          >
            背熟了
          </button>
          <button
            type="button"
            onClick={() => {
              setRevealed(true);
              setSelfCheck('forgot');
            }}
            className={`px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
              selfCheck === 'forgot'
                ? 'bg-err-bg border-err-border text-err-text font-medium'
                : 'bg-elevated border-line text-ink-2 hover:text-ink'
            }`}
          >
            忘了
          </button>
        </div>
        {onDiscuss && (
          <button
            type="button"
            onClick={() => onDiscuss(`盲盒「${payload.stem.slice(0, 26)}…」：`)}
            className="text-brand-text hover:underline cursor-pointer"
          >
            聊聊口诀
          </button>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. Battle Report Card (战报卡片)
 * ========================================================================== */

export function BattleReportCardBubble({ message }: { message: StudyChatMessage }) {
  const report = message.battleReportPayload;
  if (!report) return null;

  const sourceMeta =
    report.sourceKind === 'mock_exam'
      ? { label: '模拟测验战报', icon: Award }
      : report.sourceKind === 'ranked'
      ? { label: '极限排位赛', icon: Trophy }
      : report.sourceKind === 'tower'
      ? { label: '肉鸽冲塔结算', icon: Flame }
      : { label: '审稿防线战报', icon: Shield };
  const Icon = sourceMeta.icon;

  return (
    <div className="mt-1 rounded-xl border border-brand-border/70 bg-surface p-3 space-y-2.5 text-left shadow-xs">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1 font-semibold text-brand-text">
          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
          {sourceMeta.label}
        </span>
        {report.rankBadge && (
          <span className="px-1.5 py-0.5 rounded bg-brand-soft text-brand-text font-medium text-[10px]">
            {report.rankBadge}
          </span>
        )}
      </div>

      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs text-ink-2 truncate">{report.title}</div>
          <div className="text-xl font-bold font-mono text-ink tabular-nums mt-0.5">
            {report.scoreLabel}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-xs font-mono font-semibold text-brand-text tabular-nums">
            正确率 {Math.round(report.accuracy)}%
          </div>
          {report.streak > 0 && (
            <div className="text-[10.5px] text-ink-3 tabular-nums">
              连击 {report.streak}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line-soft text-[11px] text-ink-3">
        <span className="truncate">{report.detailLabel}</span>
        {report.equippedTitle && (
          <TitleBadgePill
            title={report.equippedTitle}
            isGold={report.isGoldTitle}
            compact
          />
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. Pitfall Note / Mnemonic Drift Card (防坑口诀漂流卡)
 * ========================================================================== */

export function NoteDriftCardBubble({
  message,
  clientId,
  activeBankId,
  localQuestionIds,
  onToggleLike,
  onNotify,
}: {
  message: StudyChatMessage;
  clientId: string;
  activeBankId: string | null;
  localQuestionIds: Set<string>;
  onToggleLike: (msgId: string) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const card = message.noteCardPayload;
  const [liking, setLiking] = useState(false);
  const [pinned, setPinned] = useState(false);

  if (!card) return null;

  const likes = card.likedByClientIds ?? [];
  const likedByMe = likes.includes(clientId);
  const hasLocalMatch =
    Boolean(activeBankId) && localQuestionIds.has(card.questionId);

  const handleLike = async () => {
    if (liking) return;
    setLiking(true);
    try {
      await onToggleLike(message.id);
    } finally {
      setLiking(false);
    }
  };

  const handlePinOrCopy = async () => {
    if (hasLocalMatch && activeBankId) {
      saveQuestionNote(activeBankId, card.questionId, card.noteBody);
      setPinned(true);
      onNotify('已钉入这道题的本地防坑笔记！');
      return;
    }
    try {
      await navigator.clipboard.writeText(
        `【${card.bankName}】${card.stemSummary}\n口诀：${card.noteBody}`
      );
      setPinned(true);
      onNotify('题库不在本地，已将口诀复制到剪贴板！');
    } catch {
      onNotify('复制失败，请手动长按选中口诀');
    }
  };

  return (
    <div className="mt-1 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] dark:bg-amber-400/[0.08] p-3 space-y-2 text-left">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300">
          <Pin className="w-3 h-3" aria-hidden="true" />
          防坑口诀卡
        </span>
        <span className="text-ink-3 truncate max-w-[150px]">{card.bankName}</span>
      </div>

      {card.stemSummary && (
        <p className="text-[11px] text-ink-3 leading-snug line-clamp-2 break-words">
          关联题：{card.stemSummary}
          {card.answerSummary ? `（答：${card.answerSummary}）` : ''}
        </p>
      )}

      <p className="text-[12.5px] text-ink leading-relaxed whitespace-pre-wrap break-words font-medium">
        {card.noteBody}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-amber-500/20 text-[11px]">
        <button
          type="button"
          disabled={liking}
          onClick={() => void handleLike()}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
            likedByMe
              ? 'bg-amber-500/20 border-amber-500/45 text-amber-800 dark:text-amber-200 font-semibold'
              : 'bg-surface border-line text-ink-2 hover:border-amber-500/40'
          }`}
        >
          <Flame className="w-3 h-3" aria-hidden="true" />
          <span>救我狗命</span>
          {likes.length > 0 && <span className="tabular-nums">{likes.length}</span>}
        </button>

        <button
          type="button"
          onClick={() => void handlePinOrCopy()}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
            pinned
              ? 'bg-ok-bg border-ok-border text-ok-text font-medium'
              : 'bg-surface border-line text-ink-2 hover:text-brand-text hover:border-brand-border'
          }`}
        >
          {pinned ? (
            <Check className="w-3 h-3" aria-hidden="true" />
          ) : hasLocalMatch ? (
            <Pin className="w-3 h-3" aria-hidden="true" />
          ) : (
            <Copy className="w-3 h-3" aria-hidden="true" />
          )}
          <span>
            {pinned
              ? hasLocalMatch
                ? '已钉入笔记'
                : '已复制'
              : hasLocalMatch
              ? '一键钉入我的笔记'
              : '复制口诀'}
          </span>
        </button>
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. Joint Consultation Thread (疑难题目联合会诊意见区)
 * ========================================================================== */

export function ConsultOpinionsSection({
  message,
  clientId,
  activeBankId,
  localQuestionIds,
  onSubmitOpinion,
  onAdoptOpinion,
  onNotify,
}: {
  message: StudyChatMessage;
  clientId: string;
  activeBankId: string | null;
  localQuestionIds: Set<string>;
  onSubmitOpinion: (msgId: string, text: string) => Promise<void>;
  onAdoptOpinion: (msgId: string, opinionId: string) => Promise<void>;
  onNotify: (msg: string) => void;
}) {
  const payload = message.questionPayload;
  const consultation = message.consultation;
  const isConsultMode = payload?.consultMode === 'consult';
  const opinions = consultation?.opinions ?? [];
  const [expanded, setExpanded] = useState(isConsultMode || opinions.length > 0);
  const [opinionDraft, setOpinionDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [adoptingId, setAdoptingId] = useState<string | null>(null);

  if (!payload) return null;
  if (!isConsultMode && opinions.length === 0) return null;

  const isAsker = message.senderClientId === clientId;
  const adoptedId = consultation?.adoptedOpinionId;

  const handlePost = async () => {
    const clean = opinionDraft.trim();
    if (!clean || submitting) return;
    setSubmitting(true);
    try {
      await onSubmitOpinion(message.id, clean);
      setOpinionDraft('');
      setExpanded(true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdopt = async (opinionId: string, opinionText: string) => {
    if (adoptingId) return;
    setAdoptingId(opinionId);
    try {
      await onAdoptOpinion(message.id, opinionId);
      if (activeBankId && localQuestionIds.has(payload.questionId)) {
        saveQuestionNote(activeBankId, payload.questionId, opinionText);
        onNotify('已采纳该会诊意见，并同步存入你的本地防坑笔记！');
      } else {
        onNotify('已采纳该会诊意见！');
      }
    } finally {
      setAdoptingId(null);
    }
  };

  return (
    <div className="pt-2 border-t border-line-soft space-y-2">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between text-[11px] font-medium text-ink-2 hover:text-brand-text cursor-pointer"
      >
        <span className="inline-flex items-center gap-1">
          <Stethoscope className="w-3.5 h-3.5 text-brand-text" aria-hidden="true" />
          <span>会诊意见（{opinions.length}）</span>
          {adoptedId && (
            <span className="px-1.5 py-0.25 rounded bg-ok-bg text-ok-text text-[10px] font-semibold">
              已采纳
            </span>
          )}
        </span>
        {expanded ? (
          <ChevronUp className="w-3.5 h-3.5 text-ink-3" aria-hidden="true" />
        ) : (
          <ChevronDown className="w-3.5 h-3.5 text-ink-3" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div className="space-y-1.5">
          {opinions.length === 0 ? (
            <p className="text-[11px] text-ink-3">还没有同桌提交思路，来写第一条会诊意见～</p>
          ) : (
            opinions.map((op) => {
              const isAdopted = op.id === adoptedId;
              return (
                <div
                  key={op.id}
                  className={`rounded-lg border px-2.5 py-1.5 text-[11.5px] space-y-1 ${
                    isAdopted
                      ? 'bg-ok-bg/70 border-ok-border'
                      : 'bg-elevated/60 border-line-soft'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="font-medium text-ink truncate max-w-[100px]">
                        {op.nickname}
                      </span>
                      <TitleBadgePill
                        title={op.equippedTitle}
                        isGold={op.isGoldTitle}
                        compact
                      />
                    </div>
                    <span className="text-[10px] text-ink-3 tabular-nums shrink-0">
                      {formatChatTime(op.createdAtMs)}
                    </span>
                  </div>
                  <p className="text-ink-2 leading-relaxed whitespace-pre-wrap break-words">
                    {op.text}
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    {isAdopted ? (
                      <span className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-ok-text">
                        <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                        已采纳为最佳解答
                      </span>
                    ) : (
                      isAsker && (
                        <button
                          type="button"
                          disabled={adoptingId === op.id}
                          onClick={() => void handleAdopt(op.id, op.text)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-brand-soft hover:bg-brand/20 text-brand-text text-[10.5px] font-medium cursor-pointer disabled:opacity-50"
                        >
                          <Sparkles className="w-3 h-3" aria-hidden="true" />
                          采纳并存入防坑笔记
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })
          )}

          <form
            className="flex items-center gap-1.5 pt-0.5"
            onSubmit={(e) => {
              e.preventDefault();
              void handlePost();
            }}
          >
            <input
              type="text"
              value={opinionDraft}
              onChange={(e) => setOpinionDraft(e.target.value.slice(0, 300))}
              placeholder="写下你的解题思路或鉴别点…"
              className="flex-1 h-7 px-2 rounded-md border border-line bg-surface text-[11.5px] text-ink placeholder:text-ink-3 focus:outline-none focus:border-brand"
            />
            <button
              type="submit"
              disabled={!opinionDraft.trim() || submitting}
              className="h-7 px-2.5 rounded-md bg-brand hover:bg-brand-hover disabled:opacity-45 text-white text-[11px] font-medium shrink-0 cursor-pointer"
            >
              提交
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 5. 5-Question Timed PK Race Card & Play Modal (限时 PK 赛)
 * ========================================================================== */

function sortPkRanking(pk: PkRaceState): PkParticipantState[] {
  return Object.values(pk.participants).sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    return a.totalTimeMs - b.totalTimeMs;
  });
}

export function PkRaceCardBubble({
  message,
  clientId,
  onOpenPlay,
}: {
  message: StudyChatMessage;
  clientId: string;
  onOpenPlay: (msgId: string) => void;
}) {
  const pk = message.pkState;
  if (!pk) return null;

  const ranking = sortPkRanking(pk);
  const myPart = pk.participants[clientId];
  const totalQ = pk.questions.length;
  const actionLabel =
    pk.status === 'finished' || myPart?.finished
      ? '查看复盘榜'
      : myPart
      ? '继续答题'
      : '立即应战';

  return (
    <div className="mt-1 rounded-xl border border-brand-border/80 bg-surface p-3 space-y-2.5 text-left shadow-xs">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1 font-semibold text-brand-text">
          <Swords className="w-3.5 h-3.5" aria-hidden="true" />
          {pk.title}
        </span>
        <span
          className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
            pk.status === 'finished'
              ? 'bg-elevated text-ink-3'
              : 'bg-brand-soft text-brand-text'
          }`}
        >
          {pk.status === 'finished' ? '已结算' : '进行中'}
        </span>
      </div>

      <div className="text-[11px] text-ink-3 truncate">
        {pk.bankName} · {totalQ} 题 · 每题 {pk.perQuestionSec}s · {ranking.length} 人参战
      </div>

      {/* Live progress bars */}
      <div className="space-y-1.5">
        {ranking.slice(0, 4).map((p, idx) => {
          const pct = totalQ > 0 ? Math.round((p.answeredCount / totalQ) * 100) : 0;
          return (
            <div key={p.clientId} className="space-y-0.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1 min-w-0">
                  <span className="font-mono text-ink-3 w-3.5 shrink-0">{idx + 1}.</span>
                  <span className="font-medium text-ink truncate max-w-[110px]">
                    {p.nickname}
                  </span>
                  <TitleBadgePill
                    title={p.equippedTitle}
                    isGold={p.isGoldTitle}
                    compact
                  />
                </div>
                <span className="font-mono tabular-nums text-ink-2 shrink-0">
                  {p.score} 分 · {p.answeredCount}/{totalQ}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-elevated overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    idx === 0 ? 'bg-brand' : 'bg-ink-3/40'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1 border-t border-line-soft">
        <span className="text-[10.5px] text-ink-3">
          {pk.hardestQuestionIndex !== undefined
            ? `最难：第 ${pk.hardestQuestionIndex + 1} 题`
            : '答对越快得分越高'}
        </span>
        <button
          type="button"
          onClick={() => onOpenPlay(message.id)}
          className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-medium cursor-pointer"
        >
          <Swords className="w-3 h-3" aria-hidden="true" />
          {actionLabel}
        </button>
      </div>
    </div>
  );
}

export function PkRacePlayModal({
  message,
  clientId,
  localQuestionIds,
  onClose,
  onAnswer,
  onFinish,
  onAddWrongQuestion,
}: {
  message: StudyChatMessage;
  clientId: string;
  localQuestionIds: Set<string>;
  onClose: () => void;
  onAnswer: (
    msgId: string,
    questionIndex: number,
    selectedKeys: string[],
    elapsedMs: number
  ) => Promise<{ isCorrect: boolean }>;
  onFinish: (msgId: string) => Promise<void>;
  onAddWrongQuestion?: (questionId: string) => void;
}) {
  const pk = message.pkState;
  const myPart = pk?.participants[clientId];
  const totalQ = pk?.questions.length ?? 0;

  const findNextUnanswered = () => {
    if (!pk || !myPart) return 0;
    for (let i = 0; i < pk.questions.length; i += 1) {
      if (!myPart.answersByIndex[String(i)]) return i;
    }
    return pk.questions.length;
  };

  const [activeIndex, setActiveIndex] = useState<number>(() => findNextUnanswered());
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [lastFeedback, setLastFeedback] = useState<{
    correct: boolean;
    answerSummary: string;
    explanation: string;
  } | null>(null);
  const [timeLeftSec, setTimeLeftSec] = useState<number>(pk?.perQuestionSec ?? 20);
  const [showHardestExp, setShowHardestExp] = useState(false);
  const questionStartRef = useRef<number>(Date.now());

  const isDone = !pk || activeIndex >= totalQ || Boolean(myPart?.finished);
  const currentQ = !isDone && pk ? pk.questions[activeIndex] : null;
  const ranking = useMemo(() => (pk ? sortPkRanking(pk) : []), [pk]);

  // Reset per-question timer when advancing
  useEffect(() => {
    if (!pk || isDone || lastFeedback) return;
    questionStartRef.current = Date.now();
    setTimeLeftSec(pk.perQuestionSec);
    const id = window.setInterval(() => {
      const elapsed = (Date.now() - questionStartRef.current) / 1000;
      const left = Math.max(0, Math.ceil(pk.perQuestionSec - elapsed));
      setTimeLeftSec(left);
    }, 250);
    return () => window.clearInterval(id);
  }, [pk, activeIndex, isDone, lastFeedback]);

  if (!pk || typeof document === 'undefined') return null;

  const hardestIdx = pk.hardestQuestionIndex;
  const hardestQ =
    hardestIdx !== undefined ? pk.questions[hardestIdx] : undefined;

  const submitCurrent = async (keys: string[]) => {
    if (!currentQ || submitting || lastFeedback) return;
    setSubmitting(true);
    try {
      const elapsedMs = Math.max(200, Date.now() - questionStartRef.current);
      const res = await onAnswer(message.id, activeIndex, keys, elapsedMs);
      setLastFeedback({
        correct: res.isCorrect,
        answerSummary: currentQ.answerSummary,
        explanation: currentQ.explanation,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleNext = async () => {
    setLastFeedback(null);
    setSelectedKeys([]);
    const nextIdx = activeIndex + 1;
    if (nextIdx >= totalQ) {
      setActiveIndex(totalQ);
      await onFinish(message.id);
    } else {
      setActiveIndex(nextIdx);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="限时 PK 对战"
      className="pointer-events-auto fixed inset-0 z-[85] flex items-center justify-center p-3 sm:p-4 bg-black/55 touch-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[88dvh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-line bg-elevated flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Swords className="w-4 h-4 text-brand-text shrink-0" aria-hidden="true" />
            <span className="text-sm font-bold text-ink truncate">{pk.title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭 PK 窗口"
            className="p-1 rounded-lg text-ink-3 hover:text-ink hover:bg-subtle cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain p-4 space-y-4">
          {!isDone && currentQ ? (
            <>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono font-semibold text-ink-2 tabular-nums">
                  第 {activeIndex + 1} / {totalQ} 题 ·{' '}
                  {currentQ.type === 'multiple' ? '多选题' : '单选题'}
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-mono font-bold tabular-nums ${
                    timeLeftSec <= 5 ? 'text-err-text' : 'text-brand-text'
                  }`}
                >
                  <Timer className="w-3.5 h-3.5" aria-hidden="true" />
                  {timeLeftSec}s
                </span>
              </div>

              <div className="h-1.5 rounded-full bg-elevated overflow-hidden">
                <div
                  className="h-full bg-brand transition-all duration-300"
                  style={{ width: `${Math.round(((activeIndex + 1) / totalQ) * 100)}%` }}
                />
              </div>

              <p className="text-sm font-medium text-ink leading-relaxed whitespace-pre-line break-words">
                {currentQ.stem}
              </p>

              <div className="space-y-2">
                {currentQ.options.map((opt) => {
                  const isSelected = selectedKeys.includes(opt.key);
                  const isCorrectOpt = currentQ.correctKeys.includes(opt.key);
                  let cls =
                    'border-line bg-elevated/60 text-ink hover:border-brand-border';
                  if (lastFeedback) {
                    if (isCorrectOpt) {
                      cls = 'border-ok-border bg-ok-bg/80 text-ok-text font-medium';
                    } else if (isSelected && !isCorrectOpt) {
                      cls = 'border-err-border bg-err-bg/80 text-err-text font-medium';
                    }
                  } else if (isSelected) {
                    cls = 'border-brand bg-brand-soft text-brand-text font-medium';
                  }

                  return (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={Boolean(lastFeedback) || submitting}
                      onClick={() => {
                        if (currentQ.type === 'multiple') {
                          setSelectedKeys((prev) =>
                            prev.includes(opt.key)
                              ? prev.filter((k) => k !== opt.key)
                              : [...prev, opt.key]
                          );
                        } else {
                          setSelectedKeys([opt.key]);
                          void submitCurrent([opt.key]);
                        }
                      }}
                      className={`w-full text-left rounded-xl border px-3 py-2 text-xs sm:text-[13px] transition-colors cursor-pointer disabled:cursor-default ${cls}`}
                    >
                      <span className="font-mono font-bold mr-2">{opt.key}.</span>
                      <span>{opt.text}</span>
                    </button>
                  );
                })}
              </div>

              {currentQ.type === 'multiple' && !lastFeedback && (
                <button
                  type="button"
                  disabled={selectedKeys.length === 0 || submitting}
                  onClick={() => void submitCurrent(selectedKeys)}
                  className="w-full py-2 rounded-xl bg-brand hover:bg-brand-hover disabled:opacity-45 text-white text-xs font-semibold cursor-pointer"
                >
                  提交多选答案
                </button>
              )}

              {lastFeedback && (
                <div className="space-y-2.5">
                  <div
                    className={`rounded-xl border p-3 text-xs space-y-1 ${
                      lastFeedback.correct
                        ? 'bg-ok-bg/70 border-ok-border text-ok-text'
                        : 'bg-err-bg/70 border-err-border text-err-text'
                    }`}
                  >
                    <div className="font-semibold flex items-center gap-1.5">
                      {lastFeedback.correct ? (
                        <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <XCircle className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>
                        {lastFeedback.correct
                          ? '回答正确！手速加分已记入'
                          : `正确答案：${lastFeedback.answerSummary}`}
                      </span>
                    </div>
                    {lastFeedback.explanation && (
                      <p className="text-ink-2 leading-relaxed pt-1">
                        {lastFeedback.explanation}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleNext()}
                    className="w-full py-2 rounded-xl bg-brand hover:bg-brand-hover text-white text-xs font-semibold cursor-pointer"
                  >
                    {activeIndex + 1 >= totalQ ? '查看战局总榜' : '下一题'}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4">
              <div className="text-center space-y-1">
                <Trophy className="w-8 h-8 text-amber-500 mx-auto" aria-hidden="true" />
                <h3 className="text-base font-bold text-ink">本场 PK 实时榜单</h3>
                <p className="text-xs text-ink-3">
                  {pk.bankName} · 共 {totalQ} 题
                </p>
              </div>

              <div className="space-y-2">
                {ranking.map((p, idx) => (
                  <div
                    key={p.clientId}
                    className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                      idx === 0
                        ? 'border-amber-500/40 bg-amber-500/[0.06]'
                        : 'border-line bg-elevated/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-bold text-ink-2 w-5 shrink-0">
                        #{idx + 1}
                      </span>
                      <span className="font-semibold text-ink truncate max-w-[120px]">
                        {p.nickname}
                      </span>
                      <TitleBadgePill
                        title={p.equippedTitle}
                        isGold={p.isGoldTitle}
                        compact
                      />
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <div className="font-bold text-brand-text">{p.score} 分</div>
                      <div className="text-[10px] text-ink-3">
                        对 {p.correctCount}/{totalQ} · {(p.totalTimeMs / 1000).toFixed(1)}s
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {hardestQ && (
                <div className="rounded-xl border border-line bg-elevated/70 p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">
                      全场最难题（第 {(hardestIdx ?? 0) + 1} 题）
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowHardestExp((v) => !v)}
                        className="text-brand-text hover:underline cursor-pointer"
                      >
                        {showHardestExp ? '收起解析' : '查看解析'}
                      </button>
                      {onAddWrongQuestion && localQuestionIds.has(hardestQ.questionId) && (
                        <button
                          type="button"
                          onClick={() => onAddWrongQuestion(hardestQ.questionId)}
                          className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-brand-soft text-brand-text font-medium cursor-pointer"
                        >
                          <BookmarkPlus className="w-3 h-3" aria-hidden="true" />
                          去复习
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-ink-2 leading-relaxed">{hardestQ.stem}</p>
                  {showHardestExp && (
                    <div className="pt-1.5 border-t border-line-soft space-y-1">
                      <div className="font-semibold text-ok-text">
                        答案：{hardestQ.answerSummary}
                      </div>
                      {hardestQ.explanation && (
                        <p className="text-ink-3 leading-relaxed">{hardestQ.explanation}</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                className="w-full py-2 rounded-xl bg-elevated hover:bg-subtle border border-line text-ink text-xs font-medium cursor-pointer"
              >
                返回自习室
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

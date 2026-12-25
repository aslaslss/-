import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Dice5,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  FileText,
  Flame,
  Hash,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Paperclip,
  Pause,
  Pin,
  Play,
  Plus,
  Reply,
  Send,
  Settings2,
  Share2,
  Sparkles,
  Square,
  Stethoscope,
  Swords,
  Timer,
  Trash2,
  Trophy,
  UserPlus,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import type { Question, QuestionBank } from '../types/quiz';
import type { CharacterCard } from '../types/companion';
import {
  DEFAULT_CHARACTERS,
  parseImportedCharacterJson,
} from '../utils/companionStore';
import { parseImportedBankJson } from '../utils/importUtils';
import { computeMobileKeyboardViewport } from '../utils/mobileViewport';
import {
  CHAT_ALLOWED_REACTIONS,
  CHAT_MAX_NOTICE_LENGTH,
  CHAT_MAX_TEXT_LENGTH,
  CHAT_POKE_COOLDOWN_MS,
  CHAT_SEND_COOLDOWN_MS,
  PUBLIC_LOBBY_LABEL,
  PUBLIC_LOBBY_ROOM_ID,
  adoptConsultOpinion,
  compressImageFileToWebp,
  connectRoomStream,
  createPkRace,
  deleteRoomMessage,
  extractOptionKeysFromAnswerSummary,
  fetchChatFilePayload,
  finishPkRace,
  formatChatTime,
  formatCountdownMmSs,
  formatFileSize,
  formatQuestionTypeLabel,
  getChatFileRawUrl,
  getOrCreateChatClientId,
  gradeInlineQuestionOption,
  joinPkRace,
  loadActiveRoom,
  loadRecentRooms,
  loadRoomLastReadSeq,
  loadStudyChatProfile,
  mergeIncomingMessages,
  pickBlindBoxQuestion,
  pickPkQuestionsFromBank,
  pokeRoomMember,
  prepareBinaryFileUpload,
  prepareTextOrJsonFileUpload,
  recordRecentRoom,
  resolveRoomFromInput,
  saveRoomLastReadSeq,
  saveStudyChatProfile,
  sendConsultOpinion,
  sendRoomMessage,
  sendTypingStatus,
  submitPkAnswer,
  submitQuizChallengeAnswer,
  toggleMessageReaction,
  toggleNoteCardLike,
  updateRoomNotice,
  updateRoomPomodoro,
  uploadChatFile,
  type BattleReportPayload,
  type ChatReactionEmoji,
  type ChatReplyRef,
  type NoteCardPayload,
  type PomodoroPhase,
  type QuestionConsultMode,
  type RoomMember,
  type RoomNotice,
  type RoomPomodoroState,
  type StudyChatMessage,
  type StudyChatProfile,
  type StudyChatQuestionPayload,
  type StudyChatRecentRoom,
} from '../utils/chatRoomClient';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';
import {
  BattleReportCardBubble,
  BlindBoxCardBubble,
  ConsultOpinionsSection,
  NoteDriftCardBubble,
  PkRaceCardBubble,
  PkRacePlayModal,
  TitleBadgePill,
} from './StudyChatInteractiveCards';

export interface PendingShareQuestionRequest {
  nonce: number;
  payload: StudyChatQuestionPayload;
}

export interface PendingShareBankRequest {
  nonce: number;
  bank: QuestionBank;
}

export interface PendingShareNoteRequest {
  nonce: number;
  payload: Omit<NoteCardPayload, 'likedByClientIds'>;
}

export interface PendingShareBattleReportRequest {
  nonce: number;
  payload: BattleReportPayload;
}

export interface StudyChatRoomDrawerProps {
  open: boolean;
  onClose: () => void;
  siteOnlineCount?: number;
  activeBankId?: string | null;
  activeBankName?: string;
  activeBankQuestions?: Question[];
  equippedTitle?: string;
  isGoldTitle?: boolean;
  activityText?: string;
  currentQuestionPayload: StudyChatQuestionPayload | null;
  localQuestionIds: Set<string>;
  pendingShareQuestion: PendingShareQuestionRequest | null;
  onConsumePendingShareQuestion: () => void;
  pendingShareBank?: PendingShareBankRequest | null;
  onConsumePendingShareBank?: () => void;
  pendingShareNote?: PendingShareNoteRequest | null;
  onConsumePendingShareNote?: () => void;
  pendingShareBattleReport?: PendingShareBattleReportRequest | null;
  onConsumePendingShareBattleReport?: () => void;
  onJumpToQuestion: (questionId: string) => void;
  onImportBank: (bank: QuestionBank) => void;
  onAdoptCharacter: (card: CharacterCard) => void;
  onProfileChange?: (profile: StudyChatProfile, activeRoomId: string) => void;
  onActiveRoomChange?: (activeRoomId: string) => void;
  onUnreadChange?: (hasUnread: boolean) => void;
}

const BUILTIN_AVATAR_MAP = new Map(
  DEFAULT_CHARACTERS.map((char) => [char.id, char])
);

function getAvatarCharacter(avatarId: string): CharacterCard {
  return BUILTIN_AVATAR_MAP.get(avatarId) ?? DEFAULT_CHARACTERS[0];
}

function triggerBytesDownload(
  fileName: string,
  bytes: Uint8Array,
  mimeType: string
): void {
  const safeCopy = new Uint8Array(bytes.byteLength);
  safeCopy.set(bytes);
  const blob = new Blob([safeCopy], {
    type: mimeType || 'application/octet-stream',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function triggerTextDownload(fileName: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getMessagePreviewText(msg: StudyChatMessage): string {
  if (msg.kind === 'question' && msg.questionPayload) {
    return `[题目] ${msg.questionPayload.stem.slice(0, 48)}`;
  }
  if (msg.kind === 'note_card' && msg.noteCardPayload) {
    return `[口诀] ${msg.noteCardPayload.noteBody.slice(0, 48)}`;
  }
  if (msg.kind === 'blind_box' && msg.blindBoxPayload) {
    return `[盲盒] ${msg.blindBoxPayload.stem.slice(0, 48)}`;
  }
  if (msg.kind === 'pk' && msg.pkState) {
    return `[PK] ${msg.pkState.title}`;
  }
  if (msg.kind === 'battle_report' && msg.battleReportPayload) {
    return `[战报] ${msg.battleReportPayload.title}`;
  }
  if (msg.kind === 'file' && msg.filePayload) {
    return `[文件] ${msg.filePayload.fileName}`;
  }
  return msg.text.slice(0, 60);
}

interface QuestionCardBubbleProps {
  message: StudyChatMessage;
  clientId: string;
  activeBankId: string | null;
  localQuestionIds: Set<string>;
  onJumpToQuestion: (questionId: string) => void;
  onSubmitChallenge: (msgId: string, selectedKeys: string[]) => Promise<void>;
  onSubmitOpinion: (msgId: string, text: string) => Promise<void>;
  onAdoptOpinion: (msgId: string, opinionId: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

function QuestionCardBubble({
  message,
  clientId,
  activeBankId,
  localQuestionIds,
  onJumpToQuestion,
  onSubmitChallenge,
  onSubmitOpinion,
  onAdoptOpinion,
  onNotify,
}: QuestionCardBubbleProps) {
  const payload = message.questionPayload;
  const [revealAnswer, setRevealAnswer] = useState(false);
  const [inlineTryOpen, setInlineTryOpen] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [inlineResult, setInlineResult] = useState<{
    isCorrect: boolean;
    correctKeys: string[];
  } | null>(null);
  const [submittingVote, setSubmittingVote] = useState(false);

  if (!payload) return null;

  const isMatching = payload.type === 'matching';
  const isConsult = payload.consultMode === 'consult';
  const isChallenge = Boolean(payload.isQuizChallenge) && !isMatching && !isConsult;
  const isMultiple = payload.type === 'multiple';
  const hasOptions = payload.options.length >= 2;
  const hasLocalMatch = localQuestionIds.has(payload.questionId);
  const challenge = message.quizChallenge;
  const myVote = challenge?.votesByClient?.[clientId];
  const correctKeys = extractOptionKeysFromAnswerSummary(payload.answerSummary);

  const toggleOption = (key: string) => {
    if (isChallenge && myVote) return;
    if (!isChallenge && inlineResult) return;

    if (isMultiple) {
      setSelectedKeys((prev) =>
        prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
      );
      return;
    }

    if (isChallenge) {
      setSelectedKeys([key]);
      setSubmittingVote(true);
      void onSubmitChallenge(message.id, [key]).finally(() =>
        setSubmittingVote(false)
      );
    } else {
      setSelectedKeys([key]);
      setInlineResult(gradeInlineQuestionOption(payload, [key]));
      setRevealAnswer(true);
    }
  };

  const handleSubmitMultiple = async () => {
    if (selectedKeys.length === 0) return;
    if (isChallenge) {
      setSubmittingVote(true);
      try {
        await onSubmitChallenge(message.id, selectedKeys);
      } finally {
        setSubmittingVote(false);
      }
    } else {
      setInlineResult(gradeInlineQuestionOption(payload, selectedKeys));
      setRevealAnswer(true);
    }
  };

  const showVotes = isChallenge && Boolean(myVote);
  const totalVoters = challenge?.totalVoters ?? 0;

  return (
    <div className="mt-1 rounded-xl border border-line bg-surface p-3 space-y-2.5 text-left shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {isConsult ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-err-bg text-err-text font-semibold">
              <Stethoscope className="w-3 h-3" aria-hidden="true" />
              联合会诊
            </span>
          ) : isChallenge ? (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold">
              <Zap className="w-3 h-3" aria-hidden="true" />
              盲选抢答
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-brand-soft text-brand-text font-medium">
              <BookOpen className="w-3 h-3" aria-hidden="true" />
              题目讨论
            </span>
          )}
          <span className="text-ink-3 truncate max-w-[145px]">
            {payload.bankName}
          </span>
        </div>
        <span className="px-1.5 py-0.5 rounded bg-elevated text-ink-3 font-medium shrink-0">
          {formatQuestionTypeLabel(payload.type)}
        </span>
      </div>

      {isConsult && payload.stuckNote && (
        <div className="rounded-lg bg-elevated/80 border border-line-soft px-2.5 py-1.5 text-[11.5px] text-ink-2">
          <span className="font-semibold text-ink mr-1">卡点：</span>
          {payload.stuckNote}
        </div>
      )}

      <p className="text-xs sm:text-[13px] text-ink font-medium leading-relaxed whitespace-pre-line break-words">
        {payload.stem}
      </p>

      {hasOptions && (
        <div className="space-y-1.5">
          {isMatching && (
            <div className="text-[11px] font-semibold text-ink-3">
              共用备选答案：
            </div>
          )}
          {payload.options.map((opt) => {
            const interactive =
              !isMatching &&
              ((isChallenge && !myVote) || (!isChallenge && inlineTryOpen && !inlineResult));
            const activeSelected =
              !isMatching && (myVote?.selectedKeys ?? selectedKeys).includes(opt.key);
            const isCorrectKey = !isMatching && correctKeys.includes(opt.key);
            const revealState =
              !isMatching && (showVotes || Boolean(inlineResult) || revealAnswer);

            const voteCount = challenge?.optionCounts?.[opt.key] ?? 0;
            const votePct =
              showVotes && totalVoters > 0
                ? Math.round((voteCount / totalVoters) * 100)
                : 0;

            let borderCls = 'border-line bg-elevated/55 text-ink-2';
            if (revealState && isCorrectKey) {
              borderCls = 'border-ok-border bg-ok-bg/70 text-ok-text font-medium';
            } else if (revealState && activeSelected && !isCorrectKey) {
              borderCls = 'border-err-border bg-err-bg/70 text-err-text font-medium';
            } else if (activeSelected) {
              borderCls = 'border-brand bg-brand-soft text-brand-text font-medium';
            }

            return (
              <button
                key={opt.key}
                type="button"
                disabled={!interactive || submittingVote}
                onClick={() => toggleOption(opt.key)}
                className={`relative w-full overflow-hidden text-left rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${borderCls} ${
                  interactive ? 'cursor-pointer hover:border-brand' : 'cursor-default'
                }`}
              >
                {showVotes && votePct > 0 && (
                  <span
                    aria-hidden="true"
                    className={`absolute inset-y-0 left-0 pointer-events-none transition-all duration-300 ${
                      isCorrectKey ? 'bg-emerald-500/15' : 'bg-brand/10'
                    }`}
                    style={{ width: `${votePct}%` }}
                  />
                )}
                <div className="relative flex items-center justify-between gap-2">
                  <div className="flex items-start gap-1.5 min-w-0">
                    <span className="font-mono font-bold shrink-0">{opt.key}.</span>
                    <span className="break-words">{opt.text}</span>
                  </div>
                  {showVotes && (
                    <span className="text-[10px] font-mono tabular-nums text-ink-3 shrink-0">
                      {votePct}%
                    </span>
                  )}
                </div>
              </button>
            );
          })}

          {isMatching && payload.subQuestions && payload.subQuestions.length > 0 && (
            <div className="pt-1.5 space-y-1.5 border-t border-line-soft">
              {payload.subQuestions.map((sq, idx) => (
                <div
                  key={sq.id || idx}
                  className="rounded-lg bg-elevated/70 border border-line-soft px-2.5 py-1.5 text-xs flex items-start justify-between gap-2"
                >
                  <span className="text-ink leading-relaxed break-words">
                    <strong className="font-mono text-brand-text mr-1">({idx + 1})</strong>
                    {sq.stem}
                  </span>
                  {revealAnswer && sq.answer && (
                    <span className="shrink-0 px-1.5 py-0.5 rounded bg-ok-bg border border-ok-border text-ok-text font-mono font-bold text-[11px]">
                      {sq.answer}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {isMultiple &&
            ((isChallenge && !myVote) || (!isChallenge && inlineTryOpen && !inlineResult)) && (
              <button
                type="button"
                disabled={selectedKeys.length === 0 || submittingVote}
                onClick={() => void handleSubmitMultiple()}
                className="w-full py-1.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-45 text-white text-xs font-medium cursor-pointer transition-colors"
              >
                {submittingVote ? '提交中…' : isChallenge ? '提交盲选抢答' : '提交试做答案'}
              </button>
            )}
        </div>
      )}

      {isChallenge && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            {myVote ? (
              <span
                className={`inline-flex items-center gap-1 font-semibold ${
                  myVote.isCorrect ? 'text-ok-text' : 'text-err-text'
                }`}
              >
                {myVote.isCorrect ? (
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {myVote.isCorrect ? '抢答正确' : `选了 ${myVote.selectedKeys.join('、')}`}
              </span>
            ) : (
              <span className="text-ink-3">盲选揭晓统计</span>
            )}
            <span className="text-ink-3 tabular-nums">· {totalVoters} 人</span>
          </div>
          {challenge?.firstCorrectName && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-medium text-[10.5px]">
              <Trophy className="w-3 h-3" aria-hidden="true" />
              首位：{challenge.firstCorrectName}
            </span>
          )}
        </div>
      )}

      {!isChallenge && inlineResult && (
        <div
          className={`flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg ${
            inlineResult.isCorrect ? 'bg-ok-bg text-ok-text' : 'bg-err-bg text-err-text'
          }`}
        >
          {inlineResult.isCorrect ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>
            {inlineResult.isCorrect
              ? '试做答对'
              : `答案：${inlineResult.correctKeys.join('、')}`}
          </span>
        </div>
      )}

      {(revealAnswer || showVotes) && (
        <div className="rounded-lg bg-elevated border border-line-soft p-2.5 space-y-1 text-xs">
          <div className="font-semibold text-brand-text">
            参考答案：{payload.answerSummary}
          </div>
          {payload.explanation && (
            <p className="text-ink-2 leading-relaxed whitespace-pre-line">
              {payload.explanation}
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-line-soft">
        <button
          type="button"
          onClick={() => setRevealAnswer((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-2 hover:text-brand-text cursor-pointer"
        >
          {revealAnswer || showVotes ? (
            <>
              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              {showVotes ? '已揭晓' : '收起答案'}
            </>
          ) : (
            <>
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              看答案
            </>
          )}
        </button>

        {hasLocalMatch ? (
          <button
            type="button"
            onClick={() => onJumpToQuestion(payload.questionId)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-brand-soft text-brand-text hover:opacity-90 text-[11px] font-medium cursor-pointer"
          >
            去做题
            <ArrowRight className="w-3 h-3" aria-hidden="true" />
          </button>
        ) : (
          !isChallenge &&
          hasOptions && (
            <button
              type="button"
              onClick={() => {
                setInlineTryOpen(true);
                setInlineResult(null);
                setSelectedKeys([]);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-brand-soft text-brand-text hover:opacity-90 text-[11px] font-medium cursor-pointer"
            >
              {inlineTryOpen ? '重做' : '原地试做'}
            </button>
          )
        )}
      </div>

      {/* Joint Consultation Opinions Thread */}
      <ConsultOpinionsSection
        message={message}
        clientId={clientId}
        activeBankId={activeBankId}
        localQuestionIds={localQuestionIds}
        onSubmitOpinion={onSubmitOpinion}
        onAdoptOpinion={onAdoptOpinion}
        onNotify={onNotify}
      />
    </div>
  );
}

interface FileCardBubbleProps {
  message: StudyChatMessage;
  onImportBank: (bank: QuestionBank) => void;
  onAdoptCharacter: (card: CharacterCard) => void;
  onPreviewText: (title: string, content: string) => void;
  onPreviewImage: (url: string, title: string) => void;
  onNotify: (msg: string) => void;
}

function FileCardBubble({
  message,
  onImportBank,
  onAdoptCharacter,
  onPreviewText,
  onPreviewImage,
  onNotify,
}: FileCardBubbleProps) {
  const file = message.filePayload;
  const [busyAction, setBusyAction] = useState<'import' | 'download' | 'preview' | null>(null);
  const [importedDone, setImportedDone] = useState(false);

  if (!file) return null;

  if (file.fileKind === 'image') {
    const imgUrl = getChatFileRawUrl(file.fileId);
    return (
      <div className="mt-1 space-y-1">
        <button
          type="button"
          onClick={() => onPreviewImage(imgUrl, file.fileName)}
          className="block overflow-hidden rounded-xl border border-line bg-elevated max-w-[230px] cursor-pointer hover:opacity-95 transition-opacity"
          title="点击查看大图"
        >
          <img
            src={imgUrl}
            alt={file.fileName}
            loading="lazy"
            className="max-h-56 w-auto object-contain block"
          />
        </button>
        <div className="flex items-center gap-1.5 text-[10.5px] text-ink-3">
          <ImageIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span className="truncate max-w-[140px]">{file.fileName}</span>
          <span>· {formatFileSize(file.storedBytes)}</span>
        </div>
      </div>
    );
  }

  const handleDownload = async () => {
    setBusyAction('download');
    try {
      const data = await fetchChatFilePayload(file.fileId);
      if (data.text !== null) {
        triggerTextDownload(data.fileName, data.text);
      } else {
        triggerBytesDownload(data.fileName, data.bytes, data.mimeType);
      }
      onNotify(`已开始下载「${file.fileName}」`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '文件下载失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handleOneClickImport = async () => {
    setBusyAction('import');
    try {
      const data = await fetchChatFilePayload(file.fileId);
      if (!data.text) throw new Error('该文件不是有效的 JSON 文本');
      if (file.fileKind === 'quiz_bank') {
        const bank = parseImportedBankJson(data.text);
        onImportBank(bank);
        setImportedDone(true);
        onNotify(`已一键导入题库「${bank.name}」（共 ${bank.questions.length} 题）`);
      } else if (file.fileKind === 'character_card') {
        const card = parseImportedCharacterJson(data.text);
        onAdoptCharacter(card);
        setImportedDone(true);
        onNotify(`已领养学伴「${card.name}」`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '导入失败');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePreview = async () => {
    setBusyAction('preview');
    try {
      const data = await fetchChatFilePayload(file.fileId);
      if (data.text === null) throw new Error('暂不支持纯文本预览，请直接下载查看');
      onPreviewText(file.fileName, data.text);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '预览失败');
    } finally {
      setBusyAction(null);
    }
  };

  const canPreviewText =
    file.fileKind === 'text_file' ||
    file.fileName.toLowerCase().endsWith('.csv') ||
    file.fileName.toLowerCase().endsWith('.json');

  return (
    <div className="mt-1 rounded-xl border border-line bg-surface p-2.5 space-y-2 shadow-xs">
      <div className="flex items-start gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-brand-soft border border-brand-border flex items-center justify-center shrink-0 text-brand-text">
          {file.fileKind === 'quiz_bank' ? (
            <FileJson className="w-4 h-4" aria-hidden="true" />
          ) : file.fileKind === 'character_card' ? (
            <UserPlus className="w-4 h-4" aria-hidden="true" />
          ) : file.fileKind === 'spreadsheet' ? (
            <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
          ) : (
            <FileText className="w-4 h-4" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-semibold text-ink truncate max-w-[175px]">
              {file.fileKind === 'quiz_bank'
                ? file.summaryMeta?.bankName || file.fileName
                : file.fileKind === 'character_card'
                ? file.summaryMeta?.characterName || file.fileName
                : file.fileName}
            </span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-elevated text-ink-3 shrink-0">
              {file.fileKind === 'quiz_bank'
                ? `${file.summaryMeta?.questionCount ?? '?'}题`
                : file.fileKind === 'character_card'
                ? '角色卡'
                : '资料'}
            </span>
          </div>
          <p className="text-[10.5px] text-ink-3 mt-0.5 truncate">
            {file.fileName} · {formatFileSize(file.rawBytes)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {(file.fileKind === 'quiz_bank' || file.fileKind === 'character_card') && (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleOneClickImport()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand hover:bg-brand-hover text-white text-[11px] font-medium cursor-pointer disabled:opacity-60"
          >
            {busyAction === 'import' ? (
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            ) : importedDone ? (
              <Check className="w-3 h-3" aria-hidden="true" />
            ) : (
              <Sparkles className="w-3 h-3" aria-hidden="true" />
            )}
            {importedDone
              ? '已导入'
              : file.fileKind === 'quiz_bank'
              ? '一键导入'
              : '领养学伴'}
          </button>
        )}
        {canPreviewText && (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handlePreview()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-elevated hover:bg-subtle border border-line text-ink-2 text-[11px] cursor-pointer"
          >
            <Eye className="w-3 h-3" aria-hidden="true" />
            预览
          </button>
        )}
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void handleDownload()}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-elevated hover:bg-subtle border border-line text-ink-2 text-[11px] cursor-pointer"
        >
          <Download className="w-3 h-3" aria-hidden="true" />
          下载
        </button>
      </div>
    </div>
  );
}

export function StudyChatRoomDrawer({
  open,
  onClose,
  siteOnlineCount,
  activeBankId = null,
  activeBankName = '当前题库',
  activeBankQuestions = [],
  equippedTitle = '',
  isGoldTitle = false,
  activityText = '',
  currentQuestionPayload,
  localQuestionIds,
  pendingShareQuestion,
  onConsumePendingShareQuestion,
  pendingShareBank,
  onConsumePendingShareBank,
  pendingShareNote,
  onConsumePendingShareNote,
  pendingShareBattleReport,
  onConsumePendingShareBattleReport,
  onJumpToQuestion,
  onImportBank,
  onAdoptCharacter,
  onProfileChange,
  onActiveRoomChange,
  onUnreadChange,
}: StudyChatRoomDrawerProps) {
  const [clientId] = useState<string>(() => getOrCreateChatClientId());
  const [profile, setProfile] = useState<StudyChatProfile>(() =>
    loadStudyChatProfile()
  );
  const [nicknameDraft, setNicknameDraft] = useState(profile.nickname);

  const [activeRoom, setActiveRoom] = useState<{
    roomId: string;
    label: string;
    passphrase: string;
    isPublic: boolean;
  }>(() => loadActiveRoom());
  const [recentRooms, setRecentRooms] = useState<StudyChatRecentRoom[]>(() =>
    loadRecentRooms()
  );
  const [passphraseInput, setPassphraseInput] = useState('');

  // Drawer sub-panels
  const [roomPanelOpen, setRoomPanelOpen] = useState(false);
  const [profilePanelOpen, setProfilePanelOpen] = useState(false);
  const [plusGridOpen, setPlusGridOpen] = useState(false);
  const [pomoGoalPanelOpen, setPomoGoalPanelOpen] = useState(false);
  const [noteComposerOpen, setNoteComposerOpen] = useState(false);
  const [noteBodyDraft, setNoteBodyDraft] = useState('');
  const [noticeEditing, setNoticeEditing] = useState(false);
  const [noticeDraft, setNoticeDraft] = useState('');
  const [customPomoMin, setCustomPomoMin] = useState('45');
  const [showCustomPomoInput, setShowCustomPomoInput] = useState(false);

  // Realtime room state (dual-layer presence)
  const [connStatus, setConnStatus] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [messages, setMessages] = useState<StudyChatMessage[]>([]);
  const [inRoomMembers, setInRoomMembers] = useState<RoomMember[]>([]);
  const [awayOnlineMembers, setAwayOnlineMembers] = useState<RoomMember[]>([]);
  const [notice, setNotice] = useState<RoomNotice | null>(null);
  const [pomodoro, setPomodoro] = useState<RoomPomodoroState | null>(null);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());
  const [pomoCelebrationText, setPomoCelebrationText] = useState<string | null>(null);
  const prevPomoActiveRef = useRef(false);

  // Message action bar open state (for mobile tap / quiet ⋯ button)
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);

  // Active PK play modal message ID
  const [activePkMsgId, setActivePkMsgId] = useState<string | null>(null);

  // Typing indicators
  const [typingPeers, setTypingPeers] = useState<
    Record<string, { nickname: string; expiresAt: number }>
  >({});

  // Composer & staging state
  const [draftText, setDraftText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatReplyRef | null>(null);
  const [shareDraftQuestion, setShareDraftQuestion] =
    useState<StudyChatQuestionPayload | null>(null);
  const [shareConsultMode, setShareConsultMode] =
    useState<QuestionConsultMode>('discuss');
  const [shareStuckNote, setShareStuckNote] = useState('');
  const [shareDraftBank, setShareDraftBank] = useState<QuestionBank | null>(null);
  const [shareDraftNote, setShareDraftNote] = useState<Omit<
    NoteCardPayload,
    'likedByClientIds'
  > | null>(null);
  const [shareDraftReport, setShareDraftReport] =
    useState<BattleReportPayload | null>(null);
  const [sending, setSending] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [bannerTip, setBannerTip] = useState<string | null>(null);
  const [copiedPassphrase, setCopiedPassphrase] = useState(false);

  // Preview modals
  const [textPreviewModal, setTextPreviewModal] = useState<{
    title: string;
    content: string;
  } | null>(null);
  const [imagePreviewModal, setImagePreviewModal] = useState<{
    url: string;
    title: string;
  } | null>(null);

  const lastSeqRef = useRef(0);
  const lastSendMsRef = useRef(0);
  const lastPokeMsRef = useRef(0);
  const lastTypingSentMsRef = useRef(0);
  const connectedRoomIdRef = useRef<string | null>(null);
  const feedRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  const [isInputFocused, setIsInputFocused] = useState(false);

  useEffect(() => {
    if (!open) {
      setIsInputFocused(false);
      setTextPreviewModal(null);
      setImagePreviewModal(null);
      setActiveActionMsgId(null);
      setPlusGridOpen(false);
      setPomoGoalPanelOpen(false);
      setNoteComposerOpen(false);
      setActivePkMsgId(null);
    }
  }, [open]);

  // Global reentrant body scroll lock while drawer is open
  useBodyScrollLock(open);

  const [mobileViewport, setMobileViewport] = useState<{
    hasKeyboardOverlay: boolean;
    offsetTop: number;
    height: number | null;
  }>({
    hasKeyboardOverlay: false,
    offsetTop: 0,
    height: null,
  });

  const syncMobileVisualViewport = useCallback(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;
    const next = computeMobileKeyboardViewport({
      isMobile: window.innerWidth < 640,
      innerHeight: window.innerHeight,
      visualViewportHeight: vv ? vv.height : null,
      visualViewportOffsetTop: vv ? vv.offsetTop : 0,
    });
    setMobileViewport((prev) =>
      prev.hasKeyboardOverlay === next.hasKeyboardOverlay &&
      prev.offsetTop === next.offsetTop &&
      prev.height === next.height
        ? prev
        : {
            hasKeyboardOverlay: next.hasKeyboardOverlay,
            offsetTop: next.offsetTop,
            height: next.height,
          }
    );
  }, []);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    syncMobileVisualViewport();
    const vv = window.visualViewport;
    const onChange = () => syncMobileVisualViewport();
    window.addEventListener('resize', onChange);
    vv?.addEventListener('resize', onChange);
    vv?.addEventListener('scroll', onChange);
    return () => {
      window.removeEventListener('resize', onChange);
      vv?.removeEventListener('resize', onChange);
      vv?.removeEventListener('scroll', onChange);
    };
  }, [open, syncMobileVisualViewport]);

  const handleInputFocus = useCallback(() => {
    setIsInputFocused(true);
    setPlusGridOpen(false);
    if (typeof window === 'undefined') return;
    syncMobileVisualViewport();
    window.setTimeout(() => syncMobileVisualViewport(), 60);
    window.setTimeout(() => syncMobileVisualViewport(), 240);
  }, [syncMobileVisualViewport]);

  const handleInputBlur = useCallback(() => {
    setIsInputFocused(false);
    if (typeof window === 'undefined') return;
    window.setTimeout(() => syncMobileVisualViewport(), 60);
    window.setTimeout(() => syncMobileVisualViewport(), 240);
  }, [syncMobileVisualViewport]);

  const showToast = useCallback((msg: string) => {
    setBannerTip(msg);
    window.setTimeout(() => {
      setBannerTip((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  useEffect(() => {
    onProfileChange?.(profile, activeRoom.roomId);
    onActiveRoomChange?.(activeRoom.roomId);
  }, [profile, activeRoom.roomId, onProfileChange, onActiveRoomChange]);

  const prevOpenForReadRef = useRef(open);
  useEffect(() => {
    const wasOpen = prevOpenForReadRef.current;
    prevOpenForReadRef.current = open;
    if (open) {
      onUnreadChange?.(false);
      if (lastSeqRef.current > 0) {
        saveRoomLastReadSeq(activeRoom.roomId, lastSeqRef.current);
      }
    } else if (wasOpen && lastSeqRef.current > 0) {
      saveRoomLastReadSeq(activeRoom.roomId, lastSeqRef.current);
    }
  }, [open, activeRoom.roomId, onUnreadChange]);

  // Consume external staging requests
  useEffect(() => {
    if (open && pendingShareQuestion) {
      setShareDraftQuestion(pendingShareQuestion.payload);
      setShareConsultMode(
        pendingShareQuestion.payload.options.length >= 2 &&
          pendingShareQuestion.payload.type !== 'matching'
          ? 'quiz'
          : 'consult'
      );
      setShareStuckNote('');
      onConsumePendingShareQuestion();
    }
  }, [open, pendingShareQuestion, onConsumePendingShareQuestion]);

  useEffect(() => {
    if (!pendingShareBank) return;
    setShareDraftBank(pendingShareBank.bank);
    onConsumePendingShareBank?.();
  }, [pendingShareBank, onConsumePendingShareBank]);

  useEffect(() => {
    if (open && pendingShareNote) {
      setShareDraftNote(pendingShareNote.payload);
      onConsumePendingShareNote?.();
    }
  }, [open, pendingShareNote, onConsumePendingShareNote]);

  useEffect(() => {
    if (open && pendingShareBattleReport) {
      setShareDraftReport(pendingShareBattleReport.payload);
      onConsumePendingShareBattleReport?.();
    }
  }, [open, pendingShareBattleReport, onConsumePendingShareBattleReport]);

  // Auto-grow textarea height smoothly (1-4 lines)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(104, Math.max(36, el.scrollHeight))}px`;
  }, [draftText, open]);

  // Room SSE stream strictly tied to `open`
  useEffect(() => {
    if (!open) return;

    const isRoomChanged = connectedRoomIdRef.current !== activeRoom.roomId;
    connectedRoomIdRef.current = activeRoom.roomId;
    if (isRoomChanged) {
      lastSeqRef.current = 0;
      setMessages([]);
      setInRoomMembers([]);
      setAwayOnlineMembers([]);
      setTypingPeers({});
      setPomoCelebrationText(null);
      prevPomoActiveRef.current = false;
    }

    const disconnect = connectRoomStream({
      roomId: activeRoom.roomId,
      clientId,
      nickname: profile.nickname,
      avatarId: profile.avatarId,
      equippedTitle: equippedTitle || undefined,
      isGoldTitle: isGoldTitle || undefined,
      activityText: activityText || undefined,
      getSinceSeq: () => lastSeqRef.current,
      handlers: {
        onStatusChange: (status) => setConnStatus(status),
        onInit: (data) => {
          const now = Date.now();
          setNowTickMs(now);
          setServerTimeOffsetMs(data.serverTimeMs - now);
          setInRoomMembers(data.inRoomMembers ?? data.members);
          setAwayOnlineMembers(data.awayOnlineMembers ?? []);
          setNotice(data.notice);
          setPomodoro(data.pomodoro);
          prevPomoActiveRef.current = Boolean(data.pomodoro?.active);
          setMessages((prev) => {
            const next = data.incremental
              ? mergeIncomingMessages(prev, data.messages)
              : mergeIncomingMessages([], data.messages);
            const maxSeq = next.reduce((acc, m) => Math.max(acc, m.seq), data.latestSeq);
            lastSeqRef.current = maxSeq;
            if (openRef.current && maxSeq > 0) {
              saveRoomLastReadSeq(activeRoom.roomId, maxSeq);
              onUnreadChange?.(false);
            }
            return next;
          });
        },
        onMessageCreated: (msg) => {
          setMessages((prev) => mergeIncomingMessages(prev, [msg]));
          lastSeqRef.current = Math.max(lastSeqRef.current, msg.seq);
          if (openRef.current) {
            saveRoomLastReadSeq(activeRoom.roomId, lastSeqRef.current);
            onUnreadChange?.(false);
          } else if (msg.senderClientId !== clientId) {
            const lastRead = loadRoomLastReadSeq(activeRoom.roomId);
            if (msg.seq > lastRead) onUnreadChange?.(true);
          }
        },
        onMessageUpdated: (updated) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? updated : m))
          );
        },
        onMessageDeleted: (msgId) => {
          setMessages((prev) => prev.filter((m) => m.id !== msgId));
        },
        onPresence: (nextMembers) => {
          setInRoomMembers(nextMembers);
        },
        onPresenceSnapshot: (snap) => {
          setInRoomMembers(snap.inRoomMembers);
          setAwayOnlineMembers(snap.awayOnlineMembers);
        },
        onPkUpdated: (updated) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === updated.id ? updated : m))
          );
        },
        onTyping: (ev) => {
          if (ev.clientId === clientId) return;
          setTypingPeers((prev) => {
            const next = { ...prev };
            if (!ev.isTyping) {
              delete next[ev.clientId];
            } else {
              next[ev.clientId] = {
                nickname: ev.nickname,
                expiresAt: Date.now() + 3_500,
              };
            }
            return next;
          });
        },
        onPoke: (ev) => {
          if (ev.targetClientId === clientId) {
            showToast(`👋 ${ev.text}`);
          }
        },
        onNoticeUpdated: (nextNotice) => {
          setNotice(nextNotice);
        },
        onPomodoroUpdated: (nextPomo, serverTimeMs) => {
          const now = Date.now();
          setNowTickMs(now);
          setServerTimeOffsetMs(serverTimeMs - now);
          setPomodoro(nextPomo);
          prevPomoActiveRef.current = Boolean(nextPomo.active);
          if (nextPomo.active) {
            setPomoCelebrationText(null);
          }
        },
      },
    });

    return () => {
      disconnect();
    };
  }, [
    open,
    activeRoom.roomId,
    clientId,
    profile.nickname,
    profile.avatarId,
    equippedTitle,
    isGoldTitle,
    activityText,
    onUnreadChange,
    showToast,
  ]);

  // 1-second timer for Pomodoro countdown & typing peer pruning
  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowTickMs(now);
      setTypingPeers((prev) => {
        const entries = Object.entries(prev);
        if (entries.length === 0) return prev;
        let changed = false;
        const next: Record<string, { nickname: string; expiresAt: number }> = {};
        for (const [cid, item] of entries) {
          if (item.expiresAt > now) next[cid] = item;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open]);

  const pomoRemainingSec = useMemo(() => {
    if (!pomodoro) return 0;
    if (pomodoro.paused) return Math.min(pomodoro.durationSec, pomodoro.remainingSec);
    if (!pomodoro.active || pomodoro.endAtMs <= 0) return 0;
    const adjustedNow = nowTickMs + serverTimeOffsetMs;
    const raw = Math.ceil((pomodoro.endAtMs - adjustedNow) / 1000);
    return Math.min(pomodoro.durationSec, Math.max(0, raw));
  }, [pomodoro, nowTickMs, serverTimeOffsetMs]);

  useEffect(() => {
    if (
      pomodoro?.active &&
      prevPomoActiveRef.current &&
      pomodoro.endAtMs > 0 &&
      pomoRemainingSec === 0
    ) {
      prevPomoActiveRef.current = false;
      setPomoCelebrationText(
        `🎉 「${pomodoro.label || '专注番茄钟'}」完成！休息一下喝口水吧～`
      );
    }
  }, [pomodoro, pomoRemainingSec]);

  // Auto-scroll local message feed container directly (never shifts mobile document viewport)
  useEffect(() => {
    if (!open) return;
    const el = feedRef.current;
    if (!el) return;
    const rafId = window.requestAnimationFrame(() => {
      if (feedRef.current) {
        feedRef.current.scrollTop = feedRef.current.scrollHeight;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [open, messages.length]);

  const activePkMessage = useMemo(
    () => (activePkMsgId ? messages.find((m) => m.id === activePkMsgId) ?? null : null),
    [activePkMsgId, messages]
  );

  const buddyList = useMemo(() => {
    return [
      ...inRoomMembers.map((m) => ({ ...m, presenceState: 'in_room' as const })),
      ...awayOnlineMembers.map((m) => ({ ...m, presenceState: 'away' as const })),
    ];
  }, [inRoomMembers, awayOnlineMembers]);

  const showSlimActiveBar = Boolean(
    notice?.text || pomodoro?.active || pomodoro?.paused
  );

  const switchRoom = (rawInput: string) => {
    const resolved = resolveRoomFromInput(rawInput);
    setActiveRoom(resolved);
    setRecentRooms(recordRecentRoom(resolved));
    setPassphraseInput('');
    setRoomPanelOpen(false);
    setReplyTo(null);
    showToast(
      resolved.isPublic
        ? `已切换到「${PUBLIC_LOBBY_LABEL}」`
        : `已进入暗号室「${resolved.passphrase}」`
    );
  };

  const handleCopyPassphrase = async () => {
    if (!activeRoom.passphrase) return;
    try {
      await navigator.clipboard.writeText(activeRoom.passphrase);
      setCopiedPassphrase(true);
      showToast(`已复制暗号「${activeRoom.passphrase}」`);
      window.setTimeout(() => setCopiedPassphrase(false), 1800);
    } catch {
      showToast(`房间暗号：${activeRoom.passphrase}`);
    }
  };

  const handleSaveProfile = (patch: Partial<StudyChatProfile>) => {
    const updated = saveStudyChatProfile({
      ...profile,
      ...patch,
    });
    setProfile(updated);
    setNicknameDraft(updated.nickname);
  };

  const handleSendText = async () => {
    const text = draftText.trim();
    if (!text || sending) return;
    const now = Date.now();
    if (now - lastSendMsRef.current < CHAT_SEND_COOLDOWN_MS) {
      showToast('发送太快啦，请稍等 1 秒～');
      return;
    }
    setSending(true);
    try {
      lastSendMsRef.current = now;
      await sendRoomMessage(activeRoom.roomId, {
        clientId,
        senderName: profile.nickname,
        avatarId: profile.avatarId,
        equippedTitle: equippedTitle || undefined,
        isGoldTitle: isGoldTitle || undefined,
        kind: 'text',
        text: text.slice(0, CHAT_MAX_TEXT_LENGTH),
        replyTo: replyTo ?? undefined,
      });
      setDraftText('');
      setReplyTo(null);
      void sendTypingStatus(activeRoom.roomId, clientId, profile.nickname, false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发送失败，请重试');
    } finally {
      setSending(false);
    }
  };

  const handleConfirmShareQuestion = async () => {
    if (!shareDraftQuestion || sending) return;
    setSending(true);
    try {
      const canQuiz =
        shareDraftQuestion.options.length >= 2 &&
        shareDraftQuestion.type !== 'matching';
      const resolvedMode: QuestionConsultMode =
        shareConsultMode === 'quiz' && !canQuiz ? 'discuss' : shareConsultMode;
      const finalPayload: StudyChatQuestionPayload = {
        ...shareDraftQuestion,
        consultMode: resolvedMode,
        isQuizChallenge: resolvedMode === 'quiz' && canQuiz,
        ...(resolvedMode === 'consult' && shareStuckNote.trim()
          ? { stuckNote: shareStuckNote.trim().slice(0, 140) }
          : {}),
      };
      await sendRoomMessage(activeRoom.roomId, {
        clientId,
        senderName: profile.nickname,
        avatarId: profile.avatarId,
        equippedTitle: equippedTitle || undefined,
        isGoldTitle: isGoldTitle || undefined,
        kind: 'question',
        text:
          resolvedMode === 'consult'
            ? `发起联合会诊：${finalPayload.stem.slice(0, 40)}`
            : resolvedMode === 'quiz'
            ? `发起了盲选抢答：${finalPayload.stem.slice(0, 40)}`
            : `分享了一道题：${finalPayload.stem.slice(0, 40)}`,
        questionPayload: finalPayload,
      });
      setShareDraftQuestion(null);
      setShareStuckNote('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '分享题目失败');
    } finally {
      setSending(false);
    }
  };

  const handleConfirmShareBank = async () => {
    if (!shareDraftBank || uploadingFile || sending) return;
    setUploadingFile(true);
    try {
      const safeFileBase =
        shareDraftBank.name
          .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
          .trim()
          .slice(0, 60) || '题库分享';
      const exportPayload = {
        schemaVersion: 2,
        exportedAt: new Date().toISOString(),
        bank: {
          ...shareDraftBank,
          isBuiltin: false,
        },
      };
      const prepared = prepareTextOrJsonFileUpload(
        `${safeFileBase}.json`,
        JSON.stringify(exportPayload),
        { parseBank: parseImportedBankJson }
      );
      const uploaded = await uploadChatFile({
        roomId: activeRoom.roomId,
        clientId,
        fileName: prepared.fileName,
        mimeType: prepared.mimeType,
        compressed: prepared.compressed,
        rawBytes: prepared.rawBytes,
        payloadBase64: prepared.payloadBase64,
      });
      await sendRoomMessage(activeRoom.roomId, {
        clientId,
        senderName: profile.nickname,
        avatarId: profile.avatarId,
        equippedTitle: equippedTitle || undefined,
        isGoldTitle: isGoldTitle || undefined,
        kind: 'file',
        text: `分享了题库：${shareDraftBank.name}（共 ${shareDraftBank.questions.length} 题）`,
        replyTo: replyTo ?? undefined,
        filePayload: {
          fileId: uploaded.fileId,
          fileName: uploaded.fileName,
          fileKind: 'quiz_bank',
          mimeType: uploaded.mimeType,
          rawBytes: uploaded.rawBytes,
          storedBytes: uploaded.storedBytes,
          compressed: uploaded.compressed,
          summaryMeta: {
            bankName: shareDraftBank.name.slice(0, 100),
            questionCount: shareDraftBank.questions.length,
          },
        },
      });
      setShareDraftBank(null);
      setReplyTo(null);
      showToast(`已将题库「${shareDraftBank.name}」发到当前房间`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发送题库失败');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleConfirmShareNote = async () => {
    if (!shareDraftNote || sending) return;
    setSending(true);
    try {
      await sendRoomMessage(activeRoom.roomId, {
        clientId,
        senderName: profile.nickname,
        avatarId: profile.avatarId,
        equippedTitle: equippedTitle || undefined,
        isGoldTitle: isGoldTitle || undefined,
        kind: 'note_card',
        text: `分享了一条防坑口诀：${shareDraftNote.noteBody.slice(0, 40)}`,
        noteCardPayload: {
          ...shareDraftNote,
          likedByClientIds: [],
        },
      });
      setShareDraftNote(null);
      showToast('防坑口诀漂流卡已发出！');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发送口诀失败');
    } finally {
      setSending(false);
    }
  };

  const handleConfirmShareBattleReport = async () => {
    if (!shareDraftReport || sending) return;
    setSending(true);
    try {
      await sendRoomMessage(activeRoom.roomId, {
        clientId,
        senderName: profile.nickname,
        avatarId: profile.avatarId,
        equippedTitle: equippedTitle || undefined,
        isGoldTitle: isGoldTitle || undefined,
        kind: 'battle_report',
        text: `晒出了「${shareDraftReport.title}」战报：${shareDraftReport.scoreLabel}`,
        battleReportPayload: {
          ...shareDraftReport,
          equippedTitle: shareDraftReport.equippedTitle || equippedTitle || undefined,
          isGoldTitle: shareDraftReport.isGoldTitle ?? (isGoldTitle || undefined),
        },
      });
      setShareDraftReport(null);
      showToast('战报已晒到自习室！');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发送战报失败');
    } finally {
      setSending(false);
    }
  };

  const handleCreatePkRace = async () => {
    setPlusGridOpen(false);
    const picked = pickPkQuestionsFromBank(activeBankQuestions, 5);
    if (picked.length === 0) {
      showToast('当前题库暂无可用的单选/多选题来发起 PK');
      return;
    }
    setSending(true);
    try {
      const msg = await createPkRace(activeRoom.roomId, {
        clientId,
        senderName: profile.nickname,
        avatarId: profile.avatarId,
        equippedTitle: equippedTitle || undefined,
        isGoldTitle: isGoldTitle || undefined,
        bankName: activeBankName,
        title: `${activeBankName.slice(0, 12)} · ${picked.length}题 PK`,
        perQuestionSec: 20,
        questions: picked,
      });
      setActivePkMsgId(msg.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发起 PK 失败');
    } finally {
      setSending(false);
    }
  };

  const handleOpenPkPlay = async (msgId: string) => {
    const target = messages.find((m) => m.id === msgId);
    if (!target?.pkState) return;
    if (!target.pkState.participants[clientId]) {
      try {
        await joinPkRace(activeRoom.roomId, msgId, {
          clientId,
          nickname: profile.nickname,
          avatarId: profile.avatarId,
          equippedTitle: equippedTitle || undefined,
          isGoldTitle: isGoldTitle || undefined,
        });
      } catch (err) {
        showToast(err instanceof Error ? err.message : '加入 PK 失败');
        return;
      }
    }
    setActivePkMsgId(msgId);
  };

  const handleSendBlindBox = async () => {
    setPlusGridOpen(false);
    const box = pickBlindBoxQuestion(activeBankQuestions, activeBankName);
    if (!box) {
      showToast('当前题库为空，无法抽取盲盒');
      return;
    }
    setSending(true);
    try {
      await sendRoomMessage(activeRoom.roomId, {
        clientId,
        senderName: profile.nickname,
        avatarId: profile.avatarId,
        equippedTitle: equippedTitle || undefined,
        isGoldTitle: isGoldTitle || undefined,
        kind: 'blind_box',
        text: `抛出了抽背盲盒：${box.stem.slice(0, 38)}`,
        blindBoxPayload: box,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发射盲盒失败');
    } finally {
      setSending(false);
    }
  };

  const handleSubmitCustomNote = async () => {
    const body = noteBodyDraft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await sendRoomMessage(activeRoom.roomId, {
        clientId,
        senderName: profile.nickname,
        avatarId: profile.avatarId,
        equippedTitle: equippedTitle || undefined,
        isGoldTitle: isGoldTitle || undefined,
        kind: 'note_card',
        text: `分享了一条口诀：${body.slice(0, 38)}`,
        noteCardPayload: {
          questionId: currentQuestionPayload?.questionId ?? 'general',
          bankName: currentQuestionPayload?.bankName ?? activeBankName,
          stemSummary: currentQuestionPayload?.stem?.slice(0, 80) ?? '',
          answerSummary: currentQuestionPayload?.answerSummary?.slice(0, 60) ?? undefined,
          noteBody: body.slice(0, 800),
          likedByClientIds: [],
        },
      });
      setNoteBodyDraft('');
      setNoteComposerOpen(false);
      showToast('口诀漂流卡已发出！');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发送口诀失败');
    } finally {
      setSending(false);
    }
  };

  const processAndUploadFile = async (file: File) => {
    if (uploadingFile) return;
    setUploadingFile(true);
    try {
      const lowerName = (file.name || '').toLowerCase();
      const isImage =
        file.type.startsWith('image/') ||
        /\.(png|jpe?g|webp)$/i.test(lowerName);
      const isTextOrJson = /\.(json|txt|md|csv)$/i.test(lowerName);
      const isExcel = /\.xlsx$/i.test(lowerName);

      let prepared;
      if (isImage) {
        prepared = await compressImageFileToWebp(file);
      } else if (isTextOrJson) {
        const rawText = await file.text();
        prepared = prepareTextOrJsonFileUpload(file.name, rawText, {
          parseBank: parseImportedBankJson,
          parseCharacter: parseImportedCharacterJson,
        });
      } else if (isExcel) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        prepared = prepareBinaryFileUpload(
          file.name,
          file.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          bytes
        );
      } else {
        throw new Error(
          '仅支持 .json / .txt / .md / .xlsx / .csv 与 .png / .jpg / .webp'
        );
      }

      const uploaded = await uploadChatFile({
        roomId: activeRoom.roomId,
        clientId,
        fileName: prepared.fileName,
        mimeType: prepared.mimeType,
        compressed: prepared.compressed,
        rawBytes: prepared.rawBytes,
        payloadBase64: prepared.payloadBase64,
      });

      await sendRoomMessage(activeRoom.roomId, {
        clientId,
        senderName: profile.nickname,
        avatarId: profile.avatarId,
        equippedTitle: equippedTitle || undefined,
        isGoldTitle: isGoldTitle || undefined,
        kind: 'file',
        text:
          prepared.fileKind === 'image'
            ? '[图片截图]'
            : `分享了文件：${uploaded.fileName}`,
        replyTo: replyTo ?? undefined,
        filePayload: {
          fileId: uploaded.fileId,
          fileName: uploaded.fileName,
          fileKind: prepared.fileKind,
          mimeType: uploaded.mimeType,
          rawBytes: uploaded.rawBytes,
          storedBytes: uploaded.storedBytes,
          compressed: uploaded.compressed,
          summaryMeta: prepared.summaryMeta,
        },
      });
      setReplyTo(null);
      showToast(
        prepared.fileKind === 'quiz_bank'
          ? '题库已脱敏压缩发送'
          : prepared.fileKind === 'image'
          ? `截图已压缩至 ${formatFileSize(uploaded.storedBytes)}`
          : `已发送「${uploaded.fileName}」`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '文件发送失败');
    } finally {
      setUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handlePasteInComposer = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const imgFile = item.getAsFile();
        if (imgFile) {
          e.preventDefault();
          const named = new File(
            [imgFile],
            `paste_screenshot_${Date.now()}.png`,
            { type: imgFile.type || 'image/png' }
          );
          void processAndUploadFile(named);
          return;
        }
      }
    }
  };

  const handlePoke = async (member: RoomMember) => {
    if (member.clientId === clientId) {
      showToast('这是你自己哟～点击其他同桌可以拍一拍');
      return;
    }
    const now = Date.now();
    if (now - lastPokeMsRef.current < CHAT_POKE_COOLDOWN_MS) {
      const waitSec = Math.ceil((CHAT_POKE_COOLDOWN_MS - (now - lastPokeMsRef.current)) / 1000);
      showToast(`拍一拍冷却中，${waitSec} 秒后再试`);
      return;
    }
    try {
      lastPokeMsRef.current = now;
      await pokeRoomMember(activeRoom.roomId, {
        clientId,
        senderName: profile.nickname,
        avatarId: profile.avatarId,
        targetClientId: member.clientId,
        targetName: member.nickname,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '拍一拍失败');
    }
  };

  const handleSaveNotice = async () => {
    try {
      await updateRoomNotice(
        activeRoom.roomId,
        clientId,
        profile.nickname,
        noticeDraft.trim().slice(0, CHAT_MAX_NOTICE_LENGTH)
      );
      setNoticeEditing(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新目标失败');
    }
  };

  const handlePomodoroAction = async (
    action: 'start' | 'pause' | 'resume' | 'stop',
    phase?: PomodoroPhase,
    durationSec?: number
  ) => {
    try {
      await updateRoomPomodoro(activeRoom.roomId, {
        clientId,
        action,
        phase,
        durationSec,
        startedBy: profile.nickname,
      });
      setShowCustomPomoInput(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新番茄钟失败');
    }
  };

  const handleReaction = async (msgId: string, emoji: ChatReactionEmoji) => {
    try {
      await toggleMessageReaction(activeRoom.roomId, msgId, clientId, emoji);
      setActiveActionMsgId(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '回应失败');
    }
  };

  const handleDeleteOwn = async (msgId: string) => {
    try {
      await deleteRoomMessage(activeRoom.roomId, msgId, clientId);
      setActiveActionMsgId(null);
      showToast('已撤回');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '撤回失败');
    }
  };

  const handleSubmitChallenge = async (msgId: string, selectedKeys: string[]) => {
    try {
      await submitQuizChallengeAnswer(
        activeRoom.roomId,
        msgId,
        clientId,
        profile.nickname,
        selectedKeys
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '提交盲选失败');
    }
  };

  const handleDraftChange = (val: string) => {
    setDraftText(val.slice(0, CHAT_MAX_TEXT_LENGTH));
    const now = Date.now();
    if (val.trim() && now - lastTypingSentMsRef.current > 1_800) {
      lastTypingSentMsRef.current = now;
      void sendTypingStatus(activeRoom.roomId, clientId, profile.nickname, true);
    } else if (!val.trim()) {
      void sendTypingStatus(activeRoom.roomId, clientId, profile.nickname, false);
    }
  };

  const activeTypingNames = Object.values(typingPeers).map((p) => p.nickname);

  if (!open) return null;

  const mobileContainerStyle: React.CSSProperties | undefined =
    mobileViewport.hasKeyboardOverlay && mobileViewport.height !== null
      ? {
          top: `${mobileViewport.offsetTop}px`,
          bottom: 'auto',
          height: `${mobileViewport.height}px`,
        }
      : undefined;

  const displaySiteCount = Math.max(siteOnlineCount ?? 0, inRoomMembers.length);

  return (
    <>
      <div
        className="fixed inset-0 z-[65] bg-black/30 backdrop-blur-[1px] transition-opacity touch-none"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        data-testid="study-chat-overlay"
        style={mobileContainerStyle}
        className="fixed inset-0 z-[65] flex flex-col justify-end sm:flex-row sm:justify-end sm:items-stretch overflow-hidden touch-none pointer-events-none"
        role="dialog"
        aria-modal="true"
        aria-label="线上实时自习聊天室"
      >
        <section
          data-testid="study-chat-drawer"
          className="pointer-events-auto relative z-10 w-full sm:w-[440px] max-w-full h-[92%] max-h-full sm:h-[calc(100dvh-24px)] sm:my-3 sm:mr-3 bg-surface border border-line rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Layer 1: Minimalist Header */}
          <header className="px-4 py-2.5 bg-surface border-b border-line-soft flex items-center justify-between gap-2 shrink-0 touch-none">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                {activeRoom.isPublic ? (
                  <Hash className="w-4 h-4 text-brand-text shrink-0" aria-hidden="true" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-brand-text shrink-0" aria-hidden="true" />
                )}
                <button
                  type="button"
                  data-testid="study-chat-room-toggle"
                  onClick={() => {
                    setRoomPanelOpen((v) => !v);
                    setProfilePanelOpen(false);
                  }}
                  className="text-sm font-bold text-ink truncate hover:text-brand-text transition-colors cursor-pointer"
                >
                  {activeRoom.label}
                </button>
                {!activeRoom.isPublic && (
                  <button
                    type="button"
                    data-testid="study-chat-copy-passphrase"
                    onClick={() => void handleCopyPassphrase()}
                    className="p-1 rounded text-ink-3 hover:text-brand-text cursor-pointer shrink-0"
                    title="复制房间暗号"
                    aria-label="复制房间暗号"
                  >
                    {copiedPassphrase ? (
                      <Check className="w-3.5 h-3.5 text-ok-text" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                )}
              </div>
              <div
                data-testid="study-chat-presence-summary"
                className="text-[11px] text-ink-3 tabular-nums mt-0.5 truncate"
              >
                {connStatus === 'connected'
                  ? `全站 ${displaySiteCount} 人在线 · 本房 ${inRoomMembers.length} 人在座`
                  : connStatus === 'reconnecting'
                  ? '重连中…'
                  : '连接中…'}
              </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setRoomPanelOpen((v) => !v);
                  setProfilePanelOpen(false);
                }}
                title="切换暗号房间"
                aria-label="切换暗号房间"
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  roomPanelOpen
                    ? 'bg-brand-soft text-brand-text'
                    : 'text-ink-3 hover:text-ink hover:bg-subtle'
                }`}
              >
                <KeyRound className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="study-chat-profile-toggle"
                onClick={() => {
                  setProfilePanelOpen((v) => !v);
                  setRoomPanelOpen(false);
                }}
                title="个人与设置"
                aria-label="个人与设置"
                className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                  profilePanelOpen
                    ? 'bg-brand-soft text-brand-text'
                    : 'text-ink-3 hover:text-ink hover:bg-subtle'
                }`}
              >
                <Settings2 className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭自习室"
                className="p-1.5 rounded-lg text-ink-3 hover:text-ink hover:bg-subtle cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Collapsible Room Switcher */}
          {roomPanelOpen && (
            <div className="px-4 py-3 bg-canvas border-b border-line-soft space-y-2.5 shrink-0">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink">
                  暗号创建 / 加入私密房
                </span>
                {!activeRoom.isPublic && (
                  <button
                    type="button"
                    onClick={() => switchRoom('')}
                    className="text-[11px] text-brand-text hover:underline cursor-pointer"
                  >
                    回公共自习室
                  </button>
                )}
              </div>
              <form
                className="flex items-center gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  switchRoom(passphraseInput);
                }}
              >
                <input
                  type="text"
                  data-testid="study-chat-passphrase-input"
                  value={passphraseInput}
                  onChange={(e) => setPassphraseInput(e.target.value.slice(0, 32))}
                  onFocus={handleInputFocus}
                  onBlur={handleInputBlur}
                  placeholder="输入任意暗号（如：深夜背诊断）"
                  className="flex-1 h-8 px-2.5 rounded-lg border border-line bg-surface text-xs text-ink placeholder:text-ink-3 focus:outline-none focus:border-brand"
                />
                <button
                  type="submit"
                  data-testid="study-chat-room-join-btn"
                  className="h-8 px-3 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-medium shrink-0 cursor-pointer"
                >
                  进入
                </button>
              </form>
              {recentRooms.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {recentRooms.map((r) => (
                    <button
                      key={r.roomId}
                      type="button"
                      onClick={() => switchRoom(r.isPublic ? '' : r.passphrase)}
                      className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors cursor-pointer ${
                        r.roomId === activeRoom.roomId
                          ? 'bg-brand-soft border-brand-border text-brand-text font-medium'
                          : 'bg-surface border-line text-ink-2 hover:border-brand-border'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Collapsible Profile & Settings (includes moved 48h disclaimer) */}
          {profilePanelOpen && (
            <div className="px-4 py-3 bg-canvas border-b border-line-soft space-y-3 shrink-0">
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={nicknameDraft}
                  onChange={(e) => setNicknameDraft(e.target.value.slice(0, 24))}
                  onFocus={handleInputFocus}
                  onBlur={handleInputBlur}
                  maxLength={24}
                  placeholder="我的自习昵称"
                  className="flex-1 h-8 px-2.5 rounded-lg border border-line bg-surface text-xs text-ink focus:outline-none focus:border-brand"
                />
                <button
                  type="button"
                  onClick={() => {
                    handleSaveProfile({ nickname: nicknameDraft });
                    showToast('昵称已保存');
                  }}
                  className="h-8 px-3 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-medium cursor-pointer"
                >
                  保存
                </button>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {DEFAULT_CHARACTERS.map((char) => {
                  const selected = profile.avatarId === char.id;
                  return (
                    <button
                      key={char.id}
                      type="button"
                      data-testid={`study-chat-avatar-${char.id}`}
                      onClick={() => handleSaveProfile({ avatarId: char.id })}
                      className={`flex flex-col items-center gap-1 p-1.5 rounded-xl border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-brand-soft border-brand text-brand-text'
                          : 'bg-surface border-line text-ink-2 hover:border-brand-border'
                      }`}
                    >
                      <img
                        src={char.avatarUrl}
                        alt={char.name}
                        className="w-8 h-8 rounded-full object-cover border border-line"
                      />
                      <span className="text-[10px] font-medium truncate max-w-full">
                        {char.name}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-3 pt-1 border-t border-line-soft">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-ink">播报连击捷报</div>
                  <p className="text-[10.5px] text-ink-3">
                    达成 5 连击或攻克错题时自动发送一行动态
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  data-testid="study-chat-broadcast-toggle"
                  aria-checked={profile.broadcastActivity}
                  onClick={() =>
                    handleSaveProfile({
                      broadcastActivity: !profile.broadcastActivity,
                    })
                  }
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors shrink-0 cursor-pointer ${
                    profile.broadcastActivity ? 'bg-brand' : 'bg-line'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      profile.broadcastActivity ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              <p className="text-[10.5px] text-ink-3 leading-relaxed rounded-lg bg-surface border border-line-soft px-2.5 py-2">
                免代理同源临时自习室 · 消息与文件 48 小时后或服务休眠自动清理，收到好题库请及时「一键导入」存到本地 · 绝不消耗 AI 额度。
              </p>
            </div>
          )}

          {/* Layer 2: Dual-layer Buddy Status Strip */}
          <div
            data-testid="study-chat-buddy-strip"
            className="px-3 py-2 bg-surface border-b border-line-soft overflow-x-auto no-scrollbar shrink-0"
          >
            <div className="flex items-center gap-3 min-w-max">
              {buddyList.length === 0 ? (
                <span className="text-[11px] text-ink-3 px-1">等待同桌入座…</span>
              ) : (
                buddyList.slice(0, 18).map((m) => {
                  const char = getAvatarCharacter(m.avatarId);
                  const isMe = m.clientId === clientId;
                  const isInRoom = m.presenceState === 'in_room';
                  const statusLabel =
                    m.activityText?.trim() || (isInRoom ? '在自习室' : '站内学习中');
                  return (
                    <button
                      key={m.clientId}
                      type="button"
                      onClick={() => void handlePoke(m)}
                      title={
                        isMe
                          ? `${m.nickname}（我自己）`
                          : `拍一拍 ${m.nickname}`
                      }
                      className={`flex items-center gap-2 pr-1 text-left transition-opacity cursor-pointer shrink-0 ${
                        isInRoom ? 'opacity-100' : 'opacity-60 hover:opacity-90'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <img
                          src={char.avatarUrl}
                          alt={m.nickname}
                          className={`w-8 h-8 rounded-full object-cover border ${
                            isInRoom ? 'border-line' : 'border-dashed border-ink-3/50'
                          }`}
                        />
                        <span
                          aria-hidden="true"
                          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-surface ${
                            isInRoom
                              ? 'bg-emerald-500'
                              : 'bg-surface ring-1 ring-ink-3'
                          }`}
                        />
                      </div>
                      <div className="min-w-0 max-w-[116px]">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="text-[11.5px] font-medium text-ink truncate">
                            {m.nickname}
                            {isMe ? ' (我)' : ''}
                          </span>
                          <TitleBadgePill
                            title={m.equippedTitle}
                            isGold={m.isGoldTitle}
                            compact
                          />
                        </div>
                        <div className="text-[10px] text-ink-3 truncate">
                          {statusLabel}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Slim h-8 Active Goal / Pomodoro Bar (hidden when idle/unset) */}
          {showSlimActiveBar && !pomoGoalPanelOpen && (
            <button
              type="button"
              onClick={() => setPomoGoalPanelOpen(true)}
              data-testid="study-chat-slim-status-bar"
              className="h-8 px-4 bg-elevated/75 border-b border-line-soft flex items-center justify-between gap-2 text-[11px] text-ink-2 hover:bg-elevated transition-colors shrink-0 cursor-pointer"
            >
              <div className="flex items-center gap-1.5 min-w-0 truncate">
                {pomodoro?.active || pomodoro?.paused ? (
                  <>
                    <Timer className="w-3.5 h-3.5 text-brand-text shrink-0" aria-hidden="true" />
                    <span className="font-mono font-bold text-brand-text tabular-nums">
                      {formatCountdownMmSs(pomoRemainingSec)}
                    </span>
                    <span className="truncate">
                      {pomodoro.paused ? '已暂停' : pomodoro.label || '专注中'}
                    </span>
                  </>
                ) : null}
                {(pomodoro?.active || pomodoro?.paused) && notice?.text && (
                  <span className="text-ink-3">·</span>
                )}
                {notice?.text && (
                  <>
                    <Pin className="w-3 h-3 text-brand-text shrink-0" aria-hidden="true" />
                    <span className="truncate">{notice.text}</span>
                  </>
                )}
              </div>
              <span className="text-[10.5px] text-brand-text shrink-0">管理</span>
            </button>
          )}

          {/* Expandable Goal / Synced Pomodoro Panel (launched from '+' grid or slim bar) */}
          {pomoGoalPanelOpen && (
            <div className="px-4 py-2.5 bg-canvas border-b border-line-soft space-y-2 shrink-0">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-ink">番茄钟与小队目标</span>
                <button
                  type="button"
                  onClick={() => setPomoGoalPanelOpen(false)}
                  className="text-ink-3 hover:text-ink cursor-pointer"
                  aria-label="收起番茄钟与目标"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              <div data-testid="study-chat-notice-bar" className="text-xs">
                {noticeEditing ? (
                  <form
                    className="flex items-center gap-1.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSaveNotice();
                    }}
                  >
                    <input
                      type="text"
                      data-testid="study-chat-notice-input"
                      value={noticeDraft}
                      onChange={(e) =>
                        setNoticeDraft(e.target.value.slice(0, CHAT_MAX_NOTICE_LENGTH))
                      }
                      maxLength={CHAT_MAX_NOTICE_LENGTH}
                      placeholder="今日小队目标（留空可清除）"
                      className="flex-1 h-7 bg-surface border border-line rounded-md px-2 text-xs text-ink focus:outline-none focus:border-brand"
                      autoFocus
                    />
                    <button
                      type="submit"
                      data-testid="study-chat-notice-save"
                      className="h-7 px-2.5 rounded-md bg-brand text-white text-[11px] font-medium cursor-pointer"
                    >
                      保存
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-surface border border-line-soft px-2.5 py-1.5">
                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate text-ink-2">
                      <Pin className="w-3 h-3 text-brand-text shrink-0" aria-hidden="true" />
                      <span className="truncate">{notice?.text || '暂未设置今日目标'}</span>
                    </span>
                    <button
                      type="button"
                      data-testid="study-chat-notice-edit"
                      onClick={() => {
                        setNoticeDraft(notice?.text ?? '');
                        setNoticeEditing(true);
                      }}
                      className="text-[11px] text-brand-text hover:underline shrink-0 cursor-pointer"
                    >
                      {notice?.text ? '修改' : '写一句'}
                    </button>
                  </div>
                )}
              </div>

              <div
                data-testid="study-chat-pomodoro-bar"
                className="rounded-lg bg-surface border border-line-soft px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <Timer className="w-3.5 h-3.5 text-brand-text shrink-0" aria-hidden="true" />
                  {pomodoro?.active || pomodoro?.paused ? (
                    <span
                      data-testid="study-chat-pomodoro-clock"
                      className="font-mono font-bold text-brand-text tabular-nums"
                    >
                      {formatCountdownMmSs(pomoRemainingSec)}
                    </span>
                  ) : (
                    <span className="text-[11px] text-ink-2">共步番茄钟</span>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {pomodoro?.active ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handlePomodoroAction('pause')}
                        className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-elevated border border-line text-[11px] cursor-pointer"
                      >
                        <Pause className="w-3 h-3" aria-hidden="true" />
                        暂停
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePomodoroAction('stop')}
                        className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-elevated border border-line text-[11px] text-err-text cursor-pointer"
                      >
                        <Square className="w-3 h-3" aria-hidden="true" />
                        结束
                      </button>
                    </>
                  ) : pomodoro?.paused ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handlePomodoroAction('resume')}
                        className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-brand text-white text-[11px] cursor-pointer"
                      >
                        <Play className="w-3 h-3" aria-hidden="true" />
                        继续
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePomodoroAction('stop')}
                        className="px-2 py-0.5 rounded bg-elevated border border-line text-[11px] cursor-pointer"
                      >
                        重置
                      </button>
                    </>
                  ) : showCustomPomoInput ? (
                    <form
                      className="flex items-center gap-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const mins = Math.min(120, Math.max(1, Number(customPomoMin) || 25));
                        void handlePomodoroAction('start', 'custom', mins * 60);
                      }}
                    >
                      <input
                        type="number"
                        min={1}
                        max={120}
                        value={customPomoMin}
                        onChange={(e) => setCustomPomoMin(e.target.value)}
                        className="w-11 h-6 px-1 rounded border border-line bg-elevated text-[11px] font-mono"
                      />
                      <button
                        type="submit"
                        className="px-2 py-0.5 rounded bg-brand text-white text-[11px] cursor-pointer"
                      >
                        开
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        data-testid="study-chat-pomodoro-start-25"
                        onClick={() => void handlePomodoroAction('start', 'focus', 25 * 60)}
                        className="px-2 py-0.5 rounded bg-brand text-white text-[11px] cursor-pointer"
                      >
                        25分
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handlePomodoroAction('start', 'short_break', 5 * 60)
                        }
                        className="px-2 py-0.5 rounded bg-elevated border border-line text-[11px] cursor-pointer"
                      >
                        5分休
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowCustomPomoInput(true)}
                        className="px-1.5 py-0.5 rounded bg-elevated border border-line text-[11px] text-ink-3 cursor-pointer"
                      >
                        自定
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {pomoCelebrationText && (
            <div className="px-4 py-1.5 bg-ok-bg border-b border-ok-border text-ok-text text-[11.5px] font-medium flex items-center justify-between gap-2 shrink-0">
              <span>{pomoCelebrationText}</span>
              <button
                type="button"
                onClick={() => setPomoCelebrationText(null)}
                className="cursor-pointer"
                aria-label="关闭打卡提示"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {bannerTip && (
            <div
              role="status"
              className="px-4 py-1.5 bg-brand-soft border-b border-brand-border text-brand-text text-[11.5px] font-medium text-center shrink-0"
            >
              {bannerTip}
            </div>
          )}

          {/* Minimalist Message Feed */}
          <div
            ref={feedRef}
            data-testid="study-chat-feed"
            onClick={() => {
              if (activeActionMsgId) setActiveActionMsgId(null);
            }}
            className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-3.5 py-3 space-y-2.5 bg-canvas touch-pan-y"
          >
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10 space-y-2 text-ink-3">
                <MessageCircle className="w-7 h-7 opacity-40" aria-hidden="true" />
                <p className="text-sm font-medium text-ink">
                  {activeRoom.label}
                </p>
                <p className="text-xs leading-relaxed max-w-[240px]">
                  点左下角 <strong className="text-ink-2">+</strong> 发起 5 题限时 PK、抽背盲盒、分享口诀或粘贴截图。
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                if (msg.kind === 'system') {
                  return (
                    <div key={msg.id} className="flex justify-center py-0.5">
                      <span className="text-[10.5px] text-ink-3 text-center max-w-[88%] break-words">
                        {msg.text}
                      </span>
                    </div>
                  );
                }

                const isMine = msg.senderClientId === clientId;
                const char = getAvatarCharacter(msg.avatarId);
                const reactionEntries = Object.entries(msg.reactions ?? {}).filter(
                  ([, list]) => Array.isArray(list) && list.length > 0
                );
                const isActionOpen = activeActionMsgId === msg.id;

                return (
                  <div
                    key={msg.id}
                    data-testid="study-chat-message-item"
                    className={`group flex items-start gap-2 ${
                      isMine ? 'flex-row-reverse' : ''
                    }`}
                  >
                    <img
                      src={char.avatarUrl}
                      alt={msg.senderName}
                      className="w-7 h-7 rounded-full object-cover border border-line shrink-0 mt-0.5"
                    />
                    <div
                      className={`relative min-w-0 max-w-[83%] flex flex-col ${
                        isMine ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`flex items-center gap-1 text-[10.5px] text-ink-3 mb-0.5 ${
                          isMine ? 'flex-row-reverse' : ''
                        }`}
                      >
                        <span className="font-medium text-ink-2 truncate max-w-[110px]">
                          {msg.senderName}
                        </span>
                        <TitleBadgePill
                          title={msg.equippedTitle}
                          isGold={msg.isGoldTitle}
                          compact
                        />
                        <span className="tabular-nums opacity-75">
                          {formatChatTime(msg.createdAtMs)}
                        </span>
                      </div>

                      {msg.replyTo && (
                        <div className="mb-1 px-2 py-0.5 rounded bg-elevated text-[10.5px] text-ink-3 max-w-full truncate">
                          回复 {msg.replyTo.senderName}：{msg.replyTo.preview}
                        </div>
                      )}

                      <div
                        className={`flex items-center gap-1 max-w-full ${
                          isMine ? 'flex-row-reverse' : ''
                        }`}
                      >
                        {msg.kind === 'text' && (
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveActionMsgId((prev) =>
                                prev === msg.id ? null : msg.id
                              );
                            }}
                            className={`px-3 py-1.5 rounded-2xl text-[13px] leading-relaxed whitespace-pre-wrap break-words cursor-pointer ${
                              isMine
                                ? 'bg-brand text-white'
                                : 'bg-surface border border-line-soft text-ink'
                            }`}
                          >
                            {msg.text}
                          </div>
                        )}

                        {msg.kind === 'question' && (
                          <div className="w-full min-w-[235px]">
                            <QuestionCardBubble
                              message={msg}
                              clientId={clientId}
                              activeBankId={activeBankId}
                              localQuestionIds={localQuestionIds}
                              onJumpToQuestion={onJumpToQuestion}
                              onSubmitChallenge={handleSubmitChallenge}
                              onSubmitOpinion={async (msgId, text) => {
                                await sendConsultOpinion(activeRoom.roomId, msgId, {
                                  clientId,
                                  nickname: profile.nickname,
                                  avatarId: profile.avatarId,
                                  equippedTitle: equippedTitle || undefined,
                                  isGoldTitle: isGoldTitle || undefined,
                                  text,
                                });
                              }}
                              onAdoptOpinion={async (msgId, opinionId) => {
                                await adoptConsultOpinion(activeRoom.roomId, msgId, {
                                  clientId,
                                  nickname: profile.nickname,
                                  opinionId,
                                });
                              }}
                              onNotify={showToast}
                            />
                          </div>
                        )}

                        {msg.kind === 'note_card' && (
                          <div className="w-full min-w-[235px]">
                            <NoteDriftCardBubble
                              message={msg}
                              clientId={clientId}
                              activeBankId={activeBankId}
                              localQuestionIds={localQuestionIds}
                              onToggleLike={async (msgId) => {
                                await toggleNoteCardLike(activeRoom.roomId, msgId, clientId);
                              }}
                              onNotify={showToast}
                            />
                          </div>
                        )}

                        {msg.kind === 'blind_box' && (
                          <div className="w-full min-w-[235px]">
                            <BlindBoxCardBubble
                              message={msg}
                              onDiscuss={(prefix) => {
                                setDraftText(prefix);
                                textareaRef.current?.focus();
                              }}
                            />
                          </div>
                        )}

                        {msg.kind === 'battle_report' && (
                          <div className="w-full min-w-[230px]">
                            <BattleReportCardBubble message={msg} />
                          </div>
                        )}

                        {msg.kind === 'pk' && (
                          <div className="w-full min-w-[235px]">
                            <PkRaceCardBubble
                              message={msg}
                              clientId={clientId}
                              onOpenPlay={(id) => void handleOpenPkPlay(id)}
                            />
                          </div>
                        )}

                        {msg.kind === 'file' && (
                          <div className="w-full min-w-[220px]">
                            <FileCardBubble
                              message={msg}
                              onImportBank={onImportBank}
                              onAdoptCharacter={onAdoptCharacter}
                              onPreviewText={(title, content) =>
                                setTextPreviewModal({ title, content })
                              }
                              onPreviewImage={(url, title) =>
                                setImagePreviewModal({ url, title })
                              }
                              onNotify={showToast}
                            />
                          </div>
                        )}

                        {/* Quiet ⋯ trigger (visible on hover on desktop, subtle on mobile) */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveActionMsgId((prev) =>
                              prev === msg.id ? null : msg.id
                            );
                          }}
                          aria-label="消息操作"
                          className={`p-1 rounded-full text-ink-3 hover:text-ink hover:bg-subtle transition-opacity shrink-0 cursor-pointer ${
                            isActionOpen
                              ? 'opacity-100'
                              : 'opacity-40 sm:opacity-0 sm:group-hover:opacity-100'
                          }`}
                        >
                          <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      {/* Floating Glass Micro-Action Bar (only on hover/tap) */}
                      {isActionOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className={`mt-1 inline-flex items-center gap-0.5 rounded-full bg-surface/95 backdrop-blur-sm border border-line shadow-md px-1.5 py-0.5 text-[11px] z-20 ${
                            isMine ? 'self-end' : 'self-start'
                          }`}
                        >
                          {CHAT_ALLOWED_REACTIONS.map((emoji) => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => void handleReaction(msg.id, emoji)}
                              className="px-1 hover:scale-115 transition-transform cursor-pointer leading-none"
                            >
                              {emoji}
                            </button>
                          ))}
                          <span className="w-px h-3 bg-line mx-0.5" aria-hidden="true" />
                          <button
                            type="button"
                            onClick={() => {
                              setReplyTo({
                                id: msg.id,
                                senderName: msg.senderName,
                                preview: getMessagePreviewText(msg),
                              });
                              setActiveActionMsgId(null);
                              textareaRef.current?.focus();
                            }}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-subtle text-ink-2 hover:text-ink cursor-pointer"
                          >
                            <Reply className="w-3 h-3" aria-hidden="true" />
                            回复
                          </button>
                          {isMine && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteOwn(msg.id)}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded hover:bg-err-bg text-ink-2 hover:text-err-text cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                              撤回
                            </button>
                          )}
                        </div>
                      )}

                      {/* Active reaction pills ONLY when reactions exist */}
                      {reactionEntries.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 mt-1">
                          {reactionEntries.map(([emoji, users]) => {
                            const reactedByMe = users.includes(clientId);
                            return (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() =>
                                  void handleReaction(msg.id, emoji as ChatReactionEmoji)
                                }
                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.25 rounded-full text-[10.5px] border transition-colors cursor-pointer ${
                                  reactedByMe
                                    ? 'bg-brand-soft border-brand text-brand-text font-semibold'
                                    : 'bg-surface border-line-soft text-ink-2 hover:border-brand-border'
                                }`}
                              >
                                <span>{emoji}</span>
                                <span className="tabular-nums">{users.length}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {activeTypingNames.length > 0 && (
            <div className="px-4 py-1 bg-canvas text-[10.5px] text-ink-3 shrink-0">
              {activeTypingNames.slice(0, 3).join('、')} 正在输入…
            </div>
          )}

          {/* Slim Staging Preview Strips */}
          {shareDraftBank && (
            <div
              data-testid="study-chat-share-bank-tray"
              className="px-4 py-2 bg-brand-soft/60 border-t border-brand-border flex items-center justify-between gap-2 shrink-0"
            >
              <div className="flex items-center gap-1.5 min-w-0 text-xs text-ink">
                <FileJson className="w-3.5 h-3.5 text-brand-text shrink-0" aria-hidden="true" />
                <span className="truncate font-medium">
                  {shareDraftBank.name} · {shareDraftBank.questions.length}题
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="study-chat-share-bank-confirm-btn"
                  disabled={uploadingFile || sending}
                  onClick={() => void handleConfirmShareBank()}
                  className="px-2.5 py-1 rounded-lg bg-brand text-white text-[11px] font-medium cursor-pointer disabled:opacity-60"
                >
                  {uploadingFile ? '发送中…' : '发题库'}
                </button>
                <button
                  type="button"
                  onClick={() => setShareDraftBank(null)}
                  className="p-0.5 text-ink-3 hover:text-ink cursor-pointer"
                  aria-label="取消"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {shareDraftNote && (
            <div className="px-4 py-2 bg-amber-500/[0.08] border-t border-amber-500/30 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 min-w-0 text-xs text-ink">
                <Pin className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300 shrink-0" aria-hidden="true" />
                <span className="truncate">口诀：{shareDraftNote.noteBody}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void handleConfirmShareNote()}
                  className="px-2.5 py-1 rounded-lg bg-brand text-white text-[11px] font-medium cursor-pointer disabled:opacity-60"
                >
                  发出
                </button>
                <button
                  type="button"
                  onClick={() => setShareDraftNote(null)}
                  className="p-0.5 text-ink-3 hover:text-ink cursor-pointer"
                  aria-label="取消"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {shareDraftReport && (
            <div className="px-4 py-2 bg-brand-soft/60 border-t border-brand-border flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 min-w-0 text-xs text-ink">
                <Trophy className="w-3.5 h-3.5 text-brand-text shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {shareDraftReport.title} · {shareDraftReport.scoreLabel}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void handleConfirmShareBattleReport()}
                  className="px-2.5 py-1 rounded-lg bg-brand text-white text-[11px] font-medium cursor-pointer disabled:opacity-60"
                >
                  晒出
                </button>
                <button
                  type="button"
                  onClick={() => setShareDraftReport(null)}
                  className="p-0.5 text-ink-3 hover:text-ink cursor-pointer"
                  aria-label="取消"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {shareDraftQuestion && (
            <div
              data-testid="study-chat-share-tray"
              className="px-4 py-2.5 bg-elevated border-t border-line space-y-2 shrink-0"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-ink font-medium truncate">
                  {shareDraftQuestion.stem}
                </span>
                <button
                  type="button"
                  onClick={() => setShareDraftQuestion(null)}
                  className="p-0.5 text-ink-3 hover:text-ink cursor-pointer shrink-0"
                  aria-label="取消分享题目"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 rounded-lg bg-surface border border-line p-0.5 text-[11px]">
                  {(
                    [
                      { key: 'discuss', label: '讨论卡片' },
                      {
                        key: 'quiz',
                        label: '⚡ 盲选抢答',
                        disabled:
                          shareDraftQuestion.options.length < 2 ||
                          shareDraftQuestion.type === 'matching',
                      },
                      { key: 'consult', label: '🆘 联合会诊' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={'disabled' in opt && opt.disabled}
                      onClick={() => setShareConsultMode(opt.key)}
                      className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer disabled:opacity-35 ${
                        shareConsultMode === opt.key
                          ? 'bg-brand text-white font-medium'
                          : 'text-ink-2 hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  data-testid="study-chat-share-confirm-btn"
                  disabled={sending}
                  onClick={() => void handleConfirmShareQuestion()}
                  className="px-3 py-1 rounded-lg bg-brand hover:bg-brand-hover text-white text-xs font-medium cursor-pointer disabled:opacity-60"
                >
                  {sending ? '发送中…' : '发送'}
                </button>
              </div>

              {shareConsultMode === 'consult' && (
                <input
                  type="text"
                  value={shareStuckNote}
                  onChange={(e) => setShareStuckNote(e.target.value.slice(0, 120))}
                  placeholder="可选：补充一句卡在哪（如：A和C总分不清）"
                  className="w-full h-7 px-2.5 rounded-md border border-line bg-surface text-[11.5px] text-ink placeholder:text-ink-3 focus:outline-none focus:border-brand"
                />
              )}
            </div>
          )}

          {noteComposerOpen && (
            <div className="px-4 py-2.5 bg-elevated border-t border-line space-y-2 shrink-0">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-ink">写一条防坑口诀发到房间</span>
                <button
                  type="button"
                  onClick={() => setNoteComposerOpen(false)}
                  className="text-ink-3 hover:text-ink cursor-pointer"
                  aria-label="取消"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <textarea
                rows={2}
                value={noteBodyDraft}
                onChange={(e) => setNoteBodyDraft(e.target.value.slice(0, 600))}
                placeholder="例如：β受体阻滞剂禁用于哮喘和重度心动过缓…"
                className="w-full px-2.5 py-1.5 rounded-lg border border-line bg-surface text-xs text-ink focus:outline-none focus:border-brand resize-none"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!noteBodyDraft.trim() || sending}
                  onClick={() => void handleSubmitCustomNote()}
                  className="px-3 py-1 rounded-lg bg-brand text-white text-xs font-medium cursor-pointer disabled:opacity-45"
                >
                  发送口诀卡
                </button>
              </div>
            </div>
          )}

          {replyTo && (
            <div className="px-4 py-1 bg-elevated border-t border-line-soft flex items-center justify-between gap-2 text-[11px] text-ink-2 shrink-0">
              <span className="truncate">
                回复 <strong>{replyTo.senderName}</strong>：{replyTo.preview}
              </span>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                className="text-ink-3 hover:text-ink shrink-0 cursor-pointer"
                aria-label="取消回复"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* 2×3 '+' Tool Grid */}
          {plusGridOpen && (
            <div
              data-testid="study-chat-plus-grid"
              className="px-4 py-3 bg-canvas border-t border-line-soft grid grid-cols-3 gap-2.5 shrink-0"
            >
              {[
                {
                  key: 'pk',
                  label: '限时 PK',
                  icon: Swords,
                  onClick: () => void handleCreatePkRace(),
                },
                {
                  key: 'blind_box',
                  label: '抽背盲盒',
                  icon: Dice5,
                  onClick: () => void handleSendBlindBox(),
                },
                {
                  key: 'note',
                  label: '分享口诀',
                  icon: Pin,
                  onClick: () => {
                    setPlusGridOpen(false);
                    setNoteComposerOpen(true);
                  },
                },
                {
                  key: 'question',
                  label: '分享题目',
                  icon: Share2,
                  disabled: !currentQuestionPayload,
                  onClick: () => {
                    if (!currentQuestionPayload) {
                      showToast('请先进入刷题页选一道题');
                      return;
                    }
                    setPlusGridOpen(false);
                    setShareDraftQuestion(currentQuestionPayload);
                    setShareConsultMode(
                      currentQuestionPayload.options.length >= 2 &&
                        currentQuestionPayload.type !== 'matching'
                        ? 'quiz'
                        : 'consult'
                    );
                  },
                },
                {
                  key: 'pomodoro',
                  label: '番茄钟/目标',
                  icon: Timer,
                  onClick: () => {
                    setPlusGridOpen(false);
                    setPomoGoalPanelOpen((v) => !v);
                  },
                },
                {
                  key: 'file',
                  label: uploadingFile ? '上传中…' : '文件/截图',
                  icon: Paperclip,
                  disabled: uploadingFile,
                  onClick: () => {
                    setPlusGridOpen(false);
                    fileInputRef.current?.click();
                  },
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={'disabled' in item && item.disabled}
                    onClick={item.onClick}
                    className="flex flex-col items-center justify-center gap-1.5 py-2.5 rounded-xl bg-surface hover:bg-brand-soft/60 border border-line-soft hover:border-brand-border text-ink-2 hover:text-brand-text transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                    <span className="text-[11px] font-medium">{item.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Minimalist Bottom Capsule Composer */}
          <footer
            data-testid="study-chat-footer"
            className={`px-3 pt-2 bg-surface border-t border-line-soft shrink-0 touch-none ${
              isInputFocused
                ? 'pb-2'
                : 'pb-[max(0.625rem,env(safe-area-inset-bottom))]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.txt,.md,.xlsx,.csv,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void processAndUploadFile(f);
              }}
            />
            <div className="flex items-end gap-2">
              <button
                type="button"
                data-testid="study-chat-plus-btn"
                onClick={() => setPlusGridOpen((v) => !v)}
                aria-label="展开更多玩法"
                className={`h-9 w-9 rounded-full border flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                  plusGridOpen
                    ? 'bg-brand-soft border-brand-border text-brand-text rotate-45'
                    : 'bg-elevated border-line text-ink-2 hover:text-ink'
                }`}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </button>

              <textarea
                ref={textareaRef}
                data-testid="study-chat-input"
                rows={1}
                value={draftText}
                onChange={(e) => handleDraftChange(e.target.value)}
                onFocus={handleInputFocus}
                onBlur={handleInputBlur}
                onPaste={handlePasteInComposer}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendText();
                  }
                }}
                placeholder="说点什么，或粘贴截图…"
                className="flex-1 min-h-[36px] max-h-[104px] resize-none rounded-2xl border border-line bg-elevated px-3.5 py-2 text-[13px] leading-snug text-ink placeholder:text-ink-3 focus:outline-none focus:border-brand"
              />

              <button
                type="button"
                data-testid="study-chat-send-btn"
                disabled={!draftText.trim() || sending}
                onClick={() => void handleSendText()}
                aria-label="发送消息"
                className="h-9 w-9 rounded-full bg-brand hover:bg-brand-hover disabled:opacity-40 text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
              >
                {sending ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </footer>
        </section>

        {/* Active PK Race Play Modal */}
        {activePkMessage && (
          <PkRacePlayModal
            message={activePkMessage}
            clientId={clientId}
            localQuestionIds={localQuestionIds}
            onClose={() => setActivePkMsgId(null)}
            onAnswer={async (msgId, qIdx, keys, elapsedMs) => {
              const res = await submitPkAnswer(activeRoom.roomId, msgId, {
                clientId,
                nickname: profile.nickname,
                avatarId: profile.avatarId,
                questionIndex: qIdx,
                selectedKeys: keys,
                elapsedMs,
              });
              return { isCorrect: res.isCorrect };
            }}
            onFinish={async (msgId) => {
              await finishPkRace(activeRoom.roomId, msgId, clientId);
            }}
            onAddWrongQuestion={(questionId) => {
              setActivePkMsgId(null);
              onJumpToQuestion(questionId);
            }}
          />
        )}

        {/* Text Preview Modal */}
        {textPreviewModal &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`文本预览：${textPreviewModal.title}`}
              className="pointer-events-auto fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/50 touch-none"
              onClick={() => setTextPreviewModal(null)}
            >
              <div
                className="w-full max-w-lg max-h-[80dvh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2 shrink-0 touch-none">
                  <span className="text-sm font-semibold text-ink truncate">
                    {textPreviewModal.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTextPreviewModal(null)}
                    className="p-1 rounded-lg text-ink-3 hover:text-ink hover:bg-subtle cursor-pointer"
                    aria-label="关闭预览"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                <pre className="flex-1 min-h-0 overflow-auto overscroll-y-contain p-4 text-xs text-ink-2 font-mono whitespace-pre-wrap break-words bg-canvas touch-pan-y">
                  {textPreviewModal.content.slice(0, 60_000)}
                </pre>
              </div>
            </div>,
            document.body
          )}

        {/* Image Lightbox Modal */}
        {imagePreviewModal &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`图片预览：${imagePreviewModal.title}`}
              className="pointer-events-auto fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/75 touch-none"
              onClick={() => setImagePreviewModal(null)}
            >
              <div
                className="relative max-w-[92vw] max-h-[88dvh] flex flex-col items-center gap-2"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between w-full text-white text-xs px-1">
                  <span className="truncate max-w-[70vw]">{imagePreviewModal.title}</span>
                  <div className="flex items-center gap-2">
                    <a
                      href={imagePreviewModal.url}
                      download={imagePreviewModal.title}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      下载原图
                    </a>
                    <button
                      type="button"
                      onClick={() => setImagePreviewModal(null)}
                      className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
                      aria-label="关闭大图"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <img
                  src={imagePreviewModal.url}
                  alt={imagePreviewModal.title}
                  className="max-w-[92vw] max-h-[80dvh] rounded-xl object-contain bg-black/40"
                />
              </div>
            </div>,
            document.body
          )}
      </div>
    </>
  );
}

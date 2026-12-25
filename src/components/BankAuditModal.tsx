import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Stethoscope,
  X,
} from 'lucide-react';
import type {
  AiProviderConfig,
  Question,
  QuestionBank,
} from '../types/quiz';
import { getQuestionTypeLabel } from '../utils/quizLogic';
import { auditQuestionList } from '../utils/questionQualityValidator';
import {
  callRepairQuestionsApi,
  computeQuestionFieldDiffs,
  loadBankRepairSnapshot,
  questionToRepairInput,
  type RepairedQuestionSuggestion,
} from '../utils/questionRepair';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface BankAuditModalProps {
  open: boolean;
  bank: QuestionBank | null;
  aiConfig: AiProviderConfig;
  onClose: () => void;
  onOpenAiSettings: () => void;
  onApplyBatchRepairs: (
    bankId: string,
    suggestionsById: Record<string, RepairedQuestionSuggestion>
  ) => void;
  onCloneBuiltinAndApply: (
    builtinBank: QuestionBank,
    suggestionsById: Record<string, RepairedQuestionSuggestion>
  ) => void;
  onUndoLastRepair: (bankId: string) => void;
}

type AuditScope = 'issues_only' | 'full_audit';

interface AuditBatchTask {
  index: number;
  label: string;
  questionIds: string[];
  status: 'pending' | 'running' | 'done' | 'error';
  error?: string;
}

const BATCH_SIZE = 7;

export function BankAuditModal({
  open,
  bank,
  aiConfig,
  onClose,
  onOpenAiSettings,
  onApplyBatchRepairs,
  onCloneBuiltinAndApply,
  onUndoLastRepair,
}: BankAuditModalProps) {
  useBodyScrollLock(Boolean(open && bank));
  const [scope, setScope] = useState<AuditScope>('issues_only');
  const [localFilter, setLocalFilter] = useState<'issues' | 'all'>('issues');
  const [showLocalList, setShowLocalList] = useState(true);

  const [batches, setBatches] = useState<AuditBatchTask[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [stoppedByUser, setStoppedByUser] = useState(false);
  const [suggestionsById, setSuggestionsById] = useState<
    Record<string, RepairedQuestionSuggestion>
  >({});
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [editingSuggestionId, setEditingSuggestionId] = useState<string | null>(
    null
  );
  const [diffFilter, setDiffFilter] = useState<'changed' | 'all'>('changed');
  const [scanError, setScanError] = useState<string | null>(null);
  const [undoBanner, setUndoBanner] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const localAudit = useMemo(
    () => auditQuestionList(bank?.questions ?? []),
    [bank?.questions]
  );

  const existingSnapshot = useMemo(
    () => (open && bank ? loadBankRepairSnapshot(bank.id) : null),
    [open, bank, suggestionsById, undoBanner]
  );

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setIsScanning(false);
      return;
    }
    setBatches([]);
    setSuggestionsById({});
    setSelectedIds({});
    setEditingSuggestionId(null);
    setScanError(null);
    setUndoBanner(null);
    setStoppedByUser(false);
    setScope(localAudit.errorCount > 0 ? 'issues_only' : 'full_audit');
    setLocalFilter(localAudit.errorCount > 0 ? 'issues' : 'all');
    setShowLocalList(true);
  }, [open, bank?.id]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isScanning) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isScanning, onClose]);

  const customChannelReady =
    aiConfig.provider === 'site_free'
      ? true
      : aiConfig.provider === 'builtin'
      ? (aiConfig.geminiApiKey ?? '').trim().length > 0
      : aiConfig.customBaseUrl.trim().length > 0 &&
        aiConfig.customApiKey.trim().length > 0 &&
        aiConfig.customModel.trim().length > 0;

  const questionsById = useMemo(() => {
    const map = new Map<string, Question>();
    (bank?.questions ?? []).forEach((q) => map.set(q.id, q));
    return map;
  }, [bank?.questions]);

  const issueTargets = useMemo(() => {
    if (!bank) return [];
    const flagged = bank.questions.filter((q) => {
      const rep = localAudit.reportsById[q.id];
      return Boolean(rep?.hasError || rep?.hasWarning);
    });
    return flagged;
  }, [bank, localAudit.reportsById]);

  const diffEntries = useMemo(() => {
    const entries: Array<{
      question: Question;
      suggestion: RepairedQuestionSuggestion;
      diffs: ReturnType<typeof computeQuestionFieldDiffs>;
    }> = [];
    for (const q of bank?.questions ?? []) {
      const sug = suggestionsById[q.id];
      if (!sug) continue;
      const diffs = computeQuestionFieldDiffs(questionToRepairInput(q), sug);
      entries.push({ question: q, suggestion: sug, diffs });
    }
    return entries;
  }, [bank?.questions, suggestionsById]);

  const changedEntries = useMemo(
    () => diffEntries.filter((e) => e.diffs.length > 0),
    [diffEntries]
  );

  const selectedChangedCount = useMemo(
    () =>
      changedEntries.filter((e) => Boolean(selectedIds[e.question.id])).length,
    [changedEntries, selectedIds]
  );

  if (!open || !bank) return null;

  const runBatches = async (
    batchList: AuditBatchTask[],
    indicesToRun: number[],
    targetScope: AuditScope
  ) => {
    setIsScanning(true);
    setStoppedByUser(false);
    setScanError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    for (const idx of indicesToRun) {
      if (controller.signal.aborted) break;
      const batch = batchList[idx];
      if (!batch) continue;

      setBatches((prev) =>
        prev.map((b) =>
          b.index === idx ? { ...b, status: 'running', error: undefined } : b
        )
      );

      const batchInputs = batch.questionIds
        .map((qid) => {
          const q = questionsById.get(qid);
          if (!q) return null;
          const issues =
            localAudit.reportsById[q.id]?.issues.map(
              (iss) => `${iss.label}: ${iss.message}`
            ) ?? [];
          return questionToRepairInput(q, issues);
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      try {
        const { suggestions } = await callRepairQuestionsApi({
          aiConfig,
          questions: batchInputs,
          scopeMode: targetScope,
          bankName: bank.name,
          signal: controller.signal,
        });

        setSuggestionsById((prev) => {
          const next = { ...prev };
          for (const s of suggestions) {
            next[s.id] = s;
          }
          return next;
        });
        setSelectedIds((prev) => {
          const next = { ...prev };
          for (const s of suggestions) {
            const orig = questionsById.get(s.id);
            if (!orig) continue;
            const diffs = computeQuestionFieldDiffs(
              questionToRepairInput(orig),
              s
            );
            if (diffs.length > 0 && next[s.id] === undefined) {
              next[s.id] = true;
            }
          }
          return next;
        });

        setBatches((prev) =>
          prev.map((b) =>
            b.index === idx ? { ...b, status: 'done', error: undefined } : b
          )
        );
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          setBatches((prev) =>
            prev.map((b) =>
              b.index === idx && b.status === 'running'
                ? { ...b, status: 'pending' }
                : b
            )
          );
          break;
        }
        const message =
          err instanceof Error ? err.message : '批次核校失败，请重试。';
        setBatches((prev) =>
          prev.map((b) =>
            b.index === idx ? { ...b, status: 'error', error: message } : b
          )
        );
      }
    }

    abortRef.current = null;
    setIsScanning(false);
  };

  const handleStartAiScan = () => {
    setScanError(null);
    if (!customChannelReady) {
      setScanError(
        aiConfig.provider === 'builtin'
          ? '请先在模型设置中填写 Google Gemini API Key'
          : '自定义 AI 渠道尚未配置完整，请先点击右上角「AI 设置」完善配置。'
      );
      if (aiConfig.provider === 'builtin') {
        onOpenAiSettings();
      }
      return;
    }

    const targets =
      scope === 'issues_only' ? issueTargets : bank.questions;
    if (targets.length === 0) {
      setScanError('当前题库在本地体检中未发现异常题目，可切换至「全库分批深度核校」。');
      return;
    }

    const nextBatches: AuditBatchTask[] = [];
    for (let i = 0; i < targets.length; i += BATCH_SIZE) {
      const slice = targets.slice(i, i + BATCH_SIZE);
      const firstOrder = slice[0]?.order ?? i + 1;
      const lastOrder = slice[slice.length - 1]?.order ?? i + slice.length;
      nextBatches.push({
        index: nextBatches.length,
        label: `第 ${nextBatches.length + 1} 批（#${firstOrder}–#${lastOrder}，共 ${slice.length} 题）`,
        questionIds: slice.map((q) => q.id),
        status: 'pending',
      });
    }

    setBatches(nextBatches);
    setSuggestionsById({});
    setSelectedIds({});
    setEditingSuggestionId(null);
    setShowLocalList(false);
    void runBatches(
      nextBatches,
      nextBatches.map((b) => b.index),
      scope
    );
  };

  const handleRetryFailedBatches = () => {
    if (isScanning) return;
    const failed = batches
      .filter((b) => b.status === 'error' || b.status === 'pending')
      .map((b) => b.index);
    if (failed.length === 0) return;
    void runBatches(batches, failed, scope);
  };

  const handleApplySelected = () => {
    const selectedMap: Record<string, RepairedQuestionSuggestion> = {};
    for (const entry of changedEntries) {
      if (selectedIds[entry.question.id]) {
        selectedMap[entry.question.id] = entry.suggestion;
      }
    }
    if (Object.keys(selectedMap).length === 0) return;

    if (bank.isBuiltin) {
      onCloneBuiltinAndApply(bank, selectedMap);
    } else {
      onApplyBatchRepairs(bank.id, selectedMap);
    }
    onClose();
  };

  const completedCount = batches.filter((b) => b.status === 'done').length;
  const failedCount = batches.filter((b) => b.status === 'error').length;
  const batchProgressPct =
    batches.length > 0
      ? Math.round(((completedCount + failedCount) / batches.length) * 100)
      : 0;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center p-2.5 sm:p-5 bg-black/55 backdrop-blur-[2px] touch-none"
      role="dialog"
      aria-modal="true"
      aria-label="AI 全库体检工作台"
      onClick={() => {
        if (!isScanning) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[92dvh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden text-ink"
      >
        {/* Header */}
        <header className="px-4 sm:px-6 py-3.5 border-b border-line bg-surface shrink-0 touch-none space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-brand-soft border border-brand-border flex items-center justify-center shrink-0">
                <Stethoscope
                  className="w-4 h-4 text-brand-text"
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold text-ink truncate">
                  AI 全库体检工作台 · {bank.name}
                </h2>
                <p className="text-xs text-ink-3 truncate">
                  零成本本地扫描 + AI 分批深度核校 + 红绿对比确认后无损写回
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onOpenAiSettings}
                className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                AI 设置
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isScanning) abortRef.current?.abort();
                  onClose();
                }}
                aria-label="关闭 AI 全库体检工作台"
                className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Local Instant Audit Summary Bar */}
          <div className="p-3 rounded-xl bg-elevated border border-line-soft flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span className="font-semibold text-ink">
                本地即时体检：共 {localAudit.totalCount} 题
              </span>
              <span className="text-ok-text font-medium">
                ✓ {localAudit.passedCount} 题通过
              </span>
              {localAudit.errorCount > 0 ? (
                <span className="text-err-text font-semibold">
                  ✕ {localAudit.errorCount} 题严重异常
                </span>
              ) : (
                <span className="text-ok-text">0 题严重异常</span>
              )}
              {localAudit.warningOnlyCount > 0 && (
                <span className="text-amber-600 dark:text-amber-400">
                  ! {localAudit.warningOnlyCount} 题缺少解析/轻度提示
                </span>
              )}
            </div>

            {existingSnapshot && !bank.isBuiltin && (
              <button
                type="button"
                disabled={isScanning}
                onClick={() => {
                  onUndoLastRepair(bank.id);
                  setUndoBanner(
                    `已恢复至上次修复前快照（${new Date(
                      existingSnapshot.savedAt
                    ).toLocaleTimeString()}，原撤销记录涉及 ${
                      existingSnapshot.repairedCount
                    } 题）`
                  );
                }}
                className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer disabled:opacity-45"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                撤销上次批量修复
              </button>
            )}
          </div>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 sm:px-6 py-4 space-y-4">
          {undoBanner && (
            <div className="p-3 rounded-xl bg-ok-bg border border-ok-border text-xs text-ok-text flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{undoBanner}</span>
            </div>
          )}

          {bank.isBuiltin && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
              当前题库为<strong>内置只读示例题库</strong>。体检与对比预览可正常进行；确认应用修复时，系统将为您<strong>「另存为自定义修复副本并切换」</strong>，原学习进度与收藏会 1:1 完整保留。
            </div>
          )}

          {/* Local Diagnostic Preview List */}
          <section className="rounded-xl border border-line bg-elevated overflow-hidden">
            <button
              type="button"
              onClick={() => setShowLocalList((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-ink hover:bg-subtle/60 transition-colors cursor-pointer"
            >
              <span>
                本地质检结果明细（零费用毫秒级扫描 ·{' '}
                {issueTargets.length > 0
                  ? `发现 ${issueTargets.length} 题含异常/提示`
                  : '全部题干选项完整'}
                ）
              </span>
              <span className="inline-flex items-center gap-1 text-ink-3">
                {showLocalList ? (
                  <>
                    收起
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  </>
                ) : (
                  <>
                    展开
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  </>
                )}
              </span>
            </button>

            {showLocalList && (
              <div className="border-t border-line-soft p-3 space-y-2.5 bg-surface">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setLocalFilter('issues')}
                    className={`h-7 px-2.5 rounded-lg border font-medium cursor-pointer ${
                      localFilter === 'issues'
                        ? 'bg-brand-soft border-brand-border text-brand-text'
                        : 'bg-elevated border-line text-ink-2'
                    }`}
                  >
                    异常与待完善 ({issueTargets.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocalFilter('all')}
                    className={`h-7 px-2.5 rounded-lg border font-medium cursor-pointer ${
                      localFilter === 'all'
                        ? 'bg-brand-soft border-brand-border text-brand-text'
                        : 'bg-elevated border-line text-ink-2'
                    }`}
                  >
                    全部题目 ({bank.questions.length})
                  </button>
                </div>

                {localFilter === 'issues' && issueTargets.length === 0 ? (
                  <p className="text-xs text-ok-text py-3 text-center">
                    ✓ 本地质检未发现异常题或缺失解析题。如需核对学科知识点准确性，可在下方启动「全库分批深度核校」。
                  </p>
                ) : (
                  <div className="max-h-52 min-h-0 overflow-y-auto overscroll-y-contain space-y-1.5 pr-1">
                    {(localFilter === 'issues' ? issueTargets : bank.questions).map(
                      (q) => {
                        const rep = localAudit.reportsById[q.id];
                        return (
                          <div
                            key={q.id}
                            className={`p-2.5 rounded-lg border text-xs flex flex-col gap-1 ${
                              rep?.hasError
                                ? 'bg-err-bg/25 border-err-border'
                                : 'bg-elevated border-line-soft'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-3 tabular-nums">
                              <span className="font-mono font-semibold text-ink-2">
                                #{q.order}
                              </span>
                              <span className="text-brand-text font-medium">
                                {getQuestionTypeLabel(q.type)}
                              </span>
                              <span>·</span>
                              <span className="truncate">{q.chapterLabel}</span>
                            </div>
                            <p className="text-ink truncate">{q.stem}</p>
                            {rep && rep.issues.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {rep.issues.map((iss, i) => (
                                  <span
                                    key={`${iss.code}-${i}`}
                                    className={`px-1.5 py-0.5 rounded text-[11px] border ${
                                      iss.severity === 'error'
                                        ? 'bg-err-bg border-err-border text-err-text'
                                        : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-300'
                                    }`}
                                  >
                                    {iss.severity === 'error' ? '✕' : '!'} {iss.label}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      }
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* AI Batch Repair Launcher */}
          <section className="p-4 rounded-xl bg-elevated border border-line space-y-3 text-xs">
            <p className="text-sm font-semibold text-ink">
              选择 AI 扫描与修复范围
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isScanning}
                onClick={() => setScope('issues_only')}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer space-y-1 ${
                  scope === 'issues_only'
                    ? 'bg-brand-soft border-brand-border'
                    : 'bg-surface border-line hover:border-brand-border'
                }`}
              >
                <p className="font-semibold text-ink">
                  仅修复体检出的异常题（推荐 · 省时省额度）
                </p>
                <p className="text-[11px] text-ink-3 tabular-nums">
                  共 {issueTargets.length} 道异常/待完善题（约{' '}
                  {Math.ceil(issueTargets.length / BATCH_SIZE)} 批）
                </p>
              </button>

              <button
                type="button"
                disabled={isScanning}
                onClick={() => setScope('full_audit')}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer space-y-1 ${
                  scope === 'full_audit'
                    ? 'bg-brand-soft border-brand-border'
                    : 'bg-surface border-line hover:border-brand-border'
                }`}
              >
                <p className="font-semibold text-ink">
                  全库分批深度核校
                </p>
                <p className="text-[11px] text-ink-3 tabular-nums">
                  逐题核对全部 {bank.questions.length} 题（分{' '}
                  {Math.ceil(bank.questions.length / BATCH_SIZE)} 批，每批 6–8 题）
                </p>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {isScanning ? (
                <button
                  type="button"
                  onClick={() => {
                    setStoppedByUser(true);
                    abortRef.current?.abort();
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-err-text bg-surface border border-err-border hover:bg-err-bg rounded-lg cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                  停止扫描
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartAiScan}
                  className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  开始 AI 体检修复
                </button>
              )}

              {!isScanning &&
                batches.some((b) => b.status === 'error' || b.status === 'pending') && (
                  <button
                    type="button"
                    onClick={handleRetryFailedBatches}
                    className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    重试失败批次
                  </button>
                )}

              {batches.length > 0 && (
                <span className="text-ink-2 tabular-nums ml-auto">
                  {isScanning
                    ? `正在分批核校… ${batchProgressPct}%`
                    : stoppedByUser
                    ? `已暂停（完成 ${completedCount}/${batches.length} 批）`
                    : `扫描完成（${completedCount}/${batches.length} 批，发现 ${changedEntries.length} 题有修复建议）`}
                </span>
              )}
            </div>

            {batches.length > 0 && (
              <div className="space-y-2">
                <div className="h-1.5 rounded-full bg-subtle overflow-hidden">
                  <div
                    className="h-full bg-brand transition-all duration-300"
                    style={{
                      width: `${Math.max(batchProgressPct, isScanning ? 8 : 0)}%`,
                    }}
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {batches.map((b) => (
                    <span
                      key={b.index}
                      title={b.error || b.label}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] tabular-nums ${
                        b.status === 'done'
                          ? 'bg-ok-bg border-ok-border text-ok-text'
                          : b.status === 'error'
                          ? 'bg-err-bg border-err-border text-err-text'
                          : b.status === 'running'
                          ? 'bg-brand-soft border-brand-border text-brand-text'
                          : 'bg-surface border-line text-ink-3'
                      }`}
                    >
                      {b.status === 'running' && (
                        <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                      )}
                      {b.label}
                      {b.status === 'error' ? '（失败）' : ''}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {scanError && (
              <div className="p-2.5 rounded-lg bg-err-bg border border-err-border text-xs text-err-text flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{scanError}</span>
              </div>
            )}
          </section>

          {/* Visual Diff Confirmation Workbench */}
          {diffEntries.length > 0 && (
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-ink text-sm">
                    修题对比确认（已核校 {diffEntries.length} 题 ·{' '}
                    {changedEntries.length} 题有建议修改）
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setDiffFilter('changed')}
                    className={`h-7 px-2.5 rounded-lg border font-medium cursor-pointer ${
                      diffFilter === 'changed'
                        ? 'bg-brand-soft border-brand-border text-brand-text'
                        : 'bg-surface border-line text-ink-2'
                    }`}
                  >
                    只看有改动 ({changedEntries.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiffFilter('all')}
                    className={`h-7 px-2.5 rounded-lg border font-medium cursor-pointer ${
                      diffFilter === 'all'
                        ? 'bg-brand-soft border-brand-border text-brand-text'
                        : 'bg-surface border-line text-ink-2'
                    }`}
                  >
                    全部核校结果 ({diffEntries.length})
                  </button>
                  {changedEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const allSelected =
                          selectedChangedCount === changedEntries.length;
                        const next: Record<string, boolean> = {};
                        changedEntries.forEach((e) => {
                          next[e.question.id] = !allSelected;
                        });
                        setSelectedIds(next);
                      }}
                      className="h-7 px-2.5 rounded-lg border border-line bg-surface hover:bg-subtle text-ink-2 cursor-pointer"
                    >
                      {selectedChangedCount === changedEntries.length
                        ? '取消全选'
                        : '全选有改动题'}
                    </button>
                  )}
                </div>
              </div>

              {(diffFilter === 'changed' ? changedEntries : diffEntries).map(
                ({ question: q, suggestion: sug, diffs }) => {
                  const hasDiffs = diffs.length > 0;
                  const checked = Boolean(selectedIds[q.id]);
                  const isEditingThis = editingSuggestionId === q.id;

                  return (
                    <article
                      key={q.id}
                      className={`rounded-xl border p-3.5 space-y-2.5 text-xs ${
                        hasDiffs
                          ? 'bg-surface border-line'
                          : 'bg-elevated border-line-soft'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <label className="flex items-start gap-2.5 cursor-pointer min-w-0 flex-1">
                          {hasDiffs ? (
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setSelectedIds((prev) => ({
                                  ...prev,
                                  [q.id]: e.target.checked,
                                }))
                              }
                              className="mt-0.5 w-4 h-4 accent-[var(--color-brand)] rounded cursor-pointer shrink-0"
                            />
                          ) : (
                            <span className="text-ok-text font-semibold mt-0.5 shrink-0">
                              ✓
                            </span>
                          )}
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-3 tabular-nums">
                              <span className="font-mono font-semibold text-ink">
                                #{q.order}
                              </span>
                              <span className="text-brand-text font-medium">
                                {getQuestionTypeLabel(q.type)}
                              </span>
                              <span>·</span>
                              <span>{q.chapterLabel}</span>
                              <span>·</span>
                              <span className="text-ink-2">{sug.repairReason}</span>
                            </div>
                            <p className="text-sm font-medium text-ink leading-relaxed line-clamp-2">
                              {q.stem}
                            </p>
                          </div>
                        </label>

                        {hasDiffs && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditingSuggestionId(isEditingThis ? null : q.id)
                            }
                            className="h-7 px-2.5 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border rounded-lg cursor-pointer shrink-0"
                          >
                            {isEditingThis ? '完成微调' : '微调此建议'}
                          </button>
                        )}
                      </div>

                      {sug.confidenceNote && (
                        <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200 flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{sug.confidenceNote}</span>
                        </div>
                      )}

                      {hasDiffs && (
                        <div className="space-y-2">
                          {diffs.map((d) => (
                            <div
                              key={d.field}
                              className="rounded-lg border border-line-soft overflow-hidden"
                            >
                              <div className="px-2.5 py-1 bg-elevated border-b border-line-soft font-medium text-ink-2">
                                {d.label}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-line-soft">
                                <div className="p-2.5 bg-err-bg/40 text-err-text whitespace-pre-line break-words">
                                  <span className="block text-[10px] font-semibold opacity-80 mb-0.5">
                                    修改前
                                  </span>
                                  {d.before}
                                </div>
                                <div className="p-2.5 bg-ok-bg/40 text-ok-text whitespace-pre-line break-words">
                                  <span className="block text-[10px] font-semibold opacity-80 mb-0.5">
                                    AI 建议修改
                                  </span>
                                  {d.after}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Optional inline tweaking of AI suggestion */}
                      {isEditingThis && (
                        <div className="p-3 rounded-lg bg-elevated border border-line space-y-2.5">
                          <div className="space-y-1">
                            <label className="block font-medium text-ink-2">
                              建议题干
                            </label>
                            <textarea
                              value={sug.stem}
                              onChange={(e) =>
                                setSuggestionsById((prev) => ({
                                  ...prev,
                                  [q.id]: { ...sug, stem: e.target.value },
                                }))
                              }
                              rows={2}
                              className="w-full p-2 text-xs text-ink bg-surface border border-line rounded-lg focus:outline-none focus:border-brand"
                            />
                          </div>
                          {(sug.type === 'single' || sug.type === 'multiple') && (
                            <div className="space-y-1.5">
                              <span className="block font-medium text-ink-2">
                                建议选项与正确字母
                              </span>
                              {sug.options.map((opt, idx) => {
                                const isCor = sug.correctAnswers.includes(opt.key);
                                return (
                                  <div key={opt.key} className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setSuggestionsById((prev) => {
                                          const nextAns =
                                            sug.type === 'single'
                                              ? [opt.key]
                                              : isCor
                                              ? sug.correctAnswers.filter(
                                                  (k) => k !== opt.key
                                                )
                                              : [...sug.correctAnswers, opt.key].sort();
                                          const nextSum =
                                            nextAns.length === 1
                                              ? `${nextAns[0]}. ${
                                                  sug.options.find(
                                                    (o) => o.key === nextAns[0]
                                                  )?.text ?? ''
                                                }`.trim()
                                              : nextAns.join('、');
                                          return {
                                            ...prev,
                                            [q.id]: {
                                              ...sug,
                                              correctAnswers: nextAns,
                                              answerSummary: nextSum || sug.answerSummary,
                                            },
                                          };
                                        })
                                      }
                                      className={`w-7 h-7 rounded border font-mono font-semibold shrink-0 cursor-pointer ${
                                        isCor
                                          ? 'bg-ok-solid border-ok-solid text-white'
                                          : 'bg-surface border-line text-ink-2'
                                      }`}
                                    >
                                      {opt.key}
                                    </button>
                                    <input
                                      type="text"
                                      value={opt.text}
                                      onChange={(e) =>
                                        setSuggestionsById((prev) => ({
                                          ...prev,
                                          [q.id]: {
                                            ...sug,
                                            options: sug.options.map((o, j) =>
                                              j === idx
                                                ? { ...o, text: e.target.value }
                                                : o
                                            ),
                                          },
                                        }))
                                      }
                                      className="flex-1 h-7 px-2 text-xs bg-surface border border-line rounded focus:outline-none focus:border-brand"
                                    />
                                  </div>
                                );
                              })}
                            </div>
                          )}
                          {sug.type === 'matching' && (
                            <div className="space-y-2">
                              <span className="block font-medium text-ink-2">
                                建议共用选项与各小题答案
                              </span>
                              <div className="space-y-1">
                                {sug.options.map((opt, idx) => (
                                  <div key={opt.key} className="flex items-center gap-2">
                                    <span className="w-7 h-7 rounded border border-line bg-surface text-ink-2 font-mono font-semibold flex items-center justify-center shrink-0">
                                      {opt.key}
                                    </span>
                                    <input
                                      type="text"
                                      value={opt.text}
                                      onChange={(e) =>
                                        setSuggestionsById((prev) => ({
                                          ...prev,
                                          [q.id]: {
                                            ...sug,
                                            options: sug.options.map((o, j) =>
                                              j === idx
                                                ? { ...o, text: e.target.value }
                                                : o
                                            ),
                                          },
                                        }))
                                      }
                                      className="flex-1 h-7 px-2 text-xs bg-surface border border-line rounded focus:outline-none focus:border-brand"
                                    />
                                  </div>
                                ))}
                              </div>
                              {sug.subQuestions && sug.subQuestions.length > 0 && (
                                <div className="space-y-1 pt-1">
                                  {sug.subQuestions.map((sq, sqIdx) => (
                                    <div key={sq.id || sqIdx} className="flex items-center gap-2">
                                      <span className="font-mono font-semibold text-brand-text shrink-0">
                                        ({sqIdx + 1})
                                      </span>
                                      <input
                                        type="text"
                                        value={sq.stem}
                                        onChange={(e) =>
                                          setSuggestionsById((prev) => ({
                                            ...prev,
                                            [q.id]: {
                                              ...sug,
                                              subQuestions: (sug.subQuestions ?? []).map(
                                                (s, j) =>
                                                  j === sqIdx
                                                    ? { ...s, stem: e.target.value }
                                                    : s
                                              ),
                                            },
                                          }))
                                        }
                                        className="flex-1 h-7 px-2 text-xs bg-surface border border-line rounded focus:outline-none focus:border-brand"
                                      />
                                      <select
                                        value={sq.answer}
                                        onChange={(e) =>
                                          setSuggestionsById((prev) => {
                                            const nextSubs = (sug.subQuestions ?? []).map(
                                              (s, j) =>
                                                j === sqIdx
                                                  ? { ...s, answer: e.target.value }
                                                  : s
                                            );
                                            const nextSummary = nextSubs
                                              .map((s, i) => `${i + 1}.${s.answer}`)
                                              .join(' ');
                                            return {
                                              ...prev,
                                              [q.id]: {
                                                ...sug,
                                                subQuestions: nextSubs,
                                                correctAnswers: nextSubs.map((s) => s.answer),
                                                answerSummary: nextSummary,
                                              },
                                            };
                                          })
                                        }
                                        className="w-14 h-7 px-1 text-xs font-mono font-semibold bg-surface border border-line rounded cursor-pointer"
                                      >
                                        {sug.options.map((o) => (
                                          <option key={o.key} value={o.key}>
                                            {o.key}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <label className="block font-medium text-ink-2">
                                标准答案摘要
                              </label>
                              <input
                                type="text"
                                value={sug.answerSummary}
                                onChange={(e) =>
                                  setSuggestionsById((prev) => ({
                                    ...prev,
                                    [q.id]: {
                                      ...sug,
                                      answerSummary: e.target.value,
                                    },
                                  }))
                                }
                                className="w-full h-8 px-2 text-xs bg-surface border border-line rounded focus:outline-none focus:border-brand"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block font-medium text-ink-2">
                                核心考点
                              </label>
                              <input
                                type="text"
                                value={sug.keyPoint}
                                onChange={(e) =>
                                  setSuggestionsById((prev) => ({
                                    ...prev,
                                    [q.id]: { ...sug, keyPoint: e.target.value },
                                  }))
                                }
                                className="w-full h-8 px-2 text-xs bg-surface border border-line rounded focus:outline-none focus:border-brand"
                              />
                            </div>
                          </div>
                          <div className="space-y-1">
                            <label className="block font-medium text-ink-2">
                              建议解析
                            </label>
                            <textarea
                              value={sug.explanation}
                              onChange={(e) =>
                                setSuggestionsById((prev) => ({
                                  ...prev,
                                  [q.id]: { ...sug, explanation: e.target.value },
                                }))
                              }
                              rows={2}
                              className="w-full p-2 text-xs bg-surface border border-line rounded-lg focus:outline-none focus:border-brand"
                            />
                          </div>
                        </div>
                      )}
                    </article>
                  );
                }
              )}
            </section>
          )}
        </div>

        {/* Footer */}
        <footer className="px-4 sm:px-6 py-3.5 border-t border-line bg-surface flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (isScanning) abortRef.current?.abort();
              onClose();
            }}
            className="h-9 px-4 text-xs sm:text-sm font-medium text-ink-2 hover:text-ink cursor-pointer"
          >
            关闭
          </button>

          {changedEntries.length > 0 && (
            <button
              type="button"
              disabled={isScanning || selectedChangedCount === 0}
              onClick={handleApplySelected}
              className="inline-flex items-center gap-1.5 h-10 px-5 text-xs sm:text-sm font-semibold text-white bg-ok-solid hover:opacity-90 disabled:opacity-45 rounded-lg transition-opacity cursor-pointer"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              {bank.isBuiltin
                ? `另存为自定义修复副本并应用 (${selectedChangedCount} 题)`
                : `应用已选修复 (${selectedChangedCount} 题)`}
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body
  );
}

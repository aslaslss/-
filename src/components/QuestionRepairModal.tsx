import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  Loader2,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Square,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AiProviderConfig,
  Question,
  QuestionBank,
  QuestionOption,
  QuestionType,
} from '../types/quiz';
import { getQuestionTypeLabel } from '../utils/quizLogic';
import { validateQuestionQuality } from '../utils/questionQualityValidator';
import {
  callRepairQuestionsApi,
  computeQuestionFieldDiffs,
  questionToRepairInput,
  type RepairedQuestionSuggestion,
} from '../utils/questionRepair';
import {
  formatFillBlankSummary,
  formatMatchingAnswerSummary,
} from '../utils/importUtils';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface QuestionRepairModalProps {
  open: boolean;
  question: Question | null;
  activeBank: QuestionBank | null;
  aiConfig: AiProviderConfig;
  onClose: () => void;
  onOpenAiSettings: () => void;
  onApplySingleRepair: (
    bankId: string,
    suggestion: RepairedQuestionSuggestion
  ) => void;
  onCloneBuiltinAndApply: (
    builtinBank: QuestionBank,
    suggestionsById: Record<string, RepairedQuestionSuggestion>
  ) => void;
  onOpenBankAudit: () => void;
}

function buildFormSuggestion(q: Question): RepairedQuestionSuggestion {
  return {
    id: q.id,
    changed: false,
    type: q.type,
    chapterLabel: q.chapterLabel,
    stem: q.stem,
    options: q.options ? q.options.map((o) => ({ ...o })) : [],
    subQuestions: q.subQuestions
      ? q.subQuestions.map((sq) => ({ ...sq }))
      : undefined,
    correctAnswers: [...q.correctAnswers],
    answers: q.answers ? q.answers.map((syns) => [...syns]) : undefined,
    answerSummary: q.answerSummary,
    explanation: q.explanation,
    keyPoint: q.keyPoint,
    pitfall: q.pitfall,
    repairReason: '手动编辑修订',
    confidenceNote: '',
  };
}

export function QuestionRepairModal({
  open,
  question,
  activeBank,
  aiConfig,
  onClose,
  onOpenAiSettings,
  onApplySingleRepair,
  onCloneBuiltinAndApply,
  onOpenBankAudit,
}: QuestionRepairModalProps) {
  const [draft, setDraft] = useState<RepairedQuestionSuggestion | null>(null);
  const [userHint, setUserHint] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiSuggestion, setAiSuggestion] =
    useState<RepairedQuestionSuggestion | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useBodyScrollLock(Boolean(open && question && draft && activeBank));

  useEffect(() => {
    if (!open || !question) {
      abortRef.current?.abort();
      abortRef.current = null;
      setAiLoading(false);
      return;
    }
    setDraft(buildFormSuggestion(question));
    setUserHint('');
    setAiError(null);
    setAiSuggestion(null);
  }, [open, question]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !aiLoading) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, aiLoading, onClose]);

  const localQualityReport = useMemo(
    () => (draft ? validateQuestionQuality(draft) : null),
    [draft]
  );

  const aiDiffs = useMemo(() => {
    if (!question || !aiSuggestion) return [];
    return computeQuestionFieldDiffs(
      questionToRepairInput(question),
      aiSuggestion
    );
  }, [question, aiSuggestion]);

  const manualDiffs = useMemo(() => {
    if (!question || !draft) return [];
    return computeQuestionFieldDiffs(questionToRepairInput(question), draft);
  }, [question, draft]);

  const customChannelReady =
    aiConfig.provider === 'site_free'
      ? true
      : aiConfig.provider === 'builtin'
      ? (aiConfig.geminiApiKey ?? '').trim().length > 0
      : aiConfig.customBaseUrl.trim().length > 0 &&
        aiConfig.customApiKey.trim().length > 0 &&
        aiConfig.customModel.trim().length > 0;

  if (!open || !question || !draft || !activeBank) return null;

  const isObj = draft.type === 'single' || draft.type === 'multiple';
  const isMatching = draft.type === 'matching';
  const isFill = draft.type === 'fill_blank';

  const handleRunAiRepair = async () => {
    if (aiLoading) return;
    setAiError(null);
    if (!customChannelReady) {
      setAiError(
        aiConfig.provider === 'builtin'
          ? '请先在模型设置中填写 Google Gemini API Key'
          : '自定义 AI 渠道尚未配置完整，请先点击「AI 设置」补全配置。'
      );
      if (aiConfig.provider === 'builtin') {
        onOpenAiSettings();
      }
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setAiLoading(true);
    try {
      const issues =
        localQualityReport?.issues.map((i) => `${i.label}: ${i.message}`) ?? [];
      const input = questionToRepairInput(question, issues);
      const { suggestions } = await callRepairQuestionsApi({
        aiConfig,
        questions: [input],
        scopeMode: issues.length > 0 ? 'issues_only' : 'full_audit',
        userHint,
        bankName: activeBank.name,
        signal: controller.signal,
      });
      if (suggestions.length === 0) {
        throw new Error('AI 未返回有效修复建议，请补充原题线索后重试。');
      }
      setAiSuggestion(suggestions[0]);
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        setAiError(
          err instanceof Error ? err.message : 'AI 修复请求失败，请重试。'
        );
      }
    } finally {
      abortRef.current = null;
      setAiLoading(false);
    }
  };

  const commitRepair = (suggestionToCommit: RepairedQuestionSuggestion) => {
    const clean: RepairedQuestionSuggestion = {
      ...suggestionToCommit,
      changed: true,
    };
    if (activeBank.isBuiltin) {
      onCloneBuiltinAndApply(activeBank, { [question.id]: clean });
    } else {
      onApplySingleRepair(activeBank.id, clean);
    }
    onClose();
  };

  const handleAcceptSuggestionIntoEditor = () => {
    if (!aiSuggestion) return;
    setDraft({
      ...aiSuggestion,
      options: aiSuggestion.options.map((o) => ({ ...o })),
      subQuestions: aiSuggestion.subQuestions?.map((sq) => ({ ...sq })),
      correctAnswers: [...aiSuggestion.correctAnswers],
      answers: aiSuggestion.answers?.map((s) => [...s]),
    });
    setAiSuggestion(null);
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center p-2.5 sm:p-5 bg-black/55 backdrop-blur-[2px] touch-none"
      role="dialog"
      aria-modal="true"
      aria-label="单题闪电修题"
      onClick={() => {
        if (!aiLoading) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[92dvh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden text-ink"
      >
        {/* Header */}
        <header className="px-4 sm:px-6 py-3.5 border-b border-line bg-surface shrink-0 touch-none flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-soft border border-brand-border flex items-center justify-center shrink-0">
              <Wrench className="w-4 h-4 text-brand-text" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-ink truncate">
                闪电修题 · #{question.order} {getQuestionTypeLabel(question.type)}
              </h2>
              <p className="text-xs text-ink-3 truncate">
                {activeBank.name} · 保存时严格保留原题 ID 与全部刷题/错题进度
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (aiLoading) abortRef.current?.abort();
                onClose();
                onOpenBankAudit();
              }}
              className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg transition-opacity cursor-pointer"
            >
              扫描当前整个题库
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (aiLoading) abortRef.current?.abort();
                onClose();
              }}
              aria-label="关闭闪电修题"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-subtle transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-4 sm:px-6 py-4 space-y-4">
          {activeBank.isBuiltin && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
              当前题库为<strong>内置只读示例题库</strong>。你可以直接编辑或用 AI 生成修复方案；点击保存时将一键<strong>「另存为自定义修复副本并切换」</strong>，原学习进度与收藏会 1:1 完整保留到新副本。
            </div>
          )}

          {/* Live Local Quality Inspection */}
          {localQualityReport && localQualityReport.issues.length > 0 && (
            <div className="p-3 rounded-xl bg-elevated border border-line space-y-1.5 text-xs">
              <p className="font-semibold text-ink">
                本地质检提示（实时监测）：
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {localQualityReport.issues.map((iss, idx) => (
                  <span
                    key={`${iss.code}-${idx}`}
                    title={iss.message}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium ${
                      iss.severity === 'error'
                        ? 'bg-err-bg border-err-border text-err-text'
                        : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {iss.severity === 'error' ? '✕' : '!'} {iss.label}：{iss.message}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* AI Quick Repair Panel */}
          <section className="p-3.5 rounded-xl bg-elevated border border-line space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <Sparkles className="w-4 h-4 text-brand-text shrink-0" aria-hidden="true" />
                <span className="font-semibold text-ink">AI 辅助修复本题</span>
                <span className="text-ink-3">（修改前先展示红绿对比确认）</span>
              </div>
              <button
                type="button"
                onClick={onOpenAiSettings}
                className="inline-flex items-center gap-1 text-[11px] text-ink-2 hover:text-brand-text cursor-pointer"
              >
                <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                AI 设置
              </button>
            </div>

            <div className="space-y-1.5">
              <textarea
                value={userHint}
                onChange={(e) => setUserHint(e.target.value)}
                rows={2}
                placeholder="选填：粘贴正确题干/选项/原答案线索（如「B 选项应为卡方检验，答案是 C」），AI 将优先以此为准校对"
                className="w-full p-2.5 text-xs text-ink placeholder:text-ink-3 bg-surface border border-line rounded-lg focus:outline-none focus:border-brand resize-y"
              />
              <div className="flex flex-wrap items-center gap-2">
                {aiLoading ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-err-text bg-surface border border-err-border hover:bg-err-bg rounded-lg cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                    停止 AI 修复
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleRunAiRepair()}
                    className="inline-flex items-center gap-1.5 h-8 px-3.5 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    AI 立即修复本题
                  </button>
                )}
                {aiLoading && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-ink-3">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-text" aria-hidden="true" />
                    正在比对学科规范与核校选项（60秒超时保护）…
                  </span>
                )}
              </div>
            </div>

            {aiError && (
              <div className="p-2.5 rounded-lg bg-err-bg border border-err-border text-xs text-err-text flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{aiError}</span>
              </div>
            )}

            {/* Before / After Diff Preview Card */}
            {aiSuggestion && (
              <div className="p-3.5 rounded-xl bg-surface border border-brand-border space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-brand-text">
                    AI 修复方案对比（{aiDiffs.length > 0 ? `${aiDiffs.length} 处改动` : '无字段变更'}）
                  </span>
                  <span className="text-ink-3">{aiSuggestion.repairReason}</span>
                </div>

                {aiSuggestion.confidenceNote && (
                  <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{aiSuggestion.confidenceNote}</span>
                  </div>
                )}

                {aiDiffs.length === 0 ? (
                  <p className="text-ok-text">
                    ✓ AI 核校认为当前题目内容与格式规范，未建议改动。
                  </p>
                ) : (
                  <div className="space-y-2">
                    {aiDiffs.map((d) => (
                      <div
                        key={d.field}
                        className="rounded-lg border border-line-soft overflow-hidden"
                      >
                        <div className="px-2.5 py-1 bg-elevated border-b border-line-soft font-medium text-ink-2">
                          {d.label}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-line-soft">
                          <div className="p-2.5 bg-err-bg/40 text-err-text whitespace-pre-line break-words">
                            <span className="block text-[10px] font-semibold uppercase opacity-80 mb-0.5">
                              修改前
                            </span>
                            {d.before}
                          </div>
                          <div className="p-2.5 bg-ok-bg/40 text-ok-text whitespace-pre-line break-words">
                            <span className="block text-[10px] font-semibold uppercase opacity-80 mb-0.5">
                              AI 建议修改
                            </span>
                            {d.after}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleAcceptSuggestionIntoEditor}
                    className="h-8 px-3 text-xs font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
                  >
                    填入下方编辑区微调
                  </button>
                  {aiDiffs.length > 0 && (
                    <button
                      type="button"
                      onClick={() => commitRepair(aiSuggestion)}
                      className="inline-flex items-center gap-1 h-8 px-3.5 text-xs font-semibold text-white bg-ok-solid hover:opacity-90 rounded-lg cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      {activeBank.isBuiltin ? '另存为副本并应用' : '确认应用 AI 修复'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Direct Manual Editor */}
          <section className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block font-medium text-ink-2">题型</label>
                <select
                  value={draft.type}
                  onChange={(e) => {
                    const nextType = e.target.value as QuestionType;
                    setDraft((prev) => {
                      if (!prev) return prev;
                      const nextObj =
                        nextType === 'single' || nextType === 'multiple';
                      const nextMatch = nextType === 'matching';
                      const nextFill = nextType === 'fill_blank';
                      const nextOptions =
                        (nextObj || nextMatch) && prev.options.length === 0
                          ? [
                              { key: 'A', text: '' },
                              { key: 'B', text: '' },
                              { key: 'C', text: '' },
                              { key: 'D', text: '' },
                              ...(nextMatch ? [{ key: 'E', text: '' }] : []),
                            ]
                          : nextObj || nextMatch
                          ? prev.options
                          : [];
                      const nextSubs = nextMatch
                        ? prev.subQuestions && prev.subQuestions.length >= 2
                          ? prev.subQuestions
                          : [
                              { id: 'sub-1', stem: '', answer: 'A' },
                              { id: 'sub-2', stem: '', answer: 'B' },
                            ]
                        : undefined;
                      return {
                        ...prev,
                        type: nextType,
                        options: nextOptions,
                        subQuestions: nextSubs,
                        correctAnswers: nextMatch
                          ? (nextSubs ?? []).map((s) => s.answer)
                          : nextType === 'single'
                          ? prev.correctAnswers.slice(0, 1)
                          : nextObj
                          ? prev.correctAnswers
                          : [],
                        answers: nextFill
                          ? prev.answers?.length
                            ? prev.answers
                            : [[prev.answerSummary || '']]
                          : undefined,
                        answerSummary: nextMatch
                          ? formatMatchingAnswerSummary(nextSubs ?? [])
                          : prev.answerSummary,
                      };
                    });
                  }}
                  className="w-full h-9 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand cursor-pointer"
                >
                  <option value="single">单选题</option>
                  <option value="multiple">多选题</option>
                  <option value="matching">配伍题</option>
                  <option value="fill_blank">填空题</option>
                  <option value="term">名词解释</option>
                  <option value="short">简答题</option>
                  <option value="case">综合计算</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="block font-medium text-ink-2">所属章节</label>
                <input
                  type="text"
                  value={draft.chapterLabel}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, chapterLabel: e.target.value } : prev
                    )
                  }
                  className="w-full h-9 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block font-medium text-ink-2">题干</label>
              <textarea
                value={draft.stem}
                onChange={(e) =>
                  setDraft((prev) =>
                    prev ? { ...prev, stem: e.target.value } : prev
                  )
                }
                rows={3}
                className="w-full p-2.5 text-xs sm:text-sm text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
              />
            </div>

            {isObj && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-ink-2">
                    选项（点击字母设为正确选项）
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => {
                        if (!prev) return prev;
                        const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
                        const nextKey =
                          letters[prev.options.length] ??
                          String(prev.options.length + 1);
                        return {
                          ...prev,
                          options: [
                            ...prev.options,
                            { key: nextKey, text: '' },
                          ],
                        };
                      })
                    }
                    className="inline-flex items-center gap-1 text-brand-text hover:underline cursor-pointer"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    添加选项
                  </button>
                </div>
                <div className="space-y-1.5">
                  {draft.options.map((opt: QuestionOption, idx) => {
                    const isCorrect = draft.correctAnswers.includes(opt.key);
                    return (
                      <div key={`${opt.key}-${idx}`} className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => {
                              if (!prev) return prev;
                              const nextAns =
                                prev.type === 'single'
                                  ? [opt.key]
                                  : prev.correctAnswers.includes(opt.key)
                                  ? prev.correctAnswers.filter((k) => k !== opt.key)
                                  : [...prev.correctAnswers, opt.key].sort();
                              const summary =
                                nextAns.length === 1
                                  ? `${nextAns[0]}. ${
                                      prev.options.find((o) => o.key === nextAns[0])
                                        ?.text ?? ''
                                    }`.trim()
                                  : nextAns.join('、');
                              return {
                                ...prev,
                                correctAnswers: nextAns,
                                answerSummary: summary || prev.answerSummary,
                              };
                            })
                          }
                          className={`w-8 h-8 rounded-lg border text-xs font-mono font-semibold shrink-0 cursor-pointer transition-colors ${
                            isCorrect
                              ? 'bg-ok-solid border-ok-solid text-white'
                              : 'bg-elevated border-line text-ink-2 hover:border-brand'
                          }`}
                        >
                          {opt.key}
                        </button>
                        <input
                          type="text"
                          value={opt.text}
                          onChange={(e) =>
                            setDraft((prev) => {
                              if (!prev) return prev;
                              const nextOptions = prev.options.map((o, j) =>
                                j === idx ? { ...o, text: e.target.value } : o
                              );
                              let nextSummary = prev.answerSummary;
                              if (
                                prev.type === 'single' &&
                                prev.correctAnswers.length === 1 &&
                                prev.correctAnswers[0] === opt.key
                              ) {
                                nextSummary = `${opt.key}. ${e.target.value}`.trim();
                              }
                              return {
                                ...prev,
                                options: nextOptions,
                                answerSummary: nextSummary,
                              };
                            })
                          }
                          className="flex-1 min-w-0 h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                        />
                        {draft.options.length > 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      options: prev.options.filter((_, j) => j !== idx),
                                      correctAnswers: prev.correctAnswers.filter(
                                        (k) => k !== opt.key
                                      ),
                                    }
                                  : prev
                              )
                            }
                            aria-label={`删除选项 ${opt.key}`}
                            className="w-7 h-7 flex items-center justify-center text-ink-3 hover:text-err-text cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {isMatching && (
              <div className="space-y-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-ink-2">
                      共用备选答案（A–E）
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => {
                          if (!prev) return prev;
                          const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
                          const nextKey =
                            letters[prev.options.length] ??
                            String(prev.options.length + 1);
                          return {
                            ...prev,
                            options: [
                              ...prev.options,
                              { key: nextKey, text: '' },
                            ],
                          };
                        })
                      }
                      className="inline-flex items-center gap-1 text-brand-text hover:underline cursor-pointer"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                      添加备选项
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {draft.options.map((opt: QuestionOption, idx) => (
                      <div key={`${opt.key}-${idx}`} className="flex items-center gap-2">
                        <span className="w-8 h-8 rounded-lg border border-line bg-elevated text-ink-2 text-xs font-mono font-semibold flex items-center justify-center shrink-0">
                          {opt.key}
                        </span>
                        <input
                          type="text"
                          value={opt.text}
                          onChange={(e) =>
                            setDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    options: prev.options.map((o, j) =>
                                      j === idx ? { ...o, text: e.target.value } : o
                                    ),
                                  }
                                : prev
                            )
                          }
                          className="flex-1 min-w-0 h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                        />
                        {draft.options.length > 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      options: prev.options.filter((_, j) => j !== idx),
                                    }
                                  : prev
                              )
                            }
                            aria-label={`删除备选项 ${opt.key}`}
                            className="w-7 h-7 flex items-center justify-center text-ink-3 hover:text-err-text cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-ink-2">
                      配伍小题及标准答案（允许重复选用同一字母）
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => {
                          if (!prev) return prev;
                          const curr = prev.subQuestions ?? [];
                          const nextSubs = [
                            ...curr,
                            {
                              id: `sub-${curr.length + 1}`,
                              stem: '',
                              answer: prev.options[0]?.key ?? 'A',
                            },
                          ];
                          return {
                            ...prev,
                            subQuestions: nextSubs,
                            correctAnswers: nextSubs.map((s) => s.answer),
                            answerSummary: formatMatchingAnswerSummary(nextSubs),
                          };
                        })
                      }
                      className="inline-flex items-center gap-1 text-brand-text hover:underline cursor-pointer"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                      添加小题
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {(draft.subQuestions ?? []).map((sq, sqIdx) => (
                      <div key={sq.id || sqIdx} className="flex items-center gap-2">
                        <span className="px-2 py-1 rounded-md bg-brand-soft border border-brand-border text-brand-text font-mono font-semibold text-[11px] shrink-0">
                          ({sqIdx + 1})
                        </span>
                        <input
                          type="text"
                          value={sq.stem}
                          placeholder="输入配伍小题干"
                          onChange={(e) =>
                            setDraft((prev) => {
                              if (!prev) return prev;
                              const nextSubs = (prev.subQuestions ?? []).map(
                                (s, j) =>
                                  j === sqIdx ? { ...s, stem: e.target.value } : s
                              );
                              return { ...prev, subQuestions: nextSubs };
                            })
                          }
                          className="flex-1 min-w-0 h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                        />
                        <select
                          value={sq.answer}
                          onChange={(e) =>
                            setDraft((prev) => {
                              if (!prev) return prev;
                              const nextSubs = (prev.subQuestions ?? []).map(
                                (s, j) =>
                                  j === sqIdx
                                    ? { ...s, answer: e.target.value }
                                    : s
                              );
                              return {
                                ...prev,
                                subQuestions: nextSubs,
                                correctAnswers: nextSubs.map((s) => s.answer),
                                answerSummary: formatMatchingAnswerSummary(nextSubs),
                              };
                            })
                          }
                          className="w-16 h-8 px-1.5 text-xs font-mono font-semibold text-ink bg-elevated border border-line rounded-lg cursor-pointer"
                        >
                          {draft.options.map((o) => (
                            <option key={o.key} value={o.key}>
                              {o.key}
                            </option>
                          ))}
                        </select>
                        {(draft.subQuestions?.length ?? 0) > 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((prev) => {
                                if (!prev) return prev;
                                const nextSubs = (prev.subQuestions ?? []).filter(
                                  (_, j) => j !== sqIdx
                                );
                                return {
                                  ...prev,
                                  subQuestions: nextSubs,
                                  correctAnswers: nextSubs.map((s) => s.answer),
                                  answerSummary:
                                    formatMatchingAnswerSummary(nextSubs),
                                };
                              })
                            }
                            aria-label={`删除第 ${sqIdx + 1} 小题`}
                            className="w-7 h-7 flex items-center justify-center text-ink-3 hover:text-err-text cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {isFill && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-ink-2">
                    各空标准答案（同义答案可用 / 分隔）
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => {
                        if (!prev) return prev;
                        const curr = prev.answers?.length ? prev.answers : [['']];
                        return { ...prev, answers: [...curr, ['']] };
                      })
                    }
                    className="inline-flex items-center gap-1 text-brand-text hover:underline cursor-pointer"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    添加空位
                  </button>
                </div>
                <div className="space-y-1.5">
                  {(draft.answers?.length ? draft.answers : [['']]).map(
                    (synList, blankIdx, arr) => (
                      <div key={blankIdx} className="flex items-center gap-2">
                        <span className="px-2 py-1 rounded-md bg-brand-soft border border-brand-border text-brand-text font-mono font-semibold text-[11px] shrink-0">
                          第{blankIdx + 1}空
                        </span>
                        <input
                          type="text"
                          value={synList.join(' / ')}
                          onChange={(e) => {
                            const syns = e.target.value
                              .split(/[/|｜]/)
                              .map((s) => s.trim())
                              .filter(Boolean);
                            setDraft((prev) => {
                              if (!prev) return prev;
                              const base = prev.answers?.length
                                ? [...prev.answers]
                                : [['']];
                              base[blankIdx] = syns.length > 0 ? syns : [e.target.value];
                              return {
                                ...prev,
                                answers: base,
                                answerSummary: formatFillBlankSummary(base),
                              };
                            });
                          }}
                          className="flex-1 min-w-0 h-8 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                        />
                        {arr.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((prev) => {
                                if (!prev) return prev;
                                const next = (prev.answers ?? []).filter(
                                  (_, j) => j !== blankIdx
                                );
                                const safeNext = next.length ? next : [['']];
                                return {
                                  ...prev,
                                  answers: safeNext,
                                  answerSummary: formatFillBlankSummary(safeNext),
                                };
                              })
                            }
                            aria-label={`删除第 ${blankIdx + 1} 空`}
                            className="w-7 h-7 flex items-center justify-center text-ink-3 hover:text-err-text cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    )
                  )}
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="block font-medium text-ink-2">标准答案摘要</label>
              <input
                type="text"
                value={draft.answerSummary}
                onChange={(e) =>
                  setDraft((prev) =>
                    prev ? { ...prev, answerSummary: e.target.value } : prev
                  )
                }
                className="w-full h-9 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
              />
            </div>

            <div className="space-y-1">
              <label className="block font-medium text-ink-2">详细解析</label>
              <textarea
                value={draft.explanation}
                onChange={(e) =>
                  setDraft((prev) =>
                    prev ? { ...prev, explanation: e.target.value } : prev
                  )
                }
                rows={3}
                className="w-full p-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block font-medium text-ink-2">核心考点</label>
                <input
                  type="text"
                  value={draft.keyPoint}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev ? { ...prev, keyPoint: e.target.value } : prev
                    )
                  }
                  className="w-full h-9 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                />
              </div>
              <div className="space-y-1">
                <label className="block font-medium text-ink-2">易错提醒（选填）</label>
                <input
                  type="text"
                  value={draft.pitfall ?? ''}
                  onChange={(e) =>
                    setDraft((prev) =>
                      prev
                        ? { ...prev, pitfall: e.target.value || undefined }
                        : prev
                    )
                  }
                  className="w-full h-9 px-2.5 text-xs text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                />
              </div>
            </div>
          </section>
        </div>

        {/* Footer */}
        <footer className="px-4 sm:px-6 py-3.5 border-t border-line bg-surface flex flex-wrap items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (aiLoading) abortRef.current?.abort();
              onClose();
            }}
            className="h-9 px-4 text-xs sm:text-sm font-medium text-ink-2 hover:text-ink cursor-pointer"
          >
            取消
          </button>

          <button
            type="button"
            disabled={manualDiffs.length === 0}
            onClick={() => commitRepair(draft)}
            className="inline-flex items-center gap-1.5 h-10 px-5 text-xs sm:text-sm font-semibold text-white bg-brand hover:bg-brand-hover disabled:opacity-45 rounded-lg transition-colors cursor-pointer"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            {activeBank.isBuiltin
              ? '另存为自定义修复副本并切换'
              : '保存本题修改'}
          </button>
        </footer>
      </div>
    </div>,
    document.body
  );
}

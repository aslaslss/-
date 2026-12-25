import type {
  AiProviderConfig,
  ChapterInfo,
  MatchingSubQuestion,
  ParsedDraftQuestion,
  Question,
  QuestionBank,
  QuestionOption,
  QuestionType,
} from '../types/quiz';
import { getQuestionTypeLabel } from './quizLogic';
import {
  formatFillBlankSummary,
  formatMatchingAnswerSummary,
  normalizeCorrectAnswers,
  normalizeFillBlankAnswersRaw,
  normalizeMatchingSubQuestionsRaw,
  normalizeOptions,
  normalizeType,
  tryParseJsonArray,
} from './importUtils';
import {
  MISSING_GEMINI_KEY_ERROR,
  callGeminiGenerateContent,
  isGeminiKeyMissingError,
  isGeminiProviderMode,
  resolveGeminiExecutionConfig,
} from './geminiClient';
import { buildQuestionRepairPrompt } from './aiPrompts';

export interface RepairQuestionInput {
  id: string;
  type: QuestionType;
  chapterLabel: string;
  stem: string;
  options: QuestionOption[];
  subQuestions?: MatchingSubQuestion[];
  correctAnswers: string[];
  answers?: string[][];
  answerSummary: string;
  explanation: string;
  keyPoint: string;
  pitfall?: string;
  issues?: string[];
}

export interface RepairedQuestionSuggestion {
  id: string;
  changed: boolean;
  type: QuestionType;
  chapterLabel: string;
  stem: string;
  options: QuestionOption[];
  subQuestions?: MatchingSubQuestion[];
  correctAnswers: string[];
  answers?: string[][];
  answerSummary: string;
  explanation: string;
  keyPoint: string;
  pitfall?: string;
  repairReason: string;
  confidenceNote: string;
}

export interface FieldDiffEntry {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface BankRepairSnapshot {
  bankId: string;
  bankName: string;
  savedAt: number;
  repairedCount: number;
  chapters: ChapterInfo[];
  questions: Question[];
}

const REPAIR_SNAPSHOT_PREFIX = 'medstats_repair_snapshot_v1_';
const REQUEST_TIMEOUT_MS = 120_000;

function makeCopyId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

export function questionToRepairInput(
  q: Question,
  issues: string[] = []
): RepairQuestionInput {
  return {
    id: q.id,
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
    ...(issues.length > 0 ? { issues } : {}),
  };
}

export function draftToRepairInput(
  d: ParsedDraftQuestion,
  issues: string[] = []
): RepairQuestionInput {
  return {
    id: d.id,
    type: d.type,
    chapterLabel: d.chapterLabel,
    stem: d.stem,
    options: d.options ? d.options.map((o) => ({ ...o })) : [],
    subQuestions: d.subQuestions
      ? d.subQuestions.map((sq) => ({ ...sq }))
      : undefined,
    correctAnswers: [...d.correctAnswers],
    answers: d.answers ? d.answers.map((syns) => [...syns]) : undefined,
    answerSummary: d.answerSummary,
    explanation: d.explanation,
    keyPoint: d.keyPoint,
    pitfall: d.pitfall,
    ...(issues.length > 0 ? { issues } : {}),
  };
}

function formatOptionsForDiff(options?: QuestionOption[]): string {
  if (!options || options.length === 0) return '（无选项）';
  return options.map((o) => `${o.key}. ${o.text}`).join('\n');
}

function formatSubQuestionsForDiff(subs?: MatchingSubQuestion[]): string {
  if (!subs || subs.length === 0) return '（无小题）';
  return subs
    .map(
      (sq, idx) =>
        `${idx + 1}. ${sq.stem} [答案:${sq.answer || '?'}]${
          sq.explanation ? ` (${sq.explanation})` : ''
        }`
    )
    .join('\n');
}

function formatAnswersForDiff(answers?: string[][]): string {
  if (!answers || answers.length === 0) return '（未配置）';
  return answers
    .map((syns, idx) => `空${idx + 1}: ${syns.join(' / ')}`)
    .join('；');
}

export function computeQuestionFieldDiffs(
  before: Pick<
    RepairQuestionInput,
    | 'type'
    | 'chapterLabel'
    | 'stem'
    | 'options'
    | 'subQuestions'
    | 'correctAnswers'
    | 'answers'
    | 'answerSummary'
    | 'explanation'
    | 'keyPoint'
    | 'pitfall'
  >,
  after: RepairedQuestionSuggestion
): FieldDiffEntry[] {
  const diffs: FieldDiffEntry[] = [];

  if (before.type !== after.type) {
    diffs.push({
      field: 'type',
      label: '题型',
      before: getQuestionTypeLabel(before.type),
      after: getQuestionTypeLabel(after.type),
    });
  }

  if (before.chapterLabel.trim() !== after.chapterLabel.trim()) {
    diffs.push({
      field: 'chapterLabel',
      label: '所属章节',
      before: before.chapterLabel.trim() || '（空）',
      after: after.chapterLabel.trim() || '（空）',
    });
  }

  if (before.stem.trim() !== after.stem.trim()) {
    diffs.push({
      field: 'stem',
      label: '题干',
      before: before.stem.trim() || '（空）',
      after: after.stem.trim() || '（空）',
    });
  }

  const beforeOpts = formatOptionsForDiff(before.options);
  const afterOpts = formatOptionsForDiff(after.options);
  if (
    beforeOpts !== afterOpts &&
    (before.type === 'single' ||
      before.type === 'multiple' ||
      before.type === 'matching' ||
      after.type === 'single' ||
      after.type === 'multiple' ||
      after.type === 'matching')
  ) {
    diffs.push({
      field: 'options',
      label:
        before.type === 'matching' || after.type === 'matching'
          ? '共用备选答案'
          : '选项',
      before: beforeOpts,
      after: afterOpts,
    });
  }

  if (before.type === 'matching' || after.type === 'matching') {
    const beforeSubs = formatSubQuestionsForDiff(before.subQuestions);
    const afterSubs = formatSubQuestionsForDiff(after.subQuestions);
    if (beforeSubs !== afterSubs) {
      diffs.push({
        field: 'subQuestions',
        label: '配伍小题',
        before: beforeSubs,
        after: afterSubs,
      });
    }
  }

  const beforeCorrect = [...before.correctAnswers].sort().join('、');
  const afterCorrect = [...after.correctAnswers].sort().join('、');
  if (
    beforeCorrect !== afterCorrect &&
    (before.type === 'single' ||
      before.type === 'multiple' ||
      after.type === 'single' ||
      after.type === 'multiple')
  ) {
    diffs.push({
      field: 'correctAnswers',
      label: '正确选项',
      before: beforeCorrect || '（缺失）',
      after: afterCorrect || '（缺失）',
    });
  }

  if (before.type === 'fill_blank' || after.type === 'fill_blank') {
    const beforeFill = formatAnswersForDiff(before.answers);
    const afterFill = formatAnswersForDiff(after.answers);
    if (beforeFill !== afterFill) {
      diffs.push({
        field: 'answers',
        label: '填空答案',
        before: beforeFill,
        after: afterFill,
      });
    }
  }

  if (before.answerSummary.trim() !== after.answerSummary.trim()) {
    diffs.push({
      field: 'answerSummary',
      label: '标准答案摘要',
      before: before.answerSummary.trim() || '（空）',
      after: after.answerSummary.trim() || '（空）',
    });
  }

  if (before.explanation.trim() !== after.explanation.trim()) {
    diffs.push({
      field: 'explanation',
      label: '答案解析',
      before: before.explanation.trim() || '（无解析）',
      after: after.explanation.trim() || '（无解析）',
    });
  }

  if (before.keyPoint.trim() !== after.keyPoint.trim()) {
    diffs.push({
      field: 'keyPoint',
      label: '核心考点',
      before: before.keyPoint.trim() || '（空）',
      after: after.keyPoint.trim() || '（空）',
    });
  }

  if ((before.pitfall ?? '').trim() !== (after.pitfall ?? '').trim()) {
    diffs.push({
      field: 'pitfall',
      label: '易错提示',
      before: (before.pitfall ?? '').trim() || '（无）',
      after: (after.pitfall ?? '').trim() || '（无）',
    });
  }

  return diffs;
}

export function parseRepairQuestionsResponse(
  rawText: string,
  originals: RepairQuestionInput[]
): RepairedQuestionSuggestion[] {
  const arr = tryParseJsonArray(rawText);
  const byId = new Map<string, RepairQuestionInput>();
  originals.forEach((orig) => byId.set(orig.id, orig));

  const suggestions: RepairedQuestionSuggestion[] = [];
  const usedIds = new Set<string>();

  arr.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const rec = item as Record<string, unknown>;
    const rawId = typeof rec.id === 'string' ? rec.id.trim() : '';
    const orig =
      (rawId && byId.get(rawId)) ||
      (originals.length === arr.length ? originals[idx] : undefined);
    if (!orig || usedIds.has(orig.id)) return;
    usedIds.add(orig.id);

    const stem =
      typeof rec.stem === 'string' && rec.stem.trim()
        ? rec.stem.trim()
        : orig.stem;

    const options = normalizeOptions(rec.options ?? orig.options);
    const prelimSubs = normalizeMatchingSubQuestionsRaw(
      rec.subQuestions ?? orig.subQuestions,
      options
    );
    const prelimCorrect = normalizeCorrectAnswers(
      rec.correctAnswers ?? orig.correctAnswers,
      options,
      prelimSubs.length > 0 ? 'matching' : 'multiple'
    );
    const hasFill = Array.isArray(rec.answers) && rec.answers.length > 0;
    const type = normalizeType(
      rec.type ?? orig.type,
      options,
      prelimCorrect,
      hasFill || orig.type === 'fill_blank',
      prelimSubs.length > 0 || orig.type === 'matching'
    );
    const isObj = type === 'single' || type === 'multiple';
    const isMatching = type === 'matching';
    const isFill = type === 'fill_blank';
    const finalOptions = isObj || isMatching ? options : [];
    const fallbackMatchingAnswers = isMatching
      ? normalizeCorrectAnswers(
          rec.correctAnswers ?? orig.correctAnswers,
          finalOptions,
          'matching'
        )
      : [];
    const subQuestions = isMatching
      ? normalizeMatchingSubQuestionsRaw(
          rec.subQuestions ?? orig.subQuestions,
          finalOptions,
          fallbackMatchingAnswers
        )
      : undefined;
    const correctAnswers = isMatching
      ? subQuestions && subQuestions.length > 0
        ? subQuestions.map((sq) => sq.answer)
        : fallbackMatchingAnswers
      : normalizeCorrectAnswers(
          rec.correctAnswers ?? orig.correctAnswers,
          finalOptions,
          type
        );
    const fillAnswers = isFill
      ? normalizeFillBlankAnswersRaw(
          rec.answers ?? orig.answers,
          stem,
          typeof rec.answerSummary === 'string'
            ? rec.answerSummary
            : orig.answerSummary
        )
      : undefined;

    const chapterLabel =
      typeof rec.chapterLabel === 'string' && rec.chapterLabel.trim()
        ? rec.chapterLabel.trim().slice(0, 48)
        : orig.chapterLabel;

    let answerSummary =
      typeof rec.answerSummary === 'string' ? rec.answerSummary.trim() : '';
    if (!answerSummary) {
      if (isMatching && subQuestions && subQuestions.length > 0) {
        answerSummary = formatMatchingAnswerSummary(subQuestions);
      } else if (isObj && correctAnswers.length > 0) {
        if (correctAnswers.length === 1) {
          const matched = finalOptions.find((o) => o.key === correctAnswers[0]);
          answerSummary = matched
            ? `${matched.key}. ${matched.text}`
            : correctAnswers[0];
        } else {
          answerSummary = correctAnswers.join('、');
        }
      } else if (isFill && fillAnswers && fillAnswers.length > 0) {
        answerSummary = formatFillBlankSummary(fillAnswers);
      } else {
        answerSummary = orig.answerSummary;
      }
    }

    const explanation =
      typeof rec.explanation === 'string'
        ? rec.explanation.trim()
        : orig.explanation;
    const keyPoint =
      typeof rec.keyPoint === 'string' && rec.keyPoint.trim()
        ? rec.keyPoint.trim()
        : orig.keyPoint;
    const pitfall =
      typeof rec.pitfall === 'string'
        ? rec.pitfall.trim() || undefined
        : orig.pitfall;
    const repairReason =
      typeof rec.repairReason === 'string' ? rec.repairReason.trim() : '';
    const confidenceNote =
      typeof rec.confidenceNote === 'string' ? rec.confidenceNote.trim() : '';

    const normalized: RepairedQuestionSuggestion = {
      id: orig.id,
      changed: Boolean(rec.changed ?? true),
      type,
      chapterLabel,
      stem,
      options: finalOptions,
      subQuestions,
      correctAnswers,
      answers: fillAnswers,
      answerSummary,
      explanation,
      keyPoint,
      pitfall,
      repairReason: repairReason || 'AI 已核校题目内容与答案格式',
      confidenceNote,
    };

    const diffs = computeQuestionFieldDiffs(orig, normalized);
    normalized.changed = diffs.length > 0;
    suggestions.push(normalized);
  });

  return suggestions;
}

export async function callRepairQuestionsApi(params: {
  aiConfig: AiProviderConfig;
  questions: RepairQuestionInput[];
  scopeMode: 'issues_only' | 'full_audit';
  userHint?: string;
  bankName?: string;
  signal?: AbortSignal;
}): Promise<{ suggestions: RepairedQuestionSuggestion[]; truncated: boolean }> {
  const {
    aiConfig,
    questions,
    scopeMode,
    userHint = '',
    bankName = '',
    signal,
  } = params;

  if (isGeminiProviderMode(aiConfig.provider)) {
    const execCfg = resolveGeminiExecutionConfig(aiConfig);
    if (!execCfg.useSiteFree && !execCfg.apiKey) {
      throw new Error(MISSING_GEMINI_KEY_ERROR);
    }
    const systemInstruction = buildQuestionRepairPrompt(
      scopeMode,
      userHint.trim(),
      bankName
    );
    const userPrompt = `请审查并修复以下题目 JSON 数组，只返回修复后的纯 JSON 数组：\n${JSON.stringify(
      questions
    )}`;
    const runGeminiOnce = async () => {
      const { text, truncated } = await callGeminiGenerateContent({
        apiKey: execCfg.apiKey,
        model: execCfg.model,
        preferProxy: execCfg.preferProxy,
        useSiteFree: execCfg.useSiteFree,
        systemInstruction,
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.15,
          maxOutputTokens: 32768,
          responseMimeType: 'application/json',
        },
        signal,
        timeoutMs: REQUEST_TIMEOUT_MS,
      });
      if (!text.trim()) {
        throw new Error('AI 未返回有效修题结果，请重试。');
      }
      const suggestions = parseRepairQuestionsResponse(text, questions);
      return { suggestions, truncated };
    };
    try {
      return await runGeminiOnce();
    } catch (firstErr) {
      if (
        signal?.aborted ||
        (firstErr as Error)?.name === 'AbortError' ||
        isGeminiKeyMissingError((firstErr as Error)?.message ?? '')
      ) {
        throw firstErr;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 600));
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      return await runGeminiOnce();
    }
  }

  const payload = {
    provider: 'custom',
    customConfig: {
      baseUrl: aiConfig.customBaseUrl.trim(),
      apiKey: aiConfig.customApiKey.trim(),
      model: aiConfig.customModel.trim(),
    },
    questions,
    scopeMode,
    userHint: userHint.trim(),
    bankName,
  };

  const executeOnce = async () => {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const localController = new AbortController();
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      localController.abort();
    }, REQUEST_TIMEOUT_MS);

    const onParentAbort = () => localController.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const res = await fetch('/api/repair-questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: localController.signal,
        body: JSON.stringify(payload),
      });
      const rawBody = await res.text();
      let data: { rawText?: string; error?: string; truncated?: boolean } = {};
      if (rawBody.trim()) {
        try {
          data = JSON.parse(rawBody) as {
            rawText?: string;
            error?: string;
            truncated?: boolean;
          };
        } catch {
          // Keep empty data
        }
      }
      if (!res.ok) {
        throw new Error(
          data.error ||
            (res.status === 504 || res.status === 502
              ? `服务响应超时或中断（HTTP ${res.status}）`
              : `AI 修题请求失败（HTTP ${res.status}）`)
        );
      }
      if (!data.rawText) {
        throw new Error('AI 未返回有效修题结果，请重试。');
      }
      const suggestions = parseRepairQuestionsResponse(data.rawText, questions);
      return {
        suggestions,
        truncated: Boolean(data.truncated),
      };
    } catch (err) {
      if ((err as Error)?.name === 'AbortError' && timedOut && !signal?.aborted) {
        throw new Error('AI 修题请求超时（60秒熔断），请重试该批次。');
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  };

  // Automatic silent retry once on non-user-abort failure
  try {
    return await executeOnce();
  } catch (firstErr) {
    if (signal?.aborted || (firstErr as Error)?.name === 'AbortError') {
      throw firstErr;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 600));
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    return await executeOnce();
  }
}

export function applySuggestionToDraft(
  draft: ParsedDraftQuestion,
  suggestion: RepairedQuestionSuggestion
): ParsedDraftQuestion {
  const hasOpts =
    suggestion.type === 'single' ||
    suggestion.type === 'multiple' ||
    suggestion.type === 'matching';
  return {
    ...draft,
    type: suggestion.type,
    chapterLabel: suggestion.chapterLabel,
    stem: suggestion.stem,
    options: hasOpts ? suggestion.options.map((o) => ({ ...o })) : [],
    subQuestions:
      suggestion.type === 'matching'
        ? suggestion.subQuestions?.map((sq) => ({ ...sq }))
        : undefined,
    correctAnswers: hasOpts ? [...suggestion.correctAnswers] : [],
    answers:
      suggestion.type === 'fill_blank'
        ? suggestion.answers?.map((syns) => [...syns])
        : undefined,
    answerSummary: suggestion.answerSummary,
    explanation: suggestion.explanation,
    keyPoint: suggestion.keyPoint,
    pitfall: suggestion.pitfall,
    aiCompleted: true,
  };
}

/**
 * Applies repairs to a QuestionBank non-destructively:
 * strictly preserves each question's `id`, `order`, `sourceSlide`, and `sourceImage`.
 */
export function applyQuestionRepairsToBank(
  bank: QuestionBank,
  suggestionsById: Record<string, RepairedQuestionSuggestion>
): QuestionBank {
  const chapters = bank.chapters.map((c) => ({ ...c }));
  const chapterByTitle = new Map<string, ChapterInfo>();
  for (const ch of chapters) {
    chapterByTitle.set(ch.title.trim(), ch);
    chapterByTitle.set(ch.shortTitle.trim(), ch);
  }

  const resolveChapter = (label: string, fallbackChapterId: string): ChapterInfo => {
    const clean = label.trim();
    if (clean && chapterByTitle.has(clean)) {
      return chapterByTitle.get(clean)!;
    }
    if (!clean) {
      const existing = chapters.find((c) => c.id === fallbackChapterId);
      if (existing) return existing;
    }
    const idx = chapters.length + 1;
    const finalTitle = clean || '综合练习';
    const created: ChapterInfo = {
      id: makeCopyId(`ch${idx}`),
      number: `第${idx}节`,
      title: finalTitle,
      shortTitle: finalTitle.length > 12 ? `${finalTitle.slice(0, 12)}…` : finalTitle,
      sourceFile: 'AI 核校修订',
    };
    chapters.push(created);
    chapterByTitle.set(finalTitle, created);
    return created;
  };

  const nextQuestions = bank.questions.map((q) => {
    const fix = suggestionsById[q.id];
    if (!fix) return q;

    const targetChapter = resolveChapter(fix.chapterLabel, q.chapterId);
    const isObj = fix.type === 'single' || fix.type === 'multiple';
    const isMatching = fix.type === 'matching';
    const isFill = fix.type === 'fill_blank';

    return {
      ...q,
      type: fix.type,
      chapterId: targetChapter.id,
      chapterLabel: targetChapter.title,
      stem: fix.stem.trim(),
      options:
        isObj || isMatching ? fix.options.map((o) => ({ ...o })) : undefined,
      subQuestions: isMatching
        ? fix.subQuestions?.map((sq) => ({ ...sq }))
        : undefined,
      correctAnswers: isObj || isMatching ? [...fix.correctAnswers] : [],
      answers: isFill
        ? fix.answers?.map((syns) => [...syns])
        : undefined,
      answerSummary: fix.answerSummary.trim(),
      explanation: fix.explanation.trim(),
      keyPoint: fix.keyPoint.trim() || targetChapter.title,
      pitfall: fix.pitfall?.trim() || undefined,
    };
  });

  return {
    ...bank,
    updatedAt: Date.now(),
    chapters,
    questions: nextQuestions,
  };
}

/**
 * Clones a built-in read-only bank into an editable custom copy while preserving
 * question IDs so per-question study progress and bookmarks migrate 1:1.
 */
export function cloneBankAsEditableCopy(
  bank: QuestionBank,
  customName?: string
): QuestionBank {
  const now = Date.now();
  return {
    ...bank,
    id: makeCopyId('bank'),
    name: customName?.trim() || `${bank.name.replace(/（内置）$/, '')}（修复副本）`,
    description: `${bank.description ?? ''} · 已转为可编辑自定义副本`.trim(),
    isBuiltin: false,
    createdAt: now,
    updatedAt: now,
    chapters: bank.chapters.map((c) => ({ ...c })),
    questions: bank.questions.map((q) => ({
      ...q,
      options: q.options ? q.options.map((o) => ({ ...o })) : undefined,
      subQuestions: q.subQuestions
        ? q.subQuestions.map((sq) => ({ ...sq }))
        : undefined,
      correctAnswers: [...q.correctAnswers],
      answers: q.answers ? q.answers.map((syns) => [...syns]) : undefined,
    })),
  };
}

export function saveBankRepairSnapshot(
  bank: QuestionBank,
  repairedCount: number
): void {
  try {
    const snapshot: BankRepairSnapshot = {
      bankId: bank.id,
      bankName: bank.name,
      savedAt: Date.now(),
      repairedCount,
      chapters: bank.chapters.map((c) => ({ ...c })),
      questions: bank.questions.map((q) => ({
        ...q,
        options: q.options ? q.options.map((o) => ({ ...o })) : undefined,
        subQuestions: q.subQuestions
          ? q.subQuestions.map((sq) => ({ ...sq }))
          : undefined,
        correctAnswers: [...q.correctAnswers],
        answers: q.answers ? q.answers.map((syns) => [...syns]) : undefined,
      })),
    };
    window.localStorage.setItem(
      `${REPAIR_SNAPSHOT_PREFIX}${bank.id}`,
      JSON.stringify(snapshot)
    );
  } catch {
    // Ignore storage quota errors silently
  }
}

export function loadBankRepairSnapshot(
  bankId: string | null
): BankRepairSnapshot | null {
  if (!bankId) return null;
  try {
    const raw = window.localStorage.getItem(`${REPAIR_SNAPSHOT_PREFIX}${bankId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BankRepairSnapshot>;
    if (
      parsed &&
      typeof parsed.bankId === 'string' &&
      Array.isArray(parsed.chapters) &&
      Array.isArray(parsed.questions)
    ) {
      return parsed as BankRepairSnapshot;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearBankRepairSnapshot(bankId: string | null): void {
  if (!bankId) return;
  try {
    window.localStorage.removeItem(`${REPAIR_SNAPSHOT_PREFIX}${bankId}`);
  } catch {
    // Ignore
  }
}

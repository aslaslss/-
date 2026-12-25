import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Database,
  Loader2,
  Play,
  RotateCcw,
  Settings,
  Sparkles,
  Square,
  StopCircle,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AiGenerateDifficulty,
  AiTargetedModalSeed,
  AiTargetQuestionType,
  AiProviderConfig,
  ChapterId,
  ParsedDraftQuestion,
  Question,
  QuestionBank,
  UserStudyState,
} from '../types/quiz';
function formatAiChannelSummary(config: AiProviderConfig): string {
  if (config.provider === 'site_free') {
    return `免Key公共池 · ${formatGeminiModelDisplayName(config)}`;
  }
  if (config.provider === 'custom') {
    const model = config.customModel.trim() || '未配置模型';
    return `自定义渠道 · ${model}`;
  }
  return `Google Gemini · ${formatGeminiModelDisplayName(config)}`;
}
import {
  MISSING_GEMINI_KEY_ERROR,
  callGeminiGenerateContent,
  isGeminiProviderMode,
  resolveGeminiExecutionConfig,
} from '../utils/geminiClient';
import { formatGeminiModelDisplayName } from '../utils/chatHelpers';
import { buildTargetedQuizPrompts } from '../utils/aiPrompts';
import {
  appendDraftsToBank,
  buildBankFromDrafts,
  buildTempQuestionsFromDrafts,
  parseAiQuestionsResponse,
} from '../utils/importUtils';
import {
  computeKnowledgeModuleMastery,
  getQuestionTypeLabel,
  isActiveWrongProgress,
} from '../utils/quizLogic';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface AiTargetedQuizModalProps {
  open: boolean;
  seed: AiTargetedModalSeed | null;
  aiConfig: AiProviderConfig;
  activeBank: QuestionBank | null;
  allBanks: QuestionBank[];
  studyState: UserStudyState;
  onClose: () => void;
  onOpenAiSettings: () => void;
  onStartTempPractice: (payload: {
    title: string;
    subtitle: string;
    questions: Question[];
  }) => void;
  onStartMockExam?: (payload: {
    title: string;
    questions: Question[];
  }) => void;
  onAppendToBank: (
    targetBankId: string,
    updatedBank: QuestionBank,
    switchImmediately: boolean
  ) => void;
  onSaveNewBank: (
    createdBank: QuestionBank,
    switchImmediately: boolean
  ) => void;
}

const TARGET_TYPE_OPTIONS: Array<{
  id: AiTargetQuestionType;
  label: string;
}> = [
  { id: 'single', label: '单选题' },
  { id: 'multiple', label: '多选题' },
  { id: 'matching', label: '配伍题(B1)' },
  { id: 'term', label: '名词解释' },
  { id: 'short', label: '简答题' },
  { id: 'case', label: '综合计算' },
];

const COUNT_OPTIONS = [3, 5, 10] as const;

const DIFFICULTY_OPTIONS: Array<{
  id: AiGenerateDifficulty;
  label: string;
  desc: string;
}> = [
  { id: 'basic', label: '基础巩固', desc: '夯实概念与直接因果' },
  { id: 'standard', label: '考试标准', desc: '贴合真题与标准表述' },
  { id: 'advanced', label: '拔高陷阱', desc: '强干扰项与综合推导' },
];

const AI_TAG_SOURCE = 'AI生成 · 靶向出题';

export function AiTargetedQuizModal({
  open,
  seed,
  aiConfig,
  activeBank,
  allBanks,
  studyState,
  onClose,
  onOpenAiSettings,
  onStartTempPractice,
  onStartMockExam,
  onAppendToBank,
  onSaveNewBank,
}: AiTargetedQuizModalProps) {
  useBodyScrollLock(open);
  const [step, setStep] = useState<'config' | 'generating' | 'review'>('config');

  // Config state
  const [useWrongWeak, setUseWrongWeak] = useState(true);
  const [useChapters, setUseChapters] = useState(true);
  const [selectedChapterIds, setSelectedChapterIds] = useState<ChapterId[]>([]);
  const [focusTopic, setFocusTopic] = useState('');
  const [count, setCount] = useState<3 | 5 | 10>(5);
  const [selectedTypes, setSelectedTypes] = useState<AiTargetQuestionType[]>([
    'single',
    'multiple',
  ]);
  const [difficulty, setDifficulty] =
    useState<AiGenerateDifficulty>('standard');

  // Generation & Review state
  const [progressStage, setProgressStage] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<ParsedDraftQuestion[]>([]);
  const [selectedDraftIds, setSelectedDraftIds] = useState<Record<string, boolean>>({});
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);

  // Save-to-bank state (for builtin read-only fallback)
  const [showBuiltinSavePanel, setShowBuiltinSavePanel] = useState(false);
  const [saveTargetMode, setSaveTargetMode] = useState<'new' | 'existing'>('new');
  const [newBankName, setNewBankName] = useState('');
  const [targetCustomBankId, setTargetCustomBankId] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const stageTimersRef = useRef<number[]>([]);

  const chapters = activeBank?.chapters ?? [];
  const allQuestions = activeBank?.questions ?? [];
  const customBanks = useMemo(
    () => allBanks.filter((b) => !b.isBuiltin),
    [allBanks]
  );

  // Active wrong questions & weak modules for reference sampling
  const activeWrongQuestions = useMemo(
    () =>
      allQuestions.filter((q) => {
        const p = studyState.progressById[q.id];
        return Boolean(p && (isActiveWrongProgress(p) || p.wrongCount > 0));
      }),
    [allQuestions, studyState.progressById]
  );

  const masteryOverview = useMemo(
    () => computeKnowledgeModuleMastery(chapters, allQuestions, studyState),
    [chapters, allQuestions, studyState]
  );

  const clearStageTimers = () => {
    stageTimersRef.current.forEach((t) => window.clearTimeout(t));
    stageTimersRef.current = [];
  };

  // Initialize state cleanly whenever modal opens
  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      clearStageTimers();
      return;
    }

    setStep('config');
    setErrorMsg(null);
    setSavedNotice(null);
    setShowBuiltinSavePanel(false);
    setEditingDraftId(null);

    const hasWrong = activeWrongQuestions.length > 0;
    const mode = seed?.sourceMode;
    if (mode === 'wrong_weak') {
      setUseWrongWeak(true);
      setUseChapters(Boolean(seed?.focusChapterId) || !hasWrong);
    } else if (mode === 'chapters') {
      setUseWrongWeak(false);
      setUseChapters(true);
    } else {
      setUseWrongWeak(hasWrong || masteryOverview.weakestTop3.length > 0);
      setUseChapters(true);
    }

    setFocusTopic(seed?.focusTopic ?? '');

    if (seed?.focusChapterId) {
      setSelectedChapterIds([seed.focusChapterId]);
    } else if (chapters.length > 0) {
      setSelectedChapterIds(chapters.slice(0, 3).map((c) => c.id));
    } else {
      setSelectedChapterIds([]);
    }

    if (seed?.entryMode === 'mock_exam') {
      setSelectedTypes(['single', 'multiple']);
    }

    setNewBankName(
      activeBank ? `${activeBank.name} · AI靶向拓展` : 'AI 靶向专项题库'
    );
    setTargetCustomBankId(customBanks[0]?.id ?? '');
    setSaveTargetMode('new');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seed, activeBank?.id]);

  // ESC closes modal when not actively generating
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && step !== 'generating') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, step, onClose]);

  if (!open) return null;

  const toggleType = (type: AiTargetQuestionType) => {
    setSelectedTypes((prev) => {
      if (prev.includes(type)) {
        if (prev.length === 1) return prev;
        return prev.filter((t) => t !== type);
      }
      return [...prev, type];
    });
  };

  const toggleChapter = (id: ChapterId) => {
    setSelectedChapterIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  };

  const buildReferenceContext = (): string => {
    const sections: string[] = [];

    if (focusTopic.trim()) {
      sections.push(`【优先聚焦考点】\n${focusTopic.trim()}`);
    }

    if (useWrongWeak) {
      const topWeakLabels = masteryOverview.weakestTop3.map(
        (m) =>
          `- ${m.label}（掌握度 ${
            m.tier === 'unpracticed' ? '未练' : `${m.masteryScore}%`
          }，错题 ${m.activeWrongCount} 题）`
      );
      if (topWeakLabels.length > 0) {
        sections.push(`【当前最薄弱知识模块】\n${topWeakLabels.join('\n')}`);
      }

      // Sort wrong questions by wrongCount desc and pick up to 6 representative samples
      const rankedWrong = [...activeWrongQuestions]
        .sort((a, b) => {
          const pa = studyState.progressById[a.id];
          const pb = studyState.progressById[b.id];
          const focusBoostA =
            focusTopic &&
            (a.keyPoint.includes(focusTopic) ||
              a.chapterLabel.includes(focusTopic))
              ? 100
              : 0;
          const focusBoostB =
            focusTopic &&
            (b.keyPoint.includes(focusTopic) ||
              b.chapterLabel.includes(focusTopic))
              ? 100
              : 0;
          return (
            focusBoostB +
            (pb?.wrongCount ?? 0) -
            (focusBoostA + (pa?.wrongCount ?? 0))
          );
        })
        .slice(0, 6);

      if (rankedWrong.length > 0) {
        const wrongSampleLines = rankedWrong.map((q, idx) => {
          const wc = studyState.progressById[q.id]?.wrongCount ?? 1;
          return `${idx + 1}. [${q.chapterLabel}｜考点：${q.keyPoint}｜错${wc}次] 题干：${q.stem.slice(
            0,
            150
          )}｜答案：${q.answerSummary.slice(0, 90)}`;
        });
        sections.push(
          `【高频错题参考样本（请围绕其薄弱考点出全新迁移变式题，切勿照抄原题）】\n${wrongSampleLines.join(
            '\n'
          )}`
        );
      }
    }

    if (useChapters && selectedChapterIds.length > 0) {
      const chSet = new Set(selectedChapterIds);
      const chapterTitles = chapters
        .filter((c) => chSet.has(c.id))
        .map((c) => c.title);
      const chapterPool = allQuestions.filter((q) => chSet.has(q.chapterId));
      // Pick up to 8 diverse samples across chosen chapters
      const stepStride = Math.max(1, Math.floor(chapterPool.length / 8));
      const samples: Question[] = [];
      for (let i = 0; i < chapterPool.length && samples.length < 8; i += stepStride) {
        samples.push(chapterPool[i]);
      }

      if (chapterTitles.length > 0) {
        sections.push(`【指定章节范围】\n${chapterTitles.join('、')}`);
      }
      if (samples.length > 0) {
        const sampleLines = samples.map(
          (q, idx) =>
            `${idx + 1}. [${q.chapterLabel}｜${getQuestionTypeLabel(
              q.type
            )}｜考点：${q.keyPoint}] 题干：${q.stem.slice(
              0,
              140
            )}｜答案：${q.answerSummary.slice(0, 80)}`
        );
        sections.push(
          `【题库章节风格参考样题（保持同等专业深度并拓展新考法）】\n${sampleLines.join(
            '\n'
          )}`
        );
      }
    }

    return sections.join('\n\n');
  };

  const canStartGenerate =
    Boolean(activeBank) &&
    selectedTypes.length > 0 &&
    (useWrongWeak || (useChapters && selectedChapterIds.length > 0));

  const handleGenerate = async () => {
    if (!activeBank || !canStartGenerate) return;

    if (aiConfig.provider === 'builtin' && !(aiConfig.geminiApiKey ?? '').trim()) {
      setErrorMsg(MISSING_GEMINI_KEY_ERROR);
      onOpenAiSettings();
      return;
    }

    if (aiConfig.provider === 'custom') {
      if (
        !aiConfig.customBaseUrl.trim() ||
        !aiConfig.customApiKey.trim() ||
        !aiConfig.customModel.trim()
      ) {
        setErrorMsg(
          '当前已选自定义 AI 渠道，但尚未补全接口地址、API Key 或模型名称。请点击右上角「配置模型」。'
        );
        return;
      }
    }

    const contextText = buildReferenceContext();
    if (!contextText.trim()) {
      setErrorMsg('当前题库暂无足够参考素材，请勾选至少一个章节后重试。');
      return;
    }

    setErrorMsg(null);
    setSavedNotice(null);
    setShowBuiltinSavePanel(false);
    setStep('generating');
    setProgressStage('正在整理薄弱考点与题库参考样本…');

    clearStageTimers();
    stageTimersRef.current.push(
      window.setTimeout(() => {
        setProgressStage(
          `正在调用 ${formatAiChannelSummary(aiConfig)} 命制 ${count} 道靶向变式题…`
        );
      }, 900),
      window.setTimeout(() => {
        setProgressStage('模型正在编写解析与易错点提示，请稍候…');
      }, 4500)
    );

    const controller = new AbortController();
    abortRef.current = controller;

    const sourceMode =
      useWrongWeak && useChapters
        ? 'both'
        : useWrongWeak
        ? 'wrong_weak'
        : 'chapters';

    try {
      let rawTextResult = '';

      if (isGeminiProviderMode(aiConfig.provider)) {
        const execCfg = resolveGeminiExecutionConfig(aiConfig);
        const { systemInstruction, userPrompt } = buildTargetedQuizPrompts({
          bankName: activeBank.name,
          count,
          allowedTypes: selectedTypes,
          difficulty,
          contextText,
        });
        const { text } = await callGeminiGenerateContent({
          apiKey: execCfg.apiKey,
          model: execCfg.model,
          preferProxy: execCfg.preferProxy,
          useSiteFree: execCfg.useSiteFree,
          systemInstruction,
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.45,
            maxOutputTokens: 32768,
            responseMimeType: 'application/json',
          },
          signal: controller.signal,
          timeoutMs: 120_000,
        });
        rawTextResult = text;
      } else {
        const resp = await fetch('/api/generate-questions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: aiConfig.provider,
            customConfig: {
              baseUrl: aiConfig.customBaseUrl.trim(),
              apiKey: aiConfig.customApiKey.trim(),
              model: aiConfig.customModel.trim(),
            },
            bankName: activeBank.name,
            sourceMode,
            count,
            allowedTypes: selectedTypes,
            difficulty,
            contextText,
          }),
          signal: controller.signal,
        });

        const data = (await resp.json().catch(() => ({}))) as {
          rawText?: string;
          error?: string;
        };

        if (!resp.ok) {
          throw new Error(data.error || `AI 出题请求失败（HTTP ${resp.status}）`);
        }
        rawTextResult = data.rawText ?? '';
      }

      setProgressStage('正在清洗与校验结构化题目 JSON…');
      const parsed = parseAiQuestionsResponse(rawTextResult);
      if (parsed.length === 0) {
        throw new Error('AI 未返回有效题目条目，请调整配置或点击重试。');
      }

      const initSelection: Record<string, boolean> = {};
      for (const d of parsed) {
        initSelection[d.id] = true;
      }
      setDrafts(parsed);
      setSelectedDraftIds(initSelection);
      setStep('review');
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setStep('config');
        setErrorMsg('已停止生成，可调整配置后重新开始。');
      } else {
        setStep('config');
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'AI 靶向出题失败，请检查模型配置后重试。'
        );
      }
    } finally {
      clearStageTimers();
      abortRef.current = null;
    }
  };

  const handleStopGenerate = () => {
    abortRef.current?.abort();
  };

  const selectedDrafts = drafts.filter((d) => selectedDraftIds[d.id]);
  const allSelected =
    drafts.length > 0 && selectedDrafts.length === drafts.length;

  const toggleAllDrafts = () => {
    const next: Record<string, boolean> = {};
    for (const d of drafts) {
      next[d.id] = !allSelected;
    }
    setSelectedDraftIds(next);
  };

  const updateDraftField = <K extends keyof ParsedDraftQuestion>(
    id: string,
    field: K,
    value: ParsedDraftQuestion[K]
  ) => {
    setDrafts((prev) =>
      prev.map((d) => (d.id === id ? { ...d, [field]: value } : d))
    );
  };

  const removeDraft = (id: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== id));
    setSelectedDraftIds((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const handleLaunchTempPractice = () => {
    if (selectedDrafts.length === 0) return;
    const tempQuestions = buildTempQuestionsFromDrafts(
      selectedDrafts,
      AI_TAG_SOURCE
    );
    const label = focusTopic.trim()
      ? `${focusTopic.trim()} · AI靶向变式`
      : `${activeBank?.name ?? '当前题库'} · AI靶向专项`;
    onStartTempPractice({
      title: label,
      subtitle: `临时 AI 靶向练习（共 ${tempQuestions.length} 题 · 不写入原题库）`,
      questions: tempQuestions,
    });
    onClose();
  };

  const handleLaunchMockExam = () => {
    if (!onStartMockExam || selectedDrafts.length === 0) return;
    const tempQuestions = buildTempQuestionsFromDrafts(
      selectedDrafts,
      AI_TAG_SOURCE
    );
    const label = focusTopic.trim()
      ? `${focusTopic.trim()} · AI 模拟卷`
      : `${activeBank?.name ?? '当前题库'} · AI 模拟卷（${tempQuestions.length}题）`;
    onStartMockExam({
      title: label,
      questions: tempQuestions,
    });
    onClose();
  };

  const handleClickSaveToBank = () => {
    if (!activeBank || selectedDrafts.length === 0) return;

    // Active bank is custom: append directly with AI生成 tag
    if (!activeBank.isBuiltin) {
      const updated = appendDraftsToBank(
        activeBank,
        selectedDrafts,
        AI_TAG_SOURCE
      );
      onAppendToBank(activeBank.id, updated, false);
      setSavedNotice(
        `已成功将 ${selectedDrafts.length} 道题目（标记「${AI_TAG_SOURCE}」）存入「${activeBank.name}」！`
      );
      return;
    }

    // Active bank is read-only builtin: prompt saving as new custom bank (or appending to an existing custom bank)
    setShowBuiltinSavePanel(true);
  };

  const handleConfirmBuiltinFallbackSave = (switchImmediately: boolean) => {
    if (selectedDrafts.length === 0) return;
    if (saveTargetMode === 'existing' && targetCustomBankId) {
      const target = customBanks.find((b) => b.id === targetCustomBankId);
      if (target) {
        const updated = appendDraftsToBank(target, selectedDrafts, AI_TAG_SOURCE);
        onAppendToBank(target.id, updated, switchImmediately);
        setShowBuiltinSavePanel(false);
        setSavedNotice(
          `已存入自定义题库「${target.name}」（新增 ${selectedDrafts.length} 题）`
        );
        if (switchImmediately) onClose();
        return;
      }
    }

    const created = buildBankFromDrafts(
      newBankName.trim() ||
        `${activeBank?.name ?? '医学题库'} · AI靶向拓展`,
      selectedDrafts,
      `基于「${activeBank?.name ?? '当前题库'}」错题与薄弱考点生成的 AI 靶向题集`,
      AI_TAG_SOURCE
    );
    onSaveNewBank(created, switchImmediately);
    setShowBuiltinSavePanel(false);
    setSavedNotice(`已创建自定义题库「${created.name}」（共 ${created.questions.length} 题）`);
    if (switchImmediately) onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="AI 靶向出题"
      className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-5 bg-black/50 backdrop-blur-[2px] touch-none"
      onClick={(e) => {
        if (e.target === e.currentTarget && step !== 'generating') {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] bg-surface border border-line rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-3 shrink-0 touch-none">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-soft border border-brand-border flex items-center justify-center shrink-0">
              <Sparkles
                className="w-4 h-4 text-brand-text"
                aria-hidden="true"
              />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-ink truncate">
                AI 靶向出题
              </h2>
              <p className="text-xs text-ink-3 truncate">
                当前通道：{formatAiChannelSummary(aiConfig)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenAiSettings}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-ink-2 hover:text-ink bg-elevated hover:bg-subtle border border-line rounded-lg transition-colors cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" aria-hidden="true" />
              配置模型
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={step === 'generating'}
              aria-label="关闭弹窗"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-ink-3 hover:text-ink hover:bg-subtle disabled:opacity-40 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain p-5 space-y-5">
          {errorMsg && (
            <div className="flex items-start gap-2.5 p-3.5 bg-err-bg border border-err-border rounded-xl text-xs text-err-text">
              <AlertCircle
                className="w-4 h-4 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="flex-1 space-y-1.5">
                <p className="font-medium leading-relaxed">{errorMsg}</p>
              </div>
            </div>
          )}

          {savedNotice && (
            <div className="flex items-center gap-2 p-3 bg-ok-bg border border-ok-border rounded-xl text-xs font-medium text-ok-text">
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{savedNotice}</span>
            </div>
          )}

          {/* STEP 1: CONFIGURATION */}
          {step === 'config' && (
            <div className="space-y-5">
              {/* Source Basis */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-ink">
                  1. 选择出题依据（支持单选或组合）
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setUseWrongWeak((v) => !v)}
                    aria-pressed={useWrongWeak}
                    className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer space-y-1 ${
                      useWrongWeak
                        ? 'bg-brand-soft border-brand-border'
                        : 'bg-elevated border-line hover:border-brand-border/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">
                        基于高频错题与薄弱考点
                      </span>
                      {useWrongWeak ? (
                        <CheckSquare
                          className="w-4 h-4 text-brand-text shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <Square
                          className="w-4 h-4 text-ink-3 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <p className="text-[11px] text-ink-3 leading-relaxed tabular-nums">
                      自动抽取当前 {activeWrongQuestions.length} 道错题及 Top 3
                      薄弱模块作为迁移变式参考
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setUseChapters((v) => !v)}
                    aria-pressed={useChapters}
                    className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer space-y-1 ${
                      useChapters
                        ? 'bg-brand-soft border-brand-border'
                        : 'bg-elevated border-line hover:border-brand-border/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">
                        基于题库指定章节 / 知识点
                      </span>
                      {useChapters ? (
                        <CheckSquare
                          className="w-4 h-4 text-brand-text shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <Square
                          className="w-4 h-4 text-ink-3 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <p className="text-[11px] text-ink-3 leading-relaxed tabular-nums">
                      抽样现有章节真题风格，已选 {selectedChapterIds.length}/
                      {chapters.length} 个章节
                    </p>
                  </button>
                </div>

                {/* Optional Focus Topic Field */}
                <div className="pt-1">
                  <label
                    htmlFor="ai-targeted-focus-topic"
                    className="block text-[11px] font-medium text-ink-3 mb-1"
                  >
                    额外聚焦考点（可选，留空则由所选依据自动提炼）
                  </label>
                  <input
                    id="ai-targeted-focus-topic"
                    type="text"
                    value={focusTopic}
                    onChange={(e) => setFocusTopic(e.target.value)}
                    placeholder="例如：药物半衰期计算、鉴别诊断要点、抗菌谱对比…"
                    className="w-full h-9 px-3 text-xs text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                  />
                </div>

                {/* Chapter Chips when chapter basis is enabled */}
                {useChapters && chapters.length > 0 && (
                  <div className="p-3 bg-elevated border border-line rounded-xl space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-ink-2">
                        选择参考章节
                      </span>
                      <div className="flex items-center gap-2 text-[11px]">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedChapterIds(chapters.map((c) => c.id))
                          }
                          className="text-brand-text hover:underline cursor-pointer"
                        >
                          全选
                        </button>
                        <span className="text-line">|</span>
                        <button
                          type="button"
                          onClick={() => setSelectedChapterIds([])}
                          className="text-ink-3 hover:text-ink cursor-pointer"
                        >
                          清空
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-28 min-h-0 overflow-y-auto overscroll-y-contain">
                      {chapters.map((ch) => {
                        const active = selectedChapterIds.includes(ch.id);
                        return (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={() => toggleChapter(ch.id)}
                            className={`px-2.5 py-1 text-xs rounded-lg border transition-colors cursor-pointer ${
                              active
                                ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                                : 'bg-surface border-line text-ink-2 hover:text-ink'
                            }`}
                          >
                            {ch.shortTitle || ch.title}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Count & Difficulty Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-ink">2. 出题数量</p>
                  <div className="grid grid-cols-3 gap-2">
                    {COUNT_OPTIONS.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setCount(n)}
                        className={`h-9 text-xs font-semibold rounded-lg border transition-colors cursor-pointer tabular-nums ${
                          count === n
                            ? 'bg-brand text-white border-brand shadow-xs'
                            : 'bg-elevated border-line text-ink-2 hover:text-ink'
                        }`}
                      >
                        {n} 题
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold text-ink">3. 难度倾向</p>
                  <div className="grid grid-cols-3 gap-2">
                    {DIFFICULTY_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDifficulty(opt.id)}
                        title={opt.desc}
                        className={`h-9 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                          difficulty === opt.id
                            ? 'bg-brand text-white border-brand shadow-xs'
                            : 'bg-elevated border-line text-ink-2 hover:text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Target Question Types (6 types incl. B1 matching) */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-ink">
                  4. 目标题型（可多选，至少保留 1 项）
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {TARGET_TYPE_OPTIONS.map((t) => {
                    const active = selectedTypes.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => toggleType(t.id)}
                        aria-pressed={active}
                        className={`h-9 px-2.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                            : 'bg-elevated border-line text-ink-2 hover:text-ink'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: GENERATING */}
          {step === 'generating' && (
            <div className="py-12 flex flex-col items-center justify-center text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-brand-soft border border-brand-border flex items-center justify-center">
                <Loader2
                  className="w-6 h-6 text-brand-text animate-spin"
                  aria-hidden="true"
                />
              </div>
              <div className="space-y-1.5 max-w-md">
                <p className="text-sm font-semibold text-ink">
                  {progressStage || '正在生成靶向巩固题…'}
                </p>
                <p className="text-xs text-ink-3">
                  已按严格 JSON 结构规范请求模型，生成后可逐题审核与微调，再决定临时练习或入库。
                </p>
              </div>
              <div className="w-60 h-1.5 bg-subtle rounded-full overflow-hidden">
                <div className="h-full w-2/3 bg-brand rounded-full animate-pulse" />
              </div>
              <button
                type="button"
                onClick={handleStopGenerate}
                className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium text-err-text bg-err-bg border border-err-border hover:opacity-90 rounded-lg transition-opacity cursor-pointer"
              >
                <StopCircle className="w-4 h-4" aria-hidden="true" />
                停止生成
              </button>
            </div>
          )}

          {/* STEP 3: PREVIEW & REVIEW */}
          {step === 'review' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-line-soft">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={toggleAllDrafts}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink hover:text-brand-text cursor-pointer"
                  >
                    {allSelected ? (
                      <CheckSquare
                        className="w-4 h-4 text-brand-text"
                        aria-hidden="true"
                      />
                    ) : (
                      <Square
                        className="w-4 h-4 text-ink-3"
                        aria-hidden="true"
                      />
                    )}
                    全选（已选 {selectedDrafts.length}/{drafts.length} 题）
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStep('config')}
                    className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 bg-elevated border border-line hover:bg-subtle rounded-lg cursor-pointer"
                  >
                    调整参数
                  </button>
                  <button
                    type="button"
                    onClick={handleGenerate}
                    className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    重新生成
                  </button>
                </div>
              </div>

              {drafts.length === 0 ? (
                <div className="py-10 text-center text-xs text-ink-3">
                  当前预览列表已清空，可点击「重新生成」获取新题目。
                </div>
              ) : (
                <div className="space-y-3">
                  {drafts.map((d, idx) => {
                    const checked = Boolean(selectedDraftIds[d.id]);
                    const isEditing = editingDraftId === d.id;
                    return (
                      <div
                        key={d.id}
                        className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                          checked
                            ? 'bg-elevated border-brand-border/70'
                            : 'bg-surface border-line opacity-65'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedDraftIds((prev) => ({
                                ...prev,
                                [d.id]: !prev[d.id],
                              }))
                            }
                            className="flex items-start gap-2 text-left min-w-0 flex-1 cursor-pointer"
                          >
                            {checked ? (
                              <CheckSquare
                                className="w-4 h-4 text-brand-text shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                            ) : (
                              <Square
                                className="w-4 h-4 text-ink-3 shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                            )}
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ink-3">
                                <span className="font-mono font-semibold text-brand-text">
                                  #{idx + 1}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-surface border border-line text-ink-2 font-medium">
                                  {getQuestionTypeLabel(d.type)}
                                </span>
                                <span>{d.chapterLabel}</span>
                                <span>·</span>
                                <span className="text-brand-text">
                                  考点：{d.keyPoint}
                                </span>
                              </div>
                              <p className="text-xs sm:text-sm font-semibold text-ink leading-relaxed whitespace-pre-line">
                                {d.stem}
                              </p>
                            </div>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setEditingDraftId(isEditing ? null : d.id)
                              }
                              className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium text-ink-2 hover:text-ink bg-surface border border-line rounded-md cursor-pointer"
                            >
                              {isEditing ? '收起' : '编辑'}
                              {isEditing ? (
                                <ChevronUp className="w-3 h-3" />
                              ) : (
                                <ChevronDown className="w-3 h-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => removeDraft(d.id)}
                              aria-label="删除此题"
                              className="w-7 h-7 rounded-md flex items-center justify-center text-ink-3 hover:text-err-text hover:bg-err-bg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {!isEditing && (
                          <div className="pl-6 space-y-1.5 text-xs">
                            {d.options.length > 0 && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-ink-2">
                                {d.options.map((opt) => {
                                  const isAns =
                                    d.type !== 'matching' &&
                                    d.correctAnswers.includes(opt.key);
                                  return (
                                    <div
                                      key={opt.key}
                                      className={`px-2.5 py-1 rounded-md border ${
                                        isAns
                                          ? 'bg-ok-bg border-ok-border text-ok-text font-medium'
                                          : 'bg-surface border-line-soft'
                                      }`}
                                    >
                                      <span className="font-mono font-semibold mr-1.5">
                                        {opt.key}.
                                      </span>
                                      {opt.text}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                            {d.type === 'matching' && d.subQuestions && d.subQuestions.length > 0 && (
                              <div className="space-y-1 pt-0.5">
                                {d.subQuestions.map((sq, sqIdx) => (
                                  <div
                                    key={sq.id || sqIdx}
                                    className="flex items-start justify-between gap-2 px-2.5 py-1 rounded-md bg-surface border border-line-soft text-ink-2"
                                  >
                                    <span className="leading-relaxed">
                                      <span className="font-mono font-semibold text-brand-text mr-1">
                                        ({sqIdx + 1})
                                      </span>
                                      {sq.stem}
                                    </span>
                                    <span className="font-mono font-semibold text-ok-text shrink-0">
                                      {sq.answer}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                            <p className="text-ink-2">
                              <strong className="text-ink">参考答案：</strong>
                              <span className="text-brand-text font-medium">
                                {d.answerSummary}
                              </span>
                            </p>
                            {d.explanation && (
                              <p className="text-ink-3 leading-relaxed whitespace-pre-line">
                                <strong className="text-ink-2">解析：</strong>
                                {d.explanation}
                              </p>
                            )}
                          </div>
                        )}

                        {isEditing && (
                          <div className="pl-6 pt-2 border-t border-line-soft space-y-2.5 text-xs">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[11px] text-ink-3 mb-1">
                                  所属章节
                                </label>
                                <input
                                  type="text"
                                  value={d.chapterLabel}
                                  onChange={(e) =>
                                    updateDraftField(
                                      d.id,
                                      'chapterLabel',
                                      e.target.value
                                    )
                                  }
                                  className="w-full h-8 px-2.5 bg-surface border border-line rounded-lg text-ink focus:outline-none focus:border-brand"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] text-ink-3 mb-1">
                                  核心考点
                                </label>
                                <input
                                  type="text"
                                  value={d.keyPoint}
                                  onChange={(e) =>
                                    updateDraftField(
                                      d.id,
                                      'keyPoint',
                                      e.target.value
                                    )
                                  }
                                  className="w-full h-8 px-2.5 bg-surface border border-line rounded-lg text-ink focus:outline-none focus:border-brand"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[11px] text-ink-3 mb-1">
                                题干内容
                              </label>
                              <textarea
                                rows={2}
                                value={d.stem}
                                onChange={(e) =>
                                  updateDraftField(d.id, 'stem', e.target.value)
                                }
                                className="w-full p-2.5 bg-surface border border-line rounded-lg text-ink focus:outline-none focus:border-brand"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] text-ink-3 mb-1">
                                标准答案摘要
                              </label>
                              <input
                                type="text"
                                value={d.answerSummary}
                                onChange={(e) =>
                                  updateDraftField(
                                    d.id,
                                    'answerSummary',
                                    e.target.value
                                  )
                                }
                                className="w-full h-8 px-2.5 bg-surface border border-line rounded-lg text-ink focus:outline-none focus:border-brand"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] text-ink-3 mb-1">
                                详细解析
                              </label>
                              <textarea
                                rows={3}
                                value={d.explanation}
                                onChange={(e) =>
                                  updateDraftField(
                                    d.id,
                                    'explanation',
                                    e.target.value
                                  )
                                }
                                className="w-full p-2.5 bg-surface border border-line rounded-lg text-ink focus:outline-none focus:border-brand"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Read-only Builtin Bank Save Fallback Panel */}
              {showBuiltinSavePanel && activeBank?.isBuiltin && (
                <div className="p-4 bg-brand-soft/60 border border-brand-border rounded-xl space-y-3">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-ink">
                      当前为只读内置示例题库，请选择保存方式：
                    </p>
                    <p className="text-[11px] text-ink-3">
                      已自动为新题打上「{AI_TAG_SOURCE}」来源标记，不会改动内置题库内容。
                    </p>
                  </div>

                  {customBanks.length > 0 && (
                    <div className="inline-flex items-center gap-1 p-1 bg-surface border border-line rounded-lg">
                      <button
                        type="button"
                        onClick={() => setSaveTargetMode('new')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                          saveTargetMode === 'new'
                            ? 'bg-brand text-white'
                            : 'text-ink-2 hover:text-ink'
                        }`}
                      >
                        另存为新自定义题库
                      </button>
                      <button
                        type="button"
                        onClick={() => setSaveTargetMode('existing')}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                          saveTargetMode === 'existing'
                            ? 'bg-brand text-white'
                            : 'text-ink-2 hover:text-ink'
                        }`}
                      >
                        追加到已有自定义题库
                      </button>
                    </div>
                  )}

                  {saveTargetMode === 'new' || customBanks.length === 0 ? (
                    <input
                      type="text"
                      value={newBankName}
                      onChange={(e) => setNewBankName(e.target.value)}
                      placeholder="输入新自定义题库名称"
                      className="w-full h-9 px-3 text-xs bg-surface border border-line rounded-lg text-ink focus:outline-none focus:border-brand"
                    />
                  ) : (
                    <select
                      value={targetCustomBankId}
                      onChange={(e) => setTargetCustomBankId(e.target.value)}
                      className="w-full h-9 px-3 text-xs bg-surface border border-line rounded-lg text-ink focus:outline-none focus:border-brand cursor-pointer"
                    >
                      {customBanks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}（现有 {b.questions.length} 题）
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowBuiltinSavePanel(false)}
                      className="h-8 px-3 text-xs font-medium text-ink-2 bg-surface border border-line rounded-lg cursor-pointer"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirmBuiltinFallbackSave(false)}
                      className="h-8 px-3 text-xs font-medium text-brand-text bg-surface border border-brand-border hover:bg-brand-soft rounded-lg cursor-pointer"
                    >
                      仅保存
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirmBuiltinFallbackSave(true)}
                      className="h-8 px-3.5 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
                    >
                      保存并切换练习
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-line bg-elevated/60 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          {step === 'config' ? (
            <>
              <span className="text-xs text-ink-3">
                点击生成后才会发起请求，支持随时中止
              </span>
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-3.5 text-xs font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={!canStartGenerate}
                  onClick={handleGenerate}
                  className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  开始 AI 靶向出题（{count} 题）
                </button>
              </div>
            </>
          ) : step === 'generating' ? (
            <div className="w-full flex items-center justify-between text-xs text-ink-3">
              <span>正在使用 {formatAiChannelSummary(aiConfig)}</span>
              <span>请勿关闭当前页面</span>
            </div>
          ) : (
            <div
              className={`w-full grid grid-cols-1 gap-2.5 ${
                onStartMockExam ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
              }`}
            >
              {onStartMockExam && seed?.entryMode === 'mock_exam' ? (
                <>
                  <button
                    type="button"
                    disabled={selectedDrafts.length === 0}
                    onClick={handleLaunchMockExam}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 text-xs sm:text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                  >
                    <ClipboardCheck
                      className="w-4 h-4 shrink-0"
                      aria-hidden="true"
                    />
                    作为模拟卷开考（{selectedDrafts.length} 题）
                  </button>

                  <button
                    type="button"
                    disabled={selectedDrafts.length === 0}
                    onClick={handleClickSaveToBank}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 text-xs sm:text-sm font-semibold text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg transition-opacity disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                  >
                    <Database className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {activeBank?.isBuiltin
                      ? `存为自定义题库（${selectedDrafts.length} 题）`
                      : `存入当前题库（${selectedDrafts.length} 题）`}
                  </button>

                  <button
                    type="button"
                    disabled={selectedDrafts.length === 0}
                    onClick={handleLaunchTempPractice}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 text-xs sm:text-sm font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-4 h-4 shrink-0" aria-hidden="true" />
                    改为专项练习
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={selectedDrafts.length === 0}
                    onClick={handleLaunchTempPractice}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 text-xs sm:text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-4 h-4 shrink-0" aria-hidden="true" />
                    立即专项练习（{selectedDrafts.length} 题）
                  </button>

                  {onStartMockExam && (
                    <button
                      type="button"
                      disabled={selectedDrafts.length === 0}
                      onClick={handleLaunchMockExam}
                      className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 text-xs sm:text-sm font-semibold text-brand-text bg-surface border border-brand-border hover:bg-brand-soft rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                    >
                      <ClipboardCheck
                        className="w-4 h-4 shrink-0"
                        aria-hidden="true"
                      />
                      作为模拟卷开考
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={selectedDrafts.length === 0}
                    onClick={handleClickSaveToBank}
                    className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 text-xs sm:text-sm font-semibold text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg transition-opacity disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                  >
                    <Database className="w-4 h-4 shrink-0" aria-hidden="true" />
                    {activeBank?.isBuiltin
                      ? `存为自定义题库（${selectedDrafts.length} 题）`
                      : `存入当前题库（${selectedDrafts.length} 题）`}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

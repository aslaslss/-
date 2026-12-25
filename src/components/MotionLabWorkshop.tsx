import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Code2,
  Download,
  Layers,
  Play,
  RotateCcw,
  Save,
  Settings2,
  Sparkles,
  Undo2,
  Upload,
} from 'lucide-react';
import type { AiProviderConfig } from '../types/quiz';
import type { WrongReactionStyle } from '../types/companion';
import {
  MISSING_GEMINI_KEY_ERROR,
  callGeminiGenerateContent,
  isGeminiProviderMode,
  resolveGeminiExecutionConfig,
} from '../utils/geminiClient';
import { formatGeminiModelDisplayName } from '../utils/chatHelpers';
import { buildMotionScriptPrompts } from '../utils/aiPrompts';
import {
  BUILTIN_MOTION_PROMPTS,
  BUILTIN_MOTION_SCRIPTS,
  BUILTIN_MOTION_STAGES,
  MOTION_LAZY_REFINE_TAGS,
  MOTION_QUICK_EMOTION_OPTIONS,
  MOTION_QUICK_HAND_OPTIONS,
  MOTION_QUICK_PROP_OPTIONS,
  MOTION_QUICK_SYMBOL_OPTIONS,
  MOTION_SCRIPTS_UPDATED_EVENT,
  cloneStoryboardStages,
  compileAndValidateMotionScript,
  compileStagesToCtxCode,
  exportAllCustomMotionScriptsJson,
  getMotionMacroSnippetsForMode,
  getMotionPromptQuickTagsForMode,
  getMotionSlotScript,
  getStagePreviewProgress,
  importAllCustomMotionScriptsJson,
  loadCustomMotionScripts,
  makeMotionSlotKey,
  resetCustomMotionScript,
  saveCustomMotionScript,
  stripMarkdownCodeFences,
  toggleRefinePromptTag,
  type ManualPoseOverride,
  type MotionDisplayMode,
  type MotionStoryboardStage,
  type MotionTemplateId,
  type MotionTriggerType,
} from '../utils/motionScriptRuntime';
import { PosePickerPanel } from './PosePickerPanel';
import { MotionApiDrawer } from './MotionApiDrawer';
import { MotionStoryboardBuilder } from './MotionStoryboardBuilder';

export interface MotionLabWorkshopProps {
  /** Active display morphology controlling which Motion Lab features are exposed */
  displayMode?: MotionDisplayMode;
  /** Currently bound personality template on the edited character */
  characterTemplate: WrongReactionStyle;
  /** Update the character's bound personality template */
  onChangeCharacterTemplate: (style: WrongReactionStyle) => void;
  /** Current app-wide AI channel & model config */
  aiConfig: AiProviderConfig;
  /** Opens the existing AI channel & model settings modal/panel */
  onOpenAiSettings: () => void;
  /** External runtime error reported by the live preview canvas circuit breaker */
  runtimeError: string | null;
  /** Clear runtime error when user edits or retries */
  onClearRuntimeError: () => void;
  /** Immediately preview a compiled script on the modal preview canvas without forcing save */
  onPreviewScript: (
    templateId: MotionTemplateId,
    trigger: MotionTriggerType,
    code: string
  ) => void;
  /** Save and play on both modal preview canvas and main floating companion */
  onApplyAndPlay: (
    templateId: MotionTemplateId,
    trigger: MotionTriggerType,
    code: string
  ) => void;
  /** Freeze and preview a script at a specific progress (0 ~ 1) when editing storyboard stages */
  onScrubPreviewScript?: (
    templateId: MotionTemplateId,
    trigger: MotionTriggerType,
    code: string,
    targetProgress: number
  ) => void;
  /** Current timeline progress (0 ~ 1) from parent modal for stage highlight */
  activeTimelineProgress?: number | null;
  /** Live pose picker state synced with the left sticky preview canvas */
  manualPose: ManualPoseOverride;
  onChangeManualPose: (next: ManualPoseOverride) => void;
  onResetManualPose: () => void;
  /** Syncs active slot & draft code up to the parent modal for timeline scrubbing */
  onActiveDraftChange?: (info: {
    templateId: MotionTemplateId;
    trigger: MotionTriggerType;
    code: string;
  }) => void;
  /** Notifies parent modal when floating API drawer is open so Escape doesn't close modal */
  onApiDrawerOpenChange?: (open: boolean) => void;
}

const TEMPLATE_ITEMS: Array<{
  id: MotionTemplateId;
  label: string;
  brief: string;
}> = [
  { id: 'laugh', label: '捧腹嘲笑', brief: '捂嘴爆笑 / 拍桌欢呼' },
  { id: 'comfort', label: '温柔安慰', brief: '双手轻合 / 轻挥鼓励' },
  { id: 'tsundere', label: '傲娇嗔怪', brief: '抱胸偷瞄 / 额角青筋' },
  { id: 'strict', label: '冷峻审视', brief: '单手认可 / 冷汗摇头' },
  { id: 'auto', label: '按人设自动', brief: '独立 auto 槽位 / 默认随人设' },
];

const BUILTIN_MODEL_LABELS: Record<string, string> = {
  'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
  'gemini-4-helium': 'Gemini 4 Helium',
  'gemini-2.5-pro': 'Gemini 2.5 Pro',
  'gemini-3.1-flash-lite': 'Gemini 3.1 Flash Lite',
};

export function MotionLabWorkshop({
  displayMode = 'live2d',
  characterTemplate,
  onChangeCharacterTemplate,
  aiConfig,
  onOpenAiSettings,
  runtimeError,
  onClearRuntimeError,
  onPreviewScript,
  onApplyAndPlay,
  onScrubPreviewScript,
  activeTimelineProgress = null,
  manualPose,
  onChangeManualPose,
  onResetManualPose,
  onActiveDraftChange,
  onApiDrawerOpenChange,
}: MotionLabWorkshopProps) {
  const displayModeLabel =
    displayMode === 'paper2d'
      ? '2D 纸片人'
      : displayMode === 'live2d'
        ? 'Live2D 看板娘'
        : '3D 模型';
  const promptQuickTags = useMemo(
    () => getMotionPromptQuickTagsForMode(displayMode),
    [displayMode]
  );
  const macroSnippets = useMemo(
    () => getMotionMacroSnippetsForMode(displayMode),
    [displayMode]
  );
  const [selectedTemplate, setSelectedTemplate] = useState<MotionTemplateId>(
    characterTemplate || 'auto'
  );
  const [selectedTrigger, setSelectedTrigger] =
    useState<MotionTriggerType>('correct');
  const [storeRev, setStoreRev] = useState(0);

  const slotEntry = useMemo(
    () => getMotionSlotScript(selectedTemplate, selectedTrigger),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedTemplate, selectedTrigger, storeRev]
  );

  const [editorMode, setEditorMode] = useState<'storyboard' | 'code'>(
    'storyboard'
  );
  const [promptDraft, setPromptDraft] = useState(slotEntry.prompt);
  const [codeDraft, setCodeDraft] = useState(slotEntry.code);
  const [stagesDraft, setStagesDraft] = useState<MotionStoryboardStage[]>(
    slotEntry.stages
  );
  const [stagesTouched, setStagesTouched] = useState(false);
  const [refineMode, setRefineMode] = useState(false);
  const [showApiDrawer, setShowApiDrawer] = useState(false);

  const [compileError, setCompileError] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  // Live Dry-Run check as user edits so the bottom status pill is always accurate & helpful
  const liveValidation = useMemo(() => {
    return compileAndValidateMotionScript(codeDraft);
  }, [codeDraft]);

  // One-step undo snapshot before last AI generation (per slot)
  const [aiUndoSnapshot, setAiUndoSnapshot] = useState<{
    slotKey: string;
    code: string;
    prompt: string;
  } | null>(null);

  const codeTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const currentSlotKey = `${selectedTemplate}_${selectedTrigger}`;

  // Keep selectedTemplate synced when character's template changes externally
  useEffect(() => {
    setSelectedTemplate(characterTemplate || 'auto');
  }, [characterTemplate]);

  // Listen for external store updates (e.g., JSON import or reset)
  useEffect(() => {
    const onUpdated = () => setStoreRev((v) => v + 1);
    window.addEventListener(MOTION_SCRIPTS_UPDATED_EVENT, onUpdated);
    return () => {
      window.removeEventListener(MOTION_SCRIPTS_UPDATED_EVENT, onUpdated);
    };
  }, []);

  // Load slot content when switching template/trigger or store revision
  useEffect(() => {
    const entry = getMotionSlotScript(selectedTemplate, selectedTrigger);
    setPromptDraft(entry.prompt);
    setCodeDraft(entry.code);
    setStagesDraft(entry.stages);
    setStagesTouched(false);
    setCompileError(null);
    setAiError(null);
    onClearRuntimeError();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTemplate, selectedTrigger, storeRev]);

  // Sync active draft & slot up to parent modal for frame-accurate timeline scrubbing
  useEffect(() => {
    onActiveDraftChange?.({
      templateId: selectedTemplate,
      trigger: selectedTrigger,
      code: codeDraft,
    });
  }, [selectedTemplate, selectedTrigger, codeDraft, onActiveDraftChange]);

  // Keep parent modal informed of API drawer open state
  useEffect(() => {
    onApiDrawerOpenChange?.(showApiDrawer);
  }, [showApiDrawer, onApiDrawerOpenChange]);

  useEffect(() => {
    return () => {
      onApiDrawerOpenChange?.(false);
      abortRef.current?.abort();
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const flashNotice = (msg: string) => {
    setStatusNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setStatusNotice(null);
      noticeTimerRef.current = null;
    }, 3400);
  };

  const customSlotCount = useMemo(() => {
    return Object.keys(loadCustomMotionScripts()).length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeRev]);

  const activeAiChannelLabel = useMemo(() => {
    if (aiConfig.provider === 'site_free') {
      return `免Key公共池 · ${formatGeminiModelDisplayName(aiConfig)}`;
    }
    if (aiConfig.provider === 'custom') {
      const m = aiConfig.customModel.trim() || '未填模型';
      return `自定义渠道 · ${m}`;
    }
    return `Google Gemini · ${
      formatGeminiModelDisplayName(aiConfig) ||
      BUILTIN_MODEL_LABELS[aiConfig.builtinModel] ||
      aiConfig.builtinModel
    }`;
  }, [aiConfig]);

  const isDirty =
    codeDraft.trim() !== slotEntry.code.trim() ||
    promptDraft.trim() !== slotEntry.prompt.trim();

  const handleSelectTemplate = (tpl: MotionTemplateId) => {
    setSelectedTemplate(tpl);
    onChangeCharacterTemplate(tpl);
  };

  const handleAppendQuickTag = (appendText: string) => {
    setPromptDraft((prev: string) => {
      const trimmed = prev.trim();
      if (!trimmed) return appendText;
      if (trimmed.includes(appendText)) return prev;
      return `${trimmed}\n- ${appendText}`;
    });
  };

  const handleToggleLazyRefineTag = (appendText: string) => {
    setRefineMode(true);
    setPromptDraft((prev: string) => {
      const { nextPrompt } = toggleRefinePromptTag(prev, appendText);
      return nextPrompt;
    });
  };

  const handleInsertApiSnippet = (snippet: string, noticeText?: string) => {
    const ta = codeTextareaRef.current;
    if (!ta) {
      const next = `${codeDraft}\n${snippet}`;
      setCodeDraft(next);
      const check = compileAndValidateMotionScript(next);
      if (check.ok) {
        onPreviewScript(selectedTemplate, selectedTrigger, check.cleanedCode);
      }
      if (noticeText) flashNotice(noticeText);
      return;
    }
    const start = ta.selectionStart ?? codeDraft.length;
    const end = ta.selectionEnd ?? codeDraft.length;
    const before = codeDraft.slice(0, start);
    const after = codeDraft.slice(end);
    // Match current line indentation across all lines of a multi-line macro snippet
    const lastLineMatch = before.match(/(?:^|\n)([ \t]*)[^\n]*$/);
    const indent = lastLineMatch?.[1] ?? '';
    const indentedSnippet = indent
      ? snippet
          .split('\n')
          .map((line, i) => (i === 0 ? line : `${indent}${line}`))
          .join('\n')
      : snippet;
    const needsNewline = before.length > 0 && !before.endsWith('\n');
    const prefix = needsNewline ? `\n${indent}` : '';
    const nextCode = `${before}${prefix}${indentedSnippet}${after}`;
    setCodeDraft(nextCode);
    setCompileError(null);
    onClearRuntimeError();

    // Immediately preview if valid so beginner sees the effect right away
    const check = compileAndValidateMotionScript(nextCode);
    if (check.ok) {
      onPreviewScript(selectedTemplate, selectedTrigger, check.cleanedCode);
    }
    if (noticeText) flashNotice(noticeText);

    window.requestAnimationFrame(() => {
      ta.focus();
      const cursorPos = start + prefix.length + indentedSnippet.length;
      ta.setSelectionRange(cursorPos, cursorPos);
    });
  };

  const handleCodeKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleApplyAndPlay();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart ?? 0;
      const end = ta.selectionEnd ?? 0;
      const next = `${codeDraft.slice(0, start)}  ${codeDraft.slice(end)}`;
      setCodeDraft(next);
      window.requestAnimationFrame(() => {
        ta.setSelectionRange(start + 2, start + 2);
      });
    }
  };

  const compiledFromStages = useMemo(
    () => compileStagesToCtxCode(stagesDraft, displayMode),
    [stagesDraft, displayMode]
  );

  // Show gentle notice in Visual Storyboard mode if current slot holds custom handwritten/AI JS
  const showCustomJsWarning =
    !stagesTouched &&
    (slotEntry.isHandwrittenCustomCode ||
      (codeDraft.trim() !== slotEntry.code.trim() &&
        codeDraft.trim() !== compiledFromStages.trim()));

  const handleStoryboardStagesChange = (
    nextStages: MotionStoryboardStage[],
    targetProgress: number
  ) => {
    setStagesDraft(nextStages);
    setStagesTouched(true);
    const compiled = compileStagesToCtxCode(nextStages, displayMode);
    setCodeDraft(compiled);
    setCompileError(null);
    onClearRuntimeError();
    if (onScrubPreviewScript) {
      onScrubPreviewScript(
        selectedTemplate,
        selectedTrigger,
        compiled,
        targetProgress
      );
    } else {
      onPreviewScript(selectedTemplate, selectedTrigger, compiled);
    }
  };

  const handleSelectStagePreview = (targetProgress: number) => {
    const activeCode =
      stagesTouched || !showCustomJsWarning ? compiledFromStages : codeDraft;
    if (onScrubPreviewScript) {
      onScrubPreviewScript(
        selectedTemplate,
        selectedTrigger,
        activeCode,
        targetProgress
      );
    } else {
      onPreviewScript(selectedTemplate, selectedTrigger, activeCode);
    }
  };

  const handleResetToDefaultStages = () => {
    const slotKey = makeMotionSlotKey(selectedTemplate, selectedTrigger);
    const defaultStages = cloneStoryboardStages(BUILTIN_MOTION_STAGES[slotKey]);
    const compiled = compileStagesToCtxCode(defaultStages, displayMode);
    setStagesDraft(defaultStages);
    setCodeDraft(compiled);
    setStagesTouched(true);
    setCompileError(null);
    onClearRuntimeError();
    const targetProgress = getStagePreviewProgress(defaultStages[0]);
    if (onScrubPreviewScript) {
      onScrubPreviewScript(
        selectedTemplate,
        selectedTrigger,
        compiled,
        targetProgress
      );
    } else {
      onPreviewScript(selectedTemplate, selectedTrigger, compiled);
    }
    flashNotice('已重置为当前槽位的默认 3 段分镜并编译为标准 JS 代码！');
  };

  const resolvePayloadForSave = (): {
    codeToValidate: string;
    stagesToPersist: MotionStoryboardStage[] | undefined;
  } => {
    if (editorMode === 'storyboard') {
      const compiled = compileStagesToCtxCode(stagesDraft, displayMode);
      return {
        codeToValidate: compiled,
        stagesToPersist: stagesDraft,
      };
    }
    const cleaned = stripMarkdownCodeFences(codeDraft);
    const matchesStages = cleaned.trim() === compiledFromStages.trim();
    return {
      codeToValidate: cleaned,
      stagesToPersist:
        matchesStages && (stagesTouched || slotEntry.hasCustomStages)
          ? stagesDraft
          : undefined,
    };
  };

  const handleSaveOnly = () => {
    const { codeToValidate, stagesToPersist } = resolvePayloadForSave();
    const check = compileAndValidateMotionScript(codeToValidate);
    if (!check.ok) {
      setCompileError(check.error);
      return;
    }
    setCompileError(null);
    onClearRuntimeError();
    setCodeDraft(check.cleanedCode);
    const slotKey = makeMotionSlotKey(selectedTemplate, selectedTrigger);
    saveCustomMotionScript(selectedTemplate, selectedTrigger, {
      prompt: promptDraft.trim() || BUILTIN_MOTION_PROMPTS[slotKey],
      code: check.cleanedCode,
      stages: stagesToPersist,
    });
    setStoreRev((v) => v + 1);
    flashNotice(
      editorMode === 'storyboard'
        ? '已将可视化分镜编译为 ctx JS 代码并保存到本地！'
        : '已通过 Dry-Run 试跑校验并保存到本地。'
    );
  };

  const handleApplyAndPlay = () => {
    const { codeToValidate, stagesToPersist } = resolvePayloadForSave();
    const check = compileAndValidateMotionScript(codeToValidate);
    if (!check.ok) {
      setCompileError(check.error);
      return;
    }
    setCompileError(null);
    onClearRuntimeError();
    setCodeDraft(check.cleanedCode);
    const slotKey = makeMotionSlotKey(selectedTemplate, selectedTrigger);
    saveCustomMotionScript(selectedTemplate, selectedTrigger, {
      prompt: promptDraft.trim() || BUILTIN_MOTION_PROMPTS[slotKey],
      code: check.cleanedCode,
      stages: stagesToPersist,
    });
    setStoreRev((v) => v + 1);
    onApplyAndPlay(selectedTemplate, selectedTrigger, check.cleanedCode);
    flashNotice(
      editorMode === 'storyboard'
        ? '已将分镜编译为 JS 保存，并在左侧预览窗与主界面悬浮学伴同步试播！'
        : '已保存并在左侧预览窗与主界面悬浮学伴同步试播！'
    );
  };

  const handleRestoreDefault = () => {
    resetCustomMotionScript(selectedTemplate, selectedTrigger);
    const slotKey = makeMotionSlotKey(selectedTemplate, selectedTrigger);
    const defaultPrompt = BUILTIN_MOTION_PROMPTS[slotKey];
    const defaultCode = BUILTIN_MOTION_SCRIPTS[slotKey];
    const defaultStages = cloneStoryboardStages(BUILTIN_MOTION_STAGES[slotKey]);
    setPromptDraft(defaultPrompt);
    setCodeDraft(defaultCode);
    setStagesDraft(defaultStages);
    setStagesTouched(false);
    setCompileError(null);
    setAiError(null);
    onClearRuntimeError();
    setStoreRev((v) => v + 1);
    onPreviewScript(selectedTemplate, selectedTrigger, defaultCode);
    flashNotice('已恢复该槽位的默认分镜与动作脚本并试播。');
  };

  const handleAiGenerate = async () => {
    const trimmedPrompt = promptDraft.trim();
    if (!trimmedPrompt) {
      setAiError('请先在上方填写中文动作提示词（例如：先歪头眨眼，再双手鼓掌并冒出小爱心）。');
      return;
    }
    if (aiConfig.provider === 'builtin' && !(aiConfig.geminiApiKey ?? '').trim()) {
      setAiError(MISSING_GEMINI_KEY_ERROR);
      onOpenAiSettings();
      return;
    }
    if (aiConfig.provider === 'custom') {
      if (
        !aiConfig.customBaseUrl.trim() ||
        !aiConfig.customApiKey.trim() ||
        !aiConfig.customModel.trim()
      ) {
        setAiError('自定义 AI 渠道尚未填写完整，请点击右侧「切换 AI 渠道」完成配置。');
        return;
      }
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsGenerating(true);
    setAiError(null);
    setCompileError(null);
    onClearRuntimeError();

    const prevCodeSnapshot = codeDraft;
    const prevPromptSnapshot = promptDraft;

    try {
      let generatedCode = '';
      let usedModelLabel = '';

      if (isGeminiProviderMode(aiConfig.provider)) {
        const execCfg = resolveGeminiExecutionConfig(aiConfig);
        const { systemInstruction, userPrompt } = buildMotionScriptPrompts({
          prompt: trimmedPrompt,
          templateId: selectedTemplate,
          triggerType: selectedTrigger,
          displayMode,
          refineCurrentCode: refineMode,
          currentCode: refineMode ? codeDraft : undefined,
        });
        const { text, usedModel } = await callGeminiGenerateContent({
          apiKey: execCfg.apiKey,
          model: execCfg.model,
          preferProxy: execCfg.preferProxy,
          useSiteFree: execCfg.useSiteFree,
          systemInstruction,
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 2048,
          },
          signal: controller.signal,
          timeoutMs: 60_000,
        });
        generatedCode = text;
        usedModelLabel = usedModel;
      } else {
        const resp = await fetch('/api/generate-motion-script', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            prompt: trimmedPrompt,
            templateId: selectedTemplate,
            triggerType: selectedTrigger,
            displayMode,
            refineCurrentCode: refineMode,
            currentCode: refineMode ? codeDraft : undefined,
            provider: aiConfig.provider,
            model: aiConfig.builtinModel,
            customConfig: {
              baseUrl: aiConfig.customBaseUrl,
              apiKey: aiConfig.customApiKey,
              model: aiConfig.customModel,
            },
          }),
        });

        const data = (await resp.json().catch(() => ({}))) as {
          code?: string;
          usedModel?: string;
          error?: string;
        };

        if (!resp.ok || !data.code) {
          setAiError(
            data.error ||
              (resp.status === 503
                ? 'AI 服务暂时繁忙（503），请稍后重试或切换 AI 渠道，当前代码已完整保留。'
                : `动作代码生成失败（HTTP ${resp.status}），当前代码已保留。`)
          );
          return;
        }
        generatedCode = data.code;
        usedModelLabel = data.usedModel || '当前模型';
      }

      const cleaned = stripMarkdownCodeFences(generatedCode);
      const validation = compileAndValidateMotionScript(cleaned);
      if (!validation.ok) {
        setAiError(
          `AI 生成的代码未通过沙盒干跑校验：${validation.error}（已保留原代码，可调整提示词重试）`
        );
        return;
      }

      setAiUndoSnapshot({
        slotKey: currentSlotKey,
        code: prevCodeSnapshot,
        prompt: prevPromptSnapshot,
      });
      setCodeDraft(cleaned);
      setCompileError(null);
      onPreviewScript(selectedTemplate, selectedTrigger, cleaned);
      flashNotice(
        `AI（${usedModelLabel || '当前模型'}）已生成新手易读代码并通过校验，正在顶部预览窗试播！点击「保存并试播」即可正式保存。`
      );
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        return;
      }
      setAiError(
        err instanceof Error && err.message.trim()
          ? err.message
          : '请求 AI 生成接口时发生网络异常，当前代码已保留，请重试或检查 AI 渠道。'
      );
    } finally {
      setIsGenerating(false);
      abortRef.current = null;
    }
  };

  const handleUndoAiGenerate = () => {
    if (!aiUndoSnapshot || aiUndoSnapshot.slotKey !== currentSlotKey) return;
    setCodeDraft(aiUndoSnapshot.code);
    setPromptDraft(aiUndoSnapshot.prompt);
    setCompileError(null);
    setAiError(null);
    onClearRuntimeError();
    setAiUndoSnapshot(null);
    onPreviewScript(selectedTemplate, selectedTrigger, aiUndoSnapshot.code);
    flashNotice('已撤销上次 AI 生成，恢复至生成前的代码。');
  };

  const handleExportAllJson = () => {
    const json = exportAllCustomMotionScriptsJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `motion-lab-scripts-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flashNotice('已导出全部自定义动作 JSON。');
  };

  const handleImportAllJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const res = importAllCustomMotionScriptsJson(text);
      if (!res.ok) {
        setCompileError(res.error);
        return;
      }
      setStoreRev((v) => v + 1);
      setCompileError(null);
      flashNotice(
        res.skippedCount > 0
          ? `已导入 ${res.importedCount} 个自定义动作（跳过 ${res.skippedCount} 个未通过校验的条目）。`
          : `已成功导入 ${res.importedCount} 个自定义动作并立即生效！`
      );
    } catch {
      setCompileError('读取动作 JSON 文件失败，请确认文件完整。');
    }
  };

  const activeError =
    compileError || runtimeError || (!liveValidation.ok ? liveValidation.error : null);

  return (
    <div className="p-4 rounded-2xl bg-elevated border border-line space-y-4">
      {/* Header row: Title + Export/Import JSON */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Code2 className="w-4 h-4 text-brand-text shrink-0" />
            <h4 className="text-xs sm:text-[13px] font-bold text-ink">
              个性动作模板与「新手友好动作工坊」
            </h4>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-brand-soft border border-brand-border text-brand-text whitespace-nowrap">
              当前适配：{displayModeLabel}
            </span>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-surface border border-line text-ink-2 whitespace-nowrap">
              {slotEntry.isCustom ? '已自定义' : '内置默认'}
            </span>
          </div>
          <p className="text-[11px] text-ink-3 mt-0.5 leading-snug">
            点选性格模板与答对/答错槽位，既可用大白话让 AI 写动作，也能点下方胶囊积木直接改 JS 实时试播。
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleExportAllJson}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-line bg-surface hover:bg-subtle text-[11px] font-medium text-ink-2 transition-colors whitespace-nowrap cursor-pointer"
            title={`导出全部自定义动作（当前已自定义 ${customSlotCount} 项）`}
          >
            <Download className="w-3 h-3" />
            导出动作
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-line bg-surface hover:bg-subtle text-[11px] font-medium text-ink-2 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3 h-3" />
            导入动作
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportAllJson(e)}
            className="hidden"
          />
        </div>
      </div>

      {/* SECTION 1: 5 Personality Templates + Trigger Switch */}
      <div className="p-3.5 rounded-xl bg-surface border border-line-soft space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-bold text-ink">
            1. 选择性格动作模板 & 触发时机
          </span>
          {selectedTemplate === 'auto' && (
            <span className="text-[10.5px] text-ink-3">
              {slotEntry.isCustom
                ? '独立 auto 槽位生效中（仅作用于选「按人设自动」的角色）'
                : '未自定义时自动按角色人设匹配前 4 套动作'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
          {TEMPLATE_ITEMS.map((item) => {
            const active = selectedTemplate === item.id;
            const customCorrect = getMotionSlotScript(item.id, 'correct').isCustom;
            const customWrong = getMotionSlotScript(item.id, 'wrong').isCustom;
            const hasCustom = customCorrect || customWrong;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTemplate(item.id)}
                className={`px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'bg-brand-soft border-brand text-brand-text shadow-xs'
                    : 'bg-elevated/70 border-line text-ink-2 hover:bg-subtle'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold whitespace-nowrap truncate">
                    {item.label}
                  </span>
                  {hasCustom && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-brand shrink-0"
                      title="此模板含自定义脚本"
                    />
                  )}
                </div>
                <div className="text-[10px] text-ink-3 truncate mt-0.5">
                  {item.brief}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-line-soft">
          <div className="inline-flex p-0.5 rounded-xl bg-subtle border border-line">
            <button
              type="button"
              onClick={() => {
                setSelectedTrigger('correct');
                const entry = getMotionSlotScript(selectedTemplate, 'correct');
                onPreviewScript(selectedTemplate, 'correct', entry.code);
              }}
              className={`px-3.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                selectedTrigger === 'correct'
                  ? 'bg-brand text-white shadow-xs'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              答对动作
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedTrigger('wrong');
                const entry = getMotionSlotScript(selectedTemplate, 'wrong');
                onPreviewScript(selectedTemplate, 'wrong', entry.code);
              }}
              className={`px-3.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                selectedTrigger === 'wrong'
                  ? 'bg-brand text-white shadow-xs'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              答错动作
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-ink-3">
            {isDirty && (
              <span className="text-amber-600 dark:text-amber-400 font-semibold">
                · 有未保存修改
              </span>
            )}
            <span className="font-mono text-[10.5px] text-ink-3">
              槽位：{currentSlotKey}
            </span>
          </div>
        </div>
      </div>

      {/* SECTION 2: Chinese Choreography Prompt + AI One-Click Codegen */}
      <div className="p-3.5 rounded-xl bg-surface border border-line-soft space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <label className="text-xs font-bold text-ink">
            2. 动作提示词备注（用大白话写动作，让 AI 自动生成下方 JS）
          </label>
          <div className="flex items-center gap-1.5 text-[11px]">
            <span
              className="text-ink-3 truncate max-w-[190px]"
              title={activeAiChannelLabel}
            >
              {activeAiChannelLabel}
            </span>
            <button
              type="button"
              onClick={onOpenAiSettings}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-line bg-elevated hover:bg-subtle text-[10.5px] font-semibold text-brand-text transition-colors whitespace-nowrap cursor-pointer"
            >
              <Settings2 className="w-3 h-3" />
              切换 AI 渠道
            </button>
          </div>
        </div>

        <textarea
          value={promptDraft}
          onChange={(e) => setPromptDraft(e.target.value)}
          rows={2}
          placeholder="例如：答对时先抱胸把头扭向一边假装不在意，随后眼神偷偷瞄回来、脸颊害羞泛红并浮现小爱心。"
          className="w-full px-3 py-2 rounded-xl bg-elevated/60 border border-line text-xs text-ink leading-relaxed focus:bg-surface focus:outline-none focus:border-brand resize-y"
        />

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10.5px] text-ink-3">一键加戏：</span>
          {promptQuickTags.map((tag) => (
            <button
              key={tag.label}
              type="button"
              onClick={() => handleAppendQuickTag(tag.appendText)}
              className="px-2 py-0.5 rounded-full bg-elevated border border-line hover:border-brand/60 hover:text-brand-text text-[10.5px] font-medium text-ink-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              {tag.label}
            </button>
          ))}
        </div>

        {/* Refine checkbox + 4 Lazy Tweak Capsules + AI Generate CTA */}
        <div className="pt-2 border-t border-line-soft flex flex-col gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink cursor-pointer select-none whitespace-nowrap mr-1">
              <input
                type="checkbox"
                checked={refineMode}
                onChange={(e) => setRefineMode(e.target.checked)}
                className="rounded border-line accent-brand"
              />
              基于当前代码微调
            </label>

            {MOTION_LAZY_REFINE_TAGS.map((tag) => {
              const isSelected = promptDraft.includes(tag.appendText);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => handleToggleLazyRefineTag(tag.appendText)}
                  className={`px-2.5 py-0.5 rounded-full border text-[10.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isSelected
                      ? 'bg-brand-soft border-brand text-brand-text font-semibold'
                      : 'bg-elevated border-line text-ink-2 hover:border-brand/60 hover:text-brand-text'
                  }`}
                >
                  {tag.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-end gap-2 flex-wrap">
            {aiUndoSnapshot && aiUndoSnapshot.slotKey === currentSlotKey && (
              <button
                type="button"
                onClick={handleUndoAiGenerate}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-line bg-elevated hover:bg-subtle text-[11px] font-medium text-ink-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Undo2 className="w-3 h-3" />
                撤销上次生成
              </button>
            )}

            <button
              type="button"
              disabled={isGenerating}
              onClick={() => void handleAiGenerate()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-brand hover:bg-brand-hover disabled:opacity-60 text-white text-xs font-semibold shadow-xs transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles
                className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`}
              />
              {isGenerating ? 'AI 编舞生成中…' : 'AI 按提示词生成代码'}
            </button>
          </div>
        </div>

        {aiError && (
          <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-600 dark:text-rose-300 leading-relaxed">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{aiError}</span>
          </div>
        )}
      </div>

      {/* COLLAPSIBLE LIVE POSE PICKER — Live2D & 3D only (hidden in 2D paper doll mode) */}
      {displayMode !== 'paper2d' && (
        <PosePickerPanel
          displayMode={displayMode}
          pose={manualPose}
          onChangePose={onChangeManualPose}
          onResetPose={onResetManualPose}
          onInsertCode={(code) =>
            handleInsertApiSnippet(code, '已将当前实时摆拍角度插入到光标位置！')
          }
        />
      )}

      {/* SECTION 3: Dual-Mode Action Sandbox Editor (🧩 可视化分镜 | </> JS 代码) */}
      <div className="p-4 sm:p-5 rounded-2xl bg-surface border border-line shadow-xs space-y-3">
        {/* Top Row: Title + Dual-Mode Segmented Capsule + Action Buttons */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h5 className="text-sm sm:text-[15px] font-bold text-ink tracking-tight">
              3. 动作沙盒编辑器 (ctx Engine)
            </h5>

            {/* Dual-Mode Toggle: 🧩 可视化分镜 | </> JS 代码 */}
            <div
              role="tablist"
              aria-label="动作编辑器模式切换"
              className="inline-flex p-0.5 rounded-xl bg-subtle border border-line"
            >
              <button
                type="button"
                role="tab"
                aria-selected={editorMode === 'storyboard'}
                onClick={() => setEditorMode('storyboard')}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  editorMode === 'storyboard'
                    ? 'bg-brand text-white shadow-2xs'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                可视化分镜
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editorMode === 'code'}
                onClick={() => {
                  if (stagesTouched) {
                    setCodeDraft(compileStagesToCtxCode(stagesDraft, displayMode));
                  }
                  setEditorMode('code');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  editorMode === 'code'
                    ? 'bg-brand text-white shadow-2xs'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
                JS 代码
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleRestoreDefault}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-subtle hover:bg-elevated border border-line text-ink-2 hover:text-ink text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              恢复默认
            </button>

            <button
              type="button"
              onClick={handleSaveOnly}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-subtle hover:bg-elevated border border-line text-ink-2 hover:text-ink text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Save className="w-3 h-3" />
              仅保存
            </button>

            <button
              type="button"
              onClick={handleApplyAndPlay}
              className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-brand hover:bg-brand-hover text-white text-xs font-bold shadow-xs transition-colors whitespace-nowrap cursor-pointer"
            >
              <Play className="w-3 h-3 fill-current" />
              保存并试播
            </button>
          </div>
        </div>

        {editorMode === 'storyboard' ? (
          <MotionStoryboardBuilder
            displayMode={displayMode}
            stages={stagesDraft}
            activeProgress={activeTimelineProgress}
            showCustomJsWarning={showCustomJsWarning}
            onChangeStages={handleStoryboardStagesChange}
            onSelectStagePreview={handleSelectStagePreview}
            onResetToDefaultStages={handleResetToDefaultStages}
          />
        ) : (
          <>
            {/* Upgraded Toolbar Row 1: Smoothed Micro-Action Macro Snippets */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <span className="text-[10.5px] font-semibold text-ink-3 shrink-0">
                  微动作片段：
                </span>
                {macroSnippets.map((macro) => (
                  <button
                    key={macro.id}
                    type="button"
                    onClick={() =>
                      handleInsertApiSnippet(
                        macro.snippet,
                        `已插入微动作「${macro.label.replace(/^\+\s*/, '')}」并自动试播！`
                      )
                    }
                    title={macro.hint}
                    className="px-2.5 py-1 rounded-full bg-subtle hover:bg-brand-soft border border-line hover:border-brand/60 text-[11px] font-semibold text-ink hover:text-brand-text transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {macro.label}
                  </button>
                ))}
              </div>

              {/* Upgraded Toolbar Row 2: Compact Single-Line API Dropdowns + Floating API Drawer Trigger */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10.5px] font-semibold text-ink-3 shrink-0">
                    快捷单行：
                  </span>

                  <select
                    aria-label="快捷插入 setEmotion"
                    value=""
                    onChange={(e) => {
                      const opt = MOTION_QUICK_EMOTION_OPTIONS.find(
                        (o) => o.value === e.target.value
                      );
                      if (opt) handleInsertApiSnippet(opt.snippet);
                    }}
                    className="h-7 px-2 rounded-lg bg-elevated border border-line hover:border-brand/60 text-[11px] font-medium text-ink-2 focus:outline-none focus:border-brand cursor-pointer"
                  >
                    <option value="">setEmotion 表情…</option>
                    {MOTION_QUICK_EMOTION_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>

                  {displayMode === 'live2d' && (
                    <select
                      aria-label="快捷插入 setHand"
                      value=""
                      onChange={(e) => {
                        const opt = MOTION_QUICK_HAND_OPTIONS.find(
                          (o) => o.id === e.target.value
                        );
                        if (opt) handleInsertApiSnippet(opt.snippet);
                      }}
                      className="h-7 px-2 rounded-lg bg-elevated border border-line hover:border-brand/60 text-[11px] font-medium text-ink-2 focus:outline-none focus:border-brand cursor-pointer"
                    >
                      <option value="">setHand 手势…</option>
                      {MOTION_QUICK_HAND_OPTIONS.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    aria-label="快捷插入 setSymbol"
                    value=""
                    onChange={(e) => {
                      const opt = MOTION_QUICK_SYMBOL_OPTIONS.find(
                        (o) => o.id === e.target.value
                      );
                      if (opt) handleInsertApiSnippet(opt.snippet);
                    }}
                    className="h-7 px-2 rounded-lg bg-elevated border border-line hover:border-brand/60 text-[11px] font-medium text-ink-2 focus:outline-none focus:border-brand cursor-pointer"
                  >
                    <option value="">setSymbol 符号…</option>
                    {MOTION_QUICK_SYMBOL_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>

                  {displayMode === 'paper2d' && (
                    <select
                      aria-label="快捷插入 setProp"
                      value=""
                      onChange={(e) => {
                        const opt = MOTION_QUICK_PROP_OPTIONS.find(
                          (o) => o.id === e.target.value
                        );
                        if (opt) handleInsertApiSnippet(opt.snippet);
                      }}
                      className="h-7 px-2 rounded-lg bg-elevated border border-line hover:border-brand/60 text-[11px] font-medium text-ink-2 focus:outline-none focus:border-brand cursor-pointer"
                    >
                      <option value="">setProp 道具…</option>
                      {MOTION_QUICK_PROP_OPTIONS.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[10.5px] text-ink-3 hidden sm:inline">
                    支持{' '}
                    <kbd className="px-1 py-0.5 rounded bg-subtle border border-line font-mono text-[10px] text-ink-2">
                      Ctrl/⌘+S
                    </kbd>{' '}
                    热试播
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowApiDrawer(true)}
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-dashed border-line hover:border-brand bg-elevated/60 hover:bg-brand-soft/40 text-[11px] font-semibold text-ink-2 hover:text-brand-text transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <BookOpen className="w-3 h-3" aria-hidden="true" />
                    全部参数说明
                  </button>
                </div>
              </div>
            </div>

            {/* Clean High-Contrast Monospace Code Box */}
            <div className="rounded-2xl overflow-hidden border border-line bg-elevated/40 focus-within:border-brand focus-within:bg-surface transition-colors">
              <textarea
                ref={codeTextareaRef}
                value={codeDraft}
                onChange={(e) => {
                  setCodeDraft(e.target.value);
                  if (compileError) setCompileError(null);
                  if (runtimeError) onClearRuntimeError();
                }}
                onKeyDown={handleCodeKeyDown}
                spellCheck={false}
                rows={13}
                className="w-full p-3.5 sm:p-4 bg-transparent text-ink font-mono text-[12.5px] leading-[1.65] focus:outline-none resize-y"
                aria-label="动作 JS 代码编辑器"
              />
            </div>
          </>
        )}

        {/* Bottom Centered Validation Pill Banner */}
        <div className="flex flex-col items-center justify-center gap-1.5 pt-0.5">
          {activeError ? (
            <div
              role="alert"
              className="w-full flex items-start gap-2 px-3.5 py-2 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-600 dark:text-rose-300 leading-relaxed"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">沙盒校验未通过：</span>
                {activeError}
              </div>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-subtle border border-line text-xs font-medium text-ink-2 shadow-2xs">
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                {statusNotice ||
                  (editorMode === 'storyboard'
                    ? '分镜实时编译就绪：已自动生成 ctx.lerp 平滑插值代码并通过 Dry-Run 校验。'
                    : '编译成功：Dry-Run 试跑校验通过，逻辑无抛错。')}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Floating API Reference Drawer */}
      <MotionApiDrawer
        open={showApiDrawer}
        displayMode={displayMode}
        onClose={() => setShowApiDrawer(false)}
        onInsertSnippet={(snippet) => {
          handleInsertApiSnippet(snippet, '已从参数速查卡插入示例调用！');
          setShowApiDrawer(false);
        }}
      />
    </div>
  );
}

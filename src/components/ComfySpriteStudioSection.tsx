import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  Edit3,
  FilePlus2,
  FolderUp,
  Frame,
  GitBranch,
  Loader2,
  MoreHorizontal,
  Plug,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type {
  PaperDollPropId,
  SpriteGenPhase,
  SpriteVariant,
} from '../types/companion';
import type { AiProviderConfig, UiTheme } from '../types/quiz';
import type { StoredPaperSpriteRecord } from '../utils/modelDb';
import {
  DEFAULT_NORMAL_CROP_CONFIG,
  NORMAL_CROP_PRESETS_META,
  NORMAL_CROP_UPDATED_EVENT,
  clampNormalCropConfig,
  loadCharacterNormalCropConfig,
  saveCharacterNormalCropConfig,
  type CharacterNormalCropConfig,
} from '../utils/paperDollProps';
import { DEFAULT_MATTING_TOLERANCE } from '../services/genaiImageService';
import {
  BUILTIN_COMFY_PRESETS,
  DEFAULT_BUILTIN_WORKFLOW_OBJECT,
  DEFAULT_COMFYUI_API_URL,
  DEFAULT_NEGATIVE_PROMPT,
  type ComfyConnectionStatus,
  type ComfyWorkflowPreset,
  loadActiveComfyPresetId,
  loadComfyApiUrl,
  loadComfyNegativePrompt,
  loadComfyWorkflowPresets,
  normalizeComfyApiUrl,
  saveActiveComfyPresetId,
  saveComfyApiUrl,
  saveComfyNegativePrompt,
  saveComfyWorkflowPresets,
  testComfyUiConnection,
  validateComfyWorkflowFormat,
} from '../services/comfyuiImageService';
import { ComfyWorkflowVisualizerModal } from './ComfyWorkflowVisualizerModal';
import { PaperDollPropsDressUpPanel } from './PaperDollPropsDressUpPanel';
import { PromptAiAssistantBar } from './PromptAiAssistantBar';
import { composeFullSpritePrompt } from '../utils/paperDollSprites';
import type { AutoWearScenarioId } from '../utils/paperDollProps';

export interface ComfySpriteStudioSectionProps {
  characterId: string;
  characterName?: string;
  characterTitle?: string;
  systemPrompt?: string;
  aiConfig: AiProviderConfig;
  onOpenAiSettings?: () => void;
  theme: UiTheme;
  intimacyLevel: number;
  activeSpriteVariant: SpriteVariant;
  onChangeMascotProportion: (variant: SpriteVariant) => void;
  appearancePromptNormal?: string;
  appearancePromptChibi?: string;
  useAppearanceDna: boolean;
  onChangeUseAppearanceDna: (val: boolean) => void;
  onJumpToAppearanceDna?: () => void;
  spritePrompt: string;
  onChangeSpritePrompt: (val: string) => void;
  onRestoreDefaultPrompt: () => void;
  activeStyleLock: string;
  onChangeActiveStyleLock: (val: string) => void;
  onResetActiveStyleLock: () => void;
  activeSpriteRecord: StoredPaperSpriteRecord | null;
  propEditMode: boolean;
  onChangePropEditMode: (enabled: boolean) => void;
  selectedEditPropId: PaperDollPropId | null;
  onSelectEditPropId: (propId: PaperDollPropId | null) => void;
  previewContextScenario?: AutoWearScenarioId | null;
  onChangePreviewContextScenario?: (scenario: AutoWearScenarioId | null) => void;
  hasPrebuiltSprite: boolean;
  hasCustomForActive: boolean;
  canAdjustTolerance: boolean;
  spriteTolerance: number;
  rematteBusy: boolean;
  onToleranceChange: (next: number) => void;
  spritePhase: SpriteGenPhase;
  spriteError: string | null;
  progressNote: string;
  paperDollBusy: boolean;
  removePaperDollWhiteBg: boolean;
  onChangeRemovePaperDollWhiteBg: (val: boolean) => void;
  onTriggerComfyGenerate: (params: {
    apiUrl: string;
    workflowJson: string;
    negativePrompt: string;
    presetName: string;
  }) => void;
  onCancelComfyGenerate: () => void;
  onClickUploadLocal: () => void;
  onRestoreDefaultSprite: () => void;
  formatModelBytes: (bytes: number) => string;
}

export const ComfySpriteStudioSection: React.FC<
  ComfySpriteStudioSectionProps
> = ({
  characterId,
  characterName,
  characterTitle,
  systemPrompt,
  aiConfig,
  onOpenAiSettings,
  theme,
  intimacyLevel,
  activeSpriteVariant,
  onChangeMascotProportion,
  appearancePromptNormal = '',
  appearancePromptChibi = '',
  useAppearanceDna,
  onChangeUseAppearanceDna,
  onJumpToAppearanceDna,
  spritePrompt,
  onChangeSpritePrompt,
  onRestoreDefaultPrompt,
  activeStyleLock,
  onChangeActiveStyleLock,
  onResetActiveStyleLock,
  activeSpriteRecord,
  propEditMode,
  onChangePropEditMode,
  selectedEditPropId,
  onSelectEditPropId,
  previewContextScenario = null,
  onChangePreviewContextScenario,
  hasPrebuiltSprite,
  hasCustomForActive,
  canAdjustTolerance,
  spriteTolerance,
  rematteBusy,
  onToleranceChange,
  spritePhase,
  spriteError,
  progressNote,
  paperDollBusy,
  removePaperDollWhiteBg,
  onChangeRemovePaperDollWhiteBg,
  onTriggerComfyGenerate,
  onCancelComfyGenerate,
  onClickUploadLocal,
  onRestoreDefaultSprite,
  formatModelBytes,
}) => {
  const [apiUrl, setApiUrl] = useState<string>(() => loadComfyApiUrl());
  const [connTesting, setConnTesting] = useState(false);
  const [connStatus, setConnStatus] = useState<ComfyConnectionStatus | null>(
    null
  );

  const [presets, setPresets] = useState<ComfyWorkflowPreset[]>(() =>
    loadComfyWorkflowPresets()
  );
  const [activePresetId, setActivePresetId] = useState<string>(() =>
    loadActiveComfyPresetId(loadComfyWorkflowPresets())
  );

  const activePreset =
    presets.find((p) => p.id === activePresetId) ?? presets[0];

  const [workflowJsonDraft, setWorkflowJsonDraft] = useState<string>(
    () => activePreset?.workflowJson ?? BUILTIN_COMFY_PRESETS[0].workflowJson
  );
  const [negativePrompt, setNegativePrompt] = useState<string>(() =>
    loadComfyNegativePrompt()
  );

  // Normal-variant Floating Crop Range state (per character, only used when activeSpriteVariant === 'normal')
  const [normalCrop, setNormalCrop] = useState<CharacterNormalCropConfig>(() =>
    loadCharacterNormalCropConfig(characterId)
  );

  useEffect(() => {
    const syncCrop = () => {
      setNormalCrop(loadCharacterNormalCropConfig(characterId));
    };
    syncCrop();
    window.addEventListener(NORMAL_CROP_UPDATED_EVENT, syncCrop);
    return () =>
      window.removeEventListener(NORMAL_CROP_UPDATED_EVENT, syncCrop);
  }, [characterId]);

  const updateNormalCrop = (next: CharacterNormalCropConfig) => {
    const saved = saveCharacterNormalCropConfig(characterId, next);
    setNormalCrop(saved);
  };

  // Collapsible panels
  const [showWorkflowCode, setShowWorkflowCode] = useState(false);
  const [showStyleLock, setShowStyleLock] = useState(false);
  const [showNegativePrompt, setShowNegativePrompt] = useState(false);
  const [showFullPromptPreview, setShowFullPromptPreview] = useState(false);

  // Workflow Operations Menu Popover & Sub-modals
  const [opsMenuOpen, setOpsMenuOpen] = useState(false);
  const [opsDialogMode, setOpsDialogMode] = useState<
    null | 'new' | 'saveAs' | 'rename' | 'deleteConfirm'
  >(null);
  const [opsNameInput, setOpsNameInput] = useState('');
  const [opsFeedback, setOpsFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Mobile-friendly Workflow Visualizer Modal
  const [visualizerOpen, setVisualizerOpen] = useState(false);

  const opsMenuRef = useRef<HTMLDivElement | null>(null);
  const importWorkflowFileRef = useRef<HTMLInputElement | null>(null);

  // Sync draft when switching preset
  useEffect(() => {
    if (activePreset) {
      setWorkflowJsonDraft(activePreset.workflowJson);
      saveActiveComfyPresetId(activePreset.id);
    }
  }, [activePresetId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close operations popover on outside click
  useEffect(() => {
    if (!opsMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        opsMenuRef.current &&
        !opsMenuRef.current.contains(e.target as Node)
      ) {
        setOpsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [opsMenuOpen]);

  const isGenerating =
    spritePhase === 'generating' || spritePhase === 'matting';
  const isDirtyPreset =
    activePreset && workflowJsonDraft.trim() !== activePreset.workflowJson.trim();

  const handleTestConnection = async () => {
    const cleaned = saveComfyApiUrl(apiUrl);
    setApiUrl(cleaned);
    setConnTesting(true);
    setOpsFeedback(null);
    try {
      const res = await testComfyUiConnection(cleaned);
      setConnStatus(res);
    } finally {
      setConnTesting(false);
    }
  };

  const persistPresetsList = (
    nextList: ComfyWorkflowPreset[],
    nextActiveId?: string
  ) => {
    setPresets(nextList);
    saveComfyWorkflowPresets(nextList);
    if (nextActiveId) {
      setActivePresetId(nextActiveId);
      saveActiveComfyPresetId(nextActiveId);
    }
  };

  const handleSaveCurrentPreset = (jsonToSave = workflowJsonDraft) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonToSave);
    } catch (err) {
      setOpsFeedback({
        type: 'err',
        text: `保存失败，JSON 语法有误：${
          err instanceof Error ? err.message : '请检查格式'
        }`,
      });
      return false;
    }
    const check = validateComfyWorkflowFormat(parsed);
    if (!check.ok) {
      setOpsFeedback({
        type: 'err',
        text: check.error || '工作流格式无效',
      });
      return false;
    }

    const formatted = JSON.stringify(parsed, null, 2);
    setWorkflowJsonDraft(formatted);
    const nextList = presets.map((p) =>
      p.id === activePreset.id
        ? { ...p, workflowJson: formatted, updatedAt: Date.now() }
        : p
    );
    persistPresetsList(nextList);
    setOpsFeedback({
      type: 'ok',
      text: `已保存至工作流预设「${activePreset.name}」。`,
    });
    setOpsMenuOpen(false);
    return true;
  };

  const handleConfirmOpsDialog = () => {
    const trimmedName = opsNameInput.trim();
    if (
      (opsDialogMode === 'new' ||
        opsDialogMode === 'saveAs' ||
        opsDialogMode === 'rename') &&
      !trimmedName
    ) {
      setOpsFeedback({ type: 'err', text: '请输入工作流预设名称。' });
      return;
    }

    if (opsDialogMode === 'new') {
      const defaultJson = JSON.stringify(DEFAULT_BUILTIN_WORKFLOW_OBJECT, null, 2);
      const newPreset: ComfyWorkflowPreset = {
        id: `preset_${Date.now().toString(36)}`,
        name: trimmedName,
        workflowJson: defaultJson,
        updatedAt: Date.now(),
      };
      const nextList = [...presets, newPreset];
      persistPresetsList(nextList, newPreset.id);
      setWorkflowJsonDraft(defaultJson);
      setOpsFeedback({
        type: 'ok',
        text: `已新建工作流预设「${trimmedName}」。`,
      });
    } else if (opsDialogMode === 'saveAs') {
      const newPreset: ComfyWorkflowPreset = {
        id: `preset_${Date.now().toString(36)}`,
        name: trimmedName,
        workflowJson: workflowJsonDraft,
        updatedAt: Date.now(),
      };
      const nextList = [...presets, newPreset];
      persistPresetsList(nextList, newPreset.id);
      setOpsFeedback({
        type: 'ok',
        text: `已另存为预设「${trimmedName}」。`,
      });
    } else if (opsDialogMode === 'rename') {
      const nextList = presets.map((p) =>
        p.id === activePreset.id
          ? { ...p, name: trimmedName, updatedAt: Date.now() }
          : p
      );
      persistPresetsList(nextList);
      setOpsFeedback({
        type: 'ok',
        text: `已重命名为「${trimmedName}」。`,
      });
    } else if (opsDialogMode === 'deleteConfirm') {
      if (presets.length <= 1) {
        setOpsFeedback({
          type: 'err',
          text: '至少需要保留 1 个工作流预设，无法删除最后一个预设。',
        });
        setOpsDialogMode(null);
        return;
      }
      const deletedName = activePreset.name;
      const nextList = presets.filter((p) => p.id !== activePreset.id);
      const fallback = nextList[0];
      persistPresetsList(nextList, fallback.id);
      setWorkflowJsonDraft(fallback.workflowJson);
      setOpsFeedback({
        type: 'ok',
        text: `已删除预设「${deletedName}」。`,
      });
    }

    setOpsDialogMode(null);
    setOpsNameInput('');
  };

  const triggerJsonDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportCurrentPreset = () => {
    setOpsMenuOpen(false);
    const safeName =
      activePreset.name.replace(/[^\w\u4e00-\u9fa5-]+/g, '_') || 'workflow';
    triggerJsonDownload(`${safeName}_comfy_api.json`, workflowJsonDraft);
    setOpsFeedback({
      type: 'ok',
      text: `已导出当前工作流 API JSON（${safeName}_comfy_api.json）。`,
    });
  };

  const handleExportAllPresets = () => {
    setOpsMenuOpen(false);
    const bundle = {
      type: 'medstats_comfyui_workflow_presets_bundle',
      version: 1,
      exportedAt: new Date().toISOString(),
      presets,
    };
    triggerJsonDownload(
      'comfyui_workflow_presets_all.json',
      JSON.stringify(bundle, null, 2)
    );
    setOpsFeedback({
      type: 'ok',
      text: `已打包导出全部 ${presets.length} 个工作流预设。`,
    });
  };

  const handleImportWorkflowFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setOpsMenuOpen(false);
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;

      // Case 1: Batch presets bundle
      if (
        parsed &&
        parsed.type === 'medstats_comfyui_workflow_presets_bundle' &&
        Array.isArray(parsed.presets)
      ) {
        const importedPresets: ComfyWorkflowPreset[] = [];
        for (const item of parsed.presets) {
          if (
            item &&
            typeof item === 'object' &&
            typeof (item as ComfyWorkflowPreset).name === 'string' &&
            typeof (item as ComfyWorkflowPreset).workflowJson === 'string'
          ) {
            importedPresets.push({
              id: `preset_${Date.now().toString(36)}_${Math.random()
                .toString(36)
                .slice(2, 6)}`,
              name: (item as ComfyWorkflowPreset).name,
              workflowJson: (item as ComfyWorkflowPreset).workflowJson,
              updatedAt: Date.now(),
            });
          }
        }
        if (importedPresets.length === 0) {
          throw new Error('预设包中未找到有效的工作流预设。');
        }
        const nextList = [...presets, ...importedPresets];
        persistPresetsList(nextList, importedPresets[0].id);
        setWorkflowJsonDraft(importedPresets[0].workflowJson);
        setOpsFeedback({
          type: 'ok',
          text: `成功导入 ${importedPresets.length} 个工作流预设。`,
        });
        return;
      }

      // Case 2: Single ComfyUI API Workflow JSON (or accidental UI format)
      const check = validateComfyWorkflowFormat(parsed);
      if (!check.ok) {
        setOpsFeedback({
          type: 'err',
          text: check.error || '导入的工作流格式无效。',
        });
        return;
      }

      const formatted = JSON.stringify(parsed, null, 2);
      const baseName = file.name.replace(/\.json$/i, '').slice(0, 40) || '导入工作流';
      const newPreset: ComfyWorkflowPreset = {
        id: `preset_${Date.now().toString(36)}`,
        name: baseName,
        workflowJson: formatted,
        updatedAt: Date.now(),
      };
      const nextList = [...presets, newPreset];
      persistPresetsList(nextList, newPreset.id);
      setWorkflowJsonDraft(formatted);
      setOpsFeedback({
        type: 'ok',
        text: `已导入工作流「${baseName}」（共 ${
          Object.keys(check.workflow || {}).length
        } 个节点），可点击「工作流可视化」调整 LoRA 与参数。`,
      });
    } catch (err) {
      setOpsFeedback({
        type: 'err',
        text: `导入失败：${
          err instanceof Error ? err.message : '非法的 JSON 文件'
        }`,
      });
    }
  };

  return (
    <div className="pt-3 border-t border-line-soft space-y-3">
      {/* Header + Proportion Segmented Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Wand2
            className="w-3.5 h-3.5 text-brand-text shrink-0"
            aria-hidden="true"
          />
          <p className="font-semibold text-ink">
            本地 ComfyUI 生图工作室（可视化 LoRA 节点 · 纯白去背管线）
          </p>
        </div>

        {/* Proportion Segmented Switch */}
        <div
          role="radiogroup"
          aria-label="立绘身材比例"
          className="inline-flex items-center p-0.5 bg-subtle rounded-lg shrink-0"
        >
          {(
            [
              { id: 'normal', label: '正常全身' },
              { id: 'chibi', label: 'Q版二头身' },
            ] as const
          ).map((opt) => {
            const active = activeSpriteVariant === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChangeMascotProportion(opt.id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                  active
                    ? 'bg-surface text-brand-text shadow-xs font-semibold'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 0A. Floating Companion Display Range Card (Strictly Normal Full-Body mode only) */}
      {activeSpriteVariant === 'normal' && (
        <div className="p-3 rounded-xl bg-surface border border-line space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Frame className="w-3.5 h-3.5 text-brand-text shrink-0" aria-hidden="true" />
              <span className="font-bold text-ink">🖼️ 悬浮学伴展示范围</span>
              <span className="text-[10.5px] text-ink-3 hidden sm:inline">
                （仅作用于「正常全身」悬浮窗与预览 · 边缘柔和渐隐）
              </span>
            </div>
            {(normalCrop.preset !== 'full' ||
              Math.abs(normalCrop.scale - 1) > 0.01 ||
              normalCrop.offsetYPct !== 0) && (
              <button
                type="button"
                onClick={() =>
                  updateNormalCrop({ ...DEFAULT_NORMAL_CROP_CONFIG })
                }
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-elevated hover:bg-subtle border border-line text-[10.5px] font-medium text-ink-2 hover:text-ink cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                恢复默认
              </button>
            )}
          </div>

          {/* 4 Preset Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {NORMAL_CROP_PRESETS_META.map((preset) => {
              const active = normalCrop.preset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    updateNormalCrop({
                      preset: preset.id,
                      scale: preset.scale,
                      offsetYPct: preset.offsetYPct,
                    })
                  }
                  title={preset.label}
                  className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer text-center ${
                    active
                      ? 'bg-brand-soft border-brand text-brand-text font-semibold shadow-2xs'
                      : 'bg-elevated border-line text-ink-2 hover:text-ink hover:border-brand/50'
                  }`}
                >
                  {preset.shortLabel}
                </button>
              );
            })}
          </div>

          {/* Fine-tune Sliders: Zoom Scale & Vertical Offset */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-ink-2">取景缩放 (1.00× ~ 4.00×)</span>
                <span className="font-mono font-bold text-ink tabular-nums">
                  {normalCrop.scale.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                min={1.0}
                max={4.0}
                step={0.05}
                value={normalCrop.scale}
                onChange={(e) =>
                  updateNormalCrop(
                    clampNormalCropConfig({
                      ...normalCrop,
                      scale: Number(e.target.value),
                    })
                  )
                }
                className="w-full accent-brand cursor-pointer"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-ink-2">上下微调 (-35% ~ +35%)</span>
                <span className="font-mono font-bold text-ink tabular-nums">
                  {normalCrop.offsetYPct > 0
                    ? `+${normalCrop.offsetYPct}%`
                    : `${normalCrop.offsetYPct}%`}
                </span>
              </div>
              <input
                type="range"
                min={-35}
                max={35}
                step={1}
                value={normalCrop.offsetYPct}
                onChange={(e) =>
                  updateNormalCrop(
                    clampNormalCropConfig({
                      ...normalCrop,
                      offsetYPct: Number(e.target.value),
                    })
                  )
                }
                className="w-full accent-brand cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}

      {/* 0B. Paper Doll Props & Contextual Accessories Dress-Up Panel */}
      <PaperDollPropsDressUpPanel
        characterId={characterId}
        activeSpriteVariant={activeSpriteVariant}
        theme={theme}
        intimacyLevel={intimacyLevel}
        propEditMode={propEditMode}
        onChangePropEditMode={onChangePropEditMode}
        selectedEditPropId={selectedEditPropId}
        onSelectEditPropId={onSelectEditPropId}
        previewContextScenario={previewContextScenario}
        onChangePreviewContextScenario={onChangePreviewContextScenario}
      />

      <div className="p-3 rounded-xl bg-surface border border-line-soft space-y-3">
        {/* 1. Compact ComfyUI Connection Bar */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="comfy-api-url-input"
              className="text-[11px] font-medium text-ink-2 flex items-center gap-1.5"
            >
              <Plug className="w-3.5 h-3.5 text-brand-text" aria-hidden="true" />
              <span>ComfyUI 地址</span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium ${
                  connStatus?.ok
                    ? 'bg-ok-bg text-ok-text border border-ok-border'
                    : connStatus && !connStatus.ok
                    ? 'bg-err-bg text-err-text border border-err-border'
                    : 'bg-subtle text-ink-3'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    connStatus?.ok
                      ? 'bg-ok-text'
                      : connStatus && !connStatus.ok
                      ? 'bg-err-text'
                      : 'bg-ink-3'
                  }`}
                />
                {connStatus?.ok
                  ? `已连接 · ${connStatus.deviceSummary}${
                      connStatus.vramSummary ? ` (${connStatus.vramSummary})` : ''
                    }`
                  : connStatus && !connStatus.ok
                  ? '连接失败'
                  : '未检测'}
              </span>
            </label>

            <span className="text-[10.5px] text-ink-3 tabular-nums">
              {activeSpriteRecord
                ? `已存 IndexedDB · ${formatModelBytes(
                    activeSpriteRecord.sizeBytes
                  )}`
                : hasPrebuiltSprite
                ? '内置精绘立绘就绪 · BFS 去背'
                : '生成后自动存入 IndexedDB'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              id="comfy-api-url-input"
              type="text"
              disabled={isGenerating}
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
              onBlur={() => setApiUrl(saveComfyApiUrl(apiUrl))}
              placeholder={DEFAULT_COMFYUI_API_URL}
              className="flex-1 h-8 px-2.5 text-[11px] font-mono text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand disabled:opacity-50"
            />
            <button
              type="button"
              disabled={connTesting || isGenerating}
              onClick={() => void handleTestConnection()}
              className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg cursor-pointer shrink-0 disabled:opacity-50"
            >
              {connTesting ? (
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
              )}
              测试连接
            </button>
          </div>

          {connStatus && !connStatus.ok && connStatus.error && (
            <p className="text-[10.5px] text-err-text leading-relaxed bg-err-bg/70 border border-err-border rounded-lg px-2.5 py-1.5">
              {connStatus.error}
            </p>
          )}
        </div>

        {/* 2. Workflow Preset Selector + 「工作流操作」 Popover Menu + 「工作流可视化」 Button */}
        <div className="space-y-1.5 pt-1 border-t border-line-soft">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="comfy-preset-select"
              className="text-[11px] font-medium text-ink-2 flex items-center gap-1.5"
            >
              <span>当前工作流预设</span>
              {isDirtyPreset && (
                <span className="text-[10px] text-warn-text font-semibold">
                  ● 未保存修改
                </span>
              )}
            </label>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setVisualizerOpen(true)}
                className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg shadow-2xs cursor-pointer"
              >
                <GitBranch className="w-3 h-3" aria-hidden="true" />
                工作流可视化 (改 LoRA / 参数)
              </button>

              <button
                type="button"
                onClick={() => setShowWorkflowCode((v) => !v)}
                className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-medium text-ink-2 hover:text-ink bg-elevated border border-line rounded-lg cursor-pointer"
              >
                <Code2 className="w-3 h-3" aria-hidden="true" />
                API JSON
                {showWorkflowCode ? (
                  <ChevronUp className="w-3 h-3" />
                ) : (
                  <ChevronDown className="w-3 h-3" />
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 relative" ref={opsMenuRef}>
            <select
              id="comfy-preset-select"
              value={activePreset?.id || ''}
              disabled={isGenerating}
              onChange={(e) => {
                setActivePresetId(e.target.value);
                setOpsFeedback(null);
              }}
              className="flex-1 h-8 px-2.5 text-[11px] font-medium text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand cursor-pointer disabled:opacity-50"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            {isDirtyPreset && (
              <button
                type="button"
                onClick={() => handleSaveCurrentPreset()}
                className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-semibold text-ok-text bg-ok-bg border border-ok-border rounded-lg hover:opacity-90 cursor-pointer shrink-0"
                title="保存当前工作流修改"
              >
                <Save className="w-3 h-3" />
                保存
              </button>
            )}

            <button
              type="button"
              onClick={() => setOpsMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium text-ink bg-elevated hover:bg-subtle border border-line rounded-lg cursor-pointer shrink-0"
              aria-haspopup="menu"
              aria-expanded={opsMenuOpen}
              title="工作流操作（新建/保存/导入/导出/删除）"
            >
              <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>工作流操作</span>
            </button>

            <input
              ref={importWorkflowFileRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleImportWorkflowFile(e)}
              className="hidden"
            />

            {/* 「工作流操作」 Compact Popover Menu */}
            {opsMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-9 z-40 w-48 rounded-xl bg-surface border border-line shadow-xl py-1.5 text-xs text-ink divide-y divide-line-soft"
              >
                <div className="px-2.5 py-1 flex items-center justify-between text-[11px] font-semibold text-ink-3">
                  <span>工作流操作</span>
                  <button
                    type="button"
                    onClick={() => setOpsMenuOpen(false)}
                    className="text-ink-3 hover:text-ink cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Group 1: Preset Management */}
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOpsMenuOpen(false);
                      setOpsNameInput(`自定义工作流 ${presets.length + 1}`);
                      setOpsDialogMode('new');
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-subtle flex items-center gap-2 cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5 text-brand-text" />
                    新建预设
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveCurrentPreset()}
                    className="w-full px-3 py-1.5 text-left hover:bg-subtle flex items-center gap-2 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5 text-brand-text" />
                    保存当前
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpsMenuOpen(false);
                      setOpsNameInput(`${activePreset.name} (副本)`);
                      setOpsDialogMode('saveAs');
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-subtle flex items-center gap-2 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 text-ink-2" />
                    另存为…
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpsMenuOpen(false);
                      setOpsNameInput(activePreset.name);
                      setOpsDialogMode('rename');
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-subtle flex items-center gap-2 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-ink-2" />
                    重命名…
                  </button>
                </div>

                {/* Group 2: Import & Export */}
                <div className="py-1">
                  <button
                    type="button"
                    onClick={handleExportCurrentPreset}
                    className="w-full px-3 py-1.5 text-left hover:bg-subtle flex items-center gap-2 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-ink-2" />
                    导出当前 (.json)
                  </button>
                  <button
                    type="button"
                    onClick={handleExportAllPresets}
                    className="w-full px-3 py-1.5 text-left hover:bg-subtle flex items-center gap-2 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-ink-2" />
                    导出全部预设
                  </button>
                  <button
                    type="button"
                    onClick={() => importWorkflowFileRef.current?.click()}
                    className="w-full px-3 py-1.5 text-left hover:bg-subtle flex items-center gap-2 cursor-pointer font-medium text-brand-text"
                  >
                    <FolderUp className="w-3.5 h-3.5" />
                    导入 API JSON…
                  </button>
                </div>

                {/* Group 3: Danger Zone */}
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOpsMenuOpen(false);
                      setOpsDialogMode('deleteConfirm');
                    }}
                    className="w-full px-3 py-1.5 text-left hover:bg-err-bg text-err-text flex items-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    删除预设
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Inline Sub-dialog for New / SaveAs / Rename / Delete Confirm */}
          {opsDialogMode && (
            <div className="p-2.5 rounded-lg bg-elevated border border-brand-border space-y-2">
              {opsDialogMode === 'deleteConfirm' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-err-text font-medium">
                    确认删除工作流预设「{activePreset.name}」吗？
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleConfirmOpsDialog}
                      className="h-7 px-2.5 rounded-md bg-err-text text-white font-semibold cursor-pointer"
                    >
                      确认删除
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpsDialogMode(null)}
                      className="h-7 px-2.5 rounded-md bg-surface border border-line text-ink-2 cursor-pointer"
                    >
                      取消
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-ink">
                    {opsDialogMode === 'new'
                      ? '新建工作流预设名称'
                      : opsDialogMode === 'saveAs'
                      ? '另存为新预设名称'
                      : '重命名当前预设'}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={opsNameInput}
                      onChange={(e) => setOpsNameInput(e.target.value)}
                      maxLength={50}
                      placeholder="输入预设名称…"
                      className="flex-1 h-7 px-2.5 text-xs text-ink bg-surface border border-line rounded-md focus:outline-none focus:border-brand"
                    />
                    <button
                      type="button"
                      onClick={handleConfirmOpsDialog}
                      className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-semibold text-white bg-brand rounded-md cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                      确定
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpsDialogMode(null)}
                      className="h-7 px-2 text-xs text-ink-2 bg-surface border border-line rounded-md cursor-pointer"
                    >
                      取消
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {opsFeedback && (
            <div
              className={`px-2.5 py-1.5 rounded-lg text-[10.5px] leading-relaxed border ${
                opsFeedback.type === 'ok'
                  ? 'bg-ok-bg text-ok-text border-ok-border'
                  : 'bg-err-bg text-err-text border-err-border'
              }`}
            >
              {opsFeedback.text}
            </div>
          )}

          {/* Collapsible Raw API JSON Preview & Editor */}
          {showWorkflowCode && (
            <div className="p-2.5 rounded-lg bg-elevated border border-line-soft space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-ink-3">
                <span>
                  支持 <code className="text-brand-text">%prompt%</code>、
                  <code className="text-brand-text">%negative%</code>、
                  <code className="text-brand-text">%seed%</code> 占位符（未写占位符也会自动识别正负面节点注入）
                </span>
                <button
                  type="button"
                  onClick={() => handleSaveCurrentPreset()}
                  className="text-brand-text font-semibold hover:underline cursor-pointer"
                >
                  保存 JSON 修改
                </button>
              </div>
              <textarea
                rows={7}
                value={workflowJsonDraft}
                onChange={(e) => setWorkflowJsonDraft(e.target.value)}
                spellCheck={false}
                className="w-full p-2 text-[11px] font-mono text-ink bg-surface border border-line rounded-md focus:outline-none focus:border-brand leading-relaxed resize-y"
              />
            </div>
          )}
        </div>

        {/* 3. Decoupled Pose/Props Subject Prompt + Appearance DNA Toggle + AI Prompt Assistant */}
        {(() => {
          const activeDna = (
            activeSpriteVariant === 'chibi'
              ? appearancePromptChibi
              : appearancePromptNormal
          ).trim();
          const appliedDna = useAppearanceDna ? activeDna : '';
          const fullComposedPreview = composeFullSpritePrompt(
            spritePrompt,
            activeSpriteVariant,
            activeStyleLock,
            appliedDna
          );
          return (
            <div className="space-y-2 pt-1.5 border-t border-line-soft">
              {/* Auto-Apply Appearance DNA Toggle & Quick Jump */}
              <div className="px-2.5 py-2 rounded-lg bg-elevated/80 border border-line-soft flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink cursor-pointer select-none min-w-0">
                  <input
                    type="checkbox"
                    checked={useAppearanceDna}
                    disabled={isGenerating}
                    onChange={(e) => onChangeUseAppearanceDna(e.target.checked)}
                    className="accent-brand rounded cursor-pointer shrink-0"
                  />
                  <span className="truncate">
                    🔗 自动套用角色外貌词（当前自动读取：
                    <strong className="text-brand-text font-semibold">
                      {activeSpriteVariant === 'chibi' ? 'Q版' : '正常版'}
                    </strong>
                    外貌基因）
                  </span>
                </label>

                <div className="flex items-center gap-2 shrink-0">
                  {useAppearanceDna && !activeDna && (
                    <span className="text-[10px] text-warn-text">
                      当前版本外貌基因为空
                    </span>
                  )}
                  {onJumpToAppearanceDna && (
                    <button
                      type="button"
                      onClick={onJumpToAppearanceDna}
                      className="text-[10.5px] font-semibold text-brand-text hover:underline cursor-pointer whitespace-nowrap"
                    >
                      去「基础信息」修改外貌基因 →
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="sprite-subject-prompt"
                  className="text-[11px] font-medium text-ink-2"
                >
                  立绘姿势、手持物与神态词（画面动作层 · 仅管动作与道具）
                </label>
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={onRestoreDefaultPrompt}
                  className="text-[11px] font-medium text-brand-text hover:underline cursor-pointer disabled:opacity-50 shrink-0"
                >
                  恢复默认动作词
                </button>
              </div>
              <textarea
                id="sprite-subject-prompt"
                rows={3}
                maxLength={1200}
                disabled={isGenerating}
                value={spritePrompt}
                onChange={(e) => onChangeSpritePrompt(e.target.value)}
                placeholder="描述立绘的站姿动作、手持学具（如听诊器、病历夹）与表情神态（外貌穿着由外貌基因自动拼接）…"
                className="w-full p-2.5 text-[11px] text-ink placeholder:text-ink-3 bg-elevated border border-line rounded-lg focus:bg-surface focus:outline-none focus:border-brand leading-relaxed resize-y disabled:opacity-60"
              />
              <PromptAiAssistantBar
                aiConfig={aiConfig}
                onOpenAiSettings={onOpenAiSettings}
                scene="sprite_subject"
                currentValue={spritePrompt}
                onApplyValue={onChangeSpritePrompt}
                characterContext={{
                  name: characterName,
                  title: characterTitle,
                  systemPrompt,
                  appearanceNormal: appearancePromptNormal,
                  appearanceChibi: appearancePromptChibi,
                  variant: activeSpriteVariant,
                }}
                disabled={isGenerating}
                placeholder="用中文告诉 AI 怎么改姿势或道具，如：改成单手叉腰拿听诊器、俏皮眨眼微笑…"
              />

              {/* Collapsible Final 3-Layer Prompt Preview */}
              <div className="rounded-lg border border-line-soft bg-elevated/60">
                <button
                  type="button"
                  onClick={() => setShowFullPromptPreview((v) => !v)}
                  className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px] font-medium text-ink-2 hover:text-ink cursor-pointer"
                >
                  <span>
                    🔍 预览完整最终提示词（外貌基因 + 动作神态 + 纯白去背锁）
                  </span>
                  {showFullPromptPreview ? (
                    <ChevronUp className="w-3.5 h-3.5 text-ink-3 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-ink-3 shrink-0" />
                  )}
                </button>
                {showFullPromptPreview && (
                  <div className="px-2.5 pb-2.5 pt-1.5 border-t border-line-soft space-y-1.5 text-[10.5px]">
                    <div className="p-2 rounded bg-surface border border-line-soft font-mono text-ink leading-relaxed break-words select-all">
                      {fullComposedPreview || '（当前提示词为空）'}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* 4. Collapsible Style & White-Bg Constraints Lock + Collapsible Negative Prompt */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {/* Style Lock */}
          <div className="rounded-lg border border-line-soft bg-elevated/60">
            <button
              type="button"
              onClick={() => setShowStyleLock((v) => !v)}
              className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] font-medium text-ink-2 hover:text-ink cursor-pointer"
            >
              <span className="truncate">
                画风与纯白去背约束锁（
                {activeSpriteVariant === 'chibi' ? 'Q版模板' : '正常模板'}）
              </span>
              {showStyleLock ? (
                <ChevronUp className="w-3.5 h-3.5 text-ink-3 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-ink-3 shrink-0" />
              )}
            </button>
            {showStyleLock && (
              <div className="px-2.5 pb-2.5 space-y-2 border-t border-line-soft pt-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-ink-3">
                    自动拼接在主体词末尾，锁定纯白无影背景
                  </span>
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={onResetActiveStyleLock}
                    className="text-[10px] font-medium text-brand-text hover:underline shrink-0 cursor-pointer"
                  >
                    重置约束锁
                  </button>
                </div>
                <textarea
                  rows={2}
                  maxLength={800}
                  disabled={isGenerating}
                  value={activeStyleLock}
                  onChange={(e) => onChangeActiveStyleLock(e.target.value)}
                  className="w-full p-2 text-[11px] font-mono text-ink bg-surface border border-line rounded-md focus:outline-none focus:border-brand leading-relaxed resize-y"
                />
                <PromptAiAssistantBar
                  aiConfig={aiConfig}
                  onOpenAiSettings={onOpenAiSettings}
                  scene="sprite_style_lock"
                  currentValue={activeStyleLock}
                  onApplyValue={onChangeActiveStyleLock}
                  characterContext={{
                    name: characterName,
                    title: characterTitle,
                    variant: activeSpriteVariant,
                  }}
                  defaultCollapsed={true}
                  collapseLabel="✨ AI 润色画风词（自动保留纯白去背约束）"
                  disabled={isGenerating}
                  placeholder="如：改成赛璐璐平涂厚阴影、保留纯白 #FFFFFF 无影去背…"
                />
              </div>
            )}
          </div>

          {/* Negative Prompt */}
          <div className="rounded-lg border border-line-soft bg-elevated/60">
            <button
              type="button"
              onClick={() => setShowNegativePrompt((v) => !v)}
              className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] font-medium text-ink-2 hover:text-ink cursor-pointer"
            >
              <span className="truncate">
                负面提示词（Negative · 注入 %negative%）
              </span>
              {showNegativePrompt ? (
                <ChevronUp className="w-3.5 h-3.5 text-ink-3 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-ink-3 shrink-0" />
              )}
            </button>
            {showNegativePrompt && (
              <div className="px-2.5 pb-2.5 space-y-2 border-t border-line-soft pt-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-ink-3">
                    抑制复杂背景、阴影、水印与多余肢体
                  </span>
                  <button
                    type="button"
                    disabled={isGenerating}
                    onClick={() => {
                      setNegativePrompt(DEFAULT_NEGATIVE_PROMPT);
                      saveComfyNegativePrompt(DEFAULT_NEGATIVE_PROMPT);
                    }}
                    className="text-[10px] font-medium text-brand-text hover:underline shrink-0 cursor-pointer"
                  >
                    恢复默认负面词
                  </button>
                </div>
                <textarea
                  rows={2}
                  maxLength={1000}
                  disabled={isGenerating}
                  value={negativePrompt}
                  onChange={(e) => {
                    setNegativePrompt(e.target.value);
                    saveComfyNegativePrompt(e.target.value);
                  }}
                  className="w-full p-2 text-[11px] font-mono text-ink bg-surface border border-line rounded-md focus:outline-none focus:border-brand leading-relaxed resize-y"
                />
                <PromptAiAssistantBar
                  aiConfig={aiConfig}
                  onOpenAiSettings={onOpenAiSettings}
                  scene="sprite_negative"
                  currentValue={negativePrompt}
                  onApplyValue={(val) => {
                    setNegativePrompt(val);
                    saveComfyNegativePrompt(val);
                  }}
                  characterContext={{
                    name: characterName,
                    title: characterTitle,
                    variant: activeSpriteVariant,
                  }}
                  defaultCollapsed={true}
                  collapseLabel="✨ AI 精修负面标签"
                  disabled={isGenerating}
                  placeholder="如：增加禁止半身裁切、禁止背景色块或杂物…"
                />
              </div>
            )}
          </div>
        </div>

        {/* 5. Live BFS Matting Tolerance Slider */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <label
              htmlFor="sprite-matting-tolerance"
              className="inline-flex items-center gap-1.5 font-medium text-ink-2"
            >
              <SlidersHorizontal
                className="w-3 h-3 text-brand-text"
                aria-hidden="true"
              />
              去背容差（Tolerance · 四边连通防穿白衣）
            </label>
            <div className="flex items-center gap-2 tabular-nums">
              <span className="font-mono font-semibold text-ink">
                {spriteTolerance}
              </span>
              {rematteBusy && (
                <span className="text-[10.5px] text-brand-text">重抠中…</span>
              )}
              {spriteTolerance !== DEFAULT_MATTING_TOLERANCE && (
                <button
                  type="button"
                  onClick={() => onToleranceChange(DEFAULT_MATTING_TOLERANCE)}
                  className="text-[10.5px] text-brand-text hover:underline cursor-pointer"
                >
                  默认 {DEFAULT_MATTING_TOLERANCE}
                </button>
              )}
            </div>
          </div>
          <input
            id="sprite-matting-tolerance"
            type="range"
            min={6}
            max={64}
            step={1}
            disabled={isGenerating || !canAdjustTolerance}
            value={spriteTolerance}
            onChange={(e) => onToleranceChange(Number(e.target.value))}
            className="w-full accent-brand cursor-pointer disabled:opacity-45"
          />
        </div>

        {/* 6. Async Pipeline Progress / Error Banner */}
        {isGenerating && (
          <div className="px-3 py-2 rounded-lg bg-brand-soft/75 border border-brand-border text-[11px] text-brand-text flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2
                className="w-3.5 h-3.5 animate-spin shrink-0"
                aria-hidden="true"
              />
              <span className="truncate">
                {progressNote ||
                  (spritePhase === 'generating'
                    ? `ComfyUI 采样生图中（${activePreset?.name}）…`
                    : '四边连通 BFS 去背、1px Alpha 羽化与透明边界裁切中…')}
              </span>
            </div>
            <button
              type="button"
              onClick={onCancelComfyGenerate}
              className="px-2 py-0.5 text-[10.5px] font-semibold rounded bg-surface border border-brand-border text-ink-2 hover:text-err-text cursor-pointer shrink-0"
            >
              取消
            </button>
          </div>
        )}

        {spritePhase === 'error' && spriteError && (
          <div className="px-3 py-2 rounded-lg bg-err-bg border border-err-border text-[11px] text-err-text flex flex-wrap items-center justify-between gap-2 leading-relaxed">
            <span className="flex-1 min-w-0">{spriteError}</span>
            <button
              type="button"
              onClick={() =>
                onTriggerComfyGenerate({
                  apiUrl: normalizeComfyApiUrl(apiUrl),
                  workflowJson: workflowJsonDraft,
                  negativePrompt,
                  presetName: activePreset?.name || 'ComfyUI',
                })
              }
              className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-err-text bg-surface border border-err-border rounded-md hover:opacity-90 cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3 h-3" aria-hidden="true" />
              重试
            </button>
          </div>
        )}

        {/* 7. Single-Sprite Action Bar */}
        <div className="pt-0.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={isGenerating || paperDollBusy}
                onClick={() =>
                  onTriggerComfyGenerate({
                    apiUrl: normalizeComfyApiUrl(apiUrl),
                    workflowJson: workflowJsonDraft,
                    negativePrompt,
                    presetName: activePreset?.name || 'ComfyUI',
                  })
                }
                className="inline-flex items-center gap-1.5 h-8 px-3 text-[11px] font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer disabled:opacity-55"
              >
                {isGenerating ? (
                  <Loader2
                    className="w-3.5 h-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {isGenerating
                  ? spritePhase === 'matting'
                    ? '抠图羽化中…'
                    : 'ComfyUI 生图中…'
                  : `ComfyUI 生成${
                      activeSpriteVariant === 'chibi' ? 'Q版' : '正常版'
                    }透明立绘`}
              </button>

              <button
                type="button"
                disabled={isGenerating || paperDollBusy}
                onClick={onClickUploadLocal}
                className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium text-ink bg-elevated border border-line hover:border-brand rounded-lg cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3 h-3" aria-hidden="true" />
                {paperDollBusy ? '处理中…' : '上传替换立绘'}
              </button>

              {hasCustomForActive && (
                <button
                  type="button"
                  disabled={isGenerating || paperDollBusy}
                  onClick={onRestoreDefaultSprite}
                  className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-medium text-ink-2 hover:text-err-text bg-elevated border border-line hover:border-err-border rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  恢复内置默认立绘
                </button>
              )}
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-ink-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={removePaperDollWhiteBg}
                onChange={(e) =>
                  onChangeRemovePaperDollWhiteBg(e.target.checked)
                }
                className="rounded border-line text-brand focus:ring-brand"
              />
              上传时自动去除纯白底（GIF/APNG 自动免抠直通）
            </label>
          </div>
        </div>
      </div>

      {/* Fullscreen / Large Dark Grid Workflow Visualizer Modal */}
      <ComfyWorkflowVisualizerModal
        isOpen={visualizerOpen}
        apiUrl={normalizeComfyApiUrl(apiUrl)}
        presetName={activePreset?.name || 'ComfyUI 工作流'}
        initialWorkflowJson={workflowJsonDraft}
        onSaveWorkflowJson={(nextJson) => {
          handleSaveCurrentPreset(nextJson);
        }}
        onClose={() => setVisualizerOpen(false)}
      />
    </div>
  );
};

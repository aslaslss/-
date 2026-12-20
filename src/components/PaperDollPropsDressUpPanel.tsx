import { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Lock,
  Move,
  RotateCcw,
  Sparkles,
  Unlock,
} from 'lucide-react';
import type { PaperDollPropId, SpriteVariant } from '../types/companion';
import type { UiTheme } from '../types/quiz';
import {
  AUTO_WEAR_SCENARIOS_META,
  PAPER_DOLL_PROPS_CATALOG,
  PAPER_DOLL_PROPS_UPDATED_EVENT,
  clampPropPlacement,
  getDefaultPropPlacement,
  getPaperDollPropMeta,
  loadCharacterPaperDollPropsConfig,
  loadGlobalAutoPropsEnabled,
  resolveActivePaperDollPropsDetailed,
  saveCharacterPaperDollPropsConfig,
  saveGlobalAutoPropsEnabled,
  type AutoWearScenarioId,
  type CharacterPaperDollPropsConfig,
} from '../utils/paperDollProps';
import { renderPaperDollPropSvg } from './PaperDollPropsLayer';

export interface PaperDollPropsDressUpPanelProps {
  characterId: string;
  activeSpriteVariant: SpriteVariant;
  theme: UiTheme;
  intimacyLevel: number;
  propEditMode: boolean;
  onChangePropEditMode: (enabled: boolean) => void;
  selectedEditPropId: PaperDollPropId | null;
  onSelectEditPropId: (propId: PaperDollPropId | null) => void;
  previewContextScenario?: AutoWearScenarioId | null;
  onChangePreviewContextScenario?: (scenario: AutoWearScenarioId | null) => void;
}

export function PaperDollPropsDressUpPanel({
  characterId,
  activeSpriteVariant,
  theme,
  intimacyLevel,
  propEditMode,
  onChangePropEditMode,
  selectedEditPropId,
  onSelectEditPropId,
  previewContextScenario = null,
  onChangePreviewContextScenario,
}: PaperDollPropsDressUpPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [globalAutoEnabled, setGlobalAutoEnabled] = useState<boolean>(() =>
    loadGlobalAutoPropsEnabled()
  );
  const [config, setConfig] = useState<CharacterPaperDollPropsConfig>(() =>
    loadCharacterPaperDollPropsConfig(characterId, activeSpriteVariant)
  );

  useEffect(() => {
    const sync = () => {
      setGlobalAutoEnabled(loadGlobalAutoPropsEnabled());
      setConfig(
        loadCharacterPaperDollPropsConfig(characterId, activeSpriteVariant)
      );
    };
    sync();
    window.addEventListener(PAPER_DOLL_PROPS_UPDATED_EVENT, sync);
    return () =>
      window.removeEventListener(PAPER_DOLL_PROPS_UPDATED_EVENT, sync);
  }, [characterId, activeSpriteVariant]);

  const resolvedDetail = resolveActivePaperDollPropsDetailed({
    config,
    intimacyLevel,
    globalAutoEnabled,
    previewContextScenario,
  });

  const updateAndSave = (next: CharacterPaperDollPropsConfig) => {
    const saved = saveCharacterPaperDollPropsConfig(
      characterId,
      activeSpriteVariant,
      next
    );
    setConfig(saved);
  };

  const handleToggleGlobalAuto = (checked: boolean) => {
    const next = saveGlobalAutoPropsEnabled(checked);
    setGlobalAutoEnabled(next);
    if (config.autoContextEnabled !== next) {
      updateAndSave({ ...config, autoContextEnabled: next });
    }
    if (!next && previewContextScenario && onChangePreviewContextScenario) {
      onChangePreviewContextScenario(null);
    }
  };

  const handleToggleEquipProp = (propId: PaperDollPropId) => {
    const meta = getPaperDollPropMeta(propId);
    const isUnlocked =
      config.unlockAllPreview || intimacyLevel >= meta.unlockLevel;
    if (!isUnlocked) return;

    const exists = config.equippedProps.includes(propId);
    let nextEquipped: PaperDollPropId[];
    if (exists) {
      nextEquipped = config.equippedProps.filter((id) => id !== propId);
      if (selectedEditPropId === propId) {
        onSelectEditPropId(nextEquipped[0] ?? null);
      }
    } else {
      // Allow up to 3 persistent equipped props
      nextEquipped = [...config.equippedProps, propId].slice(-3);
      onSelectEditPropId(propId);
    }

    updateAndSave({
      ...config,
      equippedProps: nextEquipped,
    });
  };

  const activeTargetPropId: PaperDollPropId | null =
    selectedEditPropId && config.equippedProps.includes(selectedEditPropId)
      ? selectedEditPropId
      : config.equippedProps[0] ?? null;

  const activePlacement = activeTargetPropId
    ? clampPropPlacement(
        config.placements[activeTargetPropId] ??
          getDefaultPropPlacement(activeTargetPropId, activeSpriteVariant),
        getDefaultPropPlacement(activeTargetPropId, activeSpriteVariant)
      )
    : null;

  const previewPalette = {
    accent: theme === 'sakura' ? '#f472b6' : theme === 'kuromi' ? '#c084fc' : theme === 'midnight' ? '#38bdf8' : theme === 'butter' ? '#f59e0b' : '#3b82f6',
    accentSoft: '#dbeafe',
    stroke: '#1e293b',
    gold: '#f59e0b',
    dark: '#0f172a',
  };

  return (
    <div className="rounded-xl bg-surface border border-line overflow-hidden text-xs">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-subtle/60 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-brand-text shrink-0" />
          <span className="font-bold text-ink">
            🎀 纸娃娃挂件与情境道具换装（自由拖拽摆位 · 自动情境穿戴）
          </span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-brand-soft text-brand-text border border-brand-border">
            已佩戴 {config.equippedProps.length}/3
          </span>
          {globalAutoEnabled && config.autoContextEnabled && (
            <span className="px-1.5 py-0.5 rounded text-[10px] bg-ok-bg text-ok-text border border-ok-border">
              ✨ 自动穿戴开
            </span>
          )}
        </div>
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-ink-3 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-ink-3 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="p-3.5 border-t border-line-soft space-y-3 bg-elevated/35">
          {/* Top switches: Master Auto-Wear Toggle + Unlock All Preview + Drag Position Mode */}
          <div className="space-y-2.5 p-2.5 rounded-xl bg-surface border border-line">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="inline-flex items-center gap-2 text-[11.5px] font-semibold text-ink cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={globalAutoEnabled && config.autoContextEnabled}
                    onChange={(e) => handleToggleGlobalAuto(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-line accent-brand cursor-pointer"
                  />
                  <span>✨ 随情境自动穿戴</span>
                </label>

                <button
                  type="button"
                  onClick={() =>
                    updateAndSave({
                      ...config,
                      unlockAllPreview: !config.unlockAllPreview,
                    })
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10.5px] font-semibold transition-colors cursor-pointer ${
                    config.unlockAllPreview
                      ? 'bg-star-bg border-star-border text-star-text'
                      : 'bg-elevated border-line text-ink-2 hover:text-ink'
                  }`}
                >
                  {config.unlockAllPreview ? (
                    <Unlock className="w-3 h-3" />
                  ) : (
                    <Lock className="w-3 h-3" />
                  )}
                  {config.unlockAllPreview
                    ? '已解锁全部道具预览'
                    : `按亲密度解锁 (当前 Lv.${intimacyLevel}) · 全解锁预览`}
                </button>
              </div>

              <button
                type="button"
                disabled={config.equippedProps.length === 0}
                onClick={() => {
                  const nextMode = !propEditMode;
                  onChangePropEditMode(nextMode);
                  if (nextMode && !activeTargetPropId && config.equippedProps[0]) {
                    onSelectEditPropId(config.equippedProps[0]);
                  }
                }}
                className={`inline-flex items-center gap-1.5 h-7 px-3 rounded-lg border text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-40 ${
                  propEditMode
                    ? 'bg-brand text-white border-brand shadow-xs'
                    : 'bg-brand-soft text-brand-text border-brand-border hover:opacity-90'
                }`}
              >
                <Move className="w-3 h-3" />
                {propEditMode ? '完成挂件摆位' : '调整挂件位置'}
              </button>
            </div>

            {/* Compact single-line auto-wear status + clickable 4-scenario previews */}
            <div className="pt-2 border-t border-line-soft flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
              <div className="min-w-0 text-ink-2 truncate">
                {resolvedDetail.autoProps.length > 0 ? (
                  <span>
                    <span className="font-semibold text-brand-text">
                      当前自动穿戴：
                    </span>
                    {resolvedDetail.autoProps
                      .map((p) => `${p.emoji} ${p.label}`)
                      .join(' · ')}
                    {previewContextScenario ? '（预览中）' : ''}
                  </span>
                ) : globalAutoEnabled && config.autoContextEnabled ? (
                  <span className="text-ink-3">
                    {resolvedDetail.skippedForSlotConflict.length > 0
                      ? '当前槽位已由手动挂件占用，自动跳过避免遮挡'
                      : '当前无触发情境（手动挂件始终优先）'}
                  </span>
                ) : (
                  <span className="text-ink-3">
                    已关闭自动穿戴，仅展示手动佩戴挂件
                  </span>
                )}
              </div>

              {onChangePreviewContextScenario && (
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-[10px] text-ink-3 mr-0.5 hidden sm:inline">
                    预览:
                  </span>
                  {AUTO_WEAR_SCENARIOS_META.map((sc) => {
                    const active = previewContextScenario === sc.id;
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        title={`${sc.label}：${sc.description}（再次点击取消预览）`}
                        aria-pressed={active}
                        onClick={() =>
                          onChangePreviewContextScenario(active ? null : sc.id)
                        }
                        className={`inline-flex items-center gap-0.5 h-6 px-2 rounded-md border text-[10.5px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-brand text-white border-brand shadow-xs'
                            : 'bg-elevated border-line text-ink-2 hover:text-ink hover:border-brand-border'
                        }`}
                      >
                        <span aria-hidden="true">{sc.emoji}</span>
                        <span>{sc.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 9 Vector SVG Props Grid (Vertical Centered Cards for Crisp 3-Col Mobile Layout) */}
          <div className="grid grid-cols-3 gap-2">
            {PAPER_DOLL_PROPS_CATALOG.map((prop) => {
              const isEquipped = config.equippedProps.includes(prop.id);
              const isUnlocked =
                config.unlockAllPreview || intimacyLevel >= prop.unlockLevel;
              const isSelectedForEdit = activeTargetPropId === prop.id;

              return (
                <button
                  key={prop.id}
                  type="button"
                  onClick={() => handleToggleEquipProp(prop.id)}
                  title={prop.contextHint}
                  className={`relative flex flex-col items-center justify-center p-2 pt-3 gap-1 rounded-xl border text-center transition-all cursor-pointer ${
                    isSelectedForEdit
                      ? 'border-brand bg-brand-soft/35 ring-1 ring-brand'
                      : isEquipped
                        ? 'border-brand-border bg-brand-soft/20'
                        : isUnlocked
                          ? 'border-line bg-surface hover:border-brand-border/60'
                          : 'border-dashed border-line bg-elevated/40 opacity-65'
                  }`}
                >
                  {isEquipped ? (
                    <span className="absolute top-1 right-1 inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-brand text-white text-[9px] font-bold leading-none">
                      <Check className="w-2.5 h-2.5" aria-hidden="true" />
                    </span>
                  ) : (
                    <span className="absolute top-1 right-1 px-1 py-0.5 rounded bg-subtle text-ink-3 text-[9px] font-mono font-semibold leading-none">
                      Lv.{prop.unlockLevel}
                    </span>
                  )}

                  <div className="w-9 h-9 rounded-lg bg-elevated border border-line-soft flex items-center justify-center shrink-0 overflow-hidden p-1 [&>svg]:max-w-full [&>svg]:max-h-full [&>svg]:w-auto [&>svg]:h-auto">
                    {renderPaperDollPropSvg(prop.id, previewPalette)}
                  </div>

                  <span className="text-xs font-semibold text-ink whitespace-nowrap leading-tight">
                    {prop.name}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Interactive Placement Controls (Scale 30%~220%, Angle -180°~+180°, Reset) */}
          {config.equippedProps.length > 0 && activeTargetPropId && activePlacement && (
            <div className="p-3 rounded-xl bg-surface border border-line space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-bold text-ink">
                    正在微调挂件：
                  </span>
                  {config.equippedProps.map((id) => {
                    const m = getPaperDollPropMeta(id);
                    const active = id === activeTargetPropId;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          onSelectEditPropId(id);
                        }}
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-brand text-white border-brand'
                            : 'bg-elevated text-ink-2 border-line hover:text-ink'
                        }`}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const nextPlacements = { ...config.placements };
                    delete nextPlacements[activeTargetPropId];
                    updateAndSave({
                      ...config,
                      placements: nextPlacements,
                    });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-elevated hover:bg-subtle border border-line text-[10.5px] font-medium text-ink-2 hover:text-ink cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  重置默认摆位
                </button>
              </div>

              <p className="text-[10.5px] text-brand-text">
                提示：在左侧角色预览框内直接点选任意已佩戴挂件，即可拖动本体调整位置、拖四角圆点缩放（30%~220%）、拖顶部旋转柄旋转（-180°~+180°，0°±4° 自动磁吸回正），点空白处取消选中。
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-ink-2">缩放大小 (30% ~ 220%)</span>
                    <span className="font-mono font-bold text-ink">
                      {Math.round(activePlacement.scale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={220}
                    step={5}
                    value={Math.round(activePlacement.scale * 100)}
                    onChange={(e) => {
                      const nextScale = Number(e.target.value) / 100;
                      updateAndSave({
                        ...config,
                        placements: {
                          ...config.placements,
                          [activeTargetPropId]: clampPropPlacement(
                            { ...activePlacement, scale: nextScale },
                            activePlacement
                          ),
                        },
                      });
                    }}
                    className="w-full accent-brand cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-ink-2">旋转角度 (-180° ~ +180°)</span>
                    <span className="font-mono font-bold text-ink">
                      {activePlacement.rotationDeg}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={activePlacement.rotationDeg}
                    onChange={(e) => {
                      const nextRot = Number(e.target.value);
                      updateAndSave({
                        ...config,
                        placements: {
                          ...config.placements,
                          [activeTargetPropId]: clampPropPlacement(
                            { ...activePlacement, rotationDeg: nextRot },
                            activePlacement
                          ),
                        },
                      });
                    }}
                    className="w-full accent-brand cursor-pointer"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

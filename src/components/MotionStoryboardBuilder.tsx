import {
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Hand,
  Plus,
  RotateCcw,
  Sliders,
  Smile,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { PaperDollPropId } from '../types/companion';
import { PAPER_DOLL_PROPS_CATALOG } from '../utils/paperDollProps';
import {
  findStageIndexAtProgress,
  getStagePreviewProgress,
  normalizeStoryboardStages,
  type MotionDisplayMode,
  type MotionEasingType,
  type MotionEmotionType,
  type MotionHandPose,
  type MotionStoryboardHandSide,
  type MotionStoryboardStage,
  type MotionSymbolPos,
  type MotionSymbolType,
} from '../utils/motionScriptRuntime';

export interface MotionStoryboardBuilderProps {
  displayMode?: MotionDisplayMode;
  stages: MotionStoryboardStage[];
  /** Current timeline progress (0 ~ 1) when scrubbing or playing */
  activeProgress: number | null;
  /** True when the slot currently holds handwritten/AI custom JS that differs from compiled stages */
  showCustomJsWarning: boolean;
  /** Called whenever user edits a stage or drags a slider; triggers live preview freeze at targetProgress */
  onChangeStages: (
    nextStages: MotionStoryboardStage[],
    targetProgress: number
  ) => void;
  /** Called when user clicks a stage card/segment to inspect its pose on the preview canvas */
  onSelectStagePreview: (targetProgress: number) => void;
  /** Called when user clicks "从当前槽位重置为默认分镜" in the custom JS warning banner */
  onResetToDefaultStages: () => void;
}

const EMOTION_OPTIONS: ReadonlyArray<{
  value: MotionEmotionType;
  label: string;
}> = [
  { value: 'happy', label: '开心 happy' },
  { value: 'gentle', label: '温柔 gentle' },
  { value: 'shy', label: '害羞 shy' },
  { value: 'angry', label: '生气 angry' },
  { value: 'cold', label: '冷漠 cold' },
  { value: 'neutral', label: '自然 neutral' },
];

const HAND_SIDE_OPTIONS: ReadonlyArray<{
  value: MotionStoryboardHandSide;
  label: string;
}> = [
  { value: 'none', label: '无' },
  { value: 'left', label: '左手' },
  { value: 'right', label: '右手' },
  { value: 'both', label: '双手' },
];

const HAND_POSE_OPTIONS: ReadonlyArray<{
  value: MotionHandPose;
  label: string;
}> = [
  { value: 'clasp', label: '合手 clasp' },
  { value: 'clap', label: '鼓掌 clap' },
  { value: 'coverMouth', label: '捂嘴 coverMouth' },
  { value: 'pat', label: '轻拍 pat' },
  { value: 'wave', label: '挥手 wave' },
  { value: 'fold', label: '抱胸 fold' },
  { value: 'fist', label: '握拳 fist' },
  { value: 'raise', label: '抬手 raise' },
  { value: 'down', label: '放下 down' },
];

const SYMBOL_OPTIONS: ReadonlyArray<{
  value: MotionSymbolType | null;
  icon: string;
  label: string;
}> = [
  { value: null, icon: '∅', label: '无' },
  { value: 'anger', icon: '💢', label: 'anger 青筋' },
  { value: 'blush', icon: '///', label: 'blush 害羞' },
  { value: 'heart', icon: '❤️', label: 'heart 爱心' },
  { value: 'sweat', icon: '💧', label: 'sweat 冷汗' },
  { value: 'sparkle', icon: '✨', label: 'sparkle 星芒' },
  { value: 'laugh', icon: '😆', label: 'laugh 爆笑' },
  { value: 'flower', icon: '🌸', label: 'flower 小花' },
  { value: 'steam', icon: '💨', label: 'steam 蒸汽' },
  { value: 'note', icon: '🎵', label: 'note 音符' },
  { value: 'alert', icon: '！？', label: 'alert 惊叹' },
  { value: 'dots', icon: '…', label: 'dots 无语' },
];

const SYMBOL_POS_OPTIONS: ReadonlyArray<{
  value: MotionSymbolPos;
  label: string;
}> = [
  { value: 'forehead', label: '额头 forehead' },
  { value: 'cheek', label: '脸颊 cheek' },
  { value: 'side', label: '头侧 side' },
];

const EASING_OPTIONS: ReadonlyArray<{
  value: MotionEasingType;
  label: string;
}> = [
  { value: 'easeInOut', label: '自然平滑 easeInOut' },
  { value: 'easeOut', label: '利落快出 easeOut' },
  { value: 'easeOutBack', label: 'Q弹回弹 easeOutBack' },
];

const SEGMENT_TONES = [
  'bg-brand/20 text-brand-text border-brand/40',
  'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
  'bg-amber-500/18 text-amber-700 dark:text-amber-300 border-amber-500/40',
  'bg-purple-500/18 text-purple-700 dark:text-purple-300 border-purple-500/40',
];

const MIN_SPAN = 10;

export function MotionStoryboardBuilder({
  displayMode = 'live2d',
  stages,
  activeProgress,
  showCustomJsWarning,
  onChangeStages,
  onSelectStagePreview,
  onResetToDefaultStages,
}: MotionStoryboardBuilderProps) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [showAdvancedSliders, setShowAdvancedSliders] = useState(false);
  const [draggingDividerIdx, setDraggingDividerIdx] = useState<number | null>(
    null
  );
  const barRef = useRef<HTMLDivElement | null>(null);

  const safeSelectedIdx = Math.min(
    Math.max(0, selectedIdx),
    Math.max(0, stages.length - 1)
  );

  // Determine which stage is currently active during timeline playback / scrubbing
  const playbackHighlightIdx =
    typeof activeProgress === 'number'
      ? findStageIndexAtProgress(stages, activeProgress)
      : null;

  const commitStages = (
    nextRaw: MotionStoryboardStage[],
    focusIdx = safeSelectedIdx
  ) => {
    const normalized = normalizeStoryboardStages(nextRaw);
    const clampedIdx = Math.min(Math.max(0, focusIdx), normalized.length - 1);
    const targetProg = getStagePreviewProgress(normalized[clampedIdx]);
    onChangeStages(normalized, targetProg);
  };

  const updateStagePatch = (
    idx: number,
    patch: Partial<MotionStoryboardStage>
  ) => {
    const next = stages.map((s, i) => (i === idx ? { ...s, ...patch } : { ...s }));
    setSelectedIdx(idx);
    commitStages(next, idx);
  };

  const updateDividerBoundary = (dividerIdx: number, rawNewPct: number) => {
    if (dividerIdx < 0 || dividerIdx >= stages.length - 1) return;
    const prevStart = stages[dividerIdx].startPct;
    const nextEnd = stages[dividerIdx + 1].endPct;
    const minVal = prevStart + MIN_SPAN;
    const maxVal = nextEnd - MIN_SPAN;
    const clamped = Math.round(Math.max(minVal, Math.min(maxVal, rawNewPct)));

    const next = stages.map((s, i) => {
      if (i === dividerIdx) {
        return { ...s, endPct: clamped };
      }
      if (i === dividerIdx + 1) {
        return { ...s, startPct: clamped };
      }
      return { ...s };
    });
    commitStages(next, dividerIdx);
  };

  const handleBarPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingDividerIdx === null) return;
    const bar = barRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((e.clientX - rect.left) / rect.width) * 100;
    updateDividerBoundary(draggingDividerIdx, pct);
  };

  const handleBarPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingDividerIdx === null) return;
    setDraggingDividerIdx(null);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const handleAddStage = () => {
    if (stages.length >= 4) return;
    // Split the widest stage into two balanced halves
    let widestIdx = 0;
    let widestSpan = 0;
    stages.forEach((s, idx) => {
      const span = s.endPct - s.startPct;
      if (span > widestSpan) {
        widestSpan = span;
        widestIdx = idx;
      }
    });
    const target = stages[widestIdx];
    const midPct = Math.round((target.startPct + target.endPct) / 2);
    const insertedStage: MotionStoryboardStage = {
      ...target,
      id: `s${Date.now().toString(36).slice(-3)}`,
      label: stages.length === 2 ? '主动作' : '转折',
      startPct: midPct,
      endPct: target.endPct,
    };
    const next = [...stages];
    next[widestIdx] = { ...target, endPct: midPct };
    next.splice(widestIdx + 1, 0, insertedStage);
    const newFocusIdx = widestIdx + 1;
    setSelectedIdx(newFocusIdx);
    commitStages(next, newFocusIdx);
  };

  const handleDeleteStage = (idx: number) => {
    if (stages.length <= 2) return;
    const next = stages.filter((_, i) => i !== idx).map((s) => ({ ...s }));
    if (idx === 0) {
      next[0].startPct = 0;
    } else {
      next[idx - 1].endPct = stages[idx].endPct;
    }
    const newFocusIdx = Math.max(0, idx - 1);
    setSelectedIdx(newFocusIdx);
    commitStages(next, newFocusIdx);
  };

  const handleSelectStage = (idx: number) => {
    setSelectedIdx(idx);
    const st = stages[idx];
    if (st) {
      onSelectStagePreview(getStagePreviewProgress(st));
    }
  };

  return (
    <div className="space-y-3" data-testid="motion-storyboard-builder">
      {/* Gentle Notice When Slot Has Custom Handwritten JS */}
      {showCustomJsWarning && (
        <div
          role="status"
          className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-800 dark:text-amber-200 leading-relaxed"
        >
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <AlertTriangle
              className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400"
              aria-hidden="true"
            />
            <span>
              当前代码为自定义 JS，使用分镜编辑器保存将覆盖原代码；也可以点「从当前槽位重置为默认分镜」开始可视化编排。
            </span>
          </div>
          <button
            type="button"
            onClick={onResetToDefaultStages}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-surface hover:bg-subtle border border-amber-500/40 text-[11px] font-semibold text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            从当前槽位重置为默认分镜
          </button>
        </div>
      )}

      {/* TOP VISUAL TIME-SEGMENT BAR (0% ~ 100%) */}
      <div className="p-3 rounded-xl bg-elevated/60 border border-line-soft space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-ink">
              可视化时间分段条 (0% ~ 100%)
            </span>
            <span className="text-[11px] text-ink-3">
              拖动分隔竖线调整各阶段时长占比，点击色块切换并定格预览
            </span>
          </div>

          <button
            type="button"
            disabled={stages.length >= 4}
            onClick={handleAddStage}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-surface hover:bg-brand-soft disabled:opacity-45 border border-line hover:border-brand/60 text-[11px] font-semibold text-ink hover:text-brand-text transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
          >
            <Plus className="w-3 h-3" aria-hidden="true" />
            新增阶段 ({stages.length}/4)
          </button>
        </div>

        {/* Multi-Segment Bar with Draggable Dividers & Playhead Indicator */}
        <div
          ref={barRef}
          onPointerMove={handleBarPointerMove}
          onPointerUp={handleBarPointerUp}
          onPointerCancel={handleBarPointerUp}
          className="relative h-10 w-full rounded-xl bg-surface border border-line overflow-hidden flex select-none touch-none"
        >
          {stages.map((st, idx) => {
            const spanPct = Math.max(5, st.endPct - st.startPct);
            const isSelected = safeSelectedIdx === idx;
            const isPlayingHere = playbackHighlightIdx === idx;
            const toneClass = SEGMENT_TONES[idx % SEGMENT_TONES.length];

            return (
              <button
                key={st.id}
                type="button"
                onClick={() => handleSelectStage(idx)}
                style={{ width: `${spanPct}%` }}
                className={`relative h-full px-1.5 flex flex-col items-center justify-center border-r last:border-r-0 transition-all cursor-pointer overflow-hidden ${toneClass} ${
                  isPlayingHere
                    ? 'ring-2 ring-inset ring-brand font-bold shadow-inner'
                    : isSelected
                      ? 'ring-1 ring-inset ring-brand/70 font-semibold'
                      : 'opacity-85 hover:opacity-100'
                }`}
              >
                <span className="text-[11px] leading-tight truncate max-w-full">
                  阶段 {idx + 1} · {st.label}
                </span>
                <span className="text-[9.5px] font-mono tabular-nums opacity-85 truncate max-w-full">
                  {st.startPct}%~{st.endPct}%
                </span>
              </button>
            );
          })}

          {/* Draggable Divider Handles Between Adjacent Stages */}
          {stages.slice(0, -1).map((st, idx) => (
            <div
              key={`div-${st.id}`}
              role="separator"
              aria-orientation="vertical"
              aria-label={`拖动调整阶段 ${idx + 1} 与阶段 ${idx + 2} 的分界百分比`}
              aria-valuenow={st.endPct}
              aria-valuemin={st.startPct + MIN_SPAN}
              aria-valuemax={stages[idx + 1].endPct - MIN_SPAN}
              tabIndex={0}
              style={{ left: `${st.endPct}%` }}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                barRef.current?.setPointerCapture(e.pointerId);
                setDraggingDividerIdx(idx);
              }}
              className="absolute top-0 bottom-0 -translate-x-1/2 w-3.5 z-10 flex items-center justify-center cursor-ew-resize group"
            >
              <span className="w-1 h-6 rounded-full bg-ink-2/70 group-hover:bg-brand group-active:bg-brand shadow-xs transition-colors" />
            </div>
          ))}

          {/* Live Playhead Needle Overlay */}
          {typeof activeProgress === 'number' && (
            <div
              aria-hidden="true"
              style={{
                left: `${Math.max(0, Math.min(100, activeProgress * 100))}%`,
              }}
              className="pointer-events-none absolute top-0 bottom-0 -translate-x-1/2 w-0.5 bg-brand z-20 shadow-sm"
            >
              <span className="block w-2 h-2 -ml-[3px] rounded-full bg-brand" />
            </div>
          )}
        </div>
      </div>

      {/* STAGE ACCORDION CARDS (2 ~ 4 Stages) */}
      <div className="space-y-2.5">
        {stages.map((st, idx) => {
          const isExpanded = safeSelectedIdx === idx;
          const isPlayingHere = playbackHighlightIdx === idx;
          const emotionLabel =
            EMOTION_OPTIONS.find((e) => e.value === st.emotion)?.label ??
            st.emotion;
          const handLabel =
            st.handSide === 'none'
              ? '无手势'
              : `${
                  HAND_SIDE_OPTIONS.find((h) => h.value === st.handSide)?.label ??
                  st.handSide
                }·${st.handPose}`;
          const symbolOption = SYMBOL_OPTIONS.find(
            (s) => s.value === st.symbolType
          );

          return (
            <div
              key={st.id}
              data-testid={`storyboard-stage-card-${idx}`}
              className={`rounded-2xl border transition-all overflow-hidden ${
                isPlayingHere
                  ? 'bg-surface border-brand ring-2 ring-brand/25 shadow-sm'
                  : isExpanded
                    ? 'bg-surface border-brand/70 shadow-xs'
                    : 'bg-elevated/50 border-line hover:border-brand/40'
              }`}
            >
              {/* Stage Card Header (Click to Expand & Scrub Preview) */}
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-elevated/40">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => handleSelectStage(idx)}
                  className="flex-1 min-w-0 flex items-center gap-2 text-left flex-wrap cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-brand-soft border border-brand-border text-[11px] font-bold text-brand-text whitespace-nowrap">
                    阶段 {idx + 1} · {st.label}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-ink tabular-nums whitespace-nowrap">
                    {st.startPct}% ~ {st.endPct}%
                  </span>
                  {isPlayingHere && (
                    <span className="px-2 py-0.5 rounded-full bg-brand text-white text-[10px] font-bold whitespace-nowrap">
                      当前帧高亮
                    </span>
                  )}
                  <span className="text-[11px] text-ink-3 truncate">
                    {emotionLabel}
                    {displayMode === 'live2d' ? ` · ${handLabel}` : ''}
                    {displayMode === 'paper2d' && st.tempPropId
                      ? ` · 道具:${st.tempPropId}`
                      : ''}
                    {' · '}
                    {symbolOption && symbolOption.value
                      ? `${symbolOption.icon} ${symbolOption.value}`
                      : '无符号'}{' '}
                    · {st.easing}
                  </span>
                </button>

                <div className="flex items-center gap-1.5 shrink-0">
                  {stages.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteStage(idx)}
                      title="删除此阶段并自动合并时间占比"
                      aria-label={`删除阶段 ${idx + 1}`}
                      className="inline-flex items-center gap-0.5 h-6 px-2 rounded-md border border-line bg-surface hover:bg-err-bg hover:border-err-border text-[10.5px] font-medium text-ink-3 hover:text-err-text transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      删除
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSelectStage(idx)}
                    aria-label={isExpanded ? '当前已展开' : '展开编辑此阶段'}
                    className="inline-flex items-center gap-0.5 h-6 px-2 rounded-md border border-line bg-surface hover:bg-subtle text-[10.5px] font-medium text-ink-2 cursor-pointer"
                  >
                    {isExpanded ? (
                      <>
                        编辑中
                        <ChevronUp className="w-3 h-3" aria-hidden="true" />
                      </>
                    ) : (
                      <>
                        展开
                        <ChevronDown className="w-3 h-3" aria-hidden="true" />
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Stage Controls Body */}
              {isExpanded && (
                <div className="p-3.5 border-t border-line-soft space-y-3.5">
                  {/* Row 0: Stage Name + Time Boundary Slider + Easing Curve */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-2.5 rounded-xl bg-elevated/45 border border-line-soft">
                    <div className="space-y-1">
                      <label className="block text-[10.5px] font-semibold text-ink-2">
                        阶段名称
                      </label>
                      <input
                        type="text"
                        value={st.label}
                        maxLength={12}
                        onChange={(e) =>
                          updateStagePatch(idx, { label: e.target.value })
                        }
                        className="w-full h-7 px-2.5 rounded-lg bg-surface border border-line text-xs text-ink focus:outline-none focus:border-brand"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10.5px]">
                        <span className="font-semibold text-ink-2">
                          阶段区间占比
                        </span>
                        <span className="font-mono font-semibold text-ink tabular-nums">
                          {st.startPct}% ~ {st.endPct}%
                        </span>
                      </div>
                      {idx < stages.length - 1 ? (
                        <input
                          type="range"
                          aria-label={`阶段 ${idx + 1} 结束百分比`}
                          min={st.startPct + MIN_SPAN}
                          max={stages[idx + 1].endPct - MIN_SPAN}
                          step={1}
                          value={st.endPct}
                          onChange={(e) =>
                            updateDividerBoundary(idx, Number(e.target.value))
                          }
                          className="w-full accent-brand cursor-pointer"
                        />
                      ) : (
                        <div className="h-7 flex items-center text-[10.5px] text-ink-3">
                          末阶段自动收束至 100%
                        </div>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[10.5px] font-semibold text-ink-2">
                        5. 阶段节奏与缓动曲线
                      </label>
                      <select
                        aria-label="阶段过渡缓动曲线"
                        value={st.easing}
                        onChange={(e) =>
                          updateStagePatch(idx, {
                            easing: e.target.value as MotionEasingType,
                          })
                        }
                        className="w-full h-7 px-2 rounded-lg bg-surface border border-line text-xs font-medium text-ink focus:outline-none focus:border-brand cursor-pointer"
                      >
                        {EASING_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* 1. Emotion Radio Capsules (setEmotion) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-ink">
                      <Smile
                        className="w-3.5 h-3.5 text-brand-text"
                        aria-hidden="true"
                      />
                      1. 大表情 (setEmotion)
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {EMOTION_OPTIONS.map((opt) => {
                        const active = st.emotion === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() =>
                              updateStagePatch(idx, { emotion: opt.value })
                            }
                            className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                              active
                                ? 'bg-brand text-white border-brand shadow-2xs'
                                : 'bg-elevated border-line text-ink-2 hover:border-brand/60 hover:text-brand-text'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 2. Hand Gesture Controls (setHand) — Live2D only */}
                  {displayMode === 'live2d' && (
                    <div className="space-y-2 p-2.5 rounded-xl bg-elevated/35 border border-line-soft">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-ink">
                          <Hand
                            className="w-3.5 h-3.5 text-brand-text"
                            aria-hidden="true"
                          />
                          2. 手势动作 (setHand)
                        </span>
                        <div className="inline-flex p-0.5 rounded-lg bg-subtle border border-line">
                          {HAND_SIDE_OPTIONS.map((sideOpt) => {
                            const active = st.handSide === sideOpt.value;
                            return (
                              <button
                                key={sideOpt.value}
                                type="button"
                                onClick={() =>
                                  updateStagePatch(idx, {
                                    handSide: sideOpt.value,
                                  })
                                }
                                className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                  active
                                    ? 'bg-brand text-white shadow-2xs'
                                    : 'text-ink-2 hover:text-ink'
                                }`}
                              >
                                {sideOpt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {st.handSide !== 'none' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <div className="space-y-1">
                            <label className="block text-[10.5px] font-medium text-ink-2">
                              手势姿态 (pose)
                            </label>
                            <select
                              aria-label="手势姿态选择"
                              value={st.handPose}
                              onChange={(e) =>
                                updateStagePatch(idx, {
                                  handPose: e.target.value as MotionHandPose,
                                })
                              }
                              className="w-full h-7 px-2 rounded-lg bg-surface border border-line text-xs font-medium text-ink focus:outline-none focus:border-brand cursor-pointer"
                            >
                              {HAND_POSE_OPTIONS.map((p) => (
                                <option key={p.value} value={p.value}>
                                  {p.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span className="font-medium text-ink-2">
                                动作力度 (strength)
                              </span>
                              <span className="font-mono font-semibold text-ink tabular-nums">
                                {st.handStrength.toFixed(2)}
                              </span>
                            </div>
                            <input
                              type="range"
                              aria-label="手势动作力度"
                              min={0}
                              max={1}
                              step={0.05}
                              value={st.handStrength}
                              onChange={(e) =>
                                updateStagePatch(idx, {
                                  handStrength: Number(e.target.value),
                                })
                              }
                              className="w-full accent-brand cursor-pointer"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 2D Paper Doll Bounce / Offset / Tilt Sliders (paper2d only) */}
                  {displayMode === 'paper2d' && (
                    <div className="space-y-2.5 p-2.5 rounded-xl bg-elevated/35 border border-line-soft">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-ink">
                          <Sliders
                            className="w-3.5 h-3.5 text-brand-text"
                            aria-hidden="true"
                          />
                          2. 2D 位移 / 弹跳 / 倾角运镜 (setOffset)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateStagePatch(idx, {
                              offsetY: 0,
                              offsetRot: 0,
                            })
                          }
                          className="text-[10.5px] font-medium text-ink-3 hover:text-brand-text cursor-pointer"
                        >
                          运镜归零
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-0.5">
                          <div className="flex items-center justify-between text-[10.5px]">
                            <span className="text-ink-2">
                              弹跳 / 升降幅度 y (-0.04~0.03)
                            </span>
                            <span className="font-mono font-semibold text-ink tabular-nums">
                              {st.offsetY.toFixed(3)}
                            </span>
                          </div>
                          <input
                            type="range"
                            aria-label="弹跳或升降幅度 y"
                            min={-0.04}
                            max={0.03}
                            step={0.002}
                            value={st.offsetY}
                            onChange={(e) =>
                              updateStagePatch(idx, {
                                offsetY: Number(e.target.value),
                              })
                            }
                            className="w-full accent-brand cursor-pointer"
                          />
                        </div>

                        <div className="space-y-0.5">
                          <div className="flex items-center justify-between text-[10.5px]">
                            <span className="text-ink-2">
                              角色侧倾角度 rot (-3°~3°)
                            </span>
                            <span className="font-mono font-semibold text-ink tabular-nums">
                              {st.offsetRot.toFixed(1)}°
                            </span>
                          </div>
                          <input
                            type="range"
                            aria-label="角色侧倾角度 rot"
                            min={-3}
                            max={3}
                            step={0.2}
                            value={st.offsetRot}
                            onChange={(e) =>
                              updateStagePatch(idx, {
                                offsetRot: Number(e.target.value),
                              })
                            }
                            className="w-full accent-brand cursor-pointer"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 3. Head, Body (& EyeBall in Live2D) Pose Sliders */}
                  {displayMode !== 'paper2d' && (
                    <div className="space-y-2.5 p-2.5 rounded-xl bg-elevated/35 border border-line-soft">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-ink">
                          <Sliders
                            className="w-3.5 h-3.5 text-brand-text"
                            aria-hidden="true"
                          />
                          {displayMode === 'live2d'
                            ? '3. 头部与躯干姿态 (setHead / setBody / setEyeBall)'
                            : '2. 头部、躯干与位移姿态 (setHead / setBody / setOffset)'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateStagePatch(idx, {
                              headX: 0,
                              headY: 0,
                              headZ: 0,
                              bodyX: 0,
                              bodyY: 0,
                              bodyZ: 0,
                              eyeBallX: 0,
                              eyeBallY: 0,
                              offsetY: 0,
                              offsetRot: 0,
                            })
                          }
                          className="text-[10.5px] font-medium text-ink-3 hover:text-brand-text cursor-pointer"
                        >
                          本段姿态归零
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {/* Head X/Y/Z */}
                        {(
                          [
                            { key: 'headX', label: '头部左右 X', min: -28, max: 28 },
                            { key: 'headY', label: '头部俯仰 Y', min: -28, max: 28 },
                            { key: 'headZ', label: '头部歪头 Z', min: -28, max: 28 },
                          ] as const
                        ).map((item) => (
                          <div key={item.key} className="space-y-0.5">
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span className="text-ink-2">{item.label}</span>
                              <span className="font-mono font-semibold text-ink tabular-nums">
                                {st[item.key]}°
                              </span>
                            </div>
                            <input
                              type="range"
                              aria-label={item.label}
                              min={item.min}
                              max={item.max}
                              step={1}
                              value={st[item.key]}
                              onChange={(e) =>
                                updateStagePatch(idx, {
                                  [item.key]: Number(e.target.value),
                                })
                              }
                              className="w-full accent-brand cursor-pointer"
                            />
                          </div>
                        ))}

                        {/* Body X/Y/Z */}
                        {(
                          [
                            { key: 'bodyX', label: '躯干转向 X', min: -14, max: 14 },
                            { key: 'bodyY', label: '躯干俯仰 Y', min: -14, max: 14 },
                            { key: 'bodyZ', label: '躯干倾斜 Z', min: -14, max: 14 },
                          ] as const
                        ).map((item) => (
                          <div key={item.key} className="space-y-0.5">
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span className="text-ink-2">{item.label}</span>
                              <span className="font-mono font-semibold text-ink tabular-nums">
                                {st[item.key]}°
                              </span>
                            </div>
                            <input
                              type="range"
                              aria-label={item.label}
                              min={item.min}
                              max={item.max}
                              step={1}
                              value={st[item.key]}
                              onChange={(e) =>
                                updateStagePatch(idx, {
                                  [item.key]: Number(e.target.value),
                                })
                              }
                              className="w-full accent-brand cursor-pointer"
                            />
                          </div>
                        ))}
                      </div>

                      {/* EyeBall X / Y — Live2D only */}
                      {displayMode === 'live2d' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 border-t border-line-soft">
                          {(
                            [
                              { key: 'eyeBallX', label: '眼球视线水平 X (-1~1)' },
                              { key: 'eyeBallY', label: '眼球视线垂直 Y (-1~1)' },
                            ] as const
                          ).map((item) => (
                            <div key={item.key} className="space-y-0.5">
                              <div className="flex items-center justify-between text-[10.5px]">
                                <span className="text-ink-2">{item.label}</span>
                                <span className="font-mono font-semibold text-ink tabular-nums">
                                  {st[item.key].toFixed(2)}
                                </span>
                              </div>
                              <input
                                type="range"
                                aria-label={item.label}
                                min={-1}
                                max={1}
                                step={0.05}
                                value={st[item.key]}
                                onChange={(e) =>
                                  updateStagePatch(idx, {
                                    [item.key]: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-brand cursor-pointer"
                              />
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Expandable Advanced Sliders: setEarTail & setBreath (Live2D only) + setOffset (Live2D & 3D) */}
                      <div className="pt-1 border-t border-line-soft">
                        <button
                          type="button"
                          onClick={() => setShowAdvancedSliders((v) => !v)}
                          className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-ink-3 hover:text-brand-text cursor-pointer"
                        >
                          {showAdvancedSliders ? (
                            <ChevronUp className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="w-3 h-3" aria-hidden="true" />
                          )}
                          {displayMode === 'live2d'
                            ? '进阶姿态滑块（耳尾 setEarTail · 呼吸 setBreath · 重心微调 setOffset）'
                            : '进阶位移滑块（弹跳升降与倾角 setOffset）'}
                        </button>

                        {showAdvancedSliders && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-2">
                            {displayMode === 'live2d' && (
                              <>
                                <div className="space-y-0.5">
                                  <div className="flex items-center justify-between text-[10.5px]">
                                    <span className="text-ink-2">
                                      耳尾配饰摆动 (-1~1)
                                    </span>
                                    <span className="font-mono font-semibold text-ink tabular-nums">
                                      {st.earTail.toFixed(2)}
                                    </span>
                                  </div>
                                  <input
                                    type="range"
                                    aria-label="耳尾配饰摆动"
                                    min={-1}
                                    max={1}
                                    step={0.05}
                                    value={st.earTail}
                                    onChange={(e) =>
                                      updateStagePatch(idx, {
                                        earTail: Number(e.target.value),
                                      })
                                    }
                                    className="w-full accent-brand cursor-pointer"
                                  />
                                </div>

                                <div className="space-y-0.5">
                                  <div className="flex items-center justify-between text-[10.5px]">
                                    <span className="text-ink-2">
                                      胸廓呼吸起伏 (0~1)
                                    </span>
                                    <span className="font-mono font-semibold text-ink tabular-nums">
                                      {st.breath.toFixed(2)}
                                    </span>
                                  </div>
                                  <input
                                    type="range"
                                    aria-label="胸廓呼吸起伏"
                                    min={0}
                                    max={1}
                                    step={0.05}
                                    value={st.breath}
                                    onChange={(e) =>
                                      updateStagePatch(idx, {
                                        breath: Number(e.target.value),
                                      })
                                    }
                                    className="w-full accent-brand cursor-pointer"
                                  />
                                </div>
                              </>
                            )}

                            <div className="space-y-0.5">
                              <div className="flex items-center justify-between text-[10.5px]">
                                <span className="text-ink-2">
                                  重心升降 y (-0.04~0.03)
                                </span>
                                <span className="font-mono font-semibold text-ink tabular-nums">
                                  {st.offsetY.toFixed(3)}
                                </span>
                              </div>
                              <input
                                type="range"
                                aria-label="重心升降 y"
                                min={-0.04}
                                max={0.03}
                                step={0.002}
                                value={st.offsetY}
                                onChange={(e) =>
                                  updateStagePatch(idx, {
                                    offsetY: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-brand cursor-pointer"
                              />
                            </div>

                            <div className="space-y-0.5">
                              <div className="flex items-center justify-between text-[10.5px]">
                                <span className="text-ink-2">
                                  重心倾角 rot (-3°~3°)
                                </span>
                                <span className="font-mono font-semibold text-ink tabular-nums">
                                  {st.offsetRot.toFixed(1)}°
                                </span>
                              </div>
                              <input
                                type="range"
                                aria-label="重心倾角 rot"
                                min={-3}
                                max={3}
                                step={0.2}
                                value={st.offsetRot}
                                onChange={(e) =>
                                  updateStagePatch(idx, {
                                    offsetRot: Number(e.target.value),
                                  })
                                }
                                className="w-full accent-brand cursor-pointer"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* 4. Mood Symbol Capsules & Position (setSymbol) */}
                  <div className="space-y-2 p-2.5 rounded-xl bg-elevated/35 border border-line-soft">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-ink">
                        <Sparkles
                          className="w-3.5 h-3.5 text-brand-text"
                          aria-hidden="true"
                        />
                        4. 心情符号与站位 (setSymbol · 自动联动符号配色与光晕)
                      </span>

                      {st.symbolType !== null && (
                        <div className="inline-flex p-0.5 rounded-lg bg-subtle border border-line">
                          {SYMBOL_POS_OPTIONS.map((posOpt) => {
                            const active = st.symbolPos === posOpt.value;
                            return (
                              <button
                                key={posOpt.value}
                                type="button"
                                onClick={() =>
                                  updateStagePatch(idx, {
                                    symbolPos: posOpt.value,
                                  })
                                }
                                className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                  active
                                    ? 'bg-brand text-white shadow-2xs'
                                    : 'text-ink-2 hover:text-ink'
                                }`}
                              >
                                {posOpt.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {SYMBOL_OPTIONS.map((sym) => {
                        const active = st.symbolType === sym.value;
                        return (
                          <button
                            key={sym.value ?? 'none'}
                            type="button"
                            onClick={() => {
                              const defaultPos: MotionSymbolPos =
                                sym.value === 'anger' || sym.value === 'sweat'
                                  ? 'forehead'
                                  : sym.value === 'blush'
                                    ? 'cheek'
                                    : st.symbolPos || 'side';
                              updateStagePatch(idx, {
                                symbolType: sym.value,
                                symbolPos: defaultPos,
                              });
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                              active
                                ? 'bg-brand text-white border-brand shadow-2xs'
                                : 'bg-surface border-line text-ink-2 hover:border-brand/60 hover:text-brand-text'
                            }`}
                          >
                            <span>{sym.icon}</span>
                            <span>{sym.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 2D Paper Doll Temporary Prop (setProp) — paper2d only */}
                  {displayMode === 'paper2d' && (
                    <div className="p-2.5 rounded-xl bg-elevated/35 border border-line-soft space-y-1">
                      <label className="block text-[11px] font-bold text-ink">
                        4. 纸娃娃临时道具挂件 (setProp · 可选)
                      </label>
                      <select
                        aria-label={`阶段 ${idx + 1} 临时道具`}
                        value={st.tempPropId ?? ''}
                        onChange={(e) => {
                          const rawVal = e.target.value;
                          updateStagePatch(idx, {
                            tempPropId: rawVal
                              ? (rawVal as PaperDollPropId)
                              : null,
                          });
                        }}
                        className="w-full h-7 px-2 rounded-lg bg-surface border border-line text-[11px] font-medium text-ink focus:outline-none focus:border-brand cursor-pointer"
                      >
                        <option value="">不触发临时道具</option>
                        {PAPER_DOLL_PROPS_CATALOG.map((prop) => (
                          <option key={prop.id} value={prop.id}>
                            {prop.name} ({prop.id})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

import {
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Eye,
  Plus,
  RotateCcw,
  User,
} from 'lucide-react';
import {
  formatPosePickerCode,
  type ManualPoseOverride,
  type MotionDisplayMode,
} from '../utils/motionScriptRuntime';

export interface PosePickerPanelProps {
  displayMode?: MotionDisplayMode;
  pose: ManualPoseOverride;
  onChangePose: (next: ManualPoseOverride) => void;
  onResetPose: () => void;
  onInsertCode: (code: string) => void;
}

type PadTarget = 'head' | 'eye';

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function PosePickerPanel({
  displayMode = 'live2d',
  pose,
  onChangePose,
  onResetPose,
  onInsertCode,
}: PosePickerPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [padTarget, setPadTarget] = useState<PadTarget>('head');
  const activePadTarget: PadTarget = displayMode === '3d' ? 'head' : padTarget;
  const [isDraggingPad, setIsDraggingPad] = useState(false);
  const padRef = useRef<HTMLDivElement | null>(null);

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const nx = clampVal(((clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    const ny = clampVal(1 - ((clientY - rect.top) / rect.height) * 2, -1, 1);

    if (activePadTarget === 'head') {
      onChangePose({
        ...pose,
        active: true,
        headX: Math.round(nx * 28),
        headY: Math.round(ny * 24),
      });
    } else {
      onChangePose({
        ...pose,
        active: true,
        eyeBallX: Math.round(nx * 100) / 100,
        eyeBallY: Math.round(ny * 100) / 100,
      });
    }
  };

  const handlePadPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingPad(true);
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePadPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingPad) return;
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePadPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isDraggingPad) return;
    setIsDraggingPad(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore if pointer capture already released
    }
  };

  // Compute handle position as percentage inside the 2D touchpad
  const handleLeftPct =
    activePadTarget === 'head'
      ? ((clampVal(pose.headX, -28, 28) / 28 + 1) / 2) * 100
      : ((clampVal(pose.eyeBallX, -1, 1) + 1) / 2) * 100;
  const handleTopPct =
    activePadTarget === 'head'
      ? ((1 - clampVal(pose.headY, -24, 24) / 24) / 2) * 100
      : ((1 - clampVal(pose.eyeBallY, -1, 1)) / 2) * 100;

  const generatedCode = formatPosePickerCode(pose, displayMode);

  return (
    <div className="rounded-xl bg-surface border border-line-soft overflow-hidden">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-subtle/60 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
            <Crosshair
              className="w-3.5 h-3.5 text-brand-text shrink-0"
              aria-hidden="true"
            />
            实时摆拍取数
          </span>
          <span className="text-[11px] text-ink-3 truncate">
            拖动触控板与滑块实时摆姿，一键生成标准代码
          </span>
          {pose.active && (
            <span className="px-2 py-0.5 rounded-md bg-brand-soft border border-brand-border text-[10px] font-semibold text-brand-text whitespace-nowrap">
              摆拍联动中
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-3 shrink-0">
          {expanded ? '收起' : '展开取数'}
          {expanded ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </span>
      </button>

      {expanded && (
        <div className="px-3.5 pb-3.5 pt-2.5 border-t border-line-soft space-y-3 bg-elevated/35">
          <div className="flex flex-col sm:flex-row gap-3.5 items-stretch sm:items-start">
            {/* 2D Gaze / Head Touchpad */}
            <div className="shrink-0 flex flex-col items-center gap-2">
              <div
                role="tablist"
                aria-label="触控板控制模式"
                className="inline-flex p-0.5 rounded-lg bg-subtle border border-line text-[11px]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activePadTarget === 'head'}
                  onClick={() => setPadTarget('head')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    activePadTarget === 'head'
                      ? 'bg-brand text-white shadow-2xs'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  <User className="w-3 h-3" aria-hidden="true" />
                  头部转向
                </button>
                {displayMode !== '3d' && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activePadTarget === 'eye'}
                    onClick={() => setPadTarget('eye')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      activePadTarget === 'eye'
                        ? 'bg-brand text-white shadow-2xs'
                        : 'text-ink-2 hover:text-ink'
                    }`}
                  >
                    <Eye className="w-3 h-3" aria-hidden="true" />
                    眼球视线
                  </button>
                )}
              </div>

              <div
                ref={padRef}
                role="slider"
                aria-label={
                  activePadTarget === 'head'
                    ? '头部转向二维触控板'
                    : '眼球视线二维触控板'
                }
                aria-valuetext={
                  activePadTarget === 'head'
                    ? `head.x ${pose.headX}, head.y ${pose.headY}`
                    : `eyeBall.x ${pose.eyeBallX}, eyeBall.y ${pose.eyeBallY}`
                }
                tabIndex={0}
                onPointerDown={handlePadPointerDown}
                onPointerMove={handlePadPointerMove}
                onPointerUp={handlePadPointerUp}
                onPointerCancel={handlePadPointerUp}
                className={`relative w-[156px] h-[156px] rounded-xl bg-surface border select-none touch-none overflow-hidden transition-colors ${
                  isDraggingPad
                    ? 'border-brand ring-2 ring-brand/20 cursor-grabbing'
                    : 'border-line hover:border-brand/60 cursor-crosshair'
                }`}
              >
                {/* Crosshair grid guides */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-line-soft"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-line-soft"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 top-1/2 w-1.5 h-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink-3/50"
                />

                {/* Edge labels */}
                <span className="pointer-events-none absolute top-1 left-1/2 -translate-x-1/2 text-[9.5px] font-medium text-ink-3">
                  上 +
                </span>
                <span className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 text-[9.5px] font-medium text-ink-3">
                  下 -
                </span>
                <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[9.5px] font-medium text-ink-3">
                  左
                </span>
                <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[9.5px] font-medium text-ink-3">
                  右
                </span>

                {/* Active coordinate handle */}
                <div
                  aria-hidden="true"
                  style={{
                    left: `${handleLeftPct}%`,
                    top: `${handleTopPct}%`,
                  }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-brand border-2 border-surface shadow-md transition-transform duration-75"
                />
              </div>

              <div className="text-[10.5px] font-mono tabular-nums text-ink-2">
                {activePadTarget === 'head'
                  ? `head x:${pose.headX}  y:${pose.headY}`
                  : `eye x:${pose.eyeBallX.toFixed(2)}  y:${pose.eyeBallY.toFixed(2)}`}
              </div>
            </div>

            {/* Common Pose Sliders + Actions */}
            <div className="flex-1 min-w-0 space-y-2.5">
              {/* Head Tilt Z */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label
                    htmlFor="pose-head-z"
                    className="font-medium text-ink-2"
                  >
                    头部歪头 z
                  </label>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {pose.headZ}°
                  </span>
                </div>
                <input
                  id="pose-head-z"
                  type="range"
                  min={-28}
                  max={28}
                  step={1}
                  value={pose.headZ}
                  onChange={(e) =>
                    onChangePose({
                      ...pose,
                      active: true,
                      headZ: Number(e.target.value),
                    })
                  }
                  className="w-full accent-brand cursor-pointer"
                />
              </div>

              {/* Body Turn X */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label
                    htmlFor="pose-body-x"
                    className="font-medium text-ink-2"
                  >
                    躯干转向 x
                  </label>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {pose.bodyX}°
                  </span>
                </div>
                <input
                  id="pose-body-x"
                  type="range"
                  min={-14}
                  max={14}
                  step={1}
                  value={pose.bodyX}
                  onChange={(e) =>
                    onChangePose({
                      ...pose,
                      active: true,
                      bodyX: Number(e.target.value),
                    })
                  }
                  className="w-full accent-brand cursor-pointer"
                />
              </div>

              {/* Body Tilt Z */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label
                    htmlFor="pose-body-z"
                    className="font-medium text-ink-2"
                  >
                    躯干倾斜 z
                  </label>
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {pose.bodyZ}°
                  </span>
                </div>
                <input
                  id="pose-body-z"
                  type="range"
                  min={-14}
                  max={14}
                  step={1}
                  value={pose.bodyZ}
                  onChange={(e) =>
                    onChangePose({
                      ...pose,
                      active: true,
                      bodyZ: Number(e.target.value),
                    })
                  }
                  className="w-full accent-brand cursor-pointer"
                />
              </div>

              {/* Code Preview */}
              <pre className="px-2.5 py-1.5 rounded-lg bg-surface border border-line-soft font-mono text-[10.5px] leading-relaxed text-brand-text overflow-x-auto whitespace-pre-wrap">
                {generatedCode}
              </pre>

              {/* Buttons */}
              <div className="flex items-center gap-2 flex-wrap pt-0.5">
                <button
                  type="button"
                  onClick={() => onInsertCode(generatedCode)}
                  className="inline-flex items-center gap-1 h-7 px-3 rounded-lg bg-brand hover:bg-brand-hover text-white text-[11px] font-semibold shadow-2xs transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  插入当前姿态代码
                </button>
                <button
                  type="button"
                  onClick={onResetPose}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-surface hover:bg-subtle border border-line text-ink-2 hover:text-ink text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  姿态归零
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

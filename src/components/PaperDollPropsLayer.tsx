import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type {
  PaperDollPropId,
  SpriteVariant,
} from '../types/companion';
import type { UiTheme } from '../types/quiz';
import {
  clampPropPlacement,
  getPaperDollPropMeta,
  resolvePaperDollPropViewportLayout,
  snapPropRotation,
  viewportDeltaToUncroppedPropDelta,
  type CharacterNormalCropConfig,
  type PaperDollPropPlacement,
} from '../utils/paperDollProps';
import type {
  ImageFitMetrics,
  MoodFaceAnchorOffset,
  PaperDollHeadBounds,
} from '../utils/moodFaceAnchor';

interface PaperDollPropsLayerProps {
  activeProps: PaperDollPropId[];
  /** Subset of props currently worn via contextual auto-wear (for smooth fade transitions) */
  autoPropIds?: PaperDollPropId[];
  placements: Partial<Record<PaperDollPropId, PaperDollPropPlacement>>;
  variant: SpriteVariant;
  theme: UiTheme;
  /** Detected character head bounds so every prop fits head/body size & position */
  headBounds?: PaperDollHeadBounds | null;
  /** User per-character face calibration offset & spread */
  faceAnchorOffset?: MoodFaceAnchorOffset | null;
  /** Active Normal crop preset/scale/offset (ignored in Chibi) */
  cropConfig?: CharacterNormalCropConfig | null;
  /** Stage & rendered sprite metrics (with reuseScale=1 when inside parent transform) */
  imageFitMetrics?: ImageFitMetrics | null;
  /** Deprecated compatibility prop — layer now renders unscaled outside crop clipping */
  viewportScale?: number;
  /** When true, clicking/tapping props directly selects & manipulates them */
  interactive?: boolean;
  /** Legacy alias for interactive mode */
  editMode?: boolean;
  selectedEditPropId?: PaperDollPropId | null;
  onSelectEditProp?: (propId: PaperDollPropId) => void;
  onUpdatePlacement?: (
    propId: PaperDollPropId,
    next: PaperDollPropPlacement
  ) => void;
}

interface ThemePropPalette {
  accent: string;
  accentSoft: string;
  stroke: string;
  gold: string;
  dark: string;
}

function getThemePropPalette(theme: UiTheme): ThemePropPalette {
  switch (theme) {
    case 'sakura':
      return {
        accent: '#f472b6',
        accentSoft: '#fbcfe8',
        stroke: '#831843',
        gold: '#fbbf24',
        dark: '#3b0764',
      };
    case 'kuromi':
      return {
        accent: '#c084fc',
        accentSoft: '#f3e8ff',
        stroke: '#3b0764',
        gold: '#f472b6',
        dark: '#1e1b4b',
      };
    case 'midnight':
      return {
        accent: '#38bdf8',
        accentSoft: '#bae6fd',
        stroke: '#0c4a6e',
        gold: '#facc15',
        dark: '#0f172a',
      };
    case 'butter':
      return {
        accent: '#f59e0b',
        accentSoft: '#fef3c7',
        stroke: '#78350f',
        gold: '#fbbf24',
        dark: '#451a03',
      };
    default:
      return {
        accent: '#3b82f6',
        accentSoft: '#dbeafe',
        stroke: '#1e3a8a',
        gold: '#f59e0b',
        dark: '#1e293b',
      };
  }
}

export function renderPaperDollPropSvg(
  propId: PaperDollPropId,
  palette: ThemePropPalette,
  size?: { widthPx: number; heightPx: number }
) {
  const sizeStyle = size
    ? { width: `${size.widthPx}px`, height: `${size.heightPx}px` }
    : undefined;
  const cls = (fallback: string) =>
    `${size ? 'block shrink-0' : fallback} overflow-visible drop-shadow-xs`;

  switch (propId) {
    case 'sleepCap':
      return (
        <svg
          viewBox="0 0 80 60"
          className={cls('w-12 h-9')}
          style={sizeStyle}
          aria-hidden="true"
        >
          {/* Curved nightcap body */}
          <path
            d="M14 44 C16 18, 46 8, 66 26 C54 26, 44 34, 48 44 Z"
            fill={palette.accent}
            stroke={palette.stroke}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          {/* White fluffy brim */}
          <rect
            x="10"
            y="40"
            width="42"
            height="10"
            rx="5"
            fill="#ffffff"
            stroke={palette.stroke}
            strokeWidth="2.2"
          />
          {/* Pom-pom ball */}
          <circle
            cx="68"
            cy="27"
            r="6.5"
            fill="#ffffff"
            stroke={palette.stroke}
            strokeWidth="2.2"
          />
          {/* Tiny star decal */}
          <circle cx="32" cy="28" r="2.2" fill={palette.gold} />
          <circle cx="42" cy="22" r="1.6" fill="#ffffff" />
        </svg>
      );

    case 'coffee':
      return (
        <svg
          viewBox="0 0 64 64"
          className={cls('w-9 h-9')}
          style={sizeStyle}
          aria-hidden="true"
        >
          {/* Rising steam waves */}
          <path
            d="M24 16 C22 11, 27 9, 25 4 M34 15 C32 10, 37 8, 35 3"
            fill="none"
            stroke="#ffffff"
            strokeWidth="2.2"
            strokeLinecap="round"
            opacity="0.9"
          />
          {/* Cup handle */}
          <path
            d="M44 26 H50 A6 6 0 0 1 50 40 H43"
            fill="none"
            stroke={palette.stroke}
            strokeWidth="3"
            strokeLinecap="round"
          />
          {/* Mug body */}
          <path
            d="M16 21 H45 L42 47 A7 7 0 0 1 35 53 H26 A7 7 0 0 1 19 47 Z"
            fill="#ffffff"
            stroke={palette.stroke}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          {/* Warm sleeve with medical cross / heart */}
          <path
            d="M17.5 31 H43.5 L42.2 42 H18.8 Z"
            fill={palette.accentSoft}
            stroke={palette.stroke}
            strokeWidth="1.8"
          />
          <circle cx="30.5" cy="36.5" r="2.6" fill={palette.accent} />
        </svg>
      );

    case 'sunglasses':
      return (
        <svg
          viewBox="0 0 96 36"
          className={cls('w-13 h-6')}
          style={sizeStyle}
          aria-hidden="true"
        >
          {/* Top frame bar */}
          <path
            d="M6 10 H90"
            stroke={palette.gold}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          {/* Left polygon cool lens */}
          <polygon
            points="10,10 43,10 39,27 15,27"
            fill={palette.dark}
            stroke={palette.gold}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          {/* Right polygon cool lens */}
          <polygon
            points="53,10 86,10 81,27 57,27"
            fill={palette.dark}
            stroke={palette.gold}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          {/* Diagonal lens shine */}
          <line
            x1="18"
            y1="23"
            x2="28"
            y2="13"
            stroke="#ffffff"
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity="0.85"
          />
          <line
            x1="61"
            y1="23"
            x2="71"
            y2="13"
            stroke="#ffffff"
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity="0.85"
          />
        </svg>
      );

    case 'crown':
      return (
        <svg
          viewBox="0 0 80 54"
          className={cls('w-11 h-8')}
          style={sizeStyle}
          aria-hidden="true"
        >
          <path
            d="M12 42 L8 18 L27 29 L40 10 L53 29 L72 18 L68 42 Z"
            fill={palette.gold}
            stroke={palette.stroke}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <rect
            x="12"
            y="40"
            width="56"
            height="6"
            rx="3"
            fill="#fef08a"
            stroke={palette.stroke}
            strokeWidth="2"
          />
          <circle cx="40" cy="29" r="3.5" fill={palette.accent} />
          <circle cx="23" cy="33" r="2.5" fill="#ffffff" />
          <circle cx="57" cy="33" r="2.5" fill="#ffffff" />
        </svg>
      );

    case 'glasses':
      return (
        <svg
          viewBox="0 0 96 36"
          className={cls('w-13 h-6')}
          style={sizeStyle}
          aria-hidden="true"
        >
          {/* Left round lens */}
          <circle
            cx="26"
            cy="18"
            r="13"
            fill="rgba(255,255,255,0.28)"
            stroke={palette.stroke}
            strokeWidth="2.8"
          />
          {/* Right round lens */}
          <circle
            cx="70"
            cy="18"
            r="13"
            fill="rgba(255,255,255,0.28)"
            stroke={palette.stroke}
            strokeWidth="2.8"
          />
          {/* Bridge */}
          <path
            d="M39 17 Q48 12 57 17"
            fill="none"
            stroke={palette.stroke}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          {/* Crisp anime reflection */}
          <path
            d="M19 13 L24 9 M63 13 L68 9"
            stroke="#ffffff"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'stethoscope':
      return (
        <svg
          viewBox="0 0 88 64"
          className={cls('w-12 h-9')}
          style={sizeStyle}
          aria-hidden="true"
        >
          {/* Draped tubing around neck/chest */}
          <path
            d="M22 10 C18 36, 36 48, 44 48 C52 48, 70 36, 66 10"
            fill="none"
            stroke={palette.stroke}
            strokeWidth="3.6"
            strokeLinecap="round"
          />
          <path
            d="M44 48 V56"
            fill="none"
            stroke={palette.stroke}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          {/* Chestpiece diaphragm */}
          <circle
            cx="52"
            cy="52"
            r="8"
            fill={palette.accentSoft}
            stroke={palette.stroke}
            strokeWidth="2.5"
          />
          <circle cx="52" cy="52" r="3.5" fill={palette.accent} />
        </svg>
      );

    case 'blackboard':
      return (
        <svg
          viewBox="0 0 76 60"
          className={cls('w-11 h-9')}
          style={sizeStyle}
          aria-hidden="true"
        >
          <rect
            x="6"
            y="8"
            width="64"
            height="44"
            rx="6"
            fill="#14532d"
            stroke="#b45309"
            strokeWidth="3.2"
          />
          {/* Chalk text lines & exclamation */}
          <line
            x1="15"
            y1="21"
            x2="45"
            y2="21"
            stroke="#ffffff"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <line
            x1="15"
            y1="31"
            x2="38"
            y2="31"
            stroke="#fde047"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <text
            x="55"
            y="36"
            textAnchor="middle"
            fill="#fb7185"
            fontSize="20"
            fontWeight="bold"
          >
            !
          </text>
        </svg>
      );

    case 'catEars':
      return (
        <svg
          viewBox="0 0 96 48"
          className={cls('w-13 h-7')}
          style={sizeStyle}
          aria-hidden="true"
        >
          {/* Headband arc */}
          <path
            d="M16 40 Q48 24 80 40"
            fill="none"
            stroke={palette.stroke}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          {/* Left cat ear */}
          <polygon
            points="14,38 18,8 38,29"
            fill={palette.dark}
            stroke={palette.stroke}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <polygon points="19,33 21,15 33,28" fill={palette.accent} />
          {/* Right cat ear */}
          <polygon
            points="82,38 78,8 58,29"
            fill={palette.dark}
            stroke={palette.stroke}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <polygon points="77,33 75,15 63,28" fill={palette.accent} />
        </svg>
      );

    case 'headphones':
      return (
        <svg
          viewBox="0 0 96 64"
          className={cls('w-13 h-9')}
          style={sizeStyle}
          aria-hidden="true"
        >
          {/* Headband arch */}
          <path
            d="M14 40 C14 10, 82 10, 82 40"
            fill="none"
            stroke={palette.stroke}
            strokeWidth="4"
            strokeLinecap="round"
          />
          {/* Left earcup */}
          <rect
            x="7"
            y="32"
            width="13"
            height="23"
            rx="6.5"
            fill={palette.accent}
            stroke={palette.stroke}
            strokeWidth="2.4"
          />
          {/* Right earcup */}
          <rect
            x="76"
            y="32"
            width="13"
            height="23"
            rx="6.5"
            fill={palette.accent}
            stroke={palette.stroke}
            strokeWidth="2.4"
          />
        </svg>
      );
  }
}

type GestureMode = 'drag' | 'scale' | 'rotate';

export function PaperDollPropsLayer({
  activeProps,
  autoPropIds = [],
  placements,
  variant,
  theme,
  headBounds = null,
  faceAnchorOffset = null,
  cropConfig = null,
  imageFitMetrics = null,
  interactive = false,
  editMode = false,
  selectedEditPropId = null,
  onSelectEditProp,
  onUpdatePlacement,
}: PaperDollPropsLayerProps) {
  const canManipulate = Boolean(interactive || editMode);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const propBoxRefs = useRef<Partial<Record<PaperDollPropId, HTMLDivElement | null>>>({});
  const [activeGesture, setActiveGesture] = useState<{
    propId: PaperDollPropId;
    mode: GestureMode;
  } | null>(null);

  // Track exiting auto-worn props for smooth fade-out (~280ms) before unmount
  const prevAutoRef = useRef<PaperDollPropId[]>(autoPropIds);
  const [exitingProps, setExitingProps] = useState<PaperDollPropId[]>([]);
  const exitTimerRef = useRef<number | null>(null);

  const activeSet = useMemo(() => new Set(activeProps), [activeProps]);
  const autoSet = useMemo(() => new Set(autoPropIds), [autoPropIds]);

  useEffect(() => {
    const prevAuto = prevAutoRef.current;
    prevAutoRef.current = autoPropIds;
    const removedAuto = prevAuto.filter((id) => !activeSet.has(id));
    if (removedAuto.length === 0) {
      setExitingProps((prev) =>
        prev.filter((id) => !activeSet.has(id))
      );
      return;
    }
    setExitingProps((prev) =>
      Array.from(new Set([...prev.filter((id) => !activeSet.has(id)), ...removedAuto]))
    );
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
    }
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      setExitingProps([]);
    }, 300);
  }, [activeSet, autoPropIds]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  const renderProps = useMemo(() => {
    if (exitingProps.length === 0) return activeProps;
    return Array.from(new Set([...activeProps, ...exitingProps]));
  }, [activeProps, exitingProps]);

  const gestureRef = useRef<{
    propId: PaperDollPropId;
    mode: GestureMode;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    centerX: number;
    centerY: number;
    startDist: number;
    startAngleRad: number;
    basePlacement: PaperDollPropPlacement;
  } | null>(null);

  if (renderProps.length === 0) return null;

  const palette = getThemePropPalette(theme);

  const beginGesture = (
    e: ReactPointerEvent<HTMLElement>,
    propId: PaperDollPropId,
    mode: GestureMode,
    currentPlacement: PaperDollPropPlacement
  ) => {
    if (!canManipulate) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelectEditProp?.(propId);

    const box = propBoxRefs.current[propId];
    const boxRect = box?.getBoundingClientRect();
    const centerX = boxRect ? boxRect.left + boxRect.width / 2 : e.clientX;
    const centerY = boxRect ? boxRect.top + boxRect.height / 2 : e.clientY;
    const startDist = Math.max(
      8,
      Math.hypot(e.clientX - centerX, e.clientY - centerY)
    );
    const startAngleRad = Math.atan2(e.clientY - centerY, e.clientX - centerX);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    gestureRef.current = {
      propId,
      mode,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      centerX,
      centerY,
      startDist,
      startAngleRad,
      basePlacement: currentPlacement,
    };
    setActiveGesture({ propId, mode });
  };

  const handleGestureMove = (e: ReactPointerEvent<HTMLElement>) => {
    const g = gestureRef.current;
    if (!canManipulate || !g || g.pointerId !== e.pointerId) return;
    e.stopPropagation();

    if (g.mode === 'drag') {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const { dxPct, dyPct } = viewportDeltaToUncroppedPropDelta(
        e.clientX - g.startClientX,
        e.clientY - g.startClientY,
        variant,
        cropConfig,
        imageFitMetrics ?? {
          stageWidthPx: rect.width,
          stageHeightPx: rect.height,
          naturalWidth: 512,
          naturalHeight: 768,
          mode: 'sprite',
        }
      );

      const next = clampPropPlacement(
        {
          ...g.basePlacement,
          xPct: g.basePlacement.xPct + dxPct,
          yPct: g.basePlacement.yPct + dyPct,
        },
        g.basePlacement
      );
      onUpdatePlacement?.(g.propId, next);
      return;
    }

    if (g.mode === 'scale') {
      const currDist = Math.hypot(e.clientX - g.centerX, e.clientY - g.centerY);
      const ratio = currDist / Math.max(8, g.startDist);
      const nextScale = g.basePlacement.scale * ratio;
      const next = clampPropPlacement(
        {
          ...g.basePlacement,
          scale: nextScale,
        },
        g.basePlacement
      );
      onUpdatePlacement?.(g.propId, next);
      return;
    }

    if (g.mode === 'rotate') {
      const currAngle = Math.atan2(e.clientY - g.centerY, e.clientX - g.centerX);
      let deltaRad = currAngle - g.startAngleRad;
      while (deltaRad > Math.PI) deltaRad -= Math.PI * 2;
      while (deltaRad <= -Math.PI) deltaRad += Math.PI * 2;
      const rawDeg = g.basePlacement.rotationDeg + (deltaRad * 180) / Math.PI;
      const snappedDeg = snapPropRotation(rawDeg);
      const next = clampPropPlacement(
        {
          ...g.basePlacement,
          rotationDeg: snappedDeg,
        },
        g.basePlacement
      );
      onUpdatePlacement?.(g.propId, next);
    }
  };

  const handleGestureEnd = (e: ReactPointerEvent<HTMLElement>) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    gestureRef.current = null;
    setActiveGesture(null);
  };

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 z-[2] pointer-events-none overflow-visible"
      data-testid="paper-doll-props-layer"
    >
      {renderProps.map((propId) => {
        const isExiting = !activeSet.has(propId);
        const isAutoWorn = autoSet.has(propId);
        const layout = resolvePaperDollPropViewportLayout({
          propId,
          variant,
          headBounds,
          faceAnchorOffset,
          cropConfig,
          imageFitMetrics,
          customPlacement: placements[propId] ?? null,
        });
        const placement = layout.baseUncroppedPlacement;
        const meta = getPaperDollPropMeta(propId);
        const isSelected =
          !isExiting && canManipulate && selectedEditPropId === propId;
        const isDragging =
          !isExiting &&
          activeGesture?.propId === propId &&
          activeGesture.mode === 'drag';
        const isTransforming = !isExiting && activeGesture?.propId === propId;

        return (
          <div
            key={propId}
            ref={(el) => {
              propBoxRefs.current[propId] = el;
            }}
            role={!isExiting && canManipulate ? 'button' : undefined}
            tabIndex={!isExiting && canManipulate ? 0 : undefined}
            aria-label={
              !isExiting && canManipulate
                ? `选中并调整${meta.name}`
                : meta.name
            }
            title={
              !isExiting && canManipulate
                ? `拖动移动「${meta.name}」· 四角缩放 · 顶部旋转 (${Math.round(
                    placement.scale * 100
                  )}%, ${layout.rotationDeg}°)`
                : undefined
            }
            onPointerDown={(e) => {
              if (!isExiting) beginGesture(e, propId, 'drag', placement);
            }}
            onPointerMove={handleGestureMove}
            onPointerUp={handleGestureEnd}
            onPointerCancel={handleGestureEnd}
            onClick={(e) => {
              if (!isExiting && canManipulate) {
                e.stopPropagation();
              }
            }}
            style={{
              left: `${layout.xPct.toFixed(2)}%`,
              top: `${layout.yPct.toFixed(2)}%`,
              transform: `translate(-50%, -50%) rotate(${layout.rotationDeg}deg)`,
              touchAction: !isExiting && canManipulate ? 'none' : undefined,
            }}
            className={`absolute select-none ${
              isExiting
                ? 'pointer-events-none pd-prop-auto-exit'
                : isAutoWorn
                  ? 'pd-prop-auto-enter'
                  : ''
            } ${
              !isExiting && canManipulate
                ? `pointer-events-auto rounded-lg ${
                    isDragging ? 'cursor-grabbing' : 'cursor-grab'
                  } ${isSelected ? 'z-20' : 'z-10'}`
                : 'pointer-events-none'
            }`}
          >
            {/* Unscaled Screen-Space Manipulation Frame & Handles (1:1 crisp screen px at every crop zoom) */}
            {isSelected && (
              <div
                style={{
                  inset: '-4px',
                  border: `1.5px dashed ${palette.accent}`,
                  borderRadius: '8px',
                  backgroundColor: isTransforming
                    ? 'rgba(255,255,255,0.08)'
                    : 'transparent',
                }}
                className="absolute pointer-events-none"
              >
                {/* Top Rotation Stem + Knob (-180° ~ +180°, snaps at 0° ± 4°) */}
                <div
                  className="absolute left-1/2 -top-0.5 flex flex-col items-center pointer-events-none"
                  style={{
                    transform: 'translate(-50%, -100%)',
                  }}
                >
                  <button
                    type="button"
                    aria-label={`旋转${meta.name}`}
                    title="拖动旋转角度 (-180° ~ +180°)"
                    onPointerDown={(e) =>
                      beginGesture(e, propId, 'rotate', placement)
                    }
                    onPointerMove={handleGestureMove}
                    onPointerUp={handleGestureEnd}
                    onPointerCancel={handleGestureEnd}
                    onClick={(e) => e.stopPropagation()}
                    className="pointer-events-auto w-5 h-5 -mb-0.5 flex items-center justify-center cursor-grab active:cursor-grabbing touch-none"
                  >
                    <span
                      className="w-3 h-3 rounded-full border-2 border-white shadow-sm block"
                      style={{ backgroundColor: palette.accent }}
                    />
                  </button>
                  <span
                    className="w-[1.5px] h-3.5 block"
                    style={{ backgroundColor: palette.accent }}
                  />
                </div>

                {/* 4 Corner Proportional Scale Handles (30% ~ 220%) */}
                {(
                  [
                    {
                      corner: 'nw',
                      posClass: '-top-2.5 -left-2.5 cursor-nwse-resize',
                    },
                    {
                      corner: 'ne',
                      posClass: '-top-2.5 -right-2.5 cursor-nesw-resize',
                    },
                    {
                      corner: 'sw',
                      posClass: '-bottom-2.5 -left-2.5 cursor-nesw-resize',
                    },
                    {
                      corner: 'se',
                      posClass: '-bottom-2.5 -right-2.5 cursor-nwse-resize',
                    },
                  ] as const
                ).map((h) => (
                  <button
                    key={h.corner}
                    type="button"
                    aria-label={`缩放${meta.name}`}
                    title="拖动四角缩放大小 (30% ~ 220%)"
                    onPointerDown={(e) =>
                      beginGesture(e, propId, 'scale', placement)
                    }
                    onPointerMove={handleGestureMove}
                    onPointerUp={handleGestureEnd}
                    onPointerCancel={handleGestureEnd}
                    onClick={(e) => e.stopPropagation()}
                    className={`pointer-events-auto absolute ${h.posClass} w-5 h-5 flex items-center justify-center touch-none`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full bg-white shadow-sm block"
                      style={{ border: `2px solid ${palette.accent}` }}
                    />
                  </button>
                ))}

                {/* Live scale/angle readout while transforming */}
                {isTransforming && (
                  <div
                    aria-hidden="true"
                    className="absolute left-1/2 -bottom-2 pointer-events-none whitespace-nowrap px-1.5 py-0.5 rounded bg-surface/95 border border-line text-[9.5px] font-mono font-bold text-ink shadow-xs"
                    style={{
                      transform: 'translate(-50%, 100%)',
                    }}
                  >
                    {Math.round(placement.scale * 100)}% · {placement.rotationDeg}°
                  </div>
                )}
              </div>
            )}

            <div className="pointer-events-none">
              {renderPaperDollPropSvg(propId, palette, {
                widthPx: layout.widthPx,
                heightPx: layout.heightPx,
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}


import {
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import type { MoodSymbolCueId } from '../utils/live2dChoreography';
import type {
  ProjectedSemanticAnchors,
  ViewportAnchorPoint,
} from '../utils/moodFaceAnchor';
import type {
  MotionSymbolPos,
  MotionSymbolType,
} from '../utils/motionScriptRuntime';

export interface Live2dFaceAnchorMetrics {
  /** Normalized top edge of the visible character silhouette [0.04, 0.35] */
  headTopFrac: number;
  /** Normalized visible width of the character silhouette [0.35, 0.9] */
  visWidthFrac: number;
  /** Canvas width in CSS pixels */
  widthPx: number;
  /** Canvas height in CSS pixels */
  heightPx: number;
}

export interface Live2DMoodOverlayProps {
  cue?: MoodSymbolCueId | null;
  symbol?: { type: MotionSymbolType; pos: MotionSymbolPos } | null;
  nonce: number;
  durationMs: number;
  metrics: Live2dFaceAnchorMetrics;
  /** Real-time viewport-projected semantic anchors (screen percentage coordinates) */
  projectedAnchors?: ProjectedSemanticAnchors | null;
  /** Optional pre-resolved primary symbol viewport point (already includes per-symbol offset) */
  primaryPointOverride?: ViewportAnchorPoint | null;
  /** Gentle vector scale multiplier clamped <= 1.15x for zoomed portraits */
  symbolScale?: number;
  /** Per-symbol user scale multiplier (0.45 ~ 1.60), defaults to 1 */
  symbolScaleOverride?: number;
  /** When true (e.g. paused/scrubbed timeline or calibration preview), keeps symbol steadily visible */
  frozen?: boolean;
  /** Enables direct click-to-select, pointer drag, and corner-handle scaling inside preview stage ONLY */
  interactive?: boolean;
  isSelected?: boolean;
  selectionAccentColor?: string;
  onSelectSymbol?: (symbol: { type: MotionSymbolType; pos: MotionSymbolPos }) => void;
  onDragSymbolDelta?: (
    symbol: { type: MotionSymbolType; pos: MotionSymbolPos },
    dxPx: number,
    dyPx: number,
    phase: 'start' | 'move' | 'end'
  ) => void;
  onScaleSymbolTo?: (
    symbol: { type: MotionSymbolType; pos: MotionSymbolPos },
    nextScale: number
  ) => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function AngerVeinSvg({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="overflow-visible drop-shadow-[0_1px_2px_rgba(15,23,42,0.35)]"
    >
      {/* Crisp white halo for universal contrast on any hair/theme */}
      <g
        stroke="#FFFFFF"
        strokeWidth="6.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M13 6 C14 11.5, 11.5 14, 6 13" />
        <path d="M23 6 C22 11.5, 24.5 14, 30 13" />
        <path d="M13 30 C14 24.5, 11.5 22, 6 23" />
        <path d="M23 30 C22 24.5, 24.5 22, 30 23" />
      </g>
      <g
        stroke="#EF4444"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M13 6 C14 11.5, 11.5 14, 6 13" />
        <path d="M23 6 C22 11.5, 24.5 14, 30 13" />
        <path d="M13 30 C14 24.5, 11.5 22, 6 23" />
        <path d="M23 30 C22 24.5, 24.5 22, 30 23" />
      </g>
    </svg>
  );
}

function SweatDropSvg({ size, idSuffix }: { size: number; idSuffix: number }) {
  const gradId = `l2d-sweat-g-${idSuffix}`;
  return (
    <svg
      width={Math.round(size * 0.78)}
      height={size}
      viewBox="0 0 28 36"
      fill="none"
      aria-hidden="true"
      className="overflow-visible drop-shadow-[0_1px_2px_rgba(15,23,42,0.3)]"
    >
      <defs>
        <linearGradient id={gradId} x1="14" y1="3" x2="14" y2="33" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#E0F2FE" />
          <stop offset="48%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
      </defs>
      <path
        d="M14 3.5 C14 3.5, 24.5 16.5, 24.5 23.2 C24.5 29.1, 19.8 33.5, 14 33.5 C8.2 33.5, 3.5 29.1, 3.5 23.2 C3.5 16.5, 14 3.5, 14 3.5 Z"
        fill={`url(#${gradId})`}
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M10.3 20.5 C9.2 22.8, 9.6 26.2, 11.8 28.2"
        stroke="#FFFFFF"
        strokeWidth="2.3"
        strokeLinecap="round"
        opacity="0.92"
      />
      <circle cx="11.5" cy="16.4" r="1.35" fill="#FFFFFF" opacity="0.9" />
    </svg>
  );
}

function SurpriseBangQuerySvg({ size }: { size: number }) {
  return (
    <svg
      width={Math.round(size * 1.25)}
      height={size}
      viewBox="0 0 46 36"
      fill="none"
      aria-hidden="true"
      className="overflow-visible drop-shadow-[0_1px_2px_rgba(15,23,42,0.3)]"
    >
      {/* White halo */}
      <g stroke="#FFFFFF" strokeWidth="5.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 6 L10 21" />
        <circle cx="9.6" cy="28.5" r="1.4" />
        <path d="M22.5 10.5 C23.2 6.8, 27 5.2, 31 6.2 C34.8 7.1, 36.2 10.4, 34.4 13.8 C33 16.4, 28.8 17.3, 28.2 21.2" />
        <circle cx="27.8" cy="28.5" r="1.4" />
      </g>
      {/* Vivid anime amber-coral strokes */}
      <g stroke="#F97316" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 6 L10 21" />
        <circle cx="9.6" cy="28.5" r="1.4" fill="#F97316" />
        <path d="M22.5 10.5 C23.2 6.8, 27 5.2, 31 6.2 C34.8 7.1, 36.2 10.4, 34.4 13.8 C33 16.4, 28.8 17.3, 28.2 21.2" />
        <circle cx="27.8" cy="28.5" r="1.4" fill="#F97316" />
      </g>
    </svg>
  );
}

function NoteSparkleSvg({ size }: { size: number }) {
  return (
    <svg
      width={Math.round(size * 1.3)}
      height={size}
      viewBox="0 0 48 36"
      fill="none"
      aria-hidden="true"
      className="overflow-visible drop-shadow-[0_1px_2px_rgba(15,23,42,0.28)]"
    >
      {/* Musical eighth note */}
      <g stroke="#FFFFFF" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 26 V8 L25.5 6 V13.5 L15 15.5" />
        <ellipse cx="11.5" cy="26.5" rx="4.2" ry="3.1" transform="rotate(-18 11.5 26.5)" />
      </g>
      <path
        d="M15 26 V8 L25.5 6 V12.5 L15 14.5"
        stroke="#F43F5E"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="#FB7185"
      />
      <ellipse
        cx="11.5"
        cy="26.5"
        rx="4.2"
        ry="3.1"
        transform="rotate(-18 11.5 26.5)"
        fill="#F43F5E"
      />
      {/* Warm golden 4-point sparkle */}
      <path
        d="M36 5 L38.1 11.4 L44.5 13.5 L38.1 15.6 L36 22 L33.9 15.6 L27.5 13.5 L33.9 11.4 Z"
        fill="#FBBF24"
        stroke="#FFFFFF"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function LaughArcsAndTearSvg({ size, mirrored = false }: { size: number; mirrored?: boolean }) {
  return (
    <svg
      width={Math.round(size * 1.15)}
      height={size}
      viewBox="0 0 42 36"
      fill="none"
      aria-hidden="true"
      style={mirrored ? { transform: 'scaleX(-1)' } : undefined}
      className="overflow-visible drop-shadow-[0_1px_2px_rgba(15,23,42,0.28)]"
    >
      {/* Anime laugh motion arcs */}
      <g stroke="#FFFFFF" strokeWidth="4.6" strokeLinecap="round">
        <path d="M8 7 C14 10, 16 15, 14 21" />
        <path d="M16 5 C23 8.5, 25 14.5, 22.5 21.5" />
      </g>
      <g stroke="#F59E0B" strokeWidth="2.4" strokeLinecap="round">
        <path d="M8 7 C14 10, 16 15, 14 21" />
        <path d="M16 5 C23 8.5, 25 14.5, 22.5 21.5" />
      </g>
      {/* Sparkling crystal laugh teardrop */}
      <path
        d="M27.5 22 C31.5 22.5, 36.5 24.8, 36.2 28.4 C35.9 31.4, 32.5 32.8, 29.8 31.3 C27.4 30, 26.8 25.8, 27.5 22 Z"
        fill="#38BDF8"
        stroke="#FFFFFF"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <circle cx="32.2" cy="27.2" r="1.2" fill="#FFFFFF" />
    </svg>
  );
}

function LaughTearSoloSvg({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="overflow-visible drop-shadow-[0_1px_2px_rgba(15,23,42,0.25)]"
    >
      <path
        d="M20 9 C15 9.8, 8.8 12.6, 8.6 17.1 C8.4 20.6, 12.1 22.8, 15.5 21.1 C18.6 19.6, 19.8 14.2, 20 9 Z"
        fill="#38BDF8"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="13.4" cy="16.2" r="1.35" fill="#FFFFFF" />
    </svg>
  );
}

function GlowingHeartSvg({ size, idSuffix }: { size: number; idSuffix: number }) {
  const gradId = `l2d-heart-g-${idSuffix}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="overflow-visible drop-shadow-[0_0_6px_rgba(244,114,182,0.55)]"
    >
      <defs>
        <linearGradient id={gradId} x1="8" y1="6" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FBCFE8" />
          <stop offset="48%" stopColor="#F472B6" />
          <stop offset="100%" stopColor="#FB7185" />
        </linearGradient>
      </defs>
      <path
        d="M18 30.2 C18 30.2, 5.5 22.4, 5.5 13.6 C5.5 9.2, 8.9 6, 12.9 6 C15.4 6, 17.2 7.3, 18 9 C18.8 7.3, 20.6 6, 23.1 6 C27.1 6, 30.5 9.2, 30.5 13.6 C30.5 22.4, 18 30.2, 18 30.2 Z"
        fill={`url(#${gradId})`}
        stroke="#FFFFFF"
        strokeWidth="2.3"
        strokeLinejoin="round"
      />
      <path
        d="M10.8 12.5 C10.8 10.6, 12.2 9.4, 13.9 9.4"
        stroke="#FFFFFF"
        strokeWidth="2.1"
        strokeLinecap="round"
        opacity="0.9"
      />
    </svg>
  );
}

function HealingFlowerSvg({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="overflow-visible drop-shadow-[0_1px_3px_rgba(251,146,60,0.4)]"
    >
      {/* 5 warm peach-rose petals with soft white outline */}
      <g stroke="#FFFFFF" strokeWidth="2.2" strokeLinejoin="round">
        <ellipse cx="18" cy="8.8" rx="4.8" ry="6.2" fill="#FDA4AF" />
        <ellipse cx="26.8" cy="15.2" rx="4.8" ry="6.2" transform="rotate(72 26.8 15.2)" fill="#FDBA74" />
        <ellipse cx="23.4" cy="25.5" rx="4.8" ry="6.2" transform="rotate(144 23.4 25.5)" fill="#FDA4AF" />
        <ellipse cx="12.6" cy="25.5" rx="4.8" ry="6.2" transform="rotate(216 12.6 25.5)" fill="#FDBA74" />
        <ellipse cx="9.2" cy="15.2" rx="4.8" ry="6.2" transform="rotate(288 9.2 15.2)" fill="#FDA4AF" />
      </g>
      <circle cx="18" cy="18" r="4.4" fill="#FDE047" stroke="#FFFFFF" strokeWidth="1.6" />
    </svg>
  );
}

function SteamPuffSvg({ size }: { size: number }) {
  return (
    <svg
      width={Math.round(size * 1.1)}
      height={size}
      viewBox="0 0 40 36"
      fill="none"
      aria-hidden="true"
      className="overflow-visible drop-shadow-[0_1px_2px_rgba(15,23,42,0.28)]"
    >
      <path
        d="M11 25 C7.5 25, 5.5 22.3, 6.2 19.3 C6.7 17.2, 8.6 15.8, 10.8 15.9 C11.5 11.4, 15.7 8.4, 20.4 9.2 C23.6 9.7, 26.1 11.9, 26.9 14.8 C30.6 14.7, 33.8 17.4, 33.8 21 C33.8 24.4, 30.8 27, 27.1 27 L11 27 Z"
        fill="#FFF1F2"
        stroke="#FB7185"
        strokeWidth="2.3"
        strokeLinejoin="round"
      />
      <path
        d="M14 20.5 C15.2 18.2, 18.2 17.8, 19.8 19.6"
        stroke="#FDA4AF"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="7.5" cy="30.5" r="2.1" fill="#FFF1F2" stroke="#FB7185" strokeWidth="1.6" />
    </svg>
  );
}

function IceStarSvg({ size, idSuffix }: { size: number; idSuffix: number }) {
  const gradId = `l2d-ice-g-${idSuffix}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="overflow-visible drop-shadow-[0_0_6px_rgba(56,189,248,0.58)]"
    >
      <defs>
        <linearGradient id={gradId} x1="18" y1="3" x2="18" y2="33" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F0F9FF" />
          <stop offset="50%" stopColor="#7DD3FC" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>
      </defs>
      <path
        d="M18 3.2 L21.4 14.6 L32.8 18 L21.4 21.4 L18 32.8 L14.6 21.4 L3.2 18 L14.6 14.6 Z"
        fill={`url(#${gradId})`}
        stroke="#FFFFFF"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <circle cx="18" cy="18" r="2.2" fill="#FFFFFF" />
    </svg>
  );
}

function SpeechlessDotsSvg({ size }: { size: number }) {
  return (
    <svg
      width={Math.round(size * 1.35)}
      height={Math.round(size * 0.65)}
      viewBox="0 0 46 20"
      fill="none"
      aria-hidden="true"
      className="overflow-visible drop-shadow-[0_1px_2px_rgba(15,23,42,0.3)]"
    >
      <circle cx="10" cy="10" r="4.2" fill="#7DD3FC" stroke="#FFFFFF" strokeWidth="2.1" />
      <circle cx="23" cy="10" r="4.2" fill="#38BDF8" stroke="#FFFFFF" strokeWidth="2.1" />
      <circle cx="36" cy="10" r="4.2" fill="#0284C7" stroke="#FFFFFF" strokeWidth="2.1" />
    </svg>
  );
}

function TsundereBangSvg({ size }: { size: number }) {
  return (
    <svg
      width={Math.round(size * 0.72)}
      height={size}
      viewBox="0 0 24 36"
      fill="none"
      aria-hidden="true"
      className="overflow-visible drop-shadow-[0_1px_2px_rgba(15,23,42,0.3)]"
    >
      <g stroke="#FFFFFF" strokeWidth="5.8" strokeLinecap="round">
        <path d="M13 6 L11.5 21.5" />
        <circle cx="11" cy="29" r="1.6" />
      </g>
      <g stroke="#F43F5E" strokeWidth="3.2" strokeLinecap="round">
        <path d="M13 6 L11.5 21.5" />
        <circle cx="11" cy="29" r="1.6" fill="#F43F5E" />
      </g>
    </svg>
  );
}

function PinkSparkleSvg({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="overflow-visible drop-shadow-[0_0_5px_rgba(244,114,182,0.52)]"
    >
      <path
        d="M17 4.5 L19.8 14.2 L29.5 17 L19.8 19.8 L17 29.5 L14.2 19.8 L4.5 17 L14.2 14.2 Z"
        fill="#F9A8D4"
        stroke="#FFFFFF"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path
        d="M28.5 5.5 L29.7 9.3 L33.5 10.5 L29.7 11.7 L28.5 15.5 L27.3 11.7 L23.5 10.5 L27.3 9.3 Z"
        fill="#FDE047"
        stroke="#FFFFFF"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BlushSlashesSvg({ size }: { size: number }) {
  return (
    <svg
      width={Math.round(size * 1.05)}
      height={Math.round(size * 0.6)}
      viewBox="0 0 32 18"
      fill="none"
      aria-hidden="true"
    >
      <g stroke="#FB7185" strokeWidth="2.2" strokeLinecap="round" opacity="0.82">
        <path d="M9 14 L13 4" />
        <path d="M15.5 14 L19.5 4" />
        <path d="M22 14 L26 4" />
      </g>
    </svg>
  );
}

/**
 * Clean, face-avoiding SVG anime mood symbol overlay synchronized with Live2D
 * 4-stage choreography. Symbols sit strictly at head-side / temple / outer-cheek
 * margins derived from the measured visible character bounds so the face & eyes
 * always stay 100% clear across all models and canvas sizes.
 */
export function Live2DMoodOverlay({
  cue = null,
  symbol = null,
  nonce,
  durationMs,
  metrics,
  projectedAnchors = null,
  primaryPointOverride = null,
  symbolScale = 1,
  symbolScaleOverride = 1,
  frozen = false,
  interactive = false,
  isSelected = false,
  selectionAccentColor = '#0F766E',
  onSelectSymbol,
  onDragSymbolDelta,
  onScaleSymbolTo,
}: Live2DMoodOverlayProps) {
  const primaryBoxRef = useRef<HTMLDivElement | null>(null);
  const gestureRef = useRef<{
    mode: 'drag' | 'scale';
    pointerId: number;
    startClientX: number;
    startClientY: number;
    centerX: number;
    centerY: number;
    startDist: number;
    startScale: number;
    symbol: { type: MotionSymbolType; pos: MotionSymbolPos };
  } | null>(null);
  const [activeMode, setActiveMode] = useState<'drag' | 'scale' | null>(null);

  if (!symbol && !cue) return null;

  const minDim = Math.min(metrics.widthPx, metrics.heightPx);
  const clampedScale = clamp(symbolScale, 0.85, 1.15);
  const perSymbolScale = clamp(symbolScaleOverride, 0.45, 1.6);
  const baseSymbolSize = clamp(minDim * 0.15 * clampedScale, 13, 25);
  const symbolSize = Math.round(baseSymbolSize * perSymbolScale);
  const smallSize = Math.round(symbolSize * 0.78);

  // Fallback legacy anchor zones when projectedAnchors is not supplied (e.g. 3D)
  const headTopPct = clamp(metrics.headTopFrac * 100, 4, 24);
  const sideInsetPct = clamp((1 - metrics.visWidthFrac) * 26, 2, 10);
  const templeTopPct = clamp(headTopPct + 7, 9, 30);
  const cheekTopPct = clamp(headTopPct + 24, 24, 46);
  const cheekOuterPct = clamp(18 + (1 - metrics.visWidthFrac) * 14, 15, 25);

  const durStyle = {
    '--l2d-dur': `${Math.max(1200, durationMs)}ms`,
  } as CSSProperties;

  const anchorPctStyle = (pt: { xPct: number; yPct: number }): CSSProperties => ({
    left: `${clamp(pt.xPct, 8, 92).toFixed(2)}%`,
    top: `${clamp(pt.yPct, 8, 92).toFixed(2)}%`,
    transform: 'translate(-50%, -50%)',
  });

  const resolveProjectedSymbolPoint = (pos: 'forehead' | 'cheek' | 'side') => {
    if (!projectedAnchors) return null;
    if (pos === 'forehead') return projectedAnchors.forehead;
    if (pos === 'cheek') return projectedAnchors.cheekRight;
    return projectedAnchors.side;
  };

  const resolvePosStyle = (pos: 'forehead' | 'cheek' | 'side'): CSSProperties => {
    if (pos === 'forehead') {
      return { top: `${templeTopPct - 2}%`, right: `${sideInsetPct + 2}%` };
    }
    if (pos === 'cheek') {
      return { top: `${cheekTopPct}%`, right: `${cheekOuterPct}%` };
    }
    return { top: `${headTopPct + 1}%`, right: `${sideInsetPct}%` };
  };

  if (symbol) {
    const primaryPoint =
      primaryPointOverride ?? resolveProjectedSymbolPoint(symbol.pos);
    const posStyle = primaryPoint
      ? anchorPctStyle(primaryPoint)
      : resolvePosStyle(symbol.pos);
    const secondaryLeftStyle = projectedAnchors
      ? anchorPctStyle(projectedAnchors.bilateralLeft)
      : { top: `${templeTopPct + 6}%`, left: `${sideInsetPct + 1}%` };

    // For blush, preserve symmetrical cheek shift if primaryPointOverride shifts cheekRight
    const blushDeltaXPct =
      symbol.type === 'blush' && primaryPointOverride && projectedAnchors
        ? primaryPointOverride.xPct - projectedAnchors.cheekRight.xPct
        : 0;
    const blushDeltaYPct =
      symbol.type === 'blush' && primaryPointOverride && projectedAnchors
        ? primaryPointOverride.yPct - projectedAnchors.cheekRight.yPct
        : 0;

    const cheekLeftStyle = projectedAnchors
      ? anchorPctStyle({
          xPct: projectedAnchors.cheekLeft.xPct + blushDeltaXPct,
          yPct: projectedAnchors.cheekLeft.yPct + blushDeltaYPct,
        })
      : { top: `${cheekTopPct}%`, left: `${cheekOuterPct}%` };
    const cheekRightStyle =
      symbol.type === 'blush' && primaryPointOverride
        ? anchorPctStyle(primaryPointOverride)
        : projectedAnchors
          ? anchorPctStyle(projectedAnchors.cheekRight)
          : { top: `${cheekTopPct}%`, right: `${cheekOuterPct}%` };

    const handleGestureMove = (e: ReactPointerEvent<HTMLElement>) => {
      const g = gestureRef.current;
      if (!g || g.pointerId !== e.pointerId) return;
      e.stopPropagation();
      if (g.mode === 'drag') {
        onDragSymbolDelta?.(
          g.symbol,
          e.clientX - g.startClientX,
          e.clientY - g.startClientY,
          'move'
        );
      } else {
        const distNow = Math.hypot(e.clientX - g.centerX, e.clientY - g.centerY);
        const nextScale = clamp(
          Math.round((g.startScale + (distNow - g.startDist) / 34) * 100) / 100,
          0.45,
          1.6
        );
        onScaleSymbolTo?.(g.symbol, nextScale);
      }
    };

    const handleGestureEnd = (e: ReactPointerEvent<HTMLElement>) => {
      const g = gestureRef.current;
      if (!g || g.pointerId !== e.pointerId) return;
      e.stopPropagation();
      if (g.mode === 'drag') {
        onDragSymbolDelta?.(
          g.symbol,
          e.clientX - g.startClientX,
          e.clientY - g.startClientY,
          'end'
        );
      }
      gestureRef.current = null;
      setActiveMode(null);
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore capture errors
      }
    };

    const beginPrimaryDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!interactive) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      onSelectSymbol?.(symbol);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore capture errors
      }
      gestureRef.current = {
        mode: 'drag',
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        centerX: e.clientX,
        centerY: e.clientY,
        startDist: 10,
        startScale: perSymbolScale,
        symbol,
      };
      setActiveMode('drag');
      onDragSymbolDelta?.(symbol, 0, 0, 'start');
    };

    const beginCornerScale = (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (!interactive) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      onSelectSymbol?.(symbol);
      const boxRect = primaryBoxRef.current?.getBoundingClientRect();
      const centerX = boxRect
        ? boxRect.left + boxRect.width / 2
        : e.clientX - 10;
      const centerY = boxRect
        ? boxRect.top + boxRect.height / 2
        : e.clientY - 10;
      const startDist = Math.hypot(e.clientX - centerX, e.clientY - centerY);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore capture errors
      }
      gestureRef.current = {
        mode: 'scale',
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        centerX,
        centerY,
        startDist,
        startScale: perSymbolScale,
        symbol,
      };
      setActiveMode('scale');
    };

    const renderPrimaryAnchorNode = (
      styleObj: CSSProperties,
      children: ReactNode
    ) => {
      if (!interactive) {
        return (
          <div className="absolute" style={styleObj}>
            {children}
          </div>
        );
      }
      return (
        <div
          ref={primaryBoxRef}
          role="button"
          tabIndex={0}
          aria-label="选中并拖动调整表情贴图"
          title="点击选中并拖动调整位置，拖拽右下角圆点缩放大小"
          onPointerDown={beginPrimaryDrag}
          onPointerMove={handleGestureMove}
          onPointerUp={handleGestureEnd}
          onPointerCancel={handleGestureEnd}
          onClick={(e) => e.stopPropagation()}
          style={{
            ...styleObj,
            touchAction: 'none',
          }}
          className={`absolute pointer-events-auto min-w-[28px] min-h-[28px] p-1 flex items-center justify-center rounded-lg transition-[outline-color] ${
            activeMode === 'drag' ? 'cursor-grabbing' : 'cursor-grab'
          } ${
            isSelected
              ? 'z-30'
              : 'z-20 hover:outline hover:outline-1 hover:outline-dashed hover:outline-sky-500/75'
          }`}
        >
          {isSelected && (
            <div
              style={{
                border: `1.5px dashed ${selectionAccentColor}`,
                borderRadius: '8px',
                backgroundColor: activeMode
                  ? 'rgba(255,255,255,0.12)'
                  : 'transparent',
              }}
              className="absolute -inset-0.5 pointer-events-none"
            >
              <button
                type="button"
                aria-label="缩放表情贴图大小"
                title="拖动缩放贴图大小 (45% ~ 160%)"
                onPointerDown={beginCornerScale}
                onPointerMove={handleGestureMove}
                onPointerUp={handleGestureEnd}
                onPointerCancel={handleGestureEnd}
                onClick={(e) => e.stopPropagation()}
                className="pointer-events-auto absolute -bottom-2.5 -right-2.5 w-5 h-5 flex items-center justify-center cursor-nwse-resize touch-none"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full bg-white shadow-sm block"
                  style={{ border: `2px solid ${selectionAccentColor}` }}
                />
              </button>
              {activeMode && (
                <span
                  aria-hidden="true"
                  style={{ transform: 'translate(-50%, -115%)' }}
                  className="absolute left-1/2 top-0 pointer-events-none whitespace-nowrap px-1.5 py-0.5 rounded bg-surface/95 border border-line text-[9.5px] font-mono font-bold text-ink shadow-xs"
                >
                  {Math.round(perSymbolScale * 100)}%
                </span>
              )}
            </div>
          )}
          <div className="pointer-events-none flex items-center justify-center">
            {children}
          </div>
        </div>
      );
    };

    const steamOrDotsDefaultStyle =
      symbol.pos === 'side'
        ? primaryPointOverride
          ? anchorPctStyle(primaryPointOverride)
          : projectedAnchors
            ? anchorPctStyle(projectedAnchors.bilateralLeft)
            : { top: `${headTopPct + 4}%`, left: `${sideInsetPct + 1}%` }
        : posStyle;

    return (
      <div
        key={`sym-${symbol.type}-${symbol.pos}-${frozen || interactive ? 'steady' : nonce}`}
        style={durStyle}
        className={`absolute inset-0 pointer-events-none overflow-visible select-none z-10 ${
          frozen || isSelected
            ? '[&_.l2d-anim-node]:!animate-none [&_.l2d-anim-node]:!opacity-100'
            : ''
        }`}
        aria-hidden={interactive ? undefined : 'true'}
      >
        {symbol.type === 'anger' &&
          renderPrimaryAnchorNode(
            posStyle,
            <div className="l2d-anim-node l2d-mood-vein-pulse">
              <AngerVeinSvg size={symbolSize} />
            </div>
          )}
        {symbol.type === 'sweat' &&
          renderPrimaryAnchorNode(
            posStyle,
            <div className="l2d-anim-node l2d-mood-sweat-slide">
              <SweatDropSvg size={symbolSize} idSuffix={nonce} />
            </div>
          )}
        {symbol.type === 'blush' && (
          <>
            <div className="absolute pointer-events-none" style={cheekLeftStyle}>
              <div className="l2d-anim-node l2d-mood-blush-fade">
                <BlushSlashesSvg size={smallSize} />
              </div>
            </div>
            {renderPrimaryAnchorNode(
              cheekRightStyle,
              <div className="l2d-anim-node l2d-mood-blush-fade">
                <BlushSlashesSvg size={smallSize} />
              </div>
            )}
          </>
        )}
        {symbol.type === 'heart' &&
          renderPrimaryAnchorNode(
            posStyle,
            <div className="l2d-anim-node l2d-mood-pop-soft">
              <GlowingHeartSvg size={symbolSize} idSuffix={nonce} />
            </div>
          )}
        {symbol.type === 'flower' &&
          renderPrimaryAnchorNode(
            posStyle,
            <div className="l2d-anim-node l2d-mood-pop-soft">
              <HealingFlowerSvg size={symbolSize} />
            </div>
          )}
        {symbol.type === 'sparkle' &&
          renderPrimaryAnchorNode(
            posStyle,
            <div className="l2d-anim-node l2d-mood-star-glint">
              <PinkSparkleSvg size={symbolSize} />
            </div>
          )}
        {symbol.type === 'note' &&
          renderPrimaryAnchorNode(
            posStyle,
            <div className="l2d-anim-node l2d-mood-pop-soft">
              <NoteSparkleSvg size={symbolSize} />
            </div>
          )}
        {symbol.type === 'laugh' && (
          <>
            {renderPrimaryAnchorNode(
              posStyle,
              <div className="l2d-anim-node l2d-mood-laugh-arc">
                <LaughArcsAndTearSvg size={symbolSize} />
              </div>
            )}
            <div className="absolute pointer-events-none" style={secondaryLeftStyle}>
              <div className="l2d-anim-node l2d-mood-tear-left">
                <LaughTearSoloSvg size={smallSize} />
              </div>
            </div>
          </>
        )}
        {symbol.type === 'steam' &&
          renderPrimaryAnchorNode(
            steamOrDotsDefaultStyle,
            <div className="l2d-anim-node l2d-mood-steam-puff">
              <SteamPuffSvg size={symbolSize} />
            </div>
          )}
        {symbol.type === 'dots' &&
          renderPrimaryAnchorNode(
            steamOrDotsDefaultStyle,
            <div className="l2d-anim-node l2d-mood-dots-calm">
              <SpeechlessDotsSvg size={smallSize} />
            </div>
          )}
        {symbol.type === 'alert' &&
          renderPrimaryAnchorNode(
            posStyle,
            <div className="l2d-anim-node l2d-mood-pop-soft">
              <SurpriseBangQuerySvg size={symbolSize} />
            </div>
          )}
      </div>
    );
  }

  return (
    <div
      key={`${cue}-${nonce}`}
      style={durStyle}
      className="absolute inset-0 pointer-events-none overflow-visible select-none z-10"
      aria-hidden="true"
    >
      {/* ② 捧腹嘲笑 · 答对：头侧先闪 ！？ 再切 ♪✨ */}
      {cue === 'laugh-correct' && (
        <>
          <div
            className="absolute"
            style={
              projectedAnchors
                ? anchorPctStyle(projectedAnchors.side)
                : { top: `${headTopPct}%`, right: `${sideInsetPct}%` }
            }
          >
            <div className="l2d-mood-swap-early">
              <SurpriseBangQuerySvg size={symbolSize} />
            </div>
          </div>
          <div
            className="absolute"
            style={
              projectedAnchors
                ? anchorPctStyle(projectedAnchors.side)
                : { top: `${headTopPct}%`, right: `${sideInsetPct}%` }
            }
          >
            <div className="l2d-mood-swap-late">
              <NoteSparkleSvg size={symbolSize} />
            </div>
          </div>
        </>
      )}

      {/* ② 捧腹嘲笑 · 答错：头侧动漫爆笑弧线 + 晶莹笑泪滴 */}
      {cue === 'laugh-wrong' && (
        <>
          <div
            className="absolute"
            style={
              projectedAnchors
                ? anchorPctStyle(projectedAnchors.side)
                : { top: `${templeTopPct - 3}%`, right: `${sideInsetPct}%` }
            }
          >
            <div className="l2d-mood-laugh-arc">
              <LaughArcsAndTearSvg size={symbolSize} />
            </div>
          </div>
          <div
            className="absolute"
            style={
              projectedAnchors
                ? anchorPctStyle(projectedAnchors.bilateralLeft)
                : { top: `${templeTopPct + 6}%`, left: `${sideInsetPct + 1}%` }
            }
          >
            <div className="l2d-mood-tear-left">
              <LaughTearSoloSvg size={smallSize} />
            </div>
          </div>
        </>
      )}

      {/* ③ 温柔安慰 · 答对 / 摸头：头侧柔和粉金发光小爱心 ♡ */}
      {(cue === 'comfort-correct' || cue === 'pat') && (
        <div
          className="absolute"
          style={
            projectedAnchors
              ? anchorPctStyle(projectedAnchors.side)
              : { top: `${headTopPct + 1}%`, right: `${sideInsetPct + 2}%` }
          }
        >
          <div className="l2d-mood-pop-soft">
            <GlowingHeartSvg size={symbolSize} idSuffix={nonce} />
          </div>
        </div>
      )}

      {/* ③ 温柔安慰 · 答错：头侧暖色治愈小花 ✿ */}
      {cue === 'comfort-wrong' && (
        <div
          className="absolute"
          style={
            projectedAnchors
              ? anchorPctStyle(projectedAnchors.side)
              : { top: `${headTopPct + 2}%`, right: `${sideInsetPct + 2}%` }
          }
        >
          <div className="l2d-mood-pop-soft">
            <HealingFlowerSvg size={symbolSize} />
          </div>
        </div>
      )}

      {/* ④ 傲娇嗔怪 · 答对：外侧脸颊淡红斜线 /// + 头侧 ! 转为淡粉小闪光 */}
      {cue === 'tsundere-correct' && (
        <>
          <div
            className="absolute"
            style={
              projectedAnchors
                ? anchorPctStyle(projectedAnchors.cheekLeft)
                : { top: `${cheekTopPct}%`, left: `${cheekOuterPct}%` }
            }
          >
            <div className="l2d-mood-blush-fade">
              <BlushSlashesSvg size={smallSize} />
            </div>
          </div>
          <div
            className="absolute"
            style={
              projectedAnchors
                ? anchorPctStyle(projectedAnchors.cheekRight)
                : { top: `${cheekTopPct}%`, right: `${cheekOuterPct}%` }
            }
          >
            <div className="l2d-mood-blush-fade">
              <BlushSlashesSvg size={smallSize} />
            </div>
          </div>
          <div
            className="absolute"
            style={
              projectedAnchors
                ? anchorPctStyle(projectedAnchors.side)
                : { top: `${headTopPct + 1}%`, right: `${sideInsetPct + 3}%` }
            }
          >
            <div className="l2d-mood-swap-early">
              <TsundereBangSvg size={symbolSize} />
            </div>
          </div>
          <div
            className="absolute"
            style={
              projectedAnchors
                ? anchorPctStyle(projectedAnchors.side)
                : { top: `${headTopPct}%`, right: `${sideInsetPct + 1}%` }
            }
          >
            <div className="l2d-mood-swap-late-tsun">
              <PinkSparkleSvg size={symbolSize} />
            </div>
          </div>
        </>
      )}

      {/* ④ 傲娇嗔怪 · 答错：额角经典红色脉冲青筋 💢 + 头侧生气小蒸汽团 */}
      {cue === 'tsundere-wrong' && (
        <>
          <div
            className="absolute"
            style={
              projectedAnchors
                ? anchorPctStyle(projectedAnchors.forehead)
                : { top: `${templeTopPct - 2}%`, right: `${sideInsetPct + 4}%` }
            }
          >
            <div className="l2d-mood-vein-pulse">
              <AngerVeinSvg size={symbolSize} />
            </div>
          </div>
          <div
            className="absolute"
            style={
              projectedAnchors
                ? anchorPctStyle(projectedAnchors.bilateralLeft)
                : { top: `${headTopPct + 4}%`, left: `${sideInsetPct + 1}%` }
            }
          >
            <div className="l2d-mood-steam-puff">
              <SteamPuffSvg size={smallSize} />
            </div>
          </div>
        </>
      )}

      {/* ⑤ 冷峻审视 · 答对：头侧极简冰蓝四角星芒 ✦ */}
      {cue === 'strict-correct' && (
        <div
          className="absolute"
          style={
            projectedAnchors
              ? anchorPctStyle(projectedAnchors.side)
              : { top: `${headTopPct + 2}%`, right: `${sideInsetPct + 2}%` }
          }
        >
          <div className="l2d-mood-star-glint">
            <IceStarSvg size={symbolSize} idSuffix={nonce} />
          </div>
        </div>
      )}

      {/* ⑤ 冷峻审视 · 答错：太阳穴向下滑落的蓝色冷汗 💧 + 头侧无语省略号 … */}
      {cue === 'strict-wrong' && (
        <>
          <div
            className="absolute"
            style={
              projectedAnchors
                ? anchorPctStyle(projectedAnchors.forehead)
                : { top: `${templeTopPct}%`, right: `${sideInsetPct + 4}%` }
            }
          >
            <div className="l2d-mood-sweat-slide">
              <SweatDropSvg size={symbolSize} idSuffix={nonce} />
            </div>
          </div>
          <div
            className="absolute"
            style={
              projectedAnchors
                ? anchorPctStyle(projectedAnchors.bilateralLeft)
                : { top: `${headTopPct + 5}%`, left: `${sideInsetPct + 1}%` }
            }
          >
            <div className="l2d-mood-dots-calm">
              <SpeechlessDotsSvg size={smallSize} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

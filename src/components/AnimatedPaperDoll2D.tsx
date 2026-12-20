import { useEffect, useMemo, useRef, useState } from 'react';
import type { MascotProportion, UiTheme } from '../types/quiz';
import type {
  CharacterCard,
  PaperDollPropId,
  SpriteVariant,
  WrongReactionStyle,
} from '../types/companion';
import type { ResolvedWrongStyle } from '../utils/proceduralPetRig';
import { isSafeAvatarUrl } from '../utils/companionStore';
import {
  PAPER_SPRITE_UPDATED_EVENT,
  loadPaperSprite,
} from '../utils/modelDb';
import { PREBUILT_PAPER_SPRITES } from '../utils/paperDollSprites';
import {
  DEFAULT_NORMAL_CROP_CONFIG,
  NORMAL_CROP_UPDATED_EVENT,
  PAPER_DOLL_PROPS_UPDATED_EVENT,
  loadCharacterNormalCropConfig,
  loadCharacterPaperDollPropsConfig,
  loadGlobalAutoPropsEnabled,
  resolveActivePaperDollPropsDetailed,
  saveCharacterPaperDollPropsConfig,
  type AutoWearScenarioId,
  type CharacterNormalCropConfig,
  type CharacterPaperDollPropsConfig,
  type PaperDollPropPlacement,
} from '../utils/paperDollProps';
import {
  CALIBRATION_SAMPLE_SYMBOLS,
  DEFAULT_MOOD_SYMBOL_OVERRIDE,
  DEFAULT_PAPER_DOLL_HEAD_BOUNDS,
  MOOD_FACE_ANCHOR_UPDATED_EVENT,
  clampMoodSymbolOverride,
  computeSemanticFaceAnchors,
  detectPaperDollHeadBounds,
  getCachedPaperDollHeadBounds,
  getMoodHaloVisuals,
  loadCharacterMoodSymbolOverrides,
  loadMoodFaceAnchorConfig,
  loadMoodHaloConfig,
  projectCharacterPointToViewport,
  projectSemanticAnchorsToViewport,
  resolveSymbolNormalizedPoint,
  saveMoodSymbolOverride,
  screenDeltaToNormalizedOffsetDelta,
  type CalibrationSampleSymbolId,
  type ImageFitMetrics,
  type MoodFaceAnchorOffset,
  type MoodHaloConfig,
  type MoodSymbolOverride,
  type PaperDollHeadBounds,
} from '../utils/moodFaceAnchor';
import { getMattedPrebuiltSpriteUrl } from '../services/genaiImageService';
import {
  DEFAULT_MOTION_DURATION_SEC,
  MOTION_SCRIPTS_UPDATED_EVENT,
  evaluateMotionScriptFrame,
  getOrCompileMotionScript,
  resolveActiveMotionScript,
  type ManualPoseOverride,
  type MotionEmotionType,
  type MotionSymbolPos,
  type MotionSymbolType,
} from '../utils/motionScriptRuntime';
import { Live2DMoodOverlay } from './Live2DMoodOverlay';
import { PaperDollPropsLayer } from './PaperDollPropsLayer';

export interface SpriteResolvedInfo {
  source:
    | 'idb-genai'
    | 'idb-upload'
    | 'prebuilt'
    | 'legacy-url'
    | 'avatar-fallback'
    | 'initial-fallback';
  matchedVariant: SpriteVariant | null;
  reusedOpposite: boolean;
  isAnimated?: boolean;
  tolerance?: number;
  modelUsed?: string;
  fileName?: string;
  sizeBytes?: number;
}

export interface AnimatedPaperDoll2DProps {
  character: CharacterCard;
  theme: UiTheme;
  proportion?: MascotProportion;
  reaction?: 'correct' | 'wrong' | null;
  reactionNonce?: number;
  reactionStyle?: WrongReactionStyle;
  wrongStyle: ResolvedWrongStyle;
  overrideScriptCode?: string | null;
  overrideScriptNonce?: number;
  scrubProgress?: number | null;
  scrubPaused?: boolean;
  manualPose?: ManualPoseOverride | null;
  recenterNonce?: number;
  isFever?: boolean;
  isLateNightCare?: boolean;
  consecutiveWrongCount?: number;
  /** True during high-alert strict supervision (e.g., Reviewer Defense patience === 1) */
  isStrictWarning?: boolean;
  /** True when Tavern free casual chat drawer is open */
  isCasualChat?: boolean;
  /** Temporary Motion Lab scenario preview override (2D only) */
  previewContextScenario?: AutoWearScenarioId | null;
  intimacyLevel?: number;
  /** Kept optional for floating companion call-site compatibility */
  isTalking?: boolean;
  /** Direct interactive prop click/drag/scale/rotate inside preview stage */
  propInteractive?: boolean;
  /** Interactive prop drag positioning toggle */
  propEditMode?: boolean;
  selectedEditPropId?: PaperDollPropId | null;
  onSelectEditProp?: (propId: PaperDollPropId) => void;
  /** Lightweight mood symbol face-anchor calibration mode inside Motion Lab */
  moodAnchorEditMode?: boolean;
  moodSampleSymbolId?: CalibrationSampleSymbolId;
  onReportCalibrationMetrics?: (payload: {
    cropConfig: CharacterNormalCropConfig;
    imageFitMetrics: ImageFitMetrics;
    headBounds: PaperDollHeadBounds;
  }) => void;
  /** Preview-only interactive drag/scale on active mood symbols (never enabled on main floating widget) */
  symbolInteractive?: boolean;
  selectedMoodSymbolType?: MotionSymbolType | null;
  onSelectMoodSymbol?: (symbol: { type: MotionSymbolType; pos: MotionSymbolPos }) => void;
  isDragging?: boolean;
  dragVelocity?: { vx: number; vy: number };
  dropNonce?: number;
  patNonce?: number;
  widthPx?: number;
  heightPx?: number;
  trackGaze?: boolean;
  onSpriteResolved?: (info: SpriteResolvedInfo) => void;
  onScriptRuntimeError?: (error: string | null) => void;
}

const THEME_ACCENT_COLOR: Record<UiTheme, { primary: string; glow: string }> = {
  academic: { primary: '#0F766E', glow: '#5EEAD4' },
  sakura: { primary: '#DB2777', glow: '#F9A8D4' },
  kuromi: { primary: '#A855F7', glow: '#F472B6' },
  midnight: { primary: '#0EA5E9', glow: '#7DD3FC' },
  butter: { primary: '#D97706', glow: '#FDE047' },
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function preloadImageUrl(url: string): void {
  if (typeof window === 'undefined' || !url) return;
  const img = new Image();
  img.src = url;
}

export function AnimatedPaperDoll2D({
  character,
  theme,
  proportion = 'normal',
  reaction = null,
  reactionNonce = 0,
  reactionStyle,
  wrongStyle,
  overrideScriptCode = null,
  overrideScriptNonce = 0,
  scrubProgress = null,
  scrubPaused = false,
  manualPose = null,
  recenterNonce = 0,
  isFever = false,
  isLateNightCare = false,
  consecutiveWrongCount = 0,
  isStrictWarning = false,
  isCasualChat = false,
  previewContextScenario = null,
  intimacyLevel = 1,
  propInteractive = false,
  propEditMode = false,
  selectedEditPropId = null,
  onSelectEditProp,
  moodAnchorEditMode = false,
  moodSampleSymbolId = 'sweat',
  onReportCalibrationMetrics,
  symbolInteractive = false,
  selectedMoodSymbolType = null,
  onSelectMoodSymbol,
  isDragging = false,
  dragVelocity = { vx: 0, vy: 0 },
  dropNonce = 0,
  patNonce = 0,
  widthPx = 112,
  heightPx = 128,
  trackGaze = true,
  onSpriteResolved,
  onScriptRuntimeError,
}: AnimatedPaperDoll2DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const spriteImgRef = useRef<HTMLImageElement | null>(null);
  const onSpriteResolvedRef = useRef(onSpriteResolved);
  onSpriteResolvedRef.current = onSpriteResolved;
  const onScriptRuntimeErrorRef = useRef(onScriptRuntimeError);
  onScriptRuntimeErrorRef.current = onScriptRuntimeError;
  const onReportCalibrationMetricsRef = useRef(onReportCalibrationMetrics);
  onReportCalibrationMetricsRef.current = onReportCalibrationMetrics;

  const targetVariant: SpriteVariant =
    proportion === 'chibi' ? 'chibi' : 'normal';
  const propsCanManipulate = Boolean(
    (propInteractive || propEditMode) && !moodAnchorEditMode
  );

  const [gaze, setGaze] = useState({ x: 0, y: 0 });
  const [isPatted, setIsPatted] = useState(false);
  const [isDropping, setIsDropping] = useState(false);
  const [spriteVersion, setSpriteVersion] = useState(0);
  const [motionScriptsRev, setMotionScriptsRev] = useState(0);
  const [scriptPose, setScriptPose] = useState<{
    tiltDeg: number;
    offsetX: number;
    offsetY: number;
    emotion: MotionEmotionType;
    symbol: { type: MotionSymbolType; pos: MotionSymbolPos } | null;
    symbolNonce: number;
    propOverrides: Partial<Record<PaperDollPropId, boolean>>;
  } | null>(null);

  const [activeSpriteUrl, setActiveSpriteUrl] = useState<string | null>(null);
  const [resolvedInfo, setResolvedInfo] = useState<SpriteResolvedInfo>({
    source: 'avatar-fallback',
    matchedVariant: null,
    reusedOpposite: false,
  });
  const [spriteBroken, setSpriteBroken] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [headBounds, setHeadBounds] = useState<PaperDollHeadBounds>(() => ({
    ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS,
  }));
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number }>({
    width: 512,
    height: 768,
  });
  const [faceAnchorOffset, setFaceAnchorOffset] = useState<MoodFaceAnchorOffset>(() =>
    loadMoodFaceAnchorConfig(character.id, targetVariant)
  );
  const [symbolOverrides, setSymbolOverrides] = useState<
    Partial<Record<MotionSymbolType, MoodSymbolOverride>>
  >(() => loadCharacterMoodSymbolOverrides(character.id, targetVariant));
  const [haloConfig, setHaloConfig] = useState<MoodHaloConfig>(() =>
    loadMoodHaloConfig(character.id)
  );

  // Paper Doll Props & Contextual Accessories state
  const [propsConfig, setPropsConfig] =
    useState<CharacterPaperDollPropsConfig>(() =>
      loadCharacterPaperDollPropsConfig(character.id, targetVariant)
    );
  const [globalAutoPropsEnabled, setGlobalAutoPropsEnabled] = useState<boolean>(
    () => loadGlobalAutoPropsEnabled()
  );

  // 2D Normal-variant Floating Crop Range state (strictly ignored in Chibi)
  const [normalCrop, setNormalCrop] = useState<CharacterNormalCropConfig>(() =>
    loadCharacterNormalCropConfig(character.id)
  );

  const lastPatRef = useRef(patNonce);
  const lastDropRef = useRef(dropNonce);
  const lastResolvedJsonRef = useRef<string>('');
  const symbolDragStartRef = useRef<MoodSymbolOverride | null>(null);

  const updateScriptPose = (
    next: {
      tiltDeg: number;
      offsetX: number;
      offsetY: number;
      emotion: MotionEmotionType;
      symbol: { type: MotionSymbolType; pos: MotionSymbolPos } | null;
      symbolNonce: number;
      propOverrides: Partial<Record<PaperDollPropId, boolean>>;
    } | null
  ) => {
    setScriptPose((prev) => {
      if (prev === null && next === null) return prev;
      if (prev === null || next === null) return next;
      if (
        Math.abs(prev.tiltDeg - next.tiltDeg) < 0.001 &&
        Math.abs(prev.offsetX - next.offsetX) < 0.001 &&
        Math.abs(prev.offsetY - next.offsetY) < 0.001 &&
        prev.emotion === next.emotion &&
        (prev.symbol?.type ?? null) === (next.symbol?.type ?? null) &&
        (prev.symbol?.pos ?? null) === (next.symbol?.pos ?? null) &&
        prev.symbolNonce === next.symbolNonce &&
        JSON.stringify(prev.propOverrides) === JSON.stringify(next.propOverrides)
      ) {
        return prev;
      }
      return next;
    });
  };

  // Sync propsConfig and global auto-wear master toggle when character/variant/settings change
  useEffect(() => {
    const syncProps = () => {
      const loaded = loadCharacterPaperDollPropsConfig(
        character.id,
        targetVariant
      );
      setPropsConfig((prev) =>
        JSON.stringify(prev) === JSON.stringify(loaded) ? prev : loaded
      );
      setGlobalAutoPropsEnabled(loadGlobalAutoPropsEnabled());
    };
    syncProps();
    window.addEventListener(PAPER_DOLL_PROPS_UPDATED_EVENT, syncProps);
    window.addEventListener('storage', syncProps);
    return () => {
      window.removeEventListener(PAPER_DOLL_PROPS_UPDATED_EVENT, syncProps);
      window.removeEventListener('storage', syncProps);
    };
  }, [character.id, targetVariant]);

  // Sync normalCrop when character changes or crop config updates
  useEffect(() => {
    const syncCrop = () => {
      const loaded = loadCharacterNormalCropConfig(character.id);
      setNormalCrop((prev) =>
        prev.preset === loaded.preset &&
        Math.abs(prev.scale - loaded.scale) < 0.001 &&
        prev.offsetYPct === loaded.offsetYPct
          ? prev
          : loaded
      );
    };
    syncCrop();
    window.addEventListener(NORMAL_CROP_UPDATED_EVENT, syncCrop);
    return () =>
      window.removeEventListener(NORMAL_CROP_UPDATED_EVENT, syncCrop);
  }, [character.id]);

  // Sync per-character mood face anchor & per-symbol overrides live across preview & floating companion
  useEffect(() => {
    const syncAnchor = () => {
      const loaded = loadMoodFaceAnchorConfig(character.id, targetVariant);
      setFaceAnchorOffset((prev) =>
        Math.abs(prev.offsetX - loaded.offsetX) < 0.0001 &&
        Math.abs(prev.offsetY - loaded.offsetY) < 0.0001 &&
        Math.abs(prev.spread - loaded.spread) < 0.001
          ? prev
          : loaded
      );
      const loadedSymbols = loadCharacterMoodSymbolOverrides(
        character.id,
        targetVariant
      );
      setSymbolOverrides((prev) =>
        JSON.stringify(prev) === JSON.stringify(loadedSymbols)
          ? prev
          : loadedSymbols
      );
      setHaloConfig(loadMoodHaloConfig(character.id));
    };
    syncAnchor();
    window.addEventListener(MOOD_FACE_ANCHOR_UPDATED_EVENT, syncAnchor);
    return () =>
      window.removeEventListener(MOOD_FACE_ANCHOR_UPDATED_EVENT, syncAnchor);
  }, [character.id, targetVariant]);

  // Auto-detect real head bounds on 128px offscreen canvas whenever activeSpriteUrl changes
  useEffect(() => {
    if (!activeSpriteUrl) {
      setHeadBounds({ ...DEFAULT_PAPER_DOLL_HEAD_BOUNDS });
      return;
    }
    const cached = getCachedPaperDollHeadBounds(activeSpriteUrl);
    if (cached) {
      setHeadBounds(cached);
      return;
    }
    let cancelled = false;
    void detectPaperDollHeadBounds(activeSpriteUrl).then((detected) => {
      if (!cancelled) {
        setHeadBounds(detected);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeSpriteUrl]);

  useEffect(() => {
    const onUpdated = () => setMotionScriptsRev((v) => v + 1);
    window.addEventListener(MOTION_SCRIPTS_UPDATED_EVENT, onUpdated);
    return () =>
      window.removeEventListener(MOTION_SCRIPTS_UPDATED_EVENT, onUpdated);
  }, []);

  // One-click recenter resets 2D gaze & active script pose
  useEffect(() => {
    if (recenterNonce <= 0) return;
    setGaze((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
    updateScriptPose(null);
  }, [recenterNonce]);

  // Cross-mode graceful JS motion script playback & exact progress scrubbing for 2D Paper Doll
  useEffect(() => {
    if (manualPose?.active) {
      updateScriptPose(null);
      return;
    }

    if (typeof scrubProgress === 'number') {
      const triggerForScrub: 'correct' | 'wrong' =
        reaction === 'wrong' ? 'wrong' : 'correct';
      const effectiveStyle: WrongReactionStyle =
        reactionStyle ?? character.wrongReactionStyle ?? wrongStyle ?? 'auto';
      const scriptCode =
        overrideScriptCode && overrideScriptCode.trim().length > 0
          ? overrideScriptCode
          : resolveActiveMotionScript(character, triggerForScrub, effectiveStyle)
              .code;

      const compiled = getOrCompileMotionScript(scriptCode);
      if (!compiled.ok) {
        onScriptRuntimeErrorRef.current?.(compiled.error);
        updateScriptPose(null);
        return;
      }
      onScriptRuntimeErrorRef.current?.(null);

      const p = clamp(scrubProgress, 0, 1);
      const res = evaluateMotionScriptFrame(
        compiled.fn,
        p * DEFAULT_MOTION_DURATION_SEC,
        DEFAULT_MOTION_DURATION_SEC,
        p
      );
      if (!res.ok) {
        onScriptRuntimeErrorRef.current?.(res.error);
        updateScriptPose(null);
        return;
      }
      const f = res.frame;
      const w = f.envelope;
      const tiltDeg = clamp(
        (f.head.z * 0.34 + f.body.z * 0.3 + (f.offsetRotRad * 180) / Math.PI) *
          w,
        -12,
        12
      );
      const offsetX = clamp((f.head.x * 0.24 + f.body.x * 0.26) * w, -10, 10);
      // Strictly clamp upward offset to preserve >= 6% top headroom
      const offsetY = clamp(
        (f.offsetY * heightPx - f.head.y * 0.14) * w,
        -heightPx * 0.035,
        heightPx * 0.045
      );
      updateScriptPose({
        tiltDeg,
        offsetX,
        offsetY,
        emotion: w > 0.08 ? f.emotion : 'neutral',
        symbol: w > 0.08 ? f.symbol : null,
        symbolNonce: 1,
        propOverrides: w > 0.08 ? f.propOverrides : {},
      });
      return;
    }

    if (!reaction || reactionNonce <= 0) {
      updateScriptPose(null);
      return;
    }

    const effectiveStyle: WrongReactionStyle =
      reactionStyle ?? character.wrongReactionStyle ?? wrongStyle ?? 'auto';
    const scriptCode =
      overrideScriptCode && overrideScriptCode.trim().length > 0
        ? overrideScriptCode
        : resolveActiveMotionScript(character, reaction, effectiveStyle).code;

    const compiled = getOrCompileMotionScript(scriptCode);
    if (!compiled.ok) {
      onScriptRuntimeErrorRef.current?.(compiled.error);
      updateScriptPose(null);
      return;
    }
    onScriptRuntimeErrorRef.current?.(null);

    const durationMs = 2400;
    const startMs = performance.now();
    let rafId = 0;
    let lastSymKey = '';
    let symNonce = Date.now();

    const step = (now: number) => {
      const elapsedMs = now - startMs;
      if (elapsedMs >= durationMs) {
        updateScriptPose(null);
        return;
      }
      const p = clamp(elapsedMs / durationMs, 0, 1);
      const res = evaluateMotionScriptFrame(
        compiled.fn,
        elapsedMs / 1000,
        durationMs / 1000,
        p
      );
      if (!res.ok) {
        onScriptRuntimeErrorRef.current?.(res.error);
        updateScriptPose(null);
        return;
      }

      const f = res.frame;
      const symKey = f.symbol ? `${f.symbol.type}:${f.symbol.pos}` : '';
      if (symKey !== lastSymKey) {
        lastSymKey = symKey;
        symNonce = Date.now();
      }
      const tiltDeg = clamp(
        f.head.z * 0.32 + f.body.z * 0.28 + (f.offsetRotRad * 180) / Math.PI,
        -10,
        10
      );
      const offsetX = clamp(f.head.x * 0.2 + f.body.x * 0.22, -9, 9);
      const offsetY = clamp(
        f.offsetY * heightPx - f.head.y * 0.12,
        -heightPx * 0.035,
        heightPx * 0.045
      );

      updateScriptPose({
        tiltDeg,
        offsetX,
        offsetY,
        emotion: f.emotion,
        symbol: f.symbol,
        symbolNonce: symNonce,
        propOverrides: f.propOverrides,
      });
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [
    manualPose?.active,
    scrubProgress,
    reaction,
    reactionNonce,
    reactionStyle,
    wrongStyle,
    character.id,
    character.wrongReactionStyle,
    overrideScriptCode,
    overrideScriptNonce,
    motionScriptsRev,
    heightPx,
  ]);

  useEffect(() => {
    setAvatarBroken(false);
  }, [character.avatarUrl]);

  // Listen for live sprite updates from AI Sprite Studio (generate / upload / tolerance re-matte / reset)
  useEffect(() => {
    const onUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ characterId?: string }>).detail;
      if (!detail?.characterId || detail.characterId === character.id) {
        setSpriteVersion((v) => v + 1);
      }
    };
    window.addEventListener(PAPER_SPRITE_UPDATED_EVENT, onUpdated);
    return () =>
      window.removeEventListener(PAPER_SPRITE_UPDATED_EVENT, onUpdated);
  }, [character.id]);

  // Resolve active single sprite cleanly (IDB idle -> Prebuilt -> Opposite IDB -> Opposite Prebuilt -> Legacy -> Avatar fallback)
  useEffect(() => {
    let cancelled = false;
    const createdObjectUrls: string[] = [];
    const oppositeVariant: SpriteVariant =
      targetVariant === 'chibi' ? 'normal' : 'chibi';

    const revokeCreated = () => {
      for (const u of createdObjectUrls) {
        URL.revokeObjectURL(u);
      }
      createdObjectUrls.length = 0;
    };

    const commit = (url: string | null, info: SpriteResolvedInfo) => {
      if (cancelled) {
        revokeCreated();
        return;
      }
      if (url) preloadImageUrl(url);
      setSpriteBroken(false);
      setActiveSpriteUrl(url);
      const nextJson = JSON.stringify(info);
      if (lastResolvedJsonRef.current !== nextJson) {
        lastResolvedJsonRef.current = nextJson;
        setResolvedInfo(info);
        onSpriteResolvedRef.current?.(info);
      }
    };

    const resolveSprite = async () => {
      // 1. Exact target variant idle in IndexedDB
      const exactIdle = await loadPaperSprite(character.id, targetVariant, 'idle');
      if (cancelled) return;
      if (exactIdle?.processedBlob) {
        const objUrl = URL.createObjectURL(exactIdle.processedBlob);
        createdObjectUrls.push(objUrl);
        commit(objUrl, {
          source: exactIdle.sourceType === 'genai' ? 'idb-genai' : 'idb-upload',
          matchedVariant: targetVariant,
          reusedOpposite: false,
          isAnimated: Boolean(exactIdle.isAnimated),
          tolerance: exactIdle.tolerance,
          modelUsed: exactIdle.modelUsed,
          fileName: exactIdle.fileName,
          sizeBytes: exactIdle.sizeBytes,
        });
        return;
      }

      // 2. Exact target variant in Pre-built AI sprite catalog
      const prebuiltEntry = PREBUILT_PAPER_SPRITES[character.id];
      const exactPrebuiltAsset = prebuiltEntry?.[targetVariant];
      if (exactPrebuiltAsset) {
        try {
          const mattedUrl = await getMattedPrebuiltSpriteUrl(exactPrebuiltAsset);
          if (cancelled) {
            revokeCreated();
            return;
          }
          commit(mattedUrl, {
            source: 'prebuilt',
            matchedVariant: targetVariant,
            reusedOpposite: false,
          });
          return;
        } catch {
          // Fall through gracefully
        }
      }

      // 3a. Opposite variant in IndexedDB (auto-reuse with gentle scale transition)
      const oppositeIdb = await loadPaperSprite(character.id, oppositeVariant, 'idle');
      if (cancelled) {
        revokeCreated();
        return;
      }
      if (oppositeIdb?.processedBlob) {
        const oppUrl = URL.createObjectURL(oppositeIdb.processedBlob);
        createdObjectUrls.push(oppUrl);
        commit(oppUrl, {
          source:
            oppositeIdb.sourceType === 'genai' ? 'idb-genai' : 'idb-upload',
          matchedVariant: oppositeVariant,
          reusedOpposite: true,
          isAnimated: Boolean(oppositeIdb.isAnimated),
          tolerance: oppositeIdb.tolerance,
          modelUsed: oppositeIdb.modelUsed,
          fileName: oppositeIdb.fileName,
          sizeBytes: oppositeIdb.sizeBytes,
        });
        return;
      }

      // 3b. Opposite variant in Pre-built AI sprite catalog
      const oppositePrebuiltAsset = prebuiltEntry?.[oppositeVariant];
      if (oppositePrebuiltAsset) {
        try {
          const mattedUrl = await getMattedPrebuiltSpriteUrl(
            oppositePrebuiltAsset
          );
          if (cancelled) {
            revokeCreated();
            return;
          }
          commit(mattedUrl, {
            source: 'prebuilt',
            matchedVariant: oppositeVariant,
            reusedOpposite: true,
          });
          return;
        } catch {
          // Fall through gracefully
        }
      }

      // 4. Legacy custom paperDollUrl if present
      if (
        character.paperDollUrl &&
        isSafeAvatarUrl(character.paperDollUrl)
      ) {
        commit(character.paperDollUrl, {
          source: 'legacy-url',
          matchedVariant: null,
          reusedOpposite: false,
        });
        return;
      }

      // 5. Smooth HD avatar fallback (or minimal initial circle if no avatar)
      if (character.avatarUrl && isSafeAvatarUrl(character.avatarUrl)) {
        commit(null, {
          source: 'avatar-fallback',
          matchedVariant: null,
          reusedOpposite: false,
        });
      } else {
        commit(null, {
          source: 'initial-fallback',
          matchedVariant: null,
          reusedOpposite: false,
        });
      }
    };

    void resolveSprite();

    return () => {
      cancelled = true;
      revokeCreated();
    };
  }, [
    character.id,
    character.paperDollUrl,
    character.avatarUrl,
    targetVariant,
    spriteVersion,
  ]);

  // Double-click pat reaction
  useEffect(() => {
    if (patNonce === lastPatRef.current) return;
    lastPatRef.current = patNonce;
    setIsPatted(true);
    const t = window.setTimeout(() => setIsPatted(false), 1450);
    return () => window.clearTimeout(t);
  }, [patNonce]);

  // Drop jelly bounce
  useEffect(() => {
    if (dropNonce === lastDropRef.current) return;
    lastDropRef.current = dropNonce;
    setIsDropping(true);
    const t = window.setTimeout(() => setIsDropping(false), 480);
    return () => window.clearTimeout(t);
  }, [dropNonce]);

  // Subtle 2.5D pointer parallax tracking
  useEffect(() => {
    if (!trackGaze) {
      setGaze((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
      return;
    }
    let rafId = 0;
    const onPointerMove = (e: PointerEvent) => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const el = containerRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height * 0.36;
        const nx = clamp((e.clientX - cx) / 260, -1, 1);
        const ny = clamp((e.clientY - cy) / 260, -1, 1);
        setGaze({ x: nx, y: ny });
      });
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [trackGaze]);

  const activeMood: 'idle' | 'correct' | 'wrong' | 'pat' =
    reaction === 'correct'
      ? 'correct'
      : reaction === 'wrong'
        ? 'wrong'
        : isPatted
          ? 'pat'
          : 'idle';

  // Resolve active Paper Doll props (manual slot priority + contextual auto-wear + script overrides)
  const resolvedPropsDetail = useMemo(
    () =>
      resolveActivePaperDollPropsDetailed({
        config: propsConfig,
        intimacyLevel,
        globalAutoEnabled: globalAutoPropsEnabled,
        isFever,
        isLateNightCare,
        consecutiveWrongCount,
        isStrictWarning,
        isCasualChat,
        previewContextScenario,
        scriptPropOverrides: scriptPose?.propOverrides ?? null,
      }),
    [
      propsConfig,
      intimacyLevel,
      globalAutoPropsEnabled,
      isFever,
      isLateNightCare,
      consecutiveWrongCount,
      isStrictWarning,
      isCasualChat,
      previewContextScenario,
      scriptPose?.propOverrides,
    ]
  );
  const activePropIds = resolvedPropsDetail.activeProps;
  const autoPropIds = useMemo(
    () => resolvedPropsDetail.autoProps.map((item) => item.id),
    [resolvedPropsDetail.autoProps]
  );

  const handleUpdatePropPlacement = (
    propId: PaperDollPropId,
    nextPlacement: PaperDollPropPlacement
  ) => {
    const nextConfig: CharacterPaperDollPropsConfig = {
      ...propsConfig,
      placements: {
        ...propsConfig.placements,
        [propId]: nextPlacement,
      },
    };
    setPropsConfig(nextConfig);
    saveCharacterPaperDollPropsConfig(character.id, targetVariant, nextConfig);
  };

  const accent = THEME_ACCENT_COLOR[theme] ?? THEME_ACCENT_COLOR.academic;

  const dragTilt = isDragging ? clamp(dragVelocity.vx * 1.15, -18, 18) : 0;
  const dragLiftY = isDragging ? -4 : 0;

  // Gentle scale transition when automatically reusing the opposite proportion sprite
  const reuseScale = resolvedInfo.reusedOpposite
    ? proportion === 'chibi'
      ? 0.88
      : 1.04
    : 1;
  const reuseTranslateY =
    resolvedInfo.reusedOpposite && proportion === 'chibi' ? 4 : 0;

  // Subtle 2.5D pointer parallax when idle and not dragging
  const gazeShiftX =
    !isDragging && activeMood === 'idle' && !propEditMode ? gaze.x * 1.8 : 0;
  const gazeShiftY =
    !isDragging && activeMood === 'idle' && !propEditMode ? gaze.y * 1.2 : 0;
  const gazeTiltZ =
    !isDragging && activeMood === 'idle' && !propEditMode ? gaze.x * 1.6 : 0;

  const motionClass =
    isDragging || propEditMode
      ? ''
      : manualPose?.active || scriptPose
        ? ''
        : activeMood === 'correct' || activeMood === 'pat'
          ? 'mascot-cheer-jump'
          : activeMood === 'wrong'
            ? wrongStyle === 'laugh'
              ? 'mascot-laugh-rock'
              : wrongStyle === 'tsundere'
                ? 'mascot-tsundere-huff'
                : wrongStyle === 'strict'
                  ? 'mascot-strict-frown'
                  : 'mascot-comfort-pat'
            : 'mascot-idle-breathe';

  const emotionGlow =
    scriptPose?.emotion === 'gentle'
      ? 'drop-shadow(0 6px 12px rgba(0, 0, 0, 0.22)) drop-shadow(0 0 14px rgba(251, 191, 36, 0.72))'
      : scriptPose?.emotion === 'angry'
        ? 'drop-shadow(0 6px 12px rgba(0, 0, 0, 0.22)) drop-shadow(0 0 12px rgba(244, 63, 94, 0.65))'
        : scriptPose?.emotion === 'cold'
          ? 'drop-shadow(0 6px 12px rgba(0, 0, 0, 0.22)) drop-shadow(0 0 12px rgba(56, 189, 248, 0.62))'
          : scriptPose?.emotion === 'shy'
            ? 'drop-shadow(0 6px 12px rgba(0, 0, 0, 0.22)) drop-shadow(0 0 12px rgba(244, 114, 182, 0.68))'
            : null;

  const dropShadowFilter = isFever
    ? `drop-shadow(0 6px 12px rgba(0, 0, 0, 0.22)) drop-shadow(0 0 14px ${accent.glow}99)`
    : emotionGlow
      ? emotionGlow
      : activeMood === 'wrong' && wrongStyle === 'comfort'
        ? 'drop-shadow(0 6px 12px rgba(0, 0, 0, 0.22)) drop-shadow(0 0 14px rgba(251, 191, 36, 0.72))'
        : activeMood === 'correct' || activeMood === 'pat'
          ? `drop-shadow(0 6px 12px rgba(0, 0, 0, 0.22)) drop-shadow(0 0 12px ${accent.glow}80)`
          : 'drop-shadow(0 6px 12px rgba(0, 0, 0, 0.22))';

  const hasValidSprite = Boolean(activeSpriteUrl) && !spriteBroken;
  const hasValidAvatar =
    Boolean(character.avatarUrl) &&
    isSafeAvatarUrl(character.avatarUrl) &&
    !avatarBroken;

  // Normal full-body floating crop range (strictly disabled in Chibi)
  const isNormalCropped =
    targetVariant === 'normal' &&
    (normalCrop.preset !== 'full' ||
      normalCrop.scale > 1.02 ||
      Math.abs(normalCrop.offsetYPct) > 0.5);
  const effectiveCropScale = targetVariant === 'normal' ? normalCrop.scale : 1;
  const effectiveCropOffsetY =
    targetVariant === 'normal' ? normalCrop.offsetYPct : 0;

  const effectiveCropConfig: CharacterNormalCropConfig = useMemo(
    () =>
      targetVariant === 'normal'
        ? normalCrop
        : { ...DEFAULT_NORMAL_CROP_CONFIG },
    [targetVariant, normalCrop]
  );

  const imageFitMetrics: ImageFitMetrics = useMemo(
    () => ({
      stageWidthPx: widthPx,
      stageHeightPx: heightPx,
      naturalWidth: naturalSize.width,
      naturalHeight: naturalSize.height,
      mode: hasValidSprite ? 'sprite' : 'avatar-fallback',
      reuseScale,
      reuseTranslateY,
    }),
    [
      widthPx,
      heightPx,
      naturalSize.width,
      naturalSize.height,
      hasValidSprite,
      reuseScale,
      reuseTranslateY,
    ]
  );

  // Local metrics for PaperDollPropsLayer which sits inside the reuseScale/motion container
  const propsImageFitMetrics: ImageFitMetrics = useMemo(
    () => ({
      stageWidthPx: widthPx,
      stageHeightPx: heightPx,
      naturalWidth: naturalSize.width,
      naturalHeight: naturalSize.height,
      mode: hasValidSprite ? 'sprite' : 'avatar-fallback',
      reuseScale: 1,
      reuseTranslateY: 0,
    }),
    [widthPx, heightPx, naturalSize.width, naturalSize.height, hasValidSprite]
  );

  const semanticAnchors = useMemo(
    () =>
      computeSemanticFaceAnchors(
        headBounds,
        faceAnchorOffset,
        effectiveCropConfig
      ),
    [headBounds, faceAnchorOffset, effectiveCropConfig]
  );

  const projectedAnchors = useMemo(
    () =>
      projectSemanticAnchorsToViewport(
        semanticAnchors,
        effectiveCropConfig,
        imageFitMetrics
      ),
    [semanticAnchors, effectiveCropConfig, imageFitMetrics]
  );

  const projectedHeadCenter = useMemo(
    () =>
      projectCharacterPointToViewport(
        {
          x: semanticAnchors.effCenterX,
          y: semanticAnchors.effTopY + semanticAnchors.headH * 0.46,
        },
        effectiveCropConfig,
        imageFitMetrics
      ),
    [semanticAnchors, effectiveCropConfig, imageFitMetrics]
  );

  useEffect(() => {
    onReportCalibrationMetricsRef.current?.({
      cropConfig: effectiveCropConfig,
      imageFitMetrics,
      headBounds,
    });
  }, [effectiveCropConfig, imageFitMetrics, headBounds]);

  // Subtle vector symbol scale boost in close-up framing (strictly capped <= 1.15x)
  const symbolScale =
    targetVariant === 'normal' && effectiveCropScale > 1.05
      ? Math.min(1.15, 1 + (effectiveCropScale - 1) * 0.08)
      : 1;

  const auraLeftPct = projectedAnchors.auraCenter.xPct;
  const auraTopPct = projectedAnchors.auraCenter.yPct;

  const calibrationSample =
    CALIBRATION_SAMPLE_SYMBOLS.find((s) => s.id === moodSampleSymbolId) ??
    CALIBRATION_SAMPLE_SYMBOLS[0];

  const activeOverlaySymbol = moodAnchorEditMode
    ? calibrationSample.symbol
    : scriptPose?.symbol ?? null;
  const activeSymbolOverride: MoodSymbolOverride = activeOverlaySymbol
    ? symbolOverrides[activeOverlaySymbol.type] ?? DEFAULT_MOOD_SYMBOL_OVERRIDE
    : DEFAULT_MOOD_SYMBOL_OVERRIDE;
  const activePrimaryPointOverride = useMemo(() => {
    if (!activeOverlaySymbol) return null;
    const ptNorm = resolveSymbolNormalizedPoint(
      semanticAnchors,
      activeOverlaySymbol.type,
      activeOverlaySymbol.pos,
      activeSymbolOverride
    );
    return projectCharacterPointToViewport(
      ptNorm,
      effectiveCropConfig,
      imageFitMetrics
    );
  }, [
    activeOverlaySymbol,
    semanticAnchors,
    activeSymbolOverride,
    effectiveCropConfig,
    imageFitMetrics,
  ]);

  const handleSymbolDragDelta = (
    sym: { type: MotionSymbolType; pos: MotionSymbolPos },
    dxPx: number,
    dyPx: number,
    phase: 'start' | 'move' | 'end'
  ) => {
    const current = symbolOverrides[sym.type] ?? DEFAULT_MOOD_SYMBOL_OVERRIDE;
    if (phase === 'start') {
      symbolDragStartRef.current = current;
      return;
    }
    const base = symbolDragStartRef.current ?? current;
    const { dOffsetX, dOffsetY } = screenDeltaToNormalizedOffsetDelta(
      dxPx,
      dyPx,
      effectiveCropConfig,
      imageFitMetrics
    );
    const next = clampMoodSymbolOverride({
      ...base,
      offsetX: base.offsetX + dOffsetX,
      offsetY: base.offsetY + dOffsetY,
    });
    const saved = saveMoodSymbolOverride(
      character.id,
      targetVariant,
      sym.type,
      next
    );
    setSymbolOverrides((prev) => ({ ...prev, [sym.type]: saved }));
    if (phase === 'end') {
      symbolDragStartRef.current = null;
    }
  };

  const handleSymbolScaleTo = (
    sym: { type: MotionSymbolType; pos: MotionSymbolPos },
    nextScale: number
  ) => {
    const current = symbolOverrides[sym.type] ?? DEFAULT_MOOD_SYMBOL_OVERRIDE;
    const saved = saveMoodSymbolOverride(
      character.id,
      targetVariant,
      sym.type,
      { ...current, scale: nextScale }
    );
    setSymbolOverrides((prev) => ({ ...prev, [sym.type]: saved }));
  };

  const resolveFallbackAnchor = (
    symType: MotionSymbolType,
    pos: MotionSymbolPos
  ) => {
    const ov = symbolOverrides[symType];
    if (!ov) {
      if (pos === 'forehead') return projectedAnchors.forehead;
      if (pos === 'cheek') return projectedAnchors.cheekRight;
      return projectedAnchors.side;
    }
    return projectCharacterPointToViewport(
      resolveSymbolNormalizedPoint(semanticAnchors, symType, pos, ov),
      effectiveCropConfig,
      imageFitMetrics
    );
  };

  return (
    <div
      ref={containerRef}
      style={{ width: widthPx, height: heightPx }}
      className="relative flex items-end justify-center select-none overflow-visible pointer-events-none"
    >
      {/* Layer 0: Fever theme-colored floating aura orbs & MoodAuraBackdrop back glow (anchored to projected auraCenter) */}
      {isFever && (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-0 pointer-events-none overflow-visible"
        >
          <span
            className="pd-fever-orb absolute w-2 h-2 rounded-full"
            style={{
              left: `${clamp(auraLeftPct - 32, 8, 88).toFixed(1)}%`,
              top: `${clamp(auraTopPct + 14, 10, 88).toFixed(1)}%`,
              backgroundColor: accent.glow,
              boxShadow: `0 0 8px ${accent.glow}`,
            }}
          />
          <span
            className="pd-fever-orb absolute w-2.5 h-2.5 rounded-full"
            style={{
              left: `${clamp(auraLeftPct + 32, 10, 90).toFixed(1)}%`,
              top: `${clamp(auraTopPct - 2, 10, 86).toFixed(1)}%`,
              backgroundColor: accent.primary,
              boxShadow: `0 0 10px ${accent.glow}`,
              animationDelay: '0.55s',
            }}
          />
          <span
            className="pd-fever-orb absolute w-1.5 h-1.5 rounded-full"
            style={{
              left: `${clamp(auraLeftPct - 20, 10, 88).toFixed(1)}%`,
              top: `${clamp(auraTopPct - 22, 8, 82).toFixed(1)}%`,
              backgroundColor: accent.glow,
              boxShadow: `0 0 6px ${accent.glow}`,
              animationDelay: '1.1s',
            }}
          />
        </div>
      )}

      {/* Layer 0: Customizable ambient halo glow behind sprite */}
      {(() => {
        const haloVisual = getMoodHaloVisuals(haloConfig, accent.primary, accent.glow);
        if (!haloVisual) return null;
        return (
          <div
            aria-hidden="true"
            className="absolute z-0 w-[82%] h-[68%] rounded-full pointer-events-none transition-opacity duration-300"
            style={{
              left: `${auraLeftPct.toFixed(2)}%`,
              top: `${auraTopPct.toFixed(2)}%`,
              transform: 'translate(-50%, -50%)',
              background: haloVisual.background,
              opacity: haloVisual.opacity,
            }}
          />
        );
      })()}

      {/* Warm golden reassurance glow behind sprite anchored dynamically to head/shoulder center */}
      {(scriptPose?.emotion === 'gentle' ||
        (activeMood === 'wrong' && wrongStyle === 'comfort')) && (
        <div
          aria-hidden="true"
          className="absolute z-0 w-[78%] h-[62%] rounded-full pointer-events-none opacity-70 animate-pulse"
          style={{
            left: `${auraLeftPct.toFixed(2)}%`,
            top: `${auraTopPct.toFixed(2)}%`,
            transform: 'translate(-50%, -50%)',
            background:
              'radial-gradient(circle, rgba(253, 224, 71, 0.44) 0%, rgba(251, 146, 60, 0.16) 52%, transparent 76%)',
          }}
        />
      )}

      {/* Layer 0a: Ground Contact Shadow Ellipse anchored at feet baseline (hidden when cropped or zoomed > 1.15) */}
      {!isNormalCropped && effectiveCropScale <= 1.15 && (
        <div
          aria-hidden="true"
          className="absolute bottom-0.5 left-1/2 -translate-x-1/2 z-0 w-[56%] h-2.5 rounded-full bg-black/22 blur-[3px] pointer-events-none"
        />
      )}

      {/* Layer 1 & 2: Character Sprite (z-[1]) + PaperDollPropsLayer (z-[2]) inside shared crop viewport */}
      <div
        className={`relative z-[1] w-full h-full pt-[6%] flex items-end justify-center ${
          manualPose?.active || scriptPose || propEditMode || moodAnchorEditMode
            ? ''
            : 'transition-transform duration-300 ease-out'
        } ${isDropping ? 'pd-drop-bounce' : ''}`}
        style={{
          transform: isDragging
            ? `translate3d(0, ${dragLiftY}px, 0) rotate(${dragTilt}deg) scale(${(
                reuseScale * 1.03
              ).toFixed(3)})`
            : manualPose?.active
              ? `translate3d(${clamp(
                  manualPose.headX * 0.28 +
                    manualPose.bodyX * 0.35 +
                    manualPose.eyeBallX * 3,
                  -14,
                  14
                ).toFixed(1)}px, ${(
                  clamp(
                    -manualPose.headY * 0.22 - manualPose.eyeBallY * 2,
                    -6,
                    8
                  ) + reuseTranslateY
                ).toFixed(1)}px, 0) rotate(${clamp(
                  manualPose.headZ * 0.4 + manualPose.bodyZ * 0.45,
                  -15,
                  15
                ).toFixed(2)}deg) scale(${reuseScale.toFixed(3)})`
              : scriptPose
                ? `translate3d(${scriptPose.offsetX.toFixed(1)}px, ${(
                    scriptPose.offsetY + reuseTranslateY
                  ).toFixed(1)}px, 0) rotate(${scriptPose.tiltDeg.toFixed(
                    2
                  )}deg) scale(${reuseScale.toFixed(3)})`
                : `translate3d(${gazeShiftX.toFixed(1)}px, ${(
                    gazeShiftY + reuseTranslateY
                  ).toFixed(1)}px, 0) rotate(${gazeTiltZ.toFixed(
                    2
                  )}deg) scale(${reuseScale.toFixed(3)})`,
          transformOrigin: '50% 100%',
        }}
      >
        <div
          key={`${character.id}-${resolvedInfo.matchedVariant ?? 'fb'}`}
          className={`relative w-full h-full flex items-end justify-center ${motionClass}`}
          style={{ filter: dropShadowFilter, transformOrigin: '50% 100%' }}
        >
          {/* Crop viewport: clips lower body + soft bottom fade mask when Normal crop active */}
          <div
            className={`relative w-full h-full flex items-end justify-center ${
              isNormalCropped ? 'overflow-hidden' : 'overflow-visible'
            }`}
            style={
              isNormalCropped
                ? {
                    maskImage:
                      'linear-gradient(to bottom, black 82%, transparent 100%)',
                    WebkitMaskImage:
                      'linear-gradient(to bottom, black 82%, transparent 100%)',
                  }
                : undefined
            }
          >
            {/* Shared zoom/offset container so sprite and PaperDollPropsLayer stay 1:1 locked */}
            <div
              className="relative w-full h-full flex items-end justify-center overflow-visible"
              style={
                isNormalCropped
                  ? {
                      transform: `translate3d(0, ${effectiveCropOffsetY}%, 0) scale(${effectiveCropScale.toFixed(
                        3
                      )})`,
                      transformOrigin: '50% 15%',
                    }
                  : undefined
              }
            >
              {/* Layer 1: Single 2D Paper Doll Sprite (82% safe height + >=6% top headroom) */}
              {hasValidSprite && activeSpriteUrl ? (
                <div
                  className="relative z-[1] w-full h-[82%] flex items-end justify-center"
                  style={{ transformOrigin: '50% 100%' }}
                  data-sprite-state="idle"
                >
                  <img
                    ref={spriteImgRef}
                    src={activeSpriteUrl}
                    alt={character.name}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    onLoad={(e) => {
                      const imgEl = e.currentTarget;
                      if (imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
                        setNaturalSize((prev) =>
                          prev.width === imgEl.naturalWidth &&
                          prev.height === imgEl.naturalHeight
                            ? prev
                            : {
                                width: imgEl.naturalWidth,
                                height: imgEl.naturalHeight,
                              }
                        );
                      }
                      void detectPaperDollHeadBounds(imgEl).then((bounds) => {
                        setHeadBounds(bounds);
                      });
                    }}
                    onError={() => setSpriteBroken(true)}
                    className="w-full h-full object-contain object-bottom select-none pointer-events-none"
                    style={{ transformOrigin: '50% 100%' }}
                  />
                </div>
              ) : hasValidAvatar ? (
                <div
                  className="relative z-[1] w-[82%] h-[82%] mb-1 rounded-full overflow-hidden flex items-center justify-center"
                  style={{
                    maskImage:
                      'linear-gradient(to bottom, black 68%, transparent 100%)',
                    WebkitMaskImage:
                      'linear-gradient(to bottom, black 68%, transparent 100%)',
                  }}
                >
                  <img
                    src={character.avatarUrl}
                    alt={character.name}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    onLoad={(e) => {
                      const imgEl = e.currentTarget;
                      if (imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
                        setNaturalSize({
                          width: imgEl.naturalWidth,
                          height: imgEl.naturalHeight,
                        });
                      }
                    }}
                    onError={() => setAvatarBroken(true)}
                    className="w-full h-full object-cover object-top select-none"
                  />
                </div>
              ) : (
                <div
                  className="relative z-[1] w-16 h-16 mb-2 rounded-full flex items-center justify-center font-bold text-xl text-white shadow-md"
                  style={{
                    background: `linear-gradient(135deg, ${accent.primary}, ${accent.glow})`,
                  }}
                >
                  {character.name.trim().slice(0, 1) || '伴'}
                </div>
              )}

            </div>
          </div>

          {/* Layer 2: Unscaled character-matched PaperDollPropsLayer (sits outside crop overflow-hidden so props NEVER clip or blow up in face close-up, while still breathing/tilting 1:1 with the character) */}
          <PaperDollPropsLayer
            activeProps={activePropIds}
            autoPropIds={autoPropIds}
            placements={propsConfig.placements}
            variant={targetVariant}
            theme={theme}
            headBounds={headBounds}
            faceAnchorOffset={faceAnchorOffset}
            cropConfig={effectiveCropConfig}
            imageFitMetrics={propsImageFitMetrics}
            interactive={propsCanManipulate}
            editMode={propEditMode && !moodAnchorEditMode}
            selectedEditPropId={selectedEditPropId}
            onSelectEditProp={onSelectEditProp}
            onUpdatePlacement={handleUpdatePropPlacement}
          />
        </div>
      </div>

      {/* Layer 3: Unscaled outer viewport MoodSymbolOverlay & emotion particles anchored cleanly to projected face */}
      <div className="absolute inset-0 z-[3] pointer-events-none overflow-visible">
        {moodAnchorEditMode ? (
          <>
            {/* Live Calibration Reference Layer: face-center crosshair + frozen sample mood symbol */}
            <div
              aria-hidden="true"
              className="absolute pointer-events-none"
              style={{
                left: `${projectedHeadCenter.xPct.toFixed(2)}%`,
                top: `${projectedHeadCenter.yPct.toFixed(2)}%`,
                transform: 'translate(-50%, -50%)',
              }}
            >
              <div className="relative w-7 h-7 flex items-center justify-center">
                <span className="absolute inset-x-0 h-[1.5px] bg-brand/85 shadow-[0_0_2px_rgba(255,255,255,0.9)]" />
                <span className="absolute inset-y-0 w-[1.5px] bg-brand/85 shadow-[0_0_2px_rgba(255,255,255,0.9)]" />
                <span className="w-2.5 h-2.5 rounded-full border-2 border-white bg-brand shadow-xs" />
              </div>
            </div>

            <Live2DMoodOverlay
              symbol={calibrationSample.symbol}
              nonce={1}
              durationMs={2400}
              frozen={true}
              projectedAnchors={projectedAnchors}
              primaryPointOverride={activePrimaryPointOverride}
              symbolScale={symbolScale}
              symbolScaleOverride={activeSymbolOverride.scale}
              interactive={symbolInteractive}
              isSelected={Boolean(
                symbolInteractive &&
                  selectedMoodSymbolType === calibrationSample.symbol.type
              )}
              selectionAccentColor={accent.primary}
              onSelectSymbol={onSelectMoodSymbol}
              onDragSymbolDelta={handleSymbolDragDelta}
              onScaleSymbolTo={handleSymbolScaleTo}
              metrics={{
                headTopFrac: 0.12,
                visWidthFrac: 0.7,
                widthPx,
                heightPx,
              }}
            />

            <div className="absolute inset-x-1.5 bottom-1.5 flex justify-center pointer-events-none">
              <span className="px-2 py-0.5 rounded-md bg-black/70 text-white text-[9.5px] font-medium leading-tight text-center backdrop-blur-[2px]">
                拖动空白处调基准，直接拖贴图调单个位置与大小
              </span>
            </div>
          </>
        ) : scriptPose?.symbol ? (
          <Live2DMoodOverlay
            symbol={scriptPose.symbol}
            nonce={scriptPose.symbolNonce}
            durationMs={2400}
            frozen={Boolean(scrubPaused)}
            projectedAnchors={projectedAnchors}
            primaryPointOverride={activePrimaryPointOverride}
            symbolScale={symbolScale}
            symbolScaleOverride={activeSymbolOverride.scale}
            interactive={symbolInteractive}
            isSelected={Boolean(
              symbolInteractive &&
                selectedMoodSymbolType === scriptPose.symbol.type
            )}
            selectionAccentColor={accent.primary}
            onSelectSymbol={onSelectMoodSymbol}
            onDragSymbolDelta={handleSymbolDragDelta}
            onScaleSymbolTo={handleSymbolScaleTo}
            metrics={{
              headTopFrac: 0.12,
              visWidthFrac: 0.7,
              widthPx,
              heightPx,
            }}
          />
        ) : (
          <>
            {(activeMood === 'correct' || activeMood === 'pat') && (() => {
              const mainSymType = activeMood === 'pat' ? 'heart' : 'sparkle';
              const mainPt = resolveFallbackAnchor(mainSymType, 'side');
              return (
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none overflow-visible"
              >
                <div
                  className="absolute"
                  style={{
                    left: `${mainPt.xPct.toFixed(2)}%`,
                    top: `${mainPt.yPct.toFixed(2)}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                >
                  <span className="pd-sparkle-float block text-sm leading-none drop-shadow">
                    {activeMood === 'pat' ? '💖' : '✨'}
                  </span>
                </div>
                <div
                  className="absolute"
                  style={{
                    left: `${projectedAnchors.bilateralLeft.xPct.toFixed(2)}%`,
                    top: `${projectedAnchors.bilateralLeft.yPct.toFixed(2)}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                >
                  <span
                    className="pd-sparkle-float block text-[11px] leading-none drop-shadow"
                    style={{ animationDelay: '0.24s' }}
                  >
                    ✨
                  </span>
                </div>
                <div
                  className="absolute"
                  style={{
                    left: `${projectedAnchors.crown.xPct.toFixed(2)}%`,
                    top: `${projectedAnchors.crown.yPct.toFixed(2)}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                >
                  <span
                    className="pd-sparkle-float block text-[10px] leading-none drop-shadow"
                    style={{ animationDelay: '0.45s' }}
                  >
                    ⭐
                  </span>
                </div>
              </div>
              );
            })()}

            {activeMood === 'wrong' && wrongStyle === 'tsundere' && (() => {
              const pt = resolveFallbackAnchor('anger', 'forehead');
              return (
              <div
                aria-hidden="true"
                className="absolute"
                style={{
                  left: `${pt.xPct.toFixed(2)}%`,
                  top: `${pt.yPct.toFixed(2)}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                <span className="pd-anger-pop block text-sm leading-none select-none drop-shadow">
                  💢
                </span>
              </div>
              );
            })()}

            {activeMood === 'wrong' && wrongStyle === 'strict' && (() => {
              const pt = resolveFallbackAnchor('sweat', 'side');
              return (
              <div
                aria-hidden="true"
                className="absolute"
                style={{
                  left: `${pt.xPct.toFixed(2)}%`,
                  top: `${pt.yPct.toFixed(2)}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                <span className="pd-sweat-drop block text-xs leading-none select-none drop-shadow">
                  💧
                </span>
              </div>
              );
            })()}

            {activeMood === 'wrong' && wrongStyle === 'comfort' && (() => {
              const pt = resolveFallbackAnchor('flower', 'side');
              return (
              <div
                aria-hidden="true"
                className="absolute"
                style={{
                  left: `${pt.xPct.toFixed(2)}%`,
                  top: `${pt.yPct.toFixed(2)}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                <span className="pd-sparkle-float block text-xs leading-none select-none drop-shadow">
                  ✨
                </span>
              </div>
              );
            })()}

            {activeMood === 'wrong' && wrongStyle === 'laugh' && (
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none overflow-visible"
              >
                <div
                  className="absolute"
                  style={{
                    left: `${projectedAnchors.bilateralRight.xPct.toFixed(2)}%`,
                    top: `${projectedAnchors.bilateralRight.yPct.toFixed(2)}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                >
                  <span className="pd-anger-pop block text-xs font-black tracking-tight text-amber-400 drop-shadow whitespace-nowrap">
                    哈!
                  </span>
                </div>
                <div
                  className="absolute"
                  style={{
                    left: `${projectedAnchors.bilateralLeft.xPct.toFixed(2)}%`,
                    top: `${projectedAnchors.bilateralLeft.yPct.toFixed(2)}%`,
                    transform: 'translate(-50%, -50%)',
                  }}
                >
                  <span
                    className="pd-sparkle-float block text-xs font-black text-amber-300 drop-shadow whitespace-nowrap"
                    style={{ animationDelay: '0.18s' }}
                  >
                    哈哈
                  </span>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

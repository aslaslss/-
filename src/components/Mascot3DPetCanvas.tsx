import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { VRMLoaderPlugin, type VRM } from '@pixiv/three-vrm';
import { Sparkles } from 'lucide-react';
import type { MascotProportion, UiTheme } from '../types/quiz';
import type {
  CharacterCard,
  GlbClipMap,
  GlbDiagnosticReport,
  WrongReactionStyle,
} from '../types/companion';
import { isMilkFrogCharacter } from '../utils/companionStore';
import {
  createProceduralPetRig,
  type ProceduralPetRig,
  type ResolvedWrongStyle,
} from '../utils/proceduralPetRig';
import {
  createGlbRigController,
  createVrmRigController,
  type GlbRigController,
} from '../utils/glbRigEngine';
import {
  DEFAULT_MOTION_DURATION_SEC,
  MOTION_SCRIPTS_UPDATED_EVENT,
  evaluateMotionScriptFrame,
  getOrCompileMotionScript,
  resolveActiveMotionScript,
  type CompiledMotionFn,
  type ManualPoseOverride,
  type MotionSymbolPos,
  type MotionSymbolType,
} from '../utils/motionScriptRuntime';
import { Live2DMoodOverlay } from './Live2DMoodOverlay';
import {
  CALIBRATION_SAMPLE_SYMBOLS,
  DEFAULT_MOOD_SYMBOL_OVERRIDE,
  MOOD_FACE_ANCHOR_UPDATED_EVENT,
  clampMoodSymbolOverride,
  computeSemanticFaceAnchors,
  getMoodHaloVisuals,
  loadCharacterMoodSymbolOverrides,
  loadMoodFaceAnchorConfig,
  loadMoodHaloConfig,
  resolveSymbolNormalizedPoint,
  saveMoodSymbolOverride,
  type CalibrationSampleSymbolId,
  type MoodFaceAnchorOffset,
  type MoodHaloConfig,
  type MoodSymbolOverride,
  type ProjectedSemanticAnchors,
} from '../utils/moodFaceAnchor';

const THEME_ACCENT_HEX_STR: Record<UiTheme, string> = {
  academic: '#0F766E',
  sakura: '#DB2777',
  kuromi: '#A855F7',
  midnight: '#0EA5E9',
  butter: '#D97706',
};

const THEME_GLOW_HEX_STR: Record<UiTheme, string> = {
  academic: '#5EEAD4',
  sakura: '#F9A8D4',
  kuromi: '#F472B6',
  midnight: '#7DD3FC',
  butter: '#FDE047',
};

export interface Mascot3DPetCanvasProps {
  character: CharacterCard;
  theme: UiTheme;
  proportion: MascotProportion;
  reaction?: 'correct' | 'wrong' | null;
  reactionNonce?: number;
  reactionStyle?: WrongReactionStyle;
  wrongStyle?: ResolvedWrongStyle;
  overrideScriptCode?: string | null;
  overrideScriptNonce?: number;
  scrubProgress?: number | null;
  scrubPaused?: boolean;
  manualPose?: ManualPoseOverride | null;
  recenterNonce?: number;
  isFever?: boolean;
  isDragging?: boolean;
  dragVelocity?: { vx: number; vy: number };
  dropNonce?: number;
  /** When provided AND useGlb is true, loads the .glb via GLTFLoader with AnimationMixer / T-Pose bone rig */
  glbBlob?: Blob | null;
  /** Explicit flag controlling whether to prefer glbBlob over procedural 3D rig (defaults to Boolean(glbBlob)) */
  useGlb?: boolean;
  glbClipMap?: GlbClipMap;
  widthPx: number;
  heightPx: number;
  trackGaze?: boolean;
  moodAnchorEditMode?: boolean;
  moodSampleSymbolId?: CalibrationSampleSymbolId;
  symbolInteractive?: boolean;
  selectedMoodSymbolType?: MotionSymbolType | null;
  onSelectMoodSymbol?: (symbol: { type: MotionSymbolType; pos: MotionSymbolPos }) => void;
  onGlbError?: () => void;
  onDiagnostic?: (report: GlbDiagnosticReport) => void;
  onScriptRuntimeError?: (error: string | null) => void;
}

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '')
      : '';
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return true;
  }
}

export function Mascot3DPetCanvas({
  character,
  theme,
  proportion,
  reaction = null,
  reactionNonce = 0,
  reactionStyle,
  wrongStyle = 'comfort',
  overrideScriptCode = null,
  overrideScriptNonce = 0,
  scrubProgress = null,
  scrubPaused = false,
  manualPose = null,
  recenterNonce = 0,
  isFever = false,
  isDragging = false,
  dragVelocity = { vx: 0, vy: 0 },
  dropNonce = 0,
  glbBlob = null,
  useGlb,
  glbClipMap,
  widthPx,
  heightPx,
  trackGaze = true,
  moodAnchorEditMode = false,
  moodSampleSymbolId = 'sweat',
  symbolInteractive = false,
  selectedMoodSymbolType = null,
  onSelectMoodSymbol,
  onGlbError,
  onDiagnostic,
  onScriptRuntimeError,
}: Mascot3DPetCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const onGlbErrorRef = useRef(onGlbError);
  onGlbErrorRef.current = onGlbError;
  const onDiagnosticRef = useRef(onDiagnostic);
  onDiagnosticRef.current = onDiagnostic;
  const onScriptRuntimeErrorRef = useRef(onScriptRuntimeError);
  onScriptRuntimeErrorRef.current = onScriptRuntimeError;

  const shouldUseGlb = useGlb !== undefined ? useGlb && Boolean(glbBlob) : Boolean(glbBlob);

  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [motionScriptsRev, setMotionScriptsRev] = useState(0);
  const [dynamicSymbol, setDynamicSymbol] = useState<{
    type: MotionSymbolType;
    pos: MotionSymbolPos;
    nonce: number;
  } | null>(null);
  const [faceAnchorOffset, setFaceAnchorOffset] = useState<MoodFaceAnchorOffset>(() =>
    loadMoodFaceAnchorConfig(character.id, '3d')
  );
  const [symbolOverrides, setSymbolOverrides] = useState<
    Partial<Record<MotionSymbolType, MoodSymbolOverride>>
  >(() => loadCharacterMoodSymbolOverrides(character.id, '3d'));
  const [haloConfig, setHaloConfig] = useState<MoodHaloConfig>(() =>
    loadMoodHaloConfig(character.id)
  );
  const symbolDragStartRef = useRef<MoodSymbolOverride | null>(null);
  const lastSymbolKeyRef = useRef('');
  const activeScriptRef = useRef<{
    fn: CompiledMotionFn | null;
    tripped: boolean;
  }>({ fn: null, tripped: false });

  useEffect(() => {
    const syncAnchor = () => {
      setFaceAnchorOffset(loadMoodFaceAnchorConfig(character.id, '3d'));
      setSymbolOverrides(loadCharacterMoodSymbolOverrides(character.id, '3d'));
      setHaloConfig(loadMoodHaloConfig(character.id));
    };
    syncAnchor();
    window.addEventListener(MOOD_FACE_ANCHOR_UPDATED_EVENT, syncAnchor);
    return () =>
      window.removeEventListener(MOOD_FACE_ANCHOR_UPDATED_EVENT, syncAnchor);
  }, [character.id]);

  const { semantic3dAnchors, projected3dAnchors, headCenter3d } = useMemo(() => {
    const headBounds = {
      headCenterX: 0.5,
      headTopY: 0.14,
      headHalfW: 0.18,
      headH: 0.19,
      bodyBottomY: 0.96,
      detected: true,
    };
    const sem = computeSemanticFaceAnchors(headBounds, faceAnchorOffset);
    const toPt = (p: { x: number; y: number }) => ({
      xPct: Math.max(8, Math.min(92, p.x * 100)),
      yPct: Math.max(8, Math.min(92, p.y * 100)),
      rawXPct: p.x * 100,
      rawYPct: p.y * 100,
    });
    const anchors: ProjectedSemanticAnchors = {
      forehead: toPt(sem.forehead),
      side: toPt(sem.side),
      cheekLeft: toPt(sem.cheekLeft),
      cheekRight: toPt(sem.cheekRight),
      bilateralLeft: toPt(sem.bilateralLeft),
      bilateralRight: toPt(sem.bilateralRight),
      crown: toPt(sem.crown),
      auraCenter: toPt(sem.auraCenter),
    };
    const center = toPt({
      x: sem.effCenterX,
      y: sem.effTopY + sem.headH * 0.46,
    });
    return { semantic3dAnchors: sem, projected3dAnchors: anchors, headCenter3d: center };
  }, [faceAnchorOffset]);

  const calibrationSampleSymbol = (
    CALIBRATION_SAMPLE_SYMBOLS.find((s) => s.id === moodSampleSymbolId) ??
    CALIBRATION_SAMPLE_SYMBOLS[0]
  ).symbol;
  const activeOverlaySymbol = moodAnchorEditMode
    ? calibrationSampleSymbol
    : dynamicSymbol
      ? { type: dynamicSymbol.type, pos: dynamicSymbol.pos }
      : null;

  const activeSymbolOverride: MoodSymbolOverride = activeOverlaySymbol
    ? symbolOverrides[activeOverlaySymbol.type] ?? DEFAULT_MOOD_SYMBOL_OVERRIDE
    : DEFAULT_MOOD_SYMBOL_OVERRIDE;
  const activePrimaryPointOverride = useMemo(() => {
    if (!activeOverlaySymbol) return null;
    const pt = resolveSymbolNormalizedPoint(
      semantic3dAnchors,
      activeOverlaySymbol.type,
      activeOverlaySymbol.pos,
      activeSymbolOverride
    );
    return {
      xPct: Math.max(8, Math.min(92, pt.x * 100)),
      yPct: Math.max(8, Math.min(92, pt.y * 100)),
      rawXPct: pt.x * 100,
      rawYPct: pt.y * 100,
    };
  }, [activeOverlaySymbol, semantic3dAnchors, activeSymbolOverride]);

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
    const next = clampMoodSymbolOverride({
      ...base,
      offsetX: base.offsetX + dxPx / Math.max(1, widthPx),
      offsetY: base.offsetY + dyPx / Math.max(1, heightPx),
    });
    const saved = saveMoodSymbolOverride(character.id, '3d', sym.type, next);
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
    const saved = saveMoodSymbolOverride(character.id, '3d', sym.type, {
      ...current,
      scale: nextScale,
    });
    setSymbolOverrides((prev) => ({ ...prev, [sym.type]: saved }));
  };

  useEffect(() => {
    const onUpdated = () => setMotionScriptsRev((v) => v + 1);
    window.addEventListener(MOTION_SCRIPTS_UPDATED_EVENT, onUpdated);
    return () =>
      window.removeEventListener(MOTION_SCRIPTS_UPDATED_EVENT, onUpdated);
  }, []);

  useEffect(() => {
    const needsScript =
      (reaction && reactionNonce > 0) || typeof scrubProgress === 'number';
    if (!needsScript) {
      activeScriptRef.current = { fn: null, tripped: false };
      lastSymbolKeyRef.current = '';
      setDynamicSymbol(null);
      return;
    }
    const triggerType: 'correct' | 'wrong' = reaction === 'wrong' ? 'wrong' : 'correct';
    const effectiveStyle: WrongReactionStyle =
      reactionStyle ?? character.wrongReactionStyle ?? wrongStyle ?? 'auto';
    const scriptCode =
      overrideScriptCode && overrideScriptCode.trim().length > 0
        ? overrideScriptCode
        : resolveActiveMotionScript(character, triggerType, effectiveStyle).code;
    const compiled = getOrCompileMotionScript(scriptCode);
    if (compiled.ok) {
      activeScriptRef.current = { fn: compiled.fn, tripped: false };
      onScriptRuntimeErrorRef.current?.(null);
    } else {
      activeScriptRef.current = { fn: null, tripped: false };
      onScriptRuntimeErrorRef.current?.(compiled.error);
    }
  }, [
    reaction,
    reactionNonce,
    scrubProgress !== null,
    reactionStyle,
    wrongStyle,
    character.id,
    character.wrongReactionStyle,
    overrideScriptCode,
    overrideScriptNonce,
    motionScriptsRev,
  ]);

  const liveStateRef = useRef({
    theme,
    proportion,
    reaction,
    reactionNonce,
    wrongStyle,
    isFever,
    isDragging,
    dragVx: dragVelocity.vx,
    dragVy: dragVelocity.vy,
    dropNonce,
    gazeX: 0,
    gazeY: 0,
    scrubProgress,
    manualPose,
    recenterNonce,
  });

  liveStateRef.current.theme = theme;
  liveStateRef.current.proportion = proportion;
  liveStateRef.current.reaction = reaction;
  liveStateRef.current.reactionNonce = reactionNonce;
  liveStateRef.current.wrongStyle = wrongStyle;
  liveStateRef.current.isFever = isFever;
  liveStateRef.current.isDragging = isDragging;
  liveStateRef.current.dragVx = dragVelocity.vx;
  liveStateRef.current.dragVy = dragVelocity.vy;
  liveStateRef.current.dropNonce = dropNonce;
  liveStateRef.current.scrubProgress = scrubProgress;
  liveStateRef.current.manualPose = manualPose;
  liveStateRef.current.recenterNonce = recenterNonce;

  useEffect(() => {
    if (recenterNonce <= 0) return;
    liveStateRef.current.gazeX = 0;
    liveStateRef.current.gazeY = 0;
    lastSymbolKeyRef.current = '';
    setDynamicSymbol(null);
  }, [recenterNonce]);

  const rigThemeUpdaterRef = useRef<((nextTheme: UiTheme) => void) | null>(null);
  const glbClipUpdaterRef = useRef<((nextMap?: GlbClipMap) => void) | null>(null);

  useEffect(() => {
    rigThemeUpdaterRef.current?.(theme);
  }, [theme]);

  useEffect(() => {
    glbClipUpdaterRef.current?.(glbClipMap ?? character.glbClipMap);
  }, [
    glbClipMap?.idle,
    glbClipMap?.correct,
    glbClipMap?.wrong,
    character.glbClipMap?.idle,
    character.glbClipMap?.correct,
    character.glbClipMap?.wrong,
  ]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let contextLost = false;
    let rafId = 0;
    let softwareTimerId = 0;
    let glbUrl: string | null = null;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        premultipliedAlpha: true,
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    setWebglUnavailable(false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.setSize(widthPx, heightPx, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.pointerEvents = 'none';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(softwareTimerId);
      setWebglUnavailable(true);
    };
    const handleContextRestored = () => {
      contextLost = false;
      setWebglUnavailable(false);
      lastTime = performance.now();
      tick();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();

    // Soft studio IBL via RoomEnvironment
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.62;
    roomEnv.dispose();

    const camera = new THREE.PerspectiveCamera(34, widthPx / heightPx, 0.1, 40);
    camera.position.set(0, 1.04, 3.85);
    camera.lookAt(0, 0.88, 0);

    // 3-Point Studio Lighting: Warm Key + Cool Rim + Soft Hemisphere Fill
    const hemiLight = new THREE.HemisphereLight(0xfffcf6, 0xd4e2f2, 1.05);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.05);
    keyLight.position.set(3.2, 5.2, 4.4);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xaad6ff, 1.15);
    rimLight.position.set(-3.6, 3.4, -3.5);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xffece4, 0.45);
    fillLight.position.set(-2.2, 1.4, 3.0);
    scene.add(fillLight);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    let activeProceduralRig: ProceduralPetRig | null = null;
    let activeGlbRig: GlbRigController | null = null;

    const scriptStageGroup = new THREE.Group();
    scene.add(scriptStageGroup);

    const mountProceduralRig = () => {
      if (disposed || activeProceduralRig) return;
      if (!isMilkFrogCharacter(character)) {
        // Strictly block crude humanoid geometry blocks
        onDiagnosticRef.current?.({
          source: 'procedural',
          boneCount: 0,
          animationCount: 0,
          animationNames: [],
          strategy: 'procedural',
          matchedBones: [],
          summaryText:
            '当前角色已停用粗糙代码 3D 人形，默认展示精致 2D 纸片人；如需 3D 展示请上传 .vrm 或 .glb 模型。',
        });
        return;
      }
      const rig = createProceduralPetRig(
        character.id,
        character.name,
        liveStateRef.current.theme,
        maxAnisotropy
      );
      scriptStageGroup.add(rig.root);
      activeProceduralRig = rig;
      rigThemeUpdaterRef.current = rig.setTheme;
      onDiagnosticRef.current?.({
        source: 'procedural',
        boneCount: 0,
        animationCount: 0,
        animationNames: [],
        strategy: 'procedural',
        matchedBones: [],
        summaryText: '当前渲染：奶蛙精雕代码 3D 模型（无缝梨形软胶 · 支持正常/Q版变形）',
      });
    };

    if (shouldUseGlb && glbBlob) {
      glbUrl = URL.createObjectURL(glbBlob);
      const loader = new GLTFLoader();
      loader.register((parser) => new VRMLoaderPlugin(parser));
      loader.load(
        glbUrl,
        (gltf) => {
          if (disposed) return;
          const loadedVrm = gltf.userData?.vrm as VRM | undefined;
          const rig = loadedVrm
            ? createVrmRigController(gltf, loadedVrm, liveStateRef.current.theme)
            : createGlbRigController(
                gltf,
                liveStateRef.current.theme,
                glbClipMap ?? character.glbClipMap
              );
          scriptStageGroup.add(rig.root);
          activeGlbRig = rig;
          rigThemeUpdaterRef.current = rig.setTheme;
          glbClipUpdaterRef.current = rig.setClipMap;
          onDiagnosticRef.current?.(rig.report);
        },
        undefined,
        () => {
          if (disposed) return;
          onGlbErrorRef.current?.();
          mountProceduralRig();
        }
      );
    } else {
      mountProceduralRig();
    }

    // Global pointer gaze tracking
    const updateGazeFromPointer = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.45;
      const dx = (clientX - cx) / Math.max(240, window.innerWidth * 0.36);
      const dy = -(clientY - cy) / Math.max(200, window.innerHeight * 0.36);
      liveStateRef.current.gazeX = THREE.MathUtils.clamp(dx, -1, 1);
      liveStateRef.current.gazeY = THREE.MathUtils.clamp(dy, -1, 1);
    };

    const handleGlobalPointerMove = (e: PointerEvent) => {
      updateGazeFromPointer(e.clientX, e.clientY);
    };
    const handleGlobalPointerDown = (e: PointerEvent) => {
      updateGazeFromPointer(e.clientX, e.clientY);
    };
    const handlePointerLeaveWindow = () => {
      liveStateRef.current.gazeX = 0;
      liveStateRef.current.gazeY = 0;
    };

    if (trackGaze) {
      window.addEventListener('pointermove', handleGlobalPointerMove, { passive: true });
      window.addEventListener('pointerdown', handleGlobalPointerDown, { passive: true });
      window.addEventListener('blur', handlePointerLeaveWindow);
    }

    let lastTime = performance.now();
    let elapsed = 0;
    let lastReactionNonce = liveStateRef.current.reactionNonce;
    let reactionElapsed = 0;
    let lastDropNonce = liveStateRef.current.dropNonce;
    let dropElapsed = 99;

    const scheduleNext = (cb: () => void) => {
      if (disposed || contextLost) return;
      if (isSoftwareGl) {
        softwareTimerId = window.setTimeout(() => {
          if (!disposed && !contextLost) {
            rafId = window.requestAnimationFrame(cb);
          }
        }, 34);
      } else {
        rafId = window.requestAnimationFrame(cb);
      }
    };

    const tick = () => {
      if (disposed || contextLost) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      const s = liveStateRef.current;
      if (s.reactionNonce !== lastReactionNonce) {
        lastReactionNonce = s.reactionNonce;
        reactionElapsed = 0;
      } else if (s.reaction !== null) {
        reactionElapsed += dt;
      }

      if (s.dropNonce !== lastDropNonce) {
        lastDropNonce = s.dropNonce;
        dropElapsed = 0;
      } else {
        dropElapsed += dt;
      }

      const animInput = {
        dt,
        elapsed,
        proportion: s.proportion,
        reaction: s.reaction,
        reactionElapsed,
        wrongStyle: s.wrongStyle,
        isFever: s.isFever,
        isDragging: s.isDragging,
        dragVx: s.dragVx,
        dragVy: s.dragVy,
        dropElapsed,
        gazeX: trackGaze ? s.gazeX : 0,
        gazeY: trackGaze ? s.gazeY : 0,
        theme: s.theme,
      };

      if (activeGlbRig) {
        activeGlbRig.update(animInput);
      } else if (activeProceduralRig) {
        activeProceduralRig.update(animInput);
      }

      // Cross-mode graceful JS motion script mapping + live pose picker onto 3D stage group + mood symbol overlay
      const scriptState = activeScriptRef.current;
      const scriptDurationSec = DEFAULT_MOTION_DURATION_SEC;
      if (s.manualPose?.active) {
        const mp = s.manualPose;
        scriptStageGroup.rotation.y = THREE.MathUtils.degToRad(
          THREE.MathUtils.clamp(mp.headX * 0.55 + mp.bodyX * 0.65, -24, 24)
        );
        scriptStageGroup.rotation.x = THREE.MathUtils.degToRad(
          THREE.MathUtils.clamp(-mp.headY * 0.45, -14, 14)
        );
        scriptStageGroup.rotation.z = THREE.MathUtils.degToRad(
          THREE.MathUtils.clamp(-(mp.headZ * 0.45 + mp.bodyZ * 0.5), -16, 16)
        );
        scriptStageGroup.position.y = 0;
        if (lastSymbolKeyRef.current) {
          lastSymbolKeyRef.current = '';
          setDynamicSymbol(null);
        }
      } else if (
        typeof s.scrubProgress === 'number' &&
        scriptState.fn &&
        !scriptState.tripped
      ) {
        const p = THREE.MathUtils.clamp(s.scrubProgress, 0, 1);
        const evalRes = evaluateMotionScriptFrame(
          scriptState.fn,
          p * scriptDurationSec,
          scriptDurationSec,
          p
        );
        if (!evalRes.ok) {
          scriptState.tripped = true;
          scriptStageGroup.rotation.set(0, 0, 0);
          scriptStageGroup.position.set(0, 0, 0);
          if (lastSymbolKeyRef.current) {
            lastSymbolKeyRef.current = '';
            setDynamicSymbol(null);
          }
          onScriptRuntimeErrorRef.current?.(evalRes.error);
        } else {
          const f = evalRes.frame;
          const w = f.envelope;
          scriptStageGroup.rotation.y = THREE.MathUtils.degToRad(
            THREE.MathUtils.clamp((f.head.x * 0.45 + f.body.x * 0.55) * w, -18, 18)
          );
          scriptStageGroup.rotation.x = THREE.MathUtils.degToRad(
            THREE.MathUtils.clamp(-f.head.y * 0.35 * w, -12, 12)
          );
          scriptStageGroup.rotation.z = THREE.MathUtils.degToRad(
            THREE.MathUtils.clamp(-(f.head.z * 0.35 + f.body.z * 0.45) * w, -10, 10)
          );
          scriptStageGroup.position.y = THREE.MathUtils.clamp(
            -f.offsetY * 1.4 * w,
            -0.06,
            0.05
          );
          const sym = w > 0.08 ? f.symbol : null;
          const symKey = sym ? `${sym.type}:${sym.pos}` : '';
          if (symKey !== lastSymbolKeyRef.current) {
            lastSymbolKeyRef.current = symKey;
            setDynamicSymbol(
              sym ? { type: sym.type, pos: sym.pos, nonce: Date.now() } : null
            );
          }
        }
      } else if (
        s.reaction !== null &&
        scriptState.fn &&
        !scriptState.tripped &&
        reactionElapsed <= scriptDurationSec
      ) {
        const p = THREE.MathUtils.clamp(reactionElapsed / scriptDurationSec, 0, 1);
        const evalRes = evaluateMotionScriptFrame(
          scriptState.fn,
          reactionElapsed,
          scriptDurationSec,
          p
        );
        if (!evalRes.ok) {
          scriptState.tripped = true;
          scriptStageGroup.rotation.set(0, 0, 0);
          scriptStageGroup.position.set(0, 0, 0);
          if (lastSymbolKeyRef.current) {
            lastSymbolKeyRef.current = '';
            setDynamicSymbol(null);
          }
          onScriptRuntimeErrorRef.current?.(evalRes.error);
        } else {
          const f = evalRes.frame;
          scriptStageGroup.rotation.y = THREE.MathUtils.degToRad(
            THREE.MathUtils.clamp(f.head.x * 0.45 + f.body.x * 0.55, -18, 18)
          );
          scriptStageGroup.rotation.z = THREE.MathUtils.degToRad(
            THREE.MathUtils.clamp(-(f.head.z * 0.35 + f.body.z * 0.45), -10, 10)
          );
          scriptStageGroup.position.y = THREE.MathUtils.clamp(
            -f.offsetY * 1.4,
            -0.06,
            0.05
          );
          const symKey = f.symbol ? `${f.symbol.type}:${f.symbol.pos}` : '';
          if (symKey !== lastSymbolKeyRef.current) {
            lastSymbolKeyRef.current = symKey;
            setDynamicSymbol(
              f.symbol
                ? { type: f.symbol.type, pos: f.symbol.pos, nonce: Date.now() }
                : null
            );
          }
        }
      } else {
        scriptStageGroup.rotation.x *= 0.85;
        scriptStageGroup.rotation.y *= 0.85;
        scriptStageGroup.rotation.z *= 0.85;
        scriptStageGroup.position.y *= 0.85;
        if (lastSymbolKeyRef.current) {
          lastSymbolKeyRef.current = '';
          setDynamicSymbol(null);
        }
      }

      renderer.render(scene, camera);
      scheduleNext(tick);
    };

    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(softwareTimerId);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      if (trackGaze) {
        window.removeEventListener('pointermove', handleGlobalPointerMove);
        window.removeEventListener('pointerdown', handleGlobalPointerDown);
        window.removeEventListener('blur', handlePointerLeaveWindow);
      }
      rigThemeUpdaterRef.current = null;
      glbClipUpdaterRef.current = null;

      if (glbUrl) URL.revokeObjectURL(glbUrl);
      if (activeGlbRig) {
        activeGlbRig.dispose();
        activeGlbRig = null;
      }
      if (activeProceduralRig) {
        activeProceduralRig.dispose();
        activeProceduralRig = null;
      }
      envTarget.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [character.id, character.name, shouldUseGlb, glbBlob, widthPx, heightPx, trackGaze]);

  if (webglUnavailable) {
    return (
      <div
        style={{ width: `${widthPx}px`, height: `${heightPx}px` }}
        className="relative flex items-center justify-center pointer-events-none select-none"
        aria-hidden="true"
      >
        {character.avatarUrl ? (
          <img
            src={character.avatarUrl}
            alt={character.name}
            referrerPolicy="no-referrer"
            draggable={false}
            className="w-14 h-14 rounded-full object-cover object-top shadow-md"
          />
        ) : (
          <Sparkles className="w-7 h-7 text-brand-text" aria-hidden="true" />
        )}
      </div>
    );
  }

  const haloVisual = getMoodHaloVisuals(
    haloConfig,
    THEME_ACCENT_HEX_STR[theme] ?? '#0F766E',
    THEME_GLOW_HEX_STR[theme] ?? '#5EEAD4'
  );

  return (
    <div
      style={{ width: `${widthPx}px`, height: `${heightPx}px` }}
      className="relative pointer-events-none select-none overflow-visible"
      aria-hidden="true"
    >
      {haloVisual && (
        <div
          aria-hidden="true"
          className="absolute z-0 w-[82%] h-[68%] rounded-full pointer-events-none transition-opacity duration-300"
          style={{
            left: `${projected3dAnchors.auraCenter.xPct.toFixed(2)}%`,
            top: `${projected3dAnchors.auraCenter.yPct.toFixed(2)}%`,
            transform: 'translate(-50%, -50%)',
            background: haloVisual.background,
            opacity: haloVisual.opacity,
          }}
        />
      )}
      <div ref={mountRef} className="relative z-[1] w-full h-full" />
      {moodAnchorEditMode ? (
        <div className="absolute inset-0 z-[2] pointer-events-none overflow-visible">
          <div
            aria-hidden="true"
            className="absolute pointer-events-none"
            style={{
              left: `${headCenter3d.xPct.toFixed(2)}%`,
              top: `${headCenter3d.yPct.toFixed(2)}%`,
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
            symbol={calibrationSampleSymbol}
            nonce={1}
            durationMs={2400}
            frozen={true}
            projectedAnchors={projected3dAnchors}
            primaryPointOverride={activePrimaryPointOverride}
            symbolScaleOverride={activeSymbolOverride.scale}
            interactive={symbolInteractive}
            isSelected={Boolean(
              symbolInteractive &&
                selectedMoodSymbolType === calibrationSampleSymbol.type
            )}
            selectionAccentColor={THEME_ACCENT_HEX_STR[theme] ?? '#0F766E'}
            onSelectSymbol={onSelectMoodSymbol}
            onDragSymbolDelta={handleSymbolDragDelta}
            onScaleSymbolTo={handleSymbolScaleTo}
            metrics={{
              headTopFrac: 0.14,
              visWidthFrac: 0.66,
              widthPx,
              heightPx,
            }}
          />
          <div className="absolute inset-x-1.5 bottom-1.5 flex justify-center pointer-events-none">
            <span className="px-2 py-0.5 rounded-md bg-black/70 text-white text-[9.5px] font-medium leading-tight text-center backdrop-blur-[2px]">
              拖动空白处调基准，直接拖贴图调单个位置与大小
            </span>
          </div>
        </div>
      ) : dynamicSymbol ? (
        <div className="absolute inset-0 z-[2] pointer-events-none overflow-visible">
          <Live2DMoodOverlay
            symbol={{ type: dynamicSymbol.type, pos: dynamicSymbol.pos }}
            nonce={dynamicSymbol.nonce}
            durationMs={2400}
            frozen={Boolean(scrubPaused)}
            projectedAnchors={projected3dAnchors}
            primaryPointOverride={activePrimaryPointOverride}
            symbolScaleOverride={activeSymbolOverride.scale}
            interactive={symbolInteractive}
            isSelected={Boolean(
              symbolInteractive &&
                selectedMoodSymbolType === dynamicSymbol.type
            )}
            selectionAccentColor={THEME_ACCENT_HEX_STR[theme] ?? '#0F766E'}
            onSelectSymbol={onSelectMoodSymbol}
            onDragSymbolDelta={handleSymbolDragDelta}
            onScaleSymbolTo={handleSymbolScaleTo}
            metrics={{
              headTopFrac: 0.14,
              visWidthFrac: 0.66,
              widthPx,
              heightPx,
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

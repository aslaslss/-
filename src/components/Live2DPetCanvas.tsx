import { useEffect, useMemo, useRef, useState } from 'react';
import * as PIXI from 'pixi.js';
import type { UiTheme } from '../types/quiz';
import type {
  CharacterCard,
  Live2dDiagnosticReport,
  WrongReactionStyle,
} from '../types/companion';
import type { ResolvedWrongStyle } from '../utils/proceduralPetRig';
import {
  CUSTOM_LIVE2D_MODELS_EVENT,
  buildCubism5CompatibilityWarning,
  ensureLive2dCoreScripts,
  resolveLive2dModelForCharacter,
  unpackLive2dZipToObjectUrls,
} from '../utils/live2dRuntime';
import { loadSlotLive2dZip } from '../utils/modelDb';
import {
  categorizeLimbParameters,
  computeEffectiveParamValue,
  createReactionMicroRandomness,
  evaluateLive2dReactionPose,
  getMoodSymbolCueId,
  getReactionDurationMs,
  resolveLive2dChoreographyProfile,
  type CategorizedLimbParams,
  type Live2dEvaluatedPose,
  type Live2dLimbTargets,
  type Live2dReactionKind,
  type Live2dTemplateId,
  type MoodSymbolCueId,
  type RawParamDescriptor,
  type ReactionMicroRandomness,
} from '../utils/live2dChoreography';
import {
  Live2DMoodOverlay,
  type Live2dFaceAnchorMetrics,
} from './Live2DMoodOverlay';
import {
  DEFAULT_MOTION_DURATION_SEC,
  MOTION_SCRIPTS_UPDATED_EVENT,
  convertMotionFrameToLive2dPose,
  evaluateMotionScriptFrame,
  getOrCompileMotionScript,
  resolveActiveMotionScript,
  type CompiledMotionFn,
  type ManualPoseOverride,
  type MotionSymbolPos,
  type MotionSymbolType,
} from '../utils/motionScriptRuntime';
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

export interface Live2DPetCanvasProps {
  character: CharacterCard;
  theme: UiTheme;
  reaction?: 'correct' | 'wrong' | null;
  reactionNonce?: number;
  /** Optional explicit template style ('auto' | 'laugh' | 'comfort' | 'tsundere' | 'strict') */
  reactionStyle?: WrongReactionStyle;
  wrongStyle?: ResolvedWrongStyle;
  /** Optional live-editing JS script body override from Motion Lab (bypasses saved store for instant preview) */
  overrideScriptCode?: string | null;
  /** Increment to force re-evaluation when overrideScriptCode changes */
  overrideScriptNonce?: number;
  /** Exact 0..1 progress override for Motion Lab timeline scrubbing / slow-mo / pause */
  scrubProgress?: number | null;
  /** Freezes mood symbol animation while timeline is paused/scrubbing */
  scrubPaused?: boolean;
  /** Real-time manual pose picker override (head x/y/z, body x/z, eyeBall x/y) */
  manualPose?: ManualPoseOverride | null;
  /** Increment to hard-recenter model framing, gaze, pose, and clear overlays */
  recenterNonce?: number;
  isFever?: boolean;
  patNonce?: number;
  live2dZipBlob?: Blob | null;
  widthPx: number;
  heightPx: number;
  trackGaze?: boolean;
  /** When true, stops the Pixi ticker & gaze tracking without destroying the WebGL model */
  paused?: boolean;
  reloadNonce?: number;
  hideBuiltinLoader?: boolean;
  moodAnchorEditMode?: boolean;
  moodSampleSymbolId?: CalibrationSampleSymbolId;
  symbolInteractive?: boolean;
  selectedMoodSymbolType?: MotionSymbolType | null;
  onSelectMoodSymbol?: (symbol: { type: MotionSymbolType; pos: MotionSymbolPos }) => void;
  onFallbackTo3D?: (reason: string) => void;
  onNoModelConfigured?: () => void;
  onLoaded?: () => void;
  onLoadingChange?: (loading: boolean) => void;
  onDiagnostic?: (report: Live2dDiagnosticReport) => void;
  onScriptRuntimeError?: (error: string | null) => void;
}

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

const THEME_FEVER_HEX: Record<UiTheme, number> = {
  academic: 0x0d9488,
  sakura: 0xec4899,
  kuromi: 0x9333ea,
  midnight: 0x38bdf8,
  butter: 0xf59e0b,
};

const LOAD_TIMEOUT_MS = 15000;
const TEXTURE_LOAD_TIMEOUT_MS = 9000;

const patchedLive2dFactories = new WeakSet<object>();
const patchedModelSettingsProtos = new WeakSet<object>();

/**
 * Loads a Live2D texture into an isolated PIXI.Texture (not registered in global
 * PIXI.utils.TextureCache / BaseTextureCache) without PIXI v6's buggy
 * CREATE_IMAGE_BITMAP double-fetch. Prevents cross-canvas BaseTexture destruction
 * when multiple Live2DPetCanvas instances mount/unmount with the same preset.
 */
function loadIsolatedTexture(
  url: string,
  crossOrigin?: string
): Promise<PIXI.Texture> {
  return new Promise<PIXI.Texture>((resolve, reject) => {
    const img = new Image();
    const isLocalScheme = /^(blob:|data:)/i.test(url);
    if (!isLocalScheme) {
      img.crossOrigin = crossOrigin ?? 'anonymous';
    }

    let settled = false;
    const timerId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      img.onload = null;
      img.onerror = null;
      reject(new Error(`Texture loading timeout: ${url}`));
    }, TEXTURE_LOAD_TIMEOUT_MS);

    img.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timerId);
      img.onload = null;
      img.onerror = null;
      try {
        if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
          reject(new Error(`Empty texture image: ${url}`));
          return;
        }
        const resource = new PIXI.ImageResource(img, {
          autoLoad: false,
          createBitmap: false,
        });
        const baseTexture = new PIXI.BaseTexture(resource, {
          scaleMode: PIXI.settings.SCALE_MODE,
          mipmap: PIXI.settings.MIPMAP_TEXTURES,
          alphaMode: PIXI.ALPHA_MODES.UNPACK,
        });
        if (!baseTexture.valid) {
          baseTexture.setRealSize(img.naturalWidth, img.naturalHeight);
        }
        resolve(new PIXI.Texture(baseTexture));
      } catch (err) {
        reject(
          err instanceof Error
            ? err
            : new Error(`Texture creation failed: ${url}`)
        );
      }
    };

    img.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timerId);
      img.onload = null;
      img.onerror = null;
      reject(new Error(`Texture loading error: ${url}`));
    };

    img.src = url;
  });
}

interface Live2dFactoryContextLike {
  settings?: {
    textures: string[];
    resolveURL: (path: string) => string;
  };
  live2dModel: {
    internalModel?: unknown;
    textures?: PIXI.Texture[];
    emit: (event: string, ...args: unknown[]) => void;
  };
  internalModel?: unknown;
  options?: { crossOrigin?: string };
}

function destroySettledTextures(
  results: PromiseSettledResult<PIXI.Texture>[]
): void {
  for (const r of results) {
    if (r.status === 'fulfilled') {
      try {
        r.value.destroy(true);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

/**
 * Drop-in replacement for pixi-live2d-display's `Live2DFactory.setupEssentials`:
 * 1. Uses `Promise.allSettled` immediately so a texture rejecting while `.moc`/`.moc3`
 *    is still downloading NEVER produces an unhandled promise rejection.
 * 2. Uses `loadIsolatedTexture` so destroying one Live2DPetCanvas never destroys
 *    shared textures in global PIXI TextureCache used by another canvas.
 */
async function safeSetupEssentials(
  context: Live2dFactoryContextLike,
  next: () => Promise<void>
): Promise<void> {
  if (!context.settings) {
    throw new TypeError('Missing settings.');
  }
  const live2DModel = context.live2dModel;
  const textureUrls = context.settings.textures.map((tex) =>
    /^(blob:|data:|https?:\/\/)/i.test(tex.trim())
      ? tex.trim()
      : context.settings!.resolveURL(tex)
  );
  const textureResultsPromise = Promise.allSettled(
    textureUrls.map((texUrl) =>
      loadIsolatedTexture(texUrl, context.options?.crossOrigin)
    )
  );

  try {
    await next();
  } catch (err) {
    void textureResultsPromise.then(destroySettledTextures);
    throw err;
  }

  if (context.internalModel) {
    live2DModel.internalModel = context.internalModel;
    live2DModel.emit('modelLoaded', context.internalModel);
  } else {
    void textureResultsPromise.then(destroySettledTextures);
    throw new TypeError('Missing internal model.');
  }

  const settledTextures = await textureResultsPromise;
  const failed = settledTextures.find(
    (r): r is PromiseRejectedResult => r.status === 'rejected'
  );
  if (failed) {
    destroySettledTextures(settledTextures);
    throw failed.reason instanceof Error
      ? failed.reason
      : new Error('Texture loading error');
  }

  live2DModel.textures = settledTextures.map(
    (r) => (r as PromiseFulfilledResult<PIXI.Texture>).value
  );
  live2DModel.emit('textureLoaded', live2DModel.textures);
}

function patchLive2dFactoryTextureLoader(
  factory: unknown,
  modelSettingsCtor?: unknown
): void {
  // CRITICAL FIX for local .zip model packs:
  // @pixi/utils `url.resolve('blob:https://host/a', 'blob:https://host/b')` corrupts
  // the protocol into `blob:https//host/b` (missing colon!), breaking all .moc/.png
  // asset loads inside unpacked .zip packages. Return already-resolved URLs verbatim.
  if (
    modelSettingsCtor &&
    (typeof modelSettingsCtor === 'function' ||
      typeof modelSettingsCtor === 'object')
  ) {
    const proto = (
      modelSettingsCtor as {
        prototype?: { resolveURL?: (path: string) => string };
      }
    ).prototype;
    if (
      proto &&
      typeof proto.resolveURL === 'function' &&
      !patchedModelSettingsProtos.has(proto)
    ) {
      const origResolve = proto.resolveURL;
      proto.resolveURL = function patchedResolveURL(
        this: unknown,
        path: string
      ): string {
        if (
          typeof path === 'string' &&
          /^(blob:|data:|https?:\/\/)/i.test(path.trim())
        ) {
          return path.trim();
        }
        return origResolve.call(this, path);
      };
      patchedModelSettingsProtos.add(proto);
    }
  }

  if (
    !factory ||
    (typeof factory !== 'object' && typeof factory !== 'function')
  ) {
    return;
  }
  const f = factory as {
    setupEssentials?: unknown;
    live2DModelMiddlewares?: unknown[];
  };
  if (patchedLive2dFactories.has(f)) return;
  if (!Array.isArray(f.live2DModelMiddlewares)) return;

  const original = f.setupEssentials;
  const idx = original ? f.live2DModelMiddlewares.indexOf(original) : -1;
  if (idx >= 0) {
    f.live2DModelMiddlewares[idx] = safeSetupEssentials;
    f.setupEssentials = safeSetupEssentials;
    patchedLive2dFactories.add(f);
  }
}

interface CoreModelLike {
  // Cubism 4 methods & properties
  setParameterValueById?: (id: string, value: number, weight?: number) => void;
  addParameterValueById?: (id: string, value: number, weight?: number) => void;
  getParameterCount?: () => number;
  getParameterId?: (index: number) => string;
  getParameterMinimumValue?: (index: number) => number;
  getParameterMaximumValue?: (index: number) => number;
  getParameterDefaultValue?: (index: number) => number;
  _model?: {
    parameters?: {
      count?: number;
      ids?: string[];
      minimumValues?: ArrayLike<number>;
      maximumValues?: ArrayLike<number>;
      defaultValues?: ArrayLike<number>;
    };
  };
  // Cubism 2 methods
  setParamFloat?: (id: string | number, value: number, weight?: number) => void;
  addToParamFloat?: (id: string | number, value: number, weight?: number) => void;
  getParamIndex?: (id: string) => number;
  getModelImpl?: () => {
    getParamDefSet?: () => {
      getParamDefFloatList?: () => Array<{
        getParamID?: () => { id?: string } | string;
        getMinValue?: () => number;
        getMaxValue?: () => number;
        getDefaultValue?: () => number;
      }>;
    };
  };
}

interface ExpressionDefLike {
  Name?: string;
  name?: string;
}

interface InternalModelLike {
  originalWidth?: number;
  originalHeight?: number;
  coreModel?: CoreModelLike;
  motionManager?: {
    definitions?: Partial<Record<string, unknown[]>>;
    groups?: { idle?: string };
    expressionManager?: {
      definitions?: ExpressionDefLike[];
    };
  };
  on?: (event: string, fn: () => void) => void;
  off?: (event: string, fn: () => void) => void;
}

interface Live2dModelHandle {
  anchor?: { set: (x: number, y?: number) => void };
  scale: { set: (x: number, y?: number) => void };
  x: number;
  y: number;
  width: number;
  height: number;
  autoUpdate?: boolean;
  internalModel?: InternalModelLike;
  update: (dt: number) => void;
  focus?: (x: number, y: number, instant?: boolean) => void;
  motion?: (group: string, index?: number, priority?: number) => Promise<boolean>;
  expression?: (id?: string | number) => Promise<boolean>;
  destroy: (options?: {
    children?: boolean;
    texture?: boolean;
    baseTexture?: boolean;
  }) => void;
}

interface ScannedModelCapabilities {
  cubismVersion: 'Cubism 4' | 'Cubism 2';
  isCubism4: boolean;
  motionGroups: string[];
  idleGroup: string | null;
  nonIdleGroups: string[];
  expressionNames: string[];
  allParamIds: Set<string>;
  paramBoundsMap: Map<string, RawParamDescriptor>;
  limbs: CategorizedLimbParams;
  hasEyeSmile: boolean;
}

interface VisibleBoundsMetrics {
  rawW: number;
  rawH: number;
  /** Visible width / rawW */
  visWidthFrac: number;
  /** Visible height / rawH */
  visHeightFrac: number;
  /** Horizontal offset of visible center relative to raw center (in rawW units) */
  visCenterXOffset: number;
  /** Vertical offset of visible top relative to raw center (in rawH units) */
  visTopOffset: number;
  /** Vertical offset of visible bottom relative to raw center (in rawH units) */
  visBottomOffset: number;
  isChibi: boolean;
}

const FOOT_ANCHOR_Y_FRAC = 0.95;
const TARGET_HEIGHT_FILL_NORMAL = 0.77;
const TARGET_HEIGHT_FILL_CHIBI = 0.76;
const TARGET_WIDTH_FILL_NORMAL = 0.88;
const TARGET_WIDTH_FILL_CHIBI = 0.86;
const TOP_SAFE_MARGIN_FRAC = 0.06;

interface ActiveParamAnim {
  kind: Live2dReactionKind;
  template: Live2dTemplateId;
  amplitudeScale: number;
  randomness: ReactionMicroRandomness;
  startTimeMs: number;
  durationMs: number;
  scriptFn?: CompiledMotionFn | null;
  scriptTripped?: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function setCoreParamByExactId(
  core: CoreModelLike | undefined,
  isCubism4: boolean,
  id: string,
  value: number,
  weight = 1
): void {
  if (!core) return;
  try {
    if (isCubism4 && core.setParameterValueById) {
      core.setParameterValueById(id, value, weight);
    } else if (!isCubism4 && core.setParamFloat) {
      core.setParamFloat(id, value, weight);
    }
  } catch {
    // Ignore missing parameter on custom models
  }
}

function setCoreParam(
  core: CoreModelLike | undefined,
  isCubism4: boolean,
  c4Id: string,
  c2Id: string,
  value: number,
  weight = 1
): void {
  setCoreParamByExactId(core, isCubism4, isCubism4 ? c4Id : c2Id, value, weight);
}

function addCoreParam(
  core: CoreModelLike | undefined,
  isCubism4: boolean,
  c4Id: string,
  c2Id: string,
  delta: number,
  weight = 1
): void {
  if (!core) return;
  try {
    if (isCubism4 && core.addParameterValueById) {
      core.addParameterValueById(c4Id, delta, weight);
    } else if (!isCubism4 && core.addToParamFloat) {
      core.addToParamFloat(c2Id, delta, weight);
    }
  } catch {
    // Ignore missing parameter on custom models
  }
}

const COMMON_CUBISM2_LIMB_IDS = [
  'PARAM_ARM_L',
  'PARAM_ARM_R',
  'PARAM_ARM_L_A',
  'PARAM_ARM_R_A',
  'PARAM_ARM_L_B',
  'PARAM_ARM_R_B',
  'PARAM_HAND_L',
  'PARAM_HAND_R',
  'PARAM_WRIST_L',
  'PARAM_WRIST_R',
  'PARAM_FINGER_L',
  'PARAM_FINGER_R',
  'PARAM_FIST_L',
  'PARAM_FIST_R',
  'PARAM_ELBOW_L',
  'PARAM_ELBOW_R',
  'PARAM_SHOULDER_L',
  'PARAM_SHOULDER_R',
  'PARAM_EAR_L',
  'PARAM_EAR_R',
  'PARAM_TAIL',
  'PARAM_WING_L',
  'PARAM_WING_R',
];

function scanAllParameters(
  core: CoreModelLike | undefined,
  isCubism4: boolean
): {
  allParamIds: Set<string>;
  paramBoundsMap: Map<string, RawParamDescriptor>;
  limbs: CategorizedLimbParams;
} {
  const allParamIds = new Set<string>();
  const paramBoundsMap = new Map<string, RawParamDescriptor>();
  const rawDescriptors: RawParamDescriptor[] = [];

  const registerParam = (id: string, min = -1, max = 1, def = 0) => {
    if (!id) return;
    if (!allParamIds.has(id)) {
      allParamIds.add(id);
      const desc: RawParamDescriptor = { id, min, max, def };
      rawDescriptors.push(desc);
      paramBoundsMap.set(id, desc);
    }
  };

  if (!core) {
    return { allParamIds, paramBoundsMap, limbs: categorizeLimbParameters([]) };
  }

  try {
    if (isCubism4) {
      // Prefer official Cubism 4 getParameterCount / getParameterMinimumValue / getParameterMaximumValue
      if (core.getParameterCount && core.getParameterId) {
        const count = core.getParameterCount();
        const rawParams = core._model?.parameters;
        for (let i = 0; i < count; i += 1) {
          const id = core.getParameterId(i);
          const min =
            core.getParameterMinimumValue?.(i) ??
            rawParams?.minimumValues?.[i] ??
            -1;
          const max =
            core.getParameterMaximumValue?.(i) ??
            rawParams?.maximumValues?.[i] ??
            1;
          const def =
            core.getParameterDefaultValue?.(i) ??
            rawParams?.defaultValues?.[i] ??
            0;
          registerParam(id, min, max, def);
        }
      } else {
        const rawParams = core._model?.parameters;
        if (rawParams?.ids && rawParams.ids.length > 0) {
          const count = rawParams.ids.length;
          for (let i = 0; i < count; i += 1) {
            registerParam(
              rawParams.ids[i],
              rawParams.minimumValues?.[i] ?? -1,
              rawParams.maximumValues?.[i] ?? 1,
              rawParams.defaultValues?.[i] ?? 0
            );
          }
        }
      }
    } else {
      // Cubism 2 parameter definition scan
      const defs = core
        .getModelImpl?.()
        ?.getParamDefSet?.()
        ?.getParamDefFloatList?.();
      if (Array.isArray(defs) && defs.length > 0) {
        for (const item of defs) {
          const rawId = item?.getParamID?.();
          const id =
            typeof rawId === 'string'
              ? rawId
              : typeof rawId?.id === 'string'
              ? rawId.id
              : '';
          if (id) {
            registerParam(
              id,
              item.getMinValue?.() ?? -1,
              item.getMaxValue?.() ?? 1,
              item.getDefaultValue?.() ?? 0
            );
          }
        }
      }
      // Also probe common Cubism 2 arm/hand/ear/tail IDs via getParamIndex
      if (core.getParamIndex) {
        for (const probeId of COMMON_CUBISM2_LIMB_IDS) {
          try {
            if (core.getParamIndex(probeId) >= 0) {
              registerParam(probeId, -1, 1, 0);
            }
          } catch {
            // Ignore
          }
        }
      }
    }
  } catch {
    // Non-fatal scan fallback
  }

  return {
    allParamIds,
    paramBoundsMap,
    limbs: categorizeLimbParameters(rawDescriptors),
  };
}

function scanModelCapabilities(
  model: Live2dModelHandle
): ScannedModelCapabilities {
  const internal = model.internalModel;
  const core = internal?.coreModel;
  const isCubism4 = Boolean(core?.setParameterValueById);
  const defs = internal?.motionManager?.definitions ?? {};
  const motionGroups = Object.keys(defs).filter((g) => {
    const arr = defs[g];
    return Array.isArray(arr) && arr.length > 0;
  });

  const declaredIdle = internal?.motionManager?.groups?.idle;
  const idleGroup =
    (declaredIdle && motionGroups.includes(declaredIdle)
      ? declaredIdle
      : motionGroups.find((g) => g.toLowerCase() === 'idle')) ?? null;

  const nonIdleGroups = motionGroups.filter((g) => g !== idleGroup);

  const rawExprs = internal?.motionManager?.expressionManager?.definitions ?? [];
  const expressionNames: string[] = [];
  for (let i = 0; i < rawExprs.length; i += 1) {
    const item = rawExprs[i];
    const name = item?.Name || item?.name || `Expr_${i + 1}`;
    expressionNames.push(name);
  }

  const { allParamIds, paramBoundsMap, limbs } = scanAllParameters(
    core,
    isCubism4
  );
  const hasEyeSmile = isCubism4
    ? allParamIds.has('ParamEyeLSmile') || allParamIds.has('ParamEyeRSmile')
    : allParamIds.has('PARAM_EYE_L_SMILE') || allParamIds.has('PARAM_EYE_R_SMILE');

  return {
    cubismVersion: isCubism4 ? 'Cubism 4' : 'Cubism 2',
    isCubism4,
    motionGroups,
    idleGroup,
    nonIdleGroups,
    expressionNames,
    allParamIds,
    paramBoundsMap,
    limbs,
    hasEyeSmile,
  };
}

/**
 * Measures the ACTUAL visible rendered silhouette bounds of any Live2D model
 * (Cubism 4, Cubism 2, built-in presets, slot custom URLs, or offline .zip)
 * by rendering a probe frame to a temporary RenderTexture and scanning
 * non-transparent pixels at 1px precision so headwear, ears, and feet are
 * captured accurately without floating detachment or top-edge clipping.
 */
function measureVisibleSilhouetteBounds(
  pixiApp: PIXI.Application,
  model: Live2dModelHandle,
  isChibi: boolean
): VisibleBoundsMetrics {
  const rawW = model.internalModel?.originalWidth || model.width || 600;
  const rawH = model.internalModel?.originalHeight || model.height || 800;
  const fallback: VisibleBoundsMetrics = {
    rawW,
    rawH,
    visWidthFrac: 0.9,
    visHeightFrac: 0.94,
    visCenterXOffset: 0,
    visTopOffset: -0.47,
    visBottomOffset: 0.47,
    isChibi,
  };

  try {
    const sampleSize = 256;
    const rt = PIXI.RenderTexture.create({
      width: sampleSize,
      height: sampleSize,
      resolution: 1,
    });

    const probeScale = Math.min(
      (sampleSize * 0.78) / rawW,
      (sampleSize * 0.78) / rawH
    );

    if (model.anchor?.set) {
      model.anchor.set(0.5, 0.5);
    }
    model.scale.set(probeScale);
    model.x = sampleSize * 0.5;
    model.y = sampleSize * 0.5;

    // Advance two short frames so drawables and initial physics settle cleanly
    model.update(16);
    model.update(16);

    const tempContainer = new PIXI.Container();
    tempContainer.addChild(model as unknown as PIXI.DisplayObject);
    pixiApp.renderer.render(tempContainer, { renderTexture: rt, clear: true });

    const rendererWithExtract = pixiApp.renderer as PIXI.Renderer & {
      extract?: { pixels: (target: PIXI.RenderTexture) => Uint8Array };
      plugins?: { extract?: { pixels: (target: PIXI.RenderTexture) => Uint8Array } };
    };
    const extractor =
      rendererWithExtract.extract ?? rendererWithExtract.plugins?.extract;
    const pixels = extractor ? extractor.pixels(rt) : null;
    tempContainer.removeChild(model as unknown as PIXI.DisplayObject);
    tempContainer.destroy({ children: false });
    rt.destroy(true);

    if (!pixels) {
      return fallback;
    }

    let minX = sampleSize;
    let minY = sampleSize;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < sampleSize; y += 1) {
      const rowOffset = y * sampleSize * 4;
      for (let x = 0; x < sampleSize; x += 1) {
        const a = pixels[rowOffset + x * 4 + 3];
        if (a > 12) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX <= minX + 8 || maxY <= minY + 8) {
      return fallback;
    }

    const drawnW = rawW * probeScale;
    const drawnH = rawH * probeScale;
    const visW = maxX - minX + 1;
    const visH = maxY - minY + 1;

    const visWidthFrac = clamp(visW / drawnW, 0.22, 1.25);
    const visHeightFrac = clamp(visH / drawnH, 0.25, 1.25);
    const visCenterX = (minX + maxX) * 0.5;
    const visCenterXOffset = clamp(
      (visCenterX - sampleSize * 0.5) / drawnW,
      -0.42,
      0.42
    );
    const visTopOffset = clamp((minY - sampleSize * 0.5) / drawnH, -0.65, 0.45);
    const visBottomOffset = clamp(
      (maxY - sampleSize * 0.5) / drawnH,
      -0.45,
      0.65
    );

    return {
      rawW,
      rawH,
      visWidthFrac,
      visHeightFrac,
      visCenterXOffset,
      visTopOffset,
      visBottomOffset,
      isChibi,
    };
  } catch {
    return fallback;
  }
}

interface AppliedFrameLayout {
  anchorX: number;
  anchorY: number;
  visibleWidthPx: number;
  visibleHeightPx: number;
}

function applyFullFrameLayout(
  model: Live2dModelHandle,
  rigContainer: PIXI.Container,
  shadowGfx: PIXI.Graphics,
  feverRing: PIXI.Graphics,
  bounds: VisibleBoundsMetrics,
  widthPx: number,
  heightPx: number
): AppliedFrameLayout {
  const visW = Math.max(1, bounds.rawW * bounds.visWidthFrac);
  const spanH = Math.max(
    bounds.visHeightFrac,
    Math.max(0.25, bounds.visBottomOffset - bounds.visTopOffset)
  );
  const visH = Math.max(1, bounds.rawH * spanH);

  // Balanced framing: ~77% resting height (chibi capped at 76%) with foot at 95%
  // -> guarantees ~18%~19% natural top headroom above headwear, ears, and ahoge.
  const targetHeightFill = bounds.isChibi
    ? TARGET_HEIGHT_FILL_CHIBI
    : TARGET_HEIGHT_FILL_NORMAL;
  const targetWidthFill = bounds.isChibi
    ? TARGET_WIDTH_FILL_CHIBI
    : TARGET_WIDTH_FILL_NORMAL;
  const fitScale = Math.min(
    (widthPx * targetWidthFill) / visW,
    (heightPx * targetHeightFill) / visH
  );

  const visibleWidthPx = visW * fitScale;
  const visibleHeightPx = visH * fitScale;

  // Place rigContainer pivot at the character's bottom-center foot line (95% of height)
  const anchorX = widthPx * 0.5;
  const anchorY = heightPx * FOOT_ANCHOR_Y_FRAC;
  rigContainer.position.set(anchorX, anchorY);
  rigContainer.rotation = 0;
  rigContainer.scale.set(1, 1);

  if (model.anchor?.set) {
    model.anchor.set(0.5, 0.5);
  }
  model.scale.set(fitScale);
  // Align actual visible silhouette bottom strictly to y = 0 and center to x = 0
  model.x = -bounds.visCenterXOffset * bounds.rawW * fitScale;
  model.y = -bounds.visBottomOffset * bounds.rawH * fitScale;

  // Redraw local-origin contact shadow sized to actual character footprint and anchored at foot line
  const shadowRx = clamp(visibleWidthPx * 0.36, widthPx * 0.2, widthPx * 0.33);
  const shadowRy = clamp(heightPx * 0.036, 2.5, heightPx * 0.044);
  shadowGfx.clear();
  shadowGfx.beginFill(0x0f172a, 0.08);
  shadowGfx.drawEllipse(0, 0, shadowRx * 1.18, shadowRy * 1.2);
  shadowGfx.endFill();
  shadowGfx.beginFill(0x0f172a, 0.16);
  shadowGfx.drawEllipse(0, 0, shadowRx, shadowRy);
  shadowGfx.endFill();
  shadowGfx.position.set(anchorX, anchorY + heightPx * 0.005);
  shadowGfx.scale.set(1, 1);
  shadowGfx.alpha = 1;

  feverRing.position.set(anchorX, anchorY + heightPx * 0.002);

  return { anchorX, anchorY, visibleWidthPx, visibleHeightPx };
}

/**
 * Directly overrides discovered left/right arm, left/right hand, and ear/tail/wing
 * parameters inside `beforeModelUpdate` (after motionManager) pushing them across
 * 75%~95% of each parameter's real [min, max] range for unmistakable gestures.
 */
function applyCategorizedLimbTargets(
  core: CoreModelLike | undefined,
  isCubism4: boolean,
  limbs: CategorizedLimbParams,
  targets: Live2dLimbTargets
): void {
  if (!core || limbs.all.length === 0 || targets.weight <= 0) return;

  const driveGroup = (
    group: CategorizedLimbParams['armL'],
    normVal: number
  ) => {
    for (let i = 0; i < group.length; i += 1) {
      const param = group[i];
      const val = computeEffectiveParamValue(param, normVal, targets.weight);
      // Force full weight (1) in beforeModelUpdate so idle motion never cancels our hand gesture
      setCoreParamByExactId(core, isCubism4, param.id, val, 1);
    }
  };

  driveGroup(limbs.armL, targets.armL);
  driveGroup(limbs.armR, targets.armR);
  driveGroup(limbs.handL, targets.handL);
  driveGroup(limbs.handR, targets.handR);
  driveGroup(limbs.accessory, targets.accessory);
}

/**
 * Applies one of the 5 high-recognizability big expressions directly in
 * `beforeModelUpdate` and smoothly fades back to neutral idle as `weight -> 0`.
 */
function applyBigExpressionToCore(
  core: CoreModelLike | undefined,
  isCubism4: boolean,
  pose: Live2dEvaluatedPose
): void {
  if (!core) return;
  const expr = pose.expression;
  const w = expr.weight;
  if (w <= 0) return;

  setCoreParam(
    core,
    isCubism4,
    'ParamEyeLSmile',
    'PARAM_EYE_L_SMILE',
    expr.eyeSmile * w,
    1
  );
  setCoreParam(
    core,
    isCubism4,
    'ParamEyeRSmile',
    'PARAM_EYE_R_SMILE',
    expr.eyeSmile * w,
    1
  );

  if (expr.eyeOpen !== null) {
    // Blend from neutral open (1.0) toward target eyeOpen so return-to-idle is seamless
    const blendedEyeOpen = 1 + (expr.eyeOpen - 1) * w;
    setCoreParam(
      core,
      isCubism4,
      'ParamEyeLOpen',
      'PARAM_EYE_L_OPEN',
      blendedEyeOpen,
      1
    );
    setCoreParam(
      core,
      isCubism4,
      'ParamEyeROpen',
      'PARAM_EYE_R_OPEN',
      blendedEyeOpen,
      1
    );
  }

  setCoreParam(core, isCubism4, 'ParamBrowLY', 'PARAM_BROW_L_Y', expr.browY, w);
  setCoreParam(core, isCubism4, 'ParamBrowRY', 'PARAM_BROW_R_Y', expr.browY, w);
  setCoreParam(
    core,
    isCubism4,
    'ParamBrowLAngle',
    'PARAM_BROW_L_ANGLE',
    expr.browAngle,
    w
  );
  setCoreParam(
    core,
    isCubism4,
    'ParamBrowRAngle',
    'PARAM_BROW_R_ANGLE',
    expr.browAngle,
    w
  );
  setCoreParam(
    core,
    isCubism4,
    'ParamMouthForm',
    'PARAM_MOUTH_FORM',
    expr.mouthForm,
    w
  );
  setCoreParam(
    core,
    isCubism4,
    'ParamMouthOpenY',
    'PARAM_MOUTH_OPEN_Y',
    expr.mouthOpenY * w,
    1
  );
  setCoreParam(
    core,
    isCubism4,
    'ParamCheek',
    'PARAM_CHEEK',
    expr.cheek * w,
    1
  );

  if (expr.eyeBallX !== null) {
    setCoreParam(
      core,
      isCubism4,
      'ParamEyeBallX',
      'PARAM_EYE_BALL_X',
      expr.eyeBallX,
      w
    );
  }
  if (expr.eyeBallY !== null) {
    setCoreParam(
      core,
      isCubism4,
      'ParamEyeBallY',
      'PARAM_EYE_BALL_Y',
      expr.eyeBallY,
      w
    );
  }
}

function restoreIdleMotionOnly(
  model: Live2dModelHandle,
  caps: ScannedModelCapabilities
): void {
  try {
    if (caps.idleGroup && model.motion) {
      void model.motion(caps.idleGroup, undefined, 2);
    }
  } catch {
    // Non-fatal
  }
}

export function Live2DPetCanvas({
  character,
  theme,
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
  patNonce = 0,
  live2dZipBlob = null,
  widthPx,
  heightPx,
  trackGaze = true,
  paused = false,
  reloadNonce = 0,
  hideBuiltinLoader = false,
  moodAnchorEditMode = false,
  moodSampleSymbolId = 'sweat',
  symbolInteractive = false,
  selectedMoodSymbolType = null,
  onSelectMoodSymbol,
  onFallbackTo3D,
  onLoaded,
  onLoadingChange,
  onDiagnostic,
  onScriptRuntimeError,
}: Live2DPetCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<PIXI.Application | null>(null);
  const rigContainerRef = useRef<PIXI.Container | null>(null);
  const shadowGfxRef = useRef<PIXI.Graphics | null>(null);
  const modelRef = useRef<Live2dModelHandle | null>(null);
  const boundsRef = useRef<VisibleBoundsMetrics | null>(null);
  const capsRef = useRef<ScannedModelCapabilities | null>(null);
  const feverRingRef = useRef<PIXI.Graphics | null>(null);
  const scrubScriptRef = useRef<{ fn: CompiledMotionFn | null; tripped: boolean }>({
    fn: null,
    tripped: false,
  });

  const onFallbackRef = useRef(onFallbackTo3D);
  onFallbackRef.current = onFallbackTo3D;
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;
  const onLoadingChangeRef = useRef(onLoadingChange);
  onLoadingChangeRef.current = onLoadingChange;
  const onDiagnosticRef = useRef(onDiagnostic);
  onDiagnosticRef.current = onDiagnostic;
  const onScriptRuntimeErrorRef = useRef(onScriptRuntimeError);
  onScriptRuntimeErrorRef.current = onScriptRuntimeError;

  const [loading, setLoading] = useState(true);
  const [slotOverrideRev, setSlotOverrideRev] = useState(0);
  const [motionScriptsRev, setMotionScriptsRev] = useState(0);
  const [webglRecoverNonce, setWebglRecoverNonce] = useState(0);
  const [moodOverlay, setMoodOverlay] = useState<{
    cue: MoodSymbolCueId;
    nonce: number;
    durationMs: number;
  } | null>(null);
  const [dynamicSymbol, setDynamicSymbol] = useState<{
    type: MotionSymbolType;
    pos: MotionSymbolPos;
    nonce: number;
    durationMs: number;
  } | null>(null);
  const lastDynamicSymbolKeyRef = useRef<string>('');
  const [faceMetrics, setFaceMetrics] = useState<Live2dFaceAnchorMetrics>(() => ({
    headTopFrac: 0.16,
    visWidthFrac: 0.68,
    widthPx,
    heightPx,
  }));
  const [faceAnchorOffset, setFaceAnchorOffset] = useState<MoodFaceAnchorOffset>(() =>
    loadMoodFaceAnchorConfig(character.id, 'live2d')
  );
  const [symbolOverrides, setSymbolOverrides] = useState<
    Partial<Record<MotionSymbolType, MoodSymbolOverride>>
  >(() => loadCharacterMoodSymbolOverrides(character.id, 'live2d'));
  const [haloConfig, setHaloConfig] = useState<MoodHaloConfig>(() =>
    loadMoodHaloConfig(character.id)
  );
  const symbolDragStartRef = useRef<MoodSymbolOverride | null>(null);
  const moodTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const syncAnchor = () => {
      const loaded = loadMoodFaceAnchorConfig(character.id, 'live2d');
      setFaceAnchorOffset((prev) =>
        Math.abs(prev.offsetX - loaded.offsetX) < 0.0001 &&
        Math.abs(prev.offsetY - loaded.offsetY) < 0.0001 &&
        Math.abs(prev.spread - loaded.spread) < 0.001
          ? prev
          : loaded
      );
      const loadedSymbols = loadCharacterMoodSymbolOverrides(
        character.id,
        'live2d'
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
  }, [character.id]);

  const { semanticLive2dAnchors, projectedLive2dAnchors, live2dHeadCenter } = useMemo(() => {
    const headBounds = {
      headCenterX: 0.5,
      headTopY: faceMetrics.headTopFrac,
      headHalfW: clamp(faceMetrics.visWidthFrac * 0.28, 0.12, 0.26),
      headH: 0.19,
      bodyBottomY: 0.96,
      detected: true,
    };
    const sem = computeSemanticFaceAnchors(headBounds, faceAnchorOffset);
    const toPt = (p: { x: number; y: number }) => ({
      xPct: clamp(p.x * 100, 8, 92),
      yPct: clamp(p.y * 100, 8, 92),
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
    return {
      semanticLive2dAnchors: sem,
      projectedLive2dAnchors: anchors,
      live2dHeadCenter: center,
    };
  }, [faceMetrics.headTopFrac, faceMetrics.visWidthFrac, faceAnchorOffset]);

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
      semanticLive2dAnchors,
      activeOverlaySymbol.type,
      activeOverlaySymbol.pos,
      activeSymbolOverride
    );
    return {
      xPct: clamp(pt.x * 100, 8, 92),
      yPct: clamp(pt.y * 100, 8, 92),
      rawXPct: pt.x * 100,
      rawYPct: pt.y * 100,
    };
  }, [activeOverlaySymbol, semanticLive2dAnchors, activeSymbolOverride]);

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
    const saved = saveMoodSymbolOverride(character.id, 'live2d', sym.type, next);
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
    const saved = saveMoodSymbolOverride(character.id, 'live2d', sym.type, {
      ...current,
      scale: nextScale,
    });
    setSymbolOverrides((prev) => ({ ...prev, [sym.type]: saved }));
  };

  // Dynamically resolve 5-template personality profile (auto classifies purely by persona text)
  const effectiveStyleProp: WrongReactionStyle =
    reactionStyle ?? character.wrongReactionStyle ?? wrongStyle ?? 'auto';
  const choreographyProfile = resolveLive2dChoreographyProfile(
    character,
    effectiveStyleProp
  );

  const livePropsRef = useRef({
    theme,
    isFever,
    widthPx,
    heightPx,
    profile: choreographyProfile,
    scrubProgress,
    scrubPaused,
    manualPose,
    paused,
  });
  livePropsRef.current.theme = theme;
  livePropsRef.current.isFever = isFever;
  livePropsRef.current.widthPx = widthPx;
  livePropsRef.current.heightPx = heightPx;
  livePropsRef.current.profile = choreographyProfile;
  livePropsRef.current.scrubProgress = scrubProgress;
  livePropsRef.current.scrubPaused = scrubPaused;
  livePropsRef.current.manualPose = manualPose;
  livePropsRef.current.paused = paused;

  // Pause/resume Pixi ticker cleanly without unloading WebGL textures
  useEffect(() => {
    const app = appRef.current;
    if (!app) return;
    try {
      if (paused) {
        if (app.ticker.started) {
          app.ticker.stop();
        }
      } else if (!app.ticker.started) {
        app.ticker.start();
      }
    } catch {
      // Ignore during teardown
    }
  }, [paused]);

  // Shared real-time procedural parameter + grounded container kinematics driver state
  const driverRef = useRef({
    elapsedSec: 0,
    gazeTargetX: 0,
    gazeTargetY: 0,
    gazeX: 0,
    gazeY: 0,
    nextBlinkAtSec: 2.6 + Math.random() * 1.8,
    blinkStartSec: -1,
    activeAnim: null as ActiveParamAnim | null,
    lastEvaluatedPose: null as Live2dEvaluatedPose | null,
    lastEvaluatedSignedOffsetYFrac: null as number | null,
    anchorX: widthPx * 0.5,
    anchorY: heightPx * FOOT_ANCHOR_Y_FRAC,
    visibleWidthPx: widthPx * 0.68,
    visibleHeightPx: heightPx * TARGET_HEIGHT_FILL_NORMAL,
    isChibiModel: false,
  });

  // Re-load automatically whenever user's custom Live2D library changes
  useEffect(() => {
    const onModelsChanged = () => setSlotOverrideRev((r) => r + 1);
    window.addEventListener(CUSTOM_LIVE2D_MODELS_EVENT, onModelsChanged);
    return () => {
      window.removeEventListener(CUSTOM_LIVE2D_MODELS_EVENT, onModelsChanged);
    };
  }, []);

  // Hot-sync whenever custom JS motion scripts are saved/imported/restored in Motion Lab
  useEffect(() => {
    const onMotionScriptsUpdated = () => setMotionScriptsRev((v) => v + 1);
    window.addEventListener(
      MOTION_SCRIPTS_UPDATED_EVENT,
      onMotionScriptsUpdated
    );
    return () => {
      window.removeEventListener(
        MOTION_SCRIPTS_UPDATED_EVENT,
        onMotionScriptsUpdated
      );
    };
  }, []);

  const syncDynamicSymbol = (
    next: { type: MotionSymbolType; pos: MotionSymbolPos } | null,
    durationMs: number
  ) => {
    const key = next ? `${next.type}:${next.pos}` : '';
    if (key === lastDynamicSymbolKeyRef.current) return;
    lastDynamicSymbolKeyRef.current = key;
    if (!next) {
      setDynamicSymbol(null);
    } else {
      setDynamicSymbol({
        type: next.type,
        pos: next.pos,
        nonce: Date.now(),
        durationMs,
      });
    }
  };

  const showMoodOverlayBriefly = (
    cue: MoodSymbolCueId,
    durationMs: number
  ) => {
    if (moodTimerRef.current !== null) {
      window.clearTimeout(moodTimerRef.current);
    }
    lastDynamicSymbolKeyRef.current = '';
    setDynamicSymbol(null);
    setMoodOverlay({ cue, nonce: Date.now(), durationMs });
    moodTimerRef.current = window.setTimeout(() => {
      moodTimerRef.current = null;
      setMoodOverlay(null);
    }, durationMs);
  };

  useEffect(() => {
    return () => {
      if (moodTimerRef.current !== null) {
        window.clearTimeout(moodTimerRef.current);
      }
    };
  }, []);

  // Zero-reload smooth real-time resize when floating companion size slider/buttons change!
  useEffect(() => {
    const app = appRef.current;
    const model = modelRef.current;
    const rig = rigContainerRef.current;
    const shadow = shadowGfxRef.current;
    const ring = feverRingRef.current;
    const bounds = boundsRef.current;
    if (!app || !model || !rig || !shadow || !ring || !bounds) {
      setFaceMetrics((prev) => ({ ...prev, widthPx, heightPx }));
      return;
    }

    try {
      app.renderer.resize(widthPx, heightPx);
      const layout = applyFullFrameLayout(
        model,
        rig,
        shadow,
        ring,
        bounds,
        widthPx,
        heightPx
      );
      driverRef.current.anchorX = layout.anchorX;
      driverRef.current.anchorY = layout.anchorY;
      driverRef.current.visibleWidthPx = layout.visibleWidthPx;
      driverRef.current.visibleHeightPx = layout.visibleHeightPx;
      setFaceMetrics({
        headTopFrac: clamp(
          (layout.anchorY - layout.visibleHeightPx) / Math.max(1, heightPx),
          0.04,
          0.35
        ),
        visWidthFrac: clamp(
          layout.visibleWidthPx / Math.max(1, widthPx),
          0.35,
          0.9
        ),
        widthPx,
        heightPx,
      });
    } catch {
      // Ignore resize edge cases during teardown
    }
  }, [widthPx, heightPx]);

  // Unified 5-template JS sandbox reaction trigger (shared by Motion Lab, preview test buttons & live quiz)
  useEffect(() => {
    if (!reaction) {
      driverRef.current.activeAnim = null;
      driverRef.current.lastEvaluatedPose = null;
      driverRef.current.lastEvaluatedSignedOffsetYFrac = null;
      if (moodTimerRef.current !== null) {
        window.clearTimeout(moodTimerRef.current);
        moodTimerRef.current = null;
      }
      setMoodOverlay(null);
      lastDynamicSymbolKeyRef.current = '';
      setDynamicSymbol(null);
      const m = modelRef.current;
      const caps = capsRef.current;
      if (m && caps) {
        restoreIdleMotionOnly(m, caps);
      }
      return;
    }
    if (reactionNonce <= 0) return;

    const profile = livePropsRef.current.profile;
    const randomness = createReactionMicroRandomness();
    const durationMs = getReactionDurationMs(
      reaction,
      profile.template,
      randomness
    );

    const scriptCode =
      overrideScriptCode && overrideScriptCode.trim().length > 0
        ? overrideScriptCode
        : resolveActiveMotionScript(character, reaction, effectiveStyleProp).code;

    const compiled = getOrCompileMotionScript(scriptCode);
    let scriptFn: CompiledMotionFn | null = null;
    if (compiled.ok) {
      scriptFn = compiled.fn;
      onScriptRuntimeErrorRef.current?.(null);
    } else {
      onScriptRuntimeErrorRef.current?.(compiled.error);
    }

    driverRef.current.activeAnim = {
      kind: reaction,
      template: profile.template,
      amplitudeScale: profile.amplitudeScale,
      randomness,
      startTimeMs: performance.now(),
      durationMs,
      scriptFn,
      scriptTripped: false,
    };

    if (scriptFn) {
      // Dynamic JS script drives ctx.setSymbol() directly
      if (moodTimerRef.current !== null) {
        window.clearTimeout(moodTimerRef.current);
        moodTimerRef.current = null;
      }
      setMoodOverlay(null);
      lastDynamicSymbolKeyRef.current = '';
      setDynamicSymbol(null);
    } else {
      // Compile-time fallback to static choreography cue
      showMoodOverlayBriefly(
        getMoodSymbolCueId(reaction, profile.template),
        durationMs
      );
    }
  }, [
    reaction,
    reactionNonce,
    choreographyProfile.template,
    choreographyProfile.amplitudeScale,
    character.id,
    character.wrongReactionStyle,
    effectiveStyleProp,
    overrideScriptCode,
    overrideScriptNonce,
    motionScriptsRev,
  ]);

  // Keep compiled scrub script up to date for instant timeline scrubbing even when paused
  useEffect(() => {
    const triggerForScrub: 'correct' | 'wrong' = reaction === 'wrong' ? 'wrong' : 'correct';
    const scriptCode =
      overrideScriptCode && overrideScriptCode.trim().length > 0
        ? overrideScriptCode
        : resolveActiveMotionScript(character, triggerForScrub, effectiveStyleProp).code;
    const compiled = getOrCompileMotionScript(scriptCode);
    if (compiled.ok) {
      scrubScriptRef.current = { fn: compiled.fn, tripped: false };
    } else {
      scrubScriptRef.current = { fn: null, tripped: false };
    }
  }, [
    reaction,
    character.id,
    character.wrongReactionStyle,
    effectiveStyleProp,
    overrideScriptCode,
    overrideScriptNonce,
    motionScriptsRev,
  ]);

  // One-click hard recenter: resets gaze, framing layout, active animation, and mood symbols
  useEffect(() => {
    if (recenterNonce <= 0) return;
    const st = driverRef.current;
    st.gazeTargetX = 0;
    st.gazeTargetY = 0;
    st.gazeX = 0;
    st.gazeY = 0;
    st.activeAnim = null;
    st.lastEvaluatedPose = null;
    st.lastEvaluatedSignedOffsetYFrac = null;
    if (moodTimerRef.current !== null) {
      window.clearTimeout(moodTimerRef.current);
      moodTimerRef.current = null;
    }
    setMoodOverlay(null);
    lastDynamicSymbolKeyRef.current = '';
    setDynamicSymbol(null);

    const model = modelRef.current;
    const rig = rigContainerRef.current;
    const shadow = shadowGfxRef.current;
    const ring = feverRingRef.current;
    const bounds = boundsRef.current;
    const caps = capsRef.current;
    if (model && rig && shadow && ring && bounds) {
      const curW = livePropsRef.current.widthPx;
      const curH = livePropsRef.current.heightPx;
      const layout = applyFullFrameLayout(model, rig, shadow, ring, bounds, curW, curH);
      st.anchorX = layout.anchorX;
      st.anchorY = layout.anchorY;
      st.visibleWidthPx = layout.visibleWidthPx;
      st.visibleHeightPx = layout.visibleHeightPx;
      model.focus?.(curW * 0.5, curH * 0.34, true);
    }
    if (model && caps) {
      restoreIdleMotionOnly(model, caps);
    }
  }, [recenterNonce]);

  // Head-pat trigger on double-click
  useEffect(() => {
    if (patNonce <= 0) return;
    const profile = livePropsRef.current.profile;
    const randomness = createReactionMicroRandomness();
    const durationMs = getReactionDurationMs(
      'pat',
      profile.template,
      randomness
    );

    driverRef.current.activeAnim = {
      kind: 'pat',
      template: profile.template,
      amplitudeScale: profile.amplitudeScale,
      randomness,
      startTimeMs: performance.now(),
      durationMs,
    };
    showMoodOverlayBriefly('pat', durationMs);
  }, [patNonce]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let isLoadingModel = false;
    let pendingZipRevoke = false;
    let revokeZipUrls: (() => void) | null = null;
    let app: PIXI.Application | null = null;
    let loadedModel: Live2dModelHandle | null = null;
    let beforeUpdateHandler: (() => void) | null = null;
    let timeoutId = 0;
    let contextLostRecoveryScheduled = false;
    let boundCanvasView: HTMLCanvasElement | null = null;
    let webglContextLostHandler: ((e: Event) => void) | null = null;
    let webglContextRestoredHandler: (() => void) | null = null;
    let visibilityChangeHandler: (() => void) | null = null;

    const triggerWebglSelfHeal = () => {
      if (disposed || contextLostRecoveryScheduled) return;
      contextLostRecoveryScheduled = true;
      setWebglRecoverNonce((n) => n + 1);
    };

    setLoading(true);
    onLoadingChangeRef.current?.(true);
    const initW = livePropsRef.current.widthPx;
    const initH = livePropsRef.current.heightPx;
    driverRef.current.anchorX = initW * 0.5;
    driverRef.current.anchorY = initH * FOOT_ANCHOR_Y_FRAC;
    driverRef.current.visibleWidthPx = initW * 0.68;
    driverRef.current.visibleHeightPx = initH * TARGET_HEIGHT_FILL_NORMAL;

    // Expose PIXI globally for pixi-live2d-display internal compatibility
    // and disable PIXI v6 double-fetch ImageBitmap pipeline.
    PIXI.settings.CREATE_IMAGE_BITMAP = false;
    (window as unknown as Record<string, unknown>).PIXI = PIXI;

    const detachLifecycleListeners = () => {
      if (boundCanvasView) {
        if (webglContextLostHandler) {
          boundCanvasView.removeEventListener('webglcontextlost', webglContextLostHandler);
        }
        if (webglContextRestoredHandler) {
          boundCanvasView.removeEventListener('webglcontextrestored', webglContextRestoredHandler);
        }
        boundCanvasView = null;
      }
      webglContextLostHandler = null;
      webglContextRestoredHandler = null;
      if (visibilityChangeHandler) {
        document.removeEventListener('visibilitychange', visibilityChangeHandler);
        visibilityChangeHandler = null;
      }
    };

    const cleanupResources = () => {
      window.clearTimeout(timeoutId);
      detachLifecycleListeners();
      if (loadedModel && beforeUpdateHandler) {
        try {
          loadedModel.internalModel?.off?.(
            'beforeModelUpdate',
            beforeUpdateHandler
          );
        } catch {
          // Ignore listener removal errors
        }
        beforeUpdateHandler = null;
      }
      if (loadedModel) {
        try {
          loadedModel.destroy({
            children: true,
            texture: true,
            baseTexture: true,
          });
        } catch {
          // Ignore destroy errors
        }
        loadedModel = null;
      }
      modelRef.current = null;
      boundsRef.current = null;
      capsRef.current = null;
      rigContainerRef.current = null;
      shadowGfxRef.current = null;
      feverRingRef.current = null;
      appRef.current = null;
      if (app) {
        try {
          app.ticker.stop();
          app.destroy(true, {
            children: true,
            texture: true,
            baseTexture: true,
          });
        } catch {
          // Ignore destroy errors
        }
        app = null;
      }
      if (revokeZipUrls) {
        if (isLoadingModel) {
          pendingZipRevoke = true;
        } else {
          revokeZipUrls();
          revokeZipUrls = null;
        }
      }
    };

    const failAndFallback = (reason: string) => {
      if (disposed) return;
      disposed = true;
      cleanupResources();
      setLoading(false);
      onLoadingChangeRef.current?.(false);
      onFallbackRef.current?.(reason);
    };

    const resolvedModel = resolveLive2dModelForCharacter(character);
    if (!resolvedModel) {
      setLoading(false);
      onLoadingChangeRef.current?.(false);
      return;
    }

    // Extended 15-second timeout guard so cross-network HD Cubism 4 models finish downloading cleanly
    timeoutId = window.setTimeout(() => {
      failAndFallback('Live2D 加载超时（>15秒），已平滑切回无框 2D 纸片人');
    }, LOAD_TIMEOUT_MS);

    const updateGazeFromClientXY = (clientX: number, clientY: number) => {
      if (livePropsRef.current.paused) return;
      if (!app?.view) return;
      const rect = app.view.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.34;
      const nx = clamp((clientX - cx) / 280, -1, 1);
      const ny = clamp((cy - clientY) / 280, -1, 1);
      driverRef.current.gazeTargetX = nx;
      driverRef.current.gazeTargetY = ny;

      const m = modelRef.current;
      if (m?.focus) {
        const curW = livePropsRef.current.widthPx;
        const curH = livePropsRef.current.heightPx;
        const localX = ((clientX - rect.left) / rect.width) * curW;
        const localY = ((clientY - rect.top) / rect.height) * curH;
        m.focus(localX, localY);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      updateGazeFromClientXY(e.clientX, e.clientY);
    };

    const handleTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) {
        updateGazeFromClientXY(t.clientX, t.clientY);
      }
    };

    const init = async () => {
      try {
        // Step 1: Lazy-load Cubism 4 (live2dcubismcore.min.js) & Cubism 2 (live2d.min.js) only when a custom model exists
        const cores = await ensureLive2dCoreScripts();
        if (disposed) return;
        if (!cores.cubism4 && !cores.cubism2) {
          failAndFallback('Live2D 运行时暂不可达，已平滑切回无框 2D 纸片人');
          return;
        }

        // Step 2: Resolve user custom Live2D model (online URL or local IndexedDB .zip)
        const candidateUrls: string[] = [];
        let sourceLabel = resolvedModel.name;
        let expectsCubism4 = resolvedModel.expectsCubism4;
        let unpackedMeta: {
          moc3Version: number | null;
          generationLabel: string;
          hasVtubeConfig: boolean;
          injectedExpressionCount: number;
          injectedMotionCount: number;
        } | null = null;
        const isChibiModel = resolvedModel.isChibi;

        if (resolvedModel.sourceType === 'zip') {
          let resolvedZipBlob: Blob | null = live2dZipBlob ?? null;
          if (!resolvedZipBlob) {
            const slotRec = await loadSlotLive2dZip(resolvedModel.id);
            if (disposed) return;
            if (slotRec?.blob) {
              resolvedZipBlob = slotRec.blob;
            }
          }
          if (!resolvedZipBlob) {
            failAndFallback('本地 Live2D 模型包尚未就绪');
            return;
          }
          const unpacked = await unpackLive2dZipToObjectUrls(
            resolvedZipBlob,
            resolvedModel.zipModelEntryPath
          );
          if (disposed) {
            unpacked.revokeAll();
            return;
          }
          if (unpacked.isCubism5) {
            unpacked.revokeAll();
            failAndFallback(buildCubism5CompatibilityWarning(unpacked.moc3Version));
            return;
          }
          revokeZipUrls = unpacked.revokeAll;
          candidateUrls.push(unpacked.modelJsonUrl);
          expectsCubism4 = unpacked.isCubism4;
          unpackedMeta = {
            moc3Version: unpacked.moc3Version,
            generationLabel: unpacked.generationLabel,
            hasVtubeConfig: unpacked.hasVtubeConfig,
            injectedExpressionCount: unpacked.injectedExpressionCount,
            injectedMotionCount: unpacked.injectedMotionCount,
          };
          sourceLabel = `${resolvedModel.name}（本地包 ${resolvedModel.zipFileName || 'model.zip'}）`;
        } else {
          if (resolvedModel.candidateUrls.length === 0) {
            failAndFallback('Live2D 模型链接无效');
            return;
          }
          candidateUrls.push(...resolvedModel.candidateUrls);
          sourceLabel = `${resolvedModel.name}（在线链接）`;
        }

        driverRef.current.isChibiModel = isChibiModel;

        if (expectsCubism4 && !cores.cubism4) {
          failAndFallback('Cubism 4 运行时加载受限，已平滑切回无框 2D 纸片人');
          return;
        }
        if (!expectsCubism4 && !cores.cubism2) {
          failAndFallback('Cubism 2 运行时加载受限，已平滑切回无框 2D 纸片人');
          return;
        }

        // Dynamic import matching available runtimes
        const mod =
          cores.cubism2 && cores.cubism4
            ? await import('pixi-live2d-display')
            : cores.cubism4
            ? await import('pixi-live2d-display/cubism4')
            : await import('pixi-live2d-display/cubism2');
        if (disposed) return;

        const { Live2DModel, Live2DFactory, ModelSettings } = mod;
        patchLive2dFactoryTextureLoader(Live2DFactory, ModelSettings);
        // Explicitly register PIXI.Ticker before instantiation
        Live2DModel.registerTicker(PIXI.Ticker);

        // Step 2: Retina HD transparent frameless Pixi Application
        const startW = livePropsRef.current.widthPx;
        const startH = livePropsRef.current.heightPx;
        const pixiApp = new PIXI.Application({
          width: startW,
          height: startH,
          backgroundAlpha: 0,
          antialias: true,
          autoDensity: true,
          autoStart: true,
          resolution: Math.min(window.devicePixelRatio || 2, 2),
          powerPreference: 'high-performance',
        });
        if (disposed) {
          pixiApp.destroy(true, {
            children: true,
            texture: true,
            baseTexture: true,
          });
          return;
        }
        app = pixiApp;
        appRef.current = pixiApp;
        if (!livePropsRef.current.paused) {
          pixiApp.ticker.start();
        } else {
          pixiApp.ticker.stop();
        }
        pixiApp.view.style.width = '100%';
        pixiApp.view.style.height = '100%';
        pixiApp.view.style.display = 'block';
        pixiApp.view.style.pointerEvents = 'none';

        container.innerHTML = '';
        container.appendChild(pixiApp.view);

        // Mobile & desktop WebGL context-loss / background-tab visibility self-healing
        boundCanvasView = pixiApp.view;
        webglContextLostHandler = (e: Event) => {
          e.preventDefault();
        };
        webglContextRestoredHandler = () => {
          triggerWebglSelfHeal();
        };
        boundCanvasView.addEventListener(
          'webglcontextlost',
          webglContextLostHandler,
          false
        );
        boundCanvasView.addEventListener(
          'webglcontextrestored',
          webglContextRestoredHandler,
          false
        );
        visibilityChangeHandler = () => {
          if (disposed || document.visibilityState !== 'visible') return;
          const activeApp = appRef.current;
          if (!activeApp) return;
          const gl = (
            activeApp.renderer as PIXI.Renderer & {
              gl?: WebGLRenderingContext | null;
            }
          ).gl;
          const isLost = Boolean(gl?.isContextLost?.());
          const modelBroken =
            Boolean(loadedModel) &&
            (!loadedModel?.internalModel || !activeApp.stage.children.length);
          if (isLost || modelBroken) {
            triggerWebglSelfHeal();
            return;
          }
          if (!livePropsRef.current.paused && !activeApp.ticker.started) {
            activeApp.ticker.start();
          }
        };
        document.addEventListener('visibilitychange', visibilityChangeHandler);

        // Floor contact shadow + Fever theme ring
        const shadowGfx = new PIXI.Graphics();
        pixiApp.stage.addChild(shadowGfx);
        shadowGfxRef.current = shadowGfx;

        const feverRing = new PIXI.Graphics();
        feverRing.visible = false;
        pixiApp.stage.addChild(feverRing);
        feverRingRef.current = feverRing;

        // Foot-anchored full-body kinematics container (Layer 2 physics)
        const rigContainer = new PIXI.Container();
        pixiApp.stage.addChild(rigContainer);
        rigContainerRef.current = rigContainer;

        // Step 3: Try each candidate mirror URL until one loads cleanly
        let modelInstance: Live2dModelHandle | null = null;
        isLoadingModel = true;
        try {
          for (const url of candidateUrls) {
            if (disposed) return;
            try {
              const m = (await Live2DModel.from(url, {
                autoInteract: false,
                autoUpdate: false,
                crossOrigin: url.startsWith('blob:') ? undefined : 'anonymous',
              })) as unknown as Live2dModelHandle;
              if (disposed) {
                m.destroy({ children: true, texture: true, baseTexture: true });
                return;
              }
              modelInstance = m;
              break;
            } catch {
              // Try next mirror URL silently
            }
          }
        } finally {
          isLoadingModel = false;
          if (pendingZipRevoke && revokeZipUrls) {
            pendingZipRevoke = false;
            revokeZipUrls();
            revokeZipUrls = null;
          }
        }

        if (disposed) return;
        if (!modelInstance) {
          failAndFallback('Live2D 模型镜像暂不可达，已平滑切回无框 2D 纸片人');
          return;
        }

        window.clearTimeout(timeoutId);
        loadedModel = modelInstance;
        modelRef.current = modelInstance;

        // Step 4: Visible silhouette auto-framing (strips empty transparent margins)
        const bounds = measureVisibleSilhouetteBounds(
          pixiApp,
          modelInstance,
          isChibiModel
        );
        boundsRef.current = bounds;
        rigContainer.addChild(modelInstance as unknown as PIXI.DisplayObject);

        const curW = livePropsRef.current.widthPx;
        const curH = livePropsRef.current.heightPx;
        if (curW !== startW || curH !== startH) {
          pixiApp.renderer.resize(curW, curH);
        }
        const layout = applyFullFrameLayout(
          modelInstance,
          rigContainer,
          shadowGfx,
          feverRing,
          bounds,
          curW,
          curH
        );
        driverRef.current.anchorX = layout.anchorX;
        driverRef.current.anchorY = layout.anchorY;
        driverRef.current.visibleWidthPx = layout.visibleWidthPx;
        driverRef.current.visibleHeightPx = layout.visibleHeightPx;
        setFaceMetrics({
          headTopFrac: clamp(
            (layout.anchorY - layout.visibleHeightPx) / Math.max(1, curH),
            0.04,
            0.35
          ),
          visWidthFrac: clamp(
            layout.visibleWidthPx / Math.max(1, curW),
            0.35,
            0.9
          ),
          widthPx: curW,
          heightPx: curH,
        });

        // Step 5: Dynamic scan of real motion groups, expressions & categorized arm/hand/accessory parameters
        const caps = scanModelCapabilities(modelInstance);
        capsRef.current = caps;

        const armCount = caps.limbs.armL.length + caps.limbs.armR.length;
        const handCount = caps.limbs.handL.length + caps.limbs.handR.length;
        const accCount = caps.limbs.accessory.length;
        const limbBadge =
          armCount + handCount > 0
            ? ` · 手臂 ${armCount} / 手部 ${handCount}${accCount > 0 ? ` / 耳尾 ${accCount}` : ''}`
            : accCount > 0
            ? ` · 耳尾 ${accCount}（肩背平滑联动）`
            : ' · 肩背平滑联动';

        const genLabel =
          unpackedMeta?.generationLabel ??
          (caps.isCubism4 ? 'Cubism 4' : 'Cubism 2.1');
        const vtsBadge = unpackedMeta?.hasVtubeConfig
          ? ` · VTS 兼容${
              unpackedMeta.injectedExpressionCount + unpackedMeta.injectedMotionCount > 0
                ? `（已补全 ${unpackedMeta.injectedExpressionCount} 表情 / ${unpackedMeta.injectedMotionCount} 动作）`
                : ''
            }`
          : '';
        const report: Live2dDiagnosticReport = {
          cubismVersion: caps.cubismVersion,
          moc3Version: unpackedMeta?.moc3Version ?? null,
          generationLabel: genLabel,
          isCubism5: false,
          hasVtubeConfig: unpackedMeta?.hasVtubeConfig ?? false,
          injectedExpressionCount: unpackedMeta?.injectedExpressionCount ?? 0,
          injectedMotionCount: unpackedMeta?.injectedMotionCount ?? 0,
          motionGroupCount: caps.motionGroups.length,
          motionGroups: caps.motionGroups,
          nonIdleGroups: caps.nonIdleGroups,
          expressionCount: caps.expressionNames.length,
          expressionNames: caps.expressionNames,
          limbParamCount: caps.limbs.all.length,
          isChibiModel,
          sourceLabel,
          summaryText: `已加载 ${genLabel}（${sourceLabel}）${vtsBadge} · ${caps.motionGroups.length} 个动作组 / ${caps.expressionNames.length} 个表情${limbBadge} · 5 套手部直驱与动漫符号已就绪`,
        };
        onDiagnosticRef.current?.(report);

        // Start real Idle motion group if present
        if (caps.idleGroup && modelInstance.motion) {
          void modelInstance.motion(caps.idleGroup, undefined, 1);
        }

        // Step 6: Layer 1 Core Parameter Direct Driver on `beforeModelUpdate`
        // Runs AFTER motionManager/expressionManager/eyeBlink/physics/pose and RIGHT BEFORE coreModel.update()
        const coreModel = modelInstance.internalModel?.coreModel;
        const isC4 = caps.isCubism4;

        beforeUpdateHandler = () => {
          const st = driverRef.current;
          const tSec = st.elapsedSec;

          // Smooth gaze lerp
          st.gazeX += (st.gazeTargetX - st.gazeX) * 0.16;
          st.gazeY += (st.gazeTargetY - st.gazeY) * 0.16;

          // 3~5 second natural blink cycle
          let blinkOpen = 1;
          if (st.blinkStartSec < 0 && tSec >= st.nextBlinkAtSec) {
            st.blinkStartSec = tSec;
          }
          if (st.blinkStartSec >= 0) {
            const blinkElapsed = tSec - st.blinkStartSec;
            const blinkDur = 0.17;
            if (blinkElapsed < blinkDur) {
              const phase = blinkElapsed / blinkDur;
              blinkOpen = Math.abs(Math.cos(phase * Math.PI));
            } else {
              st.blinkStartSec = -1;
              st.nextBlinkAtSec = tSec + 3.0 + Math.random() * 2.0;
              blinkOpen = 1;
            }
          }

          const manual = livePropsRef.current.manualPose;
          if (manual?.active) {
            st.lastEvaluatedPose = null;
            st.lastEvaluatedSignedOffsetYFrac = null;
            if (lastDynamicSymbolKeyRef.current) {
              syncDynamicSymbol(null, 0);
            }
            setCoreParam(coreModel, isC4, 'ParamBreath', 'PARAM_BREATH', 0.5, 1);
            setCoreParam(coreModel, isC4, 'ParamAngleX', 'PARAM_ANGLE_X', manual.headX, 1);
            setCoreParam(coreModel, isC4, 'ParamAngleY', 'PARAM_ANGLE_Y', manual.headY, 1);
            setCoreParam(coreModel, isC4, 'ParamAngleZ', 'PARAM_ANGLE_Z', manual.headZ, 1);
            setCoreParam(coreModel, isC4, 'ParamBodyAngleX', 'PARAM_BODY_ANGLE_X', manual.bodyX, 1);
            setCoreParam(coreModel, isC4, 'ParamBodyAngleY', 'PARAM_BODY_ANGLE_Y', 0, 1);
            setCoreParam(coreModel, isC4, 'ParamBodyAngleZ', 'PARAM_BODY_ANGLE_Z', manual.bodyZ, 1);
            setCoreParam(coreModel, isC4, 'ParamEyeBallX', 'PARAM_EYE_BALL_X', manual.eyeBallX, 1);
            setCoreParam(coreModel, isC4, 'ParamEyeBallY', 'PARAM_EYE_BALL_Y', manual.eyeBallY, 1);
            setCoreParam(coreModel, isC4, 'ParamCheek', 'PARAM_CHEEK', 0, 1);
            setCoreParam(coreModel, isC4, 'ParamEyeLSmile', 'PARAM_EYE_L_SMILE', 0, 1);
            setCoreParam(coreModel, isC4, 'ParamEyeRSmile', 'PARAM_EYE_R_SMILE', 0, 1);
            setCoreParam(coreModel, isC4, 'ParamMouthOpenY', 'PARAM_MOUTH_OPEN_Y', 0, 1);
            if (blinkOpen < 0.99) {
              setCoreParam(coreModel, isC4, 'ParamEyeLOpen', 'PARAM_EYE_L_OPEN', blinkOpen, 0.95);
              setCoreParam(coreModel, isC4, 'ParamEyeROpen', 'PARAM_EYE_R_OPEN', blinkOpen, 0.95);
            }
            return;
          }

          const scrubP = livePropsRef.current.scrubProgress;
          const anim = st.activeAnim;

          if (typeof scrubP === 'number') {
            const p = clamp(scrubP, 0, 1);
            const durSec = DEFAULT_MOTION_DURATION_SEC;
            const durMs = durSec * 1000;
            const activeScriptFn =
              (anim?.scriptFn && !anim.scriptTripped ? anim.scriptFn : null) ??
              (!scrubScriptRef.current.tripped ? scrubScriptRef.current.fn : null);

            if (activeScriptFn) {
              const evalRes = evaluateMotionScriptFrame(
                activeScriptFn,
                p * durSec,
                durSec,
                p
              );
              if (!evalRes.ok) {
                scrubScriptRef.current.tripped = true;
                if (anim) anim.scriptTripped = true;
                st.lastEvaluatedPose = null;
                st.lastEvaluatedSignedOffsetYFrac = null;
                syncDynamicSymbol(null, 0);
                onScriptRuntimeErrorRef.current?.(evalRes.error);
                return;
              }
              const converted = convertMotionFrameToLive2dPose(evalRes.frame, {
                hasArms: caps.limbs.hasArms,
                hasEyeSmile: caps.hasEyeSmile,
                amplitudeScale: livePropsRef.current.profile.amplitudeScale,
                progress: p,
              });
              const pose = converted.pose;
              st.lastEvaluatedPose = pose;
              st.lastEvaluatedSignedOffsetYFrac = converted.signedOffsetYFrac;
              syncDynamicSymbol(converted.symbol, durMs);

              const hb = pose.headBody;
              setCoreParam(coreModel, isC4, 'ParamBreath', 'PARAM_BREATH', hb.breath, 1);
              setCoreParam(coreModel, isC4, 'ParamAngleX', 'PARAM_ANGLE_X', hb.angleX, hb.weight);
              setCoreParam(coreModel, isC4, 'ParamAngleY', 'PARAM_ANGLE_Y', hb.angleY, hb.weight);
              setCoreParam(coreModel, isC4, 'ParamAngleZ', 'PARAM_ANGLE_Z', hb.angleZ, hb.weight);
              setCoreParam(coreModel, isC4, 'ParamBodyAngleX', 'PARAM_BODY_ANGLE_X', hb.bodyAngleX, hb.weight);
              setCoreParam(coreModel, isC4, 'ParamBodyAngleY', 'PARAM_BODY_ANGLE_Y', hb.bodyAngleY, hb.weight);
              setCoreParam(coreModel, isC4, 'ParamBodyAngleZ', 'PARAM_BODY_ANGLE_Z', hb.bodyAngleZ, hb.weight);
              applyBigExpressionToCore(coreModel, isC4, pose);
              applyCategorizedLimbTargets(coreModel, isC4, caps.limbs, pose.limbs);
              for (const [paramId, rawVal] of Object.entries(converted.rawParams)) {
                const desc = caps.paramBoundsMap.get(paramId);
                const clampedVal = desc
                  ? clamp(rawVal, desc.min, desc.max)
                  : clamp(rawVal, -30, 30);
                setCoreParamByExactId(coreModel, isC4, paramId, clampedVal, 0.95);
              }
              return;
            }
          }

          if (!anim) {
            st.lastEvaluatedPose = null;
            st.lastEvaluatedSignedOffsetYFrac = null;
            if (lastDynamicSymbolKeyRef.current) {
              syncDynamicSymbol(null, 0);
            }
            // Clean Idle baseline: natural breathing + subtle sway + pointer gaze + blink + clean face neutral
            const breathWave = 0.5 + 0.5 * Math.sin(tSec * 2.2);
            const idleBodySway = Math.sin(tSec * 1.4) * 3.2;
            const idleHeadNod = Math.sin(tSec * 1.95) * 2.2;

            setCoreParam(coreModel, isC4, 'ParamBreath', 'PARAM_BREATH', breathWave, 0.9);
            addCoreParam(coreModel, isC4, 'ParamBodyAngleZ', 'PARAM_BODY_ANGLE_Z', idleBodySway, 0.85);
            addCoreParam(coreModel, isC4, 'ParamAngleX', 'PARAM_ANGLE_X', st.gazeX * 20, 0.85);
            addCoreParam(coreModel, isC4, 'ParamAngleY', 'PARAM_ANGLE_Y', st.gazeY * 14 + idleHeadNod, 0.85);
            addCoreParam(coreModel, isC4, 'ParamAngleZ', 'PARAM_ANGLE_Z', st.gazeX * -5.5, 0.7);
            addCoreParam(coreModel, isC4, 'ParamBodyAngleX', 'PARAM_BODY_ANGLE_X', st.gazeX * 5.5, 0.7);
            setCoreParam(coreModel, isC4, 'ParamEyeBallX', 'PARAM_EYE_BALL_X', st.gazeX * 0.85, 0.9);
            setCoreParam(coreModel, isC4, 'ParamEyeBallY', 'PARAM_EYE_BALL_Y', st.gazeY * 0.75, 0.9);

            // Guarantee expressions never stick after reactions finish
            setCoreParam(coreModel, isC4, 'ParamCheek', 'PARAM_CHEEK', 0, 0.9);
            setCoreParam(coreModel, isC4, 'ParamEyeLSmile', 'PARAM_EYE_L_SMILE', 0, 0.9);
            setCoreParam(coreModel, isC4, 'ParamEyeRSmile', 'PARAM_EYE_R_SMILE', 0, 0.9);
            setCoreParam(coreModel, isC4, 'ParamMouthOpenY', 'PARAM_MOUTH_OPEN_Y', 0, 0.85);

            if (blinkOpen < 0.99) {
              setCoreParam(coreModel, isC4, 'ParamEyeLOpen', 'PARAM_EYE_L_OPEN', blinkOpen, 0.95);
              setCoreParam(coreModel, isC4, 'ParamEyeROpen', 'PARAM_EYE_R_OPEN', blinkOpen, 0.95);
            }
            return;
          }

          const nowMs = performance.now();
          const elapsedMs = nowMs - anim.startTimeMs;
          if (elapsedMs >= anim.durationMs) {
            st.activeAnim = null;
            st.lastEvaluatedPose = null;
            st.lastEvaluatedSignedOffsetYFrac = null;
            if (lastDynamicSymbolKeyRef.current) {
              syncDynamicSymbol(null, 0);
            }
            return;
          }

          const p = clamp(elapsedMs / anim.durationMs, 0, 1);
          let pose: Live2dEvaluatedPose;
          let rawParams: Record<string, number> | null = null;

          if (anim.scriptFn && !anim.scriptTripped) {
            const evalRes = evaluateMotionScriptFrame(
              anim.scriptFn,
              elapsedMs / 1000,
              anim.durationMs / 1000,
              p
            );
            if (!evalRes.ok) {
              // Layer-2 Runtime Circuit Breaker: cleanly halt custom script, return to idle, report once
              anim.scriptTripped = true;
              st.activeAnim = null;
              st.lastEvaluatedPose = null;
              st.lastEvaluatedSignedOffsetYFrac = null;
              syncDynamicSymbol(null, 0);
              onScriptRuntimeErrorRef.current?.(evalRes.error);
              return;
            }
            const frame = evalRes.frame;
            const converted = convertMotionFrameToLive2dPose(frame, {
              hasArms: caps.limbs.hasArms,
              hasEyeSmile: caps.hasEyeSmile,
              amplitudeScale: anim.amplitudeScale,
              randomness: anim.randomness,
              progress: p,
            });
            pose = converted.pose;
            st.lastEvaluatedSignedOffsetYFrac = converted.signedOffsetYFrac;
            rawParams = converted.rawParams;
            syncDynamicSymbol(converted.symbol, anim.durationMs);
          } else {
            pose = evaluateLive2dReactionPose({
              kind: anim.kind,
              template: anim.template,
              progress: p,
              hasArms: caps.limbs.hasArms,
              hasEyeSmile: caps.hasEyeSmile,
              amplitudeScale: anim.amplitudeScale,
              randomness: anim.randomness,
            });
            st.lastEvaluatedSignedOffsetYFrac = null;
          }

          st.lastEvaluatedPose = pose;

          // 1. Head & torso smooth choreography
          const hb = pose.headBody;
          setCoreParam(coreModel, isC4, 'ParamBreath', 'PARAM_BREATH', hb.breath, 1);
          setCoreParam(coreModel, isC4, 'ParamAngleX', 'PARAM_ANGLE_X', hb.angleX, hb.weight);
          setCoreParam(coreModel, isC4, 'ParamAngleY', 'PARAM_ANGLE_Y', hb.angleY, hb.weight);
          setCoreParam(coreModel, isC4, 'ParamAngleZ', 'PARAM_ANGLE_Z', hb.angleZ, hb.weight);
          setCoreParam(coreModel, isC4, 'ParamBodyAngleX', 'PARAM_BODY_ANGLE_X', hb.bodyAngleX, hb.weight);
          setCoreParam(coreModel, isC4, 'ParamBodyAngleY', 'PARAM_BODY_ANGLE_Y', hb.bodyAngleY, hb.weight);
          setCoreParam(coreModel, isC4, 'ParamBodyAngleZ', 'PARAM_BODY_ANGLE_Z', hb.bodyAngleZ, hb.weight);

          // 2. One of 5 high-recognizability big expressions (auto-resets smoothly to idle)
          applyBigExpressionToCore(coreModel, isC4, pose);

          // 3. Direct arm/hand/accessory parameter override (75%~95% real range)
          applyCategorizedLimbTargets(coreModel, isC4, caps.limbs, pose.limbs);

          // 4. Advanced ctx.setParam(paramId, value) overrides clamped to real model [min, max]
          if (rawParams) {
            for (const [paramId, rawVal] of Object.entries(rawParams)) {
              const desc = caps.paramBoundsMap.get(paramId);
              const clampedVal = desc
                ? clamp(rawVal, desc.min, desc.max)
                : clamp(rawVal, -30, 30);
              setCoreParamByExactId(coreModel, isC4, paramId, clampedVal, 0.95);
            }
          }
        };

        modelInstance.internalModel?.on?.(
          'beforeModelUpdate',
          beforeUpdateHandler
        );

        // Step 7: Explicit per-frame ticker driving model.update(dtMs) + strictly grounded centered container kinematics
        pixiApp.ticker.add(() => {
          if (disposed || !loadedModel) return;
          const dtMs = clamp(pixiApp.ticker.deltaMS || 16.67, 4, 50);
          driverRef.current.elapsedSec += dtMs / 1000;

          try {
            loadedModel.update(dtMs);
          } catch {
            // Keep ticker resilient
          }

          // Strictly centered, foot-grounded container kinematics with HARD >= 6% top safe-margin clamp
          const rig = rigContainerRef.current;
          if (rig) {
            const st = driverRef.current;
            const curH = livePropsRef.current.heightPx;
            const pose = st.lastEvaluatedPose;

            const dx = 0;
            const headTopAtRest = st.anchorY - st.visibleHeightPx;
            const minSafeDy = curH * TOP_SAFE_MARGIN_FRAC - headTopAtRest;
            const requestedDy =
              st.lastEvaluatedSignedOffsetYFrac !== null
                ? st.lastEvaluatedSignedOffsetYFrac * curH
                : pose
                ? pose.container.offsetYFrac * curH
                : 0;
            const dy = clamp(requestedDy, Math.min(0, minSafeDy), curH * 0.032);
            const sx = pose ? pose.container.scaleX : 1;
            const sy = pose ? pose.container.scaleY : 1;
            const rot = pose ? pose.container.rotation : 0;

            rig.position.set(st.anchorX + dx, st.anchorY + dy);
            rig.rotation = rot;
            rig.scale.set(sx, sy);

            // Foot-anchored contact shadow stays glued directly underneath feet
            const shadow = shadowGfxRef.current;
            if (shadow) {
              const pressNorm = clamp(
                1 - sy + Math.max(0, dy) / Math.max(1, curH * 0.14),
                0,
                0.12
              );
              shadow.position.set(st.anchorX, st.anchorY + curH * 0.005);
              shadow.scale.set(1 + pressNorm * 0.25, 1 + pressNorm * 0.18);
              shadow.alpha = clamp(0.92 + pressNorm * 0.5, 0.88, 1);
            }
          }

          // Fever luminous theme ring pulse (centered at foot anchor)
          const ring = feverRingRef.current;
          if (ring) {
            const activeFever = livePropsRef.current.isFever;
            ring.visible = activeFever;
            if (activeFever) {
              const curW = livePropsRef.current.widthPx;
              const curH = livePropsRef.current.heightPx;
              ring.position.set(
                driverRef.current.anchorX,
                driverRef.current.anchorY + curH * 0.002
              );
              const elapsed = driverRef.current.elapsedSec;
              const color =
                THEME_FEVER_HEX[livePropsRef.current.theme] ?? 0xf59e0b;
              const pulse = 1 + Math.sin(elapsed * 5.2) * 0.08;
              ring.clear();
              ring.lineStyle(
                2.2,
                color,
                0.75 + Math.sin(elapsed * 5.2) * 0.2
              );
              ring.drawEllipse(
                0,
                0,
                curW * 0.34 * pulse,
                curH * 0.068 * pulse
              );
              ring.lineStyle(1.2, 0xffffff, 0.55);
              ring.drawEllipse(
                0,
                0,
                curW * 0.27 * pulse,
                curH * 0.052 * pulse
              );
            }
          }
        });

        setLoading(false);
        onLoadingChangeRef.current?.(false);
        onLoadedRef.current?.();

        if (trackGaze) {
          window.addEventListener('pointermove', handlePointerMove, {
            passive: true,
          });
          window.addEventListener('pointerdown', handlePointerMove, {
            passive: true,
          });
          window.addEventListener('touchmove', handleTouchMove, {
            passive: true,
          });
        }
      } catch (err) {
        const msg =
          err instanceof Error &&
          err.message &&
          /Cubism 5|MOC3|压缩包|模型/i.test(err.message)
            ? err.message
            : 'Live2D 引擎初始化异常，已平滑切回无框 2D 纸片人';
        failAndFallback(msg);
      }
    };

    void init();

    return () => {
      disposed = true;
      if (trackGaze) {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerdown', handlePointerMove);
        window.removeEventListener('touchmove', handleTouchMove);
      }
      cleanupResources();
      onLoadingChangeRef.current?.(false);
      if (container) {
        container.innerHTML = '';
      }
    };
  }, [
    character.id,
    character.live2dModelId,
    live2dZipBlob,
    trackGaze,
    slotOverrideRev,
    reloadNonce,
    webglRecoverNonce,
  ]);

  const haloVisual = getMoodHaloVisuals(
    haloConfig,
    THEME_ACCENT_HEX_STR[theme] ?? '#0F766E',
    THEME_GLOW_HEX_STR[theme] ?? '#5EEAD4'
  );

  return (
    <div
      data-testid="live2d-pet-canvas"
      style={{ width: `${widthPx}px`, height: `${heightPx}px` }}
      className="relative pointer-events-none select-none overflow-visible"
      aria-hidden="true"
    >
      {haloVisual && (
        <div
          aria-hidden="true"
          className="absolute z-0 w-[82%] h-[68%] rounded-full pointer-events-none transition-opacity duration-300"
          style={{
            left: `${projectedLive2dAnchors.auraCenter.xPct.toFixed(2)}%`,
            top: `${projectedLive2dAnchors.auraCenter.yPct.toFixed(2)}%`,
            transform: 'translate(-50%, -50%)',
            background: haloVisual.background,
            opacity: haloVisual.opacity,
          }}
        />
      )}
      <div ref={mountRef} className="relative z-[1] w-full h-full" />

      {/* Clean face/head-side anime vector mood symbols (universal positioning, never covers eyes) */}
      {moodAnchorEditMode ? (
        <div className="absolute inset-0 z-[2] pointer-events-none overflow-visible">
          <div
            aria-hidden="true"
            className="absolute pointer-events-none"
            style={{
              left: `${live2dHeadCenter.xPct.toFixed(2)}%`,
              top: `${live2dHeadCenter.yPct.toFixed(2)}%`,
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
            metrics={faceMetrics}
            projectedAnchors={projectedLive2dAnchors}
            primaryPointOverride={activePrimaryPointOverride}
            symbolScaleOverride={activeSymbolOverride.scale}
            frozen={true}
            interactive={symbolInteractive}
            isSelected={Boolean(
              symbolInteractive &&
                selectedMoodSymbolType === calibrationSampleSymbol.type
            )}
            selectionAccentColor={THEME_ACCENT_HEX_STR[theme] ?? '#0F766E'}
            onSelectSymbol={onSelectMoodSymbol}
            onDragSymbolDelta={handleSymbolDragDelta}
            onScaleSymbolTo={handleSymbolScaleTo}
          />
          <div className="absolute inset-x-1.5 bottom-1.5 flex justify-center pointer-events-none">
            <span className="px-2 py-0.5 rounded-md bg-black/70 text-white text-[9.5px] font-medium leading-tight text-center backdrop-blur-[2px]">
              拖动空白处调基准，直接拖贴图调单个位置与大小
            </span>
          </div>
        </div>
      ) : dynamicSymbol ? (
        <Live2DMoodOverlay
          symbol={{ type: dynamicSymbol.type, pos: dynamicSymbol.pos }}
          nonce={dynamicSymbol.nonce}
          durationMs={dynamicSymbol.durationMs}
          metrics={faceMetrics}
          projectedAnchors={projectedLive2dAnchors}
          primaryPointOverride={activePrimaryPointOverride}
          symbolScaleOverride={activeSymbolOverride.scale}
          frozen={Boolean(scrubPaused)}
          interactive={symbolInteractive}
          isSelected={Boolean(
            symbolInteractive &&
              selectedMoodSymbolType === dynamicSymbol.type
          )}
          selectionAccentColor={THEME_ACCENT_HEX_STR[theme] ?? '#0F766E'}
          onSelectSymbol={onSelectMoodSymbol}
          onDragSymbolDelta={handleSymbolDragDelta}
          onScaleSymbolTo={handleSymbolScaleTo}
        />
      ) : moodOverlay ? (
        <Live2DMoodOverlay
          cue={moodOverlay.cue}
          nonce={moodOverlay.nonce}
          durationMs={moodOverlay.durationMs}
          metrics={faceMetrics}
          projectedAnchors={projectedLive2dAnchors}
        />
      ) : null}

      {/* Friendly non-blocking loading micro-indicator during 15s load window */}
      {loading && !hideBuiltinLoader && (
        <div className="absolute inset-0 flex items-end justify-center pb-2.5 pointer-events-none">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-surface/92 border border-line text-[10px] font-medium text-ink-2 shadow-xs">
            <span className="model-preview-spinner-sm shrink-0" aria-hidden="true" />
            当前模型加载中…
          </span>
        </div>
      )}
    </div>
  );
}

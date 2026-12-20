import type { SpriteGenModelId, SpriteVariant } from '../types/companion';
import type { UiTheme } from '../types/quiz';
import {
  DEFAULT_NEGATIVE_PROMPT,
  generateRawComfyImageBlob,
  loadActiveComfyPresetId,
  loadComfyApiUrl,
  loadComfyNegativePrompt,
  loadComfyWorkflowPresets,
  uploadImageToComfyUI,
} from '../services/comfyuiImageService';
import {
  DEFAULT_MATTING_TOLERANCE,
  getMattedPrebuiltSpriteUrl,
} from '../services/genaiImageService';
import { MILKFROG_IDLE_AVATAR } from './appearanceDnaHelpers';
import {
  loadPaperSprite,
  type StoredAvatarGalleryItem,
} from './modelDb';
import {
  DEFAULT_PAPER_DOLL_HEAD_BOUNDS,
  detectPaperDollHeadBounds,
  type PaperDollHeadBounds,
} from './moodFaceAnchor';
import { getPrebuiltPaperSpriteUrl } from './paperDollSprites';
import {
  AVATAR_GALLERY_CATEGORIES,
  AVATAR_STYLE_PRESETS,
  AVATAR_STYLE_PRESETS_STORAGE_KEY,
  BUILTIN_AVATAR_SUBJECT_PROMPTS,
  DEFAULT_AVATAR_STYLE_PRESETS,
  composeAvatarNegativePrompt,
  composeFullAvatarPrompt,
  createCustomAvatarStylePreset,
  deleteCustomAvatarStylePreset,
  extractAvatarStyleFromSpriteLock,
  getDefaultAvatarPromptForCharacter,
  loadAvatarStylePresets,
  mergeAvatarGalleryEntries as mergeAvatarGalleryEntriesWithBuiltins,
  restoreBuiltinAvatarStylePreset,
  saveAvatarStylePresets,
  type AvatarGalleryCategoryId,
  type AvatarGalleryCategoryMeta,
  type AvatarGalleryEntry,
  type AvatarStylePreset,
  type AvatarStylePresetId,
} from './avatarGalleryHelpers';

// Bundled crisp default character portraits (1 per active built-in character)
import liluAvatarImg from '../assets/images/lilu_avatar.png';
import mentorAvatarImg from '../assets/images/mentor_avatar.png';
import hanariAvatarImg from '../assets/images/hanari_avatar.png';
import rinyaAvatarImg from '../assets/images/rinya_avatar.png';

export {
  AVATAR_GALLERY_CATEGORIES,
  AVATAR_STYLE_PRESETS,
  AVATAR_STYLE_PRESETS_STORAGE_KEY,
  BUILTIN_AVATAR_SUBJECT_PROMPTS,
  DEFAULT_AVATAR_STYLE_PRESETS,
  composeAvatarNegativePrompt,
  composeFullAvatarPrompt,
  createCustomAvatarStylePreset,
  deleteCustomAvatarStylePreset,
  extractAvatarStyleFromSpriteLock,
  getDefaultAvatarPromptForCharacter,
  loadAvatarStylePresets,
  restoreBuiltinAvatarStylePreset,
  saveAvatarStylePresets,
};
export type {
  AvatarGalleryCategoryId,
  AvatarGalleryCategoryMeta,
  AvatarGalleryEntry,
  AvatarStylePreset,
  AvatarStylePresetId,
};

export const BUILTIN_AVATAR_GALLERY_ITEMS: readonly AvatarGalleryEntry[] = [
  {
    id: 'builtin_avatar_lilu_portrait',
    category: 'portrait',
    title: '莉露 · 默认头像',
    subtitle: '紫银兔耳督学肖像',
    imageUrl: liluAvatarImg,
    isBuiltin: true,
  },
  {
    id: 'builtin_avatar_mentor_portrait',
    category: 'portrait',
    title: '严序导师 · 默认头像',
    subtitle: '知性白大褂导师肖像',
    imageUrl: mentorAvatarImg,
    isBuiltin: true,
  },
  {
    id: 'builtin_avatar_hanari_portrait',
    category: 'portrait',
    title: '花梨学姐 · 默认头像',
    subtitle: '温柔樱花发卡学姐肖像',
    imageUrl: hanariAvatarImg,
    isBuiltin: true,
  },
  {
    id: 'builtin_avatar_rinya_portrait',
    category: 'portrait',
    title: '凛夜 · 默认头像',
    subtitle: '高冷黑蓝冰瞳御姐肖像',
    imageUrl: rinyaAvatarImg,
    isBuiltin: true,
  },
  {
    id: 'builtin_avatar_milkfrog_portrait',
    category: 'portrait',
    title: '奶蛙 · 默认头像',
    subtitle: '软胶潮玩待机肖像',
    imageUrl: MILKFROG_IDLE_AVATAR,
    isBuiltin: true,
  },
];

export function mergeAvatarGalleryEntries(
  customItems: StoredAvatarGalleryItem[],
  categoryFilter: AvatarGalleryCategoryId = 'all'
): AvatarGalleryEntry[] {
  return mergeAvatarGalleryEntriesWithBuiltins(
    customItems,
    BUILTIN_AVATAR_GALLERY_ITEMS,
    categoryFilter
  );
}

export type AvatarCropBackdropId =
  | 'theme_glow'
  | 'cel_sky'
  | 'night_silver'
  | 'sakura_soft'
  | 'pure_white'
  | 'transparent';

export interface AvatarCropBackdropOption {
  id: AvatarCropBackdropId;
  label: string;
  swatchStyle: string;
}

export const AVATAR_CROP_BACKDROPS: readonly AvatarCropBackdropOption[] = [
  {
    id: 'theme_glow',
    label: '主题柔光',
    swatchStyle: 'linear-gradient(135deg, #dff5ef 0%, #bfe6dc 100%)',
  },
  {
    id: 'cel_sky',
    label: '清透蓝白',
    swatchStyle: 'linear-gradient(145deg, #e0f2fe 0%, #f8fafc 100%)',
  },
  {
    id: 'night_silver',
    label: '暗夜冷银',
    swatchStyle: 'radial-gradient(circle at 50% 35%, #334155 0%, #0f172a 100%)',
  },
  {
    id: 'sakura_soft',
    label: '樱粉柔焦',
    swatchStyle: 'linear-gradient(135deg, #ffe4ee 0%, #fff7fa 100%)',
  },
  {
    id: 'pure_white',
    label: '极简纯白',
    swatchStyle: '#ffffff',
  },
  {
    id: 'transparent',
    label: '保持透明',
    swatchStyle:
      'repeating-conic-gradient(#e5e7eb 0% 25%, #ffffff 0% 50%) 50% / 10px 10px',
  },
] as const;

export interface SpriteAvatarCropState {
  /** Normalized horizontal center [0..1] on sprite */
  centerX: number;
  /** Normalized vertical center [0..1] on sprite */
  centerY: number;
  /** Zoom multiplier around default bust box (0.65 ~ 2.6) */
  zoom: number;
}

export interface ResolvedCharacterSpriteResult {
  url: string;
  resolvedVariant: SpriteVariant;
  shouldRevoke: boolean;
  isMattedTransparent: boolean;
}

/**
 * Resolves the active character's 2D transparent sprite (IndexedDB idle -> matted prebuilt -> legacy paperDollUrl).
 */
export async function resolveCharacterSpriteForAvatar(
  characterId: string,
  variant: SpriteVariant,
  paperDollUrl?: string
): Promise<ResolvedCharacterSpriteResult | null> {
  // 1. Custom IndexedDB sprite for requested variant
  const direct = await loadPaperSprite(characterId, variant, 'idle');
  if (direct?.processedBlob) {
    return {
      url: URL.createObjectURL(direct.processedBlob),
      resolvedVariant: variant,
      shouldRevoke: true,
      isMattedTransparent: true,
    };
  }

  // 2. Prebuilt sprite (BFS matted transparent PNG ObjectURL)
  const prebuilt = getPrebuiltPaperSpriteUrl(characterId, variant);
  if (prebuilt) {
    const mattedUrl = await getMattedPrebuiltSpriteUrl(
      prebuilt.url,
      DEFAULT_MATTING_TOLERANCE
    );
    return {
      url: mattedUrl,
      resolvedVariant: prebuilt.matchedVariant,
      shouldRevoke: false,
      isMattedTransparent: true,
    };
  }

  // 3. Opposite variant in IndexedDB if requested variant has none
  const fallbackVariant: SpriteVariant = variant === 'normal' ? 'chibi' : 'normal';
  const alt = await loadPaperSprite(characterId, fallbackVariant, 'idle');
  if (alt?.processedBlob) {
    return {
      url: URL.createObjectURL(alt.processedBlob),
      resolvedVariant: fallbackVariant,
      shouldRevoke: true,
      isMattedTransparent: true,
    };
  }

  // 4. Legacy paperDollUrl
  if (paperDollUrl && paperDollUrl.trim()) {
    return {
      url: paperDollUrl.trim(),
      resolvedVariant: variant,
      shouldRevoke: false,
      isMattedTransparent: false,
    };
  }

  return null;
}

export function getDefaultSpriteAvatarCropState(
  bounds: PaperDollHeadBounds,
  _natW: number,
  natH: number
): SpriteAvatarCropState {
  const safeH = Math.max(1, natH);
  const headHPx = bounds.headH * safeH;
  const headTopPx = bounds.headTopY * safeH;
  // Center comfortably on face + neck/collar with breathing headroom
  const centerYPx = headTopPx + headHPx * 0.84;
  return {
    centerX: Math.max(0.05, Math.min(0.95, bounds.headCenterX)),
    centerY: Math.max(0.08, Math.min(0.88, centerYPx / safeH)),
    zoom: 1,
  };
}

export function computeSpriteAvatarCropRectPx(
  bounds: PaperDollHeadBounds,
  cropState: SpriteAvatarCropState,
  natW: number,
  natH: number
): { sx: number; sy: number; cropSize: number } {
  const safeW = Math.max(1, natW);
  const safeH = Math.max(1, natH);
  const headHPx = bounds.headH * safeH;
  const headWPx = bounds.headHalfW * 2 * safeW;
  const baseCropSize = Math.min(
    Math.max(safeW, safeH) * 1.08,
    Math.max(headHPx * 2.55, headWPx * 1.9, Math.min(safeW, safeH) * 0.36)
  );
  const zoom = Math.max(0.6, Math.min(2.8, cropState.zoom || 1));
  const cropSize = Math.max(24, baseCropSize / zoom);
  const sx = cropState.centerX * safeW - cropSize / 2;
  const sy = cropState.centerY * safeH - cropSize / 2;
  return { sx, sy, cropSize };
}

function paintAvatarBackdrop(
  ctx: CanvasRenderingContext2D,
  size: number,
  backdropId: AvatarCropBackdropId,
  theme: UiTheme
): void {
  ctx.clearRect(0, 0, size, size);
  if (backdropId === 'transparent') {
    return;
  }

  if (backdropId === 'pure_white') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    return;
  }

  if (backdropId === 'cel_sky') {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#dbeafe');
    grad.addColorStop(0.55, '#eff6ff');
    grad.addColorStop(1, '#ffffff');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const halo = ctx.createRadialGradient(
      size * 0.5,
      size * 0.4,
      size * 0.05,
      size * 0.5,
      size * 0.4,
      size * 0.55
    );
    halo.addColorStop(0, 'rgba(255,255,255,0.75)');
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, size, size);
    return;
  }

  if (backdropId === 'sakura_soft') {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#ffe4ef');
    grad.addColorStop(0.55, '#fff1f7');
    grad.addColorStop(1, '#fffafc');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const halo = ctx.createRadialGradient(
      size * 0.5,
      size * 0.42,
      size * 0.04,
      size * 0.5,
      size * 0.42,
      size * 0.56
    );
    halo.addColorStop(0, 'rgba(244, 114, 182, 0.22)');
    halo.addColorStop(1, 'rgba(244, 114, 182, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, size, size);
    return;
  }

  if (backdropId === 'night_silver') {
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(1, '#1e293b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const halo = ctx.createRadialGradient(
      size * 0.5,
      size * 0.38,
      size * 0.04,
      size * 0.5,
      size * 0.38,
      size * 0.58
    );
    halo.addColorStop(0, 'rgba(148, 163, 184, 0.36)');
    halo.addColorStop(0.55, 'rgba(56, 189, 248, 0.14)');
    halo.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, size, size);

    // Subtle crisp starlight dots
    const stars: Array<[number, number, number]> = [
      [0.16, 0.2, 2.2],
      [0.84, 0.18, 2.4],
      [0.22, 0.78, 1.8],
      [0.82, 0.72, 2.0],
      [0.68, 0.28, 1.6],
    ];
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    for (const [rx, ry, rad] of stars) {
      ctx.beginPath();
      ctx.arc(rx * size, ry * size, (rad / 512) * size, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  // 'theme_glow' matched to active UiTheme
  const palettes: Record<
    UiTheme,
    { c1: string; c2: string; glow: string }
  > = {
    academic: {
      c1: '#e6f5f1',
      c2: '#f8fafc',
      glow: 'rgba(15, 118, 110, 0.18)',
    },
    sakura: {
      c1: '#ffe6ef',
      c2: '#fff7fa',
      glow: 'rgba(236, 72, 153, 0.20)',
    },
    kuromi: {
      c1: '#231636',
      c2: '#140c21',
      glow: 'rgba(192, 132, 252, 0.30)',
    },
    midnight: {
      c1: '#15223d',
      c2: '#0b1324',
      glow: 'rgba(56, 189, 248, 0.26)',
    },
    butter: {
      c1: '#fff6d6',
      c2: '#fffdf4',
      glow: 'rgba(217, 119, 6, 0.18)',
    },
  };
  const pal = palettes[theme] ?? palettes.academic;
  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, pal.c1);
  grad.addColorStop(1, pal.c2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const halo = ctx.createRadialGradient(
    size * 0.5,
    size * 0.42,
    size * 0.04,
    size * 0.5,
    size * 0.42,
    size * 0.58
  );
  halo.addColorStop(0, pal.glow);
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);
}

/**
 * Renders a 1:1 sprite avatar crop onto a target Canvas (live preview or 512x512 PNG export).
 */
export function renderSpriteAvatarCropToCanvas(params: {
  canvas: HTMLCanvasElement;
  img: HTMLImageElement;
  bounds: PaperDollHeadBounds;
  cropState: SpriteAvatarCropState;
  backdropId: AvatarCropBackdropId;
  theme: UiTheme;
  targetSize?: number;
}): void {
  const {
    canvas,
    img,
    bounds,
    cropState,
    backdropId,
    theme,
    targetSize = 512,
  } = params;
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) return;

  if (canvas.width !== targetSize) canvas.width = targetSize;
  if (canvas.height !== targetSize) canvas.height = targetSize;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  paintAvatarBackdrop(ctx, targetSize, backdropId, theme);

  const { sx, sy, cropSize } = computeSpriteAvatarCropRectPx(
    bounds,
    cropState,
    natW,
    natH
  );
  const scale = targetSize / cropSize;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -sx * scale, -sy * scale, natW * scale, natH * scale);
}

export function exportSpriteAvatarCropDataUrl(params: {
  img: HTMLImageElement;
  bounds: PaperDollHeadBounds;
  cropState: SpriteAvatarCropState;
  backdropId: AvatarCropBackdropId;
  theme: UiTheme;
  targetSize?: number;
}): string {
  const canvas = document.createElement('canvas');
  renderSpriteAvatarCropToCanvas({ ...params, canvas });
  return canvas.toDataURL('image/png');
}

/**
 * Prepares a strict 1024x1024 opaque #FFFFFF PNG head-shoulders reference from the active
 * 2D sprite (1024 is strictly divisible by 16 for Flux2 VAE compatibility & crisp img2img).
 */
export async function prepareSpriteReferenceForImg2Img(
  spriteSrc: string,
  precomputedBounds?: PaperDollHeadBounds
): Promise<{
  blob: Blob;
  base64Data: string;
  mimeType: 'image/png';
}> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('无法读取参考立绘图像，请确认立绘资源可用。'));
    el.src = spriteSrc;
  });

  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (!natW || !natH) {
    throw new Error('参考立绘尺寸无效。');
  }

  const bounds =
    precomputedBounds ??
    (await detectPaperDollHeadBounds(img).catch(
      () => DEFAULT_PAPER_DOLL_HEAD_BOUNDS
    ));
  const defaultState = getDefaultSpriteAvatarCropState(bounds, natW, natH);
  // Slightly wider 0.94x framing gives img2img full hair/ears/collar structure
  const refCropState: SpriteAvatarCropState = {
    centerX: defaultState.centerX,
    centerY: defaultState.centerY,
    zoom: 0.94,
  };

  const canvas = document.createElement('canvas');
  renderSpriteAvatarCropToCanvas({
    canvas,
    img,
    bounds,
    cropState: refCropState,
    backdropId: 'pure_white',
    theme: 'academic',
    targetSize: 1024,
  });

  const dataUrl = canvas.toDataURL('image/png');
  const base64Data = dataUrl.replace(/^data:image\/png;base64,/, '');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('生成 1024×1024 参考图 Blob 失败。'));
    }, 'image/png');
  });

  return { blob, base64Data, mimeType: 'image/png' };
}

/**
 * Converts any Blob or image URL into a crisp 280x280 face-centered JPEG DataURL
 * safe for localStorage persistence inside CharacterCard.avatarUrl.
 */
export async function imageSourceToAvatarDataUrl(
  source: Blob | string,
  targetSize = 280
): Promise<string> {
  let objectUrl: string | null = null;
  const imgSrc =
    typeof source === 'string'
      ? source
      : ((objectUrl = URL.createObjectURL(source)), objectUrl);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法解码头像图片，请尝试更换图片。'));
      el.src = imgSrc;
    });

    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (!sw || !sh) {
      throw new Error('图片尺寸无效。');
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('浏览器不支持 Canvas 2D 图像处理。');
    }

    const cropSize = Math.min(sw, sh);
    const sx = Math.max(0, (sw - cropSize) / 2);
    // Bias slightly upward so character heads & faces remain nicely centered in square/circle avatars
    const sy = Math.max(0, (sh - cropSize) * 0.16);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetSize, targetSize);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      img,
      sx,
      sy,
      cropSize,
      cropSize,
      0,
      0,
      targetSize,
      targetSize
    );

    return canvas.toDataURL('image/jpeg', 0.88);
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

export async function generateAvatarViaComfyUI(params: {
  fullPrompt: string;
  apiUrl?: string;
  workflowJson?: string;
  negativePrompt?: string;
  img2img?: { referenceBlob: Blob; denoise: number } | null;
  onProgressNote?: (note: string) => void;
  signal?: AbortSignal;
}): Promise<{ dataUrl: string; usedEngineLabel: string }> {
  const presets = loadComfyWorkflowPresets();
  const activePresetId = loadActiveComfyPresetId(presets);
  const activePreset =
    presets.find((p) => p.id === activePresetId) ?? presets[0];

  const workflowJson = params.workflowJson || activePreset?.workflowJson || '';
  if (!workflowJson.trim()) {
    throw new Error('未找到可用的 ComfyUI 工作流预设，请先在下方 2D 工作室配置工作流。');
  }

  const resolvedApiUrl = params.apiUrl || loadComfyApiUrl();
  let uploadedImg2Img: { imageFilename: string; denoise: number } | null = null;
  if (params.img2img) {
    params.onProgressNote?.('正在上传 1024² 参考立绘至 ComfyUI…');
    const imageFilename = await uploadImageToComfyUI(
      resolvedApiUrl,
      params.img2img.referenceBlob,
      `avatar_ref_${Date.now()}.png`,
      params.signal
    );
    uploadedImg2Img = {
      imageFilename,
      denoise: params.img2img.denoise,
    };
  }

  const { sourceBlob } = await generateRawComfyImageBlob({
    apiUrl: resolvedApiUrl,
    workflowJson,
    positivePrompt: params.fullPrompt,
    negativePrompt:
      params.negativePrompt ??
      (loadComfyNegativePrompt() || DEFAULT_NEGATIVE_PROMPT),
    overrideLatentSize: { width: 1024, height: 1024 },
    img2img: uploadedImg2Img,
    onProgressNote: params.onProgressNote,
    signal: params.signal,
  });

  params.onProgressNote?.('正在裁切并优化为高清方形头像…');
  const dataUrl = await imageSourceToAvatarDataUrl(sourceBlob, 280);
  params.onProgressNote?.('');
  return {
    dataUrl,
    usedEngineLabel: uploadedImg2Img
      ? `ComfyUI 垫图 · ${activePreset?.name || '工作流'}`
      : `ComfyUI · ${activePreset?.name || '工作流'}`,
  };
}

export async function generateAvatarViaGemini(params: {
  fullPrompt: string;
  model?: SpriteGenModelId;
  referenceImageBase64?: string;
  referenceMimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
  signal?: AbortSignal;
}): Promise<{
  dataUrl: string;
  usedEngineLabel: string;
  referenceFallbackNote?: string;
}> {
  const model = params.model ?? 'gemini-nano-banana-2.1';
  const bodyPayload: Record<string, unknown> = {
    prompt: params.fullPrompt,
    variant: 'chibi', // Uses 1:1 square aspect ratio on server proxy
    model,
  };
  if (params.referenceImageBase64) {
    bodyPayload.referenceImage = {
      mimeType: params.referenceMimeType || 'image/png',
      data: params.referenceImageBase64,
    };
  }

  const response = await fetch('/api/gemini/generate-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bodyPayload),
    signal: params.signal,
  });

  let payload: {
    mimeType?: string;
    base64Data?: string;
    usedModel?: string;
    referenceFallbackNote?: string;
    error?: string;
  } = {};
  try {
    payload = (await response.json()) as typeof payload;
  } catch {
    // Non-JSON response
  }

  if (!response.ok || !payload.base64Data) {
    throw new Error(
      payload.error ||
        `Gemini 头像生成失败（HTTP ${response.status}），可检查服务密钥或切换本地 ComfyUI 生成。`
    );
  }

  const binary = window.atob(payload.base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: payload.mimeType || 'image/png' });
  const dataUrl = await imageSourceToAvatarDataUrl(blob, 280);

  return {
    dataUrl,
    usedEngineLabel: params.referenceImageBase64
      ? `${payload.usedModel || model} · 垫图重绘`
      : payload.usedModel || model,
    referenceFallbackNote: payload.referenceFallbackNote,
  };
}

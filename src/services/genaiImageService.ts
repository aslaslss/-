import type {
  PaperSpriteState,
  SpriteGenPhase,
  SpriteVariant,
} from '../types/companion';
import {
  loadPaperSprite,
  savePaperSprite,
  type StoredPaperSpriteRecord,
} from '../utils/modelDb';

export const DEFAULT_MATTING_TOLERANCE = 24;

export interface MattingOptions {
  /** Euclidean RGB distance from #FFFFFF (0-100, default 24) */
  tolerance?: number;
  /** If true, skips white flood-fill and only auto-trims existing alpha */
  skipMatting?: boolean;
  /** If true, auto-detects existing corner/border transparency and skips BFS losslessly */
  autoSkipTransparentBorder?: boolean;
  /** Maximum dimension in px for crisp yet fast desktop/mobile display */
  maxDimension?: number;
}

/**
 * In-memory cache of matted/trimmed ObjectURLs for pre-built static sprite assets.
 * Keyed by `${assetUrl}::${tolerance}` so switching characters/modes is zero-latency.
 */
const prebuiltMatteCache = new Map<string, Promise<string>>();

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法解码立绘图像，请检查图片格式后重试。'));
    img.src = src;
  });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('导出透明 PNG 失败，请重试。'));
      }
    }, 'image/png');
  });
}

/**
 * Runs 4-edge BFS Flood-Fill White Background Removal + 1px Alpha Edge Feathering
 * & White-Halo Decontamination in-place on a 2D Canvas.
 * Strictly floods inward from the 4 outer edges so interior white areas stay 100% intact.
 */
export function applyBfsWhiteMattingToCanvas(
  canvas: HTMLCanvasElement,
  tolerance: number
): ImageData {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('当前浏览器不支持 Canvas 2D 图像处理。');
  }
  const w = canvas.width;
  const h = canvas.height;
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const total = w * h;

  const safeTol = Math.max(4, Math.min(85, Math.round(tolerance)));
  const distLimit = safeTol * 1.95;
  const distLimitSq = distLimit * distLimit;
  const maxChroma = Math.max(16, Math.round(safeTol * 0.95));

  const isNearWhiteBg = (pIdx: number): boolean => {
    const i = pIdx * 4;
    const a = data[i + 3];
    if (a < 18) return true;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const dr = 255 - r;
    const dg = 255 - g;
    const db = 255 - b;
    const distSq = dr * dr + dg * dg + db * db;
    if (distSq > distLimitSq) return false;
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
    return maxC - minC <= maxChroma;
  };

  const visited = new Uint8Array(total);
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const trySeed = (pIdx: number) => {
    if (visited[pIdx]) return;
    if (isNearWhiteBg(pIdx)) {
      visited[pIdx] = 1;
      isBg[pIdx] = 1;
      queue[tail++] = pIdx;
    }
  };

  // Seed strictly from the 4 outer edges of the image
  for (let x = 0; x < w; x += 1) {
    trySeed(x);
    trySeed((h - 1) * w + x);
  }
  for (let y = 1; y < h - 1; y += 1) {
    trySeed(y * w);
    trySeed(y * w + (w - 1));
  }

  // 4-connected BFS flood-fill
  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % w;
    const cy = (cur - cx) / w;

    if (cx > 0) {
      const n = cur - 1;
      if (!visited[n] && isNearWhiteBg(n)) {
        visited[n] = 1;
        isBg[n] = 1;
        queue[tail++] = n;
      }
    }
    if (cx < w - 1) {
      const n = cur + 1;
      if (!visited[n] && isNearWhiteBg(n)) {
        visited[n] = 1;
        isBg[n] = 1;
        queue[tail++] = n;
      }
    }
    if (cy > 0) {
      const n = cur - w;
      if (!visited[n] && isNearWhiteBg(n)) {
        visited[n] = 1;
        isBg[n] = 1;
        queue[tail++] = n;
      }
    }
    if (cy < h - 1) {
      const n = cur + w;
      if (!visited[n] && isNearWhiteBg(n)) {
        visited[n] = 1;
        isBg[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  // Clear background pixels to full transparency
  for (let p = 0; p < total; p += 1) {
    if (isBg[p]) {
      data[p * 4 + 3] = 0;
    }
  }

  // 1px Alpha Edge Feathering + White-Fringe Color Decontamination
  const featherDistLimit = distLimit * 1.48;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const p = y * w + x;
      if (isBg[p]) continue;

      let bgNeighbors = 0;
      if (isBg[p - 1]) bgNeighbors += 1;
      if (isBg[p + 1]) bgNeighbors += 1;
      if (isBg[p - w]) bgNeighbors += 1;
      if (isBg[p + w]) bgNeighbors += 1;
      if (isBg[p - w - 1]) bgNeighbors += 1;
      if (isBg[p - w + 1]) bgNeighbors += 1;
      if (isBg[p + w - 1]) bgNeighbors += 1;
      if (isBg[p + w + 1]) bgNeighbors += 1;

      if (bgNeighbors === 0) continue;

      const i = p * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const dr = 255 - r;
      const dg = 255 - g;
      const db = 255 - b;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);

      if (dist < featherDistLimit) {
        const t = Math.max(
          0,
          Math.min(
            1,
            (dist - distLimit * 0.45) / (featherDistLimit - distLimit * 0.45)
          )
        );
        const edgeFactor = Math.max(0.18, 1 - bgNeighbors * 0.09);
        const newAlpha = Math.round(data[i + 3] * t * edgeFactor);
        data[i + 3] = newAlpha;

        if (newAlpha > 8 && t < 0.92) {
          const pull = (1 - t) * 0.35;
          data[i] = Math.max(0, Math.round(r - (255 - r) * pull));
          data[i + 1] = Math.max(0, Math.round(g - (255 - g) * pull));
          data[i + 2] = Math.max(0, Math.round(b - (255 - b) * pull));
        }
      } else if (bgNeighbors >= 3) {
        data[i + 3] = Math.round(data[i + 3] * 0.88);
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return imgData;
}

function hasTransparentBorderCorners(
  data: Uint8ClampedArray,
  w: number,
  h: number
): boolean {
  if (w < 2 || h < 2) return false;
  const sampleCoords: Array<[number, number]> = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
    [Math.floor(w / 2), 0],
    [Math.floor(w / 2), h - 1],
    [0, Math.floor(h / 2)],
    [w - 1, Math.floor(h / 2)],
  ];
  let transparentCorners = 0;
  for (let i = 0; i < 4; i += 1) {
    const [x, y] = sampleCoords[i];
    if (data[(y * w + x) * 4 + 3] < 250) {
      transparentCorners += 1;
    }
  }
  if (transparentCorners === 4) return true;
  let transparentSamples = 0;
  for (const [x, y] of sampleCoords) {
    if (data[(y * w + x) * 4 + 3] < 250) {
      transparentSamples += 1;
    }
  }
  return transparentSamples >= 6;
}

/**
 * Edge-Connected BFS Flood-Fill White Background Removal +
 * 1px Alpha Edge Feathering & White-Halo Decontamination +
 * Auto-Trim Transparent Bounding Box.
 *
 * Strictly floods inward from the 4 outer borders so interior white areas
 * (white lab coats, white shirts, eye sclera, paper notebooks) remain 100% intact.
 */
export async function matteAndTrimWhiteBackground(
  source: Blob | string,
  options: MattingOptions = {}
): Promise<Blob> {
  const tolerance = Math.max(
    4,
    Math.min(85, Math.round(options.tolerance ?? DEFAULT_MATTING_TOLERANCE))
  );
  const maxDimension = options.maxDimension ?? 1024;
  const skipMatting = Boolean(options.skipMatting);
  const autoSkipTransparentBorder = Boolean(options.autoSkipTransparentBorder);

  let objectUrl: string | null = null;
  let imgSrc: string;
  if (typeof source === 'string') {
    imgSrc = source;
  } else {
    objectUrl = URL.createObjectURL(source);
    imgSrc = objectUrl;
  }

  try {
    const img = await loadImageElement(imgSrc);
    const rawW = img.naturalWidth || img.width;
    const rawH = img.naturalHeight || img.height;
    if (!rawW || !rawH) {
      throw new Error('图像尺寸异常。');
    }

    const scale = Math.min(1, maxDimension / Math.max(rawW, rawH));
    const w = Math.max(1, Math.round(rawW * scale));
    const h = Math.max(1, Math.round(rawH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('当前浏览器不支持 Canvas 2D 图像处理。');
    }
    ctx.drawImage(img, 0, 0, w, h);

    const rawImgData = ctx.getImageData(0, 0, w, h);
    const alreadyTransparent =
      autoSkipTransparentBorder &&
      hasTransparentBorderCorners(rawImgData.data, w, h);

    const imgData =
      skipMatting || alreadyTransparent
        ? rawImgData
        : applyBfsWhiteMattingToCanvas(canvas, tolerance);
    const data = imgData.data;

    // Auto-Trim Bounding Box with 2% breathing margin
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const a = data[(y * w + x) * 4 + 3];
        if (a > 16) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    // If image was completely cleared or solid, return current canvas as-is
    if (maxX <= minX || maxY <= minY) {
      return await canvasToPngBlob(canvas);
    }

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;
    const padX = Math.max(4, Math.round(cropW * 0.025));
    const padY = Math.max(4, Math.round(cropH * 0.025));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = cropW + padX * 2;
    outCanvas.height = cropH + padY * 2;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) {
      return await canvasToPngBlob(canvas);
    }
    outCtx.drawImage(
      canvas,
      minX,
      minY,
      cropW,
      cropH,
      padX,
      padY,
      cropW,
      cropH
    );

    return await canvasToPngBlob(outCanvas);
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

/**
 * Resolves a pre-built static sprite URL into a tightly auto-trimmed transparent PNG ObjectURL:
 * - If corner/border pixels already carry alpha (< 250), renders losslessly skipping BFS matting.
 * - If opaque white background, runs 4-edge BFS white-background matting + 1px edge feathering.
 */
export function getMattedPrebuiltSpriteUrl(
  assetUrl: string,
  tolerance = DEFAULT_MATTING_TOLERANCE
): Promise<string> {
  const cacheKey = `${assetUrl}::${tolerance}`;
  const existing = prebuiltMatteCache.get(cacheKey);
  if (existing) return existing;

  const task = matteAndTrimWhiteBackground(assetUrl, {
    tolerance,
    autoSkipTransparentBorder: true,
    maxDimension: 1024,
  })
    .then((blob) => URL.createObjectURL(blob))
    .catch((err) => {
      prebuiltMatteCache.delete(cacheKey);
      throw err;
    });

  prebuiltMatteCache.set(cacheKey, task);
  return task;
}

/**
 * Detects whether an uploaded image Blob is an animated GIF, APNG, or animated WebP.
 * When true, we skip Canvas flattening so the browser natively plays the transparent animation.
 */
export async function isAnimatedImageBlob(
  blob: Blob,
  fileName?: string
): Promise<boolean> {
  const lowerName = (fileName || '').toLowerCase();
  if (blob.type === 'image/gif' || lowerName.endsWith('.gif')) {
    return true;
  }
  try {
    const headerBuf = await blob.slice(0, 65536).arrayBuffer();
    const bytes = new Uint8Array(headerBuf);
    if (bytes.length < 16) return false;

    // 1. GIF87a / GIF89a magic header
    if (
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38
    ) {
      return true;
    }

    // 2. PNG / APNG: look for 'acTL' chunk (0x61 0x63 0x54 0x4C) before first 'IDAT' (0x49 0x44 0x41 0x54)
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      for (let i = 8; i < bytes.length - 4; i += 1) {
        if (
          bytes[i] === 0x61 &&
          bytes[i + 1] === 0x63 &&
          bytes[i + 2] === 0x54 &&
          bytes[i + 3] === 0x4c
        ) {
          return true;
        }
        if (
          bytes[i] === 0x49 &&
          bytes[i + 1] === 0x44 &&
          bytes[i + 2] === 0x41 &&
          bytes[i + 3] === 0x54
        ) {
          break;
        }
      }
      return false;
    }

    // 3. WebP: 'RIFF'....'WEBP' containing 'ANIM' or 'ANMF' chunk
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      for (let i = 12; i < bytes.length - 4; i += 1) {
        const isAnim =
          bytes[i] === 0x41 &&
          bytes[i + 1] === 0x4e &&
          bytes[i + 2] === 0x49 &&
          bytes[i + 3] === 0x4d;
        const isAnmf =
          bytes[i] === 0x41 &&
          bytes[i + 1] === 0x4e &&
          bytes[i + 2] === 0x4d &&
          bytes[i + 3] === 0x46;
        if (isAnim || isAnmf) {
          return true;
        }
      }
    }
  } catch {
    // Fallback to static image
  }
  return false;
}

/**
 * Uploads a local PNG/JPG/WebP/GIF/APNG sprite, automatically detects animated images
 * for lossless passthrough, or runs Edge-Connected BFS white removal + auto-trim,
 * and persists both original and processed Blobs in IndexedDB under the target state slot.
 */
export async function uploadAndStorePaperSprite(params: {
  characterId: string;
  variant: SpriteVariant;
  state?: PaperSpriteState;
  file: File;
  removeWhiteBg: boolean;
  tolerance?: number;
  onPhaseChange?: (phase: SpriteGenPhase) => void;
}): Promise<StoredPaperSpriteRecord> {
  const {
    characterId,
    variant,
    state = 'idle',
    file,
    removeWhiteBg,
    tolerance = DEFAULT_MATTING_TOLERANCE,
    onPhaseChange,
  } = params;

  const lowerName = file.name.toLowerCase();
  const isImageMime =
    file.type.startsWith('image/') ||
    lowerName.endsWith('.png') ||
    lowerName.endsWith('.apng') ||
    lowerName.endsWith('.gif') ||
    lowerName.endsWith('.webp') ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg');

  if (!isImageMime) {
    throw new Error('请选择 PNG、APNG、GIF、WebP 或 JPG 格式的立绘图片。');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('单张立绘图片不能超过 15MB。');
  }

  onPhaseChange?.('matting');
  const sourceBlob = file.slice(0, file.size, file.type || 'image/png');
  const isAnimated = await isAnimatedImageBlob(sourceBlob, file.name);

  const processedBlob = isAnimated
    ? sourceBlob
    : await matteAndTrimWhiteBackground(sourceBlob, {
        tolerance,
        skipMatting: !removeWhiteBg,
        maxDimension: 1024,
      });

  const record = await savePaperSprite({
    characterId,
    variant,
    state,
    processedBlob,
    sourceBlob,
    tolerance,
    skipMatting: isAnimated || !removeWhiteBg,
    isAnimated,
    sourceType: 'upload',
    fileName: file.name.slice(0, 80),
  });

  onPhaseChange?.('ready');
  return record;
}

/**
 * Re-runs BFS matting with a new tolerance slider value against the stored sourceBlob
 * (or a pre-built asset URL if not yet customized), saving the refined result into IndexedDB.
 */
export async function remattePaperSpriteWithTolerance(params: {
  characterId: string;
  variant: SpriteVariant;
  state?: PaperSpriteState;
  tolerance: number;
  fallbackSourceUrl?: string | null;
}): Promise<StoredPaperSpriteRecord | null> {
  const {
    characterId,
    variant,
    state = 'idle',
    tolerance,
    fallbackSourceUrl,
  } = params;
  const existing = await loadPaperSprite(characterId, variant, state);

  if (existing?.isAnimated) {
    // Animated GIF / APNG / animated WebP skips canvas flattening
    return existing;
  }

  let sourceBlob: Blob | null = existing?.sourceBlob ?? null;
  let sourceType: 'genai' | 'upload' = existing?.sourceType ?? 'upload';
  let modelUsed = existing?.modelUsed;
  let fileName = existing?.fileName;

  if (!sourceBlob && state === 'idle' && fallbackSourceUrl) {
    const res = await fetch(fallbackSourceUrl);
    if (res.ok) {
      sourceBlob = await res.blob();
      sourceType = 'upload';
      fileName = 'prebuilt-rematted.png';
    }
  }

  if (!sourceBlob) return null;

  const processedBlob = await matteAndTrimWhiteBackground(sourceBlob, {
    tolerance,
    skipMatting: false,
    maxDimension: 1024,
  });

  return await savePaperSprite({
    characterId,
    variant,
    state,
    processedBlob,
    sourceBlob,
    tolerance,
    skipMatting: false,
    isAnimated: false,
    sourceType,
    modelUsed,
    fileName,
  });
}

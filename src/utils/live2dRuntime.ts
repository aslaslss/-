import JSZip from 'jszip';
import type {
  CharacterCard,
  CustomLive2dModelItem,
  CustomLive2dSourceType,
} from '../types/companion';

export interface ResolvedCustomLive2dModel {
  id: string;
  name: string;
  tag: string;
  cubismVersion: 'Cubism 4' | 'Cubism 2';
  isChibi: boolean;
  expectsCubism4: boolean;
  sourceType: CustomLive2dSourceType;
  candidateUrls: string[];
  primaryUrl: string;
  zipFileName?: string;
  zipSizeBytes?: number;
  zipModelEntryPath?: string;
  zipMoc3Version?: number | null;
  zipGenerationLabel?: string;
  zipHasVtubeConfig?: boolean;
  item: CustomLive2dModelItem;
}

export const CUSTOM_LIVE2D_MODELS_KEY = 'live2d_custom_models_v1';
export const CUSTOM_LIVE2D_MODELS_EVENT = 'live2d-custom-models-changed';

export const BUILTIN_LIVE2D_SENKO_ID = 'builtin-live2d-senko';
export const BUILTIN_LIVE2D_SENKO_URL =
  'https://raw.githubusercontent.com/Eikanya/Live2d-model/master/Live2D/Senko_Normals/senko.model3.json';

export const BUILTIN_LIVE2D_MODELS: readonly CustomLive2dModelItem[] = [
  {
    id: BUILTIN_LIVE2D_SENKO_ID,
    name: '仙狐 Senko',
    sourceType: 'url',
    customUrl: BUILTIN_LIVE2D_SENKO_URL,
    isChibi: false,
    isBuiltin: true,
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  },
];

export function isBuiltinLive2dModelId(id?: string | null): boolean {
  if (!id) return false;
  return BUILTIN_LIVE2D_MODELS.some((m) => m.id === id);
}

const LEGACY_PRESET_STORAGE_KEYS = [
  'live2d_preset_slot_overrides_v1',
  'live2d_preset_slot_order_v1',
];

let legacyCleanupDone = false;

function cleanupLegacyPresetStorageOnce(): void {
  if (legacyCleanupDone || typeof window === 'undefined') return;
  legacyCleanupDone = true;
  try {
    for (const key of LEGACY_PRESET_STORAGE_KEYS) {
      if (window.localStorage.getItem(key) !== null) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage cleanup errors
  }
}

/**
 * Automatically converts standard GitHub file page links (`github.com/.../blob/...`
 * or `github.com/.../raw/...`) into directly fetchable `raw.githubusercontent.com` URLs.
 */
export function normalizeLive2dModelUrl(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  const ghBlobMatch = trimmed.match(
    /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/([^/]+)\/(.+?)(?:\?.*)?$/i
  );
  if (ghBlobMatch) {
    const [, owner, repo, branch, filePath] = ghBlobMatch;
    return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${filePath}`;
  }
  return trimmed;
}

export function isCubism4ModelUrl(url: string): boolean {
  const clean = url.split('?')[0].toLowerCase();
  return clean.endsWith('.model3.json') || clean.includes('model3.json');
}

/**
 * Builds deduplicated candidate mirror URLs for a user-supplied Live2D JSON URL.
 * Supports arbitrary GitHub raw/blob URLs, jsDelivr GitHub mirrors, and npm CDN mirrors.
 */
export function buildCandidateUrlsForModelUrl(rawInput: string): string[] {
  const normalized = normalizeLive2dModelUrl(rawInput);
  if (!normalized) return [];

  const urls: string[] = [];
  const pushUnique = (u: string) => {
    if (u && !urls.includes(u)) urls.push(u);
  };

  const rawGhMatch = normalized.match(
    /^https?:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/i
  );
  if (rawGhMatch) {
    const [, owner, repo, branch, path] = rawGhMatch;
    pushUnique(normalized);
    pushUnique(`https://fastly.jsdelivr.net/gh/${owner}/${repo}@${branch}/${path}`);
    pushUnique(`https://cdn.jsdelivr.net/gh/${owner}/${repo}@${branch}/${path}`);
    pushUnique(`https://testingcf.jsdelivr.net/gh/${owner}/${repo}@${branch}/${path}`);
    return urls;
  }

  const jsdGhMatch = normalized.match(
    /^https?:\/\/(?:fastly|cdn|testingcf)\.jsdelivr\.net\/gh\/([^/]+)\/([^/@]+)@([^/]+)\/(.+)$/i
  );
  if (jsdGhMatch) {
    const [, owner, repo, branch, path] = jsdGhMatch;
    pushUnique(`https://fastly.jsdelivr.net/gh/${owner}/${repo}@${branch}/${path}`);
    pushUnique(`https://cdn.jsdelivr.net/gh/${owner}/${repo}@${branch}/${path}`);
    pushUnique(`https://testingcf.jsdelivr.net/gh/${owner}/${repo}@${branch}/${path}`);
    pushUnique(`https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`);
    return urls;
  }

  const jsdNpmMatch = normalized.match(
    /^https?:\/\/(?:(?:fastly|cdn|testingcf)\.jsdelivr\.net\/npm|unpkg\.com)\/(.+)$/i
  );
  if (jsdNpmMatch) {
    const pkgPath = jsdNpmMatch[1];
    pushUnique(`https://fastly.jsdelivr.net/npm/${pkgPath}`);
    pushUnique(`https://cdn.jsdelivr.net/npm/${pkgPath}`);
    pushUnique(`https://testingcf.jsdelivr.net/npm/${pkgPath}`);
    pushUnique(`https://unpkg.com/${pkgPath}`);
    return urls;
  }

  pushUnique(normalized);
  return urls;
}

export function createCustomLive2dModelId(): string {
  return `l2d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function sanitizeCustomLive2dModelItem(
  raw: unknown
): CustomLive2dModelItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Partial<CustomLive2dModelItem>;
  const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 64) : '';
  if (!id) return null;

  const createdAt =
    typeof rec.createdAt === 'number' && Number.isFinite(rec.createdAt)
      ? rec.createdAt
      : Date.now();
  const updatedAt =
    typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt)
      ? rec.updatedAt
      : createdAt;
  const isChibi = Boolean(rec.isChibi);

  if (rec.sourceType === 'zip') {
    const zipFileName =
      typeof rec.zipFileName === 'string' && rec.zipFileName.trim()
        ? rec.zipFileName.trim().slice(0, 80)
        : '';
    if (!zipFileName) return null;
    const rawName =
      typeof rec.name === 'string' && rec.name.trim()
        ? rec.name.trim().slice(0, 32)
        : zipFileName.replace(/\.zip$/i, '').slice(0, 32) || '本地 Live2D 模型';
    return {
      id,
      name: rawName,
      sourceType: 'zip',
      zipFileName,
      zipSizeBytes:
        typeof rec.zipSizeBytes === 'number' &&
        Number.isFinite(rec.zipSizeBytes) &&
        rec.zipSizeBytes >= 0
          ? rec.zipSizeBytes
          : 0,
      zipIsCubism4: typeof rec.zipIsCubism4 === 'boolean' ? rec.zipIsCubism4 : true,
      zipModelEntryPath:
        typeof rec.zipModelEntryPath === 'string' && rec.zipModelEntryPath.trim()
          ? rec.zipModelEntryPath.trim().slice(0, 260)
          : undefined,
      zipMoc3Version:
        typeof rec.zipMoc3Version === 'number' && Number.isFinite(rec.zipMoc3Version)
          ? rec.zipMoc3Version
          : undefined,
      zipGenerationLabel:
        typeof rec.zipGenerationLabel === 'string' && rec.zipGenerationLabel.trim()
          ? rec.zipGenerationLabel.trim().slice(0, 64)
          : undefined,
      zipHasVtubeConfig:
        typeof rec.zipHasVtubeConfig === 'boolean' ? rec.zipHasVtubeConfig : undefined,
      isChibi,
      createdAt,
      updatedAt,
    };
  }

  const customUrl =
    typeof rec.customUrl === 'string' ? normalizeLive2dModelUrl(rec.customUrl) : '';
  if (!/^https?:\/\//i.test(customUrl)) return null;
  const rawName =
    typeof rec.name === 'string' && rec.name.trim()
      ? rec.name.trim().slice(0, 32)
      : '在线 Live2D 模型';

  return {
    id,
    name: rawName,
    sourceType: 'url',
    customUrl: customUrl.slice(0, 600),
    isChibi,
    createdAt,
    updatedAt,
  };
}

function mergeBuiltinLive2dModels(
  customModels: CustomLive2dModelItem[]
): CustomLive2dModelItem[] {
  const builtinById = new Map(BUILTIN_LIVE2D_MODELS.map((m) => [m.id, m]));
  const seen = new Set<string>();
  const out: CustomLive2dModelItem[] = [];

  for (const item of customModels) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const builtinDef = builtinById.get(item.id);
    if (builtinDef) {
      out.push({
        ...builtinDef,
        name: item.name || builtinDef.name,
        isBuiltin: true,
      });
    } else {
      out.push(item);
    }
  }

  // Ensure every built-in preset is always available at the front if not already ordered
  for (let i = BUILTIN_LIVE2D_MODELS.length - 1; i >= 0; i -= 1) {
    const def = BUILTIN_LIVE2D_MODELS[i];
    if (!seen.has(def.id)) {
      out.unshift({ ...def });
    }
  }

  return out;
}

export function loadCustomLive2dModels(): CustomLive2dModelItem[] {
  if (typeof window === 'undefined') {
    return BUILTIN_LIVE2D_MODELS.map((m) => ({ ...m }));
  }
  cleanupLegacyPresetStorageOnce();
  try {
    const raw = window.localStorage.getItem(CUSTOM_LIVE2D_MODELS_KEY);
    if (!raw) return BUILTIN_LIVE2D_MODELS.map((m) => ({ ...m }));
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return BUILTIN_LIVE2D_MODELS.map((m) => ({ ...m }));
    const seen = new Set<string>();
    const out: CustomLive2dModelItem[] = [];
    for (const entry of parsed) {
      const sanitized = sanitizeCustomLive2dModelItem(entry);
      if (sanitized && !seen.has(sanitized.id)) {
        seen.add(sanitized.id);
        out.push(sanitized);
      }
    }
    return mergeBuiltinLive2dModels(out);
  } catch {
    return BUILTIN_LIVE2D_MODELS.map((m) => ({ ...m }));
  }
}

export function saveCustomLive2dModels(
  models: CustomLive2dModelItem[]
): CustomLive2dModelItem[] {
  const sanitized = mergeBuiltinLive2dModels(
    models
      .map((m) => sanitizeCustomLive2dModelItem(m))
      .filter((m): m is CustomLive2dModelItem => Boolean(m))
  );
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        CUSTOM_LIVE2D_MODELS_KEY,
        JSON.stringify(sanitized)
      );
      window.dispatchEvent(new CustomEvent(CUSTOM_LIVE2D_MODELS_EVENT));
    } catch {
      // Ignore storage quota / private mode failures
    }
  }
  return sanitized;
}

export function getCustomLive2dModelById(
  id?: string | null,
  modelsInput?: CustomLive2dModelItem[]
): CustomLive2dModelItem | null {
  if (!id) return null;
  const list = modelsInput ?? loadCustomLive2dModels();
  const found = list.find((m) => m.id === id);
  if (found) return found;
  const builtin = BUILTIN_LIVE2D_MODELS.find((m) => m.id === id);
  return builtin ? { ...builtin } : null;
}

export function upsertCustomLive2dModel(
  input:
    | {
        id?: string;
        name: string;
        sourceType: 'url';
        customUrl: string;
        isChibi?: boolean;
      }
    | {
        id?: string;
        name: string;
        sourceType: 'zip';
        zipFileName: string;
        zipSizeBytes: number;
        zipIsCubism4: boolean;
        zipModelEntryPath?: string;
        zipMoc3Version?: number | null;
        zipGenerationLabel?: string;
        zipHasVtubeConfig?: boolean;
        isChibi?: boolean;
      }
): CustomLive2dModelItem {
  const list = loadCustomLive2dModels();
  const id = input.id?.trim() || createCustomLive2dModelId();
  const existing = list.find((m) => m.id === id);
  const now = Date.now();
  const cleanName = input.name.trim().slice(0, 32);

  let nextItem: CustomLive2dModelItem;
  if (input.sourceType === 'zip') {
    const zipFileName = input.zipFileName.trim().slice(0, 80);
    if (!zipFileName) {
      throw new Error('无效的本地 .zip 模型包名称。');
    }
    nextItem = {
      id,
      name:
        cleanName ||
        zipFileName.replace(/\.zip$/i, '').slice(0, 32) ||
        '本地 Live2D 模型',
      sourceType: 'zip',
      zipFileName,
      zipSizeBytes: Math.max(0, Number(input.zipSizeBytes) || 0),
      zipIsCubism4: Boolean(input.zipIsCubism4),
      zipModelEntryPath: input.zipModelEntryPath?.trim()
        ? input.zipModelEntryPath.trim().slice(0, 260)
        : undefined,
      zipMoc3Version:
        typeof input.zipMoc3Version === 'number' && Number.isFinite(input.zipMoc3Version)
          ? input.zipMoc3Version
          : undefined,
      zipGenerationLabel: input.zipGenerationLabel?.trim()
        ? input.zipGenerationLabel.trim().slice(0, 64)
        : undefined,
      zipHasVtubeConfig: Boolean(input.zipHasVtubeConfig),
      isChibi: Boolean(input.isChibi),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
  } else {
    const normalizedUrl = normalizeLive2dModelUrl(input.customUrl);
    if (!/^https?:\/\//i.test(normalizedUrl)) {
      throw new Error(
        '请填写有效的 https:// 模型 JSON 链接（.model3.json 或 .model.json）。'
      );
    }
    nextItem = {
      id,
      name: cleanName || '在线 Live2D 模型',
      sourceType: 'url',
      customUrl: normalizedUrl.slice(0, 600),
      isChibi: Boolean(input.isChibi),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
  }

  const nextList = existing
    ? list.map((m) => (m.id === id ? nextItem : m))
    : [...list, nextItem];
  saveCustomLive2dModels(nextList);
  return nextItem;
}

export function deleteCustomLive2dModel(id: string): CustomLive2dModelItem[] {
  if (isBuiltinLive2dModelId(id)) {
    return loadCustomLive2dModels();
  }
  const list = loadCustomLive2dModels();
  const next = list.filter((m) => m.id !== id);
  return saveCustomLive2dModels(next);
}

export function reorderCustomLive2dModels(
  orderedIds: string[]
): CustomLive2dModelItem[] {
  const list = loadCustomLive2dModels();
  const byId = new Map(list.map((m) => [m.id, m]));
  const seen = new Set<string>();
  const reordered: CustomLive2dModelItem[] = [];
  for (const id of orderedIds) {
    const item = byId.get(id);
    if (item && !seen.has(id)) {
      seen.add(id);
      reordered.push(item);
    }
  }
  for (const item of list) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      reordered.push(item);
    }
  }
  return saveCustomLive2dModels(reordered);
}

export function resolveCustomLive2dModel(
  item?: CustomLive2dModelItem | null
): ResolvedCustomLive2dModel | null {
  if (!item) return null;
  if (item.sourceType === 'zip') {
    const expectsCubism4 = item.zipIsCubism4 !== false;
    const genLabel =
      item.zipGenerationLabel || (expectsCubism4 ? 'Cubism 4' : 'Cubism 2.1');
    return {
      id: item.id,
      name: item.name,
      tag: `${genLabel} · 本地 .zip`,
      cubismVersion: expectsCubism4 ? 'Cubism 4' : 'Cubism 2',
      isChibi: Boolean(item.isChibi),
      expectsCubism4,
      sourceType: 'zip',
      candidateUrls: [],
      primaryUrl: '',
      zipFileName: item.zipFileName,
      zipSizeBytes: item.zipSizeBytes ?? 0,
      zipModelEntryPath: item.zipModelEntryPath,
      zipMoc3Version: item.zipMoc3Version ?? null,
      zipGenerationLabel: genLabel,
      zipHasVtubeConfig: Boolean(item.zipHasVtubeConfig),
      item,
    };
  }
  const url = item.customUrl ? normalizeLive2dModelUrl(item.customUrl) : '';
  if (!/^https?:\/\//i.test(url)) return null;
  const expectsCubism4 = isCubism4ModelUrl(url);
  return {
    id: item.id,
    name: item.name,
    tag: `${expectsCubism4 ? 'Cubism 4' : 'Cubism 2'} · ${
      item.isBuiltin ? '内置模型' : '在线链接'
    }`,
    cubismVersion: expectsCubism4 ? 'Cubism 4' : 'Cubism 2',
    isChibi: Boolean(item.isChibi),
    expectsCubism4,
    sourceType: 'url',
    candidateUrls: buildCandidateUrlsForModelUrl(url),
    primaryUrl: url,
    item,
  };
}

/**
 * Resolves the Live2D model for a character.
 * Uses the character's bound `live2dModelId` if found, otherwise falls back to
 * the built-in Senko Live2D preset so switching to Live2D mode works out of the box.
 */
export function resolveLive2dModelForCharacter(
  character?: Pick<CharacterCard, 'live2dModelId'> | null,
  modelsInput?: CustomLive2dModelItem[]
): ResolvedCustomLive2dModel | null {
  const boundId = character?.live2dModelId?.trim();
  if (boundId) {
    const bound = getCustomLive2dModelById(boundId, modelsInput);
    if (bound) return resolveCustomLive2dModel(bound);
  }
  const fallbackBuiltin = getCustomLive2dModelById(
    BUILTIN_LIVE2D_SENKO_ID,
    modelsInput
  );
  return resolveCustomLive2dModel(fallbackBuiltin);
}

// Engine core runtimes (Cubism 4 & Cubism 2 SDK cores) — loaded lazily ONLY when a user model renders
export const CUBISM4_CORE_MIRRORS: string[] = [
  'https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js',
  'https://fastly.jsdelivr.net/gh/ludl3/live2dcubismcore@main/live2dcubismcore.min.js',
  'https://cdn.jsdelivr.net/gh/ludl3/live2dcubismcore@main/live2dcubismcore.min.js',
  'https://testingcf.jsdelivr.net/gh/ludl3/live2dcubismcore@main/live2dcubismcore.min.js',
];

const CUBISM2_CORE_MIRRORS = [
  'https://fastly.jsdelivr.net/gh/dylanNew/live2d/webgl/Live2D/lib/live2d.min.js',
  'https://cdn.jsdelivr.net/gh/dylanNew/live2d/webgl/Live2D/lib/live2d.min.js',
  'https://testingcf.jsdelivr.net/gh/dylanNew/live2d/webgl/Live2D/lib/live2d.min.js',
  'https://npm.elemecdn.com/live2d-static-api@1.0.0/live2d.min.js',
];

const CORE_MIRROR_TIMEOUT_MS = 5500;

function loadScriptWithTimeout(url: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.async = true;
    script.crossOrigin = 'anonymous';

    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      script.remove();
      reject(new Error(`Script timeout: ${url}`));
    }, timeoutMs);

    script.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve();
    };
    script.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      script.remove();
      reject(new Error(`Script error: ${url}`));
    };

    document.head.appendChild(script);
  });
}

async function loadFirstWorkingScript(
  urls: string[],
  checkReady: () => boolean,
  perMirrorTimeoutMs = CORE_MIRROR_TIMEOUT_MS
): Promise<boolean> {
  if (checkReady()) return true;
  for (const url of urls) {
    try {
      await loadScriptWithTimeout(url, perMirrorTimeoutMs);
      if (checkReady()) return true;
    } catch {
      // Try next mirror silently
    }
  }
  return checkReady();
}

let coreInitPromise: Promise<{ cubism2: boolean; cubism4: boolean }> | null = null;

/**
 * Dynamically loads Cubism 4 (live2dcubismcore.min.js) and Cubism 2 (live2d.min.js)
 * across verified multi-CDN mirrors on demand.
 * Resets cached promise whenever EITHER core fails so future calls can retry cleanly.
 */
export function ensureLive2dCoreScripts(): Promise<{
  cubism2: boolean;
  cubism4: boolean;
}> {
  if (typeof window === 'undefined') {
    return Promise.resolve({ cubism2: false, cubism4: false });
  }
  const win = window as unknown as Record<string, unknown>;
  const hasC2 = () => Boolean(win.Live2D);
  const hasC4 = () => Boolean(win.Live2DCubismCore);

  if (hasC2() && hasC4()) {
    return Promise.resolve({ cubism2: true, cubism4: true });
  }

  if (!coreInitPromise) {
    coreInitPromise = Promise.all([
      loadFirstWorkingScript(CUBISM2_CORE_MIRRORS, hasC2, CORE_MIRROR_TIMEOUT_MS),
      loadFirstWorkingScript(CUBISM4_CORE_MIRRORS, hasC4, CORE_MIRROR_TIMEOUT_MS),
    ]).then(([cubism2, cubism4]) => {
      if (!cubism2 || !cubism4) {
        coreInitPromise = null;
      }
      return { cubism2, cubism4 };
    });
  }
  return coreInitPromise;
}

export interface Moc3VersionInfo {
  isValidMoc3: boolean;
  version: number | null;
  isCubism5: boolean;
  label: string;
}

/**
 * Parses binary `.moc3` header bytes (`"MOC3"` + version byte at offset 4).
 * Versions 1..4 correspond to Cubism 3.0~4.2; version >= 5 is Cubism 5.0+.
 */
export function inspectMoc3Version(bytes: Uint8Array): Moc3VersionInfo {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x4d &&
    bytes[1] === 0x4f &&
    bytes[2] === 0x43 &&
    bytes[3] === 0x33
  ) {
    const version = bytes[4];
    if (version >= 5) {
      return {
        isValidMoc3: true,
        version,
        isCubism5: true,
        label: `Cubism 5 (MOC3 v${version})`,
      };
    }
    if (version >= 1) {
      return {
        isValidMoc3: true,
        version,
        isCubism5: false,
        label: `Cubism 3~4 (MOC3 v${version})`,
      };
    }
  }
  return {
    isValidMoc3: false,
    version: null,
    isCubism5: false,
    label: 'Cubism 4',
  };
}

export function buildCubism5CompatibilityWarning(version: number | null): string {
  const vStr = version !== null ? `MOC3 v${version}` : 'MOC3 v5+';
  return `检测到 Cubism 5 模型（${vStr}）：当前内置的 pixi-live2d-display@0.4.0 内核最高仅兼容 Cubism 4.2（MOC3 v4），直接渲染会出现透明或白屏。建议在 Live2D Cubism Editor 中重新导出为 Cubism 4.2 兼容格式后再导入，或升级渲染引擎。`;
}

export interface ZipModelEntryCandidate {
  entryPath: string;
  fileName: string;
  isCubism4: boolean;
  moc3Version: number | null;
  generationLabel: string;
  isCubism5: boolean;
}

export interface UnpackedLive2dZip {
  modelJsonUrl: string;
  isCubism4: boolean;
  entryPath: string;
  moc3Version: number | null;
  generationLabel: string;
  isCubism5: boolean;
  hasVtubeConfig: boolean;
  injectedExpressionCount: number;
  injectedMotionCount: number;
  rewrittenJson: Record<string, unknown>;
  revokeAll: () => void;
}

export function guessMimeType(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (
    lower.endsWith('.json') ||
    lower.endsWith('.model3.json') ||
    lower.endsWith('.model.json') ||
    lower.endsWith('.exp3.json') ||
    lower.endsWith('.motion3.json') ||
    lower.endsWith('.physics3.json') ||
    lower.endsWith('.pose3.json') ||
    lower.endsWith('.cdi3.json') ||
    lower.endsWith('.userdata3.json') ||
    lower.endsWith('.vtube.json')
  ) {
    return 'application/json';
  }
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (
    lower.endsWith('.moc') ||
    lower.endsWith('.moc3') ||
    lower.endsWith('.mtn')
  ) {
    return 'application/octet-stream';
  }
  return 'application/octet-stream';
}

function normalizeZipPath(baseDir: string, relativePath: string): string {
  const cleanRel = relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
  const parts = (baseDir ? `${baseDir}/${cleanRel}` : cleanRel).split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

function safeDecodeUriPath(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function stripUtf8Bom(text: string): string {
  return text.replace(/^\uFEFF/, '');
}

/**
 * Parses model JSON leniently: strips UTF-8 BOM, single-line `//` comments,
 * block comments, and trailing commas outside string literals so hand-edited
 * or legacy Live2D packages load reliably.
 */
export function parseLenientJson<T = Record<string, unknown>>(rawText: string): T {
  const input = stripUtf8Bom(rawText);

  // Pass 1: Strip // and /* */ comments outside string literals
  let noComments = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const next = input[i + 1];
    if (inString) {
      noComments += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      noComments += ch;
      continue;
    }

    if (ch === '/' && next === '/') {
      i += 2;
      while (i < input.length && input[i] !== '\n' && input[i] !== '\r') {
        i += 1;
      }
      if (i < input.length) {
        noComments += input[i];
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) {
        i += 1;
      }
      i += 1;
      continue;
    }

    noComments += ch;
  }

  // Pass 2: Strip trailing commas before '}' or ']' outside string literals
  let cleaned = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < noComments.length; i += 1) {
    const ch = noComments[i];
    if (inString) {
      cleaned += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }

    if (ch === ',') {
      let j = i + 1;
      while (j < noComments.length && /\s/.test(noComments[j])) {
        j += 1;
      }
      if (noComments[j] === '}' || noComments[j] === ']') {
        continue;
      }
    }

    cleaned += ch;
  }

  return JSON.parse(cleaned) as T;
}

const IGNORED_BACKUP_SEGMENTS = new Set([
  '__macosx',
  'backup',
  'backups',
  'old',
  'bak',
  'tmp',
  'trash',
]);

function isBackupDirectoryPath(entryPath: string): boolean {
  const segments = entryPath
    .replace(/\\/g, '/')
    .split('/')
    .slice(0, -1)
    .map((s) => s.trim().toLowerCase());
  return segments.some((seg) => IGNORED_BACKUP_SEGMENTS.has(seg));
}

function isAuxiliaryLive2dJson(entryPath: string): boolean {
  const lower = entryPath.toLowerCase();
  const baseName = lower.split('/').pop() ?? lower;
  return (
    lower.endsWith('.exp3.json') ||
    lower.endsWith('.motion3.json') ||
    lower.endsWith('.physics3.json') ||
    lower.endsWith('.pose3.json') ||
    lower.endsWith('.cdi3.json') ||
    lower.endsWith('.userdata3.json') ||
    lower.endsWith('.vtube.json') ||
    lower.endsWith('.items_pinned_to_model.json') ||
    baseName === 'physics.json' ||
    baseName === 'pose.json' ||
    baseName === 'package.json'
  );
}

interface DiscoveredZipModelEntry {
  entry: JSZip.JSZipObject;
  normPath: string;
  fileName: string;
  json: Record<string, unknown>;
  isCubism4: boolean;
  mocPath: string;
  texturePaths: string[];
  isStandardSuffix: boolean;
  isInBackupDir: boolean;
  depth: number;
}

function extractModelManifestMeta(
  entryName: string,
  json: Record<string, unknown>
): {
  isValidModel: boolean;
  isCubism4: boolean;
  mocPath: string;
  texturePaths: string[];
} {
  const fileRefs =
    json.FileReferences && typeof json.FileReferences === 'object' && !Array.isArray(json.FileReferences)
      ? (json.FileReferences as Record<string, unknown>)
      : null;

  if (fileRefs && typeof fileRefs.Moc === 'string' && fileRefs.Moc.trim()) {
    const textures = Array.isArray(fileRefs.Textures)
      ? fileRefs.Textures.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : [];
    return {
      isValidModel: true,
      isCubism4: true,
      mocPath: fileRefs.Moc.trim(),
      texturePaths: textures,
    };
  }

  if (typeof json.model === 'string' && json.model.trim()) {
    const mocPath = json.model.trim();
    const isStandardC2Name =
      entryName.toLowerCase().endsWith('.model.json') ||
      entryName.toLowerCase().endsWith('model.json');
    if (/\.moc$/i.test(mocPath) || isStandardC2Name) {
      const textures = Array.isArray(json.textures)
        ? json.textures.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        : [];
      return {
        isValidModel: true,
        isCubism4: false,
        mocPath,
        texturePaths: textures,
      };
    }
  }

  return {
    isValidModel: false,
    isCubism4: false,
    mocPath: '',
    texturePaths: [],
  };
}

/**
 * Discovers all valid Live2D model JSON entries inside a zip archive:
 * 1. Prioritizes `.model3.json` / `.model.json` outside `backup/`/`old/`/`__MACOSX/`
 * 2. Falls back to content-sniffing any `.json` (such as `index.json` or `<name>.json`)
 *    for `FileReferences.Moc` (Cubism 3/4/5) or `model: "*.moc"` (Cubism 2).
 */
async function discoverZipModelCandidates(
  allEntries: JSZip.JSZipObject[]
): Promise<DiscoveredZipModelEntry[]> {
  const jsonEntries = allEntries.filter(
    (entry) =>
      entry.name.toLowerCase().endsWith('.json') &&
      !isAuxiliaryLive2dJson(entry.name)
  );

  const discovered: DiscoveredZipModelEntry[] = [];
  for (const entry of jsonEntries) {
    const lower = entry.name.toLowerCase();
    const isStandardSuffix =
      lower.endsWith('.model3.json') ||
      lower.endsWith('.model.json') ||
      lower.endsWith('/model.json') ||
      lower === 'model.json';

    let parsed: unknown;
    try {
      parsed = parseLenientJson(await entry.async('text'));
    } catch {
      continue;
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      continue;
    }
    const json = parsed as Record<string, unknown>;
    const meta = extractModelManifestMeta(entry.name, json);
    if (!meta.isValidModel) continue;

    const normPath = normalizeZipPath('', entry.name);
    const segments = normPath.split('/');
    discovered.push({
      entry,
      normPath,
      fileName: segments[segments.length - 1] ?? entry.name,
      json,
      isCubism4: meta.isCubism4,
      mocPath: meta.mocPath,
      texturePaths: meta.texturePaths,
      isStandardSuffix,
      isInBackupDir: isBackupDirectoryPath(normPath),
      depth: segments.length,
    });
  }

  // Sort: non-backup -> standard suffix -> shallower path -> Cubism 4 -> shorter/alphabetical
  discovered.sort((a, b) => {
    if (a.isInBackupDir !== b.isInBackupDir) return a.isInBackupDir ? 1 : -1;
    if (a.isStandardSuffix !== b.isStandardSuffix) return a.isStandardSuffix ? -1 : 1;
    if (a.depth !== b.depth) return a.depth - b.depth;
    if (a.isCubism4 !== b.isCubism4) return a.isCubism4 ? -1 : 1;
    return a.normPath.localeCompare(b.normPath);
  });

  // If any non-backup entry exists, filter out backup entries so users aren't cluttered by backups
  const nonBackup = discovered.filter((d) => !d.isInBackupDir);
  return nonBackup.length > 0 ? nonBackup : discovered;
}

function resolveZipEntryMatch<T>(
  mapExact: Map<string, T>,
  mapLower: Map<string, T>,
  baseDir: string,
  relPath: string
): T | undefined {
  const candidates = [relPath, safeDecodeUriPath(relPath)];
  for (const candidate of candidates) {
    const fullNorm = normalizeZipPath(baseDir, candidate);
    const exact = mapExact.get(fullNorm) ?? mapLower.get(fullNorm.toLowerCase());
    if (exact !== undefined) return exact;
    const cleanTail = candidate
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .toLowerCase();
    for (const [k, v] of mapLower.entries()) {
      if (k === cleanTail || k.endsWith(`/${cleanTail}`)) {
        return v;
      }
    }
    const baseName = cleanTail.split('/').pop() ?? '';
    if (baseName) {
      for (const [k, v] of mapLower.entries()) {
        if (k.split('/').pop() === baseName) {
          return v;
        }
      }
    }
  }
  return undefined;
}

function toRelativeFromBaseDir(baseDir: string, fullNormPath: string): string {
  if (!baseDir) return fullNormPath;
  const prefix = `${baseDir}/`;
  if (fullNormPath.startsWith(prefix)) {
    return fullNormPath.slice(prefix.length);
  }
  return fullNormPath;
}

/**
 * Enhances a Cubism 3/4 model JSON for VTube Studio compatibility:
 * - Injects unregistered `.exp3.json` expressions & `.motion3.json` motions found
 *   within the model's directory subtree without duplicating existing entries
 * - Auto-supplements standard `EyeBlink` and `LipSync` Groups if missing
 */
function augmentCubismModelJson(
  sourceJson: Record<string, unknown>,
  isCubism4: boolean,
  allEntries: JSZip.JSZipObject[],
  baseDir: string
): {
  augmentedJson: Record<string, unknown>;
  injectedExpressionCount: number;
  injectedMotionCount: number;
} {
  if (!isCubism4) {
    return {
      augmentedJson: sourceJson,
      injectedExpressionCount: 0,
      injectedMotionCount: 0,
    };
  }

  const cloned = JSON.parse(JSON.stringify(sourceJson)) as Record<string, unknown>;
  const fileRefs =
    cloned.FileReferences &&
    typeof cloned.FileReferences === 'object' &&
    !Array.isArray(cloned.FileReferences)
      ? ({ ...(cloned.FileReferences as Record<string, unknown>) })
      : {};
  cloned.FileReferences = fileRefs;

  const existingExpressions = Array.isArray(fileRefs.Expressions)
    ? [...(fileRefs.Expressions as Array<Record<string, unknown>>)]
    : [];
  const registeredExprPaths = new Set<string>();
  const registeredExprNames = new Set<string>();
  for (const item of existingExpressions) {
    if (!item || typeof item !== 'object') continue;
    const f = typeof item.File === 'string' ? item.File : '';
    if (f) {
      const fullNorm = normalizeZipPath(baseDir, safeDecodeUriPath(f)).toLowerCase();
      registeredExprPaths.add(fullNorm);
      registeredExprPaths.add(f.replace(/\\/g, '/').toLowerCase());
      const bn = fullNorm.split('/').pop();
      if (bn) registeredExprPaths.add(bn);
    }
    const n = typeof item.Name === 'string' ? item.Name.trim().toLowerCase() : '';
    if (n) registeredExprNames.add(n);
  }

  const existingMotionsRaw =
    fileRefs.Motions &&
    typeof fileRefs.Motions === 'object' &&
    !Array.isArray(fileRefs.Motions)
      ? (fileRefs.Motions as Record<string, unknown>)
      : {};
  const nextMotions: Record<string, Array<Record<string, unknown>>> = {};
  const registeredMotionPaths = new Set<string>();

  for (const [groupName, groupVal] of Object.entries(existingMotionsRaw)) {
    if (!Array.isArray(groupVal)) continue;
    const list = groupVal
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x) => ({ ...x }));
    nextMotions[groupName] = list;
    for (const item of list) {
      const f = typeof item.File === 'string' ? item.File : '';
      if (f) {
        const fullNorm = normalizeZipPath(baseDir, safeDecodeUriPath(f)).toLowerCase();
        registeredMotionPaths.add(fullNorm);
        registeredMotionPaths.add(f.replace(/\\/g, '/').toLowerCase());
        const bn = fullNorm.split('/').pop();
        if (bn) registeredMotionPaths.add(bn);
      }
    }
  }

  let injectedExpressionCount = 0;
  let injectedMotionCount = 0;

  const baseDirLower = baseDir.toLowerCase();
  for (const entry of allEntries) {
    const normPath = normalizeZipPath('', entry.name);
    if (isBackupDirectoryPath(normPath)) continue;
    const normLower = normPath.toLowerCase();
    if (baseDirLower && !normLower.startsWith(`${baseDirLower}/`)) {
      continue;
    }

    const baseName = normPath.split('/').pop() ?? normPath;
    const baseNameLower = baseName.toLowerCase();
    const relPath = toRelativeFromBaseDir(baseDir, normPath);

    if (normLower.endsWith('.exp3.json')) {
      if (
        registeredExprPaths.has(normLower) ||
        registeredExprPaths.has(relPath.toLowerCase()) ||
        registeredExprPaths.has(baseNameLower)
      ) {
        continue;
      }
      const rawDisplayName = baseName.replace(/\.exp3\.json$/i, '').trim() || `Expr_${existingExpressions.length + 1}`;
      let uniqueName = rawDisplayName;
      let suffix = 2;
      while (registeredExprNames.has(uniqueName.toLowerCase())) {
        uniqueName = `${rawDisplayName}_${suffix}`;
        suffix += 1;
      }
      registeredExprNames.add(uniqueName.toLowerCase());
      registeredExprPaths.add(normLower);
      registeredExprPaths.add(baseNameLower);
      existingExpressions.push({
        Name: uniqueName,
        File: relPath,
      });
      injectedExpressionCount += 1;
    } else if (normLower.endsWith('.motion3.json')) {
      if (
        registeredMotionPaths.has(normLower) ||
        registeredMotionPaths.has(relPath.toLowerCase()) ||
        registeredMotionPaths.has(baseNameLower)
      ) {
        continue;
      }
      registeredMotionPaths.add(normLower);
      registeredMotionPaths.add(baseNameLower);
      const groupName = /idle/i.test(baseName) ? 'Idle' : 'Motion';
      if (!nextMotions[groupName]) {
        nextMotions[groupName] = [];
      }
      nextMotions[groupName].push({ File: relPath });
      injectedMotionCount += 1;
    }
  }

  if (existingExpressions.length > 0) {
    fileRefs.Expressions = existingExpressions;
  }
  if (Object.keys(nextMotions).length > 0) {
    fileRefs.Motions = nextMotions;
  }

  // Ensure standard EyeBlink and LipSync parameter Groups exist for natural blinking & lip-sync
  const existingGroups = Array.isArray(cloned.Groups)
    ? [...(cloned.Groups as Array<Record<string, unknown>>)]
    : [];
  const hasEyeBlink = existingGroups.some(
    (g) => g && typeof g === 'object' && String(g.Name ?? '').toLowerCase() === 'eyeblink'
  );
  const hasLipSync = existingGroups.some(
    (g) => g && typeof g === 'object' && String(g.Name ?? '').toLowerCase() === 'lipsync'
  );
  if (!hasEyeBlink) {
    existingGroups.push({
      Target: 'Parameter',
      Name: 'EyeBlink',
      Ids: ['ParamEyeLOpen', 'ParamEyeROpen'],
    });
  }
  if (!hasLipSync) {
    existingGroups.push({
      Target: 'Parameter',
      Name: 'LipSync',
      Ids: ['ParamMouthOpenY'],
    });
  }
  cloned.Groups = existingGroups;

  return {
    augmentedJson: cloned,
    injectedExpressionCount,
    injectedMotionCount,
  };
}

export interface ValidatedLive2dZipInfo {
  isCubism4: boolean;
  modelFileName: string;
  entryPath: string;
  textureCount: number;
  moc3Version: number | null;
  generationLabel: string;
  isCubism5: boolean;
  compatibilityWarning?: string;
  hasVtubeConfig: boolean;
  injectedExpressionCount: number;
  injectedMotionCount: number;
  candidateEntries: ZipModelEntryCandidate[];
}

function filterArchiveEntries(zip: JSZip): JSZip.JSZipObject[] {
  return Object.values(zip.files).filter(
    (entry) =>
      !entry.dir &&
      !entry.name.includes('__MACOSX/') &&
      !entry.name.split('/').pop()?.startsWith('.')
  );
}

async function readCandidateMoc3Info(
  candidate: DiscoveredZipModelEntry,
  entryMapExact: Map<string, JSZip.JSZipObject>,
  entryMapLower: Map<string, JSZip.JSZipObject>
): Promise<{
  mocEntry: JSZip.JSZipObject | undefined;
  moc3Info: Moc3VersionInfo;
  generationLabel: string;
}> {
  const slashIdx = candidate.normPath.lastIndexOf('/');
  const baseDir = slashIdx >= 0 ? candidate.normPath.slice(0, slashIdx) : '';
  const mocEntry = candidate.mocPath
    ? resolveZipEntryMatch(entryMapExact, entryMapLower, baseDir, candidate.mocPath)
    : undefined;

  if (!candidate.isCubism4) {
    return {
      mocEntry,
      moc3Info: {
        isValidMoc3: false,
        version: null,
        isCubism5: false,
        label: 'Cubism 2.1',
      },
      generationLabel: 'Cubism 2.1',
    };
  }

  if (!mocEntry) {
    return {
      mocEntry: undefined,
      moc3Info: {
        isValidMoc3: false,
        version: null,
        isCubism5: false,
        label: 'Cubism 4',
      },
      generationLabel: 'Cubism 4',
    };
  }

  const mocBytes = await mocEntry.async('uint8array');
  const moc3Info = inspectMoc3Version(mocBytes);
  return {
    mocEntry,
    moc3Info,
    generationLabel: moc3Info.label,
  };
}

/**
 * Validates a local Live2D .zip package BEFORE persisting it to IndexedDB:
 * - Smart-sniffs standard & non-standard model JSON entries (skipping backups)
 * - Leniently parses JSON (BOM, comments, trailing commas)
 * - Inspects binary `.moc3` header version (detecting Cubism 3~4 vs Cubism 5)
 * - Detects VTube Studio `.vtube.json` packages & stray `.exp3.json`/`.motion3.json`
 * - Returns all candidate model entries for multi-model archives
 */
export async function validateLive2dZipFile(
  zipBlob: Blob,
  preferredEntryPath?: string
): Promise<ValidatedLive2dZipInfo> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(zipBlob);
  } catch {
    throw new Error('压缩包损坏或不是有效的 .zip 文件，请重新打包后再试。');
  }

  const allEntries = filterArchiveEntries(zip);
  const candidates = await discoverZipModelCandidates(allEntries);
  if (candidates.length === 0) {
    throw new Error(
      '压缩包中未找到有效的 Live2D 模型配置（支持 .model3.json、.model.json 以及含 FileReferences.Moc 或 model:.moc 的 index.json）。'
    );
  }

  const entryMapExact = new Map<string, JSZip.JSZipObject>();
  const entryMapLower = new Map<string, JSZip.JSZipObject>();
  for (const entry of allEntries) {
    const norm = normalizeZipPath('', entry.name);
    entryMapExact.set(norm, entry);
    entryMapLower.set(norm.toLowerCase(), entry);
  }

  const preferredNorm = preferredEntryPath
    ? normalizeZipPath('', preferredEntryPath).toLowerCase()
    : '';
  const selected =
    (preferredNorm
      ? candidates.find((c) => c.normPath.toLowerCase() === preferredNorm)
      : undefined) ?? candidates[0];

  const slashIdx = selected.normPath.lastIndexOf('/');
  const baseDir = slashIdx >= 0 ? selected.normPath.slice(0, slashIdx) : '';

  const selectedMoc = await readCandidateMoc3Info(selected, entryMapExact, entryMapLower);
  if (!selected.mocPath || !selectedMoc.mocEntry) {
    throw new Error(
      `压缩包缺少核心模型文件（${selected.mocPath || (selected.isCubism4 ? '.moc3' : '.moc')}），请确认已打包完整模型目录。`
    );
  }

  const matchedTextures = selected.texturePaths.filter((t) =>
    Boolean(resolveZipEntryMatch(entryMapExact, entryMapLower, baseDir, t))
  );
  if (selected.texturePaths.length === 0 || matchedTextures.length === 0) {
    throw new Error('压缩包中缺少模型所需的贴图文件（.png / .jpg / .webp），无法正常渲染。');
  }

  const candidateEntries: ZipModelEntryCandidate[] = [];
  for (const c of candidates) {
    const info =
      c.normPath === selected.normPath
        ? selectedMoc
        : await readCandidateMoc3Info(c, entryMapExact, entryMapLower);
    candidateEntries.push({
      entryPath: c.normPath,
      fileName: c.fileName,
      isCubism4: c.isCubism4,
      moc3Version: info.moc3Info.version,
      generationLabel: info.generationLabel,
      isCubism5: info.moc3Info.isCubism5,
    });
  }

  const hasVtubeConfig = allEntries.some((entry) =>
    entry.name.toLowerCase().endsWith('.vtube.json')
  );
  const { injectedExpressionCount, injectedMotionCount } = augmentCubismModelJson(
    selected.json,
    selected.isCubism4,
    allEntries,
    baseDir
  );

  const isCubism5 = selectedMoc.moc3Info.isCubism5;
  return {
    isCubism4: selected.isCubism4,
    modelFileName: selected.fileName,
    entryPath: selected.normPath,
    textureCount: matchedTextures.length,
    moc3Version: selectedMoc.moc3Info.version,
    generationLabel: selectedMoc.generationLabel,
    isCubism5,
    compatibilityWarning: isCubism5
      ? buildCubism5CompatibilityWarning(selectedMoc.moc3Info.version)
      : undefined,
    hasVtubeConfig,
    injectedExpressionCount,
    injectedMotionCount,
    candidateEntries,
  };
}

/**
 * Unpacks a local Live2D .zip archive fully offline in browser memory via JSZip.
 * - Supports content-sniffed entry JSONs & explicit `preferredEntryPath` selection
 * - Auto-injects stray VTube Studio `.exp3.json` / `.motion3.json` and missing EyeBlink/LipSync Groups
 * - Converts every asset (.moc/.moc3, textures, physics, pose, motions, expressions, cdi3, userdata3)
 *   to Blob URLs and rewrites relative paths inside the model JSON.
 */
export async function unpackLive2dZipToObjectUrls(
  zipBlob: Blob,
  preferredEntryPath?: string
): Promise<UnpackedLive2dZip> {
  const zip = await JSZip.loadAsync(zipBlob);
  const allEntries = filterArchiveEntries(zip);
  const candidates = await discoverZipModelCandidates(allEntries);
  if (candidates.length === 0) {
    throw new Error('压缩包中未找到有效的 Live2D 模型配置文件。');
  }

  const preferredNorm = preferredEntryPath
    ? normalizeZipPath('', preferredEntryPath).toLowerCase()
    : '';
  const selected =
    (preferredNorm
      ? candidates.find((c) => c.normPath.toLowerCase() === preferredNorm)
      : undefined) ?? candidates[0];

  const modelEntry = selected.entry;
  const slashIdx = selected.normPath.lastIndexOf('/');
  const baseDir = slashIdx >= 0 ? selected.normPath.slice(0, slashIdx) : '';

  const entryMapExact = new Map<string, JSZip.JSZipObject>();
  const entryMapLower = new Map<string, JSZip.JSZipObject>();
  for (const entry of allEntries) {
    const norm = normalizeZipPath('', entry.name);
    entryMapExact.set(norm, entry);
    entryMapLower.set(norm.toLowerCase(), entry);
  }
  const mocCheck = await readCandidateMoc3Info(selected, entryMapExact, entryMapLower);

  const blobUrlsByPath = new Map<string, string>();
  const blobUrlsByLowerPath = new Map<string, string>();
  const createdUrls: string[] = [];

  try {
    for (const entry of allEntries) {
      if (entry.name === modelEntry.name) continue;
      const bytes = await entry.async('arraybuffer');
      const url = URL.createObjectURL(
        new Blob([bytes], { type: guessMimeType(entry.name) })
      );
      createdUrls.push(url);
      const norm = normalizeZipPath('', entry.name);
      blobUrlsByPath.set(norm, url);
      blobUrlsByLowerPath.set(norm.toLowerCase(), url);
    }

    const resolveAssetUrl = (relPath: string): string => {
      if (!relPath || /^(https?:|blob:|data:)/i.test(relPath)) return relPath;
      const matched = resolveZipEntryMatch(
        blobUrlsByPath,
        blobUrlsByLowerPath,
        baseDir,
        relPath
      );
      return matched ?? relPath;
    };

    const { augmentedJson, injectedExpressionCount, injectedMotionCount } =
      augmentCubismModelJson(
        selected.json,
        selected.isCubism4,
        allEntries,
        baseDir
      );

    const rewriteNode = (node: unknown, keyName?: string): unknown => {
      if (typeof node === 'string') {
        const lowerKey = (keyName ?? '').toLowerCase();
        const looksLikeAssetFile =
          /\.(moc3?|png|jpe?g|webp|json|mtn|mp3|wav|ogg)$/i.test(node) ||
          [
            'model',
            'moc',
            'physics',
            'pose',
            'file',
            'sound',
            'userdata',
            'displayinfo',
          ].includes(lowerKey);
        return looksLikeAssetFile ? resolveAssetUrl(node) : node;
      }
      if (Array.isArray(node)) {
        return node.map((item) => rewriteNode(item, keyName));
      }
      if (node && typeof node === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
          out[k] = rewriteNode(v, k);
        }
        return out;
      }
      return node;
    };

    const rewrittenJson = rewriteNode(augmentedJson) as Record<string, unknown>;
    const modelJsonBlob = new Blob([JSON.stringify(rewrittenJson)], {
      type: 'application/json',
    });
    const modelJsonUrl = URL.createObjectURL(modelJsonBlob);
    createdUrls.push(modelJsonUrl);

    const hasVtubeConfig = allEntries.some((entry) =>
      entry.name.toLowerCase().endsWith('.vtube.json')
    );

    return {
      modelJsonUrl,
      isCubism4: selected.isCubism4,
      entryPath: selected.normPath,
      moc3Version: mocCheck.moc3Info.version,
      generationLabel: mocCheck.generationLabel,
      isCubism5: mocCheck.moc3Info.isCubism5,
      hasVtubeConfig,
      injectedExpressionCount,
      injectedMotionCount,
      rewrittenJson,
      revokeAll: () => {
        for (const u of createdUrls) {
          URL.revokeObjectURL(u);
        }
      },
    };
  } catch (err) {
    for (const u of createdUrls) {
      URL.revokeObjectURL(u);
    }
    throw err;
  }
}

/**
 * Packs a user-selected local model folder (`webkitdirectory` FileList or File[])
 * into a standard in-memory `.zip` File so it flows seamlessly into validation & IndexedDB.
 */
export async function packFolderFilesToZipFile(
  filesInput: FileList | ReadonlyArray<File>
): Promise<File> {
  const files = Array.from(filesInput).filter((file) => {
    const rel =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
      file.name;
    if (!rel) return false;
    const baseName = rel.split('/').pop() ?? rel;
    if (rel.includes('__MACOSX/') || baseName.startsWith('.')) return false;
    return true;
  });

  if (files.length === 0) {
    throw new Error('所选文件夹中没有可用文件，请重新选择包含 Live2D 模型的目录。');
  }

  const zip = new JSZip();
  let folderName = '';
  for (const file of files) {
    const rel =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
      file.name;
    const cleanRel = rel.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!folderName && cleanRel.includes('/')) {
      folderName = cleanRel.split('/')[0];
    }
    const buf = await file.arrayBuffer();
    zip.file(cleanRel, buf);
  }

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'STORE',
  });
  const baseName = (folderName || 'live2d-model').replace(/\.zip$/i, '').slice(0, 60);
  return new File([zipBlob], `${baseName}.zip`, { type: 'application/zip' });
}

export function pickLive2dPatBubble(characterName: string): string {
  const pool = [
    `哎呀，别一直摸${characterName}的头啦，快回来刷题！`,
    `摸头加 buff 成功～下一题可不许踩坑哦！`,
    `（微微歪头）嗯？复习累了吗，再坚持 3 题就奖励你休息一下～`,
    `戳来戳去的，考点都记牢了吗？`,
    `收到你的摸头信号！连击保持住，冲呀！`,
  ];
  return pool[Math.floor(Math.random() * pool.length)];
}

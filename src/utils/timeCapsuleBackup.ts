import { useEffect, useState } from 'react';
import JSZip from 'jszip';
import type { QuestionBank } from '../types/quiz';
import {
  BUILTIN_BANK_ID,
  isBuiltinBankId,
  loadBankStore,
  saveBankStore,
  type BankStoreState,
} from './storage';
import {
  QUESTION_NOTES_STORAGE_KEY,
  mergeQuestionNotes,
  sanitizeQuestionNotesMap,
} from './questionNotesStore';
import {
  exportAllIndexedDbMedia,
  replaceAllIndexedDbMedia,
  type IndexedDbMediaSnapshot,
  type StoredAvatarGalleryItem,
  type StoredGlbModelRecord,
  type StoredLive2dZipRecord,
  type StoredPaperSpriteRecord,
} from './modelDb';

export const TIME_CAPSULE_APP_ID = 'med-quiz-time-capsule';
export const TIME_CAPSULE_VERSION = 2;
export const LAST_BACKUP_AT_KEY = 'med_quiz_last_backup_at_v1';
export const FIRST_SEEN_AT_KEY = 'med_quiz_first_seen_at_v1';
export const BACKUP_REMINDER_DAYS = 14;
export const TIME_CAPSULE_UPDATED_EVENT = 'med-quiz:time-capsule-updated';

const AI_CONFIG_KEY = 'medstats_ai_config_v1';
const GEMINI_MANUAL_API_KEY_STORAGE_KEY = 'gemini_manual_api_key_v1';
const BANKS_STORE_KEY = 'medstats_banks_v2';
const COMPANION_STORE_KEY = 'medstats_companion_store_v1';
const CUSTOM_LIVE2D_MODELS_KEY = 'live2d_custom_models_v1';
const TAVERN_STORE_KEY = 'med_quiz_tavern_v1';
const CASUAL_CHATS_KEY = 'medstats_casual_chats_v1';

const APP_STORAGE_PREFIXES = [
  'medstats_',
  'med_quiz_',
  'companion_',
  'avatar_',
  'live2d_',
  'ai_tutor_',
  'show_',
  'paper2d_',
  'gemini_',
];

export interface TimeCapsuleMediaCounts {
  glbModels: number;
  live2dZips: number;
  paperSprites: number;
  avatarGallery: number;
}

export interface TimeCapsuleMeta {
  customBankCount: number;
  totalQuestionCount: number;
  notesCount: number;
  characterCount: number;
  bondCount: number;
  live2dModelCount: number;
  lorebookCount?: number;
  tavernPersonaSet?: boolean;
  casualChatThreads?: number;
  mediaCounts: TimeCapsuleMediaCounts;
}

export interface TimeCapsulePackage {
  app: typeof TIME_CAPSULE_APP_ID;
  version: number;
  exportedAt: string;
  exportedAtMs: number;
  includesMedia: boolean;
  includesApiKeys: boolean;
  meta: TimeCapsuleMeta;
  localStorage: Record<string, string>;
}

export interface ZipMediaManifest {
  version: 1;
  glbModels: Array<{
    characterId: string;
    fileName: string;
    sizeBytes: number;
    updatedAt: number;
    mimeType: string;
    zipPath: string;
  }>;
  live2dZips: Array<{
    characterId: string;
    fileName: string;
    sizeBytes: number;
    updatedAt: number;
    mimeType: string;
    zipPath: string;
  }>;
  paperSprites: Array<{
    spriteKey: string;
    characterId: string;
    variant: 'normal' | 'chibi';
    state?: StoredPaperSpriteRecord['state'];
    tolerance: number;
    skipMatting?: boolean;
    isAnimated?: boolean;
    sourceType: 'genai' | 'upload';
    modelUsed?: string;
    fileName?: string;
    sizeBytes: number;
    updatedAt: number;
    processedPath: string;
    processedMime: string;
    sourcePath?: string;
    sourceMime?: string;
  }>;
  avatarGalleryCount: number;
}

export interface InspectedCapsuleBackup {
  fileName: string;
  fileSizeBytes: number;
  isZip: boolean;
  capsule: TimeCapsulePackage;
  mediaSnapshot?: IndexedDbMediaSnapshot;
}

export interface MergeRestoreSummary {
  addedBanksCount: number;
  skippedDuplicateBanksCount: number;
  addedNotesCount: number;
  mergedNotesCount: number;
}

export function isTimeCapsuleAppStorageKey(key: string): boolean {
  if (!key) return false;
  return APP_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function getLastBackupAt(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_BACKUP_AT_KEY);
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

export function recordBackupCompletedNow(nowMs = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_BACKUP_AT_KEY, String(nowMs));
    window.dispatchEvent(new CustomEvent(TIME_CAPSULE_UPDATED_EVENT));
  } catch {
    // Ignore storage failures
  }
}

export function getOrInitFirstSeenAt(nowMs = Date.now()): number {
  if (typeof window === 'undefined') return nowMs;
  try {
    const raw = window.localStorage.getItem(FIRST_SEEN_AT_KEY);
    const num = raw ? Number(raw) : NaN;
    if (Number.isFinite(num) && num > 0) return num;
    window.localStorage.setItem(FIRST_SEEN_AT_KEY, String(nowMs));
    return nowMs;
  } catch {
    return nowMs;
  }
}

export function isBackupOverdue(nowMs = Date.now()): boolean {
  const thresholdMs = BACKUP_REMINDER_DAYS * 86_400_000;
  const last = getLastBackupAt();
  if (last !== null) {
    return nowMs - last > thresholdMs;
  }
  const firstSeen = getOrInitFirstSeenAt(nowMs);
  return nowMs - firstSeen > thresholdMs;
}

export function formatLastBackupSummary(
  lastBackupAt: number | null,
  nowMs = Date.now()
): string {
  if (!lastBackupAt) {
    return '尚未备份过';
  }
  const diffMs = Math.max(0, nowMs - lastBackupAt);
  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 2) return '刚刚';
  if (diffMinutes < 60) return `${diffMinutes} 分钟前`;
  const diffHours = Math.floor(diffMs / 3_600_000);
  if (diffHours < 24) return `${diffHours} 小时前`;
  const diffDays = Math.floor(diffMs / 86_400_000);
  return `${diffDays} 天前`;
}

export function useTimeCapsuleStatus(): {
  lastBackupAt: number | null;
  isOverdue: boolean;
} {
  const [status, setStatus] = useState(() => ({
    lastBackupAt: getLastBackupAt(),
    isOverdue: isBackupOverdue(),
  }));

  useEffect(() => {
    const sync = () => {
      setStatus({
        lastBackupAt: getLastBackupAt(),
        isOverdue: isBackupOverdue(),
      });
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === LAST_BACKUP_AT_KEY) {
        sync();
      }
    };
    window.addEventListener(TIME_CAPSULE_UPDATED_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(TIME_CAPSULE_UPDATED_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return status;
}

/**
 * Reads all app-scoped keys from a Storage-like source and applies privacy redaction when includeApiKeys=false.
 */
export function collectAppLocalStorageSnapshot(options: {
  storage?: Pick<Storage, 'length' | 'key' | 'getItem'>;
  includeApiKeys: boolean;
}): {
  entries: Record<string, string>;
  hasNonEmptyApiKey: boolean;
} {
  const store =
    options.storage ??
    (typeof window !== 'undefined' ? window.localStorage : undefined);
  const entries: Record<string, string> = {};
  let hasNonEmptyApiKey = false;

  if (!store) {
    return { entries, hasNonEmptyApiKey };
  }

  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i);
    if (!key || !isTimeCapsuleAppStorageKey(key)) continue;
    const rawVal = store.getItem(key);
    if (rawVal === null) continue;

    if (key === GEMINI_MANUAL_API_KEY_STORAGE_KEY) {
      if (rawVal.trim().length > 0) {
        hasNonEmptyApiKey = true;
      }
      if (!options.includeApiKeys) {
        continue;
      }
    }

    if (key === AI_CONFIG_KEY) {
      try {
        const parsed = JSON.parse(rawVal) as Record<string, unknown>;
        const rawApiKey =
          typeof parsed.customApiKey === 'string'
            ? parsed.customApiKey.trim()
            : '';
        const rawGeminiKey =
          typeof parsed.geminiApiKey === 'string'
            ? parsed.geminiApiKey.trim()
            : '';
        if (rawApiKey.length > 0 || rawGeminiKey.length > 0) {
          hasNonEmptyApiKey = true;
        }
        if (!options.includeApiKeys) {
          entries[key] = JSON.stringify({
            ...parsed,
            customApiKey: '',
            geminiApiKey: '',
            sessionOnlyKey: false,
          });
          continue;
        }
      } catch {
        if (!options.includeApiKeys) {
          continue;
        }
      }
    }

    entries[key] = rawVal;
  }

  return { entries, hasNonEmptyApiKey };
}

export function computeCapsuleMeta(
  entries: Record<string, string>,
  mediaCounts: TimeCapsuleMediaCounts = {
    glbModels: 0,
    live2dZips: 0,
    paperSprites: 0,
    avatarGallery: 0,
  }
): TimeCapsuleMeta {
  let customBankCount = 0;
  let totalQuestionCount = 0;
  let notesCount = 0;
  let characterCount = 0;
  let bondCount = 0;
  let live2dModelCount = 0;

  // Custom banks + question count
  const banksRaw = entries[BANKS_STORE_KEY];
  if (banksRaw) {
    try {
      const parsed = JSON.parse(banksRaw) as Partial<BankStoreState>;
      const list = Array.isArray(parsed.banks) ? parsed.banks : [];
      for (const b of list) {
        if (!b || typeof b !== 'object') continue;
        if (isBuiltinBankId(String(b.id ?? '')) || b.isBuiltin) continue;
        customBankCount += 1;
        if (Array.isArray(b.questions)) {
          totalQuestionCount += b.questions.length;
        }
      }
    } catch {
      // Ignore malformed banks JSON
    }
  }

  // Personal notes count
  const notesRaw = entries[QUESTION_NOTES_STORAGE_KEY];
  if (notesRaw) {
    try {
      notesCount = Object.keys(
        sanitizeQuestionNotesMap(JSON.parse(notesRaw))
      ).length;
    } catch {
      notesCount = 0;
    }
  }

  // Companion characters & bonds
  const companionRaw = entries[COMPANION_STORE_KEY];
  if (companionRaw) {
    try {
      const parsed = JSON.parse(companionRaw) as {
        characters?: unknown[];
        bondsByCharId?: Record<string, unknown>;
      };
      if (Array.isArray(parsed.characters)) {
        characterCount = parsed.characters.length;
      }
      if (parsed.bondsByCharId && typeof parsed.bondsByCharId === 'object') {
        bondCount = Object.keys(parsed.bondsByCharId).length;
      }
    } catch {
      // Ignore
    }
  }

  // Custom Live2D library count
  const l2dRaw = entries[CUSTOM_LIVE2D_MODELS_KEY];
  if (l2dRaw) {
    try {
      const parsed = JSON.parse(l2dRaw);
      if (Array.isArray(parsed)) {
        live2dModelCount = parsed.length;
      }
    } catch {
      // Ignore
    }
  }

  // Tavern persona & lorebook count
  let lorebookCount = 0;
  let tavernPersonaSet = false;
  const tavernRaw = entries[TAVERN_STORE_KEY];
  if (tavernRaw) {
    try {
      const parsed = JSON.parse(tavernRaw) as {
        lorebook?: unknown[];
        userPersona?: { callMe?: string; bio?: string };
      };
      if (Array.isArray(parsed.lorebook)) {
        lorebookCount = parsed.lorebook.length;
      }
      if (
        parsed.userPersona &&
        ((typeof parsed.userPersona.callMe === 'string' &&
          parsed.userPersona.callMe.trim().length > 0) ||
          (typeof parsed.userPersona.bio === 'string' &&
            parsed.userPersona.bio.trim().length > 0))
      ) {
        tavernPersonaSet = true;
      }
    } catch {
      // Ignore
    }
  }

  // Casual chat threads count
  let casualChatThreads = 0;
  const casualRaw = entries[CASUAL_CHATS_KEY];
  if (casualRaw) {
    try {
      const parsed = JSON.parse(casualRaw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        casualChatThreads = Object.values(parsed).filter(
          (v) => Array.isArray(v) && v.length > 0
        ).length;
      }
    } catch {
      // Ignore
    }
  }

  return {
    customBankCount,
    totalQuestionCount,
    notesCount,
    characterCount,
    bondCount,
    live2dModelCount,
    lorebookCount,
    tavernPersonaSet,
    casualChatThreads,
    mediaCounts,
  };
}

export function buildTimeCapsulePackage(options: {
  entries: Record<string, string>;
  hasNonEmptyApiKey: boolean;
  includeApiKeys: boolean;
  includesMedia: boolean;
  mediaCounts?: TimeCapsuleMediaCounts;
  nowMs?: number;
}): TimeCapsulePackage {
  const nowMs = options.nowMs ?? Date.now();
  const mediaCounts: TimeCapsuleMediaCounts = options.mediaCounts ?? {
    glbModels: 0,
    live2dZips: 0,
    paperSprites: 0,
    avatarGallery: 0,
  };
  return {
    app: TIME_CAPSULE_APP_ID,
    version: TIME_CAPSULE_VERSION,
    exportedAt: new Date(nowMs).toISOString(),
    exportedAtMs: nowMs,
    includesMedia: options.includesMedia,
    includesApiKeys: Boolean(options.includeApiKeys && options.hasNonEmptyApiKey),
    meta: computeCapsuleMeta(options.entries, mediaCounts),
    localStorage: options.entries,
  };
}

function formatDateTag(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function sanitizeArchiveSegment(input: string, fallback: string): string {
  const cleaned = input.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned.slice(0, 48) || fallback;
}

export async function exportLightweightCapsuleJson(
  includeApiKeys: boolean
): Promise<{ fileName: string; capsule: TimeCapsulePackage }> {
  const nowMs = Date.now();
  const { entries, hasNonEmptyApiKey } = collectAppLocalStorageSnapshot({
    includeApiKeys,
  });
  const capsule = buildTimeCapsulePackage({
    entries,
    hasNonEmptyApiKey,
    includeApiKeys,
    includesMedia: false,
    nowMs,
  });

  const jsonBlob = new Blob([JSON.stringify(capsule, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const fileName = `医考精练_轻量备份_${formatDateTag(nowMs)}.json`;
  triggerBrowserDownload(jsonBlob, fileName);
  recordBackupCompletedNow(nowMs);
  return { fileName, capsule };
}

export async function exportFullCapsuleZip(
  includeApiKeys: boolean
): Promise<{ fileName: string; capsule: TimeCapsulePackage }> {
  const nowMs = Date.now();
  const media = await exportAllIndexedDbMedia();
  const mediaCounts: TimeCapsuleMediaCounts = {
    glbModels: media.glbModels.length,
    live2dZips: media.live2dZips.length,
    paperSprites: media.paperSprites.length,
    avatarGallery: media.avatarGallery.length,
  };

  const { entries, hasNonEmptyApiKey } = collectAppLocalStorageSnapshot({
    includeApiKeys,
  });
  const capsule = buildTimeCapsulePackage({
    entries,
    hasNonEmptyApiKey,
    includeApiKeys,
    includesMedia: true,
    mediaCounts,
    nowMs,
  });

  const zip = new JSZip();
  zip.file('capsule.json', JSON.stringify(capsule, null, 2));

  const manifest: ZipMediaManifest = {
    version: 1,
    glbModels: [],
    live2dZips: [],
    paperSprites: [],
    avatarGalleryCount: media.avatarGallery.length,
  };

  media.glbModels.forEach((rec, idx) => {
    const safeName = sanitizeArchiveSegment(rec.fileName, 'model.glb');
    const zipPath = `media/glb/${idx}_${safeName}`;
    zip.file(zipPath, rec.blob);
    manifest.glbModels.push({
      characterId: rec.characterId,
      fileName: rec.fileName,
      sizeBytes: rec.sizeBytes,
      updatedAt: rec.updatedAt,
      mimeType: rec.blob.type || 'model/gltf-binary',
      zipPath,
    });
  });

  media.live2dZips.forEach((rec, idx) => {
    const safeName = sanitizeArchiveSegment(rec.fileName, 'live2d.zip');
    const zipPath = `media/live2d/${idx}_${safeName}`;
    zip.file(zipPath, rec.blob);
    manifest.live2dZips.push({
      characterId: rec.characterId,
      fileName: rec.fileName,
      sizeBytes: rec.sizeBytes,
      updatedAt: rec.updatedAt,
      mimeType: rec.blob.type || 'application/zip',
      zipPath,
    });
  });

  media.paperSprites.forEach((rec, idx) => {
    const safeKey = sanitizeArchiveSegment(rec.spriteKey, `sprite_${idx}`);
    const processedPath = `media/sprites/${idx}_${safeKey}_processed.bin`;
    zip.file(processedPath, rec.processedBlob);

    let sourcePath: string | undefined;
    if (rec.sourceBlob && rec.sourceBlob.size > 0) {
      sourcePath = `media/sprites/${idx}_${safeKey}_source.bin`;
      zip.file(sourcePath, rec.sourceBlob);
    }

    manifest.paperSprites.push({
      spriteKey: rec.spriteKey,
      characterId: rec.characterId,
      variant: rec.variant,
      state: rec.state,
      tolerance: rec.tolerance,
      skipMatting: rec.skipMatting,
      isAnimated: rec.isAnimated,
      sourceType: rec.sourceType,
      modelUsed: rec.modelUsed,
      fileName: rec.fileName,
      sizeBytes: rec.sizeBytes,
      updatedAt: rec.updatedAt,
      processedPath,
      processedMime: rec.processedBlob.type || 'image/png',
      ...(sourcePath
        ? {
            sourcePath,
            sourceMime: rec.sourceBlob.type || 'image/png',
          }
        : {}),
    });
  });

  zip.file('media/manifest.json', JSON.stringify(manifest));
  if (media.avatarGallery.length > 0) {
    zip.file('media/avatar_gallery.json', JSON.stringify(media.avatarGallery));
  }

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const fileName = `医考精练_全站备份_${formatDateTag(nowMs)}.zip`;
  triggerBrowserDownload(zipBlob, fileName);
  recordBackupCompletedNow(nowMs);
  return { fileName, capsule };
}

export function parseCapsuleJsonPayload(
  rawText: string,
  mediaCountsOverride?: TimeCapsuleMediaCounts
): TimeCapsulePackage {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('备份文件不是有效的 JSON 格式，无法解析。');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('备份文件结构无效。');
  }
  const rec = parsed as Partial<TimeCapsulePackage>;
  if (rec.app !== TIME_CAPSULE_APP_ID) {
    throw new Error(
      '该文件不是「医考精练」全站时光胶囊备份包（若为单套题库 JSON，请在题库管理页使用“导入 JSON 备份”）。'
    );
  }
  if (
    !rec.localStorage ||
    typeof rec.localStorage !== 'object' ||
    Array.isArray(rec.localStorage)
  ) {
    throw new Error('备份文件缺少核心本地数据载荷。');
  }

  const cleanEntries: Record<string, string> = {};
  for (const [k, v] of Object.entries(rec.localStorage)) {
    if (isTimeCapsuleAppStorageKey(k) && typeof v === 'string') {
      cleanEntries[k] = v;
    }
  }

  const aiRaw = cleanEntries[AI_CONFIG_KEY];
  const rawManualGeminiKey = (
    cleanEntries[GEMINI_MANUAL_API_KEY_STORAGE_KEY] ?? ''
  ).trim();
  let hasApiKey = Boolean(rec.includesApiKeys) || rawManualGeminiKey.length > 0;
  if (aiRaw) {
    try {
      const aiObj = JSON.parse(aiRaw) as {
        customApiKey?: unknown;
        geminiApiKey?: unknown;
      };
      const hasCustom =
        typeof aiObj.customApiKey === 'string' &&
        aiObj.customApiKey.trim().length > 0;
      const hasEmbeddedGemini =
        typeof aiObj.geminiApiKey === 'string' &&
        aiObj.geminiApiKey.trim().length > 0;
      hasApiKey = hasCustom || hasEmbeddedGemini || rawManualGeminiKey.length > 0;
    } catch {
      hasApiKey = rawManualGeminiKey.length > 0;
    }
  }

  const exportedAtMs =
    typeof rec.exportedAtMs === 'number' && Number.isFinite(rec.exportedAtMs)
      ? rec.exportedAtMs
      : rec.exportedAt
      ? Date.parse(rec.exportedAt) || Date.now()
      : Date.now();

  const mediaCounts = mediaCountsOverride ??
    rec.meta?.mediaCounts ?? {
      glbModels: 0,
      live2dZips: 0,
      paperSprites: 0,
      avatarGallery: 0,
    };

  return {
    app: TIME_CAPSULE_APP_ID,
    version: typeof rec.version === 'number' ? rec.version : TIME_CAPSULE_VERSION,
    exportedAt:
      typeof rec.exportedAt === 'string'
        ? rec.exportedAt
        : new Date(exportedAtMs).toISOString(),
    exportedAtMs,
    includesMedia: Boolean(
      rec.includesMedia ||
        mediaCounts.glbModels +
          mediaCounts.live2dZips +
          mediaCounts.paperSprites +
          mediaCounts.avatarGallery >
          0
    ),
    includesApiKeys: hasApiKey,
    meta: computeCapsuleMeta(cleanEntries, mediaCounts),
    localStorage: cleanEntries,
  };
}

export async function inspectCapsuleBackupFile(
  file: File
): Promise<InspectedCapsuleBackup> {
  const lower = file.name.toLowerCase();
  const isZipByExt = lower.endsWith('.zip');
  const headerBytes = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const isZipByMagic =
    headerBytes.length >= 2 && headerBytes[0] === 0x50 && headerBytes[1] === 0x4b;

  if (!isZipByExt && !isZipByMagic) {
    const rawText = await file.text();
    const capsule = parseCapsuleJsonPayload(rawText);
    return {
      fileName: file.name,
      fileSizeBytes: file.size,
      isZip: false,
      capsule,
    };
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new Error('ZIP 备份压缩包已损坏或格式不支持。');
  }

  const capsuleEntry = zip.file('capsule.json');
  if (!capsuleEntry) {
    throw new Error('ZIP 压缩包内缺少核心索引 capsule.json，无法识别。');
  }
  const capsuleText = await capsuleEntry.async('string');

  const manifestEntry = zip.file('media/manifest.json');
  let manifest: ZipMediaManifest | null = null;
  if (manifestEntry) {
    try {
      manifest = JSON.parse(
        await manifestEntry.async('string')
      ) as ZipMediaManifest;
    } catch {
      manifest = null;
    }
  }

  let avatarGallery: StoredAvatarGalleryItem[] = [];
  const avatarEntry = zip.file('media/avatar_gallery.json');
  if (avatarEntry) {
    try {
      const parsed = JSON.parse(await avatarEntry.async('string'));
      if (Array.isArray(parsed)) {
        avatarGallery = parsed as StoredAvatarGalleryItem[];
      }
    } catch {
      avatarGallery = [];
    }
  }

  const glbModels: StoredGlbModelRecord[] = [];
  const live2dZips: StoredLive2dZipRecord[] = [];
  const paperSprites: StoredPaperSpriteRecord[] = [];

  if (manifest) {
    for (const item of manifest.glbModels ?? []) {
      const entry = zip.file(item.zipPath);
      if (!entry) continue;
      const arr = await entry.async('uint8array');
      glbModels.push({
        characterId: item.characterId,
        fileName: item.fileName,
        sizeBytes: item.sizeBytes || arr.byteLength,
        updatedAt: item.updatedAt || Date.now(),
        blob: new Blob([arr.buffer as ArrayBuffer], {
          type: item.mimeType || 'model/gltf-binary',
        }),
      });
    }

    for (const item of manifest.live2dZips ?? []) {
      const entry = zip.file(item.zipPath);
      if (!entry) continue;
      const arr = await entry.async('uint8array');
      live2dZips.push({
        characterId: item.characterId,
        fileName: item.fileName,
        sizeBytes: item.sizeBytes || arr.byteLength,
        updatedAt: item.updatedAt || Date.now(),
        blob: new Blob([arr.buffer as ArrayBuffer], {
          type: item.mimeType || 'application/zip',
        }),
      });
    }

    for (const item of manifest.paperSprites ?? []) {
      const procEntry = zip.file(item.processedPath);
      if (!procEntry) continue;
      const procArr = await procEntry.async('uint8array');
      const processedBlob = new Blob([procArr.buffer as ArrayBuffer], {
        type: item.processedMime || 'image/png',
      });

      let sourceBlob = processedBlob;
      if (item.sourcePath) {
        const srcEntry = zip.file(item.sourcePath);
        if (srcEntry) {
          const srcArr = await srcEntry.async('uint8array');
          sourceBlob = new Blob([srcArr.buffer as ArrayBuffer], {
            type: item.sourceMime || 'image/png',
          });
        }
      }

      paperSprites.push({
        spriteKey: item.spriteKey,
        characterId: item.characterId,
        variant: item.variant,
        state: item.state,
        processedBlob,
        sourceBlob,
        tolerance: item.tolerance,
        skipMatting: item.skipMatting,
        isAnimated: item.isAnimated,
        sourceType: item.sourceType,
        modelUsed: item.modelUsed,
        fileName: item.fileName,
        sizeBytes: item.sizeBytes || processedBlob.size,
        updatedAt: item.updatedAt || Date.now(),
      });
    }
  }

  const mediaSnapshot: IndexedDbMediaSnapshot = {
    glbModels,
    live2dZips,
    paperSprites,
    avatarGallery,
  };

  const capsule = parseCapsuleJsonPayload(capsuleText, {
    glbModels: glbModels.length,
    live2dZips: live2dZips.length,
    paperSprites: paperSprites.length,
    avatarGallery: avatarGallery.length,
  });

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    isZip: true,
    capsule,
    mediaSnapshot,
  };
}

/**
 * Full-overwrite restore with atomic localStorage rollback on any failure.
 */
export async function restoreCapsuleFullOverwrite(
  inspected: InspectedCapsuleBackup,
  storageOverride?: Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>
): Promise<void> {
  const store =
    storageOverride ??
    (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store) {
    throw new Error('当前环境不可访问本地存储。');
  }

  // 1. Capture rollback snapshot of existing app keys
  const rollback: Record<string, string> = {};
  const existingAppKeys: string[] = [];
  for (let i = 0; i < store.length; i += 1) {
    const k = store.key(i);
    if (k && isTimeCapsuleAppStorageKey(k)) {
      existingAppKeys.push(k);
      const val = store.getItem(k);
      if (val !== null) rollback[k] = val;
    }
  }

  try {
    // 2. Replace app localStorage keys
    for (const oldKey of existingAppKeys) {
      store.removeItem(oldKey);
    }
    for (const [k, v] of Object.entries(inspected.capsule.localStorage)) {
      if (isTimeCapsuleAppStorageKey(k) && typeof v === 'string') {
        store.setItem(k, v);
      }
    }

    // 3. If ZIP backup contains IndexedDB media, restore IndexedDB stores
    if (inspected.isZip && inspected.mediaSnapshot && !storageOverride) {
      await replaceAllIndexedDbMedia(inspected.mediaSnapshot);
    }
  } catch (err) {
    // Rollback localStorage cleanly on failure
    for (let i = store.length - 1; i >= 0; i -= 1) {
      const k = store.key(i);
      if (k && isTimeCapsuleAppStorageKey(k)) {
        store.removeItem(k);
      }
    }
    for (const [k, v] of Object.entries(rollback)) {
      store.setItem(k, v);
    }
    throw err instanceof Error
      ? err
      : new Error('恢复失败，已自动回滚至恢复前状态。');
  }
}

function isSameBankContent(a: QuestionBank, b: QuestionBank): boolean {
  if (a.name.trim() !== b.name.trim()) return false;
  if (a.questions.length !== b.questions.length) return false;
  if (a.questions.length === 0) return true;
  return (
    a.questions[0]?.stem.trim() === b.questions[0]?.stem.trim() &&
    a.questions[a.questions.length - 1]?.stem.trim() ===
      b.questions[b.questions.length - 1]?.stem.trim()
  );
}

/**
 * Safely merges only custom question banks + personal question notes from the backup,
 * leaving current study progress, wrong books, preferences, and companion intimacy untouched.
 */
export function restoreCapsuleMergeBanksAndNotes(
  inspected: InspectedCapsuleBackup
): MergeRestoreSummary {
  const incomingEntries = inspected.capsule.localStorage;
  const currentStore = loadBankStore();
  const nextBanks = [...currentStore.banks];
  const usedIds = new Set(nextBanks.map((b) => b.id));
  const bankIdRemap: Record<string, string> = {};

  let addedBanksCount = 0;
  let skippedDuplicateBanksCount = 0;

  const incomingBanksRaw = incomingEntries[BANKS_STORE_KEY];
  if (incomingBanksRaw) {
    try {
      const parsed = JSON.parse(incomingBanksRaw) as Partial<BankStoreState>;
      const list = Array.isArray(parsed.banks) ? parsed.banks : [];
      for (const rawBank of list) {
        if (!rawBank || typeof rawBank !== 'object') continue;
        if (isBuiltinBankId(rawBank.id) || rawBank.isBuiltin) {
          const idStr = String(rawBank.id ?? BUILTIN_BANK_ID);
          bankIdRemap[idStr] = isBuiltinBankId(idStr) ? idStr : BUILTIN_BANK_ID;
          continue;
        }
        if (
          typeof rawBank.id !== 'string' ||
          typeof rawBank.name !== 'string' ||
          !Array.isArray(rawBank.chapters) ||
          !Array.isArray(rawBank.questions)
        ) {
          continue;
        }

        const candidate = rawBank as QuestionBank;
        const dup = nextBanks.find(
          (existing) => !existing.isBuiltin && isSameBankContent(existing, candidate)
        );
        if (dup) {
          bankIdRemap[candidate.id] = dup.id;
          skippedDuplicateBanksCount += 1;
          continue;
        }

        let targetId = candidate.id;
        if (usedIds.has(targetId)) {
          targetId = `bank-${Date.now().toString(36)}-${Math.random()
            .toString(36)
            .slice(2, 6)}`;
        }
        usedIds.add(targetId);
        bankIdRemap[candidate.id] = targetId;
        nextBanks.push({
          ...candidate,
          id: targetId,
          isBuiltin: false,
        });
        addedBanksCount += 1;
      }
    } catch {
      // Ignore malformed bank store
    }
  }

  if (addedBanksCount > 0) {
    saveBankStore({
      ...currentStore,
      banks: nextBanks,
    });
  }

  let addedNotesCount = 0;
  let mergedNotesCount = 0;
  const incomingNotesRaw = incomingEntries[QUESTION_NOTES_STORAGE_KEY];
  if (incomingNotesRaw) {
    try {
      const result = mergeQuestionNotes(JSON.parse(incomingNotesRaw), bankIdRemap);
      addedNotesCount = result.added;
      mergedNotesCount = result.merged;
    } catch {
      // Ignore malformed notes JSON
    }
  }

  return {
    addedBanksCount,
    skippedDuplicateBanksCount,
    addedNotesCount,
    mergedNotesCount,
  };
}

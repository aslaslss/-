import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import type { QuestionBank, QuestionType } from '../types/quiz';
import {
  bytesToBase64,
  compressTextToGzipBase64,
  formatFileSize,
  sanitizeSensitiveJsonForChat,
} from './chatRoomClient';
import { parseImportedBankJson } from './importUtils';
import { parseSillyTavernOrNativeJson } from './tavernStore';

export const DISMISSED_ANNOUNCEMENTS_STORAGE_KEY =
  'med_quiz_dismissed_announcements_v1';
export const HUB_ADMIN_SESSION_KEY = 'med_quiz_hub_admin_session_v1';

export const HUB_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const HUB_IMAGE_TARGET_MAX_BYTES = 600 * 1024; // 600 KB WebP target

export type HubStorageMode = 'github' | 'memory';
export type AnnouncementBadge = '置顶通知' | '新题库' | '考前资料' | '版本更新';
export type AnnouncementDisplayMode = 'modal' | 'banner';
export type AnnouncementStatus = 'active' | 'scheduled' | 'expired';

export type HubFileKind =
  | 'quiz_bank'
  | 'character_card'
  | 'image'
  | 'document'
  | 'spreadsheet'
  | 'text_file';

export const HUB_SUBJECT_OPTIONS = [
  '临床医学',
  '药学',
  '基础医学',
  '医学统计',
  '综合',
] as const;

export const HUB_BADGE_OPTIONS: AnnouncementBadge[] = [
  '置顶通知',
  '新题库',
  '考前资料',
  '版本更新',
];

export interface HubBankSampleQuestion {
  type: string;
  stem: string;
  chapterLabel?: string;
}

export interface HubFileSummaryMeta {
  bankName?: string;
  questionCount?: number;
  typeBreakdown?: Record<string, number>;
  sampleQuestions?: HubBankSampleQuestion[];
  characterName?: string;
  characterTitle?: string;
}

export interface AnnouncementAttachment {
  fileId: string;
  source: 'announcement' | 'repo';
  repoItemId?: string;
  fileName: string;
  fileKind: HubFileKind;
  mimeType: string;
  compressed: boolean;
  rawBytes: number;
  storedBytes: number;
  sha256?: string;
  summaryMeta?: HubFileSummaryMeta;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  content: string;
  badge: AnnouncementBadge;
  displayMode: AnnouncementDisplayMode;
  pinned: boolean;
  startAtMs: number;
  endAtMs: number | null;
  attachments: AnnouncementAttachment[];
  createdAtMs: number;
  updatedAtMs: number;
  status?: AnnouncementStatus;
}

export interface PublicRepoItem {
  id: string;
  fileId: string;
  title: string;
  description: string;
  subject: string;
  fileName: string;
  fileKind: HubFileKind;
  mimeType: string;
  compressed: boolean;
  rawBytes: number;
  storedBytes: number;
  sha256: string;
  uploaderName: string;
  uploaderClientId: string;
  featured: boolean;
  downloadCount: number;
  upvoterClientIds: string[];
  summaryMeta?: HubFileSummaryMeta;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PreparedHubUpload {
  fileName: string;
  fileKind: HubFileKind;
  mimeType: string;
  compressed: boolean;
  rawBytes: number;
  storedBytes: number;
  payloadBase64: string;
  summaryMeta?: HubFileSummaryMeta;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getSafeLocalStorage(custom?: StorageLike | null): StorageLike | null {
  if (custom !== undefined) return custom;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

function getSafeSessionStorage(custom?: StorageLike | null): StorageLike | null {
  if (custom !== undefined) return custom;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Ignore
  }
  return null;
}

export function loadDismissedAnnouncements(
  customStorage?: StorageLike | null
): Record<string, number> {
  const storage = getSafeLocalStorage(customStorage);
  if (!storage) return {};
  try {
    const raw = storage.getItem(DISMISSED_ANNOUNCEMENTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, number> = {};
    for (const [id, ts] of Object.entries(parsed as Record<string, unknown>)) {
      if (id && typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
        clean[id] = Math.floor(ts);
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function markAnnouncementDismissed(
  announcementId: string,
  updatedAtMs: number,
  customStorage?: StorageLike | null
): Record<string, number> {
  const prev = loadDismissedAnnouncements(customStorage);
  const next: Record<string, number> = {
    ...prev,
    [announcementId]: Math.max(prev[announcementId] ?? 0, Math.floor(updatedAtMs)),
  };
  const storage = getSafeLocalStorage(customStorage);
  if (storage) {
    try {
      storage.setItem(DISMISSED_ANNOUNCEMENTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}

export function isAnnouncementUnread(
  item: Pick<AnnouncementItem, 'id' | 'updatedAtMs'>,
  dismissedMap: Record<string, number>
): boolean {
  const dismissedAt = dismissedMap[item.id];
  if (typeof dismissedAt !== 'number') return true;
  return item.updatedAtMs > dismissedAt;
}

export function getUnreadAnnouncements(
  items: AnnouncementItem[],
  dismissedMap: Record<string, number>
): AnnouncementItem[] {
  return items.filter((item) => isAnnouncementUnread(item, dismissedMap));
}

export function loadHubAdminSessionPassword(
  customStorage?: StorageLike | null
): string {
  const storage = getSafeSessionStorage(customStorage);
  if (!storage) return '';
  try {
    return storage.getItem(HUB_ADMIN_SESSION_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveHubAdminSessionPassword(
  password: string,
  customStorage?: StorageLike | null
): void {
  const storage = getSafeSessionStorage(customStorage);
  if (!storage) return;
  try {
    if (password) {
      storage.setItem(HUB_ADMIN_SESSION_KEY, password);
    } else {
      storage.removeItem(HUB_ADMIN_SESSION_KEY);
    }
  } catch {
    // Ignore
  }
}

export function clearHubAdminSessionPassword(
  customStorage?: StorageLike | null
): void {
  const storage = getSafeSessionStorage(customStorage);
  if (!storage) return;
  try {
    storage.removeItem(HUB_ADMIN_SESSION_KEY);
  } catch {
    // Ignore
  }
}

const QUESTION_TYPE_SHORT_LABELS: Record<QuestionType, string> = {
  single: '单选',
  multiple: '多选',
  matching: '配伍',
  fill_blank: '填空',
  term: '名解',
  short: '简答',
  case: '综合',
};

export function getQuestionTypeShortLabel(type: string): string {
  return (
    QUESTION_TYPE_SHORT_LABELS[type as QuestionType] ??
    type
  );
}

export function buildBankSummaryMeta(bank: QuestionBank): HubFileSummaryMeta {
  const typeBreakdown: Record<string, number> = {};
  for (const q of bank.questions) {
    const t = q.type || 'single';
    typeBreakdown[t] = (typeBreakdown[t] ?? 0) + 1;
  }
  const sampleQuestions: HubBankSampleQuestion[] = bank.questions
    .slice(0, 3)
    .map((q) => ({
      type: q.type || 'single',
      stem: (q.stem ?? '').replace(/\s+/g, ' ').trim().slice(0, 180),
      chapterLabel: q.chapterLabel?.trim().slice(0, 40) || undefined,
    }))
    .filter((s) => Boolean(s.stem));

  return {
    bankName: bank.name.trim().slice(0, 100),
    questionCount: bank.questions.length,
    typeBreakdown,
    sampleQuestions,
  };
}

export function formatTypeBreakdownSummary(
  summaryMeta?: HubFileSummaryMeta
): string {
  if (!summaryMeta || !summaryMeta.questionCount) return '';
  const order: QuestionType[] = [
    'single',
    'multiple',
    'matching',
    'fill_blank',
    'term',
    'short',
    'case',
  ];
  const parts: string[] = [];
  if (summaryMeta.typeBreakdown) {
    for (const key of order) {
      const count = summaryMeta.typeBreakdown[key];
      if (count && count > 0) {
        parts.push(`${QUESTION_TYPE_SHORT_LABELS[key]}${count}`);
      }
    }
  }
  const head = `共 ${summaryMeta.questionCount} 题`;
  return parts.length > 0 ? `${head} · ${parts.join(' ')}` : head;
}

export function prepareLocalBankForHubUpload(
  bank: QuestionBank
): PreparedHubUpload {
  const exportPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    bank: {
      name: bank.name,
      description: bank.description,
      chapters: bank.chapters,
      questions: bank.questions,
    },
  };
  const sanitized = sanitizeSensitiveJsonForChat(exportPayload);
  const jsonText = JSON.stringify(sanitized);
  const { base64, rawBytes, storedBytes } = compressTextToGzipBase64(jsonText);
  if (rawBytes > HUB_MAX_FILE_BYTES || storedBytes > HUB_MAX_FILE_BYTES) {
    throw new Error(
      `题库体积 ${formatFileSize(rawBytes)} 超过单文件 5 MB 上限，请拆分题库后再分享。`
    );
  }
  const safeBase = bank.name
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
    .trim()
    .slice(0, 60) || '医学题库';
  return {
    fileName: `${safeBase}.json`,
    fileKind: 'quiz_bank',
    mimeType: 'application/json; charset=utf-8',
    compressed: true,
    rawBytes,
    storedBytes,
    payloadBase64: base64,
    summaryMeta: buildBankSummaryMeta(bank),
  };
}

const ALLOWED_LOCAL_EXTS = new Set([
  '.json',
  '.xlsx',
  '.csv',
  '.pdf',
  '.docx',
  '.txt',
  '.md',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

async function compressImageFileToWebp(
  file: File,
  maxBytes = HUB_IMAGE_TARGET_MAX_BYTES
): Promise<{ bytes: Uint8Array; fileName: string; mimeType: string }> {
  const rawBuffer = new Uint8Array(await file.arrayBuffer());
  if (
    typeof document === 'undefined' ||
    typeof createImageBitmap !== 'function'
  ) {
    if (rawBuffer.byteLength > HUB_MAX_FILE_BYTES) {
      throw new Error('图片体积超过 5 MB 上限，请压缩后再上传。');
    }
    return {
      bytes: rawBuffer,
      fileName: file.name,
      mimeType: file.type || 'image/webp',
    };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    let width = bitmap.width;
    let height = bitmap.height;
    const maxDim = 1800;
    if (width > maxDim || height > maxDim) {
      const ratio = Math.min(maxDim / width, maxDim / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { bytes: rawBuffer, fileName: file.name, mimeType: file.type || 'image/png' };
    }

    let bestBytes: Uint8Array = rawBuffer;
    let bestMime = file.type || 'image/png';
    let convertedWebp = false;

    const qualities = [0.84, 0.72, 0.6, 0.48];
    for (let scalePass = 0; scalePass < 2; scalePass += 1) {
      const scale = scalePass === 0 ? 1 : 0.72;
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const quality of qualities) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/webp', quality)
        );
        if (!blob) continue;
        const arr = new Uint8Array(await blob.arrayBuffer());
        if (!convertedWebp || arr.byteLength < bestBytes.byteLength) {
          bestBytes = arr;
          bestMime = 'image/webp';
          convertedWebp = true;
        }
        if (arr.byteLength <= maxBytes) {
          const webpName = file.name.replace(/\.[^.]+$/, '') + '.webp';
          return { bytes: arr, fileName: webpName, mimeType: 'image/webp' };
        }
      }
    }

    if (bestBytes.byteLength > HUB_MAX_FILE_BYTES) {
      throw new Error('图片压缩后仍超过 5 MB 上限，请缩小尺寸后再上传。');
    }
    const finalName = convertedWebp
      ? file.name.replace(/\.[^.]+$/, '') + '.webp'
      : file.name;
    return { bytes: bestBytes, fileName: finalName, mimeType: bestMime };
  } finally {
    bitmap?.close();
  }
}

export async function prepareFileForHubUpload(
  file: File
): Promise<PreparedHubUpload> {
  const safeName = file.name
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
    .trim()
    .slice(0, 120);
  const dotIdx = safeName.lastIndexOf('.');
  const ext = dotIdx > 0 ? safeName.slice(dotIdx).toLowerCase() : '';
  if (!ALLOWED_LOCAL_EXTS.has(ext)) {
    throw new Error(
      `不支持上传 ${ext || '该'} 格式文件，仅支持 .json、.xlsx、.csv、.pdf、.docx、.txt、.md 及常见图片格式。`
    );
  }

  // Image path -> WebP compression <= 600 KB
  if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
    const compressedImg = await compressImageFileToWebp(file);
    return {
      fileName: compressedImg.fileName.slice(0, 120),
      fileKind: 'image',
      mimeType: compressedImg.mimeType,
      compressed: false,
      rawBytes: compressedImg.bytes.byteLength,
      storedBytes: compressedImg.bytes.byteLength,
      payloadBase64: bytesToBase64(compressedImg.bytes),
    };
  }

  // Text / JSON / CSV path -> sanitize JSON & gzip compress
  if (ext === '.json' || ext === '.txt' || ext === '.md' || ext === '.csv') {
    const rawText = await file.text();
    const initialBytes = strToU8(rawText).byteLength;
    if (initialBytes > HUB_MAX_FILE_BYTES) {
      throw new Error(
        `文件体积 ${formatFileSize(initialBytes)} 超过单文件 5 MB 上限。`
      );
    }

    let finalText = rawText;
    let fileKind: HubFileKind = ext === '.csv' ? 'spreadsheet' : 'text_file';
    let summaryMeta: HubFileSummaryMeta | undefined;

    if (ext === '.json') {
      try {
        const parsed = JSON.parse(rawText);
        const sanitized = sanitizeSensitiveJsonForChat(parsed);
        finalText = JSON.stringify(sanitized);
      } catch {
        throw new Error('JSON 文件格式解析失败，请确认文件完整有效。');
      }

      try {
        const bank = parseImportedBankJson(finalText);
        if (bank && bank.questions.length > 0) {
          fileKind = 'quiz_bank';
          summaryMeta = buildBankSummaryMeta(bank);
        }
      } catch {
        // Not a quiz bank
      }

      if (fileKind === 'text_file') {
        try {
          const bundle = parseSillyTavernOrNativeJson(finalText);
          if (bundle?.card?.name) {
            fileKind = 'character_card';
            summaryMeta = {
              characterName: bundle.card.name.trim().slice(0, 60),
              characterTitle: (bundle.card.title ?? '').trim().slice(0, 80),
            };
          }
        } catch {
          // Regular json text file
        }
      }
    }

    const { base64, rawBytes, storedBytes } = compressTextToGzipBase64(finalText);
    if (storedBytes > HUB_MAX_FILE_BYTES) {
      throw new Error('压缩后文件仍超过 5 MB 上限，请拆分后上传。');
    }

    const mimeType =
      ext === '.json'
        ? 'application/json; charset=utf-8'
        : ext === '.md'
        ? 'text/markdown; charset=utf-8'
        : ext === '.csv'
        ? 'text/csv; charset=utf-8'
        : 'text/plain; charset=utf-8';

    return {
      fileName: safeName,
      fileKind,
      mimeType,
      compressed: true,
      rawBytes,
      storedBytes,
      payloadBase64: base64,
      summaryMeta,
    };
  }

  // Binary office / PDF documents (.xlsx, .pdf, .docx)
  const arr = new Uint8Array(await file.arrayBuffer());
  if (arr.byteLength === 0) {
    throw new Error('文件内容为空，请重新选择。');
  }
  if (arr.byteLength > HUB_MAX_FILE_BYTES) {
    throw new Error(
      `文件体积 ${formatFileSize(arr.byteLength)} 超过单文件 5 MB 上限。`
    );
  }
  // Gzip if it saves noticeable space and stays within limit
  const gz = gzipSync(arr, { level: 6 });
  const useGzip = gz.byteLength < arr.byteLength * 0.92;
  const payloadBytes = useGzip ? gz : arr;

  const mimeMap: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.xlsx':
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.docx':
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };

  return {
    fileName: safeName,
    fileKind: ext === '.xlsx' ? 'spreadsheet' : 'document',
    mimeType: mimeMap[ext] || file.type || 'application/octet-stream',
    compressed: useGzip,
    rawBytes: arr.byteLength,
    storedBytes: payloadBytes.byteLength,
    payloadBase64: bytesToBase64(payloadBytes),
  };
}

async function parseApiJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `请求失败（HTTP ${res.status}）`);
  }
  return data;
}

export async function verifyHubAdminPassword(password: string): Promise<{
  ok: true;
  storageMode: HubStorageMode;
  allowPublicUpload: boolean;
}> {
  const res = await fetch('/api/hub/admin/verify', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-password': password,
    },
    body: '{}',
  });
  return parseApiJson(res);
}

export async function fetchPublicAnnouncements(): Promise<{
  items: AnnouncementItem[];
  serverTimeMs: number;
  storageMode: HubStorageMode;
}> {
  const res = await fetch('/api/announcements', {
    method: 'GET',
    cache: 'no-store',
  });
  return parseApiJson(res);
}

export async function fetchAdminAnnouncements(password: string): Promise<{
  items: AnnouncementItem[];
  serverTimeMs: number;
  storageMode: HubStorageMode;
}> {
  const res = await fetch('/api/announcements/admin/list', {
    method: 'GET',
    cache: 'no-store',
    headers: {
      'x-admin-password': password,
    },
  });
  return parseApiJson(res);
}

export async function uploadAnnouncementAttachment(
  password: string,
  prepared: PreparedHubUpload
): Promise<{ attachment: AnnouncementAttachment; storageMode: HubStorageMode }> {
  const res = await fetch('/api/announcements/admin/files', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-password': password,
    },
    body: JSON.stringify(prepared),
  });
  return parseApiJson(res);
}

export interface UpsertAnnouncementPayload {
  title: string;
  content: string;
  badge: AnnouncementBadge;
  displayMode: AnnouncementDisplayMode;
  pinned: boolean;
  startAtMs: number;
  endAtMs: number | null;
  attachments: Array<{ fileId: string; source: 'announcement' | 'repo' }>;
}

export async function createAdminAnnouncement(
  password: string,
  payload: UpsertAnnouncementPayload
): Promise<{ item: AnnouncementItem; storageMode: HubStorageMode }> {
  const res = await fetch('/api/announcements/admin/items', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-password': password,
    },
    body: JSON.stringify(payload),
  });
  return parseApiJson(res);
}

export async function updateAdminAnnouncement(
  password: string,
  id: string,
  payload: UpsertAnnouncementPayload
): Promise<{ item: AnnouncementItem; storageMode: HubStorageMode }> {
  const res = await fetch(`/api/announcements/admin/items/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-password': password,
    },
    body: JSON.stringify(payload),
  });
  return parseApiJson(res);
}

export async function deleteAdminAnnouncement(
  password: string,
  id: string
): Promise<{ ok: true }> {
  const res = await fetch(`/api/announcements/admin/items/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      'x-admin-password': password,
    },
  });
  return parseApiJson(res);
}

export async function fetchPublicRepoItems(): Promise<{
  items: PublicRepoItem[];
  allowPublicUpload: boolean;
  storageMode: HubStorageMode;
  serverTimeMs: number;
}> {
  const res = await fetch('/api/repo/items', {
    method: 'GET',
    cache: 'no-store',
  });
  return parseApiJson(res);
}

export async function uploadPublicRepoItem(
  payload: PreparedHubUpload & {
    title: string;
    description: string;
    subject?: string;
    uploaderName: string;
    uploaderClientId: string;
  },
  adminPassword?: string
): Promise<{ item: PublicRepoItem; storageMode: HubStorageMode }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (adminPassword) {
    headers['x-admin-password'] = adminPassword;
  }
  const res = await fetch('/api/repo/items', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return parseApiJson(res);
}

export async function togglePublicRepoUpvote(
  itemId: string,
  clientId: string
): Promise<{ id: string; upvoteCount: number; upvoted: boolean }> {
  const res = await fetch(`/api/repo/items/${encodeURIComponent(itemId)}/upvote`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-client-id': clientId,
    },
    body: JSON.stringify({ clientId }),
  });
  return parseApiJson(res);
}

export async function deletePublicRepoItem(
  itemId: string,
  clientId: string,
  adminPassword?: string
): Promise<{ ok: true }> {
  const headers: Record<string, string> = {
    'x-client-id': clientId,
  };
  if (adminPassword) {
    headers['x-admin-password'] = adminPassword;
  }
  const res = await fetch(`/api/repo/items/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
    headers,
  });
  return parseApiJson(res);
}

export async function patchAdminRepoItem(
  password: string,
  itemId: string,
  patch: Partial<Pick<PublicRepoItem, 'featured' | 'title' | 'subject' | 'description'>>
): Promise<{ item: PublicRepoItem }> {
  const res = await fetch(`/api/repo/admin/items/${encodeURIComponent(itemId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-password': password,
    },
    body: JSON.stringify(patch),
  });
  return parseApiJson(res);
}

export async function updateAdminRepoSettings(
  password: string,
  allowPublicUpload: boolean
): Promise<{ ok: true; allowPublicUpload: boolean; storageMode: HubStorageMode }> {
  const res = await fetch('/api/repo/admin/settings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-password': password,
    },
    body: JSON.stringify({ allowPublicUpload }),
  });
  return parseApiJson(res);
}

export async function fetchHubFileBytes(
  source: 'announcement' | 'repo',
  fileId: string,
  compressedHint = false
): Promise<Uint8Array> {
  const url =
    source === 'announcement'
      ? `/api/announcements/files/${encodeURIComponent(fileId)}`
      : `/api/repo/files/${encodeURIComponent(fileId)}`;
  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) {
    let errText = `拉取文件失败（HTTP ${res.status}）`;
    try {
      const json = (await res.json()) as { error?: string };
      if (json.error) errText = json.error;
    } catch {
      // Ignore
    }
    throw new Error(errText);
  }
  const raw = new Uint8Array(await res.arrayBuffer());
  const isGzip =
    (res.headers.get('x-hub-compressed') ?? '').toLowerCase() === 'gzip' ||
    compressedHint;
  if (isGzip) {
    try {
      return gunzipSync(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

export async function fetchHubFileText(
  source: 'announcement' | 'repo',
  fileId: string,
  compressedHint = false
): Promise<string> {
  const bytes = await fetchHubFileBytes(source, fileId, compressedHint);
  return strFromU8(bytes);
}

export function triggerBrowserFileDownload(
  bytes: Uint8Array,
  fileName: string,
  mimeType = 'application/octet-stream'
): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function formatHubRelativeTime(ms: number): string {
  const diff = Date.now() - ms;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatHubDateTime(ms: number | null): string {
  if (ms === null) return '永久有效';
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

export function toDatetimeLocalValue(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day}T${hh}:${mm}`;
}

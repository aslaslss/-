import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type { Express, Request, Response } from 'express';

export type HubStorageMode = 'github' | 'memory';

export type AnnouncementBadge =
  | '置顶通知'
  | '新题库'
  | '考前资料'
  | '版本更新';

export type AnnouncementDisplayMode = 'modal' | 'banner';

export type HubFileKind =
  | 'quiz_bank'
  | 'character_card'
  | 'image'
  | 'document'
  | 'spreadsheet'
  | 'text_file';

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
}

export interface AnnouncementFileMeta {
  fileId: string;
  fileName: string;
  fileKind: HubFileKind;
  mimeType: string;
  compressed: boolean;
  rawBytes: number;
  storedBytes: number;
  sha256: string;
  summaryMeta?: HubFileSummaryMeta;
  createdAtMs: number;
}

export interface AnnouncementIndexDoc {
  version: 1;
  items: AnnouncementItem[];
  files: Record<string, AnnouncementFileMeta>;
  updatedAtMs: number;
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

export interface PublicRepoIndexDoc {
  version: 1;
  allowPublicUpload: boolean;
  publicPoolEnabled?: boolean;
  items: PublicRepoItem[];
  updatedAtMs: number;
}

export type AnnouncementStatus = 'active' | 'scheduled' | 'expired';

export interface HubConfig {
  adminPassword: string;
  githubToken: string;
  githubRepo: string;
  githubBranch: string;
}

export const HUB_MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const HUB_FILE_CACHE_MAX_BYTES = 25 * 1024 * 1024; // 25 MB FIFO
export const HUB_STATS_DEBOUNCE_MS = 15_000;
export const HUB_ADMIN_FAIL_WINDOW_MS = 15 * 60 * 1000;
export const HUB_ADMIN_MAX_FAILS = 10;
export const HUB_UPLOAD_RATE_WINDOW_MS = 10 * 60 * 1000;
export const HUB_UPLOAD_RATE_MAX = 5;

export const HUB_ALLOWED_EXTENSIONS = new Set([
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

export const HUB_FORBIDDEN_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.xhtml',
  '.js',
  '.mjs',
  '.cjs',
  '.ts',
  '.jsx',
  '.tsx',
  '.svg',
  '.xml',
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.sh',
  '.ps1',
  '.php',
  '.jsp',
  '.asp',
  '.aspx',
  '.wasm',
]);

const ALLOWED_BADGES = new Set<AnnouncementBadge>([
  '置顶通知',
  '新题库',
  '考前资料',
  '版本更新',
]);

const ALLOWED_SUBJECTS = new Set([
  '临床医学',
  '药学',
  '基础医学',
  '医学统计',
  '综合',
]);

const ALLOWED_FILE_KINDS = new Set<HubFileKind>([
  'quiz_bank',
  'character_card',
  'image',
  'document',
  'spreadsheet',
  'text_file',
]);

const SAFE_FILE_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;
const SAFE_GITHUB_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const SAFE_BRANCH_RE = /^[A-Za-z0-9._/-]{1,80}$/;

export function readHubConfigFromEnv(env: NodeJS.ProcessEnv = process.env): HubConfig {
  const adminPassword = (
    env.HUB_ADMIN_PASSWORD ??
    env.ANNOUNCEMENT_ADMIN_PASSWORD ??
    ''
  ).trim();
  const githubToken = (
    env.HUB_GITHUB_TOKEN ??
    env.ANNOUNCEMENT_GITHUB_TOKEN ??
    ''
  ).trim();
  const rawRepo = (
    env.HUB_GITHUB_REPO ??
    env.ANNOUNCEMENT_GITHUB_REPO ??
    ''
  ).trim();
  const githubRepo = SAFE_GITHUB_REPO_RE.test(rawRepo) ? rawRepo : '';
  const rawBranch = (env.HUB_GITHUB_BRANCH ?? 'main').trim();
  const githubBranch = SAFE_BRANCH_RE.test(rawBranch) ? rawBranch : 'main';

  return {
    adminPassword,
    githubToken,
    githubRepo,
    githubBranch,
  };
}

/** Constant-time password comparison via SHA-256 + timingSafeEqual. */
export function verifyAdminPasswordConstantTime(
  supplied: string,
  expected: string
): boolean {
  if (!expected || !supplied) return false;
  const a = crypto.createHash('sha256').update(supplied, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function extractFileExtension(fileName: string): string {
  const cleaned = (fileName ?? '').trim();
  const dotIdx = cleaned.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === cleaned.length - 1) return '';
  return cleaned.slice(dotIdx).toLowerCase();
}

export function sanitizeHubFileName(raw: string): string {
  return (raw ?? '')
    .replace(/[\\/:*?"<>|\r\n\t\0]+/g, '_')
    .replace(/\.{2,}/g, '.')
    .trim()
    .slice(0, 120);
}

export function validateHubUploadFileName(rawFileName: string): {
  ok: true;
  fileName: string;
  ext: string;
} | {
  ok: false;
  error: string;
} {
  const fileName = sanitizeHubFileName(rawFileName);
  if (!fileName) {
    return { ok: false, error: '请提供有效的文件名称。' };
  }
  const ext = extractFileExtension(fileName);
  if (!ext) {
    return { ok: false, error: '文件缺少扩展名，仅支持白名单格式上传。' };
  }
  if (HUB_FORBIDDEN_EXTENSIONS.has(ext) || !HUB_ALLOWED_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: `不支持上传 ${ext} 格式文件，仅允许 .json、.xlsx、.csv、.pdf、.docx、.txt、.md 及常见图片格式。`,
    };
  }
  return { ok: true, fileName, ext };
}

export function inferHubFileKind(ext: string, requested?: unknown): HubFileKind {
  if (typeof requested === 'string' && ALLOWED_FILE_KINDS.has(requested as HubFileKind)) {
    // Enforce extension consistency so non-json files can't spoof quiz_bank/character_card
    if (
      (requested === 'quiz_bank' || requested === 'character_card') &&
      ext !== '.json'
    ) {
      return inferHubFileKind(ext, undefined);
    }
    if (requested === 'image' && !['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
      return inferHubFileKind(ext, undefined);
    }
    return requested as HubFileKind;
  }
  if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) return 'image';
  if (ext === '.xlsx' || ext === '.csv') return 'spreadsheet';
  if (ext === '.pdf' || ext === '.docx') return 'document';
  return 'text_file';
}

export function classifyAnnouncementStatus(
  item: Pick<AnnouncementItem, 'startAtMs' | 'endAtMs'>,
  nowMs: number = Date.now()
): AnnouncementStatus {
  if (item.startAtMs > nowMs) return 'scheduled';
  if (item.endAtMs !== null && nowMs > item.endAtMs) return 'expired';
  return 'active';
}

export function filterAndSortActiveAnnouncements(
  items: AnnouncementItem[],
  nowMs: number = Date.now()
): AnnouncementItem[] {
  return items
    .filter((item) => classifyAnnouncementStatus(item, nowMs) === 'active')
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (b.updatedAtMs !== a.updatedAtMs) return b.updatedAtMs - a.updatedAtMs;
      return b.createdAtMs - a.createdAtMs;
    });
}

/** Serialized asynchronous queue to prevent concurrent index.json overwrites. */
export class AsyncWriteQueue {
  private tail: Promise<unknown> = Promise.resolve();

  enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task);
    this.tail = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }
}

/** Bounded FIFO file cache (default 25 MB) for instant downloads without hitting GitHub quota. */
export class BoundedFifoFileCache {
  private readonly maxBytes: number;
  private readonly map = new Map<string, Buffer>();
  private totalBytes = 0;

  constructor(maxBytes = HUB_FILE_CACHE_MAX_BYTES) {
    this.maxBytes = Math.max(1024, maxBytes);
  }

  get(key: string): Buffer | undefined {
    return this.map.get(key);
  }

  set(key: string, buf: Buffer): void {
    if (buf.byteLength > this.maxBytes) return;
    const existing = this.map.get(key);
    if (existing) {
      this.totalBytes -= existing.byteLength;
      this.map.delete(key);
    }
    while (this.totalBytes + buf.byteLength > this.maxBytes && this.map.size > 0) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      const oldestBuf = this.map.get(oldestKey);
      this.map.delete(oldestKey);
      if (oldestBuf) this.totalBytes -= oldestBuf.byteLength;
    }
    this.map.set(key, buf);
    this.totalBytes += buf.byteLength;
  }

  delete(key: string): void {
    const existing = this.map.get(key);
    if (!existing) return;
    this.totalBytes -= existing.byteLength;
    this.map.delete(key);
  }

  getCurrentBytes(): number {
    return this.totalBytes;
  }

  size(): number {
    return this.map.size;
  }
}

/** Sliding-window rate limiter used for both admin auth failures and public uploads. */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxHits: number;
  private readonly windowMs: number;

  constructor(maxHits: number, windowMs: number) {
    this.maxHits = maxHits;
    this.windowMs = windowMs;
  }

  private prune(key: string, nowMs: number): number[] {
    const cutoff = nowMs - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);
    if (list.length === 0) {
      this.hits.delete(key);
    } else {
      this.hits.set(key, list);
    }
    return list;
  }

  isBlocked(key: string, nowMs = Date.now()): boolean {
    return this.prune(key, nowMs).length >= this.maxHits;
  }

  record(key: string, nowMs = Date.now()): number {
    const list = this.prune(key, nowMs);
    list.push(nowMs);
    this.hits.set(key, list);
    return list.length;
  }

  clear(key: string): void {
    this.hits.delete(key);
  }
}

export interface GithubContentAdapter {
  readFile(repoPath: string): Promise<{ content: Buffer; sha: string } | null>;
  putFile(
    repoPath: string,
    content: Buffer,
    message: string,
    sha?: string
  ): Promise<{ ok: true; sha: string } | { ok: false; conflict: boolean; status: number; message: string }>;
  deleteFile(repoPath: string, message: string, sha?: string): Promise<void>;
}

function encodeGithubRepoPath(repoPath: string): string {
  return repoPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function createGithubContentAdapter(
  cfg: Pick<HubConfig, 'githubToken' | 'githubRepo' | 'githubBranch'>,
  fetchImpl: typeof fetch = globalThis.fetch
): GithubContentAdapter {
  const apiBase = `https://api.github.com/repos/${cfg.githubRepo}/contents`;
  const headers = {
    Authorization: `Bearer ${cfg.githubToken}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'med-quiz-hub-server',
  };

  const readFile = async (
    repoPath: string
  ): Promise<{ content: Buffer; sha: string } | null> => {
    const encodedPath = encodeGithubRepoPath(repoPath);
    const url = `${apiBase}/${encodedPath}?ref=${encodeURIComponent(cfg.githubBranch)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const res = await fetchImpl(url, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
      if (res.status === 404) return null;
      if (!res.ok) {
        throw new Error(`GitHub GET ${repoPath} failed (${res.status})`);
      }
      const json = (await res.json()) as {
        sha?: string;
        content?: string;
        encoding?: string;
        download_url?: string | null;
        git_url?: string;
      };
      const sha = typeof json.sha === 'string' ? json.sha : '';
      if (typeof json.content === 'string' && json.content.length > 0) {
        const cleaned = json.content.replace(/\s+/g, '');
        return { content: Buffer.from(cleaned, 'base64'), sha };
      }
      // GitHub Contents API omits `content` for blobs > 1 MB; fall back to Git Blob API
      if (sha) {
        const blobUrl = `https://api.github.com/repos/${cfg.githubRepo}/git/blobs/${encodeURIComponent(sha)}`;
        const blobRes = await fetchImpl(blobUrl, {
          method: 'GET',
          headers,
          signal: controller.signal,
        });
        if (blobRes.ok) {
          const blobJson = (await blobRes.json()) as { content?: string };
          if (typeof blobJson.content === 'string') {
            return {
              content: Buffer.from(blobJson.content.replace(/\s+/g, ''), 'base64'),
              sha,
            };
          }
        }
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const putFile = async (
    repoPath: string,
    content: Buffer,
    message: string,
    sha?: string
  ): Promise<
    | { ok: true; sha: string }
    | { ok: false; conflict: boolean; status: number; message: string }
  > => {
    const encodedPath = encodeGithubRepoPath(repoPath);
    const url = `${apiBase}/${encodedPath}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetchImpl(url, {
        method: 'PUT',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message,
          content: content.toString('base64'),
          branch: cfg.githubBranch,
          ...(sha ? { sha } : {}),
        }),
        signal: controller.signal,
      });
      if (res.status === 409 || res.status === 422) {
        const text = await res.text().catch(() => '');
        const isShaConflict =
          res.status === 409 ||
          text.toLowerCase().includes('sha') ||
          text.toLowerCase().includes('does not match');
        return {
          ok: false,
          conflict: isShaConflict,
          status: res.status,
          message: text.slice(0, 200),
        };
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        return {
          ok: false,
          conflict: false,
          status: res.status,
          message: text.slice(0, 200),
        };
      }
      const json = (await res.json()) as { content?: { sha?: string } };
      return {
        ok: true,
        sha: typeof json.content?.sha === 'string' ? json.content.sha : '',
      };
    } finally {
      clearTimeout(timer);
    }
  };

  const deleteFile = async (
    repoPath: string,
    message: string,
    sha?: string
  ): Promise<void> => {
    let targetSha = sha;
    if (!targetSha) {
      const existing = await readFile(repoPath);
      if (!existing) return;
      targetSha = existing.sha;
    }
    const encodedPath = encodeGithubRepoPath(repoPath);
    const url = `${apiBase}/${encodedPath}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      await fetchImpl(url, {
        method: 'DELETE',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message,
          sha: targetSha,
          branch: cfg.githubBranch,
        }),
        signal: controller.signal,
      });
    } catch {
      // Best-effort cleanup of deleted blobs
    } finally {
      clearTimeout(timer);
    }
  };

  return { readFile, putFile, deleteFile };
}

function createEmptyAnnouncementIndex(): AnnouncementIndexDoc {
  return {
    version: 1,
    items: [],
    files: {},
    updatedAtMs: Date.now(),
  };
}

function createEmptyRepoIndex(): PublicRepoIndexDoc {
  return {
    version: 1,
    allowPublicUpload: true,
    publicPoolEnabled: true,
    items: [],
    updatedAtMs: Date.now(),
  };
}

function sanitizeSummaryMeta(raw: unknown): HubFileSummaryMeta | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const out: HubFileSummaryMeta = {};
  if (typeof rec.bankName === 'string' && rec.bankName.trim()) {
    out.bankName = rec.bankName.trim().slice(0, 100);
  }
  if (typeof rec.questionCount === 'number' && Number.isFinite(rec.questionCount) && rec.questionCount > 0) {
    out.questionCount = Math.min(50_000, Math.floor(rec.questionCount));
  }
  if (rec.typeBreakdown && typeof rec.typeBreakdown === 'object' && !Array.isArray(rec.typeBreakdown)) {
    const tb: Record<string, number> = {};
    for (const [k, v] of Object.entries(rec.typeBreakdown as Record<string, unknown>)) {
      const key = k.trim().slice(0, 24);
      const count = typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 0;
      if (key && count > 0) tb[key] = count;
    }
    if (Object.keys(tb).length > 0) out.typeBreakdown = tb;
  }
  if (Array.isArray(rec.sampleQuestions)) {
    const samples: HubBankSampleQuestion[] = [];
    for (const sq of rec.sampleQuestions.slice(0, 3)) {
      if (!sq || typeof sq !== 'object') continue;
      const srec = sq as Record<string, unknown>;
      const stem = typeof srec.stem === 'string' ? srec.stem.trim().slice(0, 220) : '';
      const type = typeof srec.type === 'string' ? srec.type.trim().slice(0, 24) : 'single';
      const chapterLabel =
        typeof srec.chapterLabel === 'string' && srec.chapterLabel.trim()
          ? srec.chapterLabel.trim().slice(0, 48)
          : undefined;
      if (stem) {
        samples.push({ type, stem, ...(chapterLabel ? { chapterLabel } : {}) });
      }
    }
    if (samples.length > 0) out.sampleQuestions = samples;
  }
  if (typeof rec.characterName === 'string' && rec.characterName.trim()) {
    out.characterName = rec.characterName.trim().slice(0, 60);
  }
  if (typeof rec.characterTitle === 'string' && rec.characterTitle.trim()) {
    out.characterTitle = rec.characterTitle.trim().slice(0, 80);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function decodeAndValidateUploadPayload(params: {
  fileName: unknown;
  fileKind?: unknown;
  mimeType?: unknown;
  compressed?: unknown;
  rawBytes?: unknown;
  payloadBase64: unknown;
  summaryMeta?: unknown;
}):
  | {
      ok: true;
      fileName: string;
      ext: string;
      fileKind: HubFileKind;
      mimeType: string;
      compressed: boolean;
      rawBytes: number;
      storedBytes: number;
      buffer: Buffer;
      sha256: string;
      summaryMeta?: HubFileSummaryMeta;
    }
  | { ok: false; status: number; error: string } {
  const nameCheck = validateHubUploadFileName(
    typeof params.fileName === 'string' ? params.fileName : ''
  );
  if (!nameCheck.ok) {
    return { ok: false, status: 400, error: nameCheck.error };
  }

  if (typeof params.payloadBase64 !== 'string' || !params.payloadBase64.trim()) {
    return { ok: false, status: 400, error: '上传文件内容不能为空。' };
  }

  const base64Clean = params.payloadBase64.trim();
  // Quick pre-decode size guard (~7.2 MB base64 for 5 MB binary)
  if (base64Clean.length > Math.ceil((HUB_MAX_FILE_BYTES * 4) / 3) + 128) {
    return {
      ok: false,
      status: 413,
      error: '单文件大小不能超过 5 MB，请压缩或拆分后再上传。',
    };
  }

  const buffer = Buffer.from(base64Clean, 'base64');
  if (buffer.byteLength === 0) {
    return { ok: false, status: 400, error: '文件内容解码后为空，请重新选择文件。' };
  }
  if (buffer.byteLength > HUB_MAX_FILE_BYTES) {
    return {
      ok: false,
      status: 413,
      error: '单文件大小不能超过 5 MB，请压缩或拆分后再上传。',
    };
  }

  const compressed = params.compressed === true;
  let contentForHash: Buffer = buffer;
  let verifiedRawBytes = buffer.byteLength;

  if (compressed) {
    try {
      const inflated = zlib.gunzipSync(buffer, {
        maxOutputLength: HUB_MAX_FILE_BYTES + 1,
      });
      if (inflated.byteLength > HUB_MAX_FILE_BYTES) {
        return {
          ok: false,
          status: 413,
          error: '解压后的文件体积超过 5 MB 上限，请拆分后上传。',
        };
      }
      contentForHash = inflated;
      verifiedRawBytes = inflated.byteLength;
    } catch {
      return {
        ok: false,
        status: 400,
        error: '压缩数据校验失败或解压后超过 5 MB 上限。',
      };
    }
  } else if (
    typeof params.rawBytes === 'number' &&
    Number.isFinite(params.rawBytes) &&
    params.rawBytes > HUB_MAX_FILE_BYTES
  ) {
    return {
      ok: false,
      status: 413,
      error: '单文件大小不能超过 5 MB，请压缩或拆分后再上传。',
    };
  }

  const sha256 = crypto.createHash('sha256').update(contentForHash).digest('hex');
  const fileKind = inferHubFileKind(nameCheck.ext, params.fileKind);
  const mimeType =
    typeof params.mimeType === 'string' && params.mimeType.trim()
      ? params.mimeType.trim().slice(0, 100)
      : 'application/octet-stream';

  return {
    ok: true,
    fileName: nameCheck.fileName,
    ext: nameCheck.ext,
    fileKind,
    mimeType,
    compressed,
    rawBytes: verifiedRawBytes,
    storedBytes: buffer.byteLength,
    buffer,
    sha256,
    summaryMeta: sanitizeSummaryMeta(params.summaryMeta),
  };
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function generateId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
}

export interface HubEngineOptions {
  config?: HubConfig;
  githubAdapter?: GithubContentAdapter | null;
  statsDebounceMs?: number;
  now?: () => number;
}

export function createHubEngine(options: HubEngineOptions = {}) {
  const config = options.config ?? readHubConfigFromEnv();
  const nowFn = options.now ?? (() => Date.now());
  const statsDebounceMs = options.statsDebounceMs ?? HUB_STATS_DEBOUNCE_MS;

  const github: GithubContentAdapter | null =
    options.githubAdapter !== undefined
      ? options.githubAdapter
      : config.githubToken && config.githubRepo
      ? createGithubContentAdapter(config)
      : null;

  const storageMode: HubStorageMode = github ? 'github' : 'memory';

  const fileCache = new BoundedFifoFileCache(HUB_FILE_CACHE_MAX_BYTES);
  const memoryFiles = new Map<string, Buffer>();
  const announcementQueue = new AsyncWriteQueue();
  const repoQueue = new AsyncWriteQueue();

  const adminFailLimiter = new SlidingWindowLimiter(
    HUB_ADMIN_MAX_FAILS,
    HUB_ADMIN_FAIL_WINDOW_MS
  );
  const publicUploadLimiter = new SlidingWindowLimiter(
    HUB_UPLOAD_RATE_MAX,
    HUB_UPLOAD_RATE_WINDOW_MS
  );

  let announcementDoc: AnnouncementIndexDoc | null = null;
  let announcementSha: string | undefined;
  let repoDoc: PublicRepoIndexDoc | null = null;
  let repoSha: string | undefined;

  let statsFlushTimer: ReturnType<typeof setTimeout> | null = null;
  let statsDirty = false;
  let pendingDownloadIncrements = new Map<string, number>();
  let pendingUpvoteOverrides = new Map<string, Map<string, boolean>>();

  const ANNOUNCEMENT_INDEX_PATH = 'announcements/index.json';
  const REPO_INDEX_PATH = 'public-repo/index.json';

  const hydrateAnnouncementsFromRemote = async (): Promise<{
    doc: AnnouncementIndexDoc;
    sha?: string;
  }> => {
    if (!github) {
      if (!announcementDoc) announcementDoc = createEmptyAnnouncementIndex();
      return { doc: announcementDoc };
    }
    const remote = await github.readFile(ANNOUNCEMENT_INDEX_PATH);
    if (!remote) {
      const empty = createEmptyAnnouncementIndex();
      announcementDoc = empty;
      announcementSha = undefined;
      return { doc: empty, sha: undefined };
    }
    try {
      const parsed = JSON.parse(remote.content.toString('utf8')) as Partial<AnnouncementIndexDoc>;
      const doc: AnnouncementIndexDoc = {
        version: 1,
        items: Array.isArray(parsed.items) ? parsed.items : [],
        files:
          parsed.files && typeof parsed.files === 'object' ? parsed.files : {},
        updatedAtMs:
          typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : nowFn(),
      };
      announcementDoc = doc;
      announcementSha = remote.sha;
      return { doc, sha: remote.sha };
    } catch {
      const empty = createEmptyAnnouncementIndex();
      announcementDoc = empty;
      announcementSha = remote.sha;
      return { doc: empty, sha: remote.sha };
    }
  };

  const hydrateRepoFromRemote = async (): Promise<{
    doc: PublicRepoIndexDoc;
    sha?: string;
  }> => {
    if (!github) {
      if (!repoDoc) repoDoc = createEmptyRepoIndex();
      return { doc: repoDoc };
    }
    const remote = await github.readFile(REPO_INDEX_PATH);
    if (!remote) {
      const empty = createEmptyRepoIndex();
      repoDoc = empty;
      repoSha = undefined;
      return { doc: empty, sha: undefined };
    }
    try {
      const parsed = JSON.parse(remote.content.toString('utf8')) as Partial<PublicRepoIndexDoc>;
      const doc: PublicRepoIndexDoc = {
        version: 1,
        allowPublicUpload:
          typeof parsed.allowPublicUpload === 'boolean'
            ? parsed.allowPublicUpload
            : true,
        publicPoolEnabled:
          typeof parsed.publicPoolEnabled === 'boolean'
            ? parsed.publicPoolEnabled
            : true,
        items: Array.isArray(parsed.items) ? parsed.items : [],
        updatedAtMs:
          typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : nowFn(),
      };
      repoDoc = doc;
      repoSha = remote.sha;
      return { doc, sha: remote.sha };
    } catch {
      const empty = createEmptyRepoIndex();
      repoDoc = empty;
      repoSha = remote.sha;
      return { doc: empty, sha: remote.sha };
    }
  };

  const ensureAnnouncementsLoaded = async (): Promise<AnnouncementIndexDoc> => {
    if (announcementDoc) return announcementDoc;
    const { doc } = await hydrateAnnouncementsFromRemote();
    return doc;
  };

  const ensureRepoLoaded = async (): Promise<PublicRepoIndexDoc> => {
    if (repoDoc) return repoDoc;
    const { doc } = await hydrateRepoFromRemote();
    return doc;
  };

  const mutateAnnouncements = async <T>(
    commitMessage: string,
    mutator: (doc: AnnouncementIndexDoc) => T
  ): Promise<T> => {
    return announcementQueue.enqueue(async () => {
      await ensureAnnouncementsLoaded();
      if (!github) {
        const result = mutator(announcementDoc!);
        announcementDoc!.updatedAtMs = nowFn();
        return result;
      }

      let lastErr = '写入 GitHub 公告索引失败';
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const snapshot: AnnouncementIndexDoc = structuredClone(announcementDoc!);
        const result = mutator(snapshot);
        snapshot.updatedAtMs = nowFn();
        const putRes = await github.putFile(
          ANNOUNCEMENT_INDEX_PATH,
          Buffer.from(JSON.stringify(snapshot, null, 2), 'utf8'),
          commitMessage,
          announcementSha
        );
        if (putRes.ok) {
          announcementDoc = snapshot;
          announcementSha = putRes.sha || announcementSha;
          return result;
        }
        lastErr = putRes.message || `HTTP ${putRes.status}`;
        if (!putRes.conflict) {
          throw new Error(`持久化公告失败：${lastErr}`);
        }
        // 409 SHA conflict: re-hydrate latest remote index and retry mutator
        await hydrateAnnouncementsFromRemote();
      }
      throw new Error(`公告写入冲突重试已达上限：${lastErr}`);
    });
  };

  const applyPendingStatsToDoc = (doc: PublicRepoIndexDoc) => {
    if (pendingDownloadIncrements.size === 0 && pendingUpvoteOverrides.size === 0) {
      return;
    }
    for (const item of doc.items) {
      const inc = pendingDownloadIncrements.get(item.id);
      if (inc && inc > 0) {
        item.downloadCount = (item.downloadCount || 0) + inc;
      }
      const voteChanges = pendingUpvoteOverrides.get(item.id);
      if (voteChanges && voteChanges.size > 0) {
        const set = new Set(Array.isArray(item.upvoterClientIds) ? item.upvoterClientIds : []);
        for (const [cid, wantsUp] of voteChanges.entries()) {
          if (wantsUp) set.add(cid);
          else set.delete(cid);
        }
        item.upvoterClientIds = Array.from(set);
      }
    }
  };

  const mutateRepo = async <T>(
    commitMessage: string,
    mutator: (doc: PublicRepoIndexDoc) => T
  ): Promise<T> => {
    return repoQueue.enqueue(async () => {
      await ensureRepoLoaded();
      if (!github) {
        const result = mutator(repoDoc!);
        repoDoc!.updatedAtMs = nowFn();
        return result;
      }

      let lastErr = '写入 GitHub 仓库索引失败';
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const snapshot: PublicRepoIndexDoc = structuredClone(repoDoc!);
        if (attempt > 0) {
          // On conflict re-fetch, re-apply any un-flushed in-memory download/upvote counters
          applyPendingStatsToDoc(snapshot);
        }
        const result = mutator(snapshot);
        snapshot.updatedAtMs = nowFn();
        const putRes = await github.putFile(
          REPO_INDEX_PATH,
          Buffer.from(JSON.stringify(snapshot, null, 2), 'utf8'),
          commitMessage,
          repoSha
        );
        if (putRes.ok) {
          repoDoc = snapshot;
          repoSha = putRes.sha || repoSha;
          statsDirty = false;
          pendingDownloadIncrements.clear();
          pendingUpvoteOverrides.clear();
          return result;
        }
        lastErr = putRes.message || `HTTP ${putRes.status}`;
        if (!putRes.conflict) {
          throw new Error(`持久化共享仓库失败：${lastErr}`);
        }
        await hydrateRepoFromRemote();
      }
      throw new Error(`共享仓库写入冲突重试已达上限：${lastErr}`);
    });
  };

  const scheduleStatsFlush = () => {
    statsDirty = true;
    if (!github) return;
    if (statsFlushTimer !== null) return;
    statsFlushTimer = setTimeout(() => {
      statsFlushTimer = null;
      if (!statsDirty) return;
      void mutateRepo('hub: sync repo download & upvote counters', () => undefined).catch(
        (err) => {
          console.warn('[serverHub] Debounced stats flush failed:', err);
        }
      );
    }, statsDebounceMs);
    // Allow clean process exit in tests
    if (typeof statsFlushTimer === 'object' && 'unref' in statsFlushTimer) {
      statsFlushTimer.unref();
    }
  };

  const saveBlob = async (repoPath: string, data: Buffer, message: string) => {
    if (!github) {
      memoryFiles.set(repoPath, data);
      fileCache.set(repoPath, data);
      return;
    }
    const res = await github.putFile(repoPath, data, message);
    if (!res.ok) {
      throw new Error(`上传文件至仓库失败（HTTP ${res.status}）：${res.message}`);
    }
    fileCache.set(repoPath, data);
  };

  const readBlob = async (repoPath: string): Promise<Buffer | null> => {
    const cached = fileCache.get(repoPath);
    if (cached) return cached;
    if (!github) {
      const mem = memoryFiles.get(repoPath) ?? null;
      if (mem) fileCache.set(repoPath, mem);
      return mem;
    }
    const remote = await github.readFile(repoPath);
    if (!remote) return null;
    fileCache.set(repoPath, remote.content);
    return remote.content;
  };

  const deleteBlob = async (repoPath: string, message: string) => {
    fileCache.delete(repoPath);
    if (!github) {
      memoryFiles.delete(repoPath);
      return;
    }
    await github.deleteFile(repoPath, message);
  };

  const verifyAdminFromHeader = (
    passwordHeader: string,
    ip: string
  ): { ok: true } | { ok: false; status: number; error: string } => {
    if (!config.adminPassword) {
      return {
        ok: false,
        status: 503,
        error:
          '服务端尚未配置站长密码（请在环境变量 / Secrets 中配置 HUB_ADMIN_PASSWORD 后重启生效）。',
      };
    }
    const nowMs = nowFn();
    if (adminFailLimiter.isBlocked(ip, nowMs)) {
      return {
        ok: false,
        status: 429,
        error: '站长密码尝试失败次数过多，请 15 分钟后再试。',
      };
    }
    if (!verifyAdminPasswordConstantTime(passwordHeader, config.adminPassword)) {
      adminFailLimiter.record(ip, nowMs);
      return {
        ok: false,
        status: 401,
        error: '站长密码不正确，请核对后重试。',
      };
    }
    adminFailLimiter.clear(ip);
    return { ok: true };
  };

  const cleanupOrphanedAnnouncementFiles = async (doc: AnnouncementIndexDoc) => {
    const referencedIds = new Set<string>();
    for (const ann of doc.items) {
      for (const att of ann.attachments) {
        if (att.source === 'announcement') {
          referencedIds.add(att.fileId);
        }
      }
    }
    const orphanIds = Object.keys(doc.files).filter((fid) => !referencedIds.has(fid));
    if (orphanIds.length === 0) return;

    await mutateAnnouncements('hub: cleanup orphaned announcement files', (fresh) => {
      const freshRefs = new Set<string>();
      for (const ann of fresh.items) {
        for (const att of ann.attachments) {
          if (att.source === 'announcement') freshRefs.add(att.fileId);
        }
      }
      for (const fid of orphanIds) {
        if (!freshRefs.has(fid)) {
          delete fresh.files[fid];
        }
      }
    });

    for (const fid of orphanIds) {
      if (SAFE_FILE_ID_RE.test(fid)) {
        await deleteBlob(`announcements/files/${fid}.bin`, `hub: remove orphan ${fid}`);
      }
    }
  };

  const validateAndNormalizeAnnouncementBody = (
    body: Record<string, unknown>,
    existingDoc: AnnouncementIndexDoc,
    repoIndex: PublicRepoIndexDoc
  ):
    | {
        ok: true;
        title: string;
        content: string;
        badge: AnnouncementBadge;
        displayMode: AnnouncementDisplayMode;
        pinned: boolean;
        startAtMs: number;
        endAtMs: number | null;
        attachments: AnnouncementAttachment[];
      }
    | { ok: false; error: string } => {
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 80) : '';
    const content =
      typeof body.content === 'string' ? body.content.trim().slice(0, 4000) : '';
    if (!title) return { ok: false, error: '公告标题不能为空。' };
    if (!content) return { ok: false, error: '公告正文不能为空。' };

    const badge: AnnouncementBadge =
      typeof body.badge === 'string' && ALLOWED_BADGES.has(body.badge as AnnouncementBadge)
        ? (body.badge as AnnouncementBadge)
        : '置顶通知';
    const displayMode: AnnouncementDisplayMode =
      body.displayMode === 'banner' ? 'banner' : 'modal';
    const pinned = Boolean(body.pinned);

    const startAtMs =
      typeof body.startAtMs === 'number' && Number.isFinite(body.startAtMs)
        ? Math.floor(body.startAtMs)
        : nowFn();
    let endAtMs: number | null = null;
    if (body.endAtMs !== null && body.endAtMs !== undefined && body.endAtMs !== '') {
      const parsedEnd = Number(body.endAtMs);
      if (!Number.isFinite(parsedEnd)) {
        return { ok: false, error: '截止时间格式无效。' };
      }
      if (parsedEnd <= startAtMs) {
        return { ok: false, error: '截止时间必须晚于生效时间。' };
      }
      endAtMs = Math.floor(parsedEnd);
    }

    const attachments: AnnouncementAttachment[] = [];
    if (Array.isArray(body.attachments)) {
      for (const rawAtt of body.attachments.slice(0, 12)) {
        if (!rawAtt || typeof rawAtt !== 'object') continue;
        const rec = rawAtt as Record<string, unknown>;
        const fileId = typeof rec.fileId === 'string' ? rec.fileId.trim() : '';
        if (!SAFE_FILE_ID_RE.test(fileId)) continue;
        const source = rec.source === 'repo' ? 'repo' : 'announcement';
        if (source === 'announcement') {
          const meta = existingDoc.files[fileId];
          if (!meta) continue;
          attachments.push({
            fileId: meta.fileId,
            source: 'announcement',
            fileName: meta.fileName,
            fileKind: meta.fileKind,
            mimeType: meta.mimeType,
            compressed: meta.compressed,
            rawBytes: meta.rawBytes,
            storedBytes: meta.storedBytes,
            sha256: meta.sha256,
            summaryMeta: meta.summaryMeta,
          });
        } else {
          const repoItem = repoIndex.items.find((it) => it.fileId === fileId);
          if (!repoItem) continue;
          attachments.push({
            fileId: repoItem.fileId,
            source: 'repo',
            repoItemId: repoItem.id,
            fileName: repoItem.fileName,
            fileKind: repoItem.fileKind,
            mimeType: repoItem.mimeType,
            compressed: repoItem.compressed,
            rawBytes: repoItem.rawBytes,
            storedBytes: repoItem.storedBytes,
            sha256: repoItem.sha256,
            summaryMeta: repoItem.summaryMeta,
          });
        }
      }
    }

    return {
      ok: true,
      title,
      content,
      badge,
      displayMode,
      pinned,
      startAtMs,
      endAtMs,
      attachments,
    };
  };

  return {
    storageMode,
    config,
    fileCache,
    ensureAnnouncementsLoaded,
    ensureRepoLoaded,
    verifyAdminFromHeader,
    mutateAnnouncements,
    mutateRepo,
    saveBlob,
    readBlob,
    deleteBlob,
    cleanupOrphanedAnnouncementFiles,
    validateAndNormalizeAnnouncementBody,
    scheduleStatsFlush,
    publicUploadLimiter,
    nowFn,
    async createRepoItem(params: {
      body: Record<string, unknown>;
      ip: string;
      isAdmin: boolean;
    }): Promise<
      | { ok: true; item: PublicRepoItem }
      | { ok: false; status: number; error: string; duplicateItem?: PublicRepoItem }
    > {
      const repo = await ensureRepoLoaded();
      if (!repo.allowPublicUpload && !params.isAdmin) {
        return {
          ok: false,
          status: 403,
          error: '站长已暂时关闭游客上传，请稍后再试。',
        };
      }

      const uploaderClientId =
        typeof params.body.uploaderClientId === 'string'
          ? params.body.uploaderClientId.trim().slice(0, 80)
          : '';
      const uploaderName =
        typeof params.body.uploaderName === 'string' && params.body.uploaderName.trim()
          ? params.body.uploaderName.trim().slice(0, 32)
          : '匿名医学生';

      if (!params.isAdmin) {
        const nowMs = nowFn();
        const ipKey = `ip:${params.ip}`;
        const cidKey = uploaderClientId ? `cid:${uploaderClientId}` : '';
        if (
          publicUploadLimiter.isBlocked(ipKey, nowMs) ||
          (cidKey && publicUploadLimiter.isBlocked(cidKey, nowMs))
        ) {
          return {
            ok: false,
            status: 429,
            error: '上传过于频繁（每 10 分钟最多上传 5 个文件），请稍后再试。',
          };
        }
      }

      const decoded = decodeAndValidateUploadPayload({
        fileName: params.body.fileName,
        fileKind: params.body.fileKind,
        mimeType: params.body.mimeType,
        compressed: params.body.compressed,
        rawBytes: params.body.rawBytes,
        payloadBase64: params.body.payloadBase64,
        summaryMeta: params.body.summaryMeta,
      });
      if (!decoded.ok) {
        return decoded;
      }

      const title =
        typeof params.body.title === 'string' && params.body.title.trim()
          ? params.body.title.trim().slice(0, 80)
          : decoded.fileName.replace(/\.[^.]+$/, '').slice(0, 80);
      const description =
        typeof params.body.description === 'string'
          ? params.body.description.trim().slice(0, 400)
          : '';
      const subject =
        typeof params.body.subject === 'string' &&
        ALLOWED_SUBJECTS.has(params.body.subject.trim())
          ? params.body.subject.trim()
          : '综合';

      // Quick duplicate check before writing blob
      const preDup = repo.items.find((it) => it.sha256 === decoded.sha256);
      if (preDup) {
        return {
          ok: false,
          status: 409,
          error: `仓库中已有完全相同的文件（${preDup.title || preDup.fileName}），无需重复上传。`,
          duplicateItem: preDup,
        };
      }

      const fileId = generateId('rf');
      const itemId = generateId('ri');
      const repoPath = `public-repo/files/${fileId}.bin`;
      await saveBlob(repoPath, decoded.buffer, `hub: upload repo file ${decoded.fileName}`);

      try {
        const created = await mutateRepo(
          `hub: add repo item ${title}`,
          (doc): { dup?: PublicRepoItem; item?: PublicRepoItem } => {
            const dup = doc.items.find((it) => it.sha256 === decoded.sha256);
            if (dup) return { dup };
            const ts = nowFn();
            const newItem: PublicRepoItem = {
              id: itemId,
              fileId,
              title,
              description,
              subject,
              fileName: decoded.fileName,
              fileKind: decoded.fileKind,
              mimeType: decoded.mimeType,
              compressed: decoded.compressed,
              rawBytes: decoded.rawBytes,
              storedBytes: decoded.storedBytes,
              sha256: decoded.sha256,
              uploaderName,
              uploaderClientId,
              featured: false,
              downloadCount: 0,
              upvoterClientIds: [],
              summaryMeta: decoded.summaryMeta,
              createdAtMs: ts,
              updatedAtMs: ts,
            };
            doc.items.unshift(newItem);
            return { item: newItem };
          }
        );

        if (created.dup) {
          await deleteBlob(repoPath, `hub: rollback duplicate blob ${fileId}`);
          return {
            ok: false,
            status: 409,
            error: `仓库中已有完全相同的文件（${created.dup.title || created.dup.fileName}），无需重复上传。`,
            duplicateItem: created.dup,
          };
        }

        if (!params.isAdmin) {
          const nowMs = nowFn();
          publicUploadLimiter.record(`ip:${params.ip}`, nowMs);
          if (uploaderClientId) {
            publicUploadLimiter.record(`cid:${uploaderClientId}`, nowMs);
          }
        }

        return { ok: true, item: created.item! };
      } catch (err) {
        await deleteBlob(repoPath, `hub: rollback failed upload ${fileId}`);
        throw err;
      }
    },

    async recordRepoDownload(fileId: string): Promise<void> {
      const repo = await ensureRepoLoaded();
      const target = repo.items.find((it) => it.fileId === fileId);
      if (!target) return;
      target.downloadCount = (target.downloadCount || 0) + 1;
      pendingDownloadIncrements.set(
        target.id,
        (pendingDownloadIncrements.get(target.id) ?? 0) + 1
      );
      scheduleStatsFlush();
    },

    async toggleRepoUpvote(
      itemId: string,
      clientId: string
    ): Promise<
      | { ok: true; id: string; upvoteCount: number; upvoted: boolean }
      | { ok: false; status: number; error: string }
    > {
      const cleanCid = clientId.trim().slice(0, 80);
      if (!cleanCid) {
        return { ok: false, status: 400, error: '缺少客户端标识，无法点赞。' };
      }
      const repo = await ensureRepoLoaded();
      const target = repo.items.find((it) => it.id === itemId);
      if (!target) {
        return { ok: false, status: 404, error: '该共享条目不存在或已被删除。' };
      }
      const set = new Set(Array.isArray(target.upvoterClientIds) ? target.upvoterClientIds : []);
      let upvoted: boolean;
      if (set.has(cleanCid)) {
        set.delete(cleanCid);
        upvoted = false;
      } else {
        set.add(cleanCid);
        upvoted = true;
      }
      target.upvoterClientIds = Array.from(set);
      let overrides = pendingUpvoteOverrides.get(target.id);
      if (!overrides) {
        overrides = new Map();
        pendingUpvoteOverrides.set(target.id, overrides);
      }
      overrides.set(cleanCid, upvoted);
      scheduleStatsFlush();
      return {
        ok: true,
        id: target.id,
        upvoteCount: target.upvoterClientIds.length,
        upvoted,
      };
    },

    async deleteRepoItem(params: {
      itemId: string;
      isAdmin: boolean;
      clientId: string;
    }): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
      const repo = await ensureRepoLoaded();
      const target = repo.items.find((it) => it.id === params.itemId);
      if (!target) {
        return { ok: false, status: 404, error: '该共享条目不存在或已被删除。' };
      }
      const cleanCid = params.clientId.trim();
      const isOwner =
        Boolean(cleanCid) &&
        Boolean(target.uploaderClientId) &&
        cleanCid === target.uploaderClientId;
      if (!params.isAdmin && !isOwner) {
        return {
          ok: false,
          status: 403,
          error: '仅上传者本人或站长可删除该共享资源。',
        };
      }

      const removed = await mutateRepo(`hub: delete repo item ${target.title}`, (doc) => {
        const idx = doc.items.findIndex((it) => it.id === params.itemId);
        if (idx === -1) return null;
        const [item] = doc.items.splice(idx, 1);
        return item;
      });

      if (removed && SAFE_FILE_ID_RE.test(removed.fileId)) {
        await deleteBlob(
          `public-repo/files/${removed.fileId}.bin`,
          `hub: delete repo file ${removed.fileId}`
        );
      }
      return { ok: true };
    },

    async getPublicPoolEnabled(): Promise<boolean> {
      try {
        const repo = await ensureRepoLoaded();
        return typeof repo.publicPoolEnabled === 'boolean'
          ? repo.publicPoolEnabled
          : true;
      } catch {
        return true;
      }
    },

    async setPublicPoolEnabled(
      enabled: boolean
    ): Promise<{ enabled: boolean; storageMode: HubStorageMode }> {
      await mutateRepo(
        `hub: set publicPoolEnabled=${String(enabled)}`,
        (doc) => {
          doc.publicPoolEnabled = enabled;
        }
      );
      return { enabled, storageMode };
    },
  };
}

export function registerHubRoutes(app: Express): ReturnType<typeof createHubEngine> {
  const engine = createHubEngine();

  const requireAdmin = (req: Request, res: Response): boolean => {
    const pwd = String(req.headers['x-admin-password'] ?? '');
    const check = engine.verifyAdminFromHeader(pwd, getClientIp(req));
    if (!check.ok) {
      res.status(check.status).json({ error: check.error });
      return false;
    }
    return true;
  };

  const hasValidAdminHeader = (req: Request): boolean => {
    const pwd = String(req.headers['x-admin-password'] ?? '');
    if (!pwd) return false;
    const check = engine.verifyAdminFromHeader(pwd, getClientIp(req));
    return check.ok;
  };

  // === 1. Admin verification ===
  app.post('/api/hub/admin/verify', async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const repo = await engine.ensureRepoLoaded();
      res.json({
        ok: true,
        storageMode: engine.storageMode,
        allowPublicUpload: repo.allowPublicUpload,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '验证成功但读取仓库状态失败。',
      });
    }
  });

  // === 2. Public Announcements ===
  app.get('/api/announcements', async (_req, res) => {
    try {
      const doc = await engine.ensureAnnouncementsLoaded();
      const nowMs = engine.nowFn();
      const activeItems = filterAndSortActiveAnnouncements(doc.items, nowMs);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        items: activeItems,
        serverTimeMs: nowMs,
        storageMode: engine.storageMode,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '获取公告失败，请稍后重试。',
      });
    }
  });

  app.get('/api/announcements/files/:fileId', async (req, res) => {
    const fileId = String(req.params.fileId ?? '').trim();
    if (!SAFE_FILE_ID_RE.test(fileId)) {
      res.status(400).json({ error: '无效的附件 ID。' });
      return;
    }
    try {
      const doc = await engine.ensureAnnouncementsLoaded();
      const meta = doc.files[fileId];
      if (!meta) {
        res.status(404).json({ error: '该公告附件不存在或已被清理。' });
        return;
      }
      const data = await engine.readBlob(`announcements/files/${fileId}.bin`);
      if (!data) {
        res.status(404).json({ error: '附件内容未找到。' });
        return;
      }
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(meta.fileName)}`
      );
      if (meta.compressed) {
        res.setHeader('X-Hub-Compressed', 'gzip');
      }
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '拉取公告附件失败。',
      });
    }
  });

  // === 3. Admin Announcements ===
  app.get('/api/announcements/admin/list', async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const doc = await engine.ensureAnnouncementsLoaded();
      const nowMs = engine.nowFn();
      const sorted = [...doc.items]
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return b.updatedAtMs - a.updatedAtMs;
        })
        .map((item) => ({
          ...item,
          status: classifyAnnouncementStatus(item, nowMs),
        }));
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        items: sorted,
        serverTimeMs: nowMs,
        storageMode: engine.storageMode,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '获取站长公告列表失败。',
      });
    }
  });

  app.post('/api/announcements/admin/files', async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const decoded = decodeAndValidateUploadPayload({
        fileName: body.fileName,
        fileKind: body.fileKind,
        mimeType: body.mimeType,
        compressed: body.compressed,
        rawBytes: body.rawBytes,
        payloadBase64: body.payloadBase64,
        summaryMeta: body.summaryMeta,
      });
      if (!decoded.ok) {
        res.status(decoded.status).json({ error: decoded.error });
        return;
      }

      const fileId = generateId('af');
      const repoPath = `announcements/files/${fileId}.bin`;
      await engine.saveBlob(
        repoPath,
        decoded.buffer,
        `hub: upload announcement file ${decoded.fileName}`
      );

      const fileMeta: AnnouncementFileMeta = {
        fileId,
        fileName: decoded.fileName,
        fileKind: decoded.fileKind,
        mimeType: decoded.mimeType,
        compressed: decoded.compressed,
        rawBytes: decoded.rawBytes,
        storedBytes: decoded.storedBytes,
        sha256: decoded.sha256,
        summaryMeta: decoded.summaryMeta,
        createdAtMs: engine.nowFn(),
      };

      try {
        await engine.mutateAnnouncements(
          `hub: register announcement file ${decoded.fileName}`,
          (doc) => {
            doc.files[fileId] = fileMeta;
          }
        );
      } catch (err) {
        await engine.deleteBlob(repoPath, `hub: rollback announcement file ${fileId}`);
        throw err;
      }

      res.status(201).json({
        attachment: {
          ...fileMeta,
          source: 'announcement' as const,
        },
        storageMode: engine.storageMode,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '上传公告附件失败。',
      });
    }
  });

  app.post('/api/announcements/admin/items', async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const existingDoc = await engine.ensureAnnouncementsLoaded();
      const repoDoc = await engine.ensureRepoLoaded();
      const checked = engine.validateAndNormalizeAnnouncementBody(
        (req.body ?? {}) as Record<string, unknown>,
        existingDoc,
        repoDoc
      );
      if (!checked.ok) {
        res.status(400).json({ error: checked.error });
        return;
      }

      const created = await engine.mutateAnnouncements(
        `hub: create announcement ${checked.title}`,
        (doc) => {
          const ts = engine.nowFn();
          const item: AnnouncementItem = {
            id: generateId('ann'),
            title: checked.title,
            content: checked.content,
            badge: checked.badge,
            displayMode: checked.displayMode,
            pinned: checked.pinned,
            startAtMs: checked.startAtMs,
            endAtMs: checked.endAtMs,
            attachments: checked.attachments,
            createdAtMs: ts,
            updatedAtMs: ts,
          };
          doc.items.unshift(item);
          return item;
        }
      );

      res.status(201).json({
        item: {
          ...created,
          status: classifyAnnouncementStatus(created, engine.nowFn()),
        },
        storageMode: engine.storageMode,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '发布公告失败。',
      });
    }
  });

  app.put('/api/announcements/admin/items/:id', async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = String(req.params.id ?? '').trim();
    if (!SAFE_FILE_ID_RE.test(id)) {
      res.status(400).json({ error: '无效的公告 ID。' });
      return;
    }
    try {
      const existingDoc = await engine.ensureAnnouncementsLoaded();
      const repoDoc = await engine.ensureRepoLoaded();
      const checked = engine.validateAndNormalizeAnnouncementBody(
        (req.body ?? {}) as Record<string, unknown>,
        existingDoc,
        repoDoc
      );
      if (!checked.ok) {
        res.status(400).json({ error: checked.error });
        return;
      }

      const updated = await engine.mutateAnnouncements(
        `hub: update announcement ${checked.title}`,
        (doc) => {
          const idx = doc.items.findIndex((it) => it.id === id);
          if (idx === -1) return null;
          const prev = doc.items[idx];
          const next: AnnouncementItem = {
            ...prev,
            title: checked.title,
            content: checked.content,
            badge: checked.badge,
            displayMode: checked.displayMode,
            pinned: checked.pinned,
            startAtMs: checked.startAtMs,
            endAtMs: checked.endAtMs,
            attachments: checked.attachments,
            updatedAtMs: engine.nowFn(),
          };
          doc.items[idx] = next;
          return next;
        }
      );

      if (!updated) {
        res.status(404).json({ error: '公告不存在或已被删除。' });
        return;
      }

      const latestDoc = await engine.ensureAnnouncementsLoaded();
      void engine.cleanupOrphanedAnnouncementFiles(latestDoc);

      res.json({
        item: {
          ...updated,
          status: classifyAnnouncementStatus(updated, engine.nowFn()),
        },
        storageMode: engine.storageMode,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '更新公告失败。',
      });
    }
  });

  app.delete('/api/announcements/admin/items/:id', async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = String(req.params.id ?? '').trim();
    if (!SAFE_FILE_ID_RE.test(id)) {
      res.status(400).json({ error: '无效的公告 ID。' });
      return;
    }
    try {
      const removed = await engine.mutateAnnouncements(
        `hub: delete announcement ${id}`,
        (doc) => {
          const idx = doc.items.findIndex((it) => it.id === id);
          if (idx === -1) return null;
          const [item] = doc.items.splice(idx, 1);
          return item;
        }
      );

      if (!removed) {
        res.status(404).json({ error: '公告不存在或已被删除。' });
        return;
      }

      const latestDoc = await engine.ensureAnnouncementsLoaded();
      await engine.cleanupOrphanedAnnouncementFiles(latestDoc);

      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '删除公告失败。',
      });
    }
  });

  // === 4. Public Shared Repository ===
  app.get('/api/repo/items', async (_req, res) => {
    try {
      const doc = await engine.ensureRepoLoaded();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        items: doc.items,
        allowPublicUpload: doc.allowPublicUpload,
        storageMode: engine.storageMode,
        serverTimeMs: engine.nowFn(),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '获取共享仓库列表失败。',
      });
    }
  });

  app.post('/api/repo/items', async (req, res) => {
    try {
      const isAdmin = hasValidAdminHeader(req);
      const result = await engine.createRepoItem({
        body: (req.body ?? {}) as Record<string, unknown>,
        ip: getClientIp(req),
        isAdmin,
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(201).json({
        item: result.item,
        storageMode: engine.storageMode,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '上传共享文件失败，请稍后重试。',
      });
    }
  });

  app.get('/api/repo/files/:fileId', async (req, res) => {
    const fileId = String(req.params.fileId ?? '').trim();
    if (!SAFE_FILE_ID_RE.test(fileId)) {
      res.status(400).json({ error: '无效的文件 ID。' });
      return;
    }
    try {
      const doc = await engine.ensureRepoLoaded();
      const item = doc.items.find((it) => it.fileId === fileId);
      if (!item) {
        res.status(404).json({ error: '该共享文件不存在或已被删除。' });
        return;
      }
      const data = await engine.readBlob(`public-repo/files/${fileId}.bin`);
      if (!data) {
        res.status(404).json({ error: '共享文件内容未找到。' });
        return;
      }
      await engine.recordRepoDownload(fileId);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(item.fileName)}`
      );
      if (item.compressed) {
        res.setHeader('X-Hub-Compressed', 'gzip');
      }
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.send(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '拉取共享文件失败。',
      });
    }
  });

  app.post('/api/repo/items/:id/upvote', async (req, res) => {
    const id = String(req.params.id ?? '').trim();
    if (!SAFE_FILE_ID_RE.test(id)) {
      res.status(400).json({ error: '无效的条目 ID。' });
      return;
    }
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const clientId =
        typeof body.clientId === 'string'
          ? body.clientId
          : String(req.headers['x-client-id'] ?? '');
      const result = await engine.toggleRepoUpvote(id, clientId);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '点赞失败，请稍后重试。',
      });
    }
  });

  app.delete('/api/repo/items/:id', async (req, res) => {
    const id = String(req.params.id ?? '').trim();
    if (!SAFE_FILE_ID_RE.test(id)) {
      res.status(400).json({ error: '无效的条目 ID。' });
      return;
    }
    try {
      const isAdmin = hasValidAdminHeader(req);
      const clientId = String(req.headers['x-client-id'] ?? '');
      const result = await engine.deleteRepoItem({
        itemId: id,
        isAdmin,
        clientId,
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '删除共享条目失败。',
      });
    }
  });

  app.patch('/api/repo/admin/items/:id', async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = String(req.params.id ?? '').trim();
    if (!SAFE_FILE_ID_RE.test(id)) {
      res.status(400).json({ error: '无效的条目 ID。' });
      return;
    }
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const updated = await engine.mutateRepo(`hub: admin patch repo item ${id}`, (doc) => {
        const target = doc.items.find((it) => it.id === id);
        if (!target) return null;
        if (typeof body.featured === 'boolean') {
          target.featured = body.featured;
        }
        if (typeof body.title === 'string' && body.title.trim()) {
          target.title = body.title.trim().slice(0, 80);
        }
        if (typeof body.subject === 'string' && ALLOWED_SUBJECTS.has(body.subject.trim())) {
          target.subject = body.subject.trim();
        }
        if (typeof body.description === 'string') {
          target.description = body.description.trim().slice(0, 400);
        }
        target.updatedAtMs = engine.nowFn();
        return target;
      });
      if (!updated) {
        res.status(404).json({ error: '该共享条目不存在或已被删除。' });
        return;
      }
      res.json({ item: updated });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '更新共享条目失败。',
      });
    }
  });

  app.post('/api/repo/admin/settings', async (req, res) => {
    if (!requireAdmin(req, res)) return;
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.allowPublicUpload !== 'boolean') {
        res.status(400).json({ error: 'allowPublicUpload 必须为布尔值。' });
        return;
      }
      const nextValue = body.allowPublicUpload;
      await engine.mutateRepo(
        `hub: set allowPublicUpload=${String(nextValue)}`,
        (doc) => {
          doc.allowPublicUpload = nextValue;
        }
      );
      res.json({
        ok: true,
        allowPublicUpload: nextValue,
        storageMode: engine.storageMode,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : '更新仓库开关失败。',
      });
    }
  });

  return engine;
}

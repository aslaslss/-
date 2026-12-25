import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import type { Question, QuestionType } from '../types/quiz';

export const PUBLIC_LOBBY_ROOM_ID = 'public-lobby';
export const PUBLIC_LOBBY_LABEL = '医考公共自习室';

export const CHAT_ALLOWED_REACTIONS = ['👍', '🔥', '😂', '🤝', '🆘'] as const;
export type ChatReactionEmoji = (typeof CHAT_ALLOWED_REACTIONS)[number];

export const CHAT_MAX_TEXT_LENGTH = 500;
export const CHAT_MAX_NOTICE_LENGTH = 80;
export const CHAT_MAX_RAW_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const CHAT_MAX_IMAGE_BYTES = 450 * 1024; // 450 KB target for WebP screenshots
export const CHAT_SEND_COOLDOWN_MS = 1_200;
export const CHAT_POKE_COOLDOWN_MS = 10_000;
export const CHAT_MAX_RECENT_ROOMS = 5;

export const STUDY_CHAT_CLIENT_ID_KEY = 'med_quiz_study_chat_client_id_v2';
export const STUDY_CHAT_PROFILE_KEY = 'med_quiz_study_chat_profile_v2';
export const STUDY_CHAT_RECENT_ROOMS_KEY = 'med_quiz_study_chat_rooms_v2';
export const STUDY_CHAT_LAST_READ_SEQ_PREFIX = 'med_quiz_study_chat_seq_v2:';

export type ChatMessageKind =
  | 'text'
  | 'question'
  | 'file'
  | 'system'
  | 'pk'
  | 'blind_box'
  | 'battle_report'
  | 'note_card';
export type QuestionConsultMode = 'discuss' | 'quiz' | 'consult';
export type BattleReportSourceKind = 'mock_exam' | 'ranked' | 'tower' | 'defense';
export type ChatFileKind =
  | 'quiz_bank'
  | 'character_card'
  | 'image'
  | 'spreadsheet'
  | 'text_file';

export type PomodoroPhase = 'focus' | 'short_break' | 'custom';

export interface StudyChatProfile {
  nickname: string;
  avatarId: string;
  broadcastActivity: boolean;
}

export interface StudyChatRecentRoom {
  roomId: string;
  label: string;
  passphrase: string;
  isPublic: boolean;
  lastVisitedAtMs: number;
}

export interface ChatReplyRef {
  id: string;
  senderName: string;
  preview: string;
}

export interface ChatQuestionOption {
  key: string;
  text: string;
}

export interface ChatMatchingSubQuestion {
  id: string;
  stem: string;
  answer: string;
  explanation?: string;
}

export interface StudyChatQuestionPayload {
  questionId: string;
  bankName: string;
  chapterTitle: string;
  type: string;
  stem: string;
  options: ChatQuestionOption[];
  subQuestions?: ChatMatchingSubQuestion[];
  answerSummary: string;
  explanation: string;
  isQuizChallenge?: boolean;
  consultMode?: QuestionConsultMode;
  stuckNote?: string;
}

export interface ConsultOpinion {
  id: string;
  clientId: string;
  nickname: string;
  avatarId: string;
  equippedTitle?: string;
  isGoldTitle?: boolean;
  text: string;
  createdAtMs: number;
}

export interface QuestionConsultationState {
  opinions: ConsultOpinion[];
  adoptedOpinionId?: string;
  adoptedBy?: string;
  adoptedAtMs?: number;
}

export interface NoteCardPayload {
  questionId: string;
  bankName: string;
  stemSummary: string;
  answerSummary?: string;
  noteBody: string;
  likedByClientIds: string[];
}

export interface BlindBoxPayload {
  questionId: string;
  bankName: string;
  chapterTitle: string;
  type: string;
  stem: string;
  answerSummary: string;
  explanation: string;
  keyPoint?: string;
}

export interface BattleReportPayload {
  sourceKind: BattleReportSourceKind;
  title: string;
  scoreLabel: string;
  accuracy: number;
  detailLabel: string;
  streak: number;
  rankBadge?: string;
  equippedTitle?: string;
  isGoldTitle?: boolean;
}

export interface PkQuestionSnapshot {
  questionId: string;
  stem: string;
  type: 'single' | 'multiple';
  options: ChatQuestionOption[];
  correctKeys: string[];
  answerSummary: string;
  explanation: string;
}

export interface PkParticipantState {
  clientId: string;
  nickname: string;
  avatarId: string;
  equippedTitle?: string;
  isGoldTitle?: boolean;
  score: number;
  correctCount: number;
  answeredCount: number;
  totalTimeMs: number;
  finished: boolean;
  joinedAtMs: number;
  answersByIndex: Record<
    string,
    { selectedKeys: string[]; isCorrect: boolean; elapsedMs: number }
  >;
}

export interface PkRaceState {
  id: string;
  bankName: string;
  title: string;
  status: 'lobby' | 'running' | 'finished';
  perQuestionSec: number;
  createdByClientId: string;
  createdByName: string;
  createdAtMs: number;
  finishedAtMs?: number;
  questions: PkQuestionSnapshot[];
  participants: Record<string, PkParticipantState>;
  hardestQuestionIndex?: number;
}

export interface QuizChallengeVote {
  selectedKeys: string[];
  isCorrect: boolean;
  votedAtMs: number;
}

export interface QuizChallengeState {
  totalVoters: number;
  correctCount: number;
  optionCounts: Record<string, number>;
  firstCorrectName?: string;
  firstCorrectClientId?: string;
  votesByClient: Record<string, QuizChallengeVote>;
}

export interface ChatFileSummaryMeta {
  bankName?: string;
  questionCount?: number;
  characterName?: string;
  characterTitle?: string;
  width?: number;
  height?: number;
}

export interface ChatFilePayload {
  fileId: string;
  fileName: string;
  fileKind: ChatFileKind;
  mimeType: string;
  rawBytes: number;
  storedBytes: number;
  compressed: boolean;
  summaryMeta?: ChatFileSummaryMeta;
}

export interface StudyChatMessage {
  id: string;
  seq: number;
  roomId: string;
  senderClientId: string;
  senderName: string;
  avatarId: string;
  equippedTitle?: string;
  isGoldTitle?: boolean;
  kind: ChatMessageKind;
  text: string;
  createdAtMs: number;
  expiresAtMs: number;
  replyTo?: ChatReplyRef;
  reactions: Record<string, string[]>;
  questionPayload?: StudyChatQuestionPayload;
  quizChallenge?: QuizChallengeState;
  consultation?: QuestionConsultationState;
  noteCardPayload?: NoteCardPayload;
  blindBoxPayload?: BlindBoxPayload;
  battleReportPayload?: BattleReportPayload;
  pkState?: PkRaceState;
  filePayload?: ChatFilePayload;
}

export interface RoomMember {
  clientId: string;
  nickname: string;
  avatarId: string;
  equippedTitle?: string;
  isGoldTitle?: boolean;
  activityText?: string;
  presenceState?: 'in_room' | 'away';
  joinedAtMs: number;
  lastActiveMs: number;
}

export interface RoomPresenceSnapshot {
  roomId: string;
  members: RoomMember[];
  inRoomMembers: RoomMember[];
  awayOnlineMembers: RoomMember[];
  siteOnlineCount: number;
  inRoomCount: number;
}

export interface RoomNotice {
  text: string;
  updatedBy: string;
  updatedAtMs: number;
}

export interface RoomPomodoroState {
  active: boolean;
  paused: boolean;
  phase: PomodoroPhase;
  label: string;
  durationSec: number;
  remainingSec: number;
  endAtMs: number;
  startedBy: string;
  updatedAtMs: number;
}

export interface RoomInitEvent {
  roomId: string;
  latestSeq: number;
  incremental: boolean;
  messages: StudyChatMessage[];
  members: RoomMember[];
  inRoomMembers?: RoomMember[];
  awayOnlineMembers?: RoomMember[];
  siteOnlineCount?: number;
  inRoomCount?: number;
  notice: RoomNotice | null;
  pomodoro: RoomPomodoroState;
  serverTimeMs: number;
}

export interface TypingEventPayload {
  roomId: string;
  clientId: string;
  nickname: string;
  isTyping: boolean;
  atMs: number;
}

export interface PokeEventPayload {
  roomId: string;
  fromClientId: string;
  fromName: string;
  targetClientId: string;
  targetName: string;
  text: string;
  atMs: number;
}

export interface FileDetectorHooks {
  parseBank?: (jsonText: string) => { name: string; questions: unknown[] };
  parseCharacter?: (jsonText: string) => { name: string; title?: string };
}

export interface PreparedFileUpload {
  fileName: string;
  fileKind: ChatFileKind;
  mimeType: string;
  compressed: boolean;
  rawBytes: number;
  storedBytes: number;
  payloadBase64: string;
  summaryMeta?: ChatFileSummaryMeta;
}

const BUILTIN_AVATAR_IDS = [
  'builtin-lilu',
  'builtin-mentor',
  'builtin-hanari',
  'builtin-rinya',
  'builtin-milkfrog',
] as const;

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

const SENSITIVE_KEY_PATTERNS = [
  /apikey/i,
  /api_key/i,
  /gemini.*key/i,
  /custom.*key/i,
  /access.?token/i,
  /refresh.?token/i,
  /id.?token/i,
  /auth.?token/i,
  /^token$/i,
  /password/i,
  /passwd/i,
  /secret/i,
  /authorization/i,
  /auth.?header/i,
  /bearer/i,
  /cookie/i,
  /private.?key/i,
];

const PERSONAL_RECORD_KEYS = new Set([
  'progressById',
  'studyState',
  'examRecords',
  'questionNotes',
  'intimacyExp',
  'bonds',
  'chatHistory',
  'casualMessages',
  'wrongHistory',
  'wrongRecords',
  'dailyFortune',
  'unlockedAchievements',
  'gameRecords',
]);

function safeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore restricted storage environments
  }
  return null;
}

/** Deterministic lightweight 64-bit hex hash (zero WebCrypto dependency, works in Node & Browser). */
export function hashPassphraseToRoomId(passphrase: string): string {
  const normalized = (passphrase ?? '').trim();
  if (!normalized || normalized === PUBLIC_LOBBY_LABEL || normalized === PUBLIC_LOBBY_ROOM_ID) {
    return PUBLIC_LOBBY_ROOM_ID;
  }
  const bytes = strToU8(normalized);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < bytes.length; i += 1) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[bytes.length - 1 - i] ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  h1 ^= h1 >>> 16;
  h2 ^= h2 >>> 13;
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `secret-${hex1}${hex2}`;
}

export function resolveRoomFromInput(rawInput: string): {
  roomId: string;
  label: string;
  passphrase: string;
  isPublic: boolean;
} {
  const cleaned = (rawInput ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 32);
  if (!cleaned || cleaned === PUBLIC_LOBBY_LABEL || cleaned === PUBLIC_LOBBY_ROOM_ID) {
    return {
      roomId: PUBLIC_LOBBY_ROOM_ID,
      label: PUBLIC_LOBBY_LABEL,
      passphrase: '',
      isPublic: true,
    };
  }
  return {
    roomId: hashPassphraseToRoomId(cleaned),
    label: `暗号室 · ${cleaned}`,
    passphrase: cleaned,
    isPublic: false,
  };
}

export function generateDefaultNickname(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `医考同桌_${num}`;
}

export function sanitizeNickname(raw: string): string {
  const cleaned = (raw ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 24);
  return cleaned || generateDefaultNickname();
}

export function sanitizeAvatarId(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if ((BUILTIN_AVATAR_IDS as readonly string[]).includes(trimmed)) {
    return trimmed;
  }
  return BUILTIN_AVATAR_IDS[0];
}

export function getOrCreateChatClientId(): string {
  const storage = safeStorage();
  if (storage) {
    try {
      const existing = storage.getItem(STUDY_CHAT_CLIENT_ID_KEY);
      if (existing && SAFE_ID_RE.test(existing) && existing.length >= 8) {
        return existing;
      }
    } catch {
      // Ignore
    }
  }
  const fresh = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  if (storage) {
    try {
      storage.setItem(STUDY_CHAT_CLIENT_ID_KEY, fresh);
    } catch {
      // Ignore
    }
  }
  return fresh;
}

export function loadStudyChatProfile(): StudyChatProfile {
  const storage = safeStorage();
  if (storage) {
    try {
      const raw = storage.getItem(STUDY_CHAT_PROFILE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StudyChatProfile>;
        return {
          nickname: sanitizeNickname(parsed.nickname ?? ''),
          avatarId: sanitizeAvatarId(parsed.avatarId ?? BUILTIN_AVATAR_IDS[0]),
          broadcastActivity: Boolean(parsed.broadcastActivity),
        };
      }
    } catch {
      // Ignore corrupted profile
    }
  }
  const fresh: StudyChatProfile = {
    nickname: generateDefaultNickname(),
    avatarId: BUILTIN_AVATAR_IDS[0],
    broadcastActivity: false,
  };
  saveStudyChatProfile(fresh);
  return fresh;
}

export function saveStudyChatProfile(profile: StudyChatProfile): StudyChatProfile {
  const sanitized: StudyChatProfile = {
    nickname: sanitizeNickname(profile.nickname),
    avatarId: sanitizeAvatarId(profile.avatarId),
    broadcastActivity: Boolean(profile.broadcastActivity),
  };
  const storage = safeStorage();
  if (storage) {
    try {
      storage.setItem(STUDY_CHAT_PROFILE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore
    }
  }
  return sanitized;
}

export function loadRecentRooms(): StudyChatRecentRoom[] {
  const lobby: StudyChatRecentRoom = {
    roomId: PUBLIC_LOBBY_ROOM_ID,
    label: PUBLIC_LOBBY_LABEL,
    passphrase: '',
    isPublic: true,
    lastVisitedAtMs: 0,
  };
  const storage = safeStorage();
  if (!storage) return [lobby];
  try {
    const raw = storage.getItem(STUDY_CHAT_RECENT_ROOMS_KEY);
    if (!raw) return [lobby];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [lobby];
    const valid: StudyChatRecentRoom[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const roomId = typeof item.roomId === 'string' ? item.roomId.trim() : '';
      const label = typeof item.label === 'string' ? item.label.trim().slice(0, 32) : '';
      if (!roomId || !SAFE_ID_RE.test(roomId) || !label) continue;
      valid.push({
        roomId,
        label,
        passphrase: typeof item.passphrase === 'string' ? item.passphrase.slice(0, 32) : '',
        isPublic: roomId === PUBLIC_LOBBY_ROOM_ID,
        lastVisitedAtMs:
          typeof item.lastVisitedAtMs === 'number' && Number.isFinite(item.lastVisitedAtMs)
            ? item.lastVisitedAtMs
            : 0,
      });
    }
    if (!valid.some((r) => r.roomId === PUBLIC_LOBBY_ROOM_ID)) {
      valid.unshift(lobby);
    }
    return valid.slice(0, CHAT_MAX_RECENT_ROOMS);
  } catch {
    return [lobby];
  }
}

export function loadActiveRoom(): {
  roomId: string;
  label: string;
  passphrase: string;
  isPublic: boolean;
} {
  const recent = loadRecentRooms();
  const first = recent[0];
  if (first && first.roomId) {
    return {
      roomId: first.roomId,
      label: first.label,
      passphrase: first.passphrase,
      isPublic: first.isPublic,
    };
  }
  return {
    roomId: PUBLIC_LOBBY_ROOM_ID,
    label: PUBLIC_LOBBY_LABEL,
    passphrase: '',
    isPublic: true,
  };
}

export function recordRecentRoom(
  room: Omit<StudyChatRecentRoom, 'lastVisitedAtMs'>,
  nowMs = Date.now()
): StudyChatRecentRoom[] {
  const existing = loadRecentRooms().filter((r) => r.roomId !== room.roomId);
  const next: StudyChatRecentRoom[] = [
    {
      roomId: room.roomId,
      label: room.label.slice(0, 32),
      passphrase: room.passphrase.slice(0, 32),
      isPublic: room.roomId === PUBLIC_LOBBY_ROOM_ID,
      lastVisitedAtMs: nowMs,
    },
    ...existing,
  ].slice(0, CHAT_MAX_RECENT_ROOMS);

  const storage = safeStorage();
  if (storage) {
    try {
      storage.setItem(STUDY_CHAT_RECENT_ROOMS_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }
  return next;
}

export function loadRoomLastReadSeq(roomId: string): number {
  const storage = safeStorage();
  if (!storage) return 0;
  try {
    const raw = storage.getItem(`${STUDY_CHAT_LAST_READ_SEQ_PREFIX}${roomId}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

export function saveRoomLastReadSeq(roomId: string, seq: number): void {
  const storage = safeStorage();
  if (!storage || !Number.isFinite(seq) || seq <= 0) return;
  try {
    storage.setItem(`${STUDY_CHAT_LAST_READ_SEQ_PREFIX}${roomId}`, String(Math.floor(seq)));
  } catch {
    // Ignore
  }
}

/** Recursively strips sensitive API keys, tokens, passwords, and personal study records. */
export function sanitizeSensitiveJsonForChat<T = unknown>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeSensitiveJsonForChat(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (PERSONAL_RECORD_KEYS.has(key)) continue;
      if (SENSITIVE_KEY_PATTERNS.some((re) => re.test(key))) continue;
      out[key] = sanitizeSensitiveJsonForChat(val);
    }
    return out as T;
  }
  return value;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'));
  }
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function compressTextToGzipBase64(text: string): {
  base64: string;
  rawBytes: number;
  storedBytes: number;
} {
  const rawU8 = strToU8(text);
  const gz = gzipSync(rawU8, { level: 6 });
  return {
    base64: bytesToBase64(gz),
    rawBytes: rawU8.byteLength,
    storedBytes: gz.byteLength,
  };
}

export function decompressGzipBase64ToText(base64: string): string {
  const gz = base64ToBytes(base64);
  const raw = gunzipSync(gz);
  return strFromU8(raw);
}

export function prepareTextOrJsonFileUpload(
  fileName: string,
  rawText: string,
  detectors?: FileDetectorHooks
): PreparedFileUpload {
  const safeName = fileName.replace(/[\\/:*?"<>|\r\n\t]+/g, '_').trim().slice(0, 120);
  const lower = safeName.toLowerCase();
  const isJson = lower.endsWith('.json');
  const isTxt = lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.csv');

  if (!isJson && !isTxt) {
    throw new Error('不支持的文本文件格式');
  }

  const initialBytes = strToU8(rawText).byteLength;
  if (initialBytes > CHAT_MAX_RAW_FILE_BYTES) {
    throw new Error(
      `文件体积 ${formatFileSize(initialBytes)} 超过单文件 5 MB 上限，请拆分后再发送`
    );
  }

  let finalText = rawText;
  let fileKind: ChatFileKind = lower.endsWith('.csv') ? 'spreadsheet' : 'text_file';
  let summaryMeta: ChatFileSummaryMeta | undefined;

  if (isJson) {
    try {
      const parsed = JSON.parse(rawText);
      const sanitized = sanitizeSensitiveJsonForChat(parsed);
      finalText = JSON.stringify(sanitized);
    } catch {
      throw new Error('JSON 文件格式解析失败，请检查文件是否完整');
    }

    if (detectors?.parseBank) {
      try {
        const bank = detectors.parseBank(finalText);
        if (bank && Array.isArray(bank.questions) && bank.questions.length > 0) {
          fileKind = 'quiz_bank';
          summaryMeta = {
            bankName: String(bank.name || safeName.replace(/\.json$/i, '')).slice(0, 100),
            questionCount: bank.questions.length,
          };
        }
      } catch {
        // Not a quiz bank, continue checking character card
      }
    }

    if (fileKind === 'text_file' && detectors?.parseCharacter) {
      try {
        const card = detectors.parseCharacter(finalText);
        if (card && typeof card.name === 'string' && card.name.trim()) {
          fileKind = 'character_card';
          summaryMeta = {
            characterName: card.name.trim().slice(0, 60),
            characterTitle: (card.title ?? '').trim().slice(0, 80),
          };
        }
      } catch {
        // Keep as plain text_file
      }
    }
  }

  const { base64, rawBytes, storedBytes } = compressTextToGzipBase64(finalText);
  if (storedBytes > CHAT_MAX_RAW_FILE_BYTES) {
    throw new Error('压缩后文件仍超过 5 MB 上限，请拆分后发送');
  }

  const mimeType = isJson
    ? 'application/json; charset=utf-8'
    : lower.endsWith('.md')
    ? 'text/markdown; charset=utf-8'
    : lower.endsWith('.csv')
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

export function prepareBinaryFileUpload(
  fileName: string,
  mimeType: string,
  bytes: Uint8Array
): PreparedFileUpload {
  const safeName = fileName.replace(/[\\/:*?"<>|\r\n\t]+/g, '_').trim().slice(0, 120);
  const lower = safeName.toLowerCase();
  if (bytes.byteLength <= 0) {
    throw new Error('文件内容为空');
  }
  if (bytes.byteLength > CHAT_MAX_RAW_FILE_BYTES) {
    throw new Error(`文件体积 ${formatFileSize(bytes.byteLength)} 超过 5 MB 上限`);
  }

  const isSpreadsheet = lower.endsWith('.xlsx') || lower.endsWith('.csv');
  const isImage =
    lower.endsWith('.webp') ||
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg');

  if (!isSpreadsheet && !isImage) {
    throw new Error('仅支持 .json / .txt / .md / .xlsx / .csv 与图片截图');
  }

  return {
    fileName: safeName,
    fileKind: isImage ? 'image' : 'spreadsheet',
    mimeType:
      mimeType ||
      (isImage
        ? 'image/webp'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
    compressed: false,
    rawBytes: bytes.byteLength,
    storedBytes: bytes.byteLength,
    payloadBase64: bytesToBase64(bytes),
  };
}

/** Browser-only Canvas compressor: rescales & converts screenshots to WebP <= 450 KB. */
export async function compressImageFileToWebp(file: File): Promise<PreparedFileUpload> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('当前环境不支持图片压缩');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('图片读取失败，请确认图片未损坏'));
      el.src = objectUrl;
    });

    const maxEdge = 1600;
    let width = img.naturalWidth || img.width || 800;
    let height = img.naturalHeight || img.height || 600;
    if (width > maxEdge || height > maxEdge) {
      const ratio = Math.min(maxEdge / width, maxEdge / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('浏览器画布初始化失败');
    }

    const renderToBlob = async (w: number, h: number, quality: number): Promise<Blob> => {
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/webp', quality)
      );
      if (blob) return blob;
      // Fallback to JPEG if browser lacks WebP encoder
      const fallback = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
      );
      if (!fallback) throw new Error('图片压缩编码失败');
      return fallback;
    };

    let quality = 0.84;
    let curW = width;
    let curH = height;
    let blob = await renderToBlob(curW, curH, quality);

    for (let step = 0; step < 5 && blob.size > CHAT_MAX_IMAGE_BYTES; step += 1) {
      if (quality > 0.45) {
        quality = Math.max(0.42, quality - 0.14);
      } else {
        curW = Math.max(320, Math.round(curW * 0.8));
        curH = Math.max(320, Math.round(curH * 0.8));
      }
      blob = await renderToBlob(curW, curH, quality);
    }

    if (blob.size > CHAT_MAX_RAW_FILE_BYTES) {
      throw new Error('图片压缩后仍过大，请裁剪后重试');
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const baseName = (file.name || `screenshot_${Date.now()}`)
      .replace(/\.[^.]+$/, '')
      .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
      .slice(0, 80);
    const ext = blob.type === 'image/jpeg' ? '.jpg' : '.webp';

    return {
      fileName: `${baseName || 'screenshot'}${ext}`,
      fileKind: 'image',
      mimeType: blob.type || 'image/webp',
      compressed: false,
      rawBytes: file.size || bytes.byteLength,
      storedBytes: bytes.byteLength,
      payloadBase64: bytesToBase64(bytes),
      summaryMeta: {
        width: curW,
        height: curH,
      },
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function buildQuestionCardPayload(
  question: Question,
  bankName: string,
  chapterTitle: string,
  isQuizChallenge = false,
  opts?: { consultMode?: QuestionConsultMode; stuckNote?: string }
): StudyChatQuestionPayload {
  const options: ChatQuestionOption[] = Array.isArray(question.options)
    ? question.options.slice(0, 10).map((opt) => ({
        key: String(opt.key ?? '').trim().toUpperCase().slice(0, 8),
        text: String(opt.text ?? '').trim().slice(0, 260),
      }))
    : [];

  const subQuestions: ChatMatchingSubQuestion[] = Array.isArray(question.subQuestions)
    ? question.subQuestions.slice(0, 12).map((sq, idx) => ({
        id: String(sq.id ?? `sub-${idx + 1}`).trim().slice(0, 32) || `sub-${idx + 1}`,
        stem: String(sq.stem ?? '').trim().slice(0, 500),
        answer: String(sq.answer ?? '').trim().toUpperCase().slice(0, 8),
        ...(sq.explanation ? { explanation: String(sq.explanation).trim().slice(0, 600) } : {}),
      }))
    : [];

  let answerSummary = String(question.answerSummary ?? '').trim();
  if (!answerSummary) {
    if (question.type === 'matching' && subQuestions.length > 0) {
      answerSummary = subQuestions
        .map((sq, idx) => `${idx + 1}.${sq.answer || '?'}`)
        .join('  ');
    } else if (question.type === 'single' || question.type === 'multiple') {
      answerSummary = (question.correctAnswers ?? []).join('、');
    } else if (question.type === 'fill_blank') {
      const blanks = question.answers ?? [];
      if (blanks.length > 0) {
        answerSummary = blanks
          .map((alts, idx) => `第${idx + 1}空：${alts.join(' / ')}`)
          .join('；');
      }
    } else {
      answerSummary = (question.correctAnswers ?? []).join('、');
    }
  } else if (
    (question.type === 'single' || question.type === 'multiple') &&
    (question.correctAnswers?.length ?? 0) > 0 &&
    !/[A-H]/i.test(answerSummary)
  ) {
    answerSummary = `${question.correctAnswers.join('、')}（${answerSummary}）`;
  }

  const canQuiz = options.length >= 2 && question.type !== 'matching';
  const consultMode: QuestionConsultMode =
    opts?.consultMode ?? (isQuizChallenge && canQuiz ? 'quiz' : 'discuss');
  const resolvedQuiz = (consultMode === 'quiz' || Boolean(isQuizChallenge)) && canQuiz;
  const stuckNote = opts?.stuckNote?.trim().slice(0, 140) || '';

  return {
    questionId: String(question.id || 'q').slice(0, 128),
    bankName: String(bankName || '当前题库').slice(0, 100),
    chapterTitle: String(chapterTitle || question.chapterLabel || '').slice(0, 120),
    type: String(question.type || 'single').slice(0, 32),
    stem: String(question.stem || '').trim().slice(0, 1600),
    options,
    ...(subQuestions.length > 0 ? { subQuestions } : {}),
    answerSummary: String(answerSummary || '详见解析').trim().slice(0, 600),
    explanation: String(question.explanation || '').trim().slice(0, 2000),
    isQuizChallenge: resolvedQuiz,
    consultMode: resolvedQuiz ? 'quiz' : consultMode,
    ...(stuckNote ? { stuckNote } : {}),
  };
}

/** Pick up to `count` objective single/multiple questions for a 5-question timed PK race. */
export function pickPkQuestionsFromBank(
  questions: Question[],
  count = 5
): PkQuestionSnapshot[] {
  const candidates = questions.filter((q) => {
    if (q.type !== 'single' && q.type !== 'multiple') return false;
    if (!Array.isArray(q.options) || q.options.length < 2) return false;
    const keys = (q.correctAnswers ?? [])
      .map((k) => String(k ?? '').trim().toUpperCase())
      .filter((k) => /^[A-H]$/.test(k));
    return keys.length > 0;
  });
  const pool = [...candidates];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.max(1, Math.min(5, count))).map((q) => {
    const correctKeys = Array.from(
      new Set(
        (q.correctAnswers ?? [])
          .map((k) => String(k ?? '').trim().toUpperCase())
          .filter((k) => /^[A-H]$/.test(k))
      )
    ).sort();
    const answerSummary =
      String(q.answerSummary ?? '').trim() || correctKeys.join('、');
    return {
      questionId: String(q.id || 'pkq').slice(0, 128),
      stem: String(q.stem || '').trim().slice(0, 800),
      type: q.type === 'multiple' ? 'multiple' : 'single',
      options: (q.options ?? []).slice(0, 8).map((opt) => ({
        key: String(opt.key ?? '').trim().toUpperCase().slice(0, 8),
        text: String(opt.text ?? '').trim().slice(0, 240),
      })),
      correctKeys,
      answerSummary: answerSummary.slice(0, 240),
      explanation: String(q.explanation || '').trim().slice(0, 1000),
    };
  });
}

/** Pick a question for the Random Recall Blind Box (prioritize term / short / single). */
export function pickBlindBoxQuestion(
  questions: Question[],
  bankName: string,
  chapterTitleById?: Map<string, string>
): BlindBoxPayload | null {
  if (!Array.isArray(questions) || questions.length === 0) return null;
  const termShort = questions.filter((q) => q.type === 'term' || q.type === 'short');
  const fallbackObj = questions.filter((q) => q.type === 'single' || q.type === 'fill_blank');
  const pool =
    termShort.length > 0
      ? termShort
      : fallbackObj.length > 0
      ? fallbackObj
      : questions;
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  if (!chosen) return null;
  const chapterTitle =
    chapterTitleById?.get(chosen.chapterId) ?? chosen.chapterLabel ?? '';
  let answerSummary = String(chosen.answerSummary ?? '').trim();
  if (!answerSummary) {
    if (chosen.type === 'fill_blank' && Array.isArray(chosen.answers)) {
      answerSummary = chosen.answers
        .map((alts, i) => `第${i + 1}空：${alts.join(' / ')}`)
        .join('；');
    } else if (Array.isArray(chosen.correctAnswers) && chosen.correctAnswers.length > 0) {
      answerSummary = chosen.correctAnswers.join('、');
    }
  }
  const keyPoint =
    typeof chosen.keyPoint === 'string' && chosen.keyPoint.trim()
      ? chosen.keyPoint.trim().slice(0, 160)
      : undefined;
  return {
    questionId: String(chosen.id || 'bb').slice(0, 128),
    bankName: String(bankName || '当前题库').slice(0, 80),
    chapterTitle: String(chapterTitle).slice(0, 100),
    type: String(chosen.type || 'term').slice(0, 32),
    stem: String(chosen.stem || '').trim().slice(0, 1200),
    answerSummary: String(answerSummary || chosen.explanation || '详见解析').trim().slice(0, 900),
    explanation: String(chosen.explanation || '').trim().slice(0, 1600),
    ...(keyPoint ? { keyPoint } : {}),
  };
}

export function extractOptionKeysFromAnswerSummary(answerSummary: string): string[] {
  const matches = (answerSummary ?? '').toUpperCase().match(/[A-H]/g) ?? [];
  return Array.from(new Set(matches)).sort();
}

export function gradeInlineQuestionOption(
  payload: StudyChatQuestionPayload,
  selectedKeys: string[]
): { isCorrect: boolean; correctKeys: string[] } {
  const correctKeys = extractOptionKeysFromAnswerSummary(payload.answerSummary);
  const normalizedSelected = Array.from(
    new Set(selectedKeys.map((k) => k.trim().toUpperCase()).filter(Boolean))
  ).sort();
  const isCorrect =
    correctKeys.length > 0 &&
    correctKeys.length === normalizedSelected.length &&
    correctKeys.every((k, i) => k === normalizedSelected[i]);
  return { isCorrect, correctKeys };
}

/** Idempotent message list merger sorted by room seq (protects against reconnect duplicates). */
export function mergeIncomingMessages(
  existing: StudyChatMessage[],
  incoming: StudyChatMessage[],
  maxCount = 200
): StudyChatMessage[] {
  const byId = new Map<string, StudyChatMessage>();
  for (const m of existing) {
    byId.set(m.id, m);
  }
  for (const m of incoming) {
    byId.set(m.id, m);
  }
  const merged = Array.from(byId.values()).sort((a, b) => a.seq - b.seq);
  return merged.length > maxCount ? merged.slice(merged.length - maxCount) : merged;
}

export function formatQuestionTypeLabel(type: QuestionType | string): string {
  switch (type) {
    case 'single':
      return '单选题';
    case 'multiple':
      return '多选题';
    case 'matching':
      return '配伍题';
    case 'fill_blank':
      return '填空题';
    case 'term':
      return '名词解释';
    case 'short':
      return '简答题';
    case 'case':
      return '综合计算/案例';
    default:
      return String(type || '题目');
  }
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatChatTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return `${hh}:${mm}`;
  const mon = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${mon}-${day} ${hh}:${mm}`;
}

export function formatCountdownMmSs(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function getChatFileRawUrl(fileId: string): string {
  return `/api/chat/files/${encodeURIComponent(fileId)}`;
}

// ============================================================================
// Same-Origin REST + SSE Transport (/api/chat/*)
// ============================================================================

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `请求失败（HTTP ${res.status}）`);
  }
  return data;
}

export interface RoomStreamHandlers {
  onStatusChange?: (status: 'connecting' | 'connected' | 'reconnecting') => void;
  onInit: (data: RoomInitEvent) => void;
  onMessageCreated: (message: StudyChatMessage) => void;
  onMessageUpdated: (message: StudyChatMessage) => void;
  onMessageDeleted: (msgId: string) => void;
  onPresence: (members: RoomMember[]) => void;
  onPresenceSnapshot?: (snapshot: RoomPresenceSnapshot) => void;
  onPkUpdated?: (message: StudyChatMessage) => void;
  onTyping: (event: TypingEventPayload) => void;
  onPoke: (event: PokeEventPayload) => void;
  onNoticeUpdated: (notice: RoomNotice | null) => void;
  onPomodoroUpdated: (pomodoro: RoomPomodoroState, serverTimeMs: number) => void;
}

export function createConnectionId(prefix = 'conn'): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'conn';
  const rand =
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;
  return `${safePrefix}_${Date.now().toString(36)}_${rand}`.slice(0, 64);
}

function sendBeaconJson(url: string, payload: Record<string, string>): void {
  const body = JSON.stringify(payload);
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob =
        typeof Blob !== 'undefined'
          ? new Blob([body], { type: 'text/plain;charset=UTF-8' })
          : body;
      const queued = navigator.sendBeacon(url, blob);
      if (queued) return;
    }
  } catch {
    // Fall through to keepalive fetch fallback
  }
  try {
    if (typeof fetch === 'function') {
      void fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {
        // Ignore abort / network errors during unload
      });
    }
  } catch {
    // Ignore unload fetch errors
  }
}

export function sendRoomLeaveBeacon(
  roomId: string,
  clientId: string,
  connectionId: string
): void {
  sendBeaconJson(`/api/chat/rooms/${encodeURIComponent(roomId)}/leave`, {
    clientId,
    connectionId,
  });
}

export function sendSitePresenceLeaveBeacon(
  clientId: string,
  connectionId: string
): void {
  sendBeaconJson('/api/chat/site-presence/leave', {
    clientId,
    connectionId,
  });
}

export function connectRoomStream(opts: {
  roomId: string;
  clientId: string;
  nickname: string;
  avatarId: string;
  equippedTitle?: string;
  isGoldTitle?: boolean;
  activityText?: string;
  getSinceSeq: () => number;
  handlers: RoomStreamHandlers;
}): () => void {
  let closed = false;
  let es: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let currentConnectionId: string | null = null;
  let leaveSentForCurrent = false;

  const flushLeaveForCurrent = () => {
    if (!currentConnectionId || leaveSentForCurrent) return;
    leaveSentForCurrent = true;
    sendRoomLeaveBeacon(opts.roomId, opts.clientId, currentConnectionId);
  };

  const closeActiveSource = () => {
    if (es) {
      es.close();
      es = null;
    }
  };

  const openStream = () => {
    if (closed || typeof EventSource === 'undefined') return;
    opts.handlers.onStatusChange?.(attempt === 0 ? 'connecting' : 'reconnecting');

    const connectionId = createConnectionId('rc');
    currentConnectionId = connectionId;
    leaveSentForCurrent = false;

    const params = new URLSearchParams({
      clientId: opts.clientId,
      connectionId,
      nickname: opts.nickname,
      avatarId: opts.avatarId,
      sinceSeq: String(Math.max(0, Math.floor(opts.getSinceSeq()))),
    });
    if (opts.equippedTitle) params.set('equippedTitle', opts.equippedTitle);
    if (opts.isGoldTitle) params.set('isGoldTitle', '1');
    if (opts.activityText) params.set('activityText', opts.activityText);
    const url = `/api/chat/rooms/${encodeURIComponent(opts.roomId)}/stream?${params.toString()}`;
    const source = new EventSource(url);
    es = source;

    source.addEventListener('init', (ev) => {
      attempt = 0;
      opts.handlers.onStatusChange?.('connected');
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as RoomInitEvent;
        opts.handlers.onInit(parsed);
      } catch {
        // Ignore malformed frame
      }
    });

    source.addEventListener('message_created', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { message: StudyChatMessage };
        if (parsed.message) opts.handlers.onMessageCreated(parsed.message);
      } catch {
        // Ignore
      }
    });

    source.addEventListener('message_updated', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { message: StudyChatMessage };
        if (parsed.message) opts.handlers.onMessageUpdated(parsed.message);
      } catch {
        // Ignore
      }
    });

    source.addEventListener('message_deleted', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { msgId: string };
        if (parsed.msgId) opts.handlers.onMessageDeleted(parsed.msgId);
      } catch {
        // Ignore
      }
    });

    source.addEventListener('presence', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as Partial<RoomPresenceSnapshot>;
        const inRoom = Array.isArray(parsed.inRoomMembers)
          ? parsed.inRoomMembers
          : Array.isArray(parsed.members)
          ? parsed.members
          : [];
        const away = Array.isArray(parsed.awayOnlineMembers) ? parsed.awayOnlineMembers : [];
        opts.handlers.onPresence(inRoom);
        opts.handlers.onPresenceSnapshot?.({
          roomId: parsed.roomId ?? opts.roomId,
          members: inRoom,
          inRoomMembers: inRoom,
          awayOnlineMembers: away,
          siteOnlineCount:
            typeof parsed.siteOnlineCount === 'number' ? parsed.siteOnlineCount : inRoom.length,
          inRoomCount: typeof parsed.inRoomCount === 'number' ? parsed.inRoomCount : inRoom.length,
        });
      } catch {
        // Ignore
      }
    });

    source.addEventListener('pk_updated', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { message?: StudyChatMessage };
        if (parsed.message) {
          opts.handlers.onPkUpdated?.(parsed.message);
          opts.handlers.onMessageUpdated(parsed.message);
        }
      } catch {
        // Ignore
      }
    });

    source.addEventListener('typing', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as TypingEventPayload;
        opts.handlers.onTyping(parsed);
      } catch {
        // Ignore
      }
    });

    source.addEventListener('poke', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as PokeEventPayload;
        opts.handlers.onPoke(parsed);
      } catch {
        // Ignore
      }
    });

    source.addEventListener('notice_updated', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as { notice: RoomNotice | null };
        opts.handlers.onNoticeUpdated(parsed.notice ?? null);
      } catch {
        // Ignore
      }
    });

    source.addEventListener('pomodoro_updated', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          pomodoro: RoomPomodoroState;
          serverTimeMs: number;
        };
        if (parsed.pomodoro) {
          opts.handlers.onPomodoroUpdated(parsed.pomodoro, parsed.serverTimeMs ?? Date.now());
        }
      } catch {
        // Ignore
      }
    });

    source.onerror = () => {
      if (closed) return;
      const failedConnId = connectionId;
      source.close();
      if (es === source) es = null;
      if (currentConnectionId === failedConnId && !leaveSentForCurrent) {
        leaveSentForCurrent = true;
        sendRoomLeaveBeacon(opts.roomId, opts.clientId, failedConnId);
      }
      attempt += 1;
      opts.handlers.onStatusChange?.('reconnecting');
      const delayMs = Math.min(10_000, 1_500 * Math.pow(1.6, Math.min(attempt - 1, 4)));
      retryTimer = setTimeout(() => {
        retryTimer = null;
        openStream();
      }, delayMs);
    };
  };

  const handlePageHide = () => {
    if (closed) return;
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    flushLeaveForCurrent();
    closeActiveSource();
  };

  const handleBeforeUnload = () => {
    if (closed) return;
    flushLeaveForCurrent();
  };

  const handlePageShow = (ev: Event) => {
    if (closed) return;
    const persisted = Boolean((ev as PageTransitionEvent).persisted);
    if (persisted && !es) {
      attempt = 0;
      openStream();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pageshow', handlePageShow);
  }

  openStream();

  return () => {
    closed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pageshow', handlePageShow);
    }
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    flushLeaveForCurrent();
    closeActiveSource();
  };
}

export interface SiteRoomUnreadEvent {
  roomId: string;
  seq: number;
  senderClientId: string;
  createdAtMs?: number;
  isSnapshot?: boolean;
}

export function connectSitePresenceStream(opts: {
  clientId: string;
  onOnlineCount: (count: number) => void;
  onRoomUnread?: (ev: SiteRoomUnreadEvent) => void;
  activeRoomId?: string;
  nickname?: string;
  avatarId?: string;
  equippedTitle?: string;
  isGoldTitle?: boolean;
  activityText?: string;
}): () => void {
  let closed = false;
  let es: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let currentConnectionId: string | null = null;
  let leaveSentForCurrent = false;

  const flushLeaveForCurrent = () => {
    if (!currentConnectionId || leaveSentForCurrent) return;
    leaveSentForCurrent = true;
    sendSitePresenceLeaveBeacon(opts.clientId, currentConnectionId);
  };

  const closeActiveSource = () => {
    if (es) {
      es.close();
      es = null;
    }
  };

  const openStream = () => {
    if (closed || typeof EventSource === 'undefined') return;
    const connectionId = createConnectionId('sc');
    currentConnectionId = connectionId;
    leaveSentForCurrent = false;

    const params = new URLSearchParams({
      clientId: opts.clientId,
      connectionId,
      activeRoomId: opts.activeRoomId || PUBLIC_LOBBY_ROOM_ID,
    });
    if (opts.nickname) params.set('nickname', opts.nickname);
    if (opts.avatarId) params.set('avatarId', opts.avatarId);
    if (opts.equippedTitle) params.set('equippedTitle', opts.equippedTitle);
    if (opts.isGoldTitle) params.set('isGoldTitle', '1');
    if (opts.activityText) params.set('activityText', opts.activityText);
    const source = new EventSource(`/api/chat/site-presence/stream?${params.toString()}`);
    es = source;

    source.addEventListener('site_presence', (ev) => {
      attempt = 0;
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          onlineCount?: number;
          roomId?: string;
          roomLatestSeq?: number;
          roomLastSenderClientId?: string;
          roomLastMessageAtMs?: number;
        };
        if (typeof parsed.onlineCount === 'number' && Number.isFinite(parsed.onlineCount)) {
          opts.onOnlineCount(Math.max(0, Math.floor(parsed.onlineCount)));
        }
        if (
          opts.onRoomUnread &&
          typeof parsed.roomId === 'string' &&
          parsed.roomId &&
          typeof parsed.roomLatestSeq === 'number' &&
          Number.isFinite(parsed.roomLatestSeq) &&
          parsed.roomLatestSeq > 0
        ) {
          opts.onRoomUnread({
            roomId: parsed.roomId,
            seq: Math.floor(parsed.roomLatestSeq),
            senderClientId:
              typeof parsed.roomLastSenderClientId === 'string'
                ? parsed.roomLastSenderClientId
                : '',
            createdAtMs:
              typeof parsed.roomLastMessageAtMs === 'number' &&
              Number.isFinite(parsed.roomLastMessageAtMs)
                ? parsed.roomLastMessageAtMs
                : undefined,
            isSnapshot: true,
          });
        }
      } catch {
        // Ignore malformed SSE frame
      }
    });

    source.addEventListener('room_unread', (ev) => {
      if (!opts.onRoomUnread) return;
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          roomId?: string;
          seq?: number;
          senderClientId?: string;
          createdAtMs?: number;
        };
        if (
          typeof parsed.roomId === 'string' &&
          parsed.roomId &&
          typeof parsed.seq === 'number' &&
          Number.isFinite(parsed.seq) &&
          parsed.seq > 0
        ) {
          opts.onRoomUnread({
            roomId: parsed.roomId,
            seq: Math.floor(parsed.seq),
            senderClientId:
              typeof parsed.senderClientId === 'string' ? parsed.senderClientId : '',
            createdAtMs:
              typeof parsed.createdAtMs === 'number' &&
              Number.isFinite(parsed.createdAtMs)
                ? parsed.createdAtMs
                : undefined,
            isSnapshot: false,
          });
        }
      } catch {
        // Ignore malformed SSE frame
      }
    });

    source.onerror = () => {
      if (closed) return;
      const failedConnId = connectionId;
      source.close();
      if (es === source) es = null;
      if (currentConnectionId === failedConnId && !leaveSentForCurrent) {
        leaveSentForCurrent = true;
        sendSitePresenceLeaveBeacon(opts.clientId, failedConnId);
      }
      attempt += 1;
      const delayMs = Math.min(15_000, 2_000 * Math.pow(1.6, Math.min(attempt - 1, 4)));
      retryTimer = setTimeout(() => {
        retryTimer = null;
        openStream();
      }, delayMs);
    };
  };

  const handlePageHide = () => {
    if (closed) return;
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    flushLeaveForCurrent();
    closeActiveSource();
  };

  const handleBeforeUnload = () => {
    if (closed) return;
    flushLeaveForCurrent();
  };

  const handlePageShow = (ev: Event) => {
    if (closed) return;
    const persisted = Boolean((ev as PageTransitionEvent).persisted);
    if (persisted && !es) {
      attempt = 0;
      openStream();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pageshow', handlePageShow);
  }

  openStream();

  return () => {
    closed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pageshow', handlePageShow);
    }
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    flushLeaveForCurrent();
    closeActiveSource();
  };
}

export async function fetchSiteOnlineCount(): Promise<number> {
  const res = await fetch('/api/chat/site-presence');
  const data = await parseJsonResponse<{ onlineCount?: number }>(res);
  return typeof data.onlineCount === 'number' && Number.isFinite(data.onlineCount)
    ? Math.max(0, Math.floor(data.onlineCount))
    : 0;
}

export async function reportSitePresenceStatus(payload: {
  clientId: string;
  nickname?: string;
  avatarId?: string;
  equippedTitle?: string;
  isGoldTitle?: boolean;
  activityText?: string;
  activeRoomId?: string;
}): Promise<void> {
  await fetch('/api/chat/site-presence/status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {
    // Silent background activity reporting
  });
}

export async function sendRoomMessage(
  roomId: string,
  payload: {
    clientId: string;
    senderName: string;
    avatarId: string;
    equippedTitle?: string;
    isGoldTitle?: boolean;
    kind: ChatMessageKind;
    text?: string;
    replyTo?: ChatReplyRef;
    questionPayload?: StudyChatQuestionPayload;
    noteCardPayload?: NoteCardPayload;
    blindBoxPayload?: BlindBoxPayload;
    battleReportPayload?: BattleReportPayload;
    filePayload?: ChatFilePayload;
  }
): Promise<StudyChatMessage> {
  const res = await fetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{ message: StudyChatMessage }>(res);
  return data.message;
}

export async function deleteRoomMessage(
  roomId: string,
  msgId: string,
  clientId: string
): Promise<void> {
  const res = await fetch(
    `/api/chat/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(
      msgId
    )}?clientId=${encodeURIComponent(clientId)}`,
    {
      method: 'DELETE',
      headers: { 'X-Chat-Client-Id': clientId },
    }
  );
  await parseJsonResponse<{ ok: boolean }>(res);
}

export async function toggleMessageReaction(
  roomId: string,
  msgId: string,
  clientId: string,
  emoji: ChatReactionEmoji
): Promise<StudyChatMessage> {
  const res = await fetch(
    `/api/chat/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(msgId)}/react`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, emoji }),
    }
  );
  const data = await parseJsonResponse<{ message: StudyChatMessage }>(res);
  return data.message;
}

export async function submitQuizChallengeAnswer(
  roomId: string,
  msgId: string,
  clientId: string,
  nickname: string,
  selectedKeys: string[]
): Promise<{ message: StudyChatMessage; isCorrect: boolean; alreadyVoted: boolean }> {
  const res = await fetch(
    `/api/chat/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(msgId)}/answer`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, nickname, selectedKeys }),
    }
  );
  return parseJsonResponse<{
    message: StudyChatMessage;
    isCorrect: boolean;
    alreadyVoted: boolean;
  }>(res);
}

export async function sendConsultOpinion(
  roomId: string,
  msgId: string,
  payload: {
    clientId: string;
    nickname: string;
    avatarId: string;
    equippedTitle?: string;
    isGoldTitle?: boolean;
    text: string;
  }
): Promise<{ message: StudyChatMessage; opinion: ConsultOpinion }> {
  const res = await fetch(
    `/api/chat/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(msgId)}/consult`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  return parseJsonResponse<{ message: StudyChatMessage; opinion: ConsultOpinion }>(res);
}

export async function adoptConsultOpinion(
  roomId: string,
  msgId: string,
  payload: {
    clientId: string;
    nickname: string;
    opinionId: string;
  }
): Promise<{ message: StudyChatMessage; opinion: ConsultOpinion }> {
  const res = await fetch(
    `/api/chat/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(msgId)}/consult/adopt`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  return parseJsonResponse<{ message: StudyChatMessage; opinion: ConsultOpinion }>(res);
}

export async function toggleNoteCardLike(
  roomId: string,
  msgId: string,
  clientId: string
): Promise<StudyChatMessage> {
  const res = await fetch(
    `/api/chat/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(msgId)}/note-like`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId }),
    }
  );
  const data = await parseJsonResponse<{ message: StudyChatMessage }>(res);
  return data.message;
}

export async function createPkRace(
  roomId: string,
  payload: {
    clientId: string;
    senderName: string;
    avatarId: string;
    equippedTitle?: string;
    isGoldTitle?: boolean;
    bankName: string;
    title?: string;
    perQuestionSec?: number;
    questions: PkQuestionSnapshot[];
  }
): Promise<StudyChatMessage> {
  const res = await fetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/pk/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{ message: StudyChatMessage }>(res);
  return data.message;
}

export async function joinPkRace(
  roomId: string,
  msgId: string,
  payload: {
    clientId: string;
    nickname: string;
    avatarId: string;
    equippedTitle?: string;
    isGoldTitle?: boolean;
  }
): Promise<StudyChatMessage> {
  const res = await fetch(
    `/api/chat/rooms/${encodeURIComponent(roomId)}/pk/${encodeURIComponent(msgId)}/join`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  const data = await parseJsonResponse<{ message: StudyChatMessage }>(res);
  return data.message;
}

export async function submitPkAnswer(
  roomId: string,
  msgId: string,
  payload: {
    clientId: string;
    nickname: string;
    avatarId: string;
    questionIndex: number;
    selectedKeys: string[];
    elapsedMs: number;
  }
): Promise<{ message: StudyChatMessage; isCorrect: boolean; alreadyAnswered: boolean }> {
  const res = await fetch(
    `/api/chat/rooms/${encodeURIComponent(roomId)}/pk/${encodeURIComponent(msgId)}/answer`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  return parseJsonResponse<{
    message: StudyChatMessage;
    isCorrect: boolean;
    alreadyAnswered: boolean;
  }>(res);
}

export async function finishPkRace(
  roomId: string,
  msgId: string,
  clientId: string
): Promise<StudyChatMessage> {
  const res = await fetch(
    `/api/chat/rooms/${encodeURIComponent(roomId)}/pk/${encodeURIComponent(msgId)}/finish`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId }),
    }
  );
  const data = await parseJsonResponse<{ message: StudyChatMessage }>(res);
  return data.message;
}

export async function sendTypingStatus(
  roomId: string,
  clientId: string,
  nickname: string,
  isTyping: boolean
): Promise<void> {
  await fetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/typing`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, nickname, isTyping }),
  }).catch(() => {
    // Ephemeral typing failure is safely ignored
  });
}

export async function pokeRoomMember(
  roomId: string,
  payload: {
    clientId: string;
    senderName: string;
    avatarId: string;
    targetClientId: string;
    targetName: string;
  }
): Promise<StudyChatMessage> {
  const res = await fetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/poke`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonResponse<{ message: StudyChatMessage }>(res);
  return data.message;
}

export async function updateRoomNotice(
  roomId: string,
  clientId: string,
  nickname: string,
  text: string
): Promise<RoomNotice | null> {
  const res = await fetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/notice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, nickname, text }),
  });
  const data = await parseJsonResponse<{ notice: RoomNotice | null }>(res);
  return data.notice;
}

export async function updateRoomPomodoro(
  roomId: string,
  payload: {
    clientId: string;
    action: 'start' | 'pause' | 'resume' | 'stop';
    phase?: PomodoroPhase;
    label?: string;
    durationSec?: number;
    startedBy: string;
  }
): Promise<{ pomodoro: RoomPomodoroState; serverTimeMs: number }> {
  const res = await fetch(`/api/chat/rooms/${encodeURIComponent(roomId)}/pomodoro`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<{ pomodoro: RoomPomodoroState; serverTimeMs: number }>(res);
}

export async function uploadChatFile(payload: {
  roomId: string;
  clientId: string;
  fileName: string;
  mimeType: string;
  compressed: boolean;
  rawBytes: number;
  payloadBase64: string;
}): Promise<{
  fileId: string;
  fileName: string;
  mimeType: string;
  compressed: boolean;
  rawBytes: number;
  storedBytes: number;
  expiresAtMs: number;
}> {
  const res = await fetch('/api/chat/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse(res);
}

export async function fetchChatFilePayload(fileId: string): Promise<{
  fileId: string;
  fileName: string;
  mimeType: string;
  compressed: boolean;
  bytes: Uint8Array;
  text: string | null;
}> {
  const res = await fetch(
    `/api/chat/files/${encodeURIComponent(fileId)}?format=json`
  );
  const data = await parseJsonResponse<{
    fileId: string;
    fileName: string;
    mimeType: string;
    compressed: boolean;
    payloadBase64: string;
  }>(res);

  if (data.compressed) {
    const text = decompressGzipBase64ToText(data.payloadBase64);
    return {
      fileId: data.fileId,
      fileName: data.fileName,
      mimeType: data.mimeType,
      compressed: true,
      bytes: strToU8(text),
      text,
    };
  }

  const bytes = base64ToBytes(data.payloadBase64);
  const isTextLike =
    data.mimeType.startsWith('text/') ||
    data.mimeType.includes('json') ||
    /\.(txt|md|json|csv)$/i.test(data.fileName);
  return {
    fileId: data.fileId,
    fileName: data.fileName,
    mimeType: data.mimeType,
    compressed: false,
    bytes,
    text: isTextLike ? strFromU8(bytes) : null,
  };
}

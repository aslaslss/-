import crypto from 'node:crypto';
import express, { type Express, type Request, type Response } from 'express';

export const CHAT_TTL_MS = 48 * 60 * 60 * 1000; // 48 hours
export const ROOM_IDLE_TTL_MS = 30 * 60 * 1000; // 30 minutes
export const CLEANUP_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
export const SSE_PING_INTERVAL_MS = 15_000; // 15 seconds
export const MAX_MESSAGES_PER_ROOM = 200;
export const MAX_TEXT_LENGTH = 500;
export const MAX_NOTICE_LENGTH = 80;
export const MAX_SINGLE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_GLOBAL_FILE_POOL_BYTES = 40 * 1024 * 1024; // 40 MB
export const MESSAGE_COOLDOWN_MS = 1_200;
export const POKE_COOLDOWN_MS = 10_000;
export const TYPING_COOLDOWN_MS = 800;

export const ALLOWED_REACTIONS = ['👍', '🔥', '😂', '🤝', '🆘'] as const;
export type AllowedReaction = (typeof ALLOWED_REACTIONS)[number];

export const ALLOWED_AVATAR_IDS = [
  'builtin-lilu',
  'builtin-mentor',
  'builtin-hanari',
  'builtin-rinya',
  'builtin-milkfrog',
] as const;

const ALLOWED_FILE_EXTENSIONS = new Set([
  '.json',
  '.txt',
  '.md',
  '.xlsx',
  '.csv',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

const ALLOWED_IMAGE_MIMES = new Set(['image/webp', 'image/png', 'image/jpeg']);

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const SAFE_CLIENT_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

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

export type ChatMessageKind =
  | 'text'
  | 'question'
  | 'file'
  | 'system'
  | 'pk'
  | 'blind_box'
  | 'battle_report'
  | 'note_card';
export type ChatFileKind =
  | 'quiz_bank'
  | 'character_card'
  | 'image'
  | 'spreadsheet'
  | 'text_file';

export type QuestionConsultMode = 'discuss' | 'quiz' | 'consult';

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

export interface ChatQuestionPayload {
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

export type BattleReportSourceKind = 'mock_exam' | 'ranked' | 'tower' | 'defense';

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
  answersByIndex: Record<string, { selectedKeys: string[]; isCorrect: boolean; elapsedMs: number }>;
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

export interface ServerChatMessage {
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
  questionPayload?: ChatQuestionPayload;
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

interface SiteMemberState {
  clientId: string;
  nickname: string;
  avatarId: string;
  equippedTitle?: string;
  isGoldTitle?: boolean;
  activityText: string;
  inRoomId: string | null;
  visitedRoomIds: Set<string>;
  joinedAtMs: number;
  lastActiveMs: number;
}

export interface RoomNotice {
  text: string;
  updatedBy: string;
  updatedAtMs: number;
}

export type PomodoroPhase = 'focus' | 'short_break' | 'custom';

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

export interface StoredChatFile {
  fileId: string;
  roomId: string;
  fileName: string;
  mimeType: string;
  compressed: boolean;
  rawBytes: number;
  storedBytes: number;
  buffer: Buffer;
  createdAtMs: number;
  expiresAtMs: number;
}

interface SseSubscriber {
  id: string;
  clientId: string;
  connectionId: string;
  activeRoomId?: string;
  res: Response;
  pingTimer: ReturnType<typeof setInterval>;
  detach: () => void;
}

interface RoomState {
  roomId: string;
  seq: number;
  messages: ServerChatMessage[];
  members: Map<string, RoomMember>;
  memberHistory: Set<string>;
  subscribers: Set<SseSubscriber>;
  notice: RoomNotice | null;
  pomodoro: RoomPomodoroState;
  lastActivityMs: number;
}

const POKE_TEMPLATES = [
  (from: string, to: string) => `${from} 拍了拍 ${to}：快别摸鱼啦，回来刷题！`,
  (from: string, to: string) => `${from} 递给 ${to} 一杯冰美式：今天也要稳稳上岸！`,
  (from: string, to: string) => `${from} 轻轻敲了敲 ${to} 的桌子：这组题做完一起休息～`,
  (from: string, to: string) => `${from} 戳了戳 ${to}：错题本在向你招手啦！`,
];

function createIdlePomodoro(nowMs: number): RoomPomodoroState {
  return {
    active: false,
    paused: false,
    phase: 'focus',
    label: '',
    durationSec: 25 * 60,
    remainingSec: 0,
    endAtMs: 0,
    startedBy: '',
    updatedAtMs: nowMs,
  };
}

export function sanitizeRoomId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !SAFE_ID_RE.test(trimmed)) return null;
  return trimmed;
}

export function sanitizeClientId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !SAFE_CLIENT_ID_RE.test(trimmed)) return null;
  return trimmed;
}

export function sanitizeConnectionId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !SAFE_ID_RE.test(trimmed)) return null;
  return trimmed;
}

function parseLeaveBody(req: Request): Record<string, unknown> {
  const raw = req.body as unknown;
  if (raw && typeof raw === 'object' && !Buffer.isBuffer(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function isSseResponseDead(res: Response): boolean {
  return Boolean(res.writableEnded || res.destroyed || res.socket?.destroyed);
}

function endSseResponseSafely(res: Response): void {
  try {
    if (!res.writableEnded && !res.destroyed && typeof res.end === 'function') {
      res.end();
    }
  } catch {
    // Ignore close errors on already-terminated streams
  }
}

export function sanitizeNickname(raw: unknown): string {
  if (typeof raw !== 'string') return '医考同桌';
  const cleaned = raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 24);
  return cleaned || '医考同桌';
}

export function sanitizeAvatarId(raw: unknown): string {
  if (typeof raw !== 'string') return ALLOWED_AVATAR_IDS[0];
  const trimmed = raw.trim();
  if ((ALLOWED_AVATAR_IDS as readonly string[]).includes(trimmed)) {
    return trimmed;
  }
  return ALLOWED_AVATAR_IDS[0];
}

export function sanitizeFileName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const base = raw
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
    .replace(/\.\.+/g, '.')
    .trim()
    .slice(0, 120);
  if (!base) return null;
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) return null;
  const ext = base.slice(dotIdx).toLowerCase();
  if (!ALLOWED_FILE_EXTENSIONS.has(ext)) return null;
  return base;
}

export function sanitizeSensitiveJsonDeep<T = unknown>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeSensitiveJsonDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (PERSONAL_RECORD_KEYS.has(key)) continue;
      if (SENSITIVE_KEY_PATTERNS.some((re) => re.test(key))) continue;
      out[key] = sanitizeSensitiveJsonDeep(val);
    }
    return out as T;
  }
  return value;
}

export function extractCorrectOptionKeys(answerSummary: string): string[] {
  const matches = (answerSummary ?? '').toUpperCase().match(/[A-H]/g) ?? [];
  return Array.from(new Set(matches)).sort();
}

function makeSafeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
}

function writeSseEvent(res: Response, event: string, data: unknown): void {
  if (res.writableEnded || res.destroyed) return;
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch {
    // Client connection already closed
  }
}

export class ChatRoomStore {
  private readonly rooms = new Map<string, RoomState>();
  private readonly files = new Map<string, StoredChatFile>();
  private readonly siteSubscribers = new Set<SseSubscriber>();
  private readonly siteMembers = new Map<string, SiteMemberState>();
  private totalFilePoolBytes = 0;

  private readonly lastMessageByClient = new Map<string, number>();
  private readonly lastPokeByClient = new Map<string, number>();
  private readonly lastTypingByClient = new Map<string, number>();
  private readonly lastStatusByClient = new Map<string, number>();
  private readonly nowFn: () => number;
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor(opts?: { nowFn?: () => number; startCleanupTimer?: boolean }) {
    this.nowFn = opts?.nowFn ?? (() => Date.now());
    if (opts?.startCleanupTimer !== false) {
      this.cleanupTimer = setInterval(() => {
        this.sweepExpired();
      }, CLEANUP_INTERVAL_MS);
      this.cleanupTimer.unref?.();
    }
  }

  public dispose(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    for (const room of this.rooms.values()) {
      for (const sub of room.subscribers) {
        clearInterval(sub.pingTimer);
      }
      room.subscribers.clear();
    }
    for (const sub of this.siteSubscribers) {
      clearInterval(sub.pingTimer);
    }
    this.siteSubscribers.clear();
  }

  public getSiteOnlineCount(): number {
    const uniqueClients = new Set<string>();
    for (const sub of this.siteSubscribers) {
      uniqueClients.add(sub.clientId);
    }
    for (const room of this.rooms.values()) {
      for (const clientId of room.members.keys()) {
        uniqueClients.add(clientId);
      }
    }
    return uniqueClients.size;
  }

  private getOnlineSiteClientIds(): Set<string> {
    const ids = new Set<string>();
    for (const sub of this.siteSubscribers) {
      ids.add(sub.clientId);
    }
    for (const room of this.rooms.values()) {
      for (const clientId of room.members.keys()) {
        ids.add(clientId);
      }
    }
    return ids;
  }

  private buildRoomPresencePayload(roomId: string): {
    roomId: string;
    members: RoomMember[];
    inRoomMembers: RoomMember[];
    awayOnlineMembers: RoomMember[];
    siteOnlineCount: number;
    inRoomCount: number;
  } {
    const room = this.rooms.get(roomId);
    const inRoomMembers: RoomMember[] = room
      ? Array.from(room.members.values())
          .map((m) => {
            const site = this.siteMembers.get(m.clientId);
            return {
              ...m,
              nickname: site?.nickname || m.nickname,
              avatarId: site?.avatarId || m.avatarId,
              equippedTitle: site?.equippedTitle ?? m.equippedTitle,
              isGoldTitle: site?.isGoldTitle ?? m.isGoldTitle,
              activityText: site?.activityText ?? m.activityText ?? '',
              presenceState: 'in_room' as const,
            };
          })
          .sort((a, b) => a.joinedAtMs - b.joinedAtMs)
      : [];

    const inRoomIdSet = new Set(inRoomMembers.map((m) => m.clientId));
    const onlineSiteIds = this.getOnlineSiteClientIds();
    const isPublicLobby = roomId === 'public-lobby';
    const awayOnlineMembers: RoomMember[] = [];

    for (const cid of onlineSiteIds) {
      if (inRoomIdSet.has(cid)) continue;
      const site = this.siteMembers.get(cid);
      if (!site) continue;
      // Privacy guard: secret passphrase rooms only show away buddies who have visited this room before
      if (!isPublicLobby) {
        const visited =
          site.visitedRoomIds.has(roomId) ||
          Boolean(room?.memberHistory.has(cid));
        if (!visited) continue;
      }
      awayOnlineMembers.push({
        clientId: cid,
        nickname: site.nickname,
        avatarId: site.avatarId,
        equippedTitle: site.equippedTitle,
        isGoldTitle: site.isGoldTitle,
        activityText: site.activityText || '站内自习中',
        presenceState: 'away',
        joinedAtMs: site.joinedAtMs,
        lastActiveMs: site.lastActiveMs,
      });
    }
    awayOnlineMembers.sort((a, b) => b.lastActiveMs - a.lastActiveMs);

    return {
      roomId,
      members: inRoomMembers,
      inRoomMembers,
      awayOnlineMembers,
      siteOnlineCount: onlineSiteIds.size,
      inRoomCount: inRoomMembers.length,
    };
  }

  private broadcastPresenceToRoom(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room || room.subscribers.size === 0) return;
    this.broadcast(roomId, 'presence', this.buildRoomPresencePayload(roomId));
  }

  private broadcastSitePresence(excludeSubscriber?: SseSubscriber): void {
    if (this.siteSubscribers.size === 0) return;
    const payload = { onlineCount: this.getSiteOnlineCount() };
    for (const sub of this.siteSubscribers) {
      if (excludeSubscriber && sub === excludeSubscriber) continue;
      writeSseEvent(sub.res, 'site_presence', payload);
    }
  }

  public getRoomLatestReadableMessageMeta(roomId: string): {
    roomId: string;
    roomLatestSeq: number;
    roomLastSenderClientId: string;
    roomLastMessageAtMs: number;
  } {
    const safeRoomId = sanitizeRoomId(roomId) ?? 'public-lobby';
    const room = this.rooms.get(safeRoomId);
    if (!room || room.messages.length === 0) {
      return {
        roomId: safeRoomId,
        roomLatestSeq: 0,
        roomLastSenderClientId: '',
        roomLastMessageAtMs: 0,
      };
    }
    const nowMs = this.now();
    for (let i = room.messages.length - 1; i >= 0; i -= 1) {
      const m = room.messages[i];
      if (m.kind !== 'system' && m.expiresAtMs > nowMs) {
        return {
          roomId: safeRoomId,
          roomLatestSeq: m.seq,
          roomLastSenderClientId: m.senderClientId,
          roomLastMessageAtMs: m.createdAtMs,
        };
      }
    }
    return {
      roomId: safeRoomId,
      roomLatestSeq: 0,
      roomLastSenderClientId: '',
      roomLastMessageAtMs: 0,
    };
  }

  public updateSiteMemberStatus(input: {
    clientId: string;
    nickname?: string;
    avatarId?: string;
    equippedTitle?: string;
    isGoldTitle?: boolean;
    activityText?: string;
    activeRoomId?: string;
  }): { changed: boolean; onlineCount: number } {
    const nowMs = this.now();
    if (input.activeRoomId !== undefined) {
      const nextRoomId = sanitizeRoomId(input.activeRoomId) ?? 'public-lobby';
      for (const sub of this.siteSubscribers) {
        if (sub.clientId === input.clientId) {
          sub.activeRoomId = nextRoomId;
        }
      }
    }
    const existing = this.siteMembers.get(input.clientId);
    const nextNickname = input.nickname ? sanitizeNickname(input.nickname) : existing?.nickname ?? '医考同桌';
    const nextAvatarId = input.avatarId ? sanitizeAvatarId(input.avatarId) : existing?.avatarId ?? 'builtin-lilu';
    const nextTitle =
      input.equippedTitle !== undefined
        ? sanitizeTitleBadge(input.equippedTitle)
        : existing?.equippedTitle;
    const nextGold =
      input.isGoldTitle !== undefined
        ? Boolean(input.isGoldTitle)
        : existing?.isGoldTitle;
    const nextActivity =
      input.activityText !== undefined
        ? sanitizeActivityText(input.activityText)
        : existing?.activityText ?? '';

    const changed =
      !existing ||
      existing.nickname !== nextNickname ||
      existing.avatarId !== nextAvatarId ||
      existing.equippedTitle !== nextTitle ||
      existing.isGoldTitle !== nextGold ||
      existing.activityText !== nextActivity;

    if (existing) {
      existing.nickname = nextNickname;
      existing.avatarId = nextAvatarId;
      existing.equippedTitle = nextTitle;
      existing.isGoldTitle = nextGold;
      existing.activityText = nextActivity;
      existing.lastActiveMs = nowMs;
    } else {
      this.siteMembers.set(input.clientId, {
        clientId: input.clientId,
        nickname: nextNickname,
        avatarId: nextAvatarId,
        equippedTitle: nextTitle,
        isGoldTitle: nextGold,
        activityText: nextActivity,
        inRoomId: null,
        visitedRoomIds: new Set(),
        joinedAtMs: nowMs,
        lastActiveMs: nowMs,
      });
    }

    // Keep room member profiles in sync too
    for (const room of this.rooms.values()) {
      const m = room.members.get(input.clientId);
      if (m) {
        m.nickname = nextNickname;
        m.avatarId = nextAvatarId;
        m.equippedTitle = nextTitle;
        m.isGoldTitle = nextGold;
        m.activityText = nextActivity;
        m.lastActiveMs = nowMs;
      }
    }

    if (changed) {
      const prevTs = this.lastStatusByClient.get(input.clientId) ?? 0;
      if (nowMs - prevTs >= 800) {
        this.lastStatusByClient.set(input.clientId, nowMs);
        for (const [rid, room] of this.rooms.entries()) {
          if (room.subscribers.size === 0) continue;
          if (
            rid === 'public-lobby' ||
            room.members.has(input.clientId) ||
            room.memberHistory.has(input.clientId)
          ) {
            this.broadcastPresenceToRoom(rid);
          }
        }
      }
    }

    return { changed, onlineCount: this.getSiteOnlineCount() };
  }

  public attachSitePresenceClient(
    clientId: string,
    res: Response,
    rawConnectionId?: string | null,
    meta?: {
      nickname?: string;
      avatarId?: string;
      equippedTitle?: string;
      isGoldTitle?: boolean;
      activityText?: string;
      activeRoomId?: string;
    }
  ): () => void {
    const prevCount = this.getSiteOnlineCount();
    const nowMs = this.now();
    const subId = makeSafeId('site');
    const connectionId = sanitizeConnectionId(rawConnectionId) ?? makeSafeId('sconn');
    const activeRoomId = sanitizeRoomId(meta?.activeRoomId) ?? 'public-lobby';

    const existing = this.siteMembers.get(clientId);
    if (existing) {
      if (meta?.nickname) existing.nickname = sanitizeNickname(meta.nickname);
      if (meta?.avatarId) existing.avatarId = sanitizeAvatarId(meta.avatarId);
      if (meta?.equippedTitle !== undefined) {
        existing.equippedTitle = sanitizeTitleBadge(meta.equippedTitle);
      }
      if (meta?.isGoldTitle !== undefined) {
        existing.isGoldTitle = Boolean(meta.isGoldTitle);
      }
      if (meta?.activityText !== undefined) {
        existing.activityText = sanitizeActivityText(meta.activityText);
      }
      existing.lastActiveMs = nowMs;
    } else {
      this.siteMembers.set(clientId, {
        clientId,
        nickname: sanitizeNickname(meta?.nickname),
        avatarId: sanitizeAvatarId(meta?.avatarId),
        equippedTitle: sanitizeTitleBadge(meta?.equippedTitle),
        isGoldTitle: Boolean(meta?.isGoldTitle),
        activityText: sanitizeActivityText(meta?.activityText),
        inRoomId: null,
        visitedRoomIds: new Set(),
        joinedAtMs: nowMs,
        lastActiveMs: nowMs,
      });
    }

    let detached = false;
    let subscriberRef: SseSubscriber | null = null;
    const pingTimer = setInterval(() => {
      if (isSseResponseDead(res)) {
        detach();
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        detach();
      }
    }, SSE_PING_INTERVAL_MS);
    pingTimer.unref?.();

    const detach = () => {
      if (detached) return;
      detached = true;
      clearInterval(pingTimer);
      const beforeDisconnect = this.getSiteOnlineCount();
      if (subscriberRef) {
        this.siteSubscribers.delete(subscriberRef);
      }
      endSseResponseSafely(res);
      const onlineIds = this.getOnlineSiteClientIds();
      if (!onlineIds.has(clientId)) {
        this.siteMembers.delete(clientId);
      }
      const afterDisconnect = onlineIds.size;
      if (afterDisconnect !== beforeDisconnect) {
        this.broadcastSitePresence();
        for (const [rid, room] of this.rooms.entries()) {
          if (room.subscribers.size > 0) {
            if (rid === 'public-lobby' || room.memberHistory.has(clientId)) {
              this.broadcastPresenceToRoom(rid);
            }
          }
        }
      }
    };

    const subscriber: SseSubscriber = {
      id: subId,
      clientId,
      connectionId,
      activeRoomId,
      res,
      pingTimer,
      detach,
    };
    subscriberRef = subscriber;
    this.siteSubscribers.add(subscriber);

    const nextCount = this.getSiteOnlineCount();
    const roomMeta = this.getRoomLatestReadableMessageMeta(activeRoomId);
    // Always deliver current count + active room unread baseline to the newly attached tab
    writeSseEvent(res, 'site_presence', {
      onlineCount: nextCount,
      ...roomMeta,
    });
    if (nextCount !== prevCount) {
      this.broadcastSitePresence(subscriber);
      for (const [rid, room] of this.rooms.entries()) {
        if (room.subscribers.size > 0 && (rid === 'public-lobby' || room.memberHistory.has(clientId))) {
          this.broadcastPresenceToRoom(rid);
        }
      }
    }

    return detach;
  }

  public detachSitePresenceClient(clientId: string, connectionId: string): boolean {
    const matches: SseSubscriber[] = [];
    for (const sub of this.siteSubscribers) {
      if (sub.clientId === clientId && sub.connectionId === connectionId) {
        matches.push(sub);
      }
    }
    for (const sub of matches) {
      sub.detach();
    }
    return matches.length > 0;
  }

  public now(): number {
    return this.nowFn();
  }

  private getOrCreateRoom(roomId: string): RoomState {
    const nowMs = this.now();
    let room = this.rooms.get(roomId);
    if (!room) {
      room = {
        roomId,
        seq: 0,
        messages: [],
        members: new Map(),
        memberHistory: new Set(),
        subscribers: new Set(),
        notice: null,
        pomodoro: createIdlePomodoro(nowMs),
        lastActivityMs: nowMs,
      };
      this.rooms.set(roomId, room);
    }
    this.pruneRoomExpiredMessages(room, nowMs);
    this.refreshRoomPomodoro(room, nowMs);
    room.lastActivityMs = nowMs;
    return room;
  }

  private pruneRoomExpiredMessages(room: RoomState, nowMs: number): void {
    if (room.messages.length === 0) return;
    let changed = false;
    const kept: ServerChatMessage[] = [];
    for (const msg of room.messages) {
      if (msg.expiresAtMs > nowMs) {
        kept.push(msg);
      } else {
        changed = true;
      }
    }
    if (changed) {
      room.messages = kept;
    }
  }

  private refreshRoomPomodoro(room: RoomState, nowMs: number): void {
    if (room.pomodoro.active && room.pomodoro.endAtMs > 0 && room.pomodoro.endAtMs <= nowMs) {
      room.pomodoro = {
        ...room.pomodoro,
        active: false,
        paused: false,
        remainingSec: 0,
        updatedAtMs: nowMs,
      };
    }
  }

  public sweepExpired(): {
    removedMessages: number;
    removedFiles: number;
    removedRooms: number;
  } {
    const nowMs = this.now();
    let removedMessages = 0;
    let removedFiles = 0;
    let removedRooms = 0;

    for (const [fileId, file] of this.files.entries()) {
      if (file.expiresAtMs <= nowMs) {
        this.files.delete(fileId);
        this.totalFilePoolBytes = Math.max(0, this.totalFilePoolBytes - file.storedBytes);
        removedFiles += 1;
      }
    }

    for (const [roomId, room] of this.rooms.entries()) {
      const before = room.messages.length;
      this.pruneRoomExpiredMessages(room, nowMs);
      removedMessages += before - room.messages.length;
      this.refreshRoomPomodoro(room, nowMs);

      const isIdleEmpty =
        room.subscribers.size === 0 &&
        room.members.size === 0 &&
        nowMs - room.lastActivityMs >= ROOM_IDLE_TTL_MS;
      if (isIdleEmpty) {
        this.rooms.delete(roomId);
        removedRooms += 1;
      }
    }

    // Prune stale cooldown entries older than 5 minutes
    const cooldownCutoff = nowMs - 5 * 60 * 1000;
    for (const [k, ts] of this.lastMessageByClient.entries()) {
      if (ts < cooldownCutoff) this.lastMessageByClient.delete(k);
    }
    for (const [k, ts] of this.lastPokeByClient.entries()) {
      if (ts < cooldownCutoff) this.lastPokeByClient.delete(k);
    }
    for (const [k, ts] of this.lastTypingByClient.entries()) {
      if (ts < cooldownCutoff) this.lastTypingByClient.delete(k);
    }

    return { removedMessages, removedFiles, removedRooms };
  }

  public broadcast(roomId: string, event: string, payload: unknown): void {
    const room = this.rooms.get(roomId);
    if (!room || room.subscribers.size === 0) return;
    for (const sub of room.subscribers) {
      writeSseEvent(sub.res, event, payload);
    }
  }

  public getRoomSnapshot(roomId: string, sinceSeq = 0): {
    roomId: string;
    latestSeq: number;
    incremental: boolean;
    messages: ServerChatMessage[];
    members: RoomMember[];
    inRoomMembers: RoomMember[];
    awayOnlineMembers: RoomMember[];
    siteOnlineCount: number;
    inRoomCount: number;
    notice: RoomNotice | null;
    pomodoro: RoomPomodoroState;
    serverTimeMs: number;
  } {
    const room = this.getOrCreateRoom(roomId);
    const nowMs = this.now();
    const safeSince = Number.isFinite(sinceSeq) && sinceSeq > 0 ? Math.floor(sinceSeq) : 0;
    const messages =
      safeSince > 0
        ? room.messages.filter((m) => m.seq > safeSince)
        : [...room.messages];
    const presence = this.buildRoomPresencePayload(roomId);

    return {
      roomId: room.roomId,
      latestSeq: room.seq,
      incremental: safeSince > 0,
      messages,
      members: presence.members,
      inRoomMembers: presence.inRoomMembers,
      awayOnlineMembers: presence.awayOnlineMembers,
      siteOnlineCount: presence.siteOnlineCount,
      inRoomCount: presence.inRoomCount,
      notice: room.notice,
      pomodoro: { ...room.pomodoro },
      serverTimeMs: nowMs,
    };
  }

  public attachSseClient(
    roomId: string,
    clientId: string,
    nickname: string,
    avatarId: string,
    sinceSeq: number,
    res: Response,
    rawConnectionId?: string | null,
    meta?: {
      equippedTitle?: string;
      isGoldTitle?: boolean;
      activityText?: string;
    }
  ): () => void {
    const room = this.getOrCreateRoom(roomId);
    const nowMs = this.now();

    const prevSiteCount = this.getSiteOnlineCount();
    const siteState = this.siteMembers.get(clientId);
    const resolvedTitle =
      meta?.equippedTitle !== undefined
        ? sanitizeTitleBadge(meta.equippedTitle)
        : siteState?.equippedTitle;
    const resolvedGold =
      meta?.isGoldTitle !== undefined
        ? Boolean(meta.isGoldTitle)
        : siteState?.isGoldTitle;
    const resolvedActivity =
      meta?.activityText !== undefined
        ? sanitizeActivityText(meta.activityText)
        : siteState?.activityText ?? '';

    if (siteState) {
      siteState.nickname = nickname;
      siteState.avatarId = avatarId;
      siteState.equippedTitle = resolvedTitle;
      siteState.isGoldTitle = resolvedGold;
      if (meta?.activityText !== undefined) siteState.activityText = resolvedActivity;
      siteState.inRoomId = roomId;
      siteState.visitedRoomIds.add(roomId);
      siteState.lastActiveMs = nowMs;
    } else {
      this.siteMembers.set(clientId, {
        clientId,
        nickname,
        avatarId,
        equippedTitle: resolvedTitle,
        isGoldTitle: resolvedGold,
        activityText: resolvedActivity,
        inRoomId: roomId,
        visitedRoomIds: new Set([roomId]),
        joinedAtMs: nowMs,
        lastActiveMs: nowMs,
      });
    }

    room.memberHistory.add(clientId);
    const existingMember = room.members.get(clientId);
    room.members.set(clientId, {
      clientId,
      nickname,
      avatarId,
      equippedTitle: resolvedTitle,
      isGoldTitle: resolvedGold,
      activityText: resolvedActivity,
      presenceState: 'in_room',
      joinedAtMs: existingMember?.joinedAtMs ?? nowMs,
      lastActiveMs: nowMs,
    });

    const subId = makeSafeId('sub');
    const connectionId = sanitizeConnectionId(rawConnectionId) ?? makeSafeId('rconn');
    let detached = false;
    let subscriberRef: SseSubscriber | null = null;

    const pingTimer = setInterval(() => {
      if (isSseResponseDead(res)) {
        detach();
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        detach();
      }
    }, SSE_PING_INTERVAL_MS);
    pingTimer.unref?.();

    const detach = () => {
      if (detached) return;
      detached = true;
      clearInterval(pingTimer);
      if (subscriberRef) {
        room.subscribers.delete(subscriberRef);
      }
      endSseResponseSafely(res);
      room.lastActivityMs = this.now();

      // Remove member presence only if no other active SSE tabs remain for this clientId
      let stillConnected = false;
      for (const other of room.subscribers) {
        if (other.clientId === clientId) {
          stillConnected = true;
          break;
        }
      }
      if (!stillConnected) {
        const beforeSiteCount = this.getSiteOnlineCount();
        room.members.delete(clientId);
        const siteEntry = this.siteMembers.get(clientId);
        if (siteEntry && siteEntry.inRoomId === roomId) {
          siteEntry.inRoomId = null;
          siteEntry.lastActiveMs = this.now();
        }
        const onlineIds = this.getOnlineSiteClientIds();
        if (!onlineIds.has(clientId)) {
          this.siteMembers.delete(clientId);
        }
        this.broadcastPresenceToRoom(roomId);
        if (this.getSiteOnlineCount() !== beforeSiteCount) {
          this.broadcastSitePresence();
        }
      }
    };

    const subscriber: SseSubscriber = {
      id: subId,
      clientId,
      connectionId,
      res,
      pingTimer,
      detach,
    };
    subscriberRef = subscriber;
    room.subscribers.add(subscriber);

    // Send initial state directly to this client
    writeSseEvent(res, 'init', this.getRoomSnapshot(roomId, sinceSeq));

    // Broadcast updated dual-layer presence list to all subscribers in room
    this.broadcastPresenceToRoom(roomId);
    if (this.getSiteOnlineCount() !== prevSiteCount) {
      this.broadcastSitePresence();
    }

    return detach;
  }

  public detachRoomClient(roomId: string, clientId: string, connectionId: string): boolean {
    const room = this.rooms.get(roomId);
    if (!room) return false;
    const matches: SseSubscriber[] = [];
    for (const sub of room.subscribers) {
      if (sub.clientId === clientId && sub.connectionId === connectionId) {
        matches.push(sub);
      }
    }
    for (const sub of matches) {
      sub.detach();
    }
    return matches.length > 0;
  }

  public addMessage(input: {
    roomId: string;
    senderClientId: string;
    senderName: string;
    avatarId: string;
    equippedTitle?: string;
    isGoldTitle?: boolean;
    kind: ChatMessageKind;
    text: string;
    replyTo?: ChatReplyRef;
    questionPayload?: ChatQuestionPayload;
    noteCardPayload?: NoteCardPayload;
    blindBoxPayload?: BlindBoxPayload;
    battleReportPayload?: BattleReportPayload;
    pkState?: PkRaceState;
    filePayload?: ChatFilePayload;
    bypassCooldown?: boolean;
  }): { ok: true; message: ServerChatMessage } | { ok: false; status: number; error: string } {
    const nowMs = this.now();
    if (!input.bypassCooldown && input.kind !== 'system') {
      const prev = this.lastMessageByClient.get(input.senderClientId) ?? 0;
      if (nowMs - prev < MESSAGE_COOLDOWN_MS) {
        return {
          ok: false,
          status: 429,
          error: '发送太快啦，请稍等 1 秒再发～',
        };
      }
      this.lastMessageByClient.set(input.senderClientId, nowMs);
    }

    const room = this.getOrCreateRoom(input.roomId);
    // Keep member profile fresh if online
    const siteState = this.siteMembers.get(input.senderClientId);
    const resolvedTitle =
      input.equippedTitle !== undefined
        ? sanitizeTitleBadge(input.equippedTitle)
        : siteState?.equippedTitle;
    const resolvedGold =
      input.isGoldTitle !== undefined
        ? Boolean(input.isGoldTitle)
        : siteState?.isGoldTitle;

    const existingMember = room.members.get(input.senderClientId);
    if (existingMember) {
      existingMember.nickname = input.senderName;
      existingMember.avatarId = input.avatarId;
      existingMember.equippedTitle = resolvedTitle;
      existingMember.isGoldTitle = resolvedGold;
      existingMember.lastActiveMs = nowMs;
    }

    room.seq += 1;
    const msg: ServerChatMessage = {
      id: makeSafeId('msg'),
      seq: room.seq,
      roomId: room.roomId,
      senderClientId: input.senderClientId,
      senderName: input.senderName,
      avatarId: input.avatarId,
      ...(resolvedTitle ? { equippedTitle: resolvedTitle } : {}),
      ...(resolvedGold ? { isGoldTitle: true } : {}),
      kind: input.kind,
      text: input.text.slice(0, MAX_TEXT_LENGTH),
      createdAtMs: nowMs,
      expiresAtMs: nowMs + CHAT_TTL_MS,
      reactions: {},
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      ...(input.questionPayload ? { questionPayload: input.questionPayload } : {}),
      ...(input.questionPayload?.consultMode === 'consult'
        ? { consultation: { opinions: [] } }
        : {}),
      ...(input.questionPayload?.isQuizChallenge
        ? {
            quizChallenge: {
              totalVoters: 0,
              correctCount: 0,
              optionCounts: {},
              votesByClient: {},
            },
          }
        : {}),
      ...(input.noteCardPayload ? { noteCardPayload: input.noteCardPayload } : {}),
      ...(input.blindBoxPayload ? { blindBoxPayload: input.blindBoxPayload } : {}),
      ...(input.battleReportPayload ? { battleReportPayload: input.battleReportPayload } : {}),
      ...(input.pkState ? { pkState: input.pkState } : {}),
      ...(input.filePayload ? { filePayload: input.filePayload } : {}),
    };

    room.messages.push(msg);
    if (room.messages.length > MAX_MESSAGES_PER_ROOM) {
      const removed = room.messages.splice(
        0,
        room.messages.length - MAX_MESSAGES_PER_ROOM
      );
      for (const oldMsg of removed) {
        const oldFileId = oldMsg.filePayload?.fileId;
        if (oldFileId && !this.isFileReferencedAnywhere(oldFileId)) {
          this.deleteFileById(oldFileId);
        }
      }
    }

    this.broadcast(room.roomId, 'message_created', { message: msg });
    if (msg.kind !== 'system' && this.siteSubscribers.size > 0) {
      const unreadPayload = {
        roomId: room.roomId,
        seq: msg.seq,
        senderClientId: msg.senderClientId,
        createdAtMs: msg.createdAtMs,
      };
      for (const sub of this.siteSubscribers) {
        if (
          (sub.activeRoomId ?? 'public-lobby') === room.roomId &&
          sub.clientId !== msg.senderClientId
        ) {
          writeSseEvent(sub.res, 'room_unread', unreadPayload);
        }
      }
    }
    return { ok: true, message: msg };
  }

  public deleteMessage(
    roomId: string,
    msgId: string,
    requesterClientId: string
  ): { ok: true } | { ok: false; status: number; error: string } {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { ok: false, status: 404, error: '房间不存在或已过期' };
    }
    const idx = room.messages.findIndex((m) => m.id === msgId);
    if (idx === -1) {
      return { ok: false, status: 404, error: '消息不存在或已被撤回' };
    }
    const target = room.messages[idx];
    if (target.senderClientId !== requesterClientId) {
      return { ok: false, status: 403, error: '只能撤回自己发送的消息' };
    }

    room.messages.splice(idx, 1);
    room.lastActivityMs = this.now();

    const fileId = target.filePayload?.fileId;
    if (fileId && !this.isFileReferencedAnywhere(fileId)) {
      this.deleteFileById(fileId);
    }

    this.broadcast(roomId, 'message_deleted', { roomId, msgId });
    return { ok: true };
  }

  private isFileReferencedAnywhere(fileId: string): boolean {
    const nowMs = this.now();
    for (const room of this.rooms.values()) {
      for (const msg of room.messages) {
        if (msg.expiresAtMs > nowMs && msg.filePayload?.fileId === fileId) {
          return true;
        }
      }
    }
    return false;
  }

  public toggleReaction(
    roomId: string,
    msgId: string,
    clientId: string,
    emoji: string
  ): { ok: true; message: ServerChatMessage } | { ok: false; status: number; error: string } {
    if (!(ALLOWED_REACTIONS as readonly string[]).includes(emoji)) {
      return { ok: false, status: 400, error: '不支持的表情回应类型' };
    }
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, status: 404, error: '房间不存在' };
    const msg = room.messages.find((m) => m.id === msgId);
    if (!msg) return { ok: false, status: 404, error: '消息不存在或已过期' };

    const list = msg.reactions[emoji] ? [...msg.reactions[emoji]] : [];
    const existingIdx = list.indexOf(clientId);
    if (existingIdx >= 0) {
      list.splice(existingIdx, 1);
    } else {
      list.push(clientId);
    }
    if (list.length === 0) {
      delete msg.reactions[emoji];
    } else {
      msg.reactions[emoji] = list;
    }

    room.lastActivityMs = this.now();
    this.broadcast(roomId, 'message_updated', { message: msg });
    return { ok: true, message: msg };
  }

  public submitQuizAnswer(
    roomId: string,
    msgId: string,
    clientId: string,
    nickname: string,
    rawSelectedKeys: string[]
  ): {
    ok: true;
    message: ServerChatMessage;
    isCorrect: boolean;
    alreadyVoted: boolean;
  } | { ok: false; status: number; error: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, status: 404, error: '房间不存在' };
    const msg = room.messages.find((m) => m.id === msgId);
    if (!msg || msg.kind !== 'question' || !msg.questionPayload?.isQuizChallenge) {
      return { ok: false, status: 404, error: '该消息不是抢答题卡片' };
    }

    const normalizedSelected = Array.from(
      new Set(
        rawSelectedKeys
          .map((k) => String(k ?? '').trim().toUpperCase())
          .filter((k) => /^[A-H]$/.test(k))
      )
    ).sort();
    if (normalizedSelected.length === 0) {
      return { ok: false, status: 400, error: '请先选择至少一个选项' };
    }

    if (!msg.quizChallenge) {
      msg.quizChallenge = {
        totalVoters: 0,
        correctCount: 0,
        optionCounts: {},
        votesByClient: {},
      };
    }

    const existingVote = msg.quizChallenge.votesByClient[clientId];
    if (existingVote) {
      return {
        ok: true,
        message: msg,
        isCorrect: existingVote.isCorrect,
        alreadyVoted: true,
      };
    }

    const correctKeys = extractCorrectOptionKeys(msg.questionPayload.answerSummary);
    const isCorrect =
      correctKeys.length > 0 &&
      correctKeys.length === normalizedSelected.length &&
      correctKeys.every((k, i) => k === normalizedSelected[i]);

    const nowMs = this.now();
    msg.quizChallenge.votesByClient[clientId] = {
      selectedKeys: normalizedSelected,
      isCorrect,
      votedAtMs: nowMs,
    };
    msg.quizChallenge.totalVoters += 1;
    for (const key of normalizedSelected) {
      msg.quizChallenge.optionCounts[key] =
        (msg.quizChallenge.optionCounts[key] ?? 0) + 1;
    }
    if (isCorrect) {
      msg.quizChallenge.correctCount += 1;
      if (!msg.quizChallenge.firstCorrectName) {
        msg.quizChallenge.firstCorrectName = sanitizeNickname(nickname);
        msg.quizChallenge.firstCorrectClientId = clientId;
      }
    }

    room.lastActivityMs = nowMs;
    this.broadcast(roomId, 'message_updated', { message: msg });
    return { ok: true, message: msg, isCorrect, alreadyVoted: false };
  }

  public addConsultOpinion(
    roomId: string,
    msgId: string,
    input: {
      clientId: string;
      nickname: string;
      avatarId: string;
      equippedTitle?: string;
      isGoldTitle?: boolean;
      text: string;
    }
  ): { ok: true; message: ServerChatMessage; opinion: ConsultOpinion } | { ok: false; status: number; error: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, status: 404, error: '房间不存在' };
    const msg = room.messages.find((m) => m.id === msgId);
    if (!msg || msg.kind !== 'question' || !msg.questionPayload) {
      return { ok: false, status: 404, error: '该消息不是题目会诊卡' };
    }
    const cleanText = input.text.trim().slice(0, 400);
    if (!cleanText) {
      return { ok: false, status: 400, error: '会诊意见不能为空' };
    }
    if (!msg.consultation) {
      msg.consultation = { opinions: [] };
    }
    if (msg.consultation.opinions.length >= 40) {
      return { ok: false, status: 429, error: '本卡会诊意见已达上限' };
    }
    const nowMs = this.now();
    const opinion: ConsultOpinion = {
      id: makeSafeId('op'),
      clientId: input.clientId,
      nickname: sanitizeNickname(input.nickname),
      avatarId: sanitizeAvatarId(input.avatarId),
      ...(input.equippedTitle ? { equippedTitle: sanitizeTitleBadge(input.equippedTitle) } : {}),
      ...(input.isGoldTitle ? { isGoldTitle: true } : {}),
      text: cleanText,
      createdAtMs: nowMs,
    };
    msg.consultation.opinions.push(opinion);
    room.lastActivityMs = nowMs;
    this.broadcast(roomId, 'message_updated', { message: msg });
    return { ok: true, message: msg, opinion };
  }

  public adoptConsultOpinion(
    roomId: string,
    msgId: string,
    requesterClientId: string,
    requesterName: string,
    opinionId: string
  ): { ok: true; message: ServerChatMessage; opinion: ConsultOpinion } | { ok: false; status: number; error: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, status: 404, error: '房间不存在' };
    const msg = room.messages.find((m) => m.id === msgId);
    if (!msg || msg.kind !== 'question' || !msg.consultation) {
      return { ok: false, status: 404, error: '该消息不是题目会诊卡' };
    }
    if (msg.senderClientId !== requesterClientId) {
      return { ok: false, status: 403, error: '只有提问本人可以采纳解答' };
    }
    const op = msg.consultation.opinions.find((item) => item.id === opinionId);
    if (!op) {
      return { ok: false, status: 404, error: '该会诊意见不存在' };
    }
    const nowMs = this.now();
    msg.consultation.adoptedOpinionId = op.id;
    msg.consultation.adoptedBy = sanitizeNickname(requesterName);
    msg.consultation.adoptedAtMs = nowMs;
    room.lastActivityMs = nowMs;
    this.broadcast(roomId, 'message_updated', { message: msg });
    return { ok: true, message: msg, opinion: op };
  }

  public toggleNoteCardLike(
    roomId: string,
    msgId: string,
    clientId: string
  ): { ok: true; message: ServerChatMessage } | { ok: false; status: number; error: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, status: 404, error: '房间不存在' };
    const msg = room.messages.find((m) => m.id === msgId);
    if (!msg || msg.kind !== 'note_card' || !msg.noteCardPayload) {
      return { ok: false, status: 404, error: '该消息不是口诀漂流卡' };
    }
    const list = msg.noteCardPayload.likedByClientIds;
    const idx = list.indexOf(clientId);
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      list.push(clientId);
    }
    room.lastActivityMs = this.now();
    this.broadcast(roomId, 'message_updated', { message: msg });
    return { ok: true, message: msg };
  }

  public createPkRace(input: {
    roomId: string;
    creatorClientId: string;
    creatorName: string;
    avatarId: string;
    equippedTitle?: string;
    isGoldTitle?: boolean;
    bankName: string;
    title?: string;
    perQuestionSec?: number;
    questions: PkQuestionSnapshot[];
  }): { ok: true; message: ServerChatMessage } | { ok: false; status: number; error: string } {
    const validQs = input.questions.slice(0, 5);
    if (validQs.length === 0) {
      return { ok: false, status: 400, error: 'PK 题包至少需要 1 道客观题' };
    }
    const nowMs = this.now();
    const pkId = makeSafeId('pk');
    const safePerSec = Math.max(10, Math.min(60, Math.round(input.perQuestionSec ?? 20)));
    const safeCreatorName = sanitizeNickname(input.creatorName);
    const pkState: PkRaceState = {
      id: pkId,
      bankName: input.bankName.trim().slice(0, 80) || '当前题库',
      title: (input.title ?? '').trim().slice(0, 60) || `${validQs.length} 题限时 PK`,
      status: 'running',
      perQuestionSec: safePerSec,
      createdByClientId: input.creatorClientId,
      createdByName: safeCreatorName,
      createdAtMs: nowMs,
      questions: validQs,
      participants: {
        [input.creatorClientId]: {
          clientId: input.creatorClientId,
          nickname: safeCreatorName,
          avatarId: sanitizeAvatarId(input.avatarId),
          ...(input.equippedTitle ? { equippedTitle: sanitizeTitleBadge(input.equippedTitle) } : {}),
          ...(input.isGoldTitle ? { isGoldTitle: true } : {}),
          score: 0,
          correctCount: 0,
          answeredCount: 0,
          totalTimeMs: 0,
          finished: false,
          joinedAtMs: nowMs,
          answersByIndex: {},
        },
      },
    };
    const created = this.addMessage({
      roomId: input.roomId,
      senderClientId: input.creatorClientId,
      senderName: safeCreatorName,
      avatarId: sanitizeAvatarId(input.avatarId),
      equippedTitle: input.equippedTitle,
      isGoldTitle: input.isGoldTitle,
      kind: 'pk',
      text: `发起了「${pkState.title}」限时 PK 接力`,
      pkState,
      bypassCooldown: true,
    });
    if (created.ok) {
      this.broadcast(input.roomId, 'pk_updated', { message: created.message });
    }
    return created;
  }

  public joinPkRace(
    roomId: string,
    msgId: string,
    input: {
      clientId: string;
      nickname: string;
      avatarId: string;
      equippedTitle?: string;
      isGoldTitle?: boolean;
    }
  ): { ok: true; message: ServerChatMessage } | { ok: false; status: number; error: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, status: 404, error: '房间不存在' };
    const msg = room.messages.find((m) => m.id === msgId);
    if (!msg || msg.kind !== 'pk' || !msg.pkState) {
      return { ok: false, status: 404, error: '未找到该 PK 战局' };
    }
    const nowMs = this.now();
    if (!msg.pkState.participants[input.clientId]) {
      if (Object.keys(msg.pkState.participants).length >= 30) {
        return { ok: false, status: 429, error: '本场 PK 人数已满' };
      }
      msg.pkState.participants[input.clientId] = {
        clientId: input.clientId,
        nickname: sanitizeNickname(input.nickname),
        avatarId: sanitizeAvatarId(input.avatarId),
        ...(input.equippedTitle ? { equippedTitle: sanitizeTitleBadge(input.equippedTitle) } : {}),
        ...(input.isGoldTitle ? { isGoldTitle: true } : {}),
        score: 0,
        correctCount: 0,
        answeredCount: 0,
        totalTimeMs: 0,
        finished: false,
        joinedAtMs: nowMs,
        answersByIndex: {},
      };
      room.lastActivityMs = nowMs;
      this.broadcast(roomId, 'pk_updated', { message: msg });
      this.broadcast(roomId, 'message_updated', { message: msg });
    }
    return { ok: true, message: msg };
  }

  private computeHardestPkQuestionIndex(pk: PkRaceState): number | undefined {
    let worstIdx: number | undefined;
    let worstWrongRate = -1;
    for (let i = 0; i < pk.questions.length; i += 1) {
      let total = 0;
      let wrong = 0;
      for (const p of Object.values(pk.participants)) {
        const ans = p.answersByIndex[String(i)];
        if (ans) {
          total += 1;
          if (!ans.isCorrect) wrong += 1;
        }
      }
      if (total > 0) {
        const rate = wrong / total;
        if (rate > worstWrongRate) {
          worstWrongRate = rate;
          worstIdx = i;
        }
      }
    }
    return worstIdx;
  }

  public submitPkAnswer(
    roomId: string,
    msgId: string,
    input: {
      clientId: string;
      nickname: string;
      avatarId: string;
      questionIndex: number;
      selectedKeys: string[];
      elapsedMs: number;
    }
  ): {
    ok: true;
    message: ServerChatMessage;
    isCorrect: boolean;
    alreadyAnswered: boolean;
  } | { ok: false; status: number; error: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, status: 404, error: '房间不存在' };
    const msg = room.messages.find((m) => m.id === msgId);
    if (!msg || msg.kind !== 'pk' || !msg.pkState) {
      return { ok: false, status: 404, error: '未找到该 PK 战局' };
    }
    const pk = msg.pkState;
    const qIdx = Math.floor(input.questionIndex);
    if (!Number.isFinite(qIdx) || qIdx < 0 || qIdx >= pk.questions.length) {
      return { ok: false, status: 400, error: '题号无效' };
    }
    const nowMs = this.now();
    let part = pk.participants[input.clientId];
    if (!part) {
      part = {
        clientId: input.clientId,
        nickname: sanitizeNickname(input.nickname),
        avatarId: sanitizeAvatarId(input.avatarId),
        score: 0,
        correctCount: 0,
        answeredCount: 0,
        totalTimeMs: 0,
        finished: false,
        joinedAtMs: nowMs,
        answersByIndex: {},
      };
      pk.participants[input.clientId] = part;
    }
    const existing = part.answersByIndex[String(qIdx)];
    if (existing) {
      return {
        ok: true,
        message: msg,
        isCorrect: existing.isCorrect,
        alreadyAnswered: true,
      };
    }

    const q = pk.questions[qIdx];
    const normalizedSelected = Array.from(
      new Set(
        input.selectedKeys
          .map((k) => String(k ?? '').trim().toUpperCase())
          .filter((k) => /^[A-H]$/.test(k))
      )
    ).sort();
    const expected = [...q.correctKeys].sort();
    const isCorrect =
      expected.length > 0 &&
      expected.length === normalizedSelected.length &&
      expected.every((k, i) => k === normalizedSelected[i]);

    const clampedElapsedMs = Math.max(0, Math.min(pk.perQuestionSec * 1000, Math.round(input.elapsedMs || 0)));
    part.answersByIndex[String(qIdx)] = {
      selectedKeys: normalizedSelected,
      isCorrect,
      elapsedMs: clampedElapsedMs,
    };
    part.answeredCount = Object.keys(part.answersByIndex).length;
    part.totalTimeMs += clampedElapsedMs;
    if (isCorrect) {
      part.correctCount += 1;
      const speedBonus = Math.round(
        Math.max(0, 1 - clampedElapsedMs / (pk.perQuestionSec * 1000)) * 50
      );
      part.score += 100 + speedBonus;
    }
    if (part.answeredCount >= pk.questions.length) {
      part.finished = true;
    }
    pk.hardestQuestionIndex = this.computeHardestPkQuestionIndex(pk);
    room.lastActivityMs = nowMs;
    this.broadcast(roomId, 'pk_updated', { message: msg });
    this.broadcast(roomId, 'message_updated', { message: msg });
    return { ok: true, message: msg, isCorrect, alreadyAnswered: false };
  }

  public finishPkRace(
    roomId: string,
    msgId: string,
    clientId: string
  ): { ok: true; message: ServerChatMessage } | { ok: false; status: number; error: string } {
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, status: 404, error: '房间不存在' };
    const msg = room.messages.find((m) => m.id === msgId);
    if (!msg || msg.kind !== 'pk' || !msg.pkState) {
      return { ok: false, status: 404, error: '未找到该 PK 战局' };
    }
    const pk = msg.pkState;
    const part = pk.participants[clientId];
    if (part) {
      part.finished = true;
    }
    const allDone =
      Object.values(pk.participants).length > 0 &&
      Object.values(pk.participants).every((p) => p.finished);
    if (clientId === pk.createdByClientId && !part) {
      pk.status = 'finished';
      pk.finishedAtMs = this.now();
    } else if (allDone && Object.keys(pk.participants).length >= 1) {
      // Keep lobby open for late joiners while marking creator/completed participants finished;
      // explicit end by creator flips room-wide status to 'finished'.
      pk.hardestQuestionIndex = this.computeHardestPkQuestionIndex(pk);
      if (part?.finished && pk.status === 'running' && Object.keys(pk.participants).length > 1) {
        pk.status = 'finished';
        pk.finishedAtMs = this.now();
      }
    }
    room.lastActivityMs = this.now();
    this.broadcast(roomId, 'pk_updated', { message: msg });
    this.broadcast(roomId, 'message_updated', { message: msg });
    return { ok: true, message: msg };
  }

  public broadcastTyping(
    roomId: string,
    clientId: string,
    nickname: string,
    isTyping: boolean
  ): void {
    const nowMs = this.now();
    const prev = this.lastTypingByClient.get(clientId) ?? 0;
    if (isTyping && nowMs - prev < TYPING_COOLDOWN_MS) {
      return;
    }
    this.lastTypingByClient.set(clientId, nowMs);
    this.broadcast(roomId, 'typing', {
      roomId,
      clientId,
      nickname: sanitizeNickname(nickname),
      isTyping: Boolean(isTyping),
      atMs: nowMs,
    });
  }

  public pokeMember(
    roomId: string,
    senderClientId: string,
    senderName: string,
    avatarId: string,
    targetClientId: string,
    targetName: string
  ): { ok: true; message: ServerChatMessage } | { ok: false; status: number; error: string } {
    const nowMs = this.now();
    const prev = this.lastPokeByClient.get(senderClientId) ?? 0;
    if (nowMs - prev < POKE_COOLDOWN_MS) {
      const waitSec = Math.ceil((POKE_COOLDOWN_MS - (nowMs - prev)) / 1000);
      return {
        ok: false,
        status: 429,
        error: `拍一拍冷却中，请 ${waitSec} 秒后再拍～`,
      };
    }
    this.lastPokeByClient.set(senderClientId, nowMs);

    const safeFrom = sanitizeNickname(senderName);
    const safeTo = sanitizeNickname(targetName);
    const idx = Math.floor(Math.random() * POKE_TEMPLATES.length);
    const text = POKE_TEMPLATES[idx](safeFrom, safeTo);

    const created = this.addMessage({
      roomId,
      senderClientId,
      senderName: safeFrom,
      avatarId: sanitizeAvatarId(avatarId),
      kind: 'system',
      text,
      bypassCooldown: true,
    });
    if (!created.ok) return created;

    this.broadcast(roomId, 'poke', {
      roomId,
      fromClientId: senderClientId,
      fromName: safeFrom,
      targetClientId,
      targetName: safeTo,
      text,
      atMs: nowMs,
    });
    return created;
  }

  public updateNotice(
    roomId: string,
    updatedBy: string,
    rawText: string
  ): RoomNotice | null {
    const room = this.getOrCreateRoom(roomId);
    const nowMs = this.now();
    const cleaned = rawText.replace(/[\r\n]+/g, ' ').trim().slice(0, MAX_NOTICE_LENGTH);
    room.notice = cleaned
      ? {
          text: cleaned,
          updatedBy: sanitizeNickname(updatedBy),
          updatedAtMs: nowMs,
        }
      : null;
    this.broadcast(roomId, 'notice_updated', {
      roomId,
      notice: room.notice,
    });
    return room.notice;
  }

  public updatePomodoro(
    roomId: string,
    input: {
      action: 'start' | 'pause' | 'resume' | 'stop';
      phase?: PomodoroPhase;
      label?: string;
      durationSec?: number;
      startedBy: string;
    }
  ): RoomPomodoroState {
    const room = this.getOrCreateRoom(roomId);
    const nowMs = this.now();
    const safeBy = sanitizeNickname(input.startedBy);

    if (input.action === 'stop') {
      room.pomodoro = createIdlePomodoro(nowMs);
    } else if (input.action === 'pause') {
      if (room.pomodoro.active && room.pomodoro.endAtMs > nowMs) {
        const rem = Math.max(1, Math.ceil((room.pomodoro.endAtMs - nowMs) / 1000));
        room.pomodoro = {
          ...room.pomodoro,
          active: false,
          paused: true,
          remainingSec: rem,
          endAtMs: 0,
          updatedAtMs: nowMs,
        };
      }
    } else if (input.action === 'resume') {
      if (room.pomodoro.paused && room.pomodoro.remainingSec > 0) {
        room.pomodoro = {
          ...room.pomodoro,
          active: true,
          paused: false,
          endAtMs: nowMs + room.pomodoro.remainingSec * 1000,
          updatedAtMs: nowMs,
        };
      }
    } else {
      const phase: PomodoroPhase =
        input.phase === 'short_break' || input.phase === 'custom'
          ? input.phase
          : 'focus';
      const defaultSec = phase === 'short_break' ? 5 * 60 : 25 * 60;
      const clampedSec =
        typeof input.durationSec === 'number' && Number.isFinite(input.durationSec)
          ? Math.min(120 * 60, Math.max(60, Math.round(input.durationSec)))
          : defaultSec;
      const defaultLabel =
        phase === 'short_break'
          ? '课间休息 5 分钟'
          : phase === 'custom'
          ? `自定义专注 ${Math.round(clampedSec / 60)} 分钟`
          : '25 分钟专注刷题';
      const label =
        typeof input.label === 'string' && input.label.trim()
          ? input.label.trim().slice(0, 32)
          : defaultLabel;

      room.pomodoro = {
        active: true,
        paused: false,
        phase,
        label,
        durationSec: clampedSec,
        remainingSec: clampedSec,
        endAtMs: nowMs + clampedSec * 1000,
        startedBy: safeBy,
        updatedAtMs: nowMs,
      };
    }

    this.broadcast(roomId, 'pomodoro_updated', {
      roomId,
      pomodoro: { ...room.pomodoro },
      serverTimeMs: nowMs,
    });
    return { ...room.pomodoro };
  }

  public storeFile(input: {
    roomId: string;
    fileName: string;
    mimeType: string;
    compressed: boolean;
    rawBytes: number;
    buffer: Buffer;
  }): { ok: true; file: StoredChatFile } | { ok: false; status: number; error: string } {
    const nowMs = this.now();
    this.sweepExpired();

    if (input.buffer.byteLength <= 0) {
      return { ok: false, status: 400, error: '上传的文件内容为空' };
    }
    if (
      input.buffer.byteLength > MAX_SINGLE_FILE_BYTES ||
      input.rawBytes > MAX_SINGLE_FILE_BYTES
    ) {
      return {
        ok: false,
        status: 413,
        error: '单个文件不能超过 5 MB',
      };
    }

    // FIFO eviction when global pool would exceed 40 MB
    while (
      this.totalFilePoolBytes + input.buffer.byteLength > MAX_GLOBAL_FILE_POOL_BYTES &&
      this.files.size > 0
    ) {
      const oldestKey = this.files.keys().next().value;
      if (!oldestKey) break;
      this.deleteFileById(oldestKey);
    }

    const fileId = makeSafeId('file');
    const record: StoredChatFile = {
      fileId,
      roomId: input.roomId,
      fileName: input.fileName,
      mimeType: input.mimeType,
      compressed: input.compressed,
      rawBytes: input.rawBytes,
      storedBytes: input.buffer.byteLength,
      buffer: input.buffer,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + CHAT_TTL_MS,
    };
    this.files.set(fileId, record);
    this.totalFilePoolBytes += record.storedBytes;
    return { ok: true, file: record };
  }

  public getFile(fileId: string): StoredChatFile | null {
    const record = this.files.get(fileId);
    if (!record) return null;
    if (record.expiresAtMs <= this.now()) {
      this.deleteFileById(fileId);
      return null;
    }
    return record;
  }

  public deleteFileById(fileId: string): boolean {
    const existing = this.files.get(fileId);
    if (!existing) return false;
    this.files.delete(fileId);
    this.totalFilePoolBytes = Math.max(0, this.totalFilePoolBytes - existing.storedBytes);
    return true;
  }

  public getPoolStats(): {
    fileCount: number;
    totalFilePoolBytes: number;
    roomCount: number;
  } {
    return {
      fileCount: this.files.size,
      totalFilePoolBytes: this.totalFilePoolBytes,
      roomCount: this.rooms.size,
    };
  }
}

function sanitizeReplyTo(raw: unknown): ChatReplyRef | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === 'string' && SAFE_ID_RE.test(rec.id.trim()) ? rec.id.trim() : '';
  if (!id) return undefined;
  const senderName = sanitizeNickname(rec.senderName);
  const preview =
    typeof rec.preview === 'string'
      ? rec.preview.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 80)
      : '';
  return { id, senderName, preview };
}

function sanitizeTitleBadge(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.replace(/[\r\n\t<>]+/g, ' ').trim().slice(0, 24);
  return cleaned || undefined;
}

function sanitizeActivityText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t<>]+/g, ' ').trim().slice(0, 48);
}

function sanitizeQuestionPayload(raw: unknown): ChatQuestionPayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const stem = typeof rec.stem === 'string' ? rec.stem.trim().slice(0, 1600) : '';
  if (!stem) return undefined;
  const rawOptions = Array.isArray(rec.options) ? rec.options.slice(0, 10) : [];
  const options: ChatQuestionOption[] = rawOptions
    .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
    .map((o) => ({
      key: String(o.key ?? '').trim().toUpperCase().slice(0, 8),
      text: String(o.text ?? '').trim().slice(0, 260),
    }))
    .filter((o) => o.key && o.text);

  const rawSubQuestions = Array.isArray(rec.subQuestions)
    ? rec.subQuestions.slice(0, 12)
    : [];
  const subQuestions: ChatMatchingSubQuestion[] = rawSubQuestions
    .filter((sq): sq is Record<string, unknown> => Boolean(sq && typeof sq === 'object'))
    .map((sq, idx) => ({
      id: String(sq.id ?? `sub-${idx + 1}`).trim().slice(0, 32) || `sub-${idx + 1}`,
      stem: String(sq.stem ?? '').trim().slice(0, 500),
      answer: String(sq.answer ?? '').trim().toUpperCase().slice(0, 8),
      ...(typeof sq.explanation === 'string' && sq.explanation.trim()
        ? { explanation: sq.explanation.trim().slice(0, 600) }
        : {}),
    }))
    .filter((sq) => sq.stem);

  const qType = String(rec.type ?? 'single').trim().slice(0, 32);
  const rawConsultMode = rec.consultMode;
  const consultMode: QuestionConsultMode | undefined =
    rawConsultMode === 'discuss' || rawConsultMode === 'quiz' || rawConsultMode === 'consult'
      ? rawConsultMode
      : undefined;
  const stuckNote =
    typeof rec.stuckNote === 'string' && rec.stuckNote.trim()
      ? rec.stuckNote.trim().slice(0, 200)
      : undefined;
  const isQuiz =
    (consultMode === 'quiz' || Boolean(rec.isQuizChallenge)) &&
    options.length >= 2 &&
    qType !== 'matching';

  return {
    questionId: String(rec.questionId ?? 'q').trim().slice(0, 128),
    bankName: String(rec.bankName ?? '当前题库').trim().slice(0, 100),
    chapterTitle: String(rec.chapterTitle ?? '').trim().slice(0, 120),
    type: qType,
    stem,
    options,
    ...(subQuestions.length > 0 ? { subQuestions } : {}),
    answerSummary: String(rec.answerSummary ?? '').trim().slice(0, 600),
    explanation: String(rec.explanation ?? '').trim().slice(0, 2000),
    isQuizChallenge: isQuiz,
    ...(consultMode ? { consultMode } : {}),
    ...(stuckNote ? { stuckNote } : {}),
  };
}

function sanitizeNoteCardPayload(raw: unknown): NoteCardPayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const noteBody = typeof rec.noteBody === 'string' ? rec.noteBody.trim().slice(0, 1000) : '';
  if (!noteBody) return undefined;
  return {
    questionId: String(rec.questionId ?? 'note').trim().slice(0, 128) || 'note',
    bankName: String(rec.bankName ?? '当前题库').trim().slice(0, 100),
    stemSummary: String(rec.stemSummary ?? '').trim().slice(0, 220),
    ...(typeof rec.answerSummary === 'string' && rec.answerSummary.trim()
      ? { answerSummary: rec.answerSummary.trim().slice(0, 180) }
      : {}),
    noteBody,
    likedByClientIds: [],
  };
}

function sanitizeBlindBoxPayload(raw: unknown): BlindBoxPayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const stem = typeof rec.stem === 'string' ? rec.stem.trim().slice(0, 1000) : '';
  const answerSummary =
    typeof rec.answerSummary === 'string' ? rec.answerSummary.trim().slice(0, 800) : '';
  if (!stem || !answerSummary) return undefined;
  return {
    questionId: String(rec.questionId ?? 'bb').trim().slice(0, 128) || 'bb',
    bankName: String(rec.bankName ?? '当前题库').trim().slice(0, 100),
    chapterTitle: String(rec.chapterTitle ?? '').trim().slice(0, 100),
    type: String(rec.type ?? 'term').trim().slice(0, 32),
    stem,
    answerSummary,
    explanation: String(rec.explanation ?? '').trim().slice(0, 1500),
    ...(typeof rec.keyPoint === 'string' && rec.keyPoint.trim()
      ? { keyPoint: rec.keyPoint.trim().slice(0, 160) }
      : {}),
  };
}

function sanitizeBattleReportPayload(raw: unknown): BattleReportPayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const validSources = new Set<BattleReportSourceKind>([
    'mock_exam',
    'ranked',
    'tower',
    'defense',
  ]);
  const sourceKind: BattleReportSourceKind = validSources.has(rec.sourceKind as BattleReportSourceKind)
    ? (rec.sourceKind as BattleReportSourceKind)
    : 'mock_exam';
  const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 80) : '';
  const scoreLabel = typeof rec.scoreLabel === 'string' ? rec.scoreLabel.trim().slice(0, 48) : '';
  if (!title || !scoreLabel) return undefined;
  const accuracy =
    typeof rec.accuracy === 'number' && Number.isFinite(rec.accuracy)
      ? Math.max(0, Math.min(100, Math.round(rec.accuracy)))
      : 0;
  const streak =
    typeof rec.streak === 'number' && Number.isFinite(rec.streak)
      ? Math.max(0, Math.floor(rec.streak))
      : 0;
  return {
    sourceKind,
    title,
    scoreLabel,
    accuracy,
    detailLabel: String(rec.detailLabel ?? '').trim().slice(0, 120),
    streak,
    ...(typeof rec.rankBadge === 'string' && rec.rankBadge.trim()
      ? { rankBadge: rec.rankBadge.trim().slice(0, 40) }
      : {}),
    ...(sanitizeTitleBadge(rec.equippedTitle)
      ? { equippedTitle: sanitizeTitleBadge(rec.equippedTitle) }
      : {}),
    ...(rec.isGoldTitle ? { isGoldTitle: true } : {}),
  };
}

function sanitizePkQuestions(raw: unknown): PkQuestionSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: PkQuestionSnapshot[] = [];
  for (const item of raw.slice(0, 5)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const stem = typeof rec.stem === 'string' ? rec.stem.trim().slice(0, 1000) : '';
    const options: ChatQuestionOption[] = (Array.isArray(rec.options) ? rec.options : [])
      .slice(0, 8)
      .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
      .map((o) => ({
        key: String(o.key ?? '').trim().toUpperCase().slice(0, 4),
        text: String(o.text ?? '').trim().slice(0, 220),
      }))
      .filter((o) => /^[A-H]$/.test(o.key) && o.text);
    const correctKeys = Array.from(
      new Set(
        (Array.isArray(rec.correctKeys) ? rec.correctKeys : [])
          .map((k) => String(k ?? '').trim().toUpperCase())
          .filter((k) => /^[A-H]$/.test(k))
      )
    ).sort();
    if (!stem || options.length < 2 || correctKeys.length === 0) continue;
    out.push({
      questionId: String(rec.questionId ?? `pkq_${out.length + 1}`).trim().slice(0, 128),
      stem,
      type: rec.type === 'multiple' || correctKeys.length > 1 ? 'multiple' : 'single',
      options,
      correctKeys,
      answerSummary: String(rec.answerSummary ?? correctKeys.join('')).trim().slice(0, 120),
      explanation: String(rec.explanation ?? '').trim().slice(0, 1200),
    });
  }
  return out;
}

function sanitizeFilePayload(
  raw: unknown,
  store: ChatRoomStore
): ChatFilePayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const rec = raw as Record<string, unknown>;
  const fileId = typeof rec.fileId === 'string' && SAFE_ID_RE.test(rec.fileId.trim()) ? rec.fileId.trim() : '';
  if (!fileId) return undefined;
  const stored = store.getFile(fileId);
  if (!stored) return undefined;

  const validKinds = new Set<ChatFileKind>([
    'quiz_bank',
    'character_card',
    'image',
    'spreadsheet',
    'text_file',
  ]);
  const rawKind = typeof rec.fileKind === 'string' ? (rec.fileKind as ChatFileKind) : 'text_file';
  const fileKind: ChatFileKind = validKinds.has(rawKind) ? rawKind : 'text_file';

  let summaryMeta: ChatFileSummaryMeta | undefined;
  if (rec.summaryMeta && typeof rec.summaryMeta === 'object') {
    const sm = rec.summaryMeta as Record<string, unknown>;
    summaryMeta = {
      ...(typeof sm.bankName === 'string' ? { bankName: sm.bankName.trim().slice(0, 100) } : {}),
      ...(typeof sm.questionCount === 'number' && Number.isFinite(sm.questionCount)
        ? { questionCount: Math.max(0, Math.floor(sm.questionCount)) }
        : {}),
      ...(typeof sm.characterName === 'string'
        ? { characterName: sm.characterName.trim().slice(0, 60) }
        : {}),
      ...(typeof sm.characterTitle === 'string'
        ? { characterTitle: sm.characterTitle.trim().slice(0, 80) }
        : {}),
      ...(typeof sm.width === 'number' && Number.isFinite(sm.width)
        ? { width: Math.max(0, Math.floor(sm.width)) }
        : {}),
      ...(typeof sm.height === 'number' && Number.isFinite(sm.height)
        ? { height: Math.max(0, Math.floor(sm.height)) }
        : {}),
    };
  }

  return {
    fileId: stored.fileId,
    fileName: stored.fileName,
    fileKind,
    mimeType: stored.mimeType,
    rawBytes: stored.rawBytes,
    storedBytes: stored.storedBytes,
    compressed: stored.compressed,
    ...(summaryMeta ? { summaryMeta } : {}),
  };
}

function normalizeMimeForFileName(fileName: string, rawMime: unknown): string {
  const lowerExt = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();
  const mime = typeof rawMime === 'string' ? rawMime.trim().toLowerCase() : '';
  if (lowerExt === '.webp') return 'image/webp';
  if (lowerExt === '.png') return 'image/png';
  if (lowerExt === '.jpg' || lowerExt === '.jpeg') return 'image/jpeg';
  if (lowerExt === '.json') return 'application/json; charset=utf-8';
  if (lowerExt === '.md') return 'text/markdown; charset=utf-8';
  if (lowerExt === '.csv') return 'text/csv; charset=utf-8';
  if (lowerExt === '.txt') return 'text/plain; charset=utf-8';
  if (lowerExt === '.xlsx') {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  return ALLOWED_IMAGE_MIMES.has(mime) ? mime : 'application/octet-stream';
}

export function registerChatRoomRoutes(
  app: Express,
  customStore?: ChatRoomStore
): ChatRoomStore {
  const store = customStore ?? new ChatRoomStore();

  // 0. Site-wide real-time online count SSE & REST fallback (independent of study chat room entry)
  const leaveTextParser = express.text({ type: 'text/*', limit: '4kb' });

  app.get('/api/chat/site-presence/stream', (req: Request, res: Response) => {
    const clientId = sanitizeClientId(req.query.clientId);
    const connectionId = sanitizeConnectionId(req.query.connectionId);
    if (!clientId) {
      res.status(400).json({ error: '无效的客户端标识' });
      return;
    }
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const detach = store.attachSitePresenceClient(clientId, res, connectionId, {
      nickname: typeof req.query.nickname === 'string' ? req.query.nickname : undefined,
      avatarId: typeof req.query.avatarId === 'string' ? req.query.avatarId : undefined,
      equippedTitle:
        typeof req.query.equippedTitle === 'string' ? req.query.equippedTitle : undefined,
      isGoldTitle: req.query.isGoldTitle === '1' || req.query.isGoldTitle === 'true',
      activityText:
        typeof req.query.activityText === 'string' ? req.query.activityText : undefined,
      activeRoomId:
        typeof req.query.activeRoomId === 'string' ? req.query.activeRoomId : undefined,
    });
    req.on('close', detach);
    res.on('close', detach);
  });

  app.post('/api/chat/site-presence/status', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    if (!clientId) {
      res.status(400).json({ error: '无效的客户端标识' });
      return;
    }
    const result = store.updateSiteMemberStatus({
      clientId,
      nickname: typeof body.nickname === 'string' ? body.nickname : undefined,
      avatarId: typeof body.avatarId === 'string' ? body.avatarId : undefined,
      equippedTitle:
        typeof body.equippedTitle === 'string' ? body.equippedTitle : undefined,
      isGoldTitle:
        typeof body.isGoldTitle === 'boolean' ? body.isGoldTitle : undefined,
      activityText:
        typeof body.activityText === 'string' ? body.activityText : undefined,
      activeRoomId:
        typeof body.activeRoomId === 'string' ? body.activeRoomId : undefined,
    });
    res.json({ ok: true, ...result });
  });

  app.post('/api/chat/site-presence/leave', leaveTextParser, (req: Request, res: Response) => {
    const body = parseLeaveBody(req);
    const clientId = sanitizeClientId(body.clientId);
    const connectionId = sanitizeConnectionId(body.connectionId);
    if (!clientId || !connectionId) {
      res.status(400).json({ error: '无效的离站参数' });
      return;
    }
    const removed = store.detachSitePresenceClient(clientId, connectionId);
    res.json({ ok: true, removed, onlineCount: store.getSiteOnlineCount() });
  });

  app.get('/api/chat/site-presence', (_req: Request, res: Response) => {
    res.json({ onlineCount: store.getSiteOnlineCount() });
  });

  // 1. SSE Real-time room stream
  app.get('/api/chat/rooms/:roomId/stream', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const clientId = sanitizeClientId(req.query.clientId);
    const connectionId = sanitizeConnectionId(req.query.connectionId);
    if (!roomId || !clientId) {
      res.status(400).json({ error: '无效的房间号或客户端标识' });
      return;
    }
    const nickname = sanitizeNickname(req.query.nickname);
    const avatarId = sanitizeAvatarId(req.query.avatarId);
    const sinceSeq = Number(req.query.sinceSeq ?? 0);

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const detach = store.attachSseClient(
      roomId,
      clientId,
      nickname,
      avatarId,
      Number.isFinite(sinceSeq) ? sinceSeq : 0,
      res,
      connectionId,
      {
        equippedTitle:
          typeof req.query.equippedTitle === 'string' ? req.query.equippedTitle : undefined,
        isGoldTitle: req.query.isGoldTitle === '1' || req.query.isGoldTitle === 'true',
        activityText:
          typeof req.query.activityText === 'string' ? req.query.activityText : undefined,
      }
    );

    req.on('close', detach);
    res.on('close', detach);
  });

  // 1b. Immediate room leave (supports application/json and sendBeacon text/plain JSON)
  app.post('/api/chat/rooms/:roomId/leave', leaveTextParser, (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const body = parseLeaveBody(req);
    const clientId = sanitizeClientId(body.clientId);
    const connectionId = sanitizeConnectionId(body.connectionId);
    if (!roomId || !clientId || !connectionId) {
      res.status(400).json({ error: '无效的离房参数' });
      return;
    }
    const removed = store.detachRoomClient(roomId, clientId, connectionId);
    res.json({ ok: true, removed });
  });

  // 2. Post a message (text / system / question / file)
  app.post('/api/chat/rooms/:roomId/messages', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    if (!roomId || !clientId) {
      res.status(400).json({ error: '无效的房间号或客户端标识' });
      return;
    }

    const senderName = sanitizeNickname(body.senderName);
    const avatarId = sanitizeAvatarId(body.avatarId);
    const equippedTitle = sanitizeTitleBadge(body.equippedTitle);
    const isGoldTitle = Boolean(body.isGoldTitle);
    const rawKind = typeof body.kind === 'string' ? body.kind : 'text';
    const allowedKinds = new Set<ChatMessageKind>([
      'text',
      'question',
      'file',
      'system',
      'blind_box',
      'battle_report',
      'note_card',
    ]);
    if (!allowedKinds.has(rawKind as ChatMessageKind)) {
      res.status(400).json({ error: '不支持的消息类型' });
      return;
    }
    const kind = rawKind as ChatMessageKind;
    const text =
      typeof body.text === 'string' ? body.text.trim().slice(0, MAX_TEXT_LENGTH) : '';

    const replyTo = sanitizeReplyTo(body.replyTo);
    let questionPayload: ChatQuestionPayload | undefined;
    let noteCardPayload: NoteCardPayload | undefined;
    let blindBoxPayload: BlindBoxPayload | undefined;
    let battleReportPayload: BattleReportPayload | undefined;
    let filePayload: ChatFilePayload | undefined;

    if (kind === 'text' || kind === 'system') {
      if (!text) {
        res.status(400).json({ error: '消息内容不能为空' });
        return;
      }
    } else if (kind === 'question') {
      questionPayload = sanitizeQuestionPayload(body.questionPayload);
      if (!questionPayload) {
        res.status(400).json({ error: '题目卡片内容无效' });
        return;
      }
    } else if (kind === 'note_card') {
      noteCardPayload = sanitizeNoteCardPayload(body.noteCardPayload);
      if (!noteCardPayload) {
        res.status(400).json({ error: '防坑口诀卡片内容无效' });
        return;
      }
    } else if (kind === 'blind_box') {
      blindBoxPayload = sanitizeBlindBoxPayload(body.blindBoxPayload);
      if (!blindBoxPayload) {
        res.status(400).json({ error: '抽背盲盒内容无效' });
        return;
      }
    } else if (kind === 'battle_report') {
      battleReportPayload = sanitizeBattleReportPayload(body.battleReportPayload);
      if (!battleReportPayload) {
        res.status(400).json({ error: '战报卡片内容无效' });
        return;
      }
    } else if (kind === 'file') {
      filePayload = sanitizeFilePayload(body.filePayload, store);
      if (!filePayload) {
        res.status(400).json({ error: '关联的文件不存在或已过期，请重新上传' });
        return;
      }
    }

    const fallbackText =
      kind === 'question'
        ? questionPayload?.consultMode === 'consult'
          ? '发起了一道疑难会诊'
          : `分享了一道${questionPayload?.isQuizChallenge ? '抢答题' : '题目'}`
        : kind === 'note_card'
        ? '分享了一条防坑口诀'
        : kind === 'blind_box'
        ? '抛出了一个抽背盲盒'
        : kind === 'battle_report'
        ? `晒出了「${battleReportPayload?.title ?? '战绩'}」战报`
        : filePayload?.fileName ?? '分享了一个文件';

    const result = store.addMessage({
      roomId,
      senderClientId: clientId,
      senderName,
      avatarId,
      equippedTitle,
      isGoldTitle,
      kind,
      text: text || fallbackText,
      replyTo,
      questionPayload,
      noteCardPayload,
      blindBoxPayload,
      battleReportPayload,
      filePayload,
    });

    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ message: result.message });
  });

  // 3. Delete (recall) own message
  app.delete('/api/chat/rooms/:roomId/messages/:msgId', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const msgId = sanitizeRoomId(req.params.msgId);
    const rawClientId =
      req.query.clientId ??
      req.headers['x-chat-client-id'] ??
      (req.body as Record<string, unknown> | undefined)?.clientId;
    const clientId = sanitizeClientId(rawClientId);

    if (!roomId || !msgId || !clientId) {
      res.status(400).json({ error: '参数缺失或格式无效' });
      return;
    }

    const result = store.deleteMessage(roomId, msgId, clientId);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, msgId });
  });

  // 4. Toggle quick emoji reaction
  app.post('/api/chat/rooms/:roomId/messages/:msgId/react', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const msgId = sanitizeRoomId(req.params.msgId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    const emoji = typeof body.emoji === 'string' ? body.emoji.trim() : '';

    if (!roomId || !msgId || !clientId || !emoji) {
      res.status(400).json({ error: '参数缺失' });
      return;
    }

    const result = store.toggleReaction(roomId, msgId, clientId, emoji);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ message: result.message });
  });

  // 5. Submit quiz challenge blind answer
  app.post('/api/chat/rooms/:roomId/messages/:msgId/answer', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const msgId = sanitizeRoomId(req.params.msgId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    const nickname = sanitizeNickname(body.nickname);
    const selectedKeys = Array.isArray(body.selectedKeys)
      ? body.selectedKeys.map((k) => String(k ?? ''))
      : [];

    if (!roomId || !msgId || !clientId) {
      res.status(400).json({ error: '参数缺失' });
      return;
    }

    const result = store.submitQuizAnswer(roomId, msgId, clientId, nickname, selectedKeys);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      message: result.message,
      isCorrect: result.isCorrect,
      alreadyVoted: result.alreadyVoted,
    });
  });

  // 5b. Joint consultation opinions & adopt best explanation
  app.post('/api/chat/rooms/:roomId/messages/:msgId/consult', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const msgId = sanitizeRoomId(req.params.msgId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    const text = typeof body.text === 'string' ? body.text : '';
    if (!roomId || !msgId || !clientId) {
      res.status(400).json({ error: '参数缺失' });
      return;
    }
    const result = store.addConsultOpinion(roomId, msgId, {
      clientId,
      nickname: sanitizeNickname(body.nickname),
      avatarId: sanitizeAvatarId(body.avatarId),
      equippedTitle: sanitizeTitleBadge(body.equippedTitle),
      isGoldTitle: Boolean(body.isGoldTitle),
      text,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ message: result.message, opinion: result.opinion });
  });

  app.post('/api/chat/rooms/:roomId/messages/:msgId/consult/adopt', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const msgId = sanitizeRoomId(req.params.msgId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    const opinionId = sanitizeRoomId(body.opinionId);
    if (!roomId || !msgId || !clientId || !opinionId) {
      res.status(400).json({ error: '参数缺失' });
      return;
    }
    const result = store.adoptConsultOpinion(
      roomId,
      msgId,
      clientId,
      sanitizeNickname(body.nickname),
      opinionId
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ message: result.message, opinion: result.opinion });
  });

  // 5c. Pitfall note card like ("救我狗命")
  app.post('/api/chat/rooms/:roomId/messages/:msgId/note-like', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const msgId = sanitizeRoomId(req.params.msgId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    if (!roomId || !msgId || !clientId) {
      res.status(400).json({ error: '参数缺失' });
      return;
    }
    const result = store.toggleNoteCardLike(roomId, msgId, clientId);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ message: result.message });
  });

  // 5d. 5-Question Timed PK Race endpoints
  app.post('/api/chat/rooms/:roomId/pk/create', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    if (!roomId || !clientId) {
      res.status(400).json({ error: '参数缺失' });
      return;
    }
    const questions = sanitizePkQuestions(body.questions);
    const result = store.createPkRace({
      roomId,
      creatorClientId: clientId,
      creatorName: sanitizeNickname(body.senderName),
      avatarId: sanitizeAvatarId(body.avatarId),
      equippedTitle: sanitizeTitleBadge(body.equippedTitle),
      isGoldTitle: Boolean(body.isGoldTitle),
      bankName: typeof body.bankName === 'string' ? body.bankName : '当前题库',
      title: typeof body.title === 'string' ? body.title : undefined,
      perQuestionSec: typeof body.perQuestionSec === 'number' ? body.perQuestionSec : 20,
      questions,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ message: result.message });
  });

  app.post('/api/chat/rooms/:roomId/pk/:msgId/join', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const msgId = sanitizeRoomId(req.params.msgId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    if (!roomId || !msgId || !clientId) {
      res.status(400).json({ error: '参数缺失' });
      return;
    }
    const result = store.joinPkRace(roomId, msgId, {
      clientId,
      nickname: sanitizeNickname(body.nickname),
      avatarId: sanitizeAvatarId(body.avatarId),
      equippedTitle: sanitizeTitleBadge(body.equippedTitle),
      isGoldTitle: Boolean(body.isGoldTitle),
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ message: result.message });
  });

  app.post('/api/chat/rooms/:roomId/pk/:msgId/answer', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const msgId = sanitizeRoomId(req.params.msgId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    if (!roomId || !msgId || !clientId) {
      res.status(400).json({ error: '参数缺失' });
      return;
    }
    const result = store.submitPkAnswer(roomId, msgId, {
      clientId,
      nickname: sanitizeNickname(body.nickname),
      avatarId: sanitizeAvatarId(body.avatarId),
      questionIndex: Number(body.questionIndex ?? 0),
      selectedKeys: Array.isArray(body.selectedKeys)
        ? body.selectedKeys.map((k) => String(k ?? ''))
        : [],
      elapsedMs: Number(body.elapsedMs ?? 0),
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      message: result.message,
      isCorrect: result.isCorrect,
      alreadyAnswered: result.alreadyAnswered,
    });
  });

  app.post('/api/chat/rooms/:roomId/pk/:msgId/finish', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const msgId = sanitizeRoomId(req.params.msgId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    if (!roomId || !msgId || !clientId) {
      res.status(400).json({ error: '参数缺失' });
      return;
    }
    const result = store.finishPkRace(roomId, msgId, clientId);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ message: result.message });
  });

  // 6. Ephemeral typing indicator
  app.post('/api/chat/rooms/:roomId/typing', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    if (!roomId || !clientId) {
      res.status(400).json({ error: '参数缺失' });
      return;
    }
    store.broadcastTyping(
      roomId,
      clientId,
      sanitizeNickname(body.nickname),
      Boolean(body.isTyping)
    );
    res.json({ ok: true });
  });

  // 7. Poke a study buddy
  app.post('/api/chat/rooms/:roomId/poke', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    const targetClientId = sanitizeClientId(body.targetClientId) ?? 'peer';
    if (!roomId || !clientId) {
      res.status(400).json({ error: '参数缺失' });
      return;
    }
    const result = store.pokeMember(
      roomId,
      clientId,
      sanitizeNickname(body.senderName),
      sanitizeAvatarId(body.avatarId),
      targetClientId,
      sanitizeNickname(body.targetName)
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ message: result.message });
  });

  // 8. Update room notice sticky note
  app.post('/api/chat/rooms/:roomId/notice', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    if (!roomId || !clientId) {
      res.status(400).json({ error: '参数缺失' });
      return;
    }
    const text = typeof body.text === 'string' ? body.text : '';
    const notice = store.updateNotice(roomId, sanitizeNickname(body.nickname), text);
    res.json({ notice });
  });

  // 9. Update room synced Pomodoro timer
  app.post('/api/chat/rooms/:roomId/pomodoro', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.params.roomId);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const clientId = sanitizeClientId(body.clientId);
    const rawAction = typeof body.action === 'string' ? body.action : 'start';
    const validActions = new Set(['start', 'pause', 'resume', 'stop']);
    if (!roomId || !clientId || !validActions.has(rawAction)) {
      res.status(400).json({ error: '番茄钟操作参数无效' });
      return;
    }
    const pomodoro = store.updatePomodoro(roomId, {
      action: rawAction as 'start' | 'pause' | 'resume' | 'stop',
      phase: body.phase as PomodoroPhase | undefined,
      label: typeof body.label === 'string' ? body.label : undefined,
      durationSec: typeof body.durationSec === 'number' ? body.durationSec : undefined,
      startedBy: sanitizeNickname(body.startedBy),
    });
    res.json({ pomodoro, serverTimeMs: store.now() });
  });

  // 10. Upload temporary file (separated from chat messages)
  app.post('/api/chat/files', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const roomId = sanitizeRoomId(body.roomId);
    const clientId = sanitizeClientId(body.clientId);
    const fileName = sanitizeFileName(body.fileName);
    const payloadBase64 = typeof body.payloadBase64 === 'string' ? body.payloadBase64.trim() : '';

    if (!roomId || !clientId || !fileName || !payloadBase64) {
      res.status(400).json({
        error: '文件参数不完整，仅支持 .json / .txt / .md / .xlsx / .csv / .png / .jpg / .webp',
      });
      return;
    }

    // Quick pre-decode base64 size guard (5 MB binary -> ~6.9 MB base64)
    if (payloadBase64.length > 7_400_000) {
      res.status(413).json({ error: '单个文件体积超过 5 MB 上限' });
      return;
    }

    const compressed = Boolean(body.compressed);
    const mimeType = normalizeMimeForFileName(fileName, body.mimeType);
    let buffer: Buffer;
    try {
      buffer = Buffer.from(payloadBase64, 'base64');
    } catch {
      res.status(400).json({ error: '文件编码格式无效' });
      return;
    }

    // Defensive server-side JSON sanitization if an uncompressed JSON was sent directly
    if (!compressed && fileName.toLowerCase().endsWith('.json')) {
      try {
        const parsed = JSON.parse(buffer.toString('utf8'));
        const sanitized = sanitizeSensitiveJsonDeep(parsed);
        buffer = Buffer.from(JSON.stringify(sanitized), 'utf8');
      } catch {
        // Keep raw UTF-8 text if invalid JSON
      }
    }

    const rawBytes =
      typeof body.rawBytes === 'number' && Number.isFinite(body.rawBytes) && body.rawBytes > 0
        ? Math.floor(body.rawBytes)
        : buffer.byteLength;

    const stored = store.storeFile({
      roomId,
      fileName,
      mimeType,
      compressed,
      rawBytes,
      buffer,
    });

    if (!stored.ok) {
      res.status(stored.status).json({ error: stored.error });
      return;
    }

    res.status(201).json({
      fileId: stored.file.fileId,
      fileName: stored.file.fileName,
      mimeType: stored.file.mimeType,
      compressed: stored.file.compressed,
      rawBytes: stored.file.rawBytes,
      storedBytes: stored.file.storedBytes,
      expiresAtMs: stored.file.expiresAtMs,
    });
  });

  // 11. Download / preview temporary file on demand
  app.get('/api/chat/files/:fileId', (req: Request, res: Response) => {
    const fileId = sanitizeRoomId(req.params.fileId);
    if (!fileId) {
      res.status(400).json({ error: '无效的文件标识' });
      return;
    }

    const record = store.getFile(fileId);
    if (!record) {
      res.status(404).json({ error: '该临时文件已超过 48 小时过期或已被清理' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=3600');

    if (req.query.format === 'json') {
      res.json({
        fileId: record.fileId,
        fileName: record.fileName,
        mimeType: record.mimeType,
        compressed: record.compressed,
        rawBytes: record.rawBytes,
        storedBytes: record.storedBytes,
        payloadBase64: record.buffer.toString('base64'),
      });
      return;
    }

    const isSafeInlineImage = ALLOWED_IMAGE_MIMES.has(record.mimeType) && !record.compressed;
    const encodedName = encodeURIComponent(record.fileName);
    res.setHeader('Content-Type', isSafeInlineImage ? record.mimeType : 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `${isSafeInlineImage ? 'inline' : 'attachment'}; filename*=UTF-8''${encodedName}`
    );
    res.send(record.buffer);
  });

  return store;
}

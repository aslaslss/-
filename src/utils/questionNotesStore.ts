import { useEffect, useState } from 'react';

export const QUESTION_NOTES_STORAGE_KEY = 'med_quiz_question_notes_v1';
export const QUESTION_NOTES_UPDATED_EVENT = 'med-quiz:question-notes-updated';

export interface QuestionNoteRecord {
  bankId: string;
  questionId: string;
  content: string;
  updatedAt: number;
  pinnedCount: number;
  pinnedHashes?: string[];
}

export type QuestionNotesMap = Record<string, QuestionNoteRecord>;

export function makeQuestionNoteKey(bankId: string, questionId: string): string {
  return `${bankId}::${questionId}`;
}

export function parseQuestionNoteKey(key: string): {
  bankId: string;
  questionId: string;
} | null {
  const sepIdx = key.indexOf('::');
  if (sepIdx <= 0 || sepIdx >= key.length - 2) return null;
  return {
    bankId: key.slice(0, sepIdx),
    questionId: key.slice(sepIdx + 2),
  };
}

function normalizeNoteSnippet(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim();
}

function computeSnippetHash(text: string): string {
  const norm = normalizeNoteSnippet(text);
  let hash = 2166136261;
  for (let i = 0; i < norm.length; i += 1) {
    hash ^= norm.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${(hash >>> 0).toString(36)}-${norm.length}`;
}

function sanitizeNoteRecord(
  fallbackKey: string,
  raw: unknown
): QuestionNoteRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Partial<QuestionNoteRecord>;
  const parsedKey = parseQuestionNoteKey(fallbackKey);
  const bankId =
    typeof rec.bankId === 'string' && rec.bankId.trim()
      ? rec.bankId.trim()
      : parsedKey?.bankId ?? '';
  const questionId =
    typeof rec.questionId === 'string' && rec.questionId.trim()
      ? rec.questionId.trim()
      : parsedKey?.questionId ?? '';
  const content =
    typeof rec.content === 'string' ? rec.content.replace(/\r\n/g, '\n') : '';
  if (!bankId || !questionId || !content.trim()) return null;

  const updatedAt =
    typeof rec.updatedAt === 'number' && Number.isFinite(rec.updatedAt)
      ? rec.updatedAt
      : Date.now();
  const pinnedCount =
    typeof rec.pinnedCount === 'number' &&
    Number.isFinite(rec.pinnedCount) &&
    rec.pinnedCount >= 0
      ? Math.floor(rec.pinnedCount)
      : 0;
  const pinnedHashes = Array.isArray(rec.pinnedHashes)
    ? rec.pinnedHashes
        .filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
        .slice(-40)
    : undefined;

  return {
    bankId,
    questionId,
    content: content.trim(),
    updatedAt,
    pinnedCount,
    ...(pinnedHashes && pinnedHashes.length > 0 ? { pinnedHashes } : {}),
  };
}

export function sanitizeQuestionNotesMap(raw: unknown): QuestionNotesMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: QuestionNotesMap = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const rec = sanitizeNoteRecord(k, v);
    if (!rec) continue;
    out[makeQuestionNoteKey(rec.bankId, rec.questionId)] = rec;
  }
  return out;
}

export function loadAllQuestionNotes(): QuestionNotesMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(QUESTION_NOTES_STORAGE_KEY);
    if (!raw) return {};
    return sanitizeQuestionNotesMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function writeAllQuestionNotes(notes: QuestionNotesMap): void {
  if (typeof window === 'undefined') return;
  try {
    const sanitized = sanitizeQuestionNotesMap(notes);
    if (Object.keys(sanitized).length === 0) {
      window.localStorage.removeItem(QUESTION_NOTES_STORAGE_KEY);
    } else {
      window.localStorage.setItem(
        QUESTION_NOTES_STORAGE_KEY,
        JSON.stringify(sanitized)
      );
    }
    window.dispatchEvent(new CustomEvent(QUESTION_NOTES_UPDATED_EVENT));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function getQuestionNote(
  bankId: string | null | undefined,
  questionId: string | null | undefined
): QuestionNoteRecord | null {
  if (!bankId || !questionId) return null;
  const all = loadAllQuestionNotes();
  return all[makeQuestionNoteKey(bankId, questionId)] ?? null;
}

export function saveQuestionNote(
  bankId: string,
  questionId: string,
  content: string
): QuestionNoteRecord | null {
  if (!bankId || !questionId) return null;
  const all = loadAllQuestionNotes();
  const key = makeQuestionNoteKey(bankId, questionId);
  const trimmed = content.replace(/\r\n/g, '\n').trim();

  if (!trimmed) {
    if (key in all) {
      delete all[key];
      writeAllQuestionNotes(all);
    }
    return null;
  }

  const existing = all[key];
  const nextRecord: QuestionNoteRecord = {
    bankId,
    questionId,
    content: trimmed,
    updatedAt: Date.now(),
    pinnedCount: existing?.pinnedCount ?? 0,
    ...(existing?.pinnedHashes ? { pinnedHashes: existing.pinnedHashes } : {}),
  };
  all[key] = nextRecord;
  writeAllQuestionNotes(all);
  return nextRecord;
}

export function clearQuestionNote(bankId: string, questionId: string): void {
  if (!bankId || !questionId) return;
  const all = loadAllQuestionNotes();
  const key = makeQuestionNoteKey(bankId, questionId);
  if (!(key in all)) return;
  delete all[key];
  writeAllQuestionNotes(all);
}

export interface PinAiSnippetInput {
  bankId: string;
  questionId: string;
  snippet: string;
  characterName: string;
  actionLabel: string;
  nowMs?: number;
}

export interface PinAiSnippetResult {
  record: QuestionNoteRecord;
  status: 'created' | 'appended' | 'duplicate';
}

export function pinAiSnippetToQuestionNote(
  input: PinAiSnippetInput
): PinAiSnippetResult {
  const cleanSnippet = input.snippet.replace(/\r\n/g, '\n').trim();
  if (!input.bankId || !input.questionId || !cleanSnippet) {
    throw new Error('缺少题目信息或 AI 回复正文，无法保存到笔记。');
  }

  const all = loadAllQuestionNotes();
  const key = makeQuestionNoteKey(input.bankId, input.questionId);
  const existing = all[key];
  const now = input.nowMs ?? Date.now();
  const snippetHash = computeSnippetHash(cleanSnippet);
  const normalizedSnippet = normalizeNoteSnippet(cleanSnippet);

  if (existing) {
    const existingHashes = existing.pinnedHashes ?? [];
    const normalizedExisting = normalizeNoteSnippet(existing.content);
    if (
      existingHashes.includes(snippetHash) ||
      (normalizedSnippet.length >= 12 &&
        normalizedExisting.includes(normalizedSnippet))
    ) {
      return { record: existing, status: 'duplicate' };
    }
  }

  const d = new Date(now);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const charTag = input.characterName.trim() || 'AI 助教';
  const modeTag = input.actionLabel.trim() || '精讲重点';
  const formattedBlock = `【${charTag} · ${modeTag} · ${hh}:${mm}】\n${cleanSnippet}`;

  const nextContent = existing?.content.trim()
    ? `${existing.content.trim()}\n\n${formattedBlock}`
    : formattedBlock;

  const nextHashes = [...(existing?.pinnedHashes ?? []), snippetHash].slice(-40);
  const nextRecord: QuestionNoteRecord = {
    bankId: input.bankId,
    questionId: input.questionId,
    content: nextContent,
    updatedAt: now,
    pinnedCount: (existing?.pinnedCount ?? 0) + 1,
    pinnedHashes: nextHashes,
  };

  all[key] = nextRecord;
  writeAllQuestionNotes(all);
  return {
    record: nextRecord,
    status: existing ? 'appended' : 'created',
  };
}

/**
 * Merges incoming notes into existing notes cleanly (used by Time Capsule merge restore).
 * Preserves existing non-empty user notes and fills missing entries or appends non-duplicate lines when same key collides.
 */
export function mergeQuestionNotes(
  incomingRaw: unknown,
  bankIdRemap: Record<string, string> = {}
): { added: number; merged: number } {
  const current = loadAllQuestionNotes();
  const incoming = sanitizeQuestionNotesMap(incomingRaw);
  let added = 0;
  let merged = 0;

  for (const rec of Object.values(incoming)) {
    const targetBankId = bankIdRemap[rec.bankId] ?? rec.bankId;
    const key = makeQuestionNoteKey(targetBankId, rec.questionId);
    const existing = current[key];

    if (!existing) {
      current[key] = {
        ...rec,
        bankId: targetBankId,
      };
      added += 1;
      continue;
    }

    const existingNorm = normalizeNoteSnippet(existing.content);
    const incomingNorm = normalizeNoteSnippet(rec.content);
    if (!incomingNorm || existingNorm.includes(incomingNorm)) {
      continue;
    }

    if (incomingNorm.includes(existingNorm)) {
      current[key] = {
        ...rec,
        bankId: targetBankId,
        pinnedCount: Math.max(existing.pinnedCount, rec.pinnedCount),
        updatedAt: Math.max(existing.updatedAt, rec.updatedAt),
      };
      merged += 1;
      continue;
    }

    current[key] = {
      bankId: targetBankId,
      questionId: rec.questionId,
      content: `${existing.content.trim()}\n\n【导入合并笔记】\n${rec.content.trim()}`,
      updatedAt: Math.max(existing.updatedAt, rec.updatedAt),
      pinnedCount: Math.max(existing.pinnedCount, rec.pinnedCount),
      pinnedHashes: [
        ...(existing.pinnedHashes ?? []),
        ...(rec.pinnedHashes ?? []),
      ].slice(-40),
    };
    merged += 1;
  }

  writeAllQuestionNotes(current);
  return { added, merged };
}

export function replaceAllQuestionNotes(incomingRaw: unknown): QuestionNotesMap {
  const sanitized = sanitizeQuestionNotesMap(incomingRaw);
  writeAllQuestionNotes(sanitized);
  return sanitized;
}

/**
 * Copies every question note belonging to sourceBankId into targetBankId
 * (preserving content, updatedAt, pinnedCount, and pinnedHashes) and notifies listeners.
 */
export function cloneBankQuestionNotes(
  sourceBankId: string,
  targetBankId: string
): number {
  const src = sourceBankId.trim();
  const dst = targetBankId.trim();
  if (!src || !dst || src === dst) return 0;

  const all = loadAllQuestionNotes();
  let copied = 0;

  for (const rec of Object.values(all)) {
    if (rec.bankId !== src) continue;
    const nextKey = makeQuestionNoteKey(dst, rec.questionId);
    all[nextKey] = {
      ...rec,
      bankId: dst,
      ...(rec.pinnedHashes ? { pinnedHashes: [...rec.pinnedHashes] } : {}),
    };
    copied += 1;
  }

  if (copied > 0) {
    writeAllQuestionNotes(all);
  }
  return copied;
}

export function formatNoteUpdatedAt(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (sameDay) return `今天 ${hh}:${mm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

export function useQuestionNotesMap(): QuestionNotesMap {
  const [notesMap, setNotesMap] = useState<QuestionNotesMap>(() =>
    loadAllQuestionNotes()
  );

  useEffect(() => {
    const sync = () => {
      setNotesMap(loadAllQuestionNotes());
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === QUESTION_NOTES_STORAGE_KEY) {
        sync();
      }
    };
    window.addEventListener(QUESTION_NOTES_UPDATED_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(QUESTION_NOTES_UPDATED_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return notesMap;
}

export function useQuestionNote(
  bankId: string | null | undefined,
  questionId: string | null | undefined
): QuestionNoteRecord | null {
  const notesMap = useQuestionNotesMap();
  if (!bankId || !questionId) return null;
  return notesMap[makeQuestionNoteKey(bankId, questionId)] ?? null;
}

import { useEffect, useRef, useState } from 'react';
import { Check, Edit3, Plus, Share2, StickyNote, Trash2, X } from 'lucide-react';
import {
  clearQuestionNote,
  formatNoteUpdatedAt,
  saveQuestionNote,
  useQuestionNote,
} from '../utils/questionNotesStore';

interface QuestionNoteCardProps {
  bankId: string;
  questionId: string;
  variant?: 'practice' | 'compact' | 'flashcardBack' | 'kaoshibao';
  defaultEditing?: boolean;
  /** Incrementing this nonce externally opens the inline note editor */
  externalEditNonce?: number;
  /** Optional callback to share this mnemonic note as a drift card to the study room */
  onShareNoteToChat?: (noteContent: string) => void;
}

export function QuestionNoteCard({
  bankId,
  questionId,
  variant = 'practice',
  defaultEditing = false,
  externalEditNonce = 0,
  onShareNoteToChat,
}: QuestionNoteCardProps) {
  const note = useQuestionNote(bankId, questionId);
  const [editing, setEditing] = useState(defaultEditing);
  const lastExternalEditNonceRef = useRef(externalEditNonce);
  const [draft, setDraft] = useState(note?.content ?? '');
  const [confirmClear, setConfirmClear] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const prevQuestionKeyRef = useRef(`${bankId}::${questionId}`);

  // Reset local editor state whenever switching to another question
  useEffect(() => {
    const nextKey = `${bankId}::${questionId}`;
    if (prevQuestionKeyRef.current !== nextKey) {
      prevQuestionKeyRef.current = nextKey;
      setEditing(defaultEditing);
      setConfirmClear(false);
      setSavedFeedback(false);
    }
    setDraft(note?.content ?? '');
  }, [bankId, questionId, note?.content, defaultEditing]);

  useEffect(() => {
    if (externalEditNonce > 0 && externalEditNonce !== lastExternalEditNonceRef.current) {
      lastExternalEditNonceRef.current = externalEditNonce;
      setDraft(note?.content ?? '');
      setConfirmClear(false);
      setEditing(true);
    }
  }, [externalEditNonce, note?.content]);

  useEffect(() => {
    if (editing) {
      window.requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    }
  }, [editing]);

  const handleSave = (closeEditor = true) => {
    const trimmed = draft.trim();
    if (!trimmed) {
      clearQuestionNote(bankId, questionId);
      setDraft('');
      setEditing(false);
      setConfirmClear(false);
      return;
    }
    const saved = saveQuestionNote(bankId, questionId, trimmed);
    setDraft(saved?.content ?? trimmed);
    if (closeEditor) {
      setEditing(false);
    }
    setSavedFeedback(true);
    window.setTimeout(() => setSavedFeedback(false), 1600);
  };

  const handleCancelEdit = () => {
    setDraft(note?.content ?? '');
    setEditing(false);
    setConfirmClear(false);
  };

  const handleBlurAutoSave = () => {
    const currentStored = (note?.content ?? '').trim();
    const nextDraft = draft.trim();
    if (nextDraft !== currentStored && nextDraft.length > 0) {
      saveQuestionNote(bankId, questionId, nextDraft);
      setSavedFeedback(true);
      window.setTimeout(() => setSavedFeedback(false), 1600);
    }
  };

  // Flashcard back variant: only renders highlighted box when a note exists (or while inline-editing)
  if (variant === 'flashcardBack') {
    if (!note && !editing) return null;

    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="rounded-xl border border-brand-border bg-brand-soft/45 p-3.5 sm:p-4 space-y-2 text-left"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-brand-text">
            <StickyNote className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>我的防坑笔记</span>
            {note && note.pinnedCount > 0 && (
              <span className="text-[11px] font-normal text-ink-3 tabular-nums">
                · 已钉入 {note.pinnedCount} 条 AI 片段
              </span>
            )}
          </div>
          {!editing && (
            <button
              type="button"
              onClick={() => {
                setDraft(note?.content ?? '');
                setEditing(true);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-brand-text hover:bg-surface/75 rounded-md transition-colors cursor-pointer"
            >
              <Edit3 className="w-3 h-3" aria-hidden="true" />
              微调
            </button>
          )}
        </div>

        {editing ? (
          <div className="space-y-2">
            <textarea
              ref={textareaRef}
              rows={3}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={handleBlurAutoSave}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleSave(true);
                }
              }}
              placeholder="写下本题防坑提醒、记忆口诀或混淆点..."
              className="w-full px-3 py-2 text-sm text-ink placeholder:text-ink-3 bg-surface border border-brand-border rounded-lg focus:outline-none focus:border-brand resize-y"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCancelEdit}
                className="px-2.5 py-1 text-xs font-medium text-ink-2 bg-surface border border-line rounded-md hover:bg-subtle cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => handleSave(true)}
                className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-md cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                保存笔记
              </button>
            </div>
          </div>
        ) : (
          <p className="text-[13.5px] text-ink leading-relaxed whitespace-pre-wrap">
            {note?.content}
          </p>
        )}
      </div>
    );
  }

  // Collapsed 1-line prompt when empty and not editing
  if (!note && !editing) {
    if (variant === 'kaoshibao') {
      return (
        <div
          onClick={(e) => e.stopPropagation()}
          className="rounded-xl bg-subtle/60 px-4 py-4 text-center space-y-1.5"
        >
          <p className="text-xs text-ink-3">
            还没有为这道题记防坑笔记，可点击右上角「写笔记」或钉选 AI 口诀
          </p>
          {savedFeedback && (
            <p className="text-[11px] font-medium text-ok-text">已更新</p>
          )}
        </div>
      );
    }
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setDraft('');
          setEditing(true);
        }}
        className={`w-full flex items-center justify-between gap-2 text-left border border-dashed border-line hover:border-brand-border bg-elevated/60 hover:bg-brand-soft/35 rounded-xl transition-colors cursor-pointer ${
          variant === 'compact' ? 'px-3 py-2 text-xs' : 'px-3.5 py-2.5 text-xs sm:text-[13px]'
        }`}
      >
        <span className="inline-flex items-center gap-1.5 text-ink-2 hover:text-brand-text font-medium">
          <Plus className="w-3.5 h-3.5 text-brand-text shrink-0" aria-hidden="true" />
          <span>记一条本题防坑笔记 / 记忆口诀</span>
        </span>
        {savedFeedback && (
          <span className="text-[11px] font-medium text-ok-text shrink-0">
            已更新
          </span>
        )}
      </button>
    );
  }

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className={`rounded-xl border border-brand-border/75 bg-elevated space-y-2.5 ${
        variant === 'compact' ? 'p-3' : 'p-3.5 sm:p-4'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-brand-text">
            <StickyNote className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>我的防坑笔记</span>
          </span>
          {note?.updatedAt && (
            <span className="text-[11px] text-ink-3 tabular-nums">
              {formatNoteUpdatedAt(note.updatedAt)}
            </span>
          )}
          {note && note.pinnedCount > 0 && (
            <span className="text-[11px] text-ink-3 tabular-nums">
              · 含 {note.pinnedCount} 条 AI 钉选
            </span>
          )}
          {savedFeedback && (
            <span className="text-[11px] font-medium text-ok-text">
              ✓ 已保存
            </span>
          )}
        </div>

        {!editing && note && (
          <div className="flex items-center gap-1.5 shrink-0">
            {onShareNoteToChat && note.content.trim() && (
              <button
                type="button"
                onClick={() => onShareNoteToChat(note.content)}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-brand-text bg-brand-soft/60 hover:bg-brand-soft border border-brand-border/60 rounded-md transition-colors cursor-pointer"
                title="把这条防坑口诀分享到自习室"
              >
                <Share2 className="w-3 h-3" aria-hidden="true" />
                分享口诀
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setDraft(note.content);
                setConfirmClear(false);
                setEditing(true);
              }}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line hover:bg-subtle rounded-md transition-colors cursor-pointer"
            >
              <Edit3 className="w-3 h-3" aria-hidden="true" />
              编辑
            </button>

            {confirmClear ? (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    clearQuestionNote(bankId, questionId);
                    setDraft('');
                    setConfirmClear(false);
                  }}
                  className="px-2 py-1 text-xs font-semibold text-white bg-err-solid hover:opacity-90 rounded-md cursor-pointer"
                >
                  确认清空
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="p-1 text-ink-3 hover:text-ink cursor-pointer"
                  aria-label="取消清空"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-ink-3 hover:text-err-text bg-surface border border-line hover:border-err-border rounded-md transition-colors cursor-pointer"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
                清空
              </button>
            )}
          </div>
        )}
      </div>

      {editing ? (
        <div className="space-y-2.5">
          <textarea
            ref={textareaRef}
            rows={variant === 'compact' ? 3 : 4}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={handleBlurAutoSave}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                handleSave(true);
              }
            }}
            placeholder="记录易错陷阱、易混淆鉴别点或顺口溜口诀（支持多行与 Ctrl+Enter 保存）..."
            className="w-full px-3 py-2.5 text-sm text-ink placeholder:text-ink-3 bg-surface border border-line rounded-lg focus:outline-none focus:border-brand resize-y"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-ink-3">
              支持换行 · 失焦自动保存或按 Ctrl+Enter
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancelEdit}
                className="px-3 py-1.5 text-xs font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => handleSave(true)}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                保存笔记
              </button>
            </div>
          </div>
        </div>
      ) : (
        <p className="text-[13.5px] text-ink leading-relaxed whitespace-pre-wrap">
          {note?.content}
        </p>
      )}
    </div>
  );
}

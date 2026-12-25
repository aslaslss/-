import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Check, Copy, Plus, X } from 'lucide-react';
import {
  getMotionCtxApiSnippetsForMode,
  type MotionDisplayMode,
} from '../utils/motionScriptRuntime';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

export interface MotionApiDrawerProps {
  open: boolean;
  displayMode?: MotionDisplayMode;
  onClose: () => void;
  onInsertSnippet: (snippet: string) => void;
}

async function copyTextSafe(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function MotionApiDrawer({
  open,
  displayMode = 'live2d',
  onClose,
  onInsertSnippet,
}: MotionApiDrawerProps) {
  const apiSnippets = getMotionCtxApiSnippetsForMode(displayMode);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useBodyScrollLock(open);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    // Capture phase ensures Escape closes only this drawer and does not dismiss the parent modal
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!open || typeof document === 'undefined') return null;

  const handleCopySignature = async (id: string, signature: string) => {
    await copyTextSafe(signature);
    setCopiedId(id);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId(null);
      copyTimerRef.current = null;
    }, 1600);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[85] flex justify-end bg-black/35 backdrop-blur-[1px] touch-none"
      role="dialog"
      aria-modal="true"
      aria-label="ctx Engine 全部参数说明"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm sm:max-w-[420px] h-full bg-surface border-l border-line shadow-2xl flex flex-col text-ink"
      >
        <header className="px-4 py-3.5 border-b border-line flex items-center justify-between gap-2 shrink-0 bg-surface touch-none">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <BookOpen
                className="w-4 h-4 text-brand-text shrink-0"
                aria-hidden="true"
              />
              <h3 className="text-sm font-bold text-ink truncate">
                ctx Engine 参数速查卡
              </h3>
            </div>
            <p className="text-[11px] text-ink-3 mt-0.5">
              点击任意卡片即可复制调用签名，按 Esc 或点外部关闭
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭参数说明抽屉"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-subtle transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain p-3.5 space-y-2">
          {apiSnippets.map((item) => {
            const isCopied = copiedId === item.id;
            return (
              <div
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={() => void handleCopySignature(item.id, item.signature)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void handleCopySignature(item.id, item.signature);
                  }
                }}
                className={`group p-3 rounded-xl border transition-colors cursor-pointer ${
                  isCopied
                    ? 'bg-ok-bg/40 border-ok-border'
                    : 'bg-elevated/60 border-line hover:border-brand/60 hover:bg-brand-soft/30'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-[11.5px] font-semibold text-brand-text break-all">
                      {item.signature}
                    </div>
                    <div className="text-[11px] text-ink-2 mt-1 leading-snug">
                      <span className="font-semibold text-ink">{item.label}</span>
                      {' · '}
                      {item.desc}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0 whitespace-nowrap ${
                      isCopied
                        ? 'bg-ok-bg text-ok-text border border-ok-border'
                        : 'bg-surface text-ink-3 border border-line-soft group-hover:text-brand-text'
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-2.5 h-2.5" aria-hidden="true" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="w-2.5 h-2.5" aria-hidden="true" />
                        复制
                      </>
                    )}
                  </span>
                </div>

                <div className="mt-2 pt-2 border-t border-line-soft flex items-center justify-between gap-2">
                  <code className="font-mono text-[10px] text-ink-3 truncate">
                    {item.snippet}
                  </code>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onInsertSnippet(item.snippet);
                    }}
                    className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-surface hover:bg-brand-soft border border-line hover:border-brand/50 text-[10.5px] font-semibold text-ink-2 hover:text-brand-text transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-2.5 h-2.5" aria-hidden="true" />
                    插入示例
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body
  );
}

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  RotateCcw,
  Settings,
  Sparkles,
  Square,
} from 'lucide-react';
import type { AiProviderConfig } from '../types/quiz';
import {
  PROMPT_SCENE_QUICK_CHIPS,
  formatActiveAiModelLabel,
  isAiConfigReadyForPromptHelper,
  streamPromptRewrite,
  type PromptAiCharacterContext,
  type PromptAiScene,
} from '../utils/promptAiHelper';

interface PromptAiAssistantBarProps {
  aiConfig: AiProviderConfig;
  onOpenAiSettings?: () => void;
  scene: PromptAiScene;
  currentValue: string;
  onApplyValue: (nextVal: string) => void;
  characterContext?: PromptAiCharacterContext;
  defaultCollapsed?: boolean;
  collapseLabel?: string;
  placeholder?: string;
  disabled?: boolean;
}

export function PromptAiAssistantBar({
  aiConfig,
  onOpenAiSettings,
  scene,
  currentValue,
  onApplyValue,
  characterContext,
  defaultCollapsed = false,
  collapseLabel = '✨ AI 帮我写 / 润色提示词',
  placeholder = '用中文告诉 AI 怎么改提示词，如：换白大褂、加银丝眼镜、表情更温柔…',
  disabled = false,
}: PromptAiAssistantBarProps) {
  const [expanded, setExpanded] = useState(!defaultCollapsed);
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const latestValueRef = useRef<string>(currentValue);
  latestValueRef.current = currentValue;

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const modelLabel = formatActiveAiModelLabel(aiConfig);
  const configReady = isAiConfigReadyForPromptHelper(aiConfig);
  const chips = PROMPT_SCENE_QUICK_CHIPS[scene];

  const runRewrite = async (overrideInstruction?: string) => {
    const instrToRun = (overrideInstruction ?? instruction).trim();
    if (!instrToRun) {
      setFeedback({
        type: 'err',
        text: '请先输入修改要求，或直接点击下方快捷改词按钮。',
      });
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const beforeText = latestValueRef.current;
    setBusy(true);
    setFeedback(null);

    try {
      let capturedUndo = false;
      const finalText = await streamPromptRewrite({
        aiConfig,
        scene,
        currentPrompt: beforeText,
        instruction: instrToRun,
        characterContext,
        signal: controller.signal,
        onPartialText: (partial) => {
          if (!capturedUndo) {
            setUndoSnapshot(beforeText);
            capturedUndo = true;
          }
          onApplyValue(partial);
        },
      });

      if (!capturedUndo) {
        setUndoSnapshot(beforeText);
      }
      onApplyValue(finalText);
      if (!overrideInstruction) {
        setInstruction('');
      }
      setFeedback({
        type: 'ok',
        text: '已按指令改写提示词，可直接生图或点击撤销还原。',
      });
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setFeedback({ type: 'err', text: '已停止本次 AI 改词。' });
      } else {
        setFeedback({
          type: 'err',
          text:
            err instanceof Error
              ? err.message
              : 'AI 改写提示词失败，请检查渠道配置后重试。',
        });
      }
    } finally {
      setBusy(false);
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !busy && !disabled) {
      e.preventDefault();
      void runRewrite();
    }
  };

  if (!expanded) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg bg-brand-soft/75 border border-brand-border/80 text-[11px] font-medium text-brand-text hover:opacity-90 transition-opacity cursor-pointer"
        >
          <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{collapseLabel}</span>
          <ChevronDown className="w-3 h-3 opacity-80" aria-hidden="true" />
        </button>
        {undoSnapshot !== null && (
          <button
            type="button"
            onClick={() => {
              onApplyValue(undoSnapshot);
              setUndoSnapshot(null);
              setFeedback({ type: 'ok', text: '已恢复到 AI 改写前的提示词。' });
            }}
            className="inline-flex items-center gap-1 h-7 px-2 rounded-md bg-elevated border border-line text-[10.5px] font-medium text-ink-2 hover:text-ink cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            撤销上次 AI 改写
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="p-2.5 rounded-lg bg-elevated/85 border border-line-soft space-y-2">
      {/* Header row: title + active model indicator + optional collapse */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-brand-text">
          <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>文字 AI 实时改提示词</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] text-ink-3 truncate max-w-[180px]">
            使用当前模型：{modelLabel}
          </span>
          {(!configReady.ok || onOpenAiSettings) && onOpenAiSettings && (
            <button
              type="button"
              onClick={onOpenAiSettings}
              title="配置或切换 AI 渠道"
              className="inline-flex items-center gap-0.5 text-[10px] font-medium text-brand-text hover:underline cursor-pointer"
            >
              <Settings className="w-2.5 h-2.5" aria-hidden="true" />
              切换渠道
            </button>
          )}
          {defaultCollapsed && (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="inline-flex items-center gap-0.5 text-[10px] text-ink-3 hover:text-ink cursor-pointer"
            >
              收起
              <ChevronUp className="w-3 h-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Single-row instruction input + action button */}
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={instruction}
          disabled={busy || disabled}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={handleKeyDown}
          maxLength={400}
          placeholder={placeholder}
          className="flex-1 min-w-0 h-8 px-2.5 text-[11px] text-ink placeholder:text-ink-3 bg-surface border border-line rounded-lg focus:outline-none focus:border-brand disabled:opacity-55"
        />
        {busy ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-err-bg border border-err-border text-err-text text-[11px] font-semibold shrink-0 cursor-pointer"
          >
            <Square className="w-3 h-3 fill-current" aria-hidden="true" />
            停止
          </button>
        ) : (
          <button
            type="button"
            disabled={disabled || !configReady.ok}
            onClick={() => void runRewrite()}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-brand hover:bg-brand-hover disabled:opacity-50 text-white text-[11px] font-semibold shrink-0 cursor-pointer transition-colors"
          >
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            AI 改词
          </button>
        )}
      </div>

      {/* Quick preset chips + undo button */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {chips.map((chip) => (
            <button
              key={chip.label}
              type="button"
              disabled={busy || disabled || !configReady.ok}
              onClick={() => void runRewrite(chip.instruction)}
              className="h-6 px-2 rounded-md bg-surface border border-line hover:border-brand-border hover:text-brand-text text-[10.5px] font-medium text-ink-2 disabled:opacity-45 cursor-pointer transition-colors whitespace-nowrap"
            >
              {chip.label}
            </button>
          ))}
        </div>

        {undoSnapshot !== null && !busy && (
          <button
            type="button"
            onClick={() => {
              onApplyValue(undoSnapshot);
              setUndoSnapshot(null);
              setFeedback({ type: 'ok', text: '已恢复为 AI 改写前的提示词。' });
            }}
            className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-surface border border-line hover:bg-subtle text-[10.5px] font-medium text-ink-2 hover:text-ink cursor-pointer shrink-0"
          >
            <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" />
            撤销上次 AI 改写
          </button>
        )}
      </div>

      {/* Live progress / incomplete config / status banner */}
      {busy && (
        <div className="flex items-center gap-1.5 text-[10.5px] text-brand-text">
          <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
          <span>正在根据指令实时改写提示词…</span>
        </div>
      )}

      {!configReady.ok && (
        <div className="px-2 py-1.5 rounded-md bg-warn-bg/60 border border-warn-border text-[10.5px] text-warn-text flex flex-wrap items-center justify-between gap-2">
          <span>{configReady.reason}</span>
          {onOpenAiSettings && (
            <button
              type="button"
              onClick={onOpenAiSettings}
              className="font-semibold underline cursor-pointer shrink-0"
            >
              去配置渠道
            </button>
          )}
        </div>
      )}

      {feedback && !busy && (
        <div
          className={`px-2 py-1 rounded-md text-[10.5px] leading-snug border ${
            feedback.type === 'err'
              ? 'bg-err-bg border-err-border text-err-text'
              : 'bg-ok-bg border-ok-border text-ok-text'
          }`}
        >
          {feedback.text}
        </div>
      )}
    </div>
  );
}

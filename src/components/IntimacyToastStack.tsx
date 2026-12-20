import type { MouseEvent, PointerEvent, TouchEvent } from 'react';
import {
  Flame,
  Heart,
  Moon,
  ScrollText,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import type { CompanionToastItem } from '../types/companion';

export interface AffinityGainPillPayload {
  id: string;
  charName: string;
  gained: number;
  feverBoosted?: boolean;
  leaving?: boolean;
}

const LEFT_TOP_STACK_POS_CLASS =
  'fixed left-[10px] sm:left-3.5 top-[max(10px,env(safe-area-inset-top))] sm:top-3 z-[85] flex flex-col items-start gap-1.5 max-w-[calc(100vw-20px)] pointer-events-none select-none';

function AffinityMiniPillItem({ pill }: { pill: AffinityGainPillPayload }) {
  return (
    <div
      key={pill.id}
      aria-live="polite"
      aria-atomic="true"
      className={`h-7 px-2.5 rounded-full border backdrop-blur-md shadow-sm inline-flex items-center gap-1.5 text-[11.5px] font-semibold leading-none whitespace-nowrap ${
        pill.feverBoosted
          ? 'bg-brand-soft/92 border-brand-border text-brand-text'
          : 'bg-surface/92 border-brand-border/75 text-ink'
      } ${pill.leaving ? 'affinity-pill-leave' : 'affinity-pill-enter'}`}
    >
      <Heart
        className="w-3 h-3 text-brand-text fill-current shrink-0"
        aria-hidden="true"
      />
      <span className="truncate max-w-[120px]">{pill.charName}</span>
      <span className="font-mono font-bold text-brand-text tabular-nums">
        +{pill.gained}
      </span>
      {pill.feverBoosted && (
        <span className="text-[10px] font-bold text-brand-text/90 tabular-nums">
          1.5×
        </span>
      )}
    </div>
  );
}

function IntimacyToastItems({
  toasts,
  onDismiss,
}: {
  toasts: CompanionToastItem[];
  onDismiss: (id: string) => void;
}) {
  const stopBubble = (e: MouseEvent | PointerEvent | TouchEvent) => {
    e.stopPropagation();
  };

  const handleClose = (e: MouseEvent<HTMLButtonElement>, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    onDismiss(id);
  };

  return (
    <>
      {toasts.map((toast) => {
        const isAchievement = toast.kind === 'achievement';
        const isHighlight =
          toast.kind === 'levelup' ||
          toast.kind === 'fever' ||
          toast.kind === 'fortune';

        const Icon = isAchievement
          ? Trophy
          : toast.kind === 'levelup'
          ? Sparkles
          : toast.kind === 'fever'
          ? Flame
          : toast.kind === 'night'
          ? Moon
          : toast.kind === 'fortune'
          ? ScrollText
          : Heart;

        return (
          <div
            key={toast.id}
            role="status"
            onClick={stopBubble}
            onPointerDown={stopBubble}
            onTouchStart={stopBubble}
            className={`pointer-events-auto w-fit max-w-[min(320px,calc(100vw-20px))] min-h-7 px-2.5 py-1 rounded-2xl border backdrop-blur-md shadow-sm inline-flex items-center gap-1.5 affinity-pill-enter ${
              isAchievement
                ? 'bg-star-bg/92 border-star-border text-ink'
                : isHighlight
                ? 'bg-brand-soft/92 border-brand-border text-ink'
                : 'bg-surface/92 border-brand-border/75 text-ink'
            }`}
          >
            <Icon
              className={`w-3.5 h-3.5 shrink-0 ${
                isAchievement ? 'text-star-text' : 'text-brand-text'
              }`}
              aria-hidden="true"
            />

            <div className="min-w-0 flex-1">
              <p className="text-[11.5px] font-semibold text-ink leading-tight">
                {toast.title}
              </p>
              {toast.subtitle && (
                <p className="text-[10.5px] text-ink-2 mt-0.5 leading-tight line-clamp-1 sm:line-clamp-2">
                  {toast.subtitle}
                </p>
              )}
            </div>

            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onTouchStart={(e) => {
                e.stopPropagation();
              }}
              onClick={(e) => handleClose(e, toast.id)}
              aria-label="关闭通知"
              className="w-5 h-5 -mr-0.5 rounded-full flex items-center justify-center text-ink-3 hover:text-ink hover:bg-subtle/80 shrink-0 cursor-pointer transition-colors"
            >
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </>
  );
}

interface CompanionNotificationAnchorProps {
  pill: AffinityGainPillPayload | null;
  toasts: CompanionToastItem[];
  onDismissToast: (id: string) => void;
}

/**
 * Unified top-left notification stack coordinating the quick affinity gain mini-pill
 * and all achievement, bond level-up, fever, night care, fortune, and repair toasts.
 */
export function CompanionNotificationAnchor({
  pill,
  toasts,
  onDismissToast,
}: CompanionNotificationAnchorProps) {
  const milestoneToasts = toasts.filter((t) => t.kind !== 'exp');
  if (!pill && milestoneToasts.length === 0) return null;

  return (
    <div aria-live="polite" className={LEFT_TOP_STACK_POS_CLASS}>
      {pill && <AffinityMiniPillItem pill={pill} />}
      {milestoneToasts.length > 0 && (
        <IntimacyToastItems toasts={milestoneToasts} onDismiss={onDismissToast} />
      )}
    </div>
  );
}

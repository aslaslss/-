import { useEffect, useRef, useState } from 'react';
import { Flame, Sparkles } from 'lucide-react';

interface ComboHudProps {
  streak: number;
  isFever: boolean;
  /** Incremented ONLY when answering correctly with streak >= 2 */
  triggerNonce: number;
}

type HudStage = 'hidden' | 'visible' | 'retracting';

/**
 * Boxed/Card themed Combo HUD with two-tier flame intensity & anti-flicker retract.
 * - Hidden at rest; slides in smoothly on correct answers with streak >= 2.
 * - Holds 1.85s then retracts back cleanly (resets timer on rapid consecutive answers).
 * - Tier 1 (2–4): warm card with crisp combo counter.
 * - Tier 2 (5+): Fever glowing card with shimmering ×1.5 intimacy badge.
 */
export function ComboHud({ streak, isFever, triggerNonce }: ComboHudProps) {
  const [stage, setStage] = useState<HudStage>('hidden');
  const [displayStreak, setDisplayStreak] = useState(0);
  const [displayFever, setDisplayFever] = useState(false);
  const [popKey, setPopKey] = useState(0);

  const holdTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastHandledNonceRef = useRef(0);

  const clearTimers = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (triggerNonce === 0 || triggerNonce === lastHandledNonceRef.current) {
      return;
    }
    lastHandledNonceRef.current = triggerNonce;

    if (streak < 2) return;

    clearTimers();
    setDisplayStreak(streak);
    setDisplayFever(isFever);
    setPopKey((k) => k + 1);
    setStage('visible');

    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      setStage('retracting');
      hideTimerRef.current = window.setTimeout(() => {
        hideTimerRef.current = null;
        setStage('hidden');
      }, 370);
    }, 1850);
  }, [triggerNonce, streak, isFever]);

  useEffect(() => {
    if (streak < 2 && stage === 'visible') {
      clearTimers();
      setStage('retracting');
      hideTimerRef.current = window.setTimeout(() => {
        hideTimerRef.current = null;
        setStage('hidden');
      }, 340);
    }
  }, [streak, stage]);

  useEffect(() => () => clearTimers(), []);

  if (stage === 'hidden' || displayStreak < 2) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className="fixed right-4 bottom-[96px] sm:right-7 sm:bottom-[104px] z-30 pointer-events-none select-none"
    >
      <div
        className={`will-change-transform ${
          stage === 'retracting' ? 'combo-stage-retract' : 'combo-stage-enter'
        }`}
      >
        <div
          key={popKey}
          className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl border backdrop-blur-md transition-all ${
            displayFever
              ? 'bg-brand-soft/95 border-brand shadow-xl fever-card-glow'
              : 'bg-surface/95 border-brand-border shadow-lg'
          }`}
        >
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              displayFever
                ? 'bg-brand text-white shadow-md'
                : 'bg-brand-soft border border-brand-border text-brand-text'
            }`}
          >
            <Flame
              className={`w-5 h-5 ${
                displayFever ? 'fill-current animate-pulse' : ''
              }`}
              aria-hidden="true"
            />
          </div>

          <div className="min-w-0">
            <div className="flex items-baseline gap-1.5 leading-none">
              <span
                className={`font-mono font-black tabular-nums tracking-tight ${
                  displayFever
                    ? 'text-2xl text-brand-text'
                    : 'text-xl text-ink'
                }`}
              >
                {displayStreak}
              </span>
              <span className="text-xs font-bold text-ink">连击</span>
              <span className="text-[10px] font-bold tracking-wider uppercase text-ink-3">
                COMBO
              </span>
            </div>

            {displayFever ? (
              <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md fever-badge-shimmer text-white text-[10px] font-bold tracking-wide">
                <Sparkles className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                <span>FEVER · 亲密度 ×1.5</span>
              </div>
            ) : (
              <p className="mt-0.5 text-[11px] font-medium text-ink-2">
                手感升温 · 再连 {Math.max(1, 5 - displayStreak)} 题进入爆燃
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

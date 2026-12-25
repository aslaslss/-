import { type CSSProperties, useEffect } from 'react';
import { BookHeart, Crown, Heart, Sparkles, X } from 'lucide-react';
import type { LevelUpCelebrationData } from '../types/companion';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface AffinityLevelUpModalProps {
  data: LevelUpCelebrationData | null;
  onClose: () => void;
  onGoMemoir: () => void;
}

const STARDUST_PARTICLES = Array.from({ length: 18 }, (_, i) => ({
  left: `${(i * 5.7 + 3) % 96}%`,
  size: 4 + (i % 4) * 2,
  delay: `${(i * 210) % 2400}ms`,
  duration: `${3.1 + (i % 5) * 0.45}s`,
  drift: `${i % 2 === 0 ? 1 : -1}` + `${16 + (i % 4) * 10}px`,
}));

export function AffinityLevelUpModal({
  data,
  onClose,
  onGoMemoir,
}: AffinityLevelUpModalProps) {
  useBodyScrollLock(Boolean(data));

  useEffect(() => {
    if (!data) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [data, onClose]);

  if (!data) return null;

  const { character, newLevel, privilegeText, congratsQuote } = data;
  const displayPortrait = character.avatarUrl;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`羁绊升级至 Lv.${newLevel.level} ${newLevel.title}`}
      onClick={onClose}
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/72 backdrop-blur-[3px] overflow-hidden touch-none"
    >
      {/* Rotating Radial Golden God-Rays */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="levelup-god-rays" />
        {/* Falling Golden Stardust Particles */}
        {STARDUST_PARTICLES.map((p, idx) => (
          <span
            key={idx}
            className="levelup-stardust"
            style={
              {
                left: p.left,
                width: `${p.size}px`,
                height: `${p.size}px`,
                animationDelay: p.delay,
                animationDuration: p.duration,
                '--dust-drift': p.drift,
              } as CSSProperties
            }
          />
        ))}
      </div>

      {/* 3D Flip-In Golden Shimmer Commemoration Card */}
      <div
        key={data.nonce}
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-md rounded-3xl p-[2px] levelup-card-3d"
        style={{
          background:
            'linear-gradient(135deg, #FEF08A 0%, #F59E0B 35%, #FDE047 65%, #D97706 100%)',
        }}
      >
        <div className="relative bg-surface text-ink rounded-[22px] p-6 sm:p-7 text-center space-y-5 overflow-hidden">
          {/* Subtle top golden radial wash */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 inset-x-0 h-48 opacity-25"
            style={{
              background:
                'radial-gradient(ellipse at center, #FACC15 0%, transparent 72%)',
            }}
          />

          {/* Top-right Close Button */}
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭羁绊升级庆典"
            className="absolute top-3.5 right-3.5 z-20 w-8 h-8 rounded-full bg-elevated/90 border border-line text-ink-3 hover:text-ink flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>

          {/* Header Emblem */}
          <div className="relative z-10 space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-star-bg border border-star-border text-star-text text-[11px] font-bold tracking-widest uppercase">
              <Crown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>BOND LEVEL UP</span>
            </div>
            <h2 className="text-2xl sm:text-[26px] font-black tracking-tight text-ink">
              Lv.{newLevel.level} · {newLevel.title}
            </h2>
          </div>

          {/* Character HD Portrait with Golden Halo */}
          <div className="relative z-10 mx-auto w-28 h-28 sm:w-32 sm:h-32">
            <div
              aria-hidden="true"
              className="absolute -inset-2 rounded-full blur-md opacity-70"
              style={{
                background:
                  'conic-gradient(from 0deg, #FDE047, #F59E0B, #FEF08A, #D97706, #FDE047)',
              }}
            />
            <div className="relative w-full h-full rounded-full p-1 bg-gradient-to-tr from-amber-500 via-yellow-300 to-amber-400 shadow-xl">
              <div className="w-full h-full rounded-full overflow-hidden bg-brand-soft flex items-center justify-center">
                {displayPortrait ? (
                  <img
                    src={displayPortrait}
                    alt={`${character.name}立绘`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top"
                  />
                ) : (
                  <Sparkles className="w-10 h-10 text-brand-text" aria-hidden="true" />
                )}
              </div>
            </div>
            <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-brand text-white text-[11px] font-bold shadow-md whitespace-nowrap">
              <Heart className="w-3 h-3 fill-current" aria-hidden="true" />
              {character.name}
            </span>
          </div>

          {/* Persona-Matched Congratulatory Quote */}
          <blockquote className="relative z-10 px-4 py-3 rounded-2xl bg-elevated border border-line text-sm text-ink leading-relaxed">
            “{congratsQuote}”
          </blockquote>

          {/* Unlocked Privilege & Memoir Box */}
          <div className="relative z-10 p-3.5 rounded-xl bg-star-bg/85 border border-star-border text-left space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-bold text-star-text">
              <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>本阶羁绊解锁特权与回忆录</span>
            </div>
            <p className="text-xs text-ink-2 leading-relaxed">{privilegeText}</p>
          </div>

          {/* Actions */}
          <div className="relative z-10 flex flex-col sm:flex-row items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoMemoir();
              }}
              className="w-full sm:flex-1 inline-flex items-center justify-center gap-1.5 h-10 px-4 text-sm font-semibold text-white bg-brand hover:bg-brand-hover rounded-xl shadow-sm transition-colors cursor-pointer"
            >
              <BookHeart className="w-4 h-4" aria-hidden="true" />
              前往羁绊回忆录
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto h-10 px-4 text-sm font-medium text-ink-2 hover:text-ink bg-elevated hover:bg-subtle border border-line rounded-xl transition-colors cursor-pointer"
            >
              继续刷题
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

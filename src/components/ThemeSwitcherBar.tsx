import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  EyeOff,
  Minus,
  Palette,
  Plus,
  RotateCcw,
  Sparkles,
  ZoomIn,
} from 'lucide-react';
import type { UiTheme } from '../types/quiz';
import { MAX_UI_SCALE, MIN_UI_SCALE, clampUiScale } from '../utils/storage';

interface ThemeSwitcherBarProps {
  theme: UiTheme;
  uiScale: number;
  focusMode: boolean;
  onChangeTheme: (theme: UiTheme) => void;
  onChangeUiScale: (scale: number) => void;
  onToggleFocusMode: () => void;
}

const THEME_OPTIONS: Array<{ id: UiTheme; label: string; desc: string }> = [
  { id: 'academic', label: '学术清雅', desc: '清爽临床青蓝，专注刷题' },
  { id: 'sakura', label: '二次元少女', desc: '樱粉柔和配色，轻盈护眼' },
  { id: 'kuromi', label: '暗甜酷洛', desc: '深紫暗甜基调，柔和护眼' },
  { id: 'midnight', label: '黑夜风格', desc: '曜石冷峻暗夜，高对比低眩光' },
  { id: 'butter', label: '明黄风格', desc: '奶油鹅黄暖调，明快柔和' },
];

const SCALE_PRESETS = [0.6, 0.75, 0.9, 1, 1.1, 1.2];

export function ThemeSwitcherBar({
  theme,
  uiScale,
  focusMode,
  onChangeTheme,
  onChangeUiScale,
  onToggleFocusMode,
}: ThemeSwitcherBarProps) {
  const [openMenu, setOpenMenu] = useState<'zoom' | 'theme' | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);

  const scalePercent = Math.round(uiScale * 100);
  const activeThemeLabel =
    THEME_OPTIONS.find((opt) => opt.id === theme)?.label ?? '学术清雅';

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  const stepScale = (delta: number) => {
    onChangeUiScale(clampUiScale(uiScale + delta));
  };

  return (
    <div
      ref={barRef}
      className="relative flex flex-wrap items-center justify-between gap-2 pb-3"
    >
      {/* Prominent Focus Mode / Normal Mode Switch */}
      <button
        type="button"
        onClick={onToggleFocusMode}
        aria-pressed={focusMode}
        title={
          focusMode
            ? '当前为专注刷题模式（已隐藏学伴、连击、成就与肉鸽游戏），点击切回正常模式'
            : '切换为专注刷题模式，隐藏 AI 悬浮学伴、连击、成就与趣味模式'
        }
        className={`inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
          focusMode
            ? 'bg-brand text-white border-brand shadow-xs hover:bg-brand-hover'
            : 'bg-surface border-line text-ink-2 hover:text-ink hover:bg-subtle'
        }`}
      >
        {focusMode ? (
          <>
            <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>专注刷题中</span>
            <span className="hidden sm:inline text-[11px] opacity-85 font-normal">
              · 点此恢复正常
            </span>
          </>
        ) : (
          <>
            <Sparkles className="w-3.5 h-3.5 text-brand-text shrink-0" aria-hidden="true" />
            <span>正常模式</span>
            <span className="hidden sm:inline text-[11px] text-ink-3 font-normal">
              · 切专注
            </span>
          </>
        )}
      </button>

      {/* Right side: Theme Switcher + Zoom Popover */}
      <div className="flex items-center gap-2 ml-auto">
        {/* Mobile Compact Theme Popover Trigger */}
        <div className="relative sm:hidden">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'theme' ? null : 'theme'))}
            aria-expanded={openMenu === 'theme'}
            aria-haspopup="menu"
            className={`inline-flex items-center gap-1.5 h-9 px-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              openMenu === 'theme'
                ? 'bg-brand-soft border-brand-border text-brand-text'
                : 'bg-surface border-line text-ink-2 hover:text-ink'
            }`}
          >
            <Palette className="w-3.5 h-3.5 text-brand-text" aria-hidden="true" />
            <span>{activeThemeLabel}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                openMenu === 'theme' ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {openMenu === 'theme' && (
            <div
              role="menu"
              aria-label="界面风格选择"
              className="absolute right-0 top-full mt-2 z-40 w-60 bg-surface border border-line rounded-xl shadow-xl p-1.5 space-y-1"
            >
              {THEME_OPTIONS.map((opt) => {
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => {
                      onChangeTheme(opt.id);
                      setOpenMenu(null);
                    }}
                    className={`w-full px-3 py-2 text-left rounded-lg transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                      active
                        ? 'bg-brand-soft text-brand-text'
                        : 'text-ink hover:bg-subtle'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">{opt.label}</p>
                      <p className="text-[11px] text-ink-3 truncate">{opt.desc}</p>
                    </div>
                    {active && (
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop Inline Theme Segmented Switcher */}
        <div className="hidden sm:flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs text-ink-3 whitespace-nowrap">
            <Palette className="w-3.5 h-3.5" aria-hidden="true" />
            风格
          </span>
          <div
            role="group"
            aria-label="界面风格切换"
            className="inline-flex items-center gap-1 p-1 h-9 bg-subtle rounded-lg"
          >
            {THEME_OPTIONS.map((opt) => {
              const active = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeTheme(opt.id)}
                  aria-pressed={active}
                  className={`h-7 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                    active
                      ? 'bg-surface text-brand-text shadow-xs font-semibold'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <span aria-hidden="true" className="w-px h-5 bg-line" />
        </div>

        {/* Floating Zoom Scale Popover Trigger (Desktop + Mobile) */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'zoom' ? null : 'zoom'))}
            aria-expanded={openMenu === 'zoom'}
            aria-haspopup="dialog"
            aria-label={`主界面缩放比例 ${scalePercent}%`}
            className={`inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
              openMenu === 'zoom' || scalePercent !== 100
                ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                : 'bg-surface border-line text-ink-2 hover:text-ink hover:bg-subtle'
            }`}
          >
            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{scalePercent}%</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                openMenu === 'zoom' ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {openMenu === 'zoom' && (
            <div
              role="dialog"
              aria-label="主界面缩放比例调节"
              className="absolute right-0 top-full mt-2 z-40 w-72 max-w-[calc(100vw-2rem)] bg-surface border border-line rounded-xl shadow-xl p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-ink">主界面缩放比例</p>
                  <p className="text-[11px] text-ink-3">
                    支持 60%–120%，仅缩放做题与内容区域
                  </p>
                </div>
                <span className="text-sm font-mono font-bold text-brand-text tabular-nums">
                  {scalePercent}%
                </span>
              </div>

              {/* Stepper + Slider */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => stepScale(-0.05)}
                  disabled={uiScale <= MIN_UI_SCALE}
                  aria-label="缩小 5%"
                  className="w-8 h-8 rounded-lg border border-line bg-elevated hover:bg-subtle text-ink flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
                >
                  <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>

                <label htmlFor="ui-scale-slider" className="sr-only">
                  主界面缩放滑块
                </label>
                <input
                  id="ui-scale-slider"
                  type="range"
                  min={Math.round(MIN_UI_SCALE * 100)}
                  max={Math.round(MAX_UI_SCALE * 100)}
                  step={5}
                  value={scalePercent}
                  onChange={(e) =>
                    onChangeUiScale(clampUiScale(Number(e.target.value) / 100))
                  }
                  className="flex-1 accent-[var(--color-brand)] cursor-pointer"
                />

                <button
                  type="button"
                  onClick={() => stepScale(0.05)}
                  disabled={uiScale >= MAX_UI_SCALE}
                  aria-label="放大 5%"
                  className="w-8 h-8 rounded-lg border border-line bg-elevated hover:bg-subtle text-ink flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              {/* Quick Presets (60% - 120%) */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {SCALE_PRESETS.map((preset) => {
                  const pct = Math.round(preset * 100);
                  const active = scalePercent === pct;
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => onChangeUiScale(preset)}
                      className={`py-1.5 text-[11px] font-mono font-medium rounded-md border transition-colors tabular-nums cursor-pointer ${
                        active
                          ? 'bg-brand text-white border-brand font-semibold'
                          : 'bg-elevated border-line text-ink-2 hover:text-ink hover:bg-subtle'
                      }`}
                    >
                      {pct}%
                    </button>
                  );
                })}
              </div>

              {scalePercent !== 100 && (
                <button
                  type="button"
                  onClick={() => onChangeUiScale(1)}
                  className="w-full py-1.5 text-xs font-medium text-ink-2 hover:text-brand-text bg-elevated hover:bg-brand-soft border border-line rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  恢复默认比例 (100%)
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

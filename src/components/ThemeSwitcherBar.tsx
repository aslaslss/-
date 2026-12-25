import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  Eye,
  Minus,
  Palette,
  Plus,
  RotateCcw,
  Sparkles,
  Type,
  ZoomIn,
} from 'lucide-react';
import type { PracticeLayoutMode, UiTheme } from '../types/quiz';
import {
  DEFAULT_OPTION_FONT_SIZE,
  DEFAULT_STEM_FONT_SIZE,
  MAX_OPTION_FONT_SIZE,
  MAX_STEM_FONT_SIZE,
  MAX_UI_SCALE,
  MIN_OPTION_FONT_SIZE,
  MIN_STEM_FONT_SIZE,
  MIN_UI_SCALE,
  clampOptionFontSize,
  clampStemFontSize,
  clampUiScale,
} from '../utils/storage';

interface ThemeSwitcherBarProps {
  theme: UiTheme;
  uiScale: number;
  stemFontSize: number;
  optionFontSize: number;
  layoutMode: PracticeLayoutMode;
  onChangeTheme: (theme: UiTheme) => void;
  onChangeUiScale: (scale: number) => void;
  onChangeStemFontSize: (size: number) => void;
  onChangeOptionFontSize: (size: number) => void;
  onResetScaleAndFonts: () => void;
  onChangeLayoutMode: (mode: PracticeLayoutMode) => void;
}

const THEME_OPTIONS: Array<{ id: UiTheme; label: string; desc: string }> = [
  { id: 'academic', label: '学术清雅', desc: '清爽临床青蓝，专注刷题' },
  { id: 'sakura', label: '二次元少女', desc: '樱粉柔和配色，轻盈护眼' },
  { id: 'kuromi', label: '暗甜酷洛', desc: '深紫暗甜基调，柔和护眼' },
  { id: 'midnight', label: '黑夜风格', desc: '哑光石墨暗夜，柔和护眼低眩光' },
  { id: 'butter', label: '明黄风格', desc: '奶油鹅黄暖调，明快柔和' },
];

const LAYOUT_MODE_OPTIONS: Array<{
  id: PracticeLayoutMode;
  label: string;
  shortHint: string;
  desc: string;
}> = [
  {
    id: 'normal',
    label: '正常模式',
    shortHint: '完整视图',
    desc: '主导航栏、伴学羁绊卡、右侧学习概况与答题卡、悬浮学伴',
  },
  {
    id: 'focus',
    label: '专注模式',
    shortHint: '极简番茄钟',
    desc: '隐藏学伴与趣味动效，保留极简顶栏与内置番茄钟',
  },
  {
    id: 'kaoshibao',
    label: '考试宝模式',
    shortHint: '无广告单列',
    desc: '高还原清爽单列沉浸刷题，答题/背题/闪卡与底部答题卡',
  },
];

const SCALE_PRESETS = [0.6, 0.75, 0.9, 1, 1.1, 1.2];

export function ThemeSwitcherBar({
  theme,
  uiScale,
  stemFontSize,
  optionFontSize,
  layoutMode,
  onChangeTheme,
  onChangeUiScale,
  onChangeStemFontSize,
  onChangeOptionFontSize,
  onResetScaleAndFonts,
  onChangeLayoutMode,
}: ThemeSwitcherBarProps) {
  const [openMenu, setOpenMenu] = useState<'mode' | 'zoom' | 'theme' | null>(
    null
  );
  const barRef = useRef<HTMLDivElement | null>(null);

  const scalePercent = Math.round(uiScale * 100);
  const safeStemSize = clampStemFontSize(stemFontSize);
  const safeOptionSize = clampOptionFontSize(optionFontSize);
  const hasCustomScaleOrFont =
    scalePercent !== 100 ||
    safeStemSize !== DEFAULT_STEM_FONT_SIZE ||
    safeOptionSize !== DEFAULT_OPTION_FONT_SIZE;

  const activeThemeLabel =
    THEME_OPTIONS.find((opt) => opt.id === theme)?.label ?? '学术清雅';
  const activeModeMeta =
    LAYOUT_MODE_OPTIONS.find((m) => m.id === layoutMode) ??
    LAYOUT_MODE_OPTIONS[0];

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

  const renderModeIcon = (mode: PracticeLayoutMode, activeStyle = false) => {
    const cls = `w-3.5 h-3.5 shrink-0 ${activeStyle ? '' : 'text-brand-text'}`;
    if (mode === 'focus') return <Eye className={cls} aria-hidden="true" />;
    if (mode === 'kaoshibao')
      return <BookOpen className={cls} aria-hidden="true" />;
    return <Sparkles className={cls} aria-hidden="true" />;
  };

  return (
    <div
      ref={barRef}
      data-testid="theme-switcher-bar"
      className="relative flex flex-nowrap sm:flex-wrap items-center justify-between gap-1.5 sm:gap-2 pb-3"
    >
      {/* Left: Three-Mode Dropdown Switcher (Normal / Focus / Kaoshibao) */}
      <div className="sm:relative min-w-0 shrink">
        <button
          type="button"
          data-testid="layout-mode-switcher-btn"
          onClick={() => setOpenMenu((m) => (m === 'mode' ? null : 'mode'))}
          aria-expanded={openMenu === 'mode'}
          aria-haspopup="menu"
          aria-label={`刷题模式切换，当前为${activeModeMeta.label}`}
          className={`inline-flex items-center gap-1 sm:gap-1.5 h-8 sm:h-9 px-2 sm:px-3 text-[11px] sm:text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap min-w-0 max-w-full cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
            openMenu === 'mode' || layoutMode !== 'normal'
              ? 'bg-brand-soft border-brand-border text-brand-text'
              : 'bg-surface border-line text-ink-2 hover:text-ink hover:bg-subtle'
          }`}
        >
          {renderModeIcon(layoutMode)}
          <span className="truncate">{activeModeMeta.label}</span>
          <span className="hidden sm:inline text-[11px] text-ink-3 font-normal">
            · 切换模式
          </span>
          <ChevronDown
            className={`w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 transition-transform duration-150 ${
              openMenu === 'mode' ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {openMenu === 'mode' && (
          <div
            role="menu"
            data-testid="layout-mode-menu"
            aria-label="刷题界面模式选择"
            className="absolute left-0 top-full mt-1.5 sm:mt-2 z-40 w-72 max-w-[calc(100vw-1.75rem)] bg-surface border border-line rounded-xl shadow-xl p-1.5 space-y-1"
          >
            {LAYOUT_MODE_OPTIONS.map((opt) => {
              const active = layoutMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  data-testid={`layout-mode-opt-${opt.id}`}
                  onClick={() => {
                    onChangeLayoutMode(opt.id);
                    setOpenMenu(null);
                  }}
                  className={`w-full px-3 py-2.5 text-left rounded-lg transition-colors flex items-start justify-between gap-2.5 cursor-pointer ${
                    active
                      ? 'bg-brand-soft text-brand-text'
                      : 'text-ink hover:bg-subtle'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`mt-0.5 w-6 h-6 rounded-md flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-brand text-white'
                          : 'bg-elevated border border-line-soft'
                      }`}
                    >
                      {renderModeIcon(opt.id, active)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-semibold truncate">
                          {opt.label}
                        </p>
                        <span className="text-[10px] text-ink-3 font-normal shrink-0">
                          {opt.shortHint}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-3 leading-snug mt-0.5">
                        {opt.desc}
                      </p>
                    </div>
                  </div>
                  {active && (
                    <Check className="w-4 h-4 shrink-0 mt-1" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right side: Theme Switcher + Zoom & Font Size Popover */}
      <div className="flex items-center gap-1.5 sm:gap-2 ml-auto shrink-0 min-w-0">
        {/* Mobile Compact Theme Popover Trigger */}
        <div className="sm:hidden min-w-0">
          <button
            type="button"
            data-testid="mobile-theme-switcher-btn"
            onClick={() => setOpenMenu((m) => (m === 'theme' ? null : 'theme'))}
            aria-expanded={openMenu === 'theme'}
            aria-haspopup="menu"
            className={`inline-flex items-center gap-1 h-8 px-2 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap min-w-0 cursor-pointer ${
              openMenu === 'theme'
                ? 'bg-brand-soft border-brand-border text-brand-text'
                : 'bg-surface border-line text-ink-2 hover:text-ink'
            }`}
          >
            <Palette className="w-3.5 h-3.5 text-brand-text shrink-0" aria-hidden="true" />
            <span className="truncate">{activeThemeLabel}</span>
            <ChevronDown
              className={`w-3 h-3 shrink-0 transition-transform duration-150 ${
                openMenu === 'theme' ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {openMenu === 'theme' && (
            <div
              role="menu"
              aria-label="界面风格选择"
              className="absolute right-0 top-full mt-1.5 z-40 w-60 max-w-[calc(100vw-1.75rem)] bg-surface border border-line rounded-xl shadow-xl p-1.5 space-y-1"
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

        {/* Floating Zoom & Independent Font Size Popover Trigger (Desktop + Mobile) */}
        <div className="sm:relative shrink-0">
          <button
            type="button"
            data-testid="zoom-font-popover-btn"
            onClick={() => setOpenMenu((m) => (m === 'zoom' ? null : 'zoom'))}
            aria-expanded={openMenu === 'zoom'}
            aria-haspopup="dialog"
            aria-label={`主界面缩放比例 ${scalePercent}% 与题目字号调节`}
            className={`inline-flex items-center gap-1 sm:gap-1.5 h-8 sm:h-9 px-2 sm:px-3 text-[11px] sm:text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
              openMenu === 'zoom' || hasCustomScaleOrFont
                ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                : 'bg-surface border-line text-ink-2 hover:text-ink hover:bg-subtle'
            }`}
          >
            <ZoomIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{scalePercent}%</span>
            <ChevronDown
              className={`w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 transition-transform duration-150 ${
                openMenu === 'zoom' ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          {openMenu === 'zoom' && (
            <div
              role="dialog"
              data-testid="zoom-font-popover"
              aria-label="主界面缩放与字号调节"
              className="absolute right-0 top-full mt-1.5 sm:mt-2 z-40 w-76 max-w-[calc(100vw-1.75rem)] bg-surface border border-line rounded-xl shadow-xl p-4 space-y-3.5"
            >
              {/* Section 1: Workspace Zoom Scale */}
              <div className="space-y-3">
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
              </div>

              {/* Section 2: Independent Stem & Option Font Size Controls */}
              <div className="pt-3.5 border-t border-line space-y-3">
                <div className="flex items-center gap-1.5">
                  <Type className="w-3.5 h-3.5 text-brand-text" aria-hidden="true" />
                  <p className="text-xs font-semibold text-ink">字号独立调节</p>
                  <span className="text-[11px] text-ink-3 ml-auto">
                    全模式实时生效
                  </span>
                </div>

                {/* Stem Font Size */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="stem-font-size-slider" className="text-ink-2 font-medium">
                      题目字号
                    </label>
                    <span
                      data-testid="stem-font-size-value"
                      className="font-mono font-semibold text-brand-text tabular-nums"
                    >
                      {safeStemSize}px
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="stem-font-dec"
                      onClick={() => onChangeStemFontSize(clampStemFontSize(safeStemSize - 1))}
                      disabled={safeStemSize <= MIN_STEM_FONT_SIZE}
                      aria-label="减小题目字号 1px"
                      className="w-7 h-7 rounded-lg border border-line bg-elevated hover:bg-subtle text-ink flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
                    >
                      <Minus className="w-3 h-3" aria-hidden="true" />
                    </button>
                    <input
                      id="stem-font-size-slider"
                      data-testid="stem-font-slider"
                      type="range"
                      min={MIN_STEM_FONT_SIZE}
                      max={MAX_STEM_FONT_SIZE}
                      step={1}
                      value={safeStemSize}
                      onChange={(e) =>
                        onChangeStemFontSize(clampStemFontSize(Number(e.target.value)))
                      }
                      className="flex-1 accent-[var(--color-brand)] cursor-pointer"
                    />
                    <button
                      type="button"
                      data-testid="stem-font-inc"
                      onClick={() => onChangeStemFontSize(clampStemFontSize(safeStemSize + 1))}
                      disabled={safeStemSize >= MAX_STEM_FONT_SIZE}
                      aria-label="增大题目字号 1px"
                      className="w-7 h-7 rounded-lg border border-line bg-elevated hover:bg-subtle text-ink flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Option Font Size */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="option-font-size-slider" className="text-ink-2 font-medium">
                      选项字号
                    </label>
                    <span
                      data-testid="option-font-size-value"
                      className="font-mono font-semibold text-brand-text tabular-nums"
                    >
                      {safeOptionSize}px
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="option-font-dec"
                      onClick={() =>
                        onChangeOptionFontSize(clampOptionFontSize(safeOptionSize - 1))
                      }
                      disabled={safeOptionSize <= MIN_OPTION_FONT_SIZE}
                      aria-label="减小选项字号 1px"
                      className="w-7 h-7 rounded-lg border border-line bg-elevated hover:bg-subtle text-ink flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
                    >
                      <Minus className="w-3 h-3" aria-hidden="true" />
                    </button>
                    <input
                      id="option-font-size-slider"
                      data-testid="option-font-slider"
                      type="range"
                      min={MIN_OPTION_FONT_SIZE}
                      max={MAX_OPTION_FONT_SIZE}
                      step={1}
                      value={safeOptionSize}
                      onChange={(e) =>
                        onChangeOptionFontSize(clampOptionFontSize(Number(e.target.value)))
                      }
                      className="flex-1 accent-[var(--color-brand)] cursor-pointer"
                    />
                    <button
                      type="button"
                      data-testid="option-font-inc"
                      onClick={() =>
                        onChangeOptionFontSize(clampOptionFontSize(safeOptionSize + 1))
                      }
                      disabled={safeOptionSize >= MAX_OPTION_FONT_SIZE}
                      aria-label="增大选项字号 1px"
                      className="w-7 h-7 rounded-lg border border-line bg-elevated hover:bg-subtle text-ink flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>

              {hasCustomScaleOrFont && (
                <button
                  type="button"
                  data-testid="reset-zoom-font-btn"
                  onClick={onResetScaleAndFonts}
                  className="w-full py-1.5 text-xs font-medium text-ink-2 hover:text-brand-text bg-elevated hover:bg-brand-soft border border-line rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  恢复默认缩放与字号
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

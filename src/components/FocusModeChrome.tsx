import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Coffee,
  Flame,
  LogOut,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  SkipForward,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getLocalStudyDateKey } from '../utils/quizLogic';
import { playPomodoroChime } from '../utils/soundEngine';

const POMODORO_PREFS_KEY = 'medstats_pomodoro_prefs_v1';
const POMODORO_DAILY_KEY = 'medstats_pomodoro_daily_v1';

interface PomodoroPrefs {
  focusMinutes: number;
  breakMinutes: number;
  soundEnabled: boolean;
}

interface PomodoroDailyStats {
  dateKey: string;
  completedCount: number;
}

function loadPomodoroPrefs(): PomodoroPrefs {
  try {
    const raw = window.localStorage.getItem(POMODORO_PREFS_KEY);
    if (!raw) {
      return { focusMinutes: 25, breakMinutes: 5, soundEnabled: true };
    }
    const parsed = JSON.parse(raw) as Partial<PomodoroPrefs>;
    const focusMinutes =
      typeof parsed.focusMinutes === 'number' && Number.isFinite(parsed.focusMinutes)
        ? Math.min(120, Math.max(1, Math.round(parsed.focusMinutes)))
        : 25;
    const breakMinutes =
      typeof parsed.breakMinutes === 'number' && Number.isFinite(parsed.breakMinutes)
        ? Math.min(60, Math.max(1, Math.round(parsed.breakMinutes)))
        : 5;
    return {
      focusMinutes,
      breakMinutes,
      soundEnabled: parsed.soundEnabled !== false,
    };
  } catch {
    return { focusMinutes: 25, breakMinutes: 5, soundEnabled: true };
  }
}

function savePomodoroPrefs(prefs: PomodoroPrefs): void {
  try {
    window.localStorage.setItem(POMODORO_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage failures
  }
}

function loadTodayPomodoroCount(): number {
  try {
    const raw = window.localStorage.getItem(POMODORO_DAILY_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as Partial<PomodoroDailyStats>;
    if (parsed.dateKey !== getLocalStudyDateKey()) return 0;
    return typeof parsed.completedCount === 'number' && parsed.completedCount > 0
      ? Math.floor(parsed.completedCount)
      : 0;
  } catch {
    return 0;
  }
}

function saveTodayPomodoroCount(count: number): void {
  try {
    const payload: PomodoroDailyStats = {
      dateKey: getLocalStudyDateKey(),
      completedCount: Math.max(0, Math.floor(count)),
    };
    window.localStorage.setItem(POMODORO_DAILY_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage failures
  }
}

export function formatFocusClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(
      2,
      '0'
    )}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// Pomodoro completion chimes are synthesized by the shared zero-asset Web Audio soundEngine.

export type PomodoroPhase = 'focus' | 'break';

export interface FocusPomodoroController {
  pPrefs: PomodoroPrefs;
  phase: PomodoroPhase;
  running: boolean;
  remainingSec: number;
  formattedRemaining: string;
  todayCount: number;
  progressPct: number;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  customFocusInput: string;
  setCustomFocusInput: (val: string) => void;
  customBreakInput: string;
  setCustomBreakInput: (val: string) => void;
  noticeBanner: { id: number; text: string; phaseNext: PomodoroPhase } | null;
  dismissNotice: () => void;
  toggleRunning: () => void;
  handleReset: () => void;
  handleSkip: () => void;
  toggleSound: () => void;
  applyDurations: (focusMin: number, breakMin: number) => void;
  handleApplyCustom: () => void;
}

/**
 * Shared Pomodoro timer state owned at the focus session level so hiding or
 * collapsing the drawer never pauses or resets an active countdown.
 */
export function useFocusPomodoroTimer(enabled: boolean): FocusPomodoroController {
  const [pPrefs, setPPrefs] = useState<PomodoroPrefs>(() => loadPomodoroPrefs());
  const [phase, setPhase] = useState<PomodoroPhase>('focus');
  const [running, setRunning] = useState(false);
  const [remainingSec, setRemainingSec] = useState(
    () => loadPomodoroPrefs().focusMinutes * 60
  );
  const [todayCount, setTodayCount] = useState<number>(() =>
    loadTodayPomodoroCount()
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customFocusInput, setCustomFocusInput] = useState(() =>
    String(loadPomodoroPrefs().focusMinutes)
  );
  const [customBreakInput, setCustomBreakInput] = useState(() =>
    String(loadPomodoroPrefs().breakMinutes)
  );
  const [noticeBanner, setNoticeBanner] = useState<{
    id: number;
    text: string;
    phaseNext: PomodoroPhase;
  } | null>(null);

  const noticeTimerRef = useRef<number | null>(null);
  const pPrefsRef = useRef(pPrefs);
  pPrefsRef.current = pPrefs;

  useEffect(() => {
    savePomodoroPrefs(pPrefs);
  }, [pPrefs]);

  useEffect(() => {
    saveTodayPomodoroCount(todayCount);
  }, [todayCount]);

  // Reset Pomodoro runtime state when leaving focus mode (fresh session next time)
  useEffect(() => {
    if (!enabled) {
      setRunning(false);
      setPhase('focus');
      setRemainingSec(pPrefsRef.current.focusMinutes * 60);
      setSettingsOpen(false);
      setNoticeBanner(null);
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
    }
  }, [enabled]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const showSoftNotice = useCallback((text: string, phaseNext: PomodoroPhase) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setNoticeBanner({ id: Date.now(), text, phaseNext });
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setNoticeBanner(null);
    }, 6500);
  }, []);

  const advancePhase = useCallback(
    (completedNaturally: boolean) => {
      const cfg = pPrefsRef.current;
      if (phase === 'focus') {
        if (completedNaturally) {
          setTodayCount((c) => c + 1);
          playPomodoroChime('focusDone', cfg.soundEnabled);
          showSoftNotice(
            `本轮 ${cfg.focusMinutes} 分钟专注完成，已自动切入 ${cfg.breakMinutes} 分钟短休息`,
            'break'
          );
        }
        setPhase('break');
        setRemainingSec(cfg.breakMinutes * 60);
      } else {
        if (completedNaturally) {
          playPomodoroChime('breakDone', cfg.soundEnabled);
          showSoftNotice(
            `短休息结束，已自动开启新一轮 ${cfg.focusMinutes} 分钟专注`,
            'focus'
          );
        }
        setPhase('focus');
        setRemainingSec(cfg.focusMinutes * 60);
      }
    },
    [phase, showSoftNotice]
  );

  // Countdown tick runs continuously regardless of panel open/collapsed state
  useEffect(() => {
    if (!enabled || !running) return;
    const timer = window.setInterval(() => {
      setRemainingSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [enabled, running]);

  // Handle phase completion seamlessly without interrupting study state
  useEffect(() => {
    if (enabled && running && remainingSec === 0) {
      advancePhase(true);
    }
  }, [enabled, running, remainingSec, advancePhase]);

  const totalPhaseSec =
    (phase === 'focus' ? pPrefs.focusMinutes : pPrefs.breakMinutes) * 60;
  const progressPct =
    totalPhaseSec > 0
      ? Math.min(
          100,
          Math.max(0, ((totalPhaseSec - remainingSec) / totalPhaseSec) * 100)
        )
      : 0;

  const applyDurations = (focusMin: number, breakMin: number) => {
    const safeFocus = Math.min(120, Math.max(1, Math.round(focusMin)));
    const safeBreak = Math.min(60, Math.max(1, Math.round(breakMin)));
    setPPrefs((prev) => ({
      ...prev,
      focusMinutes: safeFocus,
      breakMinutes: safeBreak,
    }));
    setCustomFocusInput(String(safeFocus));
    setCustomBreakInput(String(safeBreak));
    setRunning(false);
    setRemainingSec((phase === 'focus' ? safeFocus : safeBreak) * 60);
  };

  const handleApplyCustom = () => {
    const f = Number(customFocusInput);
    const b = Number(customBreakInput);
    if (!Number.isFinite(f) || !Number.isFinite(b)) return;
    applyDurations(f, b);
    setSettingsOpen(false);
  };

  const handleReset = () => {
    setRunning(false);
    setRemainingSec(totalPhaseSec);
  };

  const handleSkip = () => {
    advancePhase(false);
  };

  const toggleRunning = () => setRunning((r) => !r);

  const toggleSound = () => {
    setPPrefs((prev) => ({
      ...prev,
      soundEnabled: !prev.soundEnabled,
    }));
  };

  const dismissNotice = () => setNoticeBanner(null);

  return {
    pPrefs,
    phase,
    running,
    remainingSec,
    formattedRemaining: formatFocusClock(remainingSec),
    todayCount,
    progressPct,
    settingsOpen,
    setSettingsOpen,
    customFocusInput,
    setCustomFocusInput,
    customBreakInput,
    setCustomBreakInput,
    noticeBanner,
    dismissNotice,
    toggleRunning,
    handleReset,
    handleSkip,
    toggleSound,
    applyDurations,
    handleApplyCustom,
  };
}

interface FocusTopBarProps {
  remainingCount: number;
  remainingLabel?: string;
  pomodoroOpen: boolean;
  pomodoroRunning: boolean;
  pomodoroRemainingText: string;
  pomodoroPhase: PomodoroPhase;
  pomodoroToggleRef?: RefObject<HTMLButtonElement | null>;
  onTogglePomodoro: () => void;
  onExitFocus: () => void;
}

export function FocusTopBar({
  remainingCount,
  remainingLabel = '当前剩余',
  pomodoroOpen,
  pomodoroRunning,
  pomodoroRemainingText,
  pomodoroPhase,
  pomodoroToggleRef,
  onTogglePomodoro,
  onExitFocus,
}: FocusTopBarProps) {
  const [focusElapsedSec, setFocusElapsedSec] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setFocusElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const showLiveBadge = pomodoroRunning && !pomodoroOpen;

  return (
    <header aria-label="专注模式状态栏" className="mb-3 sm:mb-4">
      <div className="max-w-2xl mx-auto flex items-center justify-between gap-1.5 sm:gap-3 px-2.5 sm:px-4 h-11 rounded-full bg-surface/92 backdrop-blur-md border border-line shadow-sm">
        <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
          <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-mono font-semibold text-brand-text tabular-nums shrink-0">
            <Timer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{formatFocusClock(focusElapsedSec)}</span>
          </span>
          <span className="w-px h-3.5 bg-line shrink-0" aria-hidden="true" />
          <span className="text-[11px] sm:text-[13px] text-ink-2 tabular-nums truncate">
            {remainingLabel}{' '}
            <strong className="font-mono font-semibold text-ink">
              {remainingCount}
            </strong>{' '}
            题
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            ref={pomodoroToggleRef}
            type="button"
            onClick={onTogglePomodoro}
            aria-expanded={pomodoroOpen}
            aria-label={
              pomodoroOpen
                ? '收起番茄钟控制面板'
                : showLiveBadge
                ? `展开番茄钟面板（${pomodoroPhase === 'focus' ? '专注' : '短休'}倒计时 ${pomodoroRemainingText}）`
                : '展开番茄钟控制面板'
            }
            className={`inline-flex items-center gap-1 h-7 px-2 sm:px-2.5 text-[11px] sm:text-xs font-medium border rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              pomodoroOpen || showLiveBadge
                ? pomodoroPhase === 'break' && showLiveBadge
                  ? 'bg-ok-bg border-ok-border text-ok-text font-semibold'
                  : 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                : 'text-ink-2 hover:text-ink bg-elevated hover:bg-subtle border-line'
            }`}
          >
            <span aria-hidden="true">🍅</span>
            <span className={showLiveBadge ? 'font-mono' : ''}>
              {showLiveBadge ? pomodoroRemainingText : '番茄钟'}
            </span>
          </button>

          <button
            type="button"
            onClick={onExitFocus}
            className="inline-flex items-center gap-1 h-7 px-2 sm:px-3 text-[11px] sm:text-xs font-medium text-ink-2 hover:text-ink bg-elevated hover:bg-subtle border border-line rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>退出专注</span>
          </button>
        </div>
      </div>
    </header>
  );
}

interface FocusPomodoroBarProps {
  controller: FocusPomodoroController;
  isOpen: boolean;
  onClose: () => void;
  toggleButtonRef?: RefObject<HTMLButtonElement | null>;
}

export function FocusPomodoroBar({
  controller,
  isOpen,
  onClose,
}: FocusPomodoroBarProps) {
  const {
    pPrefs,
    phase,
    running,
    formattedRemaining,
    todayCount,
    progressPct,
    settingsOpen,
    setSettingsOpen,
    customFocusInput,
    setCustomFocusInput,
    customBreakInput,
    setCustomBreakInput,
    noticeBanner,
    dismissNotice,
    toggleRunning,
    handleReset,
    handleSkip,
    toggleSound,
    applyDurations,
    handleApplyCustom,
  } = controller;

  const isPreset25 = pPrefs.focusMinutes === 25 && pPrefs.breakMinutes === 5;
  const isPreset45 = pPrefs.focusMinutes === 45 && pPrefs.breakMinutes === 10;

  if (!isOpen && !noticeBanner) {
    return null;
  }

  return (
    <div
      aria-label="沉浸式番茄钟控制面板"
      className="fixed left-1/2 -translate-x-1/2 bottom-[max(0.875rem,env(safe-area-inset-bottom))] z-40 w-[min(calc(100vw-1.25rem),540px)] pointer-events-none"
    >
      {/* Gentle non-blocking phase completion banner */}
      {noticeBanner && (
        <div
          key={noticeBanner.id}
          role="status"
          aria-live="polite"
          className="mb-2 mx-auto max-w-md pointer-events-auto flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-xl bg-surface/92 backdrop-blur-md border border-brand-border shadow-md text-xs text-ink"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2
              className="w-4 h-4 text-brand-text shrink-0"
              aria-hidden="true"
            />
            <span className="leading-snug">{noticeBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={dismissNotice}
            aria-label="关闭提示"
            className="p-1 text-ink-3 hover:text-ink rounded-md shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {isOpen && (
        <div className="pomodoro-dock-enter">
          {/* Expandable Preset & Custom Duration Popover */}
          {settingsOpen && (
            <div className="mb-2 pointer-events-auto p-3.5 rounded-2xl bg-surface/92 backdrop-blur-md border border-line shadow-lg space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  番茄钟节奏预设与自定义
                </span>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="收起番茄钟设置"
                  className="p-1 text-ink-3 hover:text-ink rounded-md cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    applyDurations(25, 5);
                    setSettingsOpen(false);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    isPreset25
                      ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                      : 'bg-elevated border-line text-ink-2 hover:text-ink'
                  }`}
                >
                  25 / 5 分钟（经典）
                </button>
                <button
                  type="button"
                  onClick={() => {
                    applyDurations(45, 10);
                    setSettingsOpen(false);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    isPreset45
                      ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                      : 'bg-elevated border-line text-ink-2 hover:text-ink'
                  }`}
                >
                  45 / 10 分钟（深度）
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line-soft text-xs">
                <label className="inline-flex items-center gap-1.5 text-ink-2">
                  <span>专注</span>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={customFocusInput}
                    onChange={(e) => setCustomFocusInput(e.target.value)}
                    className="w-14 h-8 px-2 text-center font-mono text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                  />
                  <span className="text-ink-3">分</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-ink-2">
                  <span>休息</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={customBreakInput}
                    onChange={(e) => setCustomBreakInput(e.target.value)}
                    className="w-14 h-8 px-2 text-center font-mono text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand"
                  />
                  <span className="text-ink-3">分</span>
                </label>
                <button
                  type="button"
                  onClick={handleApplyCustom}
                  className="ml-auto h-8 px-3 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
                >
                  应用时长
                </button>
              </div>
            </div>
          )}

          {/* Translucent Frosted-Glass Main Dock (clean 2-row layout prevents narrow-screen overlap) */}
          <div className="pointer-events-auto relative overflow-hidden rounded-2xl bg-surface/92 backdrop-blur-md border border-line shadow-xl">
            {/* Slim Top Progress Track */}
            <div className="h-1 w-full bg-subtle">
              <div
                className={`h-full transition-all duration-500 ${
                  phase === 'focus' ? 'bg-brand' : 'bg-ok-solid'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {/* Row 1: Phase badge + Rhythm / Today count + Explicit Collapse button */}
            <div className="px-3 sm:px-4 pt-2.5 pb-1.5 flex items-center justify-between gap-2 border-b border-line-soft/70">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md shrink-0 ${
                    phase === 'focus'
                      ? 'bg-brand-soft text-brand-text border border-brand-border'
                      : 'bg-ok-bg text-ok-text border border-ok-border'
                  }`}
                >
                  {phase === 'focus' ? (
                    <Flame className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <Coffee className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>{phase === 'focus' ? '专注阶段' : '短休阶段'}</span>
                </span>

                <span className="text-[11px] text-ink-3 tabular-nums truncate">
                  节奏 {pPrefs.focusMinutes}/{pPrefs.breakMinutes}分 · 今日{' '}
                  <strong className="font-mono font-semibold text-ink">
                    {todayCount}
                  </strong>{' '}
                  个番茄
                </span>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="收起番茄钟面板"
                className="inline-flex items-center gap-0.5 h-6 px-2 text-[11px] font-medium text-ink-2 hover:text-ink bg-elevated hover:bg-subtle border border-line rounded-md transition-colors shrink-0 cursor-pointer"
              >
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>收起</span>
              </button>
            </div>

            {/* Row 2: Countdown Clock + Action Controls (spaced cleanly for 360px+ viewports) */}
            <div className="px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <span className="text-2xl sm:text-[26px] font-mono font-bold text-ink tabular-nums tracking-tight leading-none shrink-0">
                {formattedRemaining}
              </span>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={toggleRunning}
                  aria-label={running ? '暂停番茄钟' : '开始番茄钟'}
                  className="inline-flex items-center gap-1 h-8 px-2.5 sm:px-3 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  {running ? (
                    <>
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>暂停</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>开始</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleReset}
                  title="重置当前阶段"
                  aria-label="重置当前阶段"
                  className="w-8 h-8 inline-flex items-center justify-center text-ink-2 hover:text-ink bg-elevated hover:bg-subtle border border-line rounded-lg transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={handleSkip}
                  title={phase === 'focus' ? '跳至短休息' : '跳至专注'}
                  aria-label="跳过当前阶段"
                  className="w-8 h-8 inline-flex items-center justify-center text-ink-2 hover:text-ink bg-elevated hover:bg-subtle border border-line rounded-lg transition-colors cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={toggleSound}
                  title={
                    pPrefs.soundEnabled
                      ? '提示音已开（点击静音）'
                      : '提示音已静音（点击开启）'
                  }
                  aria-label={pPrefs.soundEnabled ? '关闭提示音' : '开启提示音'}
                  aria-pressed={pPrefs.soundEnabled}
                  className={`w-8 h-8 inline-flex items-center justify-center border rounded-lg transition-colors cursor-pointer ${
                    pPrefs.soundEnabled
                      ? 'text-brand-text bg-brand-soft border-brand-border'
                      : 'text-ink-3 bg-elevated border-line hover:text-ink'
                  }`}
                >
                  {pPrefs.soundEnabled ? (
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setSettingsOpen((o) => !o)}
                  title="切换预设或自定义时长"
                  aria-label="番茄钟时长设置"
                  aria-expanded={settingsOpen}
                  className={`w-8 h-8 inline-flex items-center justify-center border rounded-lg transition-colors cursor-pointer ${
                    settingsOpen
                      ? 'text-brand-text bg-brand-soft border-brand-border'
                      : 'text-ink-2 hover:text-ink bg-elevated hover:bg-subtle border-line'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

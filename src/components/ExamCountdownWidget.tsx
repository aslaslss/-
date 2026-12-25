import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  X,
} from 'lucide-react';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface ExamCountdownWidgetProps {
  examDate: string;
  examLabel: string;
  totalQuestions: number;
  masteredCount: number;
  practicedCount: number;
  onSaveExamSchedule: (nextDate: string, nextLabel: string) => void;
}

const WEEKDAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

function toIsoDate(year: number, monthIndex: number, day: number): string {
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function getLocalTodayIso(): string {
  const now = new Date();
  return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

function addDaysIso(days: number): string {
  const dt = new Date();
  dt.setHours(12, 0, 0, 0);
  dt.setDate(dt.getDate() + days);
  return toIsoDate(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

function parseIsoYearMonth(iso: string): { year: number; month: number } {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m] = iso.split('-').map(Number);
    if (y >= 2000 && m >= 1 && m <= 12) {
      return { year: y, month: m - 1 };
    }
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() };
}

function diffDaysFromToday(targetIso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetIso)) return null;
  const [y, m, d] = targetIso.split('-').map(Number);
  const target = new Date(y, m - 1, d, 0, 0, 0, 0);
  const now = new Date();
  const today = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0
  );
  return Math.round(
    (target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000)
  );
}

interface CalendarCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
}

function buildMonthGrid(year: number, month: number): CalendarCell[] {
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  const cells: CalendarCell[] = [];

  for (let i = firstDayOfWeek - 1; i >= 0; i -= 1) {
    const d = prevMonthDays - i;
    const dt = new Date(year, month - 1, d);
    cells.push({
      iso: toIsoDate(dt.getFullYear(), dt.getMonth(), dt.getDate()),
      day: d,
      inCurrentMonth: false,
    });
  }

  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({
      iso: toIsoDate(year, month, d),
      day: d,
      inCurrentMonth: true,
    });
  }

  const trailing = (7 - (cells.length % 7)) % 7;
  for (let d = 1; d <= trailing; d += 1) {
    const dt = new Date(year, month + 1, d);
    cells.push({
      iso: toIsoDate(dt.getFullYear(), dt.getMonth(), dt.getDate()),
      day: d,
      inCurrentMonth: false,
    });
  }

  return cells;
}

export function ExamCountdownWidget({
  examDate,
  examLabel,
  totalQuestions,
  masteredCount,
  practicedCount,
  onSaveExamSchedule,
}: ExamCountdownWidgetProps) {
  const [open, setOpen] = useState(false);
  const [draftDate, setDraftDate] = useState(examDate);
  const [draftLabel, setDraftLabel] = useState(examLabel || '医学专业考试');
  const [viewMonth, setViewMonth] = useState(() => parseIsoYearMonth(examDate));
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mql = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobile(mql.matches);
    sync();
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', sync);
      return () => mql.removeEventListener('change', sync);
    }
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  const todayIso = getLocalTodayIso();

  useBodyScrollLock(open && isMobile);

  useEffect(() => {
    if (!open) return;
    setDraftDate(examDate);
    setDraftLabel(examLabel || '医学专业考试');
    setViewMonth(parseIsoYearMonth(examDate));
  }, [examDate, examLabel, open]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const remainingToMaster = Math.max(0, totalQuestions - masteredCount);
  const unpracticedCount = Math.max(0, totalQuestions - practicedCount);

  const scheduleStats = useMemo(() => {
    const daysLeft = diffDaysFromToday(examDate);
    if (daysLeft === null) return null;
    if (daysLeft < 0) {
      return {
        daysLeft,
        status: 'past' as const,
        dailyNeed: remainingToMaster,
      };
    }
    if (daysLeft === 0) {
      return {
        daysLeft: 0,
        status: 'today' as const,
        dailyNeed: remainingToMaster,
      };
    }
    const dailyNeed =
      remainingToMaster > 0 ? Math.ceil(remainingToMaster / daysLeft) : 0;
    return {
      daysLeft,
      status: daysLeft <= 7 ? ('urgent' as const) : ('active' as const),
      dailyNeed,
    };
  }, [examDate, remainingToMaster]);

  const draftPreview = useMemo(() => {
    const daysLeft = diffDaysFromToday(draftDate);
    if (daysLeft === null) return null;
    const effectiveDays = Math.max(1, daysLeft);
    return {
      daysLeft,
      dailyNeed:
        remainingToMaster > 0
          ? Math.ceil(remainingToMaster / effectiveDays)
          : 0,
    };
  }, [draftDate, remainingToMaster]);

  const calendarCells = useMemo(
    () => buildMonthGrid(viewMonth.year, viewMonth.month),
    [viewMonth.year, viewMonth.month]
  );

  const shiftMonth = (delta: number) => {
    setViewMonth((prev) => {
      const dt = new Date(prev.year, prev.month + delta, 1);
      return { year: dt.getFullYear(), month: dt.getMonth() };
    });
  };

  const handleSelectDate = (iso: string) => {
    setDraftDate(iso);
    setViewMonth(parseIsoYearMonth(iso));
  };

  const handleApply = () => {
    const cleanedLabel = draftLabel.trim().slice(0, 24) || '医学专业考试';
    onSaveExamSchedule(draftDate.trim(), cleanedLabel);
    setOpen(false);
  };

  const handleClear = () => {
    setDraftDate('');
    onSaveExamSchedule('', draftLabel.trim().slice(0, 24) || '医学专业考试');
    setOpen(false);
  };

  const triggerToneClass =
    scheduleStats?.status === 'today' || scheduleStats?.status === 'urgent'
      ? 'bg-err-bg/80 border-err-border text-err-text hover:bg-err-bg'
      : scheduleStats?.status === 'active'
      ? 'bg-brand-soft border-brand-border text-brand-text hover:opacity-95'
      : 'bg-elevated border-line text-ink-2 hover:text-ink hover:bg-subtle';

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={
          scheduleStats
            ? `${examLabel || '考试'}（${examDate}）：剩余 ${remainingToMaster} 道未掌握题，点击调整日期`
            : '设置考试倒计时与每日刷题计划'
        }
        className={`inline-flex items-center gap-1.5 h-7 sm:h-8 px-2 sm:px-2.5 rounded-lg border text-[11px] sm:text-xs font-medium transition-colors whitespace-nowrap tabular-nums cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${triggerToneClass}`}
      >
        <CalendarClock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        {!scheduleStats ? (
          <span className="hidden sm:inline">考试倒计时</span>
        ) : scheduleStats.status === 'today' ? (
          <span>今日考试</span>
        ) : scheduleStats.status === 'past' ? (
          <span>已过考期</span>
        ) : (
          <span className="flex items-center gap-1">
            <span>
              距考 <strong className="font-mono">{scheduleStats.daysLeft}</strong>天
            </span>
            <span className="hidden lg:inline opacity-65">·</span>
            <span className="hidden lg:inline font-mono">
              {scheduleStats.dailyNeed > 0
                ? `日均${scheduleStats.dailyNeed}题`
                : '已清库'}
            </span>
          </span>
        )}
      </button>

      {open && (
        <>
          {/* Mobile backdrop to prevent click-through on narrow screens */}
          <div
            aria-hidden="true"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
            className="sm:hidden fixed inset-0 z-[75] bg-black/30 backdrop-blur-[1px] touch-none"
          />

          <div
            role="dialog"
            aria-label="考试倒计时与每日复习计划设置"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed inset-x-3 top-14 mx-auto w-[min(352px,calc(100vw-24px))] sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+8px)] sm:w-[344px] max-h-[calc(100dvh-72px)] overflow-y-auto overscroll-y-contain z-[80] bg-surface border border-line rounded-2xl shadow-2xl p-3.5 sm:p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-line-soft">
              <div className="flex items-center gap-1.5 min-w-0">
                <CalendarClock
                  className="w-4 h-4 text-brand-text shrink-0"
                  aria-hidden="true"
                />
                <h3 className="text-sm font-semibold text-ink truncate">
                  考试倒计时 · 复习日历
                </h3>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setOpen(false);
                }}
                aria-label="关闭倒计时设置"
                className="w-7 h-7 flex items-center justify-center text-ink-3 hover:text-ink hover:bg-subtle rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Responsive Visual Monthly Exam Calendar */}
            <div className="p-2.5 rounded-xl bg-elevated border border-line-soft space-y-2">
              <div className="flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  aria-label="上个月"
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-2 hover:text-ink hover:bg-surface border border-transparent hover:border-line cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs sm:text-[13px] font-semibold text-ink tabular-nums">
                    {viewMonth.year}年 {viewMonth.month + 1}月
                  </span>
                  <button
                    type="button"
                    onClick={() => setViewMonth(parseIsoYearMonth(todayIso))}
                    className="px-1.5 py-0.5 text-[10px] font-medium text-brand-text bg-brand-soft border border-brand-border/60 rounded cursor-pointer"
                  >
                    本月
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  aria-label="下个月"
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-ink-2 hover:text-ink hover:bg-surface border border-transparent hover:border-line cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* 7-column Weekday Header */}
              <div className="grid grid-cols-7 gap-0.5 text-center">
                {WEEKDAY_LABELS.map((w) => (
                  <span
                    key={w}
                    className="py-0.5 text-[10px] sm:text-[11px] font-semibold text-ink-3"
                  >
                    {w}
                  </span>
                ))}
              </div>

              {/* 7-column Day Grid */}
              <div className="grid grid-cols-7 gap-0.5 sm:gap-1">
                {calendarCells.map((cell) => {
                  const isToday = cell.iso === todayIso;
                  const isSelected = cell.iso === draftDate;
                  const isSavedExam = cell.iso === examDate && examDate !== '';
                  const isPast = cell.iso < todayIso;

                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      onClick={() => handleSelectDate(cell.iso)}
                      title={
                        isSelected
                          ? `${cell.iso}（已选考试日）`
                          : isToday
                          ? `${cell.iso}（今天）`
                          : cell.iso
                      }
                      className={`relative h-8 sm:h-9 w-full rounded-lg flex flex-col items-center justify-center text-[11px] sm:text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-brand text-white font-bold shadow-xs'
                          : isToday
                          ? 'bg-brand-soft text-brand-text border border-brand-border font-semibold'
                          : !cell.inCurrentMonth
                          ? 'text-ink-3/45 hover:bg-surface/60'
                          : isPast
                          ? 'text-ink-3/70 hover:bg-surface/70'
                          : 'text-ink hover:bg-surface'
                      }`}
                    >
                      <span className="leading-none">{cell.day}</span>
                      {(isSelected || isSavedExam) && (
                        <span
                          className={`text-[8px] leading-none mt-0.5 font-sans font-bold ${
                            isSelected ? 'text-white/95' : 'text-brand-text'
                          }`}
                        >
                          考
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-ink-3">
                    考试名称
                  </span>
                  <input
                    type="text"
                    maxLength={24}
                    value={draftLabel}
                    onChange={(e) => setDraftLabel(e.target.value)}
                    placeholder="例如：临床医学期末考 / 执医考试"
                    className="w-full h-8 px-2.5 text-xs bg-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-brand"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-ink-3">
                    目标日期
                  </span>
                  <input
                    type="date"
                    min={todayIso}
                    value={draftDate}
                    onChange={(e) => handleSelectDate(e.target.value)}
                    className="w-full h-8 px-2 text-xs font-mono bg-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-brand"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-ink-3 shrink-0">快捷：</span>
                {[7, 14, 30, 60].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => handleSelectDate(addDaysIso(d))}
                    className="px-2 py-1 text-[11px] font-medium rounded-md bg-elevated hover:bg-brand-soft border border-line hover:border-brand-border text-ink-2 hover:text-brand-text transition-colors cursor-pointer"
                  >
                    +{d}天
                  </button>
                ))}
              </div>
            </div>

            {/* Live Daily Quota Calculation */}
            <div className="p-2.5 rounded-xl bg-elevated border border-line-soft space-y-1 text-xs">
              <div className="flex items-center justify-between text-ink-2">
                <span>当前题库待掌握 / 未练</span>
                <span className="font-mono font-semibold text-ink tabular-nums">
                  {remainingToMaster} / {unpracticedCount} 题
                </span>
              </div>
              {draftPreview && draftPreview.daysLeft >= 0 ? (
                <div className="flex items-center justify-between pt-1 border-t border-line-soft">
                  <span className="text-ink-2">
                    {draftPreview.daysLeft === 0
                      ? '今日开考冲刺'
                      : `距考还剩 ${draftPreview.daysLeft} 天`}
                  </span>
                  <span className="font-mono font-bold text-brand-text tabular-nums">
                    {draftPreview.dailyNeed > 0
                      ? `建议每日 ${draftPreview.dailyNeed} 题`
                      : '全部已掌握'}
                  </span>
                </div>
              ) : (
                <p className="text-[11px] text-ink-3 pt-1 border-t border-line-soft">
                  在上方日历点选考试日期，即可自动折算每日刷题目标。
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={handleClear}
                disabled={!examDate && !draftDate}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-ink-3 hover:text-err-text disabled:opacity-40 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                清除
              </button>
              <button
                type="button"
                onClick={handleApply}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                保存计划
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

import { ChevronDown, Layers } from 'lucide-react';
import type { ActiveTab } from '../types/quiz';
import { ExamCountdownWidget } from './ExamCountdownWidget';

interface TopNavProps {
  activeTab: ActiveTab;
  wrongCount: number;
  inExamMode: boolean;
  hasActiveExamSession?: boolean;
  activeBankName: string;
  activeBankCount: number;
  masteredCount: number;
  practicedCount: number;
  examDate: string;
  examLabel: string;
  onSaveExamSchedule: (nextDate: string, nextLabel: string) => void;
  onSelectTab: (tab: ActiveTab) => void;
  onStartExam: () => void;
  onOpenBankManager: () => void;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'practice', label: '刷题练习' },
  { id: 'wrong', label: '错题本' },
  { id: 'bank', label: '题库与答案' },
  { id: 'progress', label: '学习进度' },
];

export function TopNav({
  activeTab,
  wrongCount,
  inExamMode,
  hasActiveExamSession = false,
  activeBankName,
  activeBankCount,
  masteredCount,
  practicedCount,
  examDate,
  examLabel,
  onSaveExamSchedule,
  onSelectTab,
  onStartExam,
  onOpenBankManager,
}: TopNavProps) {
  return (
    <header className="relative bg-surface border-b border-line transition-colors">
      <div className="max-w-[1280px] mx-auto px-3.5 sm:px-6 lg:px-8 h-12 sm:h-15 flex items-center justify-between gap-2 sm:gap-5">
        {/* Zone 1: Brand wordmark + compact current-bank switcher capsule */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => onSelectTab('practice')}
            className="text-base sm:text-lg font-bold tracking-tight text-ink whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand rounded-sm cursor-pointer"
          >
            医考精练
          </button>

          <button
            type="button"
            onClick={onOpenBankManager}
            title={`切换或管理题库（当前：${activeBankName}，共 ${activeBankCount} 题）`}
            aria-label={`当前题库：${activeBankName}，共 ${activeBankCount} 题，点击切换或管理`}
            className="inline-flex items-center gap-1 sm:gap-1.5 h-7 sm:h-8 px-2 sm:px-2.5 max-w-[132px] sm:max-w-[196px] rounded-full bg-elevated hover:bg-brand-soft border border-line hover:border-brand-border text-[11px] sm:text-xs font-medium text-ink-2 hover:text-brand-text transition-colors cursor-pointer min-w-0"
          >
            <Layers
              className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-brand-text shrink-0"
              aria-hidden="true"
            />
            <span className="truncate">{activeBankName}</span>
            <span className="text-[10px] sm:text-[11px] text-ink-3 font-mono tabular-nums shrink-0">
              {activeBankCount}题
            </span>
            <ChevronDown
              className="w-3 h-3 text-ink-3 shrink-0"
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav
          aria-label="主导航"
          className="hidden md:flex items-center gap-5 lg:gap-7 text-sm font-medium shrink-0"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = !inExamMode && activeTab === item.id;
            const suffix =
              item.id === 'wrong' && wrongCount > 0 ? ` (${wrongCount})` : '';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand rounded-sm ${
                  isActive
                    ? 'text-brand-text font-semibold'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                {item.label}
                {suffix}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[11px] h-0.5 bg-brand"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Configurable Exam Countdown mini-plugin + Primary action */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <ExamCountdownWidget
            examDate={examDate}
            examLabel={examLabel}
            totalQuestions={activeBankCount}
            masteredCount={masteredCount}
            practicedCount={practicedCount}
            onSaveExamSchedule={onSaveExamSchedule}
          />
          <button
            type="button"
            onClick={onStartExam}
            className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {!inExamMode && hasActiveExamSession && (
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full bg-amber-300 animate-pulse shrink-0"
              />
            )}
            {inExamMode
              ? '返回练习'
              : hasActiveExamSession
              ? '继续测验'
              : '模拟测验'}
          </button>
        </div>
      </div>

      {/* Compact mobile navigation row (equal-width 4-column bar, scrolls naturally with header) */}
      <nav
        aria-label="移动端导航"
        className="md:hidden border-t border-line-soft grid grid-cols-4"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = !inExamMode && activeTab === item.id;
          const suffix =
            item.id === 'wrong' && wrongCount > 0 ? `(${wrongCount})` : '';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`h-10 px-1 text-xs font-medium whitespace-nowrap truncate border-b-2 transition-colors tabular-nums text-center cursor-pointer ${
                isActive
                  ? 'border-brand text-brand-text font-semibold bg-brand-soft/40'
                  : 'border-transparent text-ink-2'
              }`}
            >
              {item.label}
              {suffix}
            </button>
          );
        })}
      </nav>
    </header>
  );
}

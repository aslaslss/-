import { ChevronDown, Layers, Megaphone, MessageCircle } from 'lucide-react';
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
  onOpenStudyChat?: () => void;
  hasStudyChatUnread?: boolean;
  siteOnlineCount?: number;
  onOpenAnnouncementHub?: () => void;
  hasUnreadAnnouncements?: boolean;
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
  onOpenStudyChat,
  hasStudyChatUnread = false,
  siteOnlineCount,
  onOpenAnnouncementHub,
  hasUnreadAnnouncements = false,
}: TopNavProps) {
  return (
    <header className="relative bg-surface border-b border-line transition-colors">
      <div className="max-w-[1280px] mx-auto px-3.5 sm:px-6 lg:px-8 h-12 sm:h-15 flex items-center justify-between gap-2 sm:gap-5">
        {/* Zone 1: Brand wordmark + desktop-only prominent current-bank switcher capsule */}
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
            data-testid="desktop-bank-switcher-btn"
            onClick={onOpenBankManager}
            title={`切换或管理题库（当前：${activeBankName}，共 ${activeBankCount} 题）`}
            aria-label={`当前题库：${activeBankName}，共 ${activeBankCount} 题，点击切换或管理`}
            className="hidden md:inline-flex items-center gap-1.5 h-8 px-3 max-w-[220px] lg:max-w-[260px] rounded-full bg-brand-soft border border-brand-border text-brand-text hover:bg-brand/15 text-xs font-semibold transition-colors cursor-pointer overflow-hidden min-w-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <Layers
              className="w-3.5 h-3.5 text-brand-text shrink-0"
              aria-hidden="true"
            />
            <span className="truncate min-w-0">{activeBankName}</span>
            <span className="text-[11px] text-brand-text/80 font-mono font-medium tabular-nums shrink-0 whitespace-nowrap">
              {activeBankCount}题
            </span>
            <ChevronDown
              className="w-3.5 h-3.5 text-brand-text/80 shrink-0"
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
          {onOpenAnnouncementHub && (
            <button
              type="button"
              onClick={onOpenAnnouncementHub}
              data-testid="top-nav-hub-btn"
              title={
                hasUnreadAnnouncements
                  ? '公告与共享仓库（有未读新公告）'
                  : '公告与共享仓库'
              }
              aria-label={
                hasUnreadAnnouncements
                  ? '公告与共享仓库（有未读新公告）'
                  : '打开公告与共享仓库'
              }
              className="relative inline-flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 text-ink-2 hover:text-brand-text bg-elevated hover:bg-brand-soft border border-line hover:border-brand-border rounded-lg transition-colors shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <Megaphone className="w-4 h-4 shrink-0" strokeWidth={1.85} aria-hidden="true" />
              {hasUnreadAnnouncements && (
                <span
                  aria-hidden="true"
                  data-testid="top-nav-hub-unread"
                  className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-surface"
                />
              )}
            </button>
          )}
          {onOpenStudyChat && (
            <button
              type="button"
              onClick={onOpenStudyChat}
              data-testid="top-nav-study-chat-btn"
              title={
                typeof siteOnlineCount === 'number' && siteOnlineCount > 0
                  ? `当前全站 ${siteOnlineCount} 人在线刷题，点击进入自习室`
                  : '打开线上实时自习聊天室（免代理直连）'
              }
              aria-label={
                typeof siteOnlineCount === 'number' && siteOnlineCount > 0
                  ? `自习室，当前全站 ${siteOnlineCount} 人在线${hasStudyChatUnread ? '，有新消息' : ''}`
                  : hasStudyChatUnread
                  ? '自习室（有新消息）'
                  : '打开线上自习室'
              }
              className="relative inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 sm:py-2 text-xs sm:text-sm font-medium text-ink bg-elevated hover:bg-brand-soft border border-line hover:border-brand-border hover:text-brand-text rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <MessageCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-brand-text shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">自习室</span>
              {typeof siteOnlineCount === 'number' && siteOnlineCount > 0 && (
                <span
                  data-testid="top-nav-site-online-count"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400"
                >
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                  />
                  {siteOnlineCount}
                </span>
              )}
              {hasStudyChatUnread && (
                <span
                  aria-hidden="true"
                  data-testid="top-nav-study-chat-unread"
                  className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-surface"
                />
              )}
            </button>
          )}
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

      {/* Mobile-only prominent current-bank switcher bar (< md) */}
      <div className="md:hidden px-3.5 py-2 bg-canvas/70 border-t border-line-soft">
        <button
          type="button"
          data-testid="mobile-bank-switcher-bar"
          onClick={onOpenBankManager}
          title={`切换或管理题库（当前：${activeBankName}，共 ${activeBankCount} 题）`}
          aria-label={`当前题库：${activeBankName}，共 ${activeBankCount} 题，点击切换或管理题库`}
          className="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-surface border border-line hover:border-brand-border hover:bg-elevated shadow-xs transition-colors cursor-pointer text-left min-w-0 overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="w-7 h-7 rounded-lg bg-elevated border border-line flex items-center justify-center shrink-0">
              <Layers
                className="w-3.5 h-3.5 text-brand-text"
                aria-hidden="true"
              />
            </span>
            <div className="flex items-baseline gap-1.5 min-w-0 flex-1">
              <span className="text-[13px] font-bold text-ink truncate min-w-0">
                {activeBankName}
              </span>
              <span className="text-[11px] font-mono text-ink-3 tabular-nums shrink-0 whitespace-nowrap">
                共 {activeBankCount} 题
              </span>
            </div>
          </div>
          <span className="inline-flex items-center gap-0.5 h-7 px-2.5 rounded-full bg-brand-soft border border-brand-border text-[11px] font-semibold text-brand-text whitespace-nowrap shrink-0">
            切换题库
            <ChevronDown className="w-3 h-3 shrink-0" aria-hidden="true" />
          </span>
        </button>
      </div>
    </header>
  );
}

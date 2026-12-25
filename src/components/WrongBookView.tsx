import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Play,
  RotateCcw,
  Sparkles,
  StickyNote,
  Tag,
  Trash2,
} from 'lucide-react';
import type {
  AiTargetedModalSeed,
  ChapterId,
  ChapterInfo,
  Question,
  UserStudyState,
} from '../types/quiz';
import {
  WRONG_BOOK_SORT_OPTIONS,
  compareWrongEntries,
  formatStemForDisplay,
  getQuestionTypeLabel,
  getWrongTimestamp,
  isMatchingQuestion,
  matchesWrongTimeRange,
  normalizeMatchingSubQuestions,
  type WrongBookSortKey,
  type WrongTimeRange,
} from '../utils/quizLogic';
import {
  makeQuestionNoteKey,
  useQuestionNotesMap,
} from '../utils/questionNotesStore';
import { QuestionNoteCard } from './QuestionNoteCard';

interface WrongBookViewProps {
  bankId: string;
  chapters: ChapterInfo[];
  allQuestions: Question[];
  studyState: UserStudyState;
  focusMode?: boolean;
  wrongClearThreshold: number;
  onChangeWrongClearThreshold: (threshold: number) => void;
  sortBy: WrongBookSortKey;
  onChangeSortBy: (sort: WrongBookSortKey) => void;
  timeFilter: WrongTimeRange;
  onChangeTimeFilter: (range: WrongTimeRange) => void;
  onlyWithNotes: boolean;
  onToggleOnlyWithNotes: () => void;
  archiveTab: 'active' | 'archived';
  onChangeArchiveTab: (tab: 'active' | 'archived') => void;
  activeWrongQuestionId: string | null;
  onSelectWrongQuestion: (questionId: string | null) => void;
  onAskAiForWrong: (questionId: string) => void;
  onStartWrongDrill: () => void;
  onJumpToQuestion: (questionId: string, opts?: { forceFresh?: boolean }) => void;
  onRemoveWrong: (questionId: string) => void;
  onClearAllWrong: () => void;
  onToggleArchiveWrong: (questionId: string, archived: boolean) => void;
  onLaunchWrongTagExam: (tagLabel: string, questionIds: string[]) => void;
  onGoPractice: () => void;
  onOpenAiTargetedQuiz?: (seed?: AiTargetedModalSeed) => void;
  onShareNoteToChat?: (question: Question, noteContent: string) => void;
}

function getQuestionTagLabel(q: Question): string {
  const kp = q.keyPoint?.trim();
  if (kp) return kp;
  return q.chapterLabel?.trim() || '综合考点';
}

function formatWrongTimeBadge(ts: number): string {
  if (!ts) return '更早记录';
  const now = Date.now();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  if (ts >= startOfToday.getTime()) {
    const d = new Date(ts);
    return `今日 ${String(d.getHours()).padStart(2, '0')}:${String(
      d.getMinutes()
    ).padStart(2, '0')}`;
  }
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function WrongBookView({
  bankId,
  chapters,
  allQuestions,
  studyState,
  focusMode = false,
  wrongClearThreshold,
  onChangeWrongClearThreshold,
  sortBy,
  onChangeSortBy,
  timeFilter,
  onChangeTimeFilter,
  onlyWithNotes,
  onToggleOnlyWithNotes,
  archiveTab,
  onChangeArchiveTab,
  activeWrongQuestionId,
  onSelectWrongQuestion,
  onAskAiForWrong,
  onStartWrongDrill,
  onJumpToQuestion,
  onRemoveWrong,
  onClearAllWrong,
  onToggleArchiveWrong,
  onLaunchWrongTagExam,
  onGoPractice,
  onOpenAiTargetedQuiz,
  onShareNoteToChat,
}: WrongBookViewProps) {
  const notesMap = useQuestionNotesMap();
  const [chapterFilter, setChapterFilter] = useState<ChapterId | 'all'>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // All wrong entries split by archive state
  const { activeWrongAll, archivedWrongAll } = useMemo(() => {
    const active: Array<{
      question: Question;
      progress: NonNullable<UserStudyState['progressById'][string]>;
    }> = [];
    const archived: Array<{
      question: Question;
      progress: NonNullable<UserStudyState['progressById'][string]>;
    }> = [];
    for (const q of allQuestions) {
      const p = studyState.progressById[q.id];
      if (!p?.inWrongBook) continue;
      if (p.archived) {
        archived.push({ question: q, progress: p });
      } else {
        active.push({ question: q, progress: p });
      }
    }
    return { activeWrongAll: active, archivedWrongAll: archived };
  }, [allQuestions, studyState.progressById]);

  const totalActiveCount = activeWrongAll.length;
  const totalArchivedCount = archivedWrongAll.length;
  const totalAllWrongCount = totalActiveCount + totalArchivedCount;

  const baseBucket =
    archiveTab === 'active' ? activeWrongAll : archivedWrongAll;

  // Map tag -> all unarchived wrong question IDs under that tag (for one-click mock exam queue)
  const activeIdsByTag = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const item of activeWrongAll) {
      const tag = getQuestionTagLabel(item.question);
      const list = map.get(tag) ?? [];
      list.push(item.question.id);
      map.set(tag, list);
    }
    return map;
  }, [activeWrongAll]);

  const bucketWithNotesCount = useMemo(
    () =>
      baseBucket.filter((item) =>
        Boolean(notesMap[makeQuestionNoteKey(bankId, item.question.id)])
      ).length,
    [baseBucket, notesMap, bankId]
  );

  // Knowledge point / chapter tags aggregated from the current archive tab + chapter filter
  const tagAggregates = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of baseBucket) {
      if (chapterFilter !== 'all' && item.question.chapterId !== chapterFilter) {
        continue;
      }
      if (!matchesWrongTimeRange(item.progress, timeFilter)) {
        continue;
      }
      if (
        onlyWithNotes &&
        !notesMap[makeQuestionNoteKey(bankId, item.question.id)]
      ) {
        continue;
      }
      const tag = getQuestionTagLabel(item.question);
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({
        tag,
        count,
        activeQueueIds: activeIdsByTag.get(tag) ?? [],
      }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));
  }, [
    baseBucket,
    chapterFilter,
    timeFilter,
    onlyWithNotes,
    notesMap,
    bankId,
    activeIdsByTag,
  ]);

  // Reset tagFilter if selected tag disappears from current tab
  useEffect(() => {
    if (
      tagFilter !== 'all' &&
      !tagAggregates.some((item) => item.tag === tagFilter)
    ) {
      setTagFilter('all');
    }
  }, [tagFilter, tagAggregates]);

  const wrongItems = useMemo(() => {
    const filtered = baseBucket.filter((item) => {
      if (chapterFilter !== 'all' && item.question.chapterId !== chapterFilter) {
        return false;
      }
      if (tagFilter !== 'all' && getQuestionTagLabel(item.question) !== tagFilter) {
        return false;
      }
      if (!matchesWrongTimeRange(item.progress, timeFilter)) {
        return false;
      }
      if (
        onlyWithNotes &&
        !notesMap[makeQuestionNoteKey(bankId, item.question.id)]
      ) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => compareWrongEntries(a, b, sortBy));
  }, [
    baseBucket,
    chapterFilter,
    tagFilter,
    timeFilter,
    onlyWithNotes,
    notesMap,
    bankId,
    sortBy,
  ]);

  // Group displayed wrong items by knowledge-point tag so each group header offers a one-click exam launch
  const groupedSections = useMemo(() => {
    const groups = new Map<
      string,
      Array<{
        question: Question;
        progress: NonNullable<UserStudyState['progressById'][string]>;
      }>
    >();
    for (const item of wrongItems) {
      const tag = getQuestionTagLabel(item.question);
      const list = groups.get(tag) ?? [];
      list.push(item);
      groups.set(tag, list);
    }
    return Array.from(groups.entries()).map(([tag, items]) => ({
      tag,
      items,
      activeQueueIds: activeIdsByTag.get(tag) ?? [],
    }));
  }, [wrongItems, activeIdsByTag]);

  // Ensure AI tutor always has a valid default wrong question linked while browsing WrongBookView
  useEffect(() => {
    if (wrongItems.length === 0) {
      if (activeWrongQuestionId !== null) {
        onSelectWrongQuestion(null);
      }
      return;
    }
    const stillExists = wrongItems.some(
      (item) => item.question.id === activeWrongQuestionId
    );
    if (!stillExists) {
      onSelectWrongQuestion(wrongItems[0].question.id);
    }
  }, [wrongItems, activeWrongQuestionId, onSelectWrongQuestion]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const nextOpen = !prev[id];
      if (nextOpen) {
        onSelectWrongQuestion(id);
      }
      return { ...prev, [id]: nextOpen };
    });
  };

  // Determine the queue for the top toolbar's "一键加入模拟测验队列" button
  const toolbarQueueInfo = useMemo(() => {
    if (tagFilter !== 'all') {
      const ids = activeIdsByTag.get(tagFilter) ?? [];
      return { label: tagFilter, ids };
    }
    const unarchivedFilteredIds = wrongItems
      .filter((item) => !item.progress.archived)
      .map((item) => item.question.id);
    if (unarchivedFilteredIds.length > 0) {
      return {
        label:
          chapterFilter !== 'all'
            ? chapters.find((c) => c.id === chapterFilter)?.shortTitle ??
              '筛选错题'
            : '当前筛选错题',
        ids: unarchivedFilteredIds,
      };
    }
    return {
      label: '全部待攻克错题',
      ids: activeWrongAll.map((item) => item.question.id),
    };
  }, [tagFilter, activeIdsByTag, wrongItems, chapterFilter, chapters, activeWrongAll]);

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Header Row — Symmetric Left Summary / Right Grouped Actions */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3.5 pb-4 sm:pb-5 border-b border-line">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-ink">错题本</h1>
          <p className="text-xs sm:text-sm text-ink-3 mt-1 tabular-nums">
            自动收录刷题与模拟考中做错的题目，当前待攻克 {totalActiveCount} 题
            {totalArchivedCount > 0 ? ` · 已归档 ${totalArchivedCount} 题` : ''}
            {wrongClearThreshold <= 0
              ? ' · 仅手动移除（永不自动移出）'
              : ` · 全部模式下做对 ${wrongClearThreshold} 次自动移出`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto lg:justify-end">
          {/* Group 1: Rule Config + AI Targeted Quiz */}
          <label
            htmlFor="wrong-clear-threshold"
            title="在刷题、模拟考及挑战赛等全部模式下累计做对指定次数后自动移出错题本；设为「仅手动移除」则永不自动移出"
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-ink-2 bg-surface border border-line rounded-lg shrink-0"
          >
            <span className="whitespace-nowrap">做对移出</span>
            <select
              id="wrong-clear-threshold"
              value={wrongClearThreshold}
              onChange={(e) =>
                onChangeWrongClearThreshold(Number(e.target.value))
              }
              className="bg-transparent font-semibold text-brand-text focus:outline-none cursor-pointer tabular-nums"
            >
              <option value={0} className="bg-surface text-ink">
                仅手动移除（不自动移出）
              </option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n} className="bg-surface text-ink">
                  {n} 次{n === 3 ? '（默认）' : ''}
                </option>
              ))}
            </select>
          </label>

          {onOpenAiTargetedQuiz && (
            <button
              type="button"
              onClick={() =>
                onOpenAiTargetedQuiz({
                  sourceMode: 'wrong_weak',
                  focusTopic: tagFilter !== 'all' ? tagFilter : undefined,
                  focusChapterId:
                    chapterFilter !== 'all' ? chapterFilter : undefined,
                })
              }
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-semibold text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              AI 靶向出题
            </button>
          )}

          {/* Group 2: Primary Action + Bulk Clear */}
          {totalActiveCount > 0 && (
            <button
              type="button"
              onClick={onStartWrongDrill}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              一键重练（{totalActiveCount}题）
            </button>
          )}

          {totalAllWrongCount > 0 &&
            (confirmClearAll ? (
              <div className="inline-flex flex-wrap items-center gap-1.5 h-9 px-2.5 bg-err-bg border border-err-border rounded-lg">
                <span className="text-xs font-medium text-err-text whitespace-nowrap">
                  移出全部 {totalAllWrongCount} 题？
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmClearAll(false);
                    onClearAllWrong();
                  }}
                  className="h-6 px-2 text-xs font-semibold text-white bg-err-solid hover:opacity-90 rounded-md transition-opacity cursor-pointer"
                >
                  确认
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="h-6 px-2 text-xs font-medium text-ink-2 hover:text-ink bg-surface border border-line rounded-md cursor-pointer"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-medium text-err-text bg-err-bg/60 hover:bg-err-bg border border-err-border/80 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                移出所有错题
              </button>
            ))}
        </div>
      </div>

      {totalAllWrongCount === 0 ? (
        <div className="bg-surface border border-line rounded-xl p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-full bg-ok-bg text-ok-text flex items-center justify-center">
            <Check className="w-6 h-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-semibold text-ink">
            目前没有未攻克的错题
          </h2>
          <p className="text-sm text-ink-3 max-w-md mx-auto">
            在“刷题练习”或“模拟测验”中答错的题目会自动汇总到这里，方便集中复盘与专项重练。
          </p>
          <button
            type="button"
            onClick={onGoPractice}
            className="px-4 py-2 text-sm font-medium text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
          >
            前往刷题练习
          </button>
        </div>
      ) : (
        <>
          {/* Multi-Dimensional Filter & Archive Toolbar */}
          <section
            aria-label="错题多维筛选与归档工具栏"
            className="bg-surface border border-line rounded-xl p-3.5 sm:p-4 space-y-3.5"
          >
            {/* Row 1: Archive Status Switch + Time Filter + Chapter + Sort */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {/* Archive Segmented Switch */}
                <div
                  role="tablist"
                  aria-label="错题归档状态切换"
                  className="inline-flex items-center gap-1 p-1 bg-subtle rounded-lg"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={archiveTab === 'active'}
                    onClick={() => onChangeArchiveTab('active')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                      archiveTab === 'active'
                        ? 'bg-surface text-brand-text shadow-xs font-semibold'
                        : 'text-ink-2 hover:text-ink'
                    }`}
                  >
                    待攻克（{totalActiveCount}）
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={archiveTab === 'archived'}
                    onClick={() => onChangeArchiveTab('archived')}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                      archiveTab === 'archived'
                        ? 'bg-surface text-brand-text shadow-xs font-semibold'
                        : 'text-ink-2 hover:text-ink'
                    }`}
                  >
                    <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                    已归档（{totalArchivedCount}）
                  </button>
                </div>

                {/* Time Filter Pills */}
                <div
                  role="group"
                  aria-label="按出错时间筛选"
                  className="inline-flex items-center gap-1 p-1 bg-subtle rounded-lg"
                >
                  <Calendar
                    className="w-3.5 h-3.5 text-ink-3 ml-1.5 mr-0.5 shrink-0 hidden sm:block"
                    aria-hidden="true"
                  />
                  {(
                    [
                      { id: 'all', label: '全部时间' },
                      { id: 'today', label: '今日' },
                      { id: '7d', label: '近 7 天' },
                      { id: 'earlier', label: '更早' },
                    ] as const
                  ).map((tf) => (
                    <button
                      key={tf.id}
                      type="button"
                      onClick={() => onChangeTimeFilter(tf.id)}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        timeFilter === tf.id
                          ? 'bg-surface text-ink shadow-xs font-semibold'
                          : 'text-ink-2 hover:text-ink'
                      }`}
                    >
                      {tf.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Notes Switch, Chapter Dropdown & Sort Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  role="switch"
                  aria-checked={onlyWithNotes}
                  onClick={onToggleOnlyWithNotes}
                  className={`inline-flex items-center gap-1.5 h-9 px-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                    onlyWithNotes
                      ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                      : 'bg-elevated border-line text-ink-2 hover:text-ink'
                  }`}
                >
                  <StickyNote className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  仅看有笔记
                  {bucketWithNotesCount > 0 ? ` (${bucketWithNotesCount})` : ''}
                </button>

                <label htmlFor="wrong-chapter-filter" className="sr-only">
                  按章节筛选错题
                </label>
                <select
                  id="wrong-chapter-filter"
                  value={chapterFilter}
                  onChange={(e) =>
                    setChapterFilter(e.target.value as ChapterId | 'all')
                  }
                  className="h-9 px-2.5 text-xs font-medium text-ink bg-elevated border border-line rounded-lg focus:outline-none focus:border-brand cursor-pointer"
                >
                  <option value="all">全部章节（{baseBucket.length}题）</option>
                  {chapters.map((ch) => {
                    const count = baseBucket.filter(
                      (item) => item.question.chapterId === ch.id
                    ).length;
                    if (count === 0) return null;
                    return (
                      <option key={ch.id} value={ch.id}>
                        {ch.title}（{count}题）
                      </option>
                    );
                  })}
                </select>

                <div
                  role="group"
                  aria-label="错题排序方式"
                  className="inline-flex items-center gap-1 p-1 bg-subtle rounded-lg"
                >
                  {WRONG_BOOK_SORT_OPTIONS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onChangeSortBy(s.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        sortBy === s.id
                          ? 'bg-surface text-ink shadow-xs font-semibold'
                          : 'text-ink-2 hover:text-ink'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Row 2: Knowledge-Point Tag Filter Bar + One-Click Add to Mock Exam Queue */}
            {tagAggregates.length > 0 && (
              <div className="pt-3 border-t border-line-soft flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-3 mr-1">
                    <Tag className="w-3.5 h-3.5" aria-hidden="true" />
                    知识点：
                  </span>
                  <button
                    type="button"
                    onClick={() => setTagFilter('all')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                      tagFilter === 'all'
                        ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                        : 'bg-elevated border-line text-ink-2 hover:text-ink'
                    }`}
                  >
                    全部考点（
                    {tagAggregates.reduce((sum, t) => sum + t.count, 0)}）
                  </button>
                  {tagAggregates.map((entry) => (
                    <button
                      key={entry.tag}
                      type="button"
                      onClick={() =>
                        setTagFilter((prev) =>
                          prev === entry.tag ? 'all' : entry.tag
                        )
                      }
                      className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors max-w-[240px] truncate cursor-pointer tabular-nums ${
                        tagFilter === entry.tag
                          ? 'bg-brand-soft border-brand-border text-brand-text font-semibold'
                          : 'bg-elevated border-line text-ink-2 hover:text-ink hover:border-brand-border'
                      }`}
                      title={`${entry.tag}（${entry.count} 题）`}
                    >
                      {entry.tag} ({entry.count})
                    </button>
                  ))}
                </div>

                {/* One-click Mock Exam Queue button right next to tag filter bar */}
                {toolbarQueueInfo.ids.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onLaunchWrongTagExam(
                        toolbarQueueInfo.label,
                        toolbarQueueInfo.ids
                      )
                    }
                    className="inline-flex items-center justify-center gap-1.5 h-8 px-3 text-xs font-semibold text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ClipboardCheck
                      className="w-3.5 h-3.5"
                      aria-hidden="true"
                    />
                    一键加入模拟测验队列（{toolbarQueueInfo.ids.length}题）
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Filtered Empty State */}
          {wrongItems.length === 0 ? (
            <div className="bg-surface border border-line rounded-xl p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-ink">
                {archiveTab === 'archived'
                  ? '暂无符合条件的已归档错题'
                  : '当前筛选条件下暂无待攻克错题'}
              </p>
              <p className="text-xs text-ink-3">
                {archiveTab === 'archived' && totalArchivedCount === 0
                  ? '对任意错题点击「归档」，可将其移出待攻克队列并保留历史记录。'
                  : '可以切换时间范围、考点标签或归档状态查看其他题目。'}
              </p>
              {(chapterFilter !== 'all' ||
                tagFilter !== 'all' ||
                timeFilter !== 'all' ||
                onlyWithNotes) && (
                <button
                  type="button"
                  onClick={() => {
                    setChapterFilter('all');
                    setTagFilter('all');
                    onChangeTimeFilter('all');
                    if (onlyWithNotes) {
                      onToggleOnlyWithNotes();
                    }
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border rounded-lg cursor-pointer"
                >
                  重置筛选条件
                </button>
              )}
            </div>
          ) : (
            /* Grouped Knowledge-Point Sections */
            <div className="space-y-6">
              {groupedSections.map((group) => (
                <section key={group.tag} className="space-y-3">
                  {/* Knowledge-Point Group Header with One-Click Exam Queue Launch */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-elevated border border-line rounded-xl">
                    <div className="flex items-center gap-2 min-w-0">
                      <Tag
                        className="w-3.5 h-3.5 text-brand-text shrink-0"
                        aria-hidden="true"
                      />
                      <h2 className="text-xs sm:text-sm font-semibold text-ink truncate">
                        {group.tag}
                      </h2>
                      <span className="text-xs text-ink-3 tabular-nums shrink-0">
                        {group.items.length} 题
                      </span>
                    </div>

                    {group.activeQueueIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onLaunchWrongTagExam(group.tag, group.activeQueueIds)
                        }
                        className="inline-flex items-center gap-1.5 h-7 px-2.5 text-xs font-semibold text-brand-text bg-surface hover:bg-brand-soft border border-brand-border rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ClipboardCheck
                          className="w-3.5 h-3.5"
                          aria-hidden="true"
                        />
                        一键加入模拟测验队列（{group.activeQueueIds.length}）
                      </button>
                    )}
                  </div>

                  {/* Cards inside this Knowledge-Point Group */}
                  <div className="space-y-3.5">
                    {group.items.map(({ question, progress }) => {
                      const isExpanded = Boolean(expandedIds[question.id]);
                      const isLinkedToAi =
                        !focusMode && activeWrongQuestionId === question.id;
                      const wrongTs = getWrongTimestamp(progress);
                      const isArchived = Boolean(progress.archived);
                      const hasNote = Boolean(
                        notesMap[makeQuestionNoteKey(bankId, question.id)]
                      );

                      return (
                        <article
                          key={question.id}
                          onClick={() => onSelectWrongQuestion(question.id)}
                          className={`bg-surface border rounded-xl p-4 sm:p-6 space-y-3.5 sm:space-y-4 transition-colors ${
                            isLinkedToAi ? 'border-brand-border' : 'border-line'
                          }`}
                        >
                          {/* Unboxed Metadata Line */}
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3 tabular-nums">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="font-semibold text-brand-text">
                                {question.chapterLabel}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{getQuestionTypeLabel(question.type)}</span>
                              <span aria-hidden="true">·</span>
                              <span className="text-err-text font-medium">
                                错 {progress.wrongCount ?? 1} 次
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  wrongClearThreshold <= 0
                                    ? 'text-ink-3'
                                    : (progress.wrongClearStreak ?? 0) > 0
                                    ? 'text-ok-text font-medium'
                                    : 'text-ink-3'
                                }
                                title={
                                  wrongClearThreshold <= 0
                                    ? '当前规则：仅手动移除，答对不会自动移出错题本'
                                    : '跨刷题、模拟考与挑战赛全部模式累计'
                                }
                              >
                                {wrongClearThreshold <= 0
                                  ? '仅手动移除'
                                  : `已对 ${progress.wrongClearStreak ?? 0}/${wrongClearThreshold} 次`}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{formatWrongTimeBadge(wrongTs)}</span>
                              {progress.lastSelected &&
                                progress.lastSelected.length > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>
                                      {question.type === 'fill_blank'
                                        ? `上次填 ${progress.lastSelected
                                            .map((v) => v.trim() || '未填')
                                            .join('；')}`
                                        : isMatchingQuestion(question.type)
                                        ? `上次配伍 ${progress.lastSelected
                                            .map((v, idx) => `${idx + 1}.${v.trim() || '未选'}`)
                                            .join(' ')}`
                                        : `上次选 ${progress.lastSelected.join(', ')}`}
                                    </span>
                                  </>
                                )}
                            </div>

                            <div className="flex items-center gap-2">
                              {hasNote && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleExpand(question.id);
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-brand-text bg-brand-soft/75 border border-brand-border/75 rounded-md hover:bg-brand-soft transition-colors cursor-pointer"
                                >
                                  <StickyNote className="w-3 h-3" aria-hidden="true" />
                                  有笔记
                                </button>
                              )}
                              {isArchived && (
                                <span className="text-[11px] font-medium text-ink-3 bg-subtle px-2 py-0.5 rounded-md">
                                  已归档
                                </span>
                              )}
                              {isLinkedToAi && (
                                <span className="text-[11px] font-medium text-brand-text">
                                  AI 已关联本题
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Question Stem */}
                          <h3 className="text-[15px] sm:text-base font-semibold text-ink leading-relaxed whitespace-pre-line break-words [text-wrap:normal]">
                            {question.order}. {formatStemForDisplay(question.stem, question.type)}
                          </h3>

                          {!isMatchingQuestion(question.type) && question.options && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
                              {question.options.map((opt) => {
                                const isAns = question.correctAnswers.includes(
                                  opt.key
                                );
                                const wasWrongChoice =
                                  !isAns &&
                                  (progress.lastSelected ?? []).includes(opt.key);
                                return (
                                  <div
                                    key={opt.key}
                                    className={`px-3 py-2 rounded-lg border text-sm ${
                                      isAns
                                        ? 'bg-ok-bg border-ok-border text-ink font-medium'
                                        : wasWrongChoice
                                        ? 'bg-err-bg border-err-border text-err-text'
                                        : 'bg-elevated border-line-soft text-ink-2'
                                    }`}
                                  >
                                    <span className="font-mono font-semibold mr-2">
                                      {opt.key}.
                                    </span>
                                    {opt.text}
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {isMatchingQuestion(question.type) && (
                            <div className="space-y-2.5 text-sm">
                              {question.options && question.options.length > 0 && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                  {question.options.map((opt) => (
                                    <div
                                      key={opt.key}
                                      className="px-3 py-1.5 rounded-lg bg-elevated border border-line-soft text-ink-2 text-xs sm:text-sm"
                                    >
                                      <span className="font-mono font-semibold text-brand-text mr-1.5">
                                        {opt.key}.
                                      </span>
                                      {opt.text}
                                    </div>
                                  ))}
                                </div>
                              )}
                              <div className="space-y-1.5">
                                {normalizeMatchingSubQuestions(question).map(
                                  (sq, subIdx) => {
                                    const picked = (
                                      progress.lastSelected?.[subIdx] ?? ''
                                    )
                                      .trim()
                                      .toUpperCase();
                                    const isSubOk =
                                      picked && picked === sq.answer.toUpperCase();
                                    return (
                                      <div
                                        key={sq.id}
                                        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs sm:text-sm ${
                                          picked && !isSubOk
                                            ? 'bg-err-bg/60 border-err-border text-ink'
                                            : 'bg-elevated border-line-soft text-ink'
                                        }`}
                                      >
                                        <span>
                                          <span className="font-mono font-semibold text-brand-text mr-1">
                                            ({subIdx + 1})
                                          </span>
                                          {sq.stem}
                                        </span>
                                        <span className="font-mono text-xs shrink-0">
                                          {picked && !isSubOk && (
                                            <span className="text-err-text mr-2">
                                              错选 {picked}
                                            </span>
                                          )}
                                          <span className="font-semibold text-ok-text">
                                            正解 {sq.answer}
                                          </span>
                                        </span>
                                      </div>
                                    );
                                  }
                                )}
                              </div>
                            </div>
                          )}

                          {/* Answer Summary + Expand Toggle */}
                          <div className="pt-2.5 border-t border-line-soft flex items-center justify-between gap-3">
                            <div className="text-xs sm:text-sm min-w-0">
                              <span className="font-semibold text-ink-2">
                                正确答案：
                              </span>
                              <span className="font-semibold text-brand-text">
                                {question.answerSummary}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleExpand(question.id);
                              }}
                              aria-expanded={isExpanded}
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-ink-2 hover:text-ink hover:bg-subtle rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {isExpanded ? '收起解析' : '展开解析'}
                              {isExpanded ? (
                                <ChevronUp
                                  className="w-4 h-4"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ChevronDown
                                  className="w-4 h-4"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          </div>

                          {isExpanded && (
                            <div className="space-y-3">
                              <div className="p-3.5 sm:p-4 bg-elevated border border-line rounded-lg space-y-2 text-sm text-ink-2 leading-relaxed">
                                <p className="whitespace-pre-line">
                                  {question.explanation}
                                </p>
                                <p className="text-xs text-ink-3 pt-2 border-t border-line">
                                  <strong className="text-ink">核心考点：</strong>
                                  {question.keyPoint}
                                  {question.pitfall
                                    ? ` ｜ 易错提示：${question.pitfall}`
                                    : ''}
                                </p>
                              </div>
                              <QuestionNoteCard
                                bankId={bankId}
                                questionId={question.id}
                                variant="compact"
                                onShareNoteToChat={
                                  onShareNoteToChat
                                    ? (content) => onShareNoteToChat(question, content)
                                    : undefined
                                }
                              />
                            </div>
                          )}

                          {/* Action Bar */}
                          <div className="pt-2 border-t border-line-soft flex flex-wrap items-center gap-2">
                            {!focusMode && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onAskAiForWrong(question.id);
                                }}
                                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                <Sparkles
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                />
                                问 AI 精讲本题
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onJumpToQuestion(question.id, { forceFresh: true });
                              }}
                              className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 hover:text-ink bg-elevated hover:bg-subtle border border-line rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <RotateCcw
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                              单题重做
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleArchiveWrong(question.id, !isArchived);
                              }}
                              className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ink-2 hover:text-ink bg-elevated hover:bg-subtle border border-line rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              {isArchived ? (
                                <>
                                  <ArchiveRestore
                                    className="w-3.5 h-3.5"
                                    aria-hidden="true"
                                  />
                                  取消归档
                                </>
                              ) : (
                                <>
                                  <Archive
                                    className="w-3.5 h-3.5"
                                    aria-hidden="true"
                                  />
                                  归档
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveWrong(question.id);
                              }}
                              className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-ok-text bg-ok-bg/70 hover:bg-ok-bg border border-ok-border/70 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Check
                                className="w-3.5 h-3.5"
                                aria-hidden="true"
                              />
                              标为已掌握
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

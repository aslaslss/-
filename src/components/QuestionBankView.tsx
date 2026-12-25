import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderKanban,
  RotateCcw,
  Search,
  Sparkles,
  Stethoscope,
  StickyNote,
  ArrowUpRight,
} from 'lucide-react';
import type {
  AiProviderConfig,
  AiTargetedModalSeed,
  ChapterId,
  ChapterInfo,
  Question,
  QuestionBank,
  QuestionType,
  UserStudyState,
} from '../types/quiz';
import {
  filterQuestions,
  formatStemForDisplay,
  getQuestionTypeLabel,
  isMatchingQuestion,
  normalizeFillBlankAnswers,
  normalizeMatchingSubQuestions,
} from '../utils/quizLogic';
import { BankAuditModal } from './BankAuditModal';
import {
  loadBankRepairSnapshot,
  type RepairedQuestionSuggestion,
} from '../utils/questionRepair';
import {
  makeQuestionNoteKey,
  useQuestionNotesMap,
} from '../utils/questionNotesStore';
import { QuestionNoteCard } from './QuestionNoteCard';
import {
  loadQuestionBankViewFilters,
  saveQuestionBankViewFilters,
} from '../utils/storage';

interface QuestionBankViewProps {
  bank: QuestionBank;
  bankName: string;
  chapters: ChapterInfo[];
  allQuestions: Question[];
  studyState: UserStudyState;
  aiConfig: AiProviderConfig;
  initialAuditOpenNonce?: number;
  onConsumeAuditOpenNonce?: () => void;
  onJumpToQuestion: (questionId: string) => void;
  onToggleBookmark: (questionId: string) => void;
  onOpenBankManager: () => void;
  onOpenAiImport: () => void;
  onOpenExcelImport: () => void;
  onOpenAiSettings: () => void;
  onApplyBatchRepairs: (
    bankId: string,
    suggestionsById: Record<string, RepairedQuestionSuggestion>
  ) => void;
  onCloneBuiltinAndApply: (
    builtinBank: QuestionBank,
    suggestionsById: Record<string, RepairedQuestionSuggestion>
  ) => void;
  onUndoLastRepair: (bankId: string) => void;
  onOpenAiTargetedQuiz?: (seed?: AiTargetedModalSeed) => void;
}

export function QuestionBankView({
  bank,
  bankName,
  chapters,
  allQuestions,
  studyState,
  aiConfig,
  initialAuditOpenNonce = 0,
  onConsumeAuditOpenNonce,
  onJumpToQuestion,
  onToggleBookmark,
  onOpenBankManager,
  onOpenAiImport,
  onOpenExcelImport,
  onOpenAiSettings,
  onApplyBatchRepairs,
  onCloneBuiltinAndApply,
  onUndoLastRepair,
  onOpenAiTargetedQuiz,
}: QuestionBankViewProps) {
  const notesMap = useQuestionNotesMap();
  const validChapterIds = useMemo(
    () => new Set(chapters.map((ch) => ch.id)),
    [chapters]
  );
  const initialFilters = useMemo(
    () => loadQuestionBankViewFilters(bank.id, validChapterIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bank.id]
  );
  const [chapterFilter, setChapterFilter] = useState<ChapterId | 'all'>(
    initialFilters.chapterFilter
  );
  const [typeFilter, setTypeFilter] = useState<QuestionType | 'all'>(
    initialFilters.typeFilter
  );
  const [onlyBookmarked, setOnlyBookmarked] = useState(
    initialFilters.onlyBookmarked
  );
  const [query, setQuery] = useState('');
  const [showAllAnswers, setShowAllAnswers] = useState(
    initialFilters.showAllAnswers
  );
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [noteOpenIds, setNoteOpenIds] = useState<Record<string, boolean>>({});
  const [auditModalOpen, setAuditModalOpen] = useState(false);

  useEffect(() => {
    if (chapterFilter !== 'all' && !validChapterIds.has(chapterFilter)) {
      setChapterFilter('all');
    }
  }, [chapterFilter, validChapterIds]);

  useEffect(() => {
    saveQuestionBankViewFilters(bank.id, {
      showAllAnswers,
      onlyBookmarked,
      typeFilter,
      chapterFilter,
    });
  }, [bank.id, showAllAnswers, onlyBookmarked, typeFilter, chapterFilter]);

  useEffect(() => {
    if (initialAuditOpenNonce > 0) {
      setAuditModalOpen(true);
      onConsumeAuditOpenNonce?.();
    }
  }, [initialAuditOpenNonce, onConsumeAuditOpenNonce]);

  const repairSnapshot = useMemo(
    () => loadBankRepairSnapshot(bank.id),
    [bank.id, bank.updatedAt, auditModalOpen]
  );

  const filtered = useMemo(
    () =>
      filterQuestions(allQuestions, studyState, {
        chapterId: chapterFilter,
        type: typeFilter,
        query,
        onlyBookmarked,
      }),
    [allQuestions, studyState, chapterFilter, typeFilter, query, onlyBookmarked]
  );

  const groupedByChapter = useMemo(() => {
    return chapters
      .map((ch) => ({
        chapter: ch,
        questions: filtered.filter((q) => q.chapterId === ch.id),
      }))
      .filter((g) => g.questions.length > 0);
  }, [chapters, filtered]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3.5 pb-4 sm:pb-5 border-b border-line">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold text-ink break-words">
            {bankName} · 题库与标准答案
          </h1>
          <p className="text-xs sm:text-sm text-ink-3 mt-1 tabular-nums">
            共 {allQuestions.length} 道题目 · {chapters.length} 个章节，支持关键词搜索、收藏筛选与 AI 智能导题。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Group 1: View & Bank Management */}
          <button
            type="button"
            onClick={() => setShowAllAnswers((prev) => !prev)}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            {showAllAnswers ? (
              <>
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                隐藏答案
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                显示答案
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenBankManager}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <FolderKanban className="w-3.5 h-3.5" aria-hidden="true" />
            管理题库
          </button>

          <span
            aria-hidden="true"
            className="hidden sm:inline-block w-px h-5 bg-line mx-0.5"
          />

          {/* Group 2: AI Creation, Audit & Import */}
          <button
            type="button"
            onClick={() => setAuditModalOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-semibold text-ink bg-elevated border border-line hover:border-brand-border hover:bg-brand-soft/50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Stethoscope className="w-3.5 h-3.5 text-brand-text" aria-hidden="true" />
            AI 全库体检
          </button>

          {repairSnapshot && !bank.isBuiltin && (
            <button
              type="button"
              onClick={() => onUndoLastRepair(bank.id)}
              title={`撤销 ${new Date(repairSnapshot.savedAt).toLocaleString()} 的修复`}
              className="inline-flex items-center justify-center gap-1 h-9 px-2.5 text-xs font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              撤销上次批量修复
            </button>
          )}

          {onOpenAiTargetedQuiz && (
            <button
              type="button"
              onClick={() =>
                onOpenAiTargetedQuiz({
                  sourceMode: chapterFilter !== 'all' ? 'chapters' : 'both',
                  focusChapterId:
                    chapterFilter !== 'all' ? chapterFilter : undefined,
                })
              }
              className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-semibold text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              AI 靶向出题
            </button>
          )}

          <button
            type="button"
            onClick={onOpenExcelImport}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-semibold text-ink bg-elevated border border-line hover:border-brand-border hover:bg-brand-soft/50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-brand-text" aria-hidden="true" />
            📊 Excel/CSV 模板导题
          </button>

          <button
            type="button"
            onClick={onOpenAiImport}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            AI 智能导题
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col md:flex-row md:items-center gap-2.5 sm:gap-3">
        <div className="relative flex-1 md:max-w-md">
          <Search
            className="w-4 h-4 text-ink-3 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="bank-search-input" className="sr-only">
            搜索题目、选项或知识点
          </label>
          <input
            id="bank-search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索题干、考点关键词（如 机制、药物、鉴别、计算）"
            className="w-full h-10 pl-10 pr-4 text-sm text-ink placeholder:text-ink-3 bg-surface border border-line rounded-lg focus:outline-none focus:border-brand"
          />
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
          <label htmlFor="bank-chapter-select" className="sr-only">
            按章节筛选
          </label>
          <select
            id="bank-chapter-select"
            value={chapterFilter}
            onChange={(e) =>
              setChapterFilter(e.target.value as ChapterId | 'all')
            }
            className="h-10 px-2.5 sm:px-3 text-xs sm:text-sm font-medium text-ink bg-surface border border-line rounded-lg focus:outline-none focus:border-brand cursor-pointer min-w-0"
          >
            <option value="all">全部章节</option>
            {chapters.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.title}
              </option>
            ))}
          </select>

          <label htmlFor="bank-type-select" className="sr-only">
            按题型筛选
          </label>
          <select
            id="bank-type-select"
            value={typeFilter}
            onChange={(e) =>
              setTypeFilter(e.target.value as QuestionType | 'all')
            }
            className="h-10 px-2.5 sm:px-3 text-xs sm:text-sm font-medium text-ink bg-surface border border-line rounded-lg focus:outline-none focus:border-brand cursor-pointer min-w-0"
          >
            <option value="all">全部题型</option>
            <option value="single">单选题</option>
            <option value="multiple">多选题</option>
            <option value="matching">配伍题</option>
            <option value="fill_blank">填空题</option>
            <option value="term">名词解释</option>
            <option value="short">简答题</option>
            <option value="case">综合计算</option>
          </select>

          <button
            type="button"
            onClick={() => setOnlyBookmarked((v) => !v)}
            aria-pressed={onlyBookmarked}
            className={`col-span-2 sm:col-span-1 h-10 px-3.5 text-xs sm:text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center justify-center gap-1.5 ${
              onlyBookmarked
                ? 'bg-star-bg border-star-border text-star-text'
                : 'bg-surface border-line text-ink-2 hover:bg-subtle'
            }`}
          >
            <Bookmark
              className={`w-4 h-4 ${onlyBookmarked ? 'fill-current' : ''}`}
              aria-hidden="true"
            />
            只看收藏（{studyState.bookmarks.length}）
          </button>
        </div>
      </div>

      {/* Results Count */}
      <p className="text-xs text-ink-3 tabular-nums">
        共匹配 {filtered.length} / {allQuestions.length} 道题目
      </p>

      {groupedByChapter.length === 0 ? (
        <div className="bg-surface border border-line rounded-xl p-10 sm:p-12 text-center space-y-3">
          <p className="text-base font-medium text-ink">
            未找到符合条件的题目
          </p>
          <button
            type="button"
            onClick={() => {
              setChapterFilter('all');
              setTypeFilter('all');
              setOnlyBookmarked(false);
              setQuery('');
            }}
            className="px-4 py-2 text-sm font-medium text-brand-text bg-brand-soft hover:opacity-90 rounded-lg transition-opacity cursor-pointer"
          >
            清空筛选条件
          </button>
        </div>
      ) : (
        <div className="space-y-8 sm:space-y-10">
          {groupedByChapter.map(({ chapter, questions }) => (
            <section key={chapter.id} className="space-y-3.5 sm:space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-line">
                <h2 className="text-base sm:text-lg font-bold text-ink">
                  {chapter.title}
                </h2>
                <span className="text-xs text-ink-3 tabular-nums">
                  {questions.length} 题 · {chapter.sourceFile}
                </span>
              </div>

              <div className="space-y-3.5 sm:space-y-4">
                {questions.map((q) => {
                  const prog = studyState.progressById[q.id];
                  const isStarred = studyState.bookmarks.includes(q.id);
                  const isAnswerVisible =
                    showAllAnswers || Boolean(revealedIds[q.id]);
                  const hasNote = Boolean(
                    notesMap[makeQuestionNoteKey(bank.id, q.id)]
                  );
                  const isNoteVisible =
                    isAnswerVisible || Boolean(noteOpenIds[q.id]);

                  return (
                    <article
                      key={q.id}
                      className="bg-surface border border-line rounded-xl p-4 sm:p-6 space-y-3.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-ink-3 tabular-nums">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-mono font-semibold text-ink-2">
                            #{String(q.order).padStart(2, '0')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{getQuestionTypeLabel(q.type)}</span>
                          {q.sourceSlide && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{q.sourceSlide}</span>
                            </>
                          )}
                          {prog && prog.attempts > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  prog.inWrongBook
                                    ? 'text-err-text font-medium'
                                    : 'text-ok-text font-medium'
                                }
                              >
                                {prog.inWrongBook ? '错题本中' : '已掌握'}
                              </span>
                            </>
                          )}
                          {hasNote && (
                            <button
                              type="button"
                              onClick={() =>
                                setNoteOpenIds((prev) => ({
                                  ...prev,
                                  [q.id]: !prev[q.id],
                                }))
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-brand-text bg-brand-soft/75 border border-brand-border/75 rounded-md hover:bg-brand-soft transition-colors cursor-pointer"
                            >
                              <StickyNote className="w-3 h-3" aria-hidden="true" />
                              有笔记
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onToggleBookmark(q.id)}
                            aria-label={
                              isStarred
                                ? `取消收藏第${q.order}题`
                                : `收藏第${q.order}题`
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                              isStarred
                                ? 'text-star-text bg-star-bg'
                                : 'text-ink-2 hover:bg-subtle'
                            }`}
                          >
                            <Bookmark
                              className={`w-3.5 h-3.5 ${isStarred ? 'fill-current' : ''}`}
                              aria-hidden="true"
                            />
                            {isStarred ? '已藏' : '收藏'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onJumpToQuestion(q.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-brand-text bg-brand-soft/60 hover:bg-brand-soft rounded-md transition-colors cursor-pointer"
                          >
                            去练习
                            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <h3 className="text-base font-semibold text-ink leading-relaxed whitespace-pre-line break-words [text-wrap:normal]">
                        {formatStemForDisplay(q.stem, q.type)}
                      </h3>

                      {!isMatchingQuestion(q.type) && q.options && (
                        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-sm text-ink-2 pt-1">
                          {q.options.map((opt) => {
                            const highlight =
                              isAnswerVisible &&
                              q.correctAnswers.includes(opt.key);
                            return (
                              <li
                                key={opt.key}
                                className={
                                  highlight
                                    ? 'font-semibold text-ok-text'
                                    : ''
                                }
                              >
                                <span className="font-mono mr-1.5">
                                  {opt.key}.
                                </span>
                                {opt.text}
                                {highlight && (
                                  <span className="ml-1.5 text-xs text-ok-text">
                                    （正确）
                                  </span>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      {isMatchingQuestion(q.type) && (
                        <div className="space-y-2.5 pt-1">
                          {q.options && q.options.length > 0 && (
                            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-sm text-ink-2">
                              {q.options.map((opt) => (
                                <li
                                  key={opt.key}
                                  className="px-2.5 py-1.5 rounded-lg bg-elevated border border-line-soft"
                                >
                                  <span className="font-mono font-semibold text-brand-text mr-1.5">
                                    {opt.key}.
                                  </span>
                                  {opt.text}
                                </li>
                              ))}
                            </ul>
                          )}
                          <ol className="space-y-1.5 text-sm text-ink">
                            {normalizeMatchingSubQuestions(q).map(
                              (sq, subIdx) => (
                                <li
                                  key={sq.id}
                                  className="flex items-start justify-between gap-2 px-3 py-1.5 rounded-lg bg-elevated/60 border border-line-soft"
                                >
                                  <span>
                                    <span className="font-mono font-semibold text-brand-text mr-1.5">
                                      ({subIdx + 1})
                                    </span>
                                    {sq.stem}
                                  </span>
                                  {isAnswerVisible && (
                                    <span className="font-mono font-semibold text-ok-text text-xs shrink-0">
                                      答案：{sq.answer}
                                    </span>
                                  )}
                                </li>
                              )
                            )}
                          </ol>
                        </div>
                      )}

                      {!isAnswerVisible ? (
                        <div className="pt-2">
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedIds((prev) => ({
                                ...prev,
                                [q.id]: true,
                              }))
                            }
                            className="text-xs font-medium text-brand-text hover:underline underline-offset-4 cursor-pointer"
                          >
                            查看本题答案与解析
                          </button>
                        </div>
                      ) : (
                        <div className="mt-2 p-4 bg-elevated border border-line rounded-lg space-y-2 text-sm leading-relaxed">
                          <div>
                            <span className="font-semibold text-ink">
                              标准答案：
                            </span>
                            <span className="font-semibold text-brand-text">
                              {q.answerSummary}
                            </span>
                          </div>
                          {q.type === 'fill_blank' && (
                            <div className="flex flex-wrap gap-1.5 pt-0.5">
                              {normalizeFillBlankAnswers(q).map(
                                (accepted, blankIdx) => (
                                  <span
                                    key={blankIdx}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 text-xs bg-surface border border-line rounded-md text-ink-2"
                                  >
                                    <span className="font-mono text-ink-3">
                                      空{blankIdx + 1}:
                                    </span>
                                    <span className="font-medium text-brand-text">
                                      {accepted.join(' / ')}
                                    </span>
                                  </span>
                                )
                              )}
                            </div>
                          )}
                          <p className="text-ink-2 whitespace-pre-line">
                            <span className="font-semibold text-ink">
                              解析：
                            </span>
                            {q.explanation}
                          </p>
                          <p className="text-xs text-ink-3 pt-1">
                            核心考点：{q.keyPoint}
                          </p>
                        </div>
                      )}

                      {isNoteVisible && (
                        <QuestionNoteCard
                          bankId={bank.id}
                          questionId={q.id}
                          variant="compact"
                        />
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <BankAuditModal
        open={auditModalOpen}
        bank={bank}
        aiConfig={aiConfig}
        onClose={() => setAuditModalOpen(false)}
        onOpenAiSettings={onOpenAiSettings}
        onApplyBatchRepairs={onApplyBatchRepairs}
        onCloneBuiltinAndApply={onCloneBuiltinAndApply}
        onUndoLastRepair={onUndoLastRepair}
      />
    </div>
  );
}

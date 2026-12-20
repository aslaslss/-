import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  BarChart3,
  BookHeart,
  Download,
  Sparkles,
  Trash2,
  Trophy,
} from 'lucide-react';
import type {
  AiProviderConfig,
  AiTargetedModalSeed,
  ChapterId,
  ChapterInfo,
  Question,
  UiTheme,
  UserStudyState,
} from '../types/quiz';
import type {
  CompanionStoreState,
  SavedTheaterRecord,
} from '../types/companion';
import {
  computeChapterStats,
  computeOverallStats,
  formatDuration,
} from '../utils/quizLogic';
import { AchievementsPanel } from './AchievementsPanel';
import { BondMemoirPanel } from './BondMemoirPanel';
import { StudyTrendChart } from './StudyTrendChart';
import { KnowledgeHeatmapPanel } from './KnowledgeHeatmapPanel';
import { ACHIEVEMENTS } from '../utils/achievements';
import { useTimeCapsuleStatus } from '../utils/timeCapsuleBackup';

export type ProgressSubTab = 'stats' | 'achievements' | 'memoir';

interface ProgressViewProps {
  chapters: ChapterInfo[];
  allQuestions: Question[];
  studyState: UserStudyState;
  activeBankName: string;
  aiConfig: AiProviderConfig;
  theme: UiTheme;
  focusMode?: boolean;
  companionStore: CompanionStoreState;
  equippedTitle: string;
  isGoldTitle: boolean;
  initialSubTab?: ProgressSubTab;
  subTabNonce?: number;
  onEquipTitle: (title: string) => void;
  onSelectCharacter: (charId: string) => void;
  onUpdateNicknameForChar: (charId: string, nickname: string) => void;
  onSaveTheaterRecord: (charId: string, record: SavedTheaterRecord) => void;
  onDeleteTheaterRecord: (charId: string, recordId: string) => void;
  onUpdateOathMessage: (charId: string, message: string) => void;
  onOpenCharacterManager: () => void;
  onPracticeChapter: (chapterId: ChapterId) => void;
  onRedrillModule: (payload: {
    title: string;
    subtitle: string;
    questionIds: string[];
  }) => void;
  onOpenAiTargetedQuiz?: (seed?: AiTargetedModalSeed) => void;
  onStartExam: () => void;
  onResetProgress: () => void;
  onOpenTimeCapsule?: () => void;
}

export function ProgressView({
  chapters,
  allQuestions,
  studyState,
  activeBankName,
  aiConfig,
  theme,
  focusMode = false,
  companionStore,
  equippedTitle,
  isGoldTitle,
  initialSubTab = 'stats',
  subTabNonce = 0,
  onEquipTitle,
  onSelectCharacter,
  onUpdateNicknameForChar,
  onSaveTheaterRecord,
  onDeleteTheaterRecord,
  onUpdateOathMessage,
  onOpenCharacterManager,
  onPracticeChapter,
  onRedrillModule,
  onOpenAiTargetedQuiz,
  onStartExam,
  onResetProgress,
  onOpenTimeCapsule,
}: ProgressViewProps) {
  const { isOverdue: isBackupOverdue } = useTimeCapsuleStatus();
  const [subTab, setSubTab] = useState<ProgressSubTab>(
    focusMode ? 'stats' : initialSubTab
  );
  const [confirmingReset, setConfirmingReset] = useState(false);

  useEffect(() => {
    if (focusMode) {
      setSubTab('stats');
      return;
    }
    if (subTabNonce > 0) {
      setSubTab(initialSubTab);
    }
  }, [focusMode, initialSubTab, subTabNonce]);

  const overall = useMemo(
    () => computeOverallStats(allQuestions, studyState),
    [allQuestions, studyState]
  );

  const chapterStats = useMemo(
    () => computeChapterStats(chapters, allQuestions, studyState),
    [chapters, allQuestions, studyState]
  );

  const unlockedCount = Object.keys(
    companionStore.unlockedAchievements ?? {}
  ).length;

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      summary: overall,
      studyState,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `医学刷题进度_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header + Compact 3-SubTab Switcher */}
      <div className="space-y-4 pb-5 border-b border-line">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-ink">
                {focusMode ? '学习进度' : '学习进度与荣誉档案'}
              </h1>
              {!focusMode &&
                equippedTitle &&
                (isGoldTitle ? (
                  <span className="gold-title-frame">
                    <span className="gold-title-inner">
                      <Trophy className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{equippedTitle}</span>
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold text-star-text bg-star-bg border border-line rounded-full">
                    <Award className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {equippedTitle}
                  </span>
                ))}
            </div>
            <p className="text-sm text-ink-3">
              {focusMode
                ? '所有练习记录与模拟测验成绩均实时保存在本地浏览器中。'
                : '所有练习记录、荣誉成就与各角色独立羁绊档案均实时保存在本地浏览器中。'}
            </p>
          </div>

          {subTab === 'stats' && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onOpenAiTargetedQuiz && (
                <button
                  type="button"
                  onClick={() => onOpenAiTargetedQuiz({ sourceMode: 'wrong_weak' })}
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  AI 靶向出题
                </button>
              )}

              {onOpenTimeCapsule && (
                <button
                  type="button"
                  onClick={onOpenTimeCapsule}
                  title={
                    isBackupOverdue
                      ? '全站时光胶囊：距上次备份已超过 14 天，建议导出一次全站备份'
                      : '全站时光胶囊：导出轻量 JSON / 含图 ZIP 或从备份恢复'
                  }
                  className="relative inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-ink-2 bg-surface border border-line hover:border-brand-border hover:bg-subtle rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <span>📦 全站备份与恢复</span>
                  {isBackupOverdue && (
                    <span
                      aria-label="超过14天未备份提醒"
                      className="w-2 h-2 rounded-full bg-brand shrink-0"
                    />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                导出记录
              </button>

              {!confirmingReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmingReset(true)}
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-err-text bg-surface border border-err-border hover:bg-err-bg rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  重置进度
                </button>
              ) : (
                <div className="flex items-center gap-2 h-9 bg-err-bg border border-err-border rounded-lg px-3">
                  <span className="text-xs font-medium text-err-text whitespace-nowrap">
                    清空记录？
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onResetProgress();
                      setConfirmingReset(false);
                    }}
                    className="h-6 px-2 text-xs font-semibold text-white bg-err-solid hover:opacity-90 rounded-md cursor-pointer"
                  >
                    确认
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingReset(false)}
                    className="h-6 px-2 text-xs font-medium text-ink-2 hover:text-ink cursor-pointer"
                  >
                    取消
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sub-Tabs: 学习数据 | 荣誉成就与称号 | 羁绊回忆录 */}
        {!focusMode && (
          <div
            role="tablist"
            aria-label="学习进度子栏目"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-subtle rounded-xl"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'stats'}
              onClick={() => setSubTab('stats')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'stats'
                  ? 'bg-surface text-brand-text shadow-xs font-semibold'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
              学习数据
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'achievements'}
              onClick={() => setSubTab('achievements')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'achievements'
                  ? 'bg-surface text-brand-text shadow-xs font-semibold'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" aria-hidden="true" />
              荣誉成就与称号
              <span className="font-mono text-[11px] opacity-80 tabular-nums">
                {unlockedCount}/{ACHIEVEMENTS.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === 'memoir'}
              onClick={() => setSubTab('memoir')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                subTab === 'memoir'
                  ? 'bg-surface text-brand-text shadow-xs font-semibold'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              <BookHeart className="w-3.5 h-3.5" aria-hidden="true" />
              羁绊回忆录
            </button>
          </div>
        )}
      </div>

      {subTab === 'achievements' ? (
        <AchievementsPanel
          companionStore={companionStore}
          equippedTitle={equippedTitle}
          isGoldTitle={isGoldTitle}
          onEquipTitle={onEquipTitle}
        />
      ) : subTab === 'memoir' ? (
        <BondMemoirPanel
          companionStore={companionStore}
          activeBankName={activeBankName}
          aiConfig={aiConfig}
          theme={theme}
          equippedTitle={equippedTitle}
          onSelectCharacter={onSelectCharacter}
          onUpdateNicknameForChar={onUpdateNicknameForChar}
          onSaveTheaterRecord={onSaveTheaterRecord}
          onDeleteTheaterRecord={onDeleteTheaterRecord}
          onUpdateOathMessage={onUpdateOathMessage}
          onOpenCharacterManager={onOpenCharacterManager}
        />
      ) : (
        <div className="space-y-8">
      {/* 4-Column Overall KPI Strip */}
      <section aria-label="总体学习指标" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-surface border border-line rounded-xl p-5">
          <p className="text-xs text-ink-3">已练习题数</p>
          <p className="text-2xl font-bold text-ink mt-2 font-mono tabular-nums">
            {overall.practicedCount}
            <span className="text-sm font-normal text-ink-3">
              {' '}
              / {overall.totalQuestions}
            </span>
          </p>
          <p className="text-xs text-ink-3 mt-1 tabular-nums">
            完成度 {overall.completionRate}%
          </p>
        </div>

        <div className="bg-surface border border-line rounded-xl p-5">
          <p className="text-xs text-ink-3">累计作答正确率</p>
          <p className="text-2xl font-bold text-brand-text mt-2 font-mono tabular-nums">
            {overall.accuracy}%
          </p>
          <p className="text-xs text-ink-3 mt-1 tabular-nums">
            总作答 {overall.totalAttempts} 次
          </p>
        </div>

        <div className="bg-surface border border-line rounded-xl p-5">
          <p className="text-xs text-ink-3">待攻克错题</p>
          <p
            className={`text-2xl font-bold mt-2 font-mono tabular-nums ${
              overall.wrongActiveCount > 0 ? 'text-err-text' : 'text-ink'
            }`}
          >
            {overall.wrongActiveCount}
          </p>
          <p className="text-xs text-ink-3 mt-1 tabular-nums">
            已掌握 {overall.masteredCount} 题
          </p>
        </div>

        <div className="bg-surface border border-line rounded-xl p-5">
          <p className="text-xs text-ink-3">收藏重点题</p>
          <p
            className={`text-2xl font-bold mt-2 font-mono tabular-nums ${
              overall.bookmarkCount > 0 ? 'text-star-text' : 'text-ink'
            }`}
          >
            {overall.bookmarkCount}
          </p>
          <p className="text-xs text-ink-3 mt-1 tabular-nums">
            已完成测验 {studyState.examHistory.length} 次
          </p>
        </div>
      </section>

      {/* Dual Recharts Heatmaps: Wrong-Topic Heatmap + Knowledge-Point Mastery & Top 3 Weak Modules */}
      <KnowledgeHeatmapPanel
        chapters={chapters}
        allQuestions={allQuestions}
        studyState={studyState}
        theme={theme}
        onRedrillModule={onRedrillModule}
        onOpenAiTargetedQuiz={onOpenAiTargetedQuiz}
      />

      {/* Daily Accuracy & Streak Recharts Trend + Ebbinghaus Review Windows */}
      <StudyTrendChart
        studyState={studyState}
        onStartPractice={
          chapters[0] ? () => onPracticeChapter(chapters[0].id) : undefined
        }
      />

      {/* Chapter Breakdown */}
      <section aria-label="分章节掌握进度" className="bg-surface border border-line rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-line flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink">各章节掌握情况</h2>
          <span className="text-xs text-ink-3">按课程章节统计</span>
        </div>

        <div className="divide-y divide-line-soft">
          {chapterStats.map((stat) => (
            <div
              key={stat.chapter.id}
              className="px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-ink">
                    {stat.chapter.title}
                  </h3>
                  <div className="flex items-center gap-3 text-xs text-ink-3 tabular-nums">
                    <span>
                      已练 {stat.practiced}/{stat.total}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>正确率 {stat.accuracy}%</span>
                    {stat.wrongActive > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-err-text font-medium">
                          错题 {stat.wrongActive}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="h-2 bg-subtle rounded-full overflow-hidden">
                  <div
                    className="h-full bg-brand rounded-full transition-all duration-300"
                    style={{ width: `${stat.completionRate}%` }}
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => onPracticeChapter(stat.chapter.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-brand-text bg-brand-soft hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap shrink-0 cursor-pointer self-start md:self-center"
              >
                专项练习
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Mock Exam History */}
      <section aria-label="模拟测验历史记录" className="bg-surface border border-line rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-line flex items-center justify-between">
          <h2 className="text-base font-semibold text-ink">模拟测验记录</h2>
          <button
            type="button"
            onClick={onStartExam}
            className="text-xs font-medium text-brand-text hover:underline cursor-pointer"
          >
            新建测验
          </button>
        </div>

        {studyState.examHistory.length === 0 ? (
          <div className="px-6 py-10 text-center space-y-3">
            <p className="text-sm text-ink-3">
              尚未完成任何模拟测验。点击右上角“模拟测验”即可进行限时自测并生成成绩报告。
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-elevated text-xs text-ink-3 border-b border-line">
                <tr>
                  <th className="px-6 py-3 font-medium">测验名称</th>
                  <th className="px-6 py-3 font-medium">答对 / 总题数</th>
                  <th className="px-6 py-3 font-medium">正确率</th>
                  <th className="px-6 py-3 font-medium">用时</th>
                  <th className="px-6 py-3 font-medium">完成时间</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft tabular-nums">
                {studyState.examHistory.map((rec) => (
                  <tr key={rec.id}>
                    <td className="px-6 py-3.5 font-medium text-ink">
                      {rec.title}
                    </td>
                    <td className="px-6 py-3.5 font-mono text-ink-2">
                      {rec.correctQuestions} / {rec.totalQuestions}
                    </td>
                    <td className="px-6 py-3.5 font-mono font-semibold text-brand-text">
                      {rec.accuracy}%
                    </td>
                    <td className="px-6 py-3.5 font-mono text-ink-3">
                      {formatDuration(rec.durationSec)}
                    </td>
                    <td className="px-6 py-3.5 text-xs text-ink-3">
                      {new Date(rec.createdAt).toLocaleString('zh-CN', {
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
        </div>
      )}
    </div>
  );
}

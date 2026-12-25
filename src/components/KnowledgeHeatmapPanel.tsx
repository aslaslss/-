import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  Flame,
  Grid2x2,
  Play,
  Sparkles,
  Target,
} from 'lucide-react';
import type {
  AiTargetedModalSeed,
  ChapterInfo,
  Question,
  UiTheme,
  UserStudyState,
} from '../types/quiz';
import {
  computeKnowledgeModuleMastery,
  computeWrongTopicHeatmap,
  type KnowledgeMasteryTier,
  type KnowledgeModuleMasteryItem,
  type WrongTopicHeatmapItem,
  type WrongTopicHeatmapRange,
} from '../utils/quizLogic';
import {
  loadHeatmapWrongRange,
  saveHeatmapWrongRange,
} from '../utils/storage';

interface KnowledgeHeatmapPanelProps {
  chapters: ChapterInfo[];
  allQuestions: Question[];
  studyState: UserStudyState;
  theme: UiTheme;
  onRedrillModule: (payload: {
    title: string;
    subtitle: string;
    questionIds: string[];
  }) => void;
  onOpenAiTargetedQuiz?: (seed?: AiTargetedModalSeed) => void;
}

const DARK_THEMES = new Set<UiTheme>(['kuromi', 'midnight']);

function formatLastWrongTime(ts: number): string {
  if (!ts) return '历史记录';
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const d = new Date(ts);
  if (ts >= startOfToday) {
    return `今日 ${String(d.getHours()).padStart(2, '0')}:${String(
      d.getMinutes()
    ).padStart(2, '0')}`;
  }
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(
    d.getHours()
  ).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

interface WrongBarTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: WrongTopicHeatmapItem }>;
}

function WrongTopicTooltip({ active, payload }: WrongBarTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="bg-surface border border-line rounded-xl shadow-lg px-3.5 py-2.5 text-xs space-y-1.5 max-w-[260px]">
      <p className="font-semibold text-ink leading-snug">{item.topic}</p>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] tabular-nums">
        <span className="text-ink-3">累计出错：</span>
        <span className="font-semibold text-err-text text-right">
          {item.wrongAttempts} 次
        </span>
        <span className="text-ink-3">涉及错题：</span>
        <span className="font-semibold text-ink text-right">
          {item.questionCount} 题
        </span>
        <span className="text-ink-3">最后出错：</span>
        <span className="font-medium text-ink-2 text-right">
          {formatLastWrongTime(item.lastWrongAt)}
        </span>
      </div>
      {item.typeBreakdown.length > 0 && (
        <div className="pt-1 border-t border-line-soft text-[11px] text-ink-2">
          题型：
          {item.typeBreakdown.map((t) => `${t.label}×${t.count}`).join(' / ')}
        </div>
      )}
    </div>
  );
}

interface TierDistPoint {
  tier: KnowledgeMasteryTier;
  label: string;
  count: number;
  fill: string;
}

interface MasteryDistTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: TierDistPoint }>;
}

function MasteryDistTooltip({ active, payload }: MasteryDistTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="bg-surface border border-line rounded-lg shadow-lg px-3 py-2 text-xs tabular-nums">
      <p className="font-semibold text-ink">{item.label}</p>
      <p className="text-ink-2 mt-0.5">共 {item.count} 个知识模块</p>
    </div>
  );
}

export function KnowledgeHeatmapPanel({
  chapters,
  allQuestions,
  studyState,
  theme,
  onRedrillModule,
  onOpenAiTargetedQuiz,
}: KnowledgeHeatmapPanelProps) {
  const [wrongRange, setWrongRange] = useState<WrongTopicHeatmapRange>(() =>
    loadHeatmapWrongRange()
  );
  const [selectedWrongTopic, setSelectedWrongTopic] = useState<string | null>(
    null
  );

  useEffect(() => {
    saveHeatmapWrongRange(wrongRange);
  }, [wrongRange]);

  const isDark = DARK_THEMES.has(theme);

  const wrongHeatmap = useMemo(
    () => computeWrongTopicHeatmap(allQuestions, studyState, wrongRange),
    [allQuestions, studyState, wrongRange]
  );

  const masteryOverview = useMemo(
    () => computeKnowledgeModuleMastery(chapters, allQuestions, studyState),
    [chapters, allQuestions, studyState]
  );

  // Heat colors tuned for crisp contrast in both light and dark themes
  const heatBarColors: Record<1 | 2 | 3 | 4, string> = isDark
    ? {
        1: '#f59e0b',
        2: '#fb923c',
        3: '#f87171',
        4: '#ef4444',
      }
    : {
        1: '#f59e0b',
        2: '#ea580c',
        3: '#dc2626',
        4: '#991b1b',
      };

  const tierChartColors: Record<KnowledgeMasteryTier, string> = isDark
    ? {
        unpracticed: '#64748b',
        weak: '#f87171',
        consolidating: '#fbbf24',
        mastered: '#34d399',
      }
    : {
        unpracticed: '#94a3b8',
        weak: '#dc2626',
        consolidating: '#d97706',
        mastered: '#059669',
      };

  const tileStyleByTier = (tier: KnowledgeMasteryTier): string => {
    switch (tier) {
      case 'weak':
        return isDark
          ? 'bg-red-950/55 border-red-500/50 hover:border-red-400 text-red-100'
          : 'bg-red-50 border-red-300/90 hover:border-red-500 text-red-950';
      case 'consolidating':
        return isDark
          ? 'bg-amber-950/50 border-amber-500/45 hover:border-amber-400 text-amber-100'
          : 'bg-amber-50 border-amber-300/90 hover:border-amber-500 text-amber-950';
      case 'mastered':
        return isDark
          ? 'bg-emerald-950/50 border-emerald-500/45 hover:border-emerald-400 text-emerald-100'
          : 'bg-emerald-50 border-emerald-300/90 hover:border-emerald-500 text-emerald-950';
      default:
        return 'bg-elevated border-line hover:border-brand-border text-ink-2';
    }
  };

  const tierBadgeLabel = (tier: KnowledgeMasteryTier): string => {
    switch (tier) {
      case 'weak':
        return '薄弱红区';
      case 'consolidating':
        return '待巩固';
      case 'mastered':
        return '已掌握';
      default:
        return '未练习';
    }
  };

  const activeWrongDetail = useMemo<WrongTopicHeatmapItem | null>(() => {
    if (wrongHeatmap.items.length === 0) return null;
    if (selectedWrongTopic) {
      const found = wrongHeatmap.items.find(
        (item) => item.topic === selectedWrongTopic
      );
      if (found) return found;
    }
    return wrongHeatmap.items[0] ?? null;
  }, [wrongHeatmap.items, selectedWrongTopic]);

  const masteryDistributionData = useMemo<TierDistPoint[]>(
    () => [
      {
        tier: 'weak',
        label: '薄弱红区',
        count: masteryOverview.distribution.weak,
        fill: tierChartColors.weak,
      },
      {
        tier: 'consolidating',
        label: '待巩固',
        count: masteryOverview.distribution.consolidating,
        fill: tierChartColors.consolidating,
      },
      {
        tier: 'mastered',
        label: '已掌握',
        count: masteryOverview.distribution.mastered,
        fill: tierChartColors.mastered,
      },
      {
        tier: 'unpracticed',
        label: '未练习',
        count: masteryOverview.distribution.unpracticed,
        fill: tierChartColors.unpracticed,
      },
    ],
    [masteryOverview.distribution, tierChartColors]
  );

  const wrongChartHeight = Math.max(
    190,
    Math.min(340, wrongHeatmap.items.length * 36 + 34)
  );

  const handleLaunchModuleRedrill = (mod: KnowledgeModuleMasteryItem) => {
    onRedrillModule({
      title: mod.label,
      subtitle:
        mod.activeWrongCount > 0
          ? `薄弱专项 · 优先攻克 ${mod.activeWrongCount} 道错题及未掌握题（共 ${mod.weakQuestionIds.length} 题）`
          : `知识模块专项重练（共 ${mod.weakQuestionIds.length} 题）`,
      questionIds: mod.weakQuestionIds,
    });
  };

  return (
    <div className="space-y-6">
      {/* Card A: Today's High-Frequency Wrong-Topic Heatmap */}
      <section
        aria-label="今日高频错题考点热力图"
        className="bg-surface border border-line rounded-xl overflow-hidden"
      >
        <div className="px-5 sm:px-6 py-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Flame
                className="w-4 h-4 text-err-text shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-base font-semibold text-ink">
                {wrongRange === 'today'
                  ? '今日高频错题考点热力图'
                  : wrongRange === '7d'
                  ? '近 7 日高频错题考点热力图'
                  : '全题库高频错题考点热力图'}
              </h2>
            </div>
            <p className="text-xs text-ink-3 mt-1 tabular-nums">
              基于当前题库 {allQuestions.length} 道题目动态统计，色阶越深代表出错频次与复发权重越高
            </p>
          </div>

          {/* Symmetric Range Switcher */}
          <div
            role="group"
            aria-label="错题热力图时间范围"
            className="inline-flex items-center gap-1 p-1 bg-subtle rounded-lg shrink-0 self-start sm:self-center"
          >
            {(
              [
                { id: 'today', label: '今日' },
                { id: '7d', label: '近 7 日' },
                { id: 'all', label: '全部错题' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setWrongRange(opt.id);
                  setSelectedWrongTopic(null);
                }}
                className={`h-7 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                  wrongRange === opt.id
                    ? 'bg-surface text-brand-text shadow-xs font-semibold'
                    : 'text-ink-2 hover:text-ink'
                }`}
              >
                {opt.label}
                <span className="ml-1 text-[11px] opacity-75">
                  ({wrongHeatmap.countsByRange[opt.id]})
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 sm:p-6">
          {wrongHeatmap.items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line bg-elevated/60 px-5 py-8 text-center space-y-3">
              <p className="text-sm font-semibold text-ink">
                {wrongRange === 'today'
                  ? '今日暂无错题记录，状态很稳！'
                  : wrongRange === '7d'
                  ? '近 7 日暂无错题记录'
                  : '当前题库暂无错题记录'}
              </p>
              <p className="text-xs text-ink-3 max-w-md mx-auto">
                {wrongRange === 'today' &&
                (wrongHeatmap.countsByRange['7d'] > 0 ||
                  wrongHeatmap.countsByRange.all > 0)
                  ? '可一键切换查看近 7 日或全部历史错题热点分布，提前查漏补缺。'
                  : '开始刷题或模拟测验后，系统会自动汇总高频失分考点并生成热度分布。'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {wrongRange === 'today' &&
                  wrongHeatmap.countsByRange['7d'] > 0 && (
                    <button
                      type="button"
                      onClick={() => setWrongRange('7d')}
                      className="h-8 px-3.5 text-xs font-semibold text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg transition-opacity cursor-pointer"
                    >
                      查看近 7 日错题（{wrongHeatmap.countsByRange['7d']}题）
                    </button>
                  )}
                {wrongRange !== 'all' &&
                  wrongHeatmap.countsByRange.all > 0 && (
                    <button
                      type="button"
                      onClick={() => setWrongRange('all')}
                      className="h-8 px-3.5 text-xs font-medium text-ink-2 bg-surface border border-line hover:bg-subtle rounded-lg transition-colors cursor-pointer"
                    >
                      查看全部错题（{wrongHeatmap.countsByRange.all}题）
                    </button>
                  )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Heat Legend Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-3">
                <span>点击任意考点柱条可查看题型分布并直达专项重练</span>
                <div className="inline-flex items-center gap-2">
                  <span>低热</span>
                  <div className="inline-flex items-center gap-1">
                    {([1, 2, 3, 4] as const).map((lvl) => (
                      <span
                        key={lvl}
                        className="w-4 h-2.5 rounded-xs inline-block"
                        style={{ backgroundColor: heatBarColors[lvl] }}
                      />
                    ))}
                  </div>
                  <span>高危</span>
                </div>
              </div>

              {/* Recharts Heat-Scale Horizontal Bar Chart */}
              <div className="w-full" style={{ height: wrongChartHeight }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={wrongHeatmap.items}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                    barCategoryGap="22%"
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      horizontal={false}
                      stroke="var(--color-line-soft)"
                    />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fill: 'var(--color-ink-3)', fontSize: 11 }}
                      axisLine={{ stroke: 'var(--color-line)' }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="shortTopic"
                      width={118}
                      tick={{ fill: 'var(--color-ink-2)', fontSize: 11.5 }}
                      axisLine={{ stroke: 'var(--color-line)' }}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--color-subtle)', opacity: 0.55 }}
                      content={<WrongTopicTooltip />}
                    />
                    <Bar
                      dataKey="wrongAttempts"
                      name="累计出错次数"
                      radius={[0, 6, 6, 0]}
                      maxBarSize={22}
                      onClick={(barData) => {
                        const topic = (barData as { topic?: string })?.topic;
                        if (topic) setSelectedWrongTopic(topic);
                      }}
                      className="cursor-pointer"
                    >
                      {wrongHeatmap.items.map((entry) => (
                        <Cell
                          key={entry.topic}
                          fill={heatBarColors[entry.heatLevel]}
                          fillOpacity={
                            activeWrongDetail?.topic === entry.topic ? 1 : 0.82
                          }
                          stroke={
                            activeWrongDetail?.topic === entry.topic
                              ? 'var(--color-ink)'
                              : 'none'
                          }
                          strokeWidth={
                            activeWrongDetail?.topic === entry.topic ? 1.2 : 0
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Selected Wrong Topic Insight Strip */}
              {activeWrongDetail && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-elevated border border-line rounded-xl">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-ink truncate">
                        热点考点：{activeWrongDetail.topic}
                      </span>
                      <span className="text-[11px] font-semibold text-err-text bg-err-bg px-2 py-0.5 rounded-md tabular-nums">
                        出错 {activeWrongDetail.wrongAttempts} 次 ·{' '}
                        {activeWrongDetail.questionCount} 题
                      </span>
                    </div>
                    <p className="text-xs text-ink-3 tabular-nums">
                      涉及题型：
                      {activeWrongDetail.typeBreakdown
                        .map((t) => `${t.label} ${t.count} 题`)
                        .join(' · ')}
                      {' ｜ '}最后出错：
                      {formatLastWrongTime(activeWrongDetail.lastWrongAt)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {onOpenAiTargetedQuiz && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenAiTargetedQuiz({
                            sourceMode: 'wrong_weak',
                            focusTopic: activeWrongDetail.topic,
                          })
                        }
                        className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-brand-text bg-surface border border-brand-border hover:bg-brand-soft rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        AI 变式巩固
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onRedrillModule({
                          title: activeWrongDetail.topic,
                          subtitle: `高频错题考点专项重练（共 ${activeWrongDetail.questionIds.length} 题）`,
                          questionIds: activeWrongDetail.questionIds,
                        })
                      }
                      className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      专项重练
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Card B: Full-Bank Knowledge-Point Mastery Heatmap + Top 3 Weak Modules */}
      <section
        aria-label="全题库知识点掌握度热力图与薄弱模块"
        className="bg-surface border border-line rounded-xl overflow-hidden"
      >
        <div className="px-5 sm:px-6 py-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Grid2x2
                className="w-4 h-4 text-brand-text shrink-0"
                aria-hidden="true"
              />
              <h2 className="text-base font-semibold text-ink">
                全题库知识点掌握度热力图
              </h2>
            </div>
            <p className="text-xs text-ink-3 mt-1 tabular-nums">
              已按{masteryOverview.clusterBy === 'keyPoint' ? '核心考点' : '章节模块'}自动聚类为{' '}
              {masteryOverview.modules.length} 个模块（综合已练覆盖率、答对率与错题权重）
            </p>
          </div>

          {/* 4-Tier Legend */}
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-2 shrink-0">
            {(
              [
                { tier: 'unpracticed', label: '未练习' },
                { tier: 'weak', label: '薄弱红区' },
                { tier: 'consolidating', label: '待巩固' },
                { tier: 'mastered', label: '已掌握' },
              ] as const
            ).map((leg) => (
              <span
                key={leg.tier}
                className="inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span
                  className="w-2.5 h-2.5 rounded-xs inline-block shrink-0"
                  style={{ backgroundColor: tierChartColors[leg.tier] }}
                />
                {leg.label}
              </span>
            ))}
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-6">
          {masteryOverview.modules.length === 0 ? (
            <p className="text-sm text-ink-3 text-center py-6">
              当前题库暂无题目可供分析。
            </p>
          ) : (
            <>
              {/* Compact Recharts Mastery Distribution Overview */}
              <div className="bg-elevated/70 border border-line-soft rounded-xl p-4">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-semibold text-ink">
                    掌握度等级分布概览
                  </span>
                  <span className="text-[11px] text-ink-3 tabular-nums">
                    共 {masteryOverview.modules.length} 个知识模块
                  </span>
                </div>
                <div className="w-full h-[132px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={masteryDistributionData}
                      margin={{ top: 6, right: 12, left: -18, bottom: 2 }}
                      barCategoryGap="28%"
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="var(--color-line-soft)"
                      />
                      <XAxis
                        dataKey="label"
                        tick={{ fill: 'var(--color-ink-2)', fontSize: 11.5 }}
                        axisLine={{ stroke: 'var(--color-line)' }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: 'var(--color-ink-3)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: 'var(--color-subtle)', opacity: 0.45 }}
                        content={<MasteryDistTooltip />}
                      />
                      <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={44}>
                        {masteryDistributionData.map((entry) => (
                          <Cell key={entry.tier} fill={entry.fill} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Interactive Knowledge-Point Mastery Heat-Tile Matrix */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-ink-2">
                    知识点热力色块矩阵（点击任意色块直达该模块薄弱题重练）
                  </h3>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  {masteryOverview.modules.map((mod) => (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => handleLaunchModuleRedrill(mod)}
                      title={`${mod.label}\n掌握度：${
                        mod.tier === 'unpracticed'
                          ? '未练习'
                          : `${mod.masteryScore}分`
                      }｜已练 ${mod.practicedCount}/${mod.totalQuestions}｜错题 ${
                        mod.activeWrongCount
                      }\n点击立即专项重练`}
                      className={`group text-left rounded-xl border p-3 transition-all cursor-pointer flex flex-col justify-between gap-2 min-h-[88px] ${tileStyleByTier(
                        mod.tier
                      )}`}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <span className="text-xs font-semibold leading-snug line-clamp-2">
                          {mod.label}
                        </span>
                        <span
                          className="w-2 h-2 rounded-full shrink-0 mt-1"
                          style={{ backgroundColor: tierChartColors[mod.tier] }}
                        />
                      </div>

                      <div className="flex items-end justify-between gap-1.5 text-[11px] tabular-nums">
                        <span className="font-mono font-bold text-sm leading-none">
                          {mod.tier === 'unpracticed'
                            ? '--'
                            : `${mod.masteryScore}%`}
                        </span>
                        <span className="opacity-80 truncate">
                          {mod.activeWrongCount > 0
                            ? `错 ${mod.activeWrongCount} · `
                            : ''}
                          {mod.practicedCount}/{mod.totalQuestions}题
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Top 3 Weakest Knowledge Modules */}
              {masteryOverview.weakestTop3.length > 0 && (
                <div className="pt-4 border-t border-line-soft space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle
                        className="w-4 h-4 text-err-text shrink-0"
                        aria-hidden="true"
                      />
                      <h3 className="text-sm font-semibold text-ink">
                        当前最薄弱知识模块 Top 3
                      </h3>
                    </div>
                    <span className="text-xs text-ink-3">
                      优先攻克薄弱红区与未掌握考点
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                    {masteryOverview.weakestTop3.map((mod, idx) => (
                      <div
                        key={mod.id}
                        className="bg-elevated border border-line rounded-xl p-4 flex flex-col justify-between gap-3.5"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-err-text bg-err-bg px-2 py-0.5 rounded-md tabular-nums">
                              <Target
                                className="w-3 h-3 shrink-0"
                                aria-hidden="true"
                              />
                              TOP {idx + 1} · {tierBadgeLabel(mod.tier)}
                            </span>
                            <span className="text-xs font-mono font-bold text-ink tabular-nums">
                              {mod.tier === 'unpracticed'
                                ? '待开启'
                                : `掌握度 ${mod.masteryScore}%`}
                            </span>
                          </div>

                          <h4 className="text-sm font-semibold text-ink leading-snug line-clamp-2">
                            {mod.label}
                          </h4>

                          <p className="text-xs text-ink-3 tabular-nums">
                            已练 {mod.practicedCount}/{mod.totalQuestions} 题
                            {mod.practicedCount > 0
                              ? ` · 正确率 ${mod.accuracyPct}%`
                              : ''}
                            {mod.activeWrongCount > 0
                              ? ` · 错题 ${mod.activeWrongCount}`
                              : ''}
                          </p>
                        </div>

                        {/* Symmetric Equal-Height Action Row */}
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleLaunchModuleRedrill(mod)}
                            className="inline-flex items-center justify-center gap-1 h-8 px-2.5 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            立即专项重练
                            <ArrowRight
                              className="w-3.5 h-3.5 shrink-0"
                              aria-hidden="true"
                            />
                          </button>

                          {onOpenAiTargetedQuiz && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenAiTargetedQuiz({
                                  sourceMode:
                                    mod.activeWrongCount > 0
                                      ? 'wrong_weak'
                                      : 'both',
                                  focusTopic: mod.label,
                                  focusChapterId: mod.chapterId,
                                })
                              }
                              className="inline-flex items-center justify-center gap-1 h-8 px-2.5 text-xs font-medium text-brand-text bg-brand-soft border border-brand-border hover:opacity-90 rounded-lg transition-opacity whitespace-nowrap cursor-pointer"
                            >
                              <Sparkles
                                className="w-3.5 h-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              AI 靶向出题
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}

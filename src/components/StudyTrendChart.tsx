import { useMemo } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BrainCircuit, Flame, TrendingUp } from 'lucide-react';
import type { UserStudyState } from '../types/quiz';
import {
  buildDailyTrendSeries,
  computeEbbinghausReviewStatus,
  type DailyTrendPoint,
} from '../utils/quizLogic';

interface StudyTrendChartProps {
  studyState: UserStudyState;
  onStartPractice?: () => void;
}

interface CustomTooltipPayloadItem {
  dataKey?: string;
  value?: number;
  payload?: DailyTrendPoint;
}

function TrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-surface border border-line rounded-xl shadow-lg px-3.5 py-2.5 text-xs space-y-1.5 min-w-[156px]">
      <div className="font-semibold text-ink font-mono tabular-nums border-b border-line-soft pb-1">
        {point.dateKey}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-ink-3 flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-brand shrink-0" />
          当日正确率
        </span>
        <span className="font-mono font-semibold text-brand-text tabular-nums">
          {point.accuracy}%
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-ink-3 flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-ok-solid shrink-0" />
          当日最高连击
        </span>
        <span className="font-mono font-semibold text-ok-text tabular-nums">
          {point.bestStreak} 连对
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 text-[11px] text-ink-3 pt-0.5 border-t border-line-soft">
        <span>当日作答</span>
        <span className="font-mono tabular-nums">
          {point.correct}/{point.attempts} 题
        </span>
      </div>
    </div>
  );
}

export function StudyTrendChart({
  studyState,
  onStartPractice,
}: StudyTrendChartProps) {
  const series = useMemo(
    () => buildDailyTrendSeries(studyState, 21),
    [studyState]
  );

  const ebbinghaus = useMemo(
    () => computeEbbinghausReviewStatus(studyState),
    [studyState]
  );

  const summary = useMemo(() => {
    if (series.length === 0) {
      return { avgAccuracy: 0, peakStreak: 0, activeDays: 0 };
    }
    const totalAttempts = series.reduce((s, p) => s + p.attempts, 0);
    const totalCorrect = series.reduce((s, p) => s + p.correct, 0);
    const peakStreak = series.reduce(
      (max, p) => Math.max(max, p.bestStreak),
      0
    );
    return {
      avgAccuracy:
        totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0,
      peakStreak,
      activeDays: series.length,
    };
  }, [series]);

  const maxStreakDomain = useMemo(() => {
    const peak = series.reduce((m, p) => Math.max(m, p.bestStreak), 0);
    return Math.max(5, Math.ceil(peak * 1.25));
  }, [series]);

  return (
    <section
      aria-label="每日刷题正确率与连击趋势及艾宾浩斯遗忘曲线进度"
      className="bg-surface border border-line rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 sm:px-6 py-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <TrendingUp
              className="w-4 h-4 text-brand-text shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-base font-semibold text-ink">
              每日正确率与连击趋势
            </h2>
          </div>
          <p className="text-xs text-ink-3">
            追踪近 {Math.max(1, series.length)} 个活跃学习日的正确率波动与连击峰值，结合艾宾浩斯遗忘曲线安排复盘。
          </p>
        </div>

        {series.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-elevated border border-line text-ink-2">
              活跃天数
              <strong className="font-mono text-ink">
                {summary.activeDays}天
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-brand-soft border border-brand-border text-brand-text">
              区间均值
              <strong className="font-mono">{summary.avgAccuracy}%</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-ok-bg border border-ok-border text-ok-text">
              <Flame className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              峰值
              <strong className="font-mono">{summary.peakStreak}连</strong>
            </span>
          </div>
        )}
      </div>

      {/* Recharts LineChart Container */}
      <div className="p-4 sm:p-6 space-y-5">
        {series.length === 0 ? (
          <div className="py-10 px-4 text-center rounded-xl bg-elevated/60 border border-dashed border-line space-y-2.5">
            <TrendingUp
              className="w-7 h-7 text-ink-3 mx-auto"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-ink">
              暂无每日刷题趋势记录
            </p>
            <p className="text-xs text-ink-3 max-w-md mx-auto">
              完成任意练习题后，这里会自动绘制你的每日正确率与连击变化曲线，并追踪艾宾浩斯遗忘曲线各窗口待复习题量。
            </p>
            {onStartPractice && (
              <button
                type="button"
                onClick={onStartPractice}
                className="mt-1 inline-flex items-center px-3.5 py-1.5 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
              >
                去刷第一道题
              </button>
            )}
          </div>
        ) : (
          <div className="w-full min-w-0 h-[250px] sm:h-[272px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={series}
                margin={{ top: 10, right: 12, left: -12, bottom: 4 }}
              >
                <CartesianGrid
                  stroke="var(--color-line-soft)"
                  strokeDasharray="3 3"
                  vertical={false}
                />
                <XAxis
                  dataKey="dateLabel"
                  tick={{ fill: 'var(--color-ink-3)', fontSize: 11 }}
                  axisLine={{ stroke: 'var(--color-line)' }}
                  tickLine={false}
                  dy={6}
                />
                <YAxis
                  yAxisId="accuracy"
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  tickFormatter={(v: number) => `${v}%`}
                  tick={{ fill: 'var(--color-ink-3)', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                />
                <YAxis
                  yAxisId="streak"
                  orientation="right"
                  allowDecimals={false}
                  domain={[0, maxStreakDomain]}
                  tickFormatter={(v: number) => `${v}连`}
                  tick={{ fill: 'var(--color-ink-3)', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={40}
                />
                <Tooltip content={<TrendTooltip />} />
                <Legend
                  verticalAlign="top"
                  height={28}
                  iconType="circle"
                  iconSize={8}
                  wrapperStyle={{
                    fontSize: '12px',
                    color: 'var(--color-ink-2)',
                  }}
                />
                <Line
                  yAxisId="accuracy"
                  type="monotone"
                  dataKey="accuracy"
                  name="每日正确率 (%)"
                  stroke="var(--color-brand)"
                  strokeWidth={2.5}
                  dot={{
                    r: 4,
                    fill: 'var(--color-surface)',
                    stroke: 'var(--color-brand)',
                    strokeWidth: 2,
                  }}
                  activeDot={{
                    r: 6,
                    fill: 'var(--color-brand)',
                    stroke: 'var(--color-surface)',
                    strokeWidth: 2,
                  }}
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="streak"
                  type="monotone"
                  dataKey="bestStreak"
                  name="当日最高连击"
                  stroke="var(--color-ok-solid)"
                  strokeWidth={2.2}
                  strokeDasharray="5 3"
                  dot={{
                    r: 3.5,
                    fill: 'var(--color-surface)',
                    stroke: 'var(--color-ok-solid)',
                    strokeWidth: 2,
                  }}
                  activeDot={{
                    r: 5.5,
                    fill: 'var(--color-ok-solid)',
                    stroke: 'var(--color-surface)',
                    strokeWidth: 2,
                  }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Ebbinghaus Forgetting-Curve Review Milestones Strip */}
        <div className="pt-4 border-t border-line-soft space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <BrainCircuit
                className="w-3.5 h-3.5 text-brand-text shrink-0"
                aria-hidden="true"
              />
              <span>艾宾浩斯遗忘曲线复习窗口</span>
            </div>
            <span className="text-[11px] text-ink-3 tabular-nums">
              待复现巩固 {ebbinghaus.dueNowTotal} 题 · 已沉淀长时记忆{' '}
              {ebbinghaus.consolidatedCount} 题
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {ebbinghaus.stages.map((stage) => (
              <div
                key={stage.label}
                className="px-3 py-2.5 rounded-lg bg-elevated border border-line-soft flex flex-col justify-between gap-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">
                    {stage.label}
                  </span>
                  <span className="text-[10.5px] text-ink-3 font-mono tabular-nums">
                    {stage.dayWindow}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-lg font-bold font-mono text-brand-text tabular-nums">
                    {stage.dueCount}
                    <span className="text-[11px] font-normal text-ink-3 ml-0.5">
                      题
                    </span>
                  </span>
                  <span className="text-[10.5px] text-ink-3 truncate">
                    {stage.retentionHint}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

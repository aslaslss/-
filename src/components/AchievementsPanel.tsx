import { useMemo, useState } from 'react';
import {
  Award,
  BookCheck,
  Bot,
  CalendarCheck2,
  Check,
  CheckCircle2,
  Crown,
  FileSearch,
  Flame,
  FolderKanban,
  GraduationCap,
  Heart,
  ImagePlus,
  Layers,
  Lock,
  Medal,
  Moon,
  PenLine,
  ScrollText,
  Sparkles,
  Sun,
  Swords,
  Target,
  Timer,
  Trophy,
  Zap,
} from 'lucide-react';
import type { AchievementId, CompanionStoreState } from '../types/companion';
import {
  ACHIEVEMENTS,
  type AchievementCategory,
} from '../utils/achievements';

interface AchievementsPanelProps {
  companionStore: CompanionStoreState;
  equippedTitle: string;
  isGoldTitle: boolean;
  onEquipTitle: (title: string) => void;
}

const CATEGORY_TABS: Array<{ id: 'all' | AchievementCategory; label: string }> = [
  { id: 'all', label: `全部成就 (${ACHIEVEMENTS.length})` },
  { id: 'practice', label: '刷题与模考' },
  { id: 'behavior', label: '习惯与题库' },
  { id: 'ai', label: 'AI 协同研学' },
  { id: 'bond_game', label: '羁绊与挑战' },
];

function getAchievementIcon(id: AchievementId) {
  switch (id) {
    case 'first_blood':
      return Target;
    case 'answered_100':
      return CheckCircle2;
    case 'answered_500':
      return Medal;
    case 'streak_15':
      return Flame;
    case 'fill_blank_20':
      return PenLine;
    case 'wrong_slayer':
      return Swords;
    case 'wrong_slayer_50':
      return Zap;
    case 'bank_clear':
      return BookCheck;
    case 'exam_90':
      return Award;
    case 'exam_100':
      return Crown;
    case 'checkin_3':
      return CalendarCheck2;
    case 'checkin_7':
      return CalendarCheck2;
    case 'early_bird':
      return Sun;
    case 'night_owl':
      return Moon;
    case 'stubborn_sample':
      return Sparkles;
    case 'exam_sprint':
      return Timer;
    case 'bank_merge_1':
      return Layers;
    case 'bank_collector':
      return FolderKanban;
    case 'ai_ask_10':
      return Bot;
    case 'ai_multimodal_1':
      return ImagePlus;
    case 'ai_multimodal_5':
      return FileSearch;
    case 'feynman_s3':
      return GraduationCap;
    case 'bond_lv2':
      return Heart;
    case 'bond_lv5':
      return Crown;
    case 'rogue_15':
      return Trophy;
    case 'paper_cns':
      return ScrollText;
    case 'ranked_king':
      return Award;
  }
}

export function AchievementsPanel({
  companionStore,
  equippedTitle,
  isGoldTitle,
  onEquipTitle,
}: AchievementsPanelProps) {
  const [category, setCategory] = useState<'all' | AchievementCategory>('all');

  const unlockedMap = companionStore.unlockedAchievements ?? {};

  const unlockedCount = useMemo(
    () => ACHIEVEMENTS.filter((a) => Boolean(unlockedMap[a.id])).length,
    [unlockedMap]
  );

  const visibleAchievements = useMemo(() => {
    if (category === 'all') return ACHIEVEMENTS;
    return ACHIEVEMENTS.filter((a) => a.category === category);
  }, [category]);

  return (
    <div className="space-y-6">
      {/* Summary & Equipped Title Strip */}
      <section className="bg-surface border border-line rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-bold text-ink">荣誉成就与可佩戴称号</h2>
            <span className="text-xs font-mono font-semibold text-brand-text bg-brand-soft border border-brand-border px-2 py-0.5 rounded-md tabular-nums">
              已解锁 {unlockedCount} / {ACHIEVEMENTS.length}
            </span>
          </div>
          <p className="text-xs text-ink-3 leading-relaxed">
            解锁任意成就即可为当前伴学角色发放丰厚亲密度奖励；佩戴称号后将展示在刷题主页、学习概况与锐评战报中，并注入 AI 助教与实时点评对话！
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="text-xs text-ink-3">当前佩戴：</span>
          {equippedTitle ? (
            <div className="flex items-center gap-2">
              {isGoldTitle ? (
                <span className="gold-title-frame">
                  <span className="gold-title-inner">
                    <Trophy className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{equippedTitle}</span>
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-star-text bg-star-bg border border-line rounded-full">
                  <Award className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{equippedTitle}</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => onEquipTitle('')}
                className="text-xs text-ink-3 hover:text-ink underline underline-offset-2 cursor-pointer"
              >
                卸下
              </button>
            </div>
          ) : (
            <span className="text-xs font-medium text-ink-3 bg-subtle px-2.5 py-1 rounded-full">
              暂未佩戴
            </span>
          )}
        </div>
      </section>

      {/* Category Filter */}
      <div
        role="tablist"
        aria-label="成就分类筛选"
        className="flex flex-wrap items-center gap-1.5 p-1 bg-subtle rounded-xl w-fit"
      >
        {CATEGORY_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={category === tab.id}
            onClick={() => setCategory(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              category === tab.id
                ? 'bg-surface text-brand-text shadow-xs font-semibold'
                : 'text-ink-2 hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 12 Achievements Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {visibleAchievements.map((ach) => {
          const Icon = getAchievementIcon(ach.id);
          const unlockedAt = unlockedMap[ach.id];
          const isUnlocked = Boolean(unlockedAt);
          const progress = ach.getProgress(companionStore);
          const pct = Math.min(100, Math.round((progress / ach.target) * 100));
          const isEquipped = isUnlocked && equippedTitle === ach.titleReward;

          return (
            <article
              key={ach.id}
              className={`bg-surface border rounded-xl p-4 flex flex-col justify-between gap-3.5 transition-colors ${
                isEquipped
                  ? 'border-brand ring-1 ring-brand/30'
                  : isUnlocked
                  ? 'border-brand-border'
                  : 'border-line opacity-90'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                        isUnlocked
                          ? 'bg-brand-soft border-brand-border text-brand-text'
                          : 'bg-subtle border-line text-ink-3'
                      }`}
                    >
                      {isUnlocked ? (
                        <Icon className="w-5 h-5" aria-hidden="true" />
                      ) : (
                        <Lock className="w-4 h-4" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-ink truncate">
                        {ach.name}
                      </h3>
                      <p className="text-[11px] text-ink-3 mt-0.5 tabular-nums">
                        称号：{ach.titleReward} · 亲密度 +{ach.expReward}
                      </p>
                    </div>
                  </div>

                  {isUnlocked ? (
                    <span className="inline-flex items-center gap-0.5 px-2 py-0.5 text-[10.5px] font-semibold text-ok-text bg-ok-bg border border-ok-border rounded-md shrink-0">
                      <Check className="w-3 h-3" aria-hidden="true" />
                      已解锁
                    </span>
                  ) : (
                    <span className="text-[11px] font-mono text-ink-3 tabular-nums shrink-0">
                      {progress}/{ach.target}
                      {ach.unit}
                    </span>
                  )}
                </div>

                <p className="text-xs text-ink-2 leading-relaxed">
                  {ach.description}
                </p>
              </div>

              <div className="space-y-2.5 pt-1">
                <div className="h-1.5 bg-subtle rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isUnlocked ? 'bg-ok-solid' : 'bg-brand'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px]">
                  {isUnlocked && unlockedAt ? (
                    <span className="text-ink-3 tabular-nums">
                      解锁于{' '}
                      {new Date(unlockedAt).toLocaleDateString('zh-CN', {
                        month: '2-digit',
                        day: '2-digit',
                      })}
                    </span>
                  ) : (
                    <span className="text-ink-3 tabular-nums">
                      当前进度 {pct}%
                    </span>
                  )}

                  {isUnlocked ? (
                    <button
                      type="button"
                      onClick={() =>
                        onEquipTitle(isEquipped ? '' : ach.titleReward)
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        isEquipped
                          ? 'text-white bg-brand hover:bg-brand-hover'
                          : 'text-brand-text bg-brand-soft border border-brand-border hover:opacity-90'
                      }`}
                    >
                      <Award className="w-3.5 h-3.5" aria-hidden="true" />
                      {isEquipped ? '佩戴中（点击卸下）' : '佩戴称号'}
                    </button>
                  ) : (
                    <span className="text-ink-3">未解锁称号</span>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

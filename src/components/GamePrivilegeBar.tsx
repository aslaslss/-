import { Crosshair, Dices, Lock, Shield } from 'lucide-react';

interface GamePrivilegeBarProps {
  characterName: string;
  intimacyLevel: number;
  eliminateLeft: number;
  canEliminate: boolean;
  onUseEliminate: () => void;
  shieldLeft: number;
  shieldActive: boolean;
  canShield: boolean;
  onUseShield: () => void;
  rerollLeft: number;
  canReroll: boolean;
  rerollLabel?: string;
  onUseReroll: () => void;
}

export function GamePrivilegeBar({
  characterName,
  intimacyLevel,
  eliminateLeft,
  canEliminate,
  onUseEliminate,
  shieldLeft,
  shieldActive,
  canShield,
  onUseShield,
  rerollLeft,
  canReroll,
  rerollLabel = '命运重掷',
  onUseReroll,
}: GamePrivilegeBarProps) {
  const lv2Unlocked = intimacyLevel >= 2;
  const lv3Unlocked = intimacyLevel >= 3;
  const lv4Unlocked = intimacyLevel >= 4;

  return (
    <section
      aria-label="伴学角色局内特权技"
      className="bg-surface border border-line rounded-xl p-3 sm:p-3.5 space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-3">
        <span>
          <strong className="text-ink font-semibold">{characterName}</strong>{' '}
          局内羁绊特权技（当前 Lv.{intimacyLevel}）
        </span>
        <span>按当前出战角色亲密度等级实时解锁</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {/* Lv.2 排雷 */}
        <button
          type="button"
          disabled={!lv2Unlocked || !canEliminate || eliminateLeft <= 0}
          onClick={onUseEliminate}
          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors ${
            !lv2Unlocked
              ? 'bg-subtle border-line text-ink-3 opacity-70 cursor-not-allowed'
              : canEliminate && eliminateLeft > 0
              ? 'bg-elevated border-brand-border text-ink hover:bg-brand-soft cursor-pointer'
              : 'bg-subtle border-line text-ink-3 opacity-60 cursor-not-allowed'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {lv2Unlocked ? (
              <Crosshair className="w-4 h-4 text-brand-text shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="w-3.5 h-3.5 text-ink-3 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">排雷</div>
              <div className="text-[10.5px] text-ink-3 truncate">
                {lv2Unlocked ? '划掉 1–2 个错项' : 'Lv.2 解锁'}
              </div>
            </div>
          </div>
          <span className="text-[11px] font-mono font-semibold text-brand-text tabular-nums shrink-0">
            {lv2Unlocked ? `×${eliminateLeft}` : 'Lv.2'}
          </span>
        </button>

        {/* Lv.3 替身护盾 */}
        <button
          type="button"
          disabled={!lv3Unlocked || shieldActive || !canShield || shieldLeft <= 0}
          onClick={onUseShield}
          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors ${
            !lv3Unlocked
              ? 'bg-subtle border-line text-ink-3 opacity-70 cursor-not-allowed'
              : shieldActive
              ? 'bg-ok-bg border-ok-border text-ok-text cursor-default'
              : canShield && shieldLeft > 0
              ? 'bg-elevated border-brand-border text-ink hover:bg-brand-soft cursor-pointer'
              : 'bg-subtle border-line text-ink-3 opacity-60 cursor-not-allowed'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {lv3Unlocked ? (
              <Shield className="w-4 h-4 text-brand-text shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="w-3.5 h-3.5 text-ink-3 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">替身护盾</div>
              <div className="text-[10.5px] text-ink-3 truncate">
                {!lv3Unlocked
                  ? 'Lv.3 解锁'
                  : shieldActive
                  ? '已张开 · 抵消下次惩罚'
                  : '免除一次答错惩罚'}
              </div>
            </div>
          </div>
          <span className="text-[11px] font-mono font-semibold text-brand-text tabular-nums shrink-0">
            {!lv3Unlocked ? 'Lv.3' : shieldActive ? '生效中' : `×${shieldLeft}`}
          </span>
        </button>

        {/* Lv.4 命运重掷 */}
        <button
          type="button"
          disabled={!lv4Unlocked || !canReroll || rerollLeft <= 0}
          onClick={onUseReroll}
          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-left transition-colors ${
            !lv4Unlocked
              ? 'bg-subtle border-line text-ink-3 opacity-70 cursor-not-allowed'
              : canReroll && rerollLeft > 0
              ? 'bg-elevated border-brand-border text-ink hover:bg-brand-soft cursor-pointer'
              : 'bg-subtle border-line text-ink-3 opacity-60 cursor-not-allowed'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {lv4Unlocked ? (
              <Dices className="w-4 h-4 text-brand-text shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="w-3.5 h-3.5 text-ink-3 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{rerollLabel}</div>
              <div className="text-[10.5px] text-ink-3 truncate">
                {lv4Unlocked ? '免费换题 / 刷新词条' : 'Lv.4 解锁'}
              </div>
            </div>
          </div>
          <span className="text-[11px] font-mono font-semibold text-brand-text tabular-nums shrink-0">
            {lv4Unlocked ? `×${rerollLeft}` : 'Lv.4'}
          </span>
        </button>
      </div>
    </section>
  );
}

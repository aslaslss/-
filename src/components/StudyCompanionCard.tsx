import { useEffect, useState } from 'react';
import {
  Flame,
  Heart,
  MessageSquareText,
  Moon,
  ScrollText,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  CharacterBondState,
  CharacterCard,
  DailyFortuneRecord,
  IntimacyLevelInfo,
} from '../types/companion';
import type { Question } from '../types/quiz';
import {
  BUILTIN_HANARI_ID,
  BUILTIN_LILU_ID,
  BUILTIN_MENTOR_ID,
  BUILTIN_MILKFROG_ID,
  BUILTIN_RINYA_ID,
  resolveWrongReactionStyle,
} from '../utils/companionStore';

interface StudyCompanionCardProps {
  character: CharacterCard;
  levelInfo: IntimacyLevelInfo;
  bond: CharacterBondState;
  streak: number;
  isFever: boolean;
  isLateNightCare: boolean;
  tripleWrongQuestion: Question | null;
  tripleWrongCount: number;
  dailyFortune: DailyFortuneRecord | null;
  lastResult: boolean | null;
  accuracy: number;
  practicedCount: number;
  drillWrongOnly?: boolean;
  liveAiComment: boolean;
  liveAiCommentDisabledByPublicPool?: boolean;
  onToggleLiveAiComment: () => void;
  onDrawFortune: () => void;
  onAskAiMnemonic: () => void;
  onOpenCharacterManager: () => void;
}

function buildCompanionQuote(params: {
  character: CharacterCard;
  nickname: string;
  streak: number;
  isFever: boolean;
  isLateNightCare: boolean;
  lastResult: boolean | null;
  accuracy: number;
  practicedCount: number;
  drillWrongOnly: boolean;
}): string {
  const {
    character,
    nickname,
    streak,
    isFever,
    isLateNightCare,
    lastResult,
    accuracy,
    practicedCount,
    drillWrongOnly,
  } = params;
  const call = nickname ? `${nickname}，` : '';

  if (isLateNightCare) {
    if (character.isFallback) {
      return `${call}已经凌晨了，熬夜刷题会降低记忆巩固效率。把眼前这几道复盘完就早点休息吧。`;
    }
    if (character.id === BUILTIN_MILKFROG_ID) {
      return `${call}（摸着圆肚皮打哈欠）都凌晨啦还不睡？熬迷糊了明天答错，本奶蛙可又要捧腹笑你了，快去睡！`;
    }
    if (character.id === BUILTIN_RINYA_ID) {
      return `${call}已经凌晨了。效率开始边际递减，复盘完这几道就去睡——我明天还会盯着你。`;
    }
    if (character.id === BUILTIN_MENTOR_ID) {
      return `${call}已经凌晨了，熬夜刷题会拉低记忆巩固效率。把眼前这几题复盘完就赶紧休息。`;
    }
    if (character.id === BUILTIN_HANARI_ID) {
      return `${call}深夜刷题已经很努力啦～记得喝口温水、早点睡，明天精神满满才能记得更牢哦。`;
    }
    return `${call}都凌晨还在刷题，本督学虽然佩服你，但熬坏脑子考场可是会忘考点的！刷完这题快去睡！`;
  }

  if (isFever && lastResult === true) {
    if (character.isFallback) {
      return `${call}已连对 ${streak} 题，进入 Fever 状态！保持审题节奏，继续稳步推进。`;
    }
    if (character.id === BUILTIN_MILKFROG_ID) {
      return `${call}哇噻！${streak} 连对直接进 Fever 啦？行吧行吧，本奶蛙拍拍圆肚皮佩服你！`;
    }
    if (character.id === BUILTIN_RINYA_ID) {
      return `${call}连对 ${streak} 题，状态总算配得上你的野心了。保持这份冷静，不要松懈。`;
    }
    if (character.id === BUILTIN_MENTOR_ID) {
      return `${call}已连对 ${streak} 题，思维状态难得在线。保持审题纪律，继续推进。`;
    }
    if (character.id === BUILTIN_HANARI_ID) {
      return `${call}哇！已经连续答对 ${streak} 题进入 Fever 状态啦，亲密度 1.5 倍加成中，太棒了！`;
    }
    return `${call}哼哼，${streak} 连击狂热中！手感热得发烫，趁现在 1.5 倍亲密度一口气把题库刷穿吧！`;
  }

  if (lastResult === true) {
    if (character.isFallback) {
      return `${call}回答正确！核心考点判断清晰，继续下一题。`;
    }
    if (character.id === BUILTIN_MILKFROG_ID) {
      return `${call}哟，居然答对了！行嘛，没给本奶蛙捧腹大笑的机会，继续保持！`;
    }
    if (character.id === BUILTIN_RINYA_ID) {
      return `${call}干净利落。记住这个判断路径，下一题继续保持。`;
    }
    if (character.id === BUILTIN_MENTOR_ID) {
      return `${call}回答正确。顺便确认一下你是真懂了判断前提，而不是靠直觉蒙对的。`;
    }
    if (character.id === BUILTIN_HANARI_ID) {
      return `${call}答对啦！思路很清晰，继续保持这个稳稳的节奏哦～`;
    }
    return `${call}漂亮！这题直接拿下，离满绩又近了一大步！`;
  }

  if (lastResult === false) {
    if (character.isFallback) {
      return `${call}这道题已自动收入错题本，建议先核对解析中的核心机制与易错辨析。`;
    }
    if (character.id === BUILTIN_MILKFROG_ID) {
      return `${call}哈哈哈哈！（捂着圆肚皮前仰后合）这坑你也能踩呀？笑归笑，快看解析把这题给我拿捏回来！`;
    }
    if (character.id === BUILTIN_RINYA_ID) {
      return `${call}掉进出题人的文字陷阱了。看一眼前提假设和易错点，别在同一处失手第二次。`;
    }
    if (character.id === BUILTIN_MENTOR_ID) {
      return `${call}踩坑了。立刻看解析里的核心考点和前提条件，错题本已经帮你记下。`;
    }
    if (character.id === BUILTIN_HANARI_ID) {
      return `${call}没关系，现在踩坑就是替考场避雷啦！看看解析把易错点标出来，下次肯定稳过。`;
    }
    return `${call}哎呀被出题老师骗到了吧～已记进错题本，快看易错提示，下次绝不给它第二次机会！`;
  }

  if (drillWrongOnly) {
    if (character.isFallback) {
      return `${call}错题专攻模式已开启，逐一复盘薄弱考点，巩固记忆。`;
    }
    if (character.id === BUILTIN_RINYA_ID) {
      return `${call}错题清算开始。把每一次犹豫都变成肌肉记忆，一道也别放过。`;
    }
    if (character.id === BUILTIN_MENTOR_ID) {
      return `${call}错题专攻模式已开启，把曾经失分的薄弱点逐条清算干净。`;
    }
    if (character.id === BUILTIN_HANARI_ID) {
      return `${call}错题专攻模式开启啦，一道一道攻克薄弱考点，清空它们超有成就感！`;
    }
    return `${call}错题清零挑战开始！答对一道就干掉一道，冲！`;
  }

  if (practicedCount >= 5 && accuracy >= 80) {
    if (character.id === BUILTIN_RINYA_ID) {
      return `${call}正确率 ${accuracy}%，节奏尚可。高分段拼的不是会做，是不被边角陷阱带偏。`;
    }
    if (character.id === BUILTIN_MENTOR_ID) {
      return `${call}当前正确率 ${accuracy}%，基础尚可，重点盯防易错干扰项与计算细节。`;
    }
    if (character.id === BUILTIN_HANARI_ID) {
      return `${call}目前正确率高达 ${accuracy}% 呢，基础非常扎实，继续加油哦！`;
    }
    if (character.id === BUILTIN_LILU_ID) {
      return `${call}正确率已经 ${accuracy}% 了嘛，状态超稳，本督学勉强夸你一句！`;
    }
  }

  return character.greeting;
}

export function StudyCompanionCard({
  character,
  levelInfo,
  bond,
  streak,
  isFever,
  isLateNightCare,
  tripleWrongQuestion,
  tripleWrongCount,
  dailyFortune,
  lastResult,
  accuracy,
  practicedCount,
  drillWrongOnly = false,
  liveAiComment,
  liveAiCommentDisabledByPublicPool = false,
  onToggleLiveAiComment,
  onDrawFortune,
  onAskAiMnemonic,
  onOpenCharacterManager,
}: StudyCompanionCardProps) {
  const [imgError, setImgError] = useState(false);
  const [publicPoolHint, setPublicPoolHint] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [character.avatarUrl]);

  useEffect(() => {
    if (!liveAiCommentDisabledByPublicPool) {
      setPublicPoolHint(false);
    }
  }, [liveAiCommentDisabledByPublicPool]);

  useEffect(() => {
    if (!publicPoolHint) return;
    const t = window.setTimeout(() => setPublicPoolHint(false), 3800);
    return () => window.clearTimeout(t);
  }, [publicPoolHint]);

  const activeNickname = levelInfo.nicknameUnlocked ? bond.nickname.trim() : '';
  const quote = buildCompanionQuote({
    character,
    nickname: activeNickname,
    streak,
    isFever,
    isLateNightCare,
    lastResult,
    accuracy,
    practicedCount,
    drillWrongOnly,
  });

  const showTripleWrongAlert =
    tripleWrongQuestion !== null && tripleWrongCount >= 3;

  return (
    <div
      className={`bg-surface border rounded-xl p-4 space-y-3 transition-colors ${
        isFever ? 'fever-card-glow border-brand-border' : 'border-line'
      }`}
    >
      {/* Top Character Row */}
      <div className="flex items-start gap-3.5">
        <button
          type="button"
          onClick={onOpenCharacterManager}
          title="点击切换或编辑伴学角色卡"
          className={`w-16 h-16 rounded-xl overflow-hidden border border-line shrink-0 bg-brand-soft flex items-center justify-center cursor-pointer transition-transform hover:scale-[1.03] ${
            levelInfo.nicknameUnlocked ? 'lv3-avatar-halo' : ''
          }`}
        >
          {(() => {
            const displayUrl = character.avatarUrl;
            const wrongStyle = resolveWrongReactionStyle(character);
            const reactionClass =
              lastResult === false
                ? wrongStyle === 'laugh'
                  ? 'mascot-laugh-rock'
                  : wrongStyle === 'tsundere'
                  ? 'mascot-tsundere-huff'
                  : wrongStyle === 'strict'
                  ? 'mascot-strict-frown'
                  : 'mascot-comfort-pat'
                : '';
            return imgError || !displayUrl ? (
              <div className="w-full h-full flex flex-col items-center justify-center text-brand-text gap-1 px-1">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span className="text-[10px] font-semibold truncate max-w-full">
                  {character.name}
                </span>
              </div>
            ) : (
              <img
                src={displayUrl}
                alt={`${character.name}头像`}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className={`w-full h-full object-cover object-top ${reactionClass}`}
              />
            );
          })()}
        </button>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={onOpenCharacterManager}
              className="inline-flex items-center gap-1.5 text-left min-w-0 cursor-pointer group"
            >
              <span className="text-xs font-bold text-ink group-hover:text-brand-text transition-colors truncate">
                {character.name}
              </span>
              <span className="text-[11px] text-ink-3 truncate">
                {character.title}
              </span>
            </button>

            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-text tabular-nums shrink-0">
              <Heart className="w-3 h-3 fill-current" aria-hidden="true" />
              Lv.{levelInfo.level}
            </span>
          </div>

          {(isFever || streak >= 2 || isLateNightCare) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {isFever ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-brand-text bg-brand-soft border border-brand-border rounded-md tabular-nums">
                  <Flame className="w-3 h-3" aria-hidden="true" />
                  Fever {streak}连击 · 亲密度 1.5x
                </span>
              ) : streak >= 2 ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ok-text tabular-nums">
                  <Flame className="w-3 h-3" aria-hidden="true" />
                  当前 {streak} 连对
                </span>
              ) : null}
              {isLateNightCare && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium text-ink-2 bg-subtle border border-line rounded-md">
                  <Moon className="w-3 h-3 text-brand-text" aria-hidden="true" />
                  深夜护肝模式
                </span>
              )}
            </div>
          )}

          <p className="text-xs text-ink-2 leading-relaxed">{quote}</p>
        </div>
      </div>

      {/* Triple-Wrong ("同一坑里摔三次") Easter Egg Bubble */}
      {showTripleWrongAlert && (
        <div className="p-2.5 rounded-xl bg-err-bg border border-err-border space-y-2">
          <p className="text-xs text-err-text leading-relaxed font-medium">
            {character.id === BUILTIN_RINYA_ID
              ? `第 ${tripleWrongQuestion.order} 题已经连续失手 ${tripleWrongCount} 次。停止无效重复，让 AI 给你锚定一条一眼记住的口诀。`
              : character.id === BUILTIN_MENTOR_ID
              ? `第 ${tripleWrongQuestion.order} 题已经连续栽了 ${tripleWrongCount} 次。别硬背了，用记忆锚点把它焊死。`
              : character.id === BUILTIN_HANARI_ID
              ? `这道第 ${tripleWrongQuestion.order} 题已经悄悄绊倒你 ${tripleWrongCount} 次啦，我们让 AI 编个好记的离谱口诀吧！`
              : `喂！同一个坑里都摔 ${tripleWrongCount} 次了！本督学看不下去了，快让 AI 编个离谱口诀焊进脑子里！`}
          </p>
          <button
            type="button"
            onClick={onAskAiMnemonic}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-brand hover:bg-brand-hover rounded-lg transition-colors cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
            让 AI 编个离谱口诀
          </button>
        </div>
      )}

      {/* Compact Real-Time AI Commentary Toggle */}
      <div className="pt-2.5 border-t border-line-soft space-y-1.5">
        <div className="flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-ink">
              <MessageSquareText
                className="w-3.5 h-3.5 text-brand-text shrink-0"
                aria-hidden="true"
              />
              <span>做题实时点评</span>
            </div>
            <p className="text-[10.5px] text-ink-3 leading-snug mt-0.5">
              {liveAiCommentDisabledByPublicPool
                ? '免Key公共池暂不支持 · 切至「Gemini Key」或自定义渠道可用'
                : liveAiComment
                ? '答题后自动弹出 AI 气泡 · 推荐 Flash Lite 等轻量模型'
                : '默认关闭省额度 · 推荐搭配轻量模型开启'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={liveAiCommentDisabledByPublicPool ? false : liveAiComment}
            aria-label="开关做题实时 AI 点评"
            onClick={() => {
              if (liveAiCommentDisabledByPublicPool) {
                setPublicPoolHint(true);
                return;
              }
              onToggleLiveAiComment();
            }}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
              liveAiCommentDisabledByPublicPool
                ? 'bg-subtle border-line opacity-55'
                : liveAiComment
                ? 'bg-brand border-brand'
                : 'bg-subtle border-line'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                !liveAiCommentDisabledByPublicPool && liveAiComment
                  ? 'translate-x-4'
                  : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
        {publicPoolHint && (
          <p
            role="status"
            className="text-[10.5px] leading-snug px-2 py-1.5 rounded-lg bg-elevated border border-line text-ink-2"
          >
            为保障免Key公共池每日额度，实时点评仅在使用「Gemini Key」或「自定义渠道」时可用
          </p>
        )}
      </div>

      {/* Daily Fortune Stick Strip */}
      <div className="pt-2.5 border-t border-line-soft">
        {dailyFortune ? (
          <div className="p-2.5 rounded-lg bg-elevated border border-line-soft space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold text-brand-text">
                <ScrollText className="w-3.5 h-3.5" aria-hidden="true" />
                今日考运签 · {dailyFortune.luckLevel}
              </span>
              <span className="text-ink-3 tabular-nums">已抽签</span>
            </div>
            <p className="text-xs text-ink font-medium leading-snug">
              {dailyFortune.goodFor} · {dailyFortune.avoid}
            </p>
            <p className="text-[11px] text-ink-3 leading-snug">
              {dailyFortune.blessing}
            </p>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-ink-3 truncate">
              每日一签测考运，首次抽签亲密度 +15
            </span>
            <button
              type="button"
              onClick={onDrawFortune}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-brand-text bg-brand-soft hover:opacity-90 border border-brand-border rounded-lg transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ScrollText className="w-3.5 h-3.5" aria-hidden="true" />
              抽今日考运签
            </button>
          </div>
        )}
      </div>
    </div>
  );
}


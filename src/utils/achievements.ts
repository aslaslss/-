import type {
  AchievementId,
  AchievementMetrics,
  CharacterCard,
  CompanionStoreState,
} from '../types/companion';
import {
  BUILTIN_HANARI_ID,
  BUILTIN_LILU_ID,
  BUILTIN_MENTOR_ID,
  BUILTIN_MILKFROG_ID,
  BUILTIN_RINYA_ID,
  getIntimacyLevelInfo,
} from './companionStore';

export type AchievementCategory = 'practice' | 'behavior' | 'ai' | 'bond_game';

export interface AchievementDef {
  id: AchievementId;
  name: string;
  titleReward: string;
  category: AchievementCategory;
  description: string;
  target: number;
  unit: string;
  expReward: number;
  getProgress: (store: CompanionStoreState) => number;
}

function getMaxCharacterLevel(store: CompanionStoreState): number {
  let maxLv = 1;
  for (const bond of Object.values(store.bondsByCharId)) {
    const lv = getIntimacyLevelInfo(bond.exp).level;
    if (lv > maxLv) maxLv = lv;
  }
  return maxLv;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  // ── Practice & Accuracy (刷题与题型突破) ─────────────────────────────
  {
    id: 'first_blood',
    name: '初试锋芒',
    titleReward: '医学刷题新星',
    category: 'practice',
    description: '在刷题练习中完成你的第 1 道医学题目',
    target: 1,
    unit: '题',
    expReward: 20,
    getProgress: (s) => Math.min(1, s.metrics.totalAnswered),
  },
  {
    id: 'answered_100',
    name: '百题实战',
    titleReward: '百题实战家',
    category: 'practice',
    description: '累计完成 100 道医学题目作答',
    target: 100,
    unit: '题',
    expReward: 40,
    getProgress: (s) => Math.min(100, s.metrics.totalAnswered),
  },
  {
    id: 'answered_500',
    name: '五百题试炼',
    titleReward: '医学题海铁人',
    category: 'practice',
    description: '累计完成 500 道医学题目作答，沉淀扎实功底',
    target: 500,
    unit: '题',
    expReward: 70,
    getProgress: (s) => Math.min(500, s.metrics.totalAnswered),
  },
  {
    id: 'streak_15',
    name: '连击永动机',
    titleReward: '连击永动机',
    category: 'practice',
    description: '单次刷题达成 15 题连续答对记录',
    target: 15,
    unit: '连对',
    expReward: 40,
    getProgress: (s) => Math.min(15, Math.max(s.bestStreak, s.currentStreak)),
  },
  {
    id: 'fill_blank_20',
    name: '精准填空手',
    titleReward: '考点填空神笔',
    category: 'practice',
    description: '累计答对 20 道填空题，精准拿捏核心术语与数值',
    target: 20,
    unit: '题',
    expReward: 45,
    getProgress: (s) => Math.min(20, s.metrics.fillBlankCorrectTotal),
  },
  {
    id: 'wrong_slayer',
    name: '错题克星',
    titleReward: '错题终结者',
    category: 'practice',
    description: '累计攻克 20 道曾进入错题本的题目',
    target: 20,
    unit: '题',
    expReward: 45,
    getProgress: (s) => Math.min(20, s.metrics.wrongClearedTotal),
  },
  {
    id: 'wrong_slayer_50',
    name: '错题清道夫',
    titleReward: '错题清零大师',
    category: 'practice',
    description: '累计攻克 50 道错题本题目，将薄弱点彻底抹平',
    target: 50,
    unit: '题',
    expReward: 65,
    getProgress: (s) => Math.min(50, s.metrics.wrongClearedTotal),
  },
  {
    id: 'bank_clear',
    name: '全卷制霸',
    titleReward: '全卷制霸者',
    category: 'practice',
    description: '任意单套题库练习完成度达到 100%',
    target: 100,
    unit: '%',
    expReward: 60,
    getProgress: (s) => Math.min(100, s.metrics.maxBankCompletionPct),
  },
  {
    id: 'exam_90',
    name: '模考优等生',
    titleReward: '模考高分能手',
    category: 'practice',
    description: '单次标准模拟测验正确率达到 90% 及以上',
    target: 90,
    unit: '%',
    expReward: 50,
    getProgress: (s) => Math.min(90, s.metrics.examBestAccuracy),
  },
  {
    id: 'exam_100',
    name: '满分通关',
    titleReward: '考场满分王者',
    category: 'practice',
    description: '在一次标准模拟测验中达成 100% 全对交卷',
    target: 1,
    unit: '次',
    expReward: 75,
    getProgress: (s) => Math.min(1, s.metrics.examPerfectCount),
  },

  // ── Study Habits, Bank Management & Sprint (复习习惯与题库管理) ───────
  {
    id: 'checkin_3',
    name: '三日坚持',
    titleReward: '稳步自律者',
    category: 'behavior',
    description: '连续 3 天每天坚持打卡刷题不间断',
    target: 3,
    unit: '天',
    expReward: 35,
    getProgress: (s) => Math.min(3, s.metrics.studyStreakDays),
  },
  {
    id: 'checkin_7',
    name: '七日自律',
    titleReward: '备考常青树',
    category: 'behavior',
    description: '连续 7 天保持每日刷题节奏，养成考前复盘习惯',
    target: 7,
    unit: '天',
    expReward: 65,
    getProgress: (s) => Math.min(7, s.metrics.studyStreakDays),
  },
  {
    id: 'early_bird',
    name: '晨光医学生',
    titleReward: '晨光逐梦人',
    category: 'behavior',
    description: '在本地清晨 5:00–8:00 累计作答满 5 题',
    target: 5,
    unit: '题',
    expReward: 35,
    getProgress: (s) => Math.min(5, s.metrics.earlyMorningTotal),
  },
  {
    id: 'night_owl',
    name: '凌晨三点的医学人',
    titleReward: '凌晨三点医学生',
    category: 'behavior',
    description: '在本地凌晨 0:00–5:00 累计作答满 10 题',
    target: 10,
    unit: '题',
    expReward: 35,
    getProgress: (s) => Math.min(10, s.metrics.lateNightTotal),
  },
  {
    id: 'stubborn_sample',
    name: '攻克顽疾',
    titleReward: '百折不挠医者',
    category: 'behavior',
    description: '同一道题累计答错至少 3 次后最终成功答对',
    target: 1,
    unit: '题',
    expReward: 35,
    getProgress: (s) => Math.min(1, s.metrics.stubbornClearedCount),
  },
  {
    id: 'exam_sprint',
    name: '临考冲刺者',
    titleReward: '考前冲刺先锋',
    category: 'behavior',
    description: '设置考试倒计时并在考前 7 天内累计冲刺作答 10 题',
    target: 10,
    unit: '题',
    expReward: 45,
    getProgress: (s) => Math.min(10, s.metrics.examSprintCount),
  },
  {
    id: 'bank_merge_1',
    name: '资料整合师',
    titleReward: '医学题库架构师',
    category: 'behavior',
    description: '首次使用「合并题库」功能整合多套备考资料',
    target: 1,
    unit: '次',
    expReward: 30,
    getProgress: (s) => Math.min(1, s.metrics.bankMergeCount),
  },
  {
    id: 'bank_collector',
    name: '题库收藏家',
    titleReward: '医学资料管家',
    category: 'behavior',
    description: '在本地拥有或导入至少 3 套医学学习题库',
    target: 3,
    unit: '套',
    expReward: 35,
    getProgress: (s) => Math.min(3, s.metrics.maxBankCount),
  },

  // ── AI Collaborative Learning (AI 协同研学) ──────────────────────────
  {
    id: 'ai_ask_10',
    name: '勤学好问',
    titleReward: '善问思辨者',
    category: 'ai',
    description: '使用 AI 伴学助理累计发起 10 次答疑提问',
    target: 10,
    unit: '次',
    expReward: 35,
    getProgress: (s) => Math.min(10, s.metrics.aiQuestionsAsked),
  },
  {
    id: 'ai_multimodal_1',
    name: '图文破题',
    titleReward: '多模态探索者',
    category: 'ai',
    description: '首次上传图片或文档附件向 AI 助理提问',
    target: 1,
    unit: '次',
    expReward: 30,
    getProgress: (s) => Math.min(1, s.metrics.aiMultimodalAsked),
  },
  {
    id: 'ai_multimodal_5',
    name: '资料解码官',
    titleReward: '全能研学达人',
    category: 'ai',
    description: '累计 5 次使用图片或文件附件向 AI 助理进行深度答疑',
    target: 5,
    unit: '次',
    expReward: 50,
    getProgress: (s) => Math.min(5, s.metrics.aiMultimodalAsked),
  },
  {
    id: 'feynman_s3',
    name: '费曼名师',
    titleReward: '费曼满绩大师',
    category: 'ai',
    description: '在费曼反向拷打模式中累计获得 3 次 S 评级',
    target: 3,
    unit: '次',
    expReward: 50,
    getProgress: (s) => Math.min(3, s.metrics.feynmanSCount),
  },

  // ── Bond & Challenge Modes (羁绊与挑战) ──────────────────────────────
  {
    id: 'bond_lv2',
    name: '初识默契',
    titleReward: '默契刷题搭子',
    category: 'bond_game',
    description: '任意一位伴学角色的亲密度达到 Lv.2',
    target: 2,
    unit: '级',
    expReward: 25,
    getProgress: (s) => Math.min(2, getMaxCharacterLevel(s)),
  },
  {
    id: 'bond_lv5',
    name: '满绩誓约',
    titleReward: '满绩誓约缔结者',
    category: 'bond_game',
    description: '任意一位伴学角色的亲密度达到满级 Lv.5',
    target: 5,
    unit: '级',
    expReward: 80,
    getProgress: (s) => Math.min(5, getMaxCharacterLevel(s)),
  },
  {
    id: 'rogue_15',
    name: '冲塔先锋',
    titleReward: '肉鸽登塔狂魔',
    category: 'bond_game',
    description: '在「命运肉鸽冲塔」中单局攀登至 15 层及以上',
    target: 15,
    unit: '层',
    expReward: 50,
    getProgress: (s) =>
      Math.min(15, Math.max(s.metrics.rogueBestFloor, s.gameRecords.rogueBestFloor)),
  },
  {
    id: 'paper_cns',
    name: '顶刊收割机',
    titleReward: 'CNS顶刊收割机',
    category: 'bond_game',
    description: '在「审稿人论文保卫战」中冲刺至 IF ≥ 15.0 达成 CNS 顶刊接收',
    target: 1,
    unit: '篇',
    expReward: 60,
    getProgress: (s) =>
      s.metrics.paperCnsAchieved || s.gameRecords.paperBestIF >= 15 ? 1 : 0,
  },
  {
    id: 'ranked_king',
    name: '巅峰王者',
    titleReward: '极速医学王者',
    category: 'bond_game',
    description: '在「极限心跳排位赛」中冲刺 2600+ 分登顶最高段位',
    target: 1,
    unit: '次',
    expReward: 60,
    getProgress: (s) =>
      s.metrics.rankedKingAchieved || s.gameRecords.rankedBestScore >= 2600 ? 1 : 0,
  },
];

export const EMPTY_ACHIEVEMENT_METRICS: AchievementMetrics = {
  totalAnswered: 0,
  wrongClearedTotal: 0,
  maxBankCompletionPct: 0,
  lateNightTotal: 0,
  stubbornClearedCount: 0,
  feynmanSCount: 0,
  rogueBestFloor: 0,
  paperBestIF: 0,
  paperCnsAchieved: false,
  rankedBestScore: 0,
  rankedKingAchieved: false,
  fillBlankCorrectTotal: 0,
  examBestAccuracy: 0,
  examPerfectCount: 0,
  bankMergeCount: 0,
  maxBankCount: 1,
  studyStreakDays: 0,
  lastStudyDateKey: '',
  earlyMorningTotal: 0,
  examSprintCount: 0,
  aiQuestionsAsked: 0,
  aiMultimodalAsked: 0,
};

/**
 * Evaluates all achievements against the current companion store and returns newly unlocked ones.
 */
export function findNewlyUnlockedAchievements(
  store: CompanionStoreState
): AchievementDef[] {
  const unlocked = store.unlockedAchievements ?? {};
  const newly: AchievementDef[] = [];
  for (const def of ACHIEVEMENTS) {
    if (unlocked[def.id]) continue;
    if (def.getProgress(store) >= def.target) {
      newly.push(def);
    }
  }
  return newly;
}

/**
 * Generates a character-specific Lv.2 First Recognition Short Note ("初次认可小纸条").
 */
export function buildLv2RecognitionNote(char: CharacterCard): string {
  switch (char.id) {
    case BUILTIN_LILU_ID:
      return '哼，勉强承认你不是那种三分钟热度的菜鸟啦！这几十道题刷下来审题明显稳多了——本督学决定正式把你收编成头号刷题搭子，以后不许半途而废哦！';
    case BUILTIN_MENTOR_ID:
      return '审题纪律和基础概念的稳定性比初见时明显改善。你已经证明自己不是靠运气蒙题的人。保持这份严谨，后面真正硬核的医学机理与病例分析我会一步步盯着你拿下。';
    case BUILTIN_HANARI_ID:
      return '悄悄记在小本子上的第一张便签：你认真纠错、一步步补知识漏洞的样子真的很耀眼呀～从今天起我们就是默契刷题搭子啦，学姐会一直陪着你走到考场高分！';
    case BUILTIN_RINYA_ID:
      return '能扛住我的冷脸和高压复盘走到 Lv.2，你比我预想的更有韧性。别骄傲，这只是热身——既然选了我当暗夜督学，我就负责把你送进高分段。';
    case BUILTIN_MILKFROG_ID:
      return '（认真拍拍圆肚皮）咕呱！观察了你这么多题，发现你居然真的越刷越稳！本蛙正式盖章认证你为头号刷题搭子，接下来继续冲！';
    default:
      return `不知不觉已经一起刷了这么多题啦！作为「${char.name}」，我正式认可你的专注与进步——接下来的每一道医学难题，我们继续并肩拿下！`;
  }
}

/**
 * Generates a unique commemorative serial number for a character's Lv.5 Oath Card.
 */
export function generateOathSerialNo(characterId: string): string {
  const year = new Date().getFullYear();
  let hash = 0;
  for (let i = 0; i < characterId.length; i += 1) {
    hash = (hash * 31 + characterId.charCodeAt(i)) % 9000;
  }
  const suffix = String(1000 + ((hash + (Date.now() % 899)) % 8999));
  return `OATH-${year}-${suffix}`;
}

/**
 * Generates a default Lv.5 Oath blessing message before/without custom AI rewrite.
 */
export function buildDefaultLv5OathMessage(
  char: CharacterCard,
  nickname: string
): string {
  const call = nickname.trim() ? `亲爱的${nickname.trim()}，` : '';
  switch (char.id) {
    case BUILTIN_LILU_ID:
      return `${call}从初见踩坑到一路满级，本督学亲眼看着你把每一道离谱陷阱都踩成了垫脚石。考场上别紧张，带着这份满绩誓约，去把所有核心考点和高分统统收入囊中吧！`;
    case BUILTIN_MENTOR_ID:
      return `${call}你已经具备了极高水准的医学知识脉络与审题严密性。千锤百炼的错题本不会辜负你——走进考场，稳扎稳打，交出一份配得上满绩誓约的答卷。`;
    case BUILTIN_HANARI_ID:
      return `${call}谢谢你这一路以来每一次坚持刷题与认真复盘呀～满级不是终点，而是我们一起迎战高分的最好证明。愿你落笔生花、所向披靡，高分稳稳上岸！`;
    case BUILTIN_RINYA_ID:
      return `${call}能与我在暗夜里并肩走完这一千二百分的试炼，你早已无需质疑自己的实力。收好这份誓约——考场之上，冷静落笔，你注定以绝对优势胜出。`;
    case BUILTIN_MILKFROG_ID:
      return `${call}咕呱！！满级誓约达成啦！奶蛙把最闪亮的星星眼和好运肚皮都借给你，走进考场遇题全会、蒙也全对，高分稳稳拿捏！`;
    default:
      return `${call}与你并肩刷题的每一刻都算数。满绩誓约已成，愿你在考场上思路澄明、每选必中，稳稳拿下最耀眼的成绩！`;
  }
}

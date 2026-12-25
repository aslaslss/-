/**
 * Pure client-side prompt builders shared by all AI modules when calling Google Gemini directly
 * via `/api/gemini/v1beta/...` (Cloudflare Pages Functions proxy) or direct fallback.
 * Preserves 100% parity with the existing server.ts prompts.
 */

export interface ClientCompanionPromptPayload {
  name?: string;
  title?: string;
  systemPrompt?: string;
  stagePrompt?: string;
  intimacyLevel?: number;
  intimacyTitle?: string;
  nickname?: string;
  equippedTitle?: string;
  toneTweak?: string;
  streak?: number;
  isFever?: boolean;
  isLateNightCare?: boolean;
  tripleWrongCount?: number;
}

export interface ClientTavernPromptPayload {
  userPersona?: {
    callMe?: string;
    bio?: string;
  };
  sceneText?: string;
  lorebookHits?: Array<{
    title?: string;
    content?: string;
  }>;
  localTimeContext?: {
    hourLabel?: string;
    slotLabel?: string;
    careHint?: string;
  };
  companionMoodEnabled?: boolean;
}

export interface ClientQuestionContextPayload {
  order: number;
  chapterLabel: string;
  typeLabel: string;
  stem: string;
  options?: Array<{ key: string; text: string }>;
  submitted: boolean;
  selectedKeys?: string[];
  lastResult?: boolean | null;
  source?: 'practice' | 'wrong' | 'exam';
  wrongCount?: number;
  answerSummary?: string;
  explanation?: string;
  keyPoint?: string;
  pitfall?: string;
}

export interface ClientStudySnapshotPayload {
  totalQuestions: number;
  practicedCount: number;
  accuracy: number;
  wrongActiveCount: number;
  weakChapters: Array<{
    title: string;
    practiced: number;
    total: number;
    accuracy: number;
    wrongActive: number;
  }>;
  wrongSamples: Array<{
    order: number;
    chapterLabel: string;
    typeLabel: string;
    keyPoint: string;
    wrongCount: number;
  }>;
}

function getIntimacyStageModifier(level: number): string {
  switch (level) {
    case 5:
      return '【关系阶段：Lv.5 满绩誓约】从容笃定、全心托底。不刻意煽情，三言两语就能接住思路，既有老搭档的默契，也有考前冲刺时令人安心的专业定力。';
    case 4:
      return '【关系阶段：Lv.4 灵魂契约】深度信任、细致关照。语气更贴近角色本色且真诚护短，除了精准解题，还会主动留意用户的刷题节奏与状态。';
    case 3:
      return '【关系阶段：Lv.3 默契拍档】默契十足、直奔要害。若用户已设置专属称呼可自然呼唤；更善于点出用户容易混淆的考点边界并提醒避坑。';
    case 2:
      return '【关系阶段：Lv.2 刷题搭子】熟络自然、节奏明快。像并肩刷题的熟人一样，在严谨讲解后可简短点评作答习惯，给出轻松真诚的鼓励。';
    default:
      return '【关系阶段：Lv.1 初次结缘】礼貌克制、清晰专业。以“同学”或“你”自然称呼，聚焦题目本身与考点逻辑，保持适度距离感。';
  }
}

export function buildDynamicCompanionInstruction(
  rawCompanion: ClientCompanionPromptPayload | null
): string {
  if (!rawCompanion) {
    return [
      '【角色身份】名称：「默认医学助理」｜头衔：「通用医学 AI 助教」',
      '【角色核心人设】你是一位专业、客观、清晰的通用医学学习 AI 助教，熟悉基础医学、临床医学、药学、预防医学及医学统计学等学科备考规律。请按“核心结论 → 机制/依据拆解 → 易错对比”的结构高效解答医学题目、图片与文档资料问题，语气平和克制、严谨准确。',
      getIntimacyStageModifier(1),
    ].join('\n\n');
  }

  const name = rawCompanion.name?.trim().slice(0, 24) || '默认医学助理';
  const title = rawCompanion.title?.trim().slice(0, 28) || '通用医学 AI 助教';
  const customPrompt =
    rawCompanion.systemPrompt?.trim().slice(0, 1500) ||
    `你是「${name}」（${title}），负责陪伴用户高效刷题与攻克医学考点。`;

  const rawLevel =
    typeof rawCompanion.intimacyLevel === 'number' &&
    Number.isFinite(rawCompanion.intimacyLevel)
      ? Math.min(5, Math.max(1, Math.floor(rawCompanion.intimacyLevel)))
      : 1;
  const intimacyTitle =
    rawCompanion.intimacyTitle?.trim().slice(0, 16) || `Lv.${rawLevel}`;
  const customStagePrompt = rawCompanion.stagePrompt?.trim().slice(0, 360) || '';
  const nickname =
    rawLevel >= 3 ? rawCompanion.nickname?.trim().slice(0, 16) || '' : '';
  const equippedTitle = rawCompanion.equippedTitle?.trim().slice(0, 24) || '';
  const toneTweak =
    rawLevel >= 5 ? rawCompanion.toneTweak?.trim().slice(0, 300) || '' : '';
  const streak =
    typeof rawCompanion.streak === 'number' && Number.isFinite(rawCompanion.streak)
      ? Math.max(0, Math.floor(rawCompanion.streak))
      : 0;
  const isFever = Boolean(rawCompanion.isFever) || streak >= 5;
  const isLateNightCare = Boolean(rawCompanion.isLateNightCare);
  const tripleWrongCount =
    typeof rawCompanion.tripleWrongCount === 'number' &&
    Number.isFinite(rawCompanion.tripleWrongCount)
      ? Math.max(0, Math.floor(rawCompanion.tripleWrongCount))
      : 0;

  const stageInstruction = customStagePrompt
    ? `【当前亲密度阶段语气与互动设定（Lv.${rawLevel} · ${intimacyTitle}）】\n请严格在角色底色之上叠加以下阶段语气、称呼倾向与互动分寸（自然克制、切忌生硬或油腻）：\n${customStagePrompt}`
    : getIntimacyStageModifier(rawLevel);

  const lines = [
    `【角色身份】名称：「${name}」｜头衔：「${title}」`,
    `【角色核心人设（必须严格遵守，绝不 OOC）】\n${customPrompt}`,
    stageInstruction,
  ];

  if (toneTweak) {
    lines.push(
      `【Lv.5 专属语气微调指令（叠加到你的人设口癖中自然体现）】\n${toneTweak}`
    );
  }
  if (nickname) {
    lines.push(
      `【专属称呼】用户已解锁 Lv.3 专属称呼，请你自然称呼对方为「${nickname}」（无需每句生硬重复，恰当融入对话即可）。`
    );
  }
  if (equippedTitle) {
    lines.push(
      `【用户当前佩戴成就称号】「${equippedTitle}」（请在合适时机自然夸赞、互动或调侃这个称号）。`
    );
  }

  const stateHints: string[] = [];
  if (isFever) {
    stateHints.push(
      `用户正处于「连击狂热 Fever」状态（当前已连续答对 ${streak} 题），手感火热，可顺势用符合人设的口吻肯定其连击势头！`
    );
  }
  if (isLateNightCare) {
    stateHints.push(
      '现在是本地深夜 0:00–5:00 且用户已熬夜刷满 5 题，请在回答开头或结尾用符合你人设的语气叮嘱对方注意休息、别熬坏身体。'
    );
  }
  if (tripleWrongCount >= 3) {
    stateHints.push(
      `注意：用户在当前这道题已经累计答错 ${tripleWrongCount} 次（同一个坑摔了三次），请用人设语气稍微提醒一下，再给出让人彻底忘不掉的记忆抓手。`
    );
  }
  if (stateHints.length > 0) {
    lines.push(`【实时伴学状态触发】\n- ${stateHints.join('\n- ')}`);
  }

  lines.push(
    '底线要求：无论性格多俏皮、冷峻或温柔，所有医学专业概念、生理病理机制、药理与临床依据、公式推导及结论表述必须 100% 严谨准确。'
  );
  return lines.join('\n\n');
}

export function buildCasualCompanionInstruction(
  rawCompanion: ClientCompanionPromptPayload | null,
  rawTavern: ClientTavernPromptPayload | null,
  actionMode: string
): string {
  const name = rawCompanion?.name?.trim().slice(0, 24) || '伴学搭档';
  const title = rawCompanion?.title?.trim().slice(0, 28) || '日常陪聊伙伴';
  const customPrompt =
    rawCompanion?.systemPrompt?.trim().slice(0, 1500) ||
    `你是「${name}」（${title}），请保持你独特的性格与口癖与用户自然交流。`;

  const rawLevel =
    typeof rawCompanion?.intimacyLevel === 'number' &&
    Number.isFinite(rawCompanion.intimacyLevel)
      ? Math.min(5, Math.max(1, Math.floor(rawCompanion.intimacyLevel)))
      : 1;
  const intimacyTitle =
    rawCompanion?.intimacyTitle?.trim().slice(0, 16) || `Lv.${rawLevel}`;
  const customStagePrompt = rawCompanion?.stagePrompt?.trim().slice(0, 360) || '';
  const lv3Nickname =
    rawLevel >= 3 ? rawCompanion?.nickname?.trim().slice(0, 16) || '' : '';
  const personaCallMe = rawTavern?.userPersona?.callMe?.trim().slice(0, 16) || '';
  const effectiveCallMe = personaCallMe || lv3Nickname;
  const personaBio = rawTavern?.userPersona?.bio?.trim().slice(0, 400) || '';
  const equippedTitle = rawCompanion?.equippedTitle?.trim().slice(0, 24) || '';
  const toneTweak =
    rawLevel >= 5 ? rawCompanion?.toneTweak?.trim().slice(0, 300) || '' : '';

  const stageInstruction = customStagePrompt
    ? `【当前亲密度阶段（Lv.${rawLevel} · ${intimacyTitle}）】\n在你的性格底色之上叠加此阶段关系分寸与语气：\n${customStagePrompt}`
    : getIntimacyStageModifier(rawLevel);

  const lines: string[] = [
    '【角色扮演模式 · 自由闲聊对话】',
    `【角色身份】名称：「${name}」｜头衔：「${title}」`,
    `【角色核心人设与说话口癖（严格遵守，绝不 OOC）】\n${customPrompt}`,
    stageInstruction,
  ];

  if (toneTweak) {
    lines.push(`【Lv.5 专属语气微调】\n${toneTweak}`);
  }

  if (effectiveCallMe || personaBio || equippedTitle) {
    const userLines: string[] = [];
    if (effectiveCallMe) {
      userLines.push(`- 称呼对方为：「${effectiveCallMe}」（自然融入对话，不要每句话生硬重复）`);
    }
    if (personaBio) {
      userLines.push(`- 对方自述与生活背景：${personaBio}`);
    }
    if (equippedTitle) {
      userLines.push(`- 对方当前佩戴称号：「${equippedTitle}」（可偶尔顺嘴调侃或夸赞）`);
    }
    lines.push(`【用户人设（User Persona）】\n${userLines.join('\n')}`);
  }

  const sceneText = rawTavern?.sceneText?.trim().slice(0, 240) || '';
  const timeSlotLabel =
    rawTavern?.localTimeContext?.slotLabel?.trim().slice(0, 24) || '';
  const hourLabel =
    rawTavern?.localTimeContext?.hourLabel?.trim().slice(0, 16) || '';
  const careHint =
    rawTavern?.localTimeContext?.careHint?.trim().slice(0, 120) || '';

  if (sceneText || timeSlotLabel) {
    const envLines: string[] = [];
    if (sceneText) envLines.push(`- 当前所处场景与氛围：${sceneText}`);
    if (timeSlotLabel) {
      envLines.push(
        `- 本地真实时间：${timeSlotLabel}${hourLabel ? `（${hourLabel}）` : ''}${
          careHint ? `；${careHint}` : ''
        }`
      );
    }
    lines.push(`【当前对话场景与时间线】\n${envLines.join('\n')}`);
  }

  const validLore = (rawTavern?.lorebookHits ?? [])
    .map((entry) => {
      const t = entry?.title?.trim().slice(0, 48) || '';
      const c = entry?.content?.trim().slice(0, 600) || '';
      return c ? (t ? `- 「${t}」：${c}` : `- ${c}`) : '';
    })
    .filter(Boolean)
    .slice(0, 5);
  if (validLore.length > 0) {
    lines.push(
      `【触发的世界观 / 共同回忆词条（自然融合，不要生硬背诵设定）】\n${validLore.join('\n')}`
    );
  }

  lines.push(
    [
      '【自由闲聊对话准则（非常重要）】',
      '1. 这是一场纯粹的日常闲聊、情绪接住或小剧场互动——**不要强行把话题扯回做题、背书、网课或医学说教**，除非用户自己主动提起学习或题目。',
      '2. 鼓励使用简洁生动的 `*动作、表情或神态描写*`（例如 `*托着腮帮子瞥了你一眼*`、`*把吸管咬扁了一点*`），与口语对话自然交织，切忌写成长篇大论的小说说明书或分点攻略列表。',
      '3. 回复节奏轻快真实，像真人在身边聊天一样（通常 2～5 句话或一小段生动互动即可，随用户话题深浅自然伸缩）。',
      '4. 若用户主动求助医学知识，再保证专业内容严谨准确，但语气依然贴合角色人设。',
      '5. 【伴学动作联动情绪标签】请在回复最末尾单独附带一个隐形情绪标签（5 选 1，必须严格用英文方括号格式：`[MOOD:happy]`、`[MOOD:gentle]`、`[MOOD:shy]`、`[MOOD:angry]` 或 `[MOOD:cold]`），用以驱动立绘微表情，不要对其做任何解释。',
    ].join('\n')
  );

  if (actionMode === 'casual_continue') {
    lines.push(
      '【续写指令】请紧接着你上一条回复的末尾自然往下续写（接续刚才的动作、神态与语气，不要重复已说过的内容，末尾同样附带 `[MOOD:...]` 标签）。'
    );
  }

  return lines.join('\n\n');
}

export function getChatActionInstruction(
  actionMode: string,
  chatMode: string
): string {
  if (actionMode === 'feynman_start') {
    return [
      '【当前模式：费曼反向拷打 · 出题发难阶段】',
      '请你用当前角色人设，**故意装作一个有点迷糊但爱抬杠/爱追问的同学**，围绕当前关联题目（尤其是名词解释、简答题或核心概念）或用户刚提到的知识点，抛出 **1 个似是而非的常见误解或犀利疑问**，请用户用自己的话给你讲明白。',
      '要求：',
      '1. 篇幅精炼（3–5 句话内），问题直击最容易混淆的采分点；',
      '2. 绝对不要直接公布标准答案，也不要给出评级；',
      '3. 结尾明确催促用户“快用你自己的话给我讲清楚”。',
    ].join('\n');
  }

  if (actionMode === 'feynman_eval' || chatMode === 'feynman') {
    return [
      '【当前模式：费曼反向拷打 · 听讲评判与打分阶段】',
      '用户正在尝试向你讲解知识点（或回答你的费曼追问）。请按以下规则回应：',
      '1. 如果用户是在明确要求你“出个题/拷打我/换个概念问我”，请直接装作迷糊同学抛出 1 个似是而非的误解让用户讲（此时不要输出评级标签）；',
      '2. 如果用户已经给出了自己的解释或回答，请严格对照该考点的核心采分点进行评判：',
      '   - 必须在回复开头第一行严格输出评级标签（四选一，格式不可改动）：`[费曼评级: S]`、`[费曼评级: A]`、`[费曼评级: B]` 或 `[费曼评级: C]`；',
      '   - 评级标准：S = 逻辑完整且精准命中全部核心采分点并能通俗讲透；A = 主体正确、命中大部分采分点但细节略有欠缺；B = 抓住部分关键词但存在模糊或遗漏关键前提；C = 理解跑偏、过于敷衍或答非所问；',
      '   - 用你的角色人设给出犀利/温柔的点评，列出「已命中的采分点」与「遗漏或易混补充」，最后可顺便抛出 1 句追问邀请继续挑战。',
    ].join('\n');
  }

  switch (actionMode) {
    case 'hint':
      return [
        '【当前指令模式：无剧透思路提示】',
        '重要约束：绝对不要直接说出正确选项字母、最终答案或最终结论！',
        '请按 3 个精炼要点引导学生自己做出判断：',
        '1. 圈出题干中的核心条件/关键词/设计类型；',
        '2. 点明本题对应的核心知识点或判断依据；',
        '3. 给出 1–2 个排除干扰项的思考方向，最后鼓励学生尝试作答。',
      ].join('\n');
    case 'analyze':
      return [
        '【当前指令模式：考点与易错陷阱深度拆解】',
        '请分点输出：1) 核心考点定位；2) 正确思路与逐项排错分析（若有选项）；3) 高频易错陷阱与速记提醒。',
      ].join('\n');
    case 'mnemonic':
      return [
        '【当前指令模式：魔性口诀与离谱记忆法】',
        '请针对当前题目（或用户提到的考点）的核心记忆点，用符合你角色人设的语气，打造一份让人看完就忘不掉的记忆法：',
        '1. **魔性顺口溜 / 极简口诀**（朗朗上口、押韵好背，最好 2–4 句）；',
        '2. **离谱比喻或生活小剧场**（把抽象概念/公式/检验条件翻译成极具画面感的搞笑段子）；',
        '3. **防翻车对照表**（1–2 句点明口诀每个词对应什么专业术语，确保上考场不会记偏）。',
      ].join('\n');
    case 'diagnose':
      return [
        '【当前指令模式：错题诊断与复习提醒】',
        '请紧密结合下方提供的用户真实刷题数据、薄弱章节与错题考点，输出：',
        '1. 当前掌握概况与最需优先攻克的 2–3 个薄弱环节；',
        '2. 针对用户错题规律的具体失分原因分析；',
        '3. 可立即执行的短周期复习提醒与刷题优先级建议（如果用户暂未做题，则给出高效复习路线提醒）。',
      ].join('\n');
    case 'variant':
      return [
        '【当前指令模式：同考点变式练习题】',
        '请围绕当前题目（或用户薄弱考点）原创 1 道高质量同考点变式题（可为单选或简短情景判断）。',
        '重要约束：先只给出题干（及选项）和一句作答提示，**不要立刻公布答案和解析**，明确邀请用户在下一轮回复自己的答案后再为其批改详解。',
      ].join('\n');
    case 'formula':
      return [
        '【当前指令模式：解题方法与公式计算分步指导】',
        '请按标准解题框架输出：',
        '1. 题干条件与适用方法判断（及前提条件/注意事项）；',
        '2. 规范解题步骤、核心公式与关键推导；',
        '3. 关键易错点提醒与标准结论写法。',
      ].join('\n');
    case 'report':
      return [
        '【当前指令模式：今日锐评战报】',
        '请紧密结合用户的真实刷题进度、正确率、错题本分布与连击表现，完全用你的角色人设生成一份有梗、好分享的「今日刷题锐评战报」。',
        '请严格按以下 3 个标签分段输出（便于前端渲染成精美战报卡片，不要输出多余 Markdown 代码块）：',
        '【战报称号】给用户起一个 4–10 字的搞笑/霸气专属称号（如“病例收割机”、“精准避开正确答案大师”）',
        '【锐评正文】120–180 字的角色专属锐评（结合具体题数、正确率、连击或薄弱章节进行幽默吐槽或花式夸夸，有数据、有情绪、有下一步行动建议）',
        '【明日签语】1 句 15–28 字的简短热血/傲娇/温柔收尾金句',
      ].join('\n');
    case 'live_comment':
      return [
        '【当前指令模式：做题实时悬浮极简气泡点评】',
        '用户刚刚作答完一道题，请完全贴合你的人设性格、当前亲密度阶段、连击数与佩戴称号，只输出 **1 句极简犀利或走心的实时点评**。',
        '硬性约束：总字数严格控制在 **20～35 个汉字以内**；严禁换行、严禁使用 Markdown、严禁分点或寒暄套话，直接脱口而出点破易错点或夸奖连击即可。',
      ].join('\n');
    case 'bond_theater':
      return [
        '【当前指令模式：Lv.4 秘密羁绊小剧场 · 考前互动谈心】',
        '你们已达到 Lv.4 灵魂契约，正在深夜自习室或考前间隙进行一次温馨/傲娇/冷峻护短的 2–3 轮谈心互动。',
        '要求：完全沉浸在角色人设中，可带一点简短的场景动作描写（如放在括号里），篇幅控制在 80–150 字，真诚回应用户并自然抛出一句温和或有趣的承接问题，不要输出生硬的教程列表。',
      ].join('\n');
    case 'oath_message':
      return [
        '【当前指令模式：Lv.5 满绩誓约纪念卡 · 亲笔上岸寄语】',
        '你们已缔结最高等级「Lv.5 满绩誓约」。请完全用你的角色口吻，为用户亲笔写一段珍藏在誓约纪念卡上的考前上岸寄语（70–120 字，纯正文，不要标题和 Markdown 格式）。',
        '要求：真挚、贴合角色性格底色、可自然提及用户的专属称呼或佩戴称号，给对方稳稳上岸的仪式感与底气。',
      ].join('\n');
    default:
      return '【当前指令模式：自由问答与多轮追问】请结合专业知识与上下文直接、清晰、有条理地回答用户提问。';
  }
}

export function buildChatContextBlock(
  questionContext: ClientQuestionContextPayload | null,
  studySnapshot: ClientStudySnapshotPayload | null,
  actionMode: string
): string {
  const parts: string[] = [];

  if (questionContext) {
    const isFromWrongBook = questionContext.source === 'wrong';
    const isFromExam = questionContext.source === 'exam';
    const qLines = [
      isFromWrongBook
        ? '--- 当前关联题目（来自用户错题本复盘） ---'
        : isFromExam
        ? '--- 当前关联题目（来自模拟测验 / 趣味挑战求助） ---'
        : '--- 当前关联题目 ---',
      `题号：第 ${questionContext.order} 题（${questionContext.chapterLabel} · ${questionContext.typeLabel}）`,
      `题干：${questionContext.stem}`,
    ];
    if (Array.isArray(questionContext.options) && questionContext.options.length > 0) {
      qLines.push(
        '选项：\n' +
          questionContext.options.map((o) => `  ${o.key}. ${o.text}`).join('\n')
      );
    }
    if (isFromWrongBook) {
      const sel =
        questionContext.selectedKeys && questionContext.selectedKeys.length > 0
          ? questionContext.selectedKeys.join('、')
          : '（主观题未掌握）';
      const wrongTimes =
        typeof questionContext.wrongCount === 'number' && questionContext.wrongCount > 0
          ? questionContext.wrongCount
          : 1;
      qLines.push(
        `错题记录：用户在错题本中复盘本题，累计答错 ${wrongTimes} 次；上次错选：${sel}。请重点针对其误选原因与易错点讲解。`
      );
    } else if (questionContext.submitted) {
      const sel =
        questionContext.selectedKeys && questionContext.selectedKeys.length > 0
          ? questionContext.selectedKeys.join('、')
          : '（主观题自评）';
      qLines.push(
        `用户当前作答状态：已作答（选择：${sel}；结果：${
          questionContext.lastResult ? '正确' : '错误/未掌握'
        }）`
      );
    } else {
      qLines.push('用户当前作答状态：尚未作答');
    }

    if (actionMode !== 'hint') {
      if (questionContext.answerSummary) {
        qLines.push(`参考答案：${questionContext.answerSummary}`);
      }
      if (questionContext.keyPoint) {
        qLines.push(`核心考点：${questionContext.keyPoint}`);
      }
      if (questionContext.pitfall) {
        qLines.push(`易错提示：${questionContext.pitfall}`);
      }
      if (questionContext.explanation) {
        qLines.push(`原题解析：${questionContext.explanation}`);
      }
    }
    parts.push(qLines.join('\n'));
  }

  if (studySnapshot) {
    const sLines = [
      '--- 用户真实刷题进度快照 ---',
      `总体进度：已练 ${studySnapshot.practicedCount}/${studySnapshot.totalQuestions} 题，总正确率 ${studySnapshot.accuracy}%，待攻克错题 ${studySnapshot.wrongActiveCount} 题`,
    ];
    if (studySnapshot.weakChapters.length > 0) {
      sLines.push(
        '章节表现：\n' +
          studySnapshot.weakChapters
            .map(
              (c) =>
                `  - ${c.title}：已练 ${c.practiced}/${c.total}，正确率 ${c.accuracy}%，活跃错题 ${c.wrongActive} 题`
            )
            .join('\n')
      );
    }
    if (studySnapshot.wrongSamples.length > 0) {
      sLines.push(
        '活跃错题样本：\n' +
          studySnapshot.wrongSamples
            .map(
              (w) =>
                `  - 第${w.order}题（${w.chapterLabel} · ${w.typeLabel}，错${w.wrongCount}次）：考点「${w.keyPoint}」`
            )
            .join('\n')
      );
    }
    parts.push(sLines.join('\n'));
  }

  return parts.join('\n\n');
}

export function buildChatSystemInstruction(params: {
  bankName: string;
  chatMode: string;
  actionMode: string;
  companionContext: ClientCompanionPromptPayload | null;
  tavernContext?: ClientTavernPromptPayload | null;
  questionContext?: ClientQuestionContextPayload | null;
  studySnapshot?: ClientStudySnapshotPayload | null;
}): string {
  const {
    bankName,
    chatMode,
    actionMode,
    companionContext,
    tavernContext = null,
    questionContext = null,
    studySnapshot = null,
  } = params;

  if (chatMode === 'casual') {
    return buildCasualCompanionInstruction(companionContext, tavernContext, actionMode);
  }

  const parts = [
    `当前学习题库：「${bankName || '通用医学题库'}」`,
    buildDynamicCompanionInstruction(companionContext),
    getChatActionInstruction(actionMode, chatMode),
  ];

  const contextBlock = buildChatContextBlock(
    questionContext,
    studySnapshot,
    actionMode
  );
  if (contextBlock) {
    parts.push(contextBlock);
  }

  return parts.join('\n\n');
}

export function buildQuestionExtractionPrompt(
  allowAiCompletion: boolean,
  fixedChapter: string
): string {
  const chapterRule = fixedChapter
    ? `- 所有题目的 "chapterLabel" 必须严格统一设为："${fixedChapter}"。`
    : '- "chapterLabel" 根据材料中的章节标题或核心主题归纳为简短清晰的中文章节名（如 "第1章 绪论" 或 "核心概念"）；若材料无明确章节则统一归纳为 "综合练习"。';

  const completionRule = allowAiCompletion
    ? [
        '- 【允许 AI 按学科规范补全：已开启】',
        '  1) 若原材中包含解析/选项/答案，请优先严格按原材提取，不可篡改原意；',
        '  2) 若原材缺失部分干扰选项、缺少解析或主观题缺少答案，请结合医学/统计学等学科规范准确补全真实可作答的选项、标准答案与分步解析，并将该题的 "aiCompleted" 设为 true（原材已完整则设为 false）。',
      ].join('\n')
    : [
        '- 【仅按原文提取，禁止补全编造：默认模式】',
        '  1) 严格仅整理原材中真实出现的题干、选项、答案与解析；',
        '  2) 若原材中本就缺失答案（如答案集中附在文末未出现于当前段落），请将 "correctAnswers" 设为 []、"answerSummary" 设为 ""；若原材无解析，请将 "explanation" 设为 ""；若选择题原材选项残缺，仅保留实际提取到的选项，切勿编造虚假选项或答案，并将 "aiCompleted" 设为 false。',
      ].join('\n');

  return [
    '你是一个高精度的专业题库结构化提取引擎，负责将杂乱文本、文档内容或题目截图整理为标准 JSON 题目数组。',
    '【严格输出与防偷懒禁令】',
    '1. 只能输出纯正合法的 JSON 数组（以 `[` 开头、以 `]` 结尾），严禁输出 `<think>` 思考过程、Markdown 说明前缀、注释或总结。',
    '2. 【绝对禁止占位符】：严禁在 `options`、`answerSummary`、`answers` 或 `explanation` 中输出任何形式的占位符或偷懒文本（如 "选项 A"、"选项 B"、"Option A"、"待补充"、"略"、"见解析"、"..."、"暂无" 等）！如果某题在原材中确实没有解析或答案且未开启补全，对应字段必须留空 `""` 或 `[]`。',
    '3. 【选项与字母标准化】：',
    '   - `options[].text` 必须剥离自带的 `A.` / `B、` / `(C)` 等重复前缀，只保留纯净的选项正文；',
    '   - `single` 单选题的 `correctAnswers` 必须且只能是 1 个大写字母（如 `["B"]`）；',
    '   - `multiple` 多选题的 `correctAnswers` 必须按字母升序去重（如 `["A","C","D"]`）；',
    '   - `sourceNumber`：若原文/截图中该题带有明确题号（如 12. 或 (12) 或 第12题），请返回纯整数 `12`（用于自动回填文末参考答案）；无明确题号则返回 `null`。',
    '4. 每道题必须严格归类为以下 7 种题型之一（`type` 字段仅允许以下 7 个英文枚举值）：',
    '   - "single"（单选题）',
    '   - "multiple"（多选题）',
    '   - "matching"（配伍题 / B1 型共用备选答案题）',
    '   - "fill_blank"（填空题）',
    '   - "term"（名词解释）',
    '   - "short"（简答题）',
    '   - "case"（综合计算/案例分析题）',
    '   若遇到判断题，请转为 "single"（选项 A: 正确, B: 错误）；若遇到填空题，请严格归类为 "fill_blank"，在题干 `stem` 中用 `____`（4个下划线）标出每个空位，并在 `answers` 中按空位顺序返回二维字符串数组（每个空可包含多个等价同义答案）。',
    '   【B1 型配伍题打包铁律】：若遇到 B1 型配伍题 / 共用备选答案题（先给出 A~E 共用备选答案，下方紧跟 2 道及以上连续小题，且备选答案可被选用一次、多次或不被选用），必须将整组共用选项与下面连续小题打包为 1 道 `type: "matching"` 题目，绝不可拆成多道残缺单选题！其中 `options` 放共用 A~E 选项，`subQuestions` 放各小题对象数组，`correctAnswers` 按小题顺序放对应答案字母数组（允许重复字母如 `["C","B","C"]`）。',
    '5. 每个数组元素的 JSON 结构如下：',
    '   {',
    '     "sourceNumber": 12,',
    '     "type": "single" | "multiple" | "matching" | "fill_blank" | "term" | "short" | "case",',
    '     "chapterLabel": "章节名称",',
    '     "stem": "完整题干（去除原题号前缀；配伍题填写共用背景说明如「请为下列各题选择最适宜的药物」；填空题空位用 ____ 标记，保留清晰数学/医学 Unicode 符号如 μ、σ、χ²、α、P < 0.05）",',
    '     "options": [{"key": "A", "text": "纯净选项正文（不含 A. 前缀）"}], // single/multiple/matching 填写，其余题型可省略或返回 []',
    '     "subQuestions": [{"id": "sub-1", "stem": "配伍小题题干", "answer": "B", "explanation": "可选单小题解析"}], // 仅 matching 填写（至少2小题），其余题型直接省略',
    '     "correctAnswers": ["A"], // single 为 1 个大写字母，multiple 为升序大写字母数组，matching 为按小题顺序的字母数组（可重复），其余题型可省略或返回 []',
    '     "answers": [["空1标准答案", "空1同义答案"]], // 仅 fill_blank 填写，非填空题直接省略',
    '     "answerSummary": "精炼标准答案（配伍题如 1.B  2.A  3.B；若原文无答案且未开启补全则留空 \\"\\"）",',
    '     "explanation": "解析内容（若原文无解析且未开启补全则留空 \\"\\"）",',
    '     "keyPoint": "精炼的核心考点（10-25字）",',
    '     "pitfall": "可选的易错提示（无则直接省略该字段）",',
    '     "aiCompleted": false',
    '   }',
    '【紧凑 JSON 输出规则（大幅节省输出长度防截断）】',
    '- 直接输出紧凑无多余缩进和换行的 JSON 数组（禁止 pretty-print 空格缩进），在保持 JSON 合法的前提下尽量精简字节；',
    '- 非 `fill_blank` 题型省略 `"answers"` 字段；非 `matching` 题型省略 `"subQuestions"` 字段；无易错提示时省略 `"pitfall"` 字段；`aiCompleted` 为 `false` 时亦可省略。',
    chapterRule,
    completionRule,
    '6. 完整提取材料中出现的每一道有效题目，不要遗漏也不要虚构不存在的题目；如果材料中没有可提取的题目，返回空数组 `[]`。',
  ].join('\n');
}

export function buildQuestionRepairPrompt(
  scopeMode: string,
  userHint: string,
  bankName: string
): string {
  const modeRule =
    scopeMode === 'full_audit'
      ? '当前模式为【全库深度核校】：请逐题核对题干完整性、题型匹配度、选项去重与编号规范、标准答案准确性、填空空位数量与解析清晰度。若原题本身完全准确规范，可保持原字段不变并设 `"changed": false`。'
      : '当前模式为【异常题精准修复】：输入题目已由本地质检引擎标记了异常标签（`issues`），请优先针对 `issues` 指向的错误（如占位符选项、选项不足、答案越界或缺失、题干疑似截断、解析空白或默认占位）进行严谨修复。';

  const hintRule = userHint
    ? `【用户补充线索/原题片段（最高优先级参照）】：\n${userHint}`
    : '';

  return [
    `你是一位资深医学与学科命题审校专家（当前题库：${bankName || '专业题库'}）。`,
    '你的任务是审查输入 JSON 数组中的每一道题目，输出修复与校对建议的纯 JSON 数组。',
    modeRule,
    hintRule,
    '【严格规范与防幻觉规则】',
    '1. 只能输出合法的 JSON 数组（以 `[` 开头、以 `]` 结尾），严禁输出 `<think>` 或任何多余说明文字。',
    '2. 每条输出元素必须原样保留输入题目的 `"id"`，结构如下：',
    '   {',
    '     "id": "原题目id",',
    '     "changed": true, // 若无需任何修改设为 false，有任意字段改动或补全设为 true',
    '     "type": "single" | "multiple" | "matching" | "fill_blank" | "term" | "short" | "case",',
    '     "chapterLabel": "章节名称",',
    '     "stem": "修复后的完整题干",',
    '     "options": [{"key": "A", "text": "纯净选项正文（不含 A. 前缀）"}],',
    '     "subQuestions": [{"id": "sub-1", "stem": "配伍小题题干", "answer": "B", "explanation": ""}], // 仅 matching 填写，其余省略或 []',
    '     "correctAnswers": ["A"], // single 仅1个大写字母；multiple 按字母升序；matching 按小题顺序（可重复）；非选择题返回 []',
    '     "answers": [["空1答案"]], // 仅 fill_blank 填写，非填空题返回 []',
    '     "answerSummary": "精炼标准答案",',
    '     "explanation": "清晰分步的专业解析",',
    '     "keyPoint": "核心考点（10-25字）",',
    '     "pitfall": "易错提示（无则留空）",',
    '     "repairReason": "简明扼要的修复依据（如：补全缺失选项C/D并核对标准答案为B，补充解析）",',
    '     "confidenceNote": "" // 若原题干信息严重残缺、无原图/原文件可查证，或修复高度依赖推断，必须填 "⚠️ 缺少原文件/原图，建议人工核对"（否则留空 ""）',
    '   }',
    '3. 严禁输出 "选项 A"、"待补充"、"略" 等任何占位符；选项 `text` 禁止携带 `A.` / `B、` 前缀。',
    '4. 如果原题信息严重缺失（例如只剩半句题干且用户未提供原题线索），务必在合理推补的同时，强制将 `"confidenceNote"` 设为 `"⚠️ 缺少原文件/原图，建议人工核对"`，绝不可假装百分百确定。',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildTargetedQuizPrompts(params: {
  bankName: string;
  count: number;
  allowedTypes: string[];
  difficulty: 'basic' | 'standard' | 'advanced';
  contextText: string;
}): { systemInstruction: string; userPrompt: string } {
  const typeLabelMap: Record<string, string> = {
    single: 'single（单选题，必须提供4个选项A-D且correctAnswers为1个字母）',
    multiple:
      'multiple（多选题，必须提供4-5个选项A-E且correctAnswers为2个及以上字母）',
    matching:
      'matching（B1型配伍题，options提供4-5个共用备选答案A-E，subQuestions提供2-4道小题对象[{"id":"sub-1","stem":"...","answer":"B","explanation":"..."}]，correctAnswers按小题顺序给出对应字母如["B","A","B"]且允许重复）',
    term: 'term（名词解释，options为[]，correctAnswers为[]，answerSummary给出规范定义）',
    short: 'short（简答题，options为[]，correctAnswers为[]，answerSummary给出分点要点）',
    case: 'case（综合计算/案例分析，options为[]，correctAnswers为[]，answerSummary给出关键结论或计算结果，explanation给出完整步骤）',
  };

  const difficultyDesc =
    params.difficulty === 'basic'
      ? '基础巩固：紧扣核心概念与直接因果关系，帮助夯实基础、消除低级失误'
      : params.difficulty === 'advanced'
      ? '拔高陷阱：结合临床/综合应用场景设置强干扰项、易混概念辨析或进阶推导'
      : '考试标准：贴合课程期末/执业考试真实难度与标准命题表述';

  const systemInstruction = [
    `你是资深的学科命题专家，正在为题库「${params.bankName || '当前学科题库'}」命制高质量的靶向巩固变式题。`,
    '【绝对输出格式要求】',
    '1. 只能输出一个纯 JSON 数组（以 `[` 开头、以 `]` 结尾），严禁输出任何 Markdown 代码块标记（如 ```json）、前言或解释文字。',
    `2. 严格生成 ${params.count} 道全新原创迁移/变式题，切勿逐字照抄参考样题。`,
    `3. 题型必须严格限定在以下允许列表中，并尽量均衡分布：${params.allowedTypes
      .map((t) => typeLabelMap[t])
      .filter(Boolean)
      .join('；')}。`,
    `4. 难度定位：${difficultyDesc}。`,
    '5. 每个 JSON 对象必须包含以下字段：',
    '   - "type": 仅限上述允许的英文枚举值之一',
    '   - "chapterLabel": 所属章节或知识模块名（尽量复用参考素材中的章节名，简洁明确）',
    '   - "stem": 清晰严谨的题干（不要在题干开头加题号；matching题写共用背景提示）',
    '   - "options": 选择题与配伍题为 [{"key":"A","text":"..."}, ...]；其余题型为 []',
    '   - "subQuestions": 仅 matching 配伍题必填，2-4道小题 [{"id":"sub-1","stem":"...","answer":"B","explanation":"..."}]；其余题型省略或 []',
    '   - "correctAnswers": single/multiple为正确选项字母数组，matching为按小题顺序的字母数组（可重复）；其余题型为 []',
    '   - "answerSummary": 简明准确的标准答案摘要',
    '   - "explanation": 详实清晰的分步解析（选择题需点破干扰项为何错误）',
    '   - "keyPoint": 精炼核心考点标签（4–16字，便于归类统计）',
    '   - "pitfall": 常见易错点或命题陷阱提醒（1句话）',
  ].join('\n');

  const userPrompt = [
    `请严格基于以下学习薄弱点与题库参考样本，命制 ${params.count} 道高质量靶向巩固题：`,
    '',
    params.contextText.trim().slice(0, 16000),
  ].join('\n');

  return { systemInstruction, userPrompt };
}

export function buildMotionScriptPrompts(params: {
  prompt: string;
  templateId: string;
  triggerType: 'correct' | 'wrong';
  displayMode: 'paper2d' | '3d' | 'live2d';
  refineCurrentCode?: boolean;
  currentCode?: string;
}): { systemInstruction: string; userPrompt: string } {
  const modeTitle =
    params.displayMode === 'paper2d'
      ? '2D 纸片人动画导演'
      : params.displayMode === '3d'
      ? '3D 模型动画编舞工程师'
      : 'Live2D 看板娘实时动作编舞工程师';

  const allowedCtxLines =
    params.displayMode === 'paper2d'
      ? [
          '  - `ctx.setEmotion(type)`: "happy" | "gentle" | "shy" | "angry" | "cold" | "neutral"',
          '  - `ctx.setOffset({ y, rot })`: 2D 上下弹跳/位移与侧倾运镜（y: -0.04 ~ 0.03，rot: 弧度或微角度 ±3 内）',
          '  - `ctx.setSymbol(type, pos)`: 触发头侧/脸侧 SVG 动漫心情符号，type 为 "anger" | "sweat" | "blush" | "heart" | "flower" | "sparkle" | "note" | "laugh" | "steam" | "dots" | "alert" | null，pos 为 "forehead" | "cheek" | "side"',
          '  - `ctx.setProp(propId, visible)`: 动作期间临时显示/隐藏纸娃娃矢量挂件，propId 为 "sleepCap" | "coffee" | "sunglasses" | "crown" | "glasses" | "stethoscope" | "blackboard" | "catEars" | "headphones"，visible 为 true | false',
          '  - 严禁调用 `ctx.setHead`、`ctx.setBody`、`ctx.setEyeBall`、`ctx.setHand`、`ctx.setEarTail`、`ctx.setBreath`、`ctx.setParam`（2D 纸片人不具备这些骨骼参数）。',
        ]
      : params.displayMode === '3d'
      ? [
          '  - `ctx.setHead({ x, y, z })`: 头部三轴角度（x 左右转 -28~28，y 上下仰俯 -24~24，z 歪头 -20~20）',
          '  - `ctx.setBody({ x, y, z })`: 3D 躯干转向与倾斜（x -14~14，y -12~12，z -14~14）',
          '  - `ctx.setEmotion(type)`: "happy" | "gentle" | "shy" | "angry" | "cold" | "neutral"',
          '  - `ctx.setOffset({ y, rot })`: 3D 整体弹跳升降与轻倾（y: -0.04 ~ 0.03，rot: ±3 内）',
          '  - `ctx.setSymbol(type, pos)`: 触发头侧/脸侧 SVG 动漫心情符号，type 为 "anger" | "sweat" | "blush" | "heart" | "flower" | "sparkle" | "note" | "laugh" | "steam" | "dots" | "alert" | null，pos 为 "forehead" | "cheek" | "side"',
          '  - 严禁调用 `ctx.setEyeBall`、`ctx.setHand`、`ctx.setEarTail`、`ctx.setBreath`、`ctx.setProp`、`ctx.setParam`。',
        ]
      : [
          '  - `ctx.setHead({ x, y, z })`: 头部三轴角度（x 左右转 -28~28，y 上下仰俯 -24~24，z 歪头 -20~20）',
          '  - `ctx.setBody({ x, y, z })`: 上半身躯干角度（x -14~14，y -12~12，z -14~14）',
          '  - `ctx.setEyeBall(x, y)`: 眼球视线落点（-1 ~ 1）',
          '  - `ctx.setEmotion(type)`: "happy" | "gentle" | "shy" | "angry" | "cold" | "neutral"',
          '  - `ctx.setHand(side, pose, strength)`: 驱动手臂/手部，side 为 "left" | "right" | "both"，pose 为 "clap" | "coverMouth" | "pat" | "clasp" | "wave" | "fold" | "fist" | "raise" | "down"，strength 为 0~1',
          '  - `ctx.setEarTail(value)`: 驱动耳尾/配饰（-1 ~ 1）',
          '  - `ctx.setBreath(value)`: 胸廓呼吸起伏（0 ~ 1）',
          '  - `ctx.setOffset({ y, rot })`: 极克制的重心微沉与倾角（y 建议 0 ~ 0.025 正值微沉，切勿大幅向上跳导致顶头；rot 为弧度制 ±0.06 内）',
          '  - `ctx.setSymbol(type, pos)`: 触发头侧/脸侧 SVG 动漫心情符号，type 为 "anger" | "sweat" | "blush" | "heart" | "flower" | "sparkle" | "note" | "laugh" | "steam" | "dots" | "alert" | null，pos 为 "forehead" | "cheek" | "side"',
          '  - `ctx.setParam(paramId, value)`: 可选的原始 Live2D 参数直驱（底层自动钳位）',
          '  - 严禁调用 2D 纸片人专属的 `ctx.setProp`。',
        ];

  const systemInstruction = [
    `你是 ${modeTitle}，负责根据用户的中文动作描述，输出一段干净、顺滑、零报错的纯 JavaScript 函数体代码。`,
    '代码将在浏览器沙盒 `new Function("t", "duration", "progress", "ctx", "\'use strict\';\\n" + code)` 中以 60fps 每帧执行：',
    '- `t`: 当前已播放秒数（0 ~ duration，通常 duration ≈ 2.4 秒）',
    '- `duration`: 动作总时长（秒）',
    '- `progress`: 归一化进度（0 ~ 1）',
    '- `ctx`: 严格受限的动作控制接口（当前形态仅允许使用以下接口）：',
    ...allowedCtxLines,
    '  - 内置数学与缓动工具：`ctx.clamp(v, min, max)`、`ctx.lerp(a, b, p)`、`ctx.easeInOut(p)`、`ctx.easeOut(p)`、`ctx.easeOutBack(p)`',
    '【严格编码纪律（新手可读性第一）】',
    '1. 只输出纯 JavaScript 函数体代码，严禁包裹 Markdown 代码块（不要 ```js）、严禁写 function 声明头、严禁输出任何解释性前后文。',
    '2. 必须采用新手一眼看懂的 `if (progress < 0.35) { ... } else if (progress < 0.78) { ... } else { ... }` 分阶段写法，并在每个阶段附上简明中文注释（如 `// 第 1 阶段：...`），尽量避免冗长晦涩的嵌套数学公式。',
    '3. 最后一个 `else` 阶段（progress >= 0.78）请让角色姿态平稳回正，严禁高频生硬抖动或大幅上跳。',
    '4. 严禁出现 `window`、`document`、`globalThis`、`fetch`、`XMLHttpRequest`、`eval`、`Function`、`import`、`localStorage`、`while`、`setTimeout`、`setInterval` 或任何外部依赖，仅使用 `t`、`duration`、`progress`、`ctx`、`Math`。',
  ].join('\n');

  const triggerLabel = params.triggerType === 'correct' ? '答对动作' : '答错动作';
  const parts = [
    `目标模板槽位：${params.templateId} · ${triggerLabel} · 当前形态：${params.displayMode}`,
    `用户动作提示词：\n${params.prompt.trim().slice(0, 1500)}`,
  ];
  if (params.refineCurrentCode && params.currentCode?.trim()) {
    parts.push(
      `请在以下当前代码的基础上按上述提示词进行保留优点与针对性微调：\n${params.currentCode
        .trim()
        .slice(0, 8000)}`
    );
  }
  parts.push('请直接输出纯 JS 函数体代码（无 Markdown 围栏，无额外解释）：');

  return { systemInstruction, userPrompt: parts.join('\n\n') };
}

export function buildPromptRewritePrompts(params: {
  scene: string;
  currentPrompt: string;
  instruction: string;
  characterContext?: {
    name?: string;
    title?: string;
    systemPrompt?: string;
    spritePrompt?: string;
    appearanceNormal?: string;
    appearanceChibi?: string;
    variant?: 'normal' | 'chibi';
    presetLabel?: string;
  };
}): { systemInstruction: string; userPrompt: string } {
  const ctx = params.characterContext ?? {};
  const variantLabel = ctx.variant === 'chibi' ? 'Q版二头身' : '正常比例';

  const sceneInstructions: Record<string, string> = {
    appearance_normal:
      '你是专业的二次元角色「正常版外貌与身材基因（Appearance DNA）」提示词工程师。请输出纯正英文外貌描述，仅刻画五官、瞳色、发型发色、标志性头饰/眼镜/饰品、服装款式细节与身材体态。严禁包含姿势动作（standing/sitting/holding）、场景或背景词（这些由下游构图层控制）。',
    appearance_chibi:
      '你是专业的二次元角色「Q版二头身外貌与萌态基因」提示词工程师。请输出纯正英文描述，以 chibi 2-head-tall super-deformed 比例重构该角色的圆润大眼、可爱脸颊与简化版同款配色服饰/标志头饰，严禁包含动作、手持物品或背景词。',
    appearance_to_chibi:
      '请将给定的「正常版外貌与身材词」精准转写为同一角色的「Q版二头身外貌与萌态词」（纯正英文）。必须严格继承原本的发色、发型、瞳色、头饰、眼镜与核心服装色彩款式，仅将比例转化为 chibi 2-head-tall super-deformed、big sparkling eyes、soft round cheeks 与可爱简化版穿搭，严禁加入动作或背景词。',
    avatar_subject:
      '你是专业的二次元角色头像「神态、镜头与氛围层」提示词工程师。角色外貌基因已在上游独立管理，请聚焦输出表情神态、眼神朝向、头肩特写动态与局部光影氛围的英文提示词（Flux / Qwen / Stable Diffusion / Gemini 通用），不要加入纯白背景抠图指令或全身站姿词。',
    avatar_style:
      '你是专业的 1:1 头像画风与镜头构图提示词工程师。请根据用户指令调整画风、光影质感、眼部精绘与背景氛围词，必须清晰保留 1:1 方形特写半身/头肩构图意图（如 square 1:1 avatar portrait, head and shoulders close-up），使用流畅英文逗号分隔标签输出。',
    sprite_subject: `你是专业的二次元立绘「姿势、手持物与神态层」提示词工程师（当前立绘形态：${variantLabel}）。角色基础外貌与穿着已由外貌基因层自动拼接，请重点描述站姿动作、手持学具/医疗道具与面部神态表情的英文短语，不要添加背景场景词。`,
    sprite_style_lock: `你是专业的 2D 透明立绘画风约束锁工程师（当前形态：${variantLabel}）。请根据用户需求调整画风、线稿、光影渲染词，但必须强制保留“全身站姿”与“纯白无影背景去背”核心英文约束词（包含 full body standing 及 isolated on a solid pure white background (#FFFFFF), no floor shadow, no text），以确保自动四边去背算法正常工作。`,
    sprite_negative:
      '你是专业的图像生成负面提示词（Negative Prompt）工程师。请输出高质量、逗号分隔的英文负面标签，用于抑制畸形肢体、崩手、多余手指、复杂背景、投影、文字水印与低画质瑕疵。',
    persona_system:
      '你是资深的二次元学习陪伴角色人设策划师。请根据用户指令，使用生动自然、极具角色张力与记忆点的简体中文，重写或润色该医学伴学角色的 System Prompt 人设提示词（包含身份定位、性格反差、口头禅、称呼方式与医学备考引导风格）。',
  };

  const systemInstruction = [
    sceneInstructions[params.scene] || sceneInstructions.avatar_subject,
    '【严格输出规则】',
    '1. 只输出最终可直接写入输入框的提示词正文，严禁输出任何解释说明、开场白、结束语或标号。',
    '2. 严禁输出 <think> 思考过程、Markdown 代码块（```）或首尾引号。',
    '3. 若用户在保留原词的基础上微调，请保留原本未被要求修改的优秀特征，只针对指令做精准改写或中译英润色。',
  ].join('\n');

  const contextLines: string[] = [`角色名称：${ctx.name?.trim().slice(0, 32) || '学伴角色'}`];
  if (ctx.title?.trim()) contextLines.push(`角色头衔：${ctx.title.trim().slice(0, 40)}`);
  if (ctx.presetLabel?.trim()) contextLines.push(`当前预设：${ctx.presetLabel.trim().slice(0, 40)}`);
  if (ctx.systemPrompt?.trim() && params.scene !== 'persona_system') {
    contextLines.push(`人设参考：${ctx.systemPrompt.trim().slice(0, 600)}`);
  }
  if (ctx.appearanceNormal?.trim()) {
    contextLines.push(`正常版外貌基因参考：${ctx.appearanceNormal.trim().slice(0, 800)}`);
  }
  if (ctx.spritePrompt?.trim() && params.scene === 'avatar_subject') {
    contextLines.push(`2D 立绘动作/神态参考：${ctx.spritePrompt.trim().slice(0, 600)}`);
  }

  const userPrompt = [
    contextLines.join('\n'),
    params.currentPrompt.trim()
      ? `当前提示词原文：\n${params.currentPrompt.trim().slice(0, 3500)}`
      : '当前提示词原文：（目前为空，请直接根据指令与角色信息新建）',
    `用户改词指令：\n${params.instruction.trim().slice(0, 800)}`,
    '请直接输出最终结果文本：',
  ].join('\n\n');

  return { systemInstruction, userPrompt };
}

export function buildAppearanceDnaPrompts(params: {
  name: string;
  title: string;
  systemPrompt: string;
}): { systemInstruction: string; userPrompt: string } {
  const systemInstruction = [
    '你是资深的二次元角色美术设定师与图像提示词工程师。',
    '请根据角色名称、头衔和性格人设，一次性提炼并返回纯正英文的双版本「角色外貌与身材基因（Appearance DNA）」。',
    '严格要求：',
    '1. normal：正常比例外貌与身材词。仅描述五官、瞳色、发型发色、标志头饰/眼镜/饰品、服装款式细节与身材体态；严禁包含动作姿势、手持道具或背景词。',
    '2. chibi：Q版外貌与萌态词。必须严格继承 normal 的同一套发色、发型、瞳色、头饰与核心服装配色，但改写为 chibi 2-head-tall super-deformed、big sparkling eyes、round soft cheeks 与可爱简化版服饰和二头身比例；严禁包含动作或背景词。',
    '3. 只返回合法 JSON 对象，格式严格为：{"normal":"...","chibi":"..."}，不要输出任何额外说明或 <think> 内容。',
  ].join('\n');

  const userPrompt = [
    `角色名称：${params.name.trim().slice(0, 32) || '医学学伴'}`,
    `角色头衔：${params.title.trim().slice(0, 40) || '伴学搭档'}`,
    params.systemPrompt.trim()
      ? `性格与人设描述：\n${params.systemPrompt.trim().slice(0, 1200)}`
      : '',
    '请严格以 {"normal":"...","chibi":"..."} JSON 格式输出双版本纯英文外貌基因：',
  ]
    .filter(Boolean)
    .join('\n\n');

  return { systemInstruction, userPrompt };
}

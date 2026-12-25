import assert from 'node:assert/strict';
import test from 'node:test';
import { gunzipSync, strFromU8 } from 'fflate';
import type { QuestionBank } from '../types/quiz';
import { base64ToBytes } from './chatRoomClient';
import { parseImportedBankJson } from './importUtils';
import {
  DISMISSED_ANNOUNCEMENTS_STORAGE_KEY,
  buildBankSummaryMeta,
  formatTypeBreakdownSummary,
  getUnreadAnnouncements,
  isAnnouncementUnread,
  loadDismissedAnnouncements,
  markAnnouncementDismissed,
  prepareLocalBankForHubUpload,
  type AnnouncementItem,
  type StorageLike,
} from './hubClient';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

function makeAnnouncement(id: string, updatedAtMs: number): AnnouncementItem {
  return {
    id,
    title: `公告 ${id}`,
    content: '内容',
    badge: '置顶通知',
    displayMode: 'modal',
    pinned: false,
    startAtMs: 1_000,
    endAtMs: null,
    attachments: [],
    createdAtMs: 1_000,
    updatedAtMs,
  };
}

test('dismissed announcements memory persists under med_quiz_dismissed_announcements_v1 and re-surfaces on admin edits', () => {
  const storage = createMemoryStorage();
  const ann1 = makeAnnouncement('ann-1', 10_000);
  const ann2 = makeAnnouncement('ann-2', 20_000);

  assert.deepEqual(loadDismissedAnnouncements(storage), {});
  assert.equal(isAnnouncementUnread(ann1, {}), true);

  // Dismiss ann-1 locally
  const map1 = markAnnouncementDismissed(ann1.id, ann1.updatedAtMs, storage);
  assert.equal(map1['ann-1'], 10_000);
  assert.ok(storage.getItem(DISMISSED_ANNOUNCEMENTS_STORAGE_KEY));

  // ann-1 is now read, ann-2 remains unread
  const unread1 = getUnreadAnnouncements([ann1, ann2], map1);
  assert.deepEqual(
    unread1.map((a) => a.id),
    ['ann-2']
  );

  // Reloading from storage preserves dismissed map
  const reloaded = loadDismissedAnnouncements(storage);
  assert.equal(isAnnouncementUnread(ann1, reloaded), false);

  // When admin edits ann-1 (updatedAtMs bumps), it re-surfaces as unread!
  const editedAnn1 = { ...ann1, updatedAtMs: 15_000 };
  assert.equal(isAnnouncementUnread(editedAnn1, reloaded), true);
  assert.deepEqual(
    getUnreadAnnouncements([editedAnn1, ann2], reloaded).map((a) => a.id),
    ['ann-1', 'ann-2']
  );
});

test('buildBankSummaryMeta and prepareLocalBankForHubUpload strip sensitive keys, compress via gzip, and round-trip cleanly', () => {
  const bank: QuestionBank = {
    id: 'bank-test-1',
    name: '内科学高频考点',
    description: '期末冲刺',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    chapters: [
      {
        id: 'ch-1',
        number: '第1章',
        title: '第1章 呼吸系统',
        shortTitle: '呼吸系统',
        sourceFile: 'internal.json',
      },
    ],
    questions: [
      {
        id: 'q1',
        order: 1,
        type: 'single',
        chapterId: 'ch-1',
        chapterLabel: '第1章 呼吸系统',
        stem: '慢性阻塞性肺疾病最具特征性的肺功能改变是？',
        options: [
          { key: 'A', text: 'FEV1/FVC < 70%' },
          { key: 'B', text: '残气量减少' },
        ],
        correctAnswers: ['A'],
        answerSummary: 'A',
        explanation: '吸入支气管扩张剂后 FEV1/FVC < 70% 为持续气流受限金标准。',
        keyPoint: 'COPD诊断标准',
        sourceSlide: '',
      },
      {
        id: 'q2',
        order: 2,
        type: 'multiple',
        chapterId: 'ch-1',
        chapterLabel: '第1章 呼吸系统',
        stem: '支气管哮喘急性发作的一线缓解药物包括？',
        options: [
          { key: 'A', text: '沙丁胺醇' },
          { key: 'B', text: '异丙托溴铵' },
        ],
        correctAnswers: ['A', 'B'],
        answerSummary: 'A、B',
        explanation: '短效β2受体激动剂与抗胆碱药可快速缓解痉挛。',
        keyPoint: '哮喘急性发作',
        sourceSlide: '',
      },
      {
        id: 'q3',
        order: 3,
        type: 'single',
        chapterId: 'ch-1',
        chapterLabel: '第1章 呼吸系统',
        stem: '社区获得性肺炎最常见致病菌是？',
        options: [
          { key: 'A', text: '肺炎链球菌' },
          { key: 'B', text: '绿脓杆菌' },
        ],
        correctAnswers: ['A'],
        answerSummary: 'A',
        explanation: '肺炎链球菌为CAP首位病原体。',
        keyPoint: 'CAP病原学',
        sourceSlide: '',
      },
      {
        id: 'q4',
        order: 4,
        type: 'term',
        chapterId: 'ch-1',
        chapterLabel: '第1章 呼吸系统',
        stem: '请简述 I 型呼吸衰竭的血气诊断标准。',
        options: [],
        correctAnswers: [],
        answerSummary: 'PaO2 < 60 mmHg，PaCO2 正常或降低。',
        explanation: '海平面静息呼吸空气条件下动脉血气测定。',
        keyPoint: '呼吸衰竭分型',
        sourceSlide: '',
      },
    ],
  };

  const summary = buildBankSummaryMeta(bank);
  assert.equal(summary.questionCount, 4);
  assert.deepEqual(summary.typeBreakdown, { single: 2, multiple: 1, term: 1 });
  assert.equal(summary.sampleQuestions?.length, 3);
  assert.equal(formatTypeBreakdownSummary(summary), '共 4 题 · 单选2 多选1 名解1');

  // Inject fake sensitive key on bank object to confirm stripping
  const dirtyBank = { ...bank, apiKey: 'sk-should-be-stripped' } as unknown as QuestionBank;
  const prepared = prepareLocalBankForHubUpload(dirtyBank);
  assert.equal(prepared.fileKind, 'quiz_bank');
  assert.equal(prepared.compressed, true);
  assert.equal(prepared.fileName, '内科学高频考点.json');

  // Decompress and verify parseImportedBankJson succeeds and assigns a fresh bank ID
  const rawBytes = gunzipSync(base64ToBytes(prepared.payloadBase64));
  const jsonStr = strFromU8(rawBytes);
  assert.equal(jsonStr.includes('sk-should-be-stripped'), false);

  const imported = parseImportedBankJson(jsonStr);
  assert.equal(imported.name, '内科学高频考点');
  assert.equal(imported.questions.length, 4);
  assert.notEqual(imported.id, bank.id);
});

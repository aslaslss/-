import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  CHAT_MAX_RAW_FILE_BYTES,
  PUBLIC_LOBBY_LABEL,
  PUBLIC_LOBBY_ROOM_ID,
  buildQuestionCardPayload,
  compressTextToGzipBase64,
  connectRoomStream,
  connectSitePresenceStream,
  decompressGzipBase64ToText,
  gradeInlineQuestionOption,
  hashPassphraseToRoomId,
  loadActiveRoom,
  mergeIncomingMessages,
  prepareBinaryFileUpload,
  prepareTextOrJsonFileUpload,
  resolveRoomFromInput,
  sanitizeAvatarId,
  sanitizeNickname,
  sanitizeSensitiveJsonForChat,
  type StudyChatMessage,
} from './chatRoomClient.ts';
import express from 'express';
import http from 'node:http';
import {
  CHAT_TTL_MS,
  ChatRoomStore,
  MAX_GLOBAL_FILE_POOL_BYTES,
  MAX_MESSAGES_PER_ROOM,
  MAX_SINGLE_FILE_BYTES,
  ROOM_IDLE_TTL_MS,
  SSE_PING_INTERVAL_MS,
  registerChatRoomRoutes,
} from '../../serverChatRoom.ts';
import {
  KEYBOARD_OVERLAP_THRESHOLD_PX,
  computeMobileKeyboardViewport,
} from './mobileViewport.ts';
import type { Question } from '../types/quiz.ts';

describe('chatRoomClient: passphrase rooms, sanitization & file encoding', () => {
  it('hashes custom passphrases deterministically and keeps public lobby separate', () => {
    assert.equal(hashPassphraseToRoomId(''), PUBLIC_LOBBY_ROOM_ID);
    assert.equal(hashPassphraseToRoomId('   '), PUBLIC_LOBBY_ROOM_ID);

    const a = hashPassphraseToRoomId('深夜背诊断');
    const b = hashPassphraseToRoomId(' 深夜背诊断 ');
    const c = hashPassphraseToRoomId('呼吸内科冲刺');
    assert.equal(a, b);
    assert.notEqual(a, c);
    assert.match(a, /^secret-[0-9a-f]{16}$/);

    const pub = resolveRoomFromInput('');
    assert.equal(pub.roomId, PUBLIC_LOBBY_ROOM_ID);
    assert.equal(pub.label, PUBLIC_LOBBY_LABEL);
    assert.equal(pub.isPublic, true);

    const priv = resolveRoomFromInput('深夜背诊断');
    assert.equal(priv.roomId, a);
    assert.equal(priv.passphrase, '深夜背诊断');
    assert.equal(priv.isPublic, false);
  });

  it('restricts avatarId to built-in characters and strips unsafe characters from nicknames', () => {
    assert.equal(sanitizeNickname('  值班小陈\n\t医考  '), '值班小陈 医考');
    assert.equal(sanitizeAvatarId('builtin-hanari'), 'builtin-hanari');
    assert.equal(sanitizeAvatarId('builtin-milkfrog'), 'builtin-milkfrog');
    assert.equal(sanitizeAvatarId('https://evil.example/avatar.png'), 'builtin-lilu');
  });

  it('recursively strips sensitive credentials and personal study records from JSON', () => {
    const dirty = {
      name: '临床医学精选',
      apiKey: 'AIza-secret',
      geminiApiKey: 'gem-secret',
      customApiKey: 'sk-secret',
      password: 'pw',
      progressById: { q1: { wrongCount: 2 } },
      nested: {
        accessToken: 'tok-1',
        authHeader: 'Bearer abc',
        safeTitle: '第1章 呼吸系统',
      },
    };
    const cleaned = sanitizeSensitiveJsonForChat(dirty) as Record<string, unknown>;
    assert.equal(cleaned.name, '临床医学精选');
    assert.equal('apiKey' in cleaned, false);
    assert.equal('geminiApiKey' in cleaned, false);
    assert.equal('customApiKey' in cleaned, false);
    assert.equal('password' in cleaned, false);
    assert.equal('progressById' in cleaned, false);
    const nested = cleaned.nested as Record<string, unknown>;
    assert.equal('accessToken' in nested, false);
    assert.equal('authHeader' in nested, false);
    assert.equal(nested.safeTitle, '第1章 呼吸系统');
  });

  it('compresses and decompresses JSON/text via fflate and detects bank/character/spreadsheet uploads', () => {
    const bankJson = JSON.stringify({
      name: '诊断学核心题库',
      geminiApiKey: 'MUST_BE_STRIPPED',
      questions: [{ id: 'q1', stem: '测试题干', correctAnswers: ['A'] }],
    });
    const bankUpload = prepareTextOrJsonFileUpload('diag.json', bankJson, {
      parseBank: (text) => {
        const parsed = JSON.parse(text);
        return { name: parsed.name, questions: parsed.questions };
      },
    });
    assert.equal(bankUpload.fileKind, 'quiz_bank');
    assert.equal(bankUpload.compressed, true);
    assert.equal(bankUpload.summaryMeta?.questionCount, 1);
    const restoredBank = decompressGzipBase64ToText(bankUpload.payloadBase64);
    assert.equal(restoredBank.includes('MUST_BE_STRIPPED'), false);

    const charUpload = prepareTextOrJsonFileUpload(
      'rinya.json',
      JSON.stringify({ name: '凛夜', title: '急诊学姐', customApiKey: 'HIDE' }),
      {
        parseBank: () => {
          throw new Error('not bank');
        },
        parseCharacter: (text) => JSON.parse(text),
      }
    );
    assert.equal(charUpload.fileKind, 'character_card');
    assert.equal(
      decompressGzipBase64ToText(charUpload.payloadBase64).includes('HIDE'),
      false
    );

    const xlsxUpload = prepareBinaryFileUpload(
      'notes.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      new Uint8Array([80, 75, 3, 4])
    );
    assert.equal(xlsxUpload.fileKind, 'spreadsheet');
    assert.equal(xlsxUpload.compressed, false);

    const gz = compressTextToGzipBase64('内科学重点整理'.repeat(30));
    assert.ok(gz.storedBytes < gz.rawBytes);
    assert.equal(decompressGzipBase64ToText(gz.base64), '内科学重点整理'.repeat(30));

    assert.throws(
      () => prepareTextOrJsonFileUpload('big.txt', 'X'.repeat(CHAT_MAX_RAW_FILE_BYTES + 10)),
      /5 MB/
    );
  });

  it('builds question cards, grades inline options, and merges messages idempotently by seq', () => {
    const q: Question = {
      id: 'q-101',
      order: 1,
      chapterId: 'ch1',
      chapterLabel: '呼吸系统',
      type: 'multiple',
      stem: '下列支持 COPD 的指标有？',
      options: [
        { key: 'A', text: 'FEV1/FVC < 0.70' },
        { key: 'B', text: '长期吸烟史' },
        { key: 'C', text: '完全可逆' },
      ],
      correctAnswers: ['A', 'B'],
      answerSummary: 'A、B',
      explanation: '持续性气流受限。',
      keyPoint: 'COPD 肺功能',
      sourceSlide: '1',
    };
    const card = buildQuestionCardPayload(q, '临床医学概论', '呼吸系统', true);
    assert.equal(card.isQuizChallenge, true);
    assert.equal(gradeInlineQuestionOption(card, ['B', 'A']).isCorrect, true);
    assert.equal(gradeInlineQuestionOption(card, ['A']).isCorrect, false);

    const baseMsg = (id: string, seq: number, text: string): StudyChatMessage => ({
      id,
      seq,
      roomId: PUBLIC_LOBBY_ROOM_ID,
      senderClientId: 'u_test_1',
      senderName: '小李',
      avatarId: 'builtin-lilu',
      kind: 'text',
      text,
      createdAtMs: 1000 + seq,
      expiresAtMs: 5000 + seq,
      reactions: {},
    });

    const merged = mergeIncomingMessages(
      [baseMsg('m2', 2, 'second'), baseMsg('m1', 1, 'first')],
      [baseMsg('m2', 2, 'second-updated'), baseMsg('m3', 3, 'third')]
    );
    assert.deepEqual(
      merged.map((m) => [m.id, m.seq, m.text]),
      [
        ['m1', 1, 'first'],
        ['m2', 2, 'second-updated'],
        ['m3', 3, 'third'],
      ]
    );
  });
});

describe('serverChatRoom: ChatRoomStore core mechanics & memory safeguards', () => {
  it('enforces 48h TTL, 200-message cap, incremental sinceSeq, and 30m idle room sweep', () => {
    let clock = 1_750_000_000_000;
    const store = new ChatRoomStore({ nowFn: () => clock, startCleanupTimer: false });

    for (let i = 1; i <= MAX_MESSAGES_PER_ROOM + 15; i += 1) {
      const res = store.addMessage({
        roomId: 'room-cap',
        senderClientId: 'u_alice_01',
        senderName: 'Alice',
        avatarId: 'builtin-lilu',
        kind: 'text',
        text: `msg-${i}`,
        bypassCooldown: true,
      });
      assert.equal(res.ok, true);
    }

    const fullSnap = store.getRoomSnapshot('room-cap');
    assert.equal(fullSnap.messages.length, MAX_MESSAGES_PER_ROOM);
    assert.equal(fullSnap.messages[0].seq, 16);
    assert.equal(fullSnap.latestSeq, MAX_MESSAGES_PER_ROOM + 15);

    const deltaSnap = store.getRoomSnapshot('room-cap', MAX_MESSAGES_PER_ROOM + 12);
    assert.equal(deltaSnap.incremental, true);
    assert.equal(deltaSnap.messages.length, 3);

    // Advance past 48h -> messages & idle room cleaned
    clock += CHAT_TTL_MS + ROOM_IDLE_TTL_MS + 1000;
    const sweep = store.sweepExpired();
    assert.equal(sweep.removedMessages, MAX_MESSAGES_PER_ROOM);
    assert.equal(sweep.removedRooms, 1);
    store.dispose();
  });

  it('enforces author-only recall, frees unreferenced files, toggles reactions, and grades quiz challenges', () => {
    let clock = 1_750_000_000_000;
    const store = new ChatRoomStore({ nowFn: () => clock, startCleanupTimer: false });

    // Upload file & attach to message
    const storedFile = store.storeFile({
      roomId: 'public-lobby',
      fileName: 'bank.json',
      mimeType: 'application/json; charset=utf-8',
      compressed: true,
      rawBytes: 120,
      buffer: Buffer.from('fake-gzip-bytes'),
    });
    assert.equal(storedFile.ok, true);
    if (!storedFile.ok) return;

    const fileMsg = store.addMessage({
      roomId: 'public-lobby',
      senderClientId: 'u_author_1',
      senderName: '作者',
      avatarId: 'builtin-mentor',
      kind: 'file',
      text: 'bank.json',
      filePayload: {
        fileId: storedFile.file.fileId,
        fileName: 'bank.json',
        fileKind: 'quiz_bank',
        mimeType: 'application/json; charset=utf-8',
        rawBytes: 120,
        storedBytes: storedFile.file.storedBytes,
        compressed: true,
      },
      bypassCooldown: true,
    });
    assert.equal(fileMsg.ok, true);
    if (!fileMsg.ok) return;

    // Non-author recall forbidden (403)
    const denied = store.deleteMessage('public-lobby', fileMsg.message.id, 'u_other_2');
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.status, 403);

    // Author recall succeeds & deletes unreferenced file
    const deleted = store.deleteMessage('public-lobby', fileMsg.message.id, 'u_author_1');
    assert.equal(deleted.ok, true);
    assert.equal(store.getFile(storedFile.file.fileId), null);

    // Quiz challenge voting + reactions
    const qMsg = store.addMessage({
      roomId: 'public-lobby',
      senderClientId: 'u_author_1',
      senderName: '出题人',
      avatarId: 'builtin-lilu',
      kind: 'question',
      text: '抢答题',
      questionPayload: {
        questionId: 'q1',
        bankName: '内科学',
        chapterTitle: '呼吸',
        type: 'single',
        stem: '中心性发绀特点？',
        options: [
          { key: 'A', text: '按摩消失' },
          { key: 'C', text: '按摩不消失' },
        ],
        answerSummary: 'C',
        explanation: '中心性发绀按摩不消失',
        isQuizChallenge: true,
      },
      bypassCooldown: true,
    });
    assert.equal(qMsg.ok, true);
    if (!qMsg.ok) return;

    const r1 = store.toggleReaction('public-lobby', qMsg.message.id, 'u_bob_01', '🔥');
    assert.equal(r1.ok, true);
    if (r1.ok) assert.deepEqual(r1.message.reactions['🔥'], ['u_bob_01']);

    const r2 = store.toggleReaction('public-lobby', qMsg.message.id, 'u_bob_01', '🔥');
    assert.equal(r2.ok, true);
    if (r2.ok) assert.equal(r2.message.reactions['🔥'], undefined);

    const voteWrong = store.submitQuizAnswer(
      'public-lobby',
      qMsg.message.id,
      'u_bob_01',
      'Bob',
      ['A']
    );
    assert.equal(voteWrong.ok, true);
    if (voteWrong.ok) {
      assert.equal(voteWrong.isCorrect, false);
      assert.equal(voteWrong.message.quizChallenge?.firstCorrectName, undefined);
    }

    const voteRight = store.submitQuizAnswer(
      'public-lobby',
      qMsg.message.id,
      'u_carol_01',
      'Carol',
      ['C']
    );
    assert.equal(voteRight.ok, true);
    if (voteRight.ok) {
      assert.equal(voteRight.isCorrect, true);
      assert.equal(voteRight.message.quizChallenge?.firstCorrectName, 'Carol');
      assert.equal(voteRight.message.quizChallenge?.totalVoters, 2);
      assert.equal(voteRight.message.quizChallenge?.optionCounts['A'], 1);
      assert.equal(voteRight.message.quizChallenge?.optionCounts['C'], 1);
    }

    // Duplicate vote by same clientId does not double-count
    const dupVote = store.submitQuizAnswer(
      'public-lobby',
      qMsg.message.id,
      'u_carol_01',
      'Carol',
      ['A']
    );
    assert.equal(dupVote.ok, true);
    if (dupVote.ok) {
      assert.equal(dupVote.alreadyVoted, true);
      assert.equal(dupVote.message.quizChallenge?.totalVoters, 2);
    }

    // Poke 10s cooldown
    const poke1 = store.pokeMember('public-lobby', 'u_bob_01', 'Bob', 'builtin-lilu', 'u_carol_01', 'Carol');
    assert.equal(poke1.ok, true);
    const poke2 = store.pokeMember('public-lobby', 'u_bob_01', 'Bob', 'builtin-lilu', 'u_carol_01', 'Carol');
    assert.equal(poke2.ok, false);
    if (!poke2.ok) assert.equal(poke2.status, 429);

    // Notice & Synced Pomodoro
    const notice = store.updateNotice('public-lobby', 'Carol', '今晚一起刷完呼吸系统 50 题！');
    assert.equal(notice?.text, '今晚一起刷完呼吸系统 50 题！');

    const pomoStart = store.updatePomodoro('public-lobby', {
      action: 'start',
      phase: 'focus',
      durationSec: 1500,
      startedBy: 'Carol',
    });
    assert.equal(pomoStart.active, true);
    assert.equal(pomoStart.endAtMs, clock + 1500_000);

    clock += 300_000; // 5 min later
    const pomoPause = store.updatePomodoro('public-lobby', {
      action: 'pause',
      startedBy: 'Carol',
    });
    assert.equal(pomoPause.active, false);
    assert.equal(pomoPause.paused, true);
    assert.equal(pomoPause.remainingSec, 1200);

    store.dispose();
  });

  it('enforces 5 MB single-file limit and 40 MB global file pool FIFO eviction', () => {
    const store = new ChatRoomStore({ startCleanupTimer: false });

    const tooBig = store.storeFile({
      roomId: 'public-lobby',
      fileName: 'huge.bin',
      mimeType: 'application/octet-stream',
      compressed: false,
      rawBytes: MAX_SINGLE_FILE_BYTES + 1,
      buffer: Buffer.alloc(MAX_SINGLE_FILE_BYTES + 1),
    });
    assert.equal(tooBig.ok, false);
    if (!tooBig.ok) assert.equal(tooBig.status, 413);

    // Upload ten 4.5 MB files (45 MB total) -> oldest files must be evicted FIFO under 40 MB cap
    const ids: string[] = [];
    const chunkSize = Math.floor(4.5 * 1024 * 1024);
    const chunkBuf = Buffer.alloc(chunkSize, 1);
    for (let i = 0; i < 10; i += 1) {
      const res = store.storeFile({
        roomId: 'public-lobby',
        fileName: `part_${i}.json`,
        mimeType: 'application/json',
        compressed: true,
        rawBytes: chunkSize,
        buffer: chunkBuf,
      });
      assert.equal(res.ok, true);
      if (res.ok) ids.push(res.file.fileId);
    }

    const stats = store.getPoolStats();
    assert.ok(stats.totalFilePoolBytes <= MAX_GLOBAL_FILE_POOL_BYTES);
    assert.equal(store.getFile(ids[0]), null, 'oldest file should be evicted FIFO');
    assert.notEqual(store.getFile(ids[ids.length - 1]), null, 'newest file should remain');
    store.dispose();
  });
});

describe('direct-connect domestic optimization & mobile viewport invariants', () => {
  it('removes Google Fonts, sets interactive-widget=resizes-content, binds room SSE strictly to open, and wires instant /leave beacons', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    assert.equal(html.includes('fonts.googleapis.com'), false);
    assert.equal(html.includes('fonts.gstatic.com'), false);
    assert.equal(html.includes('interactive-widget=resizes-content'), true);

    const drawerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/StudyChatRoomDrawer.tsx'),
      'utf8'
    );
    assert.equal(drawerSrc.includes('firebase'), false);
    assert.equal(drawerSrc.includes('Live2DPetCanvas'), false);
    assert.equal(drawerSrc.includes('dangerouslySetInnerHTML'), false);
    assert.equal(/\.scrollIntoView\s*\(/.test(drawerSrc), false);
    assert.equal(drawerSrc.includes('h-[92dvh]'), false);
    assert.equal(drawerSrc.includes('useBodyScrollLock'), true);
    assert.equal(drawerSrc.includes('hasOpenedOnce'), false);
    assert.equal(drawerSrc.includes('if (!open) return;'), true);
    assert.equal(drawerSrc.includes('computeMobileKeyboardViewport'), true);

    const clientSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/utils/chatRoomClient.ts'),
      'utf8'
    );
    assert.equal(clientSrc.includes('/leave'), true);
    assert.equal(clientSrc.includes('/site-presence/leave'), true);
    assert.equal(clientSrc.includes('connectionId'), true);
    assert.equal(clientSrc.includes('sendBeacon'), true);
    assert.equal(clientSrc.includes('pagehide'), true);
    assert.equal(clientSrc.includes('beforeunload'), true);

    const serverSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'serverChatRoom.ts'),
      'utf8'
    );
    assert.equal(serverSrc.includes('/api/chat/rooms/:roomId/leave'), true);
    assert.equal(serverSrc.includes('/api/chat/site-presence/leave'), true);
  });

  it('computeMobileKeyboardViewport ignores Android bottom-bar visualViewport offset (< 140px) and only pins true overlay keyboards (>= 140px)', () => {
    assert.equal(KEYBOARD_OVERLAP_THRESHOLD_PX, 140);

    // Desktop -> never writes inline height
    const desktop = computeMobileKeyboardViewport({
      isMobile: false,
      innerHeight: 900,
      visualViewportHeight: 600,
      visualViewportOffsetTop: 0,
    });
    assert.equal(desktop.hasKeyboardOverlay, false);
    assert.equal(desktop.height, null);

    // Android browser with hidden bottom nav bar (48-60px lag) when idle or natively resized
    const androidBottomBarLag = computeMobileKeyboardViewport({
      isMobile: true,
      innerHeight: 780,
      visualViewportHeight: 724,
      visualViewportOffsetTop: 0,
    });
    assert.equal(androidBottomBarLag.keyboardOverlapPx, 56);
    assert.equal(androidBottomBarLag.hasKeyboardOverlay, false);
    assert.equal(androidBottomBarLag.height, null);

    // Android with interactive-widget=resizes-content after keyboard shrank innerHeight natively
    const androidResizedKeyboard = computeMobileKeyboardViewport({
      isMobile: true,
      innerHeight: 460,
      visualViewportHeight: 410,
      visualViewportOffsetTop: 0,
    });
    assert.equal(androidResizedKeyboard.keyboardOverlapPx, 50);
    assert.equal(androidResizedKeyboard.hasKeyboardOverlay, false);
    assert.equal(androidResizedKeyboard.height, null);

    // Boundary: 139px still leaves pure fixed inset-0
    const belowThreshold = computeMobileKeyboardViewport({
      isMobile: true,
      innerHeight: 844,
      visualViewportHeight: 705,
      visualViewportOffsetTop: 0,
    });
    assert.equal(belowThreshold.keyboardOverlapPx, 139);
    assert.equal(belowThreshold.hasKeyboardOverlay, false);
    assert.equal(belowThreshold.height, null);

    // Boundary: 140px triggers overlay pinning
    const atThreshold = computeMobileKeyboardViewport({
      isMobile: true,
      innerHeight: 844,
      visualViewportHeight: 704,
      visualViewportOffsetTop: 0,
    });
    assert.equal(atThreshold.keyboardOverlapPx, 140);
    assert.equal(atThreshold.hasKeyboardOverlay, true);
    assert.equal(atThreshold.height, 704);

    // iOS Safari overlay keyboard (e.g. 320px covered + 12px offsetTop)
    const iosOverlayKeyboard = computeMobileKeyboardViewport({
      isMobile: true,
      innerHeight: 844,
      visualViewportHeight: 512,
      visualViewportOffsetTop: 12,
    });
    assert.equal(iosOverlayKeyboard.keyboardOverlapPx, 320);
    assert.equal(iosOverlayKeyboard.hasKeyboardOverlay, true);
    assert.equal(iosOverlayKeyboard.offsetTop, 12);
    assert.equal(iosOverlayKeyboard.height, 512);
  });
});

describe('serverChatRoom: instant connectionId /leave & 15s heartbeat dead-socket cleanup', () => {
  const createFakeSseResponse = (opts?: { throwOnPing?: boolean }) => {
    const writes: string[] = [];
    let ended = false;
    const res = {
      writableEnded: false,
      destroyed: false,
      socket: { destroyed: false },
      write(chunk: string) {
        if (opts?.throwOnPing && chunk.includes(': ping')) {
          throw new Error('EPIPE broken pipe');
        }
        writes.push(chunk);
        return true;
      },
      end() {
        ended = true;
        this.writableEnded = true;
      },
    };
    return {
      res: res as unknown as import('express').Response,
      raw: res,
      writes,
      isEnded: () => ended,
    };
  };

  it('uses 15s SSE heartbeat interval and removes member on natural single-tab disconnect', () => {
    assert.equal(SSE_PING_INTERVAL_MS, 15_000);
    const store = new ChatRoomStore({ startCleanupTimer: false });

    const alice = createFakeSseResponse();
    const bob = createFakeSseResponse();

    const detachAlice = store.attachSseClient(
      'public-lobby',
      'u_alice_01',
      'Alice',
      'builtin-lilu',
      0,
      alice.res
    );
    store.attachSseClient(
      'public-lobby',
      'u_bob_01',
      'Bob',
      'builtin-mentor',
      0,
      bob.res
    );

    assert.equal(store.getRoomSnapshot('public-lobby').members.length, 2);

    detachAlice();

    const remaining = store.getRoomSnapshot('public-lobby').members;
    assert.deepEqual(
      remaining.map((m) => m.clientId),
      ['u_bob_01']
    );

    const lastBobFrame = bob.writes[bob.writes.length - 1] ?? '';
    assert.match(lastBobFrame, /event: presence/);
    assert.equal(lastBobFrame.includes('u_alice_01'), false);

    store.dispose();
  });

  it('keeps member online when closing 1 of 2 tabs and marks offline when closing the 2nd tab', () => {
    const store = new ChatRoomStore({ startCleanupTimer: false });

    const tab1 = createFakeSseResponse();
    const tab2 = createFakeSseResponse();
    const peer = createFakeSseResponse();

    const detachTab1 = store.attachSseClient(
      'room-multi',
      'u_multi_01',
      '多标签同桌',
      'builtin-hanari',
      0,
      tab1.res
    );
    const detachTab2 = store.attachSseClient(
      'room-multi',
      'u_multi_01',
      '多标签同桌',
      'builtin-hanari',
      0,
      tab2.res
    );
    store.attachSseClient(
      'room-multi',
      'u_peer_01',
      '观察员',
      'builtin-rinya',
      0,
      peer.res
    );

    detachTab1();
    assert.equal(store.getRoomSnapshot('room-multi').members.length, 2);

    detachTab2();
    assert.deepEqual(
      store.getRoomSnapshot('room-multi').members.map((m) => m.clientId),
      ['u_peer_01']
    );

    store.dispose();
  });

  it('tracks site-wide online count across tabs independently of study chat rooms and supports matching cards', () => {
    const store = new ChatRoomStore({ startCleanupTimer: false });
    assert.equal(store.getSiteOnlineCount(), 0);

    const s1 = createFakeSseResponse();
    const s2 = createFakeSseResponse();
    const s3 = createFakeSseResponse();

    // Same clientId opens 2 browser tabs -> counts as 1 unique online user
    const detachA1 = store.attachSitePresenceClient('u_site_a', s1.res);
    const detachA2 = store.attachSitePresenceClient('u_site_a', s2.res);
    assert.equal(store.getSiteOnlineCount(), 1);

    // Distinct client joins -> site online count becomes 2 and broadcasts site_presence
    const detachB = store.attachSitePresenceClient('u_site_b', s3.res);
    assert.equal(store.getSiteOnlineCount(), 2);
    const lastS1 = s1.writes[s1.writes.length - 1] ?? '';
    assert.match(lastS1, /event: site_presence/);
    assert.ok(lastS1.includes('"onlineCount":2'));

    // Closing 1 of 2 tabs keeps count at 2
    detachA1();
    assert.equal(store.getSiteOnlineCount(), 2);

    // Closing 2nd tab drops count to 1
    detachA2();
    assert.equal(store.getSiteOnlineCount(), 1);

    // Room-only client (not on site presence stream) is still counted in site-wide total so site >= room always holds
    const roomOnlyRes = createFakeSseResponse();
    const detachRoomOnly = store.attachSseClient(
      'public-lobby',
      'u_room_only',
      '自习同桌',
      'builtin-lilu',
      0,
      roomOnlyRes.res
    );
    assert.equal(store.getSiteOnlineCount(), 2);
    assert.ok(store.getSiteOnlineCount() >= store.getRoomSnapshot('public-lobby').members.length);

    detachRoomOnly();
    assert.equal(store.getSiteOnlineCount(), 1);

    detachB();
    assert.equal(store.getSiteOnlineCount(), 0);

    // Matching question card payload carries subQuestions cleanly
    const matchingQ: Question = {
      id: 'qm-1',
      order: 1,
      chapterId: 'ch1',
      chapterLabel: '药理',
      type: 'matching',
      stem: '共用备选答案',
      options: [
        { key: 'A', text: '阿托品' },
        { key: 'B', text: '新斯的明' },
      ],
      subQuestions: [
        { id: 'sub-1', stem: '重症肌无力', answer: 'B' },
        { id: 'sub-2', stem: '有机磷解救', answer: 'A' },
      ],
      correctAnswers: ['B', 'A'],
      answerSummary: '1.B 2.A',
      explanation: '略',
      keyPoint: '胆碱药',
      sourceSlide: '',
    };
    const card = buildQuestionCardPayload(matchingQ, '临床药物治疗', '胆碱药', false);
    assert.equal(card.type, 'matching');
    assert.equal(card.subQuestions?.length, 2);

    store.dispose();
  });

  it('evicts orphaned temp files when oldest messages are truncated past MAX_MESSAGES_PER_ROOM', () => {
    const store = new ChatRoomStore({
      nowFn: () => 1_700_000_000_000,
      startCleanupTimer: false,
    });
    const stored = store.storeFile({
      roomId: 'public-lobby',
      fileName: 'old_bank.json',
      mimeType: 'application/json; charset=utf-8',
      compressed: true,
      rawBytes: 80,
      buffer: Buffer.from('evict-me-bytes'),
    });
    assert.equal(stored.ok, true);
    if (!stored.ok) return;

    const first = store.addMessage({
      roomId: 'public-lobby',
      senderClientId: 'u_trunc_1',
      senderName: '测试员',
      avatarId: 'builtin-lilu',
      kind: 'file',
      text: 'old_bank.json',
      filePayload: {
        fileId: stored.file.fileId,
        fileName: 'old_bank.json',
        fileKind: 'quiz_bank',
        mimeType: 'application/json; charset=utf-8',
        rawBytes: 80,
        storedBytes: stored.file.storedBytes,
        compressed: true,
      },
      bypassCooldown: true,
    });
    assert.equal(first.ok, true);
    assert.ok(store.getFile(stored.file.fileId));

    // Push MAX_MESSAGES_PER_ROOM text messages so the first file message is evicted
    for (let i = 0; i < MAX_MESSAGES_PER_ROOM; i += 1) {
      store.addMessage({
        roomId: 'public-lobby',
        senderClientId: 'u_trunc_1',
        senderName: '测试员',
        avatarId: 'builtin-lilu',
        kind: 'text',
        text: `fill-${i}`,
        bypassCooldown: true,
      });
    }

    assert.equal(store.getRoomSnapshot('public-lobby').messages.length, MAX_MESSAGES_PER_ROOM);
    assert.equal(store.getFile(stored.file.fileId), null);
    store.dispose();
  });

  it('precisely detaches by connectionId for both room /leave and site-presence /leave without cross-tab interference', () => {
    const store = new ChatRoomStore({ startCleanupTimer: false });

    const siteA1 = createFakeSseResponse();
    const siteA2 = createFakeSseResponse();
    const siteB = createFakeSseResponse();
    store.attachSitePresenceClient('u_alice_01', siteA1.res, 'sc_a1');
    store.attachSitePresenceClient('u_alice_01', siteA2.res, 'sc_a2');
    store.attachSitePresenceClient('u_bob_01', siteB.res, 'sc_b1');
    assert.equal(store.getSiteOnlineCount(), 2);

    const roomA1 = createFakeSseResponse();
    const roomA2 = createFakeSseResponse();
    const roomB = createFakeSseResponse();
    store.attachSseClient('public-lobby', 'u_alice_01', 'Alice', 'builtin-lilu', 0, roomA1.res, 'rc_a1');
    store.attachSseClient('public-lobby', 'u_alice_01', 'Alice', 'builtin-lilu', 0, roomA2.res, 'rc_a2');
    store.attachSseClient('public-lobby', 'u_bob_01', 'Bob', 'builtin-mentor', 0, roomB.res, 'rc_b1');
    assert.equal(store.getRoomSnapshot('public-lobby').members.length, 2);
    assert.equal(store.getSiteOnlineCount(), 2);

    // Wrong connectionId does nothing
    assert.equal(store.detachRoomClient('public-lobby', 'u_alice_01', 'rc_wrong'), false);
    assert.equal(store.getRoomSnapshot('public-lobby').members.length, 2);

    // Closing drawer tab 1 keeps tab 2 in room
    assert.equal(store.detachRoomClient('public-lobby', 'u_alice_01', 'rc_a1'), true);
    assert.equal(roomA1.isEnded(), true);
    assert.equal(store.getRoomSnapshot('public-lobby').members.length, 2);

    // Closing drawer tab 2 removes Alice from room immediately, while keeping siteOnlineCount at 2
    assert.equal(store.detachRoomClient('public-lobby', 'u_alice_01', 'rc_a2'), true);
    assert.deepEqual(
      store.getRoomSnapshot('public-lobby').members.map((m) => m.clientId),
      ['u_bob_01']
    );
    assert.equal(store.getSiteOnlineCount(), 2);
    const lastRoomB = roomB.writes[roomB.writes.length - 1] ?? '';
    assert.match(lastRoomB, /event: presence/);
    const dataLine = lastRoomB.split('\n').find((line) => line.startsWith('data: '));
    assert.ok(dataLine);
    const parsedPresence = JSON.parse(dataLine.slice(6)) as {
      members: Array<{ clientId: string }>;
      awayOnlineMembers?: Array<{ clientId: string }>;
    };
    assert.deepEqual(
      parsedPresence.members.map((m) => m.clientId),
      ['u_bob_01']
    );
    assert.deepEqual(
      (parsedPresence.awayOnlineMembers ?? []).map((m) => m.clientId),
      ['u_alice_01']
    );

    // Site leave: mismatched connectionId does nothing; closing 1 of 2 keeps count at 2; closing 2nd drops to 1
    assert.equal(store.detachSitePresenceClient('u_alice_01', 'sc_wrong'), false);
    assert.equal(store.detachSitePresenceClient('u_alice_01', 'sc_a1'), true);
    assert.equal(store.getSiteOnlineCount(), 2);
    assert.equal(store.detachSitePresenceClient('u_alice_01', 'sc_a2'), true);
    assert.equal(store.getSiteOnlineCount(), 1);
    const lastSiteB = siteB.writes[siteB.writes.length - 1] ?? '';
    assert.match(lastSiteB, /event: site_presence/);
    assert.ok(lastSiteB.includes('"onlineCount":1'));

    store.dispose();
  });

  it('detaches dead SSE connections immediately on 15s heartbeat tick (destroyed socket or write error)', (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const store = new ChatRoomStore({ startCleanupTimer: false });

    const deadSite = createFakeSseResponse();
    const healthySite = createFakeSseResponse();
    store.attachSitePresenceClient('u_dead_site', deadSite.res, 'sc_dead');
    store.attachSitePresenceClient('u_live_site', healthySite.res, 'sc_live');
    assert.equal(store.getSiteOnlineCount(), 2);

    const deadRoom = createFakeSseResponse({ throwOnPing: true });
    const healthyRoom = createFakeSseResponse();
    store.attachSseClient('public-lobby', 'u_dead_room', 'Ghost', 'builtin-lilu', 0, deadRoom.res, 'rc_dead');
    store.attachSseClient('public-lobby', 'u_live_room', 'Live', 'builtin-mentor', 0, healthyRoom.res, 'rc_live');
    assert.equal(store.getRoomSnapshot('public-lobby').members.length, 2);

    // Simulate broken socket on site stream while room stream throws on ping
    deadSite.raw.socket.destroyed = true;
    t.mock.timers.tick(SSE_PING_INTERVAL_MS);

    assert.equal(deadSite.isEnded(), true);
    assert.equal(deadRoom.isEnded(), true);
    assert.deepEqual(
      store.getRoomSnapshot('public-lobby').members.map((m) => m.clientId),
      ['u_live_room']
    );
    assert.equal(store.getSiteOnlineCount(), 2); // u_live_site + u_live_room

    store.dispose();
  });

  it('accepts both application/json and text/plain sendBeacon payloads on room and site /leave routes', async () => {
    const app = express();
    app.use(express.json({ limit: '1mb' }));
    const store = new ChatRoomStore({ startCleanupTimer: false });
    registerChatRoomRoutes(app, store);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const siteJson = createFakeSseResponse();
      const siteText = createFakeSseResponse();
      store.attachSitePresenceClient('u_http_1', siteJson.res, 'sc_http_1');
      store.attachSitePresenceClient('u_http_2', siteText.res, 'sc_http_2');
      assert.equal(store.getSiteOnlineCount(), 2);

      const rSite1 = await fetch(`${baseUrl}/api/chat/site-presence/leave`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: 'u_http_1', connectionId: 'sc_http_1' }),
      });
      assert.equal(rSite1.status, 200);
      assert.deepEqual(await rSite1.json(), { ok: true, removed: true, onlineCount: 1 });

      const rSite2 = await fetch(`${baseUrl}/api/chat/site-presence/leave`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ clientId: 'u_http_2', connectionId: 'sc_http_2' }),
      });
      assert.equal(rSite2.status, 200);
      assert.deepEqual(await rSite2.json(), { ok: true, removed: true, onlineCount: 0 });

      const roomJson = createFakeSseResponse();
      const roomText = createFakeSseResponse();
      store.attachSseClient('public-lobby', 'u_room_1', 'R1', 'builtin-lilu', 0, roomJson.res, 'rc_1');
      store.attachSseClient('public-lobby', 'u_room_2', 'R2', 'builtin-mentor', 0, roomText.res, 'rc_2');
      assert.equal(store.getRoomSnapshot('public-lobby').members.length, 2);

      const rRoom1 = await fetch(`${baseUrl}/api/chat/rooms/public-lobby/leave`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: 'u_room_1', connectionId: 'rc_1' }),
      });
      assert.equal(rRoom1.status, 200);
      assert.deepEqual(await rRoom1.json(), { ok: true, removed: true });

      const rRoom2 = await fetch(`${baseUrl}/api/chat/rooms/public-lobby/leave`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({ clientId: 'u_room_2', connectionId: 'rc_2' }),
      });
      assert.equal(rRoom2.status, 200);
      assert.deepEqual(await rRoom2.json(), { ok: true, removed: true });
      assert.equal(store.getRoomSnapshot('public-lobby').members.length, 0);

      // Invalid payload returns 400
      const rBad = await fetch(`${baseUrl}/api/chat/rooms/public-lobby/leave`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: 'not-json',
      });
      assert.equal(rBad.status, 400);
    } finally {
      store.dispose();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('connectRoomStream and connectSitePresenceStream attach connectionId and send /leave beacons on disconnect and pagehide', async () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevEventSource = (globalThis as { EventSource?: unknown }).EventSource;
    const prevNavigator = (globalThis as { navigator?: unknown }).navigator;

    const listeners = new Map<string, Set<(ev: Event) => void>>();
    const openedUrls: string[] = [];
    const closedCount = { value: 0 };
    const beacons: Array<{ url: string; body: string }> = [];

    class FakeEventSource {
      public onerror: (() => void) | null = null;
      constructor(url: string) {
        openedUrls.push(url);
      }
      addEventListener() {}
      close() {
        closedCount.value += 1;
      }
    }

    const fakeWindow = {
      addEventListener(type: string, fn: (ev: Event) => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: (ev: Event) => void) {
        listeners.get(type)?.delete(fn);
      },
    };

    const fakeNavigator = {
      sendBeacon(url: string, data: Blob | string) {
        if (typeof data === 'string') {
          beacons.push({ url, body: data });
        } else {
          void data.text().then((txt) => beacons.push({ url, body: txt }));
        }
        return true;
      },
    };

    Object.defineProperty(globalThis, 'window', { value: fakeWindow, configurable: true });
    Object.defineProperty(globalThis, 'EventSource', { value: FakeEventSource, configurable: true });
    Object.defineProperty(globalThis, 'navigator', { value: fakeNavigator, configurable: true });

    try {
      const disconnectRoom = connectRoomStream({
        roomId: 'public-lobby',
        clientId: 'u_client_01',
        nickname: '小李',
        avatarId: 'builtin-lilu',
        getSinceSeq: () => 5,
        handlers: {
          onInit: () => {},
          onMessageCreated: () => {},
          onMessageUpdated: () => {},
          onMessageDeleted: () => {},
          onPresence: () => {},
          onTyping: () => {},
          onPoke: () => {},
          onNoticeUpdated: () => {},
          onPomodoroUpdated: () => {},
        },
      });

      const disconnectSite = connectSitePresenceStream({
        clientId: 'u_client_01',
        onOnlineCount: () => {},
      });

      assert.equal(openedUrls.length, 2);
      const roomUrl = new URL(openedUrls[0], 'http://localhost');
      const siteUrl = new URL(openedUrls[1], 'http://localhost');
      const roomConnId = roomUrl.searchParams.get('connectionId');
      const siteConnId = siteUrl.searchParams.get('connectionId');
      assert.ok(roomConnId && roomConnId.startsWith('rc_'));
      assert.ok(siteConnId && siteConnId.startsWith('sc_'));
      assert.equal(roomUrl.searchParams.get('sinceSeq'), '5');

      // Disconnect room stream -> sends room /leave once and closes source
      disconnectRoom();
      // Dispatch pagehide -> sends site /leave once (room already removed listener)
      for (const fn of listeners.get('pagehide') ?? []) {
        fn({ type: 'pagehide' } as Event);
      }
      disconnectSite(); // Should NOT duplicate site /leave beacon

      await new Promise((r) => setTimeout(r, 10));

      assert.equal(beacons.length, 2);
      assert.equal(beacons[0].url, '/api/chat/rooms/public-lobby/leave');
      assert.deepEqual(JSON.parse(beacons[0].body), {
        clientId: 'u_client_01',
        connectionId: roomConnId,
      });
      assert.equal(beacons[1].url, '/api/chat/site-presence/leave');
      assert.deepEqual(JSON.parse(beacons[1].body), {
        clientId: 'u_client_01',
        connectionId: siteConnId,
      });
      assert.equal(closedCount.value, 2);
      assert.equal(listeners.get('pagehide')?.size ?? 0, 0);
      assert.equal(listeners.get('beforeunload')?.size ?? 0, 0);
    } finally {
      Object.defineProperty(globalThis, 'window', { value: prevWindow, configurable: true });
      Object.defineProperty(globalThis, 'EventSource', { value: prevEventSource, configurable: true });
      Object.defineProperty(globalThis, 'navigator', { value: prevNavigator, configurable: true });
    }
  });
});

describe('dual-layer presence & study room interactive features', () => {
  it('enforces secret-room privacy for awayOnlineMembers and updates live activityText', () => {
    const store = new ChatRoomStore();
    try {
      const makeFakeRes = () =>
        ({
          writableEnded: false,
          destroyed: false,
          headersSent: false,
          setHeader() {},
          flushHeaders() {},
          write() {
            return true;
          },
          end() {},
          on() {},
        }) as unknown as import('express').Response;

      // User A visits public lobby only and updates activity
      const detachSiteA = store.attachSitePresenceClient('u_alice', makeFakeRes(), 'sc_a', {
        nickname: 'Alice',
        avatarId: 'builtin-lilu',
        equippedTitle: '刷题之王',
        isGoldTitle: true,
        activityText: '刷「内科学」· 5连对',
      });
      const detachRoomA = store.attachSseClient(
        'public-lobby',
        'u_alice',
        'Alice',
        'builtin-lilu',
        0,
        makeFakeRes(),
        'rc_a'
      );
      // Alice leaves lobby drawer (still online on site)
      detachRoomA();

      // User B opens public lobby -> should see Alice in awayOnlineMembers
      store.attachSseClient(
        'public-lobby',
        'u_bob',
        'Bob',
        'builtin-mentor',
        0,
        makeFakeRes(),
        'rc_b'
      );
      const lobbySnap = store.getRoomSnapshot('public-lobby', 0);
      assert.equal(lobbySnap.inRoomMembers.some((m) => m.clientId === 'u_bob'), true);
      assert.equal(lobbySnap.awayOnlineMembers.some((m) => m.clientId === 'u_alice'), true);
      const aliceAway = lobbySnap.awayOnlineMembers.find((m) => m.clientId === 'u_alice');
      assert.equal(aliceAway?.activityText, '刷「内科学」· 5连对');
      assert.equal(aliceAway?.equippedTitle, '刷题之王');
      assert.equal(aliceAway?.isGoldTitle, true);

      // Secret room should NOT leak Alice who never visited it
      const secretSnap = store.getRoomSnapshot('secret-abcdef12', 0);
      assert.equal(secretSnap.awayOnlineMembers.some((m) => m.clientId === 'u_alice'), false);

      // Update Alice's live status
      const statusRes = store.updateSiteMemberStatus({
        clientId: 'u_alice',
        activityText: '发呆中',
      });
      assert.equal(statusRes.changed, true);
      const lobbySnap2 = store.getRoomSnapshot('public-lobby', 0);
      assert.equal(
        lobbySnap2.awayOnlineMembers.find((m) => m.clientId === 'u_alice')?.activityText,
        '发呆中'
      );

      detachSiteA();
    } finally {
      store.dispose();
    }
  });

  it('supports PK race lifecycle (create -> join -> answer -> finish + hardest question), consultation adopt, and note-card like', () => {
    const store = new ChatRoomStore();
    try {
      // 1. PK Race lifecycle
      const created = store.createPkRace({
        roomId: 'public-lobby',
        creatorClientId: 'u_host',
        creatorName: 'Host',
        avatarId: 'builtin-lilu',
        bankName: '内科学',
        title: '2题PK',
        perQuestionSec: 20,
        questions: [
          {
            questionId: 'pq1',
            stem: 'Q1?',
            type: 'single',
            options: [
              { key: 'A', text: 'OptA' },
              { key: 'B', text: 'OptB' },
            ],
            correctKeys: ['A'],
            answerSummary: 'A',
            explanation: 'Exp1',
          },
          {
            questionId: 'pq2',
            stem: 'Q2?',
            type: 'single',
            options: [
              { key: 'A', text: 'OptA' },
              { key: 'B', text: 'OptB' },
            ],
            correctKeys: ['B'],
            answerSummary: 'B',
            explanation: 'Exp2',
          },
        ],
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      const pkMsgId = created.message.id;

      const joined = store.joinPkRace('public-lobby', pkMsgId, {
        clientId: 'u_guest',
        nickname: 'Guest',
        avatarId: 'builtin-mentor',
      });
      assert.equal(joined.ok, true);

      const a1 = store.submitPkAnswer('public-lobby', pkMsgId, {
        clientId: 'u_host',
        nickname: 'Host',
        avatarId: 'builtin-lilu',
        questionIndex: 0,
        selectedKeys: ['A'],
        elapsedMs: 1200,
      });
      assert.equal(a1.ok && a1.isCorrect, true);

      const a2 = store.submitPkAnswer('public-lobby', pkMsgId, {
        clientId: 'u_host',
        nickname: 'Host',
        avatarId: 'builtin-lilu',
        questionIndex: 1,
        selectedKeys: ['A'], // wrong on Q2
        elapsedMs: 1500,
      });
      assert.equal(a2.ok && !a2.isCorrect, true);

      const fin = store.finishPkRace('public-lobby', pkMsgId, 'u_host');
      assert.equal(fin.ok, true);
      if (fin.ok) {
        assert.equal(fin.message.pkState?.hardestQuestionIndex, 1);
      }

      // 2. Consultation submit & author-only adopt
      const qMsg = store.addMessage({
        roomId: 'public-lobby',
        senderClientId: 'u_asker',
        senderName: 'Asker',
        avatarId: 'builtin-lilu',
        kind: 'question',
        text: '求助',
        bypassCooldown: true,
        questionPayload: {
          questionId: 'cq1',
          bankName: '药理',
          chapterTitle: '第一章',
          type: 'single',
          stem: 'β阻滞剂禁忌症？',
          options: [{ key: 'A', text: '哮喘' }],
          answerSummary: 'A',
          explanation: '支气管痉挛',
          consultMode: 'consult',
          stuckNote: '和α阻滞剂混淆',
        },
      });
      assert.equal(qMsg.ok, true);
      if (!qMsg.ok) return;

      const op = store.addConsultOpinion('public-lobby', qMsg.message.id, {
        clientId: 'u_helper',
        nickname: 'Helper',
        avatarId: 'builtin-hanari',
        text: '记住哮喘禁用普萘洛尔！',
      });
      assert.equal(op.ok, true);
      if (!op.ok) return;

      // Non-author cannot adopt
      const forbidden = store.adoptConsultOpinion(
        'public-lobby',
        qMsg.message.id,
        'u_helper',
        'Helper',
        op.opinion.id
      );
      assert.equal(forbidden.ok, false);

      // Author can adopt
      const adopted = store.adoptConsultOpinion(
        'public-lobby',
        qMsg.message.id,
        'u_asker',
        'Asker',
        op.opinion.id
      );
      assert.equal(adopted.ok, true);
      if (adopted.ok) {
        assert.equal(adopted.message.consultation?.adoptedOpinionId, op.opinion.id);
      }

      // 3. Note-card like toggle
      const nMsg = store.addMessage({
        roomId: 'public-lobby',
        senderClientId: 'u_helper',
        senderName: 'Helper',
        avatarId: 'builtin-hanari',
        kind: 'note_card',
        text: '口诀',
        bypassCooldown: true,
        noteCardPayload: {
          questionId: 'cq1',
          bankName: '药理',
          stemSummary: 'β阻滞剂禁忌',
          noteBody: '哮喘心衰重度缓，三忌牢记别踩坑',
          likedByClientIds: [],
        },
      });
      assert.equal(nMsg.ok, true);
      if (!nMsg.ok) return;

      const liked = store.toggleNoteCardLike('public-lobby', nMsg.message.id, 'u_asker');
      assert.equal(liked.ok && liked.message.noteCardPayload?.likedByClientIds.includes('u_asker'), true);
      const unliked = store.toggleNoteCardLike('public-lobby', nMsg.message.id, 'u_asker');
      assert.equal(unliked.ok && unliked.message.noteCardPayload?.likedByClientIds.length === 0, true);
    } finally {
      store.dispose();
    }
  });

  it('pushes room_unread snapshots and live events via site-wide SSE without joining room members', () => {
    const store = new ChatRoomStore({ startCleanupTimer: false });
    try {
      const makeMockRes = () => {
        const events: Array<{ event: string; data: Record<string, unknown> }> = [];
        const res = {
          writableEnded: false,
          destroyed: false,
          socket: { destroyed: false },
          write(chunk: string) {
            const eventMatch = /^event:\s*(\S+)\ndata:\s*(.+)$/m.exec(chunk);
            if (eventMatch) {
              events.push({
                event: eventMatch[1],
                data: JSON.parse(eventMatch[2]) as Record<string, unknown>,
              });
            }
            return true;
          },
          end() {
            res.writableEnded = true;
          },
        };
        return { res, events };
      };

      // Seed a public-lobby message + a system notice (system should be skipped)
      const seeded = store.addMessage({
        roomId: 'public-lobby',
        senderClientId: 'u_alice',
        senderName: 'Alice',
        avatarId: 'builtin-lilu',
        kind: 'text',
        text: '早安刷题啦',
        bypassCooldown: true,
      });
      assert.equal(seeded.ok, true);
      if (!seeded.ok) return;

      const sysMsg = store.addMessage({
        roomId: 'public-lobby',
        senderClientId: 'system',
        senderName: '系统',
        avatarId: 'builtin-lilu',
        kind: 'system',
        text: 'system ping',
        bypassCooldown: true,
      });
      assert.equal(sysMsg.ok, true);

      // Bob connects to site-presence SSE while drawer is closed (watching public-lobby)
      const bobMock = makeMockRes();
      const detachBob = store.attachSitePresenceClient(
        'u_bob',
        bobMock.res as unknown as Parameters<ChatRoomStore['attachSitePresenceClient']>[1],
        'conn_bob_1',
        { nickname: 'Bob', activeRoomId: 'public-lobby' }
      );

      // Initial snapshot carries latest non-system readable seq & sender metadata
      const initialFrame = bobMock.events.find((e) => e.event === 'site_presence');
      assert.ok(initialFrame);
      assert.equal(initialFrame.data.roomId, 'public-lobby');
      assert.equal(initialFrame.data.roomLatestSeq, seeded.message.seq);
      assert.equal(initialFrame.data.roomLastSenderClientId, 'u_alice');
      assert.equal(typeof initialFrame.data.roomLastMessageAtMs, 'number');

      // Crucial: watching via site-presence does NOT put Bob into room.members
      assert.equal(store.getRoomSnapshot('public-lobby').members.length, 0);

      // Alice sends a live message to public-lobby -> Bob receives room_unread
      bobMock.events.length = 0;
      const livePub = store.addMessage({
        roomId: 'public-lobby',
        senderClientId: 'u_alice',
        senderName: 'Alice',
        avatarId: 'builtin-lilu',
        kind: 'text',
        text: '第二条消息',
        bypassCooldown: true,
      });
      assert.equal(livePub.ok, true);
      if (!livePub.ok) return;
      const pubUnread = bobMock.events.filter((e) => e.event === 'room_unread');
      assert.equal(pubUnread.length, 1);
      assert.equal(pubUnread[0].data.roomId, 'public-lobby');
      assert.equal(pubUnread[0].data.seq, livePub.message.seq);
      assert.equal(pubUnread[0].data.senderClientId, 'u_alice');

      // Bob's own message and system messages MUST NOT emit room_unread to Bob
      bobMock.events.length = 0;
      store.addMessage({
        roomId: 'public-lobby',
        senderClientId: 'u_bob',
        senderName: 'Bob',
        avatarId: 'builtin-hanari',
        kind: 'text',
        text: '我自己发的',
        bypassCooldown: true,
      });
      store.addMessage({
        roomId: 'public-lobby',
        senderClientId: 'u_alice',
        senderName: '系统',
        avatarId: 'builtin-lilu',
        kind: 'system',
        text: '系统消息',
        bypassCooldown: true,
      });
      assert.equal(bobMock.events.filter((e) => e.event === 'room_unread').length, 0);

      // A secret room message MUST NOT trigger unread for Bob while watching public-lobby
      bobMock.events.length = 0;
      store.addMessage({
        roomId: 'secret-deadbeef01234567',
        senderClientId: 'u_alice',
        senderName: 'Alice',
        avatarId: 'builtin-lilu',
        kind: 'text',
        text: '暗号房消息1',
        bypassCooldown: true,
      });
      assert.equal(bobMock.events.filter((e) => e.event === 'room_unread').length, 0);

      // Switch Bob's activeRoomId via updateSiteMemberStatus (still NOT in room.members!)
      store.updateSiteMemberStatus({
        clientId: 'u_bob',
        activeRoomId: 'secret-deadbeef01234567',
      });
      assert.equal(store.getRoomSnapshot('secret-deadbeef01234567').members.length, 0);

      // Now Alice's secret room message triggers room_unread for Bob, while public-lobby does not
      bobMock.events.length = 0;
      store.addMessage({
        roomId: 'public-lobby',
        senderClientId: 'u_alice',
        senderName: 'Alice',
        avatarId: 'builtin-lilu',
        kind: 'text',
        text: '大厅消息忽略',
        bypassCooldown: true,
      });
      const liveSecret = store.addMessage({
        roomId: 'secret-deadbeef01234567',
        senderClientId: 'u_alice',
        senderName: 'Alice',
        avatarId: 'builtin-lilu',
        kind: 'text',
        text: '暗号房消息2',
        bypassCooldown: true,
      });
      assert.equal(liveSecret.ok, true);
      if (!liveSecret.ok) return;
      const secretUnread = bobMock.events.filter((e) => e.event === 'room_unread');
      assert.equal(secretUnread.length, 1);
      assert.equal(secretUnread[0].data.roomId, 'secret-deadbeef01234567');
      assert.equal(secretUnread[0].data.seq, liveSecret.message.seq);

      detachBob();
    } finally {
      store.dispose();
    }
  });

  it('loadActiveRoom returns most recent room from existing storage key and connectSitePresenceStream surfaces snapshot + live unread events', () => {
    const prevWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const prevEventSourceDesc = Object.getOwnPropertyDescriptor(globalThis, 'EventSource');
    const storageMap = new Map<string, string>();
    const listenersByType = new Map<string, Array<(ev: { data: string }) => void>>();
    let lastUrl = '';

    class MockEventSource {
      onerror: (() => void) | null = null;
      constructor(url: string) {
        lastUrl = url;
        listenersByType.clear();
      }
      addEventListener(type: string, cb: (ev: { data: string }) => void) {
        const list = listenersByType.get(type) ?? [];
        list.push(cb);
        listenersByType.set(type, list);
      }
      close() {}
    }

    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: {
          getItem: (k: string) => storageMap.get(k) ?? null,
          setItem: (k: string, v: string) => {
            storageMap.set(k, v);
          },
          removeItem: (k: string) => {
            storageMap.delete(k);
          },
        },
        addEventListener: () => {},
        removeEventListener: () => {},
      },
      configurable: true,
    });
    Object.defineProperty(globalThis, 'EventSource', {
      value: MockEventSource,
      configurable: true,
    });

    try {
      // Defaults to public lobby when storage is empty
      assert.equal(loadActiveRoom().roomId, PUBLIC_LOBBY_ROOM_ID);

      // Picks first entry from med_quiz_study_chat_rooms_v2
      storageMap.set(
        'med_quiz_study_chat_rooms_v2',
        JSON.stringify([
          {
            roomId: 'secret-1122334455667788',
            label: '暗号室 · 内科',
            passphrase: '内科',
            isPublic: false,
            lastVisitedAtMs: 2000,
          },
          {
            roomId: PUBLIC_LOBBY_ROOM_ID,
            label: PUBLIC_LOBBY_LABEL,
            passphrase: '',
            isPublic: true,
            lastVisitedAtMs: 1000,
          },
        ])
      );
      assert.equal(loadActiveRoom().roomId, 'secret-1122334455667788');

      const unreadEvents: Array<{
        roomId: string;
        seq: number;
        senderClientId: string;
        isSnapshot?: boolean;
      }> = [];
      let onlineCount = 0;

      const disconnect = connectSitePresenceStream({
        clientId: 'u_reader_1',
        activeRoomId: 'secret-1122334455667788',
        onOnlineCount: (c) => {
          onlineCount = c;
        },
        onRoomUnread: (ev) => {
          unreadEvents.push(ev);
        },
      });

      assert.match(lastUrl, /activeRoomId=secret-1122334455667788/);

      const emit = (event: string, data: Record<string, unknown>) => {
        for (const cb of listenersByType.get(event) ?? []) {
          cb({ data: JSON.stringify(data) });
        }
      };

      emit('site_presence', {
        onlineCount: 3,
        roomId: 'secret-1122334455667788',
        roomLatestSeq: 9,
        roomLastSenderClientId: 'u_alice',
        roomLastMessageAtMs: 50000,
      });
      emit('room_unread', {
        roomId: 'secret-1122334455667788',
        seq: 10,
        senderClientId: 'u_alice',
        createdAtMs: 60000,
      });

      assert.equal(onlineCount, 3);
      assert.equal(unreadEvents.length, 2);
      assert.deepEqual(unreadEvents[0], {
        roomId: 'secret-1122334455667788',
        seq: 9,
        senderClientId: 'u_alice',
        createdAtMs: 50000,
        isSnapshot: true,
      });
      assert.deepEqual(unreadEvents[1], {
        roomId: 'secret-1122334455667788',
        seq: 10,
        senderClientId: 'u_alice',
        createdAtMs: 60000,
        isSnapshot: false,
      });

      disconnect();
    } finally {
      if (prevWindowDesc) {
        Object.defineProperty(globalThis, 'window', prevWindowDesc);
      } else {
        delete (globalThis as { window?: unknown }).window;
      }
      if (prevEventSourceDesc) {
        Object.defineProperty(globalThis, 'EventSource', prevEventSourceDesc);
      } else {
        delete (globalThis as { EventSource?: unknown }).EventSource;
      }
    }
  });
});




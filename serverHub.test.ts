import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import {
  AsyncWriteQueue,
  BoundedFifoFileCache,
  classifyAnnouncementStatus,
  createHubEngine,
  filterAndSortActiveAnnouncements,
  validateHubUploadFileName,
  verifyAdminPasswordConstantTime,
  type AnnouncementItem,
  type GithubContentAdapter,
} from './serverHub.ts';

function makeAnn(partial: Partial<AnnouncementItem> & { id: string }): AnnouncementItem {
  return {
    title: `Title ${partial.id}`,
    content: 'Body',
    badge: '置顶通知',
    displayMode: 'modal',
    pinned: false,
    startAtMs: 1_000,
    endAtMs: null,
    attachments: [],
    createdAtMs: 1_000,
    updatedAtMs: 1_000,
    ...partial,
  };
}

test('announcement time-window filtering, sorting, and status classification preserve expired records', () => {
  const now = 10_000;
  const items: AnnouncementItem[] = [
    makeAnn({ id: 'scheduled', startAtMs: 15_000, endAtMs: null, pinned: true }),
    makeAnn({ id: 'expired', startAtMs: 1_000, endAtMs: 9_999, pinned: true }),
    makeAnn({ id: 'active-old', startAtMs: 1_000, endAtMs: 20_000, updatedAtMs: 2_000 }),
    makeAnn({ id: 'active-new', startAtMs: 1_000, endAtMs: null, updatedAtMs: 5_000 }),
    makeAnn({ id: 'active-pin', startAtMs: 10_000, endAtMs: 10_000, pinned: true, updatedAtMs: 1_500 }),
  ];

  assert.equal(classifyAnnouncementStatus(items[0], now), 'scheduled');
  assert.equal(classifyAnnouncementStatus(items[1], now), 'expired');
  assert.equal(classifyAnnouncementStatus(items[2], now), 'active');
  assert.equal(classifyAnnouncementStatus(items[4], now), 'active');

  const active = filterAndSortActiveAnnouncements(items, now);
  assert.deepEqual(
    active.map((a) => a.id),
    ['active-pin', 'active-new', 'active-old']
  );
  // Original array still holds expired & scheduled items (never physically deleted)
  assert.equal(items.length, 5);
});

test('constant-time admin auth, missing password guidance, and per-IP brute-force rate limiting', () => {
  assert.equal(verifyAdminPasswordConstantTime('secret123', 'secret123'), true);
  assert.equal(verifyAdminPasswordConstantTime('secret124', 'secret123'), false);
  assert.equal(verifyAdminPasswordConstantTime('', 'secret123'), false);
  assert.equal(verifyAdminPasswordConstantTime('secret123', ''), false);

  // Unconfigured password returns clear Chinese setup hint
  const unconfigured = createHubEngine({
    config: { adminPassword: '', githubToken: '', githubRepo: '', githubBranch: 'main' },
    githubAdapter: null,
  });
  const missingRes = unconfigured.verifyAdminFromHeader('anything', '1.2.3.4');
  assert.equal(missingRes.ok, false);
  if (!missingRes.ok) {
    assert.equal(missingRes.status, 503);
    assert.match(missingRes.error, /HUB_ADMIN_PASSWORD/);
  }

  // Configured password enforces 10 failures per 15 minutes per IP
  let fakeNow = 100_000;
  const engine = createHubEngine({
    config: { adminPassword: 'correct-horse', githubToken: '', githubRepo: '', githubBranch: 'main' },
    githubAdapter: null,
    now: () => fakeNow,
  });

  for (let i = 0; i < 10; i += 1) {
    const res = engine.verifyAdminFromHeader('wrong', '10.0.0.1');
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.status, 401);
  }
  // 11th attempt blocked even with correct password within 15 min window
  const blocked = engine.verifyAdminFromHeader('correct-horse', '10.0.0.1');
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.status, 429);

  // Different IP is unaffected and succeeds
  const otherIp = engine.verifyAdminFromHeader('correct-horse', '10.0.0.2');
  assert.equal(otherIp.ok, true);

  // After 15 minutes, first IP unblocks
  fakeNow += 15 * 60 * 1000 + 1;
  const unblocked = engine.verifyAdminFromHeader('correct-horse', '10.0.0.1');
  assert.equal(unblocked.ok, true);
});

test('AsyncWriteQueue serializes concurrent mutations and GitHub 409 conflict retries cleanly', async () => {
  const queue = new AsyncWriteQueue();
  const order: string[] = [];

  await Promise.all([
    queue.enqueue(async () => {
      order.push('start-1');
      await new Promise((r) => setTimeout(r, 25));
      order.push('end-1');
    }),
    queue.enqueue(async () => {
      order.push('start-2');
      await new Promise((r) => setTimeout(r, 5));
      order.push('end-2');
    }),
  ]);
  assert.deepEqual(order, ['start-1', 'end-1', 'start-2', 'end-2']);

  // Simulate GitHub 409 SHA conflict on first PUT, succeeding after re-fetch on second PUT
  const remoteFiles = new Map<string, { content: Buffer; sha: string }>();
  let putCalls = 0;
  const mockGithub: GithubContentAdapter = {
    async readFile(repoPath) {
      return remoteFiles.get(repoPath) ?? null;
    },
    async putFile(repoPath, content, _msg, sha) {
      putCalls += 1;
      if (repoPath === 'public-repo/index.json' && putCalls === 1) {
        // Pretend another instance wrote a different item right before us
        remoteFiles.set(repoPath, {
          content: Buffer.from(
            JSON.stringify({
              version: 1,
              allowPublicUpload: true,
              items: [
                {
                  id: 'remote-existing',
                  fileId: 'rf_remote',
                  title: 'Concurrent Remote Item',
                  description: '',
                  subject: '综合',
                  fileName: 'remote.txt',
                  fileKind: 'text_file',
                  mimeType: 'text/plain',
                  compressed: false,
                  rawBytes: 10,
                  storedBytes: 10,
                  sha256: 'deadbeef',
                  uploaderName: 'OtherUser',
                  uploaderClientId: 'other-cid',
                  featured: false,
                  downloadCount: 0,
                  upvoterClientIds: [],
                  createdAtMs: 1,
                  updatedAtMs: 1,
                },
              ],
              updatedAtMs: 2,
            }),
            'utf8'
          ),
          sha: 'sha-remote-2',
        });
        return { ok: false, conflict: true, status: 409, message: 'sha mismatch' };
      }
      const nextSha = `sha-${putCalls}-${sha ?? 'new'}`;
      remoteFiles.set(repoPath, { content, sha: nextSha });
      return { ok: true, sha: nextSha };
    },
    async deleteFile(repoPath) {
      remoteFiles.delete(repoPath);
    },
  };

  const engine = createHubEngine({
    config: { adminPassword: 'pw', githubToken: 'tok', githubRepo: 'u/r', githubBranch: 'main' },
    githubAdapter: mockGithub,
  });

  await engine.mutateRepo('add local item', (doc) => {
    doc.allowPublicUpload = false;
  });

  const doc = await engine.ensureRepoLoaded();
  assert.equal(putCalls, 2);
  assert.equal(doc.allowPublicUpload, false);
  // Merged with the concurrent remote item instead of overwriting it!
  assert.equal(doc.items.length, 1);
  assert.equal(doc.items[0].id, 'remote-existing');
});

test('upload filename whitelist, SHA-256 content dedupe, rate limit, allowPublicUpload, and delete ownership', async () => {
  // Whitelist checks
  for (const okName of [
    'bank.json',
    'sheet.xlsx',
    'data.csv',
    'notes.pdf',
    'doc.docx',
    'readme.txt',
    'guide.md',
    'pic.png',
    'photo.jpg',
    'scan.jpeg',
    'mindmap.webp',
  ]) {
    assert.equal(validateHubUploadFileName(okName).ok, true, `Should allow ${okName}`);
  }
  for (const badName of ['xss.html', 'evil.js', 'vector.svg', 'virus.exe', 'script.sh', 'noext']) {
    assert.equal(validateHubUploadFileName(badName).ok, false, `Should reject ${badName}`);
  }

  const engine = createHubEngine({
    config: { adminPassword: 'pw', githubToken: '', githubRepo: '', githubBranch: 'main' },
    githubAdapter: null,
  });

  // Upload 1: plain text
  const rawPayload = Buffer.from('医学统计学核心考点复习笔记', 'utf8');
  const first = await engine.createRepoItem({
    body: {
      title: '统计学笔记',
      subject: '医学统计',
      fileName: 'stats.txt',
      fileKind: 'text_file',
      mimeType: 'text/plain',
      compressed: false,
      rawBytes: rawPayload.byteLength,
      payloadBase64: rawPayload.toString('base64'),
      uploaderName: '同学A',
      uploaderClientId: 'cid-owner',
    },
    ip: '192.0.2.1',
    isAdmin: false,
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;

  // Upload 2: identical content gzipped with different filename -> SHA-256 dedupe blocks it!
  const gzPayload = zlib.gzipSync(rawPayload);
  const dup = await engine.createRepoItem({
    body: {
      title: '重复上传',
      subject: '医学统计',
      fileName: 'stats-copy.txt',
      fileKind: 'text_file',
      mimeType: 'text/plain',
      compressed: true,
      rawBytes: rawPayload.byteLength,
      payloadBase64: gzPayload.toString('base64'),
      uploaderName: '同学B',
      uploaderClientId: 'cid-other',
    },
    ip: '192.0.2.2',
    isAdmin: false,
  });
  assert.equal(dup.ok, false);
  if (!dup.ok) {
    assert.equal(dup.status, 409);
    assert.match(dup.error, /完全相同的文件/);
  }

  // Delete authorization: stranger rejected, owner allowed
  const strangerDel = await engine.deleteRepoItem({
    itemId: first.item.id,
    isAdmin: false,
    clientId: 'cid-stranger',
  });
  assert.equal(strangerDel.ok, false);
  if (!strangerDel.ok) assert.equal(strangerDel.status, 403);

  const ownerDel = await engine.deleteRepoItem({
    itemId: first.item.id,
    isAdmin: false,
    clientId: 'cid-owner',
  });
  assert.equal(ownerDel.ok, true);

  // Public upload rate limit: 5 uploads in 10 minutes allowed (1 already used above -> 4 more succeed, 6th fails; admin exempt)
  for (let i = 0; i < 4; i += 1) {
    const buf = Buffer.from(`unique-file-${i}`, 'utf8');
    const res = await engine.createRepoItem({
      body: {
        title: `File ${i}`,
        fileName: `f${i}.txt`,
        compressed: false,
        payloadBase64: buf.toString('base64'),
        uploaderClientId: 'cid-owner',
      },
      ip: '192.0.2.1',
      isAdmin: false,
    });
    assert.equal(res.ok, true);
  }
  const sixth = await engine.createRepoItem({
    body: {
      title: 'File 6',
      fileName: 'f6.txt',
      compressed: false,
      payloadBase64: Buffer.from('unique-file-6', 'utf8').toString('base64'),
      uploaderClientId: 'cid-owner',
    },
    ip: '192.0.2.1',
    isAdmin: false,
  });
  assert.equal(sixth.ok, false);
  if (!sixth.ok) assert.equal(sixth.status, 429);

  // Admin is exempt from rate limit and allowPublicUpload=false
  await engine.mutateRepo('pause public upload', (doc) => {
    doc.allowPublicUpload = false;
  });
  const pausedPublic = await engine.createRepoItem({
    body: {
      title: 'Blocked',
      fileName: 'b.txt',
      compressed: false,
      payloadBase64: Buffer.from('blocked-content', 'utf8').toString('base64'),
      uploaderClientId: 'cid-fresh',
    },
    ip: '192.0.2.99',
    isAdmin: false,
  });
  assert.equal(pausedPublic.ok, false);
  if (!pausedPublic.ok) assert.equal(pausedPublic.status, 403);

  const adminUpload = await engine.createRepoItem({
    body: {
      title: 'Admin File',
      fileName: 'admin.txt',
      compressed: false,
      payloadBase64: Buffer.from('admin-content', 'utf8').toString('base64'),
      uploaderClientId: 'cid-owner',
    },
    ip: '192.0.2.1',
    isAdmin: true,
  });
  assert.equal(adminUpload.ok, true);
});

test('BoundedFifoFileCache evicts oldest entries once capacity is exceeded', () => {
  const cache = new BoundedFifoFileCache(1024);
  cache.set('a', Buffer.alloc(600, 1));
  cache.set('b', Buffer.alloc(400, 2));
  assert.equal(cache.size(), 2);
  assert.equal(cache.getCurrentBytes(), 1000);

  cache.set('c', Buffer.alloc(500, 3));
  assert.equal(cache.get('a'), undefined);
  assert.ok(cache.get('b'));
  assert.ok(cache.get('c'));
  assert.equal(cache.getCurrentBytes(), 900);
});

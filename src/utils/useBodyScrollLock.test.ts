import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  acquireBodyScrollLock,
  getBodyScrollLockCount,
} from './useBodyScrollLock.ts';

describe('useBodyScrollLock: reentrant document scroll lock', () => {
  it('supports nested lock acquisitions, locks body at -scrollY, and restores scrollY instantaneously on final release', () => {
    const scrollCalls: Array<{ x: number; y: number; scrollBehaviorAtCall: string }> = [];

    const htmlStyle: Record<string, string> = {
      overflow: '',
      overscrollBehavior: '',
      scrollBehavior: 'smooth',
    };
    const bodyStyle: Record<string, string> = {
      position: '',
      top: '',
      left: '',
      right: '',
      width: '',
      overflow: '',
      overscrollBehavior: '',
    };

    const prevWindow = (globalThis as Record<string, unknown>).window;
    const prevDocument = (globalThis as Record<string, unknown>).document;

    try {
      (globalThis as Record<string, unknown>).window = {
        scrollY: 420,
        pageYOffset: 420,
        scrollTo(x: number, y: number) {
          scrollCalls.push({
            x,
            y,
            scrollBehaviorAtCall: htmlStyle.scrollBehavior,
          });
        },
      };
      (globalThis as Record<string, unknown>).document = {
        documentElement: { style: htmlStyle, scrollTop: 420 },
        body: { style: bodyStyle },
      };

      assert.equal(getBodyScrollLockCount(), 0);

      // Acquire lock #1 (outer modal)
      const release1 = acquireBodyScrollLock();
      assert.equal(getBodyScrollLockCount(), 1);
      assert.equal(htmlStyle.overflow, 'hidden');
      assert.equal(htmlStyle.overscrollBehavior, 'none');
      assert.equal(bodyStyle.position, 'fixed');
      assert.equal(bodyStyle.top, '-420px');
      assert.equal(bodyStyle.overflow, 'hidden');
      assert.equal(bodyStyle.overscrollBehavior, 'none');

      // Acquire lock #2 (nested modal) — should NOT overwrite saved scrollY or release early
      ((globalThis as Record<string, unknown>).window as { scrollY: number }).scrollY = 0;
      const release2 = acquireBodyScrollLock();
      assert.equal(getBodyScrollLockCount(), 2);
      assert.equal(bodyStyle.top, '-420px');

      // Releasing nested lock #2 keeps body locked
      release2();
      assert.equal(getBodyScrollLockCount(), 1);
      assert.equal(bodyStyle.position, 'fixed');
      assert.equal(scrollCalls.length, 0);

      // Idempotent double-release of lock #2 must not underflow
      release2();
      assert.equal(getBodyScrollLockCount(), 1);

      // Releasing final lock #1 restores styles and scrollY instantaneously with scrollBehavior='auto'
      release1();
      assert.equal(getBodyScrollLockCount(), 0);
      assert.equal(htmlStyle.overflow, '');
      assert.equal(htmlStyle.overscrollBehavior, '');
      assert.equal(htmlStyle.scrollBehavior, 'smooth');
      assert.equal(bodyStyle.position, '');
      assert.equal(bodyStyle.top, '');
      assert.equal(scrollCalls.length, 1);
      assert.deepEqual(scrollCalls[0], {
        x: 0,
        y: 420,
        scrollBehaviorAtCall: 'auto',
      });
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = prevWindow;
      }
      if (prevDocument === undefined) {
        delete (globalThis as Record<string, unknown>).document;
      } else {
        (globalThis as Record<string, unknown>).document = prevDocument;
      }
    }
  });
});

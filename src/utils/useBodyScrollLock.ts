import { useEffect } from 'react';

interface SavedScrollStyles {
  scrollY: number;
  htmlOverflow: string;
  htmlOverscroll: string;
  htmlScrollBehavior: string;
  bodyPosition: string;
  bodyTop: string;
  bodyLeft: string;
  bodyRight: string;
  bodyWidth: string;
  bodyOverflow: string;
  bodyOverscroll: string;
}

let lockCount = 0;
let savedStyles: SavedScrollStyles | null = null;

/**
 * Acquires a reentrant document scroll lock (safe for nested modals/drawers).
 * Returns a one-shot release function.
 */
export function acquireBodyScrollLock(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  lockCount += 1;
  if (lockCount === 1) {
    const html = document.documentElement;
    const body = document.body;
    const scrollY =
      window.scrollY || window.pageYOffset || html.scrollTop || 0;

    savedStyles = {
      scrollY,
      htmlOverflow: html.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      htmlScrollBehavior: html.style.scrollBehavior,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
      bodyOverflow: body.style.overflow,
      bodyOverscroll: body.style.overscrollBehavior,
    };

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0 && savedStyles) {
      const snapshot = savedStyles;
      savedStyles = null;
      const html = document.documentElement;
      const body = document.body;

      html.style.overflow = snapshot.htmlOverflow;
      html.style.overscrollBehavior = snapshot.htmlOverscroll;
      body.style.position = snapshot.bodyPosition;
      body.style.top = snapshot.bodyTop;
      body.style.left = snapshot.bodyLeft;
      body.style.right = snapshot.bodyRight;
      body.style.width = snapshot.bodyWidth;
      body.style.overflow = snapshot.bodyOverflow;
      body.style.overscrollBehavior = snapshot.bodyOverscroll;

      // Temporarily disable smooth scrolling so scrollY restores instantaneously without visual flicker
      html.style.scrollBehavior = 'auto';
      window.scrollTo(0, snapshot.scrollY);
      html.style.scrollBehavior = snapshot.htmlScrollBehavior;
    }
  };
}

/** Exposes current lock count (useful for unit tests & diagnostics). */
export function getBodyScrollLockCount(): number {
  return lockCount;
}

/**
 * Locks background page scroll while `locked` is true.
 * Supports nested/concurrent modals cleanly via module-level reference counting.
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;
    const release = acquireBodyScrollLock();
    return () => {
      release();
    };
  }, [locked]);
}

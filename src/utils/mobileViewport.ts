/**
 * Mobile visualViewport soft-keyboard overlap calculator shared by
 * StudyChatRoomDrawer and AiTutorWidget.
 *
 * Why a 140px overlap threshold?
 * - On Android browsers with a bottom navigation bar (e.g. Chrome/Edge/Quark/Via)
 *   combined with `interactive-widget=resizes-content`, opening the soft keyboard
 *   natively shrinks the layout viewport (`window.innerHeight` and `fixed inset-0`
 *   already sit flush above the keyboard), while `window.visualViewport.height`
 *   can still lag by 48–60px for the hidden bottom bar. Unconditionally writing
 *   `height: visualViewport.height` leaves a 48–60px gap showing the page behind.
 * - On iOS Safari (or browsers where the keyboard overlays an unshrunk layout
 *   viewport), `innerHeight - (vv.height + vv.offsetTop)` is >= 140px (typically
 *   260–340px). Only in that case should the outer fixed container apply inline
 *   `top: vv.offsetTop` and `height: vv.height`.
 */

export const KEYBOARD_OVERLAP_THRESHOLD_PX = 140;

export interface MobileKeyboardViewportInput {
  isMobile: boolean;
  innerHeight: number;
  visualViewportHeight: number | null;
  visualViewportOffsetTop: number;
}

export interface MobileKeyboardViewportState {
  /** True ONLY when visualViewport is covered by an overlay keyboard (>= 140px). */
  hasKeyboardOverlay: boolean;
  /** Overlap in CSS pixels between layout viewport bottom and visualViewport bottom. */
  keyboardOverlapPx: number;
  /** Inline top offset (px) when hasKeyboardOverlay is true; 0 otherwise. */
  offsetTop: number;
  /** Inline height (px) ONLY when hasKeyboardOverlay is true; null means pure `fixed inset-0`. */
  height: number | null;
}

export function computeMobileKeyboardViewport(
  input: MobileKeyboardViewportInput
): MobileKeyboardViewportState {
  if (
    !input.isMobile ||
    input.visualViewportHeight === null ||
    !Number.isFinite(input.visualViewportHeight) ||
    !Number.isFinite(input.innerHeight)
  ) {
    return {
      hasKeyboardOverlay: false,
      keyboardOverlapPx: 0,
      offsetTop: 0,
      height: null,
    };
  }

  const vvHeight = Math.max(200, Math.round(input.visualViewportHeight));
  const vvOffsetTop = Math.max(
    0,
    Number.isFinite(input.visualViewportOffsetTop)
      ? Math.round(input.visualViewportOffsetTop)
      : 0
  );
  const keyboardOverlapPx = Math.max(
    0,
    Math.round(input.innerHeight - (vvHeight + vvOffsetTop))
  );

  if (keyboardOverlapPx >= KEYBOARD_OVERLAP_THRESHOLD_PX) {
    return {
      hasKeyboardOverlay: true,
      keyboardOverlapPx,
      offsetTop: vvOffsetTop,
      height: vvHeight,
    };
  }

  return {
    hasKeyboardOverlay: false,
    keyboardOverlapPx,
    offsetTop: 0,
    height: null,
  };
}

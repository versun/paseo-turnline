import { useEffect } from "react";
import { Platform, type ScrollView as NativeScrollView } from "react-native";

export const HORIZONTAL_DRAG_SLOP_PX = 6;
const WHEEL_LINE_HEIGHT_PX = 16;

/* Minimal DOM shapes (the tsconfig has no DOM lib): just what the web-only
 * mouse-scroll hook touches. */
export type DomEventListener = (event: unknown) => void;
export type DomEventTarget = {
  addEventListener(
    type: string,
    listener: DomEventListener,
    options?: boolean | { passive?: boolean },
  ): void;
  removeEventListener(
    type: string,
    listener: DomEventListener,
    options?: boolean | { passive?: boolean },
  ): void;
};
export type DomMouseEvent = {
  button: number;
  buttons?: number;
  clientX: number;
  stopPropagation(): void;
  preventDefault(): void;
};
export type DomWheelEvent = {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey?: boolean;
  preventDefault(): void;
};
export type DomScroller = DomEventTarget & {
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
};

/**
 * Converts a predominantly vertical wheel event into a horizontal scroll delta
 * in pixels. Returns `null` for pinch-zoom (`ctrlKey`), zero vertical delta,
 * or gestures that are already predominantly horizontal.
 */
export function wheelDeltaToHorizontalPx(
  event: { deltaX: number; deltaY: number; deltaMode: number; ctrlKey?: boolean },
  viewportWidth: number,
): number | null {
  if (event.ctrlKey || event.deltaY === 0 || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
    return null;
  }
  const scale =
    event.deltaMode === 1
      ? WHEEL_LINE_HEIGHT_PX
      : event.deltaMode === 2
        ? Math.max(viewportWidth, 1)
        : 1;
  return event.deltaY * scale;
}

/**
 * Whether a horizontal scroller can still consume a wheel delta in its
 * direction. Translating a vertical wheel into horizontal scrolling must not
 * swallow the event once the scroller is pinned at the edge the delta pushes
 * toward — the gesture should fall through to vertical page scrolling there.
 */
export function canConsumeHorizontalWheelDelta(
  position: { scrollLeft: number; scrollWidth: number; clientWidth: number },
  deltaX: number,
): boolean {
  if (deltaX === 0) return false;
  const maxScroll = Math.max(position.scrollWidth - position.clientWidth, 0);
  if (maxScroll <= 1) return false;
  return deltaX > 0 ? position.scrollLeft < maxScroll - 1 : position.scrollLeft > 1;
}

/**
 * Desktop-web mouse drag-to-scroll state machine for a horizontal scroller.
 * Ignores presses when the scroller does not overflow, latches into drag mode
 * once pointer movement crosses `slopPx` (preventing reversal dead zones),
 * auto-ends if the primary button is released off-window, and suppresses only
 * the single trailing click after an actual drag.
 */
export function createHorizontalDragScroll(
  callbacks: {
    canScroll(): boolean;
    scrollBy(deltaX: number): void;
  },
  slopPx = HORIZONTAL_DRAG_SLOP_PX,
) {
  let active = false;
  let hasDragged = false;
  let lastX = 0;
  let accumulated = 0;
  let suppressClick = false;
  let suppressTimer: ReturnType<typeof setTimeout> | null = null;

  const clearSuppressTimer = () => {
    if (suppressTimer !== null) {
      clearTimeout(suppressTimer);
      suppressTimer = null;
    }
  };

  const endDrag = () => {
    if (!active) return;
    active = false;
    hasDragged = false;
    if (suppressClick) {
      clearSuppressTimer();
      suppressTimer = setTimeout(() => {
        suppressTimer = null;
        suppressClick = false;
      }, 0);
    }
  };

  return {
    down(event: { button: number; clientX: number }): boolean {
      if (event.button !== 0 || !callbacks.canScroll()) return false;
      clearSuppressTimer();
      suppressClick = false;
      active = true;
      hasDragged = false;
      lastX = event.clientX;
      accumulated = 0;
      return true;
    },
    move(event: { clientX: number; buttons?: number }): boolean {
      if (!active) return false;
      if (typeof event.buttons === "number" && (event.buttons & 1) === 0) {
        endDrag();
        return false;
      }
      const delta = event.clientX - lastX;
      lastX = event.clientX;
      if (hasDragged) {
        if (delta !== 0) callbacks.scrollBy(-delta);
        return true;
      }
      accumulated += delta;
      if (Math.abs(accumulated) < slopPx) return false;
      hasDragged = true;
      suppressClick = true;
      callbacks.scrollBy(-accumulated);
      return true;
    },
    up() {
      endDrag();
    },
    shouldSuppressClick(): boolean {
      if (!suppressClick) return false;
      suppressClick = false;
      clearSuppressTimer();
      return true;
    },
    dispose() {
      active = false;
      hasDragged = false;
      suppressClick = false;
      clearSuppressTimer();
    },
  };
}

/**
 * Attaches vertical-wheel-to-horizontal-scroll and click-and-drag scrolling to
 * a DOM horizontal scroller. Returns a cleanup function.
 */
export function attachHorizontalMouseScroll(
  scroller: DomScroller,
  doc: DomEventTarget,
  win?: DomEventTarget,
): () => void {
  const canScroll = () => scroller.scrollWidth > scroller.clientWidth + 1;
  const drag = createHorizontalDragScroll({
    canScroll,
    scrollBy: (deltaX) => {
      scroller.scrollLeft += deltaX;
    },
  });

  const onWheel: DomEventListener = (event) => {
    if (!canScroll()) return;
    const wheel = event as DomWheelEvent;
    const delta = wheelDeltaToHorizontalPx(wheel, scroller.clientWidth);
    if (delta === null) return;
    // Pinned at the edge this delta pushes toward: leave the event's default
    // alone so the wheel keeps scrolling the page vertically.
    if (!canConsumeHorizontalWheelDelta(scroller, delta)) return;
    wheel.preventDefault();
    scroller.scrollLeft += delta;
  };
  const onMouseDown: DomEventListener = (event) => {
    drag.down(event as DomMouseEvent);
  };
  const onMouseMove: DomEventListener = (event) => {
    const mouse = event as DomMouseEvent;
    if (drag.move(mouse)) mouse.preventDefault();
  };
  const onMouseUp: DomEventListener = () => {
    drag.up();
  };
  const onClickCapture: DomEventListener = (event) => {
    if (!drag.shouldSuppressClick()) return;
    const mouse = event as DomMouseEvent;
    mouse.stopPropagation();
    mouse.preventDefault();
  };

  scroller.addEventListener("wheel", onWheel, { passive: false });
  scroller.addEventListener("mousedown", onMouseDown);
  doc.addEventListener("mousemove", onMouseMove);
  doc.addEventListener("mouseup", onMouseUp);
  win?.addEventListener("blur", onMouseUp);
  scroller.addEventListener("click", onClickCapture, true);

  return () => {
    drag.dispose();
    scroller.removeEventListener("wheel", onWheel);
    scroller.removeEventListener("mousedown", onMouseDown);
    doc.removeEventListener("mousemove", onMouseMove);
    doc.removeEventListener("mouseup", onMouseUp);
    win?.removeEventListener("blur", onMouseUp);
    scroller.removeEventListener("click", onClickCapture, true);
  };
}

/**
 * Desktop-web horizontal scrolling for a horizontal ScrollView. React Native
 * Web scrollers only scroll natively for touch drags, trackpad deltaX and
 * shift+wheel: a plain mouse has no way to scroll when the indicator is
 * hidden. Adds vertical-wheel translation and mouse drag-to-scroll (via
 * `createHorizontalDragScroll`), only while the scroller actually overflows.
 * No-op off the DOM web.
 */
export function useHorizontalMouseScroll(
  ref: { current: NativeScrollView | null },
  active = true,
) {
  useEffect(() => {
    if (!active || Platform.OS !== "web") return;
    const host = globalThis as { document?: DomEventTarget; window?: DomEventTarget };
    const doc = host.document;
    if (!doc) return;
    const node = ref.current as unknown as {
      getScrollableNode?: () => unknown;
    } | null;
    const raw = typeof node?.getScrollableNode === "function" ? node.getScrollableNode() : node;
    const element = raw as Partial<DomScroller> | null | undefined;
    if (
      !element ||
      typeof element.addEventListener !== "function" ||
      typeof element.removeEventListener !== "function" ||
      typeof element.scrollLeft !== "number" ||
      typeof element.scrollWidth !== "number" ||
      typeof element.clientWidth !== "number"
    ) {
      return;
    }
    return attachHorizontalMouseScroll(element as DomScroller, doc, host.window);
  }, [ref, active]);
}

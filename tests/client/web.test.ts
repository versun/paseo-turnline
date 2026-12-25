import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  attachHorizontalMouseScroll,
  canConsumeHorizontalWheelDelta,
  createHorizontalDragScroll,
  HORIZONTAL_DRAG_SLOP_PX,
  wheelDeltaToHorizontalPx,
  type DomEventListener,
  type DomEventTarget,
  type DomScroller,
} from "../../client/web";

function createFakeEventTarget(): DomEventTarget & {
  emit(type: string, event: unknown): void;
  listenerCount(type: string): number;
} {
  const listeners = new Map<string, Set<DomEventListener>>();
  return {
    addEventListener(type, listener) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    emit(type, event) {
      for (const listener of listeners.get(type) ?? []) {
        listener(event);
      }
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

describe("horizontal mouse scroll helpers", () => {
  it("converts vertical wheel deltas to horizontal pixels and ignores pinch/horizontal", () => {
    assert.equal(wheelDeltaToHorizontalPx({ deltaX: 0, deltaY: 40, deltaMode: 0 }, 300), 40);
    assert.equal(wheelDeltaToHorizontalPx({ deltaX: 0, deltaY: 2, deltaMode: 1 }, 300), 32);
    assert.equal(wheelDeltaToHorizontalPx({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 300), 300);
    assert.equal(
      wheelDeltaToHorizontalPx({ deltaX: 0, deltaY: 40, deltaMode: 0, ctrlKey: true }, 300),
      null,
    );
    assert.equal(wheelDeltaToHorizontalPx({ deltaX: 50, deltaY: 20, deltaMode: 0 }, 300), null);
    assert.equal(wheelDeltaToHorizontalPx({ deltaX: 0, deltaY: 0, deltaMode: 0 }, 300), null);
  });

  it("checks edge boundaries before consuming horizontal wheel deltas", () => {
    // Non-overflowing scroller never consumes
    assert.equal(
      canConsumeHorizontalWheelDelta({ scrollLeft: 0, scrollWidth: 300, clientWidth: 300 }, 20),
      false,
    );
    // At left edge: can scroll right, cannot scroll left
    assert.equal(
      canConsumeHorizontalWheelDelta({ scrollLeft: 0, scrollWidth: 500, clientWidth: 300 }, 20),
      true,
    );
    assert.equal(
      canConsumeHorizontalWheelDelta({ scrollLeft: 0, scrollWidth: 500, clientWidth: 300 }, -20),
      false,
    );
    // At right edge: can scroll left, cannot scroll right
    assert.equal(
      canConsumeHorizontalWheelDelta({ scrollLeft: 200, scrollWidth: 500, clientWidth: 300 }, 20),
      false,
    );
    assert.equal(
      canConsumeHorizontalWheelDelta({ scrollLeft: 200, scrollWidth: 500, clientWidth: 300 }, -20),
      true,
    );
  });

  it("latches drag past slop threshold and suppresses only the trailing click", () => {
    let scrolled = 0;
    const drag = createHorizontalDragScroll({
      canScroll: () => true,
      scrollBy: (dx) => {
        scrolled += dx;
      },
    });

    // Small movement under slop does not drag or suppress click
    assert.equal(drag.down({ button: 0, clientX: 100 }), true);
    assert.equal(drag.move({ clientX: 100 - (HORIZONTAL_DRAG_SLOP_PX - 1), buttons: 1 }), false);
    drag.up();
    assert.equal(scrolled, 0);
    assert.equal(drag.shouldSuppressClick(), false);

    // Movement past slop scrolls and suppresses a single trailing click
    assert.equal(drag.down({ button: 0, clientX: 100 }), true);
    assert.equal(drag.move({ clientX: 80, buttons: 1 }), true);
    assert.equal(scrolled, 20);
    drag.up();
    assert.equal(drag.shouldSuppressClick(), true);
    assert.equal(drag.shouldSuppressClick(), false);
    drag.dispose();
  });

  it("wires wheel pass-through, drag scroll, click suppression, and cleanup on DOM scroller", () => {
    const scrollerTarget = createFakeEventTarget();
    const doc = createFakeEventTarget();
    const win = createFakeEventTarget();
    const scroller: DomScroller & typeof scrollerTarget = Object.assign(scrollerTarget, {
      scrollLeft: 0,
      scrollWidth: 500,
      clientWidth: 200,
    });

    const cleanup = attachHorizontalMouseScroll(scroller, doc, win);

    // Vertical wheel right scrolls horizontally and prevents default
    let wheelPrevented = false;
    scroller.emit("wheel", {
      deltaX: 0,
      deltaY: 50,
      deltaMode: 0,
      preventDefault() {
        wheelPrevented = true;
      },
    });
    assert.equal(wheelPrevented, true);
    assert.equal(scroller.scrollLeft, 50);

    // At right edge, vertical wheel passes through to page
    scroller.scrollLeft = 300;
    let edgePrevented = false;
    scroller.emit("wheel", {
      deltaX: 0,
      deltaY: 50,
      deltaMode: 0,
      preventDefault() {
        edgePrevented = true;
      },
    });
    assert.equal(edgePrevented, false);

    // Click-and-drag scrolls and suppresses the subsequent click
    scroller.scrollLeft = 100;
    scroller.emit("mousedown", {
      button: 0,
      clientX: 150,
      preventDefault() {},
      stopPropagation() {},
    });
    let movePrevented = false;
    doc.emit("mousemove", {
      button: 0,
      buttons: 1,
      clientX: 120,
      preventDefault() {
        movePrevented = true;
      },
      stopPropagation() {},
    });
    assert.equal(movePrevented, true);
    assert.equal(scroller.scrollLeft, 130);
    doc.emit("mouseup", {});

    let clickPrevented = false;
    let clickStopped = false;
    scroller.emit("click", {
      button: 0,
      clientX: 120,
      preventDefault() {
        clickPrevented = true;
      },
      stopPropagation() {
        clickStopped = true;
      },
    });
    assert.equal(clickPrevented, true);
    assert.equal(clickStopped, true);

    // Cleanup removes all listeners
    cleanup();
    assert.equal(scroller.listenerCount("wheel"), 0);
    assert.equal(scroller.listenerCount("mousedown"), 0);
    assert.equal(scroller.listenerCount("click"), 0);
    assert.equal(doc.listenerCount("mousemove"), 0);
    assert.equal(doc.listenerCount("mouseup"), 0);
    assert.equal(win.listenerCount("blur"), 0);
  });
});

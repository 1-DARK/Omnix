import { useEffect, type RefObject } from "react";

const EDGE = 52;
const SWIPE = 64;
const DIRECTION_SLOP = 12;
const CONTROL =
  "dialog, .bar, .tools, input, textarea, select, [contenteditable]";

export function useSidebarSwipe(
  app: RefObject<HTMLDivElement | null>,
  collapsed: boolean,
  collapse: (closed: boolean) => void,
  narrow: () => boolean,
) {
  useEffect(() => {
    const root = app.current;
    if (!root) return;
    let gesture: { id: number; x: number; y: number } | undefined;
    const clear = () => {
      gesture = undefined;
    };
    const direction = collapsed ? 1 : -1;

    function start(event: TouchEvent) {
      clear();
      if (
        !narrow() ||
        event.touches.length !== 1 ||
        !(event.target instanceof Element) ||
        event.target.closest(CONTROL)
      )
        return;
      const first = event.touches[0];
      if (
        collapsed
          ? first.clientX > EDGE
          : !event.target.closest("aside, .scrim")
      )
        return;
      gesture = { id: first.identifier, x: first.clientX, y: first.clientY };
    }

    function move(event: TouchEvent) {
      if (!gesture) return;
      const current = event.touches[0];
      if (event.touches.length !== 1 || current.identifier !== gesture.id)
        return clear();
      const dx = (current.clientX - gesture.x) * direction;
      const dy = Math.abs(current.clientY - gesture.y);
      if (dy > DIRECTION_SLOP && dy >= Math.abs(dx)) return clear();
      if (dx < -DIRECTION_SLOP) return clear();
      // Claim horizontal motion before WebView starts native document panning.
      if (dx > 3 && dx > dy * 1.5 && event.cancelable)
        event.preventDefault();
    }

    function end(event: TouchEvent) {
      const start = gesture;
      clear();
      if (!start || event.touches.length || !narrow()) return;
      const last = Array.from(event.changedTouches).find(
        (touch) => touch.identifier === start.id,
      );
      if (!last) return;
      const dx = (last.clientX - start.x) * direction;
      const dy = Math.abs(last.clientY - start.y);
      if (dx < SWIPE || dx < dy * 1.5) return;
      if (event.cancelable) event.preventDefault();
      collapse(!collapsed);
    }

    // Only a deliberate horizontal swipe is consumed; scrolling and two-finger zoom stay native to the viewer.
    root.addEventListener("touchstart", start, { passive: true });
    root.addEventListener("touchmove", move, { passive: false });
    root.addEventListener("touchend", end, { passive: false });
    root.addEventListener("touchcancel", clear);
    return () => {
      root.removeEventListener("touchstart", start);
      root.removeEventListener("touchmove", move);
      root.removeEventListener("touchend", end);
      root.removeEventListener("touchcancel", clear);
    };
  }, [app, collapse, collapsed, narrow]);
}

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
    const canStart = (target: Element | null, x: number) =>
      narrow() &&
      target &&
      !target.closest(CONTROL) &&
      (collapsed ? x <= EDGE : Boolean(target.closest("aside, .scrim")));
    const isSwipe = (dx: number, dy: number) =>
      dx * direction >= SWIPE && dx * direction >= Math.abs(dy) * 1.5;

    function start(event: TouchEvent) {
      clear();
      if (event.touches.length !== 1 || !(event.target instanceof Element))
        return;
      const first = event.touches[0];
      if (!canStart(event.target, first.clientX)) return;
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
      if (dx > 3 && dx > dy * 1.5 && event.cancelable) event.preventDefault();
    }

    function end(event: TouchEvent) {
      const start = gesture;
      clear();
      if (!start || event.touches.length || !narrow()) return;
      const last = Array.from(event.changedTouches).find(
        (touch) => touch.identifier === start.id,
      );
      if (!last) return;
      if (!isSwipe(last.clientX - start.x, last.clientY - start.y)) return;
      if (event.cancelable) event.preventDefault();
      collapse(!collapsed);
    }

    function nativeSwipe(event: Event) {
      const { x, y, dx, dy } = (event as CustomEvent).detail ?? {};
      if (![x, y, dx, dy].every(Number.isFinite) || !isSwipe(dx, dy)) return;
      if (canStart(document.elementFromPoint(x, y), x)) collapse(!collapsed);
    }

    // Only a deliberate horizontal swipe is consumed; scrolling and two-finger zoom stay native to the viewer.
    root.addEventListener("touchstart", start, { passive: true });
    root.addEventListener("touchmove", move, { passive: false });
    root.addEventListener("touchend", end, { passive: false });
    root.addEventListener("touchcancel", clear);
    window.addEventListener("omnix-sidebar-swipe", nativeSwipe);
    return () => {
      root.removeEventListener("touchstart", start);
      root.removeEventListener("touchmove", move);
      root.removeEventListener("touchend", end);
      root.removeEventListener("touchcancel", clear);
      window.removeEventListener("omnix-sidebar-swipe", nativeSwipe);
    };
  }, [app, collapse, collapsed, narrow]);
}

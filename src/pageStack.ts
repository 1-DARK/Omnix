import type { Page } from "./render";

// Keep a lightweight slot for every page, but only keep nearby canvases and text layers.
export function pageStack(
  pages: Page[],
  stage: HTMLElement,
  stack: HTMLElement,
  onPage: (index: number, host?: HTMLElement) => void,
) {
  stack.className = "pageStack";
  const slots = pages.map(({ label }, index) => {
    const slot = document.createElement("section");
    slot.dataset.page = String(index);
    slot.setAttribute("aria-label", label);
    stack.append(slot);
    return slot;
  });
  const nearby = new Set<number>();
  const pending = new Set<number>();
  const loaded = new Map<number, HTMLElement>();
  let current = -1;
  let stopped = false;
  let frame = 0;
  let firstWidth = 0;
  const print = matchMedia("print");

  function focus(index: number) {
    if (index === current) return;
    slots[current]?.removeAttribute("data-current");
    current = index;
    slots[current].setAttribute("data-current", "");
    onPage(current, loaded.get(current));
  }

  function locate() {
    frame = 0;
    if (!stage.clientHeight || print.matches) return;
    const middle = stage.getBoundingClientRect().top + stage.clientHeight / 2;
    let low = 0,
      high = slots.length - 1;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (slots[mid].getBoundingClientRect().bottom < middle) low = mid + 1;
      else high = mid;
    }
    if (stage.scrollTop <= 1) low = 0;
    else if (stage.scrollTop + stage.clientHeight >= stage.scrollHeight - 1)
      low = slots.length - 1;
    focus(low);
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(locate);
  }

  function resize() {
    if (!stage.clientWidth || !firstWidth || print.matches) return;
    const width = matchMedia("(max-width: 620px)").matches
      ? stage.clientWidth - 22
      : Infinity;
    stack.style.zoom = String(Math.min(1, width / firstWidth));
    schedule();
  }

  function discard(index: number) {
    const host = loaded.get(index);
    if (!host) return;
    const slot = slots[index];
    // Preserve measured dimensions when a page leaves the render window.
    if (host.offsetHeight) slot.style.height = `${host.offsetHeight}px`;
    host.remove();
    for (const canvas of host.querySelectorAll("canvas"))
      canvas.width = canvas.height = 0;
    loaded.delete(index);
    if (index === current) onPage(index);
  }

  async function render(index: number) {
    pending.add(index);
    const host = document.createElement("div");
    try {
      await pages[index].draw(host);
    } catch (error) {
      host.className = "empty";
      host.textContent = String(error);
    } finally {
      pending.delete(index);
    }
    if (stopped) return;
    if (nearby.has(index)) {
      const slot = slots[index];
      slot.replaceChildren(host);
      slot.style.height = "auto";
      loaded.set(index, host);
      const width = host.offsetWidth;
      if (width && host.offsetHeight && host.className !== "empty") {
        if (!firstWidth) {
          firstWidth = width;
          stack.style.setProperty("--page-width", `${width}px`);
          stack.style.setProperty("--page-height", `${host.offsetHeight}px`);
          resize();
        }
        // Landscape and portrait pages can share a single document.
        slot.style.setProperty("--page-width", `${width}px`);
        slot.style.setProperty("--relative-fit", String(firstWidth / width));
      }
      if (index === current) onPage(index, host);
      schedule();
    }
    pump();
  }
  function pump() {
    for (const index of nearby) {
      if (pending.size >= (firstWidth ? 2 : 1)) break;
      if (!loaded.has(index) && !pending.has(index)) void render(index);
    }
  }
  const observer = new IntersectionObserver(
    (entries) => {
      if (stopped || print.matches) return;
      for (const entry of entries) {
        const index = Number((entry.target as HTMLElement).dataset.page);
        if (entry.isIntersecting) nearby.add(index);
        else {
          nearby.delete(index);
          discard(index);
        }
      }
      pump();
    },
    { root: stage, rootMargin: "320px 0px" },
  );
  const size = new ResizeObserver(resize);
  size.observe(stage);
  for (const slot of slots) observer.observe(slot);
  stage.addEventListener("scroll", schedule, { passive: true });
  focus(0);
  return {
    jump(index: number) {
      const slot = slots[index];
      if (!slot) return;
      stage.scrollBy({
        top:
          slot.getBoundingClientRect().top -
          stage.getBoundingClientRect().top -
          10,
      });
      focus(index);
    },
    dispose() {
      stopped = true;
      cancelAnimationFrame(frame);
      stage.removeEventListener("scroll", schedule);
      observer.disconnect();
      size.disconnect();
    },
  };
}

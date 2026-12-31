import type { Page } from "./render";

export function readerInsets(mount: HTMLElement) {
  // Computed padding is in CSS pixels before zoom. Allow two pixels for rounding.
  const style = getComputedStyle(mount);
  return {
    x: parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + 2,
    y: parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + 2,
  };
}

// Keep a lightweight slot for every page, but only keep nearby canvases and text layers.
export function pageStack(
  pages: Page[],
  stage: HTMLElement,
  stack: HTMLElement,
  onPage: (index: number, host?: HTMLElement) => void,
  options: { rotation?: number; fitPage?: boolean; initialPage?: number } = {},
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
  let firstHeight = 0;
  let fitPage = options.fitPage ?? false;
  const measured = new Map<number, { width: number; height: number }>();
  let initialPage = options.initialPage ?? 0;
  // Keep the requested page until its first layout is measured and fitted.
  let scrollingToInitial = initialPage > 0;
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
    if (!stage.clientHeight || print.matches || scrollingToInitial) return;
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

  function resize(changed?: number) {
    if (!stage.clientWidth || !firstWidth || print.matches) return;
    const mobile = matchMedia("(max-width: 620px)").matches;
    if (!stack.parentElement) return;
    const inset = readerInsets(stack.parentElement);
    const width = Math.max(1, stage.clientWidth - inset.x);
    const height = Math.max(1, stage.clientHeight - inset.y);
    const base = Math.min(
      1,
      mobile || fitPage ? width / firstWidth : 1,
      fitPage ? height / firstHeight : 1,
    );
    stack.style.zoom = String(base);
    const changedSize =
      changed === undefined ? undefined : measured.get(changed);
    const entries =
      changed !== undefined && changedSize
        ? [[changed, changedSize] as const]
        : measured;
    for (const [index, size] of entries) {
      const normal = mobile ? firstWidth / size.width : 1;
      const fitted =
        Math.min(1, width / size.width, height / size.height) / base;
      slots[index].style.setProperty(
        "--relative-fit",
        String(fitPage ? fitted : normal),
      );
    }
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
      await pages[index].draw(host, options.rotation);
    } catch (error) {
      host.className = "empty";
      host.textContent = String(error);
    } finally {
      pending.delete(index);
    }
    if (stopped) return;
    if (nearby.has(index) || (scrollingToInitial && index === initialPage)) {
      const slot = slots[index];
      slot.replaceChildren(host);
      slot.style.height = "auto";
      loaded.set(index, host);
      const width = host.offsetWidth;
      if (width && host.offsetHeight && host.className !== "empty") {
        if (!firstWidth) {
          firstWidth = width;
          firstHeight = host.offsetHeight;
          stack.style.setProperty("--page-width", `${width}px`);
          stack.style.setProperty("--page-height", `${firstHeight}px`);
        }
        // Landscape and portrait pages can share a single document.
        slot.style.setProperty("--page-width", `${width}px`);
        measured.set(index, { width, height: host.offsetHeight });
        resize(index);
      }
      if (scrollingToInitial) {
        jump(initialPage);
        if (index === initialPage) scrollingToInitial = false;
      }
      if (index === current) onPage(index, host);
      schedule();
    }
    pump();
  }
  function pump() {
    const candidates = scrollingToInitial ? [initialPage, ...nearby] : nearby;
    for (const index of candidates) {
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
  const size = new ResizeObserver(() => resize());
  size.observe(stage);
  for (const slot of slots) observer.observe(slot);
  stage.addEventListener("scroll", schedule, { passive: true });
  function jump(index: number) {
    const slot = slots[index];
    if (!slot) return;
    stage.scrollBy({
      top:
        slot.getBoundingClientRect().top -
        stage.getBoundingClientRect().top -
        10,
    });
    focus(index);
  }
  focus(initialPage);
  return {
    jump(index: number) {
      scrollingToInitial = false;
      initialPage = index;
      jump(index);
    },
    setFitPage(value: boolean) {
      if (fitPage === value) return;
      fitPage = value;
      resize();
      jump(current);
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

import { useEffect, useLayoutEffect, useState, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Minus,
  Search,
  Bookmark,
  ArrowDown,
  ArrowUp,
  Ellipsis,
  Share2,
  Save,
  Printer,
  X,
} from "lucide-react";
import {
  useStore,
  nameOf,
  change,
  warn,
  category,
  androidFileAction,
  desktop,
  type Tab,
} from "./files";
import { prepare, type DocumentView } from "./render";
import { pageStack } from "./pageStack";

function highlight(root: Node, query: string) {
  const marks: HTMLElement[] = [];
  if (!query) return marks;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walk.nextNode())
    if (walk.currentNode.parentElement?.tagName !== "STYLE")
      nodes.push(walk.currentNode as Text);
  const exp = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  for (const node of nodes) {
    const fragment = document.createDocumentFragment();
    let last = 0;
    for (const match of node.data.matchAll(exp)) {
      fragment.append(node.data.slice(last, match.index));
      const mark = document.createElement("mark");
      mark.textContent = match[0];
      mark.style.cssText = "background:#ffe28a;color:inherit";
      marks.push(mark);
      fragment.append(mark);
      last = match.index + match[0].length;
    }
    if (last) {
      fragment.append(node.data.slice(last));
      node.replaceWith(fragment);
    }
  }
  return marks;
}
type ZoomFocus = {
  host: HTMLElement;
  x: number;
  y: number;
  clientX: number;
  clientY: number;
};
const clampZoom = (zoom: number) =>
  Math.min(300, Math.max(30, Math.round(zoom)));

function pinchPoints(touches: TouchList) {
  const [a, b] = [touches[0], touches[1]];
  return {
    distance: Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY),
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
  };
}

function FileActions({ path }: { path: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const share = androidFileAction(path, "share");
  if (!share) return null;
  const close = () => dialog.current?.close();
  return (
    <>
      <button
        title="File actions"
        aria-label="File actions"
        onClick={() => dialog.current?.showModal()}
      >
        <Ellipsis />
      </button>
      <dialog ref={dialog} className="fileActions" aria-label="File actions">
        <header>
          <h2>File actions</h2>
          <button
            className="icon"
            title="Close file actions"
            aria-label="Close file actions"
            onClick={close}
          >
            <X />
          </button>
        </header>
        <a href={share} onClick={close}>
          <Share2 /> Share file
        </a>
        <a href={androidFileAction(path, "save")} onClick={close}>
          <Save /> Save as
        </a>
        <a href={androidFileAction(path, "print")} onClick={close}>
          <Printer /> Print current page
        </a>
      </dialog>
    </>
  );
}

export default function Viewer({ tab, active }: { tab: Tab; active: boolean }) {
  const [doc, init] = useState<DocumentView>(),
    [page, setPage] = useState(0),
    [visiblePage, setVisiblePage] = useState<HTMLElement>(),
    [zoomState, scale] = useState<{ level: number; focus?: ZoomFocus }>({
      level: 100,
    }),
    [error, fail] = useState(""),
    [content, show] = useState<HTMLElement>(),
    [query, find] = useState(""),
    [marks, results] = useState<HTMLElement[]>([]),
    [index, select] = useState(0),
    [matches, filter] = useState<number[]>([]);
  const mount = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const appliedZoom = useRef(100);
  const lastFocus = useRef<ZoomFocus | undefined>(undefined);
  const zoom = zoomState.level;
  const problem = tab.error || error;
  const entry = useStore((s) => s.rows.find((r) => r.path === tab.path));
  const pages = doc?.pages || [];
  const image = category(tab.path) === "Images";
  const continuous =
    !desktop && pages.length > 1 && ["pdf", "docx"].includes(tab.engine);
  const stack = useRef<ReturnType<typeof pageStack> | undefined>(undefined);
  const followMatch = useRef(true);
  function go(index: number) {
    if (stack.current) stack.current.jump(index);
    else setPage(index);
  }
  // Fit fixed-layout pages to the phone before applying the user's pinch zoom.
  useLayoutEffect(() => {
    const scroller = stage.current;
    if (
      continuous ||
      !active ||
      !scroller ||
      !content ||
      !["pdf", "docx"].includes(tab.engine)
    )
      return;
    const fit = () => {
      const width = content.offsetWidth;
      const available = scroller.clientWidth - 22; // mobile padding plus rounding allowance
      content.style.zoom =
        matchMedia("(max-width: 620px)").matches && width && available > 0
          ? String(Math.min(1, available / width))
          : "";
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [active, content, tab.engine, continuous]);
  const adjust = (delta: number) =>
    scale(({ level }) => ({ level: delta ? clampZoom(level + delta) : 100 }));
  useLayoutEffect(() => {
    appliedZoom.current = zoomState.level;
    const focus = zoomState.focus;
    if (
      !focus ||
      focus === lastFocus.current ||
      focus.host !== content ||
      !active ||
      problem
    )
      return;
    lastFocus.current = focus;
    const rect = content.getBoundingClientRect();
    const ratio = zoomState.level / 100;
    stage.current?.scrollBy({
      left: rect.left + focus.x * ratio - focus.clientX,
      top: rect.top + focus.y * ratio - focus.clientY,
    });
  }, [zoomState, content, active, problem]);
  useEffect(() => {
    const scroller = stage.current;
    const host = content;
    if (!scroller || !active || !host || problem) return;
    let pinch:
      { distance: number; level: number; x: number; y: number } | undefined;
    const start = (event: TouchEvent) => {
      pinch = undefined;
      if (event.touches.length !== 2) return;
      const { distance, x, y } = pinchPoints(event.touches);
      if (distance <= 0) return;
      // Android WebView can send a non-cancelable touchstart even when touchmove is cancelable.
      if (event.cancelable) event.preventDefault();
      const level = appliedZoom.current;
      const rect = host.getBoundingClientRect();
      pinch = {
        distance,
        level,
        x: ((x - rect.left) * 100) / level,
        y: ((y - rect.top) * 100) / level,
      };
    };
    const move = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return;
      if (event.cancelable) event.preventDefault();
      const { distance, x, y } = pinchPoints(event.touches);
      scale({
        level: clampZoom((pinch.level * distance) / pinch.distance),
        focus: { host, x: pinch.x, y: pinch.y, clientX: x, clientY: y },
      });
    };
    const end = () => {
      pinch = undefined;
    };
    // Active listeners cancel only two-finger gestures; single-finger scrolling stays native.
    scroller.addEventListener("touchstart", start, { passive: false });
    scroller.addEventListener("touchmove", move, { passive: false });
    scroller.addEventListener("touchend", end);
    scroller.addEventListener("touchcancel", end);
    return () => {
      scroller.removeEventListener("touchstart", start);
      scroller.removeEventListener("touchmove", move);
      scroller.removeEventListener("touchend", end);
      scroller.removeEventListener("touchcancel", end);
    };
  }, [active, content, problem]);
  useEffect(() => {
    if (!tab.data) return;
    let gone = false,
      view: DocumentView | undefined;
    prepare(tab)
      .then((v) => {
        view = v;
        if (gone) v.dispose?.();
        else if (!v.pages.length) fail("No pages found");
        else init(v);
      })
      .catch((e) => fail(String(e)));
    return () => {
      gone = true;
      view?.dispose?.();
    };
  }, [tab]);
  const singlePage = continuous ? undefined : pages[page];
  useEffect(() => {
    if (!singlePage) return;
    let gone = false;
    fail("");
    show(undefined);
    const host = document.createElement("div");
    singlePage
      .draw(host)
      .then(() => {
        if (!gone) {
          mount.current!.replaceChildren(host);
          mount.current!.parentElement!.scrollTo(0, 0);
          show(host);
        }
      })
      .catch((e) => {
        if (!gone) fail(String(e));
      });
    return () => {
      gone = true;
    };
  }, [singlePage]);
  useLayoutEffect(() => {
    if (!continuous) return;
    const host = document.createElement("div");
    mount.current!.replaceChildren(host);
    show(host);
    stack.current = pageStack(
      pages,
      stage.current!,
      host,
      (index, pageHost) => {
        setPage(index);
        setVisiblePage(pageHost);
      },
    );
    return () => {
      stack.current?.dispose();
      stack.current = undefined;
    };
  }, [continuous, pages]);
  const searchHost = continuous ? visiblePage : content;
  useEffect(() => {
    const hits = searchHost
      ? highlight(searchHost.shadowRoot || searchHost, query)
      : [];
    results(hits);
    select(0);
    return () => {
      for (const m of hits) {
        const parent = m.parentNode;
        m.replaceWith(m.textContent || "");
        parent?.normalize();
      }
    };
  }, [searchHost, query]);
  useEffect(() => {
    filter([]);
    if (!query || !doc || doc.pages.length < 2) return;
    let stop = false;
    const timer = setTimeout(async () => {
      const hits: number[] = [];
      for (const [i, p] of doc.pages.entries()) {
        if (stop) return;
        try {
          if ((await p.text?.())?.toLowerCase().includes(query.toLowerCase()))
            hits.push(i);
        } catch {
          continue;
        }
      }
      if (!stop) {
        filter(hits);
        if (hits.length && !hits.includes(page)) {
          followMatch.current = true;
          go(hits[0]);
        }
      }
    }, 300);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [query, doc]);
  useEffect(() => {
    const m = marks[index];
    if (!m || !active) return;
    m.style.background = "#ffa941";
    if (!continuous || followMatch.current) {
      m.scrollIntoView({ block: "center", inline: "center" });
      followMatch.current = false;
    }
    return () => {
      m.style.background = "#ffe28a";
    };
  }, [marks, index, active, continuous]);
  function next(dir: number) {
    followMatch.current = true;
    if (matches.length && !matches.includes(page)) {
      go(
        dir > 0
          ? (matches.find((i) => i > page) ?? matches[0])
          : ([...matches].reverse().find((i) => i < page) ??
              matches[matches.length - 1]),
      );
    } else if (
      matches.length > 1 &&
      (index + dir < 0 || index + dir >= marks.length)
    )
      go(
        matches[
          (matches.indexOf(page) + dir + matches.length) % matches.length
        ],
      );
    else if (marks.length) select((index + dir + marks.length) % marks.length);
  }
  useEffect(() => {
    if (!active) return;
    function key(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey) {
        if (["+", "="].includes(e.key)) adjust(10);
        if (e.key === "-") adjust(-10);
        if (e.key === "0") adjust(0);
      } else if (!(e.target instanceof HTMLInputElement)) {
        if (e.key === "ArrowRight" && page + 1 < pages.length) go(page + 1);
        if (e.key === "ArrowLeft" && page > 0) go(page - 1);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [active, page, pages.length]);
  return (
    <main hidden={!active} className="viewer">
      <div className="tools">
        {pages.length > 1 && !continuous ? (
          <div className="pageNav">
            <button
              title="Previous page"
              disabled={!page}
              onClick={() => go(page - 1)}
            >
              <ChevronLeft />
            </button>
            <select
              aria-label="Page or sheet"
              value={page}
              onChange={(e) => go(+e.target.value)}
            >
              {pages.map((p, i) => (
                <option key={i} value={i}>
                  {p.label}
                  {matches.includes(i) ? " •" : ""}
                </option>
              ))}
            </select>
            <button
              title="Next page"
              disabled={page + 1 >= pages.length}
              onClick={() => go(page + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        ) : (
          <b>{nameOf(tab.path)}</b>
        )}
        <span className="toolSpacer flex-1" />
        {searchHost && !problem && <FileActions path={tab.path} />}
        <button title="Zoom out" onClick={() => adjust(-10)}>
          <Minus />
        </button>
        <button title="Reset zoom" onClick={() => adjust(0)}>
          {zoom}%
        </button>
        <button title="Zoom in" onClick={() => adjust(10)}>
          <Plus />
        </button>
        {!image && (
          <div className={"search findBar" + (query ? " hasQuery" : "")}>
            <label title="Find in file" htmlFor={active ? "search" : undefined}>
              <Search />
            </label>
            <input
              id={active ? "search" : undefined}
              placeholder="Find in file"
              aria-label="Find in file"
              value={query}
              onChange={(e) => {
                followMatch.current = true;
                find(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") next(e.shiftKey ? -1 : 1);
                if (e.key === "Escape") find("");
              }}
            />
            {query && (
              <>
                <small>
                  {marks.length ? index + 1 : 0}/{marks.length}
                </small>
                <button title="Previous match" onClick={() => next(-1)}>
                  <ArrowUp />
                </button>
                <button title="Next match" onClick={() => next(1)}>
                  <ArrowDown />
                </button>
              </>
            )}
            <button
              className="phoneOnly closeFind"
              title="Close search"
              onClick={(event) => {
                find("");
                event.currentTarget.blur();
              }}
            >
              <X />
            </button>
          </div>
        )}
        {entry && (
          <button
            title="Toggle bookmark"
            onClick={() => change(entry, !entry.star).catch(warn)}
          >
            <Bookmark
              className={entry.star ? "blue" : ""}
              fill={entry.star ? "currentColor" : "none"}
            />
          </button>
        )}
      </div>
      <div className="stage" ref={stage}>
        {(problem || !content) && (
          <div className="empty">{problem || "Opening file…"}</div>
        )}
        <div
          hidden={!content || !!problem}
          className="mount"
          style={{ zoom: zoom / 100 }}
          ref={mount}
        />
      </div>
    </main>
  );
}

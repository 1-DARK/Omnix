import { useEffect, useState, useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Minus,
  Search,
  Bookmark,
  ArrowDown,
  ArrowUp,
} from "lucide-react";
import { useStore, nameOf, change, warn, category, type Tab } from "./files";
import { prepare, type DocumentView } from "./render";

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
export default function Viewer({ tab, active }: { tab: Tab; active: boolean }) {
  const [doc, init] = useState<DocumentView>(),
    [page, go] = useState(0),
    [zoom, scale] = useState(100),
    [error, fail] = useState(""),
    [content, show] = useState<HTMLElement>(),
    [query, find] = useState(""),
    [marks, results] = useState<HTMLElement[]>([]),
    [index, select] = useState(0),
    [matches, filter] = useState<number[]>([]);
  const mount = useRef<HTMLDivElement>(null);
  const entry = useStore((s) => s.rows.find((r) => r.path === tab.path));
  const pages = doc?.pages || [];
  const image = category(tab.path) === "Images";
  const adjust = (delta: number) =>
    scale((z) => (delta ? Math.min(300, Math.max(30, z + delta)) : 100));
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
  useEffect(() => {
    if (!doc) return;
    let gone = false;
    fail("");
    show(undefined);
    const host = document.createElement("div");
    doc.pages[page]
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
  }, [doc, page]);
  useEffect(() => {
    if (!content) return;
    const hits = highlight(content.shadowRoot || content, query);
    results(hits);
    select(0);
    return () => {
      for (const m of hits) {
        const parent = m.parentNode;
        m.replaceWith(m.textContent || "");
        parent?.normalize();
      }
    };
  }, [content, query]);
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
        if (hits.length && !hits.includes(page)) go(hits[0]);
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
    m.scrollIntoView({ block: "center", inline: "center" });
    return () => {
      m.style.background = "#ffe28a";
    };
  }, [marks, index, active]);
  function next(dir: number) {
    if (matches.length > 1 && (index + dir < 0 || index + dir >= marks.length))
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
  const problem = tab.error || error;
  return (
    <main hidden={!active} className="viewer">
      <div className="tools">
        {pages.length > 1 ? (
          <>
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
          </>
        ) : (
          <b>{nameOf(tab.path)}</b>
        )}
        <span className="flex-1" />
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
          <label className="search">
            <Search />
            <input
              id={active ? "search" : undefined}
              placeholder="Find in file"
              value={query}
              onChange={(e) => find(e.target.value)}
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
          </label>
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
      <div className="stage">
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

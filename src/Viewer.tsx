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
  Volume2,
  VolumeX,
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
  isPrivate,
  rememberThumbnail,
  type Tab,
} from "./files";
import { prepare, type DocumentView, type Page } from "./render";
import { pageStack, readerInsets } from "./pageStack";
import OcrDialog from "./OcrDialog";
import PdfTools from "./PdfTools";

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

function PagePreview({ item }: { item: Page }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let active = true;
    const canvas = document.createElement("canvas");
    item
      .thumbnail?.(canvas)
      .then(() => {
        if (active) box.current?.replaceChildren(canvas);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [item]);
  return <span ref={box} aria-hidden="true" />;
}
type PdfViewOptions = { rotation: number; fitPage: boolean; night: boolean };
function FileActions({
  path,
  ocr,
  pdf,
  changePdf,
  edit,
}: {
  path: string;
  ocr?: () => void;
  pdf?: PdfViewOptions;
  changePdf?: (v: PdfViewOptions) => void;
  edit?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const share = androidFileAction(path, "share");
  if (!share && !ocr && !pdf) return null;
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
        {edit && (
          <button
            onClick={() => {
              close();
              edit();
            }}
          >
            Edit PDF
          </button>
        )}
        {pdf && changePdf && (
          <div
            className="pdfViewOptions"
            role="group"
            aria-label="PDF view options"
          >
            <button
              onClick={() => {
                close();
                changePdf({ ...pdf, rotation: (pdf.rotation + 90) % 360 });
              }}
            >
              Rotate view 90°
            </button>
            <button
              onClick={() => {
                close();
                changePdf({ ...pdf, fitPage: !pdf.fitPage });
              }}
            >
              {pdf.fitPage ? "Fit width" : "Fit page"}
            </button>
            <button
              aria-pressed={pdf.night}
              onClick={() => {
                close();
                changePdf({ ...pdf, night: !pdf.night });
              }}
            >
              Night view
            </button>
          </div>
        )}
        {ocr && (
          <button
            className="ocrAction"
            onClick={() => {
              close();
              ocr();
            }}
          >
            Recognize text offline
          </button>
        )}
        {share && (
          <>
            <a href="/_omnix/speech/read" onClick={close}>
              <Volume2 />
              Read page aloud
            </a>
            <a href="/_omnix/speech/stop" onClick={close}>
              <VolumeX />
              Stop reading aloud
            </a>
            <a href={share} onClick={close}>
              <Share2 /> Share file
            </a>
            <a href={androidFileAction(path, "save")} onClick={close}>
              <Save /> Save as
            </a>
            {path.toLowerCase().endsWith(".pdf") && (
              <a href={androidFileAction(path, "print-pdf")} onClick={close}>
                <Printer />
                Print PDF or page range
              </a>
            )}
            <a href={androidFileAction(path, "print")} onClick={close}>
              <Printer /> Print current page
            </a>
          </>
        )}
      </dialog>
    </>
  );
}

export default function Viewer({ tab, active }: { tab: Tab; active: boolean }) {
  const [ocrSource, setOcrSource] = useState<
    HTMLCanvasElement | HTMLImageElement | null
  >(null);
  const positionKey =
    tab.path.startsWith("/saved/") || tab.path.startsWith("browser/")
      ? tab.path
      : "";
  const [resume] = useState(() => {
    if (!isPrivate() && positionKey)
      try {
        return JSON.parse(localStorage.readingPositions || "{}")[
          positionKey
        ] as { page: number; zoom: number; pdf?: PdfViewOptions } | undefined;
      } catch {
        /* storage unavailable */
      }
    return undefined;
  });
  const [pdfView, setPdfView] = useState<PdfViewOptions>(() => ({
    rotation: [0, 90, 180, 270].includes(resume?.pdf?.rotation ?? 0)
      ? (resume?.pdf?.rotation ?? 0)
      : 0,
    fitPage: resume?.pdf?.fitPage === true,
    night: resume?.pdf?.night === true,
  }));
  const [editPage, setEditPage] = useState<number | null>(null);
  const rotationPage = useRef(0);
  const passwordDialog = useRef<HTMLDialogElement>(null);
  const passwordReply = useRef<
    ((password: string | Error) => void) | undefined
  >(undefined);
  const [retryPassword, setRetryPassword] = useState(false);
  const restore = useRef(resume?.page);
  const [immersive, setImmersive] = useState(false);
  const [scrolling, setScrolling] = useState(false);
  const [navigation, setNavigation] = useState(false);
  const [doc, init] = useState<DocumentView>(),
    [page, setPage] = useState(0),
    [visiblePage, setVisiblePage] = useState<HTMLElement>(),
    [zoomState, scale] = useState<{ level: number; focus?: ZoomFocus }>({
      level: Number.isFinite(resume?.zoom) ? clampZoom(resume!.zoom) : 100,
    }),
    [error, fail] = useState(""),
    [content, show] = useState<HTMLElement>(),
    [query, find] = useState(""),
    [marks, results] = useState<HTMLElement[]>([]),
    [index, select] = useState(0),
    [matches, filter] = useState<number[]>([]);
  const mount = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const tabSwipe = useRef<{ x: number; y: number } | null>(null);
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
      const mobile = matchMedia("(max-width: 620px)").matches;
      if (!mount.current) return;
      const inset = readerInsets(mount.current);
      const width = content.offsetWidth,
        height = content.offsetHeight;
      const fitPage = tab.engine === "pdf" && pdfView.fitPage;
      content.style.zoom =
        (mobile || fitPage) && width > 0 && height > 0
          ? String(
              Math.min(
                1,
                Math.max(1, scroller.clientWidth - inset.x) / width,
                fitPage
                  ? Math.max(1, scroller.clientHeight - inset.y) / height
                  : 1,
              ),
            )
          : "";
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [active, content, tab.engine, continuous, pdfView.fitPage]);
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
    prepare(tab, (submit, retry) => {
      if (gone) {
        submit(Error("Document closed."));
        return;
      }
      passwordProtected.current = true;
      passwordReply.current = submit;
      setRetryPassword(retry);
      passwordDialog.current?.showModal();
    })
      .then((v) => {
        view = v;
        if (gone) v.dispose?.();
        else if (!v.pages.length) fail("No pages found");
        else init(v);
      })
      .catch((e) => {
        if (!gone) fail(String(e));
      });
    return () => {
      gone = true;
      passwordReply.current?.(Error("Document closed."));
      passwordReply.current = undefined;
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
      .draw(host, pdfView.rotation)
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
  }, [singlePage, pdfView.rotation]);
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
      {
        rotation: pdfView.rotation,
        fitPage: pdfView.fitPage,
        initialPage: rotationPage.current,
      },
    );
    return () => {
      stack.current?.dispose();
      stack.current = undefined;
    };
  }, [continuous, pages, pdfView.rotation]);
  useLayoutEffect(() => {
    stack.current?.setFitPage(pdfView.fitPage);
  }, [pdfView.fitPage]);
  const searchHost = continuous ? visiblePage : content;
  const passwordProtected = useRef(false);
  useEffect(() => {
    if (
      !active ||
      desktop ||
      isPrivate() ||
      passwordProtected.current ||
      !entry ||
      entry.thumbnail ||
      page !== 0 ||
      !searchHost
    )
      return;
    const source = searchHost.querySelector<
      HTMLCanvasElement | HTMLImageElement
    >("canvas,img");
    if (!source) return;
    const w =
        source instanceof HTMLImageElement ? source.naturalWidth : source.width,
      h =
        source instanceof HTMLImageElement
          ? source.naturalHeight
          : source.height;
    if (!w || !h) return;
    const scale = Math.min(96 / w, 96 / h);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    try {
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(source, 0, 0, c.width, c.height);
      rememberThumbnail(tab.path, c.toDataURL("image/jpeg", 0.68));
    } catch {
      /* Use the file icon when no preview is available. */
    }
  }, [active, entry, page, searchHost, tab.path]);
  useEffect(() => {
    if (!searchHost || !pages.length || restore.current === undefined) return;
    const target = Math.min(
      pages.length - 1,
      Math.max(0, Math.floor(restore.current) || 0),
    );
    restore.current = undefined;
    if (target) go(target);
  }, [searchHost, pages]);
  useEffect(() => {
    if (!doc || !positionKey || isPrivate() || !active || !searchHost) return;
    const save = () => {
      if (
        isPrivate() ||
        restore.current !== undefined ||
        !useStore.getState().rows.some((row) => row.path === positionKey)
      )
        return;
      try {
        const all = JSON.parse(localStorage.readingPositions || "{}");
        delete all[positionKey];
        localStorage.readingPositions = JSON.stringify(
          Object.fromEntries(
            [
              ...Object.entries(all),
              [
                positionKey,
                { page, zoom, pdf: tab.engine === "pdf" ? pdfView : undefined },
              ],
            ].slice(-100),
          ),
        );
      } catch {
        /* Reading does not require writable storage. */
      }
    };
    const timer = setTimeout(save, 300);
    window.addEventListener("pagehide", save);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [active, page, zoom, doc, searchHost, positionKey, tab.engine, pdfView]);
  useEffect(() => {
    if (!active || !continuous) return;
    const el = stage.current!;
    let timer: ReturnType<typeof setTimeout>;
    const onScroll = () => {
      setScrolling(true);
      clearTimeout(timer);
      timer = setTimeout(() => setScrolling(false), 1100);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      el.removeEventListener("scroll", onScroll);
    };
  }, [active, continuous]);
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
    <main
      hidden={!active}
      className={"viewer" + (immersive ? " immersive" : "")}
    >
      <dialog
        ref={passwordDialog}
        aria-label="PDF password"
        onCancel={() => {
          passwordReply.current?.(Error("Password entry cancelled."));
          passwordReply.current = undefined;
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const input = e.currentTarget.elements.namedItem(
              "password",
            ) as HTMLInputElement;
            const value = input.value;
            input.value = "";
            passwordDialog.current?.close();
            const submit = passwordReply.current;
            passwordReply.current = undefined;
            submit?.(value);
          }}
        >
          <h2>Unlock PDF</h2>
          <p>
            {retryPassword
              ? "Incorrect password. Try again."
              : nameOf(tab.path)}
          </p>
          <label>
            Password
            <input
              type="password"
              name="password"
              required
              autoComplete="off"
            />
          </label>
          <button type="submit">Unlock</button>
          <button
            type="button"
            onClick={() => {
              passwordDialog.current?.close();
              passwordReply.current?.(Error("Password entry cancelled."));
              passwordReply.current = undefined;
            }}
          >
            Cancel
          </button>
        </form>
      </dialog>
      <div className="tools">
        {continuous && (
          <button
            className="jumpPages"
            title="Jump to page"
            aria-expanded={navigation}
            onClick={() => setNavigation((v) => !v)}
          >
            {page + 1}/{pages.length}
          </button>
        )}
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
        {searchHost && !problem && (
          <FileActions
            path={tab.path}
            pdf={tab.engine === "pdf" ? pdfView : undefined}
            changePdf={(next) => {
              if (next.rotation !== pdfView.rotation)
                rotationPage.current = page;
              if (next.fitPage !== pdfView.fitPage) scale({ level: 100 });
              setPdfView(next);
            }}
            edit={
              !desktop &&
              tab.engine === "pdf" &&
              tab.path.toLowerCase().endsWith(".pdf") &&
              tab.data &&
              !passwordProtected.current
                ? () => setEditPage(page + 1)
                : undefined
            }
            ocr={
              tab.engine === "pdf" || image
                ? () => {
                    const source = searchHost.querySelector<
                      HTMLCanvasElement | HTMLImageElement
                    >("canvas,img");
                    if (source) setOcrSource(source);
                  }
                : undefined
            }
          />
        )}
        {ocrSource && active && (
          <OcrDialog source={ocrSource} close={() => setOcrSource(null)} />
        )}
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
      {editPage !== null && active && tab.data && (
        <PdfTools
          initialEdit={{ bytes: tab.data, page: editPage }}
          close={() => setEditPage(null)}
        />
      )}
      {active && continuous && navigation && !immersive && (
        <div className="pagePanel">
          <div className="pageScrubber">
            Page {page + 1} of {pages.length}
            <input
              type="range"
              aria-label="Jump to page"
              min={1}
              max={pages.length}
              value={page + 1}
              onChange={(e) => go(+e.target.value - 1)}
            />
            <button onClick={() => setNavigation(false)}>Done</button>
          </div>
          {pages[page]?.thumbnail && (
            <div className="pagePreviews">
              {pages.slice(Math.max(0, page - 2), page + 3).map((item, i) => {
                const n = Math.max(0, page - 2) + i;
                return (
                  <button
                    key={n}
                    title={"Go to page " + (n + 1)}
                    aria-current={n === page ? "page" : undefined}
                    onClick={() => {
                      go(n);
                      setNavigation(false);
                    }}
                  >
                    <PagePreview item={item} />
                    {n + 1}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      {scrolling && !immersive && (
        <span className="scrollBadge" aria-hidden="true">
          {page + 1} / {pages.length}
        </span>
      )}
      {immersive && (
        <button className="restoreTools" onClick={() => setImmersive(false)}>
          Show controls
        </button>
      )}
      <div
        className="stage"
        ref={stage}
        onTouchStart={(e) => {
          const t = e.touches[0];
          tabSwipe.current =
            e.touches.length === 1 &&
            !desktop &&
            zoom <= 100 &&
            matchMedia("(max-width:620px)").matches &&
            t.clientX > 60 &&
            e.currentTarget.scrollWidth <= e.currentTarget.clientWidth + 1
              ? { x: t.clientX, y: t.clientY }
              : null;
        }}
        onTouchMove={(e) => {
          if (
            e.touches.length !== 1 ||
            (tabSwipe.current &&
              Math.abs(e.touches[0].clientY - tabSwipe.current.y) > 36)
          )
            tabSwipe.current = null;
        }}
        onTouchCancel={() => {
          tabSwipe.current = null;
        }}
        onTouchEnd={(e) => {
          const start = tabSwipe.current;
          tabSwipe.current = null;
          if (!start || e.touches.length) return;
          const t = e.changedTouches[0],
            dx = t.clientX - start.x;
          if (
            Math.abs(dx) < 92 ||
            Math.abs(dx) < Math.abs(t.clientY - start.y) * 2
          )
            return;
          const state = useStore.getState();
          const next =
            state.tabs[
              state.tabs.findIndex((t) => t.path === tab.path) +
                (dx < 0 ? 1 : -1)
            ];
          if (next) useStore.setState({ active: next.path });
        }}
        onClick={(event) => {
          if (!desktop && !event.detail) return;
          if (
            !desktop &&
            matchMedia("(max-width:620px)").matches &&
            !window.getSelection()?.toString() &&
            !(event.target as Element).closest("a,button,input,select,mark")
          )
            setImmersive((v) => !v);
        }}
      >
        {(problem || !content) && (
          <div className="empty">{problem || "Opening file…"}</div>
        )}
        <div
          hidden={!content || !!problem}
          className={
            "mount" +
            (tab.engine === "pdf"
              ? " pdfMount" + (pdfView.night ? " pdfNight" : "")
              : "")
          }
          style={{ zoom: zoom / 100 }}
          ref={mount}
        />
      </div>
    </main>
  );
}

import { useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, PageViewport } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

type Point = { x: number; y: number };
type Stroke = {
  page: number;
  tool: "highlight" | "ink" | "text";
  text?: string;
  angle?: number;
  points: Point[];
  width: number;
};
export default function PdfMarkup({
  bytes,
  initialPage = 1,
  apply,
  cancel,
}: {
  bytes: Uint8Array<ArrayBuffer>;
  initialPage?: number;
  apply: (v: Uint8Array<ArrayBuffer>) => void;
  cancel: () => void;
}) {
  const [doc, load] = useState<PDFDocumentProxy>(),
    [page, setPage] = useState(initialPage),
    [tool, choose] = useState<Stroke["tool"]>("highlight");
  const [strokes, setStrokes] = useState<Stroke[]>([]),
    [draft, setDraft] = useState<Stroke | null>(null),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [note, setNote] = useState("");
  const [viewport, view] = useState<PageViewport | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const path = useRef<Stroke | null>(null);
  useEffect(() => {
    let closed = false;
    let task: import("pdfjs-dist").PDFDocumentLoadingTask | undefined;
    (async () => {
      const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
      if (closed) return;
      pdf.GlobalWorkerOptions.workerSrc = workerUrl;
      task = pdf.getDocument({ data: bytes.slice() });
      const d = await task.promise;
      if (!closed) load(d);
    })().catch((e) => {
      if (!closed) fail(String(e));
    });
    return () => {
      closed = true;
      void task?.destroy();
    };
  }, [bytes]);
  useEffect(() => {
    let gone = false;
    let task: import("pdfjs-dist").RenderTask | undefined;
    view(null);
    setDraft(null);
    path.current = null;
    host.current?.replaceChildren();
    if (doc)
      (async () => {
        const p = await doc.getPage(page);
        if (gone) return;
        const size = p.getViewport({ scale: 1 });
        const v = p.getViewport({
          scale: Math.min(720 / size.width, 900 / size.height),
        });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(v.width);
        canvas.height = Math.ceil(v.height);
        task = p.render({ canvas, viewport: v });
        await task.promise;
        if (!gone) {
          host.current?.replaceChildren(canvas);
          view(v);
        }
      })().catch((e) => {
        if (!gone) fail(String(e));
      });
    return () => {
      gone = true;
      task?.cancel();
    };
  }, [page, doc]);
  function point(event: React.PointerEvent<SVGSVGElement>): Point {
    const r = event.currentTarget.getBoundingClientRect();
    const [x, y] = viewport!.convertToPdfPoint(
      ((event.clientX - r.left) * viewport!.width) / r.width,
      ((event.clientY - r.top) * viewport!.height) / r.height,
    );
    return { x, y };
  }
  function coord(p: Point) {
    return viewport!.convertToViewportPoint(p.x, p.y);
  }
  async function save() {
    wait(true);
    try {
      const { PDFDocument, rgb, degrees, StandardFonts } =
        await import("pdf-lib");
      const output = await PDFDocument.load(bytes);
      const pages = output.getPages();
      const font = strokes.some((s) => s.tool === "text")
        ? await output.embedFont(StandardFonts.Helvetica)
        : undefined;
      for (const s of strokes) {
        const p = pages[s.page - 1],
          a = s.points[0],
          b = s.points[s.points.length - 1];
        if (s.tool === "text" && font)
          p.drawText(s.text!, {
            x: a.x,
            y: a.y,
            rotate: degrees(s.angle ?? 0),
            font,
            size: 14,
            color: rgb(0.06, 0.13, 0.3),
          });
        else if (s.tool === "highlight")
          p.drawRectangle({
            x: Math.min(a.x, b.x),
            y: Math.min(a.y, b.y),
            width: Math.abs(a.x - b.x),
            height: Math.abs(a.y - b.y),
            color: rgb(1, 0.78, 0),
            opacity: 0.38,
          });
        else
          for (let i = 1; i < s.points.length; i++)
            p.drawLine({
              start: s.points[i - 1],
              end: s.points[i],
              thickness: s.width,
              color: rgb(0.06, 0.13, 0.3),
            });
      }
      const result = await output.save();
      if (result.length > 64 * 1024 * 1024)
        throw Error("Export exceeds 64 MiB.");
      apply(Uint8Array.from(result));
    } catch (e) {
      fail(String(e));
      wait(false);
    }
  }
  return (
    <section className="markup">
      <div className="markupNav">
        <button disabled={busy || page === 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span>
          {page} / {doc?.numPages || "…"}
        </span>
        <button
          disabled={busy || !doc || page >= doc.numPages}
          onClick={() => setPage(page + 1)}
        >
          Next
        </button>
      </div>
      <div className="markupNav">
        <button
          aria-pressed={tool === "highlight"}
          onClick={() => choose("highlight")}
        >
          Highlight
        </button>
        <button aria-pressed={tool === "ink"} onClick={() => choose("ink")}>
          Pen / sign
        </button>
        <button aria-pressed={tool === "text"} onClick={() => choose("text")}>
          Add text
        </button>
        <button
          disabled={busy || !strokes.length}
          onClick={() => setStrokes((s) => s.slice(0, -1))}
        >
          Undo
        </button>
      </div>
      <p>
        {tool === "highlight"
          ? "Drag across the area to highlight."
          : tool === "text"
            ? "Type a short note, then tap its position on the page."
            : "Draw with your finger or stylus. A handwritten mark is not a digital signature."}
      </p>
      {tool === "text" && (
        <input
          className="pdfNote"
          aria-label="Text to add"
          maxLength={120}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      )}
      <div
        className="markupPage"
        style={
          viewport
            ? {
                width: `min(100%, ${(48 * viewport.width) / viewport.height}vh)`,
              }
            : undefined
        }
      >
        <div ref={host} />
        {viewport && (
          <svg
            aria-label="Draw on page"
            preserveAspectRatio="none"
            viewBox={`0 0 ${viewport.width} ${viewport.height}`}
            onPointerDown={(e) => {
              if (busy || path.current || strokes.length >= 300) return;
              if (tool === "text") {
                const text = note.trim();
                if (!text) return;
                if (!/^[\x20-\x7e\u00a0-\u00ff]+$/.test(text)) {
                  fail("Use Latin-1 letters and punctuation in PDF notes.");
                  return;
                }
                fail("");
                const anchor = point(e);
                setStrokes((values) => [
                  ...values,
                  {
                    page,
                    tool,
                    points: [anchor],
                    text,
                    angle: viewport.rotation,
                    width: 0,
                  },
                ]);
                setNote("");
                return;
              }
              e.currentTarget.setPointerCapture(e.pointerId);
              const s = {
                page,
                tool,
                points: [point(e)],
                width: 2 / viewport.scale,
              };
              path.current = s;
              setDraft(s);
            }}
            onPointerMove={(e) => {
              const s = path.current;
              if (
                !s ||
                !e.currentTarget.hasPointerCapture(e.pointerId) ||
                s.points.length >= 1000
              )
                return;
              s.points =
                s.tool === "ink"
                  ? [...s.points, point(e)]
                  : [s.points[0], point(e)];
              setDraft({ ...s });
            }}
            onPointerUp={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const s = path.current;
              if (s && s.points.length > 1)
                setStrokes((values) => [...values, s]);
              path.current = null;
              setDraft(null);
            }}
            onPointerCancel={() => {
              path.current = null;
              setDraft(null);
            }}
          >
            {[...strokes, ...(draft ? [draft] : [])]
              .filter((s) => s.page === page)
              .map((s, i) => {
                const points = s.points.map(coord),
                  a = points[0],
                  b = points[points.length - 1];
                if (s.tool === "text")
                  return (
                    <text
                      key={i}
                      x={a[0]}
                      y={a[1]}
                      fill="#10214c"
                      fontFamily="Helvetica, sans-serif"
                      fontSize={14 * viewport.scale}
                    >
                      {s.text}
                    </text>
                  );
                return s.tool === "ink" ? (
                  <polyline
                    key={i}
                    points={points.map((v) => v.join(",")).join(" ")}
                    fill="none"
                    stroke="#10214c"
                    strokeWidth={s.width * viewport.scale}
                  />
                ) : (
                  <rect
                    key={i}
                    x={Math.min(a[0], b[0])}
                    y={Math.min(a[1], b[1])}
                    width={Math.abs(a[0] - b[0])}
                    height={Math.abs(a[1] - b[1])}
                    fill="#ffc700"
                    opacity=".38"
                  />
                );
              })}
          </svg>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="markupNav">
        <button disabled={busy} onClick={cancel}>
          Cancel markup
        </button>
        <button disabled={busy || !strokes.length} onClick={save}>
          Apply marks
        </button>
      </div>
    </section>
  );
}

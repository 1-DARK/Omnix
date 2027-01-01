import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import DOMPurify from "dompurify";
import Papa from "papaparse";
import { category, heifPreviewUrl, type Tab } from "./files";
import { readOfficeWorker } from "./office-worker";
import worker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
export type Page = {
  label: string;
  draw: (host: HTMLElement, rotation?: number) => Promise<void>;
  text?: () => Promise<string>;
  thumbnail?: (canvas: HTMLCanvasElement) => Promise<void>;
};
export type DocumentView = { pages: Page[]; dispose?: () => void };
type CellRange = { s: { r: number; c: number }; e: { r: number; c: number } };
type Sheet = {
  name: string;
  rows: string[][];
  columns?: number[];
  heights?: number[];
  merges?: CellRange[];
};
function column(n: number): string {
  return (
    (n > 26 ? column(Math.floor((n - 1) / 26)) : "") +
    String.fromCharCode(65 + ((n - 1) % 26))
  );
}
function table({ name, rows, columns, heights, merges }: Sheet): Page[] {
  const width = rows.reduce((n, row) => Math.max(n, row.length), 0);
  const count = Math.max(1, Math.floor(12000 / Math.max(1, width)));
  return Array.from(
    { length: Math.max(1, Math.ceil(rows.length / count)) },
    (_, i) => {
      const start = i * count,
        chunk = rows.slice(start, start + count);
      return {
        label:
          rows.length > count
            ? name + " · " + (start + 1) + "–" + (start + chunk.length)
            : name,
        text: async () => chunk.map((r) => r.join(" ")).join("\n"),
        draw: async (host) => {
          if (!width) {
            host.textContent = "Empty sheet";
            return;
          }
          const grid = document.createElement("table");
          if (columns?.some(Boolean)) {
            const group = document.createElement("colgroup");
            group.append(document.createElement("col"));
            for (const size of columns) {
              const col = document.createElement("col");
              if (Number.isFinite(size) && size > 0)
                col.style.width = `${Math.max(20, Math.min(640, size))}px`;
              group.append(col);
            }
            grid.append(group);
          }
          const spans = new Map<
            number,
            { rowSpan: number; colSpan: number } | null
          >();
          for (const { s, e } of merges ?? []) {
            if (s.r < start || e.r >= start + chunk.length) continue; // don't merge across preview chunks
            const top = s.r - start,
              bottom = e.r - start,
              first = top * width + s.c;
            let overlap = false;
            for (let y = top; y <= bottom && !overlap; y++)
              for (let x = s.c; x <= e.c; x++)
                if (spans.has(y * width + x)) {
                  overlap = true;
                  break;
                }
            if (overlap) continue;
            for (let y = top; y <= bottom; y++)
              for (let x = s.c; x <= e.c; x++) spans.set(y * width + x, null);
            spans.set(first, {
              rowSpan: bottom - top + 1,
              colSpan: e.c - s.c + 1,
            });
          }
          const header = grid.createTHead().insertRow();
          for (let c = 0; c <= width; c++)
            header.insertCell().textContent = c ? column(c) : "";
          const body = grid.createTBody();
          chunk.forEach((cells, j) => {
            const row = body.insertRow();
            row.insertCell().textContent = String(start + j + 1);
            const height = heights?.[start + j] ?? 0;
            if (Number.isFinite(height) && height > 0)
              row.style.height = `${Math.min(480, height)}px`;
            for (let c = 0; c < width; c++) {
              const span = spans.get(j * width + c);
              if (span === null) continue;
              const cell = row.insertCell();
              cell.textContent = cells[c] || "";
              if (span) {
                cell.colSpan = span.colSpan;
                cell.rowSpan = span.rowSpan;
              }
            }
          });
          host.className = "gridSheet";
          host.append(grid);
        },
      };
    },
  );
}
/**
 * docx-preview only breaks pages at explicit page breaks, so a long page
 * becomes one tall section. Split overflowing sections like Word would.
 */
async function paginateDocx(box: HTMLElement) {
  box.style.cssText =
    "position:absolute;left:-99999px;top:0;visibility:hidden;pointer-events:none";
  document.body.append(box);
  try {
    for (const sec of Array.from(
      box.querySelectorAll<HTMLElement>("section.docx"),
    )) {
      let cur: HTMLElement = sec;
      for (let guard = 0; guard < 200; guard++) {
        const cs = getComputedStyle(cur);
        const pageH = parseFloat(cs.minHeight) || cur.clientHeight;
        const article = cur.querySelector<HTMLElement>(":scope > article");
        if (!article || !pageH) break;
        const footer = cur.querySelector<HTMLElement>(":scope > footer");
        const limit =
          cur.getBoundingClientRect().top +
          pageH -
          (parseFloat(cs.paddingBottom) || 0) -
          (footer ? footer.offsetHeight : 0);
        const kids = Array.from(article.children) as HTMLElement[];
        const at = kids.findIndex(
          (k, i) => i > 0 && k.getBoundingClientRect().bottom > limit + 1,
        );
        if (at < 1) break;
        const next = cur.cloneNode(false) as HTMLElement;
        const nextArticle = article.cloneNode(false) as HTMLElement;
        nextArticle.append(...kids.slice(at));
        for (const part of Array.from(cur.children)) {
          if (part === article) next.append(nextArticle);
          else if (part.tagName === "HEADER" || part.tagName === "FOOTER")
            next.append(part.cloneNode(true));
        }
        cur.after(next);
        cur = next;
      }
    }
  } finally {
    box.remove();
    box.style.cssText = "";
  }
}

export async function prepare(
  tab: Tab,
  password?: (
    submit: (password: string | Error) => void,
    retry: boolean,
  ) => void,
): Promise<DocumentView> {
  const data = tab.data!,
    f = tab.engine;
  const decode = () => new TextDecoder().decode(data);
  if (["odt", "fb2", "cbz", "zip"].includes(f))
    return (await import("./portable")).portable(data, f);
  if (f === "xls" || f === "xlsx" || f === "ods") {
    const worker = new Worker(
      new URL("./spreadsheet.worker.ts", import.meta.url),
      { type: "module" },
    );
    const { sheets } = await readOfficeWorker<{ sheets: Sheet[] }>(
      worker,
      data,
      { format: f },
    );
    return { pages: sheets.flatMap(table) };
  }
  if (f === "ppt" || f === "pptx" || f === "odp") {
    const { presentation } = await import("./presentation");
    return presentation(data, f);
  }
  if (f === "sheet" || f === "csv" || f === "tsv") {
    const sheets: Sheet[] =
      f === "sheet"
        ? JSON.parse(decode())
        : [
            {
              name: f.toUpperCase(),
              rows: Papa.parse<string[]>(decode(), {
                skipEmptyLines: true,
                delimiter: f === "tsv" ? "\t" : "",
              }).data,
            },
          ];
    return { pages: sheets.flatMap(table) };
  }
  if (f === "pdf") {
    const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
    pdf.GlobalWorkerOptions.workerSrc = worker;
    const task = pdf.getDocument({
      data: data.slice(0),
      cMapUrl: "/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/standard_fonts/",
      wasmUrl: "/wasm/",
    });
    if (password)
      task.onPassword = (
        submit: (value: string | Error) => void,
        reason: number,
      ) =>
        password(submit, reason === pdf.PasswordResponses.INCORRECT_PASSWORD);
    const doc = await task.promise.catch(async (error) => {
      await task.destroy();
      throw error;
    });
    return {
      dispose: () => void doc.destroy(),
      pages: Array.from({ length: doc.numPages }, (_, i) => ({
        label: "Page " + (i + 1) + " / " + doc.numPages,
        thumbnail: async (canvas) => {
          const page = await doc.getPage(i + 1);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({
            scale: 128 / Math.max(base.width, base.height),
          });
          canvas.width = Math.max(1, Math.ceil(viewport.width));
          canvas.height = Math.max(1, Math.ceil(viewport.height));
          await page.render({ canvas, viewport }).promise;
        },
        text: async () =>
          (await (await doc.getPage(i + 1)).getTextContent()).items
            .map((x) => ("str" in x ? x.str : ""))
            .join(" "),
        draw: async (host, rotation = 0) => {
          const page = await doc.getPage(i + 1),
            viewport = page.getViewport({
              scale: 1.2,
              rotation: (page.rotate + rotation) % 360,
            });
          const scale = Math.min(
            2,
            Math.sqrt(16000000 / (viewport.width * viewport.height)),
          );
          const canvas = document.createElement("canvas"),
            layer = document.createElement("div");
          canvas.width = viewport.width * scale;
          canvas.height = viewport.height * scale;
          host.className = "pdfPage";
          host.style.width = viewport.width + "px";
          host.style.height = viewport.height + "px";
          host.style.setProperty(
            "--total-scale-factor",
            String(viewport.scale),
          );
          layer.className = "textLayer";
          host.append(canvas, layer);
          await Promise.all([
            page.render({
              canvas,
              viewport,
              transform: [scale, 0, 0, scale, 0, 0],
            }).promise,
            new pdf.TextLayer({
              container: layer,
              viewport,
              textContentSource: page.streamTextContent(),
            }).render(),
          ]);
        },
      })),
    };
  }
  if (f === "epub") {
    const { default: epub } = await import("epubjs");
    const book = epub();
    await book.open(data, "binary");
    const pages: Page[] = [];
    book.spine.each((section: import("epubjs/types/section").default) => {
      async function html() {
        const el = await section.load(book.load.bind(book));
        return DOMPurify.sanitize((el as unknown as Element).innerHTML, {
          ALLOWED_TAGS: [
            "h1",
            "h2",
            "h3",
            "h4",
            "p",
            "span",
            "br",
            "section",
            "div",
            "ul",
            "li",
            "ol",
            "strong",
            "em",
            "b",
            "i",
            "blockquote",
            "pre",
            "code",
            "hr",
            "table",
            "tr",
            "td",
          ],
          ALLOWED_ATTR: [],
        });
      }
      pages.push({
        label: "Chapter " + (pages.length + 1),
        text: async () => {
          const div = document.createElement("div");
          div.innerHTML = await html();
          return div.textContent || "";
        },
        draw: async (host) => {
          host.className = "article";
          host.innerHTML = await html();
        },
      });
    });
    return { pages, dispose: () => book.destroy() };
  }
  if (f === "tif" || f === "tiff") {
    const read = <T extends object>(page?: number) =>
      readOfficeWorker<T>(
        new Worker(new URL("./tiff.worker.ts", import.meta.url), {
          type: "module",
        }),
        data,
        { page },
        "TIFF",
      );
    const { count } = await read<{ count: number }>();
    return {
      pages: Array.from({ length: count }, (_, page) => ({
        label: `Image ${page + 1} / ${count}`,
        draw: async (host) => {
          const { pixels, width, height } = await read<{
            pixels: ArrayBuffer;
            width: number;
            height: number;
          }>(page);
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          canvas
            .getContext("2d")!
            .putImageData(
              new ImageData(new Uint8ClampedArray(pixels), width, height),
              0,
              0,
            );
          host.className = "picture";
          host.append(canvas);
        },
      })),
    };
  }
  if (category(tab.path) === "Images") {
    const url = URL.createObjectURL(
      new Blob([data], {
        type: "image/" + (f === "svg" ? "svg+xml" : f === "jpg" ? "jpeg" : f),
      }),
    );
    return {
      dispose: () => URL.revokeObjectURL(url),
      pages: [
        {
          label: "Image",
          draw: async (host) => {
            const img = new Image();
            img.src = url;
            try {
              await img.decode();
            } catch {
              const heif = f === "heic" || f === "heif";
              const preview = heif && heifPreviewUrl(tab.path);
              const message = heif
                ? "This device could not decode the HEIC/HEIF image."
                : "The image could not be loaded.";
              if (!preview) throw Error(message);
              img.src = preview;
              await img.decode().catch(() => {
                throw Error(message);
              });
            }
            host.className = "picture";
            host.append(img);
          },
        },
      ],
    };
  }
  if (f === "docx") {
    const { renderAsync } = await import("docx-preview");
    const box = document.createElement("div");
    await renderAsync(data, box, undefined, {
      renderAltChunks: false,
      breakPages: true,
      ignoreLastRenderedPageBreak: false,
      useBase64URL: true,
    });
    box.querySelectorAll("a").forEach((a) => a.removeAttribute("href"));
    box.querySelectorAll("img").forEach((img) => {
      if (!img.src.startsWith("data:")) img.remove();
    });
    // Word falls back to Times New Roman when a file defines no fonts.
    const fallback = document.createElement("style");
    fallback.textContent =
      "section.docx{font-family:'Times New Roman',Times,serif}";
    box.prepend(fallback);
    const styles = Array.from(box.querySelectorAll("style"));
    await paginateDocx(box);
    const parts = Array.from(box.querySelectorAll("section.docx"));
    return {
      pages: parts.map((part, i) => ({
        label: "Page " + (i + 1) + " / " + parts.length,
        text: async () => part.textContent || "",
        draw: async (host) => {
          host.style.color = "#16191e";
          const root = host.attachShadow({ mode: "open" });
          const wrap = document.createElement("div");
          wrap.className = "docx-wrapper";
          wrap.style.cssText = "background:transparent;padding:0";
          wrap.append(part.cloneNode(true));
          root.append(...styles.map((s) => s.cloneNode(true)), wrap);
        },
      })),
    };
  }
  const legacyWord = f === "doc" || f === "rtf";
  let text = legacyWord
    ? (
        await readOfficeWorker<{ markdown: string }>(
          new Worker(new URL("./legacyWord.worker.ts", import.meta.url), {
            type: "module",
          }),
          data,
          { format: f },
          f.toUpperCase(),
        )
      ).markdown
    : decode();
  if (f === "json") {
    try {
      text = JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      /* Keep malformed files readable. */
    }
  }
  return {
    pages: [
      {
        label: "Document",
        draw: async (host) => {
          if (f === "md" || f === "markdown" || legacyWord) {
            host.className = "article";
            const root = createRoot(host);
            flushSync(() =>
              root.render(
                <Markdown
                  remarkPlugins={[gfm]}
                  components={{
                    img: ({ alt }) => <span>{alt}</span>,
                    a: ({ children }) => <span>{children}</span>,
                  }}
                >
                  {text}
                </Markdown>,
              ),
            );
            return;
          }
          host.className = "source";
          if (["json", "xml", "yaml", "yml"].includes(f)) {
            const hl = (await import("highlight.js/lib/common")).default;
            host.innerHTML = hl.highlight(text, {
              language: f === "yml" ? "yaml" : f,
            }).value;
          } else host.textContent = text;
        },
      },
    ],
  };
}

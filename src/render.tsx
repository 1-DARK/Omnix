import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import DOMPurify from "dompurify";
import Papa from "papaparse";
import { category, type Tab } from "./files";
import { readOfficeWorker } from "./office-worker";
import worker from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
export type Page = {
  label: string;
  draw: (host: HTMLElement) => Promise<void>;
  text?: () => Promise<string>;
};
export type DocumentView = { pages: Page[]; dispose?: () => void };
type Sheet = { name: string; rows: string[][] };
function column(n: number): string {
  return (
    (n > 26 ? column(Math.floor((n - 1) / 26)) : "") +
    String.fromCharCode(65 + ((n - 1) % 26))
  );
}
function table({ name, rows }: Sheet): Page[] {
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
          const header = grid.createTHead().insertRow();
          for (let c = 0; c <= width; c++)
            header.insertCell().textContent = c ? column(c) : "";
          const body = grid.createTBody();
          chunk.forEach((cells, j) => {
            const row = body.insertRow();
            row.insertCell().textContent = String(start + j + 1);
            for (let c = 0; c < width; c++)
              row.insertCell().textContent = cells[c] || "";
          });
          host.className = "gridSheet";
          host.append(grid);
        },
      };
    },
  );
}
export async function prepare(tab: Tab): Promise<DocumentView> {
  const data = tab.data!,
    f = tab.engine;
  const decode = () => new TextDecoder().decode(data);
  if (f === "xls" || f === "xlsx") {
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
  if (f === "sheet" || f === "csv") {
    const sheets: Sheet[] =
      f === "sheet"
        ? JSON.parse(decode())
        : [
            {
              name: "CSV",
              rows: Papa.parse<string[]>(decode(), { skipEmptyLines: true })
                .data,
            },
          ];
    return { pages: sheets.flatMap(table) };
  }
  if (f === "pdf") {
    const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
    pdf.GlobalWorkerOptions.workerSrc = worker;
    const doc = await pdf.getDocument({
      data: data.slice(0),
      cMapUrl: "/cmaps/",
      cMapPacked: true,
      standardFontDataUrl: "/standard_fonts/",
      wasmUrl: "/wasm/",
    }).promise;
    return {
      dispose: () => void doc.destroy(),
      pages: Array.from({ length: doc.numPages }, (_, i) => ({
        label: "Page " + (i + 1) + " / " + doc.numPages,
        text: async () =>
          (await (await doc.getPage(i + 1)).getTextContent()).items
            .map((x) => ("str" in x ? x.str : ""))
            .join(" "),
        draw: async (host) => {
          const page = await doc.getPage(i + 1),
            viewport = page.getViewport({ scale: 1.2 });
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
            await new Promise<void>((resolve, reject) => {
              img.onload = () => resolve();
              img.onerror = () =>
                reject(new Error("The image could not be loaded."));
              img.src = url;
            });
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
      useBase64URL: true,
    });
    box.querySelectorAll("a").forEach((a) => a.removeAttribute("href"));
    box.querySelectorAll("img").forEach((img) => {
      if (!img.src.startsWith("data:")) img.remove();
    });
    const styles = Array.from(box.querySelectorAll("style"));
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
  let text = decode();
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
          if (f === "md" || f === "markdown") {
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

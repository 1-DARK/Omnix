import { create } from "zustand";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
export const desktop = isTauri();
export const androidApp =
  !desktop && location.origin === "https://appassets.androidplatform.net";
export const groups: Record<string, string[]> = {
  Documents: ["pdf", "docx", "doc", "txt", "rtf", "odt"],
  Spreadsheets: ["xlsx", "xls", "csv", "ods"],
  Presentations: ["pptx", "ppt", "odp"],
  Images: ["png", "jpg", "jpeg", "svg", "webp", "gif"],
  "Developer files": ["json", "xml", "md", "markdown", "yaml", "yml"],
  "E-books": ["epub"],
};
const desktopConversions = ["pptx", "ppt", "odp", "odt", "rtf", "doc"];
const desktopOnly = ["odt", "rtf", "doc", "ods"];
export const nameOf = (p: string) => p.split(/[\\/]/).pop()!;
export const ext = (p: string) => nameOf(p).split(".").pop()!.toLowerCase();
export const category = (p: string) =>
  Object.keys(groups).find((k) => groups[k].includes(ext(p)));
export type Entry = {
  path: string;
  size: number;
  opened?: number;
  star?: boolean;
};
export type Tab = {
  path: string;
  data?: ArrayBuffer;
  error?: string;
  engine: string;
};
export const useStore = create<{
  tabs: Tab[];
  active: string;
  section: string;
  rows: Entry[];
  message: string;
}>(() => ({ tabs: [], active: "", section: "Home", rows: [], message: "" }));
export const set = useStore.setState;
const get = useStore.getState;
export const warn = (e: unknown) => set({ message: String(e) });
export async function refresh() {
  if (desktop) set({ rows: await invoke<Entry[]>("history") });
}
export async function change(entry: Entry, star?: boolean) {
  if (!desktop) {
    set(({ rows }) => {
      const rest = rows.filter((r) => r.path !== entry.path);
      if (star !== undefined) rest.push({ ...entry, star });
      return { rows: rest.sort((a, b) => (b.opened ?? 0) - (a.opened ?? 0)) };
    });
    return;
  }
  await invoke("update", { path: entry.path, star: star ?? null });
  await refresh();
}
export function close(path: string) {
  const { tabs, active } = get(),
    idx = tabs.findIndex((t) => t.path === path);
  const left = tabs.filter((t) => t.path !== path);
  set({
    tabs: left,
    active: active === path ? (left[idx] || left[idx - 1])?.path || "" : active,
  });
}
const sessionFiles = new Map<string, File>();
export async function load(path: string, file?: File) {
  if (file) sessionFiles.set(path, file);
  else file = sessionFiles.get(path);
  if (get().tabs.some((t) => t.path === path)) {
    set({ active: path });
    return;
  }
  const format = ext(path);
  const tab: Tab = {
    path,
    engine:
      desktop && desktopConversions.includes(format)
        ? "pdf"
        : desktop && category(path) === "Spreadsheets"
          ? "sheet"
          : format,
  };
  set((s) => ({ tabs: [...s.tabs, tab], active: path, message: "" }));
  const finish = (result: Partial<Tab>) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t === tab ? { ...tab, ...result } : t)),
    }));
  try {
    if (!category(path)) throw Error("This format is not supported.");
    if (!desktop && desktopOnly.includes(format))
      throw Error("Open this file in the Omnix desktop app.");
    if (file && file.size > 128 * 1024 * 1024)
      throw Error("Choose a file up to 128 MiB.");
    if (!file && !desktop)
      throw Error("Use Open files to select this file again.");
    const data = file
      ? await file.arrayBuffer()
      : await invoke<ArrayBuffer>("read_file", { path });
    finish({ data });
    if (desktop) await refresh();
    else
      await change(
        { path, size: data.byteLength, opened: Date.now() },
        get().rows.find((r) => r.path === path)?.star || false,
      );
  } catch (e) {
    finish({ error: String(e) });
  }
}
export function pick() {
  if (desktop)
    invoke<string[]>("pick")
      .then((paths) => paths.forEach((p) => load(p)))
      .catch(warn);
  else document.getElementById("picker")!.click();
}
export async function fullscreen() {
  if (desktop) {
    const w = getCurrentWindow();
    await w.setFullscreen(!(await w.isFullscreen()));
  } else if (document.fullscreenElement) await document.exitFullscreen();
  else await document.documentElement.requestFullscreen();
}

function originalId(path: string) {
  return /^\/incoming\/([a-f0-9-]{36})(?:\/|$)/.exec(path)?.[1];
}

export function androidFileAction(
  path: string,
  action: "share" | "save" | "print",
) {
  const id = androidApp && originalId(path);
  return id ? `/_omnix/file/${action}/${id}` : undefined;
}

// Android hands us a one-use URL on the bundled app origin, never a filesystem path.
async function incomingDocument(path: string) {
  if (!originalId(path) || path.length !== "/incoming/".length + 36) return;
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok || !response.body) {
    throw Error(
      "Cannot read this document. Download it first, then use Open files.",
    );
  }
  // WebView may rewrite Content-Type on intercepted responses.
  const picked = response.headers.get("X-Omnix-Picked") === "1";
  const mime =
    response.headers.get("X-Omnix-Type") || "application/octet-stream";
  const format =
    mime === "application/pdf"
      ? "pdf"
      : mime ===
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ? "docx"
        : null;
  if (!picked && !format) {
    await response.body.cancel();
    throw Error("Only PDF and DOCX files can be opened from another app.");
  }
  const name =
    decodeURIComponent(response.headers.get("X-Omnix-Name") || "")
      .replace(/[\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, "_")
      .trim()
      .slice(0, 240) || (format ? `Document.${format}` : "Document");
  const filename =
    format && (!picked || !category(name)) && ext(name) !== format
      ? `${name}.${format}`
      : name;
  const reader = response.body.getReader();
  const parts: BlobPart[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 128 * 1024 * 1024) {
      await reader.cancel();
      throw Error("Choose a document up to 128 MiB.");
    }
    parts.push(value);
  }
  const file = new File(parts, filename, { type: mime });
  if (!picked && format) {
    const prefix = file.slice(0, format === "pdf" ? 1024 : 4);
    // DOCX is a ZIP package; the renderer parses its internal document parts.
    const valid =
      format === "pdf"
        ? (await prefix.text()).includes("%PDF-")
        : prefix.size === 4 &&
          new DataView(await prefix.arrayBuffer()).getUint32(0) === 0x504b0304;
    if (!valid)
      throw Error(
        `This file does not look like a ${format.toUpperCase()} document.`,
      );
  }
  await load(path + "/" + file.name, file);
}

if (!desktop) {
  window.addEventListener("omnix-document", (event) => {
    const path = (event as CustomEvent).detail;
    if (typeof path === "string") incomingDocument(path).catch(warn);
  });
}

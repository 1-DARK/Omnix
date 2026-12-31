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
if (!desktop) {
  groups.Spreadsheets.push("tsv");
  groups.Documents.push("zip");
  groups["E-books"].push("fb2", "cbz");
  groups.Images.push("bmp", "avif", "tif", "tiff", "heic", "heif");
  groups["Developer files"].push("html", "css", "js", "py", "log");
}
const desktopConversions = ["pptx", "ppt", "odp", "odt", "rtf", "doc"];

export const nameOf = (p: string) => p.split(/[\\/]/).pop()!;
export const ext = (p: string) => nameOf(p).split(".").pop()!.toLowerCase();
export const category = (p: string) =>
  Object.keys(groups).find((k) => groups[k].includes(ext(p)));
export type Entry = {
  path: string;
  size: number;
  opened?: number;
  thumbnail?: string;
  star?: boolean;
};
let libraryEpoch = 0;
export const isPrivate = () => localStorage.privateReading === "1";
const savedId = (path: string) => /^\/saved\/([a-f0-9-]{36})\//.exec(path)?.[1];
function storedRows(rows: Entry[]) {
  const eligible = rows.filter((r) => r && typeof r.path === "string");
  // Temporary entries must not evict the history of files that have lasting access.
  return [
    ...eligible.filter((r) => savedId(r.path)).slice(0, 100),
    ...eligible.filter((r) => originalId(r.path)).slice(0, 100),
  ].sort((a, b) => (b.opened ?? 0) - (a.opened ?? 0));
}
function restoreRows(): Entry[] {
  if (!androidApp || isPrivate()) return [];
  try {
    return storedRows(JSON.parse(localStorage.savedLibrary || "[]"));
  } catch {
    return [];
  }
}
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
}>(() => ({
  tabs: [],
  active: "",
  section: "Home",
  rows: restoreRows(),
  message: "",
}));
export const set = useStore.setState;
const get = useStore.getState;
export const warn = (e: unknown) => set({ message: String(e) });
function persistRows() {
  if (androidApp && !isPrivate())
    localStorage.savedLibrary = JSON.stringify(storedRows(get().rows));
}
export function rememberThumbnail(path: string, url: string) {
  if (
    desktop ||
    isPrivate() ||
    !url.startsWith("data:image/jpeg;base64,") ||
    url.length > 12500
  )
    return;
  set(({ rows }) => ({
    rows: rows.map((r) => (r.path === path ? { ...r, thumbnail: url } : r)),
  }));
  try {
    persistRows();
  } catch {
    /* Thumbnails are optional. */
  }
}
export async function clearLibrary() {
  libraryEpoch++;
  if (androidApp && !(await fetch("/_omnix/forget/all", { method: "POST" })).ok)
    throw Error("Could not clear saved file access.");
  localStorage.removeItem("savedLibrary");
  localStorage.removeItem("readingPositions");
  sessionFiles.clear();
  set({ rows: [], active: "", tabs: [] });
}
export function privateReading(on: boolean) {
  libraryEpoch++;
  localStorage.privateReading = on ? "1" : "0";
  sessionFiles.clear();
  set({ rows: restoreRows(), tabs: [], active: "" });
}
export async function refresh() {
  if (desktop) set({ rows: await invoke<Entry[]>("history") });
}
export async function change(entry: Entry, star?: boolean) {
  if (!desktop) {
    const epoch = libraryEpoch;
    if (isPrivate()) return;
    if (star === undefined && androidApp && savedId(entry.path)) {
      if (
        !(
          await fetch("/_omnix/forget/" + savedId(entry.path), {
            method: "POST",
          })
        ).ok
      )
        throw Error("Could not remove file access.");
    }
    if (epoch !== libraryEpoch) return;
    if (star === undefined) {
      sessionFiles.delete(entry.path);
      try {
        const positions = JSON.parse(localStorage.readingPositions || "{}");
        delete positions[entry.path];
        localStorage.readingPositions = JSON.stringify(positions);
      } catch {
        /* No position stored. */
      }
    }
    set(({ rows }) => {
      const rest = rows.filter((r) => r.path !== entry.path);
      if (star !== undefined) rest.push({ ...entry, star });
      return { rows: rest.sort((a, b) => (b.opened ?? 0) - (a.opened ?? 0)) };
    });
    persistRows();
    return;
  }
  await invoke("update", { path: entry.path, star: star ?? null });
  await refresh();
}
export function close(path: string) {
  if (isPrivate()) sessionFiles.delete(path);
  const { tabs, active } = get(),
    idx = tabs.findIndex((t) => t.path === path);
  const left = tabs.filter((t) => t.path !== path);
  set({
    tabs: left,
    active: active === path ? (left[idx] || left[idx - 1])?.path || "" : active,
  });
}
const sessionFiles = new Map<string, File>();
export function needsFileSelection(path: string) {
  return androidApp && Boolean(originalId(path)) && !sessionFiles.has(path);
}
export function libraryShareAction(path: string) {
  return needsFileSelection(path)
    ? undefined
    : androidFileAction(path, "share");
}
export async function load(path: string, file?: File) {
  const epoch = libraryEpoch;
  if (file && !savedId(path)) sessionFiles.set(path, file);
  else if (!file) file = sessionFiles.get(path);
  if (get().tabs.some((t) => t.path === path)) {
    set({ active: path });
    return;
  }
  if (!file && androidApp && savedId(path)) {
    await incomingDocument("/saved/" + savedId(path)).catch(warn);
    return;
  }
  if (!file && needsFileSelection(path)) {
    warn(
      "Android no longer grants access to this file. Use Open files to select it again.",
    );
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
    if (file && file.size > 128 * 1024 * 1024)
      throw Error("Choose a file up to 128 MiB.");
    if (!file && !desktop)
      throw Error("Use Open files to select this file again.");
    const data = file
      ? await file.arrayBuffer()
      : await invoke<ArrayBuffer>("read_file", { path });
    if (epoch !== libraryEpoch || !get().tabs.includes(tab)) return;
    finish({ data });
    if (desktop) await refresh();
    else if (!isPrivate()) {
      const previous = get().rows.find((row) => row.path === path);
      await change(
        { ...previous, path, size: data.byteLength, opened: Date.now() },
        previous?.star ?? false,
      );
    }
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

export function heifPreviewUrl(path: string) {
  const id = androidApp && (originalId(path) || savedId(path));
  return id ? `/_omnix/heif/${id}` : undefined;
}
export function androidFileAction(
  path: string,
  action: "share" | "save" | "print" | "print-pdf",
) {
  const id = androidApp && (originalId(path) || savedId(path));
  return id ? `/_omnix/file/${action}/${id}` : undefined;
}

// Android hands us a one-use URL on the bundled app origin, never a filesystem path.
async function incomingDocument(path: string) {
  const epoch = libraryEpoch;
  if (!/^\/(incoming|saved)\/[a-f0-9-]{36}$/.test(path)) return;
  const response = await fetch(path + (isPrivate() ? "?private=1" : ""), {
    cache: "no-store",
  });
  if (!response.ok || !response.body) {
    throw Error(
      "Cannot read this document. Download it first, then use Open files.",
    );
  }
  // WebView may rewrite Content-Type on intercepted responses.
  const picked = response.headers.get("X-Omnix-Picked") === "1";
  const mime =
    response.headers.get("X-Omnix-Type") || "application/octet-stream";
  const types: Record<string, string> = {
    "application/vnd.oasis.opendocument.text": "odt",
    "application/vnd.oasis.opendocument.spreadsheet": "ods",
    "application/zip": "zip",
    "application/vnd.comicbook+zip": "cbz",
    "application/x-fictionbook+xml": "fb2",
    "application/pdf": "pdf",
    "application/msword": "doc",
    "application/rtf": "rtf",
    "text/rtf": "rtf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
      "docx",
    "application/vnd.ms-excel": "xls",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
    "application/vnd.ms-powerpoint": "ppt",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation":
      "pptx",
    "application/vnd.oasis.opendocument.presentation": "odp",
    "application/epub+zip": "epub",
    "text/plain": "txt",
    "text/csv": "csv",
    "text/markdown": "md",
    "text/tab-separated-values": "tsv",
    "text/html": "html",
    "text/css": "css",
    "text/javascript": "js",
    "application/javascript": "js",
    "application/json": "json",
    "application/xml": "xml",
    "text/xml": "xml",
    "application/yaml": "yaml",
    "text/yaml": "yaml",
    "application/x-yaml": "yaml",
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/svg+xml": "svg",
    "image/avif": "avif",
    "image/bmp": "bmp",
    "image/heic": "heic",
    "image/heif": "heif",
    "image/tiff": "tiff",
  };
  const format = types[mime];
  if (!picked && !format) {
    await response.body.cancel();
    throw Error(
      "This shared file type is not supported. Save it and use Open files.",
    );
  }
  const name =
    decodeURIComponent(response.headers.get("X-Omnix-Name") || "")
      .replace(/[\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, "_")
      .trim()
      .slice(0, 240) || (format ? `Document.${format}` : "Document");
  const sameFormat =
    ext(name) === format ||
    (format === "jpg" && ext(name) === "jpeg") ||
    (format === "tiff" && ext(name) === "tif") ||
    (["heic", "heif"].includes(format) &&
      ["heic", "heif"].includes(ext(name))) ||
    (format === "yaml" && ext(name) === "yml") ||
    (format === "md" && ext(name) === "markdown");
  const plainTextName =
    mime === "text/plain" &&
    (category(name) === "Developer files" ||
      ["txt", "csv", "tsv"].includes(ext(name)));
  const filename =
    format && !sameFormat && !plainTextName && (!picked || !category(name))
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
  if (epoch !== libraryEpoch) return;
  const file = new File(parts, filename, { type: mime });
  if (!picked && (format === "pdf" || format === "docx")) {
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
  const stable = response.headers.get("X-Omnix-Saved");
  const base =
    stable && /^[a-f0-9-]{36}$/.test(stable) && !isPrivate()
      ? "/saved/" + stable
      : path;
  if (epoch === libraryEpoch) await load(base + "/" + file.name, file);
}

if (!desktop) {
  window.addEventListener("omnix-document", (event) => {
    const path = (event as CustomEvent).detail;
    if (typeof path === "string") incomingDocument(path).catch(warn);
  });
}

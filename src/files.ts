import { create } from "zustand";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import examples from "./examples.json";
export const desktop = isTauri();
export const groups: Record<string, string[]> = {
  Documents: ["pdf", "docx", "doc", "txt", "rtf", "odt"],
  Spreadsheets: ["xlsx", "xls", "csv", "ods"],
  Presentations: ["pptx", "ppt", "odp"],
  Images: ["png", "jpg", "jpeg", "svg", "webp", "gif"],
  "Developer files": ["json", "xml", "md", "markdown", "yaml", "yml"],
  "E-books": ["epub"],
};
export const legacy = ["pptx", "ppt", "odp", "odt", "rtf", "doc"];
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
export const samples: Entry[] = examples;
const local = () =>
  JSON.parse(localStorage.getItem("examples") || "[]") as Entry[];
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
  const records = desktop ? await invoke<Entry[]>("history") : [];
  set({ rows: [...records, ...local()].sort((a, b) => b.opened! - a.opened!) });
}
export async function change(entry: Entry, star?: boolean) {
  if (!desktop || samples.some((s) => s.path === entry.path)) {
    const rest = local().filter((r) => r.path !== entry.path);
    if (star !== undefined)
      rest.unshift({ ...entry, opened: entry.opened || Date.now(), star });
    localStorage.setItem("examples", JSON.stringify(rest));
  } else await invoke("update", { path: entry.path, star: star ?? null });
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
  const sample = samples.find((s) => s.path === path);
  const native = desktop && !sample;
  const format = ext(path);
  const tab: Tab = {
    path,
    engine: legacy.includes(format)
      ? "pdf"
      : native && category(path) === "Spreadsheets"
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
    if (!native && [...legacy, "xlsx", "xls", "ods"].includes(format))
      throw Error("Open this file in the Omnix desktop app.");
    if (file && file.size > 128 * 1024 * 1024)
      throw Error("Choose a file up to 128 MiB.");
    let data: ArrayBuffer;
    if (sample) {
      const res = await fetch("/" + path);
      if (!res.ok) throw Error("Sample unavailable");
      data = await res.arrayBuffer();
    } else if (file) data = await file.arrayBuffer();
    else data = await invoke<ArrayBuffer>("read_file", { path });
    finish({ data });
    if (native) await refresh();
    else
      await change(
        { ...sample, path, size: data.byteLength, opened: Date.now() },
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

// Android hands us a one-use URL on the bundled app origin, never a filesystem path.
async function incomingDocument(path: string) {
  if (!/^\/incoming\/[a-f0-9-]{36}$/.test(path)) return;
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok || !response.body) {
    throw Error(
      "Cannot read this document. Download it first, then use Open files.",
    );
  }
  // WebView may rewrite Content-Type on intercepted responses.
  const mime = response.headers.get("X-Omnix-Type");
  if (
    mime !== "application/pdf" &&
    mime !==
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    await response.body.cancel();
    throw Error("Only PDF and DOCX files can be opened from another app.");
  }
  const format = mime === "application/pdf" ? "pdf" : "docx";
  const name =
    decodeURIComponent(response.headers.get("X-Omnix-Name") || "")
      .replace(/[\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, "_")
      .trim()
      .slice(0, 240) || `Document.${format}`;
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
  const file = new File(
    parts,
    ext(name) === format ? name : `${name}.${format}`,
    { type: mime },
  );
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
  await load(path + "/" + file.name, file);
}

if (!desktop) {
  window.addEventListener("omnix-document", (event) => {
    const path = (event as CustomEvent).detail;
    if (typeof path === "string") incomingDocument(path).catch(warn);
  });
}

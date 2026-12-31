import { lazy, Suspense, useEffect, useRef, useState } from "react";
const PdfMarkup = lazy(() => import("./PdfMarkup"));
import { androidApp, nameOf, ext, useStore } from "./files";

declare global {
  interface Window {
    omnixExportChunk?: (token: string, start: number) => string | null;
  }
}
export default function PdfTools({
  close,
  initialEdit,
}: {
  close: () => void;
  initialEdit?: { bytes: ArrayBuffer; page: number };
}) {
  const tabs = useStore((s) => s.tabs);
  const [editing, edit] = useState(Boolean(initialEdit));
  const [original] = useState(() =>
    initialEdit ? new Uint8Array(initialEdit.bytes) : null,
  );
  const [compressing, compress] = useState(false),
    [progress, setProgress] = useState("");
  const [compacted, setCompacted] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const [items, setItems] = useState(() =>
    tabs
      .filter(
        (t) => t.data && ["pdf", "jpg", "jpeg", "png"].includes(ext(t.path)),
      )
      .map((t) => ({ tab: t, included: true, range: "" })),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [output, setOutput] = useState<{
    bytes: Uint8Array<ArrayBuffer>;
    token: string;
    url: string;
  } | null>(null);
  const job = useRef<Worker | null>(null),
    dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    return () => job.current?.terminate();
  }, []);
  useEffect(() => {
    if (!output) return;
    const { token, bytes, url } = output;
    window.omnixExportChunk = (id, start) =>
      id === token &&
      Number.isSafeInteger(start) &&
      start >= 0 &&
      start < bytes.length
        ? btoa(String.fromCharCode(...bytes.subarray(start, start + 32768)))
        : null;
    const saved = (event: Event) => {
      if ((event as CustomEvent).detail === token) close();
    };
    window.addEventListener("omnix-export-saved", saved);
    return () => {
      delete window.omnixExportChunk;
      URL.revokeObjectURL(url);
      window.removeEventListener("omnix-export-saved", saved);
    };
  }, [output]);
  function generate() {
    const selected = items.filter((i) => i.included);
    if (!selected.length) {
      setError("Select at least one file.");
      return;
    }
    if (
      selected.reduce((n, i) => n + i.tab.data!.byteLength, 0) >
      64 * 1024 * 1024
    ) {
      setError("Select up to 64 MiB of files.");
      return;
    }
    const worker = new Worker(
      new URL("./pdfTools.worker.ts", import.meta.url),
      { type: "module" },
    );
    job.current = worker;
    setError("");
    setBusy(true);
    function stop() {
      worker.terminate();
      job.current = null;
      setBusy(false);
    }
    worker.onmessage = ({ data }) => {
      stop();
      if (data.error) {
        setError(data.error);
        return;
      }
      const bytes = data.bytes as Uint8Array<ArrayBuffer>;
      setOutput({
        bytes,
        token: crypto.randomUUID(),
        url: URL.createObjectURL(
          new Blob([bytes], { type: "application/pdf" }),
        ),
      });
    };
    worker.onerror = () => {
      stop();
      setError("PDF export failed. Try fewer pages.");
    };
    const inputs = selected.map((i) => ({
      bytes: i.tab.data!.slice(0),
      format: ext(i.tab.path),
      range: i.range,
    }));
    worker.postMessage(
      inputs,
      inputs.map((i) => i.bytes),
    );
  }
  return (
    <dialog
      ref={dialog}
      className="pdfTools"
      aria-label={initialEdit ? "Edit PDF" : "PDF tools"}
      onCancel={close}
    >
      <header>
        <h2>{initialEdit ? "Edit PDF copy" : "PDF tools"}</h2>
        <button onClick={close}>Close</button>
      </header>
      <p>
        {initialEdit
          ? "Add marks or text and save a new PDF. The original stays unchanged."
          : "Combine open PDFs and images, or extract a page range into a new PDF. Originals stay unchanged."}
      </p>
      {!initialEdit && items.length === 0 && (
        <p>Open a PDF, PNG or JPEG, then return here.</p>
      )}
      {!initialEdit && !output && (
        <fieldset disabled={busy}>
          {items.map((item, index) => (
            <div className="exportSource" key={item.tab.path}>
              <label>
                <input
                  type="checkbox"
                  checked={item.included}
                  onChange={() =>
                    setItems(
                      items.map((v, i) =>
                        i === index ? { ...v, included: !v.included } : v,
                      ),
                    )
                  }
                />{" "}
                {nameOf(item.tab.path)}
              </label>
              {ext(item.tab.path) === "pdf" && (
                <input
                  aria-label={"Page range for " + nameOf(item.tab.path)}
                  placeholder="All pages (or 1-3, 5)"
                  value={item.range}
                  onChange={(e) =>
                    setItems(
                      items.map((v, i) =>
                        i === index ? { ...v, range: e.target.value } : v,
                      ),
                    )
                  }
                />
              )}
              {index > 0 && (
                <button
                  onClick={() => {
                    const a = [...items];
                    [a[index - 1], a[index]] = [a[index], a[index - 1]];
                    setItems(a);
                  }}
                >
                  Move up
                </button>
              )}
            </div>
          ))}
          {items.length > 0 && (
            <button className="exportCTA" onClick={generate}>
              {busy ? "Creating PDF…" : "Create PDF"}
            </button>
          )}
        </fieldset>
      )}
      {editing && (output || original) && (
        <Suspense fallback={<p>Loading editor…</p>}>
          <PdfMarkup
            bytes={output?.bytes ?? original!}
            initialPage={initialEdit?.page}
            apply={(bytes) => {
              setOutput({
                bytes,
                token: crypto.randomUUID(),
                url: URL.createObjectURL(
                  new Blob([bytes], { type: "application/pdf" }),
                ),
              });
              edit(false);
            }}
            cancel={() => {
              if (initialEdit && !output) close();
              else edit(false);
            }}
          />
        </Suspense>
      )}
      {!editing && output && (
        <>
          <p>
            {compacted ? "Smaller image-only PDF ready" : "PDF ready"} ·{" "}
            {(output.bytes.length / 1024).toFixed(0)} KB
          </p>
          <button
            className="exportCTA"
            disabled={busy}
            onClick={() => edit(true)}
          >
            Highlight or sign
          </button>
          <button
            className="exportCTA"
            disabled={busy}
            onClick={() => compress((v) => !v)}
          >
            Compress copy
          </button>
          {compressing && (
            <div>
              <p>
                This makes a smaller, image-only PDF. Searchable text, links and
                accessibility information will be lost. Originals stay
                unchanged.
              </p>
              <button
                disabled={busy}
                onClick={async () => {
                  const controller = new AbortController();
                  abort.current = controller;
                  setBusy(true);
                  setError("");
                  try {
                    const { compactPdf } = await import("./compactPdf");
                    const bytes = await compactPdf(
                      output.bytes,
                      controller.signal,
                      (i, n) => setProgress(`Compressing ${i} / ${n}`),
                    );
                    if (controller.signal.aborted) return;
                    setOutput({
                      bytes,
                      token: crypto.randomUUID(),
                      url: URL.createObjectURL(
                        new Blob([bytes], { type: "application/pdf" }),
                      ),
                    });
                    compress(false);
                    setCompacted(true);
                  } catch (e) {
                    if (!controller.signal.aborted) setError(String(e));
                  } finally {
                    if (!controller.signal.aborted) {
                      setBusy(false);
                      setProgress("");
                    }
                  }
                }}
              >
                {progress || "Create smaller image-only PDF"}
              </button>
            </div>
          )}
          <a
            className="exportCTA"
            download={androidApp ? undefined : "Omnix export.pdf"}
            href={
              androidApp
                ? `/_omnix/export/${output.token}/${output.bytes.length}`
                : output.url
            }
          >
            Save PDF
          </a>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}

import { useEffect, useRef, useState } from "react";
import type { Worker } from "tesseract.js";

export default function OcrDialog({
  source,
  close,
}: {
  source: HTMLCanvasElement | HTMLImageElement;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(""),
    [status, setStatus] = useState("Preparing offline English OCR…");
  useEffect(() => {
    ref.current?.showModal();
    let cancelled = false;
    let worker: Worker | undefined;
    async function recognize() {
      const w =
          source instanceof HTMLImageElement
            ? source.naturalWidth
            : source.width,
        h =
          source instanceof HTMLImageElement
            ? source.naturalHeight
            : source.height;
      if (!w || !h) throw Error("The page is not ready yet.");
      const scale = Math.min(1, 2400 / Math.max(w, h));
      const page = document.createElement("canvas");
      page.width = Math.max(1, Math.round(w * scale));
      page.height = Math.max(1, Math.round(h * scale));
      const context = page.getContext("2d")!;
      context.fillStyle = "white";
      context.fillRect(0, 0, page.width, page.height);
      context.drawImage(source, 0, 0, page.width, page.height);
      const { createWorker, OEM } = await import("tesseract.js");
      if (cancelled) return;
      worker = await createWorker("eng", OEM.LSTM_ONLY, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr/tesseract-core-lstm.wasm.js",
        langPath: "/ocr",
        workerBlobURL: false,
        cacheMethod: "none",
        logger: (m) => {
          if (!cancelled && m.status === "recognizing text")
            setStatus(`Recognizing text · ${Math.round(m.progress * 100)}%`);
        },
      });
      if (cancelled) {
        await worker.terminate();
        return;
      }
      const result = await worker.recognize(page);
      if (!cancelled) {
        setText(result.data.text.trim());
        setStatus(
          result.data.text.trim()
            ? "Recognized text"
            : "No English text found.",
        );
      }
    }
    void recognize()
      .catch((e) => {
        if (!cancelled) setStatus(String(e));
      })
      .finally(() => {
        if (worker && !cancelled) void worker.terminate();
        worker = undefined;
      });
    return () => {
      cancelled = true;
      void worker?.terminate();
    };
  }, [source]);
  return (
    <dialog
      className="ocrDialog"
      ref={ref}
      aria-label="Offline OCR"
      onCancel={close}
    >
      <header>
        <h2>Offline OCR</h2>
        <button onClick={close}>Close</button>
      </header>
      <p role="status">{status}</p>
      {text && <textarea aria-label="Recognized text" readOnly value={text} />}
    </dialog>
  );
}

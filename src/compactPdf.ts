import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";

// Opt-in raster export for scan-heavy PDFs. Do not silently discard text layers.
export async function compactPdf(
  bytes: Uint8Array<ArrayBuffer>,
  signal: AbortSignal,
  progress: (p: number, total: number) => void,
) {
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { PDFDocument } = await import("pdf-lib");
  pdf.GlobalWorkerOptions.workerSrc = workerUrl;
  signal.throwIfAborted();
  const task = pdf.getDocument({
    data: bytes.slice(),
    cMapUrl: "/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/standard_fonts/",
    wasmUrl: "/wasm/",
  });
  const stop = () => {
    void task.destroy();
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    const doc = await task.promise;
    const output = await PDFDocument.create();
    let total = 0;
    for (let i = 1; i <= doc.numPages; i++) {
      signal.throwIfAborted();
      progress(i, doc.numPages);
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: Math.min(2, 1400 / Math.max(base.width, base.height)),
      });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      try {
        await page.render({ canvas, viewport, background: "white" }).promise;
        const blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(Error("Image encoding failed."))),
            "image/jpeg",
            0.67,
          ),
        );
        total += blob.size;
        if (total >= bytes.byteLength)
          throw Error(
            "This file is already smaller. The original export was kept.",
          );
        const image = await output.embedJpg(await blob.arrayBuffer());
        output
          .addPage([base.width, base.height])
          .drawImage(image, {
            x: 0,
            y: 0,
            width: base.width,
            height: base.height,
          });
      } finally {
        canvas.width = canvas.height = 0;
        page.cleanup();
      }
    }
    signal.throwIfAborted();
    const result = await output.save();
    if (result.length >= bytes.length)
      throw Error("No size reduction. The original export was kept.");
    return Uint8Array.from(result);
  } finally {
    signal.removeEventListener("abort", stop);
    await task.destroy();
  }
}

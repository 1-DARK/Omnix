import { PDFDocument } from "pdf-lib";

type Input = { bytes: ArrayBuffer; format: string; range: string };
function indices(range: string, count: number, remaining: number) {
  const selected: number[] = [];
  for (const segment of (range.trim() || `1-${count}`).split(",")) {
    const match = /^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(segment);
    if (!match) throw Error("Use page numbers or ranges such as 1-3, 5.");
    const low = Number(match[1]),
      high = Number(match[2] || match[1]);
    if (low < 1 || high > count || high < low)
      throw Error(`Choose pages between 1 and ${count}.`);
    if (selected.length + high - low + 1 > remaining)
      throw Error("An export can contain up to 500 pages.");
    for (let i = low; i <= high; i++) selected.push(i - 1);
  }
  return selected;
}
self.addEventListener("message", async ({ data }: { data: Input[] }) => {
  try {
    const out = await PDFDocument.create();
    for (const { bytes, format, range } of data) {
      if (out.getPageCount() >= 500)
        throw Error("An export can contain up to 500 pages.");
      if (format === "pdf") {
        const source = await PDFDocument.load(bytes);
        for (const page of await out.copyPages(
          source,
          indices(range, source.getPageCount(), 500 - out.getPageCount()),
        ))
          out.addPage(page);
      } else {
        const image =
          format === "png"
            ? await out.embedPng(bytes)
            : await out.embedJpg(bytes);
        const scale = Math.min(1, 1400 / Math.max(image.width, image.height));
        const width = image.width * scale,
          height = image.height * scale;
        out
          .addPage([width, height])
          .drawImage(image, { x: 0, y: 0, width, height });
      }
    }
    if (!out.getPageCount()) throw Error("Select at least one page.");
    const bytes = await out.save({ useObjectStreams: true });
    if (bytes.length > 64 * 1024 * 1024) throw Error("Export exceeds 64 MiB.");
    self.postMessage({ bytes }, { transfer: [bytes.buffer] });
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : "Could not create PDF.",
    });
  }
});

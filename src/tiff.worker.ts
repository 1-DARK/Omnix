import { decode, decodeImage, toRGBA8 } from "utif";

// Decode one page at a time, outside the reader thread. Check directory offsets
// before handing the input to UTIF (big TIFF and malformed chains are unsupported).
self.onmessage = ({ data }: { data: { data: ArrayBuffer; page?: number } }) => {
  try {
    const bytes = data.data;
    if (bytes.byteLength < 8 || bytes.byteLength > 32 * 1024 * 1024)
      throw Error("TIFF previews accept files up to 32 MiB.");
    const view = new DataView(bytes),
      bom = view.getUint16(0),
      le = bom === 0x4949;
    if ((!le && bom !== 0x4d4d) || view.getUint16(2, le) !== 42)
      throw Error("Unsupported TIFF header.");
    const seen = new Set<number>();
    for (let offset = view.getUint32(4, le); offset;) {
      if (
        seen.has(offset) ||
        seen.size >= 128 ||
        offset < 8 ||
        offset + 2 > view.byteLength
      )
        throw Error("Invalid or excessive TIFF page directories.");
      seen.add(offset);
      const tags = view.getUint16(offset, le);
      const next = offset + 2 + 12 * tags;
      if (next + 4 > view.byteLength) throw Error("Truncated TIFF directory.");
      offset = view.getUint32(next, le);
    }
    const frames = decode(bytes).filter((ifd) => ifd.t256 && ifd.t257);
    if (!frames.length || frames.length > 128)
      throw Error("No supported TIFF pages.");
    if (data.page === undefined) {
      self.postMessage({ count: frames.length });
      return;
    }
    const frame = frames[data.page];
    const tag = (name: string, fallback: number) =>
      Array.isArray(frame[name]) ? Number(frame[name][0]) : fallback;
    const width = tag("t256", 0),
      height = tag("t257", 0),
      samples = tag("t277", 1);
    if (
      width < 1 ||
      height < 1 ||
      width > 16384 ||
      height > 16384 ||
      width * height > 10_000_000 ||
      samples > 4 ||
      tag("t258", 1) > 16
    )
      throw Error("This TIFF page exceeds the image preview limit.");
    decodeImage(bytes, frame);
    const rgba = toRGBA8(frame);
    if (rgba.length !== width * height * 4) throw Error("Invalid TIFF pixels.");
    self.postMessage(
      { width, height, pixels: rgba.buffer },
      { transfer: [rgba.buffer] },
    );
  } catch (e) {
    self.postMessage({
      error: e instanceof Error ? e.message : "Could not read this TIFF.",
    });
  }
};

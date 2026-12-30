import { find, read } from "cfb";
import { checkOfficeSize } from "./office-package";

type RecordHeader = {
  type: number;
  instance: number;
  container: boolean;
  start: number;
  end: number;
};
const MAX_SLIDES = 500;
const MAX_TEXT = 2_000_000;

function binarySlides(data: ArrayBuffer) {
  checkOfficeSize(data);
  const input = new Uint8Array(data);
  if (
    ![0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every(
      (byte, i) => input[i] === byte,
    )
  )
    throw Error("This file does not look like a PowerPoint PPT presentation.");
  const file = read(input, { type: "array" });
  const docData = find(file, "/PowerPoint Document")?.content;
  const userData = find(file, "/Current User")?.content;
  if (!docData?.length || !userData?.length)
    throw Error("The PowerPoint document streams are missing.");
  const bytes = Uint8Array.from(docData);
  const doc = new DataView(bytes.buffer);
  const current = new DataView(Uint8Array.from(userData).buffer);
  if (
    current.byteLength < 20 ||
    current.getUint16(2, true) !== 4086 ||
    current.getUint32(12, true) !== 0xe391c05f
  )
    throw Error(
      "Encrypted or unreadable PowerPoint presentations aren't supported.",
    );

  function at(offset: number, limit = doc.byteLength): RecordHeader {
    if (offset < 0 || offset + 8 > limit)
      throw Error("Invalid PowerPoint record.");
    const flags = doc.getUint16(offset, true);
    const start = offset + 8;
    const end = start + doc.getUint32(offset + 4, true);
    if (end > limit) throw Error("Truncated PowerPoint record.");
    return {
      type: doc.getUint16(offset + 2, true),
      instance: flags >>> 4,
      container: (flags & 15) === 15,
      start,
      end,
    };
  }

  function* children(parent: RecordHeader) {
    for (let cursor = parent.start; cursor < parent.end;) {
      const child = at(cursor, parent.end);
      yield child;
      cursor = child.end;
    }
  }

  // Resolve the last saved document and its live slides, rather than rescanning deleted slides.
  const offsets = new Map<number, number>();
  const edits = new Set<number>();
  let docId: number | undefined;
  let edit = current.getUint32(16, true);
  while (edit) {
    if (edits.has(edit) || edits.size >= 4096)
      throw Error("Invalid PowerPoint edit history.");
    edits.add(edit);
    const user = at(edit);
    if (user.type !== 4085 || user.end - user.start < 20)
      throw Error("Invalid PowerPoint edit record.");
    docId ??= doc.getUint32(user.start + 16, true);
    const directory = at(doc.getUint32(user.start + 12, true));
    if (directory.type !== 6001 && directory.type !== 6002)
      throw Error("Missing PowerPoint record directory.");
    let cursor = directory.start;
    while (cursor < directory.end) {
      if (cursor + 4 > directory.end)
        throw Error("Invalid PowerPoint record directory.");
      const entry = doc.getUint32(cursor, true);
      const id = entry & 0xfffff;
      const count = entry >>> 20;
      cursor += 4;
      if (!count || cursor + count * 4 > directory.end)
        throw Error("Invalid PowerPoint record offsets.");
      for (let i = 0; i < count; i++, cursor += 4) {
        if (!offsets.has(id + i))
          offsets.set(id + i, doc.getUint32(cursor, true));
        if (offsets.size > 100_000)
          throw Error("Too many PowerPoint records to preview.");
      }
    }
    edit = doc.getUint32(user.start + 8, true);
  }
  const root = docId == null ? undefined : offsets.get(docId);
  if (root == null) throw Error("No saved PowerPoint document was found.");
  const container = at(root);
  if (container.type !== 1000) throw Error("Invalid PowerPoint document.");
  const list = Array.from(children(container)).find(
    (record) => record.type === 4080 && record.instance === 0,
  );
  if (!list) throw Error("No slides were found in this PowerPoint file.");

  let remaining = MAX_TEXT;
  const legacy = new TextDecoder("windows-1252");
  const unicode = new TextDecoder("utf-16le");
  function text(record: RecordHeader) {
    if (record.type !== 4000 && record.type !== 4008) return "";
    remaining -= record.end - record.start;
    if (remaining < 0)
      throw Error("This presentation contains too much text to preview.");
    return (record.type === 4000 ? unicode : legacy)
      .decode(bytes.subarray(record.start, record.end))
      .replace(/\0/g, "");
  }
  function findShapeText(record: RecordHeader, lines: Set<string>, depth = 0) {
    if (depth > 24)
      throw Error("This PowerPoint layout is too deeply nested to preview.");
    // OfficeArtClientTextbox contains PowerPoint text records even without the container flag.
    if (!record.container && record.type !== 0xf00d) return;
    for (const child of children(record)) {
      for (const line of text(child).split(/[\r\n\u000b]+/))
        if (line.trim()) lines.add(line.trim());
      findShapeText(child, lines, depth + 1);
    }
  }
  const slides: { id: number; lines: Set<string> }[] = [];
  for (const record of children(list)) {
    if (record.type === 1011) {
      if (slides.length >= MAX_SLIDES || record.end - record.start < 4)
        throw Error("Too many or invalid PowerPoint slides.");
      slides.push({ id: doc.getUint32(record.start, true), lines: new Set() });
    } else {
      const currentSlide = slides.at(-1);
      for (const line of text(record).split(/[\r\n\u000b]+/))
        if (line.trim()) currentSlide?.lines.add(line.trim());
    }
  }
  return slides.map(({ id, lines }) => {
    const offset = offsets.get(id);
    if (offset != null) {
      const slide = at(offset);
      if (slide.type === 1006) findShapeText(slide, lines);
    }
    return [...lines];
  });
}

self.addEventListener(
  "message",
  (event: MessageEvent<{ data: ArrayBuffer }>) => {
    try {
      self.postMessage({ slides: binarySlides(event.data.data) });
    } catch (error) {
      self.postMessage({
        error:
          error instanceof Error
            ? error.message
            : "Could not read this PowerPoint presentation.",
      });
    }
  },
);

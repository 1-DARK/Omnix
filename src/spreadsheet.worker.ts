import { read, utils } from "xlsx";
import { checkOfficeSize, officeParts } from "./office-package";

const MAX_CELLS = 500_000;

function readWorkbook(data: ArrayBuffer, format: "xls" | "xlsx" | "ods") {
  checkOfficeSize(data);
  const bytes = new Uint8Array(data);
  if (format === "ods") {
    const parts = officeParts(data, (name) => name === "mimetype");
    if (
      !parts.mimetype ||
      new TextDecoder().decode(parts.mimetype).trim() !==
        "application/vnd.oasis.opendocument.spreadsheet"
    )
      throw Error("Invalid OpenDocument spreadsheet.");
  } else if (format === "xlsx") {
    let workbook = false;
    officeParts(data, (name) => {
      if (name === "xl/workbook.xml") workbook = true;
      return false;
    });
    if (!workbook)
      throw Error("No Excel workbook was found in this XLSX file.");
  } else {
    const compound = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every(
      (byte, i) => bytes[i] === byte,
    );
    const biff = bytes[0] === 9 && [0, 2, 4, 8].includes(bytes[1]);
    if (!compound && !biff)
      throw Error("This file does not look like an XLS workbook.");
  }
  const book = read(bytes, {
    type: "array",
    dense: false,
    cellFormula: false,
    cellStyles: true,
    cellHTML: false,
    bookVBA: false,
    sheetRows: MAX_CELLS + 1,
  });
  if (book.SheetNames.length > 512)
    throw Error("This workbook has too many sheets to preview.");
  let remaining = MAX_CELLS;
  return book.SheetNames.map((name) => {
    const sheet = book.Sheets[name];
    const range = sheet?.["!fullref"] || sheet?.["!ref"];
    if (!range) return { name, rows: [] };
    const { e } = utils.decode_range(range);
    if (
      !Number.isSafeInteger(e.r) ||
      !Number.isSafeInteger(e.c) ||
      e.r < 0 ||
      e.c < 0 ||
      e.c >= 16384
    )
      throw Error("This workbook has an invalid cell range.");
    // Preview from A1 so leading empty cells don't shift cell addresses.
    remaining -= (e.r + 1) * (e.c + 1);
    if (remaining < 0) throw Error("Preview limit of 500,000 cells exceeded.");
    const rows = Array.from({ length: e.r + 1 }, (_, r) =>
      Array.from({ length: e.c + 1 }, (_, c) => {
        const cell = sheet[utils.encode_cell({ r, c })];
        return cell?.v == null ? "" : (cell.w ?? String(cell.v));
      }),
    );
    const columns = Array.from(
      { length: e.c + 1 },
      (_, i) => sheet["!cols"]?.[i]?.wpx || 0,
    );
    const heights = Array.from(
      { length: e.r + 1 },
      (_, i) => sheet["!rows"]?.[i]?.hpx || 0,
    );
    const merges = (sheet["!merges"] || [])
      .slice(0, 5000)
      .filter(
        ({ s, e: end }) =>
          s.r >= 0 &&
          s.c >= 0 &&
          end.r <= e.r &&
          end.c <= e.c &&
          end.r >= s.r &&
          end.c >= s.c,
      );
    return { name, rows, columns, heights, merges };
  });
}

self.addEventListener(
  "message",
  (
    event: MessageEvent<{ data: ArrayBuffer; format: "xls" | "xlsx" | "ods" }>,
  ) => {
    try {
      self.postMessage({
        sheets: readWorkbook(event.data.data, event.data.format),
      });
    } catch (error) {
      self.postMessage({
        error:
          error instanceof Error
            ? error.message
            : "Could not read this Excel workbook.",
      });
    }
  },
);

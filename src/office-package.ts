import { unzipSync } from "fflate";

const MAX_FILE = 32 * 1024 * 1024;
const MAX_PART = 24 * 1024 * 1024;
const MAX_UNPACKED = 96 * 1024 * 1024;
const MAX_PARTS = 4096;

export function checkOfficeSize(data: ArrayBuffer) {
  if (data.byteLength > MAX_FILE)
    throw Error("Office previews accept files up to 32 MiB on this device.");
}

// Inspect the ZIP directory before inflating any selected parts. Nothing is written to disk.
export function officeParts(
  data: ArrayBuffer,
  extract: (part: string) => boolean,
) {
  checkOfficeSize(data);
  let total = 0;
  let count = 0;
  const names = new Set<string>();
  return unzipSync(new Uint8Array(data), {
    filter: ({ name, originalSize }) => {
      total += originalSize;
      if (
        ++count > MAX_PARTS ||
        originalSize > MAX_PART ||
        total > MAX_UNPACKED
      )
        throw Error("The Office file is too large to unpack for a preview.");
      if (
        names.has(name) ||
        /[\\\0]/.test(name) ||
        name.startsWith("/") ||
        name.split("/").includes("..")
      )
        throw Error("Invalid Office archive entry.");
      names.add(name);
      return extract(name);
    },
  });
}

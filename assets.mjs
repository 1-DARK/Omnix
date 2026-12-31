import { cpSync, mkdirSync } from "node:fs";
mkdirSync("public/ocr", { recursive: true });
for (const [src, dest] of [
  ["tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["tesseract.js/dist/worker.min.js.LICENSE.txt", "worker.min.js.LICENSE.txt"],
  [
    "tesseract.js-core/tesseract-core-lstm.wasm.js",
    "tesseract-core-lstm.wasm.js",
  ],
  ["tesseract.js-core/LICENSE", "LICENSE"],
  [
    "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
    "eng.traineddata.gz",
  ],
])
  cpSync("node_modules/" + src, "public/ocr/" + dest);
for (const folder of ["cmaps", "standard_fonts", "wasm", "iccs"])
  cpSync("node_modules/pdfjs-dist/" + folder, "public/" + folder, {
    recursive: true,
  });

import { checkOfficeSize } from "./office-package";
import { toMarkdown as doc } from "@mdgate/doc";
import { toMarkdown as rtf } from "@mdgate/rtf";

self.onmessage = async ({
  data,
}: MessageEvent<{ data: ArrayBuffer; format: "doc" | "rtf" }>) => {
  try {
    checkOfficeSize(data.data);
    const toMarkdown = data.format === "doc" ? doc : rtf;
    const markdown = await toMarkdown(new Uint8Array(data.data), {
      path: `document.${data.format}`,
    });
    if (markdown.length > 2_000_000)
      throw Error("This document contains too much text to preview.");
    self.postMessage({ markdown });
  } catch (error) {
    self.postMessage({
      error:
        error instanceof Error
          ? error.message
          : "Could not open this Word document.",
    });
  }
};

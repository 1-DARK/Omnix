import type { DocumentView, Page } from "./render";
import { officeParts, checkOfficeSize } from "./office-package";

function textPage(label: string, text: string): Page {
  return {
    label,
    text: async () => text,
    draw: async (host) => {
      host.className = "article";
      host.style.whiteSpace = "pre-wrap";
      host.textContent = text || "No readable text.";
    },
  };
}
export function portable(data: ArrayBuffer, format: string): DocumentView {
  checkOfficeSize(data);
  if (format === "zip") {
    const files: string[] = [];
    officeParts(data, (name) => {
      if (!name.endsWith("/")) files.push(name);
      return false;
    });
    return {
      pages: [
        textPage("Archive contents", files.join("\n") || "Empty archive"),
      ],
    };
  }
  if (format === "cbz") {
    const types: Record<string, string> = {
      png: "image/png",
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      webp: "image/webp",
      gif: "image/gif",
      avif: "image/avif",
      bmp: "image/bmp",
    };
    const parts = officeParts(
      data,
      (name) =>
        !name.startsWith("__MACOSX/") &&
        /\.(png|jpe?g|webp|gif|avif|bmp)$/i.test(name),
    );
    const names = Object.keys(parts).sort(
      new Intl.Collator(undefined, { numeric: true }).compare,
    );
    if (!names.length) throw Error("No supported comic images found.");
    const urls = new Map<string, string>();
    return {
      pages: names.map((name, i) => ({
        label: `Page ${i + 1} / ${names.length}`,
        draw: async (host) => {
          let url = urls.get(name);
          if (!url) {
            url = URL.createObjectURL(
              new Blob([Uint8Array.from(parts[name])], {
                type: types[name.split(".").pop()!.toLowerCase()],
              }),
            );
            urls.set(name, url);
          }
          const image = new Image();
          image.src = url;
          image.alt = name;
          await image.decode();
          host.className = "picture";
          host.append(image);
        },
      })),
      dispose: () => urls.forEach((url) => URL.revokeObjectURL(url)),
    };
  }
  const bytes =
    format === "fb2"
      ? data
      : officeParts(data, (name) => name === "content.xml")["content.xml"];
  if (!bytes) throw Error("Missing document content.");
  const source = new TextDecoder().decode(bytes);
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(source))
    throw Error("Unsupported XML declarations.");
  const xml = new DOMParser().parseFromString(source, "application/xml");
  const root = xml.getElementsByTagNameNS(
    "*",
    format === "fb2" ? "body" : "text",
  )[0];
  if (!root || xml.querySelector("parsererror"))
    throw Error("Invalid document.");
  const lines = Array.from(root.getElementsByTagName("*"))
    .filter((el) => ["p", "h", "subtitle", "v"].includes(el.localName))
    .map((el) => el.textContent || "");
  const pages: Page[] = [];
  for (let i = 0; i < lines.length; i += 100)
    pages.push(
      textPage(
        `Section ${pages.length + 1}`,
        lines.slice(i, i + 100).join("\n\n"),
      ),
    );
  return { pages: pages.length ? pages : [textPage("Document", "")] };
}

import { officeParts } from "./office-package";
import { readOfficeWorker } from "./office-worker";
import type { DocumentView } from "./render";

type Block = { text: string } | { image: string };
type Slide = Block[];
type Parts = Record<string, Uint8Array>;
const MAX_SLIDES = 500;
const MAX_TEXT = 2_000_000;
const MEDIA = /\.(png|jpe?g|gif|webp)$/i;
const TEXT = new TextDecoder();
const XLINK = "http://www.w3.org/1999/xlink";

function xml(parts: Parts, name: string) {
  const part = parts[name];
  if (!part) throw Error(`A required presentation part is missing: ${name}`);
  const source = TEXT.decode(part);
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(source))
    throw Error("Unsupported XML declarations in the presentation.");
  const result = new DOMParser().parseFromString(source, "application/xml");
  if (result.getElementsByTagName("parsererror").length)
    throw Error("Invalid XML in the presentation.");
  return result;
}

function elements(node: Document | Element, name: string) {
  return Array.from(node.getElementsByTagNameNS("*", name));
}

function internalPath(part: string, target: string) {
  if (!target || target.includes("\\")) return undefined;
  try {
    const url = new URL(target, `https://office.invalid/${part}`);
    if (
      url.origin === "https://office.invalid" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    )
      return decodeURIComponent(url.pathname.slice(1));
  } catch {
    // Malformed or external relationship; don't open it.
  }
}

function relationships(parts: Parts, part: string) {
  const slash = part.lastIndexOf("/") + 1;
  const rel = part.slice(0, slash) + "_rels/" + part.slice(slash) + ".rels";
  const targets = new Map<string, string>();
  if (!parts[rel]) return targets;
  for (const link of elements(xml(parts, rel), "Relationship")) {
    if (link.getAttribute("TargetMode")?.toLowerCase() === "external") continue;
    const id = link.getAttribute("Id");
    const target = internalPath(part, link.getAttribute("Target") || "");
    if (id && target) targets.set(id, target);
  }
  return targets;
}

function relationshipId(node: Element, name: string) {
  return Array.from(node.attributes).find(
    (attr) =>
      attr.localName === name && attr.namespaceURI?.endsWith("/relationships"),
  )?.value;
}

function walk(root: Element, visit: (element: Element) => boolean | void) {
  const stack = Array.from(root.children).reverse();
  while (stack.length) {
    const element = stack.pop()!;
    if (visit(element) !== false) {
      for (let i = element.children.length - 1; i >= 0; i--)
        stack.push(element.children[i]);
    }
  }
}

function pptxSlides(parts: Parts): Slide[] {
  const main = "ppt/presentation.xml";
  const targets = relationships(parts, main);
  const ids = elements(xml(parts, main), "sldId");
  if (ids.length > MAX_SLIDES)
    throw Error("Preview limit of 500 slides exceeded.");
  return ids.map((entry) => {
    const part = targets.get(relationshipId(entry, "id") || "");
    if (!part || !/^ppt\/slides\/[^/]+\.xml$/.test(part))
      throw Error("The slide order could not be read.");
    const slide = xml(parts, part);
    const rels = relationships(parts, part);
    const blocks: Slide = [];
    walk(slide.documentElement, (element) => {
      if (element.localName === "p") {
        let text = "";
        walk(element, (child) => {
          if (child.localName === "t") text += child.textContent || "";
          else if (child.localName === "br") text += "\n";
        });
        if (text.trim()) blocks.push({ text: text.trim() });
        return false;
      }
      if (element.localName === "blip") {
        const image = rels.get(relationshipId(element, "embed") || "");
        if (image && MEDIA.test(image) && parts[image]) blocks.push({ image });
      }
    });
    return blocks;
  });
}

function odpSlides(parts: Parts): Slide[] {
  const content = xml(parts, "content.xml");
  const deck = elements(content, "presentation").find(
    (element) =>
      element.namespaceURI ===
      "urn:oasis:names:tc:opendocument:xmlns:office:1.0",
  );
  if (!deck)
    throw Error("No OpenDocument presentation was found in this file.");
  const pages = Array.from(deck.children).filter(
    (element) => element.localName === "page",
  );
  if (pages.length > MAX_SLIDES)
    throw Error("Preview limit of 500 slides exceeded.");
  return pages.map((page) => {
    const blocks: Slide = [];
    walk(page, (element) => {
      if (element.localName === "notes") return false;
      if (["p", "h"].includes(element.localName)) {
        const text = (element.textContent || "").trim();
        if (text) blocks.push({ text });
        return false;
      }
      if (element.localName === "image") {
        const image = internalPath(
          "content.xml",
          element.getAttributeNS(XLINK, "href") || "",
        );
        if (image && MEDIA.test(image) && parts[image]) blocks.push({ image });
      }
    });
    return blocks;
  });
}

export async function presentation(
  data: ArrayBuffer,
  format: "ppt" | "pptx" | "odp",
): Promise<DocumentView> {
  let slides: Slide[];
  let parts: Parts = {};
  if (format === "ppt") {
    const worker = new Worker(new URL("./ppt.worker.ts", import.meta.url), {
      type: "module",
    });
    const binary = await readOfficeWorker<{ slides: string[][] }>(worker, data);
    slides = binary.slides.map((lines) => lines.map((text) => ({ text })));
  } else {
    parts = officeParts(
      data,
      (name) =>
        MEDIA.test(name) ||
        (format === "odp"
          ? name === "content.xml"
          : /^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|slides\/(?:[^/]+\.xml|_rels\/[^/]+\.xml\.rels))$/.test(
              name,
            )),
    );
    slides = format === "odp" ? odpSlides(parts) : pptxSlides(parts);
  }
  if (!slides.length) throw Error("No slides were found in this presentation.");
  let total = 0;
  for (const blocks of slides) {
    for (const block of blocks)
      total += "text" in block ? block.text.length : 1;
    if (total > MAX_TEXT)
      throw Error("This presentation contains too much content to preview.");
  }
  const urls = new Map<string, string>();
  return {
    dispose: () => {
      for (const url of urls.values()) URL.revokeObjectURL(url);
      urls.clear();
    },
    pages: slides.map((blocks, i) => ({
      label: `Slide ${i + 1} / ${slides.length}`,
      text: async () =>
        blocks
          .flatMap((block) => ("text" in block ? [block.text] : []))
          .join("\n"),
      draw: async (host) => {
        host.className = "article slidePreview";
        for (const block of blocks) {
          if ("text" in block) {
            const paragraph = document.createElement("p");
            paragraph.textContent = block.text;
            host.append(paragraph);
          } else {
            let url = urls.get(block.image);
            if (!url) {
              const extension = block.image.split(".").pop()!.toLowerCase();
              const type = extension === "jpg" ? "jpeg" : extension;
              url = URL.createObjectURL(
                new Blob([Uint8Array.from(parts[block.image])], {
                  type: `image/${type}`,
                }),
              );
              urls.set(block.image, url);
            }
            const image = new Image();
            image.alt = "Embedded slide image";
            image.src = url;
            host.append(image);
          }
        }
        if (!blocks.length)
          host.textContent =
            "No text or supported images to preview on this slide.";
      },
    })),
  };
}

import { officeParts } from "./office-package";
import { readOfficeWorker } from "./office-worker";
import type { DocumentView } from "./render";

type Box = {
  left: number;
  top: number;
  width: number;
  height: number;
  font?: number;
  color?: string;
  bold?: boolean;
  align?: "left" | "center" | "right";
};
type Block = ({ text: string } | { image: string }) & { box?: Box };
type Slide = Block[] & { aspect?: number; background?: string };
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

const child = (el: Element | undefined, name: string) =>
  el && Array.from(el.children).find((e) => e.localName === name);
const color = (el?: Element) => {
  const hex = el && elements(el, "srgbClr")[0]?.getAttribute("val");
  return hex && /^[a-f\d]{6}$/i.test(hex) ? `#${hex}` : undefined;
};
function pptxSlides(parts: Parts): Slide[] {
  const main = "ppt/presentation.xml";
  const targets = relationships(parts, main);
  const presentation = xml(parts, main);
  const ids = elements(presentation, "sldId");
  const size = elements(presentation, "sldSz")[0];
  const width = Math.max(1, Number(size?.getAttribute("cx")) || 9144000),
    height = Math.max(1, Number(size?.getAttribute("cy")) || 5143500);
  const layoutCache = new Map<string, Document>();
  if (ids.length > MAX_SLIDES)
    throw Error("Preview limit of 500 slides exceeded.");
  return ids.map((entry) => {
    const part = targets.get(relationshipId(entry, "id") || "");
    if (!part || !/^ppt\/slides\/[^/]+\.xml$/.test(part))
      throw Error("The slide order could not be read.");
    const slide = xml(parts, part);
    const rels = relationships(parts, part);
    const blocks: Slide = [];
    const layoutPath = [...rels.values()].find((name) =>
      /^ppt\/slideLayouts\/[^/]+\.xml$/.test(name),
    );
    let layout = layoutPath ? layoutCache.get(layoutPath) : undefined;
    if (layoutPath && parts[layoutPath] && !layout) {
      layout = xml(parts, layoutPath);
      layoutCache.set(layoutPath, layout);
    }
    blocks.aspect = Math.max(0.25, Math.min(4, width / height));
    blocks.background = color(elements(slide, "bg")[0]);
    function placement(el: Element, paragraph?: Element): Box | undefined {
      let shape: Element | null = el;
      while (shape && !["sp", "pic", "graphicFrame"].includes(shape.localName))
        shape = shape.parentElement;
      if (!shape || shape.parentElement?.localName !== "spTree") return;
      const ph = elements(shape, "ph")[0];
      const placeholder =
        ph && layout
          ? elements(layout, "sp").find((sp) => {
              const match = elements(sp, "ph")[0];
              if (!match) return false;
              const idx = ph.getAttribute("idx");
              const type = ph.getAttribute("type") || "body";
              return idx !== null
                ? match.getAttribute("idx") === idx
                : (match.getAttribute("type") || "body") === type;
            })
          : undefined;
      const tf =
        child(child(shape, "spPr"), "xfrm") ??
        child(child(placeholder, "spPr"), "xfrm");
      const off = child(tf, "off"),
        ext = child(tf, "ext");
      if (!off || !ext || +(tf?.getAttribute("rot") || 0)) return;
      const left = (Number(off.getAttribute("x")) / width) * 100,
        top = (Number(off.getAttribute("y")) / height) * 100;
      const w = (Number(ext.getAttribute("cx")) / width) * 100,
        h = (Number(ext.getAttribute("cy")) / height) * 100;
      if (
        ![left, top, w, h].every(Number.isFinite) ||
        w <= 0 ||
        h <= 0 ||
        w > 300 ||
        h > 300 ||
        Math.abs(left) > 300 ||
        Math.abs(top) > 300
      )
        return;
      const props = paragraph && elements(paragraph, "rPr")[0];
      const font =
        Number(props?.getAttribute("sz")) ||
        (ph && ["title", "ctrTitle"].includes(ph.getAttribute("type") || "")
          ? 3200
          : 2000);
      const val = paragraph && child(paragraph, "pPr")?.getAttribute("algn");
      return {
        left,
        top,
        width: w,
        height: h,
        font: Math.max(0.8, Math.min(10, ((font * 127) / width) * 100)),
        color: color(props),
        bold: props?.getAttribute("b") === "1",
        align: val === "ctr" ? "center" : val === "r" ? "right" : "left",
      };
    }
    const lineCount = new Map<Element, number>();
    walk(slide.documentElement, (element) => {
      if (element.localName === "p") {
        let text = "";
        walk(element, (child) => {
          if (child.localName === "t") text += child.textContent || "";
          else if (child.localName === "br") text += "\n";
        });
        if (text.trim()) {
          const box = placement(element, element);
          if (box && element.parentElement) {
            const row = lineCount.get(element.parentElement) || 0;
            const lineHeight = ((box.font! * width) / height) * 1.24;
            box.top += row * lineHeight;
            box.height = lineHeight * Math.max(1, text.split("\n").length);
            lineCount.set(
              element.parentElement,
              row + Math.max(1, text.split("\n").length),
            );
          }
          blocks.push({ text: text.trim(), box });
        }
        return false;
      }
      if (element.localName === "blip") {
        const image = rels.get(relationshipId(element, "embed") || "");
        if (image && MEDIA.test(image) && parts[image])
          blocks.push({ image, box: placement(element) });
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
          : /^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|slides\/(?:[^/]+\.xml|_rels\/[^/]+\.xml\.rels)|slideLayouts\/[^/]+\.xml)$/.test(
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
        const positioned = Boolean(
          blocks.aspect && blocks.length && blocks.every((block) => block.box),
        );
        host.className = positioned ? "slideLayout" : "article slidePreview";
        if (positioned) {
          host.style.aspectRatio = String(blocks.aspect);
          if (blocks.background) host.style.backgroundColor = blocks.background;
        }
        function place(el: HTMLElement, box?: Box) {
          if (!positioned || !box) return;
          Object.assign(el.style, {
            left: `${box.left}%`,
            top: `${box.top}%`,
            width: `${box.width}%`,
            height: `${box.height}%`,
            fontSize: `${box.font || 2}cqw`,
            textAlign: box.align,
            fontWeight: box.bold ? "700" : "400",
            color: box.color,
          });
        }
        for (const block of blocks) {
          if ("text" in block) {
            const paragraph = document.createElement("p");
            paragraph.textContent = block.text;
            place(paragraph, block.box);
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
            place(image, block.box);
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

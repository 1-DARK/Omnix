import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
});
try {
  const page = await browser.newPage({
    viewport: { width: 620, height: 490 },
    hasTouch: true,
  });
  page.setDefaultTimeout(8000);
  await page.route("http://localhost/**", (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({
      path: "dist" + (url.pathname === "/" ? "/index.html" : url.pathname),
    });
  });
  await page.goto("http://localhost");
  const input = page.locator("#picker");
  await input.setInputFiles("tests/fixtures/South Island guide.pdf");
  const reader = page.locator(".viewer:visible");
  const actions = async (name) => {
    await reader
      .getByRole("button", { name: "File actions", exact: true })
      .click();
    await reader
      .getByRole("dialog", { name: "File actions" })
      .getByRole("button", { name, exact: true })
      .click();
  };
  const current = reader.locator("[data-current] .pdfPage");
  await current.waitFor();
  await page.waitForFunction(() => {
    const pane = document.querySelector(".viewer:not([hidden]) .stage");
    const pdf = pane?.querySelector("[data-current] .pdfPage");
    return pdf && pane.clientWidth - pdf.getBoundingClientRect().width <= 3;
  });
  assert.equal(
    await current.evaluate((el) => getComputedStyle(el).boxShadow),
    "none",
  );
  const dims = (el) => [el.style.width, el.style.height];
  const base = await current.evaluate(dims);
  await actions("Fit page");
  await page.waitForFunction(() => {
    const p = document.querySelector(
        ".viewer:not([hidden]) [data-current] .pdfPage",
      ),
      s = p?.closest(".stage");
    return p && s && p.getBoundingClientRect().height <= s.clientHeight;
  });
  await actions("Night view");
  assert.notEqual(
    await current
      .locator("canvas")
      .evaluate((el) => getComputedStyle(el).filter),
    "none",
  );
  await page.emulateMedia({ media: "print" });
  assert.equal(
    await current
      .locator("canvas")
      .evaluate((el) => getComputedStyle(el).filter),
    "none",
  );
  await page.emulateMedia({ media: "screen" });
  await reader.getByTitle("Jump to page").click();
  await reader.getByTitle("Go to page 2").click();
  await reader.locator('[data-page="1"][data-current] .pdfPage').waitFor();
  await actions("Rotate view 90°");
  await reader.locator('[data-page="1"][data-current] .pdfPage').waitFor();
  assert.deepEqual(await current.evaluate(dims), base.toReversed());
  await actions("Edit PDF");
  const editor = reader.getByRole("dialog", { name: "Edit PDF" });
  const area = editor.getByLabel("Draw on page");
  await area.waitFor();
  await editor.getByText("2 / 3", { exact: true }).waitFor();
  await editor.getByRole("button", { name: "Add text" }).click();
  await editor.getByLabel("Text to add").fill("Added in Omnix");
  await area.click({ position: { x: 30, y: 40 } });
  await editor.getByRole("button", { name: "Apply marks" }).click();
  const download = page.waitForEvent("download");
  await editor.getByRole("link", { name: "Save PDF" }).click();
  const edited = await readFile(await (await download).path());
  const source = await PDFDocument.load(
    await readFile("tests/fixtures/South Island guide.pdf"),
  );
  const copy = await PDFDocument.load(edited);
  assert.equal(copy.getPageCount(), 3);
  assert.equal(
    copy.getPage(1).getRotation().angle,
    source.getPage(1).getRotation().angle,
  );
  await editor.getByRole("button", { name: "Close", exact: true }).click();
  await input.setInputFiles({
    name: "edited.pdf",
    mimeType: "application/pdf",
    buffer: edited,
  });
  await reader.getByTitle("Jump to page").click();
  await reader.getByTitle("Go to page 2").click();
  await reader.getByText("Added in Omnix", { exact: true }).waitFor();
  console.log(
    "PDF fit, night view, page-preserving rotation and editable PDF copies passed",
  );
} finally {
  await browser.close();
}

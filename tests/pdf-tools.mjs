import { chromium } from "playwright";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.route("http://localhost/**", (route) => {
    const u = new URL(route.request().url());
    return route.fulfill({
      path: "dist" + (u.pathname === "/" ? "/index.html" : u.pathname),
    });
  });
  await page.goto("http://localhost/");
  const picker = page.locator("#picker");
  await picker.setInputFiles("tests/fixtures/South Island guide.pdf");
  await page.locator(".viewer:visible canvas").first().waitFor();
  const other = await PDFDocument.create();
  other.addPage([320, 420]);
  await picker.setInputFiles({
    name: "small.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(await other.save()),
  });
  await page.locator(".viewer:visible canvas").waitFor();
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 540;
    c.height = 380;
    const ctx = c.getContext("2d");
    const pixels = ctx.createImageData(c.width, c.height);
    let seed = 123;
    for (let i = 0; i < pixels.data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      pixels.data[i] = i % 4 === 3 ? 255 : seed >>> 24;
    }
    ctx.putImageData(pixels, 0, 0);
    return c.toDataURL().split(",")[1];
  });
  await picker.setInputFiles({
    name: "pic.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await page.locator(".viewer:visible img").waitFor();
  await page.getByRole("button", { name: "PDF tools", exact: true }).click();
  const d = page.getByRole("dialog", { name: "PDF tools" });
  const range = d.getByLabel("Page range for South Island guide.pdf");
  await range.fill("9");
  await d.getByRole("button", { name: "Create PDF" }).click();
  await d
    .getByRole("alert")
    .getByText(/between 1 and 3/)
    .waitFor();
  await range.fill("2");
  await d.getByRole("button", { name: "Move up" }).first().click();
  await d.getByRole("button", { name: "Create PDF" }).click();
  await d.getByRole("button", { name: "Highlight or sign" }).click();
  const drawing = d.getByLabel("Draw on page");
  await drawing.waitFor();
  const rect = await drawing.boundingBox();
  await page.mouse.move(rect.x + 20, rect.y + 20);
  await page.mouse.down();
  await page.mouse.move(rect.x + 70, rect.y + 42, { steps: 4 });
  await page.mouse.up();
  await d.getByRole("button", { name: "Pen / sign" }).click();
  await page.mouse.move(rect.x + 22, rect.y + 65);
  await page.mouse.down();
  await page.mouse.move(rect.x + 72, rect.y + 82, { steps: 5 });
  await page.mouse.up();
  await d.getByRole("button", { name: "Apply marks" }).click();
  const download = page.waitForEvent("download");
  await d.getByRole("link", { name: "Save PDF" }).click();
  const original = await readFile(await (await download).path());
  const pdf = await PDFDocument.load(original);
  assert.equal(pdf.getPageCount(), 3);
  assert.deepEqual(pdf.getPages()[0].getSize(), { width: 320, height: 420 });
  assert.ok(pdf.getPages()[0].node.Contents(), "marks added to blank page");
  assert.deepEqual(pdf.getPages()[2].getSize(), { width: 540, height: 380 });
  await d.getByRole("button", { name: "Compress copy" }).click();
  await d
    .getByRole("button", { name: "Create smaller image-only PDF" })
    .click();
  await d.getByText(/Smaller image-only PDF ready/).waitFor();
  const second = page.waitForEvent("download");
  await d.getByRole("link", { name: "Save PDF" }).click();
  const compact = await readFile(await (await second).path());
  assert.ok(compact.length < original.length);
  assert.equal((await PDFDocument.load(compact)).getPageCount(), 3);
  console.log(
    "PDF merge, range validation, page extraction, reordering, image conversion and export passed",
  );
} finally {
  await browser.close();
}

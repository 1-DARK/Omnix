import { chromium } from "playwright";
import { zipSync, strToU8 } from "fflate";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 820 },
    hasTouch: true,
  });
  page.setDefaultTimeout(7000);
  const origin = "https://appassets.androidplatform.net";
  const id = "10000000-0000-4000-8000-000000000001";
  let releases = 0,
    shared = 0,
    cleared = false;
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === "https://api.github.com") {
      releases++;
      return route.fulfill({ json: [] });
    }
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/_omnix/version.txt")
      return route.fulfill({ body: "0.1.7" });
    if (url.pathname === "/_omnix/file/share/" + id) {
      shared++;
      return route.fulfill({ status: 204 });
    }
    if (url.pathname === "/_omnix/forget/all") {
      cleared = route.request().method() === "POST";
      return route.fulfill({ body: "" });
    }
    if (url.pathname === "/incoming/10000000-0000-4000-8000-000000000002")
      return route.fulfill({
        body: "Temporary document",
        headers: {
          "X-Omnix-Name": "Temporary.txt",
          "X-Omnix-Type": "text/plain",
        },
      });
    if (url.pathname === "/incoming/" + id || url.pathname === "/saved/" + id)
      return route.fulfill({
        path: "tests/fixtures/South Island guide.pdf",
        headers: {
          "X-Omnix-Saved": id,
          "X-Omnix-Name": "Trip.pdf",
          "X-Omnix-Type": "application/pdf",
          "X-Omnix-Picked": "1",
        },
      });
    return route.fulfill({
      path: `dist${url.pathname === "/" ? "/index.html" : url.pathname}`,
    });
  });
  await page.goto(origin);
  const settings = async () => {
    if (!(await page.locator("aside").isVisible()))
      await page.getByTitle("Toggle sidebar").click();
    await page.getByRole("button", { name: "Settings", exact: true }).click();
  };
  await settings();
  await page.getByLabel("Appearance").selectOption("black");
  await page.getByLabel("Check for updates on startup").uncheck();
  await page.reload();
  await page.locator(".app.amoled").waitFor();
  const checks = releases;
  await page.evaluate(
    (id) =>
      window.dispatchEvent(
        new CustomEvent("omnix-document", { detail: "/incoming/" + id }),
      ),
    id,
  );
  await page.locator("[data-current] canvas").waitFor();
  await page.getByTitle("Toggle bookmark").click();
  await page.getByTitle("Jump to page").click();
  await page.getByTitle("Go to page 2").click();
  await page.getByTitle("Zoom in").click();
  await page.waitForFunction(() =>
    Object.values(JSON.parse(localStorage.readingPositions || "{}")).some(
      (r) => r.page === 1 && r.zoom === 110,
    ),
  );
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("omnix-document", {
        detail: "/incoming/10000000-0000-4000-8000-000000000002",
      }),
    ),
  );
  await page
    .locator(".viewer:visible .source")
    .getByText("Temporary document")
    .waitFor();
  await page.reload();
  const temporary = page
    .locator(".library .row")
    .filter({ hasText: "Temporary.txt" });
  await temporary.getByText("Select again to reopen").waitFor();
  assert.equal(
    await page.getByRole("link", { name: "Share Temporary.txt" }).count(),
    0,
  );
  await temporary.click();
  await page.getByText(/Android no longer grants access/).click();
  const recentShare = page.getByRole("link", {
    name: "Share Trip.pdf",
    exact: true,
  });
  await recentShare.click();
  await page
    .locator(".library .row")
    .getByText("Trip.pdf", { exact: true })
    .click({ button: "right" });
  await page
    .getByRole("dialog", { name: "Library file actions" })
    .getByRole("link", { name: "Share file", exact: true })
    .click();
  assert.equal(shared, 2);
  assert.equal(await page.locator(".viewer").count(), 0);
  await page.locator(".libraryTabs").getByText("Bookmarks").click();
  await page.getByText("Trip.pdf", { exact: true }).click();
  await page.locator('[data-page="1"][data-current] canvas').waitFor();
  assert.equal(await page.getByTitle("Reset zoom").textContent(), "110%");
  await page.locator(".stage").tap({ position: { x: 150, y: 150 } });
  await page.getByRole("button", { name: "Show controls" }).click();
  await settings();
  await page.getByLabel("Private reading").check();
  await page.getByTitle("Close settings").click();
  await page.locator(".scrim").click({ position: { x: 375, y: 190 } });
  const input = page.locator("#picker");
  const imageData = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 680;
    c.height = 140;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 680, 140);
    ctx.fillStyle = "black";
    ctx.font = "52px Arial";
    ctx.fillText("Library open today", 20, 84);
    return c.toDataURL().split(",")[1];
  });
  await input.setInputFiles({
    name: "note.png",
    mimeType: "image/png",
    buffer: Buffer.from(imageData, "base64"),
  });
  await page.getByRole("button", { name: "File actions", exact: true }).click();
  await page.getByRole("button", { name: "Recognize text offline" }).click();
  await page.getByLabel("Recognized text").waitFor({ timeout: 30000 });
  assert.match(
    await page.getByLabel("Recognized text").inputValue(),
    /Library open today/i,
  );
  await page
    .getByRole("dialog", { name: "Offline OCR" })
    .getByRole("button", { name: "Close" })
    .click();
  await page.getByTitle("Close tab").click();
  const viewer = page.locator(".viewer:visible");
  const { default: utif } = await import("utif");
  const tiff = utif.encodeImage(
    new Uint8Array([255, 0, 0, 255, 0, 128, 0, 255]).buffer,
    2,
    1,
  );
  await input.setInputFiles({
    name: "sample.tif",
    mimeType: "image/tiff",
    buffer: Buffer.from(tiff),
  });
  const picture = viewer.locator(".picture canvas");
  await picture.waitFor();
  assert.deepEqual(
    await picture.evaluate((c) =>
      Array.from(c.getContext("2d").getImageData(0, 0, 1, 1).data),
    ),
    [255, 0, 0, 255],
  );
  await page.getByTitle("Close tab").click();
  const open = async (name, buffer, expected) => {
    await input.setInputFiles({
      name,
      buffer: Buffer.from(buffer),
      mimeType: "application/octet-stream",
    });
    await viewer.getByText(expected, { exact: false }).first().waitFor();
    await page.getByTitle("Close tab").click();
  };
  await open("private.html", "<script>window.BAD=true</script>", "<script>");
  assert.equal(await page.evaluate(() => window.BAD), undefined);
  await open("records.tsv", "Name\tValue\nDistance\t42", "Distance");
  await open(
    "pack.zip",
    zipSync({ "sample.txt": strToU8("data") }),
    "sample.txt",
  );
  await open(
    "story.fb2",
    "<FictionBook><body><section><p>Trail story</p></section></body></FictionBook>",
    "Trail story",
  );
  await open(
    "story.odt",
    zipSync({
      "content.xml": strToU8(
        "<document><body><text><p>ODT paragraph</p></text></body></document>",
      ),
    }),
    "ODT paragraph",
  );
  assert.equal(await page.locator(".library .item").count(), 0);
  assert.equal(releases, checks);
  await settings();
  await page.getByLabel("Private reading").uncheck();
  await page.getByText("Clear library and reading history").click();
  await page.getByText("Confirm: clear library and close tabs").click();
  await page
    .getByRole("dialog", { name: "Settings" })
    .waitFor({ state: "hidden" });
  assert.equal(cleared, true);
  assert.equal(await page.evaluate(() => localStorage.savedLibrary), undefined);
  console.log(
    "Settings, persistence, resume, private reading, page previews, source and portable formats passed",
  );
} finally {
  await browser.close();
}

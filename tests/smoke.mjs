import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
const browser = await (process.env.WEBKIT_PATH ? webkit : chromium).launch({
  executablePath: process.env.WEBKIT_PATH || process.env.CHROME_PATH,
});
try {
  const p = await browser.newPage({ viewport: { width: 1180, height: 800 } });
  p.setDefaultTimeout(8000);
  p.on("pageerror", console.error);
  p.on("console", (m) => {
    if (m.type() === "error") console.error(m.text());
  });
  await p.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (["blob:", "data:"].includes(u.protocol)) return route.continue();
    if (u.host === "api.github.com") return route.fulfill({ json: [] });
    if (!["localhost", "appassets.androidplatform.net"].includes(u.host))
      return route.abort();
    if (u.pathname === "/_omnix/version.txt")
      return route.fulfill({ body: "0.1.5" });
    return route.fulfill({
      path:
        "dist" +
        (u.pathname === "/" ? "/index.html" : decodeURIComponent(u.pathname)),
    });
  });
  await p.goto("http://localhost/");
  await p.waitForSelector(".drop");
  await p.getByText("Open a file to see it here.", { exact: true }).waitFor();
  assert.equal(await p.locator(".library .item").count(), 0);
  await p.evaluate(() =>
    localStorage.setItem(
      "examples",
      JSON.stringify([
        { path: "examples/South Island guide.pdf", size: 3588, star: true },
      ]),
    ),
  );
  await p.reload();
  await p.getByText("Open a file to see it here.", { exact: true }).waitFor();
  assert.equal(await p.evaluate(() => localStorage.getItem("examples")), null);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: "/tmp/omnix-home.png" });
  for (const name of [
    "South Island guide.pdf",
    "Travel brief.docx",
    "Project timeline.csv",
    "Alpine sunset.svg",
    "Field notes.md",
  ]) {
    await p.locator("#picker").setInputFiles(`tests/fixtures/${name}`);
    try {
      await p.waitForSelector(".viewer:visible .mount:visible");
    } catch (e) {
      console.log(await p.locator("body").innerText());
      throw e;
    }
    console.log("Opened", name);
    if (name.endsWith(".pdf")) {
      await p.locator("#search").fill("hanging");
      await p.waitForSelector(".textLayer mark");
      await p
        .locator('.pageStack [data-page="1"][data-current] mark')
        .first()
        .waitFor();
      assert.equal(await p.getByLabel("Page or sheet").count(), 0);
      await p.getByTitle("Zoom in").click();
      await p.getByText("110%").waitFor();
    }
    if (name.endsWith(".docx"))
      await p.getByText("Travel brief", { exact: true }).waitFor();
    await p.getByTitle("Close tab").click();
  }
  await p.setViewportSize({ width: 720, height: 540 });
  await p.getByTitle("Dark mode").click();
  await p.screenshot({ path: "/tmp/omnix-small.png" });
  await p.getByTitle("Grid view").click();
  await p
    .locator(".cards .row")
    .getByText("South Island guide.pdf", { exact: true })
    .click();
  await p.waitForSelector("canvas");
  await p.getByTitle("Toggle bookmark").click();
  await p.getByText("Bookmarks", { exact: true }).first().click();
  await p.locator(".cards .item").waitFor();
  await p.locator("#picker").setInputFiles([
    {
      name: "a.json",
      mimeType: "application/json",
      buffer: Buffer.from('{"test":2}'),
    },
    {
      name: "b.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("hello there"),
    },
  ]);
  await p.getByText("hello there").waitFor();
  assert.equal(await p.locator(".tab").count(), 4);
  await p.locator("#picker").setInputFiles("tests/fixtures/book.epub");
  await p.getByText("Trail a", { exact: true }).waitFor();
  await p.locator(".viewer:visible").getByTitle("Next page").click();
  await p.getByText("Trail b", { exact: true }).waitFor();
  await p.setViewportSize({ width: 390, height: 844 });
  await p.reload();
  await p.waitForSelector(".start .mobileOpen");
  await p.locator(".libraryTabs").getByText("Bookmarks").click();
  await p.getByText("No bookmarks yet").waitFor();
  await p.locator(".libraryTabs").getByText("Recent").click();
  await p.getByText("No recent files").waitFor();
  await p.getByTitle("Toggle sidebar").click();
  await p.locator("nav").getByText("Recent", { exact: true }).click();
  await p.locator("aside").waitFor({ state: "hidden" });
  await p.getByTitle("Toggle sidebar").click();
  await p.locator("nav").getByText("Home", { exact: true }).click();
  const chooser = p.waitForEvent("filechooser");
  await p.locator(".start .mobileOpen").click();
  await (await chooser).setFiles("tests/fixtures/Field notes.md");
  await p.locator(".article h1").getByText("Field notes").waitFor();
  await p.screenshot({ path: "/tmp/omnix-phone.png" });
  // Simulate the Android WebView origin and one-use handles on cold and warm opens.
  await p.goto("https://appassets.androidplatform.net/index.html");
  const docxMime =
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  await p.route("**/incoming/*", (route) => {
    const id = Number(route.request().url().slice(-1));
    if (id === 3) return route.fulfill({ status: 403, body: "" });
    if (id === 5)
      return route.fulfill({
        body: "Not a document",
        headers: { "X-Omnix-Type": docxMime },
      });
    if (id === 6)
      return route.fulfill({
        path: "tests/fixtures/Field notes.md",
        headers: {
          "X-Omnix-Type": "text/markdown",
          "X-Omnix-Name": "Field%20notes.md",
          "X-Omnix-Picked": "1",
        },
      });
    return route.fulfill({
      path:
        id === 4
          ? "tests/fixtures/Travel brief.docx"
          : "tests/fixtures/South Island guide.pdf",
      contentType: "application/octet-stream",
      headers: {
        "X-Omnix-Type": id === 4 ? docxMime : "application/pdf",
        "X-Omnix-Name": encodeURIComponent(
          id === 4 ? "Shared brief.DOCX" : "Résumé (1).PDF",
        ),
      },
    });
  });
  const openFromAndroid = (id) =>
    p.evaluate(
      (id) =>
        window.dispatchEvent(
          new CustomEvent("omnix-document", {
            detail: "/incoming/00000000-0000-4000-a000-00000000000" + id,
          }),
        ),
      id,
    );
  for (const id of [1, 2, 3]) {
    await openFromAndroid(id);
    if (id < 3) {
      await p.locator(".viewer:visible [data-current] canvas").waitFor();
      await p.waitForFunction(
        (count) =>
          document.querySelectorAll(".viewer .pageStack").length === count,
        id,
      );
      await p.locator(".tab.current").getByText("Résumé (1).PDF").waitFor();
    }
  }
  const original = "00000000-0000-4000-a000-000000000002";
  const actions = p.getByRole("button", { name: "File actions", exact: true });
  const menu = p.getByRole("dialog", { name: "File actions" });
  await actions.click();
  for (const [label, type] of [
    ["Share file", "share"],
    ["Save as", "save"],
    ["Print current page", "print"],
  ]) {
    assert.equal(
      await menu.getByRole("link", { name: label }).getAttribute("href"),
      `/_omnix/file/${type}/${original}`,
    );
  }
  await menu.getByRole("button", { name: "Close file actions" }).click();
  await p.locator(".viewer:visible").getByTitle("Zoom in").click();
  await p.emulateMedia({ media: "print" });
  assert.equal(await actions.isVisible(), false);
  assert.equal(
    await p
      .locator(".viewer:visible .mount")
      .evaluate((el) => getComputedStyle(el).zoom),
    "1",
  );
  assert.equal(await p.locator(".viewer:visible canvas:visible").count(), 1);
  await p.emulateMedia({ media: "screen" });
  await p
    .locator(".toast")
    .filter({ hasText: /Cannot read this document/ })
    .waitFor();
  await openFromAndroid(4);
  await p
    .locator(".tab.current")
    .getByText("Shared brief.DOCX", { exact: true })
    .waitFor();
  await p
    .locator(".viewer:visible")
    .getByText("Travel brief", { exact: true })
    .waitFor();
  await openFromAndroid(5);
  await p
    .locator(".toast")
    .getByText("This file does not look like a DOCX document.")
    .waitFor();
  await openFromAndroid(6);
  await p
    .locator(".viewer:visible .article h1")
    .getByText("Field notes")
    .waitFor();
  await actions.click();
  assert.equal(
    await menu.getByRole("link", { name: "Share file" }).getAttribute("href"),
    "/_omnix/file/share/00000000-0000-4000-a000-000000000006",
  );
  console.log("Android document handoff, file actions and print layout passed");
  const parts = unzipSync(readFileSync("tests/fixtures/Travel brief.docx"));
  parts["word/document.xml"] = strToU8(
    strFromU8(parts["word/document.xml"]).replace(
      "<w:sectPr",
      '<w:p><w:r><w:br w:type="page"/><w:t>Second page</w:t></w:r></w:p><w:sectPr',
    ),
  );
  await p
    .locator("#picker")
    .setInputFiles({
      name: "multi.docx",
      mimeType: docxMime,
      buffer: Buffer.from(zipSync(parts)),
    });
  const word = p.locator(".viewer:visible");
  await word.getByText("Second page", { exact: true }).waitFor();
  assert.equal(await word.locator(".pageStack > section").count(), 2);
  await word
    .locator(".stage")
    .evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await word.locator('[data-page="1"][data-current]').waitFor();
  console.log("Continuous Word scrolling passed");
  console.log("Passed");
} finally {
  await browser.close();
}

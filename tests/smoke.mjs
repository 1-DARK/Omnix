import { chromium, webkit } from "playwright";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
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
    if (u.host !== "localhost") return route.abort();
    return route.fulfill({
      path:
        "dist" +
        (u.pathname === "/" ? "/index.html" : decodeURIComponent(u.pathname)),
    });
  });
  await p.goto("http://localhost/");
  await p.waitForSelector(".drop");
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: "/tmp/omnix-home.png" });
  for (const item of JSON.parse(readFileSync("src/examples.json"))) {
    await p.locator('.row[title="' + item.path + '"]').click();
    try {
      await p.waitForSelector(".viewer:visible .mount:visible");
    } catch (e) {
      console.log(await p.locator("body").innerText());
      throw e;
    }
    console.log("Opened", item.path);
    if (item.path.endsWith(".pdf")) {
      await p.locator("#search").fill("hanging");
      await p.waitForSelector(".textLayer mark");
      assert.equal(await p.locator("select").inputValue(), "1");
      await p.getByTitle("Zoom in").click();
      await p.getByText("110%").waitFor();
    }
    if (item.path.endsWith(".docx"))
      await p.getByText("Travel brief", { exact: true }).waitFor();
    await p.getByTitle("Close tab").click();
    await p.evaluate(() => {
      localStorage.removeItem("examples");
    });
    await p.reload();
  }
  await p.setViewportSize({ width: 720, height: 540 });
  await p.getByTitle("Dark mode").click();
  await p.screenshot({ path: "/tmp/omnix-small.png" });
  await p.getByTitle("Grid view").click();
  await p.locator(".cards .row").first().click();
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
  await p.waitForSelector(".phoneOnly");
  await p.getByTitle("Toggle sidebar").click();
  await p.locator("nav").getByText("Recent", { exact: true }).click();
  await p.locator("aside").waitFor({ state: "hidden" });
  await p.getByTitle("Toggle sidebar").click();
  await p.locator("nav").getByText("Home", { exact: true }).click();
  const chooser = p.waitForEvent("filechooser");
  await p.locator(".drop").click();
  await (await chooser).setFiles("public/examples/Field notes.md");
  await p.locator(".article h1").getByText("Field notes").waitFor();
  await p.screenshot({ path: "/tmp/omnix-phone.png" });
  // Simulate the one-use handles sent by WebView on cold and warm opens.
  await p.reload();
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
    return route.fulfill({
      path:
        id === 4
          ? "public/examples/Travel brief.docx"
          : "public/examples/South Island guide.pdf",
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
      await p.locator(".viewer:visible canvas").waitFor();
      await p.waitForFunction(
        (count) => document.querySelectorAll(".viewer canvas").length === count,
        id,
      );
      await p.locator(".tab.current").getByText("Résumé (1).PDF").waitFor();
    }
  }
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
  console.log(
    "PDF and DOCX handoff, duplicate file names, expired grants and invalid content passed",
  );
  console.log("Passed");
} finally {
  await browser.close();
}

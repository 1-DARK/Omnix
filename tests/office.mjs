import assert from "node:assert/strict";
import { chromium } from "playwright";
import { utils, write } from "xlsx";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  page.setDefaultTimeout(12000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === "https://api.github.com")
      return route.fulfill({ json: [] });
    if (url.origin !== "https://appassets.androidplatform.net")
      return route.abort();
    if (url.pathname === "/_omnix/version.txt")
      return route.fulfill({ body: "0.1.6" });
    if (url.pathname.endsWith("000000000002"))
      return route.fulfill({
        path: "tests/fixtures/legacy.doc",
        headers: {
          "X-Omnix-Name": "legacy.doc",
          "X-Omnix-Type": "application/msword",
        },
      });
    if (url.pathname.startsWith("/incoming/")) {
      return route.fulfill({
        path: "tests/fixtures/route.xlsx",
        headers: {
          "X-Omnix-Name": "route.xlsx",
          "X-Omnix-Picked": "1",
          "X-Omnix-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        },
      });
    }
    return route.fulfill({
      path: `dist${url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname)}`,
    });
  });
  await page.goto("https://appassets.androidplatform.net/");
  const viewer = page.locator(".viewer:visible");
  const pageSelect = viewer.getByLabel("Page or sheet");
  for (const [extension, first, second] of [
    ["xlsx", "North", "East"],
    ["xls", "Trail distance", "See the harbour"],
    ["pptx", "South Island", null],
    ["ppt", "Legacy route", "Harbour walk"],
    ["odp", "Open trail", "Pack a jacket"],
  ]) {
    if (extension === "xlsx") {
      await page.evaluate(() =>
        window.dispatchEvent(
          new CustomEvent("omnix-document", {
            detail: "/incoming/00000000-0000-4000-a000-000000000001",
          }),
        ),
      );
    } else {
      await page
        .locator("#picker")
        .setInputFiles(`tests/fixtures/route.${extension}`);
    }
    await viewer.getByText(first, { exact: true }).waitFor();
    if (extension === "xlsx") {
      await viewer.getByText("83", { exact: true }).waitFor();
      await viewer.getByRole("button", { name: "File actions" }).waitFor();
    }
    if (extension === "pptx")
      assert.ok(
        await viewer
          .locator(".slideLayout p")
          .evaluate((el) => el.style.left.endsWith("%")),
      );
    if (extension === "odp") {
      const image = viewer.getByAltText("Embedded slide image");
      await image.waitFor();
      await page.waitForFunction(
        () =>
          document.querySelector(".viewer:not([hidden]) img")?.naturalWidth ===
          2,
      );
    }
    if (second) {
      assert.equal(await pageSelect.locator("option").count(), 2);
      await pageSelect.selectOption("1");
      await viewer.getByText(second, { exact: true }).waitFor();
    }
    await page.getByTitle("Close tab").click();
  }
  await page.evaluate(() =>
    window.dispatchEvent(
      new CustomEvent("omnix-document", {
        detail: "/incoming/00000000-0000-4000-a000-000000000002",
      }),
    ),
  );
  await viewer
    .locator("strong")
    .getByText("Legacy heading", { exact: true })
    .waitFor();
  await page.getByTitle("Close tab").click();
  await page.locator("#picker").setInputFiles("tests/fixtures/legacy.rtf");
  await viewer
    .locator("strong")
    .getByText("Legacy heading", { exact: true })
    .waitFor();
  await page.getByTitle("Close tab").click();
  const book = utils.book_new(),
    sheet = utils.aoa_to_sheet([
      ["Merged heading", "", 10],
      ["value", "", 20],
    ]);
  sheet["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
  sheet["!cols"] = [{ wpx: 190 }, { wpx: 90 }, { wpx: 80 }];
  sheet["!rows"] = [{ hpx: 50 }];
  utils.book_append_sheet(book, sheet, "Formatted");
  await page
    .locator("#picker")
    .setInputFiles({
      name: "formatted.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: write(book, { type: "buffer", bookType: "xlsx" }),
    });
  await viewer
    .locator('td[colspan="2"]')
    .getByText("Merged heading", { exact: true })
    .waitFor();
  assert.match(
    await viewer.locator("colgroup col").nth(1).getAttribute("style"),
    /width: \d+px/,
  );
  assert.match(
    await viewer.locator("tbody tr").first().getAttribute("style"),
    /height: 50px/,
  );
  await page.getByTitle("Close tab").click();
  await page.locator("#picker").setInputFiles({
    name: "broken.ppt",
    mimeType: "application/vnd.ms-powerpoint",
    buffer: Buffer.from("not a presentation"),
  });
  await viewer
    .getByText(/does not look like a PowerPoint PPT presentation/)
    .waitFor();
  console.log(
    "Offline Android Office previews and layout checks passed for DOC, RTF, PPTX, PPT, ODP, XLSX and XLS",
  );
} finally {
  await browser.close();
}

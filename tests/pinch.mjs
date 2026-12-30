import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
});
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  page.setDefaultTimeout(8000);
  await page.route("http://localhost/**", (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({
      path:
        "dist" +
        (url.pathname === "/"
          ? "/index.html"
          : decodeURIComponent(url.pathname)),
    });
  });
  await page.goto("http://localhost/");
  await page.locator(".start .mobileOpen").waitFor();
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...points) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
  const sidebar = page.locator("aside");
  const swipe = async (from, to) => {
    await touch("touchStart", from);
    await touch("touchMove", [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]);
    await touch("touchMove", to);
    await touch("touchEnd");
  };
  await swipe([120, 640], [245, 640]);
  assert.equal(
    await sidebar.isVisible(),
    false,
    "ordinary swipes do not open the sidebar",
  );
  await swipe([30, 640], [46, 500]);
  assert.equal(
    await sidebar.isVisible(),
    false,
    "vertical swipes do not open the sidebar",
  );
  await swipe([30, 640], [160, 640]);
  await sidebar.waitFor({ state: "visible" });
  await swipe([180, 64], [60, 64]);
  await sidebar.waitFor({ state: "hidden" });

  await page
    .locator("#picker")
    .setInputFiles("tests/fixtures/South Island guide.pdf");
  await page.locator(".viewer:visible [data-current] canvas").waitFor();
  assert.equal(await page.locator(".pageStack > section").count(), 3);
  assert.equal(await page.locator(".pageNav").count(), 0);
  const zoom = page.getByTitle("Reset zoom");
  const stage = page.locator(".viewer:visible .stage");
  await page.waitForFunction(() => {
    const stage = document.querySelector(".viewer:not([hidden]) .stage");
    return stage.scrollWidth <= stage.clientWidth;
  });
  await touch("touchStart", [30, 420]);
  await touch("touchStart", [30, 420], [130, 420]);
  await touch("touchMove", [130, 420], [230, 420]);
  await touch("touchEnd");
  assert.equal(
    await sidebar.isVisible(),
    false,
    "two fingers do not open the sidebar",
  );

  // Start with one finger and add the second, as on a real touchscreen.
  await touch("touchStart", [145, 420]);
  await touch("touchStart", [145, 420], [245, 420]);
  await touch("touchMove", [120, 420], [270, 420]);
  await page.waitForFunction(
    () => document.querySelector('[title="Reset zoom"]').textContent === "150%",
  );
  const scroll = await stage.evaluate((el) => ({
    x: el.scrollLeft,
    y: el.scrollTop,
  }));
  assert.ok(
    scroll.x > 0 && scroll.y > 0,
    "keep the area between the fingers in view",
  );
  assert.equal(
    await page.evaluate(() => visualViewport.scale),
    1,
    "do not zoom the toolbar or page",
  );

  await touch("touchMove", [170, 420], [220, 420]);
  await page.waitForFunction(
    () => document.querySelector('[title="Reset zoom"]').textContent === "50%",
  );
  await touch("touchEnd");
  await zoom.tap();
  assert.equal(await zoom.textContent(), "100%");

  // At fit width the next page is already below the first one.
  // One finger still scrolls, without changing the document zoom.
  await stage.evaluate((el) => el.scrollTo(0, 0));
  await touch("touchStart", [190, 650]);
  await touch("touchMove", [190, 600]);
  await touch("touchMove", [190, 510]);
  await touch("touchMove", [190, 390]);
  await touch("touchEnd");
  await page.waitForFunction(
    () => document.querySelector(".viewer:not([hidden]) .stage").scrollTop > 0,
  );
  assert.equal(await zoom.textContent(), "100%");
  await page
    .locator('.pageStack [data-page="1"][data-current] canvas')
    .waitFor();
  await stage.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page
    .locator('.pageStack [data-page="2"][data-current] canvas')
    .waitFor();
  await stage.evaluate((el) => el.scrollTo(0, 0));
  await page
    .locator('.pageStack [data-page="0"][data-current] canvas')
    .waitFor();
  console.log("Sidebar swipes, pinch zoom, and one-finger scrolling passed");
} finally {
  await browser.close();
}

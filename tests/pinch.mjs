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
  await page.locator('.row[title="examples/South Island guide.pdf"]').tap();
  await page.locator(".viewer:visible canvas").waitFor();
  const zoom = page.getByTitle("Reset zoom");
  const stage = page.locator(".viewer:visible .stage");
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...points) =>
    cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });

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
  console.log("Pinch zoom, focal point, and one-finger scrolling passed");
} finally {
  await browser.close();
}

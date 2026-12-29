import assert from "node:assert/strict";
import { chromium } from "playwright";

const root = "https://appassets.androidplatform.net";
const repo = "1-DARK/Omnix";
const api = `https://api.github.com/repos/${repo}/releases?per_page=100`;
const download = `https://github.com/${repo}/releases/download`;
const apk = "Omnix-Android.apk";
const zip = "Omnix-macOS-Apple-Silicon.zip";
function release(tag, asset, options = {}) {
  return {
    tag_name: tag,
    draft: false,
    prerelease: false,
    assets: [
      {
        name: asset,
        state: "uploaded",
        browser_download_url: `${download}/${tag}/${asset}`,
      },
    ],
    ...options,
  };
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error));
  let response = null;
  let checks = 0;
  await page.route("**/*", (route) => {
    const req = route.request().url();
    if (req === api) {
      checks++;
      return response
        ? route.fulfill({
            json: response,
            headers: { "Access-Control-Allow-Origin": "*" },
          })
        : route.abort();
    }
    const url = new URL(req);
    if (url.origin !== root) return route.abort();
    if (url.pathname === "/_omnix/version.txt")
      return route.fulfill({ body: "0.1.2" });
    return route.fulfill({
      path: `dist${url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname)}`,
    });
  });

  await page.goto(root);
  await page.getByTitle("Toggle sidebar").click();
  await page.getByText("Current version: 0.1.2", { exact: true }).waitFor();
  await page
    .getByText("Couldn’t check for updates. Try again online.")
    .waitFor();
  assert.equal(checks, 1);

  response = [
    release("v0.1.2", apk),
    release("v0.1.1", apk),
    release("v0.2.0", zip),
  ];
  await page
    .getByRole("button", { name: "Check for updates", exact: true })
    .click();
  await page.getByText("Omnix is up to date").waitFor();
  assert.equal(
    await page.getByRole("link", { name: "Download update" }).count(),
    0,
  );

  response = [
    release("v0.10.0", apk, { prerelease: true }),
    release("v9.0.0", zip),
    release("v8.0.0", apk, { draft: true }),
    release("v7.0.0", apk, {
      assets: [
        {
          name: apk,
          state: "uploaded",
          browser_download_url: "https://example.com/app.apk",
        },
      ],
    }),
    release("v6.0.0-dev", apk),
    release("v0.1.10", apk),
    release("v0.1.9", apk),
  ];
  await page
    .getByRole("button", { name: "Check for updates", exact: true })
    .click();
  await page.getByText("Version 0.1.10 is available").waitFor();
  assert.equal(
    await page
      .getByRole("link", { name: "Download update" })
      .getAttribute("href"),
    `${download}/v0.1.10/${apk}`,
  );
  await page
    .getByRole("button", { name: "Close sidebar" })
    .click({ position: { x: 350, y: 100 } });
  await page.getByRole("button", { name: "Update available: 0.1.10" }).click();
  await page.getByText("Version 0.1.10 is available").waitFor();

  await page.addInitScript(() => {
    window.isTauri = true;
    window.updateCommands = [];
    window.__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main" },
      },
      transformCallback: () => 1,
      invoke: async (command, args) => {
        if (command === "history") return [];
        if (command === "app_release_info")
          return { version: "0.1.2", platform: "mac" };
        if (command === "open_mac_update") window.updateCommands.push(args);
        return 1;
      },
    };
  });
  response = [release("v0.1.4", apk), release("v0.1.3", zip)];
  await page.setViewportSize({ width: 1180, height: 800 });
  await page.reload();
  await page.getByText("Current version: 0.1.2", { exact: true }).waitFor();
  await page.getByText("Version 0.1.3 is available").waitFor();
  await page.getByRole("button", { name: "Download update" }).click();
  assert.deepEqual(await page.evaluate(() => window.updateCommands), [
    { tag: "v0.1.3" },
  ]);
  assert.deepEqual(errors, []);
  console.log("Update checks passed for Android and Apple Silicon Mac");
} finally {
  await browser.close();
}

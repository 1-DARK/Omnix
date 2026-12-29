import { invoke } from "@tauri-apps/api/core";
import { desktop } from "./files";

const repository = "1-DARK/Omnix";
const releasesUrl = `https://api.github.com/repos/${repository}/releases?per_page=100`;
const downloads = `https://github.com/${repository}/releases/download`;
const android = location.origin === "https://appassets.androidplatform.net";
const assets = {
  android: "Omnix-Android.apk",
  mac: "Omnix-macOS-Apple-Silicon.zip",
} as const;
type Platform = keyof typeof assets;
type AppRelease = { version: string; platform: Platform | null };
export type Update = { version: string; tag: string; url: string };

export async function appRelease(): Promise<AppRelease | null> {
  if (desktop) return invoke<AppRelease>("app_release_info");
  if (!android) return null;
  const response = await fetch("/_omnix/version.txt", { cache: "no-store" });
  if (!response.ok) throw new Error("Could not read app version");
  return { version: await response.text(), platform: "android" };
}

function versionParts(version: string): number[] | null {
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) return null;
  const parts = version.split(".").map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}

function compare(a: number[], b: number[]) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export async function findUpdate(app: AppRelease): Promise<Update | null> {
  if (!app.platform) return null;
  let latest = versionParts(app.version);
  if (!latest) throw new Error("Invalid app version");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  let releases: unknown;
  try {
    const response = await fetch(releasesUrl, {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("Could not check GitHub releases");
    releases = await response.json();
  } finally {
    clearTimeout(timer);
  }
  if (!Array.isArray(releases)) throw new Error("Invalid releases response");

  const asset = assets[app.platform];
  let result: Update | null = null;
  for (const release of releases) {
    if (release?.draft !== false || release.prerelease !== false) continue;
    const tag = release.tag_name;
    if (typeof tag !== "string" || !tag.startsWith("v")) continue;
    const version = tag.slice(1);
    const parts = versionParts(version);
    if (!parts || compare(parts, latest) <= 0) continue;
    const url = `${downloads}/${tag}/${asset}`;
    if (
      !Array.isArray(release.assets) ||
      !release.assets.some(
        (
          entry: {
            name?: string;
            state?: string;
            browser_download_url?: string;
          } | null,
        ) =>
          entry?.name === asset &&
          entry.state === "uploaded" &&
          entry.browser_download_url === url,
      )
    )
      continue;
    result = { version, tag, url };
    latest = parts;
  }
  return result;
}

export async function openMacUpdate(update: Update) {
  await invoke("open_mac_update", { tag: update.tag });
}

<div align="center">
  <img src="public/omnix.svg" width="76" height="76" alt="Omnix logo">
  <h1>Omnix</h1>
  <p><strong>An offline document viewer and PDF toolkit.</strong></p>
  <p>Read documents, spreadsheets, presentations, images, and e-books.<br>On Android, scan paper documents and edit PDF copies. No account or uploads required.</p>
  <p>
    <a href="https://github.com/1-DARK/Omnix/releases/download/v0.1.2/Omnix-macOS-Apple-Silicon.zip"><img alt="Download for Mac (Apple Silicon)" src="https://img.shields.io/badge/Download_for_Mac-Apple_Silicon-202632?style=for-the-badge&amp;logo=apple&amp;logoColor=white"></a>
    <a href="https://github.com/1-DARK/Omnix/releases/download/v0.1.10/Omnix-Android.apk"><img alt="Download Android APK" src="https://img.shields.io/badge/Download_for_Android-APK-14734b?style=for-the-badge&amp;logo=android&amp;logoColor=white"></a>
  </p>
  <p><a href="#get-started">Get started</a> · <a href="#what-you-can-do-on-android">Android features</a> · <a href="#supported-formats">Supported formats</a> · <a href="#development">Development</a> · <a href="https://github.com/1-DARK/Omnix/releases">All releases</a></p>
  <img src="docs/images/omnix-desktop.webp" width="920" alt="Omnix displaying the South Island guide PDF, with file tabs, a library sidebar, and page, zoom, and search controls">
</div>

## Why Omnix?

- **Read offline.** Open local files without uploading them. Only checking for and downloading updates needs an internet connection.
- **Switch between files in tabs.** Search supported documents, zoom in, or jump to the page you need without closing your other files.
- **Find your files again.** Recent files and bookmarks stay on your device. On Android, files with lasting access can reopen at the previous page and zoom.

## Get started

**Android [v0.1.10](https://github.com/1-DARK/Omnix/releases/tag/v0.1.10)** · [Download APK (8.51 MB)](https://github.com/1-DARK/Omnix/releases/download/v0.1.10/Omnix-Android.apk) · [SHA-256](https://github.com/1-DARK/Omnix/releases/download/v0.1.10/SHA256SUMS.txt)

**Mac [v0.1.2](https://github.com/1-DARK/Omnix/releases/tag/v0.1.2)** · [SHA-256](https://github.com/1-DARK/Omnix/releases/download/v0.1.2/SHA256SUMS.txt)

| Platform | Install | Good to know |
| --- | --- | --- |
| **macOS · Apple Silicon** | Download the ZIP, unzip it, and move `Omnix.app` to Applications. | The app is ad hoc signed and not notarized. macOS may block launch. |
| **Android · 8 or newer** | Download the APK, open it, and confirm installation. Use a current Android System WebView. | Install over `0.1.1` or newer to keep app data. If you still have `0.1.0`, uninstall it first because the signing key changed. That clears the old app’s settings and local app data. |

Choose **Open files**, or drop a file onto the desktop window. On Android, you can also choose **Open with → Omnix** or **Share → Omnix** for supported file types. If Omnix does not appear in the other app, save the file to your device and use **Open files**.

### Stay up to date

The sidebar shows your current version and **Check for updates**. On Android, you can turn off startup checks in **Settings** and still check manually.

- **Android `0.1.4` and newer:** **Update now** downloads inside Omnix and opens the system installer without a browser. The first time, Android may ask you to enable **Allow from this source** for Omnix. Android still asks you to confirm each installation. If you're on an older Android build, download and install the current APK manually once to get this flow.
- **Apple Silicon Mac:** **Download update** opens the ZIP in your browser. Unzip it and replace the app in Applications.

## What you can do on Android

| Task | Where to do it |
| --- | --- |
| **Read and navigate** | Scroll through PDF and DOCX pages, pinch to zoom, or tap the page counter to jump using a slider or nearby PDF thumbnails. Tap the page to hide or show controls. |
| **Change the PDF view** | Open **⋯** for rotation, fit width, fit page, or page-level night view. These settings don’t modify the original. |
| **Mark up a PDF** | Choose **⋯ → Edit PDF** on an unencrypted PDF to add short Latin-1 text notes, highlights, or handwritten marks. Save a copy rather than overwriting the original. |
| **Combine or extract pages** | Open PDFs, PNGs, or JPEGs, then choose **PDF tools** in the sidebar. Reorder inputs, select page ranges, or convert images into a PDF. |
| **Scan and read aloud** | **Scan with camera** captures a photo without automatic cropping. Use **⋯ → Recognize text offline** for selectable English text, or **Read page aloud** with an installed offline Android voice. OCR does not add a text layer to the file. |
| **Share, save, or print** | Open **⋯** in the viewer, or share the original from **Recent**, **Bookmarks**, or the long-press menu. Print the current page or, when Android can read the original PDF, the whole PDF or a page range. |
| **Customize or read privately** | In **Settings**, choose system, light, dark, or AMOLED appearance, enable Android 12+ accent colour, or turn on **Private reading** to skip history. Clearing history releases saved access without deleting originals. |

**If a file says “Select again to reopen” in Recent:** Android granted only temporary access. Omnix keeps the entry, but you’ll need to pick the original again through **Open files**. Files with lasting access can reopen directly.

See the [v0.1.10 release notes](https://github.com/1-DARK/Omnix/releases/tag/v0.1.10) for this update’s changes.

## Supported formats

| Type | macOS | Android |
| --- | --- | --- |
| Documents | PDF, DOCX, TXT, Markdown | PDF, DOCX, TXT, Markdown |
| Spreadsheets | CSV, XLS, XLSX, ODS | CSV, TSV, XLS, XLSX, ODS |
| Presentations | PPT, PPTX, ODP with LibreOffice | PPT, PPTX, ODP |
| Legacy Office documents | DOC, RTF, ODT with LibreOffice | DOC, RTF, ODT (reflowed previews) |
| Images | PNG, JPEG, SVG, WebP, GIF | PNG, JPEG, SVG, WebP, GIF, BMP, TIFF; AVIF and HEIC/HEIF depending on device |
| Structured data | JSON, XML, YAML | JSON, XML, YAML |
| E-books | EPUB | EPUB, FB2, CBZ |
| Archives and source text | — | ZIP directory listing; HTML, CSS, JS, Python, LOG as text |

<details>
<summary>Viewer behavior, privacy, and limits</summary>

- Spreadsheets and presentations use sheet and slide controls. Omnix previews Office files; it does not edit them or guarantee an exact layout match.
- PDF search and selection require a text layer; Android can recognize scanned English text on demand without changing the document. DOCX previews use saved page breaks and split long sections across pages; pagination can differ from Word. EPUB supports chapter navigation, without embedded media or publisher styling.
- Spreadsheet previews show stored cell values and basic layout, without charts or formula recalculation. Android can retain basic placement for simple PPTX slides and otherwise shows text and supported embedded pictures in PPTX and ODP. PPT previews are text-only. Animations and embedded media aren't reproduced. Use **Open files** to select these Office formats on Android. Markdown does not load external images or links.
- The desktop library stores metadata and bookmarks in local SQLite. Android stores history locally and can retain up to 100 read grants. Browser file access is session-only.
- The general file limit is 128 MiB; some Android previews have a 32 MiB limit. Spreadsheet previews are limited to 500,000 cells, Android presentations to 500 slides, and desktop Office conversion to 90 seconds.
- PDF exports are limited to 64 MiB and 500 pages. Password-protected PDFs are for reading, not export, and passwords are not saved. Markup is flattened into the copy and is not a digital signature. Optional image-only compression removes searchable text and links.
- **Keyboard shortcuts** in the desktop sidebar lists the full set. Use arrow keys for page navigation and Enter or Shift+Enter to move between search matches. Result counts are for the visible page.

</details>

## Development

The desktop app uses **Tauri 2, Rust, React, TypeScript, Zustand, and Tailwind CSS**. Android runs the same viewer in a native WebView with a system file picker. The browser preview uses the same Office previews as Android, without native file access or desktop Office conversion.

### Run on desktop

Install Node.js 22.12 or newer, stable Rust, and the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.

```sh
npm ci
npm run desktop       # Native app
npm run dev           # Browser preview
```

Run `npm run tauri -- build` to package for the host platform. Bundles go in `src-tauri/target/release/bundle`. Intel macOS, Windows, and Linux still need platform testing.

<details>
<summary>LibreOffice configuration</summary>

LibreOffice is optional and not bundled. Omnix looks for `OMNIX_SOFFICE` at runtime, then standard installation locations, an optional build-time `OMNIX_LOCAL_SOFFICE` path, and finally `soffice` on `PATH`. Leave the build-time variable unset for portable releases. Office previews convert to a temporary PDF using a separate LibreOffice profile.

</details>

### Build for Android

Install a JDK, Android SDK platform 35, and build tools 35.0.0. Set `ANDROID_HOME` to the SDK directory.

```sh
npm ci
npm run build
bash android/build.sh
```

The script builds `Omnix-Android.apk` and verifies its signature. Set `OMNIX_KEYSTORE` and `OMNIX_PASSWORD` in the build environment for release signing. Keep signing files and credentials out of the repository. The app requests internet access for update checks, but no broad storage permissions.

<details>
<summary>Tests, publishing, and adding formats</summary>

**Tests**

```sh
cargo test --manifest-path src-tauri/Cargo.toml
npm run build
npx playwright install chromium
node tests/smoke.mjs
node tests/pinch.mjs
node tests/office.mjs
node tests/reader-settings.mjs
node tests/pdf-tools.mjs
node tests/pdf-view-edit.mjs
node tests/updates.mjs
```

To include the LibreOffice tests, append `-- --include-ignored` to the Cargo command. Set `CHROME_PATH` to use an existing Chromium executable; the viewer smoke test also accepts `WEBKIT_PATH`.

**Publishing**

Bump the Android version in `android/AndroidManifest.xml` (both `versionName` and `versionCode`) or the Mac version in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`. Publish a stable GitHub release tagged `vX.Y.Z` that matches the packaged version. Attach `Omnix-Android.apk` and/or `Omnix-macOS-Apple-Silicon.zip`, plus checksums. Keep the same Android package ID and release signing key for in-place updates.

**Adding a format**

Register extensions in `src/files.ts` and, where applicable, the Rust dispatcher in `src-tauri/src/main.rs`. Add the renderer in `src/render.tsx`. `src/Viewer.tsx` provides the shared search, zoom, navigation, and bookmark controls.

</details>

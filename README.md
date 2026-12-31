<div align="center">
  <img src="public/omnix.svg" width="76" height="76" alt="Omnix logo">
  <h1>Omnix</h1>
  <p><strong>One viewer for the files you already have.</strong></p>
  <p>Open documents, spreadsheets, images, and e-books in one read-only workspace.<br>No account needed. Your files stay on your device.</p>
  <p>
    <a href="https://github.com/1-DARK/Omnix/releases/download/v0.1.2/Omnix-macOS-Apple-Silicon.zip"><img alt="Download for Mac (Apple Silicon)" src="https://img.shields.io/badge/Download_for_Mac-Apple_Silicon-202632?style=for-the-badge&amp;logo=apple&amp;logoColor=white"></a>
    <a href="https://github.com/1-DARK/Omnix/releases/download/v0.1.9/Omnix-Android.apk"><img alt="Download Android APK" src="https://img.shields.io/badge/Download_for_Android-APK-14734b?style=for-the-badge&amp;logo=android&amp;logoColor=white"></a>
  </p>
  <p><a href="#get-started">Get started</a> · <a href="#supported-formats">Supported formats</a> · <a href="#development">Development</a> · <a href="https://github.com/1-DARK/Omnix/releases">All releases</a></p>
  <img src="docs/images/omnix-desktop.webp" width="920" alt="Omnix displaying the South Island guide PDF, with file tabs, a library sidebar, and page, zoom, and search controls">
</div>

## Why Omnix?

- **Read offline.** Open local files without uploading them. Only checking for and downloading updates needs an internet connection.
- **Switch between files in tabs.** Search supported documents, zoom in, or jump to the page you need without closing your other files.
- **Pick up where you left off.** On desktop, recent files and bookmarks stay in a local library. Light and dark themes are built in.

## Get started

**Android [v0.1.9](https://github.com/1-DARK/Omnix/releases/tag/v0.1.9)** · [SHA-256](https://github.com/1-DARK/Omnix/releases/download/v0.1.9/SHA256SUMS.txt)

**Mac [v0.1.2](https://github.com/1-DARK/Omnix/releases/tag/v0.1.2)** · [SHA-256](https://github.com/1-DARK/Omnix/releases/download/v0.1.2/SHA256SUMS.txt)

| Platform | Install | Good to know |
| --- | --- | --- |
| **macOS · Apple Silicon** | Download the ZIP, unzip it, and move `Omnix.app` to Applications. | The app is ad hoc signed and not notarized. macOS may block launch. |
| **Android · 8 or newer** | Download the APK, open it, and confirm installation. Use a current Android System WebView. | Install over `0.1.1` or newer to keep app data. If you still have `0.1.0`, uninstall it first because the signing key changed. That clears the old app’s settings and local app data. |

**Open your first file:** Choose **Open files** or drop a file onto the desktop window. The library starts empty and lists only files you’ve opened. On Android, tap a downloaded PDF or Word (`.docx`) file in WhatsApp and choose **Omnix**, or use **Share → Omnix**. Direct opening for Word files requires `0.1.3` or newer. If Omnix doesn't appear, save the document and open it from the app’s file picker.

**Zoom on Android:** Spread two fingers apart to zoom in or pinch them together to zoom out. Use one finger to scroll.

**Android sidebar gesture (`0.1.6` and newer):** Swipe right from just inside the left edge to open the sidebar. Swipe left across the sidebar to close it. The sidebar button still works.

**Android file actions (`0.1.6` and newer):** Open a document and tap **⋯** to share the original, save a copy to a location you choose, or print the page you’re viewing.

### Stay up to date

The sidebar shows your **current version**. Starting with `0.1.2`, Omnix checks GitHub on startup and when you select **Check for updates**.

- **Android `0.1.4` and newer:** **Update now** downloads inside Omnix and opens the system installer without a browser. The first time, Android may ask you to enable **Allow from this source** for Omnix. Android still asks you to confirm each installation. If you're on an older Android build, download and install the current APK manually once to get this flow.
- **Apple Silicon Mac:** **Download update** opens the ZIP in your browser. Unzip it and replace the app in Applications.

### New in Android 0.1.8

- **Library:** Files selected with **Open files** can be remembered when their provider allows persistent read access (up to 100 grants). Recent files, bookmarks, preview images for PDFs and pictures, and page/zoom are kept locally. Direct shares with only a temporary grant need to be picked again after restart. Long-press a library entry for actions. **Settings → Private reading** closes tabs and suspends history; **Clear library and reading history** also releases saved grants without deleting originals.
- **Reader:** Tap the page on a phone to hide or restore controls. Tap the page counter to scrub through a document or jump using nearby PDF thumbnails. Swipe horizontally between tabs on fit-width pages. PDFs can prompt for a password; it is not saved. Android can print an original PDF or a page range, subject to the provider and platform PDF decoder. The current-page option remains available.
- **Camera, OCR and speech:** Choose **Scan with camera** for a full-resolution photo (no automatic cropping). Use **⋯ → Recognize text offline** on an image or PDF page for English OCR; the model ships in the APK, and the result is selectable text, not a new PDF text layer. **Read page aloud** uses an installed Android voice that does not require a network connection.
- **PDF tools:** Open PDFs, PNGs or JPEGs, then choose **PDF tools** in the sidebar. Select and reorder inputs and page ranges, create a PDF, optionally draw highlights or a handwritten mark, and save a new copy. Markup is flattened into page content; it is not a cryptographic signature. **Compress copy** optionally creates a smaller image-only PDF: it discards text layers and links, and keeps the previous export if the result would be larger. Exports are limited to 64 MiB and 500 pages and do not edit the originals. Password-protected files are for reading, not export.
- **Settings:** System/light/dark/AMOLED themes, optional Android 12+ accent colour, and a switch for automatic update checks. Manual checks still work.
- **Format additions:** ODT and FB2 text, ODS and TSV tables, CBZ image pages, ZIP entry lists (no extraction), BMP, TIFF (including multi-page TIFF), WebView-supported AVIF, device-dependent HEIC/HEIF previews, plus HTML/CSS/JS/Python/log files as inert source text. Android advertises specific supported MIME types for opening and sharing. If a sender supplies an unknown MIME type, use **Open files** instead.

### New in Android 0.1.9

- **Share from the library:** Share the original directly from Recent, Bookmarks or the long-press menu when Omnix still has file access.
- **Recent files:** Android keeps a Recent entry even when another app granted temporary access. Files with lasting access reopen directly; otherwise, select the original again through **Open files**. Private reading still skips history.
- **PDF view options:** open **⋯** to rotate the view, fit the whole page or the width, or enable page-level night view. These are reading settings, not edits to the original PDF.
- **Edit PDF:** open an unencrypted PDF and choose **⋯ → Edit PDF** to add short Latin-1 text notes, highlights, or handwritten marks and save a new PDF. This doesn't replace existing PDF text.
- **Office previews:** Android opens DOC and RTF as formatted, reflowed previews. DOCX can use saved page breaks, Excel previews honor merged cells and saved row and column dimensions where available, and simple PPTX slides retain basic placement. Unsupported layouts fall back to a simpler preview. Full Office editing and exact layout matching are not supported.

## Supported formats (published builds)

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

- On Android `0.1.7` and newer, scroll vertically through PDF and DOCX pages. Printing uses the page currently in view. Spreadsheets and presentations keep their sheet and slide controls.
- PDF search and selection require a text layer; Android can recognize scanned English text on demand without changing the document. DOCX page breaks depend on the source file. EPUB supports chapter navigation, without embedded media or publisher styling.
- Spreadsheet previews show stored cell values and basic layout, without charts or formula recalculation. Android can retain basic placement for simple PPTX slides and otherwise shows text and supported embedded pictures in PPTX and ODP. PPT previews are text-only. Animations and embedded media aren't reproduced. Use **Open files** to select these Office formats on Android. Markdown does not load external images or links.
- The desktop library stores file paths, sizes, timestamps, and bookmarks in a local SQLite database. It keeps 100 recent entries plus bookmarks. Removing an entry doesn’t delete the original file. Android and browser users may need to reopen files after restarting.
- Files are limited to 128 MiB (32 MiB for the new Android Office previews), spreadsheet previews to 500,000 cells, presentation previews on Android to 500 slides, and desktop Office conversions to 90 seconds. Use trusted files. Use PDF tools to mark up a copy; original files are never edited in place.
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

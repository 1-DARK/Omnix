# Omnix

Open documents, images and e-books offline in one read-only viewer.

## Download Omnix

[![Download for Mac](https://img.shields.io/badge/Download_for_Mac-Apple_Silicon-202632?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/1-DARK/Omnix/releases/download/v0.1.2/Omnix-macOS-Apple-Silicon.zip) [![Download for Android](https://img.shields.io/badge/Download_for_Android-APK-14734b?style=for-the-badge&logo=android&logoColor=white)](https://github.com/1-DARK/Omnix/releases/download/v0.1.2/Omnix-Android.apk)

| Platform | Installation and availability |
| --- | --- |
| [Mac 0.1.2 · Apple Silicon](https://github.com/1-DARK/Omnix/releases/download/v0.1.2/Omnix-macOS-Apple-Silicon.zip) | Unzip and move Omnix to Applications. This build is ad hoc signed and not notarized; macOS may block launch. |
| [Android 0.1.2 · APK](https://github.com/1-DARK/Omnix/releases/download/v0.1.2/Omnix-Android.apk) | Requires Android 8+ with a current Android System WebView. Install over 0.1.1 to keep your data. If you're still on 0.1.0, uninstall that preview first because the signing key changed; this clears its settings and local app data. |

[Release notes](https://github.com/1-DARK/Omnix/releases/tag/v0.1.2) · [SHA-256 checksums](https://github.com/1-DARK/Omnix/releases/download/v0.1.2/SHA256SUMS.txt)

**Open a PDF from WhatsApp**

Download the PDF in the chat, tap it and choose **Omnix** if Android asks which app to use. You can also use **Share → Omnix**. If the sender does not identify the attachment as a PDF, save the file and select it using **Open files** in Omnix.

The Android preview opens PDF, DOCX, CSV, text, Markdown, images, JSON, XML, YAML and EPUB through the system file picker. Reopen local files after restarting the app. Excel and ODS workbooks, presentations and legacy Office conversions require the desktop app.

### App updates (0.1.2 and later)

The sidebar shows the installed version. On Android and Apple Silicon Mac, Omnix checks public GitHub releases on startup and when you select **Check for updates**. Documents still open offline and aren’t sent to GitHub.

**Download update** opens the official APK or ZIP in your browser. On Android, open the downloaded APK and confirm the update. On Mac, unzip the download and replace Omnix in Applications. Older builds must be updated manually once to get the update checker.

To publish an update, bump the app version in `android/AndroidManifest.xml` (also increase `versionCode`) or in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, as appropriate. Publish a stable GitHub release tagged `vX.Y.Z`, matching the packaged version, with `Omnix-Android.apk` and/or `Omnix-macOS-Apple-Silicon.zip` as release assets. Android updates must keep the same package ID and release signing key; preview builds signed with a temporary key cannot update an existing release install.

## Desktop viewer

Omnix for desktop is built with Rust, Tauri 2, React, TypeScript, Zustand and Tailwind CSS. The interface uses local fonts and Lucide icons. Files open in separate tabs. Drop files on the window or choose **Open files**. The home screen offers bundled samples, recent files and bookmarks.

## Run locally

Install Node.js 22.12 or newer, Rust stable, and the native build dependencies for Tauri on your OS. From this directory run

```sh
npm ci
npm run desktop
```

Use `npm run tauri -- build` to package for the host platform. The bundle goes under `src-tauri/target/release/bundle`. The local Apple Silicon build has no Developer ID signature or notarization. Intel macOS, Windows and Linux still need platform testing.

`npm run dev` starts a browser preview. The desktop build provides the Rust spreadsheet parsers, LibreOffice conversion, native picker and persistent file access. Browser file references last for one session.

## Build the Android preview

The Android app packages the web viewer in a native WebView with a document picker. It requests Internet permission for update checks, but no broad storage permissions. Use the Android preview workflow in GitHub Actions, or run these commands with a JDK, Android SDK platform 35 and build tools 35.0.0 installed. Set `ANDROID_HOME` to the SDK directory.

```sh
npm ci
npm run build
bash android/build.sh
```

The build produces `Omnix-Android.apk` and verifies the signature. For repeatable signing, supply `OMNIX_KEYSTORE` and `OMNIX_PASSWORD` in the build environment. Keep signing material out of the repository.

## Desktop format support

| Formats | Preview |
| --- | --- |
| PDF | PDF.js with local worker, fonts and character maps. Text selection and search require embedded text. |
| DOCX | docx-preview in a shadow root. Page breaks depend on the source file. |
| DOC, RTF, ODT, PPT, PPTX, ODP | LibreOffice converts a temporary static PDF using a separate profile. |
| XLS, XLSX, ODS | Calamine reads stored cell values. Use the page selector to change sheets or row ranges. Charts, cell styles and formula recalculation are omitted. |
| CSV | Rust csv reader. Bundled examples and browser previews use Papa Parse. |
| TXT, Markdown | UTF-8 plain text and GitHub-flavored Markdown. External images and links are disabled. |
| JSON, XML, YAML | Read-only syntax highlighting with Highlight.js. |
| PNG, JPEG, SVG, WebP, GIF | Webview image decoder. |
| EPUB | EPUB.js chapter navigation with sanitized text. Embedded media and publisher styling are omitted. |

LibreOffice is optional. The app checks the runtime variable `OMNIX_SOFFICE`, standard installation locations, an optional build-time `OMNIX_LOCAL_SOFFICE` executable path, then `soffice` on PATH. For a portable release leave the build-time variable unset. No LibreOffice binaries are bundled.

## Storage and limits

The desktop app records local paths, sizes, timestamps and bookmarks in `library.sqlite` under the Tauri application data directory. The library retains the latest 100 entries plus bookmarked files. Removing an entry leaves the original file untouched. Display preferences and sample metadata use webview local storage. No cloud service or account is required.

The prototype accepts files up to 128 MiB, limits spreadsheet previews to 500,000 cells and times out conversions after 90 seconds. Several renderers decompress files in memory. Use trusted documents during testing. Password prompts, OCR, annotations, editing and other advanced tools are outside this MVP.

Use **Keyboard shortcuts** in the sidebar for the full list. Arrow keys change pages. Enter and Shift+Enter move between matches. Search counts are local to the visible page, with matching pages marked in the selector. Text split across separate formatting spans may be missed.

## Tests

```sh
cargo test --manifest-path src-tauri/Cargo.toml
# Include the PowerPoint and RTF checks when LibreOffice is installed
cargo test --manifest-path src-tauri/Cargo.toml -- --include-ignored
npm run build
npx playwright install chromium
node tests/smoke.mjs
node tests/updates.mjs
```

The smoke test loads the production files directly through Playwright routing. To use an existing browser build, set CHROME_PATH or WEBKIT_PATH to its executable.

## Extending support

Register extensions in `src/files.ts` and the Rust dispatcher in `src-tauri/src/main.rs`. Add a renderer in `src/render.tsx` returning a DocumentView with labeled pages, a draw function and optional text extraction and cleanup. The shared controls in `src/Viewer.tsx` handle search, zoom, navigation and bookmarks.

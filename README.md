# Omnix

Omnix is a read-only desktop viewer built with Rust, Tauri 2, React, TypeScript, Zustand and Tailwind CSS. The interface uses local fonts and Lucide icons. Files open in separate tabs. Drop files on the window or choose **Open files**. The home screen offers bundled samples, recent files and bookmarks.

## Run locally

Install Node.js 22.12 or newer, Rust stable, and the native build dependencies for Tauri on your OS. From this directory run

```sh
npm ci
npm run desktop
```

Use `npm run tauri -- build` to package for the host platform. The bundle goes under `src-tauri/target/release/bundle`. The local Apple Silicon build has no Developer ID signature or notarization. Intel macOS, Windows and Linux still need platform testing.

`npm run dev` starts a browser preview. The desktop build provides the Rust spreadsheet parsers, LibreOffice conversion, native picker and persistent file access. Browser file references last for one session.

## Format support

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

LibreOffice is optional. The app checks the runtime variable `OMNIX_SOFFICE`, standard installation locations, an optional build-time `OMNIX_LOCAL_SOFFICE` executable path, then `soffice` on PATH. For a portable release leave the build-time variable unset. This machine's local build includes the path to the existing development copy as a fallback. No LibreOffice binaries are bundled.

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
```

The smoke test loads the production files directly through Playwright routing. To use an existing browser build, set CHROME_PATH or WEBKIT_PATH to its executable.

## Extending support

Register extensions in `src/files.ts` and the Rust dispatcher in `src-tauri/src/main.rs`. Add a renderer in `src/render.tsx` returning a DocumentView with labeled pages, a draw function and optional text extraction and cleanup. The shared controls in `src/Viewer.tsx` handle search, zoom, navigation and bookmarks.

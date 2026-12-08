# iLoveTyp

Unofficial, community-built Typst editor that runs locally in the browser (PWA, offline-first).
Not affiliated with Typst GmbH.

## Run

    npm install
    npm run dev        # http://localhost:5173
    npm run build      # output in dist/ (deploy to Cloudflare Pages)

`predev`/`prebuild` run `scripts/prepare-assets.mjs`, which splits the 27 MiB compiler wasm into
8 MiB parts (Cloudflare Pages rejects files over 25 MiB) and copies the renderer wasm to `public/wasm/`.
Cloudflare Pages: build command `npm run build`, output directory `dist`.

## Structure

    src/compiler/   worker.ts (typst.ts compiler, incremental), client.ts (main-thread handle), protocol.ts
    src/preview/    SVG delta merge + DOM patch, SVG export helper
    src/packages/   offline package store (IndexedDB), pre-flight import scan, sync registry
    src/project/    project files in OPFS
    src/editor/     CodeMirror 6 editor, text commands, side panels
    src/pages/      Setup, Dashboard, Editor
    src/storage/    settings, project/folder metadata
    src/i18n/       typed translations (en.ts)

## Features

- Dashboard and editor share one menu bar; menus change with the page. The setup wizard has none.
- Live preview with page gaps, zoom, presentation mode (current page or from the start), PDF/SVG/PNG export.
- File manager: folders, inline create/rename (F2), drag and drop, context menu, tabs, upload by drop.
- The preview follows the file you are editing; pin a `.typ` file (right-click) to fix the entry file.
- Collapsible outline, project-wide search and replace, diagnostics panel.
- Layout modes: Auto (mobile below 768 px wide), Desktop, Mobile. Mobile shows one area at a time (Sidebar, editor or preview).
- Settings: general, appearance (theme, accent colour), editor, preview, storage, shortcuts, about.

## Terms used in the code and UI

- **Menu Bar**: iLoveTyp / File / Edit / View / Project / Help (`TopBar`, `MenuBar`).
- **Toolbar**: bold, italic, underline, heading... (and the Editor/Preview toggle on mobile).
- **Panels bar**: the column of icons; each opens a **Sidebar** (Files, Search, Outline, Improve).

## Links

Source: https://github.com/kyledev29/iLoveTyp  ·  Contact: nguyenhuuhoa@proton.me  ·  Licence: MIT (see LICENSE)

## Notes

- Packages: before each compile the worker scans `#import "@preview/..."` (recursively), loads tarballs from
  IndexedDB, and downloads missing ones from packages.typst.org only when online (cached afterwards).
- Fonts are bundled in `public/fonts`; add files there and list them in `src/compiler/fonts.ts`.

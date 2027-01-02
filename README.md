# iLoveTyp

Unofficial, community-built Typst editor that runs locally in the browser (PWA, offline-first).
Not affiliated with Typst GmbH.

## Run

    npm install
    npm run dev        # http://localhost:5173
    npm run build      # output in dist/ (deploy to Cloudflare Pages)

`predev`/`prebuild` run `scripts/prepare-assets.mjs`, which gzips the Typst compiler and Pandoc wasm into
`public/wasm/*.wasmz` (under Cloudflare Pages' 25 MiB per-file limit). Setup downloads and unpacks each one once
and keeps the result in the `ilovetyp-engine` Cache Storage, reused until the engine itself changes.

**Import** takes any file: ZIP and backups as before; Word, ODT, Markdown, LaTeX, HTML, EPUB and other documents are
converted to Typst with Pandoc; images and text files get a starter document; other files are kept as they are.
PDF and legacy `.doc` text is not converted.

## Structure

    src/fonts/      font index, downloads, on-device font library, project fonts
    src/compiler/   worker.ts (typst.ts compiler, incremental), client.ts (main-thread handle), protocol.ts
    src/preview/    SVG delta merge + DOM patch, SVG export helper
    src/packages/   offline package store (IndexedDB), pre-flight import scan, sync registry
    src/project/    project files in OPFS
    src/editor/     CodeMirror 6 editor, text commands, side panels, MarkdownPreview, PdfViewer
    src/pages/      Setup, Dashboard, Editor
    src/storage/    settings, project/folder metadata
    src/i18n/       typed translations (en.ts)

## Offline

- `npm run build` also writes `dist/precache-manifest.json` (every file with a content hash) and `dist/sw.js`
  (`scripts/offline-plugin.mjs`). Development builds (`npm run dev`) never cache anything.
- The Setup page starts downloading all files (app, Typst engine, fonts, about 37 MB) into Cache Storage
  (`ilovetyp-<version>`) with byte progress. If the wizard is finished first, a progress page waits for the download.
- The service worker serves those files cache-first, so the app starts and compiles without a network.
- Every service worker serves only its own `ilovetyp-<version>` cache and never claims pages opened by an
  older worker, so a running page and its files always come from the same version (no mixed versions after a deploy).
- On a new deployment the app updates quietly in the background; unchanged files (such as the engine) are copied
  from the previous cache instead of being downloaded again. Old caches are only deleted once no running page
  still needs them. Settings → Update goes to the Setup page, which first unregisters every old service worker
  and deletes the old caches (user data is never touched), then re-downloads the current build.
- Test it with a production build: `npm run build && npm run preview`, finish Setup, then go offline.

## Features

- Dashboard and editor share one menu bar; menus change with the page. The setup wizard has none.
- Live preview with page gaps, zoom, presentation mode (current page or from the start), PDF/SVG/PNG export.
- File manager: folders, inline create/rename (F2), drag and drop, context menu, tabs, upload by drop.
- Font manager (`#/fonts`, or the Fonts button inside the editor): browse the Google Fonts index with live specimens,
  filters for writing system, language and style, and a page per family with a type tester and glyphs. Fonts are
  installed once for all projects (or imported from your own TTF/OTF). Those a project's sources name are copied into
  its `compiler/fonts/`, so they travel with ZIP exports and backups, and reach the running compiler without a restart.
- Word-like formatting on the toolbar (Typst): font, size, colour and clearing, for the selection, the text you are
  about to type, or the whole document. It writes ordinary `#text(…)[…]` and `#set text(…)` code.
- Nothing is overwritten silently: when a name is taken, the editor asks to replace, keep both, skip or cancel.
- Pasted and dropped files are sorted into `assets/` by kind: `media` (images, video, audio), `documents`, `data`,
  `bibliography`, `fonts` (WOFF), `code`, `archives`, `other`. TTF and OTF fonts go to `compiler/fonts/` instead.
- The preview follows the file you are editing; pin a `.typ` file (right-click) to fix the entry file.
- Collapsible outline, project-wide search and replace, diagnostics panel.
- Markdown (`.md`, `.markdown`): the source on the left, a live rendered preview on the right (GitHub-style tables, task lists,
  code blocks, project images and links between files). The preview follows the editor's scroll position, and the formatting
  toolbar inserts Markdown syntax. Rendering is sanitised (DOMPurify); remote images load only over https.
- PDF (`.pdf`): opening one in the Files panel shows it read-only and full width, with continuous scrolling, zoom, fit to width,
  page jump, selectable text and download. pdf.js and its worker are separate chunks, fetched on first use and cached for offline.
- Layout modes: Auto (mobile below 768 px wide), Desktop, Mobile. Mobile shows one area at a time (Sidebar, editor or preview).
- Settings: general, appearance (theme, accent colour), editor, preview, storage, shortcuts, about.

## Terms used in the code and UI

- **Menu Bar**: iLoveTyp / File / Edit / View / Project / Help (`TopBar`, `MenuBar`).
- **Toolbar**: bold, italic, underline, heading, lists, math, code, image, table, link, comment, symbols... (and the Editor/Preview toggle on mobile). Which buttons show is configurable in Settings → Editor → Toolbar buttons.
- **Insert menu**: images (upload, project files, web address), tables (pick a size on a grid), links (web address or project file), comments, symbols, horizontal line, code block, and for Typst equation block, footnote and page break.
- **Panels bar**: the column of icons; each opens a **Sidebar** (Files, Search, Outline, Improve).

## Links

Source: https://github.com/kyledev29/iLoveTyp  ·  Contact: nguyenhuuhoa@proton.me  ·  Licence: GPL-3.0-or-later (see LICENSE)

Copyright (C) 2026 Nguyen Huu Hoa. This program is free software: you can redistribute it and/or modify it under the
terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License,
or (at your option) any later version. It is distributed without any warranty.

## Notes

- Packages: before each compile the worker scans `#import "@preview/..."` (recursively), loads tarballs from
  IndexedDB, and downloads missing ones from packages.typst.org only when online (cached afterwards).
- Fonts are bundled in `public/fonts`; add files there and list them in `src/compiler/fonts.ts`.

**Export**: PDF, PNG, SVG, source ZIP, and through Pandoc (`src/export`) Word, ODT, PowerPoint, EPUB, RTF, Markdown, HTML, LaTeX and more.

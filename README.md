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

## Notes

- Packages: before each compile the worker scans `#import "@preview/..."` (recursively), loads tarballs from
  IndexedDB, and downloads missing ones from packages.typst.org only when online (cached afterwards).
- Fonts are bundled in `public/fonts`; add files there and list them in `src/compiler/fonts.ts`.

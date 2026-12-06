# iLoveTypst

Unofficial, community-built Typst editor that runs locally in the browser (PWA, offline-first).
Not affiliated with Typst GmbH.

## Run

    npm install
    npm run dev        # http://localhost:5173
    npm run build      # output in dist/ (deploy to Cloudflare Pages)

Cloudflare Pages: build command `npm run build`, output directory `dist`.

## Structure

    src/i18n/        typed translations (en.ts) + provider; add a locale in i18n/index.tsx
    src/storage/     settings (localStorage), projects/folders (IndexedDB), persistence helpers
    src/pages/       Setup (first run), Dashboard, EditorStub (placeholder)
    src/components/  Dialog, ProjectCard, StorageStatus, SettingsDialog, ui

## Adding a language

1. Copy `src/i18n/en.ts` to `xx.ts` and translate the values (keys must match; the type enforces it).
2. Register it in `locales` in `src/i18n/index.tsx`.

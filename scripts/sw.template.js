/* iLoveTyp service worker (generated into dist/sw.js at build time).
   The page downloads the files into the cache "ilovetyp-<version>" (so it can show progress);
   this worker only serves them, cache first, so the app starts and runs without a network. */
const VERSION = "__VERSION__";
const CACHE = "ilovetyp-" + VERSION;
const INDEX = new URL("index.html", self.registration.scope).href;
// Cloudflare Pages may redirect /index.html to /. Fetch the canonical app root
// and store its response under the index.html cache key instead.
const APP_SHELL = new URL("./", self.registration.scope).href;
const MANIFEST = new URL("precache-manifest.json", self.registration.scope).href;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// Current cache first, then any older one (still usable right after an update).
// ignoreVary: module scripts and workers send an Origin header, which a "Vary: Origin" response would
// otherwise refuse to match against the copy we stored.
async function lookup(request, options) {
  const opts = { ...options, ignoreVary: true };
  const cur = await caches.open(CACHE);
  return (await cur.match(request, opts)) || (await caches.match(request, opts));
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // The manifest is how the page detects a new version: network first, cache when offline.
  if (url.pathname.endsWith("/precache-manifest.json")) {
    e.respondWith(fetch(req).catch(() => lookup(MANIFEST, { ignoreSearch: true }).then((r) => r || Response.error())));
    return;
  }

  // Navigations get the app shell. Refresh it in the background when online.
  if (req.mode === "navigate") {
    e.respondWith((async () => {
      const cached = await lookup(INDEX);
      // Do not reuse a legacy /index.html -> / redirect response from an older cache.
      const hit = cached && !cached.redirected ? cached : null;
      const refresh = fetch(APP_SHELL, { cache: "no-store", redirect: "error" })
        .then(async (res) => {
          if (!res.ok || res.redirected) return null;
          await (await caches.open(CACHE)).put(INDEX, res.clone());
          return res;
        })
        .catch(() => null);
      e.waitUntil(refresh);
      return hit || (await refresh) || Response.error();
    })());
    return;
  }

  e.respondWith((async () => {
    // A cache:"reload" request is used by the offline updater to refresh files.
    // Do not satisfy it from an older version's cache, or stable asset URLs
    // (notably wasm/compiler/part-XX.bin) can never be updated.
    if (req.cache !== "reload" && req.cache !== "no-store") {
      // Engine binaries have stable filenames but may change between app versions.
      // Serve them only from this build's cache; never mix old wasm/fonts with new JS.
      const engineAsset = /\/(?:wasm|fonts)\//.test(url.pathname);
      const hit = engineAsset
        ? await (await caches.open(CACHE)).match(req, { ignoreVary: true })
        : await lookup(req);
      if (hit) return hit;
    }
    const res = await fetch(req);
    // The updater uses cache:"reload" and writes verified responses to a staging
    // cache itself. Do not also overwrite the active cache before the update commits.
    if (req.cache !== "reload" && res.ok && res.type === "basic") {
      (await caches.open(CACHE)).put(req, res.clone());
    }
    return res;
  })());
});

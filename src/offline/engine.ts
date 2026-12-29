/**
 * The large wasm engines ship gzipped. Each is unpacked ONCE and the unpacked bytes are kept in
 * Cache Storage, keyed by content hash, so later starts and app updates never unpack again.
 * Used by the Setup download (page) and by the engine workers.
 */
export const ENGINE_CACHE = "ilovetyp-engine";
export type EngineName = "compiler" | "pandoc";
export interface EngineMeta { size: number; rawSize: number; hash: string }
export type EngineIndex = Record<EngineName, EngineMeta>;

const keyOf = (base: string, name: EngineName, m: EngineMeta) => new URL(`wasm/${name}.wasm?h=${m.hash}`, base).href;

export async function engineIndex(base: string): Promise<EngineIndex> {
  const res = await fetch(new URL("wasm/engines.json", base));
  if (!res.ok) throw new Error(`Engine list unavailable (HTTP ${res.status})`);
  return res.json();
}

export async function hasEngine(base: string, name: EngineName, meta: EngineMeta): Promise<boolean> {
  return !!(await (await caches.open(ENGINE_CACHE)).match(keyOf(base, name, meta), { ignoreVary: true }));
}

async function unpack(base: string, name: EngineName, meta: EngineMeta, onBytes?: (n: number) => void): Promise<Uint8Array> {
  const res = await fetch(new URL(`wasm/${name}.wasmz`, base), { cache: "no-store" });
  if (!res.ok || !res.body) throw new Error(`Engine asset unavailable: ${name} (HTTP ${res.status})`);
  let counted = 0;
  try {
    const count = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, c) { counted += chunk.length; onBytes?.(chunk.length); c.enqueue(chunk); },
    });
    const stream = res.body.pipeThrough(count).pipeThrough(new DecompressionStream("gzip") as ReadableWritablePair<Uint8Array, Uint8Array>);
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const hash = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
    if (bytes.length !== meta.rawSize || hash !== meta.hash) throw new Error(`Integrity check failed: ${name}`);
    return bytes;
  } catch (e) {
    onBytes?.(-counted);
    throw e;
  }
}

/** Returns the unpacked engine, from the cache when it is there. */
export async function ensureEngine(base: string, name: EngineName, onBytes?: (n: number) => void): Promise<Uint8Array> {
  const meta = (await engineIndex(base))[name];
  if (!("caches" in self)) return unpack(base, name, meta, onBytes); // insecure context: nothing to keep it in
  const run = async () => {
    const cache = await caches.open(ENGINE_CACHE);
    const key = keyOf(base, name, meta);
    const hit = await cache.match(key, { ignoreVary: true });
    if (hit) {
      const bytes = new Uint8Array(await hit.arrayBuffer());
      if (bytes.length === meta.rawSize) { onBytes?.(meta.size); return bytes; }
      await cache.delete(key);
    }
    const bytes = await unpack(base, name, meta, onBytes);
    try {
      for (const old of await cache.keys()) if (new URL(old.url).pathname === new URL(key).pathname) await cache.delete(old);
      await cache.put(key, new Response(bytes as BodyInit, { headers: { "content-type": "application/wasm" } }));
    } catch (e) {
      if (typeof document !== "undefined") throw e; // Setup must report a full disk; a worker can still run
    }
    return bytes;
  };
  // Setup and a worker may ask at the same moment: only one of them unpacks.
  return navigator.locks ? navigator.locks.request(`${ENGINE_CACHE}-${name}`, run) : run();
}

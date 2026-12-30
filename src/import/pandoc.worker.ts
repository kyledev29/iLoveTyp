/// <reference lib="webworker" />
import { createPandocInstance } from "pandoc-wasm/core";
import { engineIndex, ensureEngine } from "../offline/engine";

const ctx = self as unknown as DedicatedWorkerGlobalScope;
export interface PandocRequest { baseUrl: string; from: string; name: string; files: Record<string, Uint8Array> }
export type PandocReply = { progress: number | null } | { ok: true; typst: string; media: Record<string, Uint8Array> } | { ok: false; error: string };

let pandoc: ReturnType<typeof createPandocInstance> | null = null;

ctx.onmessage = async (e: MessageEvent<PandocRequest>) => {
  const { baseUrl, from, name, files } = e.data;
  try {
    pandoc ??= (async () => {
      const { size } = (await engineIndex(baseUrl)).pandoc;
      let loaded = 0;
      const w = await ensureEngine(baseUrl, "pandoc", (n) => ctx.postMessage({ progress: (loaded += n) / size } satisfies PandocReply));
      return createPandocInstance(w as Uint8Array<ArrayBuffer>);
    })();
    const inputs = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new Blob([v as BlobPart])]));
    const instance = await pandoc;
    ctx.postMessage({ progress: null } satisfies PandocReply); // pandoc itself reports no progress
    const r = await instance.convert(
      { from, to: "typst", standalone: true, "input-files": [name], "extract-media": "media" },
      null, inputs,
    );
    if (!r.stdout) throw new Error(r.stderr.trim() || "Pandoc produced no output");
    const media: Record<string, Uint8Array> = {};
    for (const [p, blob] of Object.entries(r.mediaFiles)) media[p] = new Uint8Array(await (blob as Blob).arrayBuffer());
    ctx.postMessage({ ok: true, typst: r.stdout, media } satisfies PandocReply);
  } catch (err) {
    ctx.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) } satisfies PandocReply);
  }
};

/// <reference lib="webworker" />
import { createPandocInstance } from "pandoc-wasm/core";
import { ensureEngine } from "../offline/engine";

const ctx = self as unknown as DedicatedWorkerGlobalScope;
export interface RunRequest { id: number; baseUrl: string; options: Record<string, unknown>; files: Record<string, Uint8Array> }
export type RunReply = { id: number } & ({ ok: true; output: Uint8Array } | { ok: false; error: string });

let pandoc: ReturnType<typeof createPandocInstance> | null = null;

ctx.onmessage = async (e: MessageEvent<RunRequest>) => {
  const { id, baseUrl, options, files } = e.data;
  try {
    pandoc ??= ensureEngine(baseUrl, "pandoc").then((w) => createPandocInstance(w as Uint8Array<ArrayBuffer>));
    const inputs = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new Blob([v as BlobPart])]));
    const r = await (await pandoc).convert({ ...options, "output-file": "out.bin" }, null, inputs);
    const out = r.files["out.bin"] as Blob | undefined;
    if (!out?.size) throw new Error(r.stderr.trim() || "Pandoc produced no output");
    ctx.postMessage({ id, ok: true, output: new Uint8Array(await out.arrayBuffer()) } satisfies RunReply);
  } catch (err) {
    ctx.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies RunReply);
  }
};

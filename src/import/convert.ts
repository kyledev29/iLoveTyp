import type { PandocReply, PandocRequest } from "./pandoc.worker";

export interface Converter {
  run(from: string, name: string, files: Record<string, Uint8Array>, images: PandocRequest["images"]): Promise<Extract<PandocReply, { ok: true }>>;
  close(): void;
}

/** One pandoc worker per import batch: started on first use, closed afterwards to free its memory. */
export function createConverter(): Converter {
  let worker: Worker | null = null;
  const close = () => { worker?.terminate(); worker = null; };
  return {
    close,
    run(from, name, files, images) {
      worker ??= new Worker(new URL("./pandoc.worker.ts", import.meta.url), { type: "module" });
      const w = worker;
      return new Promise((resolve, reject) => {
        w.onmessage = (e: MessageEvent<PandocReply>) => {
          if (e.data.ok) resolve(e.data);
          else { close(); reject(new Error(e.data.error)); } // a failed Haskell runtime is not reused
        };
        w.onerror = (e) => { close(); reject(new Error(e.message || "Pandoc stopped (out of memory?)")); };
        w.postMessage({ baseUrl: new URL(import.meta.env.BASE_URL, location.href).href, from, name, files, images } satisfies PandocRequest);
      });
    },
  };
}

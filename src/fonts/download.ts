/** Downloads font files from the index and checks each against the size and sha256 recorded there. */
import type { FontEntry, FontIndex } from "./catalog";

export interface FontData { name: string; data: Uint8Array }

const url = (base: string, path: string) => base + path.split("/").map(encodeURIComponent).join("/");
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

export async function fetchVerified(bases: string[], file: { path: string; size: number; sha256: string }): Promise<Uint8Array> {
  let reason = "no download address";
  for (const base of bases) {
    try {
      const res = await fetch(url(base, file.path));
      if (!res.ok) { reason = `HTTP ${res.status}`; continue; }
      const data = new Uint8Array(await res.arrayBuffer());
      if (data.length !== file.size || hex(await crypto.subtle.digest("SHA-256", data)) !== file.sha256) { reason = "checksum mismatch"; continue; }
      return data;
    } catch (e) { reason = e instanceof Error ? e.message : String(e); }
  }
  throw new Error(`${file.path.split("/").pop()}: ${reason}`);
}

/** Every file of a family, plus its licence (the fonts' licences require it to travel with them). */
export async function downloadFamily(index: FontIndex, entry: FontEntry, onProgress?: (fraction: number) => void): Promise<FontData[]> {
  const wanted = [...entry.files, ...(entry.licenseFile ? [entry.licenseFile] : [])];
  const total = wanted.reduce((n, f) => n + f.size, 0);
  let done = 0;
  const out: FontData[] = [];
  for (const f of wanted) {
    out.push({ name: f.path.slice(f.path.lastIndexOf("/") + 1), data: await fetchVerified(index.bases, f) });
    done += f.size;
    onProgress?.(total ? done / total : 1);
  }
  return out;
}

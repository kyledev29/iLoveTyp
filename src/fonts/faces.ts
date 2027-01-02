/** Fonts loaded into the page for previews: fetched a few at a time, checked, and kept while the app is open. */
import type { FontFileInfo, FontIndex } from "./catalog";
import { fetchVerified } from "./download";
import { getFont } from "./library";

/** Above this a preview is only fetched when asked for (some CJK families are tens of megabytes). */
export const AUTO_PREVIEW_LIMIT = 2.5 * 1024 * 1024;

const faces = new Map<string, Promise<string>>();
const data = new Map<string, Uint8Array>();
let seq = 0, running = 0;
const waiting: (() => void)[] = [];
async function slot<T>(job: () => Promise<T>): Promise<T> {
  while (running >= 4) await new Promise<void>((r) => waiting.push(r));
  running++;
  try { return await job(); } finally { running--; waiting.shift()?.(); }
}

/** Registers bytes as a CSS font family and returns its name. */
export async function addFace(key: string, bytes: () => Promise<Uint8Array>, descriptors: FontFaceDescriptors = {}): Promise<string> {
  let face = faces.get(key);
  if (!face) {
    face = (async () => {
      const name = `preview-${++seq}`;
      const b = await bytes();
      const f = new FontFace(name, b as BufferSource, descriptors);
      await f.load();
      document.fonts.add(f);
      data.set(key, b);
      return name;
    })();
    face.catch(() => faces.delete(key)); // a failed load can be tried again
    faces.set(key, face);
  }
  return face;
}

/** One file of a family: from the downloaded copy when there is one, otherwise from the network. */
export const fileData = async (index: FontIndex, family: string, file: FontFileInfo): Promise<Uint8Array> => {
  const name = file.path.slice(file.path.lastIndexOf("/") + 1);
  return data.get(file.path)
    ?? (await getFont(family).catch(() => undefined))?.files.find((f) => f.name === name)?.data
    ?? slot(() => fetchVerified(index.bases, file));
};

export function fileFace(index: FontIndex, family: string, file: FontFileInfo) {
  const weight = file.axes.find((a) => a.tag === "wght");
  return addFace(file.path, () => fileData(index, family, file), {
    weight: weight ? `${weight.min} ${weight.max}` : String(file.weight),
    style: file.style === "italic" ? "italic" : "normal",
  });
}

/** The upright file closest to weight 400 (or the italic one): what stands for a family. */
export const regularFile = (files: FontFileInfo[], italic = false) =>
  [...files].sort((a, b) => Number((a.style === "italic") !== italic) - Number((b.style === "italic") !== italic) || Math.abs(a.weight - 400) - Math.abs(b.weight - 400))[0];

/** The characters a font has, read from its `cmap` table (formats 4 and 12; the first font of a collection). */
export function codePoints(data: Uint8Array): number[] {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out = new Set<number>();
  try {
    const base = v.getUint32(0) === 0x74746366 /* ttcf */ ? v.getUint32(12) : 0;
    let cmap = 0;
    for (let i = 0; i < v.getUint16(base + 4); i++) {
      const rec = base + 12 + i * 16;
      if (v.getUint32(rec) === 0x636d6170 /* cmap */) cmap = v.getUint32(rec + 8);
    }
    if (!cmap) return [];
    for (let i = 0; i < v.getUint16(cmap + 2); i++) {
      const sub = cmap + v.getUint32(cmap + 4 + i * 8 + 4);
      const format = v.getUint16(sub);
      if (format === 4) {
        const n = v.getUint16(sub + 6) / 2;
        for (let s = 0; s < n; s++) {
          const end = v.getUint16(sub + 14 + s * 2), start = v.getUint16(sub + 16 + n * 2 + s * 2);
          for (let c = start; c <= end && c < 0xffff; c++) out.add(c);
        }
      } else if (format === 12) {
        for (let g = 0; g < v.getUint32(sub + 12); g++) {
          const at = sub + 16 + g * 12;
          for (let c = v.getUint32(at), end = Math.min(v.getUint32(at + 4), 0x10ffff); c <= end && out.size < 100_000; c++) out.add(c);
        }
      }
    }
  } catch { /* a damaged table: show what was read */ }
  // Controls and spaces have nothing to show.
  return [...out].filter((c) => c > 0x20 && !(c >= 0x7f && c <= 0xa0)).sort((a, b) => a - b);
}

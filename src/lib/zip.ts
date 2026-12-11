/**
 * Minimal ZIP writer (no dependencies). Text-like files are deflated with the browser's CompressionStream;
 * entries that are already compressed (PNG, nested ZIPs, …) are stored as they are.
 * ZIP64 is not supported: an archive must stay under 4 GiB and 65,535 entries.
 */
export interface ZipEntry {
  /** Forward slashes. A trailing "/" (or no `data`) makes it a folder entry. */
  path: string;
  data?: Uint8Array;
  modified?: Date;
  /** Skip compression, for data that is already compressed. */
  store?: boolean;
}

const enc = new TextEncoder();
const LIMIT = 0xffffffff;

let table: Uint32Array | null = null;
function crc32(data: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = table[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const ALREADY_COMPRESSED = /\.(png|jpe?g|gif|webp|avif|zip|gz|bz2|xz|7z|rar|pdf|woff2?|mp3|mp4|m4a|mov|webm|ogg|docx|xlsx|pptx)$/i;

async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null;
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

function dosDateTime(d: Date): { time: number; date: number } {
  const year = Math.min(Math.max(d.getFullYear(), 1980), 2107);
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

interface Prepared { name: Uint8Array; method: 0 | 8; crc: number; size: number; body: Uint8Array; time: number; date: number; dir: boolean; offset: number }

export async function createZip(entries: ZipEntry[], onProgress?: (done: number, total: number) => void): Promise<Blob> {
  if (entries.length > 0xffff) throw new Error("Too many files for a ZIP archive");
  const parts: BlobPart[] = [];
  const prepared: Prepared[] = [];
  const now = new Date();
  let offset = 0;

  for (const [i, e] of entries.entries()) {
    const dir = e.data === undefined || e.path.endsWith("/");
    const path = dir && !e.path.endsWith("/") ? `${e.path}/` : e.path;
    const raw = dir ? new Uint8Array(0) : e.data!;
    let body = raw, method: 0 | 8 = 0;
    if (!dir && !e.store && raw.length > 64 && !ALREADY_COMPRESSED.test(path)) {
      const packed = await deflate(raw);
      if (packed && packed.length < raw.length) { body = packed; method = 8; }
    }
    if (raw.length > LIMIT || body.length > LIMIT) throw new Error(`“${path}” is too large for a ZIP archive`);
    const { time, date } = dosDateTime(e.modified ?? now);
    const name = enc.encode(path);

    const head = new Uint8Array(30 + name.length);
    const v = new DataView(head.buffer);
    v.setUint32(0, 0x04034b50, true);
    v.setUint16(4, 20, true);
    v.setUint16(6, 0x0800, true); // UTF-8 names
    v.setUint16(8, method, true);
    v.setUint16(10, time, true);
    v.setUint16(12, date, true);
    const crc = dir ? 0 : crc32(raw);
    v.setUint32(14, crc, true);
    v.setUint32(18, body.length, true);
    v.setUint32(22, raw.length, true);
    v.setUint16(26, name.length, true);
    head.set(name, 30);

    prepared.push({ name, method, crc, size: raw.length, body, time, date, dir, offset });
    parts.push(head as BlobPart, body as BlobPart);
    offset += head.length + body.length;
    if (offset > LIMIT) throw new Error("The archive is too large for the ZIP format (4 GiB)");
    onProgress?.(i + 1, entries.length);
  }

  const centralStart = offset;
  for (const p of prepared) {
    const rec = new Uint8Array(46 + p.name.length);
    const v = new DataView(rec.buffer);
    v.setUint32(0, 0x02014b50, true);
    v.setUint16(4, 20, true);
    v.setUint16(6, 20, true);
    v.setUint16(8, 0x0800, true);
    v.setUint16(10, p.method, true);
    v.setUint16(12, p.time, true);
    v.setUint16(14, p.date, true);
    v.setUint32(16, p.crc, true);
    v.setUint32(20, p.body.length, true);
    v.setUint32(24, p.size, true);
    v.setUint16(28, p.name.length, true);
    v.setUint32(38, p.dir ? 0x10 : 0, true); // MS-DOS "directory" attribute
    v.setUint32(42, p.offset, true);
    rec.set(p.name, 46);
    parts.push(rec as BlobPart);
    offset += rec.length;
  }

  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, prepared.length, true);
  v.setUint16(10, prepared.length, true);
  v.setUint32(12, offset - centralStart, true);
  v.setUint32(16, centralStart, true);
  parts.push(end as BlobPart);

  return new Blob(parts, { type: "application/zip" });
}

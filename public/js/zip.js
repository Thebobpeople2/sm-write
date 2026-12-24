// A plain, uncompressed zip. Most show files (PDF, audio, images) are compressed already.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** files: [{ path, bytes, at }] */
export function zip(files) {
  const enc = new TextEncoder(), out = [], dir = [], used = new Set(); let pos = 0;
  const head = (sig, fields) => { const v = new DataView(new ArrayBuffer(4 + fields.reduce((n, f) => n + f[0], 0))); v.setUint32(0, sig, true); let o = 4; for (const [n, x] of fields) { n === 2 ? v.setUint16(o, x, true) : v.setUint32(o, x, true); o += n; } return new Uint8Array(v.buffer); };
  for (const f of files) {
    let path = f.path; for (let i = 2; used.has(path.toLowerCase()); i++) path = f.path.replace(/(\.[^./]*)?$/, (e) => ` (${i})${e}`); used.add(path.toLowerCase());
    const name = enc.encode(path), sum = crc(f.bytes), d = new Date(f.at || Date.now()), size = f.bytes.length;
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const common = [[2, 20], [2, 0x0800], [2, 0], [2, time], [2, date], [4, sum], [4, size], [4, size], [2, name.length], [2, 0]];
    const h = head(0x04034b50, common); out.push(h, name, f.bytes);
    dir.push(head(0x02014b50, [[2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, pos]]), name); pos += h.length + name.length + size;
  }
  const len = dir.reduce((n, x) => n + x.length, 0);
  return new Blob([...out, ...dir, head(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, len], [4, pos], [2, 0]])], { type: 'application/zip' });
}

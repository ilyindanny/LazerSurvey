const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/**
 * Dependency-free ZIP builder (store method, UTF-8 filenames).
 */
export function buildZip(entries: ZipEntry[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let off = 0;
  const u16 = (v: number) => [v & 255, (v >> 8) & 255];
  const u32 = (v: number) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];

  for (const f of entries) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const flags = 0x0800; // UTF-8
    const lh = new Uint8Array([
      0x50, 0x4b, 3, 4, ...u16(20), ...u16(flags), ...u16(0), ...u16(0), ...u16(0x21),
      ...u32(crc), ...u32(f.data.length), ...u32(f.data.length), ...u16(name.length), ...u16(0),
    ]);
    parts.push(lh, name, f.data);
    central.push(
      new Uint8Array([
        0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(flags), ...u16(0), ...u16(0), ...u16(0x21),
        ...u32(crc), ...u32(f.data.length), ...u32(f.data.length), ...u16(name.length),
        ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off),
      ]),
      name
    );
    off += lh.length + name.length + f.data.length;
  }

  const cs = central.reduce((a, b) => a + b.length, 0);
  const end = new Uint8Array([
    0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(entries.length), ...u16(entries.length), ...u32(cs), ...u32(off), ...u16(0),
  ]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let p = 0;
  for (const b of all) {
    out.set(b, p);
    p += b.length;
  }
  return out;
}

export function exportApartmentZip(
  apartmentName: string,
  scenes: { name: string; json: unknown; dxfText: string }[]
): Uint8Array {
  const enc = new TextEncoder();
  const entries: ZipEntry[] = [
    {
      name: 'apartment.json',
      data: enc.encode(
        JSON.stringify({ format: 'laser-survey/1', apartment: apartmentName, scenes: scenes.map(s => s.name) }, null, 2)
      ),
    },
  ];
  for (const s of scenes) {
    entries.push({ name: `${s.name}.json`, data: enc.encode(JSON.stringify(s.json, null, 2)) });
    entries.push({ name: `${s.name}.dxf`, data: enc.encode(s.dxfText) });
  }
  return buildZip(entries);
}

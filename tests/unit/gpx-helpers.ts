import { readFileSync } from 'node:fs';

export function fixtureBuf(name: string): Buffer {
  return readFileSync(new URL(`../fixtures/gpx/${name}`, import.meta.url));
}

export function fixtureText(name: string): string {
  return fixtureBuf(name).toString('utf8');
}

export function toArrayBuffer(b: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(b.byteLength);
  copy.set(b);
  return copy.buffer;
}

function crc16(bytes: number[]): number {
  const table = [
    0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401,
    0x5000, 0x9c01, 0x8801, 0x4400,
  ];
  let crc = 0;
  for (const byte of bytes) {
    let tmp = table[crc & 0xf]!;
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ table[byte & 0xf]!;
    tmp = table[crc & 0xf]!;
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ table[(byte >> 4) & 0xf]!;
  }
  return crc;
}

const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];

/** Minimal synthetic FIT activity: only `record` messages (timestamp, lat, lon, altitude). */
export function makeFit(
  records: { lat: number; lon: number; ele: number; time: number }[],
): Uint8Array {
  const FIT_EPOCH_S = 631065600;
  const semi = (deg: number) => Math.round((deg * 2 ** 31) / 180) | 0;
  const body: number[] = [
    0x40, 0, 0, ...u16(20), 4,
    253, 4, 0x86,
    0, 4, 0x85,
    1, 4, 0x85,
    2, 2, 0x84,
  ];
  for (const r of records) {
    body.push(
      0x00,
      ...u32(Math.floor(r.time / 1000) - FIT_EPOCH_S),
      ...u32(semi(r.lat) >>> 0),
      ...u32(semi(r.lon) >>> 0),
      ...u16(Math.round((r.ele + 500) * 5)),
    );
  }
  const header = [14, 0x20, ...u16(2132), ...u32(body.length), 0x2e, 0x46, 0x49, 0x54];
  header.push(...u16(crc16(header)));
  const all = [...header, ...body];
  all.push(...u16(crc16(all)));
  return Uint8Array.from(all);
}

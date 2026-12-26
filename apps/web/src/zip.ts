import type { FileToSave } from "./files.ts";

const CRC = Uint32Array.from({ length: 256 }, (_, i) => {
  let value = i;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

async function crcOf(blob: Blob): Promise<number> {
  let crc = 0xffffffff;
  for (const byte of new Uint8Array(await blob.arrayBuffer())) {
    crc = (CRC[(crc ^ byte) & 255] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Fields of 2 or 4 bytes, the lowest first. */
function fields(...all: (readonly [bytes: 2 | 4, value: number])[]) {
  const view = new DataView(new ArrayBuffer(all.reduce((sum, [bytes]) => sum + bytes, 0)));
  let at = 0;
  for (const [bytes, value] of all) {
    if (bytes === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += bytes;
  }
  return view.buffer;
}

/** Names in UTF-8. */
const FLAGS = 0x800;
/** 1980-01-01: the names already say when it was. */
const DAY = 33;

/** Many files in one, without compressing: sound and video hardly get smaller. */
export async function zip(files: readonly FileToSave[]): Promise<Blob> {
  const parts: BlobPart[] = [];
  const list: BlobPart[] = [];
  let at = 0;
  let listed = 0;
  for (const { name, blob } of files) {
    const title = new TextEncoder().encode(name);
    const shared = [
      [2, 20],
      [2, FLAGS],
      [2, 0],
      [2, 0],
      [2, DAY],
      [4, await crcOf(blob)],
      [4, blob.size],
      [4, blob.size],
      [2, title.length],
      [2, 0],
    ] as const;
    const header = fields([4, 0x04034b50], ...shared);
    parts.push(header, title, blob);
    const entry = fields(
      [4, 0x02014b50],
      [2, 20],
      ...shared,
      [2, 0],
      [2, 0],
      [2, 0],
      [4, 0],
      [4, at],
    );
    list.push(entry, title);
    at += header.byteLength + title.length + blob.size;
    listed += entry.byteLength + title.length;
  }
  const count = files.length;
  const end = fields(
    [4, 0x06054b50],
    [2, 0],
    [2, 0],
    [2, count],
    [2, count],
    [4, listed],
    [4, at],
    [2, 0],
  );
  return new Blob([...parts, ...list, end], { type: "application/zip" });
}

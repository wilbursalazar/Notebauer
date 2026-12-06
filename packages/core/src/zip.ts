// Reading zip archives (EPUBs) in memory, without Node: the central directory is read once and
// entries are inflated on demand with the platform's DecompressionStream ('deflate-raw'), which
// Electron, Node and the mobile web views all have. Stored and deflated entries; no zip64 or encryption.

export interface ZipArchive {
  /** Entry names, as stored (forward slashes). */
  names(): string[];
  has(name: string): boolean;
  read(name: string): Promise<Uint8Array>;
}

interface ZipEntry { method: number; compressed: number; size: number; offset: number }

export class ZipError extends Error {}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function readZip(bytes: Uint8Array): ZipArchive {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end of central directory record: 22 bytes plus a comment of up to 65,535.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new ZipError('Not a zip archive.');
  const count = view.getUint16(end + 10, true);
  let cursor = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const entries = new Map<string, ZipEntry>();
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) throw new ZipError('The archive is damaged.');
    const method = view.getUint16(cursor + 10, true);
    const compressed = view.getUint32(cursor + 20, true);
    const size = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const offset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    if (!name.endsWith('/')) entries.set(name, { method, compressed, size, offset });
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return {
    names: () => [...entries.keys()],
    has: name => entries.has(name),
    async read(name) {
      const entry = entries.get(name);
      if (!entry) throw new ZipError(`${name} is not in the archive.`);
      const local = entry.offset;
      if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) throw new ZipError('The archive is damaged.');
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + entry.compressed);
      if (data.length !== entry.compressed) throw new ZipError('The archive is damaged.');
      if (entry.method === 0) return data.slice();
      if (entry.method !== 8) throw new ZipError(`${name} uses an unsupported compression method.`);
      const out = await inflateRaw(data);
      if (out.length !== entry.size) throw new ZipError('The archive is damaged.');
      return out;
    },
  };
}

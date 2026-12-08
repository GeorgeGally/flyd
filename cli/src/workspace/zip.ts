import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";

// A plain .zip, written and read here so a board can be taken out of Flyd and brought back with nothing
// installed. Only what a board archive needs: files with relative names, stored or deflated, no encryption.

export interface ZipEntry { name: string; data: Buffer }

const safeName = (name: string) => /^[A-Za-z0-9_-][A-Za-z0-9._ -]*(?:\/[A-Za-z0-9_-][A-Za-z0-9._ -]*)*$/.test(name) && !name.split("/").includes("..") && name.length <= 200;

export function zip(entries: ZipEntry[]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    if (!safeName(entry.name)) throw new Error(`Not a name an archive can hold: ${entry.name}`);
    const name = Buffer.from(entry.name, "utf8");
    const packed = deflateRawSync(entry.data);
    const stored = packed.length >= entry.data.length;
    const body = stored ? entry.data : packed;
    const sum = crc32(entry.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt32LE(0x00210000, 10); local.writeUInt32LE(sum, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(entry.data.length, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(stored ? 0 : 8, 10);
    central.writeUInt32LE(0x00210000, 12); central.writeUInt32LE(sum, 16); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(entry.data.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, name, body);
    directory.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const directoryBytes = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directoryBytes.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directoryBytes, end]);
}

/** Reads an archive's plainly named files, passing over any other entry, and refusing one that is damaged or swells past the limits. */
export function unzip(archive: Buffer, limits = { entries: 2000, bytes: 400 * 1024 * 1024 }): ZipEntry[] {
  let end = -1;
  for (let at = archive.length - 22; at >= Math.max(0, archive.length - 22 - 65_535); at--) if (archive.readUInt32LE(at) === 0x06054b50) { end = at; break; }
  if (end < 0) throw new Error("That is not a zip archive");
  const count = archive.readUInt16LE(end + 10);
  let at = archive.readUInt32LE(end + 16);
  if (count > limits.entries) throw new Error("That archive holds too many files");
  const entries: ZipEntry[] = [];
  let total = 0;
  for (let index = 0; index < count; index++) {
    if (at + 46 > archive.length || archive.readUInt32LE(at) !== 0x02014b50) throw new Error("That archive is damaged");
    const flags = archive.readUInt16LE(at + 8);
    const method = archive.readUInt16LE(at + 10);
    const sum = archive.readUInt32LE(at + 16);
    const packedSize = archive.readUInt32LE(at + 20);
    const size = archive.readUInt32LE(at + 24);
    const nameLength = archive.readUInt16LE(at + 28);
    const skip = archive.readUInt16LE(at + 30) + archive.readUInt16LE(at + 32);
    const local = archive.readUInt32LE(at + 42);
    const name = archive.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    at += 46 + nameLength + skip;
    if (name.endsWith("/")) continue;
    if (flags & 1) throw new Error("That archive is encrypted");
    // A name that could point anywhere else is never read, let alone written. Finder and others add such
    // entries of their own (.DS_Store, __MACOSX/), so they are passed over, not refused.
    if (!safeName(name)) continue;
    if ((total += size) > limits.bytes) throw new Error("That archive is too large");
    if (local + 30 > archive.length || archive.readUInt32LE(local) !== 0x04034b50) throw new Error("That archive is damaged");
    const start = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    const packed = archive.subarray(start, start + packedSize);
    if (packed.length !== packedSize) throw new Error("That archive is damaged");
    let data: Buffer;
    if (method === 0) data = Buffer.from(packed);
    else if (method === 8) { try { data = inflateRawSync(packed, { maxOutputLength: Math.max(size, 1) }); } catch { throw new Error("That archive is damaged"); } }
    else throw new Error("That archive is packed in a way Flyd does not read");
    if (data.length !== size || crc32(data) !== sum) throw new Error("That archive is damaged");
    entries.push({ name, data });
  }
  return entries;
}

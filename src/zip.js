// Reads zip files. Only the table of contents is loaded at first, and each file
// when it is asked for, so a large zip doesn't have to fit in memory at once.
import { inflateRaw } from './git/inflate.js';

const END_OF_ZIP = 0x06054b50;
const ENTRY = 0x02014b50;
const END_LENGTH = 22;
const MAX_COMMENT = 0xffff;
const STORED = 0;
const DEFLATED = 8;

async function slice(blob, from, length) {
  const buffer = await blob.slice(from, from + length).arrayBuffer();
  return { bytes: new Uint8Array(buffer), view: new DataView(buffer) };
}

async function findContents(blob) {
  const start = Math.max(0, blob.size - END_LENGTH - MAX_COMMENT);
  const { view } = await slice(blob, start, blob.size - start);
  // The record sits at the very end, unless the zip has a comment after it.
  for (let at = view.byteLength - END_LENGTH; at >= 0; at -= 1) {
    if (view.getUint32(at, true) !== END_OF_ZIP) continue;
    const [count, length, offset] = [view.getUint16(at + 10, true), view.getUint32(at + 12, true), view.getUint32(at + 16, true)];
    if (count === 0xffff || offset === 0xffffffff) throw new Error('This zip is too large to read here. Zip only the ".git" folder.');
    return { count, length, offset };
  }
  throw new Error('This is not a zip file, or it is damaged.');
}

/** Resolves to a map from each file's path to a function that reads it. */
export async function readZip(blob) {
  const { count, length, offset } = await findContents(blob);
  const { bytes, view } = await slice(blob, offset, length);
  const readers = new Map();
  let at = 0;
  for (let i = 0; i < count; i += 1) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== ENTRY) throw new Error('This zip is damaged.');
    const nameLength = view.getUint16(at + 28, true);
    const entry = {
      isLocked: (view.getUint16(at + 8, true) & 1) === 1,
      method: view.getUint16(at + 10, true),
      packedSize: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      offset: view.getUint32(at + 42, true),
    };
    // Some Windows tools write backslashes.
    const path = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)).replaceAll('\\', '/');
    if (!path.endsWith('/')) readers.set(path, () => readEntry(blob, entry));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return readers;
}

async function readEntry(blob, { isLocked, method, packedSize, size, offset }) {
  if (isLocked) throw new Error('This zip has a password.');
  // The local header repeats the name and can carry different extra fields.
  const { view } = await slice(blob, offset, 30);
  const start = offset + 30 + view.getUint16(26, true) + view.getUint16(28, true);
  const { bytes } = await slice(blob, start, packedSize);
  if (method === STORED) return bytes;
  if (method === DEFLATED) return inflateRaw(bytes, 0, size);
  throw new Error('This zip uses a kind of compression that can\'t be read here.');
}

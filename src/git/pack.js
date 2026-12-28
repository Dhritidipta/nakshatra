import { inflate } from './inflate.js';

const TYPE_NAMES = { 1: 'commit', 2: 'tree', 3: 'blob', 4: 'tag' };
const OFFSET_DELTA = 6;
const REFERENCE_DELTA = 7;
const HASH_BYTES = 20;
const FANOUT_START = 8;
const NAMES_START = FANOUT_START + 256 * 4;
const MAX_CACHED_BYTES = 48 * 1024 * 1024;

export function toHex(bytes, offset = 0) {
  let hex = '';
  for (let i = 0; i < HASH_BYTES; i += 1) hex += bytes[offset + i].toString(16).padStart(2, '0');
  return hex;
}

/** Finds where an object lives in a pack, using the sorted version 2 index beside it. */
export function openIndex(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0xff744f63 || view.getUint32(4) !== 2) {
    throw new Error('This pack index is in an old format. Run "git repack -ad" and try again.');
  }
  const count = view.getUint32(FANOUT_START + 255 * 4);
  const offsetsStart = NAMES_START + count * (HASH_BYTES + 4);
  const largeStart = offsetsStart + count * 4;

  function compare(index, target) {
    const start = NAMES_START + index * HASH_BYTES;
    for (let i = 0; i < HASH_BYTES; i += 1) {
      const difference = bytes[start + i] - target[i];
      if (difference) return difference;
    }
    return 0;
  }

  return {
    find(id) {
      const target = Uint8Array.from(id.match(/../g), (pair) => parseInt(pair, 16));
      let low = target[0] ? view.getUint32(FANOUT_START + (target[0] - 1) * 4) : 0;
      let high = view.getUint32(FANOUT_START + target[0] * 4) - 1;
      while (low <= high) {
        const middle = (low + high) >> 1;
        const order = compare(middle, target);
        if (order === 0) {
          const offset = view.getUint32(offsetsStart + middle * 4);
          // The top bit marks a pack over 2 GB, whose offsets are in a second table.
          if (offset < 0x80000000) return offset;
          return Number(view.getBigUint64(largeStart + (offset - 0x80000000) * 8));
        }
        if (order < 0) low = middle + 1;
        else high = middle - 1;
      }
      return -1;
    },
  };
}

/** Rebuilds an object from a base plus Git's list of "copy" and "insert" instructions. */
export function applyDelta(base, delta) {
  let position = 0;
  function readSize() {
    let size = 0;
    let shift = 0;
    let byte;
    do {
      byte = delta[position];
      position += 1;
      size |= (byte & 127) << shift;
      shift += 7;
    } while (byte & 128);
    return size;
  }
  if (readSize() !== base.length) throw new Error('A delta does not match its base object');
  const result = new Uint8Array(readSize());
  let written = 0;
  while (position < delta.length) {
    const instruction = delta[position];
    position += 1;
    if (instruction & 128) {
      let start = 0;
      let length = 0;
      for (let i = 0; i < 4; i += 1) if (instruction & (1 << i)) start |= delta[position++] << (i * 8);
      for (let i = 0; i < 3; i += 1) if (instruction & (16 << i)) length |= delta[position++] << (i * 8);
      length ||= 0x10000;
      result.set(base.subarray(start, start + length), written);
      written += length;
    } else {
      result.set(delta.subarray(position, position + instruction), written);
      position += instruction;
      written += instruction;
    }
  }
  return result;
}

/** Reads objects out of one pack. `readById` resolves a base stored elsewhere. */
export function openPack(bytes, index, readById) {
  const cache = new Map();
  let cachedBytes = 0;

  function remember(offset, object) {
    cache.set(offset, object);
    cachedBytes += object.data.length;
    for (const [oldest, { data }] of cache) {
      if (cachedBytes <= MAX_CACHED_BYTES) break;
      cache.delete(oldest);
      cachedBytes -= data.length;
    }
  }

  function readAt(offset) {
    const cached = cache.get(offset);
    if (cached) return cached;

    let position = offset;
    let byte = bytes[position++];
    const type = (byte >> 4) & 7;
    let size = byte & 15;
    let scale = 16;
    while (byte & 128) {
      byte = bytes[position++];
      size += (byte & 127) * scale;
      scale *= 128;
    }

    let object;
    if (type === OFFSET_DELTA) {
      byte = bytes[position++];
      let distance = byte & 127;
      while (byte & 128) {
        byte = bytes[position++];
        distance = (distance + 1) * 128 + (byte & 127);
      }
      const base = readAt(offset - distance);
      object = { type: base.type, data: applyDelta(base.data, inflate(bytes, position, size)) };
    } else if (type === REFERENCE_DELTA) {
      const base = readById(toHex(bytes, position));
      object = { type: base.type, data: applyDelta(base.data, inflate(bytes, position + HASH_BYTES, size)) };
    } else {
      object = { type: TYPE_NAMES[type], data: inflate(bytes, position, size) };
    }
    remember(offset, object);
    return object;
  }

  return {
    read(id) {
      const offset = index.find(id);
      return offset < 0 ? null : readAt(offset);
    },
  };
}

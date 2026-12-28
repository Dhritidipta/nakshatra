// A synchronous zlib decompressor (RFC 1950 and 1951).
//
// The browser's DecompressionStream is asynchronous and refuses input with
// trailing bytes. Git needs neither: a history walk opens tens of thousands of
// tiny objects, and inside a pack nothing says where the compressed bytes end.

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_LENGTH_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const MAX_BITS = 15;
const END_OF_BLOCK = 256;

/**
 * Builds a lookup table indexed by the next `width` bits of input. Each entry
 * packs the symbol and its code length, so decoding is one array read.
 */
function buildTable(lengths) {
  const width = Math.max(1, ...lengths);
  const counts = new Uint16Array(MAX_BITS + 2);
  for (const length of lengths) if (length) counts[length + 1] += 1;
  const nextCode = new Uint16Array(MAX_BITS + 2);
  for (let bits = 2; bits <= MAX_BITS; bits += 1) {
    nextCode[bits] = (nextCode[bits - 1] + counts[bits]) << 1;
  }
  const table = new Uint32Array(1 << width);
  lengths.forEach((length, symbol) => {
    if (!length) return;
    const code = nextCode[length];
    nextCode[length] += 1;
    // Huffman codes arrive most significant bit first; everything else is reversed.
    let reversed = 0;
    for (let bit = 0; bit < length; bit += 1) reversed |= ((code >> bit) & 1) << (length - 1 - bit);
    for (let i = reversed; i < table.length; i += 1 << length) table[i] = (symbol << 4) | length;
  });
  return { table, mask: (1 << width) - 1 };
}

let fixedTables = null;
function getFixedTables() {
  fixedTables ??= {
    literals: buildTable([
      ...Array(144).fill(8), ...Array(112).fill(9), ...Array(24).fill(7), ...Array(8).fill(8),
    ]),
    distances: buildTable(Array(30).fill(5)),
  };
  return fixedTables;
}

/**
 * Decompresses the zlib stream that starts at `offset`.
 * Pass `size` when the result's length is known, to avoid growing the buffer.
 */
export function inflate(input, offset = 0, size = 0) {
  const header = (input[offset] << 8) | input[offset + 1];
  if ((input[offset] & 15) !== 8 || header % 31 !== 0) throw new Error('Not a zlib stream');
  return inflateRaw(input, offset + 2, size);
}

/** The same without the zlib header, which is how zip files store their entries. */
export function inflateRaw(input, offset = 0, size = 0) {
  let position = offset;
  let bits = 0;
  let bitCount = 0;
  let output = new Uint8Array(size || 4096);
  let written = 0;

  function take(count) {
    while (bitCount < count) {
      if (position >= input.length) throw new Error('Compressed data ends too early');
      bits |= input[position] << bitCount;
      position += 1;
      bitCount += 8;
    }
    const value = bits & ((1 << count) - 1);
    bits >>>= count;
    bitCount -= count;
    return value;
  }

  function decode({ table, mask }) {
    // Near the end there may be fewer bits left than the table is wide.
    while (bitCount < MAX_BITS && position < input.length) {
      bits |= input[position] << bitCount;
      position += 1;
      bitCount += 8;
    }
    const entry = table[bits & mask];
    const length = entry & 15;
    if (!length || length > bitCount) throw new Error('Corrupt compressed data');
    bits >>>= length;
    bitCount -= length;
    return entry >> 4;
  }

  function reserve(extra) {
    if (written + extra <= output.length) return;
    const larger = new Uint8Array(Math.max(output.length * 2, written + extra));
    larger.set(output);
    output = larger;
  }

  function copyStored() {
    // Stored blocks are byte-aligned, so give back any whole bytes read ahead.
    position -= bitCount >> 3;
    bits = 0;
    bitCount = 0;
    const length = input[position] | (input[position + 1] << 8);
    position += 4;
    if (position + length > input.length) throw new Error('Compressed data ends too early');
    reserve(length);
    output.set(input.subarray(position, position + length), written);
    written += length;
    position += length;
  }

  function readDynamicTables() {
    const literalCount = take(5) + 257;
    const distanceCount = take(5) + 1;
    const codeLengths = Array(19).fill(0);
    for (let i = 0, count = take(4) + 4; i < count; i += 1) codeLengths[CODE_LENGTH_ORDER[i]] = take(3);
    const codeTable = buildTable(codeLengths);
    const lengths = [];
    while (lengths.length < literalCount + distanceCount) {
      const symbol = decode(codeTable);
      if (symbol < 16) {
        lengths.push(symbol);
      } else {
        const [value, repeat] = symbol === 16 ? [lengths.at(-1), 3 + take(2)]
          : symbol === 17 ? [0, 3 + take(3)] : [0, 11 + take(7)];
        for (let i = 0; i < repeat; i += 1) lengths.push(value);
      }
    }
    return {
      literals: buildTable(lengths.slice(0, literalCount)),
      distances: buildTable(lengths.slice(literalCount, literalCount + distanceCount)),
    };
  }

  function copyCompressed({ literals, distances }) {
    for (;;) {
      const symbol = decode(literals);
      if (symbol === END_OF_BLOCK) return;
      if (symbol < END_OF_BLOCK) {
        reserve(1);
        output[written] = symbol;
        written += 1;
        continue;
      }
      const length = LENGTH_BASE[symbol - 257] + take(LENGTH_EXTRA[symbol - 257]);
      const code = decode(distances);
      const distance = DISTANCE_BASE[code] + take(DISTANCE_EXTRA[code]);
      if (distance > written) throw new Error('Corrupt compressed data');
      reserve(length);
      // The source may overlap the destination, so this has to go byte by byte.
      for (let i = 0; i < length; i += 1, written += 1) output[written] = output[written - distance];
    }
  }

  let isLast = false;
  while (!isLast) {
    isLast = take(1) === 1;
    const type = take(2);
    if (type === 0) copyStored();
    else if (type === 1) copyCompressed(getFixedTables());
    else if (type === 2) copyCompressed(readDynamicTables());
    else throw new Error('Corrupt compressed data');
  }
  return output.subarray(0, written);
}

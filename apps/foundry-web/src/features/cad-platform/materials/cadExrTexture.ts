const exrMagic = 20000630;
const rgba = ['R', 'G', 'B', 'A'];

type Channel = {index: number; bytes: 2 | 4};
type ExrHeader = {
  width: number; height: number; firstRow: number; compression: number;
  channels: Channel[]; grayscale: boolean; offset: number;
};

function stringEnd(bytes: Uint8Array, start: number, limit: number) {
  for (let end = start; end < limit && end - start <= 255; end++) {
    if (bytes[end] === 0) return end;
  }
  return -1;
}

function ascii(bytes: Uint8Array, start: number, end: number) {
  return String.fromCharCode(...bytes.subarray(start, end));
}

function readChannels(bytes: Uint8Array, view: DataView, start: number, limit: number) {
  const channels: Channel[] = [];
  let offset = start;
  while (offset < limit && bytes[offset] !== 0) {
    const end = stringEnd(bytes, offset, limit);
    if (end < 0 || end + 17 > limit) return;
    const name = ascii(bytes, offset, end);
    offset = end + 1;
    const index = name === 'Y' ? 4 : rgba.indexOf(name);
    const type = view.getInt32(offset, true);
    if (index < 0 || channels.some(channel => channel.index === index) || (type !== 1 && type !== 2)
      || view.getInt32(offset + 8, true) !== 1 || view.getInt32(offset + 12, true) !== 1) return;
    channels.push({index, bytes: type === 1 ? 2 : 4});
    offset += 16;
  }
  const rgb = channels.filter(channel => channel.index < 3).length;
  const grayscale = channels.some(channel => channel.index === 4);
  if (offset + 1 === limit && bytes[offset] === 0 && (grayscale ? rgb === 0 : rgb === 3)) return {channels, grayscale};
}

export function cadReadExrHeader(bytes: Uint8Array): ExrHeader | undefined {
  if (bytes.length < 9) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== exrMagic) return;
  const version = view.getUint32(4, true);
  // Version 2 scanline images may contain long names. Tiled, deep and multipart layouts have different chunk records.
  if ((version & ~0x400) !== 2) return;
  const limit = Math.min(bytes.length, 65536);
  let offset = 8;
  let width = 0, height = 0, firstRow = 0;
  let compression: number | undefined;
  let layout: ReturnType<typeof readChannels>;
  const seen = new Set<string>();
  while (offset < limit && bytes[offset] !== 0) {
    const nameEnd = stringEnd(bytes, offset, limit);
    if (nameEnd < 0) return;
    const name = ascii(bytes, offset, nameEnd);
    const typeEnd = stringEnd(bytes, nameEnd + 1, limit);
    if (typeEnd < 0 || typeEnd + 5 > limit || seen.has(name)) return;
    seen.add(name);
    const type = ascii(bytes, nameEnd + 1, typeEnd);
    offset = typeEnd + 5;
    const size = view.getUint32(offset - 4, true);
    const next = offset + size;
    if (next > limit) return;
    if (name === 'channels' && type === 'chlist') layout = readChannels(bytes, view, offset, next);
    if (name === 'compression' && type === 'compression' && size === 1) compression = bytes[offset];
    if (name === 'dataWindow' && type === 'box2i' && size === 16) {
      firstRow = view.getInt32(offset + 4, true);
      width = view.getInt32(offset + 8, true) - view.getInt32(offset, true) + 1;
      height = view.getInt32(offset + 12, true) - firstRow + 1;
    }
    offset = next;
  }
  if (offset >= limit || width < 1 || height < 1 || !layout || compression === undefined || compression > 3) return;
  return {...layout, width, height, firstRow, compression, offset: offset + 1};
}

function invalid(): never {
  throw Error('Invalid OpenEXR texture.');
}

async function inflateExact(bytes: Uint8Array<ArrayBuffer>, length: number) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const output = new Uint8Array(length);
  let offset = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (offset + value.length > length) {
        await reader.cancel();
        invalid();
      }
      output.set(value, offset);
      offset += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  if (offset !== length) invalid();
  return output;
}

function readRle(bytes: Uint8Array, length: number) {
  const output = new Uint8Array(length);
  let offset = 0, target = 0;
  while (offset < bytes.length) {
    const marker = bytes[offset++]!;
    if (marker < 128) {
      const count = marker + 1;
      if (offset === bytes.length || target + count > length) invalid();
      output.fill(bytes[offset++]!, target, target + count);
      target += count;
    } else {
      const count = 256 - marker;
      if (offset + count > bytes.length || target + count > length) invalid();
      output.set(bytes.subarray(offset, offset + count), target);
      offset += count;
      target += count;
    }
  }
  if (target !== length) invalid();
  return output;
}

function restoreBytes(predicted: Uint8Array<ArrayBuffer>) {
  for (let index = 1; index < predicted.length; index++) {
    predicted[index] = predicted[index - 1]! + predicted[index]! - 128;
  }
  const restored = new Uint8Array(predicted.length);
  const split = Math.ceil(predicted.length / 2);
  for (let index = 0; index < split; index++) restored[index * 2] = predicted[index]!;
  for (let index = split; index < predicted.length; index++) restored[(index - split) * 2 + 1] = predicted[index]!;
  return restored;
}

function half(bits: number) {
  const sign = bits & 0x8000 ? -1 : 1;
  const exponent = (bits >>> 10) & 31;
  const mantissa = bits & 1023;
  if (exponent === 31) invalid();
  return exponent ? sign * 2 ** (exponent - 15) * (1 + mantissa / 1024) : sign * mantissa * 2 ** -24;
}

export async function cadDecodeExr(bytes: Uint8Array<ArrayBuffer>, header: ExrHeader) {
  const {width, height, channels, grayscale, firstRow, offset, compression} = header;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rowsPerChunk = compression === 3 ? 16 : 1;
  const count = Math.ceil(height / rowsPerChunk);
  const dataStart = offset + count * 8;
  if (dataStart > bytes.length) invalid();
  const seen = new Set<number>();
  const chunks = [];
  const bytesPerRow = channels.reduce((size, channel) => size + channel.bytes * width, 0);
  for (let index = 0; index < count; index++) {
    const entry = offset + index * 8;
    const at = view.getUint32(entry, true);
    if (view.getUint32(entry + 4, true) || at < dataStart || at + 8 > bytes.length) invalid();
    const row = view.getInt32(at, true) - firstRow;
    if (row < 0 || row >= height || row % rowsPerChunk || seen.has(row)) invalid();
    seen.add(row);
    const size = view.getUint32(at + 4, true);
    const rows = Math.min(rowsPerChunk, height - row);
    const expected = rows * bytesPerRow;
    if (!size || size > expected || (!compression && size !== expected) || at + 8 + size > bytes.length) invalid();
    chunks.push({row, rows, start: at + 8, size, expected});
  }
  const output = new Float32Array(width * height * 4);
  if (!channels.some(channel => channel.index === 3)) {
    for (let alpha = 3; alpha < output.length; alpha += 4) output[alpha] = 1;
  }
  for (const {row, rows, start, size, expected} of chunks) {
    const packed = bytes.subarray(start, start + size);
    const data = size === expected ? packed
      : restoreBytes(compression === 1 ? readRle(packed, expected) : await inflateExact(packed, expected));
    const block = new DataView(data.buffer, data.byteOffset, data.byteLength);
    let source = 0;
    for (let y = 0; y < rows; y++) {
      const destination = (height - 1 - row - y) * width * 4;
      for (const channel of channels) {
        for (let x = 0; x < width; x++, source += channel.bytes) {
          const value = channel.bytes === 2 ? half(block.getUint16(source, true)) : block.getFloat32(source, true);
          if (!Number.isFinite(value)) invalid();
          const pixel = destination + x * 4;
          if (grayscale && channel.index === 4) output[pixel] = output[pixel + 1] = output[pixel + 2] = value;
          else output[pixel + channel.index] = value;
        }
      }
    }
  }
  return output;
}

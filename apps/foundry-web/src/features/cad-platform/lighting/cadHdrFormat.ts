export const CAD_HDR_IMAGE_BYTES = 6 * 1024 * 1024;
export const CAD_HDR_IMAGE_WIDTH = 4096;
export const CAD_HDR_IMAGE_HEIGHT = 2048;

/** Accept the scanline orientation supported by Three's Radiance decoder. */
export function cadHdrDimensions(bytes: Uint8Array) {
  const header = new TextDecoder('ascii').decode(bytes.subarray(0, 4096));
  if (!/^#\?(?:RADIANCE|RGBE)\r?\n/u.test(header)) return;
  const match = /^-Y (\d{1,4}) \+X (\d{1,4})\r?$/mu.exec(header);
  if (!match || !/^FORMAT=32-bit_rle_rgbe\r?$/mu.test(header.slice(0, match.index))) return;
  const width = Number(match[2]), height = Number(match[1]);
  if (width < 2 || height < 2 || width > CAD_HDR_IMAGE_WIDTH || height > CAD_HDR_IMAGE_HEIGHT) return;
  const offset = match.index + match[0].length + 1;
  if (bytes[offset - 1] !== 10) return;
  return {width, height, offset};
}

export function cadHdrPixelsValid(bytes: Uint8Array, dimensions: NonNullable<ReturnType<typeof cadHdrDimensions>>) {
  const {width, height, offset} = dimensions;
  let cursor = offset;
  if (width < 8 || bytes[cursor] !== 2 || bytes[cursor + 1] !== 2 || bytes[cursor + 2] & 0x80) {
    return bytes.length - cursor === width * height * 4;
  }
  for (let row = 0; row < height; row++) {
    if (cursor + 4 > bytes.length || bytes[cursor] !== 2 || bytes[cursor + 1] !== 2
      || (bytes[cursor + 2] * 256 + bytes[cursor + 3]) !== width) return false;
    cursor += 4;
    for (let channel = 0; channel < 4; channel++) {
      let written = 0;
      while (written < width) {
        if (cursor >= bytes.length) return false;
        const packet = bytes[cursor++];
        const count = packet > 128 ? packet - 128 : packet;
        if (!count || written + count > width) return false;
        cursor += packet > 128 ? 1 : count;
        if (cursor > bytes.length) return false;
        written += count;
      }
    }
  }
  return cursor === bytes.length;
}

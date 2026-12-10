import {cadReadExrHeader} from './cadExrTexture';

const standardImageBytes = 2 * 1024 * 1024;
export const CAD_MATERIAL_IMAGE_BYTES = 7 * 1024 * 1024;
export const CAD_MATERIAL_IMAGE_DIMENSION = 2048;
export const CAD_MATERIAL_IMAGE_ACCEPT = 'image/png,image/jpeg,.exr';

export type CadMaterialImageFormat = {
  mime: 'image/png' | 'image/jpeg' | 'image/x-exr';
  width: number;
  height: number;
};

export function cadMaterialImageFormat(bytes: Uint8Array): CadMaterialImageFormat | undefined {
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length >= 33 && header.getUint32(0) === 0x89504e47 && header.getUint32(4) === 0x0d0a1a0a
    && header.getUint32(8) === 13 && header.getUint32(12) === 0x49484452) {
    return {mime: 'image/png', width: header.getUint32(16), height: header.getUint32(20)};
  }
  if (bytes.length >= 8 && header.getUint32(0, true) === 20000630) {
    const exr = cadReadExrHeader(bytes);
    return exr && {mime: 'image/x-exr', width: exr.width, height: exr.height};
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return;
  let offset = 2;
  while (offset + 4 < bytes.length && bytes[offset++] === 0xff) {
    while (bytes[offset] === 0xff) ++offset;
    const marker = bytes[offset++];
    if (marker === 0xd9 || marker === 0xda || offset + 2 > bytes.length) return;
    const length = header.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) return;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (length < 8) return;
      return {mime: 'image/jpeg', height: header.getUint16(offset + 3), width: header.getUint16(offset + 5)};
    }
    offset += length;
  }
}

export function cadMaterialImageSizeValid({width, height, mime}: CadMaterialImageFormat, bytes: number) {
  const limit = mime === 'image/x-exr' ? CAD_MATERIAL_IMAGE_BYTES : standardImageBytes;
  return bytes <= limit && Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0
    && width <= CAD_MATERIAL_IMAGE_DIMENSION && height <= CAD_MATERIAL_IMAGE_DIMENSION;
}

export function cadMaterialImageBytes(data: string) {
  const decoded = atob(data);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < bytes.length; ++index) bytes[index] = decoded.charCodeAt(index);
  return bytes;
}

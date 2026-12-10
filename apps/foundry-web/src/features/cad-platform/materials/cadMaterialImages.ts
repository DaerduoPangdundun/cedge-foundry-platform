import {
  CAD_MATERIAL_IMAGE_BYTES, cadMaterialImageBytes, cadMaterialImageFormat, cadMaterialImageSizeValid,
} from './cadMaterialImageFormat';
import type {CadMaterialImage, CadMaterialLibrary} from './cadMaterialLibrary';
import {cadDecodeExr, cadReadExrHeader} from './cadExrTexture';

export type CadMaterialPixels = {
  width: number; height: number; rgba: Uint8Array<ArrayBuffer> | Float32Array<ArrayBuffer>;
};

export function cadMaterialPixelBytes({rgba}: CadMaterialPixels) {
  return new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
}

async function imageHash(bytes: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function cadImportMaterialImage(file: File): Promise<CadMaterialImage> {
  if (!file.size || file.size > CAD_MATERIAL_IMAGE_BYTES) throw Error('Invalid CAD texture size.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = cadMaterialImageFormat(bytes);
  if (!format || !cadMaterialImageSizeValid(format, bytes.length)) throw Error('Invalid CAD texture format or dimensions.');
  const id = await imageHash(bytes);
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
  }
  const image = {...format, id, name: file.name.replace(/[\x00-\x1f\x7f]/gu, '').slice(0, 96) || 'Texture', data: btoa(chunks.join(''))};
  // Verify the file decodes before putting it in the history or a portable scene.
  await cadMaterialPixels(image, true);
  return image;
}

export async function cadVerifySceneMaterialImages(library: CadMaterialLibrary) {
  for (const image of Object.values(library.images)) {
    if (await imageHash(cadMaterialImageBytes(image.data)) !== image.id) throw Error('Invalid CAD texture content.');
    await cadMaterialPixels(image, true);
  }
}

const fullImages = new WeakMap<CadMaterialImage, Promise<CadMaterialPixels>>();
const previewImages = new WeakMap<CadMaterialImage, Promise<CadMaterialPixels>>();

export function cadMaterialPixels(image: CadMaterialImage, preview = false) {
  const cache = preview ? previewImages : fullImages;
  let decoded = cache.get(image);
  if (!decoded) {
    decoded = decode(image, preview);
    cache.set(image, decoded);
  }
  return decoded;
}

async function decode(image: CadMaterialImage, preview: boolean): Promise<CadMaterialPixels> {
  const scale = preview ? Math.min(1, 192 / Math.max(image.width, image.height)) : 1;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  if (image.mime === 'image/x-exr') {
    if (preview) {
      const full = await cadMaterialPixels(image);
      return width === full.width && height === full.height ? full : resizeFloat(full, width, height);
    }
    const bytes = cadMaterialImageBytes(image.data);
    const header = cadReadExrHeader(bytes);
    if (!header || header.width !== width || header.height !== height || !cadMaterialImageSizeValid(image, bytes.length)) {
      throw Error('Invalid OpenEXR texture dimensions.');
    }
    return {width, height, rgba: await cadDecodeExr(bytes, header)};
  }
  const bytes = cadMaterialImageBytes(image.data);
  const bitmap = await createImageBitmap(new Blob([bytes], {type: image.mime}), {
    imageOrientation: 'none', colorSpaceConversion: 'none', premultiplyAlpha: 'none',
    resizeWidth: width, resizeHeight: height, resizeQuality: 'high',
  });
  try {
    const canvas = typeof OffscreenCanvas === 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(width, height);
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', {willReadFrequently: true}) as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!context) throw Error('Unable to decode CAD texture.');
    context.drawImage(bitmap, 0, 0, width, height);
    const topDown = context.getImageData(0, 0, width, height).data;
    const rgba = new Uint8Array(topDown.length);
    const stride = width * 4;
    for (let y = 0; y < height; ++y) {
      rgba.set(topDown.subarray(y * stride, (y + 1) * stride), (height - y - 1) * stride);
    }
    return {width, height, rgba};
  } finally {
    bitmap.close();
  }
}

function resizeFloat(source: CadMaterialPixels, width: number, height: number): CadMaterialPixels {
  const rgba = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const y0 = Math.floor(y * source.height / height), y1 = Math.floor((y + 1) * source.height / height);
    for (let x = 0; x < width; x++) {
      const x0 = Math.floor(x * source.width / width), x1 = Math.floor((x + 1) * source.width / width);
      const count = (x1 - x0) * (y1 - y0);
      for (let channel = 0; channel < 4; channel++) {
        let sum = 0;
        for (let row = y0; row < y1; row++) {
          for (let column = x0; column < x1; column++) sum += source.rgba[(row * source.width + column) * 4 + channel]!;
        }
        rgba[(y * width + x) * 4 + channel] = sum / count;
      }
    }
  }
  return {width, height, rgba};
}

import {cadMaterialImageBytes} from '../materials/cadMaterialImageFormat';
import {CAD_HDR_IMAGE_BYTES, cadHdrDimensions, cadHdrPixelsValid} from './cadHdrFormat';
import type {CadEnvironmentImage,CadLightVector} from './cadSceneLighting';
import type {CadWorldRay} from './cadWorldRays';

export type CadWorldDisk = Readonly<{
  direction:CadLightVector;irradiance:readonly CadLightVector[];radius:number;
}>;

export type CadEnvironmentPixels = Readonly<{
  width:number; height:number; data:Uint16Array<ArrayBufferLike>;
  sunIrradiance?:readonly [number,number,number];
  views?:Readonly<{planes:readonly Uint16Array<ArrayBufferLike>[];byRay:Readonly<Record<CadWorldRay,number>>}>;
  disks?:readonly CadWorldDisk[];
}>;

export function cadEnvironmentView(pixels:CadEnvironmentPixels,ray:CadWorldRay) {
  return pixels.views?.planes[pixels.views.byRay[ray]]??pixels.data;
}

export function cadValidateEnvironment(bytes: Uint8Array<ArrayBuffer>) {
  const header = cadHdrDimensions(bytes);
  if (bytes.length > CAD_HDR_IMAGE_BYTES || !header || !cadHdrPixelsValid(bytes, header)) throw Error('Invalid Radiance HDR environment.');
  return header;
}

function environmentBytes(image:CadEnvironmentImage) {
  const bytes = cadMaterialImageBytes(image.data);
  const {width, height} = cadValidateEnvironment(bytes);
  if (width !== image.width || height !== image.height) throw Error('Invalid HDR environment dimensions.');
  return bytes;
}

export function cadVerifyEnvironmentImage(image:CadEnvironmentImage) {
  environmentBytes(image);
}

export function cadDecodeEnvironmentPixels(image: CadEnvironmentImage, parse: (buffer: ArrayBuffer) => {data: ArrayBufferView}): CadEnvironmentPixels {
  const bytes=environmentBytes(image),{width,height}=image;
  const {data} = parse(bytes.buffer);
  if (!(data instanceof Uint16Array) || data.length !== width * height * 4) throw Error('Invalid HDR environment pixels.');
  // PMREM's smallest cubemap face is 16 px. Very small panoramas need a 64 px source width.
  if (width >= 64) return {width, height, data};
  const targetHeight = Math.max(32, height);
  const padded = new Uint16Array(64 * targetHeight * 4);
  for (let y = 0; y < targetHeight; y++) {
    for (let x = 0; x < 64; x++) {
      const pixel = (Math.floor(y * height / targetHeight) * width + Math.floor(x * width / 64)) * 4;
      padded.set(data.subarray(pixel, pixel + 4), (y * 64 + x) * 4);
    }
  }
  return {width: 64, height: targetHeight, data: padded};
}

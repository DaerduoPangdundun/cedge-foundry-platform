import {CAD_HDR_IMAGE_BYTES} from './cadHdrFormat';
import {cadDecodeEnvironmentPixels, cadValidateEnvironment, type CadEnvironmentPixels} from './cadEnvironmentDecoder';
import {cadLightingName, type CadEnvironmentImage} from './cadSceneLighting';

export type {CadEnvironmentPixels} from './cadEnvironmentDecoder';
const decodedImages = new WeakMap<CadEnvironmentImage, Promise<CadEnvironmentPixels>>();

export async function cadLoadEnvironmentPixels(image:CadEnvironmentImage) {
  const {HDRLoader}=await import('three/addons/loaders/HDRLoader.js');
  const loader=new HDRLoader();
  return cadDecodeEnvironmentPixels(image,bytes=>loader.parse(bytes));
}

export function cadEnvironmentPixels(image: CadEnvironmentImage) {
  let decoded = decodedImages.get(image);
  if (!decoded) {
    decoded=cadLoadEnvironmentPixels(image);
    decodedImages.set(image, decoded);
  }
  return decoded;
}

export async function cadImportEnvironmentImage(file: File): Promise<CadEnvironmentImage> {
  if (!file.size || file.size > CAD_HDR_IMAGE_BYTES) throw Error('Invalid HDR environment size.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const {width, height} = cadValidateEnvironment(bytes);
  const parts: string[] = [];
  for (let index = 0; index < bytes.length; index += 8192) parts.push(String.fromCharCode(...bytes.subarray(index, index + 8192)));
  const image = {name: cadLightingName(file.name.slice(0, 96)) || 'Environment.hdr', width, height, data: btoa(parts.join(''))};
  await cadEnvironmentPixels(image);
  return image;
}

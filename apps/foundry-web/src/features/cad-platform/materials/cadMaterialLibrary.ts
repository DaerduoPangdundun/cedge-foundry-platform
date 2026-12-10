import {
  CAD_MATERIAL_IMAGE_BYTES, cadMaterialImageBytes, cadMaterialImageFormat, cadMaterialImageSizeValid,
  type CadMaterialImageFormat,
} from './cadMaterialImageFormat';
import {cadReadPrincipledMaterial, type CadPrincipledMaterial} from './cadPrincipledMaterial';
import {cadReadShaderGraph,cadShaderGraphAssets,type CadShaderGraph} from './cadShaderGraph';
import {cadCompileDisplacementGraph,cadCompileShaderGraph} from './cadShaderProgram';

// The order is the port order in cad_material_kernel.h.
export const cadMaterialChannels = ['baseColor', 'roughness', 'metallic', 'normal', 'opacity'] as const;
export type CadMaterialChannel = typeof cadMaterialChannels[number];
export type CadMaterialChannelsOf<T> = Readonly<Partial<Record<CadMaterialChannel, T>>>;
export type CadMaterialLinks = CadMaterialChannelsOf<string>;
export type CadMaterialSurface = Readonly<{
  color: string;
  roughness: number;
  metallic: number;
  opacity: number;
  repeatMetres: number;
  normalStrength: number;
  principled?: CadPrincipledMaterial;
}>;
export type CadNamedMaterial = Readonly<{id: string; name: string; surface: CadMaterialSurface; maps: CadMaterialLinks; graph?: CadShaderGraph}>;
export type CadMaterialImage = Readonly<CadMaterialImageFormat & {id: string; name: string; data: string}>;
export type CadMaterialLibrary = Readonly<{
  materials: Readonly<Record<string, CadNamedMaterial>>;
  images: Readonly<Record<string, CadMaterialImage>>;
}>;

export const CAD_MATERIAL_LIBRARY_LIMIT = 128;
const MAX_ENCODED_BYTES = 10_000_000;
const MAX_PIXELS = 16 * 1024 * 1024;
const MAX_IMAGE_COUNT = 128;
const materialId = /^mat-[0-9a-z-]{1,64}$/u;
const imageId = /^[0-9a-f]{64}$/u;
const color = /^#[0-9a-f]{6}$/iu;
const base64 = /^[0-9a-z+/]*={0,2}$/iu;
export const cadEmptyMaterialLibrary: CadMaterialLibrary = Object.freeze({materials: Object.freeze({}), images: Object.freeze({})});
export const cadDefaultMaterialSurface: CadMaterialSurface = Object.freeze({
  color: '#b0b8bb', roughness: .38, metallic: 0, opacity: 1, repeatMetres: .8, normalStrength: 1,
});

const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const within = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && value >= min && value <= max;
const name = (value: unknown) => typeof value === 'string' && value.trim() && value.length <= 96 && !/[\x00-\x1f\x7f]/u.test(value) ? value.trim() : '';

export function cadMaterialIdValid(value: unknown): value is string {
  return typeof value === 'string' && materialId.test(value);
}

export function cadReadMaterialSurface(value: unknown): CadMaterialSurface | null {
  if (!record(value)) return null;
  const {color: hex, roughness, metallic, opacity, repeatMetres, normalStrength} = value;
  if (typeof hex !== 'string' || !color.test(hex) || !within(roughness, 0, 1) || !within(metallic, 0, 1)
    || !within(opacity, 0, 1) || !within(repeatMetres, .01, 100) || !within(normalStrength, 0, 2)) return null;
  const principled = value.principled === undefined ? undefined : cadReadPrincipledMaterial(value.principled);
  if (principled === null) return null;
  return {color: hex.toLowerCase(), roughness, metallic, opacity, repeatMetres, normalStrength, ...(principled?{principled}:{})};
}

export function cadReadNamedMaterial(value: unknown): CadNamedMaterial | null {
  if (!record(value) || !cadMaterialIdValid(value.id) || !record(value.maps)) return null;
  const displayName = name(value.name);
  const surface = cadReadMaterialSurface(value.surface);
  if (!displayName || !surface) return null;
  const maps: Partial<Record<CadMaterialChannel, string>> = {};
  for (const [channel, id] of Object.entries(value.maps)) {
    if (!cadMaterialChannels.includes(channel as CadMaterialChannel) || typeof id !== 'string' || !imageId.test(id)) return null;
    maps[channel as CadMaterialChannel] = id;
  }
  const graph=value.graph===undefined?undefined:cadReadShaderGraph(value.graph);
  if(graph===null)return null;
  try {cadCompileShaderGraph(graph);cadCompileDisplacementGraph(graph);} catch {return null;}
  return {id: value.id, name: displayName, surface, maps, ...(graph?{graph}:{})};
}

const imageReferences=(material:CadNamedMaterial)=>[...new Set([...Object.values(material.maps),...cadShaderGraphAssets(material.graph)])];

function readImage(value: unknown, key: string): CadMaterialImage {
  if (!record(value) || !imageId.test(key) || value.id !== key || typeof value.data !== 'string'
    || !value.data.length || value.data.length > Math.ceil(CAD_MATERIAL_IMAGE_BYTES / 3) * 4
    || value.data.length % 4 || !base64.test(value.data)) throw Error('Invalid CAD material image.');
  const displayName = name(value.name);
  const bytes = cadMaterialImageBytes(value.data);
  const format = cadMaterialImageFormat(bytes);
  if (!displayName || !format || !cadMaterialImageSizeValid(format, bytes.length)
    || format.mime !== value.mime || format.width !== value.width || format.height !== value.height) throw Error('Invalid CAD material image.');
  return {...format, id: key, name: displayName, data: value.data};
}

function checkLibrarySize(library: CadMaterialLibrary) {
  const images = Object.values(library.images);
  if (Object.keys(library.materials).length > CAD_MATERIAL_LIBRARY_LIMIT || images.length > MAX_IMAGE_COUNT
    || images.reduce((size, image) => size + image.data.length, 0) > MAX_ENCODED_BYTES
    || images.reduce((size, image) => size + image.width * image.height, 0) > MAX_PIXELS) {
    throw Error('CAD material library exceeds its material or texture limit.');
  }
}

export function cadReadMaterialLibrary(value: unknown): CadMaterialLibrary | undefined {
  if (value === undefined) return;
  if (!record(value) || !record(value.materials) || !record(value.images)) throw Error('Invalid CAD material library.');
  const entries = Object.entries(value.materials);
  const imageEntries = Object.entries(value.images);
  if (entries.length > CAD_MATERIAL_LIBRARY_LIMIT || imageEntries.length > MAX_IMAGE_COUNT
    || imageEntries.reduce((size, [, image]) => size + (record(image) && typeof image.data === 'string' ? image.data.length : 0), 0) > MAX_ENCODED_BYTES) {
    throw Error('CAD material library exceeds its material or texture limit.');
  }
  const images = Object.fromEntries(imageEntries.map(([id, image]) => [id, readImage(image, id)]));
  const materials = Object.fromEntries(entries.map(([id, material]) => {
    const parsed = cadReadNamedMaterial(material);
    if (!parsed || parsed.id !== id || imageReferences(parsed).some(key => !Object.hasOwn(images, key))) {
      throw Error('Invalid CAD material or image connection.');
    }
    return [id, parsed];
  }));
  return compact({materials, images});
}

function compact(library: CadMaterialLibrary): CadMaterialLibrary | undefined {
  if (!Object.keys(library.materials).length) return;
  const used = new Set(Object.values(library.materials).flatMap(imageReferences));
  const images = Object.fromEntries(Object.entries(library.images).filter(([id]) => used.has(id)));
  const result = {materials: library.materials, images};
  checkLibrarySize(result);
  return result;
}

export function cadSaveNamedMaterial(library: CadMaterialLibrary | undefined, value: CadNamedMaterial, additions: Readonly<Record<string, CadMaterialImage>>) {
  const material = cadReadNamedMaterial(value);
  if (!material) throw Error('Invalid CAD material.');
  const previous = library ?? cadEmptyMaterialLibrary;
  const images = {...previous.images};
  for (const id of imageReferences(material)) {
    const addition = Object.hasOwn(additions, id) ? additions[id] : undefined;
    if (!Object.hasOwn(images, id)) images[id] = readImage(addition, id);
    else if (addition && images[id].data !== addition.data) throw Error('Conflicting CAD material image identity.');
  }
  if (JSON.stringify(previous.materials[material.id]) === JSON.stringify(material)) return library;
  return compact({materials: {...previous.materials, [material.id]: material}, images});
}

export function cadRemoveNamedMaterial(library: CadMaterialLibrary, id: string) {
  const materials = {...library.materials};
  delete materials[id];
  return compact({materials, images: library.images});
}

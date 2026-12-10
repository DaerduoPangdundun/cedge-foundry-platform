import {useEffect, useMemo, useState} from 'react';
import {cadLoadMaterialKernel, type CadCompiledMaterialSurface} from '../materials/cadMaterialKernel';
import {cadMaterialPixels, type CadMaterialPixels} from '../materials/cadMaterialImages';
import {cadMaterialChannels, type CadMaterialChannelsOf, type CadMaterialImage, type CadMaterialLibrary} from '../materials/cadMaterialLibrary';
import type {CadModelMaterials, CadSurfaceStyle} from '../modeling/cadModelMaterials';
import type {CadModelFaceMaterials} from '../modeling/cadModelFaceMaterials';
import {cadCompileShaderGraph,cadShaderHasOutput,cadVolumeFlags,type CadShaderProgram} from '../materials/cadShaderProgram';

type ResolvedImage = {key: number; pixels: CadMaterialPixels};
export type CadViewportMaterial = {
  key: string;
  surface: CadCompiledMaterialSurface;
  images: CadMaterialChannelsOf<ResolvedImage>;
  graph?: {program:CadShaderProgram; images:readonly (ResolvedImage | undefined)[]};
};
export type CadViewportMaterials = ReadonlyMap<string, CadViewportMaterial>;

const imageKeys = new WeakMap<CadMaterialImage, number>();
let nextImageKey = 1;
function imageKey(image: CadMaterialImage) {
  let key = imageKeys.get(image);
  if (key === undefined) {
    key = nextImageKey++;
    imageKeys.set(image, key);
  }
  return key;
}

export function useCadViewportMaterials(assignments?: CadModelMaterials, library?: CadMaterialLibrary, style?: CadSurfaceStyle,
  faceMaterials?:CadModelFaceMaterials) {
  const ids = useMemo(() => {
    const used=new Set(Object.values(assignments ?? {}).flatMap(value => 'materialId' in value ? [value.materialId] : []));
    for(const part of Object.values(faceMaterials??{}))for(const id of Object.values(part.faces))used.add(id);
    return used;
  }, [assignments,faceMaterials]);
  const [resolved, setResolved] = useState<{library: CadMaterialLibrary; style: CadSurfaceStyle; materials: CadViewportMaterials} | null>(null);

  useEffect(() => {
    if (!ids.size || !library || !style || style === 'monochrome') {
      setResolved(null);
      return;
    }
    let cancelled = false;
    const source = library;
    const textured = style === 'textured';
    void (async () => {
      const kernel = await cadLoadMaterialKernel();
      const entries = await Promise.all([...ids].flatMap(id => {
        const finish = source.materials[id];
        if (!finish) return [];
        return [async function resolve() {
          const compiled=cadCompileShaderGraph(finish.graph);
          const volumeOnly=Boolean(compiled?.volume&&(compiled.volume.flags&cadVolumeFlags.only));
          const program=textured||volumeOnly?compiled:undefined;
          const imageEntries = textured ? await Promise.all(cadMaterialChannels.flatMap(channel => {
            const image = source.images[finish.maps[channel] ?? ''];
            return image&&!cadShaderHasOutput(program,channel) ? [cadMaterialPixels(image).then(pixels => [channel, {key: imageKey(image), pixels}] as const, () => null)] : [];
          })) : [];
          const images = Object.fromEntries(imageEntries.filter(entry => entry !== null)) as CadViewportMaterial['images'];
          const surface = kernel.compile(finish.surface, images);
          const graphImages=program&&await Promise.all(program.textures.map(async texture=>{
            if(!textured)return;
            const image=source.images[texture.id];
            return image?cadMaterialPixels(image).then(pixels=>({key:imageKey(image),pixels}),()=>undefined):undefined;
          }));
          const graph=program&&graphImages?{program,images:graphImages}:undefined;
          return [id, {key: JSON.stringify([surface,cadMaterialChannels.map(channel=>images[channel]?.key),program,graphImages?.map(image=>image?.key)]), surface, images, graph}] as const;
        }()];
      }));
      if (!cancelled) setResolved({library: source, style, materials: new Map(entries)});
    })().catch(() => {if (!cancelled) setResolved(null);});
    return () => {cancelled = true;};
  }, [ids, library, style]);

  return resolved?.library === library && resolved?.style === style ? resolved?.materials : undefined;
}

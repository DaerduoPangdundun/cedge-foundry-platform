import {useEffect,useState} from 'react';
import {cadEnvironmentPixels,type CadEnvironmentPixels} from './cadEnvironmentImage';
import type {CadEnvironmentImage,CadSceneWorld} from './cadSceneLighting';
import {cadSkyParameters,type CadSkyParameters} from './cadSkySettings';
import type {CadWorldGraph} from './cadWorldGraph';

export function useCadWorldEnvironment(world:CadSceneWorld|null|undefined):CadEnvironmentPixels|undefined {
  const image=world?.image, graph=world?.graph;
  // Orientation, dome strength and sun-disc parameters only affect shading, not atmospheric pixels.
  const sky=world?.sky&&JSON.stringify(cadSkyParameters(world.sky));
  const key=image??graph??sky;
  const [resolved,setResolved]=useState<{key:CadEnvironmentImage|CadWorldGraph|string;pixels:CadEnvironmentPixels}>();
  useEffect(()=>{
    if(!key){setResolved(undefined);return;}
    let current=true;
    let worker:Worker|undefined;
    const accept=(pixels:CadEnvironmentPixels|null)=>{
      if(current)setResolved(pixels?{key,pixels}:undefined);
    };
    if(image)void cadEnvironmentPixels(image).then(accept,()=>accept(null));
    else if(graph||sky) {
      try {
        worker=new Worker(new URL('./cadSkyEnvironment.worker.ts',import.meta.url),{type:'module'});
        worker.onmessage=({data}:MessageEvent<CadEnvironmentPixels|null>)=>{worker?.terminate();accept(data);};
        worker.onerror=()=>{worker?.terminate();accept(null);};
        worker.postMessage(graph?{graph}:{sky:JSON.parse(sky!) as CadSkyParameters});
      } catch {accept(null);}
    }
    return ()=>{current=false;worker?.terminate();};
  },[key,image,graph,sky]);
  return resolved?.key===key?resolved?.pixels:undefined;
}

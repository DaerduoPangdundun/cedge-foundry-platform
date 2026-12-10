import {DataUtils} from 'three';
import {loadStaticBinaryAsset} from '../../../shared/api';
import type {CadEnvironmentPixels} from './cadEnvironmentDecoder';
import type {CadLightVector,CadSceneWorld} from './cadSceneLighting';
import type {CadSkyParameters,CadSkySettings} from './cadSkySettings';
import {cadWorldRays,type CadWorldRay} from './cadWorldRays';

const atmosphereUrl=new URL('./cadAtmosphere.wasm',import.meta.url);
type AtmosphereExports = WebAssembly.Exports & {
  memory:WebAssembly.Memory;
  cad_atmosphere_abi():number;
  cad_atmosphere_panorama(width:number,height:number,...parameters:CadSkyParameters):number;
  cad_atmosphere_solar_irradiance():number;
};
let engine:Promise<AtmosphereExports>|undefined;

function loadAtmosphere() {
  engine??=(async()=>{
    const binary=await loadStaticBinaryAsset(atmosphereUrl.toString(),'application/wasm');
    const {instance}=await WebAssembly.instantiate(binary,{math:{exp:Math.exp}});
    const exports=instance.exports as AtmosphereExports;
    if(exports.cad_atmosphere_abi()!==2)throw Error('Unsupported CAD atmosphere engine.');
    return exports;
  })().catch(error=>{engine=undefined;throw error;});
  return engine;
}

export async function cadBuildSkyPixels(parameters:CadSkyParameters):Promise<CadEnvironmentPixels> {
  const kernel=await loadAtmosphere();
  const width=512,height=256,pointer=kernel.cad_atmosphere_panorama(width,height,...parameters);
  if(!pointer)throw Error('Invalid CAD atmosphere.');
  const linear=new Float32Array(kernel.memory.buffer,pointer,width*height*4);
  const data=new Uint16Array(linear.length);
  for(let index=0;index<linear.length;index++)data[index]=DataUtils.toHalfFloat(linear[index]!);
  const sun=new Float32Array(kernel.memory.buffer,kernel.cad_atmosphere_solar_irradiance(),3);
  return {width,height,data,sunIrradiance:[sun[0]!,sun[1]!,sun[2]!]};
}

const radians=Math.PI/180;
export type CadWorldSun=Readonly<{direction:CadLightVector;color:CadLightVector;intensity:number;radius:number;disk?:number}>;

export function cadSkyDisk(sky:CadSkySettings,pixels:CadEnvironmentPixels) {
  if(!sky.sunDisk||!pixels.sunIrradiance||Math.max(...pixels.sunIrradiance)<=0)return;
  const altitude=sky.elevation*radians;
  const direction:CadLightVector=[Math.cos(altitude),0,Math.sin(altitude)];
  const [r,g,b]=pixels.sunIrradiance, power=sky.sunIntensity;
  const irradiance:CadLightVector=[r*power,g*power,b*power];
  return {direction,irradiance,radius:Math.sin(sky.sunDiameter*radians/2)};
}

function rotateSolarAxis(world:CadSceneWorld,axis:CadLightVector):CadLightVector {
  const angle=world.rotation*radians,cos=Math.cos(angle),sin=Math.sin(angle),[x,y,z]=axis;
  return [cos*x-sin*y,sin*x+cos*y,z];
}

function scaleIrradiance([red,green,blue]:CadLightVector,strength:number):CadLightVector {
  const power=Math.max(red,green,blue);
  const gain=power>0?Math.min(1e12/power,strength):0;
  return [red*gain,green*gain,blue*gain];
}

export function cadGraphWorldDisks(world:CadSceneWorld,pixels:CadEnvironmentPixels|undefined) {
  return (pixels?.disks??[]).map(({direction,radius,irradiance})=>({
    direction:rotateSolarAxis(world,direction),radius,
    irradiance:cadWorldRays.map(ray=>scaleIrradiance(irradiance[pixels?.views?.byRay[ray]??0],world.intensity)),
  }));
}

export function cadWorldSuns(world:CadSceneWorld|null|undefined,pixels:CadEnvironmentPixels|undefined,
  ray:CadWorldRay|'sampling'|'preview'):CadWorldSun[] {
  if(!world||!pixels)return [];
  function renderDisk(direction:CadLightVector,irradiance:CadLightVector,radius:number,disk?:number):CadWorldSun[] {
    const intensity=Math.max(...irradiance);
    if(intensity<=1e-6)return [];
    const color:CadLightVector=[irradiance[0]/intensity,irradiance[1]/intensity,irradiance[2]/intensity];
    return [{direction,color,intensity,radius,disk}];
  }
  if(world.graph)return cadGraphWorldDisks(world,pixels).flatMap(({direction,radius,irradiance},disk)=>{
    if(ray!=='sampling'&&ray!=='preview')return renderDisk(direction,irradiance[cadWorldRays.indexOf(ray)],radius,disk);
    const maximum:[number,number,number]=[0,0,0];
    irradiance.forEach(([r,g,b],at)=>{
      const branch=cadWorldRays[at];
      if(branch==='camera'||ray==='preview'&&branch!=='diffuse'&&branch!=='glossy'&&branch!=='volume'&&branch!=='diffuseTransmission')return;
      maximum[0]=Math.max(maximum[0],r);maximum[1]=Math.max(maximum[1],g);maximum[2]=Math.max(maximum[2],b);
    });
    return renderDisk(direction,maximum,radius,disk);
  });
  const solar=world.sky&&cadSkyDisk(world.sky,pixels);
  return solar?renderDisk(rotateSolarAxis(world,solar.direction),scaleIrradiance(solar.irradiance,world.intensity),solar.radius):[];
}

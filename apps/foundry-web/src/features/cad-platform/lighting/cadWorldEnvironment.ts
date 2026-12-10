import {DataUtils,Matrix3,Matrix4,Vector3} from 'three';
import {loadStaticBinaryAsset} from '../../../shared/api';
import type {CadEnvironmentPixels,CadWorldDisk} from './cadEnvironmentDecoder';
import {cadLoadEnvironmentPixels} from './cadEnvironmentImage';
import type {CadWorldGraph} from './cadWorldGraph';
import {cadCompileWorld} from './cadWorldProgram';
import {cadBuildSkyPixels,cadSkyDisk} from './cadSkyEnvironment';
import {cadSkyParameters,type CadSkyParameters} from './cadSkySettings';

export type CadWorldBuildRequest={sky:CadSkyParameters}|{graph:CadWorldGraph};
const composerUrl=new URL('./cadWorldComposer.wasm',import.meta.url);
type ComposerExports=WebAssembly.Exports&{
  memory:WebAssembly.Memory;
  cad_world_abi():number;
  cad_world_begin(width:number,height:number,planes:number):number;
  cad_world_constant(plane:number,red:number,green:number,blue:number):number;
  cad_world_source(width:number,height:number):number;
  cad_world_rotation():number;
  cad_world_gains():number;
  cad_world_accumulate():number;
  cad_world_panorama(plane:number):number;
};
let modulePromise:Promise<WebAssembly.Module>|undefined;

async function composer() {
  modulePromise??=loadStaticBinaryAsset(composerUrl.toString(),'application/wasm')
    .then(bytes=>WebAssembly.compile(bytes)).catch(error=>{modulePromise=undefined;throw error;});
  const {exports}=await WebAssembly.instantiate(await modulePromise);
  const engine=exports as ComposerExports;
  if(engine.cad_world_abi()!==3)throw Error('Unsupported CAD world composer.');
  return engine;
}

function panorama(engine:ComposerExports,plane:number,pixels:number) {
  const source=new Float32Array(engine.memory.buffer,engine.cad_world_panorama(plane),pixels*3);
  const result=new Uint16Array(pixels*4);
  for(let pixel=0;pixel<pixels;pixel++){
    const from=pixel*3,to=pixel*4;
    for(let channel=0;channel<3;channel++)result[to+channel]=DataUtils.toHalfFloat(Math.min(65504,source[from+channel]));
    result[to+3]=0x3c00;
  }
  return result;
}

export async function cadBuildWorldPixels(request:CadWorldBuildRequest):Promise<CadEnvironmentPixels> {
  if('sky' in request)return cadBuildSkyPixels(request.sky);
  const {graph}=request,plan=cadCompileWorld(graph),disks:CadWorldDisk[]=[];
  async function sourcePixels(source:typeof plan.sources[number]) {
    const {node,sampling}=source;
    if(node.kind==='environment')return cadLoadEnvironmentPixels(graph.images[node.settings.image!]);
    const image=await cadBuildSkyPixels(cadSkyParameters(node.settings));
    const sun=cadSkyDisk(node.settings,image);
    if(sun){
      const direction=new Vector3(...sun.direction).applyQuaternion(sampling.clone().invert()).normalize().toArray();
      const irradiance=(gain:number):[number,number,number]=>[sun.irradiance[0]*gain,sun.irradiance[1]*gain,sun.irradiance[2]*gain];
      disks.push({direction,radius:sun.radius,irradiance:source.gains.map(irradiance)});
    }
    return image;
  }

  const only=plan.sources.length===1&&plan.sources[0];
  if(only&&plan.constants.length===1&&only.gains[0]===1&&only.sampling.x===0&&only.sampling.y===0&&only.sampling.z===0
    &&plan.constants[0].every(value=>value===0)){
    const {width,height,data}=await sourcePixels(only);
    return {width,height,data,disks};
  }
  const width=Math.min(1024,Math.max(64,...plan.sources.map(({node})=>
    node.kind==='sky'?512:Math.max(graph.images[node.settings.image!].width,graph.images[node.settings.image!].height*2))));
  const height=Math.ceil(width/2);
  const engine=await composer();
  if(!engine.cad_world_begin(width,height,plan.constants.length))throw Error('Invalid CAD world composition.');
  plan.constants.forEach((color,plane)=>{
    if(color.some(Boolean)&&!engine.cad_world_constant(plane,...color))throw Error('Invalid CAD world background color.');
  });
  const matrix=new Matrix3(),transform=new Matrix4();
  for(const source of plan.sources){
    const image=await sourcePixels(source);
    const pointer=engine.cad_world_source(image.width,image.height);
    if(!pointer)throw Error('CAD world texture exceeds the composer capacity.');
    new Uint16Array(engine.memory.buffer,pointer,image.data.length).set(image.data);
    const rotation=matrix.setFromMatrix4(transform.makeRotationFromQuaternion(source.sampling));
    new Float32Array(engine.memory.buffer,engine.cad_world_rotation(),9).set(rotation.elements);
    new Float32Array(engine.memory.buffer,engine.cad_world_gains(),source.gains.length).set(source.gains);
    if(!engine.cad_world_accumulate())throw Error('Invalid CAD world shader source.');
  }
  const planes=plan.constants.map((_,plane)=>panorama(engine,plane,width*height));
  return {width,height,data:planes[plan.byRay.diffuse],disks,
    ...(planes.length>1?{views:{planes,byRay:plan.byRay}}:{})};
}

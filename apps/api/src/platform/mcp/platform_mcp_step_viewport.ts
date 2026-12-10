import {CAD_ASSEMBLY_COMPONENT_LIMIT} from "#shared/cad-model-preview";
import {createHash} from "node:crypto";
import {gzipSync} from "node:zlib";
import {STEP_VIEWPORT_COLOR_RANGE_LIMIT,stepSurfaceColor,stepSurfaceColorRanges,type StepSurfaceColorRange} from "../cad/cad_step_display_colors.js";
import {CAD_IMPORTED_STEP_MAX_BODIES,CAD_IMPORTED_STEP_MAX_REFERENCE_SURFACES} from "../cad/modeling/cad_modeling_contract.js";
import type {CadImportedStepEdit} from "./platform_mcp_cad_imported_step.js";

const maxVertices=56_000,maxTriangles=56_000;
export const STEP_VIEWPORT_FACE_RANGE_LIMIT=1024;
export const STEP_VIEWPORT_CURVED_RANGE_LIMIT=512;
export const STEP_VIEWPORT_MAX_BYTES=maxVertices*12+maxTriangles*6;
export const STEP_VIEWPORT_PAGE_BYTES=224*1024;
export const STEP_VIEWPORT_INLINE_BYTES=96*1024;
export const STEP_VIEWPORT_COMPRESSED_BYTES=320*1024;
export const STEP_VIEWPORT_DELTA_ENCODING="gzip-index-delta+base64";
export const COMPONENT_VIEWPORT_MAX_VERTICES=160_000;
export const COMPONENT_VIEWPORT_MAX_TRIANGLES=200_000;
export const COMPONENT_VIEWPORT_MAX_BYTES=COMPONENT_VIEWPORT_MAX_VERTICES*12+COMPONENT_VIEWPORT_MAX_TRIANGLES*12;
type Point=[number,number,number];
type SolidPart={id:string;vertices:Point[];triangles:Point[];center:Point;radius:number};
type ViewportGeometry={sha256:string;sizeBytes:number;vertexCount:number;radiusMetres:number;
  groups:Array<{id:string;indexCount:number;vertexCount:number;center:Point;centerMetres:Point;radius:number;referenceSurface?:true;faceRanges?:Point[];curvedFaceRanges?:Point[];surfaceColor?:Point;colorRanges?:StepSurfaceColorRange[]}>};
export type StepViewportDescriptor=ViewportGeometry&{format:"indexed-step-v1"};
export type StepViewportAsset={mesh:StepViewportDescriptor;bytes:Buffer};
export type ComponentViewportAsset={mesh:ViewportGeometry&{format:"indexed-components-v1";indexBytes:2|4};bytes:Buffer};
export type StepViewportIdentity={sha256:string;runtimeSha256:string};

export function compressIndexedViewport(asset:StepViewportAsset|ComponentViewportAsset){
  // Adjacent triangle indices are often close. Store differences on the wire
  // while keeping the original bytes and their digest for paging and rendering.
  const delta=Buffer.from(asset.bytes),wire=new DataView(delta.buffer,delta.byteOffset,delta.length);
  const width="indexBytes" in asset.mesh?asset.mesh.indexBytes:2;
  let previous=0;
  for(let offset=asset.mesh.vertexCount*12;offset<delta.length;offset+=width){
    const index=width===4?wire.getUint32(offset,true):wire.getUint16(offset,true);
    if(width===4)wire.setUint32(offset,index-previous,true);
    else wire.setUint16(offset,index-previous,true);
    previous=index;
  }
  try{
    const compressed=gzipSync(delta,{level:1,maxOutputLength:STEP_VIEWPORT_COMPRESSED_BYTES});
    if(compressed.length<asset.bytes.length)
      return {encoding:STEP_VIEWPORT_DELTA_ENCODING,sizeBytes:compressed.length,data:compressed.toString("base64")};
  }catch(error){
    if((error as NodeJS.ErrnoException).code!=="ERR_BUFFER_TOO_LARGE")throw error;
  }
  return undefined;
}

function point(value:unknown):value is Point {
  return Array.isArray(value)&&value.length===3&&value.every(Number.isFinite);
}

function stepFaceRanges(value:unknown,triangles:number,remaining:number):value is Point[] {
  if(!Array.isArray(value)||value.length===0||value.length>remaining)return false;
  let lastFace=0,lastEnd=0;
  for(const entry of value){
    if(!point(entry)||!entry.every(Number.isSafeInteger))return false;
    const [face,start,end]=entry;
    if(face<=lastFace||start<lastEnd||end<=start||end>triangles)return false;
    lastFace=face;lastEnd=end;
  }
  return true;
}

/** Pack native display triangles. Body order and selectors come from the same STEP receipt. */
export function packStepViewport(native:{parts?:unknown},bodyIds:readonly string[],surfaceIds:readonly string[]=[]):StepViewportAsset|undefined {
  if(!Array.isArray(native.parts)||bodyIds.length>CAD_IMPORTED_STEP_MAX_BODIES||bodyIds.some((id,index)=>id!==`body-${index+1}`))return undefined;
  if(surfaceIds.length>CAD_IMPORTED_STEP_MAX_REFERENCE_SURFACES||surfaceIds.some((id,index)=>id!==`surface-${index+1}`))return undefined;
  const packed=packViewport(native.parts,[...bodyIds,...surfaceIds],maxVertices,maxTriangles,STEP_VIEWPORT_MAX_BYTES);
  if(packed){
    let remaining=STEP_VIEWPORT_FACE_RANGE_LIMIT,curvedRemaining=STEP_VIEWPORT_CURVED_RANGE_LIMIT,colorRemaining=STEP_VIEWPORT_COLOR_RANGE_LIMIT;
    for(const [index,group] of packed.geometry.groups.entries()){
      if(index>=bodyIds.length){group.referenceSurface=true;continue;}
      const ranges=native.parts[index]?.faceRanges;
      if(stepFaceRanges(ranges,group.indexCount/3,remaining)){group.faceRanges=ranges;remaining-=ranges.length;}
      const curved=native.parts[index]?.curvedFaceRanges;
      if(stepFaceRanges(curved,group.indexCount/3,curvedRemaining)){group.curvedFaceRanges=curved;curvedRemaining-=curved.length;}
      const {surfaceColor,colorRanges}=native.parts[index];
      if(stepSurfaceColor(surfaceColor))group.surfaceColor=surfaceColor;
      if(stepSurfaceColorRanges(colorRanges,group.indexCount/3,colorRemaining)){group.colorRanges=colorRanges;colorRemaining-=colorRanges.length;}
    }
    return {mesh:{format:"indexed-step-v1",...packed.geometry},bytes:packed.bytes};
  }
}

type StepBounds=[number,number,number,number,number,number];
function stepBounds(value:unknown):value is StepBounds {
  return Array.isArray(value)&&value.length===6&&value.every(Number.isFinite)&&value.slice(0,3).every((low,axis)=>low<=value[axis+3]);
}
function boundsCenter(bounds:StepBounds):Point {
  return [(bounds[0]+bounds[3])/2,(bounds[1]+bounds[4])/2,(bounds[2]+bounds[5])/2];
}

/** Reframe the pinned display mesh after OCCT verifies a rigid edit of the exact STEP. */
export function transformStepViewport(asset:StepViewportAsset,edit:Extract<CadImportedStepEdit,{operation:"move"|"rotate"}>,
  result:{bodyIds:readonly string[];surfaceIds:readonly string[];bounds:unknown;previousBounds:unknown}):StepViewportAsset|undefined {
  const {mesh}=asset,{bodyIds,surfaceIds,bounds,previousBounds}=result;
  const ids=[...bodyIds,...surfaceIds],selected=bodyIds.indexOf(edit.bodyId);
  if(selected<0||!stepBounds(bounds)||ids.length!==mesh.groups.length
    ||mesh.groups.some((group,i)=>group.id!==ids[i]||(group.referenceSurface===true)!==(i>=bodyIds.length)))return undefined;
  const center=boundsCenter(bounds);
  const centerMetres=mesh.groups[selected]!.centerMetres.slice() as Point;
  let rotation:{u:number;v:number;axis:number;cos:number;sin:number}|undefined;
  if(edit.operation==="move"){
    for(let i=0;i<3;i++)centerMetres[i]=centerMetres[i]!+edit.deltaMetres[i]!;
  }else{
    const pivot=edit.pivotMetres??(stepBounds(previousBounds)?boundsCenter(previousBounds):undefined);
    if(!pivot)return undefined;
    const axis="xyz".indexOf(edit.axis),u=(axis+1)%3,v=(axis+2)%3;
    const radians=edit.angleDegrees*Math.PI/180,cos=Math.cos(radians),sin=Math.sin(radians);
    const x=centerMetres[u]!-pivot[u]!,y=centerMetres[v]!-pivot[v]!;
    centerMetres[u]=centerMetres[u]!+(cos-1)*x-sin*y;
    centerMetres[v]=centerMetres[v]!+sin*x+(cos-1)*y;
    rotation={u,v,axis,cos,sin};
  }

  // A rigid display reuse does not read face topology from the new export.
  const physicalGroups=mesh.groups.map(({faceRanges:_sourceRanges,curvedFaceRanges:_curvedRanges,...group},i)=>({
    ...group,centerMetres:i===selected?centerMetres:group.centerMetres,
    radius:group.radius*mesh.radiusMetres,
  }));
  let radius=Math.hypot((bounds[3]-bounds[0])/2,(bounds[4]-bounds[1])/2,(bounds[5]-bounds[2])/2);
  for(const group of physicalGroups){
    radius=Math.max(radius,group.radius,...group.centerMetres.map((value,i)=>Math.abs(value-center[i]!)));
  }
  if(!Number.isFinite(radius)||radius<=0)return undefined;
  const scale=mesh.radiusMetres/radius;
  if(!Number.isFinite(scale)||scale<=0)return undefined;
  const verticesChanged=Boolean(rotation)||scale!==1;
  const bytes=verticesChanged?Buffer.from(asset.bytes):asset.bytes;
  const layout=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let offset=0;
  const groups=physicalGroups.map((group,i)=>{
    const end=offset+group.vertexCount*12;
    if(i===selected&&rotation){
      const {u,v,axis,cos,sin}=rotation;
      for(;offset<end;offset+=12){
        const up=offset+u*4,vp=offset+v*4,ap=offset+axis*4;
        const x=layout.getFloat32(up,true),y=layout.getFloat32(vp,true);
        layout.setFloat32(up,scale*(cos*x-sin*y),true);
        layout.setFloat32(vp,scale*(sin*x+cos*y),true);
        layout.setFloat32(ap,scale*layout.getFloat32(ap,true),true);
      }
    }else if(scale!==1){
      for(;offset<end;offset+=4)layout.setFloat32(offset,scale*layout.getFloat32(offset,true),true);
    }
    offset=end;
    return {...group,radius:group.radius/radius,center:group.centerMetres.map((value,axis)=>(value-center[axis]!)/radius) as Point};
  });
  const sha256=verticesChanged?createHash("sha256").update(bytes).digest("hex"):mesh.sha256;
  return {mesh:{...mesh,radiusMetres:radius,groups,sha256},bytes};
}

/** Native component triangles keep their authored parameter IDs through model edits. */
export function packComponentViewport(parts:unknown,componentIds:readonly string[],byteBudget:number):ComponentViewportAsset|undefined {
  if(!Array.isArray(parts)||parts.length!==componentIds.length||componentIds.length>CAD_ASSEMBLY_COMPONENT_LIMIT||new Set(componentIds).size!==componentIds.length)return undefined;
  const byNativeId=new Map(parts.map(part=>[part?.id,part]));
  const components=componentIds.map(id=> {
    const part=byNativeId.get(`${id}_0`);
    return part?{id,vertices:part.vertices,triangles:part.triangles}:null;
  });
  const packed=packViewport(components,componentIds,COMPONENT_VIEWPORT_MAX_VERTICES,COMPONENT_VIEWPORT_MAX_TRIANGLES,Math.min(byteBudget,COMPONENT_VIEWPORT_MAX_BYTES));
  if(packed){
    for(const group of packed.geometry.groups){
      const color=byNativeId.get(`${group.id}_0`)?.surfaceColor;
      if(stepSurfaceColor(color))group.surfaceColor=color;
    }
    return {mesh:{format:"indexed-components-v1",indexBytes:packed.indexBytes,...packed.geometry},bytes:packed.bytes};
  }
}

function packViewport(nativeParts:unknown[],ids:readonly string[],vertexLimit:number,triangleLimit:number,byteLimit:number):
  {geometry:ViewportGeometry;bytes:Buffer;indexBytes:2|4}|undefined {
  if(!ids.length||nativeParts.length!==ids.length||byteLimit<=0)return undefined;
  const modelLow:Point=[Infinity,Infinity,Infinity],modelHigh:Point=[-Infinity,-Infinity,-Infinity];
  const parts:SolidPart[]=[];
  let vertexCount=0,triangleCount=0;
  for(const [index,value] of nativeParts.entries()){
    const part=value as {id?:unknown;vertices?:unknown;triangles?:unknown}|null;
    if(!part||part.id!==ids[index]||!Array.isArray(part.vertices)||!part.vertices.length
        ||!Array.isArray(part.triangles)||!part.triangles.length)return undefined;
    const partVertices=part.vertices.length;
    vertexCount+=partVertices;triangleCount+=part.triangles.length;
    if(vertexCount>vertexLimit||triangleCount>triangleLimit||vertexCount*12+triangleCount*3*(vertexCount>65536?4:2)>byteLimit)return undefined;
    const low:Point=[Infinity,Infinity,Infinity],high:Point=[-Infinity,-Infinity,-Infinity];
    for(const vertex of part.vertices){
      if(!point(vertex))return undefined;
      for(let axis=0;axis<3;axis++){
        low[axis]=Math.min(low[axis]!,vertex[axis]!);
        high[axis]=Math.max(high[axis]!,vertex[axis]!);
      }
    }
    for(const face of part.triangles){
      if(!point(face)||face.some(value=>!Number.isSafeInteger(value)||value<0||value>=partVertices))return undefined;
    }
    const center:Point=[0,0,0],half:Point=[0,0,0];
    for(let axis=0;axis<3;axis++){
      modelLow[axis]=Math.min(modelLow[axis]!,low[axis]!);modelHigh[axis]=Math.max(modelHigh[axis]!,high[axis]!);
      half[axis]=(high[axis]!-low[axis]!)*0.5;
      center[axis]=low[axis]!+half[axis]!;
    }
    const radius=Math.hypot(...half);
    if(!Number.isFinite(radius)||radius<=0)return undefined;
    parts.push({id:ids[index]!,vertices:part.vertices,triangles:part.triangles,center,radius});
  }
  const half=modelHigh.map((value,index)=>(value-modelLow[index]!)*0.5);
  const radius=Math.hypot(...half);
  if(!Number.isFinite(radius)||radius<=0)return undefined;
  const center=modelLow.map((value,index)=>value+half[index]!);
  const indexBytes=vertexCount>65536?4:2;
  const bytes=Buffer.allocUnsafe(vertexCount*12+triangleCount*3*indexBytes);
  let positionOffset=0,indexOffset=vertexCount*12,firstVertex=0;
  const groups=parts.map(part=>{
    for(const vertex of part.vertices){
      for(let axis=0;axis<3;axis++)positionOffset=bytes.writeFloatLE((vertex[axis]!-part.center[axis]!)/radius,positionOffset);
    }
    for(const face of part.triangles){
      for(const index of face)indexOffset=indexBytes===2
        ? bytes.writeUInt16LE(firstVertex+index,indexOffset)
        : bytes.writeUInt32LE(firstVertex+index,indexOffset);
    }
    firstVertex+=part.vertices.length;
    return {id:part.id,indexCount:part.triangles.length*3,vertexCount:part.vertices.length,
      center:part.center.map((value,index)=>(value-center[index]!)/radius) as Point,
      centerMetres:part.center,radius:part.radius/radius};
  });
  return {geometry:{sha256:createHash("sha256").update(bytes).digest("hex"),sizeBytes:bytes.length,
    vertexCount,radiusMetres:radius,groups},bytes,indexBytes};
}

/** Reuse the verified display triangles for the static preview, centred in metres. */
export function stepViewportRasterMesh({mesh,bytes}:StepViewportAsset) {
  let positionOffset=0,indexOffset=mesh.vertexCount*12,firstVertex=0;
  const parts=mesh.groups.map(group=>{
    const vertices=Array.from({length:group.vertexCount},()=>group.center.map(center=>{
      const value=(bytes.readFloatLE(positionOffset)+center)*mesh.radiusMetres;
      positionOffset+=4;
      return value;
    }));
    const triangles=Array.from({length:group.indexCount/3},()=>[0,1,2].map(()=>{
      const value=bytes.readUInt16LE(indexOffset)-firstVertex;
      indexOffset+=2;
      return value;
    }));
    firstVertex+=group.vertexCount;
    return {vertices,triangles,referenceSurface:group.referenceSurface,surfaceColor:group.surfaceColor,colorRanges:group.colorRanges};
  });
  return {units:"m",axis:"Z_UP",parts};
}

export function createStepViewportCache<Preview=never>(now=Date.now){
  const entries=new Map<string,{asset:StepViewportAsset;runtimeSha256:string;expiresAt:number;preview?:Preview}>();
  let bytes=0;
  function remove(key:string){
    const entry=entries.get(key);
    if(entry){bytes-=entry.asset.bytes.length;entries.delete(key);}
  }
  function peek(key:string){
    const entry=entries.get(key);
    if(entry&&entry.expiresAt<=now()){remove(key);return undefined;}
    return entry;
  }
  return {
    remember(key:string,asset:StepViewportAsset,runtimeSha256:string,expiresAt:number,preview?:Preview){
      const time=now();
      for(const [id,entry] of entries)if(entry.expiresAt<=time)remove(id);
      remove(key);
      while(entries.size>=40||bytes+asset.bytes.length>16*1024*1024){
        const first=entries.keys().next();if(first.done)return;
        remove(first.value);
      }
      entries.set(key,{asset,runtimeSha256,expiresAt,preview});bytes+=asset.bytes.length;
    },
    peek,
    read(key:string,runtimeSha256:string){
      const entry=peek(key);
      return entry?.runtimeSha256===runtimeSha256?entry.asset:undefined;
    }
  };
}

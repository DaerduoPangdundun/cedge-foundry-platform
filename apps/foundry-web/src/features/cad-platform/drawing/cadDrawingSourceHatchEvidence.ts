import type {CadRegionLoop} from '#shared/cad-region';
import {cadReadDrawingSourceHatchEdgeLoops, type CadDrawingSourceHatchReconstruction} from './cadDrawingSourceHatchEdgeLoops';

export type CadDrawingSourceHatchGeometry={
 readonly loops:readonly CadRegionLoop[];
 readonly sourceCoordinateTranslation?:readonly[number,number];
 readonly sourceReconstruction?:Readonly<CadDrawingSourceHatchReconstruction>;
 readonly hatchStyle:0|1|2;
 readonly elevationOcs:readonly[number,number,number];
 readonly extrusion:readonly[number,number,number];
 readonly sourcePattern:Readonly<{name:string;solid:boolean}>;
};
export type CadDrawingSourceHatchEvidence=CadDrawingSourceHatchGeometry&{
 readonly handle:string;readonly entityId:string;readonly layer:string;
 readonly scaleToMetres:number;readonly unitSource:string;readonly quantityIds:readonly string[];
};
type Unsupported={readonly reason:'unsupported-geometry';readonly message:string};
const unsupported=(message:string):Unsupported=>Object.freeze({reason:'unsupported-geometry',message});
function fail(message:string):never{throw Error(`Invalid exact source HATCH evidence: ${message}`);}
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))return fail('expected an object');return value as Record<string,unknown>;}
function number(value:unknown):number{if(typeof value!=='number'||!Number.isFinite(value))return fail('expected a finite source parameter');return value;}
function point3(value:unknown):readonly[number,number,number]{if(!Array.isArray(value)||value.length!==3||![0,1,2].every(i=>Object.hasOwn(value,i)))return fail('expected an XYZ source position');return Object.freeze([number(value[0]),number(value[1]),number(value[2])]);}

/** Inventory completeness and source parameter coverage are independent of
 * planar topology. Region admission checks the latter after placement. */
export function cadReadDrawingSourceHatchGeometry(geometryJson:unknown):CadDrawingSourceHatchGeometry|Unsupported {
 let raw:unknown;
 try{raw=typeof geometryJson==='string'?JSON.parse(geometryJson):undefined;}catch{return fail('malformed geometry JSON');}
 const g=object(raw);if(g.type!=='HATCH')return fail('HATCH geometry type mismatch');
 const original=Object.hasOwn(g,'sourceBoundaryPaths'),prefix=original?'sourceBoundary':'boundary';
 const paths=original?g.sourceBoundaryPaths:g.boundaryPaths;
 const count=g[`${prefix}PathCount`],complete=g[`${prefix}PathsComplete`],basis=g[`${prefix}PathCountBasis`];
 if(!Number.isSafeInteger(count)||Number(count)<1||complete!==true||!['decoded_original_dwg_inventory',...(original?[]:['dxf_group_91'])].includes(String(basis)))return unsupported('Complete native source boundary inventory is unavailable.');
 if(!Array.isArray(paths)||paths.length!==count||paths.length>50000)return fail('native boundary inventory does not match its source paths');
 if(g.hatchStyle!==0&&g.hatchStyle!==1&&g.hatchStyle!==2)return fail('invalid HATCH style');
 if(typeof g.patternName!=='string'||!g.patternName.trim()||g.patternName.length>128||/[\u0000-\u001f\u007f]/u.test(g.patternName)||(g.solidFill!==0&&g.solidFill!==1))return fail('invalid source pattern metadata');
 const elevationOcs=point3(g.elevationOcs),extrusion=point3(g.extrusion);
 if(elevationOcs[0]!==0||elevationOcs[1]!==0)return unsupported('Nonzero source HATCH elevation XY requires native placement semantics.');
 let total=0;
 for(let index=0;index<paths.length;index++){
  if(!Object.hasOwn(paths,index))return fail('sparse source boundary inventory');
  const path=object(paths[index]);
  if(path.sourcePathIndex!==index||path.sourceEdgeGeometryVersion!=='cad.hatch-source-edges.v1'||path.sourceEdgesComplete!==true)return unsupported('Original boundary parameter coverage is incomplete.');
  if(path.parameterBasis!==(original?'original_dwg_catalog':basis==='decoded_original_dwg_inventory'?'original_dwg_catalog':'retained_dxf_boundary'))return fail('source boundary parameter basis mismatch');
  if(path.sourceEdgeCountBasis!==(path.parameterBasis==='original_dwg_catalog'?'decoded_original_dwg_inventory':'retained_dxf_inventory'))return fail('source edge inventory basis mismatch');
  if(path.source!=='polyline'){
   if(path.source!=='edges'||!Number.isSafeInteger(path.sourceEdgeCount)||Number(path.sourceEdgeCount)<1)return unsupported('Complete source edge inventory is unavailable.');
   if((total+=Number(path.sourceEdgeCount))>100000)return fail('source HATCH edge budget exceeded');
   continue;
  }
  if(path.sourceClosed!==true)return unsupported('An open source HATCH polyline cannot form a region loop.');
  if(!Array.isArray(path.sourcePoints)||path.sourcePoints.length<2||!Array.isArray(path.sourceBulges)||path.sourceBulges.length!==path.sourcePoints.length||path.sourceVertexCount!==path.sourcePoints.length||path.sourceEdgeCount!==path.sourcePoints.length)return fail('source polyline parameter inventory mismatch');
  if((total+=path.sourcePoints.length)>100000)return fail('source HATCH vertex budget exceeded');
 }
 if(paths.some(value=>object(value).source==='edges')){
  const result=cadReadDrawingSourceHatchEdgeLoops(paths.map(object));
  if('reason'in result)return result;
  return Object.freeze({...result,hatchStyle:g.hatchStyle,elevationOcs,extrusion,sourcePattern:Object.freeze({name:g.patternName,solid:g.solidFill===1})});
 }
 const loops=paths.map((value,index)=>{
  const path=object(value);
  const points=Object.freeze(Array.from(path.sourcePoints as unknown[],value=>{if(!Array.isArray(value)||value.length!==2||![0,1].every(i=>Object.hasOwn(value,i)))return fail('invalid original source point');return Object.freeze([number(value[0]),number(value[1])]) as readonly[number,number];}));
  const bulges=Object.freeze(Array.from(path.sourceBulges as unknown[],number));
  return Object.freeze({id:`source-loop-${index}`,points,bulges});
 });
 return Object.freeze({loops:Object.freeze(loops),hatchStyle:g.hatchStyle,elevationOcs,extrusion,sourcePattern:Object.freeze({name:g.patternName,solid:g.solidFill===1})});
}

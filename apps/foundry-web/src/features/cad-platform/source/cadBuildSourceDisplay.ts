import type {AdmittedSourceOpacity} from '../../../shared/cad-preview/cadSourceOpacityMetadata';
import {admitSourceMeshOpacity,getAdmittedMeshOpacity,type AdmittedMeshOpacityProof} from './cadSourceMeshOpacity';
import type {CadSourceOpacityProofSummary} from './cadSourceOpacityTransport';
import {triangleHasArea,cadValidateSourceMeshPrecision} from './cadSourceMeshPrecision';
import {cadMaterializeSourceMesh} from './cadMaterializeSourceMesh';
import {cadValidateViewportBufferMeshes} from '../viewport/cadViewportBufferValidation';
import type {CadPreviewArtifact} from '../../../shared/cad-preview/contracts';
import {cadWalkPlacedSpatialScene,type CadPlacedSpatialEntity} from '../../../shared/cad-preview/CadSpatialScene';
import type {CadViewportModel,CadViewportLineSegments,CadViewportPointSet,CadViewportBufferMesh} from '../viewport/cadViewportDisplayModel';
import type {CadModelMesh} from '../modeling/cadModelingContracts';
import {cadValidateViewportLines} from '../viewport/cadViewportLines';
import {cadValidateViewportPoints} from '../viewport/cadViewportPointValidation';
import type {CadSourceDisplayBinding,CadSourceDisplaySummary} from './cadSourceDisplayContracts';
import {cadPlanSourceCurve,CAD_SOURCE_CURVE_CHORD_TOLERANCE_METRES} from './cadSourceCurveDisplay';
import {cadPlanSourceRing,type CadSourceRingTopology} from './cadSourceRingDisplay';
import {cadValidateSourceRingDisplay} from './cadSourceRingTopology';
import {cadPlanSourcePlanarDisplay} from './cadSourcePlanarDisplay';
import {CAD_SOURCE_DISPLAY_BUFFER_BYTES} from './cadSourceDisplayBudget';
import {cadAdmitSourceDisplayScene} from './cadAdmitSourceDisplayScene';
import {cadSourceDisplayId} from './cadSourceDisplayIdentity';
import type {CadSourceDisplayResidency} from './cadSourceMeshPageContracts';

export {CAD_SOURCE_DISPLAY_BUFFER_BYTES} from './cadSourceDisplayBudget';
type XYZ=[number,number,number];
export interface CadSourceDisplayEntity {handle:string;entityType:string;sourceInstanceKey:string;primitivePath:readonly number[]}
export interface CadSourceDisplayResult {
 readonly model:CadViewportModel|null;
 readonly summary:CadSourceDisplaySummary;
 readonly entities:ReadonlyMap<string,CadSourceDisplayEntity>;
 /** Display translation only. Native placements are not recomposed and source bytes stay untouched. */
 readonly originMetres:readonly [number,number,number];
 /** Explicit resident subset metadata. Native/source completeness is separate. */
 readonly residency?:CadSourceDisplayResidency;
 /** Evidence-bound source appearance; ordinary neutral results never carry this field. */
 readonly sourceOpacity?:CadSourceOpacityProofSummary;
}
interface Staged {leaf:CadPlacedSpatialEntity;coords:readonly number[];triangles?:readonly number[];endpoints?:number[];filledFace?:true;point?:true;sampledCurve?:true;sampledRing?:CadSourceRingTopology}

/** Build locally, then return once the entire existing traversal and buffer validation succeeds.
 * Consumers must first decode/verify the exact admitted artifact and retain its auth lifetime.
 * G3 C/A uses bounded analytic display sampling; no native BREP producer or
 * professional solid/quantity data is invented here.
 */
export function cadBuildSourceDisplay(scene:unknown,preview:CadPreviewArtifact,binding:CadSourceDisplayBinding,options?:{meshOutput?:'tuples'|'buffers';sourceOpacity?:{metadata:AdmittedSourceOpacity;modelContainerName:string;projectCatalogSha256?:string}}):CadSourceDisplayResult{
 cadAdmitSourceDisplayScene(scene,preview,binding,options?.sourceOpacity?.metadata,options?.sourceOpacity?.projectCatalogSha256);
 if(options?.sourceOpacity&&options.meshOutput!=='buffers')throw Error('Source opacity requires the typed surface display path.');
 const staged:Staged[]=[],unsupportedTags:Record<string,number>={},entities=new Map<string,CadSourceDisplayEntity>();
 let representedLeaves=0,unsupportedLeaves=0,hiddenLeaves=0,bytes=0,sampledCurveLeaves=0,sampledSurfaceLeaves=0;
 let precisionOmittedSegments=0;
 const reserve=(count:number)=>{bytes+=count;if(!Number.isSafeInteger(bytes)||bytes>CAD_SOURCE_DISPLAY_BUFFER_BYTES)throw Error('The 3D source display exceeds its buffer budget.');};
 cadWalkPlacedSpatialScene(scene,leaf=>{
  const p=leaf.entity[4],tag=p[0];
  const ring=tag==='G3'?cadPlanSourceRing(p,binding.scaleToMetres,leaf.createPlaneWriter):null;
  if(ring){
   reserve(ring.bufferBytes);
   const {coords,triangles,topology}=ring.materialize();
   staged.push({leaf,coords,triangles,sampledRing:topology});representedLeaves++;sampledSurfaceLeaves++;return;
  }
  const curve=tag==='G3'?cadPlanSourceCurve(p,binding.scaleToMetres,leaf.createPlaneWriter):null;
  if(curve){
   if(curve.segments===0){hiddenLeaves++;return;}
   reserve(curve.segments*24);
   const coords=curve.coordinates(),endpoints:number[]=[];
   for(let i=0;i<curve.segments;i++)endpoints.push(i,i+1);
   staged.push({leaf,coords,endpoints,sampledCurve:true});representedLeaves++;sampledCurveLeaves++;return;
  }
  const planar=tag==='G3'?cadPlanSourcePlanarDisplay(p,CAD_SOURCE_DISPLAY_BUFFER_BYTES-bytes,leaf.createPlaneWriter):null;
  if(planar){
   if(planar.kind==='point'){reserve(planar.bufferBytes);staged.push({leaf,coords:planar.materialize().coords,point:true});representedLeaves++;return;}
   if(planar.segments===0){hiddenLeaves++;return;}
   reserve(planar.bufferBytes);staged.push({leaf,...planar.materialize()});representedLeaves++;return;
  }
  if(tag==='D3'){reserve(12);staged.push({leaf,coords:p.slice(1) as number[],point:true});representedLeaves++;return;}
  if(tag==='F3'&&p[1].length===9){
   const c=p[1];
   if(!triangleHasArea(c[0],c[1],c[2],c[3],c[4],c[5],c[6],c[7],c[8]))throw Error('A source filled triangle has zero display area.');
   reserve(48);staged.push({leaf,coords:p[1],triangles:[0,1,2],filledFace:true});representedLeaves++;return;
  }
  if(tag==='M3'&&p[2].length){reserve(p[1].length*4+p[2].length*4);staged.push({leaf,coords:p[1],triangles:p[2]});representedLeaves++;return;}
  if(tag==='L3'||tag==='S3'||tag==='P3'){
   const coords=tag==='L3'?p.slice(1) as number[]:p[1],count=coords.length/3,endpoints:number[]=[];
   const pair=(a:number,b:number)=>{if([0,1,2].every(axis=>coords[a*3+axis]===coords[b*3+axis]))return;reserve(24);endpoints.push(a,b);};
   if(tag==='P3'){for(let i=1;i<count;i++)pair(i-1,i);if(p[2])pair(count-1,0);}
   else for(let i=0;i+1<count;i+=2)pair(i,i+1);
   if(!endpoints.length){hiddenLeaves++;return;}
   staged.push({leaf,coords,endpoints});representedLeaves++;return;
  }
  unsupportedLeaves++;unsupportedTags[tag]=(unsupportedTags[tag]??0)+1;
 },{planarWriters:true,beforeProjectPrimitive:p=>{
  // Admission only: the existing M3 visitor remains the sole reservation.
  // Do not estimate P/S from input length: source zero edges may legitimately vanish.
  if(p[0]==='M3'&&Array.isArray(p[1])&&Array.isArray(p[2])&&p[2].length>0){
   const required=p[1].length*4+p[2].length*4;
   if(!Number.isSafeInteger(required)||required>CAD_SOURCE_DISPLAY_BUFFER_BYTES-bytes)throw Error('The 3D source display exceeds its buffer budget.');
  }
 }});
 const first=staged[0],firstIndex=first?.endpoints?.[0]??0;
 const originSource:XYZ=first?[first.coords[firstIndex*3],first.coords[firstIndex*3+1],first.coords[firstIndex*3+2]]:[0,0,0];
 const originMetres=originSource.map(value=>value*binding.scaleToMetres) as XYZ;
 if(!originMetres.every(Number.isFinite))throw Error('The source display origin exceeds supported coordinates.');
 const buffers:CadViewportBufferMesh[]=[],meshes:CadModelMesh[]=[],lines:CadViewportLineSegments[]=[],points:CadViewportPointSet[]=[],bounds:[number,number,number,number,number,number]=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
 const vertex=(coords:readonly number[],index:number):XYZ=>{
  const result=originSource.map((origin,axis)=>(coords[index*3+axis]-origin)*binding.scaleToMetres) as XYZ;
  if(!result.every(value=>Number.isFinite(value)&&Number.isFinite(Math.fround(value))))throw Error('The 3D source coordinates exceed supported precision.');
  return result;
 };
 const includeBounds=(point:XYZ)=>{
  point.forEach((value,axis)=>{bounds[axis]=Math.min(bounds[axis],value);bounds[axis+3]=Math.max(bounds[axis+3],value);});
 };
 const stagedIds=new Set<string>();
 for(const part of staged){
  const id=cadSourceDisplayId(binding.sourceSha256,part.leaf.primitiveKey);
  if(stagedIds.has(id))throw Error('Conflicting source primitive identity.');
  stagedIds.add(id);
  entities.set(id,{handle:part.leaf.entity[0],entityType:part.leaf.entity[1],sourceInstanceKey:part.leaf.sourceInstanceKey,primitivePath:part.leaf.primitivePath});
  if(part.point){const point=vertex(part.coords,0);includeBounds(point);points.push({id,vertices:[point]});}
  else if(part.triangles){
   if(options?.meshOutput==='buffers'){
    buffers.push(cadMaterializeSourceMesh(id,part.coords,part.triangles,originSource,binding.scaleToMetres,bounds,{filledFace:part.filledFace,ring:part.sampledRing}));continue;
   }
   const vertices=Array.from({length:part.coords.length/3},(_,index)=>vertex(part.coords,index)),triangles:XYZ[]=[];
   for(let i=0;i<part.triangles.length;i+=3)triangles.push([part.triangles[i],part.triangles[i+1],part.triangles[i+2]]);
   if(part.sampledRing){
    const center=part.sampledRing.center.map((value,axis)=>(value-originSource[axis])*binding.scaleToMetres) as XYZ;
    cadValidateSourceRingDisplay(part.coords,vertices,part.sampledRing,center,part.triangles);
   }
   cadValidateSourceMeshPrecision(part.coords,part.triangles,(index,axis)=>vertices[index][axis],part.filledFace);
   vertices.forEach(includeBounds);
   meshes.push({id,vertices,triangles});
  }else{
   const vertices:XYZ[]=[];
   for(let index=0;index<part.endpoints!.length;index+=2){
    const startIndex=part.endpoints![index],endIndex=part.endpoints![index+1];
    const start=vertex(part.coords,startIndex);
    const end=vertex(part.coords,endIndex);
    if(start.every((value,axis)=>Math.fround(value)===Math.fround(end[axis]))){
     const sourceEndpoints=[...part.coords.slice(startIndex*3,startIndex*3+3),...part.coords.slice(endIndex*3,endIndex*3+3)];
     const magnitude=Math.max(1,...start.map(Math.abs),...end.map(Math.abs),...originMetres.map(Math.abs),
      ...sourceEndpoints.map(value=>Math.abs(value*binding.scaleToMetres)));
     // Include localization subtraction inputs, while retaining the absolute 1 nm cap.
     const residualLimit=Math.min(1e-9,32*Number.EPSILON*magnitude);
     if(Math.hypot(end[0]-start[0],end[1]-start[1],end[2]-start[2])>residualLimit)
      throw Error('A source line exceeds display precision.');
     precisionOmittedSegments++;
     continue;
    }
    vertices.push(start,end);
    includeBounds(start);includeBounds(end);
   }
   if(!vertices.length){
    entities.delete(id);representedLeaves--;hiddenLeaves++;
    if(part.sampledCurve)sampledCurveLeaves--;
    continue;
   }
   lines.push({id,vertices});
  }
 }
 const model:CadViewportModel|null=meshes.length+buffers.length+lines.length+points.length>0?{parts:meshes,componentMeshes:meshes,...(buffers.length?{bufferMeshes:buffers}:{}),lineSegments:lines,...(points.length?{pointSets:points}:{}),geometry:{boundsMetres:bounds}}:null;
 if(model){cadValidateViewportBufferMeshes(model);cadValidateViewportLines(model);cadValidateViewportPoints(model);}
 const result:CadSourceDisplayResult={model,entities,originMetres,summary:{styleMode:'neutral',representedLeaves,unsupportedLeaves,hiddenLeaves,unsupportedTags,meshes:meshes.length+buffers.length,lineParts:lines.length,...(points.length?{pointParts:points.length}:{}),...(sampledCurveLeaves?{sampledCurveLeaves,curveChordToleranceMetres:CAD_SOURCE_CURVE_CHORD_TOLERANCE_METRES}:{}),...(sampledSurfaceLeaves?{sampledSurfaceLeaves,surfaceBoundaryChordToleranceMetres:CAD_SOURCE_CURVE_CHORD_TOLERANCE_METRES}:{}),...(precisionOmittedSegments?{precisionOmittedSegments}:{}),partial:preview.kind==='cad_partial_scene'||unsupportedLeaves>0||precisionOmittedSegments>0}};
 if(!options?.sourceOpacity)return result;
 const {metadata,modelContainerName}=options.sourceOpacity;
 const owner=admitSourceMeshOpacity(scene,result,metadata,{modelContainerName,sourceSha256:binding.sourceSha256,catalogSha256:metadata.catalogSha256});
 const proofs:AdmittedMeshOpacityProof[]=[];const painted=result.model?.bufferMeshes?.map(mesh=>{const proof=getAdmittedMeshOpacity(owner,mesh.id);if(!proof)return mesh;proofs.push(proof);return {...mesh,surfaceOpacity:proof.opacity.value};})??[];
 const sourceOpacity:CadSourceOpacityProofSummary=Object.freeze({schemaVersion:'cad-source-opacity-proof.v1',capabilities:metadata.capabilities,sourceSha256:metadata.sourceSha256,catalogSha256:metadata.catalogSha256,proofIndexSha256:metadata.proofIndexSha256,meshBindings:Object.freeze(proofs)});
 return {...result,model:result.model?{...result.model,bufferMeshes:painted}:null,sourceOpacity};
}

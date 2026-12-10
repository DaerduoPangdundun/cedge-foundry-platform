import {cadWalkPlacedSpatialScene,type CadDeferredSpatialMesh} from '../../../shared/cad-preview/CadSpatialScene';
import type {CadPreviewArtifact} from '../../../shared/cad-preview/contracts';
import type {CadSourceDisplayBinding} from './cadSourceDisplayContracts';
import type {CadSourceDisplayResult,CadSourceDisplayEntity} from './cadBuildSourceDisplay';
import type {CadViewportBufferMesh} from '../viewport/cadViewportDisplayModel';
import {cadValidateViewportBufferMeshes} from '../viewport/cadViewportBufferValidation';
import {cadMaterializeSourceMesh,type CadSourceMutableBounds} from './cadMaterializeSourceMesh';
import {cadAdmitSourceDisplayScene} from './cadAdmitSourceDisplayScene';
import {cadSourceDisplayId} from './cadSourceDisplayIdentity';
import {CAD_SOURCE_DISPLAY_BUFFER_BYTES} from './cadSourceDisplayBudget';
import {CAD_SOURCE_MAX_PAGED_MESHES,CAD_SOURCE_MESH_PAGES_VERSION,cadSourceMeshCatalogId,cadSourceMeshByteAccounting,type CadSourceMeshByteAccounting,type CadSourceMeshCatalogManifest} from './cadSourceMeshPageContracts';
export interface CadSourceMeshPages {readonly manifest:CadSourceMeshCatalogManifest;loadGroup(index:number):CadSourceDisplayResult}
const notEligible=Symbol('atomic source display required');
type Entry={mesh:CadDeferredSpatialMesh;id:string;bytes:number;accounting?:CadSourceMeshByteAccounting};
type Group={start:number;end:number;bytes:number};
const zeroAccounting=():CadSourceMeshByteAccounting=>({positionBytes:0,triangleIndexBytes:0,normalBytes:0,edgeIndexBytes:0,typedBufferBytes:0,positionIndexBytes:0});
const addAccounting=(a:CadSourceMeshByteAccounting,b:CadSourceMeshByteAccounting):CadSourceMeshByteAccounting=>({positionBytes:a.positionBytes+b.positionBytes,triangleIndexBytes:a.triangleIndexBytes+b.triangleIndexBytes,normalBytes:a.normalBytes+b.normalBytes,edgeIndexBytes:a.edgeIndexBytes+b.edgeIndexBytes,typedBufferBytes:a.typedBufferBytes+b.typedBufferBytes,positionIndexBytes:a.positionIndexBytes+b.positionIndexBytes});
const sameAccounting=(a:CadSourceMeshByteAccounting,b:CadSourceMeshByteAccounting)=>Object.keys(a).every(k=>a[k as keyof CadSourceMeshByteAccounting]===b[k as keyof CadSourceMeshByteAccounting]);
const emptyBounds=():CadSourceMutableBounds=>[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
/** Full-scene mesh-only eligibility and validation precede publication. Only
 * immutable source references and small placement factories survive preflight;
 * decoded scene memory and one-mesh transient projection/typed buffers remain. */
export function cadTryCreateSourceMeshPages(scene:unknown,preview:CadPreviewArtifact,binding:CadSourceDisplayBinding,positionIndexByteBudget=CAD_SOURCE_DISPLAY_BUFFER_BYTES):CadSourceMeshPages|null{
 cadAdmitSourceDisplayScene(scene,preview,binding);
 if(!Number.isSafeInteger(positionIndexByteBudget)||positionIndexByteBudget<=0||positionIndexByteBudget>CAD_SOURCE_DISPLAY_BUFFER_BYTES)throw Error('Invalid source mesh position/index byte budget.');
 const entries:Entry[]=[],ids=new Set<string>();let total=0;
 const sourceSha=binding.sourceSha256,scale=binding.scaleToMetres,catalogId=cadSourceMeshCatalogId(binding,positionIndexByteBudget),sourcePartial=preview.kind==='cad_partial_scene';
 try{
  cadWalkPlacedSpatialScene(scene,()=>{throw notEligible;},{beforeProjectPrimitive:p=>{if(p[0]!=='M3')throw notEligible;},onDeferredMesh:mesh=>{
   if(!mesh.triangles.length||entries.length>=CAD_SOURCE_MAX_PAGED_MESHES)throw notEligible;
   const bytes=mesh.coordinateCount*4+mesh.triangles.length*4,id=cadSourceDisplayId(sourceSha,mesh.primitiveKey);
   if(!Number.isSafeInteger(bytes)||!Number.isSafeInteger(total+bytes))throw Error('The source mesh catalog exceeds its count or byte budget.');
   if(ids.has(id))throw Error('Conflicting source primitive identity.');ids.add(id);entries.push({mesh,id,bytes});total+=bytes;
  }});
 }catch(error){if(error===notEligible)return null;throw error;}
 if(total<=positionIndexByteBudget)return null;
 const groups:Group[]=[];
 for(let i=0;i<entries.length;i++){
  const entry=entries[i];if(entry.bytes>positionIndexByteBudget)throw Error('The 3D source mesh exceeds its position/index byte budget.');
  let group=groups.at(-1);if(!group||group.bytes+entry.bytes>positionIndexByteBudget){group={start:i,end:i,bytes:0};groups.push(group);}group.end=i+1;group.bytes+=entry.bytes;
 }
 let firstCoordinates:number[]|undefined=entries[0].mesh.projectCoordinates();
 const originSource:[number,number,number]=[firstCoordinates[0],firstCoordinates[1],firstCoordinates[2]],originMetres=originSource.map(v=>v*scale) as [number,number,number],bounds=emptyBounds();
 if(!originMetres.every(Number.isFinite))throw Error('The source display origin exceeds supported coordinates.');
 const validateOne=(entry:Entry,coords:number[])=>{
  const mesh=cadMaterializeSourceMesh(entry.id,coords,entry.mesh.triangles,originSource,scale,bounds);
  cadValidateViewportBufferMeshes({parts:[],componentMeshes:[],bufferMeshes:[mesh],lineSegments:[],geometry:{boundsMetres:bounds}});
  entry.accounting=cadSourceMeshByteAccounting(mesh);
  if(entry.accounting.positionIndexBytes!==entry.bytes)throw Error('The source mesh accounting changed during preflight.');
 };
 for(let i=0;i<entries.length;i++){validateOne(entries[i],firstCoordinates??entries[i].mesh.projectCoordinates());firstCoordinates=undefined;}
 const descriptors=groups.map((g,index)=>{let accounting=zeroAccounting();for(let i=g.start;i<g.end;i++)accounting=addAccounting(accounting,entries[i].accounting!);return Object.freeze({index,meshCount:g.end-g.start,...accounting});});
 const totalTypedBufferBytes=descriptors.reduce((n,g)=>n+g.typedBufferBytes,0);if(!Number.isSafeInteger(totalTypedBufferBytes))throw Error('The source mesh catalog exceeds its count or byte budget.');
 const manifest:CadSourceMeshCatalogManifest=Object.freeze({version:CAD_SOURCE_MESH_PAGES_VERSION,id:catalogId,sourceSha256:sourceSha,payloadSha256:binding.payloadSha256,unitPolicySha256:binding.unitPolicySha256,positionIndexByteBudget,bufferAccounting:'per_occurrence_no_aliases',totalMeshes:entries.length,totalPositionIndexBytes:total,totalTypedBufferBytes,sourcePartial,originMetres:Object.freeze([...originMetres]) as readonly[number,number,number],boundsMetres:Object.freeze([...bounds]) as readonly[number,number,number,number,number,number],groups:Object.freeze(descriptors)});
 return {manifest,loadGroup(index){
  if(!Number.isSafeInteger(index)||index<0||index>=groups.length)throw Error('Invalid source mesh group index.');
  const group=groups[index],meshes:CadViewportBufferMesh[]=[],entities=new Map<string,CadSourceDisplayEntity>(),localBounds=emptyBounds();let actualAccounting=zeroAccounting();
  for(let i=group.start;i<group.end;i++){
   const entry=entries[i],mesh=entry.mesh,typed=cadMaterializeSourceMesh(entry.id,mesh.projectCoordinates(),mesh.triangles,originSource,scale,localBounds),actual=cadSourceMeshByteAccounting(typed);
   if(!entry.accounting||!sameAccounting(actual,entry.accounting))throw Error('The source mesh changed during group staging.');actualAccounting=addAccounting(actualAccounting,actual);meshes.push(typed);
   entities.set(entry.id,{handle:mesh.header[0],entityType:mesh.header[1],sourceInstanceKey:mesh.sourceInstanceKey,primitivePath:mesh.primitivePath});
  }
  if(!sameAccounting(actualAccounting,manifest.groups[index]))throw Error('The source mesh group accounting changed during staging.');
  const model={parts:[],componentMeshes:[],bufferMeshes:meshes,lineSegments:[],geometry:{boundsMetres:manifest.boundsMetres}};cadValidateViewportBufferMeshes(model);
  return {model,entities,originMetres:manifest.originMetres,summary:{styleMode:'neutral',representedLeaves:meshes.length,unsupportedLeaves:0,hiddenLeaves:0,unsupportedTags:{},meshes:meshes.length,lineParts:0,partial:sourcePartial||groups.length>1},residency:{catalogId:manifest.id,groupIndex:index,groupCount:groups.length,totalMeshes:entries.length,sourcePartial,positionIndexByteBudget}};
 }};
}

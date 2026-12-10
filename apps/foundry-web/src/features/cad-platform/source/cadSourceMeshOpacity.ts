/** Explicit opt-in source ownership adapter. No geometry rewrite, default loader or authorization changes. */
import {cadWalkPlacedSpatialScene,type CadSpatialScene,type CadDeferredSpatialMesh} from '../../../shared/cad-preview/CadSpatialScene';
import {cadSourceDisplayId} from './cadSourceDisplayIdentity';
import type {CadSourceDisplayResult} from './cadBuildSourceDisplay';
import {getAdmittedSourceOpacityRecords,type AdmittedSourceOpacity,type SourceOpacityRecord} from '../../../shared/cad-preview/cadSourceOpacityMetadata';
export interface TrustedSourceMeshOpacityContext{readonly modelContainerName:string;readonly sourceSha256:string;readonly catalogSha256:string}
export interface AdmittedMeshOpacityProof extends SourceOpacityRecord{
 readonly meshId:string;readonly sourceInstanceKey:string;readonly primitivePath:readonly number[];
 readonly sourceSha256:string;readonly catalogSha256:string;readonly proofIndexSha256:string;
}
declare const boundOpacity:unique symbol;
export interface AdmittedMeshOpacityBindings{readonly [boundOpacity]:true;readonly kind:'cad-source-mesh-opacity.v1';readonly sourceSha256:string;readonly catalogSha256:string;readonly proofIndexSha256:string;readonly meshCount:number}
const bindings=new WeakMap<object,ReadonlyMap<string,AdmittedMeshOpacityProof>>();
export function getAdmittedMeshOpacity(value:AdmittedMeshOpacityBindings,meshId:string):AdmittedMeshOpacityProof|undefined{const map=typeof value==='object'&&value!==null?bindings.get(value):undefined;if(!map)throw Error('Unadmitted source mesh opacity bindings.');return map.get(meshId);}
function fail(reason:string):never{throw Error('Source mesh opacity ownership rejected: '+reason);}
const ownerKey=(type:'layout'|'block',name:string,handle:string,entityType:string)=>JSON.stringify([type,name,handle,entityType]);
/** Requires the exact verified decoded scene and its ordinary typed builder result.
 * This proves owner/ID correspondence; it does not hash or re-admit arbitrary geometry. */
export function admitSourceMeshOpacity(scene:CadSpatialScene,result:CadSourceDisplayResult,metadata:AdmittedSourceOpacity,context:TrustedSourceMeshOpacityContext):AdmittedMeshOpacityBindings{
 const records=getAdmittedSourceOpacityRecords(metadata);
 const source=scene as CadSpatialScene&{sha256?:unknown;drawingId?:unknown};
 if(!context.modelContainerName||metadata.sourceSha256!==context.sourceSha256||metadata.catalogSha256!==context.catalogSha256||source.sha256!==context.sourceSha256||source.drawingId!=='cad-drawing:'+context.sourceSha256.slice(0,32))fail('foreign source/catalog or missing trusted layout');
 const rows=new Map<string,CadSpatialScene['model'][number]>();
 const containers=[{type:'layout' as const,name:context.modelContainerName,rows:scene.model},...scene.blocks.map(block=>({type:'block' as const,name:block[0],rows:block[3]}))];
 for(const container of containers)for(const row of container.rows){const key=ownerKey(container.type,container.name,row[0],row[1]);if(rows.has(key))fail('duplicate physical owner row');rows.set(key,row);}
 const byOwner=new Map<string,SourceOpacityRecord>();
 const resolvedLayer=(index:number)=>Number.isSafeInteger(index)&&index>=0&&index<scene.layers.length&&typeof scene.layers[index]==='string'&&scene.layers[index].length>0;
 for(const record of records){const key=ownerKey(record.containerType,record.containerName,record.handle,record.entityType),row=rows.get(key);if(!row)fail('foreign record owner');if(byOwner.has(key))fail('duplicate record owner');if(!resolvedLayer(row[2])||!Number.isInteger(row[3])||row[3]<1||row[3]>255)fail('unresolved source layer/color');byOwner.set(key,record);}
 const meshes=new Map<string,CadDeferredSpatialMesh>(),otherIds=new Set<string>();
 cadWalkPlacedSpatialScene(scene,leaf=>{otherIds.add(cadSourceDisplayId(context.sourceSha256,leaf.primitiveKey));}, {onDeferredMesh:mesh=>{const id=cadSourceDisplayId(context.sourceSha256,mesh.primitiveKey);if(meshes.has(id))fail('duplicate placed identity');meshes.set(id,mesh);}});
 const resultIds=new Set<string>(),matched=new Map<string,AdmittedMeshOpacityProof>(),consumed=new Set<string>();
 for(const mesh of result.model?.bufferMeshes??[]){if(resultIds.has(mesh.id))fail('duplicate result mesh identity');resultIds.add(mesh.id);const leaf=meshes.get(mesh.id);
  // Non-M3 ordinary builder meshes (e.g. explicit F3/R) receive no opacity here.
  if(!leaf){const row=result.entities.get(mesh.id);if(!row||!otherIds.has(mesh.id))fail('foreign result mesh identity');continue;}
  const entity=result.entities.get(mesh.id);if(!entity||entity.handle!==leaf.header[0]||entity.entityType!==leaf.header[1]||entity.sourceInstanceKey!==leaf.sourceInstanceKey||JSON.stringify(entity.primitivePath)!==JSON.stringify(leaf.primitivePath)||mesh.positions.length!==leaf.coordinateCount||mesh.indices.length!==leaf.triangles.length)fail('foreign result mesh identity');
  const type=leaf.ancestorInstances.length?'block':'layout',name=leaf.ancestorInstances.at(-1)?.blockName??context.modelContainerName,key=ownerKey(type,name,leaf.header[0],leaf.header[1]),record=byOwner.get(key);if(!record)continue;
  if(!leaf.triangles.length||!leaf.ancestorLayers.every(resolvedLayer))fail('unresolved M3 target/placement');
  const proof:AdmittedMeshOpacityProof=Object.freeze({...record,meshId:mesh.id,sourceInstanceKey:leaf.sourceInstanceKey,primitivePath:Object.freeze([...leaf.primitivePath]),sourceSha256:context.sourceSha256,catalogSha256:context.catalogSha256,proofIndexSha256:metadata.proofIndexSha256});matched.set(mesh.id,proof);consumed.add(key);
 }
 for(const key of byOwner.keys())if(!consumed.has(key))fail('record has no represented M3 target');
 // Every placed M3 for a target owner must be present, not just its first occurrence.
 for(const [id,leaf] of meshes){const type=leaf.ancestorInstances.length?'block':'layout',name=leaf.ancestorInstances.at(-1)?.blockName??context.modelContainerName;if(byOwner.has(ownerKey(type,name,leaf.header[0],leaf.header[1]))&&!matched.has(id))fail('missing targeted M3 occurrence');}
 const token=Object.freeze({kind:'cad-source-mesh-opacity.v1' as const,sourceSha256:context.sourceSha256,catalogSha256:context.catalogSha256,proofIndexSha256:metadata.proofIndexSha256,meshCount:matched.size}) as AdmittedMeshOpacityBindings;bindings.set(token,matched);return token;
}

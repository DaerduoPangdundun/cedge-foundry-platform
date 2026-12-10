import {cadCaptureViewportArrayIdentity} from '../viewport/cadViewportConstruction';
import type {CadSourceDisplayResult} from './cadBuildSourceDisplay';
import {admitSourceOpacity,SOURCE_OPACITY_CAPABILITY,type SourceOpacityContext} from '../../../shared/cad-preview/cadSourceOpacityMetadata';
import type {AdmittedMeshOpacityProof} from './cadSourceMeshOpacity';
/** Independent caller-pinned lookup context, never derived from a Worker reply. */
export interface CadSourceOpacityWorkerContext extends SourceOpacityContext {
 readonly modelContainerName:string;
 /** Project file-catalog pin. catalogSha256 retains the native object-catalog identity. */
 readonly projectCatalogSha256?:string;
}
/** Plain cross-realm evidence summary; contains no admission token or geometry. */
export interface CadSourceOpacityProofSummary{
 readonly schemaVersion:'cad-source-opacity-proof.v1';readonly capabilities:readonly string[];
 readonly sourceSha256:string;readonly catalogSha256:string;readonly proofIndexSha256:string;
 readonly meshBindings:readonly AdmittedMeshOpacityProof[];
}

import type {CadSourceDisplayBinding} from './cadSourceDisplayContracts';
import {CadSceneDecodeError} from '../../../shared/cad-preview/CadSceneArtifactContent';
import {cadSourceDisplayId} from './cadSourceDisplayIdentity';
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const digest=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const caps=(x:unknown)=>Array.isArray(x)&&x.length===1&&x[0]===SOURCE_OPACITY_CAPABILITY;
export const cadSourceOpacityError=()=>new CadSceneDecodeError('source_display','The source opacity display evidence is invalid or unavailable.');
/** UI shape only, never a proof-index hash check or authorization grant. */
export function cadIsSourceOpacityWorkerContext(value:unknown,binding?:CadSourceDisplayBinding):value is CadSourceOpacityWorkerContext{
 if(!object(value)||!caps(value.requestedCapabilities)||!digest(value.sourceSha256)||!digest(value.catalogSha256)||value.projectCatalogSha256!==undefined&&!digest(value.projectCatalogSha256)||!digest(value.expectedProofIndexSha256)||typeof value.modelContainerName!=='string'||!value.modelContainerName||!(value.trustedIndexBytes instanceof Uint8Array)||!value.trustedIndexBytes.byteLength||!(value.trustedIndexBytes.buffer instanceof ArrayBuffer)||(value.trustedIndexBytes.buffer as ArrayBuffer&{resizable?:boolean}).resizable===true)return false;
 try{new Uint8Array(value.trustedIndexBytes.buffer);}catch{return false;}
 return !binding||binding.sourceSha256===value.sourceSha256&&binding.catalogSha256===(value.projectCatalogSha256??value.catalogSha256);
}
export function cadSnapshotSourceOpacityWorkerContext(value:CadSourceOpacityWorkerContext,binding?:CadSourceDisplayBinding):CadSourceOpacityWorkerContext{
 if(!cadIsSourceOpacityWorkerContext(value,binding))throw cadSourceOpacityError();
 return Object.freeze({requestedCapabilities:Object.freeze([...value.requestedCapabilities]),sourceSha256:value.sourceSha256,catalogSha256:value.catalogSha256,
  ...(value.projectCatalogSha256===undefined?{}:{projectCatalogSha256:value.projectCatalogSha256}),expectedProofIndexSha256:value.expectedProofIndexSha256,modelContainerName:value.modelContainerName,trustedIndexBytes:new Uint8Array(value.trustedIndexBytes)});
}
/** Detect an unnegotiated presentation extension without accepting it. */
export function cadHasSourceOpacityFields(value:unknown):boolean{if(!object(value))return false;if(value.sourceOpacity!==undefined)return true;const model=value.model;if(!object(model))return false;return ['parts','componentMeshes','bufferMeshes','lineSegments','pointSets'].some(name=>Array.isArray(model[name])&&(model[name] as unknown[]).some(part=>object(part)&&part.surfaceOpacity!==undefined));}
/** Cross-realm scalar/ID/proof consistency, without rescanning coordinates. */
export function cadIsSourceOpacityResultShape(value:unknown,context?:CadSourceOpacityWorkerContext):boolean{
 if(!object(value))return false;const model=object(value.model)?value.model:undefined,meshes=model?.bufferMeshes??[];
 if(!Array.isArray(meshes))return false;
 for(const name of ['parts','componentMeshes','lineSegments','pointSets']){const parts=model?.[name]??[];if(!Array.isArray(parts)||parts.some(p=>object(p)&&p.surfaceOpacity!==undefined))return false;}
 if(context===undefined)return value.sourceOpacity===undefined&&meshes.every(p=>object(p)&&p.surfaceOpacity===undefined);
 if(!cadIsSourceOpacityWorkerContext(context)||value.residency!==undefined||!object(value.sourceOpacity))return false;
 const summary=value.sourceOpacity;
 if(summary.schemaVersion!=='cad-source-opacity-proof.v1'||!caps(summary.capabilities)||summary.sourceSha256!==context.sourceSha256||summary.catalogSha256!==context.catalogSha256||summary.proofIndexSha256!==context.expectedProofIndexSha256||!Array.isArray(summary.meshBindings)||!(value.entities instanceof Map))return false;
 const parts=new Map<string,Record<string,unknown>>();for(const part of meshes){if(!object(part)||typeof part.id!=='string'||parts.has(part.id))return false;parts.set(part.id,part);}
 const seen=new Set<string>();for(const proof of summary.meshBindings){
  if(!object(proof)||typeof proof.meshId!=='string'||seen.has(proof.meshId)||proof.sourceSha256!==context.sourceSha256||proof.catalogSha256!==context.catalogSha256||proof.proofIndexSha256!==context.expectedProofIndexSha256||typeof proof.sourceInstanceKey!=='string'||!proof.sourceInstanceKey||!Array.isArray(proof.primitivePath)||!proof.primitivePath.every(n=>Number.isSafeInteger(n)&&n>=0)||!object(proof.opacity))return false;
  if(proof.containerType==='layout'&&proof.containerName!==context.modelContainerName)return false;
  const part=parts.get(proof.meshId),row=value.entities.get(proof.meshId);
  const alphaByte=proof.opacity.alphaByte;
  if(typeof alphaByte!=='number'||!Number.isInteger(alphaByte)||alphaByte<0||alphaByte>255||proof.opacity.method!=='explicit_alpha'||proof.opacity.alphaType!==2||proof.opacity.alphaRaw!==0x02000000+alphaByte||proof.opacity.value!==alphaByte/255||part?.surfaceOpacity!==alphaByte/255)return false;
  if(!part||!object(row)||row.handle!==proof.handle||row.entityType!==proof.entityType||row.sourceInstanceKey!==proof.sourceInstanceKey||JSON.stringify(row.primitivePath)!==JSON.stringify(proof.primitivePath)||proof.meshId!==cadSourceDisplayId(context.sourceSha256,JSON.stringify([proof.sourceInstanceKey,proof.primitivePath])))return false;
  seen.add(proof.meshId);
 }
 return seen.size>0&&meshes.every(part=>object(part)&&(part.surfaceOpacity===undefined||typeof part.id==='string'&&seen.has(part.id)));
}
/** Verify plain returned records against the independently pinned index; the opaque
 * Worker token never crosses realms. Ownership was computed by the owned Worker. */
export async function cadValidateSourceOpacityResult(value:unknown,context:CadSourceOpacityWorkerContext):Promise<void>{
 if(!cadIsSourceOpacityResultShape(value,context))throw cadSourceOpacityError();
 const output=value as CadSourceDisplayResult,summary=output.sourceOpacity!,summarySnapshot=JSON.stringify(summary),model=output.model,meshes=model?.bufferMeshes,rootPin=cadCaptureViewportArrayIdentity(()=>[output.model?.bufferMeshes]),meshObjects=[...(meshes??[])],pins=meshObjects.map(mesh=>{const id=mesh.id,opacity=mesh.surfaceOpacity,arrays=cadCaptureViewportArrayIdentity(()=>[mesh.positions,mesh.indices,mesh.normals,mesh.edgeIndices],true);return()=>{if(mesh.id!==id||mesh.surfaceOpacity!==opacity)throw cadSourceOpacityError();arrays();};}),unique=new Map<string,unknown>();
 for(const proof of summary.meshBindings){const key=JSON.stringify([proof.containerType,proof.containerName,proof.handle,proof.entityType,proof.sourceObjectIndex]);const record={containerType:proof.containerType,containerName:proof.containerName,handle:proof.handle,entityType:proof.entityType,sourceObjectIndex:proof.sourceObjectIndex,sourceProofSha256:proof.sourceProofSha256,sourceIndexProofSha256:proof.sourceIndexProofSha256,opacity:proof.opacity};const previous=unique.get(key);if(previous&&JSON.stringify(previous)!==JSON.stringify(record))throw cadSourceOpacityError();unique.set(key,record);}
 try{await admitSourceOpacity({schemaVersion:'cad-scene-source-display.v1',requiredCapabilities:summary.capabilities,satisfiedCapabilities:summary.capabilities,sourceSha256:summary.sourceSha256,catalogSha256:summary.catalogSha256,proofIndexSha256:summary.proofIndexSha256,records:[...unique.values()]},context);if(output.model!==model||JSON.stringify(output.sourceOpacity)!==summarySnapshot||!cadIsSourceOpacityResultShape(output,context))throw cadSourceOpacityError();rootPin();for(let i=0;i<pins.length;i++){if(meshObjects[i]!==model?.bufferMeshes?.[i])throw cadSourceOpacityError();pins[i]();}}catch(error){throw new CadSceneDecodeError('source_display','The source opacity display evidence is invalid or unavailable.',{cause:error});}
}

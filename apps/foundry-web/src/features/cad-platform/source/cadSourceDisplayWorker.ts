import {cadHasSourceOpacityFields,cadSnapshotSourceOpacityWorkerContext,cadValidateSourceOpacityResult,cadSourceOpacityError,type CadSourceOpacityWorkerContext} from './cadSourceOpacityTransport';
import {cadFetchSourceOpacityContext} from './cadFetchSourceOpacityContext';
import type {CadPreviewArtifact} from '../../../shared/cad-preview/contracts';
import type {CadSourceDisplayBinding} from './cadSourceDisplayContracts';
import type {CadSourceDisplayResult} from './cadBuildSourceDisplay';
import type {CadSourceDisplaySession,CadSourceMeshCatalogManifest} from './cadSourceMeshPageContracts';
import {assertCadSourceMeshCatalog,assertCadSourceMeshPage} from './cadSourceMeshPageAdmission';
import {cadIsSourceDisplayResultEnvelope as resultShape} from './cadSourceDisplayEnvelope';
export type {CadSourceDisplaySession} from './cadSourceMeshPageContracts';
import {CAD_SOURCE_DISPLAY_BUFFER_TRANSPORT,CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES} from './cadSourceDisplayTransport';

const failure=()=>new Error('The 3D source display worker failed.');
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
export interface CadSourceOpacityRequest {
 readonly proofIndexSha256:string;
 readonly modelContainerName:string;
}
export interface CadSourceDisplayWorkerOptions {
 readonly workerFactory?:()=>Worker;
 readonly onSession?:(session:CadSourceDisplaySession)=>void;
 readonly positionIndexByteBudget?:number;
 readonly sourceOpacity?:CadSourceOpacityWorkerContext;
 readonly sourceOpacityRequest?:CadSourceOpacityRequest&{
  readonly isCurrentScope:()=>boolean;
 };
}
/** Isolated one-shot by default; catalog sessions require explicit onSession opt-in.
 * A session retains the decoded source only in its owned Worker until disposal. */
export function buildCadSourceDisplayInWorker(preview:CadPreviewArtifact,binding:CadSourceDisplayBinding,signal?:AbortSignal,workerFactoryOrOptions:(()=>Worker)|CadSourceDisplayWorkerOptions={}):Promise<CadSourceDisplayResult>{
 const options=typeof workerFactoryOrOptions==='function'?{workerFactory:workerFactoryOrOptions}:workerFactoryOrOptions;
 const workerFactory=options.workerFactory??(()=>new Worker(new URL('./cadSourceDisplay.worker.ts',import.meta.url),{type:'module'}));
 const paging=typeof options.onSession==='function',positionIndexByteBudget=options.positionIndexByteBudget??CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES;
 if(options.sourceOpacityRequest!==undefined){
  if(signal?.aborted)return Promise.reject(signal.reason);
  if(paging||options.sourceOpacity!==undefined)return Promise.reject(cadSourceOpacityError());
  let source:CadSourceDisplayBinding,artifact:CadPreviewArtifact;
  try{source=structuredClone(binding);artifact=structuredClone(preview);}catch{return Promise.reject(cadSourceOpacityError());}
  const request={...options.sourceOpacityRequest},fixedOptions={...options,sourceOpacityRequest:undefined};
  return cadFetchSourceOpacityContext(source,request.proofIndexSha256,{signal:signal??new AbortController().signal,
   modelContainerName:request.modelContainerName,isCurrentScope:request.isCurrentScope}).then(context=>{
    signal?.throwIfAborted();
    if(!request.isCurrentScope())throw cadSourceOpacityError();
    return buildCadSourceDisplayInWorker(artifact,source,signal,{...fixedOptions,sourceOpacity:context});
  });
 }
 return new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(signal.reason);return;}
  if(paging&&(!Number.isSafeInteger(positionIndexByteBudget)||positionIndexByteBudget<=0||positionIndexByteBudget>CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES)){reject(failure());return;}
  let sourceOpacity:CadSourceOpacityWorkerContext|undefined;
  try{if(options.sourceOpacity!==undefined){if(paging)throw cadSourceOpacityError();sourceOpacity=cadSnapshotSourceOpacityWorkerContext(options.sourceOpacity,binding);}}catch(error){reject(error);return;}
  let worker:Worker|undefined,closed=false,initialSettled=false,sequence=0,closedReason:unknown,validatingReply=false;
  let catalog:CadSourceMeshCatalogManifest|undefined,session:CadSourceDisplaySession|undefined;
  let pending:{seq:number;index:number;resolve:(result:CadSourceDisplayResult)=>void;reject:(error:unknown)=>void}|undefined;
  const cleanup=()=>{
   signal?.removeEventListener('abort',abort);
   if(worker){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;try{worker.terminate();}catch{/* Cleanup cannot replace the outcome. */}}
  };
  const stop=(error:unknown)=>{
   if(closed)return;closed=true;closedReason=error;cleanup();
   const previous=pending;pending=undefined;previous?.reject(error);
   if(!initialSettled){initialSettled=true;reject(error);}
  };
  const abort=()=>stop(signal?.reason);
  const requestGroup=(index:number):Promise<CadSourceDisplayResult>=>new Promise((pageResolve,pageReject)=>{
   if(closed){pageReject(closedReason);return;}
   if(!catalog||!Number.isSafeInteger(index)||index<0||index>=catalog.groups.length){pageReject(new RangeError('Invalid source display group index.'));return;}
   if(sequence===Number.MAX_SAFE_INTEGER){stop(failure());pageReject(failure());return;}
   pending?.reject(new DOMException('A newer source display group was requested.','AbortError'));
   const seq=++sequence;pending={seq,index,resolve:pageResolve,reject:pageReject};
   try{worker!.postMessage({type:'page',catalogId:catalog.id,seq,groupIndex:index});}catch{stop(failure());}
  });
  try{
   worker=workerFactory();signal?.addEventListener('abort',abort,{once:true});
   if(signal?.aborted){abort();return;}
   worker.onmessage=event=>{
    if(closed)return;
    if(validatingReply){stop(sourceOpacity?cadSourceOpacityError():failure());return;}
    try{
     const data:unknown=event.data;if(!record(data))throw failure();
     if(data.type==='result'){
      if(catalog||data.transport!==CAD_SOURCE_DISPLAY_BUFFER_TRANSPORT||!resultShape(data.result,sourceOpacity)||data.result.residency!==undefined)throw sourceOpacity||cadHasSourceOpacityFields(data.result)?cadSourceOpacityError():failure();
      if(sourceOpacity){
       validatingReply=true;const result=data.result;
       void cadValidateSourceOpacityResult(result,sourceOpacity).then(()=>{if(closed)return;if(signal?.aborted){abort();return;}closed=true;initialSettled=true;cleanup();resolve(result);},error=>{if(closed)return;stop(signal?.aborted?signal.reason:error);});return;
      }
      closed=true;initialSettled=true;cleanup();resolve(data.result);return;
     }
     if(data.type==='catalog'){
      if(sourceOpacity)throw cadSourceOpacityError();
      if(!paging||catalog||initialSettled||pending)throw failure();
      assertCadSourceMeshCatalog(data.manifest,preview,binding,positionIndexByteBudget);
      const snapshot=structuredClone(data.manifest);
      for(const group of snapshot.groups)Object.freeze(group);
      Object.freeze(snapshot.groups);Object.freeze(snapshot.originMetres);Object.freeze(snapshot.boundsMetres);catalog=Object.freeze(snapshot);
      session={catalog,loadGroup:requestGroup,dispose:()=>stop(new DOMException('Source display session was disposed.','AbortError'))};
      void requestGroup(0).then(result=>{
       if(closed)return;
       try{options.onSession!(session!);}catch{stop(failure());return;}
       if(closed)return;initialSettled=true;resolve(result);
      },stop);return;
     }
     if(data.type==='page'){
      if(sourceOpacity)throw cadSourceOpacityError();
      if(!catalog||data.catalogId!==catalog.id||!Number.isSafeInteger(data.seq))throw failure();
      if(Number(data.seq)<sequence)return;
      if(data.seq!==sequence)throw failure();
      if(!pending)return; // Duplicate or captured late reply after this request settled.
      if(data.groupIndex!==pending.index||data.transport!==CAD_SOURCE_DISPLAY_BUFFER_TRANSPORT||!resultShape(data.result))throw failure();
      assertCadSourceMeshPage(data.result,catalog,pending.index);
      const previous=pending;pending=undefined;previous.resolve(data.result);return;
     }
     if(data.type==='error'&&data.code==='source_display')throw cadSourceOpacityError();
     throw failure();
    }catch(error){stop(signal?.aborted?signal.reason:error instanceof Error&&'code' in error&&error.code==='source_display'?error:failure());}
   };
   worker.onerror=event=>{event.preventDefault();stop(failure());};
   worker.onmessageerror=()=>stop(failure());
   worker.postMessage(sourceOpacity?{preview,binding,sourceOpacity:structuredClone(sourceOpacity)}:paging?{preview,binding,allowPaging:true,positionIndexByteBudget}:{preview,binding});
  }catch{stop(signal?.aborted?signal.reason:failure());}
 });
}

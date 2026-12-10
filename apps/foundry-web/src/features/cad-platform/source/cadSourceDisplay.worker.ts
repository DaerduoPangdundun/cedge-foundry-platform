import {cadBuildSourceOpacityDisplay} from './cadBuildSourceOpacityDisplay';
import {cadSnapshotSourceOpacityWorkerContext,cadSourceOpacityError,type CadSourceOpacityWorkerContext} from './cadSourceOpacityTransport';
import {decodeCadSceneArtifactContent} from '../../../shared/cad-preview/CadSceneArtifactContent';
import {cadBuildSourceDisplay} from './cadBuildSourceDisplay';
import type {CadPreviewArtifact} from '../../../shared/cad-preview/contracts';
import type {CadSourceDisplayBinding} from './cadSourceDisplayContracts';
import {cadPrepareSourceDisplayTransfer} from './cadPrepareSourceDisplayTransfer';
import {cadTryCreateSourceMeshPages,type CadSourceMeshPages} from './cadSourceMeshPages';
import {CAD_SOURCE_DISPLAY_BUFFER_TRANSPORT,CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES} from './cadSourceDisplayTransport';

type Init={preview:CadPreviewArtifact;binding:CadSourceDisplayBinding;allowPaging?:boolean;positionIndexByteBudget?:number;sourceOpacity?:CadSourceOpacityWorkerContext};
type Page={type:'page';catalogId:string;seq:number;groupIndex:number};
// Worker-local decoded source/catalog only. No payload/auth/native access in page requests.
const port=globalThis as unknown as {onmessage:((event:MessageEvent<Init|Page>)=>void)|null;postMessage:(message:unknown,transfer?:Transferable[])=>void};
let phase:'idle'|'initializing'|'ready'|'done'|'failed'='idle',pages:CadSourceMeshPages|undefined,lastSequence=0;
const fail=(cause?:unknown)=>{phase='failed';pages=undefined;port.postMessage({type:'error',message:'The 3D source display worker failed.',...(cause&&typeof cause==='object'&&'code' in cause&&cause.code==='source_display'?{code:'source_display'}:{})});};
port.onmessage=event=>{
 void (async()=>{
  try{
   const request=event.data;
   if('type' in request&&request.type==='page'){
    if(phase!=='ready'||!pages||request.catalogId!==pages.manifest.id||!Number.isSafeInteger(request.seq)||request.seq<=lastSequence||!Number.isSafeInteger(request.groupIndex)||request.groupIndex<0||request.groupIndex>=pages.manifest.groups.length)throw Error('invalid page');
    lastSequence=request.seq;
    const packed=cadPrepareSourceDisplayTransfer(pages.loadGroup(request.groupIndex));
    port.postMessage({type:'page',catalogId:pages.manifest.id,seq:request.seq,groupIndex:request.groupIndex,transport:CAD_SOURCE_DISPLAY_BUFFER_TRANSPORT,result:packed.result},packed.transfer);return;
   }
   if(phase!=='idle')throw Error('duplicate initialization');phase='initializing';
   const {preview,binding,allowPaging,positionIndexByteBudget,sourceOpacity} = request as Init;
   const budget=positionIndexByteBudget??CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES;
   if(allowPaging===true&&(!Number.isSafeInteger(budget)||budget<=0||budget>CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES))throw Error('invalid page budget');
   if(preview.encoding!=='gzip+base64'||typeof preview.data!=='string'||!preview.data)throw Error('inline required');
   if(sourceOpacity!==undefined){
    if(allowPaging===true)throw cadSourceOpacityError();
    const context=cadSnapshotSourceOpacityWorkerContext(sourceOpacity,binding);
    const result=await cadBuildSourceOpacityDisplay(preview,binding,context);
    if(phase!=='initializing')return;
    const packed=cadPrepareSourceDisplayTransfer(result,context);phase='done';port.postMessage({type:'result',transport:CAD_SOURCE_DISPLAY_BUFFER_TRANSPORT,result:packed.result},packed.transfer);return;
   }
   const scene=await decodeCadSceneArtifactContent(preview,async()=>{throw Error('inline required');});
   if(phase!=='initializing')return;
   if(allowPaging===true){
    pages=cadTryCreateSourceMeshPages(scene,preview,binding,budget)??undefined;
    if(pages){phase='ready';port.postMessage({type:'catalog',manifest:pages.manifest});return;}
   }
   const packed=cadPrepareSourceDisplayTransfer(cadBuildSourceDisplay(scene,preview,binding,{meshOutput:'buffers'}));
   phase='done';port.postMessage({type:'result',transport:CAD_SOURCE_DISPLAY_BUFFER_TRANSPORT,result:packed.result},packed.transfer);
  }catch(cause){fail(cause);}
 })();
};

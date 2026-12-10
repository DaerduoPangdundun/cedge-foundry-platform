import {CadSceneDecodeError,type CadSceneDecodeErrorCode} from '../../../shared/cad-preview/CadSceneArtifactContent';
import type {CadPreviewArtifact} from '../../../shared/cad-preview/contracts';

import {canPrepareCadScene2D} from './cadSceneValidationProtocol';

const failure=()=>new Error('The CAD scene validation worker failed.');
const codes:readonly CadSceneDecodeErrorCode[]=['metadata','transport','integrity','protocol','source_coverage','source_display'];
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
/** One validation per Worker. Cancel by termination; never decode synchronously on failure. */
export async function validateCadSceneArtifactInWorker(preview:CadPreviewArtifact,signal?:AbortSignal,factory?:()=>Worker):Promise<void>{
 await runWorker(preview,signal,factory);
}

export function prepareCadScene2DInWorker(preview:CadPreviewArtifact,signal?:AbortSignal):Promise<ArrayBuffer|undefined>{
 return runWorker(preview,signal,undefined,canPrepareCadScene2D(preview)?true:undefined);
}

function runWorker(preview:CadPreviewArtifact,signal?:AbortSignal,factory:()=>Worker=()=>new Worker(new URL('./cadSceneValidation.worker.ts',import.meta.url),{type:'module'}),prepare2D?:true):Promise<ArrayBuffer|undefined>{
 return new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(signal.reason);return;}
  let worker:Worker|undefined,settled=false;
  const finish=(valid:boolean,error?:unknown,content?:ArrayBuffer)=>{
   if(settled)return;settled=true;signal?.removeEventListener('abort',abort);
   if(worker){worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;try{worker.terminate();}catch{/* Preserve validation/cancellation outcome. */}}
   if(valid)resolve(content);else reject(error);
  };
  const abort=()=>finish(false,signal?.reason);
  try{
   worker=factory();signal?.addEventListener('abort',abort,{once:true});
   if(signal?.aborted){abort();return;}
   worker.onmessage=event=>{
    const value:unknown=event.data;
    if(!prepare2D&&record(value)&&value.type==='validated'&&Object.keys(value).length===1){finish(true);return;}
    if(prepare2D&&record(value)&&value.type==='prepared-2d'&&Object.keys(value).length===2&&
      value.content instanceof ArrayBuffer&&value.content.byteLength===preview.uncompressedBytes){
     finish(true,undefined,value.content);return;
    }
    if(record(value)&&value.type==='decode-error'&&codes.includes(value.code as CadSceneDecodeErrorCode)&&typeof value.message==='string'&&value.message.length>0){
     finish(false,new CadSceneDecodeError(value.code as CadSceneDecodeErrorCode,value.message));return;
    }
    finish(false,failure());
   };
   worker.onerror=event=>{event.preventDefault();finish(false,failure());};
   worker.onmessageerror=()=>finish(false,failure());
   worker.postMessage(prepare2D?{preview,prepare2D}:{preview});
  }catch{finish(false,signal?.aborted?signal.reason:failure());}
 });
}

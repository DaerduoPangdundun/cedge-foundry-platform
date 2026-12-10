import {CadSceneDecodeError,readVerifiedCadScene2DContent,type CadSceneDecodeErrorCode} from '../../../shared/cad-preview/CadSceneArtifactContent';
import type {CadPreviewArtifact} from '../../../shared/cad-preview/contracts';

export type CadSceneValidationRequest={preview:CadPreviewArtifact;prepare2D?:true};
export type CadSceneValidationReply={type:'validated'}|{type:'prepared-2d';content:ArrayBuffer}|{type:'decode-error';code:CadSceneDecodeErrorCode;message:string}|{type:'error'};

// Only retain a decoded handoff for bounded viewport scenes.
export function canPrepareCadScene2D(preview:CadPreviewArtifact):boolean {
 return preview.uncompressedBytes<=24*1024*1024&&preview.reachableEntityCount<=100_000;
}

/** Decode and verify inline bytes using the same decoder as the viewport. */
export async function cadValidateSceneWorkerRequest(preview:CadPreviewArtifact,signal?:AbortSignal,prepare2D?:true):Promise<CadSceneValidationReply>{
 try{
  if(!preview||preview.encoding!=='gzip+base64'||typeof preview.data!=='string'||!preview.data) return {type:'error'};
  if(prepare2D&&!canPrepareCadScene2D(preview)) return {type:'error'};
  const content=await readVerifiedCadScene2DContent(preview,signal);
  return prepare2D?{type:'prepared-2d',content}:{type:'validated'};
 }catch(error){
  // Only the shared decoder's controlled public diagnostics cross the boundary.
  return error instanceof CadSceneDecodeError?{type:'decode-error',code:error.code,message:error.message}:{type:'error'};
 }
}

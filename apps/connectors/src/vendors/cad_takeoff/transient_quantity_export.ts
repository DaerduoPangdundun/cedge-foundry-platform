import type {ServerResponse} from "node:http";
import {createHash} from "node:crypto";
import {normalizeCadProjectUnitPolicy,type CadProjectUnitPolicy} from "#shared/projects";
import type {CadCompleteQuantityIdentity,CadCompleteQuantityExportMetadata} from "./service_complete_quantity.js";
import {COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS} from "./service_preview_projection.js";
import {cadExecutionContext,cadExecutionRemainingMs} from "./bridge_execution.js";
import {BuildingModelError} from "./modeling/contract.js";
export const CAD_QUANTITY_IDENTITY_PATH="/cad/transient-quantity-identity";
export const CAD_QUANTITY_EXPORT_PATH="/cad/transient-quantity-export";
export interface TransientQuantityIdentityInput {sourceToken:string;sourceSha256:string;projectUnitPolicy:CadProjectUnitPolicy|null}
export interface TransientQuantityExportInput extends TransientQuantityIdentityInput {identity:CadCompleteQuantityIdentity;nativeRows?:true}
function invalid():never {throw new BuildingModelError("cad_quantity_request_invalid","Invalid complete quantity request.",400);}
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=="object"||Array.isArray(value))invalid();return value as Record<string,unknown>;}
export const cadQuantityHash=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{64}$/u.test(value);
export function cleanQuantityIdentity(value:unknown):CadCompleteQuantityIdentity {
 const v=object(value);if(Object.keys(v).length!==5||Object.keys(v).some(k=>!["sourceSha256","runtimeSha256","unitPolicySha256","sceneVersion","kernelSha256"].includes(k))
  ||!cadQuantityHash(v.sourceSha256)||!cadQuantityHash(v.runtimeSha256)||!cadQuantityHash(v.unitPolicySha256)||!cadQuantityHash(v.kernelSha256)
  ||v.sceneVersion!=="cad-scene.v1"&&v.sceneVersion!=="cad-scene.v2")invalid();
 return{sourceSha256:v.sourceSha256,runtimeSha256:v.runtimeSha256,unitPolicySha256:v.unitPolicySha256,sceneVersion:v.sceneVersion,kernelSha256:v.kernelSha256};
}
export function parseQuantitySourceInput(value:unknown,exporting:false):TransientQuantityIdentityInput;
export function parseQuantitySourceInput(value:unknown,exporting:true):TransientQuantityExportInput;
export function parseQuantitySourceInput(value:unknown,exporting:boolean):TransientQuantityIdentityInput|TransientQuantityExportInput {
 const v=object(value);if(Object.keys(v).some(k=>!["sourceToken","sourceSha256","projectUnitPolicy",...(exporting?["identity","nativeRows"]:[])].includes(k))
  ||v.nativeRows!==undefined&&v.nativeRows!==true
  ||typeof v.sourceToken!=="string"||!v.sourceToken.length||v.sourceToken.length>128||/[\u0000-\u0020]/u.test(v.sourceToken)||!cadQuantityHash(v.sourceSha256))invalid();
 const result={sourceToken:v.sourceToken,sourceSha256:v.sourceSha256,projectUnitPolicy:v.projectUnitPolicy==null?null:normalizeCadProjectUnitPolicy(v.projectUnitPolicy)};
 return exporting?{...result,identity:cleanQuantityIdentity(v.identity),...(v.nativeRows===true?{nativeRows:true as const}:{})}:result;
}
/** Exact metadata whitelist. Paths, tokens, descriptors and provider extras never cross HTTP. */
export function cleanQuantityExportMetadata(value:unknown,identity:CadCompleteQuantityIdentity,nativeRows=false):CadCompleteQuantityExportMetadata {
 const v=object(value);if(v.kind!=="cad.complete-quantity-export.v1"||v.format!=="cad.quantity-string-cells.jsonl.v1"
  ||v.sourceSha256!==identity.sourceSha256||v.runtimeSha256!==identity.runtimeSha256||v.unitPolicySha256!==identity.unitPolicySha256||v.sceneVersion!==identity.sceneVersion
  ||!cadQuantityHash(v.sha256)||typeof v.rowCount!=="number"||!Number.isSafeInteger(v.rowCount)||v.rowCount<0||v.rowCount>200000
  ||typeof v.sizeBytes!=="number"||!Number.isSafeInteger(v.sizeBytes)||v.sizeBytes<0||v.sizeBytes>(nativeRows?512:128)*1024*1024
  ||!Array.isArray(v.schema)||v.schema.length!==20)invalid();
 const schema=v.schema.map((field,index)=>{const f=object(field),expected=COMPLETE_QUANTITY_BOOTSTRAP_SCHEMAS.quantity_primitives[index];if(f.name!==expected?.[0]||f.type!==expected?.[1])invalid();return{name:String(f.name),type:String(f.type)};});
 return{kind:v.kind,format:v.format,schema,rowCount:v.rowCount,sha256:v.sha256,sizeBytes:v.sizeBytes,
  sourceSha256:identity.sourceSha256,runtimeSha256:identity.runtimeSha256,unitPolicySha256:identity.unitPolicySha256,sceneVersion:identity.sceneVersion};
}
export function equalQuantityIdentity(left:CadCompleteQuantityIdentity,right:CadCompleteQuantityIdentity):boolean {
 return ["sourceSha256","runtimeSha256","unitPolicySha256","sceneVersion","kernelSha256"].every(key=>left[key as keyof CadCompleteQuantityIdentity]===right[key as keyof CadCompleteQuantityIdentity]);
}
function responseEvent(response:ServerResponse,event:"drain"|"finish",signal:AbortSignal):Promise<void> {
 const execution=cadExecutionContext.getStore();if(!execution)throw new Error("CAD quantity execution scope missing");
 const remaining=cadExecutionRemainingMs(execution);
 return new Promise((resolve,reject)=>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  const clean=()=>{if(timer)clearTimeout(timer);response.off(event,done);response.off("close",closed);response.off("error",failed);signal.removeEventListener("abort",aborted);};
  const done=()=>{clean();resolve();},failed=()=>{clean();reject(new Error("CAD quantity response failed."));},closed=()=>{if(event==="finish"&&response.writableFinished)done();else failed();},aborted=()=>{if(event==="finish"&&response.writableFinished){done();return;}clean();reject(new Error("CAD quantity response cancelled."));};
  response.once(event,done);response.once("close",closed);response.once("error",failed);signal.addEventListener("abort",aborted,{once:true});
  if(signal.aborted){aborted();return;}if(response.destroyed){closed();return;}if(event==="finish"&&response.writableFinished){done();return;}
  timer=setTimeout(failed,remaining);
 });
}
export async function writeQuantityChunks(response:ServerResponse,chunks:AsyncIterable<Uint8Array>,signal:AbortSignal,expected:Pick<CadCompleteQuantityExportMetadata,"sha256"|"sizeBytes">,nativeRows=false):Promise<void> {
 let parts:Buffer[]=[],bytes=0;
 let total=0;const digest=createHash("sha256");
 const write=async(buffer:Uint8Array)=>{signal.throwIfAborted();if(response.destroyed)throw new Error("CAD quantity response closed");if(!response.write(buffer))await responseEvent(response,"drain",signal);};
 const flush=async()=>{if(bytes){const buffer=Buffer.concat(parts,bytes);parts=[];bytes=0;await write(buffer);}};
 for await(const chunk of chunks){signal.throwIfAborted();const execution=cadExecutionContext.getStore();if(!execution)throw new Error("CAD quantity execution scope missing");cadExecutionRemainingMs(execution);
  if(!(chunk instanceof Uint8Array)||!chunk.byteLength)throw new Error("CAD quantity stream must contain nonempty byte chunks");total+=chunk.byteLength;if(total>expected.sizeBytes||total>(nativeRows?512:128)*1024*1024)throw new Error("CAD quantity stream exceeds its declaration");digest.update(chunk);
  if(bytes+chunk.byteLength>65536)await flush();if(chunk.byteLength>=65536)await write(chunk);else{parts.push(Buffer.from(chunk));bytes+=chunk.byteLength;}}
 await flush();
 if(total!==expected.sizeBytes||digest.digest("hex")!==expected.sha256)throw new Error("CAD quantity transport SHA/bytes mismatch");
}
/** Caller must invoke only AFTER runtime export has returned from its own final validation. */
export async function endQuantityResponse(response:ServerResponse,signal:AbortSignal):Promise<void> {
 signal.throwIfAborted();const finished=responseEvent(response,"finish",signal);response.end();await finished;
}

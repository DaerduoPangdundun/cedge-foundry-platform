import {Readable,PassThrough} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createGzip} from 'node:zlib';
import type {PlatformBlobStore} from '../../core/persistence/platform_blob_store.js';
import type {CadSourcePin} from './cad_contract.js';
import {cadDenied} from './cad_source.js';
import {BUILDING_AREA_TABLE} from './quantities/building_quantity_native.js';
import {createCadAreaPageVerifier} from './cad_area_page.js';

const MAX_RAW=512*1024*1024,MAX_COMPRESSED=32*1024*1024,MAX_RECORD=2*1024*1024+256;
const claims={candidateOnly:true,quantityEligible:false,scopeAdditive:false,professionalBoqComplete:false};
/** New v2 files stream independent bounded page records, including small inventories.
 * Source/job authority remains the caller's responsibility at every page and publication. */
export async function createCadAreaEvidence(input:{source:CadSourcePin;jobId:string;requestDigest?:string;store:PlatformBlobStore;
 read:(offset:number,snapshot?:string)=>Promise<unknown>;engineComplete:()=>Promise<void>;authorize:()=>Promise<void>;signal:AbortSignal}){
 const {source,signal}=input;
 signal.throwIfAborted();
 if(!input.store.writeStream)return cadDenied('Large area evidence requires streaming blob storage.',503);
 const verifier=createCadAreaPageVerifier(source,100000,2000);
 const pendingReads=new Set<Promise<unknown>>();
 const readPage=async(offset:number,snapshot?:string)=>{
  const pending=input.read(offset,snapshot);pendingReads.add(pending);
  try{return await pending;}finally{pendingReads.delete(pending);}
 };
 let rawBytes=0,complete=false,compressedComplete=false,publicationChecked=false;
 const record=(value:unknown)=>{
  const bytes=Buffer.from(JSON.stringify(value)+'\n');
  if(bytes.length>MAX_RECORD)return cadDenied('Area evidence page exceeds its bounded record capacity.',413);
  rawBytes+=bytes.length;if(rawBytes>MAX_RAW)return cadDenied('Large area evidence exceeds its 512 MiB stream capacity.',413);
  return bytes;
 };
 async function* frames(){
  let value=await readPage(0);signal.throwIfAborted();
  for(;;){
   signal.throwIfAborted();const {page,next}=verifier.accept(value);
   if(verifier.pages===1)yield record({kind:'cad_complete_area_evidence.v2',source,table:BUILDING_AREA_TABLE,snapshotId:verifier.snapshot,rowCount:verifier.total,...claims});
   yield record({kind:'cad_complete_area_page.v2',page});
   if(next===null)break;
   value=await readPage(verifier.offset,verifier.snapshot);signal.throwIfAborted();
  }
  const inventory=verifier.finish();await input.engineComplete();signal.throwIfAborted();
  yield record({kind:'cad_complete_area_end.v2',sourceSha256:source.sourceSha256,...inventory,rowInventoryComplete:true,...claims});
  complete=true;
 }
 const upstream=Readable.from(frames(),{objectMode:false}),gzip=createGzip(),output=new PassThrough();
 let pipelineError:unknown;
 const settled=pipeline(upstream,gzip,output,{signal}).catch(error=>{pipelineError=error;});
 async function* compressed(){
  let bytes=0;
  try{
   for await(const chunk of output){signal.throwIfAborted();bytes+=chunk.length;if(bytes>MAX_COMPRESSED)return cadDenied('Large area evidence exceeds its 32 MiB compressed capacity.',413);yield chunk as Buffer;}
   await settled;signal.throwIfAborted();if(pipelineError)throw pipelineError;
   if(!complete||bytes<1)return cadDenied('Large area evidence ended before its complete inventory.',502);
   compressedComplete=true;
  }finally{upstream.destroy();gzip.destroy();output.destroy();await settled;}
 }
 try{
  const blob=await input.store.writeStream({collection:'cad-jobs',fileName:input.jobId+'.gz',mediaType:'application/gzip',content:compressed(),
   metadata:{cadJobId:input.jobId,sourceSha256:source.sourceSha256,...(input.requestDigest?{requestDigest:input.requestDigest}:{}),areaEvidenceFormat:'cad_complete_area_evidence.v2'},
   validateBeforePublish:async artifact=>{
    signal.throwIfAborted();if(!compressedComplete||!complete||artifact.sizeBytes<1||artifact.sizeBytes>MAX_COMPRESSED)return cadDenied('Large area evidence storage did not consume its complete stream.',502);
    await input.authorize();signal.throwIfAborted();publicationChecked=true;
   }});
  if(!publicationChecked||!compressedComplete)return cadDenied('Large area evidence was not verified before storage publication.',502);
  signal.throwIfAborted();return {blob,mediaType:'application/gzip' as const};
 }catch(error){if(signal.aborted)throw signal.reason;throw error;}
 finally{upstream.destroy();gzip.destroy();output.destroy();await settled;await Promise.allSettled([...pendingReads]);}
}

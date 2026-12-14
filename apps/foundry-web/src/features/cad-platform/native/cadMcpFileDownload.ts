import {readPinnedStream,STREAM_THRESHOLD} from '#shared/project-file-stream';
import {apiFetch,apiSessionSignal} from '../../../shared/api';
import {createPlatformMcpClient} from '../../../shared/platform-mcp';
import {sha256CadArtifact} from '../../../shared/cad-preview/cadArtifactDigest';
import {decodeCadSceneBase64} from '../../../shared/cad-preview/cadSceneBase64';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
type Selection={branchName:string;transactionId:string;catalogSha256:string;branchHead:string};
type FileMeta={fileId:string;fileName:string;sizeBytes:number;sha256:string};
type Envelope<T>={selection:Selection;authorityFingerprint:string;value:T};
const sameSelection=(a:Selection,b:Selection)=>(['branchName','transactionId','catalogSha256','branchHead'] as const).every(key=>a?.[key]===b[key]);
/** All transfers are catalog-pinned. Large files can opt into a single verified same-origin stream. */
export async function readCadMcpProjectFile(projectId:string,file:CadProjectDrawing,signal?:AbortSignal,streamLimit?:number):Promise<Uint8Array<ArrayBuffer>>{
 const client=createPlatformMcpClient(projectId,{resourceId:file.resourceId,resourceType:'upload-files'});
 try{
  let selection:Selection|undefined,fingerprint='',offset=0,meta:FileMeta|undefined;
  for(let page=0;page<100;page++){
   const result:Envelope<{items:FileMeta[];offset:number;nextOffset:number|null}>=await client.call('platform.files.catalog.v1',{...(selection?{branchName:selection.branchName,transactionId:selection.transactionId,catalogSha256:selection.catalogSha256}:{}),offset,limit:100},{signal});
   if(!selection){selection=result.selection;fingerprint=result.authorityFingerprint;if(!selection?.branchName||!selection.transactionId||!/^[a-f0-9]{64}$/.test(selection.catalogSha256)||!/^[a-f0-9]{64}$/.test(fingerprint))throw Error('File catalog pins are invalid.');}
   else if(!sameSelection(result.selection,selection)||result.authorityFingerprint!==fingerprint)throw Error('File catalog or authority changed.');
   if(result.value.offset!==offset)throw Error('File catalog offset changed.');meta=result.value.items.find(item=>item.fileId===file.fileId);if(meta)break;
   const next=result.value.nextOffset;if(next===null)break;if(!Number.isSafeInteger(next)||next<=offset)throw Error('File catalog did not advance.');offset=next;
  }
  if(!selection||!meta||meta.fileName!==file.name||meta.sha256!==file.sha256||file.sizeBytes!==undefined&&file.sizeBytes!==meta.sizeBytes||!Number.isSafeInteger(meta.sizeBytes)||meta.sizeBytes<0||meta.sizeBytes>200*1024*1024)throw Error('The selected file does not match its current catalog.');
  if(streamLimit!==undefined){
   if(!Number.isSafeInteger(streamLimit)||streamLimit<1||meta.sizeBytes>streamLimit)throw Error("Project file exceeds the transfer budget.");
   if(meta.sizeBytes>=STREAM_THRESHOLD){
    const lifetime=apiSessionSignal();
    return await readPinnedStream({projectId,resourceId:file.resourceId,selection,authorityFingerprint:fingerprint,file:meta,
      request:apiFetch,signal:signal?AbortSignal.any([lifetime,signal]):lifetime,digest:sha256CadArtifact,
      inspect:pins=>client.call<Envelope<FileMeta>>('platform.files.inspect.v1',pins,{signal})});
   }
  }
  const bytes=new Uint8Array(meta.sizeBytes);offset=0;
  do{
   const result:Envelope<{file:FileMeta;offset:number;returnedBytes:number;totalVerifiedBytes:number;nextOffset:number|null;eofVerified:boolean;ioMode:string;encoding:string;content:string}>=await client.call('platform.files.bytes.read.v1',{branchName:selection.branchName,transactionId:selection.transactionId,catalogSha256:selection.catalogSha256,fileId:file.fileId,sha256:file.sha256,offset,length:196608},{signal});
   const value=result.value;if(!sameSelection(result.selection,selection)||result.authorityFingerprint!==fingerprint||value.file.fileId!==file.fileId||value.file.fileName!==file.name||value.file.sha256!==file.sha256||value.file.sizeBytes!==meta.sizeBytes||value.offset!==offset||value.eofVerified!==true||value.ioMode!=='full_stream_verified_window'||value.encoding!=='base64'||value.totalVerifiedBytes!==meta.sizeBytes||typeof value.content!=='string'||value.content.length>262144||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{3}=|[A-Za-z0-9+/]{2}==)?$/.test(value.content))throw Error('MCP file window or snapshot verification failed.');
   const chunk=decodeCadSceneBase64(value.content);if(chunk.length!==value.returnedBytes||chunk.length>196608||offset+chunk.length>bytes.length||!chunk.length&&bytes.length>offset)throw Error('MCP file byte window is invalid.');bytes.set(chunk,offset);offset+=chunk.length;
   if(value.nextOffset!==(offset<bytes.length?offset:null))throw Error('MCP file window ended at an unexpected offset.');
   if(value.nextOffset===null)break;
  }while(offset<bytes.length);
  signal?.throwIfAborted();const digest=await sha256CadArtifact(bytes);signal?.throwIfAborted();if(digest!==file.sha256)throw Error('Downloaded file SHA-256 does not match its source.');return bytes;
 }finally{await client.dispose();}
}
export async function downloadCadMcpProjectFile(projectId:string,file:CadProjectDrawing,signal?:AbortSignal){const bytes=await readCadMcpProjectFile(projectId,file,signal);signal?.throwIfAborted();const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'})),link=document.createElement('a');try{link.href=url;link.download=file.name;link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),1000);}}

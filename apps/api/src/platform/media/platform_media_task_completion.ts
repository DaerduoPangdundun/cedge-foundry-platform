import {createHash} from "node:crypto";
import type {MediaTaskBuild,MediaTaskResultWindow} from "./platform_media_contract.js";
import {MEDIA_CHUNK_MAX_BYTES} from "./platform_media_contract.js";
import {mediaError} from "./platform_media_authority.js";
import {platformOperationAuthorityDigest as hash} from "../operations/platform_operation_project_authority.js";
const invalid=():never=>mediaError("Media completion differs from its verified native audio receipt.",409);
/** This projects an already full-EOF/SHA-verified native window; it cannot open blobs or authorize a source. */
export function projectMediaTaskCompletion(build:MediaTaskBuild,window?:MediaTaskResultWindow){
 if(!["completed","failed","interrupted"].includes(build.job.status))return invalid();
 const outcome=build.job.status==="completed"?"succeeded" as const:build.job.status==="interrupted"?"interrupted" as const:"failed" as const;
 const base={phase:"completed" as const,outcome,job:structuredClone(build.job),modelId:build.modelId,modelRevision:build.modelRevision,providerStopConfirmed:build.providerStopConfirmed};
 if(build.job.status!=="completed"){
  if(window||!build.failure||!["unknown_outcome","provider_failure","authority_unavailable"].includes(build.failure.code))return invalid();
  return {...base,failure:{code:build.failure.code}};
 }
 if(!window||!build.providerStopConfirmed||hash(window.job)!==hash(build.job)||window.artifact.artifactId!==build.job.jobId
  ||window.artifact.kind!=="audio"||window.artifact.modelId!==build.modelId||window.artifact.modelRevision!==build.modelRevision
  ||!/^audio\/[a-z0-9.+-]{1,64}$/iu.test(window.artifact.contentType)||!/^([a-f0-9]{64})$/u.test(window.artifact.sha256)
  ||!Number.isSafeInteger(window.artifact.sizeBytes)||window.artifact.sizeBytes<1||window.artifact.sizeBytes>32*1024*1024
  ||window.totalBytes!==window.artifact.sizeBytes||!Number.isSafeInteger(window.offset)||window.offset<0||window.offset>window.totalBytes
  ||!Number.isSafeInteger(window.returnedBytes)||window.returnedBytes<0||window.returnedBytes>MEDIA_CHUNK_MAX_BYTES
  ||window.offset+window.returnedBytes>window.totalBytes||typeof window.contentBase64!=="string"||window.contentBase64.length>262144)return invalid();
 const bytes=Buffer.from(window.contentBase64,"base64"),eof=window.offset+window.returnedBytes===window.totalBytes,nextOffset=eof?null:window.offset+window.returnedBytes;
 if(bytes.length!==window.returnedBytes||bytes.toString("base64")!==window.contentBase64||window.eof!==eof||window.nextOffset!==nextOffset||!eof&&!bytes.length)return invalid();
 if(window.offset===0&&eof&&createHash("sha256").update(bytes).digest("hex")!==window.artifact.sha256)return invalid();
 const artifact={artifactId:window.artifact.artifactId,kind:"audio" as const,contentType:window.artifact.contentType,sizeBytes:window.artifact.sizeBytes,
  sha256:window.artifact.sha256,modelId:build.modelId,modelRevision:build.modelRevision};
 return {...base,result:{kind:"audio_byte_window" as const,artifact,offset:window.offset,returnedBytes:window.returnedBytes,totalBytes:window.totalBytes,
  contentBase64:window.contentBase64,eof,nextOffset,continuation:nextOffset===null?null:{operation:"platform.media.artifact.read-chunk.v1",arguments:{jobId:build.job.jobId,
   modelId:build.modelId,modelRevision:build.modelRevision,offset:nextOffset,limit:196608}}}};
}

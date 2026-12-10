import {createHash} from "node:crypto";
import type {DrawingTaskBuild,DrawingTaskResultWindow,DrawingTaskIndexProjection} from "./drawing_document_contract.js";
import {DRAWING_CHUNK_BYTES} from "./drawing_document_contract.js";
import {drawingError} from "./drawing_document_source.js";
import {platformOperationAuthorityDigest as hash} from "../operations/platform_operation_project_authority.js";
const invalid=():never=>drawingError("Drawing completion differs from its exact native receipt.",409);
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==="object"&&!Array.isArray(v));
const exact=(v:Record<string,unknown>,keys:readonly string[])=>Object.keys(v).every(key=>keys.includes(key));
function pins(build:DrawingTaskBuild){const s=build.source;return {jobId:build.job.jobId,expectedCatalogSha256:s.expectedCatalogSha256,engineRevision:s.engineRevision,branchName:s.branchName,transactionId:s.transactionId};}
function projectionJson(input:Readonly<Record<string,unknown>>){
 let count=0;
 function visit(v:unknown,depth:number):unknown{
  if(++count>15000||depth>30)return invalid();
  if(v===null||typeof v==="string"||typeof v==="boolean")return v;
  if(typeof v==="number"&&Number.isFinite(v))return v;
  if(Array.isArray(v))return v.map(item=>visit(item,depth+1));
  if(object(v)){const result:Record<string,unknown>={};for(const[key,item]of Object.entries(v)){
   if(["blobRef","admission","credential","signature","ceiling","filePath"].includes(key))return invalid();
   if(item!==undefined)Object.defineProperty(result,key,{value:visit(item,depth+1),enumerable:true,writable:true,configurable:true});
  }return result;}return invalid();
 }
 const value=visit(input,0);if(!object(value)||Buffer.byteLength(JSON.stringify(value))>192*1024)return invalid();return value;
}
/** Pure projection only. Native service has already re-opened the exact source and verified full artifact EOF/SHA. */
export function projectDrawingTaskCompletion(build:DrawingTaskBuild,receipt?:DrawingTaskResultWindow|DrawingTaskIndexProjection){
 if(!["completed","failed","interrupted"].includes(build.job.status))return invalid();
 const outcome=build.job.status==="completed"?"succeeded" as const:build.job.status==="interrupted"?"interrupted" as const:"failed" as const;
 const base={phase:"completed" as const,outcome,job:structuredClone(build.job),action:build.action,source:structuredClone(build.source),quantityEligible:false as const,engineStopConfirmed:build.engineStopConfirmed};
 if(build.job.status!=="completed"){
  if(receipt||!build.failure||!["authority_unavailable","unknown_outcome"].includes(build.failure.code))return invalid();
  return {...base,failure:{code:build.failure.code}};
 }
 if(!receipt||!build.engineStopConfirmed||hash(receipt.job)!==hash(build.job)||!build.artifact)return invalid();
 if(build.action==="index"){
  if(!("projection" in receipt))return invalid();const p=projectionJson(receipt.projection);
  if(!exact(p,["jobId","indexSha256","source","coordinateFrame","records","startOrdinal","nextOrdinal","scanComplete","scannedRecords","totalRecords","coverage","quantityEligible"])
   ||p.jobId!==build.job.jobId||p.indexSha256!==build.artifact.sha256||hash(p.source)!==hash(build.source)||p.quantityEligible!==false
   ||!Array.isArray(p.records)||p.records.length>100||!Number.isSafeInteger(p.startOrdinal)||Number(p.startOrdinal)<0
   ||!Number.isSafeInteger(p.totalRecords)||Number(p.totalRecords)<0||!Number.isSafeInteger(p.scannedRecords)||Number(p.scannedRecords)<0||Number(p.scannedRecords)>4096
   ||typeof p.scanComplete!=="boolean"||p.nextOrdinal!==null&&(!Number.isSafeInteger(p.nextOrdinal)||Number(p.nextOrdinal)<Number(p.startOrdinal)||Number(p.nextOrdinal)>Number(p.totalRecords))
   ||p.scanComplete!==(p.nextOrdinal===null)||Number(p.startOrdinal)+Number(p.scannedRecords)>Number(p.totalRecords)
   ||p.scanComplete&&Number(p.startOrdinal)+Number(p.scannedRecords)!==Number(p.totalRecords)
   ||p.nextOrdinal!==null&&Number(p.nextOrdinal)!==Number(p.startOrdinal)+Number(p.scannedRecords)||!object(p.coverage)||p.coverage.quantityEligible!==false||p.coverage.documentComplete!==false)return invalid();
  return {...base,result:{kind:"native_index_projection" as const,projection:p,continuation:p.nextOrdinal===null?null:{operation:"platform.drawing-documents.index.query.v1",arguments:{...pins(build),expectedIndexSha256:build.artifact.sha256,startOrdinal:Number(p.nextOrdinal),limit:100}}}};
 }
 if(!("artifact" in receipt))return invalid();const window=receipt,a=window.artifact;
 if(a.artifactId!==build.job.jobId||a.mediaType!=="image/png"||a.sha256!==build.artifact.sha256||a.sizeBytes!==build.artifact.sizeBytes
  ||hash(a.source)!==hash(build.source)||!/^([a-f0-9]{64})$/u.test(a.sha256)||!Number.isSafeInteger(a.sizeBytes)||a.sizeBytes<33||a.sizeBytes>6*1024*1024
  ||window.totalBytes!==a.sizeBytes||!Number.isSafeInteger(window.offset)||window.offset<0||window.offset>window.totalBytes
  ||!Number.isSafeInteger(window.returnedBytes)||window.returnedBytes<0||window.returnedBytes>DRAWING_CHUNK_BYTES||window.offset+window.returnedBytes>window.totalBytes
  ||typeof window.contentBase64!=="string"||window.contentBase64.length>262144)return invalid();
 const bytes=Buffer.from(window.contentBase64,"base64"),eof=window.offset+window.returnedBytes===window.totalBytes,nextOffset=eof?null:window.offset+window.returnedBytes;
 if(bytes.length!==window.returnedBytes||bytes.toString("base64")!==window.contentBase64||window.eof!==eof||window.nextOffset!==nextOffset||!eof&&!bytes.length)return invalid();
 if(window.offset===0&&eof&&createHash("sha256").update(bytes).digest("hex")!==a.sha256)return invalid();
 const artifact={artifactId:a.artifactId,sha256:a.sha256,sizeBytes:a.sizeBytes,mediaType:"image/png" as const,source:structuredClone(a.source),metadata:structuredClone(a.metadata)};
 return {...base,result:{kind:"png_byte_window" as const,artifact,offset:window.offset,returnedBytes:window.returnedBytes,totalBytes:window.totalBytes,
  contentBase64:window.contentBase64,eof,nextOffset,continuation:nextOffset===null?null:{operation:"platform.drawing-documents.artifact.read-chunk.v1",arguments:{...pins(build),offset:nextOffset,limit:196608}}}};
}

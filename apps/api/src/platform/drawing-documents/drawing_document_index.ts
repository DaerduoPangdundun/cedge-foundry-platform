import {readDrawingDocumentStoredIndexManifest,readDrawingDocumentStoredIndexChunk,closeDrawingDocumentStoredIndex,type DrawingDocumentIndexRecord} from "@foundry-platform/drawing-document-engine";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import type {DrawingIndexQuery,DrawingJobRecord} from "./drawing_document_contract.js";
import {drawingBlobPort} from "./drawing_document_execution.js";
import {drawingError} from "./drawing_document_source.js";

/** Exact sealed native index, bounded original ordinals; textual matches are candidates, never OCR or inferred quantities. */
export async function queryDrawingIndex(blob:PlatformBlobStore,row:DrawingJobRecord,input:DrawingIndexQuery,authorize:()=>Promise<void>,signal?:AbortSignal) {
  if(row.body.request.action!=="index"||!row.body.artifact||row.body.artifact.sha256!==input.expectedIndexSha256)return drawingError("The exact completed drawing index is required.",409);
  const start=input.startOrdinal??0,limit=input.limit??50;
  if(!Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(limit)||limit<1||limit>100||input.text!==undefined&&(typeof input.text!=="string"||!input.text.trim()||input.text.length>128)
    ||input.kinds!==undefined&&(!Array.isArray(input.kinds)||input.kinds.length>5||input.kinds.some(kind=>!["vector","text","image","clip","context"].includes(kind))))return drawingError("Invalid bounded native index query.",400);
  await authorize();
  const port=drawingBlobPort(blob,authorize,signal),index=await readDrawingDocumentStoredIndexManifest(port,{kind:"tool_result_artifact",...row.body.artifact},row.body.source.sourceSha256,row.body.request.pageNumber,signal);
  try {
    if(start>index.summary.recordCount)return drawingError("Native index ordinal is outside its sealed stream.",416);
    const records:Array<ReturnType<typeof projectRecord>>=[];let next=start,scannedRecords=0,decodedBytes=0,chunksRead=0,outputBytes=0,stopped=false;
    for(const chunk of index.chunks) {
      if(chunk.firstRecord+chunk.recordCount<=start)continue;
      if(chunksRead>=8||decodedBytes+chunk.decodedBytes>2*1024*1024){stopped=true;break;}
      await authorize();signal?.throwIfAborted();const result=await readDrawingDocumentStoredIndexChunk(port,index,chunk.ordinal,signal);chunksRead++;decodedBytes+=chunk.decodedBytes;
      for(const record of result.records) {
        if(record.ordinal<start)continue;
        if(scannedRecords>=4096){stopped=true;break;}
        const matches=(!input.kinds||input.kinds.includes(record.kind))&&(!input.text||record.kind==="text"&&record.text.toLowerCase().includes(input.text.toLowerCase()));
        const value=matches?projectRecord(record):undefined,bytes=value?Buffer.byteLength(JSON.stringify(value)):0;
        if(value&&(records.length>=limit||outputBytes+bytes>128*1024)){stopped=true;break;}
        scannedRecords++;next=record.ordinal+1;
        if(value){records.push(value);outputBytes+=bytes;}
      }
      if(stopped)break;
    }
    await authorize();signal?.throwIfAborted();
    const scanComplete=!stopped&&next>=index.summary.recordCount;
    return {jobId:row.executionId,indexSha256:row.body.artifact.sha256,source:row.body.source,coordinateFrame:index.coordinateFrame,records,startOrdinal:start,
      nextOrdinal:scanComplete?null:next,scanComplete,scannedRecords,totalRecords:index.summary.recordCount,
      coverage:{indexComplete:index.summary.complete,geometryComplete:index.summary.geometryComplete,textComplete:index.summary.textComplete,clippingComplete:index.summary.clippingComplete,
        projection:"native-record-fields.v1",documentComplete:false,quantityEligible:false},quantityEligible:false};
  }finally{await closeDrawingDocumentStoredIndex(index);}
}
function projectRecord(row:DrawingDocumentIndexRecord) {
  const base={kind:row.kind,id:row.id,ordinal:row.ordinal,bounds:row.bounds,layer:row.layer,contextIds:row.contextIds,quantityEligible:false as const};
  if(row.kind==="text")return {...base,text:row.text,font:row.font,fontSize:row.fontSize};
  if(row.kind==="vector"||row.kind==="clip")return {...base,pathId:row.pathId,shape:row.shape,points:row.points};
  if(row.kind==="image")return {...base,pixelWidth:row.pixelWidth,pixelHeight:row.pixelHeight};
  if(row.kind==="context")return {...base,contextType:row.contextType};
  return drawingError("Unsupported sealed native record.",502);
}

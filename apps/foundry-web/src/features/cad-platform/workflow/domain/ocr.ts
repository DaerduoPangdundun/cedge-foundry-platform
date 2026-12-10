import {record,text,records} from "./value";
import {cadGeoreferenceOrigin,geoSourceKey,type GeoOrigin} from "./georeference";
import type {CadAnalysisRun} from "./types";

// The shared origin helper validates PDF reference/frame DTOs only. No map service is requested here.
export type OcrOrigin=GeoOrigin;
export type OcrRoi=[number,number,number,number];
export type OcrDraft={useRoi:boolean;left:string;bottom:string;right:string;top:string};
export type OcrRow={rowId:string;text:string;confidence:number;textTruncated:boolean;pagePoints:Array<[number,number]>;quantityEligible:false};
export type OcrResult={resultId:string;resultSha256:string;origin:OcrOrigin;roi:OcrRoi;rows:OcrRow[];coverage:Record<string,unknown>};
export type OcrReceipt={origin:OcrOrigin;roi:OcrRoi;resultId:string;resultSha256:string;savedAt:string};
export type OcrJob={jobId:string;origin:OcrOrigin;roi:OcrRoi;status:"queued"|"running"|"completed"|"failed"|"canceled";updatedAt:string;resultRefs:Array<{stepId:string;resultId:string;sha256:string}>};
export const OCR_TOOL="agent.ocr_drawing_page",OCR_STATE_KEY="cad-ocr-references",OCR_STATE_BYTES=8*1024,OCR_STATE_ITEMS=8;
const sha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/u.test(v),uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(v);
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v);
const fail=():never=>{throw new Error("OCR source references, region or unreviewed text evidence changed.");};
const exact=(value:Record<string,unknown>,keys:string[])=>{if(Object.keys(value).some(key=>!keys.includes(key)))fail();};
const originValue=(value:unknown):OcrOrigin=>JSON.parse(geoSourceKey(value as OcrOrigin)) as OcrOrigin;
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function ocrOrigin(item:CadAnalysisRun|undefined):OcrOrigin|null{return cadGeoreferenceOrigin(item);}
export function newOcrDraft():OcrDraft{return {useRoi:false,left:"",bottom:"",right:"",top:""};}
function coordinate(value:string):number{
  if(typeof value!=="string"||!value.trim()||value.length>64||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/iu.test(value.trim()))return fail();
  const number=Number(value);return finite(number)?number:fail();
}
function roiValue(origin:OcrOrigin,value:unknown):OcrRoi{
  if(!Array.isArray(value)||value.length!==4||!value.every(finite))return fail();
  const [left,bottom,right,top]=value as OcrRoi,frame=origin.source.coordinateFrame;
  if(left<0||bottom<0||right>frame.width||top>frame.height||right<=left||top<=bottom)return fail();
  return [left,bottom,right,top];
}
export function ocrRequest(origin:OcrOrigin,draft:OcrDraft){
  const reference=originValue(origin),roi=draft.useRoi?roiValue(reference,[coordinate(draft.left),coordinate(draft.bottom),coordinate(draft.right),coordinate(draft.top)]):undefined;
  return {resultId:reference.resultId,expectedResultSha256:reference.sha256,expectedSourceSha256:reference.source.sourceSha256,...(roi?{roi}:{})};
}
export function ocrRegion(origin:OcrOrigin,draft:OcrDraft):OcrRoi{return ocrRequest(origin,draft).roi??[0,0,origin.source.coordinateFrame.width,origin.source.coordinateFrame.height];}
export function ocrContextKey(origin:OcrOrigin,draft:OcrDraft):string{return JSON.stringify([geoSourceKey(origin),ocrRegion(origin,draft)]);}
export function ocrDraftFromRegion(origin:OcrOrigin,value:unknown):OcrDraft{
  const roi=roiValue(origin,value),full:OcrRoi=[0,0,origin.source.coordinateFrame.width,origin.source.coordinateFrame.height];
  return same(roi,full)?newOcrDraft():{useRoi:true,left:String(roi[0]),bottom:String(roi[1]),right:String(roi[2]),top:String(roi[3])};
}
export function ocrBackgroundRequest(origin:OcrOrigin,draft:OcrDraft,key:string,title:string){
  const selected=originValue(origin),roi=ocrRegion(selected,draft);
  return {idempotencyKey:key,title,sources:[{fileId:selected.fileId,sha256:selected.source.sourceSha256}],steps:[{id:"ocr",tool:OCR_TOOL,input:ocrRequest(selected,draft)}],
    metadata:{applicationKind:"cad-document-ocr",origin:selected,roi}};
}
export function readOcrJob(value:unknown):OcrJob|null{
  try{const job=record(value),meta=record(job.metadata);if(meta.applicationKind!=="cad-document-ocr"||!uuid(job.jobId)||!["queued","running","completed","failed","canceled"].includes(text(job.status))||typeof job.updatedAt!=="string"||!Number.isFinite(Date.parse(job.updatedAt)))return null;
    const origin=originValue(meta.origin),roi=roiValue(origin,meta.roi),refs=records(job.resultRefs);
    if(refs.length>1||refs.some(ref=>ref.stepId!=="ocr"||!uuid(ref.resultId)||!sha(ref.sha256)))return null;
    return {jobId:job.jobId,origin,roi,status:job.status as OcrJob["status"],updatedAt:job.updatedAt,resultRefs:refs.map(ref=>({stepId:"ocr",resultId:String(ref.resultId),sha256:String(ref.sha256)}))};
  }catch{return null;}
}
export function readOcrResult(value:unknown,origin:OcrOrigin,selectedRoi:OcrRoi):OcrResult{
  const wrapper=record(value),result=record(wrapper.result),source=record(result.source),original=record(result.origin),coverage=record(result.coverage),frame=origin.source.coordinateFrame;
  if(!uuid(wrapper.resultId)||!sha(wrapper.sha256)||result.ok!==true||result.kind!=="drawing_document_ocr"||result.schemaVersion!==1||result.status!=="text_candidates"||result.quantityEligible!==false||result.semanticCoverage!=="unavailable"
    ||new TextEncoder().encode(JSON.stringify(result)).length>48*1024||source.sourceScope!=="project_file"||source.fileId!==origin.fileId||source.resourceId!==origin.resourceId||source.sourceSha256!==origin.source.sourceSha256
    ||geoSourceKey({...origin,source:{sourceSha256:String(source.sourceSha256),coordinateFrame:source.coordinateFrame as OcrOrigin["source"]["coordinateFrame"]}})!==geoSourceKey(origin)
    ||original.resultId!==origin.resultId||original.sha256!==origin.sha256||original.toolName!=="agent.inspect_drawing_document"||!same(roiValue(origin,record(result.region).pagePoints),roiValue(origin,selectedRoi))
    ||coverage.kind!=="bounded_region_text_candidates"||coverage.complete!==false||coverage.detectorLimit!==128||coverage.rowLimit!==64||!Array.isArray(coverage.workingPixelSize)||coverage.workingPixelSize.length!==2||coverage.workingPixelSize.some(v=>typeof v!=="number"||!Number.isSafeInteger(v)||v<1||v>960)||!Array.isArray(result.rows)||result.rows.length>64)return fail();
  const preview=record(result.previewArtifact);if(preview.resultId!==origin.resultId||preview.resultSha256!==origin.sha256||!sha(preview.sha256)||!Number.isSafeInteger(preview.artifactIndex)||Number(preview.artifactIndex)<0||preview.mediaType!=="image/png")return fail();
  const ids=new Set<string>(),rows:OcrRow[]=result.rows.map(value=>{const row=record(value);
    if(typeof row.rowId!=="string"||!/^ocr-text:[a-f0-9]{32}$/u.test(row.rowId)||ids.has(row.rowId)||typeof row.text!=="string"||!row.text.trim()||row.text.length>128||new TextEncoder().encode(row.text).length>192||/[\u0000-\u001f\u007f]/u.test(row.text)
      ||!finite(row.confidence)||row.confidence<0.5||row.confidence>1||typeof row.textTruncated!=="boolean"||row.quantityEligible!==false||!Array.isArray(row.pagePoints)||row.pagePoints.length!==4)return fail();
    ids.add(row.rowId);const points:Array<[number,number]>=row.pagePoints.map(value=>{if(!Array.isArray(value)||value.length!==2||!value.every(finite)||value[0]<0||value[0]>frame.width||value[1]<0||value[1]>frame.height)return fail();return [value[0],value[1]];});
    return {rowId:row.rowId,text:row.text,confidence:row.confidence,textTruncated:row.textTruncated,pagePoints:points,quantityEligible:false};});
  return {resultId:wrapper.resultId,resultSha256:wrapper.sha256,origin:originValue(origin),roi:roiValue(origin,selectedRoi),rows,coverage};
}
export function readOcrJobResult(value:unknown,job:OcrJob):OcrResult{
  const opened=record(value),current=readOcrJob(opened.job),entries=records(opened.results);
  if(!current||current.jobId!==job.jobId||current.status!=="completed"||current.resultRefs.length!==1||job.resultRefs.length>0&&!same(current.resultRefs,job.resultRefs)||!same(current.roi,job.roi)||geoSourceKey(current.origin)!==geoSourceKey(job.origin)||entries.length!==1)return fail();
  const ref=current.resultRefs[0]!,entry=entries[0]!;if(entry.stepId!=="ocr"||entry.resultId!==ref.resultId||entry.sha256!==ref.sha256)return fail();
  return readOcrResult(entry,job.origin,job.roi);
}
export function readOcrReceipts(value:unknown):OcrReceipt[]{
  if(value===null||value===undefined)return [];const state=record(value);exact(state,["kind","items"]);
  if(state.kind!=="cad-ocr-references.v1"||!Array.isArray(state.items)||state.items.length>OCR_STATE_ITEMS||new TextEncoder().encode(JSON.stringify(state)).length>OCR_STATE_BYTES)return fail();
  const seen=new Set<string>();return state.items.map(value=>{const item=record(value);exact(item,["origin","roi","resultId","resultSha256","savedAt"]);const origin=originValue(item.origin),roi=roiValue(origin,item.roi),key=geoSourceKey(origin);
    if(seen.has(key)||!uuid(item.resultId)||!sha(item.resultSha256)||typeof item.savedAt!=="string"||!/^\d{4}-\d{2}-\d{2}T/u.test(item.savedAt)||!Number.isFinite(Date.parse(item.savedAt)))return fail();seen.add(key);
    return {origin,roi,resultId:item.resultId,resultSha256:item.resultSha256,savedAt:item.savedAt};});
}
export function retainOcrReceipt(items:OcrReceipt[],receipt:OcrReceipt){const value={kind:"cad-ocr-references.v1",items:[receipt,...items.filter(item=>geoSourceKey(item.origin)!==geoSourceKey(receipt.origin))].slice(0,OCR_STATE_ITEMS)};readOcrReceipts(value);return value;}
export function matchingOcrReceipt(items:OcrReceipt[],origin:OcrOrigin):OcrReceipt|null{return items.find(item=>geoSourceKey(item.origin)===geoSourceKey(origin))??null;}
/** User explicitly copies text into a manual note; the recognition box and number are never measurements. */
export function addOcrManualNote(document:Record<string,unknown>,origin:OcrOrigin,row:OcrRow,label:string,id:string):Record<string,unknown>{
  if(document.schemaVersion!==1||document.sourceSha256!==origin.source.sourceSha256||geoSourceKey({...origin,source:{sourceSha256:String(document.sourceSha256),coordinateFrame:document.coordinateFrame as OcrOrigin["source"]["coordinateFrame"]}})!==geoSourceKey(origin))return fail();
  const current=record(document.current),categories=records(current.categories),marks=records(current.marks),categoryId="ocr-manual-note";
  if(marks.length>=200||marks.some(mark=>mark.id===id)||categories.length>=48&&!categories.some(category=>category.id===categoryId)
    ||categories.some(category=>category.id===categoryId&&category.kind!=="note")||!row.pagePoints.length||row.quantityEligible!==false||!id||id.length>80||!label.trim()||label.length>120)return fail();
  const point=row.pagePoints[0]!;
  return {...document,current:{...current,categories:categories.some(category=>category.id===categoryId)?categories:[...categories,{id:categoryId,name:label,kind:"note",color:"#d97706"}],
    marks:[...marks,{id,categoryId,kind:"note",points:[[point[0],point[1]]],text:row.text,tags:[]}]}};
}

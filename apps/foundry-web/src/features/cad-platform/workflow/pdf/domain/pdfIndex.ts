import {record,records,text,unwrapToolResponse} from "../../domain/value";
export const {PDF_POOLED_INDEX_SCHEMA,readPdfPooledIndexMetadata,pdfStoredQuerySchemaMatches}=(()=>{

/** Container identity only. Native records and the shared canvas retain their existing v1 contract. */
const PDF_POOLED_INDEX_SCHEMA='drawing-document-index.v2' as const;
const nativeSchema='drawing-document-index.v1';
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/u.test(v);
function fail():never{throw new Error('The sealed pooled PDF index metadata changed.');}
function exact(v:Record<string,unknown>,keys:string[]){if(Object.keys(v).length!==keys.length||Object.keys(v).some(k=>!keys.includes(k)))fail();}
function integer(v:unknown,max:number,min=0):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)fail();return v;}
function str(v:unknown,max:number,min=0):string{if(typeof v!=='string'||v.length<min||v.length>max)fail();return v;}
const canonical=(v:unknown):string=>JSON.stringify(v&&typeof v==='object'?(Array.isArray(v)?v.map(x=>JSON.parse(canonical(x))):Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,JSON.parse(canonical(x))]))):v);
function namespace(v:unknown){if(typeof v!=='string')return fail();const m=/^(local|s3|oss):\/\/platform-blobs\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_-]+)\/([a-f0-9]{64})$/u.exec(v);if(!m||['.','..'].includes(m[2]!))return fail();return {owner:m[1]+'://platform-blobs/'+m[2],sha256:m[4]};}
function pdfStoredQuerySchemaMatches(storage:unknown,marker:unknown):boolean{return storage===PDF_POOLED_INDEX_SCHEMA?marker===PDF_POOLED_INDEX_SCHEMA:storage===undefined&&marker===undefined;}

/** Metadata verification at the application boundary, never a second geometry decoder. */
async function readPdfPooledIndexMetadata(value:unknown,inputExpected:{sourceSha256:string;pageNumber:number;frame:GeoFrame;parserProfile:unknown;parserVersion:unknown;summary:unknown;outerBlobRef:unknown;outerSha256:string}):Promise<void>{
 const expected=structuredClone(inputExpected),m=record(structuredClone(value)),h=record(m.header),s=record(m.summary),storage=record(m.storage);
 exact(m,['schemaVersion','header','coordinateFrame','summary','storage','quantityEligible']);
 exact(h,['type','schemaVersion','parserProfile','parserVersion','sourceSha256','pageNumber','pageCount','coordinateFrame','metadata']);
 exact(storage,['schemaVersion','payload','recordCount','expandedBytes','logicalRecordsSha256','chunkCount']);
 if(m.schemaVersion!==PDF_POOLED_INDEX_SCHEMA||m.quantityEligible!==false||h.type!=='header'||h.schemaVersion!==nativeSchema
  ||!sha(expected.sourceSha256)||h.sourceSha256!==expected.sourceSha256||h.pageNumber!==expected.pageNumber
  ||h.parserProfile!==expected.parserProfile||h.parserVersion!==expected.parserVersion)fail();
 str(h.parserProfile,256,1);str(h.parserVersion,64,1);integer(h.pageNumber,500,1);integer(h.pageCount,500,expected.pageNumber);
 if(!h.metadata||typeof h.metadata!=='object'||Array.isArray(h.metadata)||new TextEncoder().encode(JSON.stringify(h.metadata)).length>128*1024)fail();
 const frame=expected.frame,physical={coordinateSystem:frame.coordinateSystem,pageNumber:frame.pageNumber,width:frame.width,height:frame.height,rotation:frame.rotation,cropBox:[...frame.cropBox]};
 if(canonical(h.coordinateFrame)!==canonical(physical)||canonical(m.coordinateFrame)!==canonical(frame))fail();
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify({schemaVersion:'drawing-document-page-frame.v1',sourceSha256:expected.sourceSha256,...physical})));
 if([...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('')!==frame.pageFingerprint)fail();
 const summaryKeys=['type','recordCount','pathCount','segmentCount','textCount','textCharacters','imageCount','clipCount','contextCount','unsupportedItemCount','complete','coverageScope','fallbackReasons','geometryComplete','textComplete','clippingComplete'];
 exact(s,[...summaryKeys,...(Object.hasOwn(s,'resourceUsage')?['resourceUsage']:[])]);
 if(s.type!=='summary'||canonical(s)!==canonical(expected.summary))fail();
 for(const k of ['recordCount','pathCount','segmentCount','textCount','textCharacters','imageCount','clipCount','contextCount','unsupportedItemCount'])integer(s[k],10_000_000);
 integer(s.recordCount,1_000_000);for(const k of ['complete','geometryComplete','textComplete','clippingComplete'])if(typeof s[k]!=='boolean')fail();
 if(s.recordCount!==Number(s.segmentCount)+Number(s.textCount)+Number(s.imageCount)+Number(s.clipCount)+Number(s.contextCount)
  ||s.complete&&(s.unsupportedItemCount!==0||!s.geometryComplete||!s.textComplete))fail();
 str(s.coverageScope,512,1);if(!Array.isArray(s.fallbackReasons)||s.fallbackReasons.length>32)fail();for(const r of s.fallbackReasons)str(r,512);
 if(s.resourceUsage!==undefined){if(!s.resourceUsage||typeof s.resourceUsage!=='object'||Array.isArray(s.resourceUsage))fail();const usage=record(s.resourceUsage);if(Object.keys(usage).some(k=>!['peakRssKiB','cpuSeconds','protection'].includes(k)))fail();
  for(const k of ['peakRssKiB','cpuSeconds'])if(usage[k]!==undefined&&!(k==='peakRssKiB'&&usage[k]===null)&&(typeof usage[k]!=='number'||!Number.isFinite(usage[k])||Number(usage[k])<0))fail();if(usage.protection!==undefined)str(usage.protection,128);}
 const p=record(storage.payload);exact(p,['kind','blobRef','sha256','sizeBytes','mediaType']);
 const outer=namespace(expected.outerBlobRef),inner=namespace(p.blobRef);
 if(storage.schemaVersion!=='drawing-document-clip-pool-storage.v2'||p.kind!=='tool_result_artifact'||p.mediaType!=='application/json'||!sha(p.sha256)||p.sha256!==inner.sha256||outer.owner!==inner.owner||outer.sha256!==expected.outerSha256||!sha(storage.logicalRecordsSha256))fail();
 integer(p.sizeBytes,2*1024*1024,1);integer(storage.recordCount,1_000_000);integer(storage.expandedBytes,512*1024*1024);integer(storage.chunkCount,4096);
 if(storage.recordCount!==s.recordCount||(storage.recordCount===0)!==(storage.chunkCount===0)||(storage.recordCount===0)!==(storage.expandedBytes===0))fail();
}

return {PDF_POOLED_INDEX_SCHEMA,readPdfPooledIndexMetadata,pdfStoredQuerySchemaMatches};
})();
import {cadGeoreferenceOrigin,geoSourceKey,type GeoOrigin,type GeoFrame} from "../../domain/georeference";
import {readPdfTextMatchIndex,type PdfTextMatchCapability} from './pdfTextMatches';
import {readPdfNativeTextProfileQualifications,resolvePdfNativeTextProfileQualification,pdfNativeTextExtractionReceipt} from './pdfTextDirectory';
import type {PdfCompareSide} from './pdfComparison';
import type {CadAnalysisRun} from "../../domain/types";

export const PDF_NATIVE_TOOL="agent.inspect_drawing_document",PDF_NATIVE_JOB_KIND="cad-pdf-native-index";
const SCHEMA="drawing-document-index.v1",sha=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/u.test(v),uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(v);
const finite=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=1_000_000;
function fail():never{throw new Error("The native PDF page, index, source or query changed.");}
function count(v:unknown):number{if(typeof v!=="number"||!Number.isSafeInteger(v)||v<0)return fail();return v;}
function flag(v:unknown):boolean{if(typeof v!=="boolean")return fail();return v;}
const canonical=(value:unknown):string=>{const normalize=(v:unknown):unknown=>Array.isArray(v)?v.map(normalize):v&&typeof v==="object"?Object.fromEntries(Object.entries(v as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,normalize(x)])):v;return JSON.stringify(normalize(value));};
export type PdfNativeOrigin=GeoOrigin;
export type PdfFilterDraft={kind:"content"|"all"|"vector"|"text"|"image"|"clip"|"context";layer:string;text:string;useBounds:boolean;left:string;bottom:string;right:string;top:string};
export type PdfNativeRow={id:string;kind:Exclude<PdfFilterDraft["kind"],"all"|"content">;ordinal:number;layer:string;bounds:[number,number,number,number];text?:string;shape?:string;quantityEligible:false};
export type PdfNativeSource={fileId:string;resourceId:string;sourceSha256:string;pageNumber:number};
export type PdfNativeJob={jobId:string;source:PdfNativeSource;status:"queued"|"running"|"completed"|"failed"|"canceled";createdAt?:string;updatedAt:string;attempts?:number;failureReason?:"timeout"|"unknown";cancellationRequestedAt?:string;resultRefs:Array<{stepId:string;resultId:string;sha256:string}>};
export type PdfNativeIndex={storageSchemaVersion?:typeof PDF_POOLED_INDEX_SCHEMA;resultId:string;sha256:string;manifestSha256:string;artifactIndex:number;source:PdfNativeSource;frame:GeoFrame;parserProfile?:string;parserVersion?:string;recordCount:number;pathCount:number;segmentCount:number;textCount:number;textCharacters:number;imageCount:number;clipCount:number;contextCount:number;complete:boolean;geometryComplete:boolean;textComplete:boolean;clippingComplete:boolean;fallbackReasons:string[];unsupportedRendering:string[];layers:string[];layerCount:number;layersTruncated:boolean;textLayersAvailable:boolean};
export type PdfNativeQuery={storageSchemaVersion?:typeof PDF_POOLED_INDEX_SCHEMA;resultId:string;sha256:string;indexResultId:string;indexResultSha256:string;originKey:string;rows:PdfNativeRow[];nextCursor:string|null;terminal:boolean;totalRecords:number;filters:Record<string,unknown>;request:Record<string,unknown>;quantityEligible:false};
export function pdfNativeOrigin(run:CadAnalysisRun|undefined):PdfNativeOrigin|null{return cadGeoreferenceOrigin(run);}
export function pdfSource(origin:PdfNativeOrigin):PdfNativeSource{const parsed=JSON.parse(geoSourceKey(origin)) as PdfNativeOrigin;return {fileId:parsed.fileId,resourceId:parsed.resourceId,sourceSha256:parsed.source.sourceSha256,pageNumber:parsed.source.coordinateFrame.pageNumber};}
export function pdfSourceKey(source:PdfNativeSource):string{if(!source.fileId||!source.resourceId||!sha(source.sourceSha256)||!Number.isSafeInteger(source.pageNumber)||source.pageNumber<1||source.pageNumber>500)return fail();return JSON.stringify([source.fileId,source.resourceId,source.sourceSha256,source.pageNumber]);}
export function newPdfFilterDraft(origin?:PdfNativeOrigin|null):PdfFilterDraft{return {kind:"content",layer:"*",text:"",useBounds:false,left:"0",bottom:"0",right:String(origin?.source.coordinateFrame.width??""),top:String(origin?.source.coordinateFrame.height??"")};}
/** The sealed native inventory says nothing about lettering visible only as outlines or pixels. */
export function pdfNativeTextInventoryState(index:Pick<PdfNativeIndex,"complete"|"textComplete"|"textCount"|"textCharacters">|null|undefined):"notRead"|"incomplete"|"unknown"|"empty"|"present"{
  if(!index)return "notRead";
  if(typeof index.complete!=="boolean"||typeof index.textComplete!=="boolean")return "unknown";
  if(!index.complete||!index.textComplete)return "incomplete";
  if(!Number.isSafeInteger(index.textCount)||index.textCount<0||!Number.isSafeInteger(index.textCharacters)||index.textCharacters<0||index.textCount===0&&index.textCharacters>0)return "unknown";
  return index.textCharacters===0?"empty":"present";
}
export function pdfIndexBackgroundRequest(origin:PdfNativeOrigin,key:string,title:string){
  const source=pdfSource(origin);if(!uuid(key)||!title.trim()||title.length>120)return fail();
  return {idempotencyKey:key,title,sources:[{fileId:source.fileId,sha256:source.sourceSha256}],steps:[{id:"index",tool:PDF_NATIVE_TOOL,input:{operation:"index",fileId:source.fileId,expectedSourceSha256:source.sourceSha256,pageNumber:source.pageNumber}}],metadata:{applicationKind:PDF_NATIVE_JOB_KIND,source}};
}
export function readPdfNativeJob(value:unknown):PdfNativeJob|null{try{
  const job=record(value),meta=record(job.metadata),s=record(meta.source);if(meta.applicationKind!==PDF_NATIVE_JOB_KIND||!uuid(job.jobId)||!["queued","running","completed","failed","canceled"].includes(text(job.status))||typeof job.updatedAt!=="string"||!Number.isFinite(Date.parse(job.updatedAt)))return null;
  const source={fileId:text(s.fileId),resourceId:text(s.resourceId),sourceSha256:text(s.sourceSha256),pageNumber:Number(s.pageNumber)};pdfSourceKey(source);
  const refs=records(job.resultRefs);if(refs.length>1||refs.some(ref=>ref.stepId!=="index"||!uuid(ref.resultId)||!sha(ref.sha256))||job.cancellationRequestedAt!==undefined&&(typeof job.cancellationRequestedAt!=="string"||!Number.isFinite(Date.parse(job.cancellationRequestedAt))))return null;
  return {jobId:job.jobId,source,status:job.status as PdfNativeJob["status"],updatedAt:job.updatedAt,...(typeof job.createdAt==="string"&&Number.isFinite(Date.parse(job.createdAt))?{createdAt:job.createdAt}:{}),...(Number.isSafeInteger(job.attempts)&&Number(job.attempts)>=0?{attempts:Number(job.attempts)}:{}),...(job.status==="failed"?{failureReason:job.error==="The PDF page exceeded its bounded native indexing deadline."?"timeout" as const:"unknown" as const}:{}),...(typeof job.cancellationRequestedAt==="string"?{cancellationRequestedAt:job.cancellationRequestedAt}:{}),resultRefs:refs.map(ref=>({stepId:"index",resultId:String(ref.resultId),sha256:String(ref.sha256)}))};
}catch{return null;}}
/** Mirrors the durable task retry gate; unknown counts never imply a fresh allowance. */
export function pdfNativeJobRetryState(job:Pick<PdfNativeJob,"status"|"attempts">):"ready"|"limit"|"unknown"|"unavailable"{
  if(job.status!=="failed")return "unavailable";
  if(typeof job.attempts!=="number"||!Number.isSafeInteger(job.attempts)||job.attempts<0)return "unknown";
  return job.attempts>=3?"limit":"ready";
}
/** Stable presentation only. Source identity and the full pending set are not truncated. */
export function pdfNativeJobsForSource(jobs:readonly PdfNativeJob[],sourceKey:string):PdfNativeJob[]{
  const validTime=(value:string|undefined)=>value&&Number.isFinite(Date.parse(value))?Date.parse(value):0;
  return jobs.filter(job=>pdfSourceKey(job.source)===sourceKey).sort((a,b)=>{
    const updated=validTime(b.updatedAt)-validTime(a.updatedAt);if(updated)return updated;
    const primary=validTime(b.createdAt??b.updatedAt)-validTime(a.createdAt??a.updatedAt);if(primary)return primary;
    return a.jobId<b.jobId?-1:a.jobId>b.jobId?1:0;
  });
}
export function pdfNativeJobResult(value:unknown,job:PdfNativeJob){const opened=record(value),actual=readPdfNativeJob(opened.job),ref=job.resultRefs.find(ref=>ref.stepId==="index"),result=records(opened.results).find(result=>result.stepId==="index");
  if(!actual||actual.jobId!==job.jobId||actual.status!=="completed"||pdfSourceKey(actual.source)!==pdfSourceKey(job.source)||!ref||!result||result.resultId!==ref.resultId||result.sha256!==ref.sha256)return fail();return result;}
export function pdfIndexManifestReference(value:unknown,origin:PdfNativeOrigin){
  const response=unwrapToolResponse(value),result=response.result,s=record(result.source),p=record(result.page),index=record(result.index),artifacts=records(result.artifacts),artifact=artifacts[Number(index.artifactIndex)],payload=record(artifact?.payload),wanted=pdfSource(origin);
  if(!uuid(response.resultId)||!sha(response.sha256)||result.kind!=="drawing_document"||result.operation!=="index"||result.quantityEligible!==false||s.sourceScope!=="project_file"||s.fileId!==wanted.fileId||s.resourceId!==wanted.resourceId||s.sourceSha256!==wanted.sourceSha256
    ||![SCHEMA,PDF_POOLED_INDEX_SCHEMA].includes(String(index.schemaVersion))||!sha(index.manifestSha256)||!Number.isSafeInteger(index.artifactIndex)||Number(index.artifactIndex)<0||artifact?.kind!=="drawing_document_index"||artifact.pageNumber!==wanted.pageNumber||artifact.sourceSha256!==wanted.sourceSha256
    ||payload.kind!=="tool_result_artifact"||payload.sha256!==index.manifestSha256||payload.mediaType!=="application/json"||count(payload.sizeBytes)<1||Number(payload.sizeBytes)>2*1024*1024)return fail();
  const frame=p.coordinateFrame as GeoFrame;geoSourceKey({...origin,source:{sourceSha256:wanted.sourceSha256,coordinateFrame:frame}});
  if(frame.pageNumber!==wanted.pageNumber||canonical(artifact.coordinateFrame)!==canonical(frame))return fail();
  return {response,source:wanted,frame,manifestSha256:index.manifestSha256,artifactIndex:Number(index.artifactIndex),sizeBytes:Number(payload.sizeBytes),...(index.schemaVersion===PDF_POOLED_INDEX_SCHEMA?{storageSchemaVersion:PDF_POOLED_INDEX_SCHEMA}:{})};
}
export async function readPdfNativeIndex(value:unknown,bytes:Uint8Array,origin:PdfNativeOrigin):Promise<PdfNativeIndex>{
  value=jsonSnapshot(value,256*1024);origin=jsonSnapshot(origin,16*1024);if(!(bytes instanceof Uint8Array))return fail();bytes=new Uint8Array(bytes);
  const ref=pdfIndexManifestReference(value,origin);if(!(bytes instanceof Uint8Array)||bytes.byteLength!==ref.sizeBytes)return fail();
  const digest=[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes as Uint8Array<ArrayBuffer>))].map(n=>n.toString(16).padStart(2,"0")).join("");if(digest!==ref.manifestSha256)return fail();
  const m=record(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes))),h=record(m.header),summary=record(m.summary),metadata=record(h.metadata),optional=record(metadata.optionalContent);
  if(m.schemaVersion!==(ref.storageSchemaVersion??SCHEMA)||m.quantityEligible!==false||h.sourceSha256!==ref.source.sourceSha256||h.pageNumber!==ref.source.pageNumber||canonical(m.coordinateFrame)!==canonical(ref.frame))return fail();
  if(ref.storageSchemaVersion===PDF_POOLED_INDEX_SCHEMA){const sealedIndex=record(ref.response.result.index),payload=record(records(ref.response.result.artifacts)[ref.artifactIndex]?.payload);await readPdfPooledIndexMetadata(m,{sourceSha256:ref.source.sourceSha256,pageNumber:ref.source.pageNumber,frame:ref.frame,parserProfile:sealedIndex.parserProfile,parserVersion:record(ref.response.result.document).parserVersion,summary:sealedIndex.summary,outerBlobRef:payload.blobRef,outerSha256:ref.manifestSha256});}
  const layerCount=count(optional.groupCount),groups=records(optional.groups),groupsTruncated=flag(optional.groupsTruncated),namesTruncated=optional.namesTruncated===true;
  const layers=groups.map(group=>text(group.name)).filter(name=>!!name&&(!namesTruncated||name.length<160)),layersTruncated=groupsTruncated||namesTruncated;
  if(groups.length>64||groups.length>layerCount||!groupsTruncated&&groups.length!==layerCount||!Array.isArray(summary.fallbackReasons)||!Array.isArray(metadata.unsupportedRendering))return fail();
  const index:PdfNativeIndex={...(ref.storageSchemaVersion?{storageSchemaVersion:ref.storageSchemaVersion}:{}),resultId:ref.response.resultId,sha256:ref.response.sha256!,manifestSha256:ref.manifestSha256,artifactIndex:ref.artifactIndex,source:ref.source,frame:ref.frame,...(typeof h.parserProfile==="string"?{parserProfile:h.parserProfile}:{}),...(typeof h.parserVersion==="string"?{parserVersion:h.parserVersion}:{}),
    recordCount:count(summary.recordCount),pathCount:count(summary.pathCount),segmentCount:count(summary.segmentCount),textCount:count(summary.textCount),textCharacters:count(summary.textCharacters),imageCount:count(summary.imageCount),clipCount:count(summary.clipCount),contextCount:count(summary.contextCount),
    complete:flag(summary.complete),geometryComplete:flag(summary.geometryComplete),textComplete:flag(summary.textComplete),clippingComplete:flag(summary.clippingComplete),fallbackReasons:summary.fallbackReasons.map(text),unsupportedRendering:metadata.unsupportedRendering.map(text),layers:[...new Set(layers)],layerCount,layersTruncated,textLayersAvailable:record(metadata.availability).nativeTextLayers===true};
  if(index.recordCount!==index.segmentCount+index.textCount+index.imageCount+index.clipCount+index.contextCount||index.complete&&(!index.geometryComplete||!index.textComplete))return fail();return index;
}
function coordinate(value:string):number{if(!value.trim()||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/iu.test(value.trim()))return fail();const number=Number(value);return finite(number)?number:fail();}
export function pdfQueryBounds(origin:PdfNativeOrigin,draft:PdfFilterDraft):[number,number,number,number]|undefined{if(!draft.useBounds)return undefined;const b:[number,number,number,number]=[coordinate(draft.left),coordinate(draft.bottom),coordinate(draft.right),coordinate(draft.top)],f=origin.source.coordinateFrame;if(b[0]<0||b[1]<0||b[2]>f.width||b[3]>f.height||b[0]>=b[2]||b[1]>=b[3])return fail();return b;}
export function pdfNativeQueryRequest(index:PdfNativeIndex,origin:PdfNativeOrigin,draft:PdfFilterDraft,search=false,cursor?:string){
  if(pdfSourceKey(index.source)!==pdfSourceKey(pdfSource(origin))||!uuid(index.resultId)||!sha(index.sha256)||!draft.text.trim()&&search||draft.text.length>256)return fail();
  const rotation=(origin.source.coordinateFrame.rotation-index.frame.rotation+360)%360,bounds=pdfQueryBounds(origin,draft),layer=draft.layer==="*"?undefined:draft.layer===""?"":draft.layer.startsWith("name:")?decodeURIComponent(draft.layer.slice(5)):fail();
  return {operation:search?"search":"query",indexResultId:index.resultId,indexResultSha256:index.sha256,fileId:index.source.fileId,expectedSourceSha256:index.source.sourceSha256,pageNumber:index.source.pageNumber,rotation,
    ...(search?{text:draft.text.trim(),kinds:["text"]}:draft.kind==="content"?{kinds:["vector","text","image"]}:draft.kind!=="all"?{kinds:[draft.kind]}:{}),...(layer!==undefined?{layer}:{}),...(bounds?{bounds}:{}),limit:256,...(cursor?{cursor}:{})};
}
export function readPdfNativeQuery(value:unknown,index:PdfNativeIndex,origin:PdfNativeOrigin,request:Record<string,unknown>):PdfNativeQuery{
  const response=unwrapToolResponse(value),r=response.result,s=record(r.source),q=record(r.query),coverage=record(q.coverage),f=record(q.filters);
  const source=pdfSource(origin),expectedFilters={rotation:request.rotation,...(request.kinds?{kinds:[...new Set(request.kinds as string[])].sort()}:{}),...(request.bounds?{bounds:request.bounds}:{}),...(request.layer!==undefined?{layer:request.layer}:{}),...(request.text?{text:String(request.text).normalize("NFKC").toLocaleLowerCase("en-US")}:{})};
  const normalizedFilters={...f,...(Array.isArray(f.kinds)?{kinds:[...new Set(f.kinds)].sort()}:{}),...(typeof f.text==="string"?{text:f.text.normalize("NFKC").toLocaleLowerCase("en-US")}:{})};
  if(!uuid(response.resultId)||!sha(response.sha256)||r.kind!=="drawing_document"||r.operation!==request.operation||r.quantityEligible!==false||s.sourceScope!=="project_file"||s.fileId!==source.fileId||s.resourceId!==source.resourceId||s.sourceSha256!==source.sourceSha256
    ||q.schemaVersion!==SCHEMA||!pdfStoredQuerySchemaMatches(index.storageSchemaVersion,q.storageSchemaVersion)||q.indexResultId!==index.resultId||q.indexManifestSha256!==index.manifestSha256||q.quantityEligible!==false||canonical(normalizedFilters)!==canonical(expectedFilters)
    ||geoSourceKey({...origin,source:{sourceSha256:source.sourceSha256,coordinateFrame:q.coordinateFrame as GeoFrame}})!==geoSourceKey(origin)||!Array.isArray(q.records)||q.records.length>512
    ||coverage.indexComplete!==index.complete||coverage.totalRecordCount!==index.recordCount||coverage.loadedRecordCount!==q.records.length||coverage.semanticCoverage!=="unavailable"
    ||typeof q.pageComplete!=="boolean"||q.nextCursor!==null&&(typeof q.nextCursor!=="string"||!q.nextCursor||q.nextCursor===request.cursor)||q.pageComplete===(q.nextCursor!==null))return fail();
  const ids=new Set<string>(),rows:PdfNativeRow[]=q.records.map(value=>{const row=record(value),kind=text(row.kind);if(!["vector","text","image","clip","context"].includes(kind)||typeof row.id!=="string"||!new RegExp(`^pdf-${kind}:[a-f0-9]{64}$`,"u").test(row.id)||ids.has(row.id)||row.quantityEligible!==false||!Array.isArray(row.bounds)||row.bounds.length!==4||!row.bounds.every(finite)||typeof row.layer!=="string")return fail();ids.add(row.id);
    if(row.bounds[0]>row.bounds[2]||row.bounds[1]>row.bounds[3]||count(row.ordinal)>=index.recordCount)return fail();
    return {id:row.id,kind:kind as PdfNativeRow["kind"],ordinal:count(row.ordinal),layer:row.layer,bounds:[...row.bounds] as PdfNativeRow["bounds"],...(row.kind==="text"?{text:text(row.text)}:{}),...(row.shape?{shape:text(row.shape)}:{}),quantityEligible:false};});
  return {...(index.storageSchemaVersion?{storageSchemaVersion:index.storageSchemaVersion}:{}),resultId:response.resultId,sha256:response.sha256!,indexResultId:index.resultId,indexResultSha256:index.sha256,originKey:geoSourceKey(origin),rows,nextCursor:q.nextCursor as string|null,terminal:q.pageComplete,totalRecords:index.recordCount,filters:f,request:{...request},quantityEligible:false};
}
export function pdfNativePreview(index:PdfNativeIndex|null,query:PdfNativeQuery|null,origin:PdfNativeOrigin|null,focusId:string,shown:boolean){if(!shown||!index||!query||!origin||query.originKey!==geoSourceKey(origin)||query.indexResultId!==index.resultId)return undefined;
  if(focusId&&!query.rows.some(row=>row.id===focusId))return fail();return {indexResultId:index.resultId,indexResultSha256:index.sha256,queryResultId:query.resultId,queryResultSha256:query.sha256,...(focusId?{focusRecordIds:[focusId]}:{})};}
export function pdfNativeFallback(index:PdfNativeIndex|null,query:PdfNativeQuery|null,focusId=""):"inspectFirst"|"incomplete"|"outlined"|"scanned"|"mixedRegion"|"unmapped"|"nativeAvailable"{
  if(!index)return "inspectFirst";if(!index.complete||!index.geometryComplete)return "incomplete";
  if(index.textCharacters===0&&index.segmentCount>0)return "outlined";if(index.textCharacters===0&&index.imageCount>0)return "scanned";
  if(index.fallbackReasons.includes("unmapped_native_text")&&query?.rows.some(row=>row.kind==="text"&&/[\u0000\uFFFD]/u.test(row.text??"")&&(row.id===focusId||!!query.filters.bounds)))return "unmapped";
  // Absence is proved only by a complete, unfiltered-by-kind ROI query that actually contains an image.
  // An empty keyword search, final pagination batch or page-global image count proves no such absence.
  if(index.imageCount>0&&query?.terminal&&!query.request.cursor&&query.filters.bounds&&!query.filters.text&&!query.filters.kinds&&query.rows.some(row=>row.kind==="image")&&!query.rows.some(row=>row.kind==="text"))return "mixedRegion";
  return "nativeAvailable";
}

/** The receipt here binds the existing extraction source. Path-review authority is a separate published mode/runtime gate. */
export const PDF_NATIVE_PATH_MODE="sealed_index_path_v1",PDF_NATIVE_PATH_PROFILE="pymupdf:1.27.2.3:513fdb1fa8c856934c6c215fdf086f3a338d2c4179a20b13725354c632603e62";
const PATH_EXTRACTION="4c518af1e8f9030330a36e789d90336314291844ed39327d4fa6c41179091885";
export type PdfNativePathCapability={key:string;version:number;receipt:string};
export type PdfNativePathSummary={status:"complete"|"unavailable";seed:{id:string;ordinal:number};proofResult:{resultId:string;sha256:string};code?:string;primaryPathId?:string;pathRecordCount?:number;dependencyRecordCount?:number;proofRecordCount?:number;verifiedPathCount?:number;quantityEligible:false;sourceClosureProved:false;loadedPageComplete:false};
function exact(value:Record<string,unknown>,names:string[]){if(canonical(Object.keys(value).sort())!==canonical(names.slice().sort()))return fail();}
export function readPdfNativePathCapability(value:unknown):PdfNativePathCapability|null{
 const c=record(value),p=record(c.publicConfiguration),b=record(c.bindings),m=p.pdfNativePathReviewModes;
 if(!Number.isSafeInteger(c.version)||Number(c.version)<1||typeof b.projectId!=="string"||!b.projectId||typeof b.applicationResourceId!=="string"||!b.applicationResourceId
  ||!Array.isArray(b.resourceIds)||b.resourceIds.some(id=>typeof id!=="string"||!id)||new Set(b.resourceIds).size!==b.resourceIds.length
  ||!Array.isArray(b.tools)||!b.tools.includes(PDF_NATIVE_TOOL)||!sha(p.pdfNativeOperationsReceiptSha256)
  ||!Array.isArray(m)||m.length>8||m.some(mode=>typeof mode!=="string")||new Set(m).size!==m.length||!m.includes(PDF_NATIVE_PATH_MODE))return null;
 return {version:Number(c.version),receipt:p.pdfNativeOperationsReceiptSha256,key:canonical({version:c.version,projectId:b.projectId,applicationResourceId:b.applicationResourceId,resourceIds:b.resourceIds,tools:b.tools,modes:m,receipt:p.pdfNativeOperationsReceiptSha256})};
}
export function pdfNativePathSupported(index:PdfNativeIndex|null):boolean{return index?.storageSchemaVersion===undefined&&index?.parserProfile===PDF_NATIVE_PATH_PROFILE&&index.parserVersion==="1.27.2.3";}
/** A compact Host outcome, never iframe-supplied geometry or a whole-page completion proof. */
export function readPdfNativePathPreview(value:unknown,index:PdfNativeIndex,query:PdfNativeQuery,origin:PdfNativeOrigin,seedId:string):PdfNativePathSummary{
 const r=record(value),n=record(r.nativeSummary),p=record(n.pathReview),b=record(p.binding),seed=record(p.seed),proof=record(p.proofResult),selected=query.rows.find(row=>row.id===seedId);
 if(index.storageSchemaVersion!==undefined||!selected||selected.kind!=="vector"||r.opened!==true||n.indexResultId!==index.resultId||n.queryResultId!==query.resultId||p.schemaVersion!=="drawing-document-native-path-preview.v1"||p.mode!==PDF_NATIVE_PATH_MODE
  ||p.quantityEligible!==false||p.sourceClosureProved!==false||p.loadedPageComplete!==false||n.loadedPageComplete!==false||!uuid(proof.resultId)||!sha(proof.sha256))return fail();
 exact(seed,["id","ordinal"]);exact(proof,["resultId","sha256"]);
 const expected={indexResultId:index.resultId,indexResultSha256:index.sha256,indexManifestSha256:index.manifestSha256,fileId:index.source.fileId,sourceResourceId:index.source.resourceId,sourceSha256:index.source.sourceSha256,pageNumber:index.source.pageNumber,pageFingerprint:index.frame.pageFingerprint,parserProfile:index.parserProfile,extractionReceiptSha256:index.parserProfile===PDF_NATIVE_PATH_PROFILE?PATH_EXTRACTION:null,coordinateFrame:index.frame,queryResultId:query.resultId,queryResultSha256:query.sha256,viewCoordinateFrame:origin.source.coordinateFrame};
 if(canonical(b)!==canonical(expected)||seed.id!==selected.id||seed.ordinal!==selected.ordinal)return fail();
 const base=["schemaVersion","mode","binding","seed","proofResult","status","quantityEligible","sourceClosureProved","loadedPageComplete"];
 const result={status:p.status as PdfNativePathSummary["status"],seed:{id:selected.id,ordinal:selected.ordinal},proofResult:{resultId:proof.resultId,sha256:proof.sha256},quantityEligible:false as const,sourceClosureProved:false as const,loadedPageComplete:false as const};
 if(p.status==="unavailable"){
  exact(p,[...base,"code"]);if(!["source_profile_unqualified","native_index_incomplete","seed_mismatch","path_incomplete","context_unavailable","context_incoherent","requires_capacity","index_integrity","request_invalid"].includes(String(p.code)))return fail();
  return {...result,code:String(p.code)};
 }
 exact(p,[...base,"primaryPathId","pathRecordCount","dependencyRecordCount","proofRecordCount","verifiedPathCount"]);
 if(p.status!=="complete"||!pdfNativePathSupported(index)||typeof p.primaryPathId!=="string"||!/^pdf-path:[a-f0-9]{64}$/u.test(p.primaryPathId)
  ||count(p.pathRecordCount)<1||Number(p.pathRecordCount)>256||count(p.dependencyRecordCount)>256||count(p.proofRecordCount)>256||count(p.verifiedPathCount)<1||Number(p.verifiedPathCount)>17
  ||Number(p.pathRecordCount)+Number(p.dependencyRecordCount)>Number(p.proofRecordCount))return fail();
 return {...result,primaryPathId:p.primaryPathId,pathRecordCount:Number(p.pathRecordCount),dependencyRecordCount:Number(p.dependencyRecordCount),proofRecordCount:Number(p.proofRecordCount),verifiedPathCount:Number(p.verifiedPathCount)};
}

export const PDF_NATIVE_INDEX_REUSE_MODE="sealed_index_catalog_v1",PDF_NATIVE_INDEX_CATALOG_SCHEMA="free-application-drawing-document-index-catalog.v1";
export type PdfNativeIndexReuseCapability={key:string;indexExpectation:PdfTextMatchCapability};
export type PdfNativeIndexChoice={storageSchemaVersion?:typeof PDF_POOLED_INDEX_SCHEMA;resultId:string;sha256:string;createdAt:string;parserProfile:string;parserVersion:string;recordCount:number;complete:boolean;geometryComplete:boolean;textComplete:boolean;clippingComplete:boolean};
export type PdfNativeIndexCatalogRequest={sourceResourceId:string;fileId:string;expectedSourceSha256:string;pageNumber:number;limit:number;cursor?:string};
export type PdfNativeIndexCatalog={request:PdfNativeIndexCatalogRequest;items:PdfNativeIndexChoice[];nextCursor:string|null;scannedCount:number;hasNext:boolean;catalogRevisionSha256:string;capabilityKey:string;originKey:string};
export class PdfNativeIndexReuseError extends Error{constructor(readonly reason:"invalid"|"changed"|"unsupported"="invalid"){super("The authorized native index catalog or selected source changed.");}}
const reuseFail=(reason:"invalid"|"changed"|"unsupported"="invalid"):never=>{throw new PdfNativeIndexReuseError(reason);};
function jsonSnapshot<T>(value:T,maxBytes:number):T{let nodes=0;const seen=new Set<object>();function visit(v:unknown,depth:number):void{if(++nodes>100_000||depth>24)return reuseFail();if(v===null||typeof v==="string"||typeof v==="boolean")return;if(typeof v==="number"){if(!Number.isFinite(v))return reuseFail();return;}if(!v||typeof v!=="object"||seen.has(v))return reuseFail();seen.add(v);if(Array.isArray(v)){if(Reflect.ownKeys(v).length!==v.length+1)return reuseFail();for(let i=0;i<v.length;i++){const slot=Object.getOwnPropertyDescriptor(v,String(i));if(!slot||!Object.hasOwn(slot,"value"))return reuseFail();visit(slot.value,depth+1);}}else{if(Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)return reuseFail();for(const slot of Object.values(Object.getOwnPropertyDescriptors(v))){if(!Object.hasOwn(slot,"value"))return reuseFail();visit(slot.value,depth+1);}}seen.delete(v);}visit(value,0);const json=JSON.stringify(value);if(new TextEncoder().encode(json).byteLength>maxBytes)return reuseFail();return JSON.parse(json) as T;}
export function readPdfNativeIndexReuseCapability(value:unknown):PdfNativeIndexReuseCapability|null{try{
 const c=record(jsonSnapshot(value,128*1024)),p=record(c.publicConfiguration),b=record(c.bindings),m=p.pdfNativeIndexReuseModes;
 if(!Number.isSafeInteger(c.version)||Number(c.version)<1||typeof b.projectId!=="string"||!b.projectId||typeof b.applicationResourceId!=="string"||!b.applicationResourceId
  ||!Array.isArray(b.resourceIds)||b.resourceIds.length>1000||b.resourceIds.some(id=>typeof id!=="string"||!id)||new Set(b.resourceIds).size!==b.resourceIds.length
  ||!Array.isArray(b.tools)||!b.tools.includes(PDF_NATIVE_TOOL)||!sha(p.pdfNativeOperationsReceiptSha256)||!Array.isArray(m)||m.length>8||m.some(mode=>typeof mode!=="string")||new Set(m).size!==m.length||!m.includes(PDF_NATIVE_INDEX_REUSE_MODE))return null;
 const qualifications=Object.hasOwn(p,"pdfNativeTextProfileQualifications")?readPdfNativeTextProfileQualifications(p.pdfNativeTextProfileQualifications):undefined,directoryModeEnabled=Array.isArray(p.pdfNativeTextSearchModes)&&p.pdfNativeTextSearchModes.includes("sealed_text_directory_v1");
 const data={version:Number(c.version),projectId:b.projectId,applicationResourceId:b.applicationResourceId,resourceIds:[...b.resourceIds] as string[],releaseReceiptSha256:p.pdfNativeOperationsReceiptSha256,
  ...(qualifications!==undefined?{profileQualifications:qualifications,...(directoryModeEnabled?{directoryModeEnabled:true as const}:{})}:directoryModeEnabled&&sha(p.pdfNativeTextDirectoryProducerReceiptSha256)?{directoryProducerReceiptSha256:p.pdfNativeTextDirectoryProducerReceiptSha256}:{})};
 const key=canonical({mode:m,...data});
 // This is a sealed-index reader expectation, not a search_matches permission. Host operation gates remain independent.
 return {key,indexExpectation:{...data,key}};
 }catch{return null;}}
export function pdfNativeIndexCatalogRequest(origin:PdfNativeOrigin,cursor?:string):PdfNativeIndexCatalogRequest{
 const s=pdfSource(origin);if(cursor!==undefined&&(typeof cursor!=="string"||!cursor||cursor.length>2048))return reuseFail();return {sourceResourceId:s.resourceId,fileId:s.fileId,expectedSourceSha256:s.sourceSha256,pageNumber:s.pageNumber,limit:8,...(cursor?{cursor}:{})};
}
export function readPdfNativeIndexCatalog(value:unknown,origin:PdfNativeOrigin,capability:PdfNativeIndexReuseCapability,request:PdfNativeIndexCatalogRequest,priorIds:readonly string[]=[]):PdfNativeIndexCatalog{
 const v=record(jsonSnapshot(value,64*1024)),source=record(v.source),page=record(v.page),expected=pdfSource(origin);exact(v,["schemaVersion","source","items","page","catalogRevisionSha256","quantityEligible"]);exact(source,["resourceId","fileId","sourceSha256","pageNumber"]);exact(page,["nextCursor","limit","scannedCount","hasNext"]);
 if(canonical(request)!==canonical(pdfNativeIndexCatalogRequest(origin,request.cursor))||!capability.indexExpectation.resourceIds.includes(expected.resourceId)||v.schemaVersion!==PDF_NATIVE_INDEX_CATALOG_SCHEMA||!sha(v.catalogRevisionSha256)||v.quantityEligible!==false
  ||source.resourceId!==expected.resourceId||source.fileId!==expected.fileId||source.sourceSha256!==expected.sourceSha256||source.pageNumber!==expected.pageNumber
  ||!Array.isArray(v.items)||v.items.length>request.limit||page.limit!==request.limit||typeof page.hasNext!=="boolean"||page.hasNext!==(page.nextCursor!==null)
  ||page.nextCursor!==null&&(typeof page.nextCursor!=="string"||!page.nextCursor||page.nextCursor.length>2048||page.nextCursor===request.cursor)
  ||!Number.isSafeInteger(page.scannedCount)||Number(page.scannedCount)<v.items.length||Number(page.scannedCount)>request.limit||page.hasNext&&Number(page.scannedCount)===0)return reuseFail();
 const ids=new Set(priorIds),items=v.items.map(value=>{const item=record(value);exact(item,["resultId","sha256","createdAt","parserProfile","parserVersion","recordCount","complete","geometryComplete","textComplete","clippingComplete",...(Object.hasOwn(item,"storageSchemaVersion")?["storageSchemaVersion"]:[])]);if(Object.hasOwn(item,"storageSchemaVersion")&&item.storageSchemaVersion!==PDF_POOLED_INDEX_SCHEMA)return reuseFail();
  if(!uuid(item.resultId)||!sha(item.sha256)||ids.has(item.resultId)||typeof item.createdAt!=="string"||!Number.isFinite(Date.parse(item.createdAt))||new Date(item.createdAt).toISOString()!==item.createdAt||typeof item.parserProfile!=="string"||!item.parserProfile||item.parserProfile.length>256||typeof item.parserVersion!=="string"||!item.parserVersion||item.parserVersion.length>64
   ||!Number.isSafeInteger(item.recordCount)||Number(item.recordCount)<0||Number(item.recordCount)>1_000_000
   ||["complete","geometryComplete","textComplete","clippingComplete"].some(k=>typeof item[k]!=="boolean")||item.complete===true&&(item.geometryComplete!==true||item.textComplete!==true))return reuseFail();ids.add(item.resultId);return item as PdfNativeIndexChoice;});
 return {request:{...request},items,nextCursor:page.nextCursor as string|null,scannedCount:Number(page.scannedCount),hasNext:page.hasNext,catalogRevisionSha256:v.catalogRevisionSha256 as string,capabilityKey:capability.key,originKey:geoSourceKey(origin)};
}
/** Fresh open/manifest grants, not catalog metadata, authorize reuse. The displayed extra rotation is applied once. */
export async function readReusedPdfNativeIndex(value:unknown,bytes:unknown,inputOrigin:PdfNativeOrigin,inputChoice:PdfNativeIndexChoice,inputCapability:PdfNativeIndexReuseCapability,inputPage:unknown,expectedSizeBytes?:number):Promise<PdfNativeIndex>{
 const origin=jsonSnapshot(inputOrigin,16*1024),choice=jsonSnapshot(inputChoice,16*1024),capability=jsonSnapshot(inputCapability,128*1024),opened=jsonSnapshot(value,256*1024),pageOpened=jsonSnapshot(inputPage,256*1024);
 if(!(bytes instanceof Uint8Array))return reuseFail();if(!choice.complete||!choice.textComplete)return reuseFail("unsupported");if(choice.storageSchemaVersion===undefined&&!pdfNativeTextExtractionReceipt(choice.parserProfile,capability.indexExpectation.profileQualifications))return reuseFail("unsupported");if(choice.storageSchemaVersion!==undefined&&choice.storageSchemaVersion!==PDF_POOLED_INDEX_SCHEMA)return reuseFail();const immutableBytes=new Uint8Array(bytes),ref=pdfIndexManifestReference(opened,origin),response=ref.response,source=record(response.result.source),f=ref.frame,view=origin.source.coordinateFrame;
 if(ref.storageSchemaVersion!==choice.storageSchemaVersion||response.resultId!==choice.resultId||response.sha256!==choice.sha256||response.result.projectId!==capability.indexExpectation.projectId||source.projectId!==capability.indexExpectation.projectId||!capability.indexExpectation.resourceIds.includes(origin.resourceId)
  ||typeof source.fileName!=="string"||!source.fileName||!Number.isSafeInteger(source.sizeBytes)||Number(source.sizeBytes)<1||expectedSizeBytes!==undefined&&source.sizeBytes!==expectedSizeBytes)return reuseFail();
 const extra=(view.rotation-f.rotation+360)%360,swaps=extra===90||extra===270;
 if(view.pageNumber!==f.pageNumber||view.width!==(swaps?f.height:f.width)||view.height!==(swaps?f.width:f.height)||canonical(view.cropBox)!==canonical(f.cropBox))return reuseFail();
 const pageResponse=unwrapToolResponse(pageOpened),page=pageResponse.result,ps=record(page.source),pp=record(page.page),documentPageCount=record(page.document).pageCount;
 if(pageResponse.resultId!==origin.resultId||pageResponse.sha256!==origin.sha256||page.ok!==true||page.kind!=="drawing_document"||page.operation!=="page"||page.quantityEligible!==false||page.projectId!==capability.indexExpectation.projectId
  ||ps.sourceScope!=="project_file"||ps.projectId!==source.projectId||ps.fileId!==origin.fileId||ps.resourceId!==origin.resourceId||ps.sourceSha256!==origin.source.sourceSha256||ps.sizeBytes!==source.sizeBytes
  ||canonical(pp.coordinateFrame)!==canonical(view)||["pageNumber","pageFingerprint","rotation","width","height"].some(k=>pp[k]!==record(view)[k])||canonical(pp.cropBox)!==canonical(view.cropBox)
  ||!Number.isSafeInteger(documentPageCount)||Number(documentPageCount)<f.pageNumber||Number(documentPageCount)>500||record(response.result.document).pageCount!==undefined&&record(response.result.document).pageCount!==documentPageCount)return reuseFail();
 const pageArtifacts=records(page.artifacts).filter(a=>{const p=record(a.payload);return a.kind==="drawing_document_page"&&a.sourceSha256===origin.source.sourceSha256&&a.pageNumber===view.pageNumber&&a.pageFingerprint===view.pageFingerprint&&canonical(a.coordinateFrame)===canonical(view)
  &&a.width===view.width&&a.height===view.height&&p.kind==="tool_result_artifact"&&p.mediaType==="image/png"&&sha(p.sha256)&&Number.isSafeInteger(p.sizeBytes)&&Number(p.sizeBytes)>=33&&Number(p.sizeBytes)<=6*1024*1024
  &&Number.isSafeInteger(a.pixelWidth)&&Number(a.pixelWidth)>0&&Number.isSafeInteger(a.pixelHeight)&&Number(a.pixelHeight)>0&&Number(a.pixelWidth)*Number(a.pixelHeight)<=4_010_000;});if(pageArtifacts.length!==1)return reuseFail();
 const physical=(frame:GeoFrame)=>({coordinateSystem:frame.coordinateSystem,pageNumber:frame.pageNumber,width:frame.width,height:frame.height,rotation:frame.rotation,cropBox:[...frame.cropBox]});
 for(const frame of [f,view]){const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify({schemaVersion:"drawing-document-page-frame.v1",sourceSha256:origin.source.sourceSha256,...physical(frame)})));if([...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("")!==frame.pageFingerprint)return reuseFail();}
 // Index validation uses its canonical frame; the independently bound existing page artifact remains in its displayed frame.
 const side:PdfCompareSide={file:{fileId:origin.fileId,name:source.fileName,resourceId:origin.resourceId,sha256:origin.source.sourceSha256,sizeBytes:Number(source.sizeBytes)},number:f.pageNumber,pageCount:Number(documentPageCount),frame:f,resultId:origin.resultId,sha256:origin.sha256,artifact:pageArtifacts[0]!,url:"",index:{sourceResourceId:origin.resourceId,fileId:origin.fileId,expectedSourceSha256:origin.source.sourceSha256,pageNumber:f.pageNumber,indexResultId:choice.resultId,indexResultSha256:choice.sha256},indexManifestSha256:ref.manifestSha256};
 await readPdfTextMatchIndex(opened,immutableBytes,side,capability.indexExpectation);
 const index=await readPdfNativeIndex(opened,immutableBytes,origin);
 if(index.storageSchemaVersion!==choice.storageSchemaVersion||index.parserProfile!==choice.parserProfile||index.parserVersion!==choice.parserVersion||index.recordCount!==choice.recordCount||index.complete!==choice.complete||index.geometryComplete!==choice.geometryComplete||index.textComplete!==choice.textComplete||index.clippingComplete!==choice.clippingComplete)return reuseFail("changed");
 return index;
}

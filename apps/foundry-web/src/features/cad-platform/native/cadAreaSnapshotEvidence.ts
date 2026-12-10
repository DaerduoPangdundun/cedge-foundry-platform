import {buildingQuantityAreaSnapshotPage} from '../workflow/domain/buildingQuantities';
const MAX_RAW=32*1024*1024;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const sourceKeys=['organizationId','spaceId','projectId','resourceId','resourceType','fileId','fileName','sourceSha256','sizeBytes','catalogSha256','unitPolicySha256','engine'];
export function sameCadAreaSource(a:unknown,b:Record<string,unknown>):boolean{
 if(!object(a)||Object.keys(a).length!==sourceKeys.length||Object.keys(b).length!==sourceKeys.length)return false;
 return sourceKeys.every(key=>Object.hasOwn(a,key)&&Object.hasOwn(b,key)&&(key==='engine'?object(a.engine)&&object(b.engine)&&Object.keys(a.engine).length===2&&Object.keys(b.engine).length===2&&a.engine.provider===b.engine.provider&&a.engine.revision===b.engine.revision:a[key]===b[key]));
}
export type CadAreaReviewCounts=Readonly<{sourceBoundary:number;lineFace:number;inferredClosure:number;requiresBoundaryReview:number}>;
export type CadAreaEvidenceSummary={candidateRows:number;unitUnknownRows:number;pages:number;reviewCounts:CadAreaReviewCounts;professionalBoqComplete:false;evidenceFormat?:'cad_complete_area_evidence.v1'|'cad_complete_area_evidence.v2';outlineInventoryComplete?:boolean|null};

const MAX_STREAM_RAW=512*1024*1024,MAX_RECORD=2*1024*1024+256;
const exact=(value:Record<string,unknown>,keys:readonly string[])=>Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const claims=(value:Record<string,unknown>)=>value.candidateOnly===true&&value.quantityEligible===false&&value.scopeAdditive===false&&value.professionalBoqComplete===false;
const parse=(text:string):unknown=>{try{return JSON.parse(text);}catch{throw Error('Invalid area evidence JSON.');}};
function inventoryReview(source:Record<string,unknown>,rowCount:number,snapshotId:string,signal:AbortSignal,maxPages:number){
 let offset=0,unknown=0,pages=0,complete=false,fields:string|undefined,policy:string|undefined,assembly:string|undefined,outlineComplete:boolean|null=null;
 const ids=new Set<string>(),encoder=new TextEncoder(),reviewCounts={sourceBoundary:0,lineFace:0,inferredClosure:0,requiresBoundaryReview:0};
 const selected={projectId:String(source.projectId),resourceId:String(source.resourceId),fileId:String(source.fileId)};
 return {
  page(page:unknown){
   if(complete||pages>=maxPages)throw Error('Area evidence has extra pages or exceeds its page capacity.');
   signal.throwIfAborted();
   if(!object(page)||!sameCadAreaSource(page.source,source)||!Array.isArray(page.fields)||page.fields.length>256||!Array.isArray(page.records)||page.records.length>200
    ||page.candidateOnly!==true||page.quantityEligible!==false||!object(page.coverage)||page.coverage.sourceTable!=='spaces'||page.coverage.scopeAdditive!==false||page.coverage.drawingBoqComplete!==false)throw Error('Area evidence page provenance changed.');
   const names=new Set<string>();for(const field of page.fields){if(!object(field)||typeof field.name!=='string'||!field.name||typeof field.type!=='string'||names.has(field.name))throw Error('Area evidence fields changed.');names.add(field.name);}
   const currentFields=JSON.stringify(page.fields);if(fields!==undefined&&fields!==currentFields)throw Error('Area evidence fields changed.');fields=currentFields;
   const currentPolicy=JSON.stringify([page.schema,page.projectionVersion,page.ruleVersion,page.ruleCatalogSha256]);if(policy!==undefined&&policy!==currentPolicy)throw Error('Area evidence rule policy changed.');policy=currentPolicy;
   for(const row of page.records){
    if(!object(row)||Object.keys(row).length!==names.size||Object.entries(row).some(([key,value])=>!names.has(key)||typeof value!=='string'||encoder.encode(value).length>32768)
     ||typeof row.objectId!=='string'||!/^[A-Za-z0-9_.:-]{1,256}$/u.test(row.objectId)||row.objectId!==row.sourceRowId||ids.has(row.objectId)||row.quantityEligible!=='false'||row.scopeAdditive!=='false'||row.approvedQuantity!==''||row.installationQuantity!=='')throw Error('Area evidence row identity or claims changed.');
    ids.add(row.objectId);
   }
   const decoded=buildingQuantityAreaSnapshotPage(page,String(source.sourceSha256),offset,snapshotId,selected);
   const currentAssembly=JSON.stringify(decoded.areaAssemblyReview??null);if(assembly!==undefined&&assembly!==currentAssembly)throw Error('Area evidence assembly coverage changed.');assembly=currentAssembly;
   outlineComplete=decoded.areaAssemblyReview?.outlineInventoryCompleteWithinDeclaredPolicy??null;
   for(const row of decoded.items){
    const review=row.areaReview;
    if(!review||!['source_boundary','line_face_review','inferred_closure_review'].includes(String(review.status))
      ||typeof review.requiresBoundaryReview!=='boolean'||!Number.isSafeInteger(review.syntheticClosureCount)||Number(review.syntheticClosureCount)<0
      ||(review.status==='inferred_closure_review')!==(Number(review.syntheticClosureCount)>0)
      ||review.status!=='source_boundary'&&!review.requiresBoundaryReview)throw Error('Area evidence boundary review classification changed.');
    if(review.status==='source_boundary')reviewCounts.sourceBoundary++;
    else if(review.status==='line_face_review')reviewCounts.lineFace++;
    else reviewCounts.inferredClosure++;
    if(review.requiresBoundaryReview)reviewCounts.requiresBoundaryReview++;
   }
   if(decoded.total!==rowCount||decoded.next!==(offset+decoded.items.length<rowCount?offset+decoded.items.length:null))throw Error('Area evidence is truncated or reordered.');
   offset+=decoded.items.length;unknown+=decoded.items.filter(row=>row.unitUnknown).length;
   pages++;complete=decoded.next===null;
  },
  finish():CadAreaEvidenceSummary{
   if(!complete||pages<1||offset!==rowCount||ids.size!==offset)throw Error('Area evidence inventory is incomplete.');
   signal.throwIfAborted();return Object.freeze({candidateRows:offset,unitUnknownRows:unknown,pages,reviewCounts:Object.freeze(reviewCounts),outlineInventoryComplete:outlineComplete,professionalBoqComplete:false});
  }
 };
}
function reviewLegacy(body:unknown,source:Record<string,unknown>,signal:AbortSignal){
  if(!object(body)||body.kind!=='cad_complete_area_evidence.v1'||body.table!=='building_area_objects'||!sameCadAreaSource(body.source,source)
    ||body.rowInventoryComplete!==true||body.candidateOnly!==true||body.quantityEligible!==false||body.scopeAdditive!==false||body.professionalBoqComplete!==false
    ||!Number.isSafeInteger(body.rowCount)||Number(body.rowCount)<0||Number(body.rowCount)>10000||!Array.isArray(body.pages)||body.pages.length<1||body.pages.length>50
    ||typeof body.snapshotId!=='string'||!/^cad-building-quantities:[a-f0-9]{64}$/u.test(body.snapshotId))throw Error('Complete area evidence identity or capacity changed.');

 const inventory=inventoryReview(source,Number(body.rowCount),String(body.snapshotId),signal,50);
 for(const page of body.pages)inventory.page(page);
 return Object.freeze({...inventory.finish(),evidenceFormat:'cad_complete_area_evidence.v1' as const});
}
/** v2 verifies bounded JSONL page records; v1 remains bounded to32MiB for retained files.
 * Both formats retain the same source, business-page and final inventory proof. */
export async function reviewCadAreaSnapshot(bytes:Uint8Array<ArrayBuffer>,source:Record<string,unknown>,signal:AbortSignal):Promise<CadAreaEvidenceSummary>{
 signal.throwIfAborted();if(bytes.byteLength>MAX_RAW)throw Error('Area compressed evidence exceeds32MiB.');
 if(typeof DecompressionStream==='undefined')throw Error('gzip decompression is unavailable in this client.');
 const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
 const abort=()=>{void reader.cancel(signal.reason).catch(()=>{});};signal.addEventListener('abort',abort,{once:true});
 const legacy:Uint8Array[]=[],parts:Uint8Array[]=[];let mode:'unknown'|'legacy'|'v2'='unknown',rawBytes=0,lineBytes=0;
 let header:Record<string,unknown>|undefined,inventory:ReturnType<typeof inventoryReview>|undefined,summary:CadAreaEvidenceSummary|undefined;
 const append=(part:Uint8Array)=>{
  lineBytes+=part.length;
  if(lineBytes>(mode==='v2'?MAX_RECORD:MAX_RAW))throw Error(mode==='v2'?'Area evidence record exceeds its bounded capacity.':'Area evidence exceeds its 32 MiB decompression capacity.');
  if(part.length)parts.push(part);
 };
 const record=async()=>{
  const raw=new Uint8Array(lineBytes);let offset=0;for(const part of parts){raw.set(part,offset);offset+=part.length;}parts.length=0;lineBytes=0;
  let text:string;try{text=new TextDecoder('utf-8',{fatal:true}).decode(raw);}finally{raw.fill(0);}
  if(mode==='unknown'){
   let value:unknown;try{value=JSON.parse(text);}catch{/* Retained v1 files may be pretty-printed JSON. */}
   if(!object(value)||value.kind!=='cad_complete_area_evidence.v2'){mode='legacy';return;}
   if(!exact(value,['kind','source','table','snapshotId','rowCount','candidateOnly','quantityEligible','scopeAdditive','professionalBoqComplete'])||!claims(value)
    ||!sameCadAreaSource(value.source,source)||value.table!=='building_area_objects'||!Number.isSafeInteger(value.rowCount)||Number(value.rowCount)<0||Number(value.rowCount)>100000
    ||typeof value.snapshotId!=='string'||!/^cad-building-quantities:[a-f0-9]{64}$/u.test(value.snapshotId))throw Error('Area stream header identity or capacity changed.');
   mode='v2';header=value;legacy.length=0;inventory=inventoryReview(source,Number(value.rowCount),value.snapshotId,signal,2000);return;
  }
  const value=parse(text);
  if(summary||!object(value))throw Error('Area stream has data after its footer or an invalid record.');
  if(value.kind==='cad_complete_area_page.v2'&&exact(value,['kind','page'])){
   inventory!.page(value.page);
   // Yield between bounded pages so scope timers and explicit cancellation run.
   await new Promise<void>(resolve=>setTimeout(resolve,0));signal.throwIfAborted();return;
  }
  if(value.kind!=='cad_complete_area_end.v2'||!exact(value,['kind','sourceSha256','snapshotId','rowCount','pageCount','rowInventoryComplete','candidateOnly','quantityEligible','scopeAdditive','professionalBoqComplete'])
   ||!claims(value)||value.rowInventoryComplete!==true||value.sourceSha256!==source.sourceSha256||value.snapshotId!==header!.snapshotId||value.rowCount!==header!.rowCount)throw Error('Area stream footer identity or claims changed.');
  const reviewed=inventory!.finish();if(value.pageCount!==reviewed.pages)throw Error('Area stream footer page count changed.');summary=reviewed;
 };
 try{
  for(;;){
   signal.throwIfAborted();const next=await reader.read();signal.throwIfAborted();if(next.done)break;
   rawBytes+=next.value.length;if(rawBytes>MAX_STREAM_RAW)throw Error('Area evidence exceeds its 512 MiB stream capacity.');
   if((mode as string)!=='v2')legacy.push(next.value);
   if((mode as string)==='legacy'){if(rawBytes>MAX_RAW)throw Error('Area evidence exceeds its 32 MiB decompression capacity.');continue;}
   let start=0,end:number;
   while((end=next.value.indexOf(10,start))>=0){
    append(next.value.subarray(start,end));await record();start=end+1;
    if((mode as string)==='legacy')break;
   }
   if((mode as string)!=='legacy')append(next.value.subarray(start));
   else if(rawBytes>MAX_RAW)throw Error('Area evidence exceeds its 32 MiB decompression capacity.');
  }
  signal.throwIfAborted();
  if((mode as string)==='v2'){
   if(lineBytes||!summary)throw Error('Area stream ended before its complete footer.');
   return Object.freeze({...summary,evidenceFormat:'cad_complete_area_evidence.v2' as const});
  }
  if(rawBytes>MAX_RAW)throw Error('Area evidence exceeds its 32 MiB decompression capacity.');
  const raw=new Uint8Array(rawBytes);let offset=0;for(const part of legacy){raw.set(part,offset);offset+=part.length;}
  try{return reviewLegacy(parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)),source,signal);}finally{raw.fill(0);}
 }finally{
  signal.removeEventListener('abort',abort);void reader.cancel().catch(()=>{});reader.releaseLock();
  for(const part of parts)part.fill(0);for(const part of legacy)part.fill(0);
 }
}

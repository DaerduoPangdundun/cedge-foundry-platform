import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadQuantityPins,CadQuantityCall} from './cadMcpQuantities';
const WINDOW=16384,MAX_EVIDENCE=16*1024*1024,MAX_PAGE=32*1024*1024,OP='platform.cad.query.v1';
const BUNDLE_HEADER=8192;
export type CadSourceEvidencePage={table:string;fields:{name:string}[];records:Record<string,string>[];page:{snapshotId:string};source:Record<string,unknown>;coverage:Record<string,unknown>};
export type CadSourceEvidenceProfile=Readonly<{table:'quantity_primitives'|'spaces'|'entities';idField:'quantityId'|'spaceId'|'entityId';idsField:'quantityIds'|'spaceIds'|'entityIds';evidenceField:'evidenceJson'|'identityEvidenceJson'|'geometryJson';idPattern:RegExp;bundleMagic:string;bundleSchema:string;bundleMediaType:string;exportSchema:string;bundleReceiptIds:string}>;
const quantityProfile:CadSourceEvidenceProfile=Object.freeze({table:'quantity_primitives',idField:'quantityId',idsField:'quantityIds',evidenceField:'evidenceJson',idPattern:/^cad-quantity:[a-f0-9]{32}$/,bundleMagic:'CEDGE-CAD-EVIDENCE-V1\n',bundleSchema:'cad-quantity-evidence-bundle.v1',bundleMediaType:'application/vnd.cedge.cad-quantity-evidence-bundle',exportSchema:'cad-quantity-evidence-export.v1',bundleReceiptIds:'bundleQuantityIds'});
const areaProfile:CadSourceEvidenceProfile=Object.freeze({table:'spaces',idField:'spaceId',idsField:'spaceIds',evidenceField:'identityEvidenceJson',idPattern:/^cad-space:[a-f0-9]{32}$/,bundleMagic:'CEDGE-CAD-AREA-EVIDENCE-V1\n',bundleSchema:'cad-area-evidence-bundle.v1',bundleMediaType:'application/vnd.cedge.cad-area-evidence-bundle',exportSchema:'cad-area-evidence-export.v1',bundleReceiptIds:'bundleSpaceIds'});
const entityProfile:CadSourceEvidenceProfile=Object.freeze({table:'entities',idField:'entityId',idsField:'entityIds',evidenceField:'geometryJson',idPattern:/^cad-entity:[a-f0-9]{32}$/,bundleMagic:'CEDGE-CAD-ENTITY-EVIDENCE-V1\n',bundleSchema:'cad-entity-evidence-bundle.v1',bundleMediaType:'application/vnd.cedge.cad-entity-evidence-bundle',exportSchema:'cad-entity-evidence-export.v1',bundleReceiptIds:'bundleEntityIds'});
export const cadSourceEvidenceProfile=(table:string)=>table==='quantity_primitives'?quantityProfile:table==='spaces'?areaProfile:table==='entities'?entityProfile:undefined;
function evidenceText(profile:CadSourceEvidenceProfile,text:string,file:CadProjectDrawing){
 const value:unknown=JSON.parse(text);if(profile.table==='spaces'&&(!record(value)||value.sourceSha256!==file.sha256))fail('area original JSON source digest changed.');
}
export type CadEvidenceProgress={completed:number;total:number;bytes:number};
export type CadSourceEvidenceExport<T extends CadSourceEvidencePage=CadSourceEvidencePage>={page:T;evidenceDelivery:Record<string,unknown>};
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const hash=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
function fail(message:string):never{throw Error(`MCP CAD evidence ${message}`);}
function canonical(value:unknown):string{const sort=(v:unknown):unknown=>Array.isArray(v)?v.map(sort):record(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,sort(item)])):v;return JSON.stringify(sort(value));}
async function digest(bytes:Uint8Array){const buffer=new ArrayBuffer(bytes.length);new Uint8Array(buffer).set(bytes);return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),v=>v.toString(16).padStart(2,'0')).join('');}
type Representation={compression:'identity'|'gzip';rawBytes:number;rawSha256:string;rawMediaType:string};
function representation(window:Record<string,unknown>,requested:'identity'|'gzip'):Representation{
 const codec=window.compression??'identity';if(codec!==requested)fail('compression changed from its authorized request.');
 if(window.mediaType!==(codec==='gzip'?'application/gzip':'application/json; charset=utf-8'))fail('representation media type changed.');
 const hasRaw=window.uncompressedBytes!==undefined||window.uncompressedSha256!==undefined||window.uncompressedMediaType!==undefined;
 if(codec==='gzip'||hasRaw){
  if(!Number.isSafeInteger(window.uncompressedBytes)||Number(window.uncompressedBytes)<1||Number(window.uncompressedBytes)>MAX_EVIDENCE||!hash(window.uncompressedSha256)||window.uncompressedMediaType!=='application/json; charset=utf-8')fail('uncompressed descriptor is invalid or exceeds 16 MiB.');
  if(codec==='identity'&&(window.uncompressedBytes!==window.totalBytes||window.uncompressedSha256!==window.sha256))fail('identity descriptor does not match its original bytes.');
  return {compression:requested,rawBytes:Number(window.uncompressedBytes),rawSha256:window.uncompressedSha256,rawMediaType:window.uncompressedMediaType};
 }
 return {compression:'identity',rawBytes:Number(window.totalBytes),rawSha256:String(window.sha256),rawMediaType:'application/json; charset=utf-8'};
}
async function inflateEvidence(bytes:Uint8Array,descriptor:Representation,signal?:AbortSignal,maximumBytes=MAX_EVIDENCE):Promise<Uint8Array>{
 signal?.throwIfAborted();if(typeof DecompressionStream==='undefined')fail('gzip decompression is unavailable in this client.');
 const input=new Uint8Array(bytes.length);input.set(bytes);
 const reader=new Blob([input.buffer]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
 const output=new Uint8Array(descriptor.rawBytes);let offset=0;
 const abort=()=>{void reader.cancel(signal?.reason).catch(()=>{});};signal?.addEventListener('abort',abort,{once:true});
 try{for(;;){signal?.throwIfAborted();const next=await reader.read();signal?.throwIfAborted();if(next.done)break;
   if(offset+next.value.length>output.length||offset+next.value.length>maximumBytes)fail('actual decompression exceeds its original byte budget.');
   output.set(next.value,offset);offset+=next.value.length;
 }}finally{signal?.removeEventListener('abort',abort);void reader.cancel().catch(()=>{});reader.releaseLock();}
 if(offset!==descriptor.rawBytes)fail('decompressed size changed.');return output;
}

export function assertCadSourceEvidenceSource(source:unknown,projectId:string,file:CadProjectDrawing,pins:CadQuantityPins){
 if(!hash(file.sha256)||!hash(pins.expectedCatalogSha256)||!hash(pins.expectedUnitPolicySha256)||!hash(pins.expectedEngineRevision)||!record(source)||source.projectId!==projectId||source.resourceId!==file.resourceId||source.resourceType!=='upload-files'||source.fileId!==file.fileId||source.fileName!==file.name||source.sourceSha256!==file.sha256||source.catalogSha256!==pins.expectedCatalogSha256||source.unitPolicySha256!==pins.expectedUnitPolicySha256||!record(source.engine)||source.engine.revision!==pins.expectedEngineRevision)fail('source or authority pins changed.');
}
/** Validate server-issued references; never execute arbitrary operation names or merge supplied arguments. */
export function cadSourceEvidenceRequests(page:CadSourceEvidencePage,projectId:string,file:CadProjectDrawing,pins:CadQuantityPins):Map<string,Record<string,unknown>>{
 const profile=cadSourceEvidenceProfile(page.table);
 const metadata=page.coverage.evidence,requests=new Map<string,Record<string,unknown>>();
 assertCadSourceEvidenceSource(page.source,projectId,file,pins);
 if(profile!==undefined){
  const seen=new Set<string>();
  for(const row of page.records){
   const id=row[profile.idField];if(typeof id!=='string'||!profile.idPattern.test(id)||seen.has(id))fail('source identity is invalid or duplicated.');
   seen.add(id);
  }
 }
 if(metadata===undefined)return requests;
 if(!profile||!record(metadata)||metadata.field!==profile.evidenceField||metadata.delivery!=='not_requested'||metadata.complete!==false||!Array.isArray(metadata.readRequests)||metadata.readRequests.length!==page.records.length)fail('references are invalid or incomplete.');
 for(let i=0;i<page.records.length;i++){
  const row=page.records[i]!,item=metadata.readRequests[i],id=row[profile.idField];
  if(typeof id!=='string'||!profile.idPattern.test(id)||requests.has(id)||!record(item)||item[profile.idField]!==id||item.operation!==OP)fail('reference identity or operation changed.');
  const supplied=record(item.arguments)&&record(item.arguments.evidenceWindow)?item.arguments.evidenceWindow:undefined;
  if(!supplied||supplied.compression!==undefined&&supplied.compression!=='identity'&&supplied.compression!=='gzip')fail('reference compression is unsupported.');
  const args={table:profile.table,fileId:file.fileId,sourceSha256:file.sha256,...pins,filters:{[profile.idField]:id},evidenceWindow:{offset:0,length:WINDOW,...(supplied.compression!==undefined?{compression:supplied.compression}:{})}};
  if(canonical(item.arguments)!==canonical(args))fail('reference arguments or scope changed.');
  requests.set(id,args);
 }
 cadSourceEvidenceBundleRequests(page,projectId,file,pins);
 return requests;
}

function cadSourceEvidenceBundleRequests(page:CadSourceEvidencePage,projectId:string,file:CadProjectDrawing,pins:CadQuantityPins):Array<{rowIds:string[];arguments:Record<string,unknown>}>{
 const profile=cadSourceEvidenceProfile(page.table);if(!profile)fail('bundle source table is unsupported.');
 assertCadSourceEvidenceSource(page.source,projectId,file,pins);
 const metadata=page.coverage.evidence;if(!record(metadata)||metadata.bundleReadRequests===undefined)return [];
 const supplied=metadata.bundleReadRequests;
 if(!Array.isArray(supplied)||supplied.length!==Math.ceil(page.records.length/20))fail('bundle references are incomplete.');
 return supplied.map((item,index)=>{
  const rowIds=page.records.slice(index*20,(index+1)*20).map(row=>row[profile.idField]!);
  const args={table:profile.table,fileId:file.fileId,sourceSha256:file.sha256,...pins,filters:{[profile.idField]:rowIds},evidenceBundleWindow:{offset:0,length:WINDOW}};
  if(!rowIds.length||!record(item)||item.operation!==OP||canonical(item[profile.idsField])!==canonical(rowIds)||canonical(item.arguments)!==canonical(args))fail('bundle reference identity, operation or arguments changed.');
  return {rowIds,arguments:args};
 });
}

type BundleEvidence={text:string;bytes:number;receipt:Record<string,unknown>};
type BundleHydration={records:Map<string,BundleEvidence>;calls:number;fallbackProbeCalls:0|1};
function bundleDescriptor(window:Record<string,unknown>){
 const {content,chunkSha256,offset,returnedBytes,nextOffset,eof,complete,...descriptor}=window;
 return canonical(descriptor);
}
async function hydrateSourceEvidenceBundles(call:CadQuantityCall,pins:CadQuantityPins,projectId:string,file:CadProjectDrawing,page:Pick<CadSourceEvidencePage,'table'|'source'|'records'>,
 bundles:ReturnType<typeof cadSourceEvidenceBundleRequests>,signal?:AbortSignal,onProgress?:(progress:CadEvidenceProgress)=>void):Promise<BundleHydration>{
 const profile=cadSourceEvidenceProfile(page.table);if(!profile)fail('bundle source table is unsupported.');
 const BUNDLE_MAGIC=profile.bundleMagic,BUNDLE_RAW=MAX_PAGE+BUNDLE_HEADER+BUNDLE_MAGIC.length+4,BUNDLE_WIRE=BUNDLE_RAW+64*1024;
 if(typeof DecompressionStream==='undefined')fail('gzip decompression is unavailable in this client.');
 const results=new Map<string,BundleEvidence>();let originalTotal=0,calls=0;
 for(const bundle of bundles){
  signal?.throwIfAborted();calls++;
  const response=await call(OP,bundle.arguments,signal);signal?.throwIfAborted();
  if(!record(response)||response.catalogSha256!==pins.expectedCatalogSha256||response.unitPolicySha256!==pins.expectedUnitPolicySha256||!record(response.engine)||response.engine.revision!==pins.expectedEngineRevision||!record(response.value))fail('bundle window authority changed.');
  const body=response.value,window=body.evidenceBundle;assertCadSourceEvidenceSource(body.source,projectId,file,pins);
  if(body.table!==profile.table||canonical(body.source)!==canonical(page.source)||canonical(body[profile.idsField])!==canonical(bundle.rowIds)||body.candidateOnly!==true||body.quantityEligible!==false||!record(window)
   ||window.schema!==profile.bundleSchema||window.field!==profile.evidenceField||window.compression!=='gzip'||window.mediaType!=='application/gzip'||window.encoding!=='base64'
   ||window.maximumWindowBytes!==WINDOW||window.maximumEvidenceBytes!==MAX_EVIDENCE||window.maximumBundleEvidenceBytes!==MAX_PAGE||window.maximumBundleUncompressedBytes!==BUNDLE_RAW||window.maximumBundleBytes!==BUNDLE_WIRE||window.maximumHeaderBytes!==BUNDLE_HEADER
   ||!hash(window.sha256)||!hash(window.chunkSha256)||!hash(window.uncompressedSha256)||window.uncompressedMediaType!==profile.bundleMediaType
   ||typeof window.snapshotId!=='string'||!window.snapshotId||window.snapshotId.length>512||window.offset!==0||!Number.isSafeInteger(window.totalBytes)||Number(window.totalBytes)<1||Number(window.totalBytes)>BUNDLE_WIRE
   ||!Number.isSafeInteger(window.uncompressedBytes)||Number(window.uncompressedBytes)<BUNDLE_MAGIC.length+5||Number(window.uncompressedBytes)>BUNDLE_RAW||!Number.isSafeInteger(window.originalEvidenceBytes)||Number(window.originalEvidenceBytes)<1||Number(window.originalEvidenceBytes)>MAX_PAGE
   ||typeof window.content!=='string'||window.content.length>4*Math.ceil(WINDOW/3)||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(window.content))fail('bundle window identity, encoding or bounds are invalid.');
  if(Number(window.originalEvidenceBytes)<bundle.rowIds.length||Number(window.originalEvidenceBytes)>bundle.rowIds.length*MAX_EVIDENCE)fail('bundle original-byte descriptor cannot satisfy its entry count and per-entry budget.');
  const declaredHeaderBytes=Number(window.uncompressedBytes)-Number(window.originalEvidenceBytes)-BUNDLE_MAGIC.length-4;
  const minimumHeaderBytes=new TextEncoder().encode(JSON.stringify({schema:profile.bundleSchema,entries:bundle.rowIds.map((rowId,index)=>({[profile.idField]:rowId,offset:index,sizeBytes:1,sha256:'0'.repeat(64)}))})).length;
  if(!Number.isSafeInteger(declaredHeaderBytes)||declaredHeaderBytes<minimumHeaderBytes||declaredHeaderBytes>BUNDLE_HEADER)fail('bundle original-byte and header descriptors are inconsistent.');
  if(originalTotal+Number(window.originalEvidenceBytes)>MAX_PAGE)fail('bundle export exceeds 32 MiB of original evidence; narrow the selection.');
  const firstChunk=Uint8Array.from(atob(window.content),value=>value.charCodeAt(0));
  if(!firstChunk.length||firstChunk.length!==Math.min(WINDOW,Number(window.totalBytes))||firstChunk.length!==window.returnedBytes||btoa(String.fromCharCode(...firstChunk))!==window.content||await digest(firstChunk)!==window.chunkSha256)fail('bundle chunk integrity or progress changed.');
  const complete=firstChunk.length===window.totalBytes;
  if(window.nextOffset!==(complete?null:firstChunk.length)||window.eof!==complete||window.complete!==complete)fail('bundle window pagination changed.');
  signal?.throwIfAborted();
  // Continue the same bounded representation instead of discarding it and rereading every row.
  const wire=complete?firstChunk:new Uint8Array(Number(window.totalBytes));
  if(!complete)wire.set(firstChunk);
  let offset=firstChunk.length;
  while(offset<wire.length){
   signal?.throwIfAborted();calls++;
   const input={...bundle.arguments,expectedSnapshotId:window.snapshotId,evidenceBundleWindow:{offset,length:WINDOW,expectedSha256:window.sha256}};
   const response=await call(OP,input,signal);signal?.throwIfAborted();
   if(!record(response)||response.catalogSha256!==pins.expectedCatalogSha256||response.unitPolicySha256!==pins.expectedUnitPolicySha256||!record(response.engine)||response.engine.revision!==pins.expectedEngineRevision||!record(response.value))fail('bundle continuation authority changed.');
   const body=response.value,next=body.evidenceBundle;assertCadSourceEvidenceSource(body.source,projectId,file,pins);
   if(body.table!==profile.table||canonical(body.source)!==canonical(page.source)||canonical(body[profile.idsField])!==canonical(bundle.rowIds)||body.candidateOnly!==true||body.quantityEligible!==false||!record(next)
    ||bundleDescriptor(next)!==bundleDescriptor(window)||next.offset!==offset||!hash(next.chunkSha256)||typeof next.content!=='string'||next.content.length>4*Math.ceil(WINDOW/3)
    ||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(next.content))fail('bundle continuation source, descriptor or offset changed.');
   const chunk=Uint8Array.from(atob(next.content),value=>value.charCodeAt(0)),end=offset+chunk.length;
   if(chunk.length!==Math.min(WINDOW,wire.length-offset)||chunk.length!==next.returnedBytes||btoa(String.fromCharCode(...chunk))!==next.content||await digest(chunk)!==next.chunkSha256)fail('bundle continuation chunk integrity or progress changed.');
   if(next.nextOffset!==(end<wire.length?end:null)||next.eof!==(end===wire.length)||next.complete!==false)fail('bundle continuation pagination changed.');
   signal?.throwIfAborted();wire.set(chunk,offset);offset=end;
  }
  if(await digest(wire)!==window.sha256)fail('complete bundle SHA-256 check failed.');
  const raw=await inflateEvidence(wire,{compression:'gzip',rawBytes:Number(window.uncompressedBytes),rawSha256:window.uncompressedSha256,rawMediaType:profile.bundleMediaType},signal,BUNDLE_RAW);
  signal?.throwIfAborted();if(await digest(raw)!==window.uncompressedSha256)fail('complete uncompressed bundle SHA-256 check failed.');
  const decode=(bytes:Uint8Array)=>new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes),prefix=BUNDLE_MAGIC.length;
  if(decode(raw.subarray(0,prefix))!==BUNDLE_MAGIC)fail('bundle format signature changed.');
  const headerBytes=new DataView(raw.buffer,raw.byteOffset+prefix,4).getUint32(0,false);
  if(headerBytes!==declaredHeaderBytes||prefix+4+headerBytes>=raw.length)fail('bundle header length differs from its original-byte descriptor.');
  const header:unknown=JSON.parse(decode(raw.subarray(prefix+4,prefix+4+headerBytes)));
  if(!record(header)||header.schema!==profile.bundleSchema||!Array.isArray(header.entries)||header.entries.length!==bundle.rowIds.length)fail('bundle entry inventory changed.');
  let entryOffset=0;const bodyOffset=prefix+4+headerBytes;
  for(const [index,item] of header.entries.entries()){
   signal?.throwIfAborted();const rowId=bundle.rowIds[index]!;
   if(!record(item)||item[profile.idField]!==rowId||results.has(rowId)||item.offset!==entryOffset||!Number.isSafeInteger(item.sizeBytes)||Number(item.sizeBytes)<1||Number(item.sizeBytes)>MAX_EVIDENCE||!hash(item.sha256)||bodyOffset+entryOffset+Number(item.sizeBytes)>raw.length)fail('bundle entry identity, ordering or bounds changed.');
   const bytes=raw.subarray(bodyOffset+entryOffset,bodyOffset+entryOffset+Number(item.sizeBytes));if(await digest(bytes)!==item.sha256)fail('original bundle entry SHA-256 check failed.');
   const text=decode(bytes);evidenceText(profile,text,file);results.set(rowId,{text,bytes:bytes.length,receipt:{[profile.idField]:rowId,delivery:'mcp_bundle',sha256:item.sha256,totalBytes:bytes.length,snapshotId:window.snapshotId,compression:'gzip',wireSha256:window.sha256,wireBytes:wire.length,[profile.bundleReceiptIds]:bundle.rowIds}});entryOffset+=bytes.length;
  }
  if(bodyOffset+entryOffset!==raw.length||entryOffset!==window.originalEvidenceBytes)fail('bundle original evidence inventory is incomplete.');
  originalTotal+=entryOffset;onProgress?.({completed:results.size,total:page.records.length,bytes:originalTotal});
 }
 if(results.size!==page.records.length)fail('bundle export omitted a selected source boundary or measurement.');return {records:results,calls,fallbackProbeCalls:0};
}
export async function hydrateCadSourceEvidence<T extends CadSourceEvidencePage>(call:CadQuantityCall,pins:CadQuantityPins,projectId:string,file:CadProjectDrawing,page:T,signal?:AbortSignal,onProgress?:(progress:CadEvidenceProgress)=>void):Promise<CadSourceEvidenceExport<T>>{
 const profile=cadSourceEvidenceProfile(page.table);
 signal?.throwIfAborted();
 let completedProgress=0,byteProgress=0;const progress=onProgress?((value:CadEvidenceProgress)=>{completedProgress=Math.max(completedProgress,value.completed);byteProgress=Math.max(byteProgress,value.bytes);onProgress({...value,completed:completedProgress,bytes:byteProgress});}):undefined;
 if(!profile)return {page,evidenceDelivery:{scope:'current_page',mode:'as_received',referenceResolutionRequired:false}};
 const refs=cadSourceEvidenceRequests(page,projectId,file,pins),records:Record<string,string>[]=[],receipts:Record<string,unknown>[]=[];let totalBytes=0;
 const bundles=cadSourceEvidenceBundleRequests(page,projectId,file,pins),bundleResult=bundles.length&&page.records.some(row=>typeof row[profile.evidenceField]!=='string')?await hydrateSourceEvidenceBundles(call,pins,projectId,file,page,bundles,signal,progress):undefined,bundled=bundleResult?.records;
 for(const [index,row] of page.records.entries()){
  signal?.throwIfAborted();const rowId=row[profile.idField],inline=row[profile.evidenceField];if(typeof rowId!=='string'||!profile.idPattern.test(rowId))fail('source identity is invalid.');let text:string,receipt:Record<string,unknown>;
  const entry=bundled?.get(rowId);
  if(entry){
   if(typeof row[profile.evidenceField]==='string'&&row[profile.evidenceField]!==entry.text)fail('inline and bundled original evidence differ.');
   text=entry.text;receipt=entry.receipt;totalBytes+=entry.bytes;if(totalBytes>MAX_PAGE)fail('bundle export exceeds its complete byte budget.');
  }else if(typeof inline==='string'){
   const bytes=new TextEncoder().encode(inline);if(!bytes.length||bytes.length>MAX_EVIDENCE||totalBytes+bytes.length>MAX_PAGE)fail('export exceeds its complete byte budget; narrow the selection.');
   evidenceText(profile,inline,file);text=inline;totalBytes+=bytes.length;receipt={[profile.idField]:rowId,delivery:'inline',sha256:await digest(bytes),totalBytes:bytes.length,snapshotId:page.page.snapshotId};
  }else{
   const first=refs.get(rowId);if(!first)fail('is absent and has no verified read reference.');
   const firstWindow=first.evidenceWindow as Record<string,unknown>,compression=(firstWindow.compression??'identity') as 'identity'|'gzip';
   if(compression==='gzip'&&typeof DecompressionStream==='undefined')fail('gzip decompression is unavailable in this client.');
   let offset=0,fullSha:string|undefined,snapshot:string|undefined,bytes:Uint8Array|undefined,original:Representation|undefined;
   do{
    signal?.throwIfAborted();
    const input={...first,evidenceWindow:{offset,length:WINDOW,...(firstWindow.compression!==undefined?{compression}:{}),...(fullSha?{expectedSha256:fullSha}:{})},...(snapshot?{expectedSnapshotId:snapshot}:{})};
    const response=await call(OP,input,signal);
    if(!record(response)||response.catalogSha256!==pins.expectedCatalogSha256||response.unitPolicySha256!==pins.expectedUnitPolicySha256||!record(response.engine)||response.engine.revision!==pins.expectedEngineRevision||!record(response.value))fail('window authority changed.');
    const body=response.value,window=body.evidence;assertCadSourceEvidenceSource(body.source,projectId,file,pins);
    if(body.table!==profile.table||body[profile.idField]!==row[profile.idField]||canonical(body.source)!==canonical(page.source)||body.candidateOnly!==true||body.quantityEligible!==false||!record(window)||window.field!==profile.evidenceField||window.encoding!=='base64'||window.maximumWindowBytes!==WINDOW||window.maximumEvidenceBytes!==MAX_EVIDENCE||!hash(window.sha256)||!hash(window.chunkSha256)||typeof window.snapshotId!=='string'||!window.snapshotId||window.snapshotId.length>512||window.offset!==offset||!Number.isSafeInteger(window.totalBytes)||Number(window.totalBytes)<1||Number(window.totalBytes)>MAX_EVIDENCE||typeof window.content!=='string'||window.content.length>4*Math.ceil(WINDOW/3)||! /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(window.content))fail('window identity, encoding or bounds are invalid.');
    const descriptor=representation(window,compression);
    if(!bytes){if(totalBytes+descriptor.rawBytes>MAX_PAGE)fail('export exceeds 32 MiB of original evidence; narrow the selection.');bytes=new Uint8Array(Number(window.totalBytes));fullSha=window.sha256;snapshot=window.snapshotId;original=descriptor;}
    if(window.sha256!==fullSha||window.snapshotId!==snapshot||window.totalBytes!==bytes.length||canonical(descriptor)!==canonical(original))fail('window snapshot, representation or full digest changed.');
    const chunk=Uint8Array.from(atob(window.content),value=>value.charCodeAt(0));
    if(!chunk.length||chunk.length>WINDOW||chunk.length!==window.returnedBytes||btoa(String.fromCharCode(...chunk))!==window.content||offset+chunk.length>bytes.length||await digest(chunk)!==window.chunkSha256)fail('chunk integrity or progress changed.');
    const end=offset+chunk.length;if(window.nextOffset!==(end<bytes.length?end:null)||window.eof!==(end===bytes.length))fail('window pagination changed.');
    bytes.set(chunk,offset);offset=end;progress?.({completed:index,total:page.records.length,bytes:totalBytes+offset});
   }while(offset<bytes!.length);
   if(await digest(bytes!)!==fullSha)fail('complete SHA-256 check failed.');
   const raw=original!.compression==='gzip'?await inflateEvidence(bytes!,original!,signal):bytes!;
   signal?.throwIfAborted();if(raw.length!==original!.rawBytes||raw.length>MAX_EVIDENCE||totalBytes+raw.length>MAX_PAGE||await digest(raw)!==original!.rawSha256)fail('original evidence size or complete SHA-256 check failed.');
   text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);evidenceText(profile,text,file);totalBytes+=raw.length;
   receipt={[profile.idField]:row[profile.idField],delivery:'mcp_windows',sha256:original!.rawSha256,totalBytes:raw.length,snapshotId:snapshot,compression,wireSha256:fullSha,wireBytes:bytes!.length};
  }
  signal?.throwIfAborted();records.push({...row,[profile.evidenceField]:text});receipts.push(receipt);progress?.({completed:index+1,total:page.records.length,bytes:totalBytes});
 }
 return {page:{...page,fields:page.fields.some(field=>field.name===profile.evidenceField)?page.fields:[...page.fields,{name:profile.evidenceField}],records},evidenceDelivery:{schema:profile.exportSchema,scope:'current_page',complete:true,totalBytes,receipts,queryCoveragePreserved:true,...(bundleResult?{bundleReadCalls:bundleResult.calls,bundleFallbackProbeCalls:bundleResult.fallbackProbeCalls}:{})}};
}

/** Build a fixed read plan from identities selected in an already verified source page.
 * This plan is local routing, not a server-issued evidence reference. Each response must
 * independently match the captured source and its own native selection snapshot.
 */
export async function readCadSelectedSourceEvidence(call:CadQuantityCall,pins:CadQuantityPins,projectId:string,file:CadProjectDrawing,source:Record<string,unknown>,table:'quantity_primitives'|'spaces'|'entities',rowIds:readonly string[],signal?:AbortSignal,onProgress?:(progress:CadEvidenceProgress)=>void){
 signal?.throwIfAborted();
 const profile=cadSourceEvidenceProfile(table);if(!profile)fail('selected source table is unsupported.');
 assertCadSourceEvidenceSource(source,projectId,file,pins);
 if(!Array.isArray(rowIds)||!rowIds.length||rowIds.length>50||rowIds.some(id=>typeof id!=='string'||!profile.idPattern.test(id))||new Set(rowIds).size!==rowIds.length)fail('selected source identities must contain 1 to 50 distinct valid IDs.');
 const capturedSource=structuredClone(source),capturedPins={...pins},capturedFile={...file},ids=[...rowIds];
 const context={table,source:capturedSource,records:ids.map(id=>({[profile.idField]:id}))};
 const bundles:Array<{rowIds:string[];arguments:Record<string,unknown>}>=[];
 for(let offset=0;offset<ids.length;offset+=20){
  const selected=ids.slice(offset,offset+20);
  bundles.push({rowIds:selected,arguments:{table,fileId:capturedFile.fileId,sourceSha256:capturedFile.sha256,...capturedPins,filters:{[profile.idField]:selected},evidenceBundleWindow:{offset:0,length:WINDOW}}});
 }
 const result=await hydrateSourceEvidenceBundles(call,capturedPins,projectId,capturedFile,context,bundles,signal,onProgress);
 signal?.throwIfAborted();
 const records=ids.map(id=>({[profile.idField]:id,[profile.evidenceField]:result.records.get(id)!.text}));
 return {table,source:capturedSource,records,candidateOnly:true as const,quantityEligible:false as const,evidenceDelivery:{schema:profile.exportSchema,scope:'selected_source_records',complete:true,totalBytes:[...result.records.values()].reduce((sum,item)=>sum+item.bytes,0),receipts:ids.map(id=>result.records.get(id)!.receipt),bundleReadCalls:result.calls,bundleFallbackProbeCalls:result.fallbackProbeCalls}};
}

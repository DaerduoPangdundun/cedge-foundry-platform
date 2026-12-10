import type {CadReviewCoordinateFrame,DrawingDocumentIndexRecord,DrawingDocumentVectorRecord} from '#shared/applications';
import {drawingDocumentViewTransform,drawingDocumentTransformPoint,readDrawingDocumentIndexQueryPage,type ValidatedDrawingDocumentIndexQuery} from './freeApplicationDrawingDocumentIndex';

/**
 * Exact b7 worker complete-stream/paint-contiguity identity (R10 Windows/Linux and paint controls).
 * The extraction receipt below binds index identity only; it never grants membership or geometry authority.
 * Selection independently retains its edf1021 geometry qualification over geometry194. Runtime admission
 * additionally belongs to the Host feature/release gate, not to an App-supplied digest or this shape reader.
 */
export const DRAWING_DOCUMENT_NATIVE_PATH_PROFILE='pymupdf:1.27.2.3:513fdb1fa8c856934c6c215fdf086f3a338d2c4179a20b13725354c632603e62';
const EXTRACTION='4c518af1e8f9030330a36e789d90336314291844ed39327d4fa6c41179091885';
const LIMITS={bytes:65536,records:256,chunks:8,decoded:2*1024*1024,visits:512,depth:16} as const;
type Seed={id:string;ordinal:number};type ResultSeal={resultId:string;sha256:string};
type Binding={indexResultId:string;indexResultSha256:string;indexManifestSha256:string;fileId:string;sourceSha256:string;pageNumber:number;pageFingerprint:string;parserProfile:string;extractionReceiptSha256:string|null;coordinateFrame:CadReviewCoordinateFrame};
type Interval={kind:'vector'|'clip';pathId:string;firstOrdinal:number;lastOrdinal:number;recordCount:number;recordsSha256:string;before:unknown;after:unknown};
export type DrawingDocumentNativePathEvidence=Readonly<{status:'complete';schemaVersion:'drawing-document-native-path.v1';binding:Readonly<Binding>;seed:Readonly<Seed>;proofResult:Readonly<ResultSeal>;primaryPathId:string;pathRecordCount:number;dependencyRecordCount:number;proofRecordCount:number;verifiedPathCount:number;sourceClosureProved:false;loadedPageComplete:false;quantityEligible:false}>;
export type DrawingDocumentNativePathUnavailable=Readonly<{status:'unavailable';code:string;seed:Readonly<Seed>;proofResult:Readonly<ResultSeal>;sourceClosureProved:false;loadedPageComplete:false;quantityEligible:false}>;
type State={binding:Binding;frame:CadReviewCoordinateFrame;records:DrawingDocumentIndexRecord[];paths:Interval[];proofResult:ResultSeal;currentQuery:ValidatedDrawingDocumentIndexQuery};
const evidenceStates=new WeakMap<DrawingDocumentNativePathEvidence,State>();
function fail(why:string):never{throw new Error('The sealed native path has invalid or changed '+why+'.');}
const object=(v:unknown):Record<string,unknown>=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.getPrototypeOf(v)!==Object.prototype)return fail('object');return v as Record<string,unknown>;};
const keys=(v:Record<string,unknown>,names:string[])=>{if(JSON.stringify(Object.keys(v).sort())!==JSON.stringify(names.slice().sort()))fail('fields');};
const number=(v:unknown,min=0,max=999999):number=>{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)return fail('bounded count');return v;};
const string=(v:unknown,pattern:RegExp,max=256):string=>{if(typeof v!=='string'||v.length>max||!pattern.test(v))return fail('identity');return v;};
const sha=(v:unknown)=>string(v,/^[a-f0-9]{64}$/u,64),uuid=(v:unknown)=>string(v,/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu,36);
const same=(a:unknown,b:unknown)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
function stable(v:unknown):unknown{return Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,value])=>[k,stable(value)])):v;}
function freeze<T>(v:T):T{if(v&&typeof v==='object'&&!Object.isFrozen(v)){Object.values(v).forEach(freeze);Object.freeze(v);}return v;}

/** Same sorted-key/IEEE754 typed value encoding as the existing server path digest. No JSON-key-order assumption. */
export async function drawingDocumentNativePathValueSha256(value:unknown):Promise<string>{
 const chunks:Uint8Array[]=[],encoder=new TextEncoder();let total=0;const addBytes=(b:Uint8Array)=>{total+=b.byteLength;if(total>2*1024*1024)fail('typed digest budget');chunks.push(b);},tag=(s:string)=>addBytes(encoder.encode(s)),count=(n:number)=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n,false);addBytes(b);};
 function add(v:unknown,depth=0):void{if(depth>16)fail('typed digest depth');if(v===null){tag('n');return;}if(typeof v==='boolean'){tag(v?'t':'f');return;}if(typeof v==='number'){if(!Number.isFinite(v))fail('typed number');tag('d');const b=new Uint8Array(8);new DataView(b.buffer).setFloat64(0,v===0?0:v,false);addBytes(b);return;}if(typeof v==='string'){const b=encoder.encode(v);if(b.length>8192)fail('typed string');tag('s');count(b.length);addBytes(b);return;}if(Array.isArray(v)){if(v.length>16384)fail('typed list');tag('a');count(v.length);for(const item of v)add(item,depth+1);return;}const o=object(v),names=Object.keys(o).sort();if(names.length>64||names.some(k=>!/^[\x00-\x7f]*$/u.test(k)))fail('typed keys');tag('o');count(names.length);for(const name of names){add(name,depth+1);add(o[name],depth+1);}}
 add(value);const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}const digest=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}

function sourceResult(q:ValidatedDrawingDocumentIndexQuery){return {ok:true,kind:'drawing_document',operation:'index',source:{sourceScope:'project_file',...q.source}};}
function windowFor(q:ValidatedDrawingDocumentIndexQuery,records:DrawingDocumentIndexRecord[],rotation:0|90|180|270,frame:CadReviewCoordinateFrame,limit=256):ValidatedDrawingDocumentIndexQuery{
 const request={indexResultId:q.indexResult.resultId,indexResultSha256:q.indexResult.sha256,fileId:q.source.fileId,expectedSourceSha256:q.source.sourceSha256,pageNumber:q.manifest.coordinateFrame.pageNumber,rotation,limit};
 return readDrawingDocumentIndexQueryPage({schemaVersion:'drawing-document-index.v1',indexResultId:q.indexResult.resultId,indexManifestSha256:q.indexManifestSha256,coordinateFrame:frame,records,nextCursor:null,pageComplete:false,coverage:{indexComplete:q.manifest.summary.complete,loadedRecordCount:records.length,totalRecordCount:q.manifest.summary.recordCount,semanticCoverage:'unavailable'},filters:{rotation},quantityEligible:false},{request,indexResult:q.indexResult,indexManifestSha256:q.indexManifestSha256,manifest:q.manifest,sourceResult:sourceResult(q),projectId:q.source.projectId,resourceIds:[q.source.resourceId],expectedCoordinateFrame:frame});
}
function viewRecord(record:DrawingDocumentIndexRecord,q:ValidatedDrawingDocumentIndexQuery):DrawingDocumentIndexRecord{
 const matrix=drawingDocumentViewTransform(q.manifest.coordinateFrame,q.request.rotation??0).matrix,xy=(p:[number,number])=>drawingDocumentTransformPoint(p,matrix),box=(b:[number,number,number,number]):[number,number,number,number]=>{const p=[xy([b[0],b[1]]),xy([b[0],b[3]]),xy([b[2],b[1]]),xy([b[2],b[3]])];return[Math.min(...p.map(v=>v[0])),Math.min(...p.map(v=>v[1])),Math.max(...p.map(v=>v[0])),Math.max(...p.map(v=>v[1]))];};
 const result={...structuredClone(record),bounds:box(record.bounds),...(record.scissor?{scissor:box(record.scissor)}:{})};if(record.kind==='vector'||record.kind==='clip')return {...result,points:record.points.map(xy)} as DrawingDocumentVectorRecord;return result;
}
function checkCurrent(state:State,q:ValidatedDrawingDocumentIndexQuery):void{if(q.manifest.schemaVersion!=='drawing-document-index.v1')fail('legacy path storage schema');const b=state.binding;if(b.indexResultId!==q.indexResult.resultId||b.indexResultSha256!==q.indexResult.sha256||b.indexManifestSha256!==q.indexManifestSha256||b.fileId!==q.source.fileId||b.sourceSha256!==q.source.sourceSha256||b.pageNumber!==q.manifest.coordinateFrame.pageNumber||b.pageFingerprint!==q.manifest.coordinateFrame.pageFingerprint||b.parserProfile!==q.manifest.header.parserProfile||!same(b.coordinateFrame,q.manifest.coordinateFrame))fail('current source/index/frame');if(!same(state.currentQuery.source,q.source)||!same(state.currentQuery.request,q.request)||!same(state.currentQuery.page,q.page))fail('current query authority/window');}

/**
 * Host-only reader: currentQuery is independently reopened and strictly read; proofResult is the exact freshly
 * authorized stored tool result. This validates coherence, not a Merkle inclusion proof from a manifest SHA alone.
 */
export async function readDrawingDocumentNativePathEvidence(value:unknown,expected:{currentQuery:ValidatedDrawingDocumentIndexQuery;seedRecordId:string;proofResult:ResultSeal;transportProfile?:'compact_path_records_v1'}):Promise<DrawingDocumentNativePathEvidence|DrawingDocumentNativePathUnavailable>{
 if(expected.currentQuery.manifest.schemaVersion!=="drawing-document-index.v1")fail('legacy path storage schema');
 if(new TextEncoder().encode(JSON.stringify(value)).byteLength>LIMITS.bytes)fail('sidecar byte budget');const wire=object(value);let raw=wire;
 if(expected.transportProfile!==undefined){
  if(expected.transportProfile!=='compact_path_records_v1'||wire.transportProfile!==expected.transportProfile)fail('explicit compact transport binding');
  const {transportProfile,...rest}=wire;
  if(wire.status==='complete'){
   if(Object.hasOwn(wire,'records'))fail('mixed compact and ordinary records');
   const {compactRecords,...base}=rest;raw={...base,records:decodeDrawingDocumentCompactPathRecords(compactRecords)};
  }else raw=rest;
  if(new TextEncoder().encode(JSON.stringify(raw)).byteLength>2*1024*1024)fail('compact reconstructed evidence budget');
 }
 const q=expected.currentQuery,proofResult={resultId:uuid(expected.proofResult.resultId),sha256:sha(expected.proofResult.sha256)},seed=object(raw.seed);keys(seed,['id','ordinal']);const selected=q.page.records.find(row=>row.id===expected.seedRecordId);if(!selected||selected.kind!=='vector')fail('retained vector seed');const wanted={id:selected.id,ordinal:selected.ordinal};if(!same(seed,wanted))fail('independent seed');
 if(raw.schemaVersion!=='drawing-document-native-path.v1'||raw.scope!=='sealed-native-path-membership-and-contexts'||raw.quantityEligible!==false||raw.sourceClosureProved!==false||raw.loadedPageComplete!==false)fail('scope');const binding=object(raw.binding);keys(binding,['indexResultId','indexResultSha256','indexManifestSha256','fileId','sourceSha256','pageNumber','pageFingerprint','parserProfile','extractionReceiptSha256','coordinateFrame']);const expectedBinding={indexResultId:q.indexResult.resultId,indexResultSha256:q.indexResult.sha256,indexManifestSha256:q.indexManifestSha256,fileId:q.source.fileId,sourceSha256:q.source.sourceSha256,pageNumber:q.manifest.coordinateFrame.pageNumber,pageFingerprint:q.manifest.coordinateFrame.pageFingerprint,parserProfile:q.manifest.header.parserProfile,extractionReceiptSha256:q.manifest.header.parserProfile===DRAWING_DOCUMENT_NATIVE_PATH_PROFILE?EXTRACTION:null,coordinateFrame:q.manifest.coordinateFrame};if(!same(binding,expectedBinding))fail('independent binding');
 const baseFields=['schemaVersion','scope','binding','seed','quantityEligible','sourceClosureProved','loadedPageComplete','status'];
 if(raw.status==='unavailable'){keys(raw,[...baseFields,'code']);const allowed=['source_profile_unqualified','native_index_incomplete','seed_mismatch','path_incomplete','context_unavailable','context_incoherent','requires_capacity','index_integrity','request_invalid'];if(typeof raw.code!=='string'||!allowed.includes(raw.code))fail('unavailable reason');return freeze({status:'unavailable',code:raw.code,seed:wanted,proofResult,sourceClosureProved:false,loadedPageComplete:false,quantityEligible:false});}
 keys(raw,[...baseFields,'membershipComplete','dependenciesComplete','records','paths','contextIds','read']);if(raw.status!=='complete'||raw.membershipComplete!==true||raw.dependenciesComplete!==true||binding.parserProfile!==DRAWING_DOCUMENT_NATIVE_PATH_PROFILE||q.manifest.header.parserVersion!=='1.27.2.3'||binding.extractionReceiptSha256!==EXTRACTION||!q.manifest.summary.complete||!q.manifest.summary.geometryComplete||!q.manifest.summary.clippingComplete||q.manifest.summary.unsupportedItemCount!==0)fail('qualified complete native membership');
 if(!Array.isArray(raw.records)||!raw.records.length||raw.records.length>LIMITS.records)fail('record budget');const parsed=windowFor(q,raw.records as DrawingDocumentIndexRecord[],0,q.manifest.coordinateFrame).page.records;if(!same(parsed,raw.records))fail('canonical record fields');const rows=new Map<number,DrawingDocumentIndexRecord>();let last=-1;for(const row of parsed){if(row.ordinal<=last)fail('unique ordered records');last=row.ordinal;rows.set(row.ordinal,row);}const seedRow=rows.get(selected.ordinal);if(!seedRow||seedRow.id!==selected.id||seedRow.kind!=='vector'||!same(viewRecord(seedRow,q),selected))fail('original canonical seed');
 if(!Array.isArray(raw.paths)||!raw.paths.length||raw.paths.length>LIMITS.depth+1||!Array.isArray(raw.contextIds)||raw.contextIds.length>LIMITS.depth||raw.contextIds.some(id=>typeof id!=='string'||!/^pdf-context:[a-f0-9]{64}$/u.test(id))||new Set(raw.contextIds).size!==raw.contextIds.length||!same(raw.contextIds,seedRow.contextIds))fail('context chain');
 // Match the server's original context-level coherence, independently of its successful result status.
 if(seedRow.clipLevel<0||(!raw.contextIds.length&&seedRow.clipLevel!==0))fail('complete native context level');
 let previousContextLevel=-1;for(const id of raw.contextIds){const context=parsed.find(row=>row.id===id);if(!context||context.kind!=='context'||context.clipLevel<=previousContextLevel||context.clipLevel>=seedRow.clipLevel)fail('ordered native context levels');previousContextLevel=context.clipLevel;}
 const used=new Set<number>(),pathIds=new Set<string>(),paths:Interval[]=[],members=new Map<string,DrawingDocumentVectorRecord[]>();const pendingHashes:Promise<void>[]=[];
 function bookend(value:unknown,ordinal:number,boundary:'index_start'|'index_end',pathId:string){const end=object(value);if(ordinal<0||ordinal>=q.manifest.summary.recordCount){keys(end,['kind']);if(end.kind!==boundary)fail('index boundary');return;}keys(end,['kind','id','ordinal','valueSha256']);const row=rows.get(ordinal);if(end.kind!=='record'||!row||row.id!==end.id||end.ordinal!==ordinal||((row.kind==='vector'||row.kind==='clip')&&row.pathId===pathId))fail('all-kind neighboring record');sha(end.valueSha256);used.add(ordinal);pendingHashes.push(drawingDocumentNativePathValueSha256(row).then(value=>{if(value!==end.valueSha256)fail('neighbor value digest');}));}
 for(let i=0;i<raw.paths.length;i++){const path=object(raw.paths[i]);keys(path,['kind','pathId','firstOrdinal','lastOrdinal','recordCount','recordsSha256','before','after']);if(i===0?path.kind!=='vector':path.kind!=='clip')fail('path role');const kind=path.kind as 'vector'|'clip',id=string(path.pathId,kind==='vector'?/^pdf-path:[a-f0-9]{64}$/u:/^pdf-clip-path:[a-f0-9]{64}$/u);if(pathIds.has(id))fail('duplicate path');pathIds.add(id);const first=number(path.firstOrdinal),last=number(path.lastOrdinal),count=number(path.recordCount,1,LIMITS.records);if(last>=q.manifest.summary.recordCount||last-first+1!==count)fail('path interval');sha(path.recordsSha256);const values:DrawingDocumentVectorRecord[]=[];for(let ordinal=first;ordinal<=last;ordinal++){const row=rows.get(ordinal);if(!row||(row.kind!=='vector'&&row.kind!=='clip')||row.kind!==kind||row.pathId!==id||row.segmentIndex!==ordinal-first)fail('complete path members');if(values.length){const firstRow=values[0]!;if(!same([row.style,row.nativeSequence,row.layer,row.contextIds,row.clipLevel,row.scissor??null],[firstRow.style,firstRow.nativeSequence,firstRow.layer,firstRow.contextIds,firstRow.clipLevel,firstRow.scissor??null]))fail('uniform path context');}used.add(ordinal);values.push(row);}members.set(id,values);if(i===0&&(id!==seedRow.pathId||!values.some(row=>row.id===seedRow.id)))fail('primary seed path');bookend(path.before,first-1,'index_start',id);bookend(path.after,last+1,'index_end',id);pendingHashes.push(drawingDocumentNativePathValueSha256(values).then(value=>{if(value!==path.recordsSha256)fail('path value digest');}));paths.push({kind,pathId:id,firstOrdinal:first,lastOrdinal:last,recordCount:count,recordsSha256:path.recordsSha256 as string,before:path.before,after:path.after});}
 const contexts=raw.contextIds as string[],clipPaths:Interval[]=[];for(let i=0;i<contexts.length;i++){const id=contexts[i]!,row=parsed.find(row=>row.id===id);if(!row||row.kind!=='context'||row.ordinal>=paths[0]!.firstOrdinal||!same(row.contextIds,contexts.slice(0,i)))fail('complete ancestor context');used.add(row.ordinal);if(row.contextType==='clip'){const candidates=paths.slice(1).filter(path=>members.get(path.pathId)![0]!.contextIds.at(-1)===id);if(candidates.length!==1)fail('complete clip dependency');const clip=candidates[0]!,first=members.get(clip.pathId)![0]!;if(clip.firstOrdinal!==row.ordinal+1||first.clipLevel!==row.clipLevel||!same(first.contextIds,contexts.slice(0,i+1)))fail('clip owner');clipPaths.push(clip);}}
 if(paths.length!==1+clipPaths.length||!same(paths.slice(1).map(path=>path.pathId),clipPaths.map(path=>path.pathId))||seedRow.clipLevel>0&&!contexts.length||used.size!==parsed.length)fail('dependency closure or extraneous records');
 const reads=object(raw.read);keys(reads,['chunks','decodedBytes','scannedRecords']);if(!Array.isArray(reads.chunks)||!reads.chunks.length||reads.chunks.length>LIMITS.chunks)fail('read chunk budget');const readOrdinals=new Set<number>();let decoded=0;for(const input of reads.chunks){const chunk=object(input);keys(chunk,['ordinal','firstRecord','recordCount','decodedSha256']);const ordinal=number(chunk.ordinal,0,9999),actual=q.manifest.chunks.find(row=>row.ordinal===ordinal);if(readOrdinals.has(ordinal)||!actual||chunk.firstRecord!==actual.firstRecord||chunk.recordCount!==actual.recordCount||chunk.decodedSha256!==actual.decodedSha256)fail('manifest chunk binding');readOrdinals.add(ordinal);decoded+=actual.decodedBytes;}if(decoded>LIMITS.decoded||reads.decodedBytes!==decoded||number(reads.scannedRecords,parsed.length,LIMITS.visits)<parsed.length)fail('shared read budget');for(const row of parsed)if(!q.manifest.chunks.some(chunk=>readOrdinals.has(chunk.ordinal)&&row.ordinal>=chunk.firstRecord&&row.ordinal<chunk.firstRecord+chunk.recordCount))fail('row read scope');await Promise.all(pendingHashes);
 const selectedOrdinals=new Set<number>(paths.flatMap(path=>Array.from({length:path.recordCount},(_,i)=>path.firstOrdinal+i)));for(const id of contexts)selectedOrdinals.add(parsed.find(row=>row.id===id)!.ordinal);const safeRecords=parsed.filter(row=>selectedOrdinals.has(row.ordinal));const result=freeze<DrawingDocumentNativePathEvidence>({status:'complete',schemaVersion:'drawing-document-native-path.v1',binding:structuredClone(expectedBinding),seed:wanted,proofResult,primaryPathId:paths[0]!.pathId,pathRecordCount:paths[0]!.recordCount,dependencyRecordCount:safeRecords.length-paths[0]!.recordCount,proofRecordCount:parsed.length,verifiedPathCount:paths.length,sourceClosureProved:false,loadedPageComplete:false,quantityEligible:false});evidenceStates.set(result,freeze({binding:structuredClone(expectedBinding),frame:structuredClone(q.manifest.coordinateFrame),records:safeRecords,paths,proofResult,currentQuery:q}));return result;
}

/** Opaque Host evidence only. Returning copies would not create another accepted capability. */
export function drawingDocumentNativePathSelectionEvidence(evidence:DrawingDocumentNativePathEvidence,currentQuery:ValidatedDrawingDocumentIndexQuery):Readonly<State>{const state=evidenceStates.get(evidence);if(!state)return fail('Host evidence capability');checkCurrent(state,currentQuery);return state;}

/** Host-derived display window, not an API query page or a statement of query/page completeness. Bookends are excluded. */
export function drawingDocumentNativePathEvidenceView(evidence:DrawingDocumentNativePathEvidence,currentQuery:ValidatedDrawingDocumentIndexQuery):ValidatedDrawingDocumentIndexQuery{const state=drawingDocumentNativePathSelectionEvidence(evidence,currentQuery);return windowFor(currentQuery,state.records.map(row=>viewRecord(row,currentQuery)),currentQuery.request.rotation??0,currentQuery.page.coordinateFrame);}

/**
 * One Host-derived mapper window: retain the current query and append only authenticated local dependencies.
 * The mapper must run once so layer/source-reference indexes share one namespace. This is display input only;
 * Selection must still receive the ORIGINAL currentQuery plus the opaque, never this union as page coverage.
 */
export function drawingDocumentNativePathEvidenceUnionView(evidence:DrawingDocumentNativePathEvidence,currentQuery:ValidatedDrawingDocumentIndexQuery):ValidatedDrawingDocumentIndexQuery{
 const state=drawingDocumentNativePathSelectionEvidence(evidence,currentQuery),ordinals=new Map<number,DrawingDocumentIndexRecord>(),ids=new Map<string,number>();
 for(const row of [...currentQuery.page.records,...state.records.map(row=>viewRecord(row,currentQuery))]){
  const previous=ordinals.get(row.ordinal),ordinal=ids.get(row.id);
  if(previous){if(!same(previous,row))fail('changed union record');continue;}
  if(ordinal!==undefined&&ordinal!==row.ordinal)fail('rebound union identifier');
  if(ordinals.size>=512)fail('display union record budget');
  ordinals.set(row.ordinal,row);ids.set(row.id,row.ordinal);
 }
 return windowFor(currentQuery,[...ordinals.values()].sort((a,b)=>a.ordinal-b.ordinal),currentQuery.request.rotation??0,currentQuery.page.coordinateFrame,512);
}

/**
 * Lossless transport only, not an authority reader. The API and Host clone this pure body exactly.
 * A dictionary shares only original path/common fields; coordinates, IDs and ordinal membership are never inferred.
 * Reconstructed rows still pass the existing canonical reader and original typed path/bookend digests.
 */
export type DrawingDocumentCompactPathRecords={common:Record<string,unknown>[];rows:unknown[][]};
const COMPACT_NATIVE_PATH_RECORD_LIMIT=256,COMPACT_NATIVE_PATH_WIRE_BYTES=64*1024;
const COMPACT_NATIVE_PATH_DECODED_BYTES=2*1024*1024,COMPACT_NATIVE_PATH_ROW_BYTES=32*1024;
function compactNativePathFail():never{throw new Error('The compact native path records are invalid or exceed their fixed transport/decoded budget.');}
function compactNativePathObject(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.getPrototypeOf(value)!==Object.prototype)return compactNativePathFail();return value as Record<string,unknown>;}
function compactNativePathKeys(value:Record<string,unknown>,names:readonly string[]):void{if(JSON.stringify(Object.keys(value).sort())!==JSON.stringify([...names].sort()))compactNativePathFail();}
function compactNativePathList(value:unknown,max:number):unknown[]{if(!Array.isArray(value)||value.length>max||Object.keys(value).length!==value.length||!Array.from({length:value.length},(_,i)=>i).every(i=>Object.hasOwn(value,i)))return compactNativePathFail();return value;}
function compactNativePathSize(value:unknown):number{let text:string|undefined;try{text=JSON.stringify(value);}catch{return compactNativePathFail();}if(typeof text!=='string')return compactNativePathFail();return new TextEncoder().encode(text).byteLength;}
function compactNativePathStable(value:unknown):unknown{if(Array.isArray(value))return value.map(compactNativePathStable);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,compactNativePathStable((value as Record<string,unknown>)[key])]));return value;}
const COMPACT_NATIVE_PATH_COMMON_KEYS=['kind','pathId','layer','nativeSequence','clipLevel','contextIds','style','quantityEligible'] as const;

export function encodeDrawingDocumentCompactPathRecords(input:readonly DrawingDocumentIndexRecord[]):DrawingDocumentCompactPathRecords{
 const records=compactNativePathList(input,COMPACT_NATIVE_PATH_RECORD_LIMIT);if(!records.length)compactNativePathFail();
 const common:Record<string,unknown>[]=[],rows:unknown[][]=[],dictionary=new Map<string,number>();let decodedBytes=2;
 for(const value of records){const record=compactNativePathObject(value),size=compactNativePathSize(record);if(size>COMPACT_NATIVE_PATH_ROW_BYTES||(decodedBytes+=size+(rows.length?1:0))>COMPACT_NATIVE_PATH_DECODED_BYTES)compactNativePathFail();
  if(record.kind==='vector'||record.kind==='clip'){
   compactNativePathKeys(record,[...COMPACT_NATIVE_PATH_COMMON_KEYS,'id','ordinal','bounds','segmentIndex','shape','points',...(Object.hasOwn(record,'scissor')?['scissor']:[]),...(Object.hasOwn(record,'rectangleOrientation')?['rectangleOrientation']:[])]);
   const shared=Object.fromEntries(COMPACT_NATIVE_PATH_COMMON_KEYS.map(key=>[key,record[key]]));if(Object.hasOwn(record,'scissor'))shared.scissor=record.scissor;
   const key=JSON.stringify(compactNativePathStable(shared));let index=dictionary.get(key);if(index===undefined){index=common.length;dictionary.set(key,index);common.push(shared);}
   rows.push(['p',index,record.id,record.ordinal,record.bounds,record.segmentIndex,record.shape,record.points,...(Object.hasOwn(record,'rectangleOrientation')?[record.rectangleOrientation]:[])]);
  }else{if(!['text','image','context'].includes(String(record.kind)))compactNativePathFail();rows.push(['r',record]);}
 }
 return {common,rows};
}

export function decodeDrawingDocumentCompactPathRecords(value:unknown):DrawingDocumentIndexRecord[]{
 if(compactNativePathSize(value)>COMPACT_NATIVE_PATH_WIRE_BYTES)compactNativePathFail();const packed=compactNativePathObject(value);compactNativePathKeys(packed,['common','rows']);
 const common=compactNativePathList(packed.common,COMPACT_NATIVE_PATH_RECORD_LIMIT),entries=compactNativePathList(packed.rows,COMPACT_NATIVE_PATH_RECORD_LIMIT);if(!common.length||!entries.length)compactNativePathFail();
 const dictionary:Record<string,unknown>[]=[],unique=new Set<string>();
 for(const value of common){const shared=compactNativePathObject(value);compactNativePathKeys(shared,[...COMPACT_NATIVE_PATH_COMMON_KEYS,...(Object.hasOwn(shared,'scissor')?['scissor']:[])]);
  if(shared.kind!=='vector'&&shared.kind!=='clip'||shared.quantityEligible!==false)compactNativePathFail();
  const key=JSON.stringify(compactNativePathStable(shared));if(unique.has(key))compactNativePathFail();unique.add(key);dictionary.push(shared);
 }
 const rows:DrawingDocumentIndexRecord[]=[],used=new Set<number>();let decodedBytes=2,nextDictionary=0;
 for(const input of entries){const entry=compactNativePathList(input,9);let row:Record<string,unknown>;
  if(entry[0]==='p'){
   if(entry.length!==8&&entry.length!==9)compactNativePathFail();const index=entry[1];if(typeof index!=='number'||!Number.isSafeInteger(index)||index<0||index>=dictionary.length)compactNativePathFail();
   if(!used.has(index)){if(index!==nextDictionary++)compactNativePathFail();used.add(index);}
   row={...dictionary[index]!,id:entry[2],ordinal:entry[3],bounds:entry[4],segmentIndex:entry[5],shape:entry[6],points:entry[7],...(entry.length===9?{rectangleOrientation:entry[8]}:{})};
  }else if(entry[0]==='r'){
   if(entry.length!==2)compactNativePathFail();row=compactNativePathObject(entry[1]);if(!['text','image','context'].includes(String(row.kind)))compactNativePathFail();
  }else return compactNativePathFail();
  const size=compactNativePathSize(row);if(size>COMPACT_NATIVE_PATH_ROW_BYTES||(decodedBytes+=size+(rows.length?1:0))>COMPACT_NATIVE_PATH_DECODED_BYTES)compactNativePathFail();
  rows.push(row as unknown as DrawingDocumentIndexRecord);
 }
 if(used.size!==dictionary.length)compactNativePathFail();return rows;
}

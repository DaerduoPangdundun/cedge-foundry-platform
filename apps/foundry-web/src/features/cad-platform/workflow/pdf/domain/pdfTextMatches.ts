import {record} from '../../domain/value';
import {readPdfPooledIndexMetadata} from './pdfIndex';
import type {GeoFrame} from '../../domain/georeference';
import {COMPARE_TOOL,compareFrame,compareResponse,sealedSha,type PdfCompareSide} from './pdfComparison';
import {pdfNativeTextSearchSideKey} from './pdfNativeTextSearch';
import {drawingDocumentTextMatchHostRequest,readDrawingDocumentTextMatchesResult,type DrawingDocumentTextMatchHostExpectation} from './pdfTextMatchContract';
import {DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE,readDrawingDocumentTextDirectoryDescriptor,readPdfNativeTextProfileQualifications,resolvePdfNativeTextProfileQualification,pdfNativeTextExtractionReceipt,type DrawingDocumentTextDirectoryHostDescriptor,type PdfNativeTextProfileQualification} from './pdfTextDirectory';
import type {DrawingDocumentIndexManifest,DrawingDocumentStoredIndexManifest,DrawingDocumentTextMatch,DrawingDocumentTextMatchRequest,DrawingDocumentTextMatchToolResult,DrawingDocumentNativeTextPreviewReference} from './pdfTextMatchTypes';

export const PDF_MATCH_LIMIT=32,PDF_MATCH_SCAN_RECORDS=8192,PDF_MATCH_CONTINUOUS_WINDOWS=8,PDF_MATCH_MANIFEST_BYTES=2*1024*1024;
export type PdfTextMatchSearchMode='legacy'|typeof DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE;
export type PdfTextMatchCapability={key:string;version:number;projectId:string;applicationResourceId:string;resourceIds:string[];releaseReceiptSha256:string;directoryProducerReceiptSha256?:string;profileQualifications?:readonly PdfNativeTextProfileQualification[];directoryModeEnabled?:true};
export type PdfTextMatchIndex={key:string;capabilityKey:string;searchMode:PdfTextMatchSearchMode;directory?:Readonly<DrawingDocumentTextDirectoryHostDescriptor>;source:DrawingDocumentTextMatchToolResult['source'];manifest:DrawingDocumentStoredIndexManifest;storageSchemaVersion:DrawingDocumentStoredIndexManifest['schemaVersion'];manifestSha256:string;resultId:string;sha256:string;extractionReceiptSha256:string;directoryProducerReceiptSha256?:string};
export type PdfTextMatchPage={resultId:string;sha256:string;sourceKey:string;capabilityKey:string;indexBinding:string;request:DrawingDocumentTextMatchRequest;result:Readonly<DrawingDocumentTextMatchToolResult>;windows:number;matched:number;seenIds:string[];seenCursors:string[];lastMatch:DrawingDocumentTextMatch|null};
export class PdfTextMatchError extends Error {constructor(){super('The qualified native text source, index, match or scan window changed.');}}
export class PdfTextMatchProfileError extends PdfTextMatchError {constructor(){super();this.message='The sealed index source profile is not qualified by this application publication.';}}
const fail=():never=>{throw new PdfTextMatchError();};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);
const str=(v:unknown,max=200):v is string=>typeof v==='string'&&v.length>0&&v.length<=max;
const int=(v:unknown,max=10_000_000,min=0):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const same=(a:unknown,b:unknown):boolean=>{if(a===b)return true;if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>Object.hasOwn(b,i)&&same(v,b[i]));if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)||Array.isArray(b))return false;const x=Object.entries(a),y=b as Record<string,unknown>;return x.length===Object.keys(y).length&&x.every(([k,v])=>Object.hasOwn(y,k)&&same(v,y[k]));};
/** JSON transport cannot carry sparse arrays, NaN, accessors or cycles. Reject them before the copied DTO reader. */
function denseJson(value:unknown,maxBytes:number){
 let nodes=0;const seen=new Set<object>();
 function visit(v:unknown,depth:number){if(++nodes>100_000||depth>24)return fail();if(v===null||typeof v==='string'||typeof v==='boolean')return;if(typeof v==='number'){if(!Number.isFinite(v))return fail();return;}if(!v||typeof v!=='object'||seen.has(v))return fail();seen.add(v);if(Array.isArray(v)){if(Object.keys(v).length!==v.length)return fail();for(let i=0;i<v.length;i++){if(!Object.hasOwn(v,i))return fail();visit(v[i],depth+1);}}else{if(Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)return fail();for(const descriptor of Object.values(Object.getOwnPropertyDescriptors(v))){if(!Object.hasOwn(descriptor,'value'))return fail();visit(descriptor.value,depth+1);}}seen.delete(v);}
 visit(value,0);if(new TextEncoder().encode(JSON.stringify(value)).byteLength>maxBytes)return fail();
}
function frame(value:unknown):GeoFrame{const f=compareFrame(value);if(typeof f.rotation!=='number'||f.cropBox.some(n=>Math.abs(n)>1_000_000)||f.cropBox[0]>=f.cropBox[2]||f.cropBox[1]>=f.cropBox[3])return fail();return {...f,rotation:f.rotation as GeoFrame['rotation']} as GeoFrame;}
function frozen<T>(value:T):T{if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.values(value).forEach(frozen);Object.freeze(value);}return value;}
function copy<T>(value:T):T{return JSON.parse(JSON.stringify(value)) as T;}
/** The published App release receipt is separate from the parser extraction receipt. Missing gates stay unavailable. */
export function readPdfTextMatchCapability(value:unknown):PdfTextMatchCapability|null {
 try{denseJson(value,128*1024);const c=record(value),p=record(c.publicConfiguration),b=record(c.bindings);
  if(!int(c.version,1_000_000,1)||!str(b.projectId)||!str(b.applicationResourceId)||!Array.isArray(b.resourceIds)||b.resourceIds.length>1000||!b.resourceIds.every(v=>str(v))||new Set(b.resourceIds).size!==b.resourceIds.length
   ||!Array.isArray(b.tools)||!b.tools.includes(COMPARE_TOOL)||!Array.isArray(p.pdfNativeOperations)||!p.pdfNativeOperations.includes('search_matches')||!sealedSha(p.pdfNativeOperationsReceiptSha256))return null;
  const directoryModeEnabled=Array.isArray(p.pdfNativeTextSearchModes)&&p.pdfNativeTextSearchModes.includes(DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE),profileQualifications=Object.hasOwn(p,'pdfNativeTextProfileQualifications')?readPdfNativeTextProfileQualifications(p.pdfNativeTextProfileQualifications):undefined;
  const directoryProducerReceiptSha256=profileQualifications===undefined&&directoryModeEnabled&&sealedSha(p.pdfNativeTextDirectoryProducerReceiptSha256)?p.pdfNativeTextDirectoryProducerReceiptSha256:undefined;
  const data={version:c.version,projectId:b.projectId,applicationResourceId:b.applicationResourceId,resourceIds:[...b.resourceIds] as string[],releaseReceiptSha256:p.pdfNativeOperationsReceiptSha256,...(profileQualifications!==undefined?{profileQualifications,...(directoryModeEnabled?{directoryModeEnabled:true as const}:{})}:directoryProducerReceiptSha256?{directoryProducerReceiptSha256}:{})};return frozen({...data,key:JSON.stringify(data)});
 }catch{return null;}
}
export function pdfTextMatchSideKey(side:PdfCompareSide):string{return pdfNativeTextSearchSideKey(side);}
export const validPdfTextMatchQuery=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=256&&!!value.trim()&&!/[\u0000-\u001f\u007f]/u.test(value)&&[...value].every(cp=>cp.length!==1||cp.charCodeAt(0)<0xd800||cp.charCodeAt(0)>0xdfff);
export function pdfTextMatchIndexReference(value:unknown,side:PdfCompareSide,capability:PdfTextMatchCapability){
 pdfTextMatchSideKey(side);denseJson(value,256*1024);const response=compareResponse(value,'index',side.file),r=response.result,s=record(r.source),p=record(r.page),index=record(r.index),artifacts=r.artifacts;
 if(!side.index||response.resultId!==side.index.indexResultId||response.sha256!==side.index.indexResultSha256||!uuid(response.resultId)||r.projectId!==capability.projectId||s.projectId!==capability.projectId||!capability.resourceIds.includes(side.file.resourceId)
  ||!str(s.fileName,1024)||!int(s.sizeBytes,32*1024*1024,1)||side.file.sizeBytes!==undefined&&side.file.sizeBytes!==s.sizeBytes||!same(frame(p.coordinateFrame),frame(side.frame))
  ||!['drawing-document-index.v1','drawing-document-index.v2'].includes(String(index.schemaVersion))||index.artifactIndex!==0||!sealedSha(index.manifestSha256)||index.manifestSha256!==side.indexManifestSha256||!Array.isArray(artifacts)||artifacts.length!==1)return fail();
 const artifact=record(artifacts[0]),payload=record(artifact.payload);
 if(artifact.kind!=='drawing_document_index'||artifact.sourceSha256!==side.file.sha256||artifact.pageNumber!==side.number||!same(frame(artifact.coordinateFrame),frame(side.frame))
  ||payload.kind!=='tool_result_artifact'||payload.mediaType!=='application/json'||payload.sha256!==index.manifestSha256||!int(payload.sizeBytes,PDF_MATCH_MANIFEST_BYTES,1))return fail();
 return {resultId:response.resultId,sha256:response.sha256,manifestSha256:index.manifestSha256,artifactIndex:0,sizeBytes:payload.sizeBytes,source:copy(s) as DrawingDocumentTextMatchToolResult['source'],storageSchemaVersion:index.schemaVersion as DrawingDocumentStoredIndexManifest['schemaVersion'],parserProfile:index.parserProfile,parserVersion:record(r.document).parserVersion,summary:copy(index.summary??null),outerBlobRef:payload.blobRef,nativeTextDirectory:index.nativeTextDirectory===undefined?undefined:copy(index.nativeTextDirectory)};
}
/** JSON-only side snapshots. Read sealed directory/summary bytes; this UI never loads native chunk streams. */
export async function readPdfTextMatchIndex(value:unknown,bytes:unknown,inputSide:PdfCompareSide,capability:PdfTextMatchCapability):Promise<PdfTextMatchIndex>{
 denseJson(inputSide,256*1024);denseJson(capability,128*1024);capability=copy(capability);const side=copy(inputSide),ref=pdfTextMatchIndexReference(value,side,capability);if(!(bytes instanceof Uint8Array)||bytes.byteLength!==ref.sizeBytes)return fail();
 const immutableBytes=new Uint8Array(bytes),digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',immutableBytes))].map(n=>n.toString(16).padStart(2,'0')).join('');if(digest!==ref.manifestSha256)return fail();
 const m=record(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(immutableBytes)));denseJson(m,PDF_MATCH_MANIFEST_BYTES);const h=record(m.header),summary=record(m.summary),f=frame(m.coordinateFrame),profile=h.parserProfile;
 if(m.schemaVersion!==ref.storageSchemaVersion||m.quantityEligible!==false||h.schemaVersion!=='drawing-document-index.v1'||h.sourceSha256!==side.file.sha256||h.sourceSha256!==ref.source.sourceSha256||h.pageNumber!==side.number||!same(f,frame(side.frame))||!same({...record(h.coordinateFrame),pageFingerprint:f.pageFingerprint},f)
  ||typeof profile!=='string'||h.parserVersion!=='1.27.2.3'||summary.complete!==true||summary.textComplete!==true||!int(summary.recordCount,1_000_000)||!int(summary.textCharacters,2_000_000)
  ||['segmentCount','clipCount','contextCount','textCount','imageCount'].some(k=>!int(summary[k],1_000_000))||summary.recordCount!==Number(summary.segmentCount)+Number(summary.clipCount)+Number(summary.contextCount)+Number(summary.textCount)+Number(summary.imageCount)
   )return fail();
 if(m.schemaVersion==='drawing-document-index.v2'){
  if(ref.nativeTextDirectory!==undefined)return fail();
  await readPdfPooledIndexMetadata(m,{sourceSha256:side.file.sha256,pageNumber:side.number,frame:f,parserProfile:ref.parserProfile,parserVersion:ref.parserVersion,summary:ref.summary,outerBlobRef:ref.outerBlobRef,outerSha256:ref.manifestSha256});
 }else{
 if(!Array.isArray(m.chunks)||m.chunks.length>8192)return fail();
 let total=0;for(const [i,value] of m.chunks.entries()){const chunk=record(value),payload=record(chunk.payload);if(chunk.ordinal!==i||chunk.firstRecord!==total||!int(chunk.recordCount,1_000_000,1)||chunk.encoding!=='gzip'||!int(chunk.decodedBytes,8*1024*1024,1)||!sealedSha(chunk.decodedSha256)
   ||payload.kind!=='tool_result_artifact'||payload.mediaType!=='application/gzip'||!sealedSha(payload.sha256)||!int(payload.sizeBytes,8*1024*1024,1))return fail();total+=chunk.recordCount;}
 if(total!==summary.recordCount)return fail();
 }
 const qualification=capability.profileQualifications===undefined?undefined:resolvePdfNativeTextProfileQualification(profile,capability.profileQualifications),extractionReceiptSha256=pdfNativeTextExtractionReceipt(profile,capability.profileQualifications);
 if(!extractionReceiptSha256||capability.profileQualifications!==undefined&&!qualification&&(m.nativeTextDirectory!==undefined||ref.nativeTextDirectory!==undefined))throw new PdfTextMatchProfileError();
 const directoryProducerReceiptSha256=qualification?.directoryProducerReceiptSha256??capability.directoryProducerReceiptSha256,typedSummary=summary as DrawingDocumentIndexManifest['summary'],directory=m.nativeTextDirectory===undefined?undefined:readDrawingDocumentTextDirectoryDescriptor(m.nativeTextDirectory,typedSummary,directoryProducerReceiptSha256),
  originDirectory=ref.nativeTextDirectory===undefined?undefined:readDrawingDocumentTextDirectoryDescriptor(ref.nativeTextDirectory,typedSummary,directoryProducerReceiptSha256);
 if(!same(directory,originDirectory))return fail();
 if(directory&&qualification&&directory.producerProfile!==qualification.directoryProducerProfile)return fail();
 const searchMode:PdfTextMatchSearchMode=directory&&(qualification?capability.directoryModeEnabled:capability.directoryProducerReceiptSha256)?DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE:'legacy';
 return frozen({key:pdfTextMatchSideKey(side),capabilityKey:capability.key,searchMode,...(directory?{directory}:{}),source:ref.source,manifest:m as unknown as DrawingDocumentStoredIndexManifest,storageSchemaVersion:ref.storageSchemaVersion,manifestSha256:ref.manifestSha256,resultId:ref.resultId,sha256:ref.sha256,extractionReceiptSha256,...(directoryProducerReceiptSha256?{directoryProducerReceiptSha256}:{})});
}
function indexBinding(index:PdfTextMatchIndex):string{return JSON.stringify([index.storageSchemaVersion,index.resultId,index.sha256,index.manifestSha256,index.key]);}
function expectation(side:PdfCompareSide,index:PdfTextMatchIndex,capability:PdfTextMatchCapability,request:DrawingDocumentTextMatchRequest):DrawingDocumentTextMatchHostExpectation {
 if(index.key!==pdfTextMatchSideKey(side)||index.capabilityKey!==capability.key||index.resultId!==side.index?.indexResultId||index.sha256!==side.index.indexResultSha256||index.manifestSha256!==side.indexManifestSha256)return fail();
 return {request,source:index.source,projectId:capability.projectId,resourceIds:capability.resourceIds,indexResult:{resultId:index.resultId,sha256:index.sha256},indexManifestSha256:index.manifestSha256,manifest:index.manifest,currentCoordinateFrame:side.frame,expectedQualificationReceiptSha256:index.extractionReceiptSha256,...(index.directoryProducerReceiptSha256?{expectedDirectoryQualificationReceiptSha256:index.directoryProducerReceiptSha256}:{})};
}
export function pdfTextMatchRequest(side:PdfCompareSide,text:string,previous?:PdfTextMatchPage,index?:PdfTextMatchIndex):DrawingDocumentTextMatchRequest {
 const sourceKey=pdfTextMatchSideKey(side);if(!validPdfTextMatchQuery(text)||!side.index)return fail();
 if(index&&(index.key!==sourceKey||index.resultId!==side.index.indexResultId||index.sha256!==side.index.indexResultSha256||index.manifestSha256!==side.indexManifestSha256))return fail();
 const request:DrawingDocumentTextMatchRequest={operation:'search_matches',fileId:side.file.fileId,expectedSourceSha256:side.file.sha256,pageNumber:side.number,indexResultId:side.index.indexResultId,indexResultSha256:side.index.indexResultSha256,expectedPageFingerprint:side.frame.pageFingerprint,text,rotation:0,limit:PDF_MATCH_LIMIT,scanRecords:PDF_MATCH_SCAN_RECORDS};
 if(index?.searchMode===DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE){if(!index.directory)return fail();request.searchMode=DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE;}
 if(previous){const p=previous.result.textMatches;if(previous.sourceKey!==sourceKey||previous.request.text!==text||previous.request.searchMode!==request.searchMode||index&&previous.capabilityKey!==index.capabilityKey||index&&previous.indexBinding!==indexBinding(index)||p.pageComplete||!str(p.nextCursor,2048)||previous.seenCursors.includes(p.nextCursor)||previous.seenCursors.length>=1024)return fail();request.cursor=p.nextCursor;}
 return drawingDocumentTextMatchHostRequest(request);
}
function orderedAfter(a:DrawingDocumentTextMatch,b:DrawingDocumentTextMatch):boolean{const order=a.lineKey[0]-b.lineKey[0]||a.lineKey[1]-b.lineKey[1];return order>0||order===0&&a.lineKey[2]===b.lineKey[2]&&a.lineSourceValueSha256===b.lineSourceValueSha256&&a.matchOrdinal>b.matchOrdinal&&a.normalizedUtf16Start>b.normalizedUtf16Start;}
export function readPdfTextMatches(value:unknown,side:PdfCompareSide,index:PdfTextMatchIndex,capability:PdfTextMatchCapability,request:DrawingDocumentTextMatchRequest,previous?:PdfTextMatchPage):PdfTextMatchPage {
 denseJson(value,144*1024);if(!same(request,pdfTextMatchRequest(side,request.text,previous,index))||previous&&previous.capabilityKey!==capability.key)return fail();
 const response=compareResponse(value,'search_matches',side.file);if(!uuid(response.resultId))return fail();
 const result=readDrawingDocumentTextMatchesResult(response.result,expectation(side,index,capability,request)),p=result.textMatches,prior=previous?.result.textMatches;
 if(p.coverage.scanStartOrdinal!==(prior?.coverage.nextScanOrdinal??0)||prior&&(!same(p.profile,prior.profile)||!same(p.qualification,prior.qualification)||p.schemaVersion!==prior.schemaVersion||('directory'in p&&!('directory'in prior)||'directory'in prior&&(!('directory'in p)||!same(p.directory,prior.directory)))||p.filters.normalizedText!==prior.filters.normalizedText)||previous?.lastMatch&&p.matches.length&&!orderedAfter(p.matches[0],previous.lastMatch))return fail();
 const ids=new Set(previous?.seenIds??[]),cursors=[...(previous?.seenCursors??[]),...(request.cursor?[request.cursor]:[])];
 for(const match of p.matches){if(ids.has(match.id))return fail();ids.add(match.id);}if(ids.size>8192||p.nextCursor!==null&&cursors.includes(p.nextCursor))return fail();
 return frozen({resultId:response.resultId,sha256:response.sha256,sourceKey:pdfTextMatchSideKey(side),capabilityKey:capability.key,indexBinding:indexBinding(index),request:copy(request),result,windows:(previous?.windows??0)+1,matched:(previous?.matched??0)+p.matches.length,seenIds:[...ids],seenCursors:cursors,lastMatch:p.matches.at(-1)??previous?.lastMatch??null});
}
export function pdfTextMatchPreviewRequest(side:PdfCompareSide,page:PdfTextMatchPage,matchId:string){
 if(page.sourceKey!==pdfTextMatchSideKey(side)||!uuid(page.resultId)||!sealedSha(page.sha256)||!page.result.textMatches.matches.some(match=>match.id===matchId)||!side.index)return fail();
 const nativeTextMatches:DrawingDocumentNativeTextPreviewReference={indexResultId:side.index.indexResultId,indexResultSha256:side.index.indexResultSha256,matchResultId:page.resultId,matchResultSha256:page.sha256,focusMatchId:matchId,fileId:side.file.fileId,sourceResourceId:side.file.resourceId,expectedSourceSha256:side.file.sha256,pageNumber:side.number,expectedPageFingerprint:side.frame.pageFingerprint};
 return {resultId:side.resultId,artifactIndex:0,nativeTextMatches};
}
export function readPdfTextMatchPreview(value:unknown,request:ReturnType<typeof pdfTextMatchPreviewRequest>):'focused'|'outside_page_bounds'|'degenerate_bounds'{
 denseJson(value,128*1024);const r=record(value),s=record(r.nativeTextMatches),ref=request.nativeTextMatches;
 if(r.opened!==true||s.matchResultId!==ref.matchResultId||s.indexResultId!==ref.indexResultId||s.focusMatchId!==ref.focusMatchId||s.geometryKind!=='native_glyph_axis_aligned_bounds'||s.quadAvailable!==false||typeof s.focusAvailable!=='boolean'
  ||s.focusAvailable&&s.focusUnavailableReason!==undefined||!s.focusAvailable&&!['outside_page_bounds','degenerate_bounds'].includes(String(s.focusUnavailableReason)))return fail();
 return s.focusAvailable?'focused':s.focusUnavailableReason as 'outside_page_bounds'|'degenerate_bounds';
}

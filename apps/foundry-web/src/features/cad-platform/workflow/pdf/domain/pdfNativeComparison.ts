import {record} from '../../domain/value';
import {checkedPdfNativeRecordPairWire,assertPdfNativePairReviewVisual,completePdfNativeRecordPairDrafts,PdfNativePairReviewError,type PdfNativePairReviewReference,type PdfNativeRecordPairWire} from './pdfNativeRecordPairs';
import {COMPARE_TOOL,compareResponse,readVisualCompareIndex,sealedSha,type PdfCompareSide,type PdfCompareResult,type PdfCompareFrame} from './pdfComparison';
import {pdfComparisonRangeSourceKey,pdfComparisonRangeReady,pdfComparisonRangeBounds,validPdfComparisonBounds,type PdfComparisonRange} from './pdfComparisonRange';
import {pdfTextMatchIndexReference,type PdfTextMatchCapability} from './pdfTextMatches';
import {readPdfNativeTextProfileQualifications} from './pdfTextDirectory';
import {readDrawingDocumentRevisionToolResult,readDrawingDocumentRevisionRequest,type DrawingDocumentRevisionOutputExpectation,type DrawingDocumentRevisionToolResult} from './pdfNativeRevisionContract';
import type {PdfComparisonReceipt} from './pdfComparisonHistory';
import type {DrawingDocumentBounds,DrawingDocumentRevisionRequest,DrawingDocumentRevisionSource,DrawingDocumentIndexSummary,DrawingDocumentRevisionRow,DrawingDocumentRevisionAffine} from './pdfNativeRevisionTypes';

export const PDF_NATIVE_COMPARISON_LIMIT=64;
export const PDF_NATIVE_UNALIGNED_STORAGE_PROFILE='compact_unaligned_refs_v1' as const;
export const PDF_NATIVE_ALIGNED_STORAGE_PROFILE='compact_aligned_signatures_v1' as const;
export type PdfNativeComparisonStorageProfile=typeof PDF_NATIVE_UNALIGNED_STORAGE_PROFILE|typeof PDF_NATIVE_ALIGNED_STORAGE_PROFILE;
export const PDF_NATIVE_UNALIGNED_NOTE='分别列出两版原生记录；未配准，未执行记录对应匹配。';
export type PdfNativeComparisonMode='aligned'|'unaligned_records';
export type PdfNativeComparisonScope='current_range'|'pixel_region';
export type PdfNativeComparisonRowFilter='changed_or_unpaired_v1'|'all';
export type PdfNativeComparisonContent='all'|'text';
export type PdfNativeComparisonCapability=PdfTextMatchCapability&{storageProfiles:PdfNativeComparisonStorageProfile[]};
export type PdfNativeComparisonNotes={pairingNote:string;alignmentNote:string};
export type PdfNativeComparisonReview={pairChecked:boolean;alignmentChecked:boolean;pairingReady:boolean;pointDraftPending:boolean;rangeReady:boolean};
export type PdfNativeComparisonIndex={key:string;source:DrawingDocumentRevisionSource;summary:DrawingDocumentIndexSummary;manifestSha256:string};
export type PdfNativeComparisonPage={resultId:string;sha256:string;contextKey:string;capabilityKey:string;request:DrawingDocumentRevisionRequest;result:Readonly<DrawingDocumentRevisionToolResult>;pages:number;browsed:number;seenRowIds:string[];seenCursors:string[]};
export type PdfNativeComparisonBlocker='sources'|'range'|'pairing'|'pair_review'|'point_draft'|'alignment_review'|'matrix'|'pixel_region'|'indexes'|'tolerance'|null;
const fail=():never=>{throw new Error('The source-bound native revision candidate could not be verified.');};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);
const string=(v:unknown,max=200):v is string=>typeof v==='string'&&v.length>0&&v.length<=max;
const same=(a:unknown,b:unknown):boolean=>{if(a===b)return true;if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>Object.hasOwn(b,i)&&same(v,b[i]));if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)||Array.isArray(b))return false;const x=Object.entries(a),y=b as Record<string,unknown>;return x.length===Object.keys(y).length&&x.every(([k,v])=>Object.hasOwn(y,k)&&same(v,y[k]));};
function freeze<T>(v:T):T{if(v&&typeof v==='object'&&!Object.isFrozen(v)){Object.values(v).forEach(freeze);Object.freeze(v);}return v;}
const copy=<T,>(v:T):T=>JSON.parse(JSON.stringify(v)) as T;
/** Only the host's fixed public capacity tuple is classified; raw server text is never interpreted. */
export function isPdfNativeComparisonCapacityFailure(value:unknown):boolean {const error=record(value);return error.code==='PDF_COMPARE_CAPACITY'&&error.phase==='tool';}
/** Bounded transport only; the copied root reader alone interprets native comparison rows and summary. */
function json(value:unknown,maximum:number){let nodes=0;const stack=new Set<object>();function visit(v:unknown,depth:number){if(++nodes>100000||depth>24)return fail();if(v===null||typeof v==='string'||typeof v==='boolean')return;if(typeof v==='number'){if(!Number.isFinite(v))return fail();return;}if(!v||typeof v!=='object'||stack.has(v))return fail();stack.add(v);if(Array.isArray(v)){if(Object.keys(v).length!==v.length)return fail();for(let i=0;i<v.length;i++){if(!Object.hasOwn(v,i))return fail();visit(v[i],depth+1);}}else{if(Object.getPrototypeOf(v)!==Object.prototype&&Object.getPrototypeOf(v)!==null)return fail();for(const d of Object.values(Object.getOwnPropertyDescriptors(v))){if(!Object.hasOwn(d,'value'))return fail();visit(d.value,depth+1);}}stack.delete(v);}visit(value,0);if(new TextEncoder().encode(JSON.stringify(value)).byteLength>maximum)return fail();}

/** Compare is a separate published capability. It never borrows the P2 search or directory producer gate. */
export function readPdfNativeComparisonCapability(value:unknown):PdfNativeComparisonCapability|null{
 try{json(value,128*1024);const c=record(value),b=record(c.bindings),p=record(c.publicConfiguration);
  if(!Number.isSafeInteger(c.version)||Number(c.version)<1||Number(c.version)>1_000_000||!string(b.projectId)||!string(b.applicationResourceId)||!Array.isArray(b.resourceIds)||b.resourceIds.length>1000||!b.resourceIds.every(v=>string(v))||new Set(b.resourceIds).size!==b.resourceIds.length||!Array.isArray(b.tools)||!b.tools.includes(COMPARE_TOOL)||!Array.isArray(p.pdfNativeOperations)||!p.pdfNativeOperations.includes('compare')||!sealedSha(p.pdfNativeOperationsReceiptSha256))return null;
  const profiles=p.pdfNativeComparisonStorageProfiles,storageProfiles:PdfNativeComparisonStorageProfile[]=Array.isArray(profiles)&&profiles.length<=8&&profiles.every(v=>string(v,128))&&new Set(profiles).size===profiles.length?[PDF_NATIVE_UNALIGNED_STORAGE_PROFILE,PDF_NATIVE_ALIGNED_STORAGE_PROFILE].filter(profile=>profiles.includes(profile)):[];
  const profileQualifications=Object.hasOwn(p,'pdfNativeTextProfileQualifications')?readPdfNativeTextProfileQualifications(p.pdfNativeTextProfileQualifications):undefined;
  const data={version:Number(c.version),projectId:b.projectId,applicationResourceId:b.applicationResourceId,resourceIds:[...b.resourceIds] as string[],releaseReceiptSha256:p.pdfNativeOperationsReceiptSha256,storageProfiles,...(profileQualifications!==undefined?{profileQualifications}:{})};return freeze({...data,key:JSON.stringify({operation:'compare',...data})});
 }catch{return null;}
}
/** Select before requesting. A failed explicit-profile read is never retried as legacy. */
export function pdfNativeComparisonStorageProfile(capability:PdfNativeComparisonCapability,mode:PdfNativeComparisonMode):PdfNativeComparisonStorageProfile|undefined{
 const profile=mode==='unaligned_records'?PDF_NATIVE_UNALIGNED_STORAGE_PROFILE:PDF_NATIVE_ALIGNED_STORAGE_PROFILE;return capability.storageProfiles.includes(profile)?profile:undefined;
}
export function pdfNativeComparisonMatrix(values:unknown):DrawingDocumentRevisionAffine|null{
 if(!Array.isArray(values)||values.length!==6)return null;const m:number[]=[];for(let i=0;i<6;i++){if(!Object.hasOwn(values,i)||typeof values[i]!=='string'||!values[i].trim())return null;const n=Number(values[i]);if(!Number.isFinite(n)||Math.abs(n)>(i<4?1000:1_000_000))return null;m.push(n);}return Math.abs(m[0]*m[3]-m[1]*m[2])>=1e-8?m as DrawingDocumentRevisionAffine:null;
}
export function validPdfNativeComparisonTolerance(value:string):boolean {return value.trim()!==''&&Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=1&&(Number(value)===0||Number(value)>=1e-8);}
export function pdfNativeComparisonSourceKey(sides:PdfCompareSide[]):string|null{
 const source=pdfComparisonRangeSourceKey(sides);if(!source)return null;return JSON.stringify([source,sides.map(side=>[side.resultId,side.sha256,side.index??null,side.indexManifestSha256??null])]);
}
export function pdfNativeComparisonBounds(sides:PdfCompareSide[],range:PdfComparisonRange|null,scope:PdfNativeComparisonScope,visual:PdfCompareResult|null,selected:string,matrix:string[]):DrawingDocumentBounds|null{
 if(!pdfComparisonRangeReady(range,sides))return null;
 if(scope==='current_range')return (pdfComparisonRangeBounds(range,sides)??[0,0,sides[0].frame.width,sides[0].frame.height]) as DrawingDocumentBounds;
 const m=pdfNativeComparisonMatrix(matrix),region=visual?.regions.find(r=>r.id===selected);if(!m||!visual||!uuid(visual.resultId)||!sealedSha(visual.sha256)||!region||!validPdfComparisonBounds(region.bounds,sides[0].frame)||!same(visual.comparison.matrix,m))return null;
 for(const [i,name]of ['source','secondarySource'].entries()){const s=record(visual.result[name]),side=sides[i];if(s.fileId!==side.file.fileId||s.resourceId!==side.file.resourceId||s.sourceSha256!==side.file.sha256||s.indexResultId!==side.index?.indexResultId||s.indexResultSha256!==side.index?.indexResultSha256||!same(s.coordinateFrame,side.frame))return null;}
 return [...region.bounds] as DrawingDocumentBounds;
}
export function pdfNativeComparisonBlocker(sides:PdfCompareSide[],review:PdfNativeComparisonReview,matrix:string[],range:PdfComparisonRange|null,scope:PdfNativeComparisonScope,visual:PdfCompareResult|null,selected:string,tolerance:string,mode:PdfNativeComparisonMode='aligned'):PdfNativeComparisonBlocker{
 if(!pdfNativeComparisonSourceKey(sides))return 'sources';if(!review.rangeReady||!pdfComparisonRangeReady(range,sides))return 'range';if(!review.pairingReady)return 'pairing';if(!review.pairChecked)return 'pair_review';if(review.pointDraftPending)return 'point_draft';if(mode==='aligned'&&!review.alignmentChecked)return 'alignment_review';if(mode==='aligned'&&!pdfNativeComparisonMatrix(matrix))return 'matrix';if(!pdfNativeComparisonBounds(sides,range,scope,visual,selected,matrix))return 'pixel_region';if(sides.some(side=>!side.index||!sealedSha(side.indexManifestSha256)))return 'indexes';if(!validPdfNativeComparisonTolerance(tolerance))return 'tolerance';return null;
}
export function pdfNativeComparisonIndexReference(value:unknown,side:PdfCompareSide,capability:PdfNativeComparisonCapability){return pdfTextMatchIndexReference(value,side,capability);}
/** Reuse full stored metadata validation for compare; text-directory search qualification is a separate capability. */
export async function readPdfNativeComparisonIndex(value:unknown,bytes:unknown,side:PdfCompareSide,capability:PdfNativeComparisonCapability):Promise<PdfNativeComparisonIndex>{
 json(value,256*1024);json(side,256*1024);json(capability,128*1024);const selected=copy(side),opened=copy(value),authority=copy(capability),ref=pdfNativeComparisonIndexReference(opened,selected,authority);if(!(bytes instanceof Uint8Array)||bytes.byteLength!==ref.sizeBytes)return fail();
 const immutableBytes=new Uint8Array(bytes),prepared=await readVisualCompareIndex(opened,immutableBytes,selected,authority);if(!prepared.index||prepared.index.indexResultId!==selected.index?.indexResultId||prepared.index.indexResultSha256!==selected.index.indexResultSha256||prepared.indexManifestSha256!==selected.indexManifestSha256)return fail();
 const manifest=record(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(immutableBytes))),header=record(manifest.header),source:DrawingDocumentRevisionSource={...copy(ref.source),...copy(prepared.index),indexManifestSha256:ref.manifestSha256,parserProfile:String(header.parserProfile),coordinateFrame:copy(prepared.frame)};
 return freeze({key:pdfNativeComparisonSourceKey([prepared,prepared])!,source,summary:copy(manifest.summary) as DrawingDocumentIndexSummary,manifestSha256:ref.manifestSha256});
}
export function pdfNativeComparisonRequest(sides:PdfCompareSide[],matrix:DrawingDocumentRevisionAffine|null,bounds:DrawingDocumentBounds,tolerance:number,notes:PdfNativeComparisonNotes,rowFilter:PdfNativeComparisonRowFilter,previous?:PdfNativeComparisonPage,content:PdfNativeComparisonContent='all',recordPairs:PdfNativeRecordPairWire[]=[],mode:PdfNativeComparisonMode='aligned',signatureStorageProfile?:PdfNativeComparisonStorageProfile):DrawingDocumentRevisionRequest{
 if(sides.length!==2||!sides[0].index||!sides[1].index||!validPdfComparisonBounds(bounds,sides[0].frame)||!string(notes.pairingNote,1000)||mode==='aligned'&&(!matrix||!string(notes.alignmentNote,1000))||!['aligned','unaligned_records'].includes(mode)||!['all','text'].includes(content))return fail();
 if(signatureStorageProfile!==undefined&&signatureStorageProfile!==(mode==='unaligned_records'?PDF_NATIVE_UNALIGNED_STORAGE_PROFILE:PDF_NATIVE_ALIGNED_STORAGE_PROFILE))return fail();
 const profile=mode==='unaligned_records'?PDF_NATIVE_UNALIGNED_STORAGE_PROFILE:signatureStorageProfile;
 const request:DrawingDocumentRevisionRequest={operation:'compare',...copy(sides[0].index),comparison:{secondary:copy(sides[1].index),sheetPairing:{mode:'manual',confirmed:true,note:notes.pairingNote},alignment:mode==='unaligned_records'?{mode:'unaligned',note:PDF_NATIVE_UNALIGNED_NOTE}:{mode:'manual_affine',matrix:[...matrix!],confirmed:true,note:notes.alignmentNote},coordinateTolerance:tolerance,bounds:[...bounds],limit:PDF_NATIVE_COMPARISON_LIMIT,...(profile?{signatureStorageProfile:profile}:{}),...(rowFilter==='changed_or_unpaired_v1'?{rowFilter}:{}),...(content==='text'?{kinds:['text'],textEvidenceMode:'native_text_parts_v1'}:{})}};
 const pairs=checkedPdfNativeRecordPairWire(recordPairs);if(pairs.length){if(content!=='text'||mode!=='aligned')return fail();request.comparison.recordPairs=pairs;}
 if(previous){const p=previous.result.comparison;if(p.pageComplete||!string(p.nextCursor,2048)||previous.seenCursors.includes(p.nextCursor))return fail();request.comparison.cursor=p.nextCursor;const {cursor:_,...nextBase}=request.comparison,{cursor:__,...priorBase}=previous.request.comparison;if(!same(nextBase,priorBase))return fail();}
 return request;
}
/** The bridge owns the primary resource. The full retained DTO remains local for the root reader. */
export function pdfNativeComparisonWire(request:DrawingDocumentRevisionRequest){const {sourceResourceId:_,...wire}=request;return copy(wire);}
function expectation(indexes:PdfNativeComparisonIndex[],request:DrawingDocumentRevisionRequest,previous?:PdfNativeComparisonPage):DrawingDocumentRevisionOutputExpectation{
 if(indexes.length!==2)return fail();return {request,primary:{source:indexes[0].source,summary:indexes[0].summary},secondary:{source:indexes[1].source,summary:indexes[1].summary},...(previous?{comparisonSha256:previous.result.comparison.comparisonSha256}:{})};
}
export function readPdfNativeComparison(value:unknown,sides:PdfCompareSide[],indexes:PdfNativeComparisonIndex[],capability:PdfNativeComparisonCapability,request:DrawingDocumentRevisionRequest,contextKey:string,previous?:PdfNativeComparisonPage):PdfNativeComparisonPage{
 if(request.comparison.signatureStorageProfile!==undefined&&!capability.storageProfiles.includes(request.comparison.signatureStorageProfile))return fail();
 json(value,512*1024);const response=compareResponse(copy(value),'compare',sides[0].file);if(!uuid(response.resultId)||previous&&(previous.contextKey!==contextKey||previous.capabilityKey!==capability.key))return fail();json(response.result,128*1024);
 const result=readDrawingDocumentRevisionToolResult(response.result,expectation(indexes,request,previous)),p=result.comparison;if(previous&&(!same(previous.result.comparison.summary,p.summary)||!same(previous.result.comparison.coverage,p.coverage)))return fail();
 const seen=new Set(previous?.seenRowIds??[]),cursors=[...(previous?.seenCursors??[]),...(request.comparison.cursor?[request.comparison.cursor]:[])];for(const row of p.records){if(seen.has(row.id))return fail();seen.add(row.id);}if(p.nextCursor!==null&&cursors.includes(p.nextCursor)||seen.size>50000)return fail();
 return freeze({resultId:response.resultId,sha256:response.sha256,contextKey,capabilityKey:capability.key,request:copy(request),result,pages:(previous?.pages??0)+1,browsed:(previous?.browsed??0)+p.records.length,seenRowIds:[...seen],seenCursors:cursors});
}
export const PDF_NATIVE_COMPARISON_VISITED_LIMIT=32;
export type PdfNativeComparisonPageReference=Readonly<{resultId:string;sha256:string;contextKey:string;capabilityKey:string;number:number;browsed:number;returnedRows:number;cursor?:string;nextCursor:string|null;comparisonSha256:string}>;
/** Only light sealed references are retained per page. One verified frontier owns the cumulative cursor/row chain. */
export function pdfNativeComparisonPageReference(page:PdfNativeComparisonPage):PdfNativeComparisonPageReference{return freeze({resultId:page.resultId,sha256:page.sha256,contextKey:page.contextKey,capabilityKey:page.capabilityKey,number:page.pages,browsed:page.browsed,returnedRows:page.result.comparison.records.length,...(page.request.comparison.cursor?{cursor:page.request.comparison.cursor}:{}),nextCursor:page.result.comparison.nextCursor,comparisonSha256:page.result.comparison.comparisonSha256});}
/** Reopen an already visited sealed slice; it never advances or replaces the independent frontier. */
export function readPdfNativeComparisonVisitedPage(value:unknown,reference:PdfNativeComparisonPageReference,sides:PdfCompareSide[],indexes:PdfNativeComparisonIndex[],capability:PdfNativeComparisonCapability,contextKey:string,frontier:PdfNativeComparisonPage):PdfNativeComparisonPage{
 if(reference.contextKey!==contextKey||reference.capabilityKey!==capability.key||frontier.contextKey!==contextKey||frontier.capabilityKey!==capability.key||!uuid(reference.resultId)||!sealedSha(reference.sha256)||!Number.isSafeInteger(reference.number)||reference.number<1||reference.number>frontier.pages||!Number.isSafeInteger(reference.browsed)||reference.browsed<reference.returnedRows||reference.browsed>frontier.browsed||!Number.isSafeInteger(reference.returnedRows)||reference.returnedRows<0||reference.returnedRows>PDF_NATIVE_COMPARISON_LIMIT||reference.number===1&&reference.cursor!==undefined||reference.number>1&&!string(reference.cursor,2048))return fail();
 const request=copy(frontier.request);delete request.comparison.cursor;if(reference.cursor)request.comparison.cursor=reference.cursor;
 const original=readDrawingDocumentRevisionRequest(record(value).drawingDocumentRevisionRequest);if(!same(original,request))return fail();
 const checked=readPdfNativeComparison(value,sides,indexes,capability,request,contextKey),p=checked.result.comparison,last=frontier.result.comparison;
 if(checked.resultId!==reference.resultId||checked.sha256!==reference.sha256||p.comparisonSha256!==reference.comparisonSha256||p.comparisonSha256!==last.comparisonSha256||!same(p.summary,last.summary)||!same(p.coverage,last.coverage)||p.nextCursor!==reference.nextCursor||p.records.length!==reference.returnedRows||p.records.some(row=>!frontier.seenRowIds.includes(row.id)))return fail();
 // Share the one immutable cumulative chain, while displaying the visited page's original position.
 return freeze({...checked,pages:reference.number,browsed:reference.browsed,seenRowIds:frontier.seenRowIds,seenCursors:frontier.seenCursors});
}
/** Reopen one sealed page only. It is evidence for a pending draft, never a current comparison result or a resumable cursor. */
export function readPdfNativePairReviewPage(value:unknown,reference:PdfNativePairReviewReference,visual:PdfComparisonReceipt,sides:PdfCompareSide[],indexes:PdfNativeComparisonIndex[],capability:PdfNativeComparisonCapability,contextKey:string,bindingKey:string){
 json(value,512*1024);if(reference.visualResultId!==visual.resultId||reference.visualSha256!==visual.sha256)throw new PdfNativePairReviewError('context');
 const request=readDrawingDocumentRevisionRequest(record(value).drawingDocumentRevisionRequest),c=request.comparison;
 if(!same(c.kinds,['text'])||c.textEvidenceMode!=='native_text_parts_v1'||c.signatureStorageProfile!==undefined&&c.signatureStorageProfile!==PDF_NATIVE_ALIGNED_STORAGE_PROFILE||!c.sheetPairing.confirmed||c.alignment.mode!=='manual_affine'||!c.alignment.confirmed)throw new PdfNativePairReviewError('context');
 const page=readPdfNativeComparison(value,sides,indexes,capability,request,contextKey);
 if(page.resultId!==reference.nativeResultId||page.sha256!==reference.nativeResultSha256||page.result.comparison.comparisonSha256!==reference.comparisonSha256)throw new PdfNativePairReviewError('context');
 assertPdfNativePairReviewVisual(visual,sides,page);const drafts=completePdfNativeRecordPairDrafts(page,sides,bindingKey,contextKey);
 return{page,drafts,settings:{content:'text' as const,rowFilter:c.rowFilter??'all' as PdfNativeComparisonRowFilter,tolerance:c.coordinateTolerance,bounds:c.bounds??[0,0,sides[0].frame.width,sides[0].frame.height],pairs:drafts.length,pairingNote:c.sheetPairing.note,alignmentNote:c.alignment.note}};
}
export function assertPdfNativePairReviewRequest(saved:PdfNativeComparisonPage,current:DrawingDocumentRevisionRequest){
 const {cursor:_,signatureStorageProfile:oldProfile,...old}=saved.request.comparison,{cursor:__,signatureStorageProfile:nextProfile,...next}=current.comparison;
 // The saved page was already checked against its own sealed DTO and profile.
 // Only this human-settings comparison projects out a legal aligned storage profile.
 if([oldProfile,nextProfile].some(profile=>profile!==undefined&&profile!==PDF_NATIVE_ALIGNED_STORAGE_PROFILE)||!old.sheetPairing.confirmed||!next.sheetPairing.confirmed||old.alignment.mode!=='manual_affine'||!old.alignment.confirmed||next.alignment.mode!=='manual_affine'||!next.alignment.confirmed)throw new PdfNativePairReviewError('context');
 if(!same(old.sheetPairing,next.sheetPairing)||!same(old.alignment,next.alignment))throw new PdfNativePairReviewError('review_notes');
 if(!same(old,next)||!same(Object.fromEntries(Object.entries(saved.request).filter(([k])=>k!=='comparison')),Object.fromEntries(Object.entries(current).filter(([k])=>k!=='comparison'))))throw new PdfNativePairReviewError('settings');
}
export function pdfNativeComparisonPreviewRequest(sides:PdfCompareSide[],page:PdfNativeComparisonPage,rowId:string,side:'primary'|'secondary'){
 const row=page.result.comparison.records.find(r=>r.id===rowId),reference=row?.[side],current=sides[side==='primary'?0:1];if(!reference||!current||!uuid(page.resultId)||!sealedSha(page.sha256)||reference.fileId!==current.file.fileId||reference.sourceSha256!==current.file.sha256||reference.indexResultId!==current.index?.indexResultId||reference.indexResultSha256!==current.index?.indexResultSha256||reference.pageFingerprint!==current.frame.pageFingerprint)return fail();
 return {resultId:current.resultId,artifactIndex:0,nativeRevision:{comparisonResultId:page.resultId,comparisonResultSha256:page.sha256,focusRowId:rowId,side}};
}
export function readPdfNativeComparisonPreview(value:unknown,request:ReturnType<typeof pdfNativeComparisonPreviewRequest>,row:DrawingDocumentRevisionRow,frames?:{source:PdfCompareFrame;view:PdfCompareFrame}):{focused:boolean;padded:boolean;clipped:boolean}{
 json(value,128*1024);const r=record(value),n=record(r.nativeRevision),ref=request.nativeRevision,source=row[ref.side];
 const bounds=(v:unknown)=>Array.isArray(v)&&v.length===4&&v.every(x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=1e9)&&v[0]<=v[2]&&v[1]<=v[3];
 if(r.opened!==true||!source||n.comparisonResultId!==ref.comparisonResultId||n.comparisonResultSha256!==ref.comparisonResultSha256||n.focusRowId!==ref.focusRowId||n.side!==ref.side||n.geometryKind!=='native_record_axis_aligned_bounds'||n.quadAvailable!==false||typeof n.focusAvailable!=='boolean'||!bounds(n.sourceBounds)||!same(n.sourceBounds,source.sourceBounds)||!bounds(n.viewBounds)||frames&&same(frames.source,frames.view)&&!same(n.viewBounds,n.sourceBounds)||n.displayBounds!==undefined&&!bounds(n.displayBounds)||n.displayPadding!==undefined&&typeof n.displayPadding!=='boolean'||n.clippedToPage!==undefined&&typeof n.clippedToPage!=='boolean'||n.focusAvailable&&n.focusUnavailableReason!==undefined||!n.focusAvailable&&!['outside_page_bounds','degenerate_bounds'].includes(String(n.focusUnavailableReason)))return fail();
 return {focused:n.focusAvailable,padded:n.displayPadding===true,clipped:n.clippedToPage===true};
}

import {record} from '../../domain/value';
import {compareFrame,compareResponse,sealedSha,type PdfCompareSide} from './pdfComparison';
import {pdfHybridSideKey} from './pdfHybridRegions';

export type PdfNativeTextBounds=[number,number,number,number];
export type PdfNativeTextRow={id:string;kind:'text';ordinal:number;text:string;bounds:PdfNativeTextBounds;origin:[number,number];layer:string};
export type PdfNativeTextRequest={operation:'search';fileId:string;expectedSourceSha256:string;pageNumber:number;indexResultId:string;indexResultSha256:string;rotation:0;kinds:['text'];text:string;limit:32;cursor?:string};
export type PdfNativeTextPage={resultId:string;sha256:string;sourceKey:string;queryText:string;request:PdfNativeTextRequest;rows:PdfNativeTextRow[];nextCursor:string|null;terminal:boolean;indexComplete:boolean;totalRecordCount:number;pageNumber:number;browsed:number;lastOrdinal:number;seenIds:string[];seenCursors:string[]};
export type PdfNativeTextFocus={sourceKey:string;sideIndex:number;row:PdfNativeTextRow};
export class PdfNativeTextSearchError extends Error {constructor(){super('Native text search source, index, query or result changed.');}}
const fail=():never=>{throw new PdfNativeTextSearchError();};
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(value);
const coordinate=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=1_000_000;
const dense=(value:unknown,length:number):value is number[]=>Array.isArray(value)&&value.length===length&&Array.from({length},(_,i)=>i).every(i=>Object.hasOwn(value,i)&&coordinate(value[i]));
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const count=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=1_000_000;
const cursor=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=2048&&!/[\u0000-\u001f\u007f]/u.test(value);
const normalized=(value:string)=>value.normalize('NFKC').toLocaleLowerCase('en-US');
export const validPdfNativeTextQuery=(value:unknown):value is string=>typeof value==='string'&&!!value.trim()&&value.length<=256&&!/[\u0000-\u001f\u007f]/u.test(value);
function sameFrame(value:unknown,wanted:unknown){
 try{const read=(v:unknown)=>{const f=compareFrame(v);if(typeof f.rotation!=='number'||!dense(f.cropBox,4)||f.cropBox[0]>=f.cropBox[2]||f.cropBox[1]>=f.cropBox[3])return fail();return [f.coordinateSystem,f.pageNumber,f.width,f.height,f.rotation,f.cropBox,f.pageFingerprint];};return equal(read(value),read(wanted));}catch{return false;}
}

/** Canonical source/page/full frame and both sealed index references bind every hit. */
export function pdfNativeTextSearchSideKey(side:PdfCompareSide):string {
 try{const frame=compareFrame(side.frame);if(!dense(frame.cropBox,4)||frame.cropBox[0]>=frame.cropBox[2]||frame.cropBox[1]>=frame.cropBox[3]||typeof frame.rotation!=='number'||!uuid(side.resultId)||!sealedSha(side.sha256)||side.artifact?.kind!=='drawing_document_page')return fail();return pdfHybridSideKey(side);}catch{return fail();}
}
function baseRequest(side:PdfCompareSide,text:string):PdfNativeTextRequest {
 pdfNativeTextSearchSideKey(side);if(!validPdfNativeTextQuery(text))return fail();
 return {operation:'search',fileId:side.file.fileId,expectedSourceSha256:side.file.sha256,pageNumber:side.number,indexResultId:side.index!.indexResultId,indexResultSha256:side.index!.indexResultSha256,rotation:0,kinds:['text'],text,limit:32};
}
export function pdfNativeTextSearchRequest(side:PdfCompareSide,text:string,previous?:PdfNativeTextPage):PdfNativeTextRequest {
 const request=baseRequest(side,text);
 if(!previous)return request;
 validRequest(side,previous.request);
 if(previous.sourceKey!==pdfNativeTextSearchSideKey(side)||previous.queryText!==text||previous.request.text!==text||previous.terminal||!cursor(previous.nextCursor)||previous.seenCursors.includes(previous.nextCursor))return fail();
 return {...request,cursor:previous.nextCursor};
}
function validRequest(side:PdfCompareSide,request:PdfNativeTextRequest){
 const wanted=baseRequest(side,request.text);if(request.cursor!==undefined){if(!cursor(request.cursor))return fail();wanted.cursor=request.cursor;}
 if(!equal(request,wanted))return fail();
}

/** Resident search matches record text; row bounds and origin are not glyph quads. */
export function readPdfNativeTextSearch(value:unknown,side:PdfCompareSide,request:PdfNativeTextRequest,previous?:PdfNativeTextPage):PdfNativeTextPage {
 validRequest(side,request);const sourceKey=pdfNativeTextSearchSideKey(side);
 if(request.cursor!==undefined){if(!previous||!equal(request,pdfNativeTextSearchRequest(side,request.text,previous)))return fail();}
 else if(previous)return fail();
 const response=compareResponse(value,'search',side.file),r=response.result,q=record(r.query),page=record(r.page),coverage=record(q.coverage),filters=record(q.filters),frame=side.frame;
 if(new TextEncoder().encode(JSON.stringify(r)).length>160*1024||!uuid(response.resultId)||!Array.isArray(r.artifacts)||r.artifacts.length!==0
  ||q.schemaVersion!=='drawing-document-index.v1'||q.indexResultId!==side.index!.indexResultId||q.indexManifestSha256!==side.indexManifestSha256||q.quantityEligible!==false
  ||!sameFrame(q.coordinateFrame,frame)||!sameFrame(page.coordinateFrame,frame)||page.pageNumber!==frame.pageNumber||page.pageFingerprint!==frame.pageFingerprint
  ||['coordinateSystem','width','height','rotation'].some(key=>page[key]!==undefined&&page[key]!==record(frame)[key])||page.cropBox!==undefined&&!equal(page.cropBox,frame.cropBox)
  ||!equal(Object.keys(filters).sort(),['kinds','rotation','text'])||filters.rotation!==0||!equal(filters.kinds,['text'])||filters.text!==request.text
  ||!Array.isArray(q.records)||q.records.length>32||!Array.from({length:q.records.length},(_,i)=>i).every(i=>Object.hasOwn(q.records as unknown[],i))
  ||typeof coverage.indexComplete!=='boolean'||!count(coverage.totalRecordCount)||coverage.loadedRecordCount!==q.records.length||coverage.loadedRecordCount>coverage.totalRecordCount||coverage.semanticCoverage!=='unavailable'
  ||typeof q.pageComplete!=='boolean'||q.nextCursor!==null&&!cursor(q.nextCursor)||q.pageComplete!==(q.nextCursor===null))return fail();
 const seenCursors=[...(previous?.seenCursors??[]),...(request.cursor?[request.cursor]:[])];
 if(q.nextCursor!==null&&(seenCursors.includes(q.nextCursor as string)||q.nextCursor===request.cursor))return fail();
 if(previous&&(previous.indexComplete!==coverage.indexComplete||previous.totalRecordCount!==coverage.totalRecordCount))return fail();
 const seenIds=new Set(previous?.seenIds??[]);let last=previous?.lastOrdinal??-1;
 const rows:PdfNativeTextRow[]=q.records.map((value:unknown)=>{
  const row=record(value);
  if(row.kind!=='text'||row.quantityEligible!==false||typeof row.id!=='string'||!/^pdf-text:[a-f0-9]{64}$/u.test(row.id)||seenIds.has(row.id)
   ||!count(row.ordinal)||row.ordinal>=Number(coverage.totalRecordCount)||row.ordinal<=last||!dense(row.bounds,4)||row.bounds[0]>row.bounds[2]||row.bounds[1]>row.bounds[3]
   ||!dense(row.origin,2)||typeof row.layer!=='string'||row.layer.length>512||typeof row.text!=='string'||row.text.length>16_384||!normalized(row.text).includes(normalized(request.text)))return fail();
  seenIds.add(row.id);last=row.ordinal;
  return {id:row.id,kind:'text',ordinal:row.ordinal,text:row.text,bounds:[...row.bounds] as PdfNativeTextBounds,origin:[...row.origin] as [number,number],layer:row.layer};
 });
 const browsed=(previous?.browsed??0)+rows.length;if(browsed>Number(coverage.totalRecordCount))return fail();
 return {resultId:response.resultId,sha256:response.sha256,sourceKey,queryText:request.text,request:{...request,kinds:['text']},rows,nextCursor:q.nextCursor as string|null,terminal:q.pageComplete as boolean,indexComplete:coverage.indexComplete as boolean,totalRecordCount:Number(coverage.totalRecordCount),pageNumber:(previous?.pageNumber??0)+1,browsed,lastOrdinal:last,seenIds:[...seenIds],seenCursors};
}

export function pdfNativeTextFocusBounds(focus:PdfNativeTextFocus|null,side:PdfCompareSide,sideIndex:number):PdfNativeTextBounds|null {
 if(!focus||focus.sideIndex!==sideIndex)return null;
 try{if(focus.sourceKey!==pdfNativeTextSearchSideKey(side)||!dense(focus.row.bounds,4))return null;}catch{return null;}
 const b=focus.row.bounds,bounds:PdfNativeTextBounds=[Math.max(0,b[0]),Math.max(0,b[1]),Math.min(side.frame.width,b[2]),Math.min(side.frame.height,b[3])];
 return bounds[0]<bounds[2]&&bounds[1]<bounds[3]?bounds:null;
}
export function pdfNativeTextPreviewRequest(side:PdfCompareSide,page:PdfNativeTextPage,rowId:string){
 if(page.sourceKey!==pdfNativeTextSearchSideKey(side)||!uuid(page.resultId)||!sealedSha(page.sha256)||!page.rows.some(row=>row.id===rowId))return fail();validRequest(side,page.request);
 return {resultId:side.resultId,artifactIndex:0,nativeIndex:{indexResultId:side.index!.indexResultId,indexResultSha256:side.index!.indexResultSha256,queryResultId:page.resultId,queryResultSha256:page.sha256,focusRecordIds:[rowId]}};
}
export function readPdfNativeTextPreview(value:unknown,request:ReturnType<typeof pdfNativeTextPreviewRequest>):'focused'|'unavailable' {
 const result=record(value),summary=record(result.nativeSummary),ids=summary.focusUnavailableIds;
 if(result.opened!==true||summary.indexResultId!==request.nativeIndex.indexResultId||summary.queryResultId!==request.nativeIndex.queryResultId
  ||!Array.isArray(ids)||ids.length>1||!Array.from({length:ids.length},(_,i)=>i).every(i=>Object.hasOwn(ids,i)&&ids[i]===request.nativeIndex.focusRecordIds[0]))return fail();
 return ids.length?'unavailable':'focused';
}

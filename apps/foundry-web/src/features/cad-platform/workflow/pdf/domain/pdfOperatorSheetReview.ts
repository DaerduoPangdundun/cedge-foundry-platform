import {compareFrame,sealedSha,type PdfCompareSide} from './pdfComparison';
import {pdfSheetPairingConflict,type PdfSheetPairing} from './pdfSheetClues';

export type PdfOperatorSheetDraft={bounds:number[]|null;drawingId:string;title:string;revision:string};
export type PdfOperatorSheetIdentity=PdfOperatorSheetDraft&{origin:'operator_review';source:{resourceId:string;fileId:string;sourceSha256:string;pageNumber:number;pageFingerprint:string}};
export type PdfOperatorSheetStatus={active:boolean;ready:boolean;conflictingIds:boolean;reason:'required'|'incomplete'|'bounds'|'text'|'source'|null};
export class PdfOperatorSheetReviewError extends Error{constructor(readonly reason:'invalid'|'source_changed'|'budget'|'explanation'){super(`Operator sheet review: ${reason}`);}}
const prefix='Operator sheet review v1: ',hints=['needs_review','same_id_candidate','conflicting_id','conflicting_floor'];
const exact=(value:unknown,keys:string[]):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const id=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=200&&!/[\u0000-\u001f\u007f]/u.test(value);
const text=(value:unknown,max:number):value is string=>typeof value==='string'&&value.length<=max&&!/[\u0000-\u001f\u007f]/u.test(value);
const title=(value:unknown):value is string=>typeof value==='string'&&value.length<=300&&!/[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
export const emptyPdfOperatorSheetDrafts=():PdfOperatorSheetDraft[]=>[0,1].map(()=>({bounds:null,drawingId:'',title:'',revision:''}));
export const pdfOperatorReviewRequired=(pairing:PdfSheetPairing)=>pairing.status==='needs_review';
function sourceValid(side:PdfCompareSide){try{return !!side&&id(side.file.resourceId)&&id(side.file.fileId)&&sealedSha(side.file.sha256)&&side.number===compareFrame(side.frame).pageNumber;}catch{return false;}}
export function inspectPdfOperatorSheetDrafts(sides:PdfCompareSide[],drafts:PdfOperatorSheetDraft[],required=false):PdfOperatorSheetStatus{
 const fail=(reason:PdfOperatorSheetStatus['reason']):PdfOperatorSheetStatus=>({active:!!drafts?.length,ready:false,conflictingIds:false,reason});
 if(!Array.isArray(drafts))return fail('incomplete');
 if(!drafts.length)return {active:false,ready:!required,conflictingIds:false,reason:required?'required':null};
 if(sides.length!==2||sides.some(side=>!sourceValid(side)))return fail('source');
 if(drafts.length!==2)return fail('incomplete');
 for(const [i,draft] of drafts.entries()){
  if(!exact(draft,['bounds','drawingId','title','revision']))return fail('incomplete');
  if(!text(draft.drawingId,160)||!title(draft.title)||!text(draft.revision,120))return fail('text');
  if(!draft.drawingId.trim()||draft.bounds===null)return fail('incomplete');
  const bounds=draft.bounds,frame=sides[i].frame;
  if(!Array.isArray(bounds)||bounds.length!==4||![0,1,2,3].every(i=>typeof bounds[i]==='number'&&Number.isFinite(bounds[i]))
   ||bounds[0]<0||bounds[1]<0||bounds[2]>frame.width||bounds[3]>frame.height||bounds[2]-bounds[0]<.1||bounds[3]-bounds[1]<.1)return fail('bounds');
 }
 // Keep suffixes, case and literal human transcription. A match never confirms
 // the pairing, and a difference remains an explicit operator-review conflict.
 return {active:true,ready:true,conflictingIds:drafts[0].drawingId!==drafts[1].drawingId,reason:null};
}
export function pdfOperatorExplanationReady(value:string){return typeof value==='string'&&Array.from(value.trim()).length>=10&&value.length<=500&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);}
function compact(drafts:PdfOperatorSheetDraft[],contexts:string[],hint:string,explanation:string){return {origin:'operator_review',sides:drafts.map((draft,i)=>({contextSha256:contexts[i],bounds:draft.bounds,drawingId:draft.drawingId,title:draft.title,revision:draft.revision})),nativeHint:hint,exception:explanation};}
export function pdfOperatorSheetNoteLength(drafts:PdfOperatorSheetDraft[],hint:string,explanation:string){return (prefix+JSON.stringify(compact(drafts,['0'.repeat(64),'0'.repeat(64)],hint,explanation))).length;}
export function inspectPdfOperatorPairingReview(sides:PdfCompareSide[],drafts:PdfOperatorSheetDraft[],pairing:PdfSheetPairing,explanation:string){
 const required=pdfOperatorReviewRequired(pairing),status=inspectPdfOperatorSheetDrafts(sides,drafts,required),conflict=pdfSheetPairingConflict(pairing)||status.conflictingIds;
 const explanationReady=!conflict||pdfOperatorExplanationReady(explanation),noteLength=status.active?pdfOperatorSheetNoteLength(drafts,pairing.status,explanation):0;
 return {...status,required,conflict,explanationReady,noteLength,ready:status.ready&&explanationReady&&noteLength<=1000};
}
async function contextSha(side:PdfCompareSide){
 if(!sourceValid(side))throw new PdfOperatorSheetReviewError('source_changed');
 const frame=compareFrame(side.frame),value={schema:'pdf-operator-sheet-source.v1',sourceResourceId:side.file.resourceId,fileId:side.file.fileId,sourceSha256:side.file.sha256,pageNumber:side.number,
  frame:{coordinateSystem:frame.coordinateSystem,pageNumber:frame.pageNumber,width:frame.width,height:frame.height,rotation:frame.rotation,cropBox:frame.cropBox,pageFingerprint:frame.pageFingerprint}};
 return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))].map(n=>n.toString(16).padStart(2,'0')).join('');
}
function identity(side:PdfCompareSide,draft:PdfOperatorSheetDraft):PdfOperatorSheetIdentity{return {origin:'operator_review',source:{resourceId:side.file.resourceId,fileId:side.file.fileId,sourceSha256:side.file.sha256,pageNumber:side.number,pageFingerprint:side.frame.pageFingerprint},bounds:draft.bounds?[...draft.bounds]:null,drawingId:draft.drawingId,title:draft.title,revision:draft.revision};}
export async function pdfOperatorSheetReviewNote(sides:PdfCompareSide[],drafts:PdfOperatorSheetDraft[],pairing:PdfSheetPairing,explanation:string){
 const status=inspectPdfOperatorSheetDrafts(sides,drafts,true);if(!status.ready||!hints.includes(pairing.status))throw new PdfOperatorSheetReviewError('invalid');
 const stableDrafts=drafts.map(draft=>({...draft,bounds:[...draft.bounds!]})),nativeHint=pairing.status;
 const conflict=status.conflictingIds||nativeHint==='conflicting_id'||nativeHint==='conflicting_floor';
 if(conflict&&!pdfOperatorExplanationReady(explanation))throw new PdfOperatorSheetReviewError('explanation');
 if(typeof explanation!=='string'||explanation.length>500||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(explanation))throw new PdfOperatorSheetReviewError('explanation');
 const note=prefix+JSON.stringify(compact(stableDrafts,await Promise.all(sides.map(contextSha)),nativeHint,explanation));
 if(note.length>1000)throw new PdfOperatorSheetReviewError('budget');return note;
}
/** Restore only source-bound human evidence. It never becomes native text or OCR. */
export async function readSavedPdfOperatorSheetReview(note:unknown,sides:PdfCompareSide[]):Promise<{drafts:PdfOperatorSheetDraft[];identities:PdfOperatorSheetIdentity[];explanation:string;nativeHint:string}|null>{
 if(typeof note!=='string'||!note.startsWith(prefix))return null;
 if(note.length>1000)throw new PdfOperatorSheetReviewError('invalid');
 let value:unknown;try{value=JSON.parse(note.slice(prefix.length));}catch{throw new PdfOperatorSheetReviewError('invalid');}
 if(!exact(value,['origin','sides','nativeHint','exception'])||value.origin!=='operator_review'||!Array.isArray(value.sides)||value.sides.length!==2||typeof value.nativeHint!=='string'||!hints.includes(value.nativeHint)||typeof value.exception!=='string')throw new PdfOperatorSheetReviewError('invalid');
 const rows=value.sides;
 if(rows.some(row=>!exact(row,['contextSha256','bounds','drawingId','title','revision'])||!sealedSha(row.contextSha256)))throw new PdfOperatorSheetReviewError('invalid');
 const drafts:PdfOperatorSheetDraft[]=rows.map(row=>({bounds:row.bounds,drawingId:row.drawingId,title:row.title,revision:row.revision}));
 const status=inspectPdfOperatorSheetDrafts(sides,drafts,true);if(!status.ready)throw new PdfOperatorSheetReviewError('invalid');
 const stableSides=sides.map(side=>({...side,file:{...side.file},frame:{...side.frame,cropBox:[...side.frame.cropBox]}}));
 const contexts=await Promise.all(stableSides.map(contextSha));if(rows.some((row,i)=>row.contextSha256!==contexts[i]))throw new PdfOperatorSheetReviewError('source_changed');
 const pairing={status:value.nativeHint,primaryIds:[],secondaryIds:[],primaryFloors:[],secondaryFloors:[]} as PdfSheetPairing;
 // Re-encode to enforce exact fields, limits, conflict explanation and canonical
 // source bindings without silently repairing a malformed sealed note.
 if(await pdfOperatorSheetReviewNote(stableSides,drafts,pairing,value.exception)!==note)throw new PdfOperatorSheetReviewError('invalid');
 return {drafts:drafts.map(draft=>({...draft,bounds:draft.bounds?[...draft.bounds]:null})),identities:stableSides.map((side,i)=>identity(side,drafts[i])),explanation:value.exception,nativeHint:value.nativeHint};
}

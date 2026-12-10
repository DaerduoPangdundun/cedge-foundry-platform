import {record} from '../../domain/value';
import {compareFail,readVisualCompare,sameValue,sealedSha,type PdfCompareFile,type PdfCompareReference,type PdfCompareResult,type PdfCompareSide} from './pdfComparison';

export const PDF_COMPARISON_STATE_KEY='cad-pdf-comparisons';
export const PDF_COMPARISON_HISTORY_LIMIT=24;
const schemaVersion='pdf-drawing-comparison-receipts.v1';
type SavedSource=PdfCompareReference&{pageFingerprint:string};
export type PdfComparisonReceipt={
 resultId:string;sha256:string;comparisonSha256:string;name:string;savedAt:string;
 sources:SavedSource[];matrix:number[];pixelTolerance:number;requestedBounds:number[];
 renderScope:'page_overview'|'selected_region';
};
export class PdfComparisonHistoryError extends Error{
 constructor(readonly reason:'invalid'|'full'|'sources_changed'|'conflict'){super(reason);}
}
function fail(reason:'invalid'|'full'|'sources_changed'|'conflict'='invalid'):never{throw new PdfComparisonHistoryError(reason);}
const exact=(value:Record<string,unknown>,keys:string[])=>Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const id=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=200&&!/[\u0000-\u001f]/u.test(value);
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(value);
const numbers=(value:unknown,length:number,limit:number):value is number[]=>Array.isArray(value)&&value.length===length&&value.every(n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=limit);
function readReceipt(value:unknown):PdfComparisonReceipt{
 const r=record(value);
 if(!exact(r,['resultId','sha256','comparisonSha256','name','savedAt','sources','matrix','pixelTolerance','requestedBounds','renderScope'])
  ||!uuid(r.resultId)||!sealedSha(r.sha256)||!sealedSha(r.comparisonSha256)||typeof r.name!=='string'||!r.name.trim()||r.name.length>120
  ||typeof r.savedAt!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(r.savedAt)||!Number.isFinite(Date.parse(r.savedAt))
  ||!numbers(r.matrix,6,1_000_000)||r.matrix.slice(0,4).some(n=>Math.abs(n)>1000)||Math.abs(r.matrix[0]*r.matrix[3]-r.matrix[1]*r.matrix[2])<1e-8
  ||!Number.isSafeInteger(r.pixelTolerance)||Number(r.pixelTolerance)<0||Number(r.pixelTolerance)>64
  ||!numbers(r.requestedBounds,4,1_000_000)||r.requestedBounds[2]<=r.requestedBounds[0]||r.requestedBounds[3]<=r.requestedBounds[1]
  ||!['page_overview','selected_region'].includes(String(r.renderScope))||!Array.isArray(r.sources)||r.sources.length!==2)return fail();
 for(const value of r.sources){const s=record(value);
  if(!exact(s,['sourceResourceId','fileId','expectedSourceSha256','pageNumber','indexResultId','indexResultSha256','pageFingerprint'])
   ||!id(s.sourceResourceId)||!id(s.fileId)||!sealedSha(s.expectedSourceSha256)||!uuid(s.indexResultId)||!sealedSha(s.indexResultSha256)||!sealedSha(s.pageFingerprint)
   ||!Number.isSafeInteger(s.pageNumber)||Number(s.pageNumber)<1||Number(s.pageNumber)>500)return fail();
 }
 return r as PdfComparisonReceipt;
}
export function readPdfComparisonReceipts(value:unknown):PdfComparisonReceipt[]{
 if(value===null)return [];
 const state=record(value);
 if(!exact(state,['schemaVersion','items'])||state.schemaVersion!==schemaVersion||!Array.isArray(state.items)||state.items.length>PDF_COMPARISON_HISTORY_LIMIT)return fail();
 if(new TextEncoder().encode(JSON.stringify(state)).byteLength>44*1024)return fail();
 const items=state.items.map(readReceipt);
 if(new Set(items.map(item=>item.resultId)).size!==items.length)return fail();
 return items;
}
export function pdfComparisonReceiptsValue(items:PdfComparisonReceipt[]){
 const value={schemaVersion,items};readPdfComparisonReceipts(value);return value;
}
export function makePdfComparisonReceipt(result:PdfCompareResult,sides:PdfCompareSide[],name:string,now=new Date().toISOString()):PdfComparisonReceipt{
 const c=result.comparison;
 return readReceipt({resultId:result.resultId,sha256:result.sha256,comparisonSha256:c.comparisonSha256,name:name.trim(),savedAt:now,
  sources:sides.map(side=>{if(!side.index)return compareFail();return {...side.index,pageFingerprint:side.frame.pageFingerprint};}),
  matrix:c.matrix,pixelTolerance:c.pixelTolerance,requestedBounds:c.requestedBounds,renderScope:c.renderScope});
}
export function resolvePdfComparisonSources(item:PdfComparisonReceipt,files:PdfCompareFile[]):PdfCompareFile[]{
 return readReceipt(item).sources.map(source=>{
  const matches=files.filter(file=>file.fileId===source.fileId&&file.resourceId===source.sourceResourceId&&file.sha256===source.expectedSourceSha256&&/\.pdf$/iu.test(file.name));
  if(matches.length!==1)return fail('sources_changed');return matches[0];
 });
}
export function savedPdfComparisonSides(item:PdfComparisonReceipt,sides:PdfCompareSide[]):PdfCompareSide[]{
 if(sides.length!==2)return fail('sources_changed');
 return sides.map((side,i)=>{const {pageFingerprint,...reference}=item.sources[i];
  if(side.file.fileId!==reference.fileId||side.file.resourceId!==reference.sourceResourceId||side.file.sha256!==reference.expectedSourceSha256
   ||side.number!==reference.pageNumber||side.frame.pageFingerprint!==pageFingerprint)return fail('sources_changed');
  return {...side,index:reference};
 });
}
export function readSavedPdfComparison(value:unknown,item:PdfComparisonReceipt,sides:PdfCompareSide[]){
 const checked=readVisualCompare(value,sides,item.matrix),c=record(checked.response.result.comparison);
 if(checked.response.resultId!==item.resultId||checked.response.sha256!==item.sha256||c.comparisonSha256!==item.comparisonSha256
  ||c.pixelTolerance!==item.pixelTolerance||c.renderScope!==item.renderScope||!sameValue(c.requestedBounds,item.requestedBounds))return compareFail();
 return checked;
}
type StateEntry={revision:number;items:PdfComparisonReceipt[]};
export function readPdfComparisonStateEntry(value:unknown):StateEntry{
 const entry=record(value);
 if(entry.key!==PDF_COMPARISON_STATE_KEY||!Number.isSafeInteger(entry.revision)||Number(entry.revision)<0||!Object.hasOwn(entry,'value'))return fail();
 return {revision:Number(entry.revision),items:readPdfComparisonReceipts(entry.value)};
}
type StateIo={load:()=>Promise<unknown>;save:(revision:number,value:unknown)=>Promise<unknown>};
/** Fresh reads plus bounded compare-and-swap merging preserve other tabs' receipts. */
export async function persistPdfComparisonReceipt(item:PdfComparisonReceipt,io:StateIo):Promise<PdfComparisonReceipt[]>{
 readReceipt(item);let current=readPdfComparisonStateEntry(await io.load());
 for(let attempt=0;attempt<2;attempt++){
  const duplicate=current.items.find(old=>old.resultId===item.resultId);
  if(duplicate){if(duplicate.sha256!==item.sha256||duplicate.comparisonSha256!==item.comparisonSha256)return fail();return current.items;}
  if(current.items.length>=PDF_COMPARISON_HISTORY_LIMIT)return fail('full');
  const value=pdfComparisonReceiptsValue([item,...current.items]);
  try{
   const saved=readPdfComparisonStateEntry(await io.save(current.revision,value));
   if(saved.revision!==current.revision+1||!sameValue(saved.items,value.items))return fail();return saved.items;
  }catch(cause){
   // Also covers a successful write whose response was lost. A permission or
   // transport failure at an unchanged revision is surfaced without retrying it.
   const fresh=readPdfComparisonStateEntry(await io.load());
   if(fresh.revision<=current.revision)throw cause;
   const inserted=fresh.items.find(old=>old.resultId===item.resultId);
   if(inserted){if(inserted.sha256!==item.sha256||inserted.comparisonSha256!==item.comparisonSha256)return fail();return fresh.items;}
   if(attempt===1)return fail('conflict');current=fresh;
  }
 }
 return fail('conflict');
}

import type {PdfComparisonLaunch} from "./pdfComparison";
export const COMPARISON_TASKS_KEY='cad-comparison-tasks';
export type ComparisonTask={taskId:string;launch:PdfComparisonLaunch;status:'ready'|'running'|'completed'|'failed';updatedAt:string;receipt?:PdfComparisonReceipt};
export function readComparisonTasks(value:unknown):ComparisonTask[]{
 if(value===null||value===undefined)return [];
 const root=record(value);if(root.schemaVersion!==1||!Array.isArray(root.items)||root.items.length>256)throw Error('Invalid comparison task history.');
 const seen=new Set<string>();
 return root.items.map(value=>{const task=record(value),launch=record(task.launch);
  if(typeof task.taskId!=='string'||!task.taskId||task.taskId.length>200||seen.has(task.taskId)||!['ready','running','completed','failed'].includes(String(task.status))||typeof task.updatedAt!=='string'||!Number.isFinite(Date.parse(task.updatedAt)))throw Error('Invalid comparison task.');
  seen.add(task.taskId);
  for(const value of [launch.primary,launch.secondary]){const side=record(value);if(!['fileId','resourceId'].every(key=>typeof side[key]==='string'&&String(side[key]).length>0&&String(side[key]).length<=200)||typeof side.sha256!=='string'||!/^[a-f0-9]{64}$/.test(side.sha256)||!Number.isInteger(side.pageNumber)||Number(side.pageNumber)<1||Number(side.pageNumber)>500)throw Error('Invalid comparison source.');}
  if(task.receipt){readPdfComparisonStateEntry({key:PDF_COMPARISON_STATE_KEY,revision:1,value:pdfComparisonReceiptsValue([task.receipt as PdfComparisonReceipt])});
   (task.receipt as PdfComparisonReceipt).sources.forEach((source,i)=>{const side=record(i===0?launch.primary:launch.secondary);if(source.fileId!==side.fileId||source.sourceResourceId!==side.resourceId||source.expectedSourceSha256!==side.sha256||source.pageNumber!==side.pageNumber)throw Error('Comparison task sources changed.');});}
  if(task.status==='completed'&&!task.receipt)throw Error('Completed comparison has no result.');
  return task as ComparisonTask;
 });
}
export async function persistComparisonTask(task:ComparisonTask,io:{load:()=>Promise<unknown>;save:(revision:number,value:unknown)=>Promise<unknown>}):Promise<ComparisonTask[]>{
 readComparisonTasks({schemaVersion:1,items:[task]});
 for(let attempt=0;attempt<3;attempt++){
  const entry=record(await io.load());if(!Number.isSafeInteger(entry.revision)||Number(entry.revision)<0)throw Error('Invalid task history revision.');
  const items=readComparisonTasks(entry.value),prior=items.find(item=>item.taskId===task.taskId);
  if(prior&&JSON.stringify(prior)===JSON.stringify(task))return items;
  if(!prior&&items.length>=256)throw Error('Comparison task history is full.');
  const next=[task,...items.filter(item=>item.taskId!==task.taskId)];
  try{const saved=record(await io.save(Number(entry.revision),{schemaVersion:1,items:next}));if(saved.revision!==Number(entry.revision)+1)throw Error('Invalid saved revision.');return readComparisonTasks(saved.value);}
  catch(error){const failure=record(error);if(failure.status!==409&&failure.code!=='STATE_CHANGED')throw error;if(attempt===2)throw error;}
 }
 throw Error('Comparison task could not be saved.');
}

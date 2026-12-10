import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import {record} from '../workflow/domain/value';
import {ApiError} from '../../../shared/api';
import {PlatformMcpError} from '../../../shared/platform-mcp';

export interface CadLineFrameSelection {layoutName:string;frameLayer:string;titleLayer:string}
type CadLineFrameEntryStatus='unresolved_boundary'|'needs_intersection_review'|'multiple_containing_frames'|'one_containing_frame'|'outside_selected_frames'|'no_titled_line_frames';
export const cadLineFramePageSize=50;
export const cadLineFrameBatchSize=100;
const frameId=/^cad-view-line-frame:[a-f0-9]{32}$/u;
const spaceId=/^cad-space:[a-f0-9]{32}$/u;
const handle=/^[a-f0-9]{1,16}$/iu;
const invalid=():never=>{throw Error('MCP area frame review does not match the source or expected page.');};
function nonnegative(value:unknown,maximum=Number.MAX_SAFE_INTEGER):number|null{
 if(value===null)return null;
 return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0&&value<=maximum?value:invalid();
}
const keys=(value:unknown,allowed:ReadonlySet<string>):string[]=>{
 if(!Array.isArray(value)||value.some(key=>typeof key!=='string'||!allowed.has(key))||new Set(value).size!==value.length)return invalid();
 return [...value];
};
export function readCadLineFrameReview(value:unknown,projectId:string,file:CadProjectDrawing,selection:CadLineFrameSelection,offset:number,snapshot?:string,limit=cadLineFramePageSize){
 const body=record(record(value).value),source=record(body.source),returned=record(body.selection),review=record(body.areaFrameReview),page=record(review.page);
 if(body.kind!=='cad.source-view-candidates.v1'||source.projectId!==projectId||source.resourceId!==file.resourceId||source.resourceType!=='upload-files'||source.fileId!==file.fileId||source.sourceSha256!==file.sha256
  ||Object.entries(selection).some(([key,expected])=>returned[key]!==expected)||returned.includeLineFrames!==true||body.quantityEligible!==false||body.candidateOnly!==true
  ||review.kind!=='cad-view-area-frame-review.v1'||review.quantityEligible!==false||review.floorIdentityConfirmed!==false||page.sourceSha256!==file.sha256
  ||typeof page.snapshotId!=='string'||!/^cad-view-area:[a-f0-9]{64}:[a-f0-9]{64}$/u.test(page.snapshotId)||snapshot!==undefined&&page.snapshotId!==snapshot
  ||page.offset!==offset||!Number.isSafeInteger(page.totalRows)||!Array.isArray(review.entries)||review.entries.length>limit||page.returnedRows!==review.entries.length
  ||Number(page.totalRows)<offset+review.entries.length||page.nextOffset!==(offset+review.entries.length<Number(page.totalRows)?offset+review.entries.length:null)
  ||!review.entries.length&&page.nextOffset!==null||!Array.isArray(body.lineFrames)||!Array.isArray(body.titles))return invalid();
 const titles=new Map<string,string>();
 for(const raw of body.titles){
  const t=record(raw);
  if(typeof t.entityId!=='string'||typeof t.plainText!=='string'||titles.has(t.entityId))return invalid();
  titles.set(t.entityId,t.plainText);
 }
 const titleIds=new Set(titles.keys()),frameIds=new Set<string>();
 const frames=body.lineFrames.flatMap(raw=>{
  const f=record(raw);
  if(typeof f.frameId!=='string'||!frameId.test(f.frameId)||f.viewBoundaryConfirmed!==false||!Array.isArray(f.sourceLines)||f.sourceLines.length<4)return invalid();
  const frameTitles=keys(f.titleEntityIds,titleIds);
  if(!frameTitles.length)return [];
  if(frameIds.has(f.frameId))return invalid();frameIds.add(f.frameId);
  const sourceHandles=f.sourceLines.map(edge=>record(edge).handle);
  const handles=[...new Set(sourceHandles.flatMap(value=>typeof value==='string'&&handle.test(value)?[value.toUpperCase()]:[]))];
  return [{id:f.frameId,title:frameTitles.map(id=>titles.get(id)).join(' / '),handles:sourceHandles.every(value=>typeof value==='string'&&handle.test(value))?handles:[]}];
 });
 const seen=new Set<string>();
 const entries=review.entries.map(raw=>{
  const row=record(raw);
  if(typeof row.spaceId!=='string'||!spaceId.test(row.spaceId)||seen.has(row.spaceId))return invalid();seen.add(row.spaceId);
  const contained=keys(row.containedFrameIds,frameIds),intersections=keys(row.needsIntersectionReviewFrameIds,frameIds);
  const status:CadLineFrameEntryStatus=row.status==='unresolved_boundary'&&!contained.length&&!intersections.length?'unresolved_boundary':intersections.length?'needs_intersection_review'
   :contained.length>1?'multiple_containing_frames':contained.length===1?'one_containing_frame':frames.length?'outside_selected_frames':'no_titled_line_frames';
  if(row.status!==status||contained.some(id=>intersections.includes(id)))return invalid();
  const inferred=row.boundaryStatus==='inferred_gap_closure';
  let signals;
  if(row.reviewSignals!==undefined){
   const data=record(row.reviewSignals);
   if(!inferred&&!intersections.length)return invalid();
   signals={containedCandidates:nonnegative(data.sourceContainedCandidateCount),closureCount:nonnegative(data.syntheticClosureCount),gapBasisPoints:nonnegative(data.longestGapBasisPoints,10_000)};
  }
  return {spaceId:row.spaceId,contained,intersections,status,inferred,...(signals?{signals}:{})};
 });
 return {snapshot:page.snapshotId,offset,total:Number(page.totalRows),next:page.nextOffset as number|null,frames,entries};
}

export type CadLineFrameReviewPage=ReturnType<typeof readCadLineFrameReview>;
type ReviewEntry=CadLineFrameReviewPage['entries'][number];

export const needsCadLineFrameReview=(entry:ReviewEntry)=>entry.inferred||entry.status!=='one_containing_frame'&&entry.status!=='no_titled_line_frames';

function isPageCapacityFailure(error:unknown){
 if(error instanceof ApiError)return error.status===413;
 if(!(error instanceof PlatformMcpError)||error.kind!=='tool')return false;
 const body=record(record(error.details).structuredContent),failure=record(record(body.result).error??body.failure);
 return failure.code==='cad_view_area_page_budget';
}

/** Build the review list only after the complete pinned layout inventory has been read. */
export async function collectCadLineFrameReview(page:CadLineFrameReviewPage,read:(offset:number,snapshot:string,limit:number)=>Promise<CadLineFrameReviewPage>,signal:AbortSignal){
 const {snapshot,total}=page;
 if(total>5000)throw Error('Select a smaller layout to review at most 5,000 area candidates.');
 const seen=new Set<string>(),rows:ReviewEntry[]=[];
 let firstOffset:number|null=0,batchSize=cadLineFrameBatchSize;
 while(firstOffset!==null){
  signal.throwIfAborted();
  const remaining=(firstOffset<page.offset?page.offset:total)-firstOffset;
  const limit=Math.min(batchSize,remaining);
  let current:CadLineFrameReviewPage;
  if(firstOffset===page.offset)current=page;
  else{
   try{current=await read(firstOffset,snapshot,limit);}
   catch(error){
    signal.throwIfAborted();
    if(limit<=cadLineFramePageSize||!isPageCapacityFailure(error))throw error;
    batchSize=cadLineFramePageSize;
    current=await read(firstOffset,snapshot,batchSize);
   }
  }
  signal.throwIfAborted();
  const end:number=firstOffset+current.entries.length;
  if(current.snapshot!==snapshot||current.offset!==firstOffset||current.total!==total||end>total
   ||current.next!==(end<total?end:null)||current.next!==null&&!current.entries.length)return invalid();
  for(const entry of current.entries){
   if(seen.has(entry.spaceId))return invalid();
   seen.add(entry.spaceId);
   if(needsCadLineFrameReview(entry))rows.push(entry);
  }
  firstOffset=current.next;
 }
 if(seen.size!==total)return invalid();
 const priority=(entry:ReviewEntry)=>entry.intersections.length?0:entry.inferred?1:2;
 return rows.sort((a,b)=>priority(a)-priority(b)
  ||(priority(a)===0?(b.signals?.containedCandidates??-1)-(a.signals?.containedCandidates??-1)
    :(b.signals?.gapBasisPoints??-1)-(a.signals?.gapBasisPoints??-1))||a.spaceId.localeCompare(b.spaceId));
}

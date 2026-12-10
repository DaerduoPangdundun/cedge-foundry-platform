import {createHash} from 'node:crypto';
import type {CadEnginePort} from './cad_contract.js';
import type {CadSourceViewResult} from './cad_source_views_contract.js';
import {CadError,cadDenied} from './cad_source.js';

export interface CadViewAreaFramePageRequest {offset?:number;limit?:number;expectedSnapshotId?:string}
const snapshotPattern=/^cad-view-area:([a-f0-9]{64}):[a-f0-9]{64}$/u;
const fields=['spaceId','drawingId','containerType','containerName','identityEvidenceJson'];
const invalid=():never=>cadDenied('CAD area evidence does not match the selected view source.',502);
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:invalid();
const point=(value:unknown):value is [number,number]=>Array.isArray(value)&&value.length===2&&value.every(n=>typeof n==='number'&&Number.isFinite(n));
const basis='native_boundary_samples_and_titled_line_frame_overlap';
type Point=readonly [number,number];
type FrameEdge={x:number;y:number;dx:number;dy:number};

function frameDistance([x,y]:Point,edge:FrameEdge,orientation:number,tolerance:number){
 return orientation*(edge.dx*(y-edge.y)-edge.dy*(x-edge.x))+tolerance;
}

/** Clip an outer-ring segment against the four inward frame half-planes. */
function touchesFrame(start:Point,end:Point,edges:FrameEdge[],orientation:number,tolerance:number){
 let enter=0,exit=1;
 for(const edge of edges){
  const a=frameDistance(start,edge,orientation,tolerance),b=frameDistance(end,edge,orientation,tolerance);
  if(a<0&&b<0)return false;
  if(a<0)enter=Math.max(enter,a/(a-b));
  else if(b<0)exit=Math.min(exit,a/(a-b));
  if(enter>exit)return false;
 }
 return true;
}

function frameCornerInsideRing([x,y]:Point,ring:readonly Point[]){
 let inside=false;
 for(let i=0;i<ring.length;i++){
  const [ax,ay]=ring[i]!,[bx,by]=ring[(i+1)%ring.length]!;
  if((ay>y)!==(by>y)&&x-ax<(bx-ax)*((y-ay)/(by-ay)))inside=!inside;
 }
 return inside;
}

function reviewSignals(boundary:Record<string,unknown>,outer:readonly [number,number][]){
 const rawClosures=boundary.syntheticClosureEdges;
 if(rawClosures!==undefined&&(!Array.isArray(rawClosures)||rawClosures.some(edge=>!Array.isArray(edge)||edge.length!==4||edge.some(n=>typeof n!=='number'||!Number.isFinite(n)))))return invalid();
 const closures=Array.isArray(rawClosures)?rawClosures as [number,number,number,number][]:[];
 const references=boundary.containedCandidateIds;
 const sourceContainedCandidateCount=Array.isArray(references)&&references.every(id=>typeof id==='string'&&/^cad-space:[a-f0-9]{32}$/u.test(id))?new Set(references).size:null;
 let longestGapBasisPoints:number|null=null;
 if(closures.length){
  const perimeter=outer.reduce((sum,[x,y],i)=>{const [nx,ny]=outer[(i+1)%outer.length]!;return sum+Math.hypot(nx-x,ny-y);},0);
  const longest=closures.reduce((max,[x,y,nx,ny])=>Math.max(max,Math.hypot(nx-x,ny-y)),0);
  if(Number.isFinite(perimeter)&&perimeter>0&&Number.isFinite(longest)&&longest>0&&longest<=perimeter)
   longestGapBasisPoints=Math.round(10_000*longest/perimeter);
 }
 return {sourceContainedCandidateCount,syntheticClosureCount:rawClosures===undefined?null:closures.length,longestGapBasisPoints};
}

export function parseCadViewAreaFramePage(value:unknown){
 if(!value||typeof value!=='object'||Array.isArray(value))return cadDenied('CAD view area pages require a bounded page and the same snapshot on continuation.',400);
 const input=value as Record<string,unknown>,{offset=0,limit=100,expectedSnapshotId}=input;
 if(Object.keys(input).some(key=>!['offset','limit','expectedSnapshotId'].includes(key))||typeof offset!=='number'||!Number.isSafeInteger(offset)||offset<0||offset>1_000_000
  ||typeof limit!=='number'||!Number.isSafeInteger(limit)||limit<1||limit>100
  ||expectedSnapshotId!==undefined&&(typeof expectedSnapshotId!=='string'||!snapshotPattern.test(expectedSnapshotId))||offset>0&&expectedSnapshotId===undefined)
  return cadDenied('CAD view area pages require a bounded page and the same snapshot on continuation.',400);
 return {offset,limit,expectedSnapshotId};
}

/** Selects geometric candidates from native boundary samples without inferring rooms or approving quantities. */
export async function readCadViewAreaFramePage(views:CadSourceViewResult,request:ReturnType<typeof parseCadViewAreaFramePage>,
 query:(input:Parameters<CadEnginePort['query']>[0]['query'])=>ReturnType<CadEnginePort['query']>){
 const frames=(views.lineFrames??[]).filter(frame=>frame.titleEntityIds.length>0);
 if(frames.length>250)return cadDenied('Select a narrower frame layer before reviewing its areas.',413);
 const {offset,limit,expectedSnapshotId}=request;
 const nativePin=expectedSnapshotId?.match(snapshotPattern)?.[1];
 const result=await query({table:'spaces',offset,limit,fieldNames:fields,
  filters:{containerType:'layout',containerName:views.selection.layoutName},...(nativePin?{expectedSnapshotId:nativePin}:{})});
 const page=result.page,metadata=record(result.cadNativeMetadata),sourceSha256=views.identity.sourceSha256;
 if(!result.ok||result.sourceSha256!==sourceSha256||!page||page.sourceSha256!==sourceSha256||!(/^[a-f0-9]{64}$/u.test(page.snapshotId))
  ||metadata.schemaVersion!=='cad-native-preview-metadata.v1'||metadata.sourceSha256!==sourceSha256||metadata.kernelSha256!==views.identity.kernelSha256||metadata.table!=='spaces'||metadata.snapshotId!==page.snapshotId
  ||page.offset!==offset||result.rows.length>limit||page.returnedRows!==result.rows.length||!Number.isSafeInteger(page.totalRows)||page.totalRows<offset+result.rows.length
  ||page.nextOffset!==(offset+result.rows.length<page.totalRows?offset+result.rows.length:null)||!result.rows.length&&page.nextOffset!==null)return invalid();
 const snapshotId='cad-view-area:'+page.snapshotId+':'+createHash('sha256').update(JSON.stringify([basis,views.identity,views.selection,views.sourceSnapshots,views.contextInputSha256,frames])).digest('hex');
 if(expectedSnapshotId&&expectedSnapshotId!==snapshotId)return cadDenied('CAD view or area source snapshot changed.',409);
 const columns=new Map(result.fields.map((field,index)=>[field.name,index]));
 if(columns.size!==fields.length||result.fields.length!==fields.length||fields.some(name=>!columns.has(name)))return invalid();
 const seen=new Set<string>();
 const prepared=frames.map(frame=>{
  const corners=frame.nativeCorners;
  const low=[Math.min(...corners.map(p=>p[0]!)),Math.min(...corners.map(p=>p[1]!))];
  const high=[Math.max(...corners.map(p=>p[0]!)),Math.max(...corners.map(p=>p[1]!))];
  const tolerance=Math.max(1e-8,Math.hypot(high[0]!-low[0]!,high[1]!-low[1]!)*1e-9);
  const edges=corners.map(([x,y],i)=>{
   const [nx,ny]=corners[(i+1)%4]!,dx=nx!-x!,dy=ny!-y!,length=Math.hypot(dx,dy);
   return {x:x!,y:y!,dx:dx/length,dy:dy/length};
  });
  const orientation=Math.sign(edges[0]!.dx*edges[1]!.dy-edges[0]!.dy*edges[1]!.dx);
  return {id:frame.frameId,corner:[corners[0]![0]!,corners[0]![1]!] as Point,z:corners[0]![2],low,high,tolerance,edges,orientation};
 });
 let vertices=0;
 const entries=result.rows.map(cells=>{
  if(cells.length!==fields.length||cells.some(cell=>typeof cell!=='string'))return invalid();
  const get=(name:string)=>cells[columns.get(name)!]!;
  const spaceId=get('spaceId');
  if(!/^cad-space:[a-f0-9]{32}$/u.test(spaceId)||seen.has(spaceId)||get('drawingId')!=='cad-drawing:'+sourceSha256.slice(0,32)
   ||get('containerName')!==views.selection.layoutName||get('containerType')!=='layout')return invalid();
  seen.add(spaceId);
  const evidence=record(JSON.parse(get('identityEvidenceJson')));
  if(evidence.sourceSha256!==sourceSha256)return invalid();
  const boundary=record(evidence.boundaryEvidence),{outerPoints,planeElevationRaw,boundaryStatus}=boundary;
  const entry={spaceId,containedFrameIds:[] as string[],needsIntersectionReviewFrameIds:[] as string[]};
  if(boundary.coordinatePlane!=='horizontal_XY_candidate'||typeof planeElevationRaw!=='number'||!Number.isFinite(planeElevationRaw)
   ||!Array.isArray(outerPoints)||outerPoints.length<3||!outerPoints.every(point)||typeof boundaryStatus!=='string')return {...entry,status:'unresolved_boundary' as const};
  vertices+=outerPoints.length;
  if(vertices*Math.max(1,prepared.length)>2_000_000)throw new CadError('cad_view_area_page_budget','Select fewer area rows or a narrower frame layer before review.',413);
  const low=[Infinity,Infinity],high=[-Infinity,-Infinity];
  for(const [x,y] of outerPoints){low[0]=Math.min(low[0]!,x);low[1]=Math.min(low[1]!,y);high[0]=Math.max(high[0]!,x);high[1]=Math.max(high[1]!,y);}
  for(const f of prepared){
   if(Math.abs(planeElevationRaw-f.z!)>f.tolerance||low.some((v,i)=>v>f.high[i]!+f.tolerance||high[i]!<f.low[i]!-f.tolerance))continue;
   if(outerPoints.every(p=>f.edges.every(edge=>frameDistance(p,edge,f.orientation,f.tolerance)>=0)))entry.containedFrameIds.push(f.id);
   // Keep outer-ring scope conservative for takeoff. Hole deductions are a separate native result.
   else if(outerPoints.some((p,i)=>touchesFrame(p,outerPoints[(i+1)%outerPoints.length]!,f.edges,f.orientation,f.tolerance))
     ||frameCornerInsideRing(f.corner,outerPoints))entry.needsIntersectionReviewFrameIds.push(f.id);
  }
  const status=entry.needsIntersectionReviewFrameIds.length?'needs_intersection_review':entry.containedFrameIds.length>1?'multiple_containing_frames'
   :entry.containedFrameIds.length===1?'one_containing_frame':frames.length?'outside_selected_frames':'no_titled_line_frames';
  const needsReview=entry.needsIntersectionReviewFrameIds.length>0||boundaryStatus==='inferred_gap_closure';
  return {...entry,boundaryStatus,status,...(needsReview?{reviewSignals:reviewSignals(boundary,outerPoints)}:{})};
 });
 return {kind:'cad-view-area-frame-review.v1' as const,basis,
  page:{snapshotId,sourceSha256,offset,returnedRows:page.returnedRows,totalRows:page.totalRows,nextOffset:page.nextOffset},
  entries,areaValuesChanged:false as const,floorIdentityConfirmed:false as const,scopeAdditive:false as const,quantityEligible:false as const};
}

import {CAD_WALL_EDGE_MAX_DISPLAY_RANGES,cadMergeWallEdgeRanges,cadOverlappingStationUses,cadWallOverlapRangesForEdge,cadWallStationIntersection,isCadWallSourceSegment,projectCadWallStationSpans,projectCadWallOpeningProximity,readCadWallOpeningAnchor,
  type CadWallEdgeRange,type CadWallSourceSegmentEndpoints,type CadWallSourcePoint as Point,type CadWallStationUse} from '#shared/agents';

type Row=Readonly<Record<string,string>>;
export type CadWallSourceSegment={key:string;handle:string;index:number;interval?:readonly [number,number];length?:number;points?:CadWallSourceSegmentEndpoints};
export type CadWallCandidateFocus={handles:readonly string[];edge?:CadWallSourceSegmentEndpoints;ranges?:readonly CadWallEdgeRange[]};
function sourceReview(row:Row):Record<string,unknown>|undefined{
  if(row.sourceTable!=='walls')return;
  try{
    const review=JSON.parse(row.rawMeasurementJson??'').wallReview;
    if(review&&typeof review==='object'&&!Array.isArray(review))return review;
  }catch{return undefined;}
}
export function cadWallSourceSegments(row:Row):CadWallSourceSegment[]{
  const review=sourceReview(row);
  if(!review)return [];
  const intervals=projectCadWallStationSpans(review.segmentI,review.segmentJ);
  return (['primary','secondary'] as const).flatMap((side,position)=>{
    const id=review[`${side}EntityId`],handle=review[`${side}Handle`],index=review[`${side}SegmentIndex`];
    if(typeof id!=='string'||typeof handle!=='string'||typeof index!=='number'||!Number.isSafeInteger(index)||index<0)return [];
    const points=position===0?review.segmentI:review.segmentJ;
    return [{key:JSON.stringify([id,index]),handle,index,...intervals?.[position],points:isCadWallSourceSegment(points)?points:undefined}];
  });
}

export function cadWallCandidateMatchesFocus(row:Row,sourceSha256:string,focus:CadWallCandidateFocus){
  const review=sourceReview(row),scope=review?.sourceScope as {containerType?:string;containerName?:string}|undefined;
  if(!focus.handles.length||review?.sourceSha256!==sourceSha256||scope?.containerType!=='layout'||
    typeof scope.containerName!=='string'||scope.containerName.toLowerCase()!=='model')return false;
  const segments=cadWallSourceSegments(row);
  if(!focus.edge)return focus.handles.every(handle=>segments.some(segment=>segment.handle.toUpperCase()===handle));
  const [start,end]=focus.edge,length=Math.hypot(end[0]-start[0],end[1]-start[1]),tolerance=Math.max(1,length)*1e-9;
  if(!(length>tolerance))return false;
  const close=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1])<=tolerance;
  return segments.some(segment=>{
    if(segment.handle.toUpperCase()!==focus.handles[0]||!segment.points)return false;
    const [a,b]=segment.points;
    const forward=close(a,start)&&close(b,end),reverse=close(a,end)&&close(b,start);
    if(!forward&&!reverse)return false;
    if(!focus.ranges?.length)return true;
    const {interval,length:segmentLength}=segment;
    if(!interval||!segmentLength)return false;
    const [from,to]=interval;
    return focus.ranges.some(([low,high])=>{
      const left=reverse?1-high:low,right=reverse?1-low:high;
      return Math.min(to,right*segmentLength)-Math.max(from,left*segmentLength)>tolerance;
    });
  });
}

export function cadWallCandidateConflictRanges(source:CadWallSourceSegment,others:Iterable<CadWallSourceSegment>){
  if(!source.interval||!source.length)return [];
  const target={start:source.interval[0],end:source.interval[1],length:source.length};
  const intersections:CadWallEdgeRange[]=[];
  for(const other of others){
    if(other.key!==source.key||!other.interval||!other.length)continue;
    const intersection=cadWallStationIntersection(target,{start:other.interval[0],end:other.interval[1],length:other.length});
    if(intersection)intersections.push(intersection);
  }
  return cadMergeWallEdgeRanges(intersections).slice(0,CAD_WALL_EDGE_MAX_DISPLAY_RANGES);
}

export type {CadOpeningAnchorBasis,CadWallAnchorProximity} from '#shared/agents';

export function cadWallOverlapProximity(row:Row,sourceSha256:string){
  return projectCadWallOpeningProximity(sourceReview(row),sourceSha256);
}

export function cadWallOverlapDistance(row:Row,sourceSha256:string){
  const proximity=cadWallOverlapProximity(row,sourceSha256);
  return proximity ? (anchor:Point)=>proximity(anchor)?.distance : undefined;
}

export function cadWallOpeningAnchor(wall:Row,sourceSha256:string,native:Record<string,unknown>|undefined){
  return readCadWallOpeningAnchor(sourceReview(wall),sourceSha256,native);
}

export function cadWallOverlapKey(row:Row,segmentKey:string){return JSON.stringify([row.objectId,segmentKey]);}

/** Review only the source-bound pages supplied by the caller. A shared raw
 * station interval requires review and cannot establish physical wall identity. */
function wallStationUses(rows:readonly Row[]){
  const uses:Array<CadWallStationUse&{row:Row;source:CadWallSourceSegment}>=[];
  for(const row of rows){
    if(!row.objectId)continue;
    for(const source of cadWallSourceSegments(row)){
      if(!source.interval||!source.length)continue;
      uses.push({start:source.interval[0],end:source.interval[1],length:source.length,
        segmentKey:source.key,candidateKey:row.objectId,row,source});
    }
  }
  return uses;
}
export function cadOverlappingWallSegments(rows:readonly Row[]){
  return new Set(Array.from(cadOverlappingStationUses(wallStationUses(rows)),use=>cadWallOverlapKey(use.row,use.segmentKey)));
}

export function cadWallCandidateOverlapReview(rows:readonly Row[]){
  const uses=wallStationUses(rows),overlaps=cadOverlappingStationUses(uses);
  const confirmed=uses.filter(use=>overlaps.has(use));
  const edges=new Map<string,typeof confirmed>();
  for(const use of confirmed){
    const group=edges.get(use.segmentKey)??[];
    group.push(use);edges.set(use.segmentKey,group);
  }
  return {
    method:'shared_source_segment_station_intervals.v1',
    intervalUnit:'raw_source_coordinates',
    relativeEndpointTolerance:1e-9,
    minimumEndpointToleranceRaw:1e-9,
    quantityEligible:false,
    witnesses:confirmed.map(({row,source,start,end,length})=>({
      objectId:row.objectId,sourceSnapshotId:row.sourceSnapshotId,
      sourceSegmentKey:source.key,handle:source.handle,segmentIndex:source.index,
      startRaw:start,endRaw:end,segmentLengthRaw:length,
    })),
    overlapRangeBasis:'fraction_from_authored_edge_start',
    sharedEdges:Array.from(edges,([sourceSegmentKey,group])=>{
      const {source,row}=group[0]!;
      return {sourceSegmentKey,sourceSnapshotId:row.sourceSnapshotId,handle:source.handle,segmentIndex:source.index,points:source.points,
        candidateIds:[...new Set(group.map(use=>use.candidateKey))],overlapRanges:cadWallOverlapRangesForEdge(group)};
    }),
  };
}

export type CadWallSourcePoint = readonly [number, number];
export type CadWallSourceSegmentEndpoints = readonly [CadWallSourcePoint, CadWallSourcePoint];
export type CadWallEdgeRange = readonly [number,number];
export const CAD_WALL_EDGE_MAX_DISPLAY_RANGES=8;
export type CadWallStationUse = {
  segmentKey: string;
  candidateKey: string;
  start: number;
  end: number;
  length: number;
};

export function isCadWallSourceSegment(value: unknown): value is CadWallSourceSegmentEndpoints {
  return Array.isArray(value) && value.length === 2 && value.every(point =>
    Array.isArray(point) && point.length === 2 && point.every(item => typeof item === "number" && Number.isFinite(item)));
}

export function isCadWallEdgeRanges(value:unknown):value is CadWallEdgeRange[]{
  return Array.isArray(value)&&value.length>0&&value.length<=CAD_WALL_EDGE_MAX_DISPLAY_RANGES&&value.every((part,index)=>
    Array.isArray(part)&&part.length===2&&part.every(item=>typeof item==='number'&&Number.isFinite(item))&&
    part[0]>=0&&part[1]<=1&&part[0]<part[1]&&(index===0||value[index-1][1]<part[0]));
}

export function cadWallStationIntersection(a:Pick<CadWallStationUse,'start'|'end'|'length'>,b:Pick<CadWallStationUse,'start'|'end'|'length'>){
  const start=Math.max(a.start,b.start),end=Math.min(a.end,b.end);
  if(end-start>Math.max(1,a.length,b.length)*1e-9)return [Math.max(0,start/a.length),Math.min(1,end/a.length)] as const;
}

export function cadMergeWallEdgeRanges(ranges:readonly CadWallEdgeRange[]){
  const merged:Array<[number,number]>=[];
  for(const [start,end] of [...ranges].sort((a,b)=>a[0]-b[0])){
    const last=merged.at(-1);
    if(last&&last[1]>=start)last[1]=Math.max(last[1],end);
    else merged.push([start,end]);
  }
  return merged;
}

/** Union of stations covered by at least two uses of the same source edge. */
export function cadWallOverlapRangesForEdge(uses:readonly CadWallStationUse[]){
  const stations=[...uses].sort((a,b)=>a.start-b.start),intersections:CadWallEdgeRange[]=[];
  let furthest=stations[0];
  if(!furthest)return intersections;
  for(let index=1;index<stations.length;index++){
    const current=stations[index]!,intersection=cadWallStationIntersection(current,furthest);
    if(intersection)intersections.push(intersection);
    if(current.end>furthest.end)furthest=current;
  }
  return cadMergeWallEdgeRanges(intersections);
}

/** Shared span on each authored edge, measured from its original start point. */
export function projectCadWallStationSpans(first: unknown, second: unknown) {
  if (!isCadWallSourceSegment(first) || !isCadWallSourceSegment(second)) return;
  const [a,b]=first,[c,d]=second,length=Math.hypot(b[0]-a[0],b[1]-a[1]);
  if (!(length>0 && Number.isFinite(length))) return;
  const ux=(b[0]-a[0])/length,uy=(b[1]-a[1])/length;
  const station=(point:CadWallSourcePoint)=>(point[0]-a[0])*ux+(point[1]-a[1])*uy;
  const start=Math.max(0,Math.min(station(c),station(d))),end=Math.min(length,Math.max(station(c),station(d)));
  if (!(end>start)) return;
  return [first,second].map(([p,q])=>{
    const size=Math.hypot(q[0]-p[0],q[1]-p[1]);
    const slope=((q[0]-p[0])*ux+(q[1]-p[1])*uy)/size;
    if (!(size>0 && Number.isFinite(size)) || !Number.isFinite(slope) || Math.abs(slope)<0.99) return;
    const t1=(start-station(p))/slope,t2=(end-station(p))/slope;
    const interval=[Math.max(0,Math.min(t1,t2)),Math.min(size,Math.max(t1,t2))] as const;
    if (!interval.every(Number.isFinite) || interval[1]<=interval[0]) return;
    return {interval,length:size};
  });
}

/** Compare uses of the same authored edge. Endpoint contact is excluded. */
export function cadOverlappingStationUses<T extends CadWallStationUse>(uses: readonly T[]) {
  const groups=new Map<string,T[]>();
  for(const use of uses){
    const group=groups.get(use.segmentKey)??[];
    group.push(use);
    groups.set(use.segmentKey,group);
  }
  const overlaps=new Set<T>();
  for(const group of groups.values()){
    group.sort((a,b)=>a.start-b.start);
    let furthest=group[0]!;
    for(const current of group.slice(1)){
      if(cadWallStationIntersection(current,furthest)){
        overlaps.add(current);
        overlaps.add(furthest);
      }
      if(current.end>furthest.end)furthest=current;
    }
  }
  return overlaps;
}

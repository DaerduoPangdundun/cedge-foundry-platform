import {isCadWallSourceSegment,projectCadWallStationSpans,type CadWallSourcePoint as Point} from './cad_wall_stations.js';

type WallAnchorMeasure={raw:number;meters?:number};
export type CadWallAnchorProximity={distance:WallAnchorMeasure;offset:WallAnchorMeasure;beyondEnd:WallAnchorMeasure;
  position:'within_span'|'at_end'|'beyond_end'};
export type CadWallOpeningSpanProjection=Omit<CadWallAnchorProximity,'distance'>;

export function isCadWallOpeningSpanProjection(value:unknown):value is CadWallOpeningSpanProjection{
  if(!value||typeof value!=='object')return false;
  const {position,offset,beyondEnd}=value as Partial<CadWallOpeningSpanProjection>;
  const measure=(item:WallAnchorMeasure|undefined)=>item&&typeof item.raw==='number'&&Number.isFinite(item.raw)&&item.raw>=0&&
    (item.meters===undefined||typeof item.meters==='number'&&Number.isFinite(item.meters)&&item.meters>=0);
  return (position==='within_span'||position==='at_end'||position==='beyond_end')&&!!measure(offset)&&!!measure(beyondEnd);
}

/** Review projection onto the nearest of the two finite shared spans. */
export function projectCadWallOpeningProximity(review:Record<string,unknown>|undefined,sourceSha256:string){
  if(!review||review.sourceSha256!==sourceSha256||!isCadWallSourceSegment(review.segmentI)||!isCadWallSourceSegment(review.segmentJ))return;
  const intervals=projectCadWallStationSpans(review.segmentI,review.segmentJ),[first,second]=intervals??[];
  if(!first||!second)return;
  const scale=typeof review.scaleToMeters==='string'&&review.unitConflictDetected===false?Number(review.scaleToMeters):NaN;
  const toSpan=(span:readonly [Point,Point],{interval,length}:typeof first,anchor:Point)=>{
    const [a,b]=span,ux=(b[0]-a[0])/length,uy=(b[1]-a[1])/length;
    const dx=anchor[0]-a[0],dy=anchor[1]-a[1];
    const station=dx*ux+dy*uy,offset=Math.abs(dx*uy-dy*ux);
    const beyondEnd=Math.max(interval[0]-station,station-interval[1],0);
    const tolerance=Math.max(1,length)*1e-9;
    const position=beyondEnd>tolerance?'beyond_end':
      Math.min(Math.abs(station-interval[0]),Math.abs(station-interval[1]))<=tolerance?'at_end':'within_span';
    return {raw:Math.hypot(offset,beyondEnd),offset,beyondEnd,position} as const;
  };
  const spans=[review.segmentI,review.segmentJ] as const;
  const measure=(raw:number)=>{
    const meters=raw*scale;
    return {raw,meters:Number.isFinite(meters)&&scale>0?meters:undefined};
  };
  return (anchor:Point):CadWallAnchorProximity|undefined=>{
    const a=toSpan(spans[0],first,anchor),b=toSpan(spans[1],second,anchor),nearest=a.raw<=b.raw?a:b;
    if(!Number.isFinite(nearest.raw))return;
    return {distance:measure(nearest.raw),offset:measure(nearest.offset),beyondEnd:measure(nearest.beyondEnd),position:nearest.position};
  };
}

export type CadOpeningAnchorBasis='hinge'|'symbol_bounds_center'|'multiple_placements';
const swingMethod='source-arc-radial-leaf-opening-candidate-v1';
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const point3=(value:unknown):value is [number,number,number]=>Array.isArray(value)&&value.length===3&&value.every(finite);
const hexHandle=/^[a-f0-9]{1,16}$/iu;
function openingCoordinate(value:unknown){
  return typeof value==='string'&&value.length<=128&&/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/iu.test(value)?Number(value):NaN;
}

function readOpeningPoint(native:Record<string,unknown>):Point|undefined{
  const x=openingCoordinate(native.anchorX),y=openingCoordinate(native.anchorY);
  if(Number.isFinite(x)&&Number.isFinite(y))return [x,y];
}

function readSwingGraphic(native:Record<string,unknown>,sourceSha256:string,point:Point){
  if(typeof native.evidenceJson!=='string'||native.evidenceJson.length>32768)return;
  let evidence;
  try{evidence=JSON.parse(native.evidenceJson);}catch{return;}
  const hinge=evidence?.sourceArc?.centerRaw;
  const members=evidence?.lineMembers;
  if(evidence?.schemaVersion!=='cad-source-swing-graphic-review.v1'||evidence.sourceDrawingSha256!==sourceSha256||
    evidence.handle!==native.handle||evidence.sourceArc?.handle!==native.handle||!point3(hinge)||
    !Array.isArray(members)||members.length>32)return;
  const layout:unknown=evidence.sourceScope?.containerName;
  const anchorGap=Math.hypot(hinge[0]-point[0],hinge[1]-point[1]);
  function wallPlane(review:Record<string,unknown>|undefined){
    if(review?.sourceSha256!==sourceSha256||!isCadWallSourceSegment(review.segmentI))return;
    const scope=review.sourceScope as {containerName?:string;primaryPlaneZ?:number;secondaryPlaneZ?:number;planeToleranceRaw?:number}|undefined;
    if(!scope||scope.containerName!==layout||!finite(scope.primaryPlaneZ)||!finite(scope.secondaryPlaneZ)||
      !finite(scope.planeToleranceRaw)||scope.planeToleranceRaw<=0||anchorGap>scope.planeToleranceRaw)return;
    const {primaryPlaneZ,secondaryPlaneZ,planeToleranceRaw}=scope;
    const samePlane=(z:number)=>Math.abs(z-primaryPlaneZ)<=planeToleranceRaw&&Math.abs(z-secondaryPlaneZ)<=planeToleranceRaw;
    if(samePlane(hinge[2]))return {segment:review.segmentI,samePlane};
  }
  return {members,wallPlane};
}

/** Parse the graphic once, then check the source plane independently for every wall. */
export function prepareCadWallOpeningHinge(sourceSha256:string,native:Record<string,unknown>){
  if(native.methodVersion!==swingMethod||openingCoordinate(native.placementCount)!==1)return;
  const point=readOpeningPoint(native);
  const swing=point&&readSwingGraphic(native,sourceSha256,point);
  return point&&swing?{point,matchesWall:(review:Record<string,unknown>)=>!!swing.wallPlane(review)}:undefined;
}

/** Only single source placements have a meaningful anchor for wall proximity. */
export function readCadWallOpeningAnchor(review:Record<string,unknown>|undefined,sourceSha256:string,native:Record<string,unknown>|undefined){
  const placements=openingCoordinate(native?.placementCount);
  if(placements>1)return {basis:'multiple_placements' as const};
  if(placements!==1||!native)return;
  if(native.methodVersion==='source-arc-rectangular-leaf-opening-candidate-v1'||
    native.methodVersion==='source-three-line-glazing-candidate-v1')return;
  const point=readOpeningPoint(native);
  if(!point)return;
  if(native.methodVersion!==swingMethod)return {basis:'symbol_bounds_center' as const,point};
  const swing=readSwingGraphic(native,sourceSha256,point);
  const wall=swing?.wallPlane(review);
  if(!swing||!wall)return;
  const [x,y]=point,{samePlane}=wall;
  const [[ax,ay],[bx,by]]=wall.segment,dx=bx-ax,dy=by-ay,length=Math.hypot(dx,dy);
  if(!(length>0))return;
  const parallelHandles=[...new Set(swing.members.flatMap(member=>{
    if(typeof member?.handle!=='string'||!hexHandle.test(member.handle)||
      !point3(member.startRaw)||!point3(member.endRaw)||!finite(member.arithmeticResolutionRaw)||member.arithmeticResolutionRaw<=0)return [];
    const [a,b]=[member.startRaw,member.endRaw];
    if(!samePlane(a[2])||!samePlane(b[2])||Math.min(Math.hypot(a[0]-x,a[1]-y),Math.hypot(b[0]-x,b[1]-y))>member.arithmeticResolutionRaw)return [];
    const lx=b[0]-a[0],ly=b[1]-a[1],leafLength=Math.hypot(lx,ly);
    return leafLength>0&&Math.abs((dx/length)*(ly/leafLength)-(dy/length)*(lx/leafLength))<=1e-3?[member.handle.toUpperCase()]:[];
  }))];
  return {basis:'hinge' as const,point,parallelHandles};
}

import {straightRingStrictlyContains,straightRingsSeparated,type OutlineRing} from "./cad_straight_polygon_overlap.js";

type XY=readonly [number,number];
export type FoundationBounds={minX:number;maxX:number;minY:number;maxY:number;z:number};
type FullConicPath={sourcePathIndex:number;role:"outer"|"hole";edgeType:2|3;centerRaw:XY;majorAxisRaw:XY;ratio:number;
  rawStart:number;rawEnd:number;rawAngleUnits:"dxf_polar_degrees"|"dwg_parameter_radians";counterClockwise:boolean};
type EnclosedConic={path:FullConicPath;min:XY;max:XY};
type StraightPath={sourcePathIndex:number;role:"outer"|"hole";ring:OutlineRing};
export type MixedHatchPaths={outer:StraightPath;straightHoles:StraightPath[];conicHoles:FullConicPath[]};
export type HatchExtent=FoundationBounds&{kind:"full_conic_hatch"|"mixed_conic_hatch"|"unverified_hatch_extent";
  holeCount:number|null;conicPaths?:FullConicPath[];mixedPaths?:MixedHatchPaths};

const xy=(point:unknown):point is XY=>Array.isArray(point)&&point.length===2&&point.every(Number.isFinite);
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==="object"?value as Record<string,unknown>:{};

function sourceConic(edge:Record<string,unknown>){
  const raw=record(edge.rawParameters),type=edge.edgeType;
  const center=raw.centerOcs,major=type===2?[raw.radiusRaw,0]:raw.majorAxisOcs;
  const ratio=type===2?1:raw.axisRatio;
  if((type!==2&&type!==3)||!xy(center)||!xy(major)||typeof ratio!=="number"||!Number.isFinite(ratio)||ratio<=0||
    type===2&&major[0]<=0||major[0]===0&&major[1]===0)return;
  const xReach=Math.abs(major[0])+ratio*Math.abs(major[1]),yReach=Math.abs(major[1])+ratio*Math.abs(major[0]);
  // Outward padding covers floating point rounding when forming the full-curve enclosure.
  const scale=Math.max(Math.abs(center[0]),Math.abs(center[1]),xReach,yReach);
  const padding=Math.max(Number.MIN_VALUE,scale*Number.EPSILON*8);
  const min:XY=[center[0]-xReach-padding,center[1]-yReach-padding];
  const max:XY=[center[0]+xReach+padding,center[1]+yReach+padding];
  if(!min.every(Number.isFinite)||!max.every(Number.isFinite))return;
  const {explicitFullTurn,startAngle,endAngle,angleUnits,counterClockwise}=raw;
  const full:Omit<FullConicPath,"sourcePathIndex"|"role">|undefined=explicitFullTurn===true&&
    typeof startAngle==="number"&&Number.isFinite(startAngle)&&typeof endAngle==="number"&&
    Number.isFinite(endAngle)&&typeof counterClockwise==="boolean"&&(angleUnits==="degree"||angleUnits==="radian")?{
      edgeType:type,centerRaw:center,majorAxisRaw:major,ratio,rawStart:startAngle,rawEnd:endAngle,counterClockwise,
      rawAngleUnits:angleUnits==="degree"?"dxf_polar_degrees" as const:"dwg_parameter_radians" as const,
    }:undefined;
  return {min,max,full};
}

const radius=(path:FullConicPath)=>Math.hypot(...path.majorAxisRaw);
const centerDistance=(a:FullConicPath,b:FullConicPath)=>Math.hypot(
  a.centerRaw[0]-b.centerRaw[0],a.centerRaw[1]-b.centerRaw[1]);
const separated=(lower:number,upper:number)=>Number.isFinite(lower)&&Number.isFinite(upper)&&
  upper-lower>Math.max(Math.abs(lower),Math.abs(upper))*Number.EPSILON*32;

function verifiedNesting(curves:EnclosedConic[]){
  const outside=curves.find(curve=>curve.path.role==="outer")?.path;
  if(!outside)return false;
  const holes=curves.filter(curve=>curve.path.role==="hole");
  const [mx,my]=outside.majorAxisRaw,[cx,cy]=outside.centerRaw;
  const a=radius(outside),b=a*outside.ratio;
  const ux=mx/a,uy=my/a;
  for(const [index,hole] of holes.entries()){
    if(outside.ratio===1&&hole.path.ratio===1){
      if(!separated(centerDistance(outside,hole.path)+radius(hole.path),a))return false;
    }else{
      for(const x of [hole.min[0],hole.max[0]])for(const y of [hole.min[1],hole.max[1]]){
        const dx=x-cx,dy=y-cy;
        const distance=Math.hypot((dx*ux+dy*uy)/a,(-dx*uy+dy*ux)/b);
        if(!separated(distance,1))return false;
      }
    }
    for(const other of holes.slice(0,index)){
      const apart=other.path.ratio===1&&hole.path.ratio===1?
        separated(radius(other.path)+radius(hole.path),centerDistance(other.path,hole.path)):
        other.max[0]<hole.min[0]||hole.max[0]<other.min[0]||other.max[1]<hole.min[1]||hole.max[1]<other.min[1];
      if(!apart)return false;
    }
  }
  return true;
}

function mixedPaths(straight:StraightPath[],curves:EnclosedConic[]):MixedHatchPaths|undefined{
  const outside=straight.filter(path=>path.role==="outer");
  const outer=outside[0];
  if(!outer||outside.length!==1||!curves.length||curves.some(curve=>curve.path.role!=="hole"))return;
  const straightHoles=straight.filter(path=>path.role==="hole");
  const enclosures=curves.map(({min,max})=>[{x:min[0],y:min[1]},{x:max[0],y:min[1]},
    {x:max[0],y:max[1]},{x:min[0],y:max[1]}]);
  const holes=[...straightHoles.map(path=>path.ring),...enclosures];
  if(holes.some((hole,index)=>!straightRingStrictlyContains(outer.ring,hole)||
    holes.slice(0,index).some(other=>!straightRingsSeparated(other,hole))))return;
  return {outer,straightHoles,conicHoles:curves.map(curve=>curve.path)};
}

/** Certified enclosures use retained source parameters. Sampled preview vertices never bound a curve. */
export function readFoundationHatchExtent(geometry:Record<string,unknown>,
  readStraightRing?:(path:Record<string,unknown>,z:number)=>OutlineRing|undefined):HatchExtent|undefined{
  const {boundaryPaths,boundaryPathCount,elevationOcs,extrusion}=geometry;
  if(geometry.type!=="HATCH"||geometry.boundaryPathsComplete!==true||
    !Array.isArray(extrusion)||extrusion.length!==3||extrusion[0]!==0||extrusion[1]!==0||extrusion[2]!==1||
    !Array.isArray(elevationOcs)||elevationOcs.length!==3||!Number.isFinite(elevationOcs[2])||
    !Array.isArray(boundaryPaths)||boundaryPaths.length!==boundaryPathCount||!boundaryPaths.length||boundaryPaths.length>16)return;
  const points:XY[]=[],curves:EnclosedConic[]=[],straight:StraightPath[]=[],ids=new Set<number>();
  let straightVertexCount=0;
  for(const path of boundaryPaths){
    if(path?.closed!==true||path.sourceEdgesComplete!==true)return;
    const {sourcePathIndex,areaNestingDepth,nestingDepth}=path;
    const indexed=Number.isSafeInteger(sourcePathIndex)&&sourcePathIndex>=0&&!ids.has(sourcePathIndex)&&
      areaNestingDepth===nestingDepth&&(nestingDepth===0||nestingDepth===1);
    const role=nestingDepth===0?"outer":"hole";
    const ring=indexed?readStraightRing?.(path,elevationOcs[2] as number):undefined;
    if(ring){
      ids.add(sourcePathIndex);
      straightVertexCount+=ring.length;
      straight.push({sourcePathIndex,role,ring});
    }
    if(path.source==="polyline"){
      const {sourcePoints,sourceBulges}=path;
      if(path.sourceClosed!==true||!Array.isArray(sourcePoints)||sourcePoints.length<3||sourcePoints.length>128||
        !sourcePoints.every(xy)||!Array.isArray(sourceBulges)||sourceBulges.length!==sourcePoints.length||
        sourceBulges.some((bulge:unknown)=>bulge!==0))return;
      points.push(...sourcePoints);
      continue;
    }
    const edges=path.sourceEdges;
    if(path.source!=="edges"||path.sourceEdgeGeometryVersion!=="cad.hatch-source-edges.v1"||
      !Array.isArray(edges)||!edges.length||edges.length>128||edges.length!==path.sourceEdgeCount||
      path.declaredEdgeCount!=null&&path.declaredEdgeCount!==edges.length)return;
    for(const [index,edge] of edges.entries()){
      if(edge?.sourceEdgeIndex!==index)return;
      if(edge.edgeType===1&&edge.endpointBasis==="source_line_parameters"&&xy(edge.startOcs)&&xy(edge.endOcs)){
        points.push(edge.startOcs,edge.endOcs);
        continue;
      }
      const conic=sourceConic(edge);
      if(!conic)return;
      points.push(conic.min,conic.max);
      if(conic.full&&edges.length===1&&indexed&&!ring){
        ids.add(sourcePathIndex);
        curves.push({path:{sourcePathIndex,role,...conic.full},min:conic.min,max:conic.max});
      }
    }
  }
  const x=points.map(point=>point[0]),y=points.map(point=>point[1]);
  const bounds={minX:Math.min(...x),maxX:Math.max(...x),minY:Math.min(...y),maxY:Math.max(...y),z:elevationOcs[2] as number};
  if(geometry.hatchStyle===0&&curves.length===boundaryPaths.length&&curves.filter(curve=>curve.path.role==="outer").length===1&&verifiedNesting(curves))
    return {...bounds,kind:"full_conic_hatch",holeCount:curves.length-1,conicPaths:curves.map(curve=>curve.path)};
  if(geometry.hatchStyle===0&&straightVertexCount<=128&&straight.length+curves.length===boundaryPaths.length){
    const mixed=mixedPaths(straight,curves);
    if(mixed)return {...bounds,kind:"mixed_conic_hatch",holeCount:boundaryPaths.length-1,mixedPaths:mixed};
  }
  return {...bounds,kind:"unverified_hatch_extent",holeCount:null};
}

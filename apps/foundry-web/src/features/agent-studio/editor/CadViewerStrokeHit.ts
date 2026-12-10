import type { CadMatrix } from "./CadInsertTransform";
import type { DrawItem } from "./CadViewerScene";
import { cadFilledPrimitiveContains } from "./CadFilledPrimitives";

type Point = [number, number];
type View = { scale: number; x: number; y: number };
export type CadPaintHit = { bounds: [number, number, number, number]; item: DrawItem; primitive: unknown[] };
type RankedHit = {hit:CadPaintHit;distance:number};

function segmentFraction(x: number, y: number, a: Point, b: Point) {
  const dx = b[0] - a[0], dy = b[1] - a[1], squared = dx * dx + dy * dy;
  return squared ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / squared)) : 0;
}

function segmentDistance(x: number, y: number, a: Point, b: Point) {
  const t = segmentFraction(x, y, a, b);
  return Math.hypot(x - a[0] - t * (b[0] - a[0]), y - a[1] - t * (b[1] - a[1]));
}

function segmentPickDistance(x: number, y: number, a: Point, b: Point, half: number, square: boolean) {
  const distance=segmentDistance(x,y,a,b);
  if(!square||distance<=half)return distance;
  if(distance>Math.SQRT2*half)return Infinity;
  let enter=0,exit=1;
  for(const axis of [0,1] as const){
    const center=axis===0?x:y,relative=a[axis]-center,delta=b[axis]-a[axis];
    if(delta===0){if(Math.abs(relative)>half)return Infinity;continue;}
    const near=(-half-relative)/delta,far=(half-relative)/delta;
    enter=Math.max(enter,Math.min(near,far));exit=Math.min(exit,Math.max(near,far));
    if(enter>exit)return Infinity;
  }
  return distance;
}

function transformedArcDistance(
  at: (angle: number) => Point, from: number, sweep: number,
  curvatureBound: number, x: number, y: number, tolerance: number
) {
  const distance = (p: Point) => Math.hypot(x - p[0], y - p[1]);
  let best = Infinity;
  function visit(start: number, end: number, a: Point, b: Point) {
    const span = end - start;
    // The chord deviates from the curve by at most max |p''| × span² / 8.
    const error = curvatureBound * span * span / 8;
    const fraction = segmentFraction(x, y, a, b);
    const chordDistance = Math.hypot(x - a[0] - fraction * (b[0] - a[0]), y - a[1] - fraction * (b[1] - a[1]));
    if (chordDistance - error > Math.min(best, tolerance)) return;
    best = Math.min(best, distance(at(start + span * fraction)));
    const middle = start + span / 2;
    if (error <= tolerance / 64 || middle === start || middle === end) return;
    const midpoint = at(middle);
    visit(start, middle, a, midpoint);
    visit(middle, end, midpoint, b);
  }
  const parts = Math.max(1, Math.ceil(sweep / (Math.PI / 2)));
  for (let i = 0; i < parts; i++) {
    const start = from + sweep * i / parts, end = from + sweep * (i + 1) / parts;
    visit(start, end, at(start), at(end));
  }
  return best;
}

function strokeDistance(primitive: unknown[], matrix: CadMatrix, view: View, x: number, y: number, tolerance: number, square: boolean): number | undefined {
  const project = (u: number, v: number): Point => [
    view.x + view.scale * (matrix[0] * u + matrix[2] * v + matrix[4]),
    view.y - view.scale * (matrix[1] * u + matrix[3] * v + matrix[5])
  ];
  const [kind, ...data] = primitive;
  if (kind === "D") {
    const p = project(Number(data[0]), Number(data[1]));
    if(square&&Math.max(Math.abs(x-p[0]),Math.abs(y-p[1]))>tolerance)return Infinity;
    return Math.hypot(x - p[0], y - p[1]);
  }
  if (kind === "L") return segmentPickDistance(x, y, project(Number(data[0]), Number(data[1])), project(Number(data[2]), Number(data[3])), tolerance,square);
  let best = Infinity;
  if (kind === "P" || kind === "S" || kind === "H") {
    const loops = kind === "H" ? data[0] as number[][] : [data[0] as number[]];
    const closed = kind === "H" || kind === "P" && data[1] === true;
    for (const coordinates of loops) {
      for (let i = 0; i + 3 < coordinates.length; i += kind === "S" ? 4 : 2) {
        best = Math.min(best, segmentPickDistance(x, y, project(coordinates[i]!, coordinates[i+1]!), project(coordinates[i+2]!, coordinates[i+3]!),tolerance,square));
      }
      if (closed && coordinates.length >= 4) {
        best = Math.min(best, segmentPickDistance(x, y, project(coordinates.at(-2)!, coordinates.at(-1)!), project(coordinates[0]!, coordinates[1]!),tolerance,square));
      }
    }
    return best;
  }
  if (kind !== "C" && kind !== "A") return undefined;
  const [cx, cy, radius, start, end] = data.map(Number);
  const turn = Math.PI * 2, from = kind === "A" ? start! : 0, rawSweep = kind === "A" ? end! - from : turn;
  const sweep = rawSweep >= turn ? turn : ((rawSweep % turn) + turn) % turn;
  const scale = Math.hypot(matrix[0], matrix[1]), verticalScale = Math.hypot(matrix[2], matrix[3]);
  const orthogonal = Math.abs(matrix[0]*matrix[2]+matrix[1]*matrix[3]) <= scale*verticalScale*1e-9;
  const at = (angle: number) => project(cx! + radius! * Math.cos(angle), cy! + radius! * Math.sin(angle));
  if (scale > 0 && Math.abs(scale-verticalScale) <= scale*1e-9 && orthogonal) {
    const center = project(cx!, cy!), dx = x-center[0], dy = center[1]-y;
    const localAngle = Math.atan2(dx*matrix[2]+dy*matrix[3], dx*matrix[0]+dy*matrix[1]);
    const angleAlongSweep = ((localAngle-from)%turn+turn)%turn;
    if (angleAlongSweep <= sweep) return Math.abs(Math.hypot(dx,dy)-radius!*scale*view.scale);
    return Math.min(segmentDistance(x,y,at(from),at(from)),segmentDistance(x,y,at(from+sweep),at(from+sweep)));
  }
  return transformedArcDistance(at, from, sweep, radius!*view.scale*(scale+verticalScale), x, y, tolerance);
}

export function cadPaintedPickCandidates(hits: readonly CadPaintHit[], view: View, x: number, y: number, tolerance: number, square=false): RankedHit[] {
  const matches=new Map<DrawItem,{hit:CadPaintHit;distance:number;order:number}>();
  for (let i = hits.length - 1; i >= 0; i--) {
    const hit=hits[i]!,{ bounds, item, primitive } = hit;
    if (x < bounds[0]-tolerance || x > bounds[2]+tolerance || y < bounds[1]-tolerance || y > bounds[3]+tolerance) continue;
    let distance:number|undefined;
    if (primitive[0] === "F" || primitive[0] === "R") {
      if(!cadFilledPrimitiveContains(primitive,item.matrix,(x-view.x)/view.scale,(view.y-y)/view.scale))continue;
    }else{
      distance=strokeDistance(primitive,item.matrix,view,x,y,tolerance,square);
      const curved=primitive[0]==="C"||primitive[0]==="A";
      if(distance!==undefined&&distance>tolerance*(square&&!curved?Math.SQRT2:1))continue;
    }
    if(distance!==undefined&&!Number.isFinite(distance))continue;
    const score=distance??Infinity,prior=matches.get(item);
    if(!prior||score<prior.distance)matches.set(item,{hit,distance:score,order:i});
  }
  return [...matches.values()].sort((a,b)=>a.distance-b.distance||b.order-a.order);
}

export function cadPickPaintedItem(hits: readonly CadPaintHit[], view: View, x: number, y: number, tolerance: number) {
  return cadPaintedPickCandidates(hits,view,x,y,tolerance)[0]?.hit.item;
}

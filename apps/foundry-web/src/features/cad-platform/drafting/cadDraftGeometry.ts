import * as THREE from "three";
import type { CadModelComponent, CadWall } from "../modeling/cadModelingContracts";
import { cadCopyTransform, cadTransformMatrix, cadValidTransform } from "../modeling/cadObjectTransform";
import { cadSketchFootprint, cadSketchOpeningFootprint, cadSketchWallOpeningsValid, cadSketchMoveVertex, cadSketchOutline, cadSketchTranslate, cadSketchValidation, type CadSketchPoint } from "../modeling/cadSketchGeometry";
import type { CadDraftError } from "./cadDraftTypes";
import { cadDraftCircle } from "../modeling/cadDraftCircle";

export type CadDraftPath = { component: CadModelComponent; outline: CadSketchPoint[]; footprint: CadSketchPoint[]; closed: boolean; openings?: {kind:"door"|"window";outline:CadSketchPoint[]}[]; circle?: { center: CadSketchPoint; radius: number } };
export type CadDraftView = { center: CadSketchPoint; zoom: number };
export function cadDraftAnglePoint(origin: CadSketchPoint, point: CadSketchPoint): CadSketchPoint {
  const dx = point[0] - origin[0], dy = point[1] - origin[1], angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4;
  const length = Math.hypot(dx, dy);
  return [origin[0] + Math.cos(angle) * length, origin[1] + Math.sin(angle) * length];
}
export function cadDraftRectanglePoints(origin: CadSketchPoint, point: CadSketchPoint, square: boolean, centered: boolean): CadSketchPoint[] {
  let dx = point[0] - origin[0], dy = point[1] - origin[1];
  if (square) { const size = Math.max(Math.abs(dx), Math.abs(dy)); dx = (dx < 0 ? -1 : 1) * size; dy = (dy < 0 ? -1 : 1) * size; }
  return [[origin[0] - (centered ? dx : 0), origin[1] - (centered ? dy : 0)], [origin[0] + dx, origin[1] + dy]];
}
export function cadDraftSupported(component: CadModelComponent) {
  if (component.kind === "primitive") return cadDraftCircle(component) !== null;
  // A tilted solid has a top-down silhouette, not an editable planar source outline.
  const rotation = component.transform?.rotation ?? [0, 0, 0];
  return rotation.slice(0, 2).every(degrees => Math.abs(Math.sin(degrees * Math.PI / 180)) < 1e-9);
}
function worldPoint(component: Exclude<CadModelComponent, { kind: "primitive" }>, point: CadSketchPoint): CadSketchPoint {
  const world = new THREE.Vector3(point[0], point[1], component.base).applyMatrix4(cadTransformMatrix(component.transform));
  return [world.x, world.y];
}
export function cadDraftPath(component: CadModelComponent): CadDraftPath | null {
  const circle = cadDraftCircle(component);
  if (circle) { const {center:[x,y],radius:r} = circle; return { component, outline: [], footprint: [[x-r,y-r],[x+r,y-r],[x+r,y+r],[x-r,y+r]], closed: true, circle: {center:[x,y],radius:r} }; }
  if (component.kind === "primitive" || !cadDraftSupported(component)) return null;
  const openings=component.kind==="wall"?component.openings?.flatMap(opening=>{
    const footprint=cadSketchOpeningFootprint(component,opening);
    return footprint.length?[{kind:opening.kind,outline:footprint.map(point=>worldPoint(component,point))}]:[];
  }):undefined;
  return { component, outline: cadSketchOutline(component).map(point => worldPoint(component, point)),
    footprint: cadSketchFootprint(component).map(point => worldPoint(component, point)), closed: component.kind !== "wall", ...(openings?.length?{openings}:{}) };
}
export function cadDraftLocalPoint(component: CadModelComponent, world: CadSketchPoint): CadSketchPoint | null {
  if (component.kind === "primitive" || !cadDraftSupported(component)) return null;
  const matrix = cadTransformMatrix(component.transform), plane = new THREE.Vector3(0, 0, component.base).applyMatrix4(matrix);
  const point = new THREE.Vector3(world[0], world[1], plane.z).applyMatrix4(matrix.invert());
  return [point.x, point.y];
}
export function cadDraftWallLoopProfile(components:readonly CadModelComponent[]){
  if(components.length<3)return;
  const edges:[CadSketchPoint,CadSketchPoint][]=[];
  let elevation:number|undefined;
  for(const component of components){
    if(component.kind!=="wall"||cadDraftValidate(component))return;
    const matrix=cadTransformMatrix(component.transform).elements;
    const base=matrix[10]!*component.base+matrix[14]!;
    if(matrix[10]!<=0||!Number.isFinite(base)||elevation!==undefined&&Math.abs(base-elevation)>1e-8)return;
    elevation=base;
    const [a,b]=cadDraftPath(component)?.outline??[];
    if(!a||!b)return;
    edges.push([a,b]);
  }
  const [first,...remaining]=edges;
  const points=[first![0],first![1]];
  const same=(a:CadSketchPoint,b:CadSketchPoint)=>Math.hypot(a[0]-b[0],a[1]-b[1])<=1e-8;
  while(remaining.length){
    const end=points.at(-1)!;
    if(same(end,points[0]!))return;
    const matches=remaining.filter(([a,b])=>same(end,a)||same(end,b));
    if(matches.length!==1)return;
    const edge=matches[0]!;
    remaining.splice(remaining.indexOf(edge),1);
    points.push(same(end,edge[0])?edge[1]:edge[0]);
  }
  if(!same(points.pop()!,points[0]!)||cadSketchValidation(points))return;
  return {points,elevation:elevation!};
}

export function cadDraftWallCursorOffset(wall:CadWall,cursor:CadSketchPoint){
  const path=cadDraftPath(wall);
  if(!path||!cursor.every(Number.isFinite))return;
  const [start,end]=path.outline;
  if(!start||!end)return;
  const dx=end[0]-start[0],dy=end[1]-start[1],span=dx*dx+dy*dy;
  const fraction=((cursor[0]-start[0])*dx+(cursor[1]-start[1])*dy)/span;
  if(!Number.isFinite(fraction)||fraction<=0||fraction>=1)return;
  const length=Math.hypot(wall.end[0]-wall.start[0],wall.end[1]-wall.start[1]);
  return length*fraction;
}

export function cadDraftValidate(component: CadModelComponent): CadDraftError {
  const circle = cadDraftCircle(component);
  if (circle && component.kind === "primitive") return component.radius! < .001 || component.depth! < .001 ? "edge" : component.radius! > 100000 || component.depth! > 100000 ? "bounds" : null;
  if (component.kind === "primitive" || !cadDraftSupported(component)) return "unsupported";
  if (component.transform && !cadValidTransform(component.transform)) return "bounds";
  const points = cadSketchOutline(component), invalid = cadSketchValidation(points, component.kind !== "wall");
  if (invalid) return invalid;
  if (component.kind === "wall" && Math.hypot(component.end[0] - component.start[0], component.end[1] - component.start[1]) < .001) return "edge";
  if (component.kind === "wall" && !cadSketchWallOpeningsValid(component)) return "wall_openings";
  if (component.kind === "slab" && Math.min(component.width, component.depth) < .001) return "edge";
  return null;
}
export function cadDraftMoveVertex(component: CadModelComponent, index: number, world: CadSketchPoint) {
  const circle = cadDraftCircle(component);
  if (circle && component.kind === "primitive") {
    if (index === 0) return cadDraftMove(component, [world[0]-circle.center[0],world[1]-circle.center[1]]);
    if (index === 1) return { ...component, radius: Math.hypot(world[0]-circle.center[0],world[1]-circle.center[1])/circle.radialScale };
    return component;
  }
  const point = cadDraftLocalPoint(component, world);
  return point ? cadSketchMoveVertex(component, index, point) : component;
}
export function cadDraftMove(component: CadModelComponent, delta: CadSketchPoint): CadModelComponent {
  if (!cadDraftSupported(component)) return component;
  if (!component.transform && component.kind !== "primitive") return cadSketchTranslate(component, delta);
  const transform = cadCopyTransform(component.transform);
  transform.location[0] += delta[0]; transform.location[1] += delta[1];
  return { ...component, transform };
}
export function cadDraftDistanceToSegment(point: CadSketchPoint, a: CadSketchPoint, b: CadSketchPoint) {
  const dx = b[0] - a[0], dy = b[1] - a[1], denominator = dx * dx + dy * dy;
  const t = denominator ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / denominator)) : 0;
  return Math.hypot(point[0] - a[0] - t * dx, point[1] - a[1] - t * dy);
}
export function cadDraftInside(point: CadSketchPoint, polygon: readonly CadSketchPoint[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!, b = polygon[j]!;
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
export function cadDraftPick(paths: readonly CadDraftPath[], point: CadSketchPoint, tolerance: number) {
  return [...paths].reverse().find(path => path.circle ? Math.hypot(point[0]-path.circle.center[0],point[1]-path.circle.center[1]) <= path.circle.radius+tolerance : cadDraftInside(point, path.footprint) || path.outline.some((a, index) => {
    const b = path.outline[index + 1] ?? (path.closed ? path.outline[0] : undefined);
    return b && cadDraftDistanceToSegment(point, a, b) <= tolerance;
  })) ?? null;
}
/** Left-to-right is full containment; right-to-left includes crossing geometry. */
export function cadDraftBoxSelect(paths: readonly CadDraftPath[], start: CadSketchPoint, end: CadSketchPoint): string[] {
  const minX = Math.min(start[0], end[0]), maxX = Math.max(start[0], end[0]), minY = Math.min(start[1], end[1]), maxY = Math.max(start[1], end[1]);
  const inside = (point: CadSketchPoint) => point[0] >= minX && point[0] <= maxX && point[1] >= minY && point[1] <= maxY;
  const corners: CadSketchPoint[] = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]];
  const crosses = (a: CadSketchPoint, b: CadSketchPoint) => {
    let low = 0, high = 1;
    for (const [position, delta, min, max] of [[a[0], b[0] - a[0], minX, maxX], [a[1], b[1] - a[1], minY, maxY]]) {
      if (Math.abs(delta!) < 1e-14) { if (position! < min! || position! > max!) return false; }
      else { const t1 = (min! - position!) / delta!, t2 = (max! - position!) / delta!; low = Math.max(low, Math.min(t1, t2)); high = Math.min(high, Math.max(t1, t2)); if (low > high) return false; }
    }
    return true;
  };
  return paths.filter(path => {
    if (path.circle) {
      const {center:[x,y],radius:r} = path.circle;
      if (end[0]>=start[0]) return x-r>=minX && x+r<=maxX && y-r>=minY && y+r<=maxY;
      return Math.hypot(x-Math.max(minX,Math.min(maxX,x)),y-Math.max(minY,Math.min(maxY,y))) <= r;
    }
    const polygon = path.footprint.length ? path.footprint : path.outline;
    if (!polygon.length) return false;
    if (end[0] >= start[0]) return polygon.every(inside);
    return polygon.some(inside) || corners.some(corner => cadDraftInside(corner, polygon))
      || polygon.some((point, index) => crosses(point, polygon[(index + 1) % polygon.length]!));
  }).map(path => path.component.id);
}
export function cadDraftHandles(path: CadDraftPath): CadSketchPoint[] {
  return path.circle ? [path.circle.center,[path.circle.center[0]+path.circle.radius,path.circle.center[1]]] : path.outline;
}
export function cadDraftMergeSelection(previous: readonly string[], hits: readonly string[], mode: "replace" | "add" | "subtract"): string[] {
  return mode === "replace" ? [...hits] : mode === "add" ? [...new Set([...previous, ...hits])] : previous.filter(id => !hits.includes(id));
}
export function cadDraftScreenPoint(point: CadSketchPoint, view: CadDraftView, width: number, height: number): CadSketchPoint {
  return [width / 2 + (point[0] - view.center[0]) * view.zoom, height / 2 - (point[1] - view.center[1]) * view.zoom];
}
export function cadDraftWorldPoint(point: CadSketchPoint, view: CadDraftView, width: number, height: number): CadSketchPoint {
  return [view.center[0] + (point[0] - width / 2) / view.zoom, view.center[1] - (point[1] - height / 2) / view.zoom];
}
export type CadDraftFitInsets={top?:number;right?:number;bottom?:number;left?:number};
export function cadDraftFit(paths: readonly CadDraftPath[], width: number, height: number, insets:CadDraftFitInsets={},extraPoints:readonly CadSketchPoint[]=[]): CadDraftView {
  const points = [...paths.flatMap(path => path.footprint),...extraPoints];
  if (!points.length) return { center: [0, 0], zoom: 50 };
  const xs = points.map(point => point[0]), ys = points.map(point => point[1]), minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const w=Number.isFinite(width)?Math.max(1,width):1,h=Number.isFinite(height)?Math.max(1,height):1;
  const safe=(value:number|undefined)=>value===undefined?50:Number.isFinite(value)?Math.max(0,value):50;
  let left=safe(insets.left),right=safe(insets.right),top=safe(insets.top),bottom=safe(insets.bottom);
  // Tiny surfaces retain a usable rectangle instead of negative/zero extents.
  const clampPair=(a:number,b:number,total:number):[number,number]=>{const allowance=total-Math.min(100,total/2),factor=a+b>allowance?allowance/(a+b):1;return [a*factor,b*factor];};
  [left,right]=clampPair(left,right,w);[top,bottom]=clampPair(top,bottom,h);
  const usableWidth=w-left-right,usableHeight=h-top-bottom;
  const zoom=Math.max(.0001,Math.min(100000,usableWidth/Math.max(.1,maxX-minX),usableHeight/Math.max(.1,maxY-minY)));
  const targetX=left+usableWidth/2,targetY=top+usableHeight/2;
  return {center:[(minX+maxX)/2+(w/2-targetX)/zoom,(minY+maxY)/2+(targetY-h/2)/zoom],zoom};
}

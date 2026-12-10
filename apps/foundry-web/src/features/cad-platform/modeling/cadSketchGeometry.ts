import {cadCopyTransform,cadValidTransform} from "./cadObjectTransform";
import type { CadModelComponent, CadModelOpening, CadWall } from "./cadModelingContracts";
import {cadParseLengthMetres} from "./cadLengthInput";
import {cadParsePolarPoint} from "./cadPolarInput";

/** Drafting aids only. Accepted solids and exports remain authoritative in OCCT. */
export type CadSketchPoint = [number, number];
const EPSILON = 1e-9;
const copy = (point: CadSketchPoint): CadSketchPoint => [point[0], point[1]];
const finite = (point: CadSketchPoint) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
const bounded = (point: CadSketchPoint) => finite(point) && point.every(value => Math.abs(value) <= 100000);
const distance = (a: CadSketchPoint, b: CadSketchPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const cross = (a: CadSketchPoint, b: CadSketchPoint, c: CadSketchPoint) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function orientation(a: CadSketchPoint, b: CadSketchPoint, c: CadSketchPoint): number {
  const value = cross(a, b, c);
  const roundoff = Number.EPSILON * 16 * (Math.abs((b[0] - a[0]) * (c[1] - a[1])) + Math.abs((b[1] - a[1]) * (c[0] - a[0])));
  const tolerance = Math.max(roundoff, EPSILON * distance(a, b));
  return Math.abs(value) <= tolerance ? 0 : Math.sign(value);
}
function onSegment(a: CadSketchPoint, b: CadSketchPoint, point: CadSketchPoint): boolean {
  return orientation(a, b, point) === 0 && point[0] >= Math.min(a[0], b[0]) - EPSILON
    && point[0] <= Math.max(a[0], b[0]) + EPSILON && point[1] >= Math.min(a[1], b[1]) - EPSILON
    && point[1] <= Math.max(a[1], b[1]) + EPSILON;
}
function intersects(a: CadSketchPoint, b: CadSketchPoint, c: CadSketchPoint, d: CadSketchPoint): boolean {
  const abC = orientation(a, b, c), abD = orientation(a, b, d), cdA = orientation(c, d, a), cdB = orientation(c, d, b);
  return abC * abD < 0 && cdA * cdB < 0 || abC === 0 && onSegment(a, b, c) || abD === 0 && onSegment(a, b, d)
    || cdA === 0 && onSegment(c, d, a) || cdB === 0 && onSegment(c, d, b);
}
function clone(component: CadModelComponent): CadModelComponent {
  if (component.kind === "wall") return { ...component, start: copy(component.start), end: copy(component.end),
    ...(component.openings ? { openings: component.openings.map(opening => ({ ...opening })) } : {}) };
  if (component.kind === "profile_extrusion") return { ...component, points: component.points.map(copy) };
  return { ...component };
}

export function cadSketchOutline(component: CadModelComponent): CadSketchPoint[] {
  if (component.kind === "wall") return [copy(component.start), copy(component.end)];
  if (component.kind === "slab") return [[component.x, component.y], [component.x + component.width, component.y],
    [component.x + component.width, component.y + component.depth], [component.x, component.y + component.depth]];
  return component.kind === "profile_extrusion" ? component.points.map(copy) : [];
}

/** Closed contours are implicit: the first point is never appended at the end. */
export function cadSketchWallFootprint(start:CadSketchPoint,end:CadSketchPoint,thickness:number):CadSketchPoint[]{
  const length=distance(start,end);
  if(!finite(start)||!finite(end)||length<=EPSILON||!Number.isFinite(thickness)||thickness<=0)return [];
  const nx=-(end[1]-start[1])/length*thickness/2,ny=(end[0]-start[0])/length*thickness/2;
  return [[start[0]+nx,start[1]+ny],[end[0]+nx,end[1]+ny],[end[0]-nx,end[1]-ny],[start[0]-nx,start[1]-ny]];
}

function openingFitsWall(length:number,wallHeight:number,{kind,offset,width,sill,height}:CadModelOpening){
  return Number.isFinite(length)&&length>EPSILON&&Number.isFinite(wallHeight)&&
    [offset,width,sill,height].every(Number.isFinite)&&
    (kind==="window"||kind==="door"&&sill===0)&&offset>=0&&sill>=0&&width>0&&height>0&&
    offset+width<=length&&sill+height<=wallHeight;
}

export function cadSketchWallOpeningsValid(wall:CadWall,openings:readonly CadModelOpening[]=wall.openings??[]){
  if(!openings.length)return true;
  if(openings.length>16||!finite(wall.start)||!finite(wall.end))return false;
  const length=distance(wall.start,wall.end);
  return openings.every((opening,index)=>openingFitsWall(length,wall.height,opening)&&
    !openings.slice(0,index).some(other=>
      opening.offset<other.offset+other.width&&other.offset<opening.offset+opening.width&&
      opening.sill<other.sill+other.height&&other.sill<opening.sill+opening.height));
}

/** Reverse the editing direction while keeping the physical wall and openings in place. */
export function cadSketchReverseWall(wall:CadWall):CadWall|null{
  if(!finite(wall.start)||!finite(wall.end)||!cadSketchWallOpeningsValid(wall))return null;
  const length=distance(wall.start,wall.end);
  if(!Number.isFinite(length)||length<.001)return null;
  const next={...wall,start:copy(wall.end),end:copy(wall.start)};
  if(wall.openings)next.openings=wall.openings.map(opening=>{
    const offset=length-(opening.offset+opening.width);
    // Derive both ends from the same reflected coordinates so touching openings
    // retain the shared endpoint after floating-point subtraction.
    return {...opening,offset,width:length-opening.offset-offset};
  });
  return cadSketchWallOpeningsValid(next)?next:null;
}

export function cadSketchSplitWall(wall:CadWall,offset:number,nextId:string):[CadWall,CadWall]|null{
  if(!finite(wall.start)||!finite(wall.end)||!cadSketchWallOpeningsValid(wall))return null;
  const length=distance(wall.start,wall.end);
  if(!Number.isFinite(offset)||offset<.001||length-offset<.001)return null;
  const openings=wall.openings??[];
  if(openings.some(opening=>opening.offset<offset&&opening.offset+opening.width>offset))return null;
  const ratio=offset/length;
  const split:CadSketchPoint=[wall.start[0]+(wall.end[0]-wall.start[0])*ratio,wall.start[1]+(wall.end[1]-wall.start[1])*ratio];
  const leftLength=distance(wall.start,split),rightLength=distance(split,wall.end);
  // Interpolating a slanted split point can change the represented segment length
  // by a few ulps. Map opening endpoints onto that represented segment.
  const rebase=(opening:CadModelOpening,start:number,end:number,segmentLength:number)=>{
    const map=(position:number)=>Math.max(0,Math.min(segmentLength,((position-start)/(end-start))*segmentLength));
    const offset=map(opening.offset),right=map(opening.offset+opening.width);
    const width=right-offset;
    const overshoot=Math.max(0,offset+width-right);
    return {...opening,offset,width:width-overshoot};
  };
  const left:CadWall={...wall,end:split,openings:openings.filter(opening=>opening.offset<offset)
    .map(opening=>rebase(opening,0,offset,leftLength))};
  const right:CadWall={...wall,id:nextId,start:copy(split),openings:openings.filter(opening=>opening.offset>=offset)
    .map(opening=>rebase(opening,offset,length,rightLength))};
  return leftLength>=.001&&rightLength>=.001&&
    cadSketchWallOpeningsValid(left)&&cadSketchWallOpeningsValid(right)?[left,right]:null;
}

/** Join adjacent collinear walls in a shared local coordinate system. */
export function cadSketchJoinWalls(primary:CadWall,secondary:CadWall):CadWall|null{
  if(primary.id===secondary.id||primary.base!==secondary.base||primary.height!==secondary.height||
    primary.thickness!==secondary.thickness||!Number.isFinite(primary.base)||
    !(primary.height>0)||!(primary.thickness>0)||
    !cadValidTransform(cadCopyTransform(primary.transform))||
    JSON.stringify(cadCopyTransform(primary.transform))!==JSON.stringify(cadCopyTransform(secondary.transform)))return null;
  if(![primary.start,primary.end,secondary.start,secondary.end].every(finite)||
    !cadSketchWallOpeningsValid(primary)||!cadSketchWallOpeningsValid(secondary))return null;
  const same=(a:CadSketchPoint,b:CadSketchPoint)=>a[0]===b[0]&&a[1]===b[1];
  let left:CadWall|null=primary,right:CadWall|null=secondary;
  if(same(primary.end,secondary.end))right=cadSketchReverseWall(secondary);
  else if(same(primary.start,secondary.start))left=cadSketchReverseWall(primary);
  else if(same(primary.start,secondary.end)){left=secondary;right=primary;}
  else if(!same(primary.end,secondary.start))return null;
  if(!left||!right)return null;
  const ax=left.end[0]-left.start[0],ay=left.end[1]-left.start[1];
  const bx=right.end[0]-right.start[0],by=right.end[1]-right.start[1];
  const firstLength=Math.hypot(ax,ay),secondLength=Math.hypot(bx,by);
  if(firstLength<.001||secondLength<.001||ax*bx+ay*by<=0||
    Math.abs(ax*by-ay*bx)>1e-12*firstLength*secondLength)return null;
  const merged:CadWall={...primary,start:copy(left.start),end:copy(right.end),
    openings:[...(left.openings??[]).map(opening=>({...opening})),
      ...(right.openings??[]).map(opening=>({...opening,offset:firstLength+opening.offset}))]};
  return cadSketchWallOpeningsValid(merged)?merged:null;
}

export function cadSketchJoinWallChain(walls:readonly CadWall[],primaryId:string):CadWall|null{
  if(walls.length<2||walls.length>100||new Set(walls.map(wall=>wall.id)).size!==walls.length)return null;
  let joined=walls.find(wall=>wall.id===primaryId);
  if(!joined)return null;
  const remaining=walls.filter(wall=>wall.id!==primaryId);
  while(remaining.length){
    const index=remaining.findIndex(wall=>cadSketchJoinWalls(joined!,wall)!==null);
    if(index<0)return null;
    joined=cadSketchJoinWalls(joined,remaining[index]!)!;
    remaining.splice(index,1);
  }
  return joined;
}

export function cadSketchOpeningFootprint(wall:CadWall,opening:CadModelOpening):CadSketchPoint[]{
  const {start,end,thickness}=wall;
  if(!finite(start)||!finite(end))return [];
  const length=distance(start,end);
  if(!openingFitsWall(length,wall.height,opening))return [];
  const {offset,width}=opening;
  const pointAt=(position:number):CadSketchPoint=>[
    start[0]+(end[0]-start[0])*(position/length),
    start[1]+(end[1]-start[1])*(position/length),
  ];
  return cadSketchWallFootprint(pointAt(offset),pointAt(offset+width),thickness);
}

export function cadSketchFootprint(component: CadModelComponent): CadSketchPoint[] {
  if (component.kind === "wall") return cadSketchWallFootprint(component.start,component.end,component.thickness);
  const points = cadSketchOutline(component);
  while (points.length > 1 && points.at(-1)![0] === points[0]![0] && points.at(-1)![1] === points[0]![1]) points.pop();
  return points;
}

function sketchAreaTerms(points:readonly CadSketchPoint[]){
  let twiceArea=0,compensation=0,magnitude=0;
  for(let index=1;index<points.length-1;index++){
    const term=cross(points[0]!,points[index]!,points[index+1]!);magnitude+=Math.abs(term);
    const corrected=term-compensation,next=twiceArea+corrected;
    compensation=(next-twiceArea)-corrected;twiceArea=next;
  }
  return {twiceArea,magnitude};
}

export function cadSketchClosure(points:CadSketchPoint[]){
  const error=cadSketchValidation(points);
  return error?{error,areaM2:null}:{error:null,areaM2:Math.abs(sketchAreaTerms(points).twiceArea)/2};
}

export function cadSketchValidation(points: CadSketchPoint[], closed = true): "bounds" | "vertices" | "edge" | "intersections" | "area" | null {
  if (points.some(point => !bounded(point))) return "bounds";
  if (points.length < (closed ? 3 : 2) || points.length > 256) return "vertices";
  const edgeCount = closed ? points.length : points.length - 1;
  for (let index = 0; index < edgeCount; index++) if (distance(points[index]!, points[(index + 1) % points.length]!) <= EPSILON) return "edge";
  // An open-chain reversal overlaps its predecessor, rather than merely sharing an endpoint.
  for (let index = 1; !closed && index < points.length - 1; index++) {
    const a = points[(index + points.length - 1) % points.length]!, b = points[index]!, c = points[(index + 1) % points.length]!;
    if (orientation(a, b, c) === 0 && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0) return "edge";
  }
  for (let first = 0; first < edgeCount; first++) for (let second = first + 1; second < edgeCount; second++) {
    if (second === first + 1 || closed && first === 0 && second === edgeCount - 1) continue;
    if (intersects(points[first]!, points[(first + 1) % points.length]!, points[second]!, points[(second + 1) % points.length]!)) return "intersections";
  }
  if (closed) {
    const {twiceArea,magnitude}=sketchAreaTerms(points);
    if (Math.abs(twiceArea) <= Math.max(EPSILON * EPSILON, Number.EPSILON * 16 * magnitude)) return "area";
  }
  return null;
}

/** Explain the first existing validation failure without changing acceptance. */
export function cadSketchOutlineDiagnostics(points:CadSketchPoint[],closed=true){
  const reason=cadSketchValidation(points,closed);if(!reason)return null;
  const result=(edgeIndices:number[],vertexIndices:number[])=>({reason,edgeIndices,vertexIndices:[...new Set(vertexIndices)]});
  if(reason==='bounds')return result([],points.flatMap((point,index)=>bounded(point)?[]:[index]));
  if(reason==='vertices')return result([],[]);
  const count=closed?points.length:points.length-1;
  for(let index=0;index<count;index++)if(distance(points[index]!,points[(index+1)%points.length]!)<=EPSILON)return result([index],[index,(index+1)%points.length]);
  for(let index=1;!closed&&index<points.length-1;index++){
    const a=points[index-1]!,b=points[index]!,c=points[index+1]!;
    if(orientation(a,b,c)===0&&(b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1])<0)return result([index-1,index],[index-1,index,index+1]);
  }
  for(let first=0;first<count;first++)for(let second=first+1;second<count;second++){
    if(second===first+1||closed&&first===0&&second===count-1)continue;
    if(intersects(points[first]!,points[(first+1)%points.length]!,points[second]!,points[(second+1)%points.length]!))return result([first,second],[first,(first+1)%points.length,second,(second+1)%points.length]);
  }
  return result(Array.from({length:count},(_,index)=>index),Array.from({length:points.length},(_,index)=>index));
}

/** Produces a draft candidate; validate its outline before accepting an edit. */
export function cadSketchMoveVertex(component: CadModelComponent, index: number, point: CadSketchPoint): CadModelComponent {
  const next = clone(component), outline = cadSketchOutline(component);
  if (!Number.isInteger(index) || index < 0 || index >= outline.length || !finite(point)) return next;
  if (next.kind === "wall") { if (index === 0) next.start = copy(point); else next.end = copy(point); }
  else if (next.kind === "profile_extrusion") next.points[index] = copy(point);
  else if (next.kind === "slab") {
    const opposite = outline[(index + 2) % 4]!, width = Math.abs(point[0] - opposite[0]), depth = Math.abs(point[1] - opposite[1]);
    if (width <= EPSILON || depth <= EPSILON) return next;
    next.x = Math.min(point[0], opposite[0]); next.y = Math.min(point[1], opposite[1]); next.width = width; next.depth = depth;
  }
  return next;
}

export function cadSketchTranslate(component: CadModelComponent, delta: CadSketchPoint): CadModelComponent {
  const next = clone(component);
  if (!finite(delta)) return next;
  const move = (point: CadSketchPoint): CadSketchPoint => [point[0] + delta[0], point[1] + delta[1]];
  if (next.kind === "wall") { next.start = move(next.start); next.end = move(next.end); }
  else if (next.kind === "profile_extrusion") next.points = next.points.map(move);
  else if (next.kind === "slab") { next.x += delta[0]; next.y += delta[1]; }
  if ((next.kind === 'slab' || next.kind === 'profile_extrusion') && next.cuts) {
    next.cuts = next.cuts.map(cut => ({...cut, origin:[cut.origin[0]+delta[0],cut.origin[1]+delta[1],cut.origin[2]]}));
  }
  return next;
}

export function cadSketchSnap(options: { point: CadSketchPoint; origin?: CadSketchPoint; anchors: CadSketchPoint[];
  gridStep: number; snapEnabled: boolean; orthogonal: boolean; tolerance: number;constraintAxis?:'x'|'y'|null }): { point: CadSketchPoint; kind: "vertex" | "grid" | "ortho" | null } {
  const { point, origin, anchors, gridStep, snapEnabled, orthogonal, tolerance } = options;
  if (!finite(point)) return { point: copy(point), kind: null };
  const axis = origin&&bounded(origin)?options.constraintAxis??(orthogonal?(Math.abs(point[0]-origin[0])>=Math.abs(point[1]-origin[1])?'x':'y'):null):null;
  const constrained: CadSketchPoint = axis === "x" ? [point[0], origin![1]] : axis === "y" ? [origin![0], point[1]] : copy(point);
  if (snapEnabled) {
    let nearest: CadSketchPoint | undefined, best = Number.isFinite(tolerance) && tolerance >= 0 ? tolerance : 0;
    for (const anchor of anchors) {
      if (!bounded(anchor) || axis === "x" && anchor[1] !== origin![1] || axis === "y" && anchor[0] !== origin![0]) continue;
      const gap = distance(anchor, constrained);
      if (gap <= best && (!nearest || gap < best)) { nearest = anchor; best = gap; }
    }
    if (nearest) return { point: copy(nearest), kind: "vertex" };
    if (Number.isFinite(gridStep) && gridStep > 0) {
      const grid: CadSketchPoint = [axis === "y" ? origin![0] : Math.round(constrained[0] / gridStep) * gridStep,
        axis === "x" ? origin![1] : Math.round(constrained[1] / gridStep) * gridStep];
      if (bounded(grid)) return { point: grid.map(value => Object.is(value, -0) ? 0 : value) as CadSketchPoint, kind: "grid" };
    }
  }
  return { point: constrained, kind: axis ? "ortho" : null };
}

export function cadSketchParsePoint(text: string, origin?: CadSketchPoint): CadSketchPoint | null {
  if(typeof text!=='string')return null;
  if(text.includes('<'))return cadParsePolarPoint(text,origin);
  const input=text.trim(),relative=input.startsWith('@'),axes=(relative?input.slice(1):input).split(',');
  if(axes.length!==2||relative&&(!Array.isArray(origin)||origin.length!==2||!Number.isFinite(origin[0])||!Number.isFinite(origin[1])||Math.abs(origin[0])>100000||Math.abs(origin[1])>100000))return null;
  const limit=relative?Infinity:100000,x=cadParseLengthMetres(axes[0]!,limit),y=cadParseLengthMetres(axes[1]!,limit);
  if(x===null||y===null)return null;
  const point:CadSketchPoint=relative?[origin![0]+x,origin![1]+y]:[x,y];
  return bounded(point)?point.map(value=>Object.is(value,-0)?0:value) as CadSketchPoint:null;
}

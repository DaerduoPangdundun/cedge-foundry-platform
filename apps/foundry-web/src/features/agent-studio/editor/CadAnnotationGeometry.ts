import type { CadMatrix } from "./CadInsertTransform";
import type {CadReviewDocument, CadReviewSource, CadReviewPoint, CadReviewCoordinateFrame} from "#shared/applications";
import {cadReviewGeometryValid} from "#shared/applications";
import type { CadPreviewEvidence } from "./CadPreviewEvidence";
import type {CadPreviewDocumentRegion} from './CadPreviewDocumentRegion';
import type {CadPreviewVisualComparison} from './CadPreviewVisualComparison';
import type { DrawingDocumentNativeSelectionBinding, DrawingDocumentNativeSelectionModel } from "../../free-application/documents/freeApplicationDrawingDocumentSelection";
import type { DrawingDocumentIndexSourceRef } from "../../free-application/documents/freeApplicationDrawingDocumentIndex";
import type { CadAreaBoundaryPresentation } from "../../../shared/cad-preview/contracts";

export type { CadAreaBoundaryPresentation } from "../../../shared/cad-preview/contracts";

export type CadAnnotationPath = { d: string; bounds: [number, number, number, number] };
export type CadDrawingAnnotation = {
  id: string; groupId: string; color: string; handle: string; label: string;
  path?: CadAnnotationPath; startStation?: number; endStation?: number; blocked?: boolean; stationBased?: boolean; reviewSeed?: CadNativeReviewSeed;
};
export type CadNativeReviewSeed = {kind:"length"|"area"|"count";source:CadReviewSource;geometry:Record<string,unknown>;startStation?:number;endStation?:number;expectedLength?:number};
export type CadNativeReviewCandidate = {id:string;label:string;color:string;kind:"length"|"area"|"count";source:CadReviewSource;points:CadReviewPoint[]};
export type CadDrawingAnnotations = {
  marks: CadDrawingAnnotation[]; hiddenGroupIds: string[]; focusIds: string[];
  labels: { unmapped: string; blocked: string };
};
/** Host-retained sealed native data, never an iframe geometry input or a persisted engineering result. */
export type CadNativePdfSelection = {
  model: DrawingDocumentNativeSelectionModel;
  binding: DrawingDocumentNativeSelectionBinding;
  viewFrame: CadReviewCoordinateFrame;
  extraRotation: 0 | 90 | 180 | 270;
  queryResultId: string;
  queryResultSha256: string;
  sourceRefs: readonly DrawingDocumentIndexSourceRef[];
  /** Immutable host projection used only to verify the displayed mapping; never a picking authority. */
  scene: CadEvidenceScene;
};
export type CadPreviewPresentation = { annotations?: CadDrawingAnnotations; focusHandles?: string[]; preserveCamera?: boolean;
  sourceAreaBoundary?:CadAreaBoundaryPresentation;
  sourceEdge?: import('#shared/agents').CadWallSourceSegmentEndpoints;
  sourceEdgeRanges?: readonly import('#shared/agents').CadWallEdgeRange[];
  nativeSelection?: CadNativePdfSelection;
  /** Host-issued, read-only comparison layers share this same page camera; never iframe geometry. */
  visualComparison?: CadPreviewVisualComparison;
  evidence?: CadPreviewEvidence;
  nativeTextEvidence?: CadPreviewEvidence;
  nativeRevisionEvidence?: CadPreviewEvidence;
  /** Host-only, fixed sealed-source crop; never an iframe callback, picking model or review quantity. */
  documentRegion?: CadPreviewDocumentRegion;
  review?: {document: CadReviewDocument; onChange: (document: CadReviewDocument) => void; focusMarkId?:string;readOnly?:boolean;editingRequest?:number;bindingKey?:string;applicationTools?:{label:string;onOpen:()=>void}} };
export type CadEvidenceScene = {
  version: "cad-scene.v1"; layers: string[];
  model: [string, string, number, number, unknown[]][]; blocks: [];
};
/** An explicitly partial source selection. This never acquires cad_scene completeness authority. */
export type CadEvidencePreview = {
  kind: "cad_evidence_scene"; scene: CadEvidenceScene; fileName: string; relativePath: string;
  drawingSourceSha256: string; reachableEntityCount: number; layerCount: number; caption: string;
  /** Authorized PNG page content shares the existing world-space camera, editor and export canvas. */
  raster?: {width:number;height:number;payloadUrl:string;payloadSha256:string}; documentPage?: CadReviewCoordinateFrame;
};
type XY = [number, number];
type Piece = { a: XY; b: XY; length: number; arc?: { center: XY; radius: number; angle: number; sweep: number } };
function xy(value: unknown): XY | null {
  if (Array.isArray(value) && value.length >= 2 && value.slice(0, 2).every(n => typeof n === "number" && Number.isFinite(n)))
    return [value[0], value[1]];
  if (value && typeof value === "object") {
    const p = value as Record<string, unknown>;
    if (typeof p.x === "number" && typeof p.y === "number" && Number.isFinite(p.x) && Number.isFinite(p.y)) return [p.x, p.y];
  }
  return null;
}
function piece(a: XY, b: XY, bulge: number): Piece | null {
  const dx = b[0] - a[0], dy = b[1] - a[1], chord = Math.hypot(dx, dy);
  if (!Number.isFinite(chord) || chord <= 1e-12 || !Number.isFinite(bulge)) return null;
  if (Math.abs(bulge) <= 1e-12) return { a, b, length: chord };
  const sweep = 4 * Math.atan(bulge), radius = chord * (1 + bulge * bulge) / (4 * Math.abs(bulge));
  const offset = chord * (1 - bulge * bulge) / (4 * bulge);
  const center: XY = [(a[0] + b[0]) / 2 - dy / chord * offset, (a[1] + b[1]) / 2 + dx / chord * offset];
  const length = radius * Math.abs(sweep);
  return Number.isFinite(length) && center.every(Number.isFinite)
    ? { a, b, length, arc: { center, radius, angle: Math.atan2(a[1] - center[1], a[0] - center[0]), sweep } } : null;
}
function pieces(geometry: Record<string, unknown>): Piece[] | null {
  if (geometry.extrusion !== undefined && JSON.stringify(geometry.extrusion) !== "[0,0,1]") return null;
  if (geometry.type === "LINE") {
    const a = xy(geometry.start), b = xy(geometry.end), p = a && b ? piece(a, b, 0) : null;
    return p ? [p] : null;
  }
  if (!["LWPOLYLINE", "POLYLINE"].includes(String(geometry.type)) || !Array.isArray(geometry.points)
    || geometry.points.length < 2 || geometry.points.length > 10000) return null;
  const result: Piece[] = [], values = geometry.points;
  for (let i = 0; i < values.length - (geometry.closed === true ? 0 : 1); i++) {
    const a = xy(values[i]), b = xy(values[(i + 1) % values.length]);
    if (!a || !b) return null;
    const p = values[i] as Record<string, unknown>, edge = piece(a, b, Number(p.bulge ?? 0));
    if (edge) result.push(edge);
  }
  return result.length ? result : null;
}
/** No tessellation: curves, polygon holes and display-only boundaries cannot become engineering review polygons. */
export function cadNativeReviewPoints(seed: CadNativeReviewSeed, matrix: CadMatrix = [1,0,0,1,0,0]): CadReviewPoint[] | null {
  const g=seed.geometry;if(g.displayOnly===true||g.quantityEligible===false||g.type==="MPOLYGON"||g.type==="HATCH"||g.holes!==undefined||g.boundaryPaths!==undefined
    ||g.extrusion!==undefined&&JSON.stringify(g.extrusion)!=="[0,0,1]"||Array.isArray(g.points)&&g.points.some(p=>Array.isArray(p)&&p.length>2))return null;
  let points:CadReviewPoint[];
  if(seed.kind==="count"){
    if(!["POINT","INSERT","TEXT","MTEXT"].includes(String(g.type)))return null;
    const p=xy(g.position??g.insertionPoint??g.insert??g.location??g.point);if(!p)return null;points=[p];
  }else{
    const edges=pieces(g);if(!edges||edges.some(e=>e.arc)||edges.length>256)return null;
    if(seed.kind==="area" && (g.closed!==true||!Array.isArray(g.points)||g.type!=="LWPOLYLINE"&&g.type!=="POLYLINE"))return null;
    const total=edges.reduce((sum,e)=>sum+e.length,0);
    if(seed.startStation!==undefined||seed.endStation!==undefined||seed.expectedLength!==undefined){
      const start=seed.startStation,end=seed.endStation,expected=seed.expectedLength;
      if(seed.kind!=="length"||start===undefined||end===undefined||expected===undefined||!cadNativeStationPath(g,start,end,expected))return null;
      points=[];let at=0;
      for(const edge of edges){const from=Math.max(0,(start-at)/edge.length),to=Math.min(1,(end-at)/edge.length);at+=edge.length;
        if(from>=to)continue;const a=position(edge,from),b=position(edge,to);if(!points.length)points.push(a);points.push(b);}
    }else{points=[edges[0]!.a,...edges.map(e=>e.b)];if(seed.kind==="area")points.pop();else if(!Number.isFinite(total))return null;}
  }
  const transformed=points.map(([x,y])=>[matrix[0]*x+matrix[2]*y+matrix[4],matrix[1]*x+matrix[3]*y+matrix[5]] as CadReviewPoint);
  if(transformed.length>256||transformed.some(p=>p.some(n=>!Number.isFinite(n)||Math.abs(n)>1e12)))return null;
  return cadReviewGeometryValid({id:"copy",categoryId:"copy",kind:seed.kind,points:transformed,text:"",tags:[]}) ? transformed : null;
}
function position(p: Piece, ratio: number): XY {
  if (!p.arc) return [p.a[0] + (p.b[0] - p.a[0]) * ratio, p.a[1] + (p.b[1] - p.a[1]) * ratio];
  const angle = p.arc.angle + p.arc.sweep * ratio;
  return [p.arc.center[0] + p.arc.radius * Math.cos(angle), p.arc.center[1] + p.arc.radius * Math.sin(angle)];
}
function bounds(points: XY[]): [number, number, number, number] {
  return [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1])),
    Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))];
}
/** Cuts native station intervals on source LINE/bulged polylines, without unit conversion or quantity computation. */
export function cadNativeStationPath(geometry: Record<string, unknown>, start: number, end: number, expectedLength: number): CadAnnotationPath | null {
  const edges = pieces(geometry);
  if (!edges || ![start, end, expectedLength].every(Number.isFinite) || start < 0 || end <= start || expectedLength <= 0) return null;
  const total = edges.reduce((n, p) => n + p.length, 0), tolerance = Math.max(1e-6, expectedLength * 1e-9);
  if (Math.abs(total - expectedLength) > tolerance || end > total + tolerance) return null;
  let station = 0, d = ""; const extent: XY[] = [];
  for (const p of edges) {
    const from = Math.max(0, (start - station) / p.length), to = Math.min(1, (end - station) / p.length); station += p.length;
    if (from >= to) continue;
    const a = position(p, from), b = position(p, to); extent.push(a, b);
    d += `M${a[0]} ${a[1]}`;
    if (!p.arc) d += `L${b[0]} ${b[1]}`;
    else {
      const sweep = p.arc.sweep * (to - from);
      d += `A${p.arc.radius} ${p.arc.radius} 0 ${Math.abs(sweep) > Math.PI ? 1 : 0} ${sweep > 0 ? 1 : 0} ${b[0]} ${b[1]}`;
      // Include exact arc extrema, including negative bulges and major arcs.
      const lo = Math.min(p.arc.angle + p.arc.sweep * from, p.arc.angle + p.arc.sweep * to);
      const hi = Math.max(p.arc.angle + p.arc.sweep * from, p.arc.angle + p.arc.sweep * to);
      for (let k = Math.ceil(lo / (Math.PI / 2)); k <= Math.floor(hi / (Math.PI / 2)); k++)
        extent.push([p.arc.center[0] + p.arc.radius * Math.cos(k * Math.PI / 2), p.arc.center[1] + p.arc.radius * Math.sin(k * Math.PI / 2)]);
    }
  }
  return d && extent.every(p => p.every(Number.isFinite)) ? { d, bounds: bounds(extent) } : null;
}
export function cadSourceEvidencePrimitive(geometry: Record<string, unknown>): unknown[] | null {
  const edges = pieces(geometry); if (!edges) return null;
  if (geometry.type === "LINE") return ["L", ...edges[0]!.a, ...edges[0]!.b];
  const points: number[] = [];
  for (const edge of edges) {
    const steps = edge.arc ? Math.max(2, Math.ceil(Math.abs(edge.arc.sweep) / (Math.PI / 90))) : 1;
    for (let i = 0; i <= steps; i++) { if (points.length && i === 0) continue; points.push(...position(edge, i / steps)); }
  }
  return ["P", points, false];
}
/** Original scene primitives, not entity bounding rectangles, supply whole-group color strokes. */
export function cadPrimitiveAnnotationPath(p: unknown[]): CadAnnotationPath | null {
  if (p[0] === "L") {
    const v = p.slice(1, 5) as number[]; return { d: `M${v[0]} ${v[1]}L${v[2]} ${v[3]}`, bounds: bounds([[v[0]!, v[1]!], [v[2]!, v[3]!]]) };
  }
  if (["P", "S", "F", "H"].includes(String(p[0]))) {
    const paths = p[0] === "H" ? p[1] as number[][] : [p[1] as number[]];
    const points: XY[] = []; let d = "";
    for (const path of paths) for (let i = 0; i + 1 < path.length; i += 2) {
      points.push([path[i]!, path[i + 1]!]);
      d += `${i === 0 || p[0] === "S" && i % 4 === 0 ? "M" : "L"}${path[i]} ${path[i + 1]}`;
      if (i + 2 === path.length && (p[0] === "H" || p[0] === "F" || p[0] === "P" && p[2] === true)) d += "Z";
    }
    return points.length ? { d, bounds: bounds(points) } : null;
  }
  if (p[0] === "C" || p[0] === "A" || p[0] === "R") {
    const [, x, y, r] = p as [string, number, number, number];
    let a = p[0] === "A" ? Number(p[4]) : 0, b = p[0] === "A" ? Number(p[5]) : Math.PI * 2;
    while (b <= a) b += Math.PI * 2;
    const segments = Math.max(2, Math.ceil((b - a) / Math.PI)); let d = `M${x + r * Math.cos(a)} ${y + r * Math.sin(a)}`;
    for (let i = 1; i <= segments; i++) { const angle = a + (b - a) * i / segments; d += `A${r} ${r} 0 0 1 ${x + r * Math.cos(angle)} ${y + r * Math.sin(angle)}`; }
    return { d, bounds: [x - r, y - r, x + r, y + r] };
  }
  return null;
}
export function cadAnnotationWorldBounds(bounds: [number, number, number, number], m: CadMatrix): [number, number, number, number] {
  const [x1, y1, x2, y2] = bounds;
  return [Math.min(...[x1, x2].flatMap(x => [y1, y2].map(y => m[0] * x + m[2] * y + m[4]))),
    Math.min(...[x1, x2].flatMap(x => [y1, y2].map(y => m[1] * x + m[3] * y + m[5]))),
    Math.max(...[x1, x2].flatMap(x => [y1, y2].map(y => m[0] * x + m[2] * y + m[4]))),
    Math.max(...[x1, x2].flatMap(x => [y1, y2].map(y => m[1] * x + m[3] * y + m[5])))];
}

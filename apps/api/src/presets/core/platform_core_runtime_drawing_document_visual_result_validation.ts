import {isDeepStrictEqual} from "node:util";
import type {DrawingDocumentVisualWorkerRequest} from "./platform_core_runtime_drawing_document_worker.js";

type Obj = Record<string, unknown>;
const MAX_EDGE = 1280, MAX_REGIONS = 128, TILE = 16;
const fail = (): never => {throw new Error("The visual comparison metadata differs from its requested sampling grid, bounded pixel counts or source-bound difference regions.");};
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
function object(v: unknown): Obj {if (!v || typeof v !== "object" || Array.isArray(v)) return fail(); return v as Obj;}
function keys(v: unknown, required: readonly string[], optional: readonly string[] = []): Obj {
  const o = object(v), allowed = new Set([...required, ...optional]);
  if (required.some(k => !Object.hasOwn(o, k)) || Object.keys(o).some(k => !allowed.has(k))) return fail();
  return o;
}
function integer(v: unknown, min: number, max: number): number {
  if (!finite(v) || !Number.isSafeInteger(v) || v < min || v > max) return fail(); return v;
}
function numbers(v: unknown, n: number): number[] {
  if (!Array.isArray(v) || v.length !== n || Array.from({length:n}, (_, i) => i).some(i => !Object.hasOwn(v, i) || !finite(v[i]))) return fail();
  return v as number[];
}
function canonicalBounds(v: unknown): number[] {
  const result=numbers(v,4); if (result.some(n=>Math.abs(n)>1_000_000)) return fail(); return result;
}
function nearRounded(actual: number, unrounded: number): boolean {return Math.abs(actual - unrounded) <= 1.000001e-6;}
function nativeScale(value: number): number {
  const view = new DataView(new ArrayBuffer(4)); view.setFloat32(0, value);
  if (view.getFloat32(0) > value) view.setUint32(0, view.getUint32(0) - 1);
  return view.getFloat32(0);
}
function ulp(value: number): number {
  const view = new DataView(new ArrayBuffer(4)); view.setFloat32(0, value);
  const bits = view.getUint32(0); view.setUint32(0, bits + 1); return view.getFloat32(0) - value;
}
/** The auto renderer may lower its float32 ceiling at most four times, at most
 * one percent per native-raster overflow. It never silently lowers fixed mode. */
function checkScale(scale: number, request: DrawingDocumentVisualWorkerRequest, roi: number[]): void {
  if (!(scale > 0 && scale <= 4) || Math.fround(scale) !== scale) return fail();
  const [a,b,c,d,e,f] = request.matrix, det = a*d-b*c;
  const inverse = [d/det,-b/det,-c/det,a/det,(c*f-d*e)/det,(b*e-a*f)/det];
  if (!inverse.every(finite)) return fail();
  const points = [roi[0]!, roi[2]!].flatMap(x => [roi[1]!, roi[3]!].map(y => [inverse[0]!*x+inverse[2]!*y+inverse[4]!, inverse[1]!*x+inverse[3]!*y+inverse[5]!]));
  const secondary = request.sources[1]!.expectedFrame;
  const source = [Math.max(0,Math.min(...points.map(p=>p[0]!))), Math.max(0,Math.min(...points.map(p=>p[1]!))),
    Math.min(secondary.width,Math.max(...points.map(p=>p[0]!))), Math.min(secondary.height,Math.max(...points.map(p=>p[1]!)))];
  if (source[0]! >= source[2]! || source[1]! >= source[3]!) return fail();
  const trace = a*a+b*b+c*c+d*d, norm = Math.sqrt((trace+Math.sqrt(Math.max(0,trace*trace-4*det*det)))/2);
  const initial = nativeScale(Math.min(4,(MAX_EDGE-8)/Math.max(roi[2]!-roi[0]!,roi[3]!-roi[1]!),
    (MAX_EDGE-8)/(Math.max(source[2]!-source[0]!,source[3]!-source[1]!)*norm)));
  if (!(initial > 0) || !finite(initial)) return fail();
  // The worker rejects fixed requests above this same source-and-target safe
  // ceiling before rendering. A small primary canvas cannot excuse an
  // oversized inverse-mapped secondary raster; fixed mode never clamps.
  if (request.pixelsPerPagePoint !== undefined) {
    if (request.pixelsPerPagePoint > initial || scale !== nativeScale(request.pixelsPerPagePoint)) return fail(); return;
  }
  let lowest = initial; for (let i=0;i<4;i++) lowest = nativeScale(lowest*.99);
  // One upper/four lower float32 ULPs cover independent double sqrt/rounding,
  // not an arbitrary alternative density or a replacement sampling policy.
  if (scale > initial+ulp(initial) || scale < lowest-4*ulp(lowest)) return fail();
}

/** Pure validation of the current worker's existing wire values. It neither
 * infers engineering changes nor re-renders/recomputes a difference bitmap. */
export function validateDrawingDocumentVisualMetadata(value: unknown, request: DrawingDocumentVisualWorkerRequest): void {
  const m = keys(value,["ok","schemaVersion","frames","renderer","matrix","bounds","requestedBounds","pixelWidth","pixelHeight","pixelsPerPagePoint","renderScope",
    "pixelTolerance","registrationTolerancePixels","comparablePixels","totalPixels","completeAtRenderResolution","regions","regionCount","regionsTruncated",
    "removedPixels","addedPixels","changedPixels","suppressedSmallRegionPixels","quantityEligible","requiresHumanReview","imageToPage","render"],
    ["resourceUsage",...(request.pixelsPerPagePoint === undefined ? [] : ["requestedPixelsPerPagePoint"])]);
  if (Buffer.byteLength(JSON.stringify(m)) > 128*1024 || m.ok !== true || m.schemaVersion !== "drawing-document-visual-comparison.v1"
    || m.completeAtRenderResolution !== true || m.quantityEligible !== false || m.requiresHumanReview !== true
    || request.sources.length !== 2 || !isDeepStrictEqual(m.frames,request.sources.map(s=>s.expectedFrame)) || !isDeepStrictEqual(m.matrix,request.matrix)
    || m.pixelTolerance !== request.pixelTolerance || m.registrationTolerancePixels !== request.registrationTolerancePixels
    || request.pixelsPerPagePoint !== undefined && m.requestedPixelsPerPagePoint !== request.pixelsPerPagePoint) return fail();
  const renderer = keys(m.renderer,["name","version","imaging","imagingVersion"]);
  if (renderer.name !== "pymupdf" || renderer.version !== "1.27.2.3" || renderer.imaging !== "Pillow" || renderer.imagingVersion !== "12.3.0") return fail();
  const width = integer(m.pixelWidth,1,MAX_EDGE), height = integer(m.pixelHeight,1,MAX_EDGE), total = integer(m.totalPixels,1,MAX_EDGE*MAX_EDGE);
  if (total !== width*height) return fail();
  const comparable = integer(m.comparablePixels,1,total), removed = integer(m.removedPixels,0,comparable), added = integer(m.addedPixels,0,comparable), changed = integer(m.changedPixels,0,comparable);
  // changed is the union of two masks; added+removed is not a union count.
  if (changed < Math.max(removed,added) || changed > removed+added) return fail();
  const suppressed = integer(m.suppressedSmallRegionPixels,0,removed+added);
  if (request.minRegionPixels === 1 && suppressed !== 0) return fail();
  const frame = request.sources[0]!.expectedFrame, roi = request.bounds ?? [0,0,frame.width,frame.height];
  if (!isDeepStrictEqual(m.requestedBounds,roi) || m.renderScope !== (request.bounds ? "selected_region" : "page_overview")) return fail();
  const scale = m.pixelsPerPagePoint; if (!finite(scale)) return fail(); checkScale(scale,request,roi);
  const mapping = numbers(m.imageToPage,6), extent = canonicalBounds(m.bounds);
  if (mapping[0] !== 1/scale || mapping[1] !== 0 || mapping[2] !== 0 || mapping[3] !== -1/scale
    || ![mapping[4]!,mapping[5]!-height/scale,mapping[4]!+width/scale,mapping[5]!].every((v,i)=>nearRounded(extent[i]!,v))) return fail();
  const boundary = (actual: number, logical: number, start: boolean): boolean => {
    const expected = start ? Math.floor(logical) : Math.ceil(logical), adjacent = start ? Math.ceil(logical) : Math.floor(logical);
    return Math.abs(actual-expected)<=1e-6 || Math.abs(logical-adjacent)<=.001001 && Math.abs(actual-adjacent)<=1e-6;
  };
  const x = mapping[4]!*scale, y = (frame.height-mapping[5]!)*scale;
  if (!boundary(x,roi[0]!*scale,true) || !boundary(y,(frame.height-roi[3]!)*scale,true)
    || !boundary(x+width,roi[2]!*scale,false) || !boundary(y+height,(frame.height-roi[1]!)*scale,false)) return fail();
  const maxComponents = Math.ceil(width/TILE)*Math.ceil(height/TILE), count = integer(m.regionCount,0,maxComponents);
  if (!Array.isArray(m.regions) || m.regions.length !== Math.min(count,MAX_REGIONS) || m.regionsTruncated !== (count>MAX_REGIONS)
    || Array.from({length:m.regions.length},(_,i)=>i).some(i=>!Object.hasOwn(m.regions as unknown[],i))) return fail();
  let regionalRemoved=0,regionalAdded=0,regionalUnionMinimum=0,regionalUnionMaximum=0,previous: number[]|undefined;
  for (let index=0;index<m.regions.length;index++) {
    const r = keys(m.regions[index],["id","bounds","pixelBounds","removedPixels","addedPixels","status","quantityEligible","requiresHumanReview"]);
    if (r.id !== `visual-region-${index+1}` || r.quantityEligible !== false || r.requiresHumanReview !== true) return fail();
    const p = numbers(r.pixelBounds,4), bounds = canonicalBounds(r.bounds);
    const left=integer(p[0],0,width-1), top=integer(p[1],0,height-1), right=integer(p[2],left+1,width), bottom=integer(p[3],top+1,height);
    if (left%TILE || top%TILE || right !== width && right%TILE || bottom !== height && bottom%TILE) return fail();
    const area=(right-left)*(bottom-top), old=integer(r.removedPixels,0,area), fresh=integer(r.addedPixels,0,area), sum=old+fresh;
    if (sum < request.minRegionPixels || sum === 0 || r.status !== (old && fresh ? "changed_pixels" : old ? "removed_ink" : "added_ink")) return fail();
    if (![mapping[4]!+left/scale,mapping[5]!-bottom/scale,mapping[4]!+right/scale,mapping[5]!-top/scale].every((v,i)=>nearRounded(bounds[i]!,v))) return fail();
    const order=[-sum,top,left]; if (previous && (order[0]!<previous[0]! || order[0]===previous[0] && (order[1]!<previous[1]! || order[1]===previous[1] && order[2]!<previous[2]!))) return fail(); previous=order;
    regionalRemoved+=old;regionalAdded+=fresh;
    regionalUnionMinimum+=Math.max(old,fresh);regionalUnionMaximum+=Math.min(area,sum);
  }
  if (regionalRemoved>removed || regionalAdded>added) return fail();
  // Tile components have disjoint pixels even when their rectangles overlap.
  // Remaining mask mass includes both suppressed and unreturned components;
  // each remaining pixel contributes at most two masks, and at least one.
  const rest=removed+added-regionalRemoved-regionalAdded;
  if (changed<regionalUnionMinimum+Math.ceil(rest/2) || changed>regionalUnionMaximum+rest) return fail();
  const unreturned=removed+added-suppressed-regionalRemoved-regionalAdded;
  // Suppression counts both masks. Bounding rectangles may overlap or contain
  // unchanged pixels; neither rectangle area nor region sums are union counts.
  if (count<=MAX_REGIONS ? unreturned!==0 : unreturned<(count-MAX_REGIONS)*request.minRegionPixels) return fail();
  if (count>Math.floor((removed+added-suppressed)/request.minRegionPixels)) return fail();
  const render=keys(m.render,["sizeBytes","parts"]);
  if (!Array.isArray(render.parts) || render.parts.length!==3 || Array.from({length:3},(_,i)=>i).some(i=>!Object.hasOwn(render.parts as unknown[],i))) return fail();
  let pngBytes=0;for(let i=0;i<3;i++) {const p=keys(render.parts[i],["role","sizeBytes","sha256"]);if(p.role!==["primary","secondary_aligned","difference"][i]||typeof p.sha256!=="string"||!/^[a-f0-9]{64}$/u.test(p.sha256))return fail();pngBytes+=integer(p.sizeBytes,33,6*1024*1024);}
  if (integer(render.sizeBytes,99,6*1024*1024)!==pngBytes) return fail();
}

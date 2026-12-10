import {
  DRAWING_DOCUMENT_INDEX_SCHEMA,
  DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA,
  type CadReviewCoordinateFrame,
  type DrawingDocumentBounds,
  type DrawingDocumentCanonicalFrame,
  type DrawingDocumentContextRecord,
  type DrawingDocumentIndexManifest,
  type DrawingDocumentIndexQuery,
  type DrawingDocumentIndexQueryPage,
  type DrawingDocumentStoredIndexManifest,
  type DrawingDocumentPooledIndexManifest,
  type DrawingDocumentStoredIndexQueryPage,
  type DrawingDocumentIndexRecord,
  type DrawingDocumentPoint,
  type DrawingDocumentRecordKind,
  type DrawingDocumentVectorRecord,
  type DrawingDocumentVectorStyle
} from "#shared/applications";
import type {CadEvidenceScene} from "../../agent-studio/editor/CadAnnotationGeometry";
import {assertDrawingDocumentSource, drawingDocumentCoordinateFrame} from "./freeApplicationDrawingDocument";
import {readDrawingDocumentTextDirectoryDescriptor} from './freeApplicationDrawingDocumentTextDirectory';

/** These are host transport/display bounds, never native extraction caps. */
export const DRAWING_DOCUMENT_INDEX_HOST_LIMITS = {
  queryRecords: 512, queryBytes: 128 * 1024, manifestBytes: 2 * 1024 * 1024,
  chunks: 10000, decodedChunkBytes: 64 * 1024 * 1024, compressedChunkBytes: 16 * 1024 * 1024,
  coordinate: 1_000_000, bezierSegments: 4096
} as const;
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("object");
  return value as Record<string, unknown>;
};
function fail(reason: string): never {throw new Error(`The sealed PDF index has invalid or changed ${reason}.`);}
const finite = (value: unknown, max: number = DRAWING_DOCUMENT_INDEX_HOST_LIMITS.coordinate): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= max;
const integer = (value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
const sha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const uuid = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(value);
function string(value: unknown, max: number, required = false): string {
  if (typeof value !== "string" || value.length > max || required && !value.trim() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) return fail("text");
  return value;
}
function boolean(value: unknown): boolean {return typeof value === "boolean" ? value : fail("coverage flag");}
function count(value: unknown): number {return integer(value) ? value : fail("record count");}
function bytes(value: unknown, max: number): void {
  let size: number;
  try {size = new TextEncoder().encode(JSON.stringify(value)).length;} catch {return fail("JSON");}
  if (size > max) fail("transport size");
}
function point(value: unknown): DrawingDocumentPoint {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(n => finite(n))) return fail("point");
  return [value[0], value[1]];
}
function bounds(value: unknown): DrawingDocumentBounds {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(n => finite(n)) || value[0] > value[2] || value[1] > value[3]) return fail("bounds");
  return [value[0],value[1],value[2],value[3]];
}
const sameFrame = (a: CadReviewCoordinateFrame, b: CadReviewCoordinateFrame) =>
  a.coordinateSystem === b.coordinateSystem && a.pageNumber === b.pageNumber && a.pageFingerprint === b.pageFingerprint
  && a.width === b.width && a.height === b.height && a.rotation === b.rotation && a.cropBox.every((n,i) => n === b.cropBox[i]);
const samePhysicalFrame = (a: DrawingDocumentCanonicalFrame, b: DrawingDocumentCanonicalFrame) =>
  a.coordinateSystem === b.coordinateSystem && a.pageNumber === b.pageNumber && a.width === b.width && a.height === b.height
  && a.rotation === b.rotation && a.cropBox.every((n,i) => n === b.cropBox[i]);
function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze); Object.freeze(value);
  }
  return value;
}

export type DrawingDocumentIndexSeal = {resultId: string; sha256: string};
export type DrawingDocumentIndexSource = ReturnType<typeof assertDrawingDocumentSource>;

/** Parse the immutable index metadata; artifact bytes are separately verified by the authorized host. */
export function readDrawingDocumentIndexManifest(value: unknown, expected: {
  sourceSha256: string; pageNumber: number; coordinateFrame?: CadReviewCoordinateFrame;
}): DrawingDocumentIndexManifest {
  bytes(value, DRAWING_DOCUMENT_INDEX_HOST_LIMITS.manifestBytes);
  const m=object(value), h=object(m.header), s=object(m.summary);
  if (m.schemaVersion !== DRAWING_DOCUMENT_INDEX_SCHEMA || m.quantityEligible !== false || h.type !== "header"
    || h.schemaVersion !== DRAWING_DOCUMENT_INDEX_SCHEMA || !sha(expected.sourceSha256) || h.sourceSha256 !== expected.sourceSha256
    || h.pageNumber !== expected.pageNumber || !integer(h.pageNumber,1,500) || !integer(h.pageCount,Number(h.pageNumber),500)) fail("source or page identity");
  const frame=drawingDocumentCoordinateFrame(m.coordinateFrame), canonical=object(h.coordinateFrame);
  const canonicalFrame=drawingDocumentCoordinateFrame({...canonical,pageFingerprint:frame.pageFingerprint});
  if (frame.pageNumber !== expected.pageNumber || !samePhysicalFrame(frame,canonicalFrame)
    || expected.coordinateFrame && !sameFrame(frame,drawingDocumentCoordinateFrame(expected.coordinateFrame))) fail("canonical coordinate frame");
  if (s.type !== "summary" || !Array.isArray(s.fallbackReasons) || s.fallbackReasons.length > 128) fail("summary");
  const summary: DrawingDocumentIndexManifest["summary"]={type:"summary",recordCount:count(s.recordCount),pathCount:count(s.pathCount),segmentCount:count(s.segmentCount),
    textCount:count(s.textCount),textCharacters:count(s.textCharacters),imageCount:count(s.imageCount),clipCount:count(s.clipCount),contextCount:count(s.contextCount),
    unsupportedItemCount:count(s.unsupportedItemCount),complete:boolean(s.complete),coverageScope:string(s.coverageScope,512,true),
    fallbackReasons:s.fallbackReasons.map(reason=>string(reason,1024,true)),geometryComplete:boolean(s.geometryComplete),textComplete:boolean(s.textComplete),clippingComplete:boolean(s.clippingComplete)};
  if (summary.recordCount !== summary.segmentCount + summary.textCount + summary.imageCount + summary.clipCount + summary.contextCount
    || summary.complete && (summary.unsupportedItemCount !== 0 || !summary.geometryComplete || !summary.textComplete)) fail("native coverage accounting");
  if (s.resourceUsage !== undefined) {
    const usage=object(s.resourceUsage);
    if (usage.peakRssKiB !== undefined && usage.peakRssKiB !== null && !finite(usage.peakRssKiB,Number.MAX_SAFE_INTEGER)
      || typeof usage.peakRssKiB === "number" && usage.peakRssKiB < 0
      || usage.cpuSeconds !== undefined && (!finite(usage.cpuSeconds,Number.MAX_SAFE_INTEGER) || Number(usage.cpuSeconds) < 0)) fail("resource usage");
    summary.resourceUsage={...(usage.peakRssKiB !== undefined ? {peakRssKiB:usage.peakRssKiB as number|null}:{}),
      ...(usage.cpuSeconds !== undefined ? {cpuSeconds:Number(usage.cpuSeconds)}:{}),...(usage.protection !== undefined ? {protection:string(usage.protection,256)}:{})};
  }
  if (!Array.isArray(m.chunks) || m.chunks.length > DRAWING_DOCUMENT_INDEX_HOST_LIMITS.chunks) fail("chunk directory");
  let nextRecord=0;
  const chunks=m.chunks.map((value,index): DrawingDocumentIndexManifest["chunks"][number]=>{
    const chunk=object(value), payload=object(chunk.payload);
    if (chunk.ordinal !== index || chunk.firstRecord !== nextRecord || !integer(chunk.recordCount,1) || chunk.encoding !== "gzip"
      || !integer(chunk.decodedBytes,1,DRAWING_DOCUMENT_INDEX_HOST_LIMITS.decodedChunkBytes) || !sha(chunk.decodedSha256)
      || !Array.isArray(chunk.kinds) || !chunk.kinds.length || chunk.kinds.length > 5
      || chunk.kinds.some(kind=>!["vector","text","image","clip","context"].includes(String(kind))) || new Set(chunk.kinds).size !== chunk.kinds.length
      || payload.kind !== "tool_result_artifact" || payload.mediaType !== "application/gzip" || !sha(payload.sha256)
      || !integer(payload.sizeBytes,1,DRAWING_DOCUMENT_INDEX_HOST_LIMITS.compressedChunkBytes)) return fail("sealed chunk");
    const blobRef=string(payload.blobRef,2000,true);
    if (!/^(?:local|s3|oss):\/\/platform-blobs\/[A-Za-z0-9_./-]+$/u.test(blobRef) || !blobRef.endsWith(payload.sha256)) return fail("opaque artifact reference");
    nextRecord += chunk.recordCount;
    return {ordinal:index,firstRecord:Number(chunk.firstRecord),recordCount:chunk.recordCount,bounds:bounds(chunk.bounds),kinds:[...chunk.kinds] as DrawingDocumentRecordKind[],
      encoding:"gzip",decodedBytes:chunk.decodedBytes,decodedSha256:chunk.decodedSha256,
      payload:{kind:"tool_result_artifact",blobRef,sha256:payload.sha256,sizeBytes:payload.sizeBytes,mediaType:"application/gzip"}};
  });
  if (nextRecord !== summary.recordCount) fail("missing or overlapping chunks");
  const metadata=object(h.metadata); bytes(metadata,128*1024);
  const nativeTextDirectory=m.nativeTextDirectory===undefined?undefined:readDrawingDocumentTextDirectoryDescriptor(m.nativeTextDirectory,summary);
  return freeze({schemaVersion:DRAWING_DOCUMENT_INDEX_SCHEMA,header:{type:"header",schemaVersion:DRAWING_DOCUMENT_INDEX_SCHEMA,
    parserProfile:string(h.parserProfile,256,true),parserVersion:string(h.parserVersion,128,true),sourceSha256:expected.sourceSha256,pageNumber:expected.pageNumber,
    pageCount:Number(h.pageCount),coordinateFrame:{coordinateSystem:frame.coordinateSystem,pageNumber:frame.pageNumber,width:frame.width,height:frame.height,rotation:frame.rotation,cropBox:[...frame.cropBox]},
    metadata:JSON.parse(JSON.stringify(metadata)) as Record<string,unknown>},coordinateFrame:frame,summary,chunks,quantityEligible:false,
    ...(nativeTextDirectory?{nativeTextDirectory}:{})});
}

export type DrawingDocumentStoredIndexManifestExpectation = {
  sourceSha256: string; pageNumber: number; coordinateFrame?: CadReviewCoordinateFrame; blobNamespace?: string;
};
function exact(value:Record<string,unknown>,required:readonly string[],optional:readonly string[]=[]):void {
  if(required.some(key=>!Object.hasOwn(value,key))||Object.keys(value).some(key=>!required.includes(key)&&!optional.includes(key)))fail("unknown or missing metadata fields");
}
async function frameFingerprint(sourceSha256:string,frame:DrawingDocumentCanonicalFrame):Promise<string>{
  const canonical={coordinateSystem:frame.coordinateSystem,pageNumber:frame.pageNumber,width:frame.width,height:frame.height,rotation:frame.rotation,cropBox:[...frame.cropBox]};
  const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify({schemaVersion:"drawing-document-page-frame.v1",sourceSha256,...canonical})));
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,"0")).join("");
}
/** Browser metadata validation only. Pooled bodies are validated/decoded by the authorized shared server reader. */
export async function readDrawingDocumentStoredIndexManifest(value:unknown,expectation:DrawingDocumentStoredIndexManifestExpectation):Promise<DrawingDocumentStoredIndexManifest>{
  bytes(value,DRAWING_DOCUMENT_INDEX_HOST_LIMITS.manifestBytes);
  const m=object(structuredClone(value)),expected=structuredClone(expectation);
  if(m.schemaVersion===DRAWING_DOCUMENT_INDEX_SCHEMA)return readDrawingDocumentIndexManifest(m,expected);
  exact(m,["schemaVersion","header","coordinateFrame","summary","storage","quantityEligible"]);
  const h=object(m.header),s=object(m.summary),storage=object(m.storage),payload=object(storage.payload);
  exact(h,["type","schemaVersion","parserProfile","parserVersion","sourceSha256","pageNumber","pageCount","coordinateFrame","metadata"]);
  exact(object(h.coordinateFrame),["coordinateSystem","pageNumber","width","height","rotation","cropBox"]);
  exact(object(m.coordinateFrame),["coordinateSystem","pageNumber","width","height","rotation","cropBox","pageFingerprint"]);
  if(m.schemaVersion!==DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA||m.quantityEligible!==false||h.type!=="header"||h.schemaVersion!==DRAWING_DOCUMENT_INDEX_SCHEMA
    ||!sha(expected.sourceSha256)||h.sourceSha256!==expected.sourceSha256||h.pageNumber!==expected.pageNumber||!integer(h.pageNumber,1,500)
    ||!integer(h.pageCount,Number(h.pageNumber),500))fail("stored source or page identity");
  const frame=drawingDocumentCoordinateFrame(m.coordinateFrame),canonical=drawingDocumentCoordinateFrame({...object(h.coordinateFrame),pageFingerprint:frame.pageFingerprint});
  if(frame.pageNumber!==expected.pageNumber||!samePhysicalFrame(frame,canonical)||expected.coordinateFrame&&!sameFrame(frame,drawingDocumentCoordinateFrame(expected.coordinateFrame)))fail("stored canonical coordinate frame");
  exact(s,["type","recordCount","pathCount","segmentCount","textCount","textCharacters","imageCount","clipCount","contextCount","unsupportedItemCount","complete","coverageScope","fallbackReasons","geometryComplete","textComplete","clippingComplete"],["resourceUsage"]);
  if(s.type!=="summary"||!Array.isArray(s.fallbackReasons)||s.fallbackReasons.length>32)fail("stored summary");
  const summary:DrawingDocumentPooledIndexManifest["summary"]={type:"summary",recordCount:count(s.recordCount),pathCount:count(s.pathCount),segmentCount:count(s.segmentCount),textCount:count(s.textCount),
    textCharacters:count(s.textCharacters),imageCount:count(s.imageCount),clipCount:count(s.clipCount),contextCount:count(s.contextCount),unsupportedItemCount:count(s.unsupportedItemCount),
    complete:boolean(s.complete),coverageScope:string(s.coverageScope,512,true),fallbackReasons:s.fallbackReasons.map(reason=>string(reason,512)),
    geometryComplete:boolean(s.geometryComplete),textComplete:boolean(s.textComplete),clippingComplete:boolean(s.clippingComplete)};
  if(summary.recordCount>1_000_000||summary.textCharacters>10_000_000||summary.unsupportedItemCount>10_000_000||summary.recordCount!==summary.segmentCount+summary.textCount+summary.imageCount+summary.clipCount+summary.contextCount
    ||summary.pathCount>summary.segmentCount||summary.complete&&(!summary.geometryComplete||!summary.textComplete||summary.unsupportedItemCount!==0))fail("stored native coverage accounting");
  if(s.resourceUsage!==undefined){const u=object(s.resourceUsage);exact(u,[],["peakRssKiB","cpuSeconds","protection"]);
    if(u.peakRssKiB!==undefined&&u.peakRssKiB!==null&&(!finite(u.peakRssKiB,Number.MAX_SAFE_INTEGER)||Number(u.peakRssKiB)<0)
      ||u.cpuSeconds!==undefined&&(!finite(u.cpuSeconds,Number.MAX_SAFE_INTEGER)||Number(u.cpuSeconds)<0))fail("stored resource usage");
    summary.resourceUsage={...(u.peakRssKiB!==undefined?{peakRssKiB:u.peakRssKiB as number|null}:{}),...(u.cpuSeconds!==undefined?{cpuSeconds:Number(u.cpuSeconds)}:{}),...(u.protection!==undefined?{protection:string(u.protection,128)}:{})};
  }
  exact(storage,["schemaVersion","payload","recordCount","expandedBytes","logicalRecordsSha256","chunkCount"]);
  exact(payload,["kind","blobRef","sha256","sizeBytes","mediaType"]);
  if(storage.schemaVersion!=="drawing-document-clip-pool-storage.v2"||storage.recordCount!==summary.recordCount||!integer(storage.expandedBytes,0,512*1024*1024)
    ||!integer(storage.chunkCount,0,4096)||storage.chunkCount>summary.recordCount||!sha(storage.logicalRecordsSha256)
    ||(summary.recordCount===0)!==(storage.chunkCount===0)||(summary.recordCount===0)!==(storage.expandedBytes===0)
    ||payload.kind!=="tool_result_artifact"||payload.mediaType!=="application/json"||!sha(payload.sha256)||!integer(payload.sizeBytes,1,2*1024*1024))fail("pooled storage accounting or seal");
  const blobRef=string(payload.blobRef,2000,true),match=/^(?:local|s3|oss):\/\/platform-blobs\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_-]+)\/([a-f0-9]{64})$/u.exec(blobRef);
  if(!match||match[3]!==payload.sha256||match.slice(1,3).some(part=>part==="."||part==="..")||expected.blobNamespace!==undefined&&match[1]!==expected.blobNamespace)fail("pooled artifact namespace");
  const metadata=object(h.metadata);bytes(metadata,128*1024);
  const parserProfile=string(h.parserProfile,256,true),parserVersion=string(h.parserVersion,64,true);
  if(frame.pageFingerprint!==await frameFingerprint(expected.sourceSha256,canonical))fail("stored canonical fingerprint");
  return freeze({schemaVersion:DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA,header:{type:"header",schemaVersion:DRAWING_DOCUMENT_INDEX_SCHEMA,parserProfile,parserVersion,
    sourceSha256:expected.sourceSha256,pageNumber:expected.pageNumber,pageCount:Number(h.pageCount),coordinateFrame:{coordinateSystem:canonical.coordinateSystem,pageNumber:canonical.pageNumber,width:canonical.width,height:canonical.height,rotation:canonical.rotation,cropBox:[...canonical.cropBox]},metadata},
    coordinateFrame:frame,summary,storage:{schemaVersion:"drawing-document-clip-pool-storage.v2",payload:{kind:"tool_result_artifact",blobRef,sha256:payload.sha256,sizeBytes:payload.sizeBytes,mediaType:"application/json"},
      recordCount:summary.recordCount,expandedBytes:storage.expandedBytes,logicalRecordsSha256:storage.logicalRecordsSha256,chunkCount:storage.chunkCount},quantityEligible:false});
}

function readStyle(value: unknown): DrawingDocumentVectorStyle {
  const s=object(value);
  const color=(value:unknown):number[]|null=>{
    if (value === null) return null;
    if (!Array.isArray(value) || ![1,3,4].includes(value.length) || value.some(n=>!finite(n,1) || n<0)) return fail("vector color");
    return [...value];
  };
  if (!finite(s.width) || s.width < 0 || !finite(s.strokeOpacity,1) || s.strokeOpacity < 0 || !finite(s.fillOpacity,1) || s.fillOpacity < 0
    || !Array.isArray(s.lineCap) || !s.lineCap.length || s.lineCap.length > 3 || s.lineCap.some(n=>!integer(n,0,2)) || !integer(s.lineJoin,0,2)) fail("vector style");
  return {type:string(s.type,32,true),stroke:color(s.stroke),fill:color(s.fill),width:s.width,strokeOpacity:s.strokeOpacity,fillOpacity:s.fillOpacity,
    dash:string(s.dash,2048),lineCap:[...s.lineCap],lineJoin:s.lineJoin,closePath:boolean(s.closePath),evenOdd:boolean(s.evenOdd)};
}
function readRecord(value: unknown): DrawingDocumentIndexRecord {
  const r=object(value), kind=String(r.kind);
  if (!["vector","clip","text","image","context"].includes(kind) || typeof r.id !== "string" || !new RegExp(`^pdf-${kind}:[a-f0-9]{64}$`,"u").test(r.id)
    || !integer(r.ordinal) || !integer(r.nativeSequence,-1) || !integer(r.clipLevel,kind === "text" || kind === "image" ? -1 : 0)
    || !Array.isArray(r.contextIds) || r.contextIds.length > 1000 || r.contextIds.some(id=>typeof id !== "string" || !/^pdf-context:[a-f0-9]{64}$/u.test(id))
    || new Set(r.contextIds).size !== r.contextIds.length || r.quantityEligible !== false) return fail("native record namespace");
  const base={id:r.id,ordinal:r.ordinal,bounds:bounds(r.bounds),layer:string(r.layer,1024),nativeSequence:r.nativeSequence,clipLevel:r.clipLevel,
    contextIds:[...r.contextIds] as string[],...(r.scissor !== undefined ? {scissor:bounds(r.scissor)}:{}),quantityEligible:false as const};
  if (kind === "vector" || kind === "clip") {
    if (typeof r.pathId !== "string" || !new RegExp(`^pdf-${kind === "clip" ? "clip-path" : "path"}:[a-f0-9]{64}$`,"u").test(r.pathId)
      || !integer(r.segmentIndex) || !["line","bezier","rectangle","quadrilateral"].includes(String(r.shape))
      || !Array.isArray(r.points) || r.points.length !== (r.shape === "line" ? 2 : 4)
      || r.rectangleOrientation !== undefined && (r.shape !== "rectangle" || ![1,-1].includes(Number(r.rectangleOrientation)) || typeof r.rectangleOrientation !== "number")) return fail("native vector geometry");
    return {...base,kind:kind as "vector"|"clip",pathId:r.pathId,segmentIndex:r.segmentIndex,shape:r.shape as DrawingDocumentVectorRecord["shape"],
      points:r.points.map(point),style:readStyle(r.style),...(r.rectangleOrientation !== undefined ? {rectangleOrientation:r.rectangleOrientation as 1|-1}:{})};
  }
  if (kind === "text") {
    if (!finite(r.fontSize) || r.fontSize < 0 || !integer(r.flags) || !integer(r.color,0,0xffffff) || !integer(r.writingMode,0,1)
      || ![r.blockNumber,r.lineNumber,r.spanNumber,r.partNumber].every(n=>integer(n))) return fail("native text geometry");
    const direction=point(r.direction);
    if (Math.hypot(...direction) <= 1e-12 || Math.hypot(...direction) > 1.00001) fail("native text direction");
    const glyphs=r.glyphs === undefined ? undefined : (()=>{
      if (!Array.isArray(r.glyphs) || r.glyphs.length > 256) return fail("native glyph partition");
      return r.glyphs.map(value=>{const g=object(value);if(g.synthetic !== undefined && typeof g.synthetic !== "boolean")return fail("native glyph origin");
        const unicode=string(g.unicode,16);if(!unicode.length)return fail("native glyph text");
        return {unicode,origin:point(g.origin),bounds:bounds(g.bounds),...(g.synthetic !== undefined ? {synthetic:g.synthetic as boolean}:{})};});
    })();
    return {...base,kind:"text",text:string(r.text,16384),font:string(r.font,1024),fontSize:r.fontSize,flags:r.flags,color:r.color,origin:point(r.origin),direction,
      writingMode:r.writingMode,blockNumber:Number(r.blockNumber),lineNumber:Number(r.lineNumber),spanNumber:Number(r.spanNumber),partNumber:Number(r.partNumber),...(glyphs ? {glyphs}:{})};
  }
  if (kind === "image") {
    if (!integer(r.xref) || !integer(r.pixelWidth,1,1_000_000) || !integer(r.pixelHeight,1,1_000_000)
      || !Array.isArray(r.transform) || r.transform.length !== 6 || r.transform.some(n=>!finite(n))) return fail("image placement");
    return {...base,kind:"image",xref:r.xref,pixelWidth:r.pixelWidth,pixelHeight:r.pixelHeight,transform:[...r.transform]};
  }
  if (!["clip","group"].includes(String(r.contextType)) || r.isolated !== undefined && typeof r.isolated !== "boolean"
    || r.knockout !== undefined && typeof r.knockout !== "boolean" || r.opacity !== undefined && (!finite(r.opacity,1) || Number(r.opacity)<0)) return fail("native clip/group context");
  return {...base,kind:"context",contextType:r.contextType as DrawingDocumentContextRecord["contextType"],
    ...(r.isolated !== undefined ? {isolated:r.isolated as boolean}:{}),...(r.knockout !== undefined ? {knockout:r.knockout as boolean}:{}),
    ...(r.opacity !== undefined ? {opacity:Number(r.opacity)}:{}),...(r.blendMode !== undefined ? {blendMode:string(r.blendMode,256)}:{})};
}

export type DrawingDocumentViewTransform = {matrix:[number,number,number,number,number,number];width:number;height:number;rotation:0|90|180|270};
/** Clockwise view rotation in the existing y-up world; source/record IDs are unchanged. */
export function drawingDocumentViewTransform(frame: DrawingDocumentCanonicalFrame, rotation: 0|90|180|270): DrawingDocumentViewTransform {
  if (![0,90,180,270].includes(rotation) || !finite(frame.width) || !finite(frame.height) || frame.width <= 0 || frame.height <= 0) return fail("view rotation");
  const w=frame.width,h=frame.height;
  const matrix:DrawingDocumentViewTransform["matrix"]=rotation === 90 ? [0,-1,1,0,0,w] : rotation === 180 ? [-1,0,0,-1,w,h] : rotation === 270 ? [0,1,-1,0,h,0] : [1,0,0,1,0,0];
  return {matrix,width:rotation%180 ? h:w,height:rotation%180 ? w:h,rotation:((frame.rotation+rotation)%360) as DrawingDocumentViewTransform["rotation"]};
}
export function drawingDocumentTransformPoint(p: DrawingDocumentPoint, matrix: DrawingDocumentViewTransform["matrix"]): DrawingDocumentPoint {
  const [x,y]=point(p);
  if (matrix.length !== 6 || matrix.some(n=>!finite(n))) return fail("affine transform");
  return point([matrix[0]*x+matrix[2]*y+matrix[4],matrix[1]*x+matrix[3]*y+matrix[5]]);
}

export type ValidatedDrawingDocumentIndexQuery = {
  page: DrawingDocumentIndexQueryPage;manifest:DrawingDocumentIndexManifest;source:DrawingDocumentIndexSource;
  indexResult:DrawingDocumentIndexSeal;indexManifestSha256:string;request:DrawingDocumentIndexQuery;
};
export type ValidatedDrawingDocumentStoredIndexQuery = Omit<ValidatedDrawingDocumentIndexQuery,"page"|"manifest"> & {
  page:DrawingDocumentStoredIndexQueryPage;manifest:DrawingDocumentStoredIndexManifest;
};
export type DrawingDocumentIndexQueryExpectation = {
  request: DrawingDocumentIndexQuery; indexResult: DrawingDocumentIndexSeal; indexManifestSha256: string;
  manifest: unknown; sourceResult: Record<string,unknown>; projectId: string; resourceIds:readonly string[];expectedCoordinateFrame?:CadReviewCoordinateFrame;
};

/** Compare the query to the host's retained seal/source, not iframe-supplied geometry or counters. */
export function readDrawingDocumentIndexQueryPage(value: unknown, options: DrawingDocumentIndexQueryExpectation): ValidatedDrawingDocumentIndexQuery {
  const source=assertDrawingDocumentSource(options.sourceResult,options.projectId,options.resourceIds);
  const manifest=readDrawingDocumentIndexManifest(options.manifest,{sourceSha256:source.sourceSha256,pageNumber:options.request.pageNumber});
  return freeze({...readQueryPage(value,options,manifest),manifest});
}
/** Explicit ordinary-query migration. Old proof/matches callers keep the v1-only reader. */
export async function readDrawingDocumentStoredIndexQueryPage(value:unknown,expectation:DrawingDocumentIndexQueryExpectation):Promise<ValidatedDrawingDocumentStoredIndexQuery>{
  bytes(value,DRAWING_DOCUMENT_INDEX_HOST_LIMITS.queryBytes);
  const snapshot=structuredClone(value),options=structuredClone(expectation),source=assertDrawingDocumentSource(options.sourceResult,options.projectId,options.resourceIds);
  const manifest=await readDrawingDocumentStoredIndexManifest(options.manifest,{sourceSha256:source.sourceSha256,pageNumber:options.request.pageNumber});
  const checked=readQueryPage(snapshot,options,manifest);
  if(manifest.schemaVersion===DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA&&checked.page.coordinateFrame.pageFingerprint!==await frameFingerprint(source.sourceSha256,checked.page.coordinateFrame))fail("stored query view fingerprint");
  return checked;
}
function readQueryPage(value:unknown,options:DrawingDocumentIndexQueryExpectation,manifest:DrawingDocumentStoredIndexManifest):ValidatedDrawingDocumentStoredIndexQuery {
  bytes(value,DRAWING_DOCUMENT_INDEX_HOST_LIMITS.queryBytes);
  const q=object(value), request=options.request, seal=options.indexResult;
  if (!uuid(seal.resultId) || !sha(seal.sha256) || !sha(options.indexManifestSha256) || request.indexResultId !== seal.resultId
    || request.indexResultSha256 !== seal.sha256 || q.schemaVersion !== DRAWING_DOCUMENT_INDEX_SCHEMA || q.indexResultId !== seal.resultId
    || q.indexManifestSha256 !== options.indexManifestSha256 || q.quantityEligible !== false || !integer(request.pageNumber,1,500)
    || ![undefined,0,90,180,270].includes(request.rotation)) fail("index result seal");
  const source=assertDrawingDocumentSource(options.sourceResult,options.projectId,options.resourceIds);
  if (source.fileId !== request.fileId || source.sourceSha256 !== request.expectedSourceSha256) fail("authorized source identity");
  if(manifest.schemaVersion===DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA?q.storageSchemaVersion!==DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA:q.storageSchemaVersion!==undefined)fail("query storage schema binding");
  if(manifest.schemaVersion===DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA)exact(q,["schemaVersion","storageSchemaVersion","indexResultId","indexManifestSha256","coordinateFrame","records","nextCursor","pageComplete","coverage","quantityEligible"],["filters"]);
  const frame=drawingDocumentCoordinateFrame(q.coordinateFrame), view=drawingDocumentViewTransform(manifest.coordinateFrame,request.rotation??0);
  if (frame.pageNumber !== request.pageNumber || frame.width !== view.width || frame.height !== view.height || frame.rotation !== view.rotation
    || !frame.cropBox.every((n,i)=>n===manifest.coordinateFrame.cropBox[i]) || request.rotation === undefined && frame.pageFingerprint !== manifest.coordinateFrame.pageFingerprint
    || request.rotation === 0 && frame.pageFingerprint !== manifest.coordinateFrame.pageFingerprint
    || options.expectedCoordinateFrame && !sameFrame(frame,drawingDocumentCoordinateFrame(options.expectedCoordinateFrame))) fail("query coordinate frame");
  const coverage=object(q.coverage);
  if(manifest.schemaVersion===DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA)exact(coverage,["indexComplete","loadedRecordCount","totalRecordCount","semanticCoverage"]);
  if (!Array.isArray(q.records) || q.records.length > DRAWING_DOCUMENT_INDEX_HOST_LIMITS.queryRecords
    || !integer(coverage.loadedRecordCount) || coverage.loadedRecordCount !== q.records.length || coverage.totalRecordCount !== manifest.summary.recordCount
    || coverage.loadedRecordCount > manifest.summary.recordCount || coverage.indexComplete !== manifest.summary.complete
    || coverage.semanticCoverage !== "unavailable" || typeof q.pageComplete !== "boolean"
    || q.nextCursor !== null && (typeof q.nextCursor !== "string" || !q.nextCursor || q.nextCursor.length > 4096 || q.nextCursor === request.cursor)
    || q.pageComplete === true && q.nextCursor !== null) fail("query window coverage");
  const ids=new Set<string>(),ordinals=new Set<number>();
  const records=q.records.map(value=>{
    const r=readRecord(value);
    if (ids.has(r.id) || ordinals.has(r.ordinal) || r.ordinal >= manifest.summary.recordCount || request.kinds && !request.kinds.includes(r.kind)
      || request.layer !== undefined && r.layer !== request.layer
      || request.bounds && (r.bounds[0]>request.bounds[2] || r.bounds[2]<request.bounds[0] || r.bounds[1]>request.bounds[3] || r.bounds[3]<request.bounds[1])) return fail("duplicate or unfiltered records");
    ids.add(r.id);ordinals.add(r.ordinal);return r;
  });
  let filters:DrawingDocumentIndexQueryPage["filters"];
  if(q.filters!==undefined){
    const f=object(q.filters);
    if(Object.keys(f).some(key=>!["rotation","kinds","bounds","layer","text"].includes(key))||f.rotation!==(request.rotation??0)
      ||f.kinds!==undefined&&(!Array.isArray(f.kinds)||!f.kinds.length||f.kinds.length>5||f.kinds.some(kind=>!["vector","text","image","clip","context"].includes(String(kind))))
      ||f.layer!==undefined&&(typeof f.layer!=="string"||f.layer.length>512)||f.text!==undefined&&(typeof f.text!=="string"||!f.text.length||f.text.length>256))fail("sealed query filters");
    const filterKinds=f.kinds as DrawingDocumentRecordKind[]|undefined,filterBounds=f.bounds===undefined?undefined:bounds(f.bounds);
    const sameKinds=JSON.stringify(filterKinds?[...new Set(filterKinds)].sort():null)===JSON.stringify(request.kinds?[...new Set(request.kinds)].sort():null);
    if(!sameKinds||JSON.stringify(filterBounds??null)!==JSON.stringify(request.bounds??null)||(f.layer??null)!==(request.layer??null)
      ||(typeof f.text==="string"?f.text.normalize("NFKC").toLocaleLowerCase("en-US"):null)!==(request.text?.normalize("NFKC").toLocaleLowerCase("en-US")??null))fail("query filter identity");
    filters={rotation:f.rotation as 0|90|180|270,...(filterKinds?{kinds:[...filterKinds]}:{}),...(filterBounds?{bounds:filterBounds}:{}),
      ...(f.layer!==undefined?{layer:f.layer as string}:{}),...(f.text!==undefined?{text:f.text as string}:{})};
  }
  const page:DrawingDocumentStoredIndexQueryPage={schemaVersion:DRAWING_DOCUMENT_INDEX_SCHEMA,indexResultId:seal.resultId,indexManifestSha256:options.indexManifestSha256,
    coordinateFrame:frame,records,nextCursor:q.nextCursor as string|null,pageComplete:q.pageComplete,
    coverage:{indexComplete:manifest.summary.complete,loadedRecordCount:coverage.loadedRecordCount,totalRecordCount:manifest.summary.recordCount,semanticCoverage:"unavailable"},quantityEligible:false,
    ...(filters?{filters}:{}),...(manifest.schemaVersion===DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA?{storageSchemaVersion:DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA}:{})};
  if (request.bounds !== undefined) bounds(request.bounds);
  return freeze({page,manifest,source,indexResult:{...seal},indexManifestSha256:options.indexManifestSha256,request:structuredClone(request)});
}

export class DrawingDocumentCurveDisplayLimitError extends Error {
  constructor(){super("The native PDF curve exceeds this display subdivision budget.");this.name="DrawingDocumentCurveDisplayLimitError";}
}
/** Each emitted chord has a conservative page-point error bound. Never used for engineering length/area. */
export function flattenDrawingDocumentBezier(controlPoints: readonly DrawingDocumentPoint[], options: {tolerance?:number;maxSegments?:number}={}) {
  const tolerance=options.tolerance??0.25,maxSegments=options.maxSegments??512;
  if (controlPoints.length !== 4 || !finite(tolerance,1000) || tolerance <= 0 || !integer(maxSegments,1,DRAWING_DOCUMENT_INDEX_HOST_LIMITS.bezierSegments)) fail("curve display settings");
  type Cubic=[DrawingDocumentPoint,DrawingDocumentPoint,DrawingDocumentPoint,DrawingDocumentPoint];
  const initial=controlPoints.map(point) as Cubic;
  const distance=(p:DrawingDocumentPoint,a:DrawingDocumentPoint,b:DrawingDocumentPoint)=>{
    const dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy;
    const t=length ? Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length)):0;
    return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);
  };
  const mid=(a:DrawingDocumentPoint,b:DrawingDocumentPoint):DrawingDocumentPoint=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
  const stack:Array<{curve:Cubic;depth:number}>=[{curve:initial,depth:0}],points:DrawingDocumentPoint[]=[initial[0]],errorBounds:number[]=[];
  while (stack.length) {
    const {curve:c,depth}=stack.pop()!,error=Math.max(distance(c[1],c[0],c[3]),distance(c[2],c[0],c[3]));
    if (error <= tolerance) {points.push(c[3]);errorBounds.push(error);continue;}
    if (depth >= 24 || errorBounds.length + stack.length + 2 > maxSegments) throw new DrawingDocumentCurveDisplayLimitError();
    const a=mid(c[0],c[1]),b=mid(c[1],c[2]),d=mid(c[2],c[3]),e=mid(a,b),f=mid(b,d),g=mid(e,f);
    stack.push({curve:[g,f,d,c[3]],depth:depth+1},{curve:[c[0],a,e,g],depth:depth+1});
  }
  return {points,errorBounds,maxErrorBound:Math.max(0,...errorBounds),tolerance,quantityEligible:false as const};
}

export type DrawingDocumentDisplayLimitation = "native_index_incomplete"|"partial_query_selection"|"pdf_stroke_style_not_projected"|"pdf_fill_not_projected"
  |"pdf_clip_not_projected"|"pdf_group_not_projected"|"native_text_not_repainted"|"native_image_not_repainted"|"bezier_display_approximation"|"curve_display_budget_exceeded";
export type DrawingDocumentIndexSourceRef = {
  sourceSha256:string;pageNumber:number;pageFingerprint:string;indexResultId:string;indexResultSha256:string;indexManifestSha256:string;
  recordId:string;pathId?:string;nativeRecord:DrawingDocumentIndexRecord;quantityEligible:false;displayed:boolean;displayErrorBound?:number;
};
export type DrawingDocumentIndexScene = {
  scene:CadEvidenceScene;sourceRefs:readonly DrawingDocumentIndexSourceRef[];
  layers:{kind:"pdf_ocg"|"none"|"unreported";names:string[];unlayeredRecordCount:number;metadataComplete:boolean;totalNativeLayers:number|null};
  capabilities:{nativeGeometryAvailable:boolean;nativeTextAvailable:boolean;nativeIndexComplete:boolean;nativeGeometryComplete:boolean;nativeTextComplete:boolean;
    nativeClippingComplete:boolean;loadedRecordCount:number;totalRecordCount:number;queryWindowComplete:boolean;loadedPageComplete:boolean;displayedRecordCount:number;
    displayFaithful:false;requiresRasterBackground:true;semanticCoverage:"unavailable";quantityEligible:false;limitations:DrawingDocumentDisplayLimitation[];
    coverageScope:string;fallbackReasons:string[];unsupportedRendering:string[]};
};

/** Bounded source selection for the existing viewer. Query geometry is ALREADY in the view frame. */
export function drawingDocumentIndexScene(validated: ValidatedDrawingDocumentIndexQuery, options: {tolerance?:number;maxBezierSegments?:number}={}): DrawingDocumentIndexScene {
  if(validated.manifest.schemaVersion!==DRAWING_DOCUMENT_INDEX_SCHEMA)fail("legacy scene storage schema");
  return drawingDocumentStoredIndexScene(validated,options);
}
export function drawingDocumentStoredIndexScene(validated:ValidatedDrawingDocumentStoredIndexQuery,options:{tolerance?:number;maxBezierSegments?:number}={}):DrawingDocumentIndexScene {
  const {page,manifest,source,indexResult,indexManifestSha256,request}=validated;
  const model:CadEvidenceScene["model"]=[],layerNames:string[]=[],nativeLayers:string[]=[],limitations=new Set<DrawingDocumentDisplayLimitation>();
  const layer=(name:string)=>{const displayName=name||"PDF · no native layer";let i=layerNames.indexOf(displayName);if(i<0){i=layerNames.length;layerNames.push(displayName);}if(name&&!nativeLayers.includes(name))nativeLayers.push(name);return i;};
  const optional=manifest.header.metadata.optionalContent;
  let totalNativeLayers:number|null=null,layerMetadataComplete=false;
  if(optional!==undefined){const metadata=object(optional);
    if(!integer(metadata.groupCount) || !Array.isArray(metadata.groups) || metadata.groups.length>64 || typeof metadata.groupsTruncated!=="boolean"
      || metadata.groups.length>metadata.groupCount || !metadata.groupsTruncated && metadata.groups.length!==metadata.groupCount)fail("OCG metadata");
    totalNativeLayers=metadata.groupCount;layerMetadataComplete=!metadata.groupsTruncated;
    for(const value of metadata.groups){const group=object(value);if(!integer(group.xref,1) || typeof group.on!=="boolean")fail("OCG metadata");
      const name=string(group.name,4096);if(name&&!nativeLayers.includes(name))nativeLayers.push(name);}
  }
  const unsupported=manifest.header.metadata.unsupportedRendering;
  if(unsupported!==undefined && (!Array.isArray(unsupported) || unsupported.length>64))fail("render availability");
  const unsupportedRendering=Array.isArray(unsupported)?unsupported.map(value=>string(value,256,true)):[];
  const filtered=Boolean(request.bounds || request.layer !== undefined || request.text !== undefined || request.kinds);
  const loadedPageComplete=manifest.summary.complete && !filtered && page.nextCursor === null && page.pageComplete
    && page.records.length === manifest.summary.recordCount && page.coverage.loadedRecordCount === manifest.summary.recordCount;
  if (!manifest.summary.complete) limitations.add("native_index_incomplete");
  if (!manifest.summary.clippingComplete) limitations.add("pdf_clip_not_projected");
  if (!loadedPageComplete) limitations.add("partial_query_selection");
  const refs:DrawingDocumentIndexSourceRef[]=page.records.map(record=>{
    const ref:DrawingDocumentIndexSourceRef={sourceSha256:source.sourceSha256,pageNumber:page.coordinateFrame.pageNumber,pageFingerprint:page.coordinateFrame.pageFingerprint,
      indexResultId:indexResult.resultId,indexResultSha256:indexResult.sha256,indexManifestSha256,recordId:record.id,
      ...("pathId" in record ? {pathId:record.pathId}:{}),nativeRecord:record,quantityEligible:false,displayed:false};
    layer(record.layer);
    let primitive:unknown[]|undefined;
    if (record.kind === "vector") {
      limitations.add("pdf_stroke_style_not_projected");
      if (record.style.fill || record.style.type === "f" || record.style.type === "fs") limitations.add("pdf_fill_not_projected");
      if (record.contextIds.length || record.clipLevel > 0 || record.scissor) limitations.add("pdf_clip_not_projected");
      if (record.shape === "line") primitive=["L",...record.points[0]!,...record.points[1]!];
      else if (record.shape === "bezier") {
        limitations.add("bezier_display_approximation");
        try {const curve=flattenDrawingDocumentBezier(record.points,{tolerance:options.tolerance,maxSegments:options.maxBezierSegments});
          primitive=["P",curve.points.flat(),false];ref.displayErrorBound=curve.maxErrorBound;
        } catch (error) {if (!(error instanceof DrawingDocumentCurveDisplayLimitError)) throw error;limitations.add("curve_display_budget_exceeded");}
      } else primitive=["P",record.points.flat(),true];
    } else if (record.kind === "text") {
      limitations.add("native_text_not_repainted");
      const [a,b,c,d]=record.bounds;primitive=["P",[a,b,c,b,c,d,a,d],true];
      if (record.clipLevel === -1 || record.contextIds.length) limitations.add("pdf_clip_not_projected");
    } else if (record.kind === "image") {
      limitations.add("native_image_not_repainted");
      if (record.clipLevel === -1 || record.contextIds.length) limitations.add("pdf_clip_not_projected");
    } else if (record.kind === "clip") limitations.add("pdf_clip_not_projected");
    else if(record.kind === "context") limitations.add(record.contextType === "group" ? "pdf_group_not_projected":"pdf_clip_not_projected");
    if (primitive) {model.push([record.id,`PDF_${record.kind.toUpperCase()}`,layer(record.layer),0,primitive]);ref.displayed=true;}
    return ref;
  });
  return freeze({scene:{version:"cad-scene.v1",layers:layerNames,model,blocks:[]},sourceRefs:refs,
    layers:{kind:nativeLayers.length || totalNativeLayers ? "pdf_ocg":totalNativeLayers===0 ? "none":"unreported",names:nativeLayers,
      unlayeredRecordCount:page.records.filter(r=>!r.layer).length,metadataComplete:layerMetadataComplete,totalNativeLayers},
    capabilities:{nativeGeometryAvailable:manifest.summary.segmentCount>0,nativeTextAvailable:manifest.summary.textCount>0,nativeIndexComplete:manifest.summary.complete,
      nativeGeometryComplete:manifest.summary.geometryComplete,nativeTextComplete:manifest.summary.textComplete,nativeClippingComplete:manifest.summary.clippingComplete,
      loadedRecordCount:page.records.length,totalRecordCount:manifest.summary.recordCount,queryWindowComplete:page.nextCursor===null,loadedPageComplete,
      displayedRecordCount:model.length,displayFaithful:false,requiresRasterBackground:true,semanticCoverage:"unavailable",quantityEligible:false,limitations:[...limitations],
      coverageScope:manifest.summary.coverageScope,fallbackReasons:[...manifest.summary.fallbackReasons],unsupportedRendering}});
}

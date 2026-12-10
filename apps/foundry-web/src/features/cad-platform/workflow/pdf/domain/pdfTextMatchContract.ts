import type {
  CadReviewCoordinateFrame,
  DrawingDocumentBounds,
  DrawingDocumentStoredIndexManifest,
  DrawingDocumentTextMatchPage,
  DrawingDocumentTextMatchRequest,
  DrawingDocumentTextMatchToolResult
} from './pdfTextMatchTypes';
import {DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE,DRAWING_DOCUMENT_TEXT_DIRECTORY_MATCH_SCHEMA,
  readDrawingDocumentTextDirectoryDescriptor,readDrawingDocumentTextDirectoryEvidence,
  type DrawingDocumentTextDirectoryHostDescriptor} from './pdfTextDirectory';

/** Transport/display guards only. HTTP result authority and byte seals belong to the host. */
export const DRAWING_DOCUMENT_TEXT_MATCH_HOST_LIMITS = {
  responseBytes: 128 * 1024 + 8192, matchPageBytes: 128 * 1024, matches: 128, sourceRanges: 512, glyphBounds: 4096,
  nativePartUtf16: 256, nativeSpanUtf16: 16384, normalizedLineUtf16: 131072,
  normalizedQueryUtf16: 2048, rawQueryUtf16: 256, scanRecords: 8192,
  readChunks: 64, decodedBytes: 8 * 1024 * 1024, cursorBytes: 2048
} as const;

type Defaults = "pageNumber" | "rotation" | "limit" | "scanRecords";
export type DrawingDocumentTextMatchHostRequest = Omit<DrawingDocumentTextMatchRequest, Defaults>
  & Partial<Pick<DrawingDocumentTextMatchRequest, Defaults>> & {searchMode?:typeof DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE};
export type DrawingDocumentTextMatchHostParsedRequest=DrawingDocumentTextMatchRequest & {searchMode?:typeof DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE};
export type DrawingDocumentTextMatchHostExpectation = {
  /** Retained parsed execution request, never reconstructed from result.textMatches.filters. */
  request: DrawingDocumentTextMatchHostRequest;
  /** Authorized current project-file source; current grants must already have passed sealed GET. */
  source: DrawingDocumentTextMatchToolResult["source"];
  projectId: string;
  resourceIds: readonly string[];
  indexResult: {resultId: string; sha256: string};
  indexManifestSha256: string;
  /** Separately authorized, byte/SHA-verified and parsed immutable index manifest. */
  manifest: DrawingDocumentStoredIndexManifest;
  /** The source PNG/current preview frame, held independently of this result. */
  currentCoordinateFrame: CadReviewCoordinateFrame;
  /** If absent, the already-authorized server GET/qualification gate remains authoritative. */
  expectedProjectionProfileSha256?: string;
  expectedQualificationReceiptSha256?: string;
  /** Independently qualified directory producer; never substitute the extraction qualification. */
  expectedDirectoryQualificationReceiptSha256?: string;
};

const fail = (reason: string): never => {throw new Error(`The sealed native text match has invalid or changed ${reason}.`);};
const sha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const uuid = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(value);
const integer = (value: unknown, max = 10_000_000, min = 0): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1_000_000;
const text = (value: unknown, max: number, min = 1): value is string => typeof value === "string" && value.length >= min && value.length <= max;
const nativeId = (value: unknown): value is string => typeof value === "string" && /^pdf-text:[a-f0-9]{64}$/u.test(value);
const matchId = (value: unknown): value is string => typeof value === "string" && /^pdf-text-match:[a-f0-9]{64}$/u.test(value);

function object(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("object");
  const row = value as Record<string, unknown>;
  if (Object.keys(row).some(key => !allowed.includes(key))) return fail("unexpected DTO field");
  return row;
}
function scalarText(value: unknown, max: number, min = 1): value is string {
  return text(value,max,min) && [...value].every(cp => cp.length !== 1 || cp.charCodeAt(0) < 0xd800 || cp.charCodeAt(0) > 0xdfff);
}
function bounds(value: unknown): DrawingDocumentBounds {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(finite) || value[0] > value[2] || value[1] > value[3]) return fail("glyph bounds");
  return [value[0],value[1],value[2],value[3]];
}
function sameBounds(a: DrawingDocumentBounds, b: DrawingDocumentBounds): boolean {return a.every((n,i) => Math.abs(n-b[i]!) <= 0.0000011);}
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v,i) => equal(v,b[i]));
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) || Array.isArray(b)) return false;
  const right = b as Record<string,unknown>, entries = Object.entries(a);
  return entries.length === Object.keys(b).length && entries.every(([key,value]) => Object.hasOwn(right,key) && equal(value,right[key]));
}
const frameKeys = ["coordinateSystem","pageNumber","width","height","rotation","cropBox","pageFingerprint"] as const;
function frame(value: unknown): CadReviewCoordinateFrame {
  const f = object(value,frameKeys);
  if (f.coordinateSystem !== "page-points-y-up" || !integer(f.pageNumber,500,1) || !sha(f.pageFingerprint)
    || !finite(f.width) || f.width <= 0 || !finite(f.height) || f.height <= 0 || ![0,90,180,270].includes(Number(f.rotation)) || typeof f.rotation !== "number") return fail("coordinate frame");
  const cropBox = bounds(f.cropBox);
  if (cropBox[0] >= cropBox[2] || cropBox[1] >= cropBox[3]) return fail("crop box");
  return {coordinateSystem:"page-points-y-up",pageNumber:f.pageNumber,width:f.width,height:f.height,
    rotation:f.rotation as CadReviewCoordinateFrame["rotation"],cropBox,pageFingerprint:f.pageFingerprint};
}
function byteBudget(value: unknown, max: number = DRAWING_DOCUMENT_TEXT_MATCH_HOST_LIMITS.responseBytes): void {
  let serialized: string | undefined;
  try {serialized = JSON.stringify(value);} catch {return fail("JSON response");}
  if (serialized === undefined || new TextEncoder().encode(serialized).byteLength > max) fail("response budget");
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {Object.values(value).forEach(freeze);Object.freeze(value);}
  return value;
}

export function drawingDocumentTextMatchHostRequest(value: DrawingDocumentTextMatchHostRequest): DrawingDocumentTextMatchHostParsedRequest {
  const r = object(value,["operation","fileId","sourceResourceId","expectedSourceSha256","pageNumber","indexResultId","indexResultSha256","expectedPageFingerprint","text","rotation","bounds","layer","limit","scanRecords","cursor","searchMode"]);
  const pageNumber = r.pageNumber === undefined ? 1 : r.pageNumber, rotation = r.rotation === undefined ? 0 : r.rotation,
    limit = r.limit === undefined ? 64 : r.limit, scanRecords = r.scanRecords === undefined ? 2048 : r.scanRecords;
  if (r.operation !== "search_matches" || !text(r.fileId,200) || !sha(r.expectedSourceSha256) || !uuid(r.indexResultId) || !sha(r.indexResultSha256)
    || !integer(pageNumber,500,1) || ![0,90,180,270].includes(Number(rotation)) || typeof rotation !== "number"
    || !integer(limit,128,1) || !integer(scanRecords,8192,1) || !scalarText(r.text,256) || !r.text.trim()
    || r.sourceResourceId !== undefined && !text(r.sourceResourceId,200)
    || r.expectedPageFingerprint !== undefined && !sha(r.expectedPageFingerprint)
    || r.layer !== undefined && !text(r.layer,512,0) || r.cursor !== undefined && !text(r.cursor,2048)
    || r.searchMode !== undefined && r.searchMode !== DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE) return fail("request defaults or limits");
  return {operation:"search_matches",fileId:r.fileId,expectedSourceSha256:r.expectedSourceSha256,pageNumber,
    indexResultId:r.indexResultId,indexResultSha256:r.indexResultSha256,text:r.text,rotation:rotation as 0|90|180|270,limit,scanRecords,
    ...(r.sourceResourceId !== undefined ? {sourceResourceId:r.sourceResourceId as string} : {}),
    ...(r.expectedPageFingerprint !== undefined ? {expectedPageFingerprint:r.expectedPageFingerprint as string} : {}),
    ...(r.bounds !== undefined ? {bounds:bounds(r.bounds)} : {}),...(r.layer !== undefined ? {layer:r.layer as string} : {}),
    ...(r.cursor !== undefined ? {cursor:r.cursor as string} : {}),
    ...(r.searchMode !== undefined ? {searchMode:DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE} : {})};
}

/** Pure browser-safe reader. No HTTP, crypto seals, Unicode projection or caller-geometry authority. */
export function readDrawingDocumentTextMatchesResult(value: unknown, expected: DrawingDocumentTextMatchHostExpectation): Readonly<DrawingDocumentTextMatchToolResult> {
  byteBudget(value);
  const request = drawingDocumentTextMatchHostRequest(expected.request), manifest = expected.manifest,
    canonical = frame(manifest.coordinateFrame), current = frame(expected.currentCoordinateFrame), summary = manifest.summary,
    source = expected.source, seal = expected.indexResult;
  if (source.sourceScope !== "project_file" || !text(expected.projectId,200) || source.projectId !== expected.projectId
    || !expected.resourceIds.includes(source.resourceId) || !text(source.resourceId,200) || !text(source.fileId,200) || !text(source.fileName,1024)
    || !sha(source.sourceSha256) || !integer(source.sizeBytes,32*1024*1024,1)
    || source.fileId !== request.fileId || source.sourceSha256 !== request.expectedSourceSha256
    || request.sourceResourceId !== undefined && request.sourceResourceId !== source.resourceId
    || !uuid(seal.resultId) || !sha(seal.sha256) || !sha(expected.indexManifestSha256) || request.indexResultId !== seal.resultId || request.indexResultSha256 !== seal.sha256
    || !["drawing-document-index.v1","drawing-document-index.v2"].includes(manifest.schemaVersion) || manifest.quantityEligible !== false || manifest.header.schemaVersion !== "drawing-document-index.v1"
    || manifest.header.sourceSha256 !== source.sourceSha256 || manifest.header.pageNumber !== request.pageNumber || canonical.pageNumber !== request.pageNumber
    || !equal({...manifest.header.coordinateFrame,pageFingerprint:canonical.pageFingerprint},canonical)
    || !text(manifest.header.parserProfile,256) || !summary.complete || !summary.textComplete || !integer(summary.recordCount) || !integer(summary.textCharacters,Number.MAX_SAFE_INTEGER)
    || [summary.segmentCount,summary.clipCount,summary.contextCount,summary.textCount,summary.imageCount].some(n => !integer(n))
    || summary.recordCount !== summary.segmentCount+summary.clipCount+summary.contextCount+summary.textCount+summary.imageCount
    || request.expectedPageFingerprint !== undefined && request.expectedPageFingerprint !== canonical.pageFingerprint) return fail("independent source or index seal");
  const swaps = request.rotation === 90 || request.rotation === 270;
  if (current.pageNumber !== canonical.pageNumber || current.width !== (swaps ? canonical.height : canonical.width)
    || current.height !== (swaps ? canonical.width : canonical.height) || current.rotation !== (canonical.rotation+request.rotation)%360
    || !equal(current.cropBox,canonical.cropBox) || request.rotation === 0 && current.pageFingerprint !== canonical.pageFingerprint) return fail("independent current view frame");
  if (expected.expectedProjectionProfileSha256 !== undefined && !sha(expected.expectedProjectionProfileSha256)
    || expected.expectedQualificationReceiptSha256 !== undefined && !sha(expected.expectedQualificationReceiptSha256)
    || expected.expectedDirectoryQualificationReceiptSha256 !== undefined && !sha(expected.expectedDirectoryQualificationReceiptSha256)) return fail("expected qualification receipt");
  if (manifest.schemaVersion === 'drawing-document-index.v2' && (Object.keys(manifest).length !== 6
    || Object.keys(manifest).some(key=>!['schemaVersion','header','coordinateFrame','summary','storage','quantityEligible'].includes(key))
    || manifest.storage.schemaVersion !== 'drawing-document-clip-pool-storage.v2' || request.searchMode !== undefined)) return fail('pooled storage cannot inherit a legacy directory');
  const declaredDirectory=manifest.schemaVersion==='drawing-document-index.v1'?manifest.nativeTextDirectory:undefined;
  const directory=declaredDirectory===undefined?undefined:readDrawingDocumentTextDirectoryDescriptor(declaredDirectory,summary,expected.expectedDirectoryQualificationReceiptSha256);
  const fast=request.searchMode===DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE;
  if(fast&&!directory)return fail("missing qualified producer directory");

  const result = object(value,["ok","kind","operation","projectId","source","page","textMatches","artifacts","quantityEligible","requiresHumanReview","guidance"]);
  const resultSource = object(result.source,["sourceScope","projectId","resourceId","fileId","fileName","sourceSha256","sizeBytes"]);
  const wrapper = object(result.page,[...frameKeys,"coordinateFrame"]), {coordinateFrame:wrappedFrame,...flatFrame} = wrapper;
  if (result.ok !== true || result.kind !== "drawing_document" || result.operation !== "search_matches" || result.projectId !== expected.projectId
    || !equal(resultSource,source) || !equal(frame(flatFrame),current) || !equal(frame(wrappedFrame),current)
    || !Array.isArray(result.artifacts) || result.artifacts.length !== 0 || result.quantityEligible !== false || result.requiresHumanReview !== true || !text(result.guidance,4096,0)) return fail("authorized result wrapper");
  byteBudget(result.textMatches,DRAWING_DOCUMENT_TEXT_MATCH_HOST_LIMITS.matchPageBytes);
  const p = object(result.textMatches,["schemaVersion","operation","binding","coordinateFrame","canonicalFrame","profile","qualification","matches","nextCursor","pageComplete","coverage","filters","sourceRangePolicy","quantityEligible","requiresHumanReview","mode","directory"]);
  const binding = object(p.binding,["sourceSha256","pageNumber","parserProfile","pageFingerprint","indexResultId","indexResultSha256","indexManifestSha256"]);
  const wantedBinding = {sourceSha256:source.sourceSha256,pageNumber:request.pageNumber,parserProfile:manifest.header.parserProfile,
    pageFingerprint:canonical.pageFingerprint,indexResultId:seal.resultId,indexResultSha256:seal.sha256,indexManifestSha256:expected.indexManifestSha256};
  if (p.schemaVersion !== (fast?DRAWING_DOCUMENT_TEXT_DIRECTORY_MATCH_SCHEMA:"drawing-document-text-matches.v1") || p.operation !== "search_matches" || !equal(binding,wantedBinding)
    || !equal(frame(p.canonicalFrame),canonical) || !equal(frame(p.coordinateFrame),current) || p.quantityEligible !== false || p.requiresHumanReview !== true
    || p.sourceRangePolicy !== "record-local and complete-span decoded-native UTF-16; not PDF operator/byte/CID/GID offsets") return fail("source binding or evidence boundary");
  if(fast){if(p.mode!==DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE)return fail("explicit directory mode");readDrawingDocumentTextDirectoryEvidence(p.directory,directory!);}
  else if(Object.hasOwn(p,'mode')||Object.hasOwn(p,'directory'))return fail("legacy result cannot carry fast-mode evidence");
  const profile = object(p.profile,["schemaVersion","normalization","casing","unicodeVersion","icuVersion","joinPolicy","contributionPolicy","geometryPolicy","sha256"]),
    qualification = object(p.qualification,["parserProfile","receiptSha256","scope"]);
  if (profile.schemaVersion !== "native-text-contribution-projection.v1" || profile.normalization !== "NFKC" || profile.casing !== "toLocaleLowerCase(en-US)"
    || !sha(profile.sha256) || !text(profile.unicodeVersion,64) || !text(profile.icuVersion,64)
    || [profile.joinPolicy,profile.contributionPolicy,profile.geometryPolicy].some(v => !text(v,512))
    || qualification.parserProfile !== manifest.header.parserProfile || !sha(qualification.receiptSha256) || !text(qualification.scope,2048)
    || expected.expectedProjectionProfileSha256 !== undefined && profile.sha256 !== expected.expectedProjectionProfileSha256
    || expected.expectedQualificationReceiptSha256 !== undefined && qualification.receiptSha256 !== expected.expectedQualificationReceiptSha256) return fail("native profile or qualification receipt");
  const filters = object(p.filters,["text","normalizedText","rotation","bounds","layer","limit","scanRecords","searchMode"]);
  if (filters.text !== request.text || !scalarText(filters.normalizedText,2048) || filters.rotation !== request.rotation
    || filters.limit !== request.limit || filters.scanRecords !== request.scanRecords || !equal(filters.bounds,request.bounds) || filters.layer !== request.layer) return fail("retained request filters");
  if(fast?filters.searchMode!==DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE:Object.hasOwn(filters,'searchMode'))return fail("retained search mode");
  const c = object(p.coverage,["indexComplete","nativeTextComplete","scanStartOrdinal","nextScanOrdinal","scannedRecords","scannedLines","readChunks","decodedBytes","totalRecordCount","stopReason","readingOrder","semanticCoverage","directorySkippedRecords"]);
  if(fast?(!integer(c.directorySkippedRecords,summary.recordCount-summary.textCount)||!integer(c.scannedRecords,summary.textCount)
    ||Number(c.directorySkippedRecords)>Number(c.nextScanOrdinal)-Number(c.scanStartOrdinal)
    ||Number(c.nextScanOrdinal)-Number(c.scanStartOrdinal)>Number(c.scannedRecords)+Number(c.directorySkippedRecords)
    ||!request.cursor&&p.pageComplete===true&&(c.scannedRecords!==summary.textCount||c.directorySkippedRecords!==summary.recordCount-summary.textCount))
    :Object.hasOwn(c,'directorySkippedRecords'))return fail("production-time non-text coverage accounting");
  if (c.indexComplete !== true || c.nativeTextComplete !== true || c.totalRecordCount !== summary.recordCount
    || c.readingOrder !== "native-line-order-only" || c.semanticCoverage !== "unavailable" || !integer(c.scanStartOrdinal,summary.recordCount)
    || !integer(c.nextScanOrdinal,summary.recordCount) || c.scanStartOrdinal > c.nextScanOrdinal
    || !integer(c.scannedRecords,request.scanRecords+511) || !integer(c.scannedLines,c.scannedRecords) || !integer(c.readChunks,64) || !integer(c.decodedBytes,8*1024*1024)
    || !["index_end","match_window","response_window","scan_window","read_window","deadline"].includes(String(c.stopReason))
    || typeof p.pageComplete !== "boolean" || p.pageComplete !== (p.nextCursor === null) || p.pageComplete !== (c.stopReason === "index_end")
    || p.nextCursor !== null && (!text(p.nextCursor,2048) || p.nextCursor === request.cursor)
    || p.pageComplete && c.nextScanOrdinal !== summary.recordCount || !p.pageComplete && c.nextScanOrdinal >= summary.recordCount
    || !Array.isArray(p.matches) || p.matches.length > request.limit || p.matches.length > 128
    || !p.pageComplete && p.matches.length === 0 && c.scanStartOrdinal === c.nextScanOrdinal) return fail("scan progress or footer");
  const ids = new Set<string>();let previous: {line: number[];lineSha: string;ordinal: number;start: number} | undefined;
  for (const value of p.matches) {
    const m = object(value,["id","matchOrdinal","normalizedUtf16Start","normalizedUtf16End","normalizedText","lineKey","lineSourceValueSha256","sourceRanges","sourceDecodedText","partialNativeCharacter","partialGlyph","syntheticGlyphPresent","geometry","quantityEligible","requiresHumanReview"]);
    if (!matchId(m.id) || ids.has(m.id) || !integer(m.matchOrdinal,65536) || !integer(m.normalizedUtf16Start,131072) || !integer(m.normalizedUtf16End,131072,1)
      || m.normalizedUtf16End-m.normalizedUtf16Start !== String(filters.normalizedText).length || m.normalizedText !== filters.normalizedText
      || !Array.isArray(m.lineKey) || m.lineKey.length !== 3 || !integer(m.lineKey[0]) || !integer(m.lineKey[1]) || ![0,1].includes(m.lineKey[2])
      || !sha(m.lineSourceValueSha256) || m.quantityEligible !== false || m.requiresHumanReview !== true
      || [m.partialNativeCharacter,m.partialGlyph,m.syntheticGlyphPresent].some(v => typeof v !== "boolean") || m.partialGlyph !== m.partialNativeCharacter
      || !Array.isArray(m.sourceRanges) || m.sourceRanges.length < 1 || m.sourceRanges.length > 512 || !Array.isArray(m.sourceDecodedText) || m.sourceDecodedText.length !== m.sourceRanges.length) return fail("native match or UTF16 range");
    ids.add(m.id);const line = m.lineKey as number[];
    if (previous) {const order=line[0]!-previous.line[0]! || line[1]!-previous.line[1]!;
      if (order < 0 || order === 0 && (line[2] !== previous.line[2] || m.lineSourceValueSha256 !== previous.lineSha || m.matchOrdinal <= previous.ordinal || m.normalizedUtf16Start <= previous.start)) return fail("native line order");}
    previous={line,lineSha:m.lineSourceValueSha256,ordinal:m.matchOrdinal,start:m.normalizedUtf16Start};
    const sourceRecords = new Map<string,{ordinal:number;span:number;part:number;delta:number;scalars:number}>();
    let prior: {id:string;ordinal:number;span:number;part:number;end:number} | undefined;
    for (const [n,value] of m.sourceRanges.entries()) {
      const r=object(value,["recordId","ordinal","spanNumber","partNumber","recordUtf16Start","recordUtf16End","spanUtf16Start","spanUtf16End"]), decoded=m.sourceDecodedText[n];
      if (!nativeId(r.recordId) || !integer(r.ordinal,summary.recordCount-1) || !integer(r.spanNumber) || !integer(r.partNumber)
        || !integer(r.recordUtf16Start,256) || !integer(r.recordUtf16End,256,1) || r.recordUtf16Start >= r.recordUtf16End
        || !integer(r.spanUtf16Start,16384) || !integer(r.spanUtf16End,16384,1) || r.spanUtf16Start >= r.spanUtf16End
        || r.recordUtf16End-r.recordUtf16Start !== r.spanUtf16End-r.spanUtf16Start || !scalarText(decoded,16384) || decoded.length !== r.recordUtf16End-r.recordUtf16Start) return fail("decoded scalar or source range");
      const delta=r.spanUtf16Start-r.recordUtf16Start;
      if (delta < r.partNumber*128 || delta > r.partNumber*256 || prior && (r.ordinal < prior.ordinal
        || r.ordinal === prior.ordinal && (r.recordId !== prior.id || r.recordUtf16Start <= prior.end)
        || r.ordinal > prior.ordinal && (r.spanNumber < prior.span || r.spanNumber === prior.span && r.partNumber <= prior.part))) return fail("source part or disjoint order");
      const old=sourceRecords.get(r.recordId);
      if (old && (old.ordinal !== r.ordinal || old.span !== r.spanNumber || old.part !== r.partNumber || old.delta !== delta)) return fail("source record coherence");
      sourceRecords.set(r.recordId,{ordinal:r.ordinal,span:r.spanNumber,part:r.partNumber,delta,scalars:(old?.scalars??0)+[...decoded].length});
      prior={id:r.recordId,ordinal:r.ordinal,span:r.spanNumber,part:r.partNumber,end:r.recordUtf16End};
    }
    if (sourceRecords.size > summary.textCount || [...sourceRecords.values()].reduce((sum,row)=>sum+row.scalars,0) > summary.textCharacters) return fail("native text footer accounting");
    const g=object(m.geometry,["kind","bounds","canonicalBounds","glyphBounds","coordinateSpace","quadStatus","quadEvidence","visibility","clipAssociation","inkOutline"]);
    if (g.kind !== "native_glyph_axis_aligned_bounds" || g.coordinateSpace !== "view" || g.quadStatus !== "not_present_in_frozen_index"
      || !Array.isArray(g.quadEvidence) || g.quadEvidence.length || g.visibility !== "unknown" || g.clipAssociation !== "unavailable" || g.inkOutline !== "unavailable"
      || !Array.isArray(g.glyphBounds) || g.glyphBounds.length < 1 || g.glyphBounds.length > 4096) return fail("bbox evidence policy");
    const viewBounds=bounds(g.bounds),canonicalBounds=bounds(g.canonicalBounds),glyphCounts=new Map<string,number>(),glyphKeys=new Set<string>(),allBounds:DrawingDocumentBounds[]=[];
    let lastGlyph:{ordinal:number;index:number}|undefined,synthetic=false;
    for (const value of g.glyphBounds) {
      const glyph=object(value,["recordId","glyphIndex","bounds","synthetic"]);
      if (!nativeId(glyph.recordId) || !integer(glyph.glyphIndex,127) || typeof glyph.synthetic !== "boolean") return fail("native glyph");
      const row=sourceRecords.get(glyph.recordId),key=glyph.recordId+":"+glyph.glyphIndex;
      if (!row || glyphKeys.has(key) || lastGlyph && (row.ordinal < lastGlyph.ordinal || row.ordinal === lastGlyph.ordinal && glyph.glyphIndex <= lastGlyph.index)) return fail("glyph source membership");
      glyphKeys.add(key);glyphCounts.set(glyph.recordId,(glyphCounts.get(glyph.recordId)??0)+1);allBounds.push(bounds(glyph.bounds));synthetic ||= glyph.synthetic;lastGlyph={ordinal:row.ordinal,index:glyph.glyphIndex};
    }
    const union:DrawingDocumentBounds=[Math.min(...allBounds.map(b=>b[0])),Math.min(...allBounds.map(b=>b[1])),Math.max(...allBounds.map(b=>b[2])),Math.max(...allBounds.map(b=>b[3]))];
    const points=[[canonicalBounds[0],canonicalBounds[1]],[canonicalBounds[0],canonicalBounds[3]],[canonicalBounds[2],canonicalBounds[1]],[canonicalBounds[2],canonicalBounds[3]]].map(([x,y]) => request.rotation === 90 ? [y!,canonical.width-x!] : request.rotation === 180 ? [canonical.width-x!,canonical.height-y!] : request.rotation === 270 ? [canonical.height-y!,x!] : [x!,y!]);
    const transformed:DrawingDocumentBounds=[Math.min(...points.map(p=>p[0]!)),Math.min(...points.map(p=>p[1]!)),Math.max(...points.map(p=>p[0]!)),Math.max(...points.map(p=>p[1]!))];
    if ([...sourceRecords].some(([id,row]) => glyphCounts.get(id) !== row.scalars) || synthetic !== m.syntheticGlyphPresent || !sameBounds(union,viewBounds) || !sameBounds(transformed,viewBounds)
      || request.bounds && (viewBounds[0]>request.bounds[2] || viewBounds[2]<request.bounds[0] || viewBounds[1]>request.bounds[3] || viewBounds[3]<request.bounds[1])) return fail("glyph, canonical/view bbox or ROI coherence");
  }
  // Copy before freezing: no result/source/manifest object supplied by the caller is mutated.
  return freeze(JSON.parse(JSON.stringify(value)) as DrawingDocumentTextMatchToolResult);
}

/** Focus is read from a validated result, never from an iframe-provided bbox or witness. */
export function drawingDocumentTextMatchById(result: Readonly<DrawingDocumentTextMatchToolResult>, id: string): DrawingDocumentTextMatchPage["matches"][number] | null {
  return matchId(id) ? result.textMatches.matches.find(match => match.id === id) ?? null : null;
}

import type {DrawingDocumentTextMatchProfile,DrawingDocumentTextSourceRange,DrawingDocumentTextGlyphBounds,DrawingDocumentTextMatch,DrawingDocumentTextMatchBinding,DrawingDocumentTextMatchPage,DrawingDocumentTextMatchToolResult} from "#shared/applications";
export type {DrawingDocumentTextMatchProfile,DrawingDocumentTextSourceRange,DrawingDocumentTextGlyphBounds,DrawingDocumentTextMatch,DrawingDocumentTextMatchBinding,DrawingDocumentTextMatchPage,DrawingDocumentTextMatchToolResult} from "#shared/applications";
import {z} from "zod";
import {createHash} from "node:crypto";
import type {CadReviewCoordinateFrame, DrawingDocumentBounds, DrawingDocumentTextRecord,DrawingDocumentIndexSummary} from "#shared/applications";
import {pdfBoundsSchema,pdfCanonicalFrameSchema} from "./platform_core_runtime_drawing_document_index_contract.js";
import {pdfIndexFrame} from "./platform_core_runtime_drawing_document_index_storage.js";
import {drawingDocumentViewAffine} from "./platform_core_runtime_drawing_document_index_query.js";

import {PDF_NATIVE_TEXT_DIRECTORY_MODE,PDF_NATIVE_TEXT_DIRECTORY_MATCH_SCHEMA,PDF_NATIVE_TEXT_DIRECTORY_SCHEMA,validateDrawingDocumentNativeTextDirectoryDescriptor,type DrawingDocumentTextDirectoryProducerQualification} from "./platform_core_runtime_drawing_document_text_directory.js";
import type {DrawingDocumentIndexManifest} from "#shared/applications";
export const PDF_TEXT_MATCH_SCHEMA="drawing-document-text-matches.v1" as const;
export const PDF_TEXT_MATCH_LIMITS=Object.freeze({lineRecords:512,lineGlyphs:4096,lineUtf16:16384,lineBytes:1024*1024,
  decomposedCodePoints:65536,normalizedLineUtf16:131072,matchSourceRanges:512,queryUtf16:256,normalizedQueryUtf16:2048,matches:128,responseBytes:128*1024,
  scanRecords:8192,readChunks:64,decodedBytes:8*1024*1024,timeoutMs:15000,originBytes:512*1024,cursorBytes:2048});
const sha=z.string().regex(/^[a-f0-9]{64}$/u);
export const drawingDocumentTextMatchRequestSchema=z.object({operation:z.literal("search_matches"),
  fileId:z.string().min(1).max(200),sourceResourceId:z.string().min(1).max(200).optional(),expectedSourceSha256:sha,
  pageNumber:z.number().int().min(1).max(500).default(1),indexResultId:z.string().uuid(),indexResultSha256:sha,
  expectedPageFingerprint:sha.optional(),text:z.string().min(1).max(PDF_TEXT_MATCH_LIMITS.queryUtf16),
  rotation:z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)]).default(0),
  bounds:pdfBoundsSchema.optional(),layer:z.string().max(512).optional(),
  limit:z.number().int().min(1).max(PDF_TEXT_MATCH_LIMITS.matches).default(64),
  scanRecords:z.number().int().min(1).max(PDF_TEXT_MATCH_LIMITS.scanRecords).default(2048),
  cursor:z.string().min(1).max(PDF_TEXT_MATCH_LIMITS.cursorBytes).optional(),searchMode:z.literal(PDF_NATIVE_TEXT_DIRECTORY_MODE).optional()}).strict();
export type DrawingDocumentTextMatchRequest=z.infer<typeof drawingDocumentTextMatchRequestSchema>;

const requestFields=new Set(Object.keys(drawingDocumentTextMatchRequestSchema.shape));
const authorityFields=new Set(["records","witness","nativeLine","glyphs","provider","qualification","profileQualifications",
  "nativeTextDirectory","directory","textDirectoryProducerQualifications","producerQualifications","producerProfile","qualificationReceiptSha256",
  "providerAuthority","sourceData","blobRef","manifest","manifestBytes","chunks","points","quads","geometry","approved",
  "path","url","manifestUrl","enginePath","nativeSourceBytes","applicationAuthority","cursorKey","clock","now","signal"]);
/** Runtime authorization metadata is injected outside this DTO; it never authorizes caller records. */
export function parseDrawingDocumentTextMatchRequest(value:Record<string,unknown>):DrawingDocumentTextMatchRequest {
  if([...authorityFields].some(key=>value[key]!==undefined))throw new DrawingDocumentTextMatchError("invalid_request","Native matches accept source/index references, not caller records, geometry or provider authority.");
  try {
    const request=drawingDocumentTextMatchRequestSchema.parse(Object.fromEntries(Object.entries(value).filter(([key])=>requestFields.has(key))));
    if(Buffer.byteLength(JSON.stringify(request))>8192)throw new Error("Request metadata budget exceeded");
    return request;
  }
  catch {throw new DrawingDocumentTextMatchError("invalid_request","The bounded native text-match request is invalid.");}
}
export class DrawingDocumentTextMatchError extends Error {
  constructor(readonly code:string,message:string){super(message);this.name="DrawingDocumentTextMatchError";}
}

/** Only a server registry supplies this compatibility receipt, never request JSON. */
export interface DrawingDocumentTextProfileQualification {
  parserProfile:string;parserVersion:string;qualificationReceiptSha256:string;
  indexSchema:"drawing-document-index.v1";textFlags:195;sort:false;glyphsPerPart:128;
  textOrder:"native-rawdict-line-span-part-order";coordinatePolicy:"original-page-rotation-y-up-round6";
  scope:string;
}






export interface DrawingDocumentCompleteNativeTextLine {
  records:DrawingDocumentTextRecord[];lineKey:[number,number,number];startOrdinal:number;nextOrdinal:number;
  valueSha256:string;glyphCount:number;utf16Count:number;
}

export interface DrawingDocumentTextCursorPosition {recordOrdinal:number;matchOrdinal:number;lineValueSha256?:string;
  prefix:{textRecords:number;textCodePoints:number;otherRecords:number}}

const count=z.number().int().min(0).max(10_000_000);
const decoded=z.string().refine(value=>[...value].every(cp=>cp.length!==1||cp.charCodeAt(0)<0xd800||cp.charCodeAt(0)>0xdfff),"Decoded Unicode must contain complete scalars.");
export const drawingDocumentTextMatchFrameSchema=pdfCanonicalFrameSchema.extend({pageFingerprint:sha}).strict();
export const drawingDocumentTextMatchBindingSchema=z.object({sourceSha256:sha,pageNumber:z.number().int().min(1).max(500),
  parserProfile:z.string().min(1).max(256),pageFingerprint:sha,indexResultId:z.string().uuid(),indexResultSha256:sha,indexManifestSha256:sha}).strict();
export const drawingDocumentTextMatchProfileSchema=z.object({schemaVersion:z.literal("native-text-contribution-projection.v1"),normalization:z.literal("NFKC"),
  casing:z.literal("toLocaleLowerCase(en-US)"),unicodeVersion:z.string().min(1).max(64),icuVersion:z.string().min(1).max(64),
  joinPolicy:z.string().min(1).max(512),contributionPolicy:z.string().min(1).max(512),geometryPolicy:z.string().min(1).max(512),sha256:sha}).strict();
const sourceRangeSchema=z.object({recordId:z.string().regex(/^pdf-text:[a-f0-9]{64}$/u),ordinal:count,spanNumber:count,partNumber:count,
  recordUtf16Start:z.number().int().min(0).max(PDF_TEXT_MATCH_LIMITS.lineUtf16),recordUtf16End:z.number().int().min(1).max(PDF_TEXT_MATCH_LIMITS.lineUtf16),
  spanUtf16Start:z.number().int().min(0).max(PDF_TEXT_MATCH_LIMITS.lineUtf16),spanUtf16End:z.number().int().min(1).max(PDF_TEXT_MATCH_LIMITS.lineUtf16)}).strict();
const glyphBoundsSchema=z.object({recordId:z.string().regex(/^pdf-text:[a-f0-9]{64}$/u),glyphIndex:z.number().int().min(0).max(127),bounds:pdfBoundsSchema,synthetic:z.boolean()}).strict();
export const drawingDocumentTextMatchSchema=z.object({id:z.string().regex(/^pdf-text-match:[a-f0-9]{64}$/u),matchOrdinal:z.number().int().min(0).max(65536),
  normalizedUtf16Start:z.number().int().min(0).max(PDF_TEXT_MATCH_LIMITS.normalizedLineUtf16),normalizedUtf16End:z.number().int().min(1).max(PDF_TEXT_MATCH_LIMITS.normalizedLineUtf16),
  normalizedText:decoded.pipe(z.string().min(1).max(PDF_TEXT_MATCH_LIMITS.normalizedQueryUtf16)),lineKey:z.tuple([count,count,z.union([z.literal(0),z.literal(1)])]),
  lineSourceValueSha256:sha,sourceRanges:z.array(sourceRangeSchema).min(1).max(PDF_TEXT_MATCH_LIMITS.matchSourceRanges),
  sourceDecodedText:z.array(decoded.pipe(z.string().min(1).max(PDF_TEXT_MATCH_LIMITS.lineUtf16))).min(1).max(PDF_TEXT_MATCH_LIMITS.matchSourceRanges),
  partialNativeCharacter:z.boolean(),partialGlyph:z.boolean(),syntheticGlyphPresent:z.boolean(),
  geometry:z.object({kind:z.literal("native_glyph_axis_aligned_bounds"),bounds:pdfBoundsSchema,canonicalBounds:pdfBoundsSchema,
    glyphBounds:z.array(glyphBoundsSchema).min(1).max(PDF_TEXT_MATCH_LIMITS.lineGlyphs),coordinateSpace:z.literal("view"),
    quadStatus:z.literal("not_present_in_frozen_index"),quadEvidence:z.tuple([]),visibility:z.literal("unknown"),clipAssociation:z.literal("unavailable"),inkOutline:z.literal("unavailable")}).strict(),
  quantityEligible:z.literal(false),requiresHumanReview:z.literal(true)}).strict();
export const drawingDocumentTextMatchPageSchema=z.object({schemaVersion:z.literal(PDF_TEXT_MATCH_SCHEMA),operation:z.literal("search_matches"),
  binding:drawingDocumentTextMatchBindingSchema,coordinateFrame:drawingDocumentTextMatchFrameSchema,canonicalFrame:drawingDocumentTextMatchFrameSchema,
  profile:drawingDocumentTextMatchProfileSchema,qualification:z.object({parserProfile:z.string().min(1).max(256),receiptSha256:sha,scope:z.string().min(1).max(2048)}).strict(),
  matches:z.array(drawingDocumentTextMatchSchema).max(PDF_TEXT_MATCH_LIMITS.matches),nextCursor:z.string().min(1).max(PDF_TEXT_MATCH_LIMITS.cursorBytes).nullable(),pageComplete:z.boolean(),
  coverage:z.object({indexComplete:z.literal(true),nativeTextComplete:z.literal(true),scanStartOrdinal:count,nextScanOrdinal:count,
    scannedRecords:z.number().int().min(0).max(PDF_TEXT_MATCH_LIMITS.scanRecords+PDF_TEXT_MATCH_LIMITS.lineRecords-1),scannedLines:count,
    readChunks:z.number().int().min(0).max(PDF_TEXT_MATCH_LIMITS.readChunks),decodedBytes:z.number().int().min(0).max(PDF_TEXT_MATCH_LIMITS.decodedBytes),
    totalRecordCount:count,stopReason:z.enum(["index_end","match_window","response_window","scan_window","read_window","deadline"]),
    readingOrder:z.literal("native-line-order-only"),semanticCoverage:z.literal("unavailable")}).strict(),
  filters:z.object({text:decoded.pipe(z.string().min(1).max(PDF_TEXT_MATCH_LIMITS.queryUtf16)),normalizedText:decoded.pipe(z.string().min(1).max(PDF_TEXT_MATCH_LIMITS.normalizedQueryUtf16)),
    rotation:z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)]),bounds:pdfBoundsSchema.optional(),layer:z.string().max(512).optional(),
    limit:z.number().int().min(1).max(PDF_TEXT_MATCH_LIMITS.matches),scanRecords:z.number().int().min(1).max(PDF_TEXT_MATCH_LIMITS.scanRecords)}).strict(),
  sourceRangePolicy:z.literal("record-local and complete-span decoded-native UTF-16; not PDF operator/byte/CID/GID offsets"),
  quantityEligible:z.literal(false),requiresHumanReview:z.literal(true)}).strict();
export const drawingDocumentDirectoryTextMatchPageSchema=drawingDocumentTextMatchPageSchema.extend({
  schemaVersion:z.literal(PDF_NATIVE_TEXT_DIRECTORY_MATCH_SCHEMA),mode:z.literal(PDF_NATIVE_TEXT_DIRECTORY_MODE),
  directory:z.object({schemaVersion:z.literal(PDF_NATIVE_TEXT_DIRECTORY_SCHEMA),sha256:sha,producerProfile:z.string().min(1).max(256),qualificationReceiptSha256:sha,verification:z.literal("producer-sealed-complete-lines"),nonTextIntegrity:z.literal("verified-at-index-production")}).strict(),
  coverage:drawingDocumentTextMatchPageSchema.shape.coverage.extend({directorySkippedRecords:count}).strict(),
  filters:drawingDocumentTextMatchPageSchema.shape.filters.extend({searchMode:z.literal(PDF_NATIVE_TEXT_DIRECTORY_MODE)}).strict()}).strict();
export const drawingDocumentAnyTextMatchPageSchema=z.union([drawingDocumentTextMatchPageSchema,drawingDocumentDirectoryTextMatchPageSchema]);
const resultSourceSchema=z.object({sourceScope:z.literal("project_file"),projectId:z.string().min(1).max(200),resourceId:z.string().min(1).max(200),
  fileId:z.string().min(1).max(200),fileName:z.string().min(1).max(1024),sourceSha256:sha,sizeBytes:z.number().int().min(1).max(32*1024*1024)}).strict();
export const drawingDocumentTextMatchToolResultSchema=z.object({ok:z.literal(true),kind:z.literal("drawing_document"),operation:z.literal("search_matches"),
  projectId:z.string().min(1).max(200),source:resultSourceSchema,page:drawingDocumentTextMatchFrameSchema.extend({coordinateFrame:drawingDocumentTextMatchFrameSchema}).strict(),
  textMatches:drawingDocumentAnyTextMatchPageSchema,artifacts:z.tuple([]),quantityEligible:z.literal(false),requiresHumanReview:z.literal(true),guidance:z.string().max(4096)}).strict();

/** Every field here is supplied by independent server-origin/manifest authorization, never caller JSON or the result being checked. */
export interface DrawingDocumentTextMatchOutputExpectation {
  manifest?:DrawingDocumentIndexManifest;originDirectoryDescriptor?:unknown;textDirectoryProducerQualifications?:readonly DrawingDocumentTextDirectoryProducerQualification[];
  request:DrawingDocumentTextMatchRequest;binding:DrawingDocumentTextMatchBinding;canonicalFrame:CadReviewCoordinateFrame;
  summary:DrawingDocumentIndexSummary;profileQualifications:readonly DrawingDocumentTextProfileQualification[];projectionProfile:DrawingDocumentTextMatchProfile;
}
function valueEqual(a:unknown,b:unknown):boolean {
  if(a===b)return true;if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>valueEqual(v,b[i]));
  if(!a||!b||typeof a!=="object"||typeof b!=="object"||Array.isArray(a)||Array.isArray(b))return false;
  const entries=Object.entries(a),right=b as Record<string,unknown>;return entries.length===Object.keys(b).length&&entries.every(([key,v])=>Object.hasOwn(right,key)&&valueEqual(v,right[key]));
}
const digestJson=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
function mapBounds(bounds:DrawingDocumentBounds,affine:ReturnType<typeof drawingDocumentViewAffine>):DrawingDocumentBounds {
  const pairs=[[bounds[0],bounds[1]],[bounds[0],bounds[3]],[bounds[2],bounds[1]],[bounds[2],bounds[3]]].map(([x,y])=>[affine[0]*x!+affine[2]*y!+affine[4],affine[1]*x!+affine[3]*y!+affine[5]]);
  return [Math.min(...pairs.map(p=>p[0]!)),Math.min(...pairs.map(p=>p[1]!)),Math.max(...pairs.map(p=>p[0]!)),Math.max(...pairs.map(p=>p[1]!))];
}
const sameBounds=(a:DrawingDocumentBounds,b:DrawingDocumentBounds)=>a.every((value,i)=>Math.abs(value-b[i]!)<=1e-6);
const unionBounds=(values:DrawingDocumentBounds[]):DrawingDocumentBounds=>[Math.min(...values.map(v=>v[0])),Math.min(...values.map(v=>v[1])),Math.max(...values.map(v=>v[2])),Math.max(...values.map(v=>v[3]))];

/** Structural/coherence validation only. A match line hash/bbox is not a replacement for scoped origin and manifest authorization. */
export function validateDrawingDocumentTextMatchPage(value:unknown,expected:DrawingDocumentTextMatchOutputExpectation):DrawingDocumentTextMatchPage {
  try {
    if(Buffer.byteLength(JSON.stringify(value))>PDF_TEXT_MATCH_LIMITS.responseBytes)throw new Error("Page budget");
    const page=drawingDocumentAnyTextMatchPageSchema.parse(value),request=drawingDocumentTextMatchRequestSchema.parse(expected.request),summary=expected.summary;
    if(!summary.complete||!summary.textComplete||summary.recordCount!==summary.segmentCount+summary.clipCount+summary.contextCount+summary.textCount+summary.imageCount
      ||!valueEqual(page.binding,expected.binding)||!valueEqual(page.canonicalFrame,expected.canonicalFrame))throw new Error("Independent sealed source mismatch");
    if(request.fileId.length===0||request.expectedSourceSha256!==page.binding.sourceSha256||request.pageNumber!==page.binding.pageNumber
      ||request.indexResultId!==page.binding.indexResultId||request.indexResultSha256!==page.binding.indexResultSha256
      ||request.expectedPageFingerprint!==undefined&&request.expectedPageFingerprint!==page.binding.pageFingerprint)throw new Error("Request binding");
    if(expected.manifest?.nativeTextDirectory!==undefined||expected.originDirectoryDescriptor!==undefined)
      validateDrawingDocumentNativeTextDirectoryDescriptor(expected.manifest!,expected.originDirectoryDescriptor,expected.textDirectoryProducerQualifications??[]);
    if(request.searchMode===PDF_NATIVE_TEXT_DIRECTORY_MODE){
      if(page.schemaVersion!==PDF_NATIVE_TEXT_DIRECTORY_MATCH_SCHEMA||page.mode!==request.searchMode||!expected.manifest)throw new Error("Explicit fast mode");
      const {descriptor}=validateDrawingDocumentNativeTextDirectoryDescriptor(expected.manifest,expected.originDirectoryDescriptor,expected.textDirectoryProducerQualifications??[]);
      if(!valueEqual(page.directory,{schemaVersion:PDF_NATIVE_TEXT_DIRECTORY_SCHEMA,sha256:descriptor.payload.sha256,producerProfile:descriptor.producerProfile,qualificationReceiptSha256:descriptor.qualificationReceiptSha256,verification:"producer-sealed-complete-lines",nonTextIntegrity:"verified-at-index-production"}))throw new Error("Independent producer directory");
    }else if(page.schemaVersion!==PDF_TEXT_MATCH_SCHEMA)throw new Error("Legacy mode schema");
    const {pageFingerprint:_fp,...rawFrame}=page.canonicalFrame;
    if(!valueEqual(pdfIndexFrame(page.binding.sourceSha256,rawFrame),page.canonicalFrame)||page.binding.pageFingerprint!==page.canonicalFrame.pageFingerprint)throw new Error("Canonical fingerprint");
    const swaps=request.rotation===90||request.rotation===270,viewFrame=pdfIndexFrame(page.binding.sourceSha256,{...rawFrame,
      width:swaps?rawFrame.height:rawFrame.width,height:swaps?rawFrame.width:rawFrame.height,rotation:((rawFrame.rotation+request.rotation)%360) as 0|90|180|270});
    if(!valueEqual(viewFrame,page.coordinateFrame))throw new Error("View frame");
    const qualification=expected.profileQualifications.find(p=>p.parserProfile===page.binding.parserProfile);
    if(!qualification||qualification.textFlags!==195||qualification.sort!==false||qualification.glyphsPerPart!==128
      ||!valueEqual(page.qualification,{parserProfile:qualification.parserProfile,receiptSha256:qualification.qualificationReceiptSha256,scope:qualification.scope}))throw new Error("Native profile");
    const {sha256:profileSha,...profileBase}=page.profile;
    const canonicalProfile={schemaVersion:profileBase.schemaVersion,normalization:profileBase.normalization,casing:profileBase.casing,
      unicodeVersion:profileBase.unicodeVersion,icuVersion:profileBase.icuVersion,joinPolicy:profileBase.joinPolicy,contributionPolicy:profileBase.contributionPolicy,geometryPolicy:profileBase.geometryPolicy};
    if(!valueEqual(page.profile,expected.projectionProfile)||digestJson(canonicalProfile)!==profileSha)throw new Error("Projection profile");
    // The server validator uses the explicitly registered Node profile. Browser ICU must not be used for this check.
    if(page.profile.unicodeVersion!==process.versions.unicode||page.profile.icuVersion!==process.versions.icu)throw new Error("Normalization runtime not registered");
    const filters={text:request.text,normalizedText:request.text.normalize("NFKC").toLocaleLowerCase("en-US"),rotation:request.rotation,
      ...(request.bounds?{bounds:request.bounds}:{}),...(request.layer!==undefined?{layer:request.layer}:{}),limit:request.limit,scanRecords:request.scanRecords,...(request.searchMode?{searchMode:request.searchMode}:{})};
    if(!valueEqual(filters,page.filters)||page.matches.length>request.limit)throw new Error("Filters/defaults");
    const c=page.coverage;
    if(c.totalRecordCount!==summary.recordCount||c.scanStartOrdinal>c.nextScanOrdinal||c.nextScanOrdinal>summary.recordCount
      ||c.scannedRecords>request.scanRecords+PDF_TEXT_MATCH_LIMITS.lineRecords-1||c.scannedLines>c.scannedRecords
      ||page.pageComplete!==(page.nextCursor===null)||page.pageComplete!==(c.stopReason==="index_end")
      ||page.pageComplete&&c.nextScanOrdinal!==summary.recordCount||!page.pageComplete&&c.nextScanOrdinal>=summary.recordCount
      ||!page.pageComplete&&!page.matches.length&&c.scanStartOrdinal===c.nextScanOrdinal)throw new Error("Safe scan progress/footer");
    if(page.schemaVersion===PDF_NATIVE_TEXT_DIRECTORY_MATCH_SCHEMA){
      const skipped=page.coverage.directorySkippedRecords,delta=c.nextScanOrdinal-c.scanStartOrdinal;
      if(skipped>summary.recordCount-summary.textCount||skipped>delta||delta>c.scannedRecords+skipped||c.scannedRecords>summary.textCount
        ||request.cursor===undefined&&(c.scanStartOrdinal!==0||page.pageComplete&&(c.scannedRecords!==summary.textCount||skipped!==summary.recordCount-summary.textCount)))throw new Error("Directory coverage");
    }
    const affine=drawingDocumentViewAffine(page.canonicalFrame,request.rotation),seen=new Set<string>();let previous:DrawingDocumentTextMatch|undefined;
    for(const match of page.matches){
      if(seen.has(match.id)||match.normalizedText!==filters.normalizedText||match.normalizedUtf16End-match.normalizedUtf16Start!==match.normalizedText.length
        ||match.sourceRanges.length!==match.sourceDecodedText.length||match.partialGlyph!==match.partialNativeCharacter)throw new Error("Exact match policy");
      seen.add(match.id);
      if(previous){const order=match.lineKey[0]-previous.lineKey[0]||match.lineKey[1]-previous.lineKey[1];
        if(order<0||order===0&&(match.lineKey[2]!==previous.lineKey[2]||match.lineSourceValueSha256!==previous.lineSourceValueSha256
          ||match.matchOrdinal<=previous.matchOrdinal||match.normalizedUtf16Start<=previous.normalizedUtf16Start))throw new Error("Match order/line witness");}
      const recordMap=new Map<string,{ordinal:number;span:number;part:number;delta:number;scalars:number}>();let prior:DrawingDocumentTextSourceRange|undefined;
      for(const [i,range]of match.sourceRanges.entries()){
        const text=match.sourceDecodedText[i]!,width=range.recordUtf16End-range.recordUtf16Start,delta=range.spanUtf16Start-range.recordUtf16Start;
        const nativeId="pdf-text:"+digestJson(["drawing-document-index.v1",page.binding.sourceSha256,page.binding.pageNumber,page.binding.parserProfile,
          "text",match.lineKey[0],match.lineKey[1],range.spanNumber,range.partNumber]);
        if(range.recordId!==nativeId||range.ordinal>=summary.recordCount||width<=0||range.spanUtf16End-range.spanUtf16Start!==width||text.length!==width
          ||range.recordUtf16End>256||delta<range.partNumber*128||delta>range.partNumber*256)throw new Error("Native record/range identity");
        if(prior&&(range.ordinal<prior.ordinal||range.ordinal===prior.ordinal&&(range.recordId!==prior.recordId||range.recordUtf16Start<=prior.recordUtf16End)
          ||range.ordinal>prior.ordinal&&(range.spanNumber<prior.spanNumber||range.spanNumber===prior.spanNumber&&range.partNumber<=prior.partNumber)))throw new Error("Disjoint source order");
        const record=recordMap.get(range.recordId);
        if(record&&(record.ordinal!==range.ordinal||record.span!==range.spanNumber||record.part!==range.partNumber||record.delta!==delta))throw new Error("Source range coherence");
        if(record)record.scalars+=[...text].length;else recordMap.set(range.recordId,{ordinal:range.ordinal,span:range.spanNumber,part:range.partNumber,delta,scalars:[...text].length});
        prior=range;
      }
      const glyphCounts=new Map<string,number>(),glyphKeys=new Set<string>();let priorGlyph:DrawingDocumentTextGlyphBounds|undefined;
      for(const glyph of match.geometry.glyphBounds){const row=recordMap.get(glyph.recordId),key=`${glyph.recordId}:${glyph.glyphIndex}`;
        if(!row||glyphKeys.has(key))throw new Error("Glyph source membership");glyphKeys.add(key);glyphCounts.set(glyph.recordId,(glyphCounts.get(glyph.recordId)??0)+1);
        if(priorGlyph){const before=recordMap.get(priorGlyph.recordId)!;
          if(row.ordinal<before.ordinal||row.ordinal===before.ordinal&&glyph.glyphIndex<=priorGlyph.glyphIndex)throw new Error("Glyph source order");}
        priorGlyph=glyph;
      }
      if([...recordMap].some(([key,row])=>glyphCounts.get(key)!==row.scalars)
        ||match.syntheticGlyphPresent!==match.geometry.glyphBounds.some(g=>g.synthetic)
        ||!sameBounds(unionBounds(match.geometry.glyphBounds.map(g=>g.bounds)),match.geometry.bounds)
        ||!sameBounds(mapBounds(match.geometry.canonicalBounds,affine),match.geometry.bounds))throw new Error("Glyph/bbox/frame coherence");
      if(request.bounds&&!(match.geometry.bounds[0]<=request.bounds[2]&&match.geometry.bounds[2]>=request.bounds[0]
        &&match.geometry.bounds[1]<=request.bounds[3]&&match.geometry.bounds[3]>=request.bounds[1]))throw new Error("ROI filter");
      const identity={sourceSha256:page.binding.sourceSha256,pageNumber:page.binding.pageNumber,pageFingerprint:page.binding.pageFingerprint,
        parserProfile:page.binding.parserProfile,projectionProfileSha256:page.profile.sha256,lineKey:match.lineKey,normalizedQuery:filters.normalizedText,
        normalizedUtf16:[match.normalizedUtf16Start,match.normalizedUtf16End],ranges:match.sourceRanges};
      if(match.id!=="pdf-text-match:"+digestJson(identity))throw new Error("Stable match ID");previous=match;
    }
    return page as DrawingDocumentTextMatchPage;
  }catch{throw new DrawingDocumentTextMatchError("invalid_output","The bounded native match result does not match its independently authorized request, source/index/frame and evidence policy.");}
}
export function validateDrawingDocumentTextMatchToolResult(value:unknown,expected:DrawingDocumentTextMatchOutputExpectation&{
  source:DrawingDocumentTextMatchToolResult["source"]}):DrawingDocumentTextMatchToolResult {
  try {
    if(Buffer.byteLength(JSON.stringify(value))>PDF_TEXT_MATCH_LIMITS.responseBytes+8192)throw new Error("Result budget");
    const result=drawingDocumentTextMatchToolResultSchema.parse(value),page=validateDrawingDocumentTextMatchPage(result.textMatches,expected);
    if(!valueEqual(result.source,expected.source)||result.projectId!==expected.source.projectId||result.source.sourceSha256!==page.binding.sourceSha256
      ||result.source.fileId!==expected.request.fileId||expected.request.sourceResourceId!==undefined&&expected.request.sourceResourceId!==result.source.resourceId
      ||!valueEqual(result.page.coordinateFrame,page.coordinateFrame)||!valueEqual(result.page,{...page.coordinateFrame,coordinateFrame:page.coordinateFrame}))throw new Error("Result source/page");
    return result as DrawingDocumentTextMatchToolResult;
  }catch{throw new DrawingDocumentTextMatchError("invalid_output","The native match result wrapper differs from the independently authorized source and frame.");}
}

import type {PlatformApplicationLaunchResponse} from "#shared/applications";
import type {CadReviewCoordinateFrame} from "#shared/applications";
import {DRAWING_DOCUMENT_INDEX_SCHEMA,DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA} from "#shared/applications";
import type {CadEvidencePreview} from "../../agent-studio/editor/CadAnnotationGeometry";
import type {FreeApplicationToolCapability} from "../runtime/freeApplicationToolCapabilities";
import {filterDrawingDocumentDerivedResult, assertDrawingDocumentComparisonStorageCapability,validateDrawingDocumentDerivedRequest} from "./freeApplicationDrawingDocumentDerived";
import {drawingDocumentTextMatchHostRequest, type DrawingDocumentTextMatchHostRequest} from "./freeApplicationDrawingDocumentTextMatches";
import {DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE,DRAWING_DOCUMENT_TEXT_DIRECTORY_MATCH_SCHEMA,readPdfNativeTextProfileQualifications,resolvePdfNativeTextProfileQualification,pdfNativeTextExtractionReceipt} from './freeApplicationDrawingDocumentTextDirectory';
import {validateDrawingDocumentVisualRequest,filterDrawingDocumentVisualResult} from "./freeApplicationDrawingDocumentVisual";
import {FreeApplicationOperationError} from "../bridge/freeApplicationErrors";
import {drawingDocumentComparisonCapacityFailure} from "./freeApplicationDrawingDocumentComparisonFailure";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const isSha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const isId = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 200;
const isUuid = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(value);
const FIXED_COMPARISON_FAILURES = new Set([
  "Fixed comparison density is too small for the native renderer.",
  "Fixed comparison density exceeds the aligned page's safe raster limit.",
  "Fixed comparison source sampling is too small for the native renderer."
]);
const sameFailureRequestValue = (actual: unknown, expected: unknown): boolean => {
  if (actual === expected) return true;
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length
    && Array.from({length: expected.length}, (_, index) => index).every(index => Object.hasOwn(actual, index) && Object.hasOwn(expected, index) && sameFailureRequestValue(actual[index], expected[index]));
  if (!actual || !expected || typeof actual !== "object" || typeof expected !== "object" || Array.isArray(actual)) return false;
  const values = actual as Record<string, unknown>;
  return Object.keys(values).length === Object.keys(expected).length && Object.entries(expected).every(([key, value]) => Object.hasOwn(values, key) && sameFailureRequestValue(values[key], value));
};
const sameFrame = (left: CadReviewCoordinateFrame, right: CadReviewCoordinateFrame): boolean =>
  left.coordinateSystem === right.coordinateSystem && left.pageNumber === right.pageNumber && left.pageFingerprint === right.pageFingerprint
  && left.width === right.width && left.height === right.height && left.rotation === right.rotation
  && left.cropBox.every((value, index) => value === right.cropBox[index]);

export function drawingDocumentCoordinateFrame(value: unknown): CadReviewCoordinateFrame {
  const frame = object(value);
  if (frame.coordinateSystem !== "page-points-y-up" || !Number.isSafeInteger(frame.pageNumber) || Number(frame.pageNumber) < 1 || Number(frame.pageNumber) > 500
    || !isSha(frame.pageFingerprint) || typeof frame.width !== "number" || !Number.isFinite(frame.width) || frame.width <= 0 || frame.width > 1_000_000
    || typeof frame.height !== "number" || !Number.isFinite(frame.height) || frame.height <= 0 || frame.height > 1_000_000
    || ![0,90,180,270].includes(Number(frame.rotation)) || typeof frame.rotation !== "number"
    || !Array.isArray(frame.cropBox) || frame.cropBox.length !== 4
    || frame.cropBox.some(n => typeof n !== "number" || !Number.isFinite(n) || Math.abs(n) > 1_000_000)
    || Number(frame.cropBox[0]) >= Number(frame.cropBox[2]) || Number(frame.cropBox[1]) >= Number(frame.cropBox[3])) {
    throw new Error("The document page has an invalid coordinate frame.");
  }
  return {coordinateSystem: "page-points-y-up", pageNumber: Number(frame.pageNumber), pageFingerprint: frame.pageFingerprint,
    width: frame.width, height: frame.height, rotation: frame.rotation as CadReviewCoordinateFrame["rotation"], cropBox: [...frame.cropBox] as CadReviewCoordinateFrame["cropBox"]};
}

export function assertDrawingDocumentSource(result: Record<string, unknown>, projectId: string, resourceIds: readonly string[]) {
  const source = object(result.source);
  if (result.ok !== true || result.kind !== "drawing_document" || source.sourceScope !== "project_file"
    || source.projectId !== projectId || !isId(source.resourceId) || !resourceIds.includes(source.resourceId)
    || !isId(source.fileId) || !isSha(source.sourceSha256) || typeof source.fileName !== "string" || source.fileName.length > 1000
    || !Number.isSafeInteger(source.sizeBytes) || Number(source.sizeBytes) < 1 || Number(source.sizeBytes) > 32 * 1024 * 1024) {
    throw new Error("The document is outside this application's authorized project files.");
  }
  return {projectId, resourceId: source.resourceId, fileId: source.fileId, fileName: source.fileName, sourceSha256: source.sourceSha256, sizeBytes: Number(source.sizeBytes)};
}

/** Optional document guard; the publication continues to determine which tools exist. */
export function createDrawingDocumentToolCapability(launch: PlatformApplicationLaunchResponse): FreeApplicationToolCapability {
  return {
    classifyFailure(input, result) {
      if(input.operation==="analyze"){
        let failure=object(result);
        if(Object.hasOwn(failure,"resultPreview")){
          const tool=object(failure.tool),call=object(failure.toolCall),calledInput=object(call.input),ref=object(failure.resultRef),preview=object(failure.resultPreview);
          if(failure.ok!==false||failure.compact!==true||tool.name!=="agent.inspect_drawing_document"||call.name!==tool.name||calledInput.operation!=="analyze"
            ||!Object.entries(input).every(([key,value])=>Object.hasOwn(calledInput,key)&&sameFailureRequestValue(calledInput[key],value))
            ||!isUuid(ref.resultId)||!isSha(ref.sha256)||failure.error!==preview.error)return undefined;
          failure=preview;
        }
        if(failure.ok===false&&failure.kind==="drawing_document"&&(failure.operation===undefined||failure.operation==="analyze")
          &&failure.capabilityStatus==="requires_capacity"&&failure.quantityEligible===false&&Array.isArray(failure.artifacts)&&failure.artifacts.length===0
          &&failure.hybrid===undefined&&typeof failure.error==="string"&&failure.error.length<=4096)
          return new FreeApplicationOperationError("REQUEST_INVALID","tool",413);
        return undefined;
      }
      if (input.operation === "compare") return drawingDocumentComparisonCapacityFailure(input, result, launch);
      const comparison = object(input.comparison), density = comparison.pixelsPerPagePoint;
      let failure = object(result);
      if (input.operation !== "compare_visual" || comparison.mode !== "visual" || !Object.hasOwn(comparison, "pixelsPerPagePoint")
        || typeof density !== "number" || !Number.isFinite(density) || density <= 0 || density > 4) return undefined;
      const floats = new Float32Array([density]), bits = new Uint32Array(floats.buffer);
      if (floats[0]! > density) bits[0] = bits[0]! - 1;
      if (!(floats[0]! > 0)) return undefined;
      if (["compact", "tool", "toolCall", "resultRef", "resultPreview"].some(key => Object.hasOwn(failure, key))) {
        const tool = object(failure.tool), call = object(failure.toolCall), calledInput = object(call.input), calledComparison = object(calledInput.comparison);
        const ref = object(failure.resultRef), preview = object(failure.resultPreview);
        if (!["ok", "compact", "tool", "toolCall", "resultRef", "resultPreview", "error"].every(key => Object.hasOwn(failure, key))
          || failure.ok !== false || failure.compact !== true || !Object.hasOwn(tool, "name") || tool.name !== "agent.inspect_drawing_document"
          || !Object.hasOwn(call, "name") || call.name !== tool.name || !Object.hasOwn(call, "input")
          || !Object.hasOwn(calledInput, "operation") || calledInput.operation !== input.operation
          || !Object.hasOwn(calledComparison, "mode") || calledComparison.mode !== comparison.mode
          || !Object.hasOwn(calledComparison, "pixelsPerPagePoint") || calledComparison.pixelsPerPagePoint !== density
          || !Object.entries(input).every(([key, value]) => Object.hasOwn(calledInput, key) && sameFailureRequestValue(calledInput[key], value))
          || !Object.hasOwn(ref, "resultId") || !isUuid(ref.resultId) || !Object.hasOwn(ref, "sha256") || !isSha(ref.sha256)
          || failure.error !== preview.error) return undefined;
        failure = preview;
      }
      if (!["ok", "kind", "operation", "quantityEligible", "requiresHumanReview", "engineeringChangeProven", "artifacts", "error"].every(key => Object.hasOwn(failure, key))
        || failure.ok !== false || failure.kind !== "drawing_document" || failure.operation !== "compare_visual"
        || failure.quantityEligible !== false || failure.requiresHumanReview !== true || failure.engineeringChangeProven !== false
        || !Array.isArray(failure.artifacts) || failure.artifacts.length !== 0
        || typeof failure.error !== "string" || !FIXED_COMPARISON_FAILURES.has(failure.error)) return undefined;
      return new FreeApplicationOperationError("REQUEST_INVALID", "tool");
    },
    validate(input) {
      if (!isId(input.fileId) || !isSha(input.expectedSourceSha256) || ![undefined,"inspect","page","metadata","index","query","search","search_matches","measure","compare","analyze","compare_visual"].includes(input.operation as string | undefined)
        || input.pageNumber !== undefined && (!Number.isSafeInteger(input.pageNumber) || Number(input.pageNumber) < 1 || Number(input.pageNumber) > 500)
        || input.rotation !== undefined && (typeof input.rotation !== "number" || ![0,90,180,270].includes(input.rotation))
        || input.pageStart !== undefined && (!Number.isSafeInteger(input.pageStart) || Number(input.pageStart)<1 || Number(input.pageStart)>500)
        || input.pageLimit !== undefined && (!Number.isSafeInteger(input.pageLimit) || Number(input.pageLimit)<1 || Number(input.pageLimit)>50)) throw new Error("Choose a document file, its current SHA and a valid page.");
      if (input.operation === "measure" || input.operation === "compare") validateDrawingDocumentDerivedRequest(input, launch.bridge.resourceIds);
      if(input.operation==="compare")assertDrawingDocumentComparisonStorageCapability(input,launch.bridge.publicConfiguration);
      if(input.operation==="analyze"||input.operation==="compare_visual")validateDrawingDocumentVisualRequest(input,launch.bridge.resourceIds);
      if(input.operation==="search_matches"){
        const configuration=launch.bridge.publicConfiguration;
        const profiles=configuration&&Object.hasOwn(configuration,"pdfNativeTextProfileQualifications")?readPdfNativeTextProfileQualifications(configuration.pdfNativeTextProfileQualifications):undefined;
        if(!Array.isArray(configuration?.pdfNativeOperations)||!configuration.pdfNativeOperations.includes("search_matches")
          ||!isSha(configuration.pdfNativeOperationsReceiptSha256))throw new Error("Native text matches require this application's qualified runtime publication.");
        if(input.searchMode!==undefined&&(!Array.isArray(configuration.pdfNativeTextSearchModes)||!configuration.pdfNativeTextSearchModes.includes(DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE)
          ||(profiles===undefined?!isSha(configuration.pdfNativeTextDirectoryProducerReceiptSha256):profiles.length===0)))throw new Error("Fast native text matching requires this application's qualified directory producer publication.");
        drawingDocumentTextMatchHostRequest(input as DrawingDocumentTextMatchHostRequest);
      }
      if(input.operation==="query"||input.operation==="search"){
        if(!isUuid(input.indexResultId)||!isSha(input.indexResultSha256)
          ||input.limit!==undefined&&(!Number.isSafeInteger(input.limit)||Number(input.limit)<1||Number(input.limit)>512)
          ||input.cursor!==undefined&&(typeof input.cursor!=="string"||input.cursor.length>2048)
          ||input.layer!==undefined&&(typeof input.layer!=="string"||input.layer.length>512)
          ||input.text!==undefined&&(typeof input.text!=="string"||!input.text.length||input.text.length>256)
          ||input.operation==="search"&&(typeof input.text!=="string"||!input.text.length)
          ||input.kinds!==undefined&&(!Array.isArray(input.kinds)||!input.kinds.length||input.kinds.length>5||input.kinds.some(kind=>!["vector","text","image","clip","context"].includes(String(kind))))
          ||input.bounds!==undefined&&(!Array.isArray(input.bounds)||input.bounds.length!==4||input.bounds.some(n=>typeof n!=="number"||!Number.isFinite(n)||Math.abs(n)>1_000_000)
            ||Number(input.bounds[0])>Number(input.bounds[2])||Number(input.bounds[1])>Number(input.bounds[3])))throw new Error("Choose an exact sealed native PDF index and bounded query.");
      }
    },
    filterResult(input, result) {
      if (result.ok === false) return result;
      if (input.operation === "measure" || input.operation === "compare") return filterDrawingDocumentDerivedResult(input, result, launch, drawingDocumentCoordinateFrame);
      if(input.operation==="analyze"||input.operation==="compare_visual")return filterDrawingDocumentVisualResult(input,result,launch,drawingDocumentCoordinateFrame);
      const source = assertDrawingDocumentSource(result, launch.binding.projectId, launch.bridge.resourceIds);
      if (source.fileId !== input.fileId || source.sourceSha256 !== input.expectedSourceSha256) throw new Error("The document source changed during inspection.");
      if(input.operation!==undefined&&result.operation!==input.operation)throw new Error("The document operation changed.");
      if(input.operation==="search_matches"){
        const request=drawingDocumentTextMatchHostRequest(input as DrawingDocumentTextMatchHostRequest),page=object(result.page),matches=object(result.textMatches),binding=object(matches.binding);
        const fast=request.searchMode===DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE,directory=object(matches.directory);
        const config=object(launch.bridge.publicConfiguration),profiles=Object.hasOwn(config,"pdfNativeTextProfileQualifications")?readPdfNativeTextProfileQualifications(config.pdfNativeTextProfileQualifications):undefined;
        const parserProfile=typeof binding.parserProfile==="string"?binding.parserProfile:"",qualified=profiles===undefined?undefined:resolvePdfNativeTextProfileQualification(parserProfile,profiles);
        const expectedProducerReceipt=profiles===undefined?config.pdfNativeTextDirectoryProducerReceiptSha256:qualified?.directoryProducerReceiptSha256;
        const expectedProducer=qualified?.directoryProducerProfile??"native-text-directory-producer.v1:complete-line-bookends-exact-footer",extraction=pdfNativeTextExtractionReceipt(parserProfile,profiles),qualification=object(matches.qualification);
        if(!extraction||qualification.receiptSha256!==extraction||qualification.parserProfile!==parserProfile)throw new Error("The sealed native text extraction qualification changed.");
        const frame=drawingDocumentCoordinateFrame(page.coordinateFrame);
        if(result.quantityEligible!==false||result.requiresHumanReview!==true||matches.quantityEligible!==false||matches.requiresHumanReview!==true
          ||matches.schemaVersion!==(fast?DRAWING_DOCUMENT_TEXT_DIRECTORY_MATCH_SCHEMA:"drawing-document-text-matches.v1")||matches.operation!=="search_matches"
          ||(fast?(matches.mode!==DRAWING_DOCUMENT_TEXT_DIRECTORY_MODE||!isSha(directory.sha256)||directory.qualificationReceiptSha256!==expectedProducerReceipt||directory.producerProfile!==expectedProducer)
            :Object.hasOwn(matches,'mode')||Object.hasOwn(matches,'directory'))
          ||binding.sourceSha256!==source.sourceSha256||binding.pageNumber!==request.pageNumber||binding.indexResultId!==request.indexResultId
          ||binding.indexResultSha256!==request.indexResultSha256||!isSha(binding.indexManifestSha256)||!isSha(binding.pageFingerprint)
          ||request.expectedPageFingerprint!==undefined&&binding.pageFingerprint!==request.expectedPageFingerprint
          ||frame.pageNumber!==request.pageNumber||!sameFrame(frame,drawingDocumentCoordinateFrame(matches.coordinateFrame))
          ||!Array.isArray(matches.matches)||matches.matches.length>128||!Array.isArray(result.artifacts)||result.artifacts.length!==0)
          throw new Error("The sealed native text-match source or page changed.");
      }
      if(["index","query","search"].includes(String(input.operation))){
        const page=object(result.page),frame=drawingDocumentCoordinateFrame(page.coordinateFrame);
        if(frame.pageNumber!==Number(input.pageNumber??1)||page.pageNumber!==frame.pageNumber||page.pageFingerprint!==frame.pageFingerprint||result.quantityEligible!==false)throw new Error("The native PDF page identity changed.");
        if(input.operation==="index"){
          const index=object(result.index),artifacts=result.artifacts,artifact=Array.isArray(artifacts)?object(artifacts[Number(index.artifactIndex)]):{},payload=object(artifact.payload);
          if(![DRAWING_DOCUMENT_INDEX_SCHEMA,DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA].includes(index.schemaVersion as typeof DRAWING_DOCUMENT_INDEX_SCHEMA)||!Array.isArray(artifacts)||artifacts.length!==1||index.artifactIndex!==0||!isSha(index.manifestSha256)
            ||artifact.kind!=="drawing_document_index"||artifact.sourceSha256!==source.sourceSha256||artifact.pageNumber!==frame.pageNumber||artifact.pageFingerprint!==frame.pageFingerprint
            ||!sameFrame(drawingDocumentCoordinateFrame(artifact.coordinateFrame),frame)||payload.kind!=="tool_result_artifact"||payload.mediaType!=="application/json"
            ||payload.sha256!==index.manifestSha256||!Number.isSafeInteger(payload.sizeBytes)||Number(payload.sizeBytes)<1||Number(payload.sizeBytes)>2*1024*1024)throw new Error("The native PDF index manifest changed.");
        }else{
          const query=object(result.query);
          if(query.schemaVersion!==DRAWING_DOCUMENT_INDEX_SCHEMA||query.storageSchemaVersion!==undefined&&query.storageSchemaVersion!==DRAWING_DOCUMENT_POOLED_INDEX_SCHEMA||query.indexResultId!==input.indexResultId||!isSha(query.indexManifestSha256)||query.quantityEligible!==false
            ||!sameFrame(drawingDocumentCoordinateFrame(query.coordinateFrame),frame)||!Array.isArray(query.records)||query.records.length>512)throw new Error("The sealed native PDF query changed.");
        }
      }
      return result;
    },
    dispose() { /* No document file data or credentials are cached by this guard. */ }
  };
}

export type DrawingDocumentNativeReference={indexResultId:string;indexResultSha256:string;queryResultId:string;queryResultSha256:string;focusRecordIds?:string[];focusQueryBounds?:true;pathReview?:{seedRecordId:string}};
/** References only: iframe-provided geometry, URLs and document scope never enter the viewer. */
export function drawingDocumentNativeReference(value:unknown):DrawingDocumentNativeReference {
  const reference=object(value);
  if(Object.keys(reference).some(key=>!["indexResultId","indexResultSha256","queryResultId","queryResultSha256","focusRecordIds","focusQueryBounds","pathReview"].includes(key))
    ||!isUuid(reference.indexResultId)||!isUuid(reference.queryResultId)||!isSha(reference.indexResultSha256)||!isSha(reference.queryResultSha256)
    ||reference.focusQueryBounds!==undefined&&(reference.focusQueryBounds!==true||reference.focusRecordIds!==undefined||reference.pathReview!==undefined)
    ||reference.focusRecordIds!==undefined&&(!Array.isArray(reference.focusRecordIds)||reference.focusRecordIds.length>512
      ||reference.focusRecordIds.some(id=>typeof id!=="string"||!/^pdf-(?:vector|text|image|clip|context):[a-f0-9]{64}$/u.test(id))))throw new Error("Native PDF preview requires exact sealed index and query references.");
  let pathReview:DrawingDocumentNativeReference["pathReview"];
  if(reference.pathReview!==undefined){const hint=object(reference.pathReview);if(Object.keys(hint).length!==1||typeof hint.seedRecordId!=="string"||!/^pdf-vector:[a-f0-9]{64}$/u.test(hint.seedRecordId)
    ||!Array.isArray(reference.focusRecordIds)||reference.focusRecordIds.length!==1||reference.focusRecordIds[0]!==hint.seedRecordId)throw new Error("Native path review requires one selected vector reference.");pathReview={seedRecordId:hint.seedRecordId};}
  return {indexResultId:reference.indexResultId,indexResultSha256:reference.indexResultSha256,queryResultId:reference.queryResultId,queryResultSha256:reference.queryResultSha256,...(pathReview?{pathReview}:{}),...(reference.focusQueryBounds===true?{focusQueryBounds:true as const}:{}),
    ...(reference.focusRecordIds!==undefined?{focusRecordIds:[...new Set(reference.focusRecordIds as string[])]}:{})};
}

/** A separate publication/runtime grant; extraction or text receipts never grant path review. */
export function assertDrawingDocumentNativePathCapability(configuration:unknown):void{
 const config=object(configuration),modes=config.pdfNativePathReviewModes;
 if(!Array.isArray(modes)||modes.length>8||modes.some(mode=>typeof mode!=="string")||new Set(modes).size!==modes.length||!modes.includes("sealed_index_path_v1")
  ||!isSha(config.pdfNativeOperationsReceiptSha256))throw new Error("Local native path review is not enabled in this application's qualified publication.");
}

/** Projects a sealed PDF-page image into the shared drawing viewer, never into a second renderer. */
export function drawingDocumentPagePreview(options: {
  result: Record<string, unknown>; artifactIndex: number; payloadUrl: string; projectId: string; resourceIds: readonly string[]; caption?: string;
}): CadEvidencePreview {
  const {result, artifactIndex} = options;
  const source = assertDrawingDocumentSource(result, options.projectId, options.resourceIds), page = object(result.page);
  if (result.operation !== "page" || !Number.isSafeInteger(artifactIndex) || artifactIndex < 0 || !Array.isArray(result.artifacts)
    || artifactIndex >= result.artifacts.length || !/^\/api\/tool-results\/[a-f0-9-]{36}\/artifacts\/\d+\?/iu.test(options.payloadUrl)) {
    throw new Error("The document page preview is outside this application's sealed results.");
  }
  const artifact = object(result.artifacts[artifactIndex]), payload = object(artifact.payload), frame = drawingDocumentCoordinateFrame(page.coordinateFrame);
  const artifactFrame = drawingDocumentCoordinateFrame(artifact.coordinateFrame);
  if (artifact.kind !== "drawing_document_page" || artifact.sourceSha256 !== source.sourceSha256 || artifact.pageNumber !== frame.pageNumber
    || artifact.pageFingerprint !== frame.pageFingerprint || page.pageFingerprint !== frame.pageFingerprint || page.pageNumber !== frame.pageNumber
    || artifact.width !== frame.width || artifact.height !== frame.height || page.width !== frame.width || page.height !== frame.height
    || !sameFrame(frame, artifactFrame) || payload.kind !== "tool_result_artifact" || payload.mediaType !== "image/png" || !isSha(payload.sha256)
    || !Number.isSafeInteger(payload.sizeBytes) || Number(payload.sizeBytes) < 8 || Number(payload.sizeBytes) > 6 * 1024 * 1024
    || !Number.isSafeInteger(artifact.pixelWidth) || Number(artifact.pixelWidth) < 1 || Number(artifact.pixelWidth) > 2601
    || !Number.isSafeInteger(artifact.pixelHeight) || Number(artifact.pixelHeight) < 1 || Number(artifact.pixelHeight) > 2601
    || Number(artifact.pixelWidth) * Number(artifact.pixelHeight) > 4_010_000) throw new Error("The page image does not match its sealed source and coordinate frame.");
  return {kind: "cad_evidence_scene", scene: {version: "cad-scene.v1", layers: [], model: [], blocks: []},
    fileName: source.fileName, relativePath: source.fileName, drawingSourceSha256: source.sourceSha256, reachableEntityCount: 0, layerCount: 0,
    caption: options.caption?.slice(0, 200) || `${source.fileName} · ${frame.pageNumber}`,
    documentPage: frame, raster: {width: frame.width, height: frame.height, payloadUrl: options.payloadUrl, payloadSha256: payload.sha256}};
}

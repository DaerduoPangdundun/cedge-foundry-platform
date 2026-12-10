import type {CadReviewCoordinateFrame, PlatformApplicationLaunchResponse} from "#shared/applications";
import type {FreeApplicationToolCapability} from "../runtime/freeApplicationToolCapabilities";
import {assertDrawingDocumentSource, drawingDocumentCoordinateFrame} from "../documents/freeApplicationDrawingDocument";
import type {CadPreviewEvidence} from "../../agent-studio/editor/CadPreviewEvidence";
import {readDrawingOcrRegionRaster, drawingOcrRegionPoint} from "./freeApplicationDrawingOcrRegion";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const sha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const uuid = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const fail = (): never => {throw new Error("The OCR evidence or its original sealed PDF page changed.");};
const frameKey = (frame: CadReviewCoordinateFrame) => JSON.stringify([frame.coordinateSystem,frame.pageNumber,frame.pageFingerprint,frame.width,frame.height,frame.rotation,frame.cropBox]);
export type DrawingOcrPoint = [number, number];
export type DrawingOcrTextCandidate = {rowId: string; text: string; confidence: number; textTruncated: boolean;
  pagePoints: DrawingOcrPoint[]; bboxPx: DrawingOcrPoint[]; quantityEligible: false};
/** Read-only presentation data: never enters a CAD scene, native geometry or the review quantity table. */
export type DrawingOcrPreviewEvidence = CadPreviewEvidence;

function region(value: unknown, frame: CadReviewCoordinateFrame): [number,number,number,number] {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(finite)) return fail();
  const [left,bottom,right,top] = value as [number,number,number,number];
  if (left < 0 || bottom < 0 || right > frame.width || top > frame.height || right <= left || top <= bottom) return fail();
  return [left,bottom,right,top];
}

function checkedResult(result: Record<string,unknown>, projectId: string, resourceIds: readonly string[]) {
  const source=object(result.source), origin=object(result.origin), coverage=object(result.coverage), preview=object(result.previewArtifact);
  if (result.ok!==true || result.kind!=="drawing_document_ocr" || (result.schemaVersion!==1&&result.schemaVersion!==2) || result.status!=="text_candidates"
    || result.quantityEligible!==false || result.semanticCoverage!=="unavailable" || source.sourceScope!=="project_file" || source.projectId!==projectId
    || typeof source.resourceId!=="string" || !resourceIds.includes(source.resourceId) || typeof source.fileId!=="string" || !source.fileId || source.fileId.length>200
    || !sha(source.sourceSha256) || !uuid(origin.resultId) || !sha(origin.sha256) || origin.toolName!=="agent.inspect_drawing_document"
    || new TextEncoder().encode(JSON.stringify(result)).length>48*1024 || !Array.isArray(result.rows) || result.rows.length>64
    || !Array.isArray(result.sources) || result.sources.length!==1) return fail();
  const file=object(result.sources[0]);
  if(file.resourceId!==source.resourceId || file.fileId!==source.fileId || file.sha256!==source.sourceSha256 || !Number.isSafeInteger(file.sizeBytes)
    || Number(file.sizeBytes)<1 || Number(file.sizeBytes)>32*1024*1024) return fail();
  const frame=drawingDocumentCoordinateFrame(source.coordinateFrame), roi=region(object(result.region).pagePoints,frame);
  const raster=result.schemaVersion===2?readDrawingOcrRegionRaster(result,String(source.sourceSha256),frame,roi,drawingDocumentCoordinateFrame):undefined;
  const pixelSize=coverage.originalPixelSize;
  if(coverage.kind!=="bounded_region_text_candidates" || coverage.complete!==false || coverage.detectorLimit!==128 || coverage.rowLimit!==64
    || !Array.isArray(pixelSize) || pixelSize.length!==2 || pixelSize.some(n=>!Number.isSafeInteger(n) || typeof n!=="number" || n<1 || n>2601)
    || Number(pixelSize[0])*Number(pixelSize[1])>4_010_000 || !Array.isArray(coverage.workingPixelSize) || coverage.workingPixelSize.length!==2
    || coverage.workingPixelSize.some(n=>typeof n!=="number" || !Number.isSafeInteger(n) || n<1 || n>960)) return fail();
  const [pixelWidth,pixelHeight]=pixelSize as [number,number], pixelBounds=raster?[0,0,raster.pixelWidth,raster.pixelHeight]:[Math.max(0,Math.floor(roi[0]*pixelWidth/frame.width)),Math.max(0,Math.floor((frame.height-roi[3])*pixelHeight/frame.height)),
    Math.min(pixelWidth,Math.ceil(roi[2]*pixelWidth/frame.width)),Math.min(pixelHeight,Math.ceil((frame.height-roi[1])*pixelHeight/frame.height))];
  if(raster&&(pixelWidth!==raster.pixelWidth||pixelHeight!==raster.pixelHeight))return fail();
  if(raster&&(!Number.isSafeInteger(preview.pixelWidth)||!Number.isSafeInteger(preview.pixelHeight)||Number(preview.pixelWidth)<1||Number(preview.pixelHeight)<1
    ||Number(preview.pixelWidth)>2601||Number(preview.pixelHeight)>2601||Number(preview.pixelWidth)*Number(preview.pixelHeight)>4_010_000))return fail();
  if(JSON.stringify(object(result.region).pixelBounds)!==JSON.stringify(pixelBounds) || JSON.stringify(coverage.roiPixels)!==JSON.stringify(pixelBounds)
    || preview.resultId!==origin.resultId || preview.resultSha256!==origin.sha256 || !Number.isSafeInteger(preview.artifactIndex) || Number(preview.artifactIndex)<0
    || !sha(preview.sha256) || preview.mediaType!=="image/png" || !Number.isSafeInteger(preview.sizeBytes) || Number(preview.sizeBytes)<33 || Number(preview.sizeBytes)>6*1024*1024) return fail();
  const ids=new Set<string>();
  const rows:DrawingOcrTextCandidate[]=result.rows.map(value=>{
    const row=object(value);
    if(typeof row.rowId!=="string" || !/^ocr-text:[a-f0-9]{32}$/u.test(row.rowId) || ids.has(row.rowId) || typeof row.text!=="string" || !row.text.trim()
      || row.text.length>128 || new TextEncoder().encode(row.text).length>192 || /[\u0000-\u001f\u007f]/u.test(row.text)
      || !finite(row.confidence) || row.confidence<0.5 || row.confidence>1 || typeof row.textTruncated!=="boolean" || row.quantityEligible!==false
      || !Array.isArray(row.bboxPx) || row.bboxPx.length!==4 || !Array.isArray(row.pagePoints) || row.pagePoints.length!==4) return fail();
    ids.add(row.rowId);
    const bboxPx:DrawingOcrPoint[]=row.bboxPx.map(value=>{
      if(!Array.isArray(value) || value.length!==2 || !value.every(finite) || value[0]<pixelBounds[0]! || value[0]>pixelBounds[2]!
        || value[1]<pixelBounds[1]! || value[1]>pixelBounds[3]!) return fail();
      return [value[0],value[1]];
    });
    const pagePoints:DrawingOcrPoint[]=row.pagePoints.map((value,index)=>{
      const pixel=bboxPx[index]!;
      const projected=raster?drawingOcrRegionPoint(pixel,raster):[pixel[0]*frame.width/pixelWidth,frame.height-pixel[1]*frame.height/pixelHeight];
      if(!Array.isArray(value) || value.length!==2 || !value.every(finite) || value[0]<(raster?.pageBounds[0]??0) || value[0]>(raster?.pageBounds[2]??frame.width)
        || value[1]<(raster?.pageBounds[1]??0) || value[1]>(raster?.pageBounds[3]??frame.height)
        || Math.abs(value[0]-projected[0]!)>0.0000011 || Math.abs(value[1]-projected[1]!)>0.0000011) return fail();
      return [value[0],value[1]];
    });
    return {rowId:row.rowId,text:row.text,confidence:row.confidence,textTruncated:row.textTruncated,bboxPx,pagePoints,quantityEligible:false};
  });
  return {source,origin,frame,roi,preview,rows,pixelWidth:raster?Number(preview.pixelWidth):pixelWidth,pixelHeight:raster?Number(preview.pixelHeight):pixelHeight};
}

/** Optional OCR guard; actual publication, actor and source authorization remain server-owned. */
export function createDrawingOcrToolCapability(launch:PlatformApplicationLaunchResponse):FreeApplicationToolCapability {
  return {validate(input){
    if(!uuid(input.resultId) || !sha(input.expectedResultSha256) || !sha(input.expectedSourceSha256)
      || Object.keys(input).some(key=>!["resultId","expectedResultSha256","expectedSourceSha256","roi","nativeEvidence"].includes(key))
      || input.roi!==undefined && (!Array.isArray(input.roi) || input.roi.length!==4 || !input.roi.every(finite))) fail();
    if(input.nativeEvidence!==undefined){const native=object(input.nativeEvidence);
      if(!input.roi||new TextEncoder().encode(JSON.stringify(input)).length>16*1024||!uuid(native.indexResultId)||!sha(native.indexResultSha256)
        ||!sha(native.expectedSourceSha256)||native.expectedSourceSha256!==input.expectedSourceSha256||typeof native.fileId!=="string"||!native.fileId
        ||!Number.isSafeInteger(native.pageNumber)||Number(native.pageNumber)<1||Number(native.pageNumber)>500||!sha(native.expectedPageFingerprint)||native.coordinateSpace!=="canonical"
        ||!["raster_text","outlined_text","unmapped_native_text"].includes(String(native.issue))||!Array.isArray(native.roi)||native.roi.length!==4||!native.roi.every(finite)
        ||!Array.isArray(native.requestedLanguages)||!native.requestedLanguages.length||native.requestedLanguages.length>4||native.requestedLanguages.some(value=>typeof value!=="string"))fail();}
  },filterResult(input,result){
    if(result.ok===false)return result;
    const checked=checkedResult(result,launch.binding.projectId,launch.bridge.resourceIds);
    if(checked.origin.resultId!==input.resultId || checked.origin.sha256!==input.expectedResultSha256 || checked.source.sourceSha256!==input.expectedSourceSha256
      || JSON.stringify(checked.roi)!==JSON.stringify(input.roi??[0,0,checked.frame.width,checked.frame.height])) fail();
    if(input.nativeEvidence!==undefined){const native=object(input.nativeEvidence),origin=object(result.nativeOrigin),gate=object(result.nativeGate);
      if(result.schemaVersion!==2||origin.resultId!==native.indexResultId||origin.sha256!==native.indexResultSha256||object(origin.coordinateFrame).pageFingerprint!==native.expectedPageFingerprint
        ||JSON.stringify(gate.roi)!==JSON.stringify(native.roi)||JSON.stringify(gate.requestedLanguages)!==JSON.stringify(native.requestedLanguages))fail();}
    return result;
  },dispose(){/* Only sealed bounded references and text presentation pass this guard. */}};
}

/** Pairs the OCR record with its original retained sealed page; never creates geometric CAD entities. */
export function drawingDocumentOcrEvidence(options:{
  ocr:{resultId:string;sha256:string;result:Record<string,unknown>};
  page:{resultId:string;sha256:string;result:Record<string,unknown>};
  projectId:string;resourceIds:readonly string[];showBoxes?:boolean;focusRowId?:string;
}):{rows:DrawingOcrTextCandidate[];evidence?:DrawingOcrPreviewEvidence} {
  if(!uuid(options.ocr.resultId) || !sha(options.ocr.sha256) || !uuid(options.page.resultId) || !sha(options.page.sha256)
    || options.showBoxes!==undefined && typeof options.showBoxes!=="boolean") return fail();
  const checked=checkedResult(options.ocr.result,options.projectId,options.resourceIds), page=options.page.result;
  const source=assertDrawingDocumentSource(page,options.projectId,options.resourceIds), frame=drawingDocumentCoordinateFrame(object(page.page).coordinateFrame);
  const artifacts=page.artifacts;
  if(page.operation!=="page" || checked.origin.resultId!==options.page.resultId || checked.origin.sha256!==options.page.sha256
    || checked.source.sourceSha256!==source.sourceSha256 || checked.source.fileId!==source.fileId || checked.source.resourceId!==source.resourceId
    || frameKey(checked.frame)!==frameKey(frame) || !Array.isArray(artifacts)) return fail();
  const artifact=object(artifacts[Number(checked.preview.artifactIndex)]),payload=object(artifact.payload);
  if(artifact.kind!=="drawing_document_page" || artifact.sourceSha256!==source.sourceSha256 || artifact.pageNumber!==frame.pageNumber
    || artifact.pageFingerprint!==frame.pageFingerprint || frameKey(drawingDocumentCoordinateFrame(artifact.coordinateFrame))!==frameKey(frame)
    || artifact.pixelWidth!==checked.pixelWidth || artifact.pixelHeight!==checked.pixelHeight || payload.kind!=="tool_result_artifact"
    || payload.sha256!==checked.preview.sha256 || payload.sizeBytes!==checked.preview.sizeBytes || payload.mediaType!=="image/png") return fail();
  if(options.focusRowId!==undefined && !checked.rows.some(row=>row.rowId===options.focusRowId)) return fail();
  return {rows:checked.rows,...(options.showBoxes===false?{}:{evidence:{source:{sourceSha256:String(checked.source.sourceSha256),coordinateFrame:checked.frame},boxes:checked.rows.map(row=>({id:row.rowId,label:row.text,
    points:[row.pagePoints[0]!,row.pagePoints[1]!,row.pagePoints[2]!,row.pagePoints[3]!] as const,color:"#d97706"})),
    ...(options.focusRowId?{focusId:options.focusRowId}:{})}})};
}

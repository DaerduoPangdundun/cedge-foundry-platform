import { z } from "zod";
import type { ToolResultRecord } from "#shared";
import type { FreeApplicationHistoryDrawing, FreeApplicationTaskHistory } from "#shared/applications";
import type { FreeApplicationHistoryScope } from "../../../core/persistence/platform_free_application_history_persistence.js";
import { HttpRouteError } from "../../../http/route_helpers.js";
import {parseCadReviewDocument,cadReviewNativeRow, type CadReviewDocument,type CadReviewCoordinateFrame} from "#shared/applications";
import {canonicalApplicationJson} from "../runtime/free_application_json.js";

const id = z.string().min(1).max(200);
const ids = z.array(id).max(128);
export const freeApplicationTaskDescriptorSchema = z.object({
  draft: z.object({ task: z.enum(["candidates", "measurements", "evidence"]),
    scope: z.enum(["all", "length", "area", "symbols", "components", "electrical_parts_list", "electrical_schematic", "electrical_review", "measure_length", "measure_area", "measure_count", "segments", "annotations", "dimensions", "text", "layerRecords", "polygons", "document_page"]),
    layer: z.string().max(256), textFilter: z.string().max(512), reviewNote: z.string().max(4000), outputName: z.string().max(120) }).strict(),
  reviews: z.record(id, z.object({ checked: z.boolean(), note: z.string().max(4000) }).strict()).optional(),
  selectedCandidateId: id.optional(), responseResultId: id.optional(),
  analysisResultIds: ids.optional(), annotationResultIds: ids.optional(), geometryResultIds: ids.optional(), sourceFragments: z.boolean().optional(),
  reviewDrawing: z.custom<CadReviewDocument>(value => {try {parseCadReviewDocument(value); return true;} catch {return false;}}, "Invalid review drawing").optional()
}).strict();

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function mpolygonEvidenceQuery(input: Record<string, unknown>): boolean {
  return input.operation === "query_evidence" && input.table === "entities" && input.entityType === "MPOLYGON";
}

/** Page coordinates come only from the sealed tool frame, keeping raw file SHA separate from the page fingerprint. */
export function freeApplicationDocumentPageFrame(record:ToolResultRecord):CadReviewCoordinateFrame{
  const result=object(record.result),source=object(result.source),page=object(result.page),input=object(record.input);
  if(record.tool.name!=="agent.inspect_drawing_document"||input.operation!=="page"||result.kind!=="drawing_document"||result.ok!==true||result.operation!=="page"
    ||typeof source.sourceSha256!=="string"||!/^[a-f0-9]{64}$/u.test(source.sourceSha256))throw new HttpRouteError("a document review requires its sealed page result",422);
  let frame:CadReviewCoordinateFrame;
  try{frame=parseCadReviewDocument({schemaVersion:1,sourceSha256:source.sourceSha256,coordinateFrame:page.coordinateFrame,current:{categories:[],marks:[]},versions:[]}).coordinateFrame!;
    if(!frame)throw new Error("Missing frame");}
  catch{throw new HttpRouteError("document page has no valid sealed coordinate frame",422);}
  if(["pageNumber","pageFingerprint","width","height","rotation"].some(key=>page[key]!==frame[key as keyof CadReviewCoordinateFrame])||Number(input.pageNumber??1)!==frame.pageNumber||frame.pageNumber>500)throw new HttpRouteError("document page coordinates do not match the result",409);
  const artifacts=Array.isArray(result.artifacts) ? result.artifacts.map(object).filter(a=>a.kind==="drawing_document_page") : [];
  if(artifacts.length!==1)throw new HttpRouteError("document page has no unambiguous sealed image",422);
  const artifact=artifacts[0]!,payload=object(artifact.payload);
  if(artifact.sourceSha256!==source.sourceSha256||artifact.pageFingerprint!==frame.pageFingerprint||artifact.pageNumber!==frame.pageNumber||artifact.width!==frame.width||artifact.height!==frame.height
    ||canonicalApplicationJson(artifact.coordinateFrame)!==canonicalApplicationJson(frame)||payload.kind!=="tool_result_artifact"||payload.mediaType!=="image/png"
    ||typeof payload.sha256!=="string"||!/^[a-f0-9]{64}$/u.test(payload.sha256))throw new HttpRouteError("document page image differs from its sealed coordinates",409);
  return frame;
}

/** The caller supplies only a reference; all source identity comes from the sealed result service. */
export function validateFreeApplicationHistoryResult(record: ToolResultRecord | null, scope: FreeApplicationHistoryScope,
  allowedResources: string[], projectDrawingIds: string[], expectedSha?: string,allowedTools:string[]=["agent.cad"]): FreeApplicationHistoryDrawing {
  if (!record || record.projectId !== scope.projectId || record.resourceId !== scope.agentResourceId
    || record.resourceType !== "runtime-agent" || !["agent.cad","agent.inspect_drawing_document"].includes(record.tool.name)||!allowedTools.includes(record.tool.name)
    || object(record.input).actor !== scope.actor || object(record.input).agentId !== scope.agentId) {
    throw new HttpRouteError("task result is outside the authorized actor and Agent scope", 404);
  }
  const result = object(record.result), drawing = object(result.drawing);
  if (result.ok !== true || !/^[a-f0-9]{64}$/u.test(record.sha256)
    || expectedSha !== undefined && expectedSha !== record.sha256) throw new HttpRouteError("task result seal changed", 409);
  if(record.tool.name==="agent.inspect_drawing_document"){
    const source=object(result.source),input=object(record.input),frame=freeApplicationDocumentPageFrame(record);
    if(source.sourceScope!=="project_file"||source.projectId!==scope.projectId||typeof source.resourceId!=="string"||!allowedResources.includes(source.resourceId)
      ||typeof source.fileId!=="string"||source.fileId!==input.fileId||source.sourceSha256!==input.expectedSourceSha256||typeof source.fileName!=="string"||!source.fileName)
      throw new HttpRouteError("document page source is outside the application",403);
    return {id:`document-page:${source.sourceSha256}:${frame.pageNumber}:${frame.pageFingerprint}`,name:source.fileName,sourceScope:"project_file",sourceResourceId:source.resourceId,fileId:source.fileId,sourceSha256:String(source.sourceSha256)};
  }
  const operation = object(record.input).operation;
  if (!["inspect", "boq_candidates", "measure", "query_evidence"].includes(String(operation))) throw new HttpRouteError("unsupported task result", 422);
  if (typeof drawing.id !== "string" || typeof drawing.name !== "string" || !/^[a-f0-9]{64}$/u.test(String(drawing.sourceSha256))) {
    throw new HttpRouteError("task result has no verified drawing identity", 409);
  }
  if (drawing.sourceScope === "project_file") {
    if (typeof drawing.sourceResourceId !== "string" || !allowedResources.includes(drawing.sourceResourceId)
      || typeof drawing.fileId !== "string" || object(record.input).sourceScope !== "project_file"
      || object(record.input).fileId !== drawing.fileId) throw new HttpRouteError("task drawing is outside the application", 403);
  } else if (drawing.sourceScope !== "project" || !projectDrawingIds.includes(drawing.id)
    || object(record.input).sourceScope !== "project" || object(record.input).drawingId !== drawing.id) {
    throw new HttpRouteError("task drawing is outside the application", 403);
  }
  return { id: drawing.id, name: drawing.name, sourceScope: drawing.sourceScope as "project_file" | "project",
    sourceSha256: String(drawing.sourceSha256), ...(drawing.sourceResourceId ? {sourceResourceId: String(drawing.sourceResourceId)} : {}),
    ...(drawing.fileId ? {fileId: String(drawing.fileId)} : {}) };
}

export function assertFreeApplicationPrimaryResult(record: ToolResultRecord): void {
  if(record.tool.name==="agent.inspect_drawing_document"){freeApplicationDocumentPageFrame(record);return;}
  const input = object(record.input);
  if (!["boq_candidates", "measure", "query_evidence"].includes(String(input.operation))
    || input.operation === "query_evidence" && !mpolygonEvidenceQuery(input) && !["spec_segments", "annotation_specs", "dimensions", "texts", "layers"].includes(String(input.table))
    || input.fieldNames !== undefined || Number(input.offset ?? 0) !== 0 || Number(input.blockedOffset ?? 0) !== 0) {
    throw new HttpRouteError("a task must start with an original analysis result", 422);
  }
}

export function legacyFreeApplicationDescriptor(record: ToolResultRecord): Record<string, unknown> {
  if(record.tool.name==="agent.inspect_drawing_document")return freeApplicationTaskDescriptorSchema.parse({draft:{task:"evidence",scope:"document_page",layer:"",textFilter:"",reviewNote:"",outputName:""},reviews:{},responseResultId:record.resultId,analysisResultIds:[record.resultId],annotationResultIds:[],geometryResultIds:[]});
  const input = object(record.input), task = input.operation === "boq_candidates" ? "candidates" : input.operation === "measure" ? "measurements" : "evidence";
  const scope = task === "candidates" ? input.candidateSource === "takeoff_summary" ? "symbols" : input.candidateSource === "radial_geometry_candidates" ? "components"
    : ["electrical_parts_list","electrical_schematic","electrical_review"].includes(String(input.candidateSource)) ? String(input.candidateSource)
    : input.quantityUnit === "m" ? "length" : input.quantityUnit === "m²" ? "area" : "all"
    : task === "measurements" ? `measure_${input.metricKind ?? "length"}`
      : mpolygonEvidenceQuery(input) ? "polygons"
        : ({spec_segments: "segments", annotation_specs: "annotations", dimensions: "dimensions", texts: "text", layers: "layerRecords"} as Record<string, string>)[String(input.table)];
  return freeApplicationTaskDescriptorSchema.parse({draft: {task, scope, layer: typeof input.layer === "string" ? input.layer : "",
    textFilter: typeof input.textContains === "string" ? input.textContains : "", reviewNote: "", outputName: ""},
    reviews: {}, responseResultId: record.resultId, analysisResultIds: [record.resultId], annotationResultIds: [record.resultId], geometryResultIds: []});
}

export function assertFreeApplicationTaskReferences(task: FreeApplicationTaskHistory): void {
  const refs = new Set(task.resultRefs.map(ref => ref.resultId)), descriptor = freeApplicationTaskDescriptorSchema.parse(task.descriptor);
  const used = [task.primaryResultId, task.inspectionResultId, descriptor.responseResultId,
    ...(descriptor.analysisResultIds ?? []), ...(descriptor.annotationResultIds ?? []), ...(descriptor.geometryResultIds ?? [])].filter(Boolean);
  if (used.some(id => !refs.has(id!))) throw new HttpRouteError("task metadata references an unsealed result", 422);
  if (descriptor.reviewDrawing) {
    try {
      const doc=parseCadReviewDocument(descriptor.reviewDrawing, task.drawing.sourceSha256);
      const seals=new Map(task.resultRefs.map(ref=>[ref.resultId,ref.sha256]));
      for(const snapshot of [doc.current,...doc.versions.map(v=>v.snapshot)])for(const mark of snapshot.marks)if(mark.source){
        const source=mark.source;
        if(seals.get(source.resultId)!==source.resultSha256 || source.geometryResultId && seals.get(source.geometryResultId)!==source.geometryResultSha256)throw new Error("Unsealed review source");
      }
    }
    catch {throw new HttpRouteError("review drawing does not match the task source or exceeds limits", 422);}
  }
}

/** Review edits retain lineage without rewriting any native result. All source strings must match their immutable row. */
export function assertFreeApplicationReviewSources(task:FreeApplicationTaskHistory, records:Map<string,ToolResultRecord>):void {
  const descriptor=freeApplicationTaskDescriptorSchema.parse(task.descriptor);if(!descriptor.reviewDrawing)return;
  const doc=parseCadReviewDocument(descriptor.reviewDrawing,task.drawing.sourceSha256);
  const primary=records.get(task.primaryResultId);
  if(primary?.tool.name==="agent.inspect_drawing_document"){
    const frame=freeApplicationDocumentPageFrame(primary);
    if(!doc.coordinateFrame||canonicalApplicationJson(doc.coordinateFrame)!==canonicalApplicationJson(frame))throw new HttpRouteError("review page coordinates differ from the sealed document page",422);
    if([doc.current,...doc.versions.map(v=>v.snapshot)].some(snapshot=>snapshot.marks.some(mark=>mark.source)))throw new HttpRouteError("document text/vector evidence is display-only; review measurements must be manually authored",422);
    return;
  }
  if(doc.coordinateFrame)throw new HttpRouteError("document page reviews require the document capability, not CAD history",422);
  const invalid=():never=>{throw new HttpRouteError("review source does not match sealed native measurement evidence",422);};
  for(const snapshot of [doc.current,...doc.versions.map(v=>v.snapshot)])for(const mark of snapshot.marks){
    const source=mark.source;if(!source)continue;
    if(source.kind!=="cad"||!source.geometryResultId||!source.geometryRowId)return invalid();
    const record=records.get(source.resultId),geometryRecord=records.get(source.geometryResultId);
    if(!record||record.sha256!==source.resultSha256||!geometryRecord||geometryRecord.sha256!==source.geometryResultSha256)return invalid();
    const result=object(record.result),input=object(record.input),geometryResult=object(geometryRecord.result),geometryInput=object(geometryRecord.input);
    if(!["measure","boq_candidates"].includes(String(input.operation)) && !(input.operation==="query_evidence"&&input.table==="spec_segments"))return invalid();
    const rows=result.lines??result.rows;
    if(!Array.isArray(rows))return invalid();
    const matches=rows.map(object).filter(row=>(row.segmentId??row.lineId??row.summaryId)===source.rowId);
    if(matches.length!==1)return invalid();const row=matches[0]!,native=cadReviewNativeRow(row);
    if(!native||native.kind!==mark.kind||native.handle!==source.handle||native.nativeQuantity!==source.nativeQuantity||native.nativeUnit!==source.nativeUnit)return invalid();
    if(geometryInput.operation!=="query_evidence"||geometryInput.table!=="entities"||geometryResult.operation!=="query_evidence"||geometryResult.table!=="entities"||!Array.isArray(geometryResult.rows))return invalid();
    const geometryRows=geometryResult.rows.map(object).filter(row=>row.entityId===source.geometryRowId&&typeof row.handle==="string"&&row.handle.toUpperCase()===source.handle);
    if(geometryRows.length!==1)return invalid();const geometryRow=geometryRows[0]!;let geometry:Record<string,unknown>;
    try{geometry=object(JSON.parse(String(geometryRow.geometryJson)));}catch{return invalid();}
    if(geometry.displayOnly===true||geometry.quantityEligible===false||["MPOLYGON","HATCH"].includes(String(geometry.type))||geometry.holes!==undefined||geometry.boundaryPaths!==undefined
      ||geometry.extrusion!==undefined&&JSON.stringify(geometry.extrusion)!=="[0,0,1]")return invalid();
    if(native.kind==="count"){
      if(!["POINT","INSERT","TEXT","MTEXT"].includes(String(geometry.type)))return invalid();
    }else if(geometry.type!=="LINE"){
      if(!["LWPOLYLINE","POLYLINE"].includes(String(geometry.type))||!Array.isArray(geometry.points)||geometry.points.length<2||geometry.points.length>256
        ||geometry.points.some(p=>{const point=object(p);return Array.isArray(p) ? p.length>2&&Number(p[2]??0)!==0 : Number(point.bulge??0)!==0;})
        ||native.kind==="area"&&geometry.closed!==true)return invalid();
    }else if(native.kind!=="length")return invalid();
    if(row.segmentId && (geometryRow.entityId!==row.targetEntityId||geometryRow.layer!==row.targetLayer||row.rowKind!=="candidate_segment"))return invalid();
  }
}

export function assertFreeApplicationTaskQuery(record: ToolResultRecord, descriptor: Record<string, unknown>): void {
  const expected = object(legacyFreeApplicationDescriptor(record).draft), actual = object(descriptor.draft);
  if (["task", "scope", "layer", "textFilter"].some(key => actual[key] !== expected[key])) throw new HttpRouteError("task scope differs from its original query", 422);
}

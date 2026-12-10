import {z} from "zod";
import type {DrawingDocumentIndexRecord, DrawingDocumentVectorRecord as DrawingDocumentIndexVector, DrawingDocumentMeasurementCandidate,
  DrawingDocumentMeasurementRequest, DrawingDocumentNativeRecordRef} from "#shared/applications";
import type {PlatformToolRun} from "../../core/runtime/platform_runtime_services.js";
import {recordValue, toolCall} from "./platform_core_runtime_tool_helpers.js";
import {PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL as TOOL} from "./platform_core_runtime_drawing_document_descriptor.js";
import type {DrawingDocumentIndexToolDependencies} from "./platform_core_runtime_drawing_document_index_tool.js";
import {pdfIndexSha} from "./platform_core_runtime_drawing_document_index_storage.js";
import {DrawingDocumentMeasurementError as Failure, PDF_MEASUREMENT_LIMITS as LIMITS,
  PDF_MEASUREMENT_SCHEMA, parseDrawingDocumentMeasurementRequest} from "./platform_core_runtime_drawing_document_measurement_contract.js";
import {openDrawingDocumentMeasurementSource} from "./platform_core_runtime_drawing_document_measurement_source.js";
import {MeasurementGeometryBudget, measurementPrimitives, measureNativeArea, measureNativeLength, pointInsideRoi,
  validateMeasurementRoi, type MeasurementPrimitive, type DrawingDocumentVerifiedRingClosure} from "./platform_core_runtime_drawing_document_measurement_geometry.js";
import {measurementMetersPerUnit, requireSingleMeasurementScale, validateMeasurementCalibration} from "./platform_core_runtime_drawing_document_measurement_calibration.js";
import {withDrawingHeavyWorker} from "./drawing_heavy_worker_admission.js";
import {certifyAdmittedDrawingDocumentSourcePath} from "./platform_core_runtime_drawing_document_path_proof_source.js";
import {DrawingDocumentPathProofError} from "./platform_core_runtime_drawing_document_path_proof_contract.js";

type SourcePathProof=Awaited<ReturnType<typeof certifyAdmittedDrawingDocumentSourcePath>>;
const sourceProofArtifacts=new WeakMap<DrawingDocumentMeasurementCandidate,SourcePathProof["artifact"][]>();

export function drawingDocumentMeasurementReferences(request: DrawingDocumentMeasurementRequest): DrawingDocumentNativeRecordRef[] {
  const selected = request.kind === "count" ? request.instances.flatMap(instance => instance.evidence)
    : request.kind === "length" ? request.segments.map(segment => segment.record)
    : request.rings.flatMap(ring => ring.segments.map(segment => segment.record));
  if (request.kind === "count") return selected;
  return [...selected, ...request.scaleContexts.flatMap(context => [context.primary, context.secondary].flatMap(distance =>
    [...distance.anchors.map(anchor => anchor.record), ...(distance.distanceTextRef ? [distance.distanceTextRef] : [])]))];
}
function vectorRows(rows: Map<string, DrawingDocumentIndexRecord>) {
  const result = new Map<string, DrawingDocumentIndexVector>();
  for (const [id, row] of rows) if (row.kind === "vector") result.set(id, row);
  return result;
}
/** Existing tool adapters may call this function only with server-owned Agent context and sealed refs. */
export async function measureDrawingDocumentSource(input: unknown, request: DrawingDocumentMeasurementRequest,
  dependencies: DrawingDocumentIndexToolDependencies, signal?: AbortSignal): Promise<DrawingDocumentMeasurementCandidate> {
  const parsed = parseDrawingDocumentMeasurementRequest(request);
  const outer = recordValue(input);
  for (const key of ["fileId", "expectedSourceSha256", "pageNumber", "indexResultId", "indexResultSha256"] as const)
    if (outer[key] !== parsed[key]) throw new Failure("outer_binding_mismatch", "The outer tool source/index/page binding differs from its measurement reference.");
  return withDrawingHeavyWorker(() => measureAdmittedDrawingDocumentSource(input, parsed, dependencies, signal), signal);
}
async function measureAdmittedDrawingDocumentSource(input: unknown, request: DrawingDocumentMeasurementRequest,
  dependencies: DrawingDocumentIndexToolDependencies, signal?: AbortSignal): Promise<DrawingDocumentMeasurementCandidate> {
  const source = await openDrawingDocumentMeasurementSource(input, request, dependencies, signal), manifest = source.manifest;
  if (!manifest.summary.complete || !manifest.summary.geometryComplete || !manifest.summary.clippingComplete || manifest.summary.unsupportedItemCount)
    throw new Failure("incomplete_native_index", "Measurement requires a complete native geometry/context index, never a page sample or capacity-limited prefix.");
  const rows = await source.readRecords(drawingDocumentMeasurementReferences(request)), budget = new MeasurementGeometryBudget(signal);
  const boundIdentity = [PDF_MEASUREMENT_SCHEMA, {sourceScope: source.source.sourceScope, projectId: source.source.projectId,
    resourceId: source.source.resourceId, fileId: source.source.fileId, sourceSha256: source.source.sourceSha256, sizeBytes: source.source.sizeBytes},
    request.indexResultId, request.indexResultSha256,
    source.manifestSha256, manifest.header.parserProfile, manifest.coordinateFrame];
  const bindingFingerprint = pdfIndexSha(JSON.stringify(boundIdentity));
  const base = {schemaVersion: PDF_MEASUREMENT_SCHEMA, status: "candidate" as const, requiresHumanReview: true as const,
    quantityEligible: false as const, kind: request.kind, source: source.source,
    index: {resultId: request.indexResultId, resultSha256: request.indexResultSha256, manifestSha256: source.manifestSha256,
      parserProfile: manifest.header.parserProfile}, coordinateFrame: manifest.coordinateFrame, actor: source.actor,
    createdAt: new Date().toISOString(), evidence: [...rows.values()].map(row => ({id: row.id, ordinal: row.ordinal}))};
  let candidate: DrawingDocumentMeasurementCandidate;
  const sourceProofs:Array<{ringId:string; certified:SourcePathProof}>=[];
  if (request.kind === "count") {
    validateMeasurementRoi(request.contextRoi, manifest.coordinateFrame, budget);
    const instances = new Set<string>(), records = new Set<string>();
    for (const instance of request.instances) {
      if (instances.has(instance.instanceId)) throw new Failure("duplicate_instance", "Manual component instance IDs must be distinct."); instances.add(instance.instanceId);
      for (const ref of instance.evidence) {
        if (records.has(ref.id)) throw new Failure("duplicate_instance_evidence", "A native evidence occurrence cannot be counted in multiple manual instance groups."); records.add(ref.id);
        const row = rows.get(ref.id)!;
        const corners: Array<[number, number]> = [[row.bounds[0], row.bounds[1]], [row.bounds[0], row.bounds[3]], [row.bounds[2], row.bounds[1]], [row.bounds[2], row.bounds[3]]];
        if (corners.some(p => !pointInsideRoi(p, request.contextRoi)))
          throw new Failure("outside_count_context", "A manual component evidence group lies outside its declared context.");
      }
    }
    const geometryFingerprint = pdfIndexSha(JSON.stringify([boundIdentity, request.contextRoi,
      request.instances.map(instance => ({instanceId: instance.instanceId, evidence: instance.evidence}))]));
    candidate = {...base, origin: "manual_grouped_instances", geometryFingerprint,
      measurementFingerprint: pdfIndexSha(JSON.stringify([geometryFingerprint, "manual-grouped-count.v1"])),
      candidateValue: instances.size, candidateUnit: "count", computationalBounds: {lower: instances.size, upper: instances.size,
        maxAbsoluteError: 0, scope: "native_geometry_numeric_only"}, manualInstances: request.instances,
      engine: {name: "source-bound-pdf-measurement", version: "1", algorithm: "manual-instance-groups-with-disjoint-native-occurrence-evidence"},
      limitations: ["Count is the number of explicitly authored manual instance groups, never PDF paths, primitives or text hits.",
        "Distinct PDF paint occurrences can describe one physical component; semantic duplicates still require human review.",
        "No component classification, professional approval, engineering eligibility or price is inferred."]};
  } else {
    const ids = new Set<string>();
    const calibrations = request.scaleContexts.map(context => {
      if (ids.has(context.id)) throw new Failure("duplicate_scale_context", "Scale context IDs must be distinct."); ids.add(context.id);
      return validateMeasurementCalibration(context, rows, manifest.coordinateFrame, bindingFingerprint, budget);
    });
    const calibration = calibrations.find(context => context.contextId === request.scaleContextId);
    if (!calibration) throw new Failure("no_calibration", "Choose an explicit checked scale context before measurement.");
    let primitives: MeasurementPrimitive[], interval;
    const vectors = vectorRows(rows);
    if (request.kind === "length") {
      const selected = new Set<string>();
      primitives = request.segments.flatMap(segment => {
        if (selected.has(segment.record.id)) throw new Failure("duplicate_geometry", "The same native segment cannot be measured twice."); selected.add(segment.record.id);
        const row = vectors.get(segment.record.id);
        if (!row) throw new Failure("not_native_vector", "Length must reference original native vector segments.");
        return measurementPrimitives(row, segment.reversed);
      });
      requireSingleMeasurementScale(primitives, calibration, calibrations, budget);
      interval = measureNativeLength(primitives, request.absoluteTolerancePagePoints ?? .01, budget);
    } else {
      let area;
      try{area=measureNativeArea(request.rings,vectors,request.fillRule,budget);}
      catch(error){
        if(!(error instanceof Failure)||error.code!=="open_contour")throw error;
        const closings=new Map<string,DrawingDocumentVerifiedRingClosure>();
        for(const ring of request.rings){
          const pieces=ring.segments.flatMap(segment=>{
            const row=vectors.get(segment.record.id);if(!row)throw error;
            return measurementPrimitives(row,segment.reversed);
          });
          const equal=(a:number[],b:number[])=>a.length===b.length&&a.every((n,i)=>n===b[i]);
          if(!pieces.length||pieces.slice(0,-1).some((p,i)=>!equal(p.points.at(-1)!,pieces[i+1]!.points[0]!)))throw error;
          if(equal(pieces.at(-1)!.points.at(-1)!,pieces[0]!.points[0]!))continue;
          if(ring.segments.some(s=>s.reversed)||sourceProofs.length>=2)
            throw new Failure("source_closure_unavailable","A source closing operator needs a complete source-order ring within the two-path proof policy.");
          budget.check();
          let certified:SourcePathProof;
          const binding={indexResultId:request.indexResultId,indexResultSha256:request.indexResultSha256,fileId:request.fileId,
            expectedSourceSha256:request.expectedSourceSha256,pageNumber:request.pageNumber,expectedPageFingerprint:request.expectedPageFingerprint,
            coordinateSpace:request.coordinateSpace};
          try{certified=await certifyAdmittedDrawingDocumentSourcePath(input,binding,ring.segments.map(s=>s.record),dependencies,
            {signal,worker:{timeoutMs:Math.max(1,Math.min(8000,budget.deadline-Date.now()))}});}
          catch(cause){if(signal?.aborted)throw cause;throw new Failure(cause instanceof DrawingDocumentPathProofError?cause.code:"source_closure_unavailable",
            "The original PDF closing operator could not be certified for this complete source ring; no closing edge was inferred.");}
          closings.set(ring.id,certified.closureForRing(ring.id));sourceProofs.push({ringId:ring.id,certified});
        }
        if(!closings.size)throw error;
        area=measureNativeArea(request.rings,vectors,request.fillRule,budget,closings);
        if(area.usedSourceClosures.length!==closings.size)throw new Failure("source_closure_mismatch","Every certified closing operator must be used by its exact source ring.");
      }
      primitives = area.primitives; interval = area.interval;
      requireSingleMeasurementScale(primitives, calibration, calibrations, budget);
    }
    const geometryFingerprint = pdfIndexSha(JSON.stringify([boundIdentity, request.kind,
      request.kind === "length" ? request.segments : {fillRule: request.fillRule, rings: request.rings},
      primitives.map(p => ({shape: p.shape, points: p.points})),
      sourceProofs.map(({ringId,certified})=>({ringId,pathId:certified.proof.path.pathId,certificateFingerprint:certified.certificateFingerprint,
        nativeRecordsSha256:certified.proof.path.nativeRecordsSha256,points:certified.proof.path.closure.points}))]));
    const factor = calibration.metersPerPagePoint / measurementMetersPerUnit[calibration.outputUnit], conversion = request.kind === "area" ? factor ** 2 : factor;
    const value = interval.value * conversion, conversionGuard = 128 * Number.EPSILON * Math.max(1, value);
    const lower = Math.max(0, interval.lower * conversion - conversionGuard), upper = interval.upper * conversion + conversionGuard;
    if (![lower, upper, value].every(Number.isFinite)) throw new Failure("numeric_limit", "The calibrated candidate exceeded finite numeric bounds.");
    candidate = {...base, origin: "native_geometry_manually_calibrated", geometryFingerprint,
      measurementFingerprint: pdfIndexSha(JSON.stringify([geometryFingerprint, calibrations.map(c => c.fingerprint), request.scaleContextId,
        request.kind === "length" ? request.absoluteTolerancePagePoints ?? .01 : "exact-signed-area.v1"])),
      candidateValue: value, candidateUnit: request.kind === "area" ? `${calibration.outputUnit}2` : calibration.outputUnit,
      computationalBounds: {lower, upper, maxAbsoluteError: Math.max(value - lower, upper - value), scope: "native_geometry_numeric_only"},
      pageGeometry: {value: interval.value, lower: interval.lower, upper: interval.upper, unit: request.kind === "area" ? "pt2" : "pt"},
      calibration, ...(request.kind === "area" ? {areaBoundary: {mode: request.boundaryMode, fillRule: request.fillRule, rings: request.rings}} : {}),
      ...(sourceProofs.length?{sourceClosures:sourceProofs.map(({ringId,certified},artifactIndex)=>({ringId,pathId:certified.proof.path.pathId,
        origin:"source_close_operator" as const,points:certified.proof.path.closure.points,certificateFingerprint:certified.certificateFingerprint,
        authorityFingerprint:certified.authorityFingerprint,nativeRecordsSha256:certified.proof.path.nativeRecordsSha256,
        sourceSha256:source.source.sourceSha256,pageFingerprint:manifest.coordinateFrame.pageFingerprint,indexResultId:request.indexResultId,
        indexResultSha256:request.indexResultSha256,indexManifestSha256:source.manifestSha256,artifactIndex,artifactSha256:certified.artifact.payload.sha256}))}:{}),
      engine: {name: "source-bound-pdf-measurement", version: "1", algorithm: interval.algorithm},
      limitations: ["Native source geometry and manually declared uniform calibration are candidate evidence, not approved engineering quantities.",
        "Two independent distances check scale agreement; they cannot prove absence of every shear, distortion or unreported scale region.",
        "Computational intervals exclude drawing fidelity, manual anchor/known-distance uncertainty and physical construction tolerances.",
        request.kind === "length" ? "Length sums explicitly selected source segments; it adds no implicit close-path edge and infers no pipe or wall centreline."
          : sourceProofs.length?`Area includes ${sourceProofs.length} closing edge(s) certified from the original PDF source operator and complete sealed native path. No endpoint continuity was used to infer closure.`
            : "Area uses explicit manual source boundaries and declared holes/fill rule; it does not infer rooms or reproduce arbitrary clipped PDF paint.",
        "Clip/group geometry that this engine cannot certify is refused; native evidence remains immutable.",
        "Source/index/calibration/geometry changes produce a different fingerprint; presentation rotation, labels and colours do not authorize measurement."]};
  }
  if (Buffer.byteLength(JSON.stringify(candidate)) > LIMITS.resultBytes) throw new Failure("result_limit", "The measurement candidate exceeds its fixed evidence result limit.");
  signal?.throwIfAborted(); await source.revalidate(); signal?.throwIfAborted();
  for(const {certified}of sourceProofs){await certified.revalidate();signal?.throwIfAborted();}
  sourceProofArtifacts.set(candidate,sourceProofs.map(p=>p.certified.artifact));
  return candidate;
}

/** Not registered here: root owns the central descriptor/dispatch and publication. */
export async function createDrawingDocumentMeasurementToolRun(input: unknown, dependencies: DrawingDocumentIndexToolDependencies,
  options: {signal?: AbortSignal} = {}): Promise<PlatformToolRun> {
  const completed = (result: Record<string, unknown>, summary: string): PlatformToolRun => ({tool: TOOL, call: toolCall(TOOL, input, summary), result});
  try {
    const request = parseDrawingDocumentMeasurementRequest(recordValue(input).measurement);
    const candidate = await measureDrawingDocumentSource(input, request, dependencies, options.signal);
    return completed({ok: true, kind: "drawing_document_measurement", operation: "measure", candidate,
      artifacts: sourceProofArtifacts.get(candidate)??[], requiresHumanReview: true, quantityEligible: false}, "Calculated a source-bound, manually calibrated PDF measurement candidate for human review.");
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return completed({ok: false, kind: "drawing_document_measurement", operation: "measure",
      code: error instanceof Failure ? error.code : error instanceof z.ZodError ? "invalid_request" : "unavailable",
      error: error instanceof z.ZodError ? "The native measurement request violates its bounded source/geometry contract."
        : error instanceof Failure ? error.message : "The sealed native PDF measurement source or storage is unavailable.",
      artifacts: [], requiresHumanReview: true, quantityEligible: false}, "Source-bound PDF measurement did not produce a valid candidate.");
  }
}

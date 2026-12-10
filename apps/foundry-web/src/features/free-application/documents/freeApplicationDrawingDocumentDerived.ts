import type {CadReviewCoordinateFrame, PlatformApplicationLaunchResponse} from "#shared/applications";

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const sha = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
const id = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 200;
const uuid = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(value);
const integer = (value: unknown, min: number, max: number): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const same = (left: unknown, right: unknown): boolean => {
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && left.every((value, i) => same(value, right[i]));
  if (left && right && typeof left === "object" && typeof right === "object") {
    const a = object(left), b = object(right), keys = Object.keys(a); return keys.length === Object.keys(b).length && keys.every(key => same(a[key], b[key]));
  }
  return false;
};
function fail(): never {throw new Error("The native PDF candidate source, index, calibration or revision binding changed.");}
const bytes = (value: unknown, maximum: number) => {if (new TextEncoder().encode(JSON.stringify(value)).length > maximum) fail();};
const reference = (value: unknown) => {const ref = object(value); if (!id(ref.fileId) || !sha(ref.expectedSourceSha256) || !integer(ref.pageNumber, 1, 500)
  || !uuid(ref.indexResultId) || !sha(ref.indexResultSha256)) fail(); return ref;};
const nativeRef = (value: unknown) => {const ref = object(value); if (typeof ref.id !== "string" || !/^pdf-(?:vector|text|image|clip|context):[a-f0-9]{64}$/u.test(ref.id)
  || !integer(ref.ordinal, 0, 999999) || Object.keys(ref).some(key => !["id", "ordinal"].includes(key))) fail();};
const polygon = (value: unknown) => {if (!Array.isArray(value) || value.length < 3 || value.length > 64
  || value.some(point => !Array.isArray(point) || point.length !== 2 || point.some(n => !finite(n) || Math.abs(n) > 1_000_000))) fail();};
const segments = (value: unknown) => {if (!Array.isArray(value) || !value.length || value.length > 1024) fail();
  for (const item of value) {const segment = object(item); nativeRef(segment.record); if (segment.reversed !== undefined && typeof segment.reversed !== "boolean") fail();}};

/** The server resolves locators against immutable chunks; caller geometry never becomes measurement authority. */
export function validateDrawingDocumentDerivedRequest(input: Record<string, unknown>, allowedResources: readonly string[]) {
  const outer = reference(input);
  if (!id(input.sourceResourceId) || !allowedResources.includes(input.sourceResourceId) || input.rotation !== undefined && input.rotation !== 0) fail();
  if (input.operation === "measure") {
    bytes(input, 96 * 1024); const request = reference(input.measurement);
    if (["fileId", "expectedSourceSha256", "pageNumber", "indexResultId", "indexResultSha256"].some(key => outer[key] !== request[key])
      || request.schemaVersion !== "drawing-document-measurement.v1" || request.coordinateSpace !== "canonical" || !sha(request.expectedPageFingerprint)
      || !["length", "area", "count"].includes(String(request.kind))) fail();
    if (request.kind === "count") {
      polygon(request.contextRoi); if (request.duplicateOccurrencesReviewed !== true || !Array.isArray(request.instances) || !request.instances.length || request.instances.length > 100) fail();
      for (const item of request.instances) {const instance = object(item); if (!id(instance.instanceId) || typeof instance.label !== "string" || !instance.label || instance.label.length > 256
        || !Array.isArray(instance.evidence) || !instance.evidence.length || instance.evidence.length > 64) fail(); for (const ref of instance.evidence) nativeRef(ref);}
    } else {
      if (!id(request.scaleContextId) || !Array.isArray(request.scaleContexts) || !request.scaleContexts.length || request.scaleContexts.length > 8) fail();
      for (const item of request.scaleContexts) {const context = object(item); polygon(context.roi); if (!id(context.id) || context.uniformScaleAssumptionAcknowledged !== true) fail();
        for (const value of [context.primary, context.secondary]) {const distance = object(value); if (!finite(distance.knownDistance) || distance.knownDistance <= 0 || distance.knownDistance > 1e9
          || !["mm", "cm", "m", "in", "ft"].includes(String(distance.unit)) || !Array.isArray(distance.anchors) || distance.anchors.length !== 2) fail();
          for (const value of distance.anchors) {const anchor = object(value); nativeRef(anchor.record); if (!integer(anchor.pointIndex, 0, 3)) fail();}
          if (distance.distanceTextRef !== undefined) nativeRef(distance.distanceTextRef);}}
      if (request.kind === "length") segments(request.segments);
      else {if (request.boundaryMode !== "manual_source_boundary" || !["evenodd", "nonzero"].includes(String(request.fillRule)) || !Array.isArray(request.rings) || !request.rings.length || request.rings.length > 32) fail();
        for (const value of request.rings) {const ring = object(value); if (!id(ring.id) || !["outer", "hole"].includes(String(ring.role))) fail(); segments(ring.segments);}}
    }
    return;
  }
  bytes(input, 96 * 1024); const options = object(input.comparison), secondary = reference(options.secondary), pairing = object(options.sheetPairing), alignment = object(options.alignment);
  if (input.operation !== "compare" || !id(secondary.sourceResourceId) || !allowedResources.includes(secondary.sourceResourceId)
    || pairing.mode !== "manual" || typeof pairing.confirmed !== "boolean" || typeof pairing.note !== "string" || !pairing.note || pairing.note.length > 1000
    || !finite(options.coordinateTolerance) || options.coordinateTolerance < 0 || options.coordinateTolerance > 1
    || !["manual_affine", "unaligned"].includes(String(alignment.mode)) || typeof alignment.note !== "string" || !alignment.note || alignment.note.length > 1000
    || options.limit !== undefined && !integer(options.limit, 1, 128) || options.cursor !== undefined && (typeof options.cursor !== "string" || !options.cursor || options.cursor.length > 2048)) fail();
  if(options.signatureStorageProfile!==undefined){const storage=options.signatureStorageProfile;if(storage==="compact_unaligned_refs_v1"){if(alignment.mode!=="unaligned"||options.recordPairs!==undefined&&(!Array.isArray(options.recordPairs)||options.recordPairs.length!==0))fail();}else if(storage==="compact_aligned_signatures_v1"){if(pairing.confirmed!==true||alignment.mode!=="manual_affine"||alignment.confirmed!==true)fail();}else fail();}
  if (alignment.mode === "manual_affine") {
    if (typeof alignment.confirmed !== "boolean" || !Array.isArray(alignment.matrix) || alignment.matrix.length !== 6
      || alignment.matrix.some((n, i) => !finite(n) || Math.abs(n) > (i < 4 ? 1000 : 1_000_000))) fail();
    const matrix = alignment.matrix as number[]; if (Math.abs(matrix[0]! * matrix[3]! - matrix[1]! * matrix[2]!) < 1e-8) fail();
  }
}

function source(value: unknown, ref: Record<string, unknown>, launch: PlatformApplicationLaunchResponse) {
  const source = object(value); if (source.sourceScope !== "project_file" || source.projectId !== launch.binding.projectId
    || source.resourceId !== ref.sourceResourceId || !id(source.resourceId) || !launch.bridge.resourceIds.includes(source.resourceId)
    || source.fileId !== ref.fileId || source.sourceSha256 !== ref.expectedSourceSha256 || !integer(source.sizeBytes, 1, 32 * 1024 * 1024)) fail(); return source;
}

/** Identity and candidate-only guard for result presentation, independent of property order after PostgreSQL JSONB. */
export function filterDrawingDocumentDerivedResult(input: Record<string, unknown>, result: Record<string, unknown>, launch: PlatformApplicationLaunchResponse,
  frame: (value: unknown) => CadReviewCoordinateFrame): Record<string, unknown> {
  if (result.ok === false) return result;
  if (result.ok !== true || result.operation !== input.operation || result.quantityEligible !== false || result.requiresHumanReview !== true) fail();
  if (input.operation === "measure") {
    bytes(result, 100 * 1024); const request = object(input.measurement), candidate = object(result.candidate), index = object(candidate.index), bounds = object(candidate.computationalBounds);
    source(candidate.source, input, launch);
    if (result.kind !== "drawing_document_measurement" || candidate.schemaVersion !== "drawing-document-measurement.v1" || candidate.status !== "candidate"
      || candidate.requiresHumanReview !== true || candidate.quantityEligible !== false || candidate.kind !== request.kind || !finite(candidate.candidateValue) || candidate.candidateValue < 0
      || !sha(candidate.measurementFingerprint) || !sha(candidate.geometryFingerprint) || index.resultId !== input.indexResultId || index.resultSha256 !== input.indexResultSha256
      || !sha(index.manifestSha256) || typeof index.parserProfile !== "string" || !index.parserProfile || frame(candidate.coordinateFrame).pageFingerprint !== request.expectedPageFingerprint
      || frame(candidate.coordinateFrame).pageNumber !== input.pageNumber || !finite(bounds.lower) || !finite(bounds.upper) || !finite(bounds.maxAbsoluteError)
      || bounds.lower < 0 || bounds.lower > candidate.candidateValue || bounds.upper < candidate.candidateValue || bounds.maxAbsoluteError < 0 || bounds.scope !== "native_geometry_numeric_only"
      || !Array.isArray(candidate.evidence) || candidate.evidence.length > 1024) fail();
    for (const ref of candidate.evidence) nativeRef(ref);
    if (request.kind === "count") {if (candidate.origin !== "manual_grouped_instances" || candidate.candidateUnit !== "count"
      || !Array.isArray(request.instances) || candidate.candidateValue !== request.instances.length || !Number.isSafeInteger(candidate.candidateValue)
      || bounds.lower !== candidate.candidateValue || bounds.upper !== candidate.candidateValue || bounds.maxAbsoluteError !== 0
      || !same(candidate.manualInstances, request.instances)) fail();}
    else {const calibration = object(candidate.calibration), contexts = request.scaleContexts as unknown[], expected = object(contexts.find(value => object(value).id === request.scaleContextId));
      if (candidate.origin !== "native_geometry_manually_calibrated" || calibration.contextId !== request.scaleContextId
        || calibration.outputUnit !== object(expected.primary).unit || !sha(calibration.fingerprint) || !finite(calibration.metersPerPagePoint) || calibration.metersPerPagePoint <= 0
        || calibration.status !== "manually_declared_uniform_candidate" || !same(calibration.roi, expected.roi)
        || !same(object(calibration.primary).anchors, object(expected.primary).anchors) || !same(object(calibration.secondary).anchors, object(expected.secondary).anchors)
        || object(calibration.primary).knownDistance !== object(expected.primary).knownDistance || object(calibration.secondary).knownDistance !== object(expected.secondary).knownDistance
        || object(calibration.primary).unit !== object(expected.primary).unit || object(calibration.secondary).unit !== object(expected.secondary).unit
        || candidate.candidateUnit !== (request.kind === "area" ? `${calibration.outputUnit}2` : calibration.outputUnit)) fail();}
    return result;
  }
  bytes(result, 136 * 1024); const options = object(input.comparison), secondaryInput = object(options.secondary), comparison = object(result.comparison);
  const primary = source(result.source, input, launch), secondary = source(result.secondarySource, secondaryInput, launch);
  for (const [current, ref] of [[primary, input], [secondary, secondaryInput]]) {
    if (["sourceResourceId", "fileId", "expectedSourceSha256", "pageNumber", "indexResultId", "indexResultSha256"].some(key => current![key] !== ref![key])
      || !sha(current!.indexManifestSha256) || typeof current!.parserProfile !== "string" || frame(current!.coordinateFrame).pageNumber !== ref!.pageNumber) fail();
  }
  if (result.kind !== "drawing_document" || result.engineeringChangeProven !== false || comparison.schemaVersion !== "drawing-document-revision.v1"
    || comparison.quantityEligible !== false || comparison.requiresHumanReview !== true || comparison.engineeringChangeProven !== false || !sha(comparison.comparisonSha256)
    || !same(comparison.primary, primary) || !same(comparison.secondary, secondary) || !same(comparison.alignment, options.alignment) || !same(comparison.sheetPairing, options.sheetPairing)
    || comparison.coordinateTolerance !== options.coordinateTolerance || !Array.isArray(comparison.records) || comparison.records.length > Number(options.limit ?? 64)
    || typeof comparison.pageComplete !== "boolean" || comparison.pageComplete !== (comparison.nextCursor === null)
    || comparison.nextCursor !== null && (typeof comparison.nextCursor !== "string" || !comparison.nextCursor || comparison.nextCursor.length > 2048)) fail();
  const storage=object(comparison.coverage).signatureStorageProfile;
  if(storage!==options.signatureStorageProfile)fail();
  if(storage!==undefined){const alignment=object(comparison.alignment),pairing=object(comparison.sheetPairing);if(storage==="compact_unaligned_refs_v1"){if(alignment.mode!=="unaligned")fail();}else if(storage==="compact_aligned_signatures_v1"){if(pairing.confirmed!==true||alignment.mode!=="manual_affine"||alignment.confirmed!==true)fail();}else fail();}
  const ids = new Set<string>();
  for (const value of comparison.records) {const row = object(value); if (typeof row.id !== "string" || ids.has(row.id) || row.quantityEligible !== false || row.requiresHumanReview !== true
    || !["unchanged", "added", "removed", "geometry-change", "text-change", "style-change", "unpaired"].includes(String(row.status)) || !row.primary && !row.secondary) fail(); ids.add(row.id);
    if(storage==="compact_unaligned_refs_v1"&&(row.status!=="unpaired"||row.basis!=="unpaired"||!Array.isArray(row.changes)||row.changes.length!==0||Boolean(row.primary)===Boolean(row.secondary)))fail();
    for (const side of ["primary", "secondary"] as const) if (row[side]) {const ref = object(row[side]), origin = side === "primary" ? primary : secondary;
      if (ref.side !== side || typeof ref.recordId !== "string" || !/^pdf-(?:vector|text|image|clip|context):[a-f0-9]{64}$/u.test(ref.recordId)
        || !integer(ref.ordinal, 0, 999999) || ["fileId", "sourceSha256", "pageNumber", "indexResultId", "indexResultSha256", "indexManifestSha256"].some(key => ref[key] !== origin[key])
        || ref.pageFingerprint !== frame(origin.coordinateFrame).pageFingerprint) fail();}}
  return result;
}

/** A new storage profile needs an explicit current publication capability; omission retains the legacy path. */
export function assertDrawingDocumentComparisonStorageCapability(input:Record<string,unknown>,configuration:unknown):void {
  if(input.operation!=="compare")return;const profile=object(input.comparison).signatureStorageProfile;if(profile===undefined)return;
  const config=object(configuration);if(!["compact_unaligned_refs_v1","compact_aligned_signatures_v1"].includes(String(profile))||!Array.isArray(config.pdfNativeComparisonStorageProfiles)||!config.pdfNativeComparisonStorageProfiles.includes(profile)||!sha(config.pdfNativeOperationsReceiptSha256))throw new Error("The native comparison mode requires this application's qualified publication.");
}

import type {DrawingDocumentIndexManifest, DrawingDocumentIndexRecord, DrawingDocumentMeasurementBinding,
  DrawingDocumentNativeRecordRef} from "#shared/applications";
import {agentRuntimeFiltersFromAgentInput, projectAccessFromAgentInput, recordValue} from "./platform_core_runtime_tool_helpers.js";
import {createDrawingDocumentIndexToolRun, type DrawingDocumentIndexToolDependencies} from "./platform_core_runtime_drawing_document_index_tool.js";
import {readDrawingDocumentIndexChunk, readDrawingDocumentIndexManifest} from "./platform_core_runtime_drawing_document_index_storage.js";
import {DrawingDocumentMeasurementError as Failure, PDF_MEASUREMENT_LIMITS as LIMITS} from "./platform_core_runtime_drawing_document_measurement_contract.js";

/** All authority is obtained through the existing governed index query; refs are only untrusted locators. */
export async function openDrawingDocumentMeasurementSource(input: unknown, binding: DrawingDocumentMeasurementBinding,
  dependencies: DrawingDocumentIndexToolDependencies, signal?: AbortSignal) {
  const raw = recordValue(input), queryInput: Record<string, unknown> = {...raw, operation: "query", fileId: binding.fileId,
    expectedSourceSha256: binding.expectedSourceSha256, pageNumber: binding.pageNumber,
    indexResultId: binding.indexResultId, indexResultSha256: binding.indexResultSha256,
    rotation: 0, limit: 1};
  // Do not inherit caller filters/cursors or bind a measurement to a display-only rotated query.
  for (const name of ["bounds", "layer", "text", "kinds", "cursor"]) delete queryInput[name];
  const authorize = async () => {
    signal?.throwIfAborted();
    const guarded = recordValue((await createDrawingDocumentIndexToolRun(queryInput, dependencies, {signal})).result);
    if (guarded.ok !== true) throw new Failure("source_authority", "The original sealed PDF source/index is unavailable in the current actor, project and Agent scope.");
    const page = recordValue(guarded.query), frame = recordValue(page.coordinateFrame), source = recordValue(guarded.source);
    if (frame.pageFingerprint !== binding.expectedPageFingerprint || frame.pageNumber !== binding.pageNumber
      || page.indexResultId !== binding.indexResultId || source.fileId !== binding.fileId || source.sourceSha256 !== binding.expectedSourceSha256)
      throw new Failure("frame_mismatch", "The measurement reference differs from the immutable canonical source page.");
    return {source, manifestSha256: String(page.indexManifestSha256), frame};
  };
  const authorized = await authorize();
  const access = projectAccessFromAgentInput(input);
  if (!dependencies.getResult) throw new Failure("unavailable", "The sealed PDF result service is unavailable.");
  const origin = await dependencies.getResult(binding.indexResultId,
    {...agentRuntimeFiltersFromAgentInput(input), organizationId: access.organizationId, spaceId: access.spaceId});
  if (!origin || origin.resultId !== binding.indexResultId || origin.sha256 !== binding.indexResultSha256)
    throw new Failure("source_authority", "The original sealed index changed during measurement authorization.");
  const result = recordValue(origin.result), index = recordValue(result.index), artifacts = result.artifacts as unknown[];
  const artifact = recordValue(artifacts?.[Number(index.artifactIndex)]), payload = recordValue(artifact.payload);
  if (payload.sha256 !== authorized.manifestSha256 || index.manifestSha256 !== authorized.manifestSha256)
    throw new Failure("index_mismatch", "The measurement manifest differs from the authorized sealed index.");
  let manifest: DrawingDocumentIndexManifest;
  try {manifest = await readDrawingDocumentIndexManifest(dependencies.blobStore, payload, binding.expectedSourceSha256, binding.pageNumber, signal);}
  catch (error) {if (signal?.aborted) throw error; throw new Failure("index_integrity", "The sealed native PDF manifest failed integrity or schema validation.");}
  if (manifest.coordinateFrame.pageFingerprint !== binding.expectedPageFingerprint)
    throw new Failure("frame_mismatch", "The canonical measurement frame seal changed.");
  const identity = JSON.stringify(authorized);
  const revalidate = async () => {
    if (JSON.stringify(await authorize()) !== identity) throw new Failure("source_changed", "The current source, index or page frame changed during measurement.");
  };
  return {manifest, manifestSha256: authorized.manifestSha256, source: {
    sourceScope: "project_file" as const, fileName: String(authorized.source.fileName), sizeBytes: Number(authorized.source.sizeBytes),
    projectId: String(authorized.source.projectId), resourceId: String(authorized.source.resourceId),
    fileId: binding.fileId, sourceSha256: binding.expectedSourceSha256}, actor: access.actor!, revalidate,
    readRecords: (refs: DrawingDocumentNativeRecordRef[]) => readMeasurementRecords(manifest, refs, dependencies, signal)};
}

async function readMeasurementRecords(manifest: DrawingDocumentIndexManifest, refs: DrawingDocumentNativeRecordRef[],
  dependencies: DrawingDocumentIndexToolDependencies, signal?: AbortSignal): Promise<Map<string, DrawingDocumentIndexRecord>> {
  const unique = new Map<string, DrawingDocumentNativeRecordRef>();
  for (const ref of refs) {
    const previous = unique.get(ref.id);
    if (previous && previous.ordinal !== ref.ordinal) throw new Failure("record_mismatch", "The same source ID cannot refer to different ordinals.");
    unique.set(ref.id, ref);
  }
  if (unique.size > LIMITS.selectedRecords) throw new Failure("selection_limit", "The native measurement selection exceeds its fixed record limit.");
  const requested = new Map<number, DrawingDocumentNativeRecordRef[]>();
  for (const ref of unique.values()) {
    let lo = 0, hi = manifest.chunks.length - 1, found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1, chunk = manifest.chunks[mid]!;
      if (ref.ordinal < chunk.firstRecord) hi = mid - 1;
      else if (ref.ordinal >= chunk.firstRecord + chunk.recordCount) lo = mid + 1;
      else {found = mid; break;}
    }
    if (found < 0) throw new Failure("missing_record", "The source record ordinal is outside the sealed index.");
    requested.set(found, [...(requested.get(found) ?? []), ref]);
  }
  if (requested.size > LIMITS.readChunks) throw new Failure("requires_capacity", "The scattered selection exceeds the bounded native chunk-read limit.");
  let decoded = 0, selected = 0; const rows = new Map<string, DrawingDocumentIndexRecord>(), deadline = Date.now() + LIMITS.timeoutMs;
  for (const [index, references] of [...requested].sort((a, b) => a[0] - b[0])) {
    signal?.throwIfAborted();
    const chunk = manifest.chunks[index]!; decoded += chunk.decodedBytes;
    if (decoded > LIMITS.decodedReadBytes || Date.now() > deadline) throw new Failure("requires_capacity", "The bounded native measurement read exceeded its byte or time policy.");
    let records: DrawingDocumentIndexRecord[];
    try {records = await readDrawingDocumentIndexChunk(dependencies.blobStore, chunk, signal);}
    catch (error) {if (signal?.aborted) throw error; throw new Failure("index_integrity", "A selected native PDF chunk failed sealed integrity or schema validation.");}
    for (const ref of references) {
      const row = records[ref.ordinal - chunk.firstRecord];
      if (!row || row.id !== ref.id || row.ordinal !== ref.ordinal) throw new Failure("record_mismatch", "A requested source ID does not match its sealed index ordinal.");
      selected += Buffer.byteLength(JSON.stringify(row));
      if (selected > LIMITS.selectedBytes) throw new Failure("selection_limit", "The selected native measurement records exceed their byte limit.");
      rows.set(row.id, row);
    }
  }
  return rows;
}

import {z} from "zod";
import {isDeepStrictEqual} from "node:util";
import type {PlatformToolService, PlatformToolRun} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import type {PlatformProjectAccessOptions, PlatformProjectResourceFileRecord, PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {agentIdFromAgentInput, agentRuntimeFiltersFromAgentInput, projectAccessFromAgentInput,
  projectIdFromAgentInput, recordValue, toolCall} from "./platform_core_runtime_tool_helpers.js";
import type {PlatformCoreToolRunOptions, PlatformCoreToolServiceDependencies} from "./platform_core_runtime_tool_types.js";
import {PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL as TOOL} from "./platform_core_runtime_drawing_document_descriptor.js";
import {DRAWING_DOCUMENT_MAX_BYTES, DrawingDocumentCapacityError, DrawingDocumentBusyError} from "./platform_core_runtime_drawing_document_worker.js";
import {buildDrawingDocumentIndex, pdfIndexSha} from "./platform_core_runtime_drawing_document_index_storage.js";
import {prepareDrawingDocumentApplicationSourceFence} from "./drawing_document_application_scope.js";
import {prepareFoundryPooledIndexProduction, buildFoundryPooledIndexAdmitted,
  type FoundryPooledIndexApplicationAuthority, type FoundryPooledIndexPolicyLoader} from "./drawing_document_pooled_index_producer.js";
import {openFoundryDrawingDocumentStoredIndex, closeFoundryDrawingDocumentStoredIndex,
  type FoundryDrawingDocumentStoredIndex} from "./drawing_document_stored_index_adapter.js";
import {drawingDocumentQuerySchema, queryDrawingDocumentIndex} from "./platform_core_runtime_drawing_document_index_query.js";
import {readDrawingDocumentNativePath} from "./platform_core_runtime_drawing_document_index_path.js";
import {drawingDocumentNativePathRequestSchema, DRAWING_DOCUMENT_NATIVE_PATH_LIMITS, DRAWING_DOCUMENT_NATIVE_PATH_PROFILE,
  DRAWING_DOCUMENT_NATIVE_PATH_EXTRACTION_RECEIPT} from "./platform_core_runtime_drawing_document_index_path_contract.js";
import {analyzeDrawingDocumentHybrid, drawingDocumentHybridRequestSchema, DrawingDocumentHybridCapacityError} from "./platform_core_runtime_drawing_document_hybrid.js";
import {snapshotDrawingDocumentResult, sameDrawingDocumentResultSnapshot} from "./drawing_document_result_snapshot.js";

import type {DrawingDocumentTextDirectoryProducerQualification} from "./platform_core_runtime_drawing_document_text_directory.js";
const sourceRequest = z.object({operation: z.enum(["index", "query", "search", "analyze"]), fileId: z.string().min(1).max(200),
  expectedSourceSha256: z.string().regex(/^[a-f0-9]{64}$/u), pageNumber: z.number().int().min(1).max(500).default(1)});
export interface DrawingDocumentIndexToolDependencies extends Pick<PlatformCoreToolServiceDependencies, "projects"> {
  blobStore: PlatformBlobStore;
  /** Server-issued policy only; no public request field selects a storage codec. */
  pooledIndexProducerPolicy?: FoundryPooledIndexPolicyLoader;
  resolveApplicationAuthority?: (input: unknown) => Promise<FoundryPooledIndexApplicationAuthority | null>;
  textDirectoryProducerQualifications?:readonly DrawingDocumentTextDirectoryProducerQualification[];
  getResult?: PlatformToolService["getResult"];
  /** Server configuration only, never read from the public tool input. */
  blobNamespace?: string;
  locateFile: (projects: PlatformProjectService, projectId: string, fileId: string, access: PlatformProjectAccessOptions,
    resourceId?: string) => Promise<{resourceId: string; file: PlatformProjectResourceFileRecord}>;
}

/** Uses the existing read-only tool and server-owned source authority; no arbitrary client blob or path is accepted. */
export async function createDrawingDocumentIndexToolRun(input: unknown, dependencies: DrawingDocumentIndexToolDependencies,
  options: PlatformCoreToolRunOptions = {}): Promise<PlatformToolRun> {
  const completed = (result: Record<string, unknown>, summary: string): PlatformToolRun => ({tool: TOOL, call: toolCall(TOOL, input, summary), result});
  try {
    options.signal?.throwIfAborted();
    const blobNamespace = dependencies.blobNamespace ?? process.env.PLATFORM_PRESET_ID ?? "foundry-platform";
    const pooledPolicyLoader = dependencies.pooledIndexProducerPolicy;
    const resolveApplicationAuthority = dependencies.resolveApplicationAuthority, locateFile = dependencies.locateFile;
    const getResult = dependencies.getResult?.bind(dependencies);
    const record = recordValue(input), request = sourceRequest.parse(record), projectId = projectIdFromAgentInput(input);
    const access = projectAccessFromAgentInput(input), projects = dependencies.projects?.();
    if (!projectId || !projects) throw new Error("PDF indexing requires the authorized project file service.");
    const resourceId = typeof record.sourceResourceId === "string" && record.sourceResourceId.trim() ? record.sourceResourceId.trim() : undefined;
    const selected = await locateFile.call(dependencies, projects, projectId, request.fileId, access, resourceId);
    if (selected.file.projectId !== projectId || selected.file.resourceId !== selected.resourceId || selected.file.fileId !== request.fileId
      || selected.file.sha256 !== request.expectedSourceSha256 || selected.file.sizeBytes < 1 || selected.file.sizeBytes > DRAWING_DOCUMENT_MAX_BYTES
      || !/\.pdf$/iu.test(selected.file.fileName) && selected.file.mimeType !== "application/pdf") throw new Error("The PDF index source changed or is unavailable.");
    if (record.nativePath !== undefined && request.operation !== "query") throw new Error("Native-path evidence is an opt-in sidecar of an ordinary native query only.");
    if (record.nativePath !== undefined && Buffer.byteLength(JSON.stringify(record.nativePath)) > DRAWING_DOCUMENT_NATIVE_PATH_LIMITS.requestBytes)
      throw new Error("The native-path request exceeds its fixed byte policy.");
    const nativePathRequest = record.nativePath === undefined ? undefined : drawingDocumentNativePathRequestSchema.parse(record.nativePath);
    const expectedBytes = selected.file.sizeBytes;
    const revalidateSource = async () => {
      options.signal?.throwIfAborted();
      const current = await locateFile.call(dependencies, projects, projectId, request.fileId, access, selected.resourceId);
      if (current.file.sha256 !== request.expectedSourceSha256 || current.file.sizeBytes !== expectedBytes
        || current.file.projectId !== projectId || current.file.resourceId !== selected.resourceId || current.file.fileId !== request.fileId)
        throw new Error("The original PDF was revised, removed or revoked during indexing.");
    };
    const source = {sourceScope: "project_file", projectId, resourceId: selected.resourceId, fileId: request.fileId,
      fileName: selected.file.fileName, sourceSha256: request.expectedSourceSha256, sizeBytes: expectedBytes};
    if (request.operation === "index") {
      const loadContent = async () => {
          const stored = await projects.readResourceFile(projectId, selected.resourceId, request.fileId, access);
          if (stored.file.projectId !== projectId || stored.file.resourceId !== selected.resourceId || stored.file.fileId !== request.fileId
            || stored.content.byteLength !== expectedBytes || stored.file.sizeBytes !== stored.content.byteLength
            || stored.file.sha256 !== request.expectedSourceSha256 || pdfIndexSha(stored.content) !== request.expectedSourceSha256)
            throw new Error("The PDF changed during the authorized index read.");
          return stored.content;
        };
      const policy = await pooledPolicyLoader?.();
      const producerSource = {organizationId: access.organizationId!, spaceId: access.spaceId!, actor: access.actor!, projectId,
        agentId: agentIdFromAgentInput(input) ?? "", sourceResourceId: selected.resourceId, fileId: request.fileId,
        sourceSha256: request.expectedSourceSha256, pageNumber: request.pageNumber, expectedBytes};
      const production = policy === undefined ? undefined : await prepareFoundryPooledIndexProduction({policy, blobNamespace,
        source: producerSource, sourceApplicationFence: prepareDrawingDocumentApplicationSourceFence(locateFile, producerSource),
        resolveApplicationAuthority: resolveApplicationAuthority ? () => resolveApplicationAuthority(input) : undefined,
        revalidateSource, signal: options.signal});
      const {manifest, payload} = production
        ? await buildFoundryPooledIndexAdmitted({production, blobStore: dependencies.blobStore, loadContent, signal: options.signal})
        : await buildDrawingDocumentIndex({textDirectoryProducerQualifications:dependencies.textDirectoryProducerQualifications,
          sourceSha256: request.expectedSourceSha256, pageNumber: request.pageNumber, expectedBytes,
          blobStore: dependencies.blobStore, signal: options.signal, revalidateSource, loadContent});
      return completed({ok: true, kind: "drawing_document", operation: "index", projectId, source,
        document: {format: "pdf", pageCount: manifest.header.pageCount, parser: "pymupdf", parserVersion: manifest.header.parserVersion},
        page: {...manifest.coordinateFrame, coordinateFrame: manifest.coordinateFrame},
        index: {schemaVersion: manifest.schemaVersion, parserProfile: manifest.header.parserProfile,
          manifestSha256: payload.sha256, artifactIndex: 0, summary: manifest.summary,
          ...("nativeTextDirectory" in manifest && manifest.nativeTextDirectory?{nativeTextDirectory:manifest.nativeTextDirectory}:{})},
        artifacts: [{kind: "drawing_document_index", sourceSha256: source.sourceSha256,
          pageFingerprint: manifest.coordinateFrame.pageFingerprint, pageNumber: request.pageNumber,
          coordinateFrame: manifest.coordinateFrame, payload}], quantityEligible: false,
        semanticExtraction: {available: false, status: "requires_document_model"},
        guidance: "Native vectors and text are preserved in independently sealed chunks. Query the index by page, viewport, layer or text; use manual calibration for engineering measurements. Parser or storage limits never justify a visual-model fallback."},
      "Indexed the complete available native PDF page evidence into bounded immutable chunks.");
    }
    if (!getResult) throw new Error("The sealed PDF index result service is unavailable.");
    if (request.operation === "analyze" && ["kinds", "layer", "text", "cursor", "limit", "scanRecords"].some(key => record[key] !== undefined))
      throw new Error("Regional analysis accepts an unfiltered sealed index and explicit bounds/grid, not search filters or continuation cursors.");
    const hybridRequest = request.operation === "analyze" ? drawingDocumentHybridRequestSchema.parse(record) : undefined;
    const query = drawingDocumentQuerySchema.parse({...record, pageNumber: request.pageNumber,
      ...(request.operation === "search" ? {kinds: ["text"]} : {})});
    if (request.operation === "search" && !query.text) throw new Error("Choose native text to search within this PDF page.");
    const filters = {...agentRuntimeFiltersFromAgentInput(input), organizationId: access.organizationId, spaceId: access.spaceId};
    const origin = await getResult(query.indexResultId, filters);
    const originalInput = recordValue(origin?.input), result = recordValue(origin?.result), originalSource = recordValue(result.source);
    const originalPageNumber = originalInput.pageNumber === undefined ? 1 : originalInput.pageNumber;
    const originalSourceResourceId = typeof originalInput.sourceResourceId === "string" && originalInput.sourceResourceId.trim() ? originalInput.sourceResourceId.trim() : undefined;
    if (!origin || origin.resultId !== query.indexResultId || origin.sha256 !== query.indexResultSha256
      || origin.projectId !== projectId || origin.tool.name !== TOOL.name || result.ok !== true || result.kind !== "drawing_document"
      || filters.resourceId && origin.resourceId !== filters.resourceId || filters.resourceType && origin.resourceType !== filters.resourceType
      || result.operation !== "index" || originalInput.operation !== "index" || originalInput.actor !== access.actor
      || originalInput.agentId !== agentIdFromAgentInput(input) || originalInput.fileId !== request.fileId
      || originalInput.expectedSourceSha256 !== request.expectedSourceSha256 || originalPageNumber !== request.pageNumber
      || originalSourceResourceId !== undefined && originalSourceResourceId !== selected.resourceId
      || originalSource.sourceScope !== "project_file"
      || originalSource.projectId !== projectId || originalSource.resourceId !== selected.resourceId
      || originalSource.fileId !== request.fileId || originalSource.sourceSha256 !== request.expectedSourceSha256
      || originalSource.sizeBytes !== expectedBytes) throw new Error("The sealed PDF index is outside this source, actor, project or Agent scope.");
    const index = recordValue(result.index), artifacts = Array.isArray(result.artifacts) ? result.artifacts : [];
    if (!Number.isSafeInteger(index.artifactIndex) || Number(index.artifactIndex) < 0 || Number(index.artifactIndex) >= artifacts.length)
      throw new Error("The PDF index result is missing its immutable manifest.");
    const artifact = recordValue(artifacts[Number(index.artifactIndex)]), payload = recordValue(artifact.payload);
    if (artifact.kind !== "drawing_document_index" || artifact.sourceSha256 !== request.expectedSourceSha256
      || artifact.pageNumber !== request.pageNumber || payload.sha256 !== index.manifestSha256)
      throw new Error("The index manifest differs from its sealed source reference.");
    const originSnapshot = snapshotDrawingDocumentResult(origin);
    let storedIndex: FoundryDrawingDocumentStoredIndex | undefined;
    try {
    storedIndex = await openFoundryDrawingDocumentStoredIndex({store: dependencies.blobStore, payload,
      sourceSha256: request.expectedSourceSha256, pageNumber: request.pageNumber, blobNamespace, signal: options.signal});
    const manifest = storedIndex.manifest;
    if (index.schemaVersion !== manifest.schemaVersion || index.parserProfile !== manifest.header.parserProfile
      || !isDeepStrictEqual(artifact.coordinateFrame, manifest.coordinateFrame))
      throw new Error("The index artifact and manifest page frame differ.");
    const legacyManifest = manifest.schemaVersion === "drawing-document-index.v1" ? manifest : undefined;
    if (nativePathRequest && !legacyManifest)
      throw new Error("Pooled v2 index storage is not admitted for native-path evidence. Use an existing sealed v1 index for that operation.");
    if (hybridRequest) {
      const hybrid = await analyzeDrawingDocumentHybrid({storedIndex,
        manifestSha256: String(payload.sha256), indexResultId: query.indexResultId, request: hybridRequest, signal: options.signal});
      // Close/drain before the final current source/index fence. A successful
      // result cannot outlive a permission change during asynchronous close.
      await closeFoundryDrawingDocumentStoredIndex(storedIndex);storedIndex=undefined;
      await revalidateSource();
      if (!sameDrawingDocumentResultSnapshot(await getResult(query.indexResultId, filters), originSnapshot))
        throw new Error("The sealed native PDF index changed or was revoked during regional analysis.");
      options.signal?.throwIfAborted();
      const result = {ok: true, kind: "drawing_document", operation: "analyze", projectId, source,
        page: {...hybrid.coordinateFrame, coordinateFrame: hybrid.coordinateFrame}, hybrid, artifacts: [], quantityEligible: false,
        requiresHumanReview: true, guidance: "Regional native evidence uses glyph bounds and affine raster footprints. Review raster or possible outlined text in a smaller ROI. The map does not prove painted visibility, complete transcription or OCR eligibility; keep the separately authorized native-first ROI/language gate."};
      if (Buffer.byteLength(JSON.stringify(result)) > 96 * 1024)
        throw new DrawingDocumentHybridCapacityError("The regional evidence map exceeds its bounded result size; choose a smaller grid.");
      return completed(result, `Analyzed ${hybrid.cells.length} source-bound PDF regions without re-parsing the source or running a model.`);
    }
    const page = await queryDrawingDocumentIndex({store: dependencies.blobStore, storedIndex,
      manifestSha256: String(payload.sha256), cursorBindingSha256: pdfIndexSha(JSON.stringify({projectId, actor: access.actor,
        organizationId: access.organizationId, spaceId: access.spaceId, agentId: agentIdFromAgentInput(input), runtime: filters,
        sourceResourceId: selected.resourceId, fileId: request.fileId, sourceSha256: request.expectedSourceSha256,
        indexResultId: query.indexResultId, indexResultSha256: query.indexResultSha256})), request: query, signal: options.signal});
    await revalidateSource();
    const queryResult: Record<string, unknown> = {ok: true, kind: "drawing_document", operation: request.operation, projectId, source,
      page: {...page.coordinateFrame, coordinateFrame: page.coordinateFrame}, query: page, artifacts: [], quantityEligible: false,
      semanticExtraction: {available: false, status: "requires_document_model"},
      guidance: "The query contains a bounded subset of the native index. Continue its cursor to load the remaining matching evidence. Original PDF object IDs are stable across viewport and extra rotation."};
    if (nativePathRequest) {
      // The ordinary query above is unchanged. Reserve only its remaining original 128KiB response budget.
      const remaining = Math.max(0, 128 * 1024 - Buffer.byteLength(JSON.stringify(queryResult)) - 32);
      const nativePathEvidence = await readDrawingDocumentNativePath({store: dependencies.blobStore, manifest: legacyManifest!, request: nativePathRequest,
        outputByteLimit: remaining, signal: options.signal, binding: {indexResultId: query.indexResultId, indexResultSha256: query.indexResultSha256,
          indexManifestSha256: String(payload.sha256), fileId: request.fileId, sourceSha256: request.expectedSourceSha256,
          pageNumber: request.pageNumber, pageFingerprint: manifest.coordinateFrame.pageFingerprint, coordinateFrame: manifest.coordinateFrame,
          parserProfile: manifest.header.parserProfile, extractionReceiptSha256: manifest.header.parserProfile === DRAWING_DOCUMENT_NATIVE_PATH_PROFILE
            ? DRAWING_DOCUMENT_NATIVE_PATH_EXTRACTION_RECEIPT : null}});
      // The sidecar transport is independently bound to the original opt-in request, never inferred from response geometry.
      if(nativePathRequest.transportProfile!==undefined&&nativePathEvidence.transportProfile!==nativePathRequest.transportProfile)
        throw new Error('The bounded native path transport differs from its original request.');
      queryResult.nativePath=nativePathEvidence;
      await revalidateSource();
      options.signal?.throwIfAborted();
      if (Buffer.byteLength(JSON.stringify(queryResult)) > 128 * 1024)
        throw new DrawingDocumentCapacityError("The native query and path evidence exceed the fixed combined response budget.");
    }
    if (!sameDrawingDocumentResultSnapshot(await getResult(query.indexResultId, filters), originSnapshot))
      throw new Error("The native query source index changed, was removed or revoked during the bounded read.");
    options.signal?.throwIfAborted();
    return completed(queryResult, `Read ${page.records.length} native PDF index records in the authorized page query.`);
    } finally {if (storedIndex) await closeFoundryDrawingDocumentStoredIndex(storedIndex);}
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return completed({ok: false, kind: "drawing_document", error: error instanceof z.ZodError ? "The PDF index request is invalid."
      : error instanceof Error ? error.message : "The PDF index capability failed.",
      ...(error instanceof DrawingDocumentCapacityError || error instanceof DrawingDocumentHybridCapacityError ? {capabilityStatus: error.code} : {}),
      ...(error instanceof DrawingDocumentBusyError ? {retryable: true, retryAfterMs: error.retryAfterMs} : {}),
      artifacts: [], quantityEligible: false}, "Project PDF indexing or query failed.");
  }
}

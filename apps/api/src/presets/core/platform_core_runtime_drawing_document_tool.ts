import {createHash} from "node:crypto";
import {z} from "zod";
import type {PlatformToolRun, PlatformToolService} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformBlobStore} from "../../core/persistence/platform_blob_store.js";
import type {PlatformProjectResourceFileRecord, PlatformProjectService} from "../../platform/projects/platform_project_contract.js";
import {projectAccessFromAgentInput, projectIdFromAgentInput, recordValue, toolCall} from "./platform_core_runtime_tool_helpers.js";
import type {PlatformCoreToolRunOptions, PlatformCoreToolServiceDependencies} from "./platform_core_runtime_tool_types.js";
import {PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL as TOOL} from "./platform_core_runtime_drawing_document_descriptor.js";
import {DRAWING_DOCUMENT_MAX_BYTES, runDrawingDocumentWorkerFromSource, DrawingDocumentCapacityError, DrawingDocumentBusyError} from "./platform_core_runtime_drawing_document_worker.js";
import {createDrawingDocumentIndexToolRun} from "./platform_core_runtime_drawing_document_index_tool.js";
import {createDrawingDocumentMeasurementToolRun} from "./platform_core_runtime_drawing_document_measurement_tool.js";
import {createSealedDrawingDocumentRevisionToolRun} from "./platform_core_runtime_drawing_document_revision_dispatch.js";
import {createDrawingDocumentVisualComparisonToolRun} from "./platform_core_runtime_drawing_document_visual_comparison.js";
import {runDrawingDocumentMetadataWorkerFromSource} from "./platform_core_runtime_drawing_document_metadata_worker.js";
import {createDrawingDocumentTextMatchToolRun} from "./platform_core_runtime_drawing_document_text_search.js";
import type {DrawingDocumentTextMatchDependencies} from "./platform_core_runtime_drawing_document_text_source.js";
import {DRAWING_DOCUMENT_TEXT_DIRECTORY_PRODUCER_QUALIFICATIONS} from "./platform_core_runtime_drawing_document_text_directory_profiles.js";
import {DRAWING_DOCUMENT_TEXT_PROFILE_QUALIFICATIONS} from "./platform_core_runtime_drawing_document_text_profiles.js";
import {restrictDrawingDocumentApplicationScope, DrawingDocumentApplicationScopeError,
  type DrawingDocumentApplicationScopeServices, type DrawingDocumentScopedFileLocator} from "./drawing_document_application_scope.js";

const requestSchema = z.object({
  operation: z.enum(["inspect", "page", "metadata"]).default("inspect"), fileId: z.string().min(1).max(200),
  expectedSourceSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  pageNumber: z.number().int().min(1).max(500).default(1), rotation: z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)]).default(0),
  pageStart: z.number().int().min(1).max(500).default(1), pageLimit: z.number().int().min(1).max(50).default(50)
});
const frameSchema = z.object({
  coordinateSystem: z.literal("page-points-y-up"), pageNumber: z.number().int().min(1).max(500),
  width: z.number().positive().max(1_000_000), height: z.number().positive().max(1_000_000),
  rotation: z.union([z.literal(0),z.literal(90),z.literal(180),z.literal(270)]),
  cropBox: z.tuple([z.number().finite(),z.number().finite(),z.number().finite(),z.number().finite()])
});

/** SHA of coordinates, distinct from the raw-file source SHA used everywhere else. */
export function drawingDocumentPageFingerprint(sourceSha256: string, frame: unknown): string {
  const parsed = frameSchema.parse(frame);
  return createHash("sha256").update(JSON.stringify({schemaVersion: "drawing-document-page-frame.v1", sourceSha256, ...parsed})).digest("hex");
}

async function locateFile(projects: PlatformProjectService, projectId: string, fileId: string, access: ReturnType<typeof projectAccessFromAgentInput>, resourceId?: string) {
  const metadataPort = resourceId ? projects.getResourceFileMetadata : undefined;
  if (resourceId && metadataPort !== undefined) {
    if (typeof metadataPort !== "function") throw new Error("The current file metadata service is unavailable.");
    const metadata = await metadataPort.call(projects, projectId, resourceId, fileId, access);
    if (!metadata) throw new Error("The PDF file is not available in the authorized project.");
    const file = structuredClone(metadata);
    if (file.projectId !== projectId || file.resourceId !== resourceId || file.fileId !== fileId
      || typeof file.sha256 !== "string" || !/^[a-f0-9]{64}$/u.test(file.sha256)
      || !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 0)
      throw new Error("The current file metadata returned a different source identity.");
    return {resourceId, file};
  }
  const matches: Array<{resourceId: string; file: PlatformProjectResourceFileRecord}> = [];
  const scanResource = async (id: string) => {
    let cursor: string | undefined;
    const seen = new Set<string>();
    for (let pageNumber = 0; pageNumber < 20; pageNumber++) {
      const page = await projects.listResourceFiles(projectId, id, {limit: 100, ...access, ...(cursor ? {cursor} : {})});
      for (const file of page.items) if (file.fileId === fileId) matches.push({resourceId: id, file});
      const next = page.page.nextCursor ?? undefined;
      if (!next) return;
      if (seen.has(next)) throw new Error("The project file directory did not advance.");
      seen.add(next); cursor = next;
    }
    throw new Error("The project file directory exceeds this capability's resolution limit.");
  };
  if (resourceId) await scanResource(resourceId);
  else {
    let cursor: string | undefined, visited = 0;
    const seen = new Set<string>();
    do {
      const page = await projects.listResources(projectId, {limit: 100, readShape: "directory", ...access, ...(cursor ? {cursor} : {})});
      for (const resource of page.items) {
        if (++visited > 1000) throw new Error("The project resource directory exceeds this capability's resolution limit.");
        const names = resource.fileNames ?? resource.files?.map(file => file.fileName) ?? [];
        if (names.length && !names.some(name => /\.pdf$/iu.test(name))) continue;
        await scanResource(resource.resourceId);
      }
      const next = page.page.nextCursor ?? undefined;
      if (!next) break;
      if (seen.has(next)) throw new Error("The project resource directory did not advance.");
      seen.add(next); cursor = next;
    } while (cursor);
  }
  const unique = new Map(matches.map(match => [match.resourceId, match]));
  if (unique.size !== 1) throw new Error(unique.size ? "The file identity is ambiguous across project resources." : "The PDF file is not available in the authorized project.");
  return [...unique.values()][0]!;
}
export {locateFile as locateDrawingDocumentFile};

type DrawingDocumentToolDependencies = Pick<PlatformCoreToolServiceDependencies, "projects"> & {
  blobStore: PlatformBlobStore; getResult?: PlatformToolService["getResult"];
  blobNamespace?: string;
  pooledIndexProducerPolicy?: PlatformCoreToolServiceDependencies["drawingDocumentPooledIndexPolicy"];
  agents?: DrawingDocumentApplicationScopeServices["agents"]; auth?: DrawingDocumentApplicationScopeServices["auth"];
};

export async function createDrawingDocumentToolRun(input: unknown, dependencies: DrawingDocumentToolDependencies,
  options: PlatformCoreToolRunOptions = {}): Promise<PlatformToolRun> {
  try {
    const scope = await restrictDrawingDocumentApplicationScope(input, {projects: () => dependencies.projects?.(),
      agents: () => dependencies.agents?.(), auth: () => dependencies.auth?.()}, locateFile, {signal: options.signal});
    const run = await runDrawingDocumentTool(input, {...dependencies, locateFile: scope.locateFile,
      resolveApplicationAuthority: async () => {
        await scope.revalidate();
        if (!scope.application) return null;
        if (!scope.allowedResourceIds) throw new DrawingDocumentApplicationScopeError("The current document App source capability is unavailable.");
        return {...scope.application, sourceResourceIds: [...scope.allowedResourceIds]};
      }}, options);
    if (recordValue(run.result).ok === true) await scope.revalidate();
    return run;
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return {tool: TOOL, call: toolCall(TOOL, input, "Project document authority is unavailable or changed."), result: {ok: false,
      kind: "drawing_document", operation: recordValue(input).operation ?? "inspect", quantityEligible: false, artifacts: [],
      ...(recordValue(input).operation === "search_matches" ? {code: "application_authority", requiresHumanReview: true} : {}),
      error: error instanceof DrawingDocumentApplicationScopeError ? error.message : "The project document authority changed or is unavailable."}};
  }
}

async function runDrawingDocumentTool(input: unknown,
  dependencies: DrawingDocumentToolDependencies & {locateFile: DrawingDocumentScopedFileLocator;
    textDirectoryProducerQualifications?:DrawingDocumentTextMatchDependencies["textDirectoryProducerQualifications"];
    resolveApplicationAuthority: DrawingDocumentTextMatchDependencies["resolveApplicationAuthority"]},
  options: PlatformCoreToolRunOptions = {}): Promise<PlatformToolRun> {
  const completed = (result: Record<string, unknown>, summary: string): PlatformToolRun => ({tool: TOOL, call: toolCall(TOOL, input, summary), result});
  dependencies={...dependencies,textDirectoryProducerQualifications:dependencies.textDirectoryProducerQualifications??DRAWING_DOCUMENT_TEXT_DIRECTORY_PRODUCER_QUALIFICATIONS};
  // Central dispatch already holds the document/OCR lease; the admitted search
  // wrapper must not acquire a second lease.
  if (recordValue(input).operation === "search_matches")
    return createDrawingDocumentTextMatchToolRun(input, {...dependencies, profileQualifications: DRAWING_DOCUMENT_TEXT_PROFILE_QUALIFICATIONS}, options);
  if (recordValue(input).operation === "measure")
    return createDrawingDocumentMeasurementToolRun(input, dependencies, options);
  if (recordValue(input).operation === "compare")
    return createSealedDrawingDocumentRevisionToolRun(input, dependencies, options);
  if (recordValue(input).operation === "compare_visual")
    return createDrawingDocumentVisualComparisonToolRun(input, dependencies, options);
  if (["index", "query", "search", "analyze"].includes(String(recordValue(input).operation)))
    return createDrawingDocumentIndexToolRun(input, dependencies, options);
  try {
    options.signal?.throwIfAborted();
    const record = recordValue(input), request = requestSchema.parse(record);
    const projectId = projectIdFromAgentInput(input), access = projectAccessFromAgentInput(input);
    if (!projectId) throw new Error("Project PDF access requires a verified project binding.");
    const projects = dependencies.projects?.();
    if (!projects) throw new Error("The project file service is unavailable.");
    const resourceId = typeof record.sourceResourceId === "string" && record.sourceResourceId.trim() ? record.sourceResourceId.trim() : undefined;
    let selected: Awaited<ReturnType<typeof locateFile>>;
    try { selected = await dependencies.locateFile(projects, projectId, request.fileId, access, resourceId); }
    catch { throw new Error("The PDF file is not available in the authorized project or its directory exceeds the supported limit."); }
    if (selected.file.sha256 !== request.expectedSourceSha256) throw new Error("The selected PDF SHA256 has changed; refresh the project file directory.");
    if (!/\.pdf$/iu.test(selected.file.fileName) && selected.file.mimeType !== "application/pdf") throw new Error("The selected project file is not a PDF document.");
    if (selected.file.sizeBytes > DRAWING_DOCUMENT_MAX_BYTES) throw new Error("The PDF exceeds the 32 MiB document-processing limit.");
    options.signal?.throwIfAborted();
    let stored!: Awaited<ReturnType<PlatformProjectService["readResourceFile"]>>;
    const loadContent=async()=>{
      try { stored = await projects.readResourceFile(projectId, selected.resourceId, request.fileId, access); }
      catch { throw new Error("The PDF file is not available in the authorized project."); }
      const readSha256 = createHash("sha256").update(stored.content).digest("hex");
      if (stored.file.projectId !== projectId || stored.file.resourceId !== selected.resourceId || stored.file.fileId !== request.fileId
        || readSha256 !== request.expectedSourceSha256 || stored.file.sha256 !== readSha256 || selected.file.sha256 !== readSha256
        || stored.content.byteLength !== stored.file.sizeBytes) throw new Error("The selected PDF identity or SHA256 changed during the read.");
      if (!stored.content.subarray(0, 1024).includes(Buffer.from("%PDF-"))) throw new Error("The selected file is not a PDF document.");
      return stored.content;
    };
    if(request.operation==="metadata"){
      const {metadata,supervisor}=await runDrawingDocumentMetadataWorkerFromSource(loadContent,selected.file.sizeBytes,
        {operation:"metadata",sourceSha256:request.expectedSourceSha256,
          ...(record.pageNumber!==undefined?{pageNumber:request.pageNumber}:{}),
          ...(record.pageStart!==undefined?{pageStart:request.pageStart}:{}),
          ...(record.pageLimit!==undefined?{pageLimit:request.pageLimit}:{})},options.signal);
      const current=await dependencies.locateFile(projects,projectId,request.fileId,access,selected.resourceId);
      if(current.resourceId!==selected.resourceId||current.file.sha256!==request.expectedSourceSha256||current.file.sizeBytes!==stored.content.length)
        throw new Error("The selected PDF identity or SHA256 changed during metadata inspection.");
      options.signal?.throwIfAborted();
      return completed({ok:true,kind:"drawing_document",operation:"metadata",projectId,
        source:{sourceScope:"project_file",projectId,resourceId:selected.resourceId,fileId:request.fileId,fileName:stored.file.fileName,
          sourceSha256:request.expectedSourceSha256,sizeBytes:stored.content.length},
        document:metadata.document,metadata,pages:metadata.pages,pageWindow:metadata.pageWindow,artifacts:[],quantityEligible:false,requiresHumanReview:true,
        nativeExtractionStatus:"not_attempted",resourceUsage:metadata.resourceUsage,supervisor,
        guidance:"Source-bound PDF metadata is a separate sidecar. Password-blocked and zero-page metadata do not authorize native extraction. Annotation geometry remains unclassified; default layer state does not prove visibility or implement layer toggling."},
        "Inspected current authorized PDF metadata without changing native geometry or index identifiers.");
    }
    const {metadata, image} = await runDrawingDocumentWorkerFromSource(loadContent,selected.file.sizeBytes,{...request,operation:request.operation},options.signal);
    const sha256=request.expectedSourceSha256;
    const source = {sourceScope: "project_file", projectId, resourceId: selected.resourceId, fileId: request.fileId,
      fileName: stored.file.fileName, sourceSha256: sha256, sizeBytes: stored.content.byteLength};
    const artifacts: Record<string, unknown>[] = [];
    let page: Record<string, unknown> | undefined;
    if (request.operation === "page") {
      const rawPage = recordValue(metadata.page), frame = frameSchema.parse(rawPage);
      if (frame.pageNumber !== request.pageNumber) throw new Error("The rendered PDF page does not match the requested page.");
      const pageFingerprint = drawingDocumentPageFingerprint(sha256, frame);
      const coordinateFrame = {...frame, pageFingerprint};
      page = {...rawPage, ...coordinateFrame, coordinateFrame};
      const blob = await dependencies.blobStore.write({collection: "tool-result-artifacts", content: image,
        fileName: `${pageFingerprint}.png`, mediaType: "image/png", metadata: {kind: "drawing_document_page", sourceSha256: sha256, pageFingerprint, pageNumber: frame.pageNumber}});
      options.signal?.throwIfAborted();
      artifacts.push({kind: "drawing_document_page", sourceSha256: sha256, pageFingerprint, pageNumber: frame.pageNumber,
        width: frame.width, height: frame.height, pixelWidth: recordValue(metadata.render).pixelWidth,
        pixelHeight: recordValue(metadata.render).pixelHeight, coordinateFrame,
        payload: {kind: "tool_result_artifact", blobRef: blob.blobRef, sha256: blob.sha256, sizeBytes: blob.sizeBytes, mediaType: "image/png"}});
    }
    return completed({ok: true, kind: "drawing_document", operation: request.operation, projectId, source,
      document: metadata.document, pages: metadata.pages, pageWindow: metadata.pageWindow, ...(page ? {page} : {}), artifacts,
      quantityEligible: false, semanticExtraction: {available: false, status: "requires_document_model"}, resourceUsage: metadata.resourceUsage,
      guidance: "Review the original rendered page. Digital text and path evidence are bounded source samples, not complete semantic coverage. PDF paths and page points are not engineering quantities. Calibrate manual measurements against a known drawing distance. Raster and outlined text require an explicitly connected OCR or vision service."},
      request.operation === "page" ? `Rendered authorized PDF page ${request.pageNumber} for manual review.` : "Inspected the authorized PDF page directory.");
  } catch (error) {
    if (options.signal?.aborted) throw error;
    const message = error instanceof z.ZodError ? "The drawing document input or page frame is invalid." : error instanceof Error ? error.message : "The document capability failed.";
    return completed({ok: false, kind: "drawing_document", error: message, ...(error instanceof DrawingDocumentCapacityError ? {capabilityStatus:error.code}:{}),
      ...(error instanceof DrawingDocumentBusyError?{retryable:true,retryAfterMs:error.retryAfterMs}:{}),artifacts: [], quantityEligible: false}, "Project PDF inspection failed.");
  }
}

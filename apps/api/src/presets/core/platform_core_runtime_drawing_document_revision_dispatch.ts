import type {PlatformToolRun} from "../../core/runtime/platform_runtime_services.js";
import type {PlatformCoreToolRunOptions} from "./platform_core_runtime_tool_types.js";
import {createDrawingDocumentRevisionToolRun} from "./platform_core_runtime_drawing_document_revision_tool.js";
import type {DrawingDocumentRevisionDependencies} from "./platform_core_runtime_drawing_document_revision_access.js";
import {parseDrawingDocumentRevisionRequest} from "./platform_core_runtime_drawing_document_revision_contract.js";
import {agentIdFromAgentInput, agentRuntimeFiltersFromAgentInput, projectAccessFromAgentInput, recordValue, toolCall} from "./platform_core_runtime_tool_helpers.js";
import {pdfIndexSha} from "./platform_core_runtime_drawing_document_index_storage.js";
import {openDrawingDocumentCursor, sealDrawingDocumentCursor} from "./drawing_document_cursor.js";
import {PLATFORM_AGENT_INSPECT_DRAWING_DOCUMENT_TOOL as TOOL} from "./platform_core_runtime_drawing_document_descriptor.js";

/** Preserve the frozen comparison engine while authenticating its opaque continuation at the external boundary. */
export async function createSealedDrawingDocumentRevisionToolRun(input: unknown, dependencies: DrawingDocumentRevisionDependencies,
  options: PlatformCoreToolRunOptions = {}): Promise<PlatformToolRun> {
  try {
    const raw = recordValue(input), request = parseDrawingDocumentRevisionRequest(raw), access = projectAccessFromAgentInput(input);
    const filters = {...request.comparison}; delete filters.cursor; delete filters.limit;
    const bindingSha256 = pdfIndexSha(JSON.stringify({actor: access.actor, organizationId: access.organizationId, spaceId: access.spaceId,
      agentId: agentIdFromAgentInput(input), runtime: agentRuntimeFiltersFromAgentInput(input),
      primary: {sourceResourceId: request.sourceResourceId, fileId: request.fileId, expectedSourceSha256: request.expectedSourceSha256,
        pageNumber: request.pageNumber, indexResultId: request.indexResultId, indexResultSha256: request.indexResultSha256}, filters}));
    let inner: string | undefined;
    if (request.comparison.cursor) {
      const opened = openDrawingDocumentCursor("native-revision", bindingSha256, request.comparison.cursor);
      if (Object.keys(opened).join(",") !== "continuation" || typeof opened.continuation !== "string" || !opened.continuation || opened.continuation.length > 2048)
        throw new Error("Invalid PDF revision continuation."); inner = opened.continuation;
    }
    const comparison = {...request.comparison}; delete comparison.cursor; if (inner) comparison.cursor = inner;
    const run = await createDrawingDocumentRevisionToolRun({...raw, comparison}, dependencies, options);
    const result = recordValue(run.result), page = recordValue(result.comparison);
    if (result.ok === true && typeof page.nextCursor === "string") page.nextCursor = sealDrawingDocumentCursor("native-revision", bindingSha256, {continuation: page.nextCursor});
    return {...run, call: toolCall(run.tool, input, run.call.resultSummary)};
  } catch (error) {
    if (options.signal?.aborted) throw error;
    return {tool: TOOL, call: toolCall(TOOL, input, "PDF revision continuation or source binding is invalid."),
      result: {ok: false, kind: "drawing_document", operation: "compare", error: "The revision cursor or request changed; start a fresh comparison against both authorized indices.",
        artifacts: [], requiresHumanReview: true, quantityEligible: false, engineeringChangeProven: false}};
  }
}

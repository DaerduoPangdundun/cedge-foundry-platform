import type { PlatformMemoryService, PlatformToolRun } from "../../core/runtime/platform_runtime_services.js";
import { PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL } from "./platform_core_runtime_seed.js";
import type { PlatformCoreToolRunOptions, PlatformCoreToolServiceDependencies } from "./platform_core_runtime_tool_types.js";
import { mapPlatformCoreCatalogFanout } from "./platform_core_runtime_concurrency.js";
import { verifiedPlatformObjectAccess } from "../../platform/identity/access/platform_verified_object_access.js";
import { readPlatformModelAccessContext } from "../../platform/model-resources/platform_model_access_context.js";
import {
  firstStringValue,
  numberLimit,
  projectAccessFromAgentInput,
  projectIdFromAgentInput,
  projectIdsFromAgentInput,
  queryFromAgentInput,
  recordValue,
  stringValue,
  throwIfAborted,
  toolCall
} from "./platform_core_runtime_tool_helpers.js";

function combineLongTurnMemorySearchResponses(
  responses: Array<Awaited<ReturnType<PlatformMemoryService["searchLongTurn"]>>>,
  query: string,
  datasetId: string | undefined,
  indexId: string | undefined,
  limit: number
) {
  const retrievalModes = Array.from(new Set(responses.map((response) => response.retrieval).filter(Boolean)));
  const results = responses
    .flatMap((response) => response.results ?? [])
    .sort((left, right) =>
      (right.score ?? 0) - (left.score ?? 0) ||
      String(right.updatedAt ?? "").localeCompare(String(left.updatedAt ?? "")) ||
      left.chunkId.localeCompare(right.chunkId)
    )
    .slice(0, limit);
  const first = responses[0];
  return {
    ok: true,
    query: first?.query ?? query,
    ...(datasetId ? { datasetId } : {}),
    ...(first?.organizationId ? { organizationId: first.organizationId } : {}),
    ...(first?.spaceId ? { spaceId: first.spaceId } : {}),
    indexId,
    retrieval: retrievalModes.includes("vector") ? "vector" : "keyword",
    results
  };
}

export async function createLongTurnMemoryToolRun(
  input: unknown,
  dependencies: PlatformCoreToolServiceDependencies,
  runOptions: PlatformCoreToolRunOptions = {}
): Promise<PlatformToolRun> {
  throwIfAborted(runOptions.signal);
  const record = recordValue(input);
  const memory = dependencies.memory?.();
  const projects = dependencies.projects?.();
  const query = queryFromAgentInput(input);
  const limit = numberLimit(record.limit, 5, 12);
  const projectLimit = numberLimit(record.projectLimit, 8, 20);
  const datasetId = stringValue(record.datasetId);
  const projectId = projectIdFromAgentInput(input);
  const requestedScope = stringValue(record.scope);
  const accountScope = requestedScope === "account" || requestedScope === "all" || requestedScope === "cross_project";
  const credentialActor = recordValue(record.credentialActor);
  const verified = verifiedPlatformObjectAccess(input);
  const modelAccess = verified ? readPlatformModelAccessContext(verified) : undefined;
  const organizationId = verified?.organizationId ?? firstStringValue(record.organizationId, credentialActor.organizationId) ?? "platform";
  const spaceId = verified?.spaceId ?? firstStringValue(record.spaceId, credentialActor.spaceId) ?? "platform-default";
  const indexId = stringValue(record.indexId);
  const toolConfig = recordValue(record.toolConfig);
  const memoryResourceId = firstStringValue(record.memoryResourceId, toolConfig.memoryResourceId);
  const memoryResourceType = firstStringValue(record.memoryResourceType, toolConfig.memoryResourceType);
  let projectIds = accountScope ? projectIdsFromAgentInput(input) : [projectId].filter((value): value is string => Boolean(value));
  if (accountScope && !projectIds.length && projects) {
    const visibleProjects = await projects.listProjects({
      limit: projectLimit,
      status: "active",
      ...projectAccessFromAgentInput(input)
    });
    projectIds = visibleProjects.items.map((project) => project.projectId).slice(0, projectLimit);
  }
  if (!memory || !projectIds.length) {
    return {
      tool: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL,
      call: toolCall(
        PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL,
        input,
        !memory
          ? "Long-turn memory service is unavailable for this runtime."
          : "Long-turn memory search requires a projectId or account projectIds scope."
      ),
      result: {
        ok: false,
        query,
        datasetId,
        projectId,
        scope: accountScope ? "account" : "current_project",
        ...(accountScope ? { projectIds } : {}),
        indexId,
        results: [],
        error: !memory ? "memory service unavailable" : "missing projectId"
      }
    };
  }
  const responses = await mapPlatformCoreCatalogFanout(
    projectIds,
    (visibleProjectId) => memory.searchLongTurn(query, datasetId, limit, {
      organizationId,
      spaceId,
      projectId: visibleProjectId,
      ...(memoryResourceId && !accountScope ? { resourceId: memoryResourceId } : {}),
      ...(memoryResourceType && !accountScope ? { resourceType: memoryResourceType } : {}),
      indexId
    }, { signal: runOptions.signal, modelAccess })
  );
  throwIfAborted(runOptions.signal);
  const response = accountScope
    ? combineLongTurnMemorySearchResponses(responses, query, datasetId, indexId, limit)
    : responses[0]!;
  const currentProjectId = accountScope ? undefined : responses[0]?.projectId ?? projectIds[0];
  const rows = response.results.map((result, index) => ({
    rank: index + 1,
    score: result.score,
    datasetId: result.datasetId,
    projectId: result.projectId,
    documentId: result.documentId,
    title: result.documentTitle,
    chunkId: result.chunkId,
    sourceUri: result.sourceUri,
    text: result.text,
    embeddingStatus: result.embedding?.status,
    embeddingModelId: result.embedding?.modelId,
    embeddingDim: result.embedding?.dim
  }));
  return {
    tool: PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL,
    call: toolCall(
      PLATFORM_AGENT_SEARCH_LONG_TURN_MEMORY_TOOL,
      input,
      `Retrieved ${rows.length} long-turn memory chunk(s) from ${datasetId ?? (accountScope ? "visible account datasets" : "visible current-project datasets")} using ${response.retrieval} search.`
    ),
    result: {
      ok: true,
      query: response.query,
      ...(response.datasetId ?? datasetId ? { datasetId: response.datasetId ?? datasetId } : {}),
      retrieval: response.retrieval,
      scope: accountScope ? "account" : "current_project",
      ...(accountScope ? { projectIds } : { projectId: currentProjectId }),
      indexId: response.indexId ?? indexId,
      columns: ["rank", "score", "documentId", "title", "text", "embeddingStatus"],
      rows,
      results: response.results
    }
  };
}

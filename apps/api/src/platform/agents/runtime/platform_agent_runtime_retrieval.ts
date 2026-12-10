import type {
  PlatformLongTurnMemoryAccessScope,
  PlatformLongTurnMemorySearchResponse
} from "#shared";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentRetrievalContextBinding,
  PlatformAgentRunRequest,
  PlatformAgentToolBinding
} from "#shared/agents";
import type { PlatformObjectSetAccessRequest } from "#shared/objects";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import {
  PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
  isPlatformAgentSessionScopedToolName
} from "../awareness/platform_agent_awareness_tool_names.js";
import type {
  PlatformAgentStudioServiceOptions
} from "../platform_agent_contract.js";
import { renderFullDocumentContext } from "../context/platform_agent_document_context.js";
import {
  normalizeAgentRetrievalContexts
} from "../models/platform_agent_model.js";
import { loadOntologyRetrievalContext } from "../context/platform_agent_ontology_context.js";
import { loadFunctionRetrievalContext } from "../context/platform_agent_function_retrieval.js";
import {
  agentToolBindings,
  recordValue,
  runtimeProgress,
  stringValue
} from "./platform_agent_runtime_tools.js";
import type {
  PlatformAgentRuntimeHooks
} from "./platform_agent_runtime_types.js";
import {
  PLATFORM_AGENT_SESSION_MODEL_TOOL_BINDINGS
} from "../sessions/platform_agent_session_tools.js";

export const AUTOMATIC_RETRIEVAL_DEFAULT_INDEX_ID = "platform_long_turn_memory";
export const AUTOMATIC_RETRIEVAL_DEFAULT_LIMIT = 8;
export const AUTOMATIC_RETRIEVAL_DEFAULT_MAX_CONTEXT_CHARS = 10_000;

export function boundedRuntimeInteger(value: number | undefined, fallback: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(Number(value))));
}

export function boundedRuntimeNumber(value: number | undefined, fallback: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Number(value)));
}

export function disabledRuntimeToolNames(request: PlatformAgentRunRequest): string[] {
  return Array.from(new Set((request.disabledRuntimeToolNames ?? [])
    .map((toolName) => typeof toolName === "string" ? toolName.trim() : "")
    .filter(Boolean)));
}

export function isVoiceInteraction(request: PlatformAgentRunRequest): boolean {
  return request.interactionMode === "voice";
}

export function applyDisabledRuntimeToolNames(
  bindings: PlatformAgentToolBinding[],
  disabledToolNames: string[]
): PlatformAgentToolBinding[] {
  if (!disabledToolNames.length) return bindings;
  const disabled = new Set(disabledToolNames);
  return bindings.filter((binding) => !disabled.has(binding.toolName));
}

export function runtimeAgentToolBindings(
  draft: PlatformAgentDraftRecord,
  disabledToolNames: string[]
): PlatformAgentToolBinding[] {
  return applyDisabledRuntimeToolNames(agentToolBindings(draft), disabledToolNames);
}

export function automaticRetrievalBindings(
  draft: PlatformAgentDraftRecord,
  request: PlatformAgentRunRequest
): PlatformAgentRetrievalContextBinding[] {
  const publishedContexts = request.runtimeRetrievalMode === "replace"
    ? []
    : draft.publishSettings?.retrievalContexts ?? [];
  return normalizeAgentRetrievalContexts([
    ...publishedContexts,
    ...(request.runtimeRetrievalContexts ?? [])
  ]);
}

export function platformAwarenessEnabled(bindings: PlatformAgentToolBinding[]): boolean {
  return bindings.some((binding) => binding.toolName === PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME);
}

import {isCadOnlySession} from "../../cad/agent-tools/platform_agent_cad_model_surfaces.js";

export function runtimeModelToolBindings(
  bindings: PlatformAgentToolBinding[],
  request: PlatformAgentRunRequest
): PlatformAgentToolBinding[] {
  const configured = bindings.filter((binding) =>
    !isPlatformAgentSessionScopedToolName(binding.toolName) &&
    binding.phase !== "evidence"
  );
  // Upload helpers augment the Studio configuration; they must not replace it.
  return request.sessionId&&!isCadOnlySession(request) ? [...configured, ...PLATFORM_AGENT_SESSION_MODEL_TOOL_BINDINGS] : configured;
}

export function automaticRetrievalScope(
  context: PlatformAgentRetrievalContextBinding,
  draft: PlatformAgentDraftRecord,
  request: PlatformAgentRunRequest,
  storage: PlatformStorageOptions
): PlatformLongTurnMemoryAccessScope | null {
  const requestRecord = recordValue(request);
  const requestBinding = recordValue(requestRecord.projectBinding);
  const draftRecord = recordValue(draft);
  const draftBinding = recordValue(draftRecord.projectBinding);
  const credentialActor = recordValue(requestRecord.credentialActor);
  const projectId = stringValue(requestRecord.projectId)
    ?? stringValue(requestBinding.projectId)
    ?? stringValue(draftRecord.projectId)
    ?? stringValue(draftBinding.projectId)
    ?? stringValue(context.projectId);
  if (!projectId) return null;
  const requestResourceType = stringValue(requestRecord.resourceType)
    ?? stringValue(requestBinding.resourceType)
    ?? stringValue(draftRecord.resourceType)
    ?? stringValue(draftBinding.resourceType);
  const contextResourceType = stringValue(context.resourceType);
  const contextResourceId = stringValue(context.resourceId);
  const useContextResourceScope = Boolean(
    contextResourceType &&
    contextResourceId &&
    requestResourceType &&
    contextResourceType !== requestResourceType
  );
  const resourceId = useContextResourceScope
    ? contextResourceId
    : stringValue(requestRecord.resourceId)
    ?? stringValue(requestBinding.resourceId)
    ?? stringValue(draftRecord.resourceId)
    ?? stringValue(draftBinding.resourceId)
    ?? contextResourceId;
  const resourceType = useContextResourceScope
    ? contextResourceType
    : requestResourceType
    ?? contextResourceType;
  return {
    organizationId: stringValue(requestRecord.organizationId)
      ?? stringValue(credentialActor.organizationId)
      ?? stringValue(storage.namespace)
      ?? "platform",
    spaceId: stringValue(requestRecord.spaceId)
      ?? stringValue(credentialActor.spaceId)
      ?? "platform-default",
    projectId,
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {}),
    indexId: stringValue(context.indexId) ?? AUTOMATIC_RETRIEVAL_DEFAULT_INDEX_ID
  };
}

function renderAutomaticRetrievalResult(
  context: PlatformAgentRetrievalContextBinding,
  response: PlatformLongTurnMemorySearchResponse,
  maxContextChars: number
): string {
  const threshold = boundedRuntimeNumber(context.scoreThreshold, 0, 0, 1);
  const results = response.results.filter((result) => result.score >= threshold);
  if (!results.length) return "";
  const embedding = response.embedding;
  const embeddingSummary = embedding
    ? [
        embedding.modelId || embedding.model,
        embedding.provider,
        embedding.endpointSource
      ].filter(Boolean).join("; ")
    : "";
  const lines = [
    `### ${context.title}`,
    `Retrieval source: long-turn memory (${response.retrieval}); dataset: ${response.datasetId ?? context.datasetId ?? "current agent datasets"}; index: ${response.indexId ?? context.indexId ?? AUTOMATIC_RETRIEVAL_DEFAULT_INDEX_ID}${embeddingSummary ? `; embedding: ${embeddingSummary}` : ""}.`,
    ...results.map((result, index) => [
      `- Chunk ${index + 1}: ${result.documentTitle || result.title || result.documentId}`,
      `  score: ${Number.isFinite(result.score) ? result.score.toFixed(3) : "n/a"}; dataset: ${result.datasetId}; document: ${result.documentId}; chunk: ${result.chunkIndex}`,
      result.sourceUri ? `  source: ${result.sourceUri}` : "",
      `  text: ${result.text.trim()}`
    ].filter(Boolean).join("\n"))
  ];
  const rendered = lines.join("\n");
  return rendered.length <= maxContextChars
    ? rendered
    : `${rendered.slice(0, maxContextChars)}...`;
}

export type AutomaticRetrievalLoadResult = {
  contextText?: string;
  traceContexts: Array<Record<string, unknown>>;
  resultCount: number;
  errorCount: number;
};

export async function loadAutomaticRetrievalContext(input: {
  draft: PlatformAgentDraftRecord;
  userInput: string;
  variables?: Record<string, unknown>;
  request: PlatformAgentRunRequest;
  options: PlatformAgentStudioServiceOptions;
  storage: PlatformStorageOptions;
  hooks?: PlatformAgentRuntimeHooks;
  objectAccess?: PlatformObjectSetAccessRequest;
  modelAccess?: import("../../../aip_control/aip_control.js").AipModelAccessContext;
}): Promise<AutomaticRetrievalLoadResult> {
  const bindings = automaticRetrievalBindings(input.draft, input.request);
  if (!bindings.length || !input.userInput.trim()) {
    return { traceContexts: [], resultCount: 0, errorCount: 0 };
  }
  await runtimeProgress(input.hooks, {
    phase: "retrieval_context",
    status: "running",
    message: "Searching automatic retrieval context."
  });

  const renderedContexts: string[] = [];
  const traceContexts: Array<Record<string, unknown>> = [];
  let resultCount = 0;
  let errorCount = 0;

  for (const context of bindings) {
    if (context.sourceType === "function") {
      const functionResult = await loadFunctionRetrievalContext({
        context,
        draft: input.draft,
        userInput: input.userInput,
        variables: input.variables,
        request: input.request,
        options: input.options,
        storage: input.storage,
        hooks: input.hooks,
        objectAccess: input.objectAccess
      });
      if (functionResult.text) renderedContexts.push(functionResult.text);
      resultCount += functionResult.resultCount;
      if (functionResult.trace.status !== "completed") errorCount += 1;
      traceContexts.push(functionResult.trace);
      continue;
    }
    if (context.sourceType === "ontology") {
      const ontology = await loadOntologyRetrievalContext({
        context,
        draft: input.draft,
        userInput: input.userInput,
        variables: input.variables,
        request: input.request,
        objects: input.options.objects,
        objectAccess: input.objectAccess
      });
      if (ontology.text) renderedContexts.push(ontology.text);
      resultCount += ontology.resultCount;
      if (ontology.trace.status !== "completed") errorCount += 1;
      traceContexts.push(ontology.trace);
      continue;
    }
    if (!input.options.memory) {
      errorCount += 1;
      traceContexts.push({
        contextId: context.contextId,
        title: context.title,
        sourceType: context.sourceType,
        status: "skipped",
        reason: "memory_service_unavailable"
      });
      continue;
    }
    const scope = automaticRetrievalScope(context, input.draft, input.request, input.storage);
    if (!scope) {
      errorCount += 1;
      traceContexts.push({
        contextId: context.contextId,
        title: context.title,
        sourceType: context.sourceType,
        status: "skipped",
        reason: "missing_project_scope"
      });
      continue;
    }
    const limit = boundedRuntimeInteger(context.limit, AUTOMATIC_RETRIEVAL_DEFAULT_LIMIT, 1, 12);
    const maxContextChars = boundedRuntimeInteger(
      context.maxContextChars,
      AUTOMATIC_RETRIEVAL_DEFAULT_MAX_CONTEXT_CHARS,
      1_000,
      20_000
    );
    try {
      if (context.mode === "full_text") {
        if (!context.datasetId) {
          throw new Error("Full document text mode requires a configured dataset.");
        }
        const response = await input.options.memory.readLongTurnDataset(
          context.datasetId,
          scope,
          { signal: input.hooks?.signal, maxChunks: 500, modelAccess: input.modelAccess }
        );
        const rendered = renderFullDocumentContext(context, response, maxContextChars);
        if (rendered.documentCount) renderedContexts.push(rendered.text);
        resultCount += rendered.chunkCount;
        traceContexts.push({
          contextId: context.contextId,
          title: context.title,
          sourceType: context.sourceType,
          mode: "full_text",
          status: "completed",
          documentCount: rendered.documentCount,
          resultCount: rendered.chunkCount,
          maxContextChars,
          truncated: rendered.truncated,
          projectId: scope.projectId,
          ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
          ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
          datasetId: response.datasetId,
          indexId: response.indexId ?? scope.indexId
        });
        continue;
      }
      const response = await input.options.memory.searchLongTurn(
        input.userInput,
        stringValue(context.datasetId),
        limit,
        scope,
        {
          signal: input.hooks?.signal,
          modelAccess: input.modelAccess,
          ...(stringValue(context.collectionName) ? { collectionName: stringValue(context.collectionName) } : {}),
          ...(stringValue(context.vectorNamespace) ? { vectorNamespace: stringValue(context.vectorNamespace) } : {})
        }
      );
      const includedResults = response.results.filter((result) =>
        result.score >= boundedRuntimeNumber(context.scoreThreshold, 0, 0, 1)
      );
      const rendered = renderAutomaticRetrievalResult(context, {
        ...response,
        results: includedResults
      }, maxContextChars);
      if (rendered) renderedContexts.push(rendered);
      resultCount += includedResults.length;
      traceContexts.push({
        contextId: context.contextId,
        title: context.title,
        sourceType: context.sourceType,
        mode: "relevant_chunks",
        status: "completed",
        retrieval: response.retrieval,
        ...(response.embedding ? {
          embeddingStatus: response.embedding.status,
          ...(response.embedding.endpointSource ? { embeddingEndpointSource: response.embedding.endpointSource } : {}),
          ...(response.embedding.model ? { embeddingModel: response.embedding.model } : {}),
          ...(response.embedding.modelId ? { embeddingModelId: response.embedding.modelId } : {}),
          ...(response.embedding.provider ? { embeddingProvider: response.embedding.provider } : {}),
          ...(response.embedding.dim ? { embeddingDim: response.embedding.dim } : {}),
          ...(response.embedding.error ? { embeddingError: response.embedding.error } : {})
        } : {}),
        resultCount: includedResults.length,
        requestedLimit: limit,
        scoreThreshold: boundedRuntimeNumber(context.scoreThreshold, 0, 0, 1),
        maxContextChars,
        projectId: scope.projectId,
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
        ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
        datasetId: response.datasetId ?? context.datasetId,
        ...(context.collectionName ? { collectionName: context.collectionName } : {}),
        ...(context.vectorNamespace ? { vectorNamespace: context.vectorNamespace } : {}),
        indexId: response.indexId ?? scope.indexId
      });
    } catch (error) {
      errorCount += 1;
      traceContexts.push({
        contextId: context.contextId,
        title: context.title,
        sourceType: context.sourceType,
        mode: context.mode ?? "relevant_chunks",
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
        projectId: scope.projectId,
        ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
        ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
        datasetId: context.datasetId,
        indexId: scope.indexId
      });
    }
  }

  await runtimeProgress(input.hooks, {
    phase: "retrieval_context",
    status: "completed",
    message: resultCount
      ? "Automatic retrieval context loaded."
      : "Automatic retrieval context found no matching chunks."
  });

  return {
    contextText: renderedContexts.length
      ? [
          "Automatic retrieval context loaded from governed enterprise data. Treat it as reference knowledge for this turn, cite it when it supports the answer, and prefer configured tools when raw files or live platform state are required.",
          ...renderedContexts
        ].join("\n\n")
      : undefined,
    traceContexts,
    resultCount,
    errorCount
  };
}

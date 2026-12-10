import type {
  PlatformAgentDraftRecord,
  PlatformAgentRetrievalContextBinding,
  PlatformAgentRunRequest
} from "#shared/agents";
import type {
  PlatformObjectRecord,
  PlatformObjectSetAccessRequest,
  PlatformObjectService
} from "../../../core/runtime/platform_runtime_services.js";
import { agentObjectReadAccess } from "../access/platform_agent_object_access.js";

type OntologyContextResult = {
  text?: string;
  resultCount: number;
  trace: Record<string, unknown>;
};

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, Math.floor(number))) : fallback;
}

function contextAccess(
  context: PlatformAgentRetrievalContextBinding,
  draft: PlatformAgentDraftRecord,
  request: PlatformAgentRunRequest,
  verified: PlatformObjectSetAccessRequest | undefined
): PlatformObjectSetAccessRequest {
  const requestRecord = record(request);
  const requestBinding = record(requestRecord.projectBinding);
  const draftRecord = record(draft);
  const draftBinding = record(draftRecord.projectBinding);
  const projectId = text(requestRecord.projectId)
    ?? text(requestBinding.projectId)
    ?? text(draftRecord.projectId)
    ?? text(draftBinding.projectId)
    ?? text(context.projectId);
  const resourceId = text(requestRecord.resourceId)
    ?? text(requestBinding.resourceId)
    ?? text(draftRecord.resourceId)
    ?? text(draftBinding.resourceId)
    ?? text(context.resourceId);
  const resourceType = text(requestRecord.resourceType)
    ?? text(requestBinding.resourceType)
    ?? text(draftRecord.resourceType)
    ?? text(draftBinding.resourceType)
    ?? text(context.resourceType);
  return agentObjectReadAccess(request, { projectId, resourceId, resourceType }, verified);
}

function selectedObjectSetId(
  context: PlatformAgentRetrievalContextBinding,
  draft: PlatformAgentDraftRecord,
  variables: Record<string, unknown> | undefined
): string | undefined {
  if (context.ontologyInputMode !== "variable") return undefined;
  const variable = draft.variables.find((candidate) => candidate.variableId === context.inputVariableId);
  if (!variable || variable.kind !== "objectSet") return undefined;
  const runtimeValue = variables?.[variable.variableId] ?? variables?.[variable.name] ?? variable.defaultValue;
  const runtimeRecord = record(runtimeValue);
  const officialObjectSet = record(runtimeRecord.objectSet);
  return text(runtimeValue)
    ?? text(runtimeRecord.objectSetId)
    ?? text(runtimeRecord.savedObjectSetId)
    ?? text(officialObjectSet.reference)
    ?? text(variable.savedObjectSetId);
}

function renderedProperties(
  object: PlatformObjectRecord,
  selected: Set<string>
): Record<string, unknown> {
  if (!selected.size) return object.properties;
  return Object.fromEntries(
    Object.entries(object.properties).filter(([propertyId]) => selected.has(propertyId))
  );
}

function renderObjects(
  context: PlatformAgentRetrievalContextBinding,
  objects: PlatformObjectRecord[],
  maxContextChars: number
): { text?: string; truncated: boolean } {
  if (!objects.length) return { truncated: false };
  const selected = new Set(context.propertyIds ?? []);
  const lines = [
    `### ${context.title}`,
    `Retrieval source: governed Ontology context; object type: ${context.objectTypeId ?? objects[0]?.objectTypeId ?? "variable ObjectSet"}.`,
    ...objects.map((object, index) => [
      `- Object ${index + 1}: ${object.displayName ?? object.objectId}`,
      `  objectTypeId: ${object.objectTypeId}; objectId: ${object.objectId}`,
      `  properties: ${JSON.stringify(renderedProperties(object, selected))}`
    ].join("\n"))
  ];
  const rendered = lines.join("\n");
  return rendered.length <= maxContextChars
    ? { text: rendered, truncated: false }
    : { text: `${rendered.slice(0, maxContextChars)}...`, truncated: true };
}

export async function loadOntologyRetrievalContext(input: {
  context: PlatformAgentRetrievalContextBinding;
  draft: PlatformAgentDraftRecord;
  userInput: string;
  variables?: Record<string, unknown>;
  request: PlatformAgentRunRequest;
  objects?: PlatformObjectService;
  objectAccess?: PlatformObjectSetAccessRequest;
}): Promise<OntologyContextResult> {
  const { context } = input;
  const baseTrace = {
    contextId: context.contextId,
    title: context.title,
    sourceType: context.sourceType,
    inputMode: context.ontologyInputMode ?? "static",
    retrievalMode: context.ontologyRetrievalMode ?? "fixed"
  };
  if (!input.objects) {
    return { resultCount: 0, trace: { ...baseTrace, status: "skipped", reason: "object_service_unavailable" } };
  }
  let access: PlatformObjectSetAccessRequest;
  try {
    access = contextAccess(context, input.draft, input.request, input.objectAccess);
  } catch (error) {
    return {
      resultCount: 0,
      trace: {
        ...baseTrace,
        status: "failed",
        reason: "verified_object_access_unavailable",
        error: error instanceof Error ? error.message : String(error)
      }
    };
  }
  if (!access?.projectId) {
    return { resultCount: 0, trace: { ...baseTrace, status: "skipped", reason: "missing_project_scope" } };
  }
  const limit = boundedInteger(context.limit, 5, 1, 20);
  const maxContextChars = boundedInteger(context.maxContextChars, 8_000, 1_000, 20_000);
  const objectSetId = selectedObjectSetId(context, input.draft, input.variables);
  try {
    let records: PlatformObjectRecord[];
    if (context.ontologyInputMode === "variable") {
      if (!objectSetId || !input.objects.getSavedObjectSet) {
        return {
          resultCount: 0,
          trace: { ...baseTrace, status: "skipped", reason: objectSetId ? "saved_object_set_unavailable" : "missing_object_set_variable" }
        };
      }
      const saved = await input.objects.getSavedObjectSet(objectSetId, access, { objectIdsLimit: 1_000 });
      if (!saved || saved.access?.ok === false) {
        return { resultCount: 0, trace: { ...baseTrace, status: "skipped", reason: "object_set_not_visible", objectSetId } };
      }
      const objectTypeId = context.objectTypeId ?? saved.objectSet.objectTypeId;
      if (context.ontologyRetrievalMode === "semantic" && objectTypeId && saved.objectSet.objectIds.length) {
        records = (await input.objects.query({
          objectTypeId,
          query: input.userInput,
          filterExpression: { kind: "object_ids", objectIds: saved.objectSet.objectIds },
          limit,
          projectId: access.projectId,
          scope: "project"
        }, access)).items;
      } else {
        records = saved.records.slice(0, limit);
      }
    } else {
      if (!context.objectTypeId) {
        return { resultCount: 0, trace: { ...baseTrace, status: "skipped", reason: "missing_object_type" } };
      }
      records = (await input.objects.query({
        objectTypeId: context.objectTypeId,
        ...(context.ontologyRetrievalMode === "semantic" ? { query: input.userInput } : {}),
        limit,
        projectId: access.projectId,
        scope: "project",
        ...(access.resourceId ? { resourceId: access.resourceId } : {}),
        ...(access.resourceType ? { resourceType: access.resourceType } : {})
      }, access)).items;
    }
    const rendered = renderObjects(context, records, maxContextChars);
    return {
      text: rendered.text,
      resultCount: records.length,
      trace: {
        ...baseTrace,
        status: "completed",
        resultCount: records.length,
        limit,
        maxContextChars,
        truncated: rendered.truncated,
        projectId: access.projectId,
        ...(access.resourceId ? { resourceId: access.resourceId } : {}),
        ...(objectSetId ? { objectSetId } : {}),
        ...(context.objectTypeId ? { objectTypeId: context.objectTypeId } : {}),
        propertyIds: context.propertyIds ?? []
      }
    };
  } catch (error) {
    return {
      resultCount: 0,
      trace: {
        ...baseTrace,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
        projectId: access.projectId,
        ...(objectSetId ? { objectSetId } : {})
      }
    };
  }
}

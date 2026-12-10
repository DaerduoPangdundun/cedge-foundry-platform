import type {
  PlatformAgentAppReference,
  PlatformAgentDraftRecord,
  PlatformAgentPublishedAppResponse,
  PlatformAgentPublishedAppsResponse,
  PlatformAgentResourceType,
  PlatformAgentPublishedAppSummary
} from "#shared/agents";

interface PlatformAgentPublishedAppFilters {
  projectId?: string;
  resourceId?: string;
  resourceType?: PlatformAgentResourceType | string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function unique(values: Array<string | undefined>): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

function uniqueReferences(references: PlatformAgentAppReference[]): PlatformAgentAppReference[] {
  const seen = new Set<string>();
  return references.filter((reference) => {
    const key = `${reference.kind}:${reference.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function platformAgentIdFromPublishedAppId(appOrAgentId: string): string {
  return appOrAgentId.startsWith("agent:") ? appOrAgentId.slice("agent:".length) : appOrAgentId;
}

function agentObjectTypeIds(record: PlatformAgentDraftRecord): string[] {
  return unique(record.variables.map((variable) => variable.objectTypeId));
}

function agentSavedObjectSetIds(record: PlatformAgentDraftRecord): string[] {
  return unique([
    ...record.variables.map((variable) => variable.savedObjectSetId),
    ...record.objectSetIds
  ]);
}

function agentAssetReferences(record: PlatformAgentDraftRecord): PlatformAgentAppReference[] {
  return uniqueReferences([
    ...record.variables.flatMap((variable) => {
      const references: PlatformAgentAppReference[] = [];
      if (variable.objectTypeId) {
        references.push({
          kind: "ontology_object_type",
          id: variable.objectTypeId,
          label: variable.name,
          source: "agent.published"
        });
      }
      if (variable.savedObjectSetId) {
        references.push({
          kind: "saved_object_set",
          id: variable.savedObjectSetId,
          label: variable.name,
          source: "agent.published"
        });
      }
      return references;
    }),
    ...record.toolNames.map((toolName) => ({
      kind: "tool" as const,
      id: toolName,
      label: toolName,
      source: "agent.published" as const
    }))
  ]);
}

export function platformAgentPublishedAppSummary(record: PlatformAgentDraftRecord): PlatformAgentPublishedAppSummary {
  const objectTypeIds = agentObjectTypeIds(record);
  const savedObjectSetIds = agentSavedObjectSetIds(record);
  const objectSetVariables = record.variables.filter((variable) => variable.kind === "objectSet").length;
  const publishedAt = record.publishedAt ?? record.updatedAt;
  const publishedBy = record.publishedBy ?? record.updatedBy;
  const scopeQuery = new URLSearchParams({
    projectId: record.projectId,
    resourceId: record.resourceId,
    resourceType: record.resourceType
  }).toString();
  const liteQuery = new URLSearchParams({
    section: "agentStudio",
    agentView: "run",
    agentId: record.agentId,
    projectId: record.projectId,
    resourceId: record.resourceId,
    resourceType: record.resourceType
  }).toString();
  return {
    appId: `agent:${record.agentId}`,
    agentId: record.agentId,
    name: record.name,
    title: record.name,
    description: record.description,
    agentType: record.agentType,
    status: "published",
    projectId: record.projectId,
    resourceId: record.resourceId,
    resourceType: record.resourceType,
    projectBinding: record.projectBinding,
    locationPath: record.locationPath,
    model: record.model,
    version: record.version,
    updatedAt: record.updatedAt,
    updatedBy: record.updatedBy,
    publishedAt,
    publishedBy,
    objectTypeIds,
    savedObjectSetIds,
    toolNames: record.toolNames,
    toolBindings: record.toolBindings,
    publishSettings: record.publishSettings,
    publishedFunction: record.publishedFunction,
    references: {
      ontologyObjectTypes: objectTypeIds,
      savedObjectSets: savedObjectSetIds,
      tools: record.toolNames
    },
    assetReferences: agentAssetReferences(record),
    inputParameters: record.variables.map(({ variableId, kind, name, description }) => ({ variableId, kind, name, ...(description ? { description } : {}) })),
    counts: {
      variables: record.variables.length,
      objectSetVariables,
      savedObjectSets: savedObjectSetIds.length,
      tools: record.toolNames.length
    },
    links: {
      draft: `/api/agents/${encodeURIComponent(record.agentId)}/draft?${scopeQuery}`,
      lite: `/foundry/?${liteQuery}`,
      publish: `/api/agents/${encodeURIComponent(record.agentId)}/publish?${scopeQuery}`,
      testRun: `/api/agents/${encodeURIComponent(record.agentId)}/test-run?${scopeQuery}`
    }
  };
}

export function buildPlatformAgentPublishedAppsResponse(
  records: PlatformAgentDraftRecord[],
  filters: PlatformAgentPublishedAppFilters = {}
): PlatformAgentPublishedAppsResponse {
  const apps = records
    .filter((record) => record.status === "published")
    .map(platformAgentPublishedAppSummary)
    .sort((left, right) => right.publishedAt.localeCompare(left.publishedAt));
  return {
    ok: true,
    kind: "agent_published_apps",
    generatedAt: nowIso(),
    total: apps.length,
    ...(filters.projectId ? { projectId: filters.projectId } : {}),
    ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
    ...(filters.resourceType === "runtime-agent" ? { resourceType: filters.resourceType } : {}),
    apps
  };
}

export function buildPlatformAgentPublishedAppResponse(record: PlatformAgentDraftRecord | null): PlatformAgentPublishedAppResponse {
  return {
    ok: true,
    kind: "agent_published_app",
    generatedAt: nowIso(),
    app: record?.status === "published" ? platformAgentPublishedAppSummary(record) : null
  };
}

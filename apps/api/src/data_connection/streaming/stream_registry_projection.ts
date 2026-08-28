import type {
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionStatus,
  DataConnectionStreamDefinitionRecord,
  DataConnectionSync
} from "#shared/data-connection";

export function applyDataConnectionStreamDefinitions(
  registry: DataConnectionRegistryResponse,
  definitions: DataConnectionStreamDefinitionRecord[]
): DataConnectionRegistryResponse {
  if (!definitions.length) return registry;

  const sources = registry.sources.map((source) => ({
    ...source,
    syncIds: [...source.syncIds]
  }));
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const syncs = [...registry.syncs];
  const syncIds = new Set(syncs.map((sync) => sync.id));
  const gaps = [...registry.gaps];

  for (const definition of [...definitions].sort(compareDefinitions)) {
    const source = sourceById.get(definition.sourceId);
    if (!source) {
      gaps.push(
        `Streaming Sync ${definition.syncId} references unavailable source ${definition.sourceId}; registry projection was skipped.`
      );
      continue;
    }
    if (syncIds.has(definition.syncId)) {
      gaps.push(
        `Streaming Sync ${definition.syncId} conflicts with an existing registry Sync id; registry projection was skipped.`
      );
      continue;
    }

    syncIds.add(definition.syncId);
    syncs.push(projectStreamDefinition(definition));
    if (!source.syncIds.includes(definition.syncId)) {
      source.syncIds.push(definition.syncId);
    }
  }

  return {
    ...registry,
    sources,
    syncs,
    gaps,
    summary: summarizeRegistry(registry, sources, syncs)
  };
}

function projectStreamDefinition(
  definition: DataConnectionStreamDefinitionRecord
): DataConnectionSync {
  return {
    id: definition.syncId,
    sourceId: definition.sourceId,
    name: definition.name,
    mode: "streaming",
    transactionType: "append",
    status: streamStatus(definition.status),
    target: definition.name,
    materializationTarget: {
      kind: "stream",
      resourceId: definition.resourceId,
      displayName: definition.name,
      projectId: definition.projectId
    },
    description: "Continuous ingestion into a governed project Stream.",
    schedule: "Continuous",
    tools: ["stream.start", "stream.pause", "stream.resume", "stream.stop"],
    blockers: definition.status === "blocked"
      ? ["The Streaming Sync runtime is blocked; inspect its worker diagnostics before recovery."]
      : []
  };
}

function streamStatus(
  status: DataConnectionStreamDefinitionRecord["status"]
): DataConnectionStatus {
  if (status === "running") return "ready";
  if (status === "blocked") return "blocked";
  return "partial";
}

function summarizeRegistry(
  registry: DataConnectionRegistryResponse,
  sources: DataConnectionSource[],
  syncs: DataConnectionSync[]
): DataConnectionRegistryResponse["summary"] {
  const items: Array<{ status: DataConnectionStatus }> = [
    ...sources,
    ...syncs,
    ...registry.agents,
    ...registry.webhooks
  ];
  return {
    sources: sources.length,
    syncs: syncs.length,
    agents: registry.agents.length,
    webhooks: registry.webhooks.length,
    ready: items.filter((item) => item.status === "ready").length,
    partial: items.filter((item) => item.status === "partial").length,
    blocked: items.filter((item) => item.status === "blocked").length,
    planned: items.filter((item) => item.status === "planned").length
  };
}

function compareDefinitions(
  left: DataConnectionStreamDefinitionRecord,
  right: DataConnectionStreamDefinitionRecord
): number {
  return left.createdAt.localeCompare(right.createdAt) || left.streamId.localeCompare(right.streamId);
}

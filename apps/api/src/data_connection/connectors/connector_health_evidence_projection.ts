import type {
  DataConnectionConnectorHealthEvidence,
  DataConnectionOperationRecord,
  DataConnectionRegistryResponse,
  DataConnectionStatus
} from "#shared/data-connection";

// Structural compatibility while a private candidate stages the optional
// shared declaration; the installed workspace package is never rebuilt here.
const configurationMatches=(source:DataConnectionRegistryResponse["sources"][number]|undefined,evidence:DataConnectionConnectorHealthEvidence|undefined)=>{
  const health:NonNullable<typeof source>["health"]&{configurationWitness?:string}=source?.health??{configured:false,diagnostics:[]};
  const current:DataConnectionConnectorHealthEvidence&{configurationWitness?:string}|undefined=evidence;
  return !health.configurationWitness||Boolean(/^[a-f0-9]{64}$/u.test(health.configurationWitness)&&current?.configurationWitness===health.configurationWitness);
};

export function latestConnectorHealthEvidence(
  operations: Iterable<DataConnectionOperationRecord>
): DataConnectionConnectorHealthEvidence[] {
  const accumulator = createLatestConnectorHealthEvidenceAccumulator();
  accumulator.add(operations);
  return accumulator.values();
}

export function createLatestConnectorHealthEvidenceAccumulator(): {
  add(operations: Iterable<DataConnectionOperationRecord>): void;
  values(): DataConnectionConnectorHealthEvidence[];
} {
  const latest = new Map<string, DataConnectionOperationRecord>();
  return {
    add(operations) {
      for (const operation of operations) {
        const evidence = operation.connectorHealthEvidence;
        if (!evidence || operation.operationType !== "test_source") continue;
        const key = evidenceKey(evidence);
        const current = latest.get(key);
        if (!current || operationVersion(operation).localeCompare(operationVersion(current)) > 0) {
          latest.set(key, operation);
        }
      }
    },
    values() {
      return Array.from(latest.values()).flatMap((operation) =>
        operation.connectorHealthEvidence ? [operation.connectorHealthEvidence] : []
      );
    }
  };
}

export function projectConnectorHealthEvidence(
  registry: DataConnectionRegistryResponse,
  evidenceRecords: DataConnectionConnectorHealthEvidence[]
): DataConnectionRegistryResponse {
  if (!evidenceRecords.length) return registry;
  const evidenceByConnector = new Map(evidenceRecords.map((evidence) => [evidenceKey(evidence), evidence]));
  const evidenceForSource = (sourceId: string, sourceTypeId: string) => {
    const connectorSourceIds = new Set<string>();
    const source = registry.sources.find((candidate) => candidate.id === sourceId);
    if (source?.id) connectorSourceIds.add(source.id);
    for (const objectRef of source?.objectRefs ?? []) connectorSourceIds.add(objectRef);
    for (const sync of registry.syncs) {
      if (sync.sourceId === sourceId && sync.connectorSourceId) connectorSourceIds.add(sync.connectorSourceId);
    }
    return Array.from(connectorSourceIds)
      .map((connectorSourceId) => evidenceByConnector.get(`${sourceTypeId}\u0000${connectorSourceId}`))
      .find(evidence=>Boolean(evidence)&&configurationMatches(source,evidence));
  };
  const sources = registry.sources.map((source) => {
    const evidence = evidenceForSource(source.id, source.kind);
    if (!evidence) return source;
    const currentHealth:typeof source.health&{configurationWitness?:string}=source.health;
    return {
      ...source,
      status: evidence.source.status,
      health: {
        configured: evidence.source.configured,
        lastCheckedAt: evidence.checkedAt,
        summary: evidence.source.summary,
        diagnostics: [...evidence.source.diagnostics]
        ,...(currentHealth.configurationWitness?{configurationWitness:currentHealth.configurationWitness}:{})
      }
    };
  });
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const syncs = registry.syncs.map((sync) => {
    const source = sourceById.get(sync.sourceId);
    const evidence = source
      ? (sync.connectorSourceId
          ? evidenceByConnector.get(`${source.kind}\u0000${sync.connectorSourceId}`)
          : undefined)
        ?? evidenceForSource(source.id, source.kind)
      : undefined;
    const syncEvidence = (configurationMatches(source,evidence)?evidence:undefined)?.syncs.find((candidate) =>
      connectorSyncIdsMatch(candidate.syncId, sync.connectorSyncId ?? sync.id)
    );
    if (!syncEvidence) return sync;
    return {
      ...sync,
      status: syncEvidence.status,
      objectRefs: [...syncEvidence.objectRefs],
      blockers: [...syncEvidence.blockers],
      ...(syncEvidence.readiness ? { readiness: { ...syncEvidence.readiness } } : { readiness: undefined })
    };
  });
  const agents = registry.agents.map((agent) => {
    const source = sourceById.get(agent.sourceId);
    const evidence = source ? evidenceForSource(source.id, source.kind) : undefined;
    const agentEvidence = evidence?.agents.find((candidate) =>
      agent.id === candidate.agentId || agent.id.endsWith(`:${candidate.agentId}`)
    );
    return agentEvidence
      ? { ...agent, status: agentEvidence.status, diagnostics: [...agentEvidence.diagnostics] }
      : agent;
  });
  return {
    ...registry,
    sources,
    syncs,
    agents,
    summary: registrySummary(registry, sources, syncs, agents)
  };
}

function evidenceKey(evidence: DataConnectionConnectorHealthEvidence): string {
  return `${evidence.sourceTypeId}\u0000${evidence.connectorSourceId}`;
}

function connectorSyncIdsMatch(evidenceSyncId: string, registrySyncId: string): boolean {
  return evidenceSyncId === registrySyncId
    || registrySyncId.endsWith(`:${evidenceSyncId}`)
    || evidenceSyncId.endsWith(`:${registrySyncId}`);
}

function operationVersion(operation: DataConnectionOperationRecord): string {
  return `${operation.finishedAt}\u0000${operation.operationId}`;
}

function registrySummary(
  registry: DataConnectionRegistryResponse,
  sources: DataConnectionRegistryResponse["sources"],
  syncs: DataConnectionRegistryResponse["syncs"],
  agents: DataConnectionRegistryResponse["agents"]
): DataConnectionRegistryResponse["summary"] {
  const items: Array<{ status: DataConnectionStatus }> = [
    ...sources,
    ...syncs,
    ...agents,
    ...registry.webhooks
  ];
  return {
    sources: sources.length,
    syncs: syncs.length,
    agents: agents.length,
    webhooks: registry.webhooks.length,
    ready: items.filter((item) => item.status === "ready").length,
    partial: items.filter((item) => item.status === "partial").length,
    blocked: items.filter((item) => item.status === "blocked").length,
    planned: items.filter((item) => item.status === "planned").length
  };
}

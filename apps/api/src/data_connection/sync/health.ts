import type {
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSourceHealthEvidence,
  DataConnectionSourceHealthRecord,
  DataConnectionSourceHealthRecordsResponse,
  DataConnectionStatus
} from "#shared/data-connection";
import { dataConnectionSourceInstanceId } from "./lineage.js";
import { dataConnectionSourceProjectBindings } from "../scope/project_bindings.js";

export function dataConnectionSourceHealthRecordId(sourceId: string, checkedAt: string): string {
  return `source-health:${sourceId}:${checkedAt}`;
}

function boundedLimit(value: number | undefined): number {
  return Math.max(1, Math.min(Number.isFinite(value) ? Math.floor(value ?? 200) : 200, 500));
}

function checkedAt(registry: DataConnectionRegistryResponse, source: DataConnectionSource): string {
  return source.health.lastCheckedAt ?? registry.generatedAt;
}

function sourceHealthEvidence(source: DataConnectionSource): DataConnectionSourceHealthEvidence {
  return source.health.lastCheckedAt ? "connector_health" : "registry_health";
}

export function buildDataConnectionSourceHealthRecord(
  registry: DataConnectionRegistryResponse,
  source: DataConnectionSource
): DataConnectionSourceHealthRecord {
  const healthCheckedAt = checkedAt(registry, source);
  const sourceInstanceId = dataConnectionSourceInstanceId(source.id);
  const projectBindings = dataConnectionSourceProjectBindings(source);
  return {
    healthRecordId: dataConnectionSourceHealthRecordId(source.id, healthCheckedAt),
    sourceId: source.id,
    sourceName: source.name,
    sourceInstanceId,
    kind: source.kind,
    runtime: source.runtime,
    system: source.system,
    status: source.status,
    configured: source.health.configured,
    checkedAt: healthCheckedAt,
    generatedAt: registry.generatedAt,
    ...(source.health.summary ? { summary: source.health.summary } : {}),
    diagnostics: [...source.health.diagnostics],
    ontologyDataSources: [...source.ontologyDataSources],
    syncIds: [...source.syncIds],
    agentIds: [...source.agentIds],
    webhookIds: [...source.webhookIds],
    ...(projectBindings.length ? { projectBindings } : {}),
    provenance: {
      provider: "source_health_record",
      registryVersion: registry.version,
      sourceInstanceId,
      configurationMode: registry.configuration.mode,
      evidence: sourceHealthEvidence(source)
    }
  };
}

function countStatuses(records: DataConnectionSourceHealthRecord[]): Record<DataConnectionStatus, number> {
  return {
    ready: records.filter((record) => record.status === "ready").length,
    partial: records.filter((record) => record.status === "partial").length,
    blocked: records.filter((record) => record.status === "blocked").length,
    planned: records.filter((record) => record.status === "planned").length
  };
}

export function sourceHealthRecordsResponse(
  registry: DataConnectionRegistryResponse,
  limit = 200
): DataConnectionSourceHealthRecordsResponse {
  const records = registry.sources
    .map((source) => buildDataConnectionSourceHealthRecord(registry, source))
    .sort((left, right) => right.checkedAt.localeCompare(left.checkedAt) || left.sourceId.localeCompare(right.sourceId))
    .slice(0, boundedLimit(limit));
  const byStatus = countStatuses(records);
  return {
    ok: true,
    kind: "data_connection_source_health_records",
    generatedAt: new Date().toISOString(),
    total: records.length,
    healthRecords: records,
    summary: {
      ...byStatus,
      configured: records.filter((record) => record.configured).length,
      unconfigured: records.filter((record) => !record.configured).length
    }
  };
}

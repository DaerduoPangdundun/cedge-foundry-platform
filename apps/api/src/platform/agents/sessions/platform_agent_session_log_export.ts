import { createHash } from "node:crypto";
import type {
  PlatformAgentRunRecord,
  PlatformAgentSessionLogConfiguration,
  PlatformAgentSessionLogEvent,
  PlatformAgentSessionLogSchemaFormat
} from "#shared/agents";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { DataConnectionStreamDefinitionRecord } from "#shared/data-connection";
import type { DataConnectionStreamKernel } from "../../../data_connection/streaming/stream_kernel.js";
import type { ResolvedPlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export const AGENT_SESSION_LOG_CONFIGURATION_METADATA_KEY = "agentSessionLogging";
export const AGENT_SESSION_LOG_STREAM_SCHEMA_FIELDS = [
  "time",
  "uid",
  "traceId",
  "owning_rid",
  "session_rid",
  "event_name",
  "payload"
] as const;

export function readAgentSessionLogConfiguration(
  resource: PlatformProjectResourceRecord | null | undefined
): PlatformAgentSessionLogConfiguration | null {
  const value = resource?.metadata?.[AGENT_SESSION_LOG_CONFIGURATION_METADATA_KEY];
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Partial<PlatformAgentSessionLogConfiguration>;
  if (candidate.schemaVersion !== 1 || typeof candidate.enabled !== "boolean") return null;
  if (!isSchemaFormat(candidate.schemaFormat) || typeof candidate.redactUserIds !== "boolean") return null;
  if (!Array.isArray(candidate.markingIds) || !candidate.markingIds.every((item) => typeof item === "string")) return null;
  if (!Array.isArray(candidate.sourceExecutorProjectIds) || !candidate.sourceExecutorProjectIds.every((item) => typeof item === "string")) return null;
  if (candidate.status !== "disabled" && candidate.status !== "configured") return null;
  if (typeof candidate.updatedAt !== "string" || typeof candidate.updatedBy !== "string") return null;
  if (candidate.destination && !isDestination(candidate.destination)) return null;
  return {
    schemaVersion: 1,
    enabled: candidate.enabled,
    schemaFormat: candidate.schemaFormat,
    redactUserIds: candidate.redactUserIds,
    markingIds: [...candidate.markingIds],
    sourceExecutorProjectIds: [...candidate.sourceExecutorProjectIds],
    ...(candidate.destination ? { destination: { ...candidate.destination } } : {}),
    status: candidate.status,
    updatedAt: candidate.updatedAt,
    updatedBy: candidate.updatedBy
  };
}

export function isSchemaFormat(value: unknown): value is PlatformAgentSessionLogSchemaFormat {
  return value === "palantir_internal" || value === "otel_protobuf";
}

export function isDestination(value: unknown): value is NonNullable<PlatformAgentSessionLogConfiguration["destination"]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return candidate.kind === "data_connection_stream"
    && typeof candidate.streamId === "string"
    && typeof candidate.projectId === "string"
    && typeof candidate.resourceId === "string"
    && typeof candidate.name === "string";
}

export function compatibleAgentSessionLogStream(
  definition: DataConnectionStreamDefinitionRecord
): boolean {
  const fields = new Map(definition.schema.map((field) => [field.name, field]));
  const required = (name: string, types: string[]): boolean => {
    const field = fields.get(name);
    return Boolean(field && types.includes(field.type));
  };
  return required("time", ["timestamp", "string"])
    && required("uid", ["string"])
    && required("traceId", ["string"])
    && required("owning_rid", ["string"])
    && required("session_rid", ["string"])
    && required("event_name", ["string"])
    && required("payload", ["json"]);
}

export async function appendAgentSessionLogEvents(options: {
  persistence?: PlatformPersistenceService;
  streamKernel?: DataConnectionStreamKernel;
  namespace: string;
  tenant: ResolvedPlatformTenantScope;
  run: PlatformAgentRunRecord;
}): Promise<{ appended: number; streamId?: string }> {
  const { persistence, streamKernel, namespace, tenant, run } = options;
  if (!persistence?.projectResources || !streamKernel || !run.sessionLogEvents?.length) return { appended: 0 };
  const resource = await persistence.projectResources.getResource(
    namespace,
    run.projectId,
    run.resourceId,
    tenant
  );
  const configuration = readAgentSessionLogConfiguration(resource);
  if (!configuration?.enabled || configuration.status !== "configured" || !configuration.destination) return { appended: 0 };
  const definitions = await streamKernel.listProjectStreams({
    ...tenant,
    projectId: run.projectId
  });
  const definition = definitions.find((candidate) => candidate.streamId === configuration.destination?.streamId);
  if (!definition || definition.status !== "running" || !compatibleAgentSessionLogStream(definition)) {
    throw new Error("configured Agent session log stream is unavailable or has an incompatible schema");
  }
  const records = run.sessionLogEvents.map((event, index) => ({
    partitionId: 0,
    checkpointKind: "redis_stream_id" as const,
    sourceCheckpoint: `${run.runId}:${index}`,
    payload: sessionLogStreamPayload(event, configuration.redactUserIds)
  }));
  await streamKernel.append({
    ...tenant,
    projectId: run.projectId,
    streamId: definition.streamId,
    records
  });
  return { appended: records.length, streamId: definition.streamId };
}

function sessionLogStreamPayload(event: PlatformAgentSessionLogEvent, redactUserIds: boolean): Record<string, unknown> {
  return {
    time: event.time,
    uid: redactUserIds ? redactedUserId(event.uid) : event.uid,
    traceId: event.traceId,
    owning_rid: event.owning_rid,
    session_rid: event.content.payload.session_rid,
    event_name: event.content.event_name,
    payload: event.content.payload
  };
}

function redactedUserId(value: string): string {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

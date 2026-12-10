import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { RegisteredToolDescriptor, ToolCallRecord, ToolResultRecord, ToolResultRef } from "#shared";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "./platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "./platform_storage.js";
import type { PersistedToolResultRecord } from "./platform_core_audit_persistence.js";
import type { PlatformBlobStore } from "./platform_blob_store.js";
import { withCadDiagnosticArtifact } from "./cad_diagnostic_artifact.js";
import { compactCadToolResultJson, restoreCadToolResultJsonOrder } from "./cad_tool_result_json_order.js";
import { createPlatformPersistenceCommitGuard } from "./platform_execution_batch_commit.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../platform/tenancy/platform_tenant_scope.js";

const TOOL_RESULTS_AREA = "tool-results";

interface ToolResultScope extends PlatformTenantScope {
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
}

function toolResultScopeFields(scope: ToolResultScope): Pick<ToolResultRecord, "projectId" | "resourceId" | "resourceType" | "projectBinding"> {
  if (!scope.projectId) return {};
  return {
    projectId: scope.projectId,
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
    ...(scope.resourceId && scope.resourceType ? { projectBinding: {
      projectId: scope.projectId,
      resourceId: scope.resourceId,
      resourceType: scope.resourceType
    } } : {})
  };
}

function hasScopeFilters(filters: ToolResultScope = {}): boolean {
  return Boolean(filters.projectId || filters.resourceId || filters.resourceType);
}

function toolResultScopeMatches(
  record: { projectId?: string; resourceId?: string; resourceType?: string },
  filters: ToolResultScope = {}
): boolean {
  return (!filters.projectId || record.projectId === filters.projectId)
    && (!filters.resourceId || record.resourceId === filters.resourceId)
    && (!filters.resourceType || record.resourceType === filters.resourceType);
}

function toolResultPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function sha256(value: Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function requireToolResultPersistence(
  persistence: PlatformPersistenceService | undefined,
  operation: string
): PlatformPersistenceService {
  if (!persistence) {
    const error = new Error(`PostgreSQL persistence is required for ${operation}`) as Error & { status: number };
    error.status = 503;
    throw error;
  }
  return persistence;
}

function requireCoreAuditPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["coreAudit"]> {
  if (!persistence.coreAudit) {
    const error = new Error("PostgreSQL core audit persistence is required") as Error & { status: number };
    error.status = 503;
    throw error;
  }
  return persistence.coreAudit;
}

function compactObject(value: Record<string, unknown>): Record<string, unknown> {
  const preview: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (Array.isArray(item)) {
      preview[key] = {
        type: "array",
        length: item.length,
        sample: item.slice(0, 3)
      };
    } else if (item && typeof item === "object") {
      preview[key] = item;
    } else {
      preview[key] = item;
    }
  }
  return preview;
}

export type ToolResultPreviewer = (result: unknown) => unknown;
/** Internal caller policy; never derive this from a client tool argument. */
export interface ToolResultSerializationPolicy {
  preserveRawResultJson?: boolean;
  artifactBlobStore?: PlatformBlobStore;
  authorizeBeforeCommit?: () => Promise<void>;
}

export function previewToolResult(result: unknown): unknown {
  if (Array.isArray(result)) {
    return {
      type: "array",
      length: result.length,
      sample: result.slice(0, 3)
    };
  }
  if (!result || typeof result !== "object") {
    return result;
  }

  const record = result as Record<string, unknown>;
  if (Array.isArray(record.rows)) {
    return {
      ok: record.ok,
      kind: record.kind,
      source: record.source,
      rowCount: record.rows.length,
      rows: record.rows.slice(0, 3),
      error: record.error
    };
  }
  if (Array.isArray(record.probes)) {
    return {
      ok: record.ok,
      checkedAt: record.checkedAt,
      probeCount: record.probes.length,
      probesOk: record.probes.filter((item) => Boolean((item as Record<string, unknown>).ok)).length,
      metadataCount: Array.isArray(record.metadata) ? record.metadata.length : 0,
      readiness: record.readiness
    };
  }
  if (Array.isArray(record.endpoints)) {
    return {
      ok: record.ok,
      checkedAt: record.checkedAt,
      endpointCount: record.endpoints.length,
      endpointsOk: record.endpoints.filter((item) => Boolean((item as Record<string, unknown>).ok)).length,
      metadataCount: Array.isArray(record.metadata) ? record.metadata.length : 0,
      readiness: record.readiness
    };
  }
  if (Array.isArray(record.versions) || Array.isArray(record.revisions)) {
    return {
      ok: record.ok,
      kind: record.kind,
      versionCount: Array.isArray(record.versions) ? record.versions.length : 0,
      revisionCount: Array.isArray(record.revisions) ? record.revisions.length : 0,
      state: record.state,
      hasValidStateTransitions: Boolean(record.validStateTransitions),
      error: record.error
    };
  }
  return compactObject(record);
}

export async function writeToolResult(
  _appRoot: string,
  tool: RegisteredToolDescriptor,
  toolCall: ToolCallRecord,
  input: unknown,
  result: unknown,
  previewer: ToolResultPreviewer = previewToolResult,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  scope: ToolResultScope = {},
  serializationPolicy: ToolResultSerializationPolicy = {}
): Promise<{ record: ToolResultRecord; ref: ToolResultRef; preview: unknown }> {
  const persistenceService = requireToolResultPersistence(persistence, "tool results");
  const resultId = randomUUID();
  const createdAt = new Date().toISOString();
  const storedResult = serializationPolicy.artifactBlobStore
    ? await externalizeCadArtifacts(await withCadDiagnosticArtifact(result), resultId, scope, serializationPolicy.artifactBlobStore)
    : result;
  const resultJson = JSON.stringify(storedResult);
  const resultBytes = Buffer.from(resultJson, "utf8");
  const hash = sha256(resultBytes);
  const preview = previewer(storedResult);
  const scopeFields = toolResultScopeFields(scope);
  const tenant = platformTenantScope(scope);
  const record: ToolResultRecord = {
    resultId,
    createdAt,
    ...scopeFields,
    tool,
    toolCall,
    input,
    result: storedResult,
    bytes: resultBytes.length,
    sha256: hash
  };
  const namespace = toolResultPersistenceNamespace(storage);
  const storageUri = `platform://${namespace}/${TOOL_RESULTS_AREA}/${resultId}`;
  const authorize = serializationPolicy.authorizeBeforeCommit;
  let authorizationFailure: {error: unknown} | undefined;
  const guard = authorize ? createPlatformPersistenceCommitGuard(async () => {
    try {
      await authorize();
    } catch (error) {
      authorizationFailure = {error};
      throw error;
    }
  }, {beforeCommitOnly: true}) : undefined;
  try {
    const payload: PersistedToolResultRecord = { ...record, storageUri };
    if (serializationPolicy.preserveRawResultJson === true) {
      payload.result = JSON.parse(resultJson);
      payload.rawResultJson = tool.name === "agent.cad"
        ? compactCadToolResultJson(payload.result, resultJson, resultBytes.length)
        : resultJson;
    }
    await persistenceService.writeBatch([
      {
        kind: "tool-result.upsert",
        namespace,
        result: payload,
        ...tenant
      },
      {
        kind: "event.append",
        event: {
          namespace,
          area: TOOL_RESULTS_AREA,
          ...tenant,
          eventType: "tool_result.created",
          recordId: resultId,
          payload: {
            resultId,
            createdAt,
            ...scopeFields,
            toolName: tool.name,
            toolboxId: tool.toolboxId,
            bytes: record.bytes,
            sha256: record.sha256,
            storageUri,
            ...(storedResult && typeof storedResult === "object" && "kind" in storedResult
              && storedResult.kind === "platform_operation_result" && "operation" in storedResult
              ? { operation: storedResult.operation } : {})
          }
        }
      }
    ], guard ? {guard} : undefined);
  } catch (error) {
    if (authorizationFailure && Object.is(authorizationFailure.error, error)) throw error;
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist tool-result");
  }
  return {
    record,
    ref: {
      resultId,
      path: storageUri,
      bytes: record.bytes,
      sha256: record.sha256
    },
    preview
  };
}

async function externalizeCadArtifacts(
  value: unknown,
  resultId: string,
  scope: ToolResultScope,
  blobStore: PlatformBlobStore
): Promise<unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if (!Array.isArray(record.artifacts)) return value;
  const artifacts = await Promise.all(record.artifacts.map(async (item, artifactIndex) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    const artifact = item as Record<string, unknown>;
    if (artifact.kind !== "cad_scene" && artifact.kind !== "cad_partial_scene" && artifact.kind !== "cad_diagnostics") return item;
    const binaryPayload = artifact.encoding === "gzip" && Buffer.isBuffer(artifact.payloadBytes)
      ? artifact.payloadBytes
      : undefined;
    const legacyPayload = artifact.encoding === "gzip+base64" && typeof artifact.data === "string" && artifact.data
      ? Buffer.from(artifact.data, "base64")
      : undefined;
    const content = binaryPayload ?? legacyPayload;
    if (!content) return item;
    const blob = await blobStore.write({
      collection: "tool-result-artifacts",
      content,
      fileName: `${resultId}-${artifactIndex}.${artifact.kind === "cad_diagnostics" ? "cad-diagnostics" : "cad-scene"}.json.gz`,
      mediaType: "application/gzip",
      metadata: { resultId, artifactIndex, kind: artifact.kind }
    });
    const query = new URLSearchParams();
    if (scope.projectId) query.set("projectId", scope.projectId);
    if (scope.resourceId) query.set("resourceId", scope.resourceId);
    if (scope.resourceType) query.set("resourceType", scope.resourceType);
    const { data: _data, payloadBytes: _payloadBytes, ...artifactMetadata } = artifact;
    return {
      ...artifactMetadata,
      encoding: "gzip",
      compressedBytes: content.byteLength,
      payload: {
        kind: "tool_result_artifact",
        blobRef: blob.blobRef,
        sha256: blob.sha256,
        sizeBytes: blob.sizeBytes,
        mediaType: "application/gzip",
        url: `/api/tool-results/${encodeURIComponent(resultId)}/artifacts/${artifactIndex}${query.size ? `?${query}` : ""}`
      }
    };
  }));
  return { ...record, artifacts };
}

export async function readToolResult(
  _appRoot: string,
  resultId: string,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  filters: ToolResultScope = {}
): Promise<ToolResultRecord | null> {
  if (!/^[a-f0-9-]{36}$/i.test(resultId)) {
    return null;
  }
  const persistenceService = requireToolResultPersistence(persistence, "tool results");
  try {
    const record = await requireCoreAuditPersistence(persistenceService)
      .getToolResult(toolResultPersistenceNamespace(storage), resultId, platformTenantScope(filters));
    if (!record) {
      return null;
    }
    if (hasScopeFilters(filters) && !toolResultScopeMatches(record, filters)) {
      return null;
    }
    const { preview: _preview, storageUri: _storageUri, rawResultJson, ...stored } = record;
    if (rawResultJson !== undefined) {
      const legacyJson = typeof rawResultJson === "string";
      if (!legacyJson && stored.tool.name !== "agent.cad") throw new Error("Tool result integrity: original JSON is invalid");
      const restored = legacyJson ? undefined : restoreCadToolResultJsonOrder(stored.result, rawResultJson);
      const originalBytes = Buffer.from(legacyJson ? rawResultJson : JSON.stringify(restored), "utf8");
      if (originalBytes.length !== stored.bytes || sha256(originalBytes) !== stored.sha256)
        throw new Error("Tool result integrity: original bytes or SHA256 do not match the seal");
      if (legacyJson) {
        const original: unknown = JSON.parse(rawResultJson);
        if (!isDeepStrictEqual(original, stored.result))
          throw new Error("Tool result integrity: original JSON differs from the stored JSONB value");
        stored.result = original;
      } else {
        stored.result = restored;
      }
    }
    return stored;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Read tool-result");
    return null;
  }
}

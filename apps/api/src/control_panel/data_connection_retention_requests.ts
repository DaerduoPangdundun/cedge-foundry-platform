import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type {
  ControlPanelDataConnectionRetentionRequest,
  ControlPanelDataConnectionRetentionRequestsResponse
} from "#shared/control-panel";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import type { ResolvedPlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";

interface ReadOnlyQueryResult {
  rows: unknown[];
}

interface ReadOnlyClient {
  query(text: string, values?: readonly unknown[]): Promise<ReadOnlyQueryResult>;
  release(): void;
}

interface ReadOnlyPool {
  connect(): Promise<ReadOnlyClient>;
}

interface StorageDiagnosticModule {
  readPostgresStorageStatus(
    client: ReadOnlyClient,
    options?: { candidateLimit?: number; tenant?: ResolvedPlatformTenantScope & { projectId?: string } }
  ): Promise<Record<string, unknown>>;
}

interface RequestBundleModule {
  buildDataConnectionRetentionRequestBundle(
    input: unknown,
    options?: { generatedAt?: string; maxCustomPoliciesPerSpace?: number }
  ): Record<string, unknown>;
}

type InternalRequest = ControlPanelDataConnectionRetentionRequest;

export interface DataConnectionRetentionRequestProvider {
  list(
    tenant: ResolvedPlatformTenantScope,
    options?: { projectId?: string; limit?: number }
  ): Promise<ControlPanelDataConnectionRetentionRequestsResponse>;
  get(
    tenant: ResolvedPlatformTenantScope,
    requestId: string
  ): Promise<InternalRequest | null>;
}

/**
 * Reuse the audited storage diagnostic and request builder, but expose them
 * to the Control Panel only through a tenant-scoped, read-only provider.
 * The tools are intentionally imported lazily: a memory-only runtime does
 * not need the PostgreSQL maintenance modules at startup.
 */
export function createDataConnectionRetentionRequestProvider(
  appRoot: string,
  persistence: PlatformPersistenceService | undefined
): DataConnectionRetentionRequestProvider | undefined {
  const candidate = persistence as (PlatformPersistenceService & {
    postgresPoolForInternalAdapters?: () => ReadOnlyPool;
  }) | undefined;
  if (!candidate?.postgresPoolForInternalAdapters) return undefined;
  const pool = candidate.postgresPoolForInternalAdapters();
  let storageModulePromise: Promise<StorageDiagnosticModule> | undefined;
  let bundleModulePromise: Promise<RequestBundleModule> | undefined;

  const loadStorageModule = async (): Promise<StorageDiagnosticModule> => {
    storageModulePromise ??= import(pathToFileURL(join(appRoot, "tools", "database", "check_foundry_platform_db_storage.mjs")).href)
      .then((module) => module as unknown as StorageDiagnosticModule);
    return storageModulePromise;
  };
  const loadBundleModule = async (): Promise<RequestBundleModule> => {
    bundleModulePromise ??= import(pathToFileURL(join(appRoot, "tools", "storage", "prepare_data_connection_retention_requests.mjs")).href)
      .then((module) => module as unknown as RequestBundleModule);
    return bundleModulePromise;
  };

  async function buildBundle(
    tenant: ResolvedPlatformTenantScope,
    projectId?: string
  ): Promise<Record<string, unknown>> {
    const client = await pool.connect();
    let transactionStarted = false;
    try {
      await client.query("begin transaction read only");
      transactionStarted = true;
      const storage = await (await loadStorageModule()).readPostgresStorageStatus(client, {
        candidateLimit: 250,
        tenant: { ...tenant, ...(projectId ? { projectId } : {}) }
      });
      const bundle = (await loadBundleModule()).buildDataConnectionRetentionRequestBundle(storage, {
        generatedAt: new Date().toISOString(),
        maxCustomPoliciesPerSpace: 50
      });
      await client.query("rollback");
      transactionStarted = false;
      return bundle;
    } finally {
      if (transactionStarted) await client.query("rollback").catch(() => undefined);
      client.release();
    }
  }

  function tenantRequests(bundle: Record<string, unknown>, tenant: ResolvedPlatformTenantScope): InternalRequest[] {
    const requests = Array.isArray(bundle.requests) ? bundle.requests : [];
    return requests.filter((request): request is InternalRequest => {
      if (!request || typeof request !== "object" || Array.isArray(request)) return false;
      const scope = (request as { scope?: unknown }).scope;
      if (!scope || typeof scope !== "object" || Array.isArray(scope)) return false;
      const scoped = scope as { organizationId?: unknown; spaceId?: unknown };
      return scoped.organizationId === tenant.organizationId && scoped.spaceId === tenant.spaceId;
    });
  }

  return {
    list: async (tenant, options = {}) => {
      const bundle = await buildBundle(tenant, options.projectId);
      // The builder already enforces Foundry's 50-custom-policy-per-Space
      // bound. Do not silently drop candidates merely because a caller asks
      // for a smaller page; an incomplete candidate list would be unsafe for
      // a governance decision.
      const requests = tenantRequests(bundle, tenant);
      const source = bundle.source && typeof bundle.source === "object" && !Array.isArray(bundle.source)
        ? bundle.source as Record<string, unknown>
        : {};
      const summary = bundle.summary && typeof bundle.summary === "object" && !Array.isArray(bundle.summary)
        ? bundle.summary as Record<string, unknown>
        : {};
      const blockedCandidates = Array.isArray(bundle.blockedCandidates)
        ? bundle.blockedCandidates.filter((candidate): candidate is Record<string, unknown> => (
          Boolean(candidate) && typeof candidate === "object" && !Array.isArray(candidate)
          && (candidate.organizationId === tenant.organizationId || candidate.organizationId === undefined)
          && (candidate.spaceId === tenant.spaceId || candidate.spaceId === undefined)
        ))
        : [];
      return {
        ok: true,
        kind: "control_panel_data_connection_retention_requests",
        generatedAt: typeof bundle.generatedAt === "string" ? bundle.generatedAt : new Date().toISOString(),
        source: {
          diagnostic: "db:storage:status",
          ...(typeof source.diagnosticStatus === "string" ? { diagnosticStatus: source.diagnosticStatus } : {}),
          readOnly: true,
          archiveOrDeletePerformed: false
        },
        summary: {
          inputCandidates: Number(summary.inputCandidates) || 0,
          ignoredCandidates: Number(summary.ignoredCandidates) || 0,
          proposedRequests: requests.length,
          blockedCandidates: blockedCandidates.length,
          spaces: Number(summary.spaces) || 0
        },
        requests,
        blockedCandidates
      };
    },
    get: async (tenant, requestId) => {
      const normalizedRequestId = requestId.trim();
      if (!/^request-[a-z0-9-]+$/.test(normalizedRequestId)) return null;
      const bundle = await buildBundle(tenant);
      return tenantRequests(bundle, tenant).find((request) => request.requestId === normalizedRequestId) ?? null;
    }
  };
}

import type {
  DataConnectionSourceAccessRecord,
  DataConnectionSourceAccessResponse,
  DataConnectionSourceAccessesResponse
} from "#shared/data-connection";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";

export interface DataConnectionSourceAccessStore {
  list(limit: number, scope: DataConnectionProjectScope): Promise<DataConnectionSourceAccessesResponse>;
  record(sourceId: string, scope: DataConnectionProjectScope): Promise<DataConnectionSourceAccessResponse>;
}

export function createDataConnectionSourceAccessStore({
  persistence,
  storage = {}
}: {
  persistence: PlatformPersistenceService;
  storage?: PlatformStorageOptions;
}): DataConnectionSourceAccessStore {
  const namespace = storage.namespace?.trim() || "default";
  const audit = persistence.dataConnectionAudit;
  if (!audit) {
    const error = new Error("PostgreSQL Data Connection source access persistence is required");
    (error as { status?: number }).status = 503;
    throw error;
  }
  return {
    async list(limit, scope) {
      const identity = requiredSourceAccessIdentity(scope);
      const boundedLimit = Math.max(1, Math.min(100, Math.floor(Number.isFinite(limit) ? limit : 12)));
      const accesses = await audit.listSourceAccesses(namespace, boundedLimit, {
        projectId: identity.projectId,
        actor: identity.actor,
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
      });
      return {
        ok: true,
        kind: "data_connection_source_accesses",
        generatedAt: new Date().toISOString(),
        accesses
      };
    },
    async record(sourceId, scope) {
      const identity = requiredSourceAccessIdentity(scope);
      const normalizedSourceId = requiredString(sourceId, "data connection source access requires sourceId");
      const now = new Date().toISOString();
      const access: DataConnectionSourceAccessRecord = {
        projectId: identity.projectId,
        sourceId: normalizedSourceId,
        actor: identity.actor,
        lastViewedAt: now
      };
      await audit.upsertSourceAccess(namespace, access, {
        ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
        ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
      });
      return {
        ok: true,
        kind: "data_connection_source_access",
        generatedAt: now,
        access
      };
    }
  };
}

function requiredSourceAccessIdentity(scope: DataConnectionProjectScope): { projectId: string; actor: string } {
  return {
    projectId: requiredString(scope.projectId, "data connection source access requires projectId"),
    actor: requiredString(scope.actor, "data connection source access requires verified actor")
  };
}

function requiredString(value: unknown, message: string): string {
  const normalized = typeof value === "string" ? value.trim() : "";
  if (normalized) return normalized;
  const error = new Error(message);
  (error as { status?: number }).status = 400;
  throw error;
}

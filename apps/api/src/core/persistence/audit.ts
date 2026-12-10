import type { AgentAuditResult, AskResponse } from "#shared";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "./platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "./platform_storage.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/access/project_context_filtering.js";
import { platformTenantScope, type PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

const AUDIT_AREA = "audit";
type AgentAuditScope = PlatformProjectContextFilters & PlatformTenantScope;

function auditPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function requireAuditPersistence(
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

export async function appendAgentAudit(
  _appRoot: string,
  response: AskResponse,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  scope: AgentAuditScope = {}
): Promise<AgentAuditResult> {
  const persistenceService = requireAuditPersistence(persistence, "agent audit");
  const tenant = platformTenantScope(scope);
  try {
    const namespace = auditPersistenceNamespace(storage);
    await persistenceService.writeBatch([{
      kind: "event.append",
      event: {
        namespace,
        area: AUDIT_AREA,
        ...tenant,
        eventType: "agent.session.completed",
        recordId: response.sessionId,
        payload: {
          sessionId: response.sessionId,
          createdAt: response.createdAt,
          mode: response.mode,
          intent: response.intent,
          riskLevel: response.riskLevel,
          projectId: scope.projectId || undefined,
          resourceId: scope.resourceId || undefined,
          resourceType: scope.resourceType || undefined,
          evidenceCount: response.evidence.length,
          toolCalls: response.toolCalls.map((call) => call.name)
        }
      }
    }]);
    return {
      written: true,
      path: `platform://${namespace}/${AUDIT_AREA}/agent-session/${response.sessionId}`
    };
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist agent audit");
    return {
      written: false,
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

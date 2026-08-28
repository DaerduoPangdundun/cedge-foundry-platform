import type { AgentAuditResult, AgentSessionRecord, AskResponse } from "#shared";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "./platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "./platform_storage.js";
import type { PlatformProjectContextFilters } from "../../platform/projects/project_context_filtering.js";
import { platformTenantScope, type PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";

const AUDIT_AREA = "audit";
type AgentAuditScope = PlatformProjectContextFilters & PlatformTenantScope;

function auditPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function toSessionRecord(response: AskResponse, scope: AgentAuditScope = {}): AgentSessionRecord {
  const tenant = platformTenantScope(scope);
  return {
    sessionId: response.sessionId,
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.resourceId ? { resourceId: scope.resourceId } : {}),
    ...(scope.resourceType ? { resourceType: scope.resourceType } : {}),
    ...tenant,
    createdAt: response.createdAt,
    mode: response.mode,
    intent: response.intent,
    riskLevel: response.riskLevel,
    question: response.question,
    answer: response.answer,
    llmUsed: response.llmUsed,
    llmError: response.llmError,
    evidenceCount: response.evidence.length,
    evidencePackageId: response.evidencePackage?.packageId,
    evidencePreview: response.evidence.slice(0, 8).map((item) => ({
      kind: item.kind,
      title: item.title,
      context: item.context
    })),
    toolCalls: response.toolCalls,
    toolboxes: response.toolboxes,
    plan: response.plan,
    nextActions: response.nextActions
  };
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

export async function appendAgentAudit(
  _appRoot: string,
  response: AskResponse,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  scope: AgentAuditScope = {}
): Promise<AgentAuditResult> {
  const persistenceService = requireAuditPersistence(persistence, "agent audit");
  const record = toSessionRecord(response, scope);
  const tenant = platformTenantScope(scope);
  try {
    const namespace = auditPersistenceNamespace(storage);
    await persistenceService.writeBatch([
      {
        kind: "agent-session.upsert",
        namespace,
        ...tenant,
        session: record
      },
      {
        kind: "event.append",
        event: {
          namespace,
          area: AUDIT_AREA,
          ...tenant,
          eventType: "agent.session.completed",
          recordId: record.sessionId,
          payload: {
            sessionId: record.sessionId,
            createdAt: record.createdAt,
            mode: record.mode,
            intent: record.intent,
            riskLevel: record.riskLevel,
            projectId: record.projectId,
            resourceId: record.resourceId,
            resourceType: record.resourceType,
            evidenceCount: record.evidenceCount,
            toolCalls: record.toolCalls.map((call) => call.name)
          }
        }
      }
    ]);
    return {
      written: true,
      path: `platform://${namespace}/${AUDIT_AREA}/agent-session/${record.sessionId}`
    };
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "Persist agent audit");
    return {
      written: false,
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

async function listAgentSessionsFromPersistence(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  limit: number,
  scope: AgentAuditScope = {}
): Promise<AgentSessionRecord[]> {
  return requireCoreAuditPersistence(persistence)
    .listAgentSessions(auditPersistenceNamespace(storage), Math.max(1, Math.min(500, limit)), scope);
}

export async function listAgentSessions(
  _appRoot: string,
  limit = 20,
  storage: PlatformStorageOptions = {},
  persistence?: PlatformPersistenceService,
  scope: AgentAuditScope = {}
): Promise<AgentSessionRecord[]> {
  const boundedLimit = Math.max(1, Math.min(200, limit));
  const persistenceService = requireAuditPersistence(persistence, "agent audit sessions");

  try {
    const persistedRecords = await listAgentSessionsFromPersistence(storage, persistenceService, boundedLimit * 2, scope);
    return persistedRecords
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, boundedLimit);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, "List agent audit sessions");
    throw error;
  }
}

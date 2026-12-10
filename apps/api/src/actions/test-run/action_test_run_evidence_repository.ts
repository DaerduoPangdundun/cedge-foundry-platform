import type { ActionTestRunEvidenceRecord } from "#shared/action-test-runs";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";

const MAIN_AREA = "action-test-runs";
// Branch evidence uses a separate area so records written before branch scoping
// remain queryable on Main without scanning or mixing them with branch evidence.
const BRANCH_AREA = "action-test-run-branches";
const EVENT_TYPE = "action.test_run.completed";

export interface ActionTestRunEvidenceQuery {
  actionTypeId: string;
  organizationId: string;
  spaceId: string;
  projectId?: string;
  branchId?: string;
  limit?: number;
}

export interface PlatformActionTestRunEvidenceRepository {
  append(record: ActionTestRunEvidenceRecord): Promise<void>;
  list(query: ActionTestRunEvidenceQuery): Promise<ActionTestRunEvidenceRecord[]>;
}

export function createPersistenceActionTestRunEvidenceRepository(
  persistence: PlatformPersistenceService,
  namespace?: string
): PlatformActionTestRunEvidenceRepository {
  const resolvedNamespace = persistenceNamespace(namespace);
  return {
    async append(record) {
      await persistence.appendEvent({
        namespace: resolvedNamespace,
        area: evidenceArea(record.branchId),
        organizationId: record.organizationId,
        spaceId: record.spaceId,
        eventType: EVENT_TYPE,
        recordId: record.testRunId,
        payload: { ...record }
      });
    },
    async list(query) {
      if (!persistence.listEvents) {
        throw new Error("Action Test Run evidence queries are unavailable for the configured persistence provider.");
      }
      const branchId = testRunEvidenceBranch(query.branchId);
      const events = await persistence.listEvents({
        namespace: resolvedNamespace,
        area: evidenceArea(branchId),
        organizationId: requiredText(query.organizationId, "organizationId"),
        spaceId: requiredText(query.spaceId, "spaceId"),
        eventTypes: [EVENT_TYPE],
        payloadTextFilters: [
          { path: ["actionTypeId"], equals: requiredText(query.actionTypeId, "actionTypeId") },
          ...(query.projectId ? [{ path: ["projectId"], equals: query.projectId }] : []),
          ...(branchId ? [{ path: ["branchId"], equals: branchId }] : [])
        ],
        limit: boundedLimit(query.limit)
      });
      return events
        .map((event) => evidenceRecord(event.payload))
        .filter((record): record is ActionTestRunEvidenceRecord => Boolean(record))
        .filter((record) => !query.projectId || record.projectId === query.projectId)
        .filter((record) => testRunEvidenceBranch(record.branchId) === branchId)
        .sort((left, right) => right.completedAt.localeCompare(left.completedAt));
    }
  };
}

export function createMemoryActionTestRunEvidenceRepository(): PlatformActionTestRunEvidenceRepository {
  const records = new Map<string, ActionTestRunEvidenceRecord>();
  return {
    async append(record) {
      records.set(evidenceKey(record), structuredClone(record));
    },
    async list(query) {
      return Array.from(records.values())
        .filter((record) => record.organizationId === query.organizationId && record.spaceId === query.spaceId)
        .filter((record) => record.actionTypeId === query.actionTypeId)
        .filter((record) => !query.projectId || record.projectId === query.projectId)
        .filter((record) => testRunEvidenceBranch(record.branchId) === testRunEvidenceBranch(query.branchId))
        .sort((left, right) => right.completedAt.localeCompare(left.completedAt))
        .slice(0, boundedLimit(query.limit))
        .map((record) => structuredClone(record));
    }
  };
}

function testRunEvidenceBranch(branchId: string | undefined): string | undefined {
  return branchId && branchId !== "main" ? branchId : undefined;
}

function evidenceArea(branchId: string | undefined): string {
  return testRunEvidenceBranch(branchId) ? BRANCH_AREA : MAIN_AREA;
}

function evidenceRecord(value: unknown): ActionTestRunEvidenceRecord | null {
  if (!isRecord(value)
    || !text(value.testRunId)
    || !text(value.actionTypeId)
    || !text(value.actionTypeVersion)
    || !text(value.definitionDigest)
    || !text(value.externalCallDigest)
    || !text(value.currentPrincipalId)
    || !text(value.projectId)
    || (value.branchId !== undefined && !text(value.branchId))
    || !text(value.organizationId)
    || !text(value.spaceId)
    || !text(value.startedAt)
    || !text(value.completedAt)
    || !["completed", "blocked", "failed"].includes(String(value.status))
    || typeof value.resultComputed !== "boolean"
    || value.ontologyEditsApplied !== false
    || typeof value.externalCallsExecuted !== "boolean"
    || value.postEffectsExecuted !== false
    || !Array.isArray(value.blockers)
    || !Array.isArray(value.warnings)) {
    return null;
  }
  return structuredClone(value) as unknown as ActionTestRunEvidenceRecord;
}

function evidenceKey(record: ActionTestRunEvidenceRecord): string {
  return `${record.organizationId}\u0000${record.spaceId}\u0000${record.testRunId}`;
}

function boundedLimit(value: number | undefined): number {
  if (value === undefined) return 25;
  if (!Number.isInteger(value) || value < 1) throw new Error("Action Test Run evidence limit must be a positive integer.");
  return Math.min(value, 100);
}

function requiredText(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized) throw new Error(`Action Test Run evidence ${field} is required.`);
  return normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

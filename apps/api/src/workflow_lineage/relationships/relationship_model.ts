import { createHash } from "node:crypto";
import type {
  WorkflowLineageBranchState,
  WorkflowLineageRelationshipHistoryItem,
  WorkflowLineageRelationshipMutation,
  WorkflowLineageRelationshipQuery,
  WorkflowLineageRelationshipQueryRecord,
  WorkflowLineageRelationshipRecord,
  WorkflowLineageRelationships
} from "#shared/workflow-lineage";
import type {
  PlatformWorkflowLineageRelationshipState,
  PlatformWorkflowLineageRemovedEdgeState
} from "../persistence/platform_workflow_lineage_persistence.js";

export const WORKFLOW_LINEAGE_RELATIONSHIPS_VERSION = 1;

const MAX_RELATIONSHIP_ID_LENGTH = 160;
const MAX_RELATIONSHIP_LABEL_LENGTH = 80;
const MAX_RELATIONSHIP_TYPE_LENGTH = 120;
const MAX_EXPECTED_UPDATED_AT_LENGTH = 80;

export class WorkflowLineageRelationshipsError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export interface StoredWorkflowLineageRelationships extends WorkflowLineageRelationships {
  version: 1;
}

export type StoredWorkflowLineageRelationshipState = PlatformWorkflowLineageRelationshipState;
export type StoredWorkflowLineageRemovedEdgeState = PlatformWorkflowLineageRemovedEdgeState;

export interface RelationshipValidationOptions {
  validNodeIds?: ReadonlySet<string>;
}

export interface WorkflowLineageRelationshipQueryResult {
  query: WorkflowLineageRelationshipQuery;
  relationships: WorkflowLineageRelationships;
  relationshipRecords: WorkflowLineageRelationshipQueryRecord[];
}

export function emptyRelationships(): WorkflowLineageRelationships {
  return {
    relationships: [],
    removedEdgeIds: [],
    updatedAt: new Date(0).toISOString()
  };
}

export function uniqueStrings(values: unknown[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function normalizeOptionalText(value: unknown, field: string, maxLength: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new WorkflowLineageRelationshipsError(`${field} must be a string`);
  }
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) return undefined;
  if (normalized.length > maxLength) {
    throw new WorkflowLineageRelationshipsError(`${field} must be ${maxLength} characters or less`);
  }
  return normalized;
}

export function normalizeRequiredText(value: unknown, field: string, maxLength: number): string {
  const normalized = normalizeOptionalText(value, field, maxLength);
  if (!normalized) {
    throw new WorkflowLineageRelationshipsError(`${field} is required`);
  }
  return normalized;
}

export function normalizeBranchState(value: unknown): WorkflowLineageBranchState | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (value === "live" || value === "onBranch" || value === "changed") return value;
  throw new WorkflowLineageRelationshipsError("branchState must be live, onBranch, or changed");
}

export function normalizeExpectedUpdatedAt(value: unknown): string | undefined {
  const normalized = normalizeOptionalText(value, "expectedUpdatedAt", MAX_EXPECTED_UPDATED_AT_LENGTH);
  if (!normalized) return undefined;
  if (!Number.isFinite(Date.parse(normalized))) {
    throw new WorkflowLineageRelationshipsError("expectedUpdatedAt must be an ISO timestamp");
  }
  return normalized;
}

export function assertExpectedUpdatedAt(
  expectedUpdatedAt: string | undefined,
  currentUpdatedAt: string | undefined,
  label: string
): void {
  if (!expectedUpdatedAt) return;
  if (!currentUpdatedAt || currentUpdatedAt !== expectedUpdatedAt) {
    throw new WorkflowLineageRelationshipsError(`${label} was changed by another writer; refresh and retry`, 409);
  }
}

export function relationshipIdFor(record: Pick<WorkflowLineageRelationshipRecord, "from" | "to" | "relationType" | "label">): string {
  const hash = createHash("sha256")
    .update(`${record.from}\n${record.to}\n${record.relationType}\n${record.label ?? ""}`)
    .digest("hex")
    .slice(0, 16);
  return `custom-${hash}`;
}

export function normalizeRelationshipRecord(
  value: unknown,
  fallbackUpdatedAt: string,
  fallbackUpdatedBy?: string
): WorkflowLineageRelationshipRecord | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Partial<WorkflowLineageRelationshipRecord>;
  try {
    const from = normalizeRequiredText(record.from, "from", MAX_RELATIONSHIP_ID_LENGTH);
    const to = normalizeRequiredText(record.to, "to", MAX_RELATIONSHIP_ID_LENGTH);
    const relationType = normalizeRequiredText(record.relationType, "relationType", MAX_RELATIONSHIP_TYPE_LENGTH);
    const label = normalizeOptionalText(record.label, "label", MAX_RELATIONSHIP_LABEL_LENGTH);
    const id = normalizeOptionalText(record.id, "id", MAX_RELATIONSHIP_ID_LENGTH)
      ?? relationshipIdFor({ from, to, relationType, label });
    return {
      id,
      from,
      to,
      ...(label ? { label } : {}),
      relationType,
      branchState: normalizeBranchState(record.branchState),
      updatedAt: typeof record.updatedAt === "string" && record.updatedAt.trim() ? record.updatedAt : fallbackUpdatedAt,
      updatedBy: typeof record.updatedBy === "string" && record.updatedBy.trim() ? record.updatedBy : fallbackUpdatedBy
    };
  } catch {
    return null;
  }
}

export function normalizeStoredRelationships(value: unknown): WorkflowLineageRelationships | null {
  if (!value || typeof value !== "object") return null;
  const stored = value as Partial<StoredWorkflowLineageRelationships>;
  if (stored.version !== WORKFLOW_LINEAGE_RELATIONSHIPS_VERSION && stored.version !== undefined) return null;
  const updatedAt = typeof stored.updatedAt === "string" && stored.updatedAt.trim()
    ? stored.updatedAt
    : new Date(0).toISOString();
  const updatedBy = typeof stored.updatedBy === "string" && stored.updatedBy.trim() ? stored.updatedBy : undefined;
  return {
    relationships: Array.isArray(stored.relationships)
      ? stored.relationships
          .map((relationship) => normalizeRelationshipRecord(relationship, updatedAt, updatedBy))
          .filter((relationship): relationship is WorkflowLineageRelationshipRecord => Boolean(relationship))
      : [],
    removedEdgeIds: uniqueStrings(Array.isArray(stored.removedEdgeIds) ? stored.removedEdgeIds : []),
    updatedAt,
    updatedBy
  };
}

export function storedRelationshipsFromOverlay(relationships: WorkflowLineageRelationships): StoredWorkflowLineageRelationships {
  return {
    version: WORKFLOW_LINEAGE_RELATIONSHIPS_VERSION,
    relationships: relationships.relationships,
    removedEdgeIds: relationships.removedEdgeIds,
    updatedAt: relationships.updatedAt,
    updatedBy: relationships.updatedBy
  };
}

export function latestIso(left: string, right: string): string {
  return left.localeCompare(right) >= 0 ? left : right;
}

export function normalizeStoredRelationshipState(value: unknown): StoredWorkflowLineageRelationshipState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const stored = value as Partial<StoredWorkflowLineageRelationshipState>;
  if (stored.version !== WORKFLOW_LINEAGE_RELATIONSHIPS_VERSION && stored.version !== undefined) return null;
  if (stored.state !== "active" && stored.state !== "deleted") return null;
  if (typeof stored.runtimeId !== "string" || !stored.runtimeId.trim()) return null;
  const relationshipId = typeof stored.relationshipId === "string" && stored.relationshipId.trim()
    ? stored.relationshipId.trim()
    : undefined;
  if (!relationshipId) return null;
  const updatedAt = typeof stored.updatedAt === "string" && stored.updatedAt.trim()
    ? stored.updatedAt
    : new Date(0).toISOString();
  const relationship = normalizeRelationshipRecord(stored.relationship, updatedAt, stored.updatedBy);
  return {
    version: WORKFLOW_LINEAGE_RELATIONSHIPS_VERSION,
    runtimeId: stored.runtimeId,
    ...(typeof stored.organizationId === "string" && stored.organizationId.trim() ? { organizationId: stored.organizationId } : {}),
    ...(typeof stored.spaceId === "string" && stored.spaceId.trim() ? { spaceId: stored.spaceId } : {}),
    ...(typeof stored.projectId === "string" && stored.projectId.trim() ? { projectId: stored.projectId } : {}),
    ...(typeof stored.resourceId === "string" && stored.resourceId.trim() ? { resourceId: stored.resourceId } : {}),
    ...(typeof stored.resourceType === "string" && stored.resourceType.trim() ? { resourceType: stored.resourceType } : {}),
    relationshipId,
    state: stored.state,
    ...(relationship ? { relationship } : {}),
    updatedAt,
    updatedBy: typeof stored.updatedBy === "string" && stored.updatedBy.trim() ? stored.updatedBy : undefined,
    deletedAt: typeof stored.deletedAt === "string" && stored.deletedAt.trim() ? stored.deletedAt : undefined
  };
}

export function normalizeStoredRemovedEdgeState(value: unknown): StoredWorkflowLineageRemovedEdgeState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const stored = value as Partial<StoredWorkflowLineageRemovedEdgeState>;
  if (stored.version !== WORKFLOW_LINEAGE_RELATIONSHIPS_VERSION && stored.version !== undefined) return null;
  if (stored.state !== "active" && stored.state !== "inactive") return null;
  if (typeof stored.runtimeId !== "string" || !stored.runtimeId.trim()) return null;
  const edgeId = typeof stored.edgeId === "string" && stored.edgeId.trim() ? stored.edgeId.trim() : undefined;
  if (!edgeId) return null;
  return {
    version: WORKFLOW_LINEAGE_RELATIONSHIPS_VERSION,
    runtimeId: stored.runtimeId,
    ...(typeof stored.organizationId === "string" && stored.organizationId.trim() ? { organizationId: stored.organizationId } : {}),
    ...(typeof stored.spaceId === "string" && stored.spaceId.trim() ? { spaceId: stored.spaceId } : {}),
    ...(typeof stored.projectId === "string" && stored.projectId.trim() ? { projectId: stored.projectId } : {}),
    ...(typeof stored.resourceId === "string" && stored.resourceId.trim() ? { resourceId: stored.resourceId } : {}),
    ...(typeof stored.resourceType === "string" && stored.resourceType.trim() ? { resourceType: stored.resourceType } : {}),
    edgeId,
    state: stored.state,
    updatedAt: typeof stored.updatedAt === "string" && stored.updatedAt.trim()
      ? stored.updatedAt
      : new Date(0).toISOString(),
    updatedBy: typeof stored.updatedBy === "string" && stored.updatedBy.trim() ? stored.updatedBy : undefined
  };
}

export function mergeRelationshipRecords(
  aggregate: WorkflowLineageRelationships,
  relationshipStates: StoredWorkflowLineageRelationshipState[],
  removedEdgeStates: StoredWorkflowLineageRemovedEdgeState[]
): WorkflowLineageRelationships {
  if (!relationshipStates.length && !removedEdgeStates.length) return aggregate;

  const relationships = new Map(aggregate.relationships.map((relationship) => [relationship.id, relationship]));
  const removedEdgeIds = new Set(aggregate.removedEdgeIds);
  let updatedAt = aggregate.updatedAt;
  let updatedBy = aggregate.updatedBy;

  for (const state of relationshipStates.slice().sort((left, right) => left.updatedAt.localeCompare(right.updatedAt))) {
    updatedAt = latestIso(updatedAt, state.updatedAt);
    updatedBy = state.updatedBy ?? updatedBy;
    if (state.state === "active" && state.relationship) {
      relationships.set(state.relationship.id, state.relationship);
      removedEdgeIds.delete(state.relationship.id);
      continue;
    }
    relationships.delete(state.relationshipId);
    removedEdgeIds.delete(state.relationshipId);
  }

  for (const state of removedEdgeStates.slice().sort((left, right) => left.updatedAt.localeCompare(right.updatedAt))) {
    updatedAt = latestIso(updatedAt, state.updatedAt);
    updatedBy = state.updatedBy ?? updatedBy;
    if (state.state === "active" && !relationships.has(state.edgeId)) {
      removedEdgeIds.add(state.edgeId);
      continue;
    }
    removedEdgeIds.delete(state.edgeId);
  }

  return {
    relationships: [...relationships.values()].sort((left, right) => left.id.localeCompare(right.id)),
    removedEdgeIds: [...removedEdgeIds].sort((left, right) => left.localeCompare(right)),
    updatedAt,
    updatedBy
  };
}

export function boundedRelationshipQueryLimit(value: number | undefined): number {
  return Math.max(1, Math.min(Number.isFinite(value ?? NaN) ? Math.floor(value as number) : 100, 500));
}

export function boundedRelationshipHistoryLimit(value: number | undefined): number {
  return Math.max(1, Math.min(Number.isFinite(value ?? NaN) ? Math.floor(value as number) : 100, 100));
}

export function relationshipQueryRecordFromRelationship(
  relationship: WorkflowLineageRelationshipRecord
): WorkflowLineageRelationshipQueryRecord {
  return {
    id: relationship.id,
    state: "active",
    relationship,
    from: relationship.from,
    to: relationship.to,
    relationType: relationship.relationType,
    label: relationship.label,
    branchState: relationship.branchState,
    updatedAt: relationship.updatedAt,
    updatedBy: relationship.updatedBy
  };
}

export function relationshipQueryRecordFromState(
  state: StoredWorkflowLineageRelationshipState
): WorkflowLineageRelationshipQueryRecord {
  return {
    id: state.relationshipId,
    state: state.state,
    relationship: state.relationship,
    from: state.relationship?.from,
    to: state.relationship?.to,
    relationType: state.relationship?.relationType,
    label: state.relationship?.label,
    branchState: state.relationship?.branchState,
    updatedAt: state.updatedAt,
    updatedBy: state.updatedBy,
    deletedAt: state.deletedAt
  };
}

export function relationshipRecordMatchesQuery(
  record: WorkflowLineageRelationshipQueryRecord,
  query: WorkflowLineageRelationshipQuery
): boolean {
  if (query.state && record.state !== query.state) return false;
  if (query.from && record.from !== query.from) return false;
  if (query.to && record.to !== query.to) return false;
  if (query.relationType && record.relationType !== query.relationType) return false;
  return true;
}

export function relationshipHistoryItemFromQueryRecord(
  runtimeId: string,
  relationshipId: string,
  record: WorkflowLineageRelationshipQueryRecord
): WorkflowLineageRelationshipHistoryItem {
  const eventType = record.state === "deleted"
    ? "workflow-lineage.relationship.deleted"
    : "workflow-lineage.relationship.upserted";
  return {
    eventType,
    state: record.state,
    runtimeId,
    relationshipId,
    ...(record.relationship ? { relationship: record.relationship } : {}),
    ...(record.state === "deleted" ? { relationshipExisted: Boolean(record.relationship) } : {}),
    createdAt: record.deletedAt ?? record.updatedAt,
    updatedAt: record.updatedAt,
    updatedBy: record.updatedBy
  };
}

export function normalizeWorkflowLineageRelationship(
  value: WorkflowLineageRelationshipMutation,
  actor: string,
  options: RelationshipValidationOptions = {}
): WorkflowLineageRelationshipRecord {
  const from = normalizeRequiredText(value.from, "from", MAX_RELATIONSHIP_ID_LENGTH);
  const to = normalizeRequiredText(value.to, "to", MAX_RELATIONSHIP_ID_LENGTH);
  if (from === to) {
    throw new WorkflowLineageRelationshipsError("from and to must be different nodes");
  }
  if (options.validNodeIds && (!options.validNodeIds.has(from) || !options.validNodeIds.has(to))) {
    throw new WorkflowLineageRelationshipsError("relationship endpoints must reference existing workflow lineage nodes", 404);
  }
  normalizeExpectedUpdatedAt(value.expectedUpdatedAt);
  const relationType = normalizeRequiredText(value.relationType, "relationType", MAX_RELATIONSHIP_TYPE_LENGTH);
  const label = normalizeOptionalText(value.label, "label", MAX_RELATIONSHIP_LABEL_LENGTH);
  const id = normalizeOptionalText(value.id ?? value.edgeId, "id", MAX_RELATIONSHIP_ID_LENGTH)
    ?? relationshipIdFor({ from, to, relationType, label });
  return {
    id,
    from,
    to,
    ...(label ? { label } : {}),
    relationType,
    branchState: normalizeBranchState(value.branchState) ?? "changed",
    updatedAt: new Date().toISOString(),
    updatedBy: actor
  };
}

export function normalizeWorkflowLineageRelationshipId(value: unknown): string {
  return normalizeRequiredText(value, "id", MAX_RELATIONSHIP_ID_LENGTH);
}

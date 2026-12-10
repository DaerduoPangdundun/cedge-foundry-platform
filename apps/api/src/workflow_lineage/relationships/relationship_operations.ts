import type {
  WorkflowLineageRelationshipRecord,
  WorkflowLineageRelationships
} from "#shared/workflow-lineage";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformPersistenceEvent } from "../../core/persistence/platform_persistence_primitives.js";
import type {
  PlatformWorkflowLineageOverlayCompactionOptions,
  PlatformWorkflowLineageOverlayCompactionResult
} from "../persistence/platform_workflow_lineage_persistence.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import {
  normalizeRelationshipRecord,
  WORKFLOW_LINEAGE_RELATIONSHIPS_VERSION
} from "./relationship_model.js";
import type {
  StoredWorkflowLineageRelationshipState,
  StoredWorkflowLineageRemovedEdgeState
} from "./relationship_model.js";
import {
  workflowLineageScopePayload,
  type WorkflowLineageStorageScope
} from "../persistence/workflow_lineage_scope.js";

export const WORKFLOW_LINEAGE_AREA = "workflow-lineage";
export const WORKFLOW_LINEAGE_RELATIONSHIP_RECORD_TYPE = "relationship";
export const WORKFLOW_LINEAGE_REMOVED_EDGE_RECORD_TYPE = "removed-edge";

export function workflowLineageNamespace(): string {
  return persistenceNamespace();
}

export function workflowLineageCompactionEvent(
  namespace: string,
  storageRuntimeId: string,
  scope: WorkflowLineageStorageScope,
  audit: PlatformWorkflowLineageOverlayCompactionOptions["audit"],
  result: PlatformWorkflowLineageOverlayCompactionResult
): PlatformPersistenceEvent {
  const scopePayload = workflowLineageScopePayload(scope);
  const { runtimeId, compactedAt, compactedBy } = audit;
  return {
    namespace,
    area: WORKFLOW_LINEAGE_AREA,
    eventType: "workflow-lineage.projection.compacted",
    recordId: storageRuntimeId,
    organizationId: scopePayload.organizationId,
    spaceId: scopePayload.spaceId,
    payload: {
      runtimeId,
      ...(storageRuntimeId !== runtimeId ? { storageRuntimeId } : {}),
      ...scopePayload,
      ...result,
      compactedAt,
      compactedBy
    }
  };
}

function activeRelationshipDedicatedOperation(
  runtimeId: string,
  relationship: WorkflowLineageRelationshipRecord,
  scope: WorkflowLineageStorageScope = {}
): PlatformPersistenceWriteOperation {
  const scopePayload = workflowLineageScopePayload(scope);
  return {
    kind: "workflow-lineage.relationship-state.upsert",
    namespace: workflowLineageNamespace(),
    state: {
      version: WORKFLOW_LINEAGE_RELATIONSHIPS_VERSION,
      runtimeId,
      ...scopePayload,
      relationshipId: relationship.id,
      state: "active",
      relationship,
      updatedAt: relationship.updatedAt,
      updatedBy: relationship.updatedBy
    }
  };
}

function deletedRelationshipDedicatedOperation(
  runtimeId: string,
  relationshipId: string,
  deletedAt: string,
  actor: string,
  relationship?: WorkflowLineageRelationshipRecord,
  scope: WorkflowLineageStorageScope = {}
): PlatformPersistenceWriteOperation {
  const scopePayload = workflowLineageScopePayload(scope);
  return {
    kind: "workflow-lineage.relationship-state.upsert",
    namespace: workflowLineageNamespace(),
    state: {
      version: WORKFLOW_LINEAGE_RELATIONSHIPS_VERSION,
      runtimeId,
      ...scopePayload,
      relationshipId,
      state: "deleted",
      ...(relationship ? { relationship } : {}),
      updatedAt: deletedAt,
      updatedBy: actor,
      deletedAt
    }
  };
}

function removedEdgeDedicatedOperation(
  runtimeId: string,
  edgeId: string,
  state: StoredWorkflowLineageRemovedEdgeState["state"],
  updatedAt: string,
  actor: string,
  scope: WorkflowLineageStorageScope = {}
): PlatformPersistenceWriteOperation {
  const scopePayload = workflowLineageScopePayload(scope);
  return {
    kind: "workflow-lineage.removed-edge-state.upsert",
    namespace: workflowLineageNamespace(),
    state: {
      version: WORKFLOW_LINEAGE_RELATIONSHIPS_VERSION,
      runtimeId,
      ...scopePayload,
      edgeId,
      state,
      updatedAt,
      updatedBy: actor
    }
  };
}

export function relationshipStateOperations(
  runtimeId: string,
  relationships: WorkflowLineageRelationships,
  eventType: "workflow-lineage.relationship.upserted" | "workflow-lineage.relationship.deleted",
  actor: string,
  eventDetails: Record<string, unknown>,
  scope: WorkflowLineageStorageScope = {}
): PlatformPersistenceWriteOperation[] {
  if (eventType === "workflow-lineage.relationship.upserted") {
    const relationship = relationships.relationships.find((item) => item.id === (eventDetails.relationship as { id?: unknown } | undefined)?.id);
    if (!relationship) return [];
    return [
      activeRelationshipDedicatedOperation(runtimeId, relationship, scope),
      removedEdgeDedicatedOperation(runtimeId, relationship.id, "inactive", relationship.updatedAt, actor, scope)
    ];
  }
  const relationshipId = typeof eventDetails.relationshipId === "string" ? eventDetails.relationshipId : undefined;
  if (!relationshipId) return [];
  if (eventDetails.relationshipExisted === true) {
    const deletedRelationship = normalizeRelationshipRecord(eventDetails.relationship, relationships.updatedAt, actor) ?? undefined;
    return [
      deletedRelationshipDedicatedOperation(runtimeId, relationshipId, relationships.updatedAt, actor, deletedRelationship, scope),
      removedEdgeDedicatedOperation(runtimeId, relationshipId, "inactive", relationships.updatedAt, actor, scope)
    ];
  }
  return eventDetails.generatedEdgeRemoved === true
    ? [removedEdgeDedicatedOperation(runtimeId, relationshipId, "active", relationships.updatedAt, actor, scope)]
    : [];
}

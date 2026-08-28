import type {
  PlatformPersistenceEvent,
  PlatformPersistenceTransaction
} from "../platform_persistence_primitives.js";
import type { PlatformPersistenceWriteOperation } from "../platform_persistence_service.js";
import { platformTenantScope } from "../../../platform/tenancy/platform_tenant_scope.js";

type WriteOperationKind = PlatformPersistenceWriteOperation["kind"];
type WriteOperationOf<K extends WriteOperationKind> = Extract<PlatformPersistenceWriteOperation, { kind: K }>;
type TenantScope = { organizationId?: string; spaceId?: string };

function sameTenant(left: TenantScope, right: TenantScope): boolean {
  const leftTenant = platformTenantScope(left);
  const rightTenant = platformTenantScope(right);
  return leftTenant.organizationId === rightTenant.organizationId && leftTenant.spaceId === rightTenant.spaceId;
}

function contiguousOperations<K extends WriteOperationKind>(
  operations: PlatformPersistenceWriteOperation[],
  start: number,
  kind: K,
  scope: (operation: WriteOperationOf<K>) => TenantScope,
  matches?: (operation: WriteOperationOf<K>, first: WriteOperationOf<K>) => boolean,
  maxOperations = Number.POSITIVE_INFINITY
): Array<WriteOperationOf<K>> {
  const first = operations[start];
  if (first?.kind !== kind) return [];
  const firstOperation = first as WriteOperationOf<K>;
  const firstScope = scope(firstOperation);
  const batch: Array<WriteOperationOf<K>> = [];
  for (let index = start; index < operations.length; index += 1) {
    if (batch.length >= maxOperations) break;
    const operation = operations[index];
    if (operation?.kind !== kind) break;
    const typedOperation = operation as WriteOperationOf<K>;
    if (!sameTenant(scope(typedOperation), firstScope)) break;
    if (matches && !matches(typedOperation, firstOperation)) break;
    batch.push(typedOperation);
  }
  return batch;
}

export function contiguousEventAppends(
  operations: PlatformPersistenceWriteOperation[],
  start: number
): PlatformPersistenceEvent[] {
  return contiguousOperations(operations, start, "event.append", (operation) => operation.event)
    .map((operation) => operation.event);
}

export function contiguousTransactionAppends(
  operations: PlatformPersistenceWriteOperation[],
  start: number
): Array<PlatformPersistenceTransaction<unknown>> {
  return contiguousOperations(operations, start, "transaction.append", (operation) => operation.transaction)
    .map((operation) => operation.transaction);
}

export const contiguousRecordUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(
  operations,
  start,
  "record.upsert",
  (operation) => operation.record,
  (operation, first) => operation.expected === undefined
    && first.expected === undefined
    && operation.record.area === "dataset-kernel"
    && first.record.area === "dataset-kernel",
  5_000
);

export const contiguousProjectResourceUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "project-resource.upsert", (operation) => operation);

export const contiguousProjectUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(
  operations,
  start,
  "project.upsert",
  (operation) => operation,
  (operation, first) => operation.expectedUpdatedAt === undefined && first.expectedUpdatedAt === undefined
);

export const contiguousPlatformSecretUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "platform-secret.upsert", (operation) => operation);

export const contiguousCodeBuildUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "code.build.upsert", (operation) => operation);

export const contiguousCodeProposalUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "code.proposal.upsert", (operation) => operation);

export const contiguousCodeRepositoryUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "code.repository.upsert", (operation) => operation);

export const contiguousCodeBranchUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "code.branch.upsert", (operation) => operation);

export const contiguousCodeFileUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "code.file.upsert", (operation) => operation);

export const contiguousCodeCommitUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "code.commit.upsert", (operation) => operation);

export const contiguousDataConnectionOperationUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "data-connection.operation.upsert", (operation) => operation);

export const contiguousDataConnectionConnectorAgentUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "data-connection.connector-agent.upsert", (operation) => operation);

export const contiguousObjectSetPolicyUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "object-set-policy.upsert", (operation) => operation);

export const contiguousObjectSetUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "object-set.upsert", (operation) => operation);

export const contiguousSavedObjectSetUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "saved-object-set.upsert", (operation) => operation);

export const contiguousDataConnectionSyncRunUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "data-connection.sync-run.upsert", (operation) => operation);

export const contiguousDataConnectionSyncSnapshotUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "data-connection.sync-snapshot.upsert", (operation) => operation);

export const contiguousAgentDraftUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "agent-draft.upsert", (operation) => operation);

export const contiguousAgentRunUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "agent-run.upsert", (operation) => operation);

export const contiguousAgentHarnessRunUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "agent-harness-run.upsert", (operation) => operation);

export const contiguousAgentHarnessSuiteUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "agent-harness-suite.upsert", (operation) => operation);

export const contiguousAgentJobUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "agent-job.upsert", (operation) => operation);

export const contiguousAgentProviderUsageAlertUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "agent-provider-usage-alert.upsert", (operation) => operation);

export const contiguousAgentRuntimeBudgetPolicyUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "agent-runtime-budget-policy.upsert", (operation) => operation);

export const contiguousLogicDraftUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "logic-draft.upsert", (operation) => operation);

export const contiguousLogicRunUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "logic-run.upsert", (operation) => operation);

export const contiguousLogicEvalRunUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "logic-eval-run.upsert", (operation) => operation);

export const contiguousLogicEvalComparisonUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "logic-eval-comparison.upsert", (operation) => operation);

export const contiguousModelStudioModelUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "model-studio.model.upsert", (operation) => operation);

export const contiguousModelStudioTrainingJobUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "model-studio.training-job.upsert", (operation) => operation);

export const contiguousToolResultUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "tool-result.upsert", (operation) => operation);

export const contiguousMemoryEntryUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "memory-entry.upsert", (operation) => operation);

export const contiguousMemoryProposalUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "memory-proposal.upsert", (operation) => operation);

export const contiguousMemorySkillUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "memory-skill.upsert", (operation) => operation);

export const contiguousMaterializationJobUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "materialization-job.upsert", (operation) => operation);

export const contiguousAgentSessionUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "agent-session.upsert", (operation) => operation);

export const contiguousScenarioRunUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "scenario-run.upsert", (operation) => operation);

export const contiguousSqlStudioWorkspaceStateUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "sql-studio.workspace-state.upsert", (operation) => operation);

export const contiguousApplicationWorkbenchUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "application-workbench.upsert", (operation) => operation);

export const contiguousMarketplaceInstallationUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "marketplace-installation.upsert", (operation) => operation);

export const contiguousWorkshopDraftUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "workshop-draft.upsert", (operation) => operation);

export const contiguousWorkshopPublishedAppUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(operations, start, "workshop-published-app.upsert", (operation) => operation);

export const contiguousWorkflowLineageRelationshipUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(
  operations,
  start,
  "workflow-lineage.relationship-state.upsert",
  (operation) => operation.state,
  (operation, first) => operation.namespace === first.namespace
);

export const contiguousWorkflowLineageRemovedEdgeUpserts = (
  operations: PlatformPersistenceWriteOperation[],
  start: number
) => contiguousOperations(
  operations,
  start,
  "workflow-lineage.removed-edge-state.upsert",
  (operation) => operation.state,
  (operation, first) => operation.namespace === first.namespace
);

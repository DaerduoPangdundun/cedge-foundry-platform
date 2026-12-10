import type { DataConnectionWriteBackProposalRecord } from "#shared/data-connection";
import { hasUnresolvedDataConnectionWriteBackDispatch } from "#shared/data-connection";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";

export class DataConnectionWriteBackDispatchConflict extends Error {
  readonly status = 409;
}

export function withWriteBackProposalLock<T>(
  persistence: PlatformPersistenceService | undefined,
  namespace: string | undefined,
  scope: DataConnectionProjectScope,
  proposalId: string,
  task: () => Promise<T>
): Promise<T> {
  if (!persistence) return task();
  if (!persistence.withAdvisoryLock) {
    throw Object.assign(new Error("Data Connection writeback proposal locking is unavailable."), { status: 503 });
  }
  const { organizationId, spaceId } = platformTenantScope(scope);
  const identity = [persistenceNamespace(namespace), organizationId, spaceId, proposalId];
  return persistence.withAdvisoryLock(`data-connection-writeback-proposal:${JSON.stringify(identity)}`, task);
}

export function assertWriteBackProposalDispatchable(proposal: DataConnectionWriteBackProposalRecord, dueAt?: string): void {
  const { proposalId, status } = proposal;
  if (hasUnresolvedDataConnectionWriteBackDispatch(proposal)) {
    throw new DataConnectionWriteBackDispatchConflict(
      `Data Connection writeback proposal ${proposalId} has an unresolved execution dispatch. Review and reconcile the connector state.`
    );
  }
  if (status !== "approved" && status !== "execution_failed") {
    throw new DataConnectionWriteBackDispatchConflict(
      `Data Connection writeback proposal ${proposalId} must be approved or retryable before execution.`
    );
  }
  if (dueAt && status === "execution_failed" && proposal.nextRetryAt && Date.parse(proposal.nextRetryAt) > Date.parse(dueAt)) {
    throw new DataConnectionWriteBackDispatchConflict(`Data Connection writeback proposal ${proposalId} is waiting for its retry window.`);
  }
}

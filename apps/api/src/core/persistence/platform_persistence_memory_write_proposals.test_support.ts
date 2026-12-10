import {
  inMemoryTerminalOutboxRecoveryPage,
  proposalLifecycleIds,
  writeProposalMatchesListQuery,
  type PlatformWriteProposalPersistence
} from "../../actions/proposals/write_proposal_persistence.js";
import {
  writeProposalVisibleForScope,
  writeOutboxVisibleForScope,
  writeOutboxEligibleForDrain
} from "./platform_persistence_memory_helpers_objects.test_support.js";
import { memoryKey, memoryKeyPrefix } from "./platform_persistence_memory_helpers_records.test_support.js";
import type { MemoryPlatformPersistenceContext } from "./platform_persistence_memory_state.test_support.js";

export function createMemoryWriteProposalsPersistence(
  context: MemoryPlatformPersistenceContext
): PlatformWriteProposalPersistence {
  const { writeProposals, writeExecutionOutbox, governedWriteEvents } = context;
  return {
    hasPendingIntakeProposals: async (namespace, scope) => {
      if (!scope.organizationId?.trim() || !scope.spaceId?.trim() || !scope.projectId?.trim()) {
        throw new Error("Pending proposal probes require explicit tenant and project scope.");
      }
      return Array.from(writeProposals.entries()).some(([key, record]) =>
        key.startsWith(memoryKeyPrefix({namespace, organizationId: scope.organizationId, spaceId: scope.spaceId}))
        && writeProposalVisibleForScope(record, scope) && (record.status === "draft"
          || record.status === "approved" && typeof record.approvalPolicy?.policyId === "string" && record.approvalPolicy.policyId.length > 0));
    },
    getWriteProposalLifecycleStates: async (namespace, proposalIds, scope) => {
      const ids = proposalLifecycleIds(proposalIds);
      if (!scope.organizationId?.trim() || !scope.spaceId?.trim()) throw new Error("Proposal lifecycle reads require explicit tenant scope.");
      return ids.flatMap(id => {
        const record = writeProposals.get(memoryKey({ namespace, organizationId: scope.organizationId, spaceId: scope.spaceId, id }));
        return record && writeProposalVisibleForScope(record, scope) ? [{proposalId: record.proposalId, status: record.status}] : [];
      });
    },
    getWriteProposal: async (namespace, proposalId, filters = {}) => {
      const proposal = writeProposals.get(memoryKey({
        namespace,
        organizationId: filters.organizationId,
        spaceId: filters.spaceId,
        id: proposalId
      })) ?? null;
      return proposal && writeProposalVisibleForScope(proposal, filters) ? proposal : null;
    },
    listWriteProposals: async (namespace, limit, filters = {}) => Array.from(writeProposals.entries())
      .filter(([key, proposal]) =>
        key.startsWith(memoryKeyPrefix({
          namespace,
          organizationId: filters.organizationId,
          spaceId: filters.spaceId
        })) &&
        writeProposalVisibleForScope(proposal, filters) && writeProposalMatchesListQuery(proposal, filters)
      )
      .map(([, proposal]) => proposal)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.proposalId.localeCompare(left.proposalId))
      .slice(0, limit),
    listAllWriteProposals: async (namespace, filters = {}) => Array.from(writeProposals.entries())
      .filter(([key, proposal]) =>
        key.startsWith(memoryKeyPrefix({
          namespace,
          organizationId: filters.organizationId,
          spaceId: filters.spaceId
        })) &&
        writeProposalVisibleForScope(proposal, filters) && writeProposalMatchesListQuery(proposal, filters)
      )
      .map(([, proposal]) => proposal)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.proposalId.localeCompare(left.proposalId)),
    appendWriteAuditEvent: async event => { governedWriteEvents.push(event); },
    upsertWriteProposal: async (namespace, proposal, event) => {
      writeProposals.set(memoryKey({
        namespace,
        organizationId: proposal.organizationId,
        spaceId: proposal.spaceId,
        id: proposal.proposalId
      }), proposal);
      governedWriteEvents.push(event);
    },
    listWriteExecutionOutbox: async (namespace, limit, filters = {}) => Array.from(writeExecutionOutbox.entries())
      .filter(([key, outbox]) =>
        key.startsWith(memoryKeyPrefix({
          namespace,
          organizationId: filters.organizationId,
          spaceId: filters.spaceId
        })) &&
        writeOutboxVisibleForScope(outbox, filters)
      )
      .map(([, outbox]) => outbox)
      .sort((left, right) =>
        right.updatedAt.localeCompare(left.updatedAt) ||
        right.createdAt.localeCompare(left.createdAt) ||
        right.outboxId.localeCompare(left.outboxId)
      )
      .slice(0, limit),
    listWriteExecutionOutboxRecoveryPage: async (namespace, limit, scope, before) => {
      if (!scope.organizationId?.trim() || !scope.spaceId?.trim()) throw new Error("Outbox recovery requires explicit tenant scope.");
      const prefix = memoryKeyPrefix({ namespace, organizationId: scope.organizationId, spaceId: scope.spaceId });
      const outboxes = Array.from(writeExecutionOutbox.entries())
        .filter(([key, outbox]) => key.startsWith(prefix) && writeOutboxVisibleForScope(outbox, scope))
        .map(([, outbox]) => outbox);
      return inMemoryTerminalOutboxRecoveryPage(outboxes, limit, before);
    },
    listAllWriteExecutionOutbox: async (namespace, filters = {}) => Array.from(writeExecutionOutbox.entries())
      .filter(([key, outbox]) =>
        key.startsWith(memoryKeyPrefix({
          namespace,
          organizationId: filters.organizationId,
          spaceId: filters.spaceId
        })) &&
        writeOutboxVisibleForScope(outbox, filters)
      )
      .map(([, outbox]) => outbox)
      .sort((left, right) =>
        right.updatedAt.localeCompare(left.updatedAt) ||
        right.createdAt.localeCompare(left.createdAt) ||
        right.outboxId.localeCompare(left.outboxId)
      ),
    getWriteExecutionOutbox: async (namespace, outboxId, filters = {}) => {
      const outbox = writeExecutionOutbox.get(memoryKey({
        namespace,
        organizationId: filters.organizationId,
        spaceId: filters.spaceId,
        id: outboxId
      })) ?? null;
      return outbox && writeOutboxVisibleForScope(outbox, filters) ? outbox : null;
    },
    listWriteExecutionOutboxForDrain: async (namespace, limit, query) => Array.from(writeExecutionOutbox.entries())
      .filter(([key, outbox]) =>
        key.startsWith(memoryKeyPrefix({
          namespace,
          organizationId: query.organizationId,
          spaceId: query.spaceId
        })) &&
        writeOutboxVisibleForScope(outbox, query) &&
        writeOutboxEligibleForDrain(outbox, query.now, query.force === true)
      )
      .map(([, outbox]) => outbox)
      .sort((left, right) =>
        right.updatedAt.localeCompare(left.updatedAt) ||
        right.createdAt.localeCompare(left.createdAt) ||
        right.outboxId.localeCompare(left.outboxId)
      )
      .slice(0, limit),
    upsertWriteExecutionOutbox: async (namespace, outbox, event) => {
      writeExecutionOutbox.set(memoryKey({
        namespace,
        organizationId: outbox.organizationId,
        spaceId: outbox.spaceId,
        id: outbox.outboxId
      }), outbox);
      governedWriteEvents.push(event);
    }
  };
}

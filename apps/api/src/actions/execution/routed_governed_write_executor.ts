import type {
  WriteExecutionOutboxRecord,
  WriteExecutorDryRunResult,
  WriteExecutorExecutionResult,
  WriteExecutorRevertResult,
  WriteProposalRecord
} from "#shared/actions";
import type {
  PlatformGovernedWriteExecutor,
  PlatformGovernedWriteExecutorReadiness
} from "../proposals/write_proposal_service.js";

export function createRoutedGovernedWriteExecutor(
  executors: PlatformGovernedWriteExecutor[]
): PlatformGovernedWriteExecutor {
  const duplicates = duplicateNames(executors);
  if (duplicates.length) {
    throw new Error(`Governed write executor routes must be unique: ${duplicates.join(", ")}.`);
  }
  const byName = new Map(executors.map((executor) => [executor.name, executor]));
  return {
    name: "platform_action_executor_router",
    parameterValue: (proposal, parameterId) =>
      selected(byName, proposal.executorBinding?.name)?.parameterValue?.(proposal, parameterId),
    readiness: (proposal) => {
      const executor = selected(byName, proposal.executorBinding?.name);
      return executor?.readiness?.(proposal) ?? unavailableReadiness(proposal.executorBinding?.name);
    },
    dryRun: (proposal, options) => {
      const executor = selected(byName, proposal.executorBinding?.name);
      return executor?.dryRun(proposal, options) ?? Promise.resolve(unavailableDryRun(proposal));
    },
    execute: (outbox, options) => {
      const executor = selected(byName, outbox.executorBinding?.name);
      return executor?.execute?.(outbox, options)
        ?? Promise.resolve(unavailableExecution(outbox));
    },
    revert: (outbox, options) => {
      const executor = selected(byName, outbox.executorBinding?.name);
      return executor?.revert?.(outbox, options)
        ?? Promise.resolve(unavailableRevert(outbox));
    }
  };
}

function selected(
  byName: Map<string, PlatformGovernedWriteExecutor>,
  name: string | undefined
): PlatformGovernedWriteExecutor | undefined {
  return name ? byName.get(name) : undefined;
}

function unavailableReadiness(name: string | undefined): PlatformGovernedWriteExecutorReadiness {
  return {
    blockers: [`No governed write executor is registered for '${name ?? "unbound"}'.`],
    warnings: [],
    checks: []
  };
}

function unavailableDryRun(proposal: WriteProposalRecord): WriteExecutorDryRunResult {
  return {
    ok: false,
    checkedAt: new Date().toISOString(),
    executorName: "platform_action_executor_router",
    operation: proposal.operation,
    blockers: unavailableReadiness(proposal.executorBinding?.name).blockers ?? [],
    warnings: [],
    realWriteEnabled: false,
    mutationSubmitted: false
  };
}

function unavailableExecution(outbox: WriteExecutionOutboxRecord): WriteExecutorExecutionResult {
  return {
    ok: false,
    executed: false,
    executedAt: new Date().toISOString(),
    executorName: "platform_action_executor_router",
    operation: outbox.operation,
    mutationSubmitted: false,
    retryable: false,
    blockers: [`No governed write executor is registered for '${outbox.executorBinding?.name ?? "unbound"}'.`],
    warnings: []
  };
}

function unavailableRevert(outbox: WriteExecutionOutboxRecord): WriteExecutorRevertResult {
  return {
    ok: false,
    reverted: false,
    mutationSubmitted: false,
    revertedAt: new Date().toISOString(),
    executorName: "platform_action_executor_router",
    operation: outbox.operation,
    blockers: [`No governed revert executor is registered for '${outbox.executorBinding?.name ?? "unbound"}'.`],
    warnings: [],
    versionCheck: {
      supported: false,
      latestEditVerified: false,
      evidence: []
    },
    sideEffectsReverted: false
  };
}

function duplicateNames(executors: PlatformGovernedWriteExecutor[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const executor of executors) {
    if (seen.has(executor.name)) duplicates.add(executor.name);
    seen.add(executor.name);
  }
  return [...duplicates].sort();
}

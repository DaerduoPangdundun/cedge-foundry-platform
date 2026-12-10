import type {
  SimulationWorkerPendingRecoveryRetryDecision
} from "./simulation_worker_pending_commit_retry_policy.js";
import type { SimulationProjectScope } from "#shared/simulation";
import { platformTenantScope } from "../../../tenancy/platform_tenant_scope.js";

export type SimulationWorkerPendingRecoveryRetryStatus =
  | "pending"
  | "retry_wait"
  | "dead_letter"
  | "completed";

export interface SimulationWorkerPendingRecoveryRetryState {
  attemptCount: number;
  deadLetterReason?: string;
  lastDecision?: SimulationWorkerPendingRecoveryRetryDecision["action"];
  lastDiagnosticCode?: string;
  lastUpdatedAt: string;
  nextRetryAt?: string;
  resultId: string;
  status: SimulationWorkerPendingRecoveryRetryStatus;
}

export interface SimulationWorkerPendingRecoveryRetryStateProvider {
  getRetryState(
    resultId: string,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerPendingRecoveryRetryState | undefined>;
  listDueRetryStates(
    now: string,
    limit: number,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerPendingRecoveryRetryState[]>;
  putRetryState(
    state: SimulationWorkerPendingRecoveryRetryState,
    scope?: SimulationProjectScope
  ): Promise<SimulationWorkerPendingRecoveryRetryState>;
}

export interface ApplySimulationWorkerPendingRecoveryRetryDecisionInput {
  decision: SimulationWorkerPendingRecoveryRetryDecision;
  existing?: SimulationWorkerPendingRecoveryRetryState;
  now: string;
}

export function applySimulationWorkerPendingRecoveryRetryDecision(
  input: ApplySimulationWorkerPendingRecoveryRetryDecisionInput
): SimulationWorkerPendingRecoveryRetryState {
  const resultId = input.decision.diagnostic.resultId;
  if (!resultId) {
    throw new Error("pending recovery retry decision requires resultId");
  }
  const base = input.existing ?? {
    attemptCount: 0,
    lastUpdatedAt: input.now,
    resultId,
    status: "pending" as const
  };

  if (input.decision.action === "retry_later") {
    return cleanState({
      ...base,
      attemptCount: base.attemptCount + 1,
      lastDecision: input.decision.action,
      lastDiagnosticCode: input.decision.diagnostic.code,
      lastUpdatedAt: input.now,
      nextRetryAt: input.decision.nextRetryAt,
      resultId,
      status: "retry_wait"
    });
  }
  if (input.decision.action === "dead_letter") {
    return cleanState({
      ...base,
      deadLetterReason: input.decision.reason,
      lastDecision: input.decision.action,
      lastDiagnosticCode: input.decision.diagnostic.code,
      lastUpdatedAt: input.now,
      nextRetryAt: undefined,
      resultId,
      status: "dead_letter"
    });
  }
  return cleanState({
    ...base,
    deadLetterReason: undefined,
    lastDecision: input.decision.action,
    lastDiagnosticCode: input.decision.diagnostic.code,
    lastUpdatedAt: input.now,
    nextRetryAt: undefined,
    resultId,
    status: "completed"
  });
}

export function createMemorySimulationWorkerPendingRecoveryRetryStateProvider(
  initial: SimulationWorkerPendingRecoveryRetryState[] = [],
  defaultScope: SimulationProjectScope = {}
): SimulationWorkerPendingRecoveryRetryStateProvider {
  const states = new Map(initial.map((state) => [retryStateKey(state.resultId, defaultScope), clone(state)]));
  return {
    async getRetryState(resultId, scope) {
      const state = states.get(retryStateKey(resultId, defaultScope, scope));
      return state ? clone(state) : undefined;
    },
    async listDueRetryStates(now, limit, scope) {
      return listDueSimulationWorkerPendingRecoveryRetryStates(
        tenantRetryStates(states, defaultScope, scope),
        now,
        limit
      );
    },
    async putRetryState(state, scope) {
      const stored = cleanState(state);
      states.set(retryStateKey(stored.resultId, defaultScope, scope), clone(stored));
      return clone(stored);
    }
  };
}

function retryStateKey(
  resultId: string,
  defaultScope: SimulationProjectScope,
  scope: SimulationProjectScope = {}
): string {
  const tenant = platformTenantScope({ ...defaultScope, ...scope });
  return `${tenant.organizationId}\u0000${tenant.spaceId}\u0000${resultId}`;
}

function tenantRetryStates(
  states: Map<string, SimulationWorkerPendingRecoveryRetryState>,
  defaultScope: SimulationProjectScope,
  scope: SimulationProjectScope = {}
): SimulationWorkerPendingRecoveryRetryState[] {
  const tenant = platformTenantScope({ ...defaultScope, ...scope });
  const prefix = `${tenant.organizationId}\u0000${tenant.spaceId}\u0000`;
  return [...states.entries()]
    .filter(([key]) => key.startsWith(prefix))
    .map(([, state]) => state);
}

export function listDueSimulationWorkerPendingRecoveryRetryStates(
  states: SimulationWorkerPendingRecoveryRetryState[],
  now: string,
  limit: number
): SimulationWorkerPendingRecoveryRetryState[] {
  if (limit <= 0) return [];
  const nowMs = new Date(now).valueOf();
  return states
    .filter((state) => state.status === "retry_wait")
    .filter((state) => state.nextRetryAt !== undefined && new Date(state.nextRetryAt).valueOf() <= nowMs)
    .sort(compareDueRetryStates)
    .slice(0, limit)
    .map((state) => clone(state));
}

function compareDueRetryStates(
  left: SimulationWorkerPendingRecoveryRetryState,
  right: SimulationWorkerPendingRecoveryRetryState
): number {
  const leftTime = left.nextRetryAt ? new Date(left.nextRetryAt).valueOf() : 0;
  const rightTime = right.nextRetryAt ? new Date(right.nextRetryAt).valueOf() : 0;
  if (leftTime !== rightTime) return leftTime - rightTime;
  return left.resultId.localeCompare(right.resultId);
}

function cleanState(state: SimulationWorkerPendingRecoveryRetryState): SimulationWorkerPendingRecoveryRetryState {
  return {
    attemptCount: state.attemptCount,
    ...(state.deadLetterReason ? { deadLetterReason: state.deadLetterReason } : {}),
    ...(state.lastDecision ? { lastDecision: state.lastDecision } : {}),
    ...(state.lastDiagnosticCode ? { lastDiagnosticCode: state.lastDiagnosticCode } : {}),
    lastUpdatedAt: state.lastUpdatedAt,
    ...(state.nextRetryAt ? { nextRetryAt: state.nextRetryAt } : {}),
    resultId: state.resultId,
    status: state.status
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

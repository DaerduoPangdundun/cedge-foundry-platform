import type { GovernedExternalTaskCompleteRequest, GovernedExternalTaskRunRecord } from "#shared";
import {
  SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID,
  SIMULATION_WORKER_FLEET_CAPACITY_HANDOFF_SCHEMA_VERSION
} from "#shared/simulation";

export interface SimulationCapacityObservedState {
  observedSlots: number;
  observedAt: string;
  revision: string;
  readySlots?: number;
}

export interface SimulationCapacityApplyResult {
  acceptedAt: string;
  operationId: string;
  providerRequestId?: string;
}

export interface SimulationCapacityProviderAdapter {
  readonly name: string;
  observe(input: { projectId: string; signal?: AbortSignal }): Promise<SimulationCapacityObservedState>;
  applyDesiredCapacity(input: {
    clientToken: string;
    desiredSlots: number;
    expectedObservedSlots: number;
    expectedRevision: string;
    projectId: string;
    signal?: AbortSignal;
  }): Promise<SimulationCapacityApplyResult>;
}

export type SimulationCapacityReconcileResult =
  | {
      status: "succeeded";
      summary: string;
      result: SimulationCapacityReceipt;
    }
  | {
      status: "pending";
      retryAfterMs: number;
      result: SimulationCapacityReceipt;
    }
  | {
      status: "failed";
      retryable: boolean;
      error: string;
      result: SimulationCapacityReceipt;
    };

export interface SimulationCapacityReceipt {
  kind: "simulation_worker_fleet_capacity_receipt";
  schemaVersion: "platform.simulation-worker-fleet-capacity-receipt/v1";
  proposalId: string;
  projectId: string;
  intentId: string;
  requestDigest: string;
  evidenceDigest: string;
  policyDigest: string;
  provider: string;
  phase: "already_reconciled" | "apply_accepted" | "reconciled" | "precondition_failed" | "expired" | "provider_failed";
  expectedSlots: number;
  desiredSlots: number;
  observedBefore?: SimulationCapacityObservedState;
  observedAfter?: SimulationCapacityObservedState;
  operationId?: string;
  providerRequestId?: string;
  recordedAt: string;
}

interface CapacityIntent {
  proposalId: string;
  projectId: string;
  intentId: string;
  requestDigest: string;
  evidenceDigest: string;
  policyDigest: string;
  currentSlots: number;
  desiredSlots: number;
  validUntil: string;
}

export function validateSimulationWorkerFleetCapacityCompletion(
  run: GovernedExternalTaskRunRecord,
  request: GovernedExternalTaskCompleteRequest
): void {
  if (request.status !== "succeeded") return;
  const intent = capacityIntent(run);
  const result = request.result as Partial<SimulationCapacityReceipt> | undefined;
  if (!result
    || result.kind !== "simulation_worker_fleet_capacity_receipt"
    || result.schemaVersion !== "platform.simulation-worker-fleet-capacity-receipt/v1"
    || result.proposalId !== intent.proposalId
    || result.projectId !== intent.projectId
    || result.intentId !== intent.intentId
    || result.requestDigest !== intent.requestDigest
    || result.evidenceDigest !== intent.evidenceDigest
    || result.policyDigest !== intent.policyDigest
    || result.expectedSlots !== intent.currentSlots
    || result.desiredSlots !== intent.desiredSlots
    || (result.phase !== "reconciled" && result.phase !== "already_reconciled")) {
    throw new Error("capacity task success is not bound to the immutable approved intent");
  }
  if (!result.observedAfter || result.observedAfter.observedSlots !== intent.desiredSlots) {
    throw new Error("capacity task success requires observed provider capacity at the approved desired slots");
  }
  validateObservedState(result.observedAfter);
  if (result.phase === "reconciled") {
    if (!result.observedBefore || result.observedBefore.observedSlots !== intent.currentSlots || !result.operationId) {
      throw new Error("capacity task reconciled success requires CAS pre-state and provider operation evidence");
    }
    validateObservedState(result.observedBefore);
  }
  requiredText(result.provider, "provider name");
  iso(result.recordedAt, "receipt recordedAt");
}

export async function reconcileSimulationWorkerFleetCapacity(input: {
  adapter: SimulationCapacityProviderAdapter;
  run: GovernedExternalTaskRunRecord;
  priorReceipt?: SimulationCapacityReceipt;
  now?: () => string;
  signal?: AbortSignal;
}): Promise<SimulationCapacityReconcileResult> {
  const now = input.now ?? (() => new Date().toISOString());
  const intent = capacityIntent(input.run);
  const recordedAt = now();
  if (Date.parse(recordedAt) >= Date.parse(intent.validUntil)) {
    return failed(false, "capacity intent expired before provider reconciliation", receipt(input.adapter.name, intent, {
      phase: "expired",
      recordedAt
    }));
  }
  try {
    const observedBefore = await input.adapter.observe({ projectId: intent.projectId, signal: input.signal });
    validateObservedState(observedBefore);
    if (observedBefore.observedSlots === intent.desiredSlots) {
      return {
        status: "succeeded",
        summary: `Capacity is reconciled at ${intent.desiredSlots} slots.`,
        result: receipt(input.adapter.name, intent, {
          phase: input.priorReceipt?.operationId ? "reconciled" : "already_reconciled",
          recordedAt,
          observedBefore: input.priorReceipt?.operationId ? input.priorReceipt.observedBefore : observedBefore,
          observedAfter: observedBefore,
          ...(input.priorReceipt?.operationId ? { operationId: input.priorReceipt.operationId } : {}),
          ...(input.priorReceipt?.providerRequestId ? { providerRequestId: input.priorReceipt.providerRequestId } : {})
        })
      };
    }
    if (input.priorReceipt?.operationId) {
      return {
        status: "pending",
        retryAfterMs: 5_000,
        result: receipt(input.adapter.name, intent, {
          phase: "apply_accepted",
          recordedAt,
          observedBefore: input.priorReceipt.observedBefore,
          observedAfter: observedBefore,
          operationId: input.priorReceipt.operationId,
          ...(input.priorReceipt.providerRequestId ? { providerRequestId: input.priorReceipt.providerRequestId } : {})
        })
      };
    }
    if (observedBefore.observedSlots !== intent.currentSlots) {
      return failed(false, `capacity compare-and-set failed: expected ${intent.currentSlots}, observed ${observedBefore.observedSlots}`, receipt(
        input.adapter.name,
        intent,
        { phase: "precondition_failed", recordedAt, observedBefore }
      ));
    }
    const applied = await input.adapter.applyDesiredCapacity({
      clientToken: intent.intentId,
      desiredSlots: intent.desiredSlots,
      expectedObservedSlots: intent.currentSlots,
      expectedRevision: observedBefore.revision,
      projectId: intent.projectId,
      signal: input.signal
    });
    return {
      status: "pending",
      retryAfterMs: 5_000,
      result: receipt(input.adapter.name, intent, {
        phase: "apply_accepted",
        recordedAt,
        observedBefore,
        operationId: requiredText(applied.operationId, "provider operationId"),
        ...(applied.providerRequestId ? { providerRequestId: applied.providerRequestId } : {})
      })
    };
  } catch (error) {
    const retryable = error instanceof SimulationCapacityProviderError ? error.retryable : true;
    return failed(retryable, error instanceof Error ? error.message : String(error), receipt(input.adapter.name, intent, {
      phase: "provider_failed",
      recordedAt,
      ...(input.priorReceipt?.observedBefore ? { observedBefore: input.priorReceipt.observedBefore } : {}),
      ...(input.priorReceipt?.observedAfter ? { observedAfter: input.priorReceipt.observedAfter } : {}),
      ...(input.priorReceipt?.operationId ? { operationId: input.priorReceipt.operationId } : {})
    }));
  }
}

export class SimulationCapacityProviderError extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
    this.name = "SimulationCapacityProviderError";
  }
}

function capacityIntent(run: GovernedExternalTaskRunRecord): CapacityIntent {
  if (run.taskId !== SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID) throw new Error("governed task is not a Fleet capacity intent");
  if (run.approvalSource !== "write_proposal") throw new Error("Fleet capacity intent must originate from an approved Write Proposal");
  const value = run.parameters;
  if (value.kind !== "simulation_worker_fleet_capacity_intent"
    || value.schemaVersion !== SIMULATION_WORKER_FLEET_CAPACITY_HANDOFF_SCHEMA_VERSION) {
    throw new Error("Fleet capacity intent schema is not supported");
  }
  const currentSlots = slots(value.currentSlots, "currentSlots");
  const desiredSlots = slots(value.desiredSlots, "desiredSlots");
  if (desiredSlots === currentSlots) throw new Error("Fleet capacity intent must change desired capacity");
  const validUntil = iso(value.validUntil, "validUntil");
  return {
    proposalId: requiredText(value.proposalId, "proposalId"),
    projectId: requiredText(value.projectId, "projectId"),
    intentId: requiredText(value.intentId, "intentId"),
    requestDigest: digest(run.requestDigest, "requestDigest"),
    evidenceDigest: digest(value.evidenceDigest, "evidenceDigest"),
    policyDigest: digest(value.policyDigest, "policyDigest"),
    currentSlots,
    desiredSlots,
    validUntil
  };
}

function receipt(
  provider: string,
  intent: CapacityIntent,
  fields: Omit<SimulationCapacityReceipt, "kind" | "schemaVersion" | "proposalId" | "projectId" | "intentId" | "requestDigest" | "evidenceDigest" | "policyDigest" | "provider" | "expectedSlots" | "desiredSlots">
): SimulationCapacityReceipt {
  return {
    kind: "simulation_worker_fleet_capacity_receipt",
    schemaVersion: "platform.simulation-worker-fleet-capacity-receipt/v1",
    proposalId: intent.proposalId,
    projectId: intent.projectId,
    intentId: intent.intentId,
    requestDigest: intent.requestDigest,
    evidenceDigest: intent.evidenceDigest,
    policyDigest: intent.policyDigest,
    provider: requiredText(provider, "provider name"),
    expectedSlots: intent.currentSlots,
    desiredSlots: intent.desiredSlots,
    ...fields
  };
}

function failed(retryable: boolean, error: string, result: SimulationCapacityReceipt): SimulationCapacityReconcileResult {
  return { status: "failed", retryable, error, result };
}

function validateObservedState(value: SimulationCapacityObservedState): void {
  slots(value.observedSlots, "provider observedSlots");
  if (value.readySlots !== undefined) slots(value.readySlots, "provider readySlots");
  iso(value.observedAt, "provider observedAt");
  requiredText(value.revision, "provider revision");
}

function slots(value: unknown, label: string): number {
  if (!Number.isInteger(value) || Number(value) < 0 || Number(value) > 10_000) throw new Error(`${label} must be an integer between 0 and 10000`);
  return Number(value);
}

function requiredText(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} is required`);
  return value.trim();
}

function iso(value: unknown, label: string): string {
  const text = requiredText(value, label);
  if (!Number.isFinite(Date.parse(text))) throw new Error(`${label} must be an RFC 3339 timestamp`);
  return new Date(Date.parse(text)).toISOString();
}

function digest(value: unknown, label: string): string {
  const text = requiredText(value, label);
  if (!/^sha256:[0-9a-f]{64}$/.test(text)) throw new Error(`${label} must be a canonical SHA-256 digest`);
  return text;
}

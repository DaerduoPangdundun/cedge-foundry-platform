import type {
  SimulationProjectScope,
  SimulationRun,
  SimulationWorkerClaimResponse
} from "#shared/simulation";
import type { NormalizedSimulationWorkerClaimRequest } from "./simulation_worker_claim_contract.js";
import { generatedId } from "../../runtime/simulation_runtime_helpers.js";
import type { SimulationWorkerStores } from "../../stores/simulation_worker_store.js";
import type { SimulationStore } from "../../stores/simulation_store.js";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import {
  createSimulationWorkerRegistrationService,
  type SimulationWorkerRegistrationService
} from "../services/simulation_worker_registration_service.js";
import {
  createSimulationWorkerOperationsService,
  type SimulationWorkerOperationsService
} from "../services/simulation_worker_operations_service.js";

const MAX_WORKER_EXECUTION_STATE_ROWS = 10_000;

export interface SimulationWorkerClaimRuntimeHandlerOptions {
  now?: () => string;
  tokenId?: () => string;
  workerStores: SimulationWorkerStores;
  ledger?: Pick<SimulationStore, "getRun" | "listState">;
}

export interface SimulationWorkerClaimRuntimeHandlerInput {
  actor?: string;
  request: NormalizedSimulationWorkerClaimRequest;
  scope?: SimulationProjectScope;
}

export type SimulationWorkerClaimRuntimeHandlerOutput = SimulationWorkerClaimResponse;

export interface SimulationWorkerClaimRuntimeHandler extends SimulationWorkerRegistrationService, SimulationWorkerOperationsService {
  claimNextJob(
    input: SimulationWorkerClaimRuntimeHandlerInput
  ): Promise<SimulationWorkerClaimRuntimeHandlerOutput>;
}

export function createSimulationWorkerClaimRuntimeHandler(
  options: SimulationWorkerClaimRuntimeHandlerOptions
): SimulationWorkerClaimRuntimeHandler {
  const now = options.now ?? (() => new Date().toISOString());
  const tokenId = options.tokenId ?? (() => generatedId("simulation-worker-lease-token"));
  const registrations = createSimulationWorkerRegistrationService({
    registrations: options.workerStores.registrations,
    now
  });
  const operations = createSimulationWorkerOperationsService({
    operations: options.workerStores.operations,
    now
  });
  return {
    register: registrations.register,
    heartbeat: registrations.heartbeat,
    list: registrations.list,
    requireClaimRegistration: registrations.requireClaimRegistration,
    requireExecutionPrincipal: registrations.requireExecutionPrincipal,
    operations: operations.operations,
    async claimNextJob(input) {
      const issuedAt = now();
      const registration = await registrations.requireClaimRegistration({
        actor: input.actor,
        capabilityKeys: input.request.query.capabilityKeys ?? [],
        leaseId: input.request.registrationLeaseId,
        scope: input.scope,
        workerId: input.request.workerId
      });
      const leaseExpiresAt = new Date(new Date(issuedAt).valueOf() + input.request.leaseMs).toISOString();
      const leaseToken = tokenId();
      const query = {
        ...input.request.query,
        capabilityKeys: registration.capabilityKeys
      };
      const job = await options.workerStores.jobs.claimNextJob(query, {
        leaseExpiresAt,
        leaseOwner: input.request.workerId,
        leaseToken,
        now: issuedAt,
        maxConcurrency: registration.maxConcurrency
      }, input.scope);
      let preparedExecution: Awaited<ReturnType<typeof executionContext>>;
      try {
        preparedExecution = job
          ? await executionContext(options.ledger, job.runId, job.tickIndex, input.scope)
          : {};
      } catch (error) {
        if (job) {
          await options.workerStores.jobs.releaseJobLease(job.jobId, {
            lastError: claimPreparationError(error),
            leaseToken,
            now: issuedAt
          }, input.scope);
        }
        throw error;
      }
      return job
        ? {
            claimed: true,
            job,
            kind: "simulation_worker_claim",
            leaseExpiresAt,
            leaseOwner: input.request.workerId,
            leaseToken,
            ...matchedCapability(job.requiredCapabilityKeys, query.capabilityKeys),
            ...preparedExecution
          }
        : {
            claimed: false,
            job: null,
            kind: "simulation_worker_claim"
          };
    }
  };
}

function claimPreparationError(error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error);
  return `worker claim delivery preparation failed: ${detail}`;
}

function matchedCapability(
  required: string[] | undefined,
  advertised: string[] | undefined
): { matchedCapabilityKey?: string } {
  if (!required?.length) return {};
  const available = new Set(advertised ?? []);
  const matchedCapabilityKey = required.find((key) => available.has(key));
  if (!matchedCapabilityKey) {
    throw new SimulationServiceError("simulation worker store leased a job outside the worker capability boundary", 409);
  }
  return { matchedCapabilityKey };
}

async function executionContext(
  ledger: SimulationWorkerClaimRuntimeHandlerOptions["ledger"], runId: string, tickIndex: number, scope?: SimulationProjectScope
): Promise<{ execution?: { runId: string; scenarioId: string; tickIndex: number; currentTick: number; profileBinding?: SimulationRun["profileBinding"]; snapshot: SimulationRun["snapshot"]; parameters: Record<string, unknown>; currentState: Awaited<ReturnType<NonNullable<typeof ledger>["listState"]>> } }> {
  if (!ledger) return {};
  const run = await ledger.getRun(runId, scope);
  if (!run) throw new Error("claimed simulation worker job has no visible run");
  const currentState = await ledger.listState(runId, {}, MAX_WORKER_EXECUTION_STATE_ROWS, scope);
  if (currentState.length >= MAX_WORKER_EXECUTION_STATE_ROWS) {
    throw new SimulationServiceError(
      `simulation worker execution context reaches the ${MAX_WORKER_EXECUTION_STATE_ROWS} state-row safety limit`,
      409
    );
  }
  return { execution: { runId: run.runId, scenarioId: run.scenarioId, tickIndex, currentTick: run.currentTick, ...(run.profileBinding ? { profileBinding: run.profileBinding } : {}), snapshot: run.snapshot, parameters: { ...run.parameters }, currentState } };
}

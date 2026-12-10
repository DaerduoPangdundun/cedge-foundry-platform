import type {
  SimulationProjectScope,
  SimulationWorkerCallbackResponse
} from "#shared/simulation";
import {
  handleSimulationWorkerCallback,
  type SimulationWorkerCallbackOutputReplayWriter
} from "./simulation_worker_callback_service.js";
import type {
  NormalizedSimulationWorkerCallbackRequest
} from "./simulation_worker_callback_contract.js";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import { DEFAULT_SIMULATION_LIMITS } from "../../contracts/simulation_limits.js";
import { generatedId } from "../../runtime/simulation_runtime_helpers.js";
import type { SimulationStore } from "../../stores/simulation_store.js";
import type { SimulationWorkerStores } from "../../stores/simulation_worker_store.js";
import type { SimulationProfileRegistry } from "../../profile-registry/simulation_profile.js";
import {
  assertSimulationProfileOutputBoundary,
  assertSimulationRunProfileCompatibility
} from "../../profile-registry/simulation_profile_dispatcher.js";
import { simulationWorkerResultToTickRunnerOutput } from "../contracts/simulation_worker_contract.js";
import { createSimulationWorkerRegistrationService } from "../services/simulation_worker_registration_service.js";

export interface SimulationWorkerCallbackRuntimeHandlerOptions {
  ledger: SimulationStore;
  now?: () => string;
  outputReplays?: SimulationWorkerCallbackOutputReplayWriter;
  profileRegistry?: SimulationProfileRegistry;
  workerStores: SimulationWorkerStores;
}

export interface SimulationWorkerCallbackRuntimeHandlerInput {
  actor?: string;
  callback: NormalizedSimulationWorkerCallbackRequest;
  scope?: SimulationProjectScope;
}

export interface SimulationWorkerCallbackRuntimeHandler {
  handleCallback(
    input: SimulationWorkerCallbackRuntimeHandlerInput
  ): Promise<SimulationWorkerCallbackResponse>;
}

export function createSimulationWorkerCallbackRuntimeHandler(
  options: SimulationWorkerCallbackRuntimeHandlerOptions
): SimulationWorkerCallbackRuntimeHandler {
  const now = options.now ?? (() => new Date().toISOString());
  const registrations = createSimulationWorkerRegistrationService({
    registrations: options.workerStores.registrations,
    now
  });
  return {
    async handleCallback(input) {
      const run = await options.ledger.getRun(input.callback.result.runId, input.scope);
      if (!run) {
        throw new SimulationServiceError("simulation worker callback run not found", 404);
      }
      const workerId = input.callback.leaseOwner?.trim();
      if (!workerId) {
        throw new SimulationServiceError("simulation worker callback requires lease owner", 400);
      }
      await registrations.requireExecutionPrincipal({
        actor: input.actor,
        scope: input.scope,
        workerId
      });
      if (options.profileRegistry) {
        const resolution = assertSimulationRunProfileCompatibility(options.profileRegistry, run);
        assertSimulationProfileOutputBoundary(
          resolution.capability.manifest,
          simulationWorkerResultToTickRunnerOutput(input.callback.result)
        );
      }
      const timestamp = now();
      return handleSimulationWorkerCallback({
        callback: input.callback,
        committedAt: timestamp,
        completedAt: timestamp,
        decisionAt: timestamp,
        limits: DEFAULT_SIMULATION_LIMITS,
        resultId: generatedId("simulation-worker-result"),
        run,
        ...(input.scope ? { scope: input.scope } : {}),
        simTime: input.callback.result.completedAt ?? timestamp,
        startedAt: timestamp,
        stores: {
          jobs: options.workerStores.jobs,
          ledger: options.ledger,
          ...(options.outputReplays ? { outputReplays: options.outputReplays } : {}),
          results: options.workerStores.results
        },
        tickId: generatedId("simulation-worker-tick")
      });
    }
  };
}

import type {
  SimulationProjectScope,
  SimulationRun,
  SimulationWorkerProfileCapability,
  SimulationWorkerJobEnqueueRequest
} from "#shared/simulation";
import { SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION } from "#shared/simulation";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import type { SimulationStore } from "../../stores/simulation_store.js";
import type {
  SimulationWorkerJobEnqueueResult,
  SimulationWorkerJobEnqueueService
} from "./simulation_worker_job_enqueue_service.js";

export interface SimulationWorkerJobEnqueueRuntimeHandlerOptions {
  enqueueService: SimulationWorkerJobEnqueueService;
  ledger: Pick<SimulationStore, "getRun">;
}

export interface SimulationWorkerJobEnqueueRuntimeHandlerInput {
  actor?: string;
  body?: SimulationWorkerJobEnqueueRequest;
  runId: string;
  scope?: SimulationProjectScope;
}

export interface SimulationWorkerJobEnqueueRuntimeHandler {
  enqueueNextTickJob(
    input: SimulationWorkerJobEnqueueRuntimeHandlerInput
  ): Promise<SimulationWorkerJobEnqueueResult>;
}

export function createSimulationWorkerJobEnqueueRuntimeHandler(
  options: SimulationWorkerJobEnqueueRuntimeHandlerOptions
): SimulationWorkerJobEnqueueRuntimeHandler {
  return {
    async enqueueNextTickJob(input) {
      const run = await options.ledger.getRun(input.runId, input.scope);
      if (!run) {
        throw new SimulationServiceError("simulation worker job enqueue run not found", 404);
      }
      const body = input.body ?? {};
      if (run.profileBinding?.executionMode === "inline") {
        throw new SimulationServiceError(
          `simulation profile ${run.profileBinding.profileId} is inline-only and cannot enqueue worker jobs`,
          409
        );
      }
      const frozenRulePackId = run.profileBinding?.rulePack.id;
      if (frozenRulePackId && body.rulePackId && body.rulePackId !== frozenRulePackId) {
        throw new SimulationServiceError(
          `simulation worker job rule pack conflicts with frozen profile binding; expected ${frozenRulePackId}`,
          409
        );
      }
      return options.enqueueService.enqueueNextTickJob({
        inputHash: body.inputHash,
        jobId: body.jobId,
        maxAttempts: body.maxAttempts,
        requiredCapabilities: requiredWorkerCapabilities(run),
        rulePackId: frozenRulePackId ?? body.rulePackId,
        run,
        tickIndex: body.tickIndex
      });
    }
  };
}

function requiredWorkerCapabilities(run: SimulationRun): SimulationWorkerProfileCapability[] | undefined {
  const binding = run.profileBinding;
  const lineage = run.snapshot.lineage;
  if (!binding || !lineage) return undefined;
  const manifestDigest = text(lineage.profileManifestDigest);
  const lineageInputSchemaVersion = text(lineage.exchangeInputSchemaVersion);
  const projectionSchemaVersions = stringArray(lineage.acceptedProjectionSchemaVersions);
  if (!manifestDigest || !lineageInputSchemaVersion || projectionSchemaVersions.length === 0) return undefined;
  return projectionSchemaVersions.map((projectionSchemaVersion) => ({
    schemaVersion: SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
    profileId: binding.profileId,
    profileVersion: binding.profileVersion,
    manifestDigest,
    executionInputSchemaVersion: binding.inputSchemaVersion,
    exchangeInputSchemaVersion: lineageInputSchemaVersion,
    projectionSchemaVersion,
    rulePack: { ...binding.rulePack }
  }));
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(text).filter((item): item is string => Boolean(item)))].sort();
}

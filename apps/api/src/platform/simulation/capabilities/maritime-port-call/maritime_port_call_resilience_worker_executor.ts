import {
  SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
  type SimulationRun,
  type SimulationWorkerProfileCapability
} from "#shared/simulation";
import { DEFAULT_SIMULATION_LIMITS } from "../../simulation_limits.js";
import type { SimulationWorkerProfileExecutor } from "../../simulation_worker_process_contract.js";
import { simulationCapabilityProfileDigest } from "../../profile-registry/simulation_profile_contract.js";
import { createMaritimePortCallResilienceTickRunner } from "./maritime_port_call_resilience_runner.js";
import { MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST as manifest } from "./maritime_port_call_resilience_profile_manifest.js";

export function createMaritimePortCallResilienceWorkerExecutors(): SimulationWorkerProfileExecutor[] {
  const digest = simulationCapabilityProfileDigest(manifest);
  return (manifest.exchange?.inputSchemaVersions ?? []).flatMap((exchangeInputSchemaVersion) =>
    (manifest.exchange?.projectionSchemaVersions ?? []).map((projectionSchemaVersion) => {
      const capability: SimulationWorkerProfileCapability = {
        schemaVersion: SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
        profileId: manifest.profileId,
        profileVersion: manifest.profileVersion,
        manifestDigest: digest,
        executionInputSchemaVersion: manifest.inputSchemaVersion,
        exchangeInputSchemaVersion,
        projectionSchemaVersion,
        rulePack: { ...manifest.rulePack }
      };
      return maritimeExecutor(capability);
    })
  );
}

function maritimeExecutor(capability: SimulationWorkerProfileCapability): SimulationWorkerProfileExecutor {
  return {
    capability,
    async execute({ execution, job, projectId, workerVersion }) {
      const binding = execution.profileBinding;
      if (!binding || binding.profileId !== capability.profileId || binding.profileVersion !== capability.profileVersion
        || binding.rulePack.id !== capability.rulePack.id || binding.rulePack.version !== capability.rulePack.version
        || (binding.executionMode !== "worker" && binding.executionMode !== "hybrid")) {
        throw new Error("maritime worker execution diverges from its frozen Profile binding");
      }
      const startedAt = Date.now();
      const run: SimulationRun = {
        ...execution,
        status: "running",
        clockMode: "manual",
        createdAt: new Date(startedAt).toISOString(),
        updatedAt: new Date(startedAt).toISOString(),
        projectId
      };
      const output = await createMaritimePortCallResilienceTickRunner().advance({
        currentState: execution.currentState,
        run,
        request: { simTime: new Date().toISOString() },
        intents: [],
        limits: DEFAULT_SIMULATION_LIMITS,
        scope: { projectId }
      });
      return {
        jobId: job.jobId,
        runId: job.runId,
        tickIndex: job.tickIndex,
        status: "completed",
        workerVersion,
        ...(job.inputHash ? { inputHash: job.inputHash } : {}),
        durationMs: Date.now() - startedAt,
        completedAt: new Date().toISOString(),
        ...output
      };
    }
  };
}

import type {
  SimulationRun,
  SimulationWorkerProfileCapability,
  SimulationWorkerJobEnqueueRequest as SimulationWorkerJobEnqueueRequestBody,
  SimulationWorkerJobEnqueueResponse
} from "#shared/simulation";
import { simulationWorkerProfileCapabilityKey } from "#shared/simulation";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import { generatedId } from "../../runtime/simulation_runtime_helpers.js";
import type {
  SimulationWorkerJobRecord,
  SimulationWorkerJobStatus
} from "../contracts/simulation_worker_job_lifecycle.js";
import type { SimulationWorkerStores } from "../../stores/simulation_worker_store.js";

export const DEFAULT_SIMULATION_WORKER_JOB_MAX_ATTEMPTS = 3;

const ACTIVE_WORKER_JOB_STATUSES: SimulationWorkerJobStatus[] = ["queued", "leased", "retry_wait"];

export interface SimulationWorkerJobEnqueueServiceOptions {
  jobId?: () => string;
  jobs: Pick<SimulationWorkerStores["jobs"], "createJob" | "listJobs">;
  now?: () => string;
}

export interface SimulationWorkerJobEnqueueServiceRequest extends SimulationWorkerJobEnqueueRequestBody {
  requiredCapabilities?: SimulationWorkerProfileCapability[];
  run: Pick<
    SimulationRun,
    "currentTick" | "organizationId" | "projectId" | "runId" | "scenarioId" | "spaceId" | "status"
  >;
}

export type SimulationWorkerJobEnqueueResult = SimulationWorkerJobEnqueueResponse;

export interface SimulationWorkerJobEnqueueService {
  enqueueNextTickJob(request: SimulationWorkerJobEnqueueServiceRequest): Promise<SimulationWorkerJobEnqueueResult>;
}

export function createSimulationWorkerJobEnqueueService(
  options: SimulationWorkerJobEnqueueServiceOptions
): SimulationWorkerJobEnqueueService {
  const now = options.now ?? (() => new Date().toISOString());
  const jobId = options.jobId ?? (() => generatedId("simulation-worker-job"));
  return {
    async enqueueNextTickJob(request) {
      assertRunCanEnqueue(request.run);
      const tickIndex = request.tickIndex ?? request.run.currentTick + 1;
      assertNextTick(request.run.currentTick, tickIndex);

      const scope = simulationRunTenantScope(request.run);
      const existingJob = await findActiveJob(options.jobs, request.run, tickIndex, scope);
      if (existingJob) {
        assertCapabilityRequirementMatches(existingJob, request.requiredCapabilities);
        return enqueueResult(false, existingJob);
      }

      const createdAt = now();
      const job = await options.jobs.createJob({
        attempt: 0,
        createdAt,
        jobId: normalizedJobId(request.jobId) ?? jobId(),
        maxAttempts: normalizedMaxAttempts(request.maxAttempts),
        ...(request.run.projectId ? { projectId: request.run.projectId } : {}),
        runId: request.run.runId,
        scenarioId: request.run.scenarioId,
        status: "queued",
        tickIndex,
        updatedAt: createdAt,
        ...(request.inputHash ? { inputHash: request.inputHash } : {}),
        ...(request.requiredCapabilities?.length
          ? {
              requiredCapabilities: structuredClone(request.requiredCapabilities),
              requiredCapabilityKeys: request.requiredCapabilities.map(simulationWorkerProfileCapabilityKey)
            }
          : {}),
        ...(request.rulePackId ? { rulePackId: request.rulePackId } : {})
      }, scope);
      return enqueueResult(true, job);
    }
  };
}

function assertCapabilityRequirementMatches(
  existingJob: SimulationWorkerJobRecord,
  requiredCapabilities: SimulationWorkerProfileCapability[] | undefined
): void {
  const existing = [...(existingJob.requiredCapabilityKeys ?? [])].sort();
  const requested = [...(requiredCapabilities ?? []).map(simulationWorkerProfileCapabilityKey)].sort();
  if (existing.join("\u0000") !== requested.join("\u0000")) {
    throw new SimulationServiceError(
      "simulation worker job capability requirement conflicts with the active job",
      409
    );
  }
}

async function findActiveJob(
  jobs: Pick<SimulationWorkerStores["jobs"], "listJobs">,
  run: Pick<SimulationRun, "runId" | "scenarioId">,
  tickIndex: number,
  scope: Pick<SimulationRun, "organizationId" | "spaceId">
): Promise<SimulationWorkerJobRecord | null> {
  const existing = await jobs.listJobs({
    runId: run.runId,
    scenarioId: run.scenarioId,
    status: ACTIVE_WORKER_JOB_STATUSES,
    tickIndex
  }, 1, scope);
  return existing[0] ?? null;
}

function simulationRunTenantScope(
  run: Pick<SimulationRun, "organizationId" | "spaceId">
): Pick<SimulationRun, "organizationId" | "spaceId"> {
  return {
    ...(run.organizationId ? { organizationId: run.organizationId } : {}),
    ...(run.spaceId ? { spaceId: run.spaceId } : {})
  };
}

function enqueueResult(created: boolean, job: SimulationWorkerJobRecord): SimulationWorkerJobEnqueueResult {
  return {
    created,
    job,
    kind: "simulation_worker_job_enqueue"
  };
}

function assertRunCanEnqueue(run: Pick<SimulationRun, "status">): void {
  if (run.status !== "created" && run.status !== "running") {
    throw new SimulationServiceError("simulation run cannot enqueue worker jobs", 409);
  }
}

function assertNextTick(currentTick: number, tickIndex: number): void {
  if (!Number.isSafeInteger(currentTick) || currentTick < 0) {
    throw new SimulationServiceError("simulation run currentTick is invalid", 400);
  }
  if (!Number.isSafeInteger(tickIndex) || tickIndex !== currentTick + 1) {
    throw new SimulationServiceError("simulation worker job enqueue only supports the next tick", 409);
  }
}

function normalizedJobId(value: string | undefined): string | undefined {
  const text = value?.trim();
  return text || undefined;
}

function normalizedMaxAttempts(value: number | undefined): number {
  if (value === undefined) return DEFAULT_SIMULATION_WORKER_JOB_MAX_ATTEMPTS;
  if (!Number.isSafeInteger(value) || value < 1 || value > 100) {
    throw new SimulationServiceError("simulation worker job maxAttempts is invalid", 400);
  }
  return value;
}

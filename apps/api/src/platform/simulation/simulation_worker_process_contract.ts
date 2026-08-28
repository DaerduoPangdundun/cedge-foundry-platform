import {
  SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION,
  SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
  SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
  simulationWorkerProfileCapabilityKey,
  type SimulationWorkerClaimResponse,
  type SimulationWorkerExecutionContext,
  type SimulationWorkerHeartbeatResponse,
  type SimulationWorkerJobRecord,
  type SimulationWorkerProfileCapability,
  type SimulationWorkerRegistrationResponse,
  type SimulationWorkerResultEnvelope
} from "#shared/simulation";

export interface SimulationWorkerProcessClient {
  verifyMachineIdentity(): Promise<{ principalId: string }>;
  register(input: SimulationWorkerProcessRegistration): Promise<SimulationWorkerRegistrationResponse>;
  heartbeat(input: SimulationWorkerProcessHeartbeat): Promise<SimulationWorkerHeartbeatResponse>;
  claim(input: SimulationWorkerProcessClaim): Promise<SimulationWorkerClaimResponse>;
  callback(input: SimulationWorkerProcessCallback): Promise<void>;
}

export type SimulationWorkerProcessClientFailureKind = "authorization" | "configuration" | "identity_conflict" | "retryable";

export class SimulationWorkerProcessClientError extends Error {
  constructor(
    message: string,
    readonly failureKind: SimulationWorkerProcessClientFailureKind,
    readonly status?: number
  ) {
    super(message);
    this.name = "SimulationWorkerProcessClientError";
  }
}

export interface SimulationWorkerProcessRegistration {
  capabilities: SimulationWorkerProfileCapability[];
  labels: Record<string, string>;
  maxConcurrency: number;
  poolId: string;
  workerId: string;
  workerVersion: string;
}

export interface SimulationWorkerProcessHeartbeat {
  capabilityKeys: string[];
  leaseId: string;
  status: "ready" | "draining" | "blocked";
  workerId: string;
}

export interface SimulationWorkerProcessClaim {
  capabilities: SimulationWorkerProfileCapability[];
  leaseMs: number;
  registrationLeaseId: string;
  workerId: string;
}

export interface SimulationWorkerProcessCallback {
  envelope: SimulationWorkerResultEnvelope;
  leaseToken: string;
  workerId: string;
}

export interface SimulationWorkerProfileExecutor {
  capability: SimulationWorkerProfileCapability;
  execute(input: {
    execution: SimulationWorkerExecutionContext;
    job: SimulationWorkerJobRecord;
    projectId: string;
    workerVersion: string;
  }): Promise<SimulationWorkerResultEnvelope>;
}

export function createSimulationWorkerProfileExecutorRegistry(
  executors: SimulationWorkerProfileExecutor[]
): ReadonlyMap<string, SimulationWorkerProfileExecutor> {
  if (!executors.length) throw new Error("simulation worker requires at least one profile executor");
  const registry = new Map<string, SimulationWorkerProfileExecutor>();
  for (const executor of executors) {
    if (executor.capability.schemaVersion !== SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION) {
      throw new Error("simulation worker executor capability schemaVersion is unsupported");
    }
    const key = simulationWorkerProfileCapabilityKey(executor.capability);
    if (registry.has(key)) throw new Error(`duplicate simulation worker executor capability ${key}`);
    registry.set(key, executor);
  }
  return registry;
}

export const simulationWorkerRegistrationBody = (input: SimulationWorkerProcessRegistration) => ({
  schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
  workerId: input.workerId,
  workerVersion: input.workerVersion,
  capabilities: input.capabilities,
  labels: input.labels,
  poolId: input.poolId,
  maxConcurrency: input.maxConcurrency
});

export const simulationWorkerHeartbeatBody = (input: SimulationWorkerProcessHeartbeat) => ({
  schemaVersion: SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION,
  leaseId: input.leaseId,
  status: input.status,
  capabilityKeys: input.capabilityKeys
});

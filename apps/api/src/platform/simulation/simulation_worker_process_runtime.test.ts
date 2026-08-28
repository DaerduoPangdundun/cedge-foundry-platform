import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SIMULATION_WORKER_HEARTBEAT_SCHEMA_VERSION,
  SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
  SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
  simulationWorkerProfileCapabilityKey,
  type SimulationWorkerClaimResponse,
  type SimulationWorkerHeartbeatResponse,
  type SimulationWorkerRegistrationRecord
} from "#shared/simulation";
import { createSimulationWorkerProfileExecutorRegistry, SimulationWorkerProcessClientError, type SimulationWorkerProcessClient } from "./simulation_worker_process_contract.js";
import { createSimulationWorkerProcessRuntime } from "./simulation_worker_process_runtime.js";

const capability = {
  schemaVersion: SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
  profileId: "profile/v1",
  profileVersion: "1",
  manifestDigest: "sha256:manifest",
  executionInputSchemaVersion: "execution/v1",
  exchangeInputSchemaVersion: "exchange/v1",
  projectionSchemaVersion: "projection/v1",
  rulePack: { id: "rules", version: "1" }
} as const;

describe("standalone simulation worker runtime", () => {
  it("preflights an API-key machine identity before registration", async () => {
    let registrations = 0;
    const client = fakeClient({ verify: async () => { throw new Error("not an API key"); }, onRegister: () => { registrations += 1; } });
    const runtime = workerRuntime(client);
    await assert.rejects(() => runtime.start(), /not an API key/);
    assert.equal(registrations, 0);
    assert.equal(runtime.status().state, "stopped");
  });

  it("registers, heartbeats, claims through the public contract, executes, and sends a fenced callback", async () => {
    const callbacks: Array<{ leaseToken: string; status: string }> = [];
    const client = fakeClient({
      claims: [{
        kind: "simulation_worker_claim", claimed: true, job: job(), leaseOwner: "worker-1",
        leaseToken: "job-lease", leaseExpiresAt: "2026-07-23T02:02:00.000Z",
        matchedCapabilityKey: simulationWorkerProfileCapabilityKey(capability),
        execution: { runId: "run-1", scenarioId: "scenario-1", tickIndex: 1, currentTick: 0,
          snapshot: { snapshotId: "snapshot-1" }, parameters: {}, currentState: [],
          profileBinding: { profileId: "profile/v1", profileVersion: "1", inputSchemaVersion: "execution/v1",
            executionMode: "worker", rulePack: { id: "rules", version: "1" }, parametersHash: "sha256:parameters" } }
      }],
      onCallback: (value) => callbacks.push({ leaseToken: value.leaseToken, status: value.envelope.status })
    });
    const runtime = workerRuntime(client);
    await runtime.start();
    await runtime.trigger();
    assert.deepEqual(callbacks, [{ leaseToken: "job-lease", status: "completed" }]);
    assert.equal(runtime.status().completed, 1);
    assert.equal(runtime.status().claims, 1);
    await runtime.stop();
    assert.equal(client.heartbeatStatuses.at(-1), "draining");
  });

  it("reports execution failures through the fenced callback instead of abandoning the lease", async () => {
    const callbacks: string[] = [];
    const client = fakeClient({ claims: [claim()], onCallback: (value) => callbacks.push(value.envelope.status) });
    const runtime = workerRuntime(client, true);
    await runtime.start();
    await runtime.trigger();
    assert.deepEqual(callbacks, ["failed"]);
    assert.equal(runtime.status().failed, 1);
    await runtime.stop();
  });

  it("continues registration heartbeats while a long-running claim drains", async () => {
    let timerTask: (() => void) | undefined;
    let releaseExecution!: () => void;
    let executionStarted!: () => void;
    const started = new Promise<void>((resolve) => { executionStarted = resolve; });
    const release = new Promise<void>((resolve) => { releaseExecution = resolve; });
    const client = fakeClient({ claims: [claim()] });
    let nowMs = Date.parse("2026-07-23T02:00:00.000Z");
    const runtime = createSimulationWorkerProcessRuntime({ client,
      executors: createSimulationWorkerProfileExecutorRegistry([{ capability, async execute({ job, workerVersion }) {
        executionStarted(); await release;
        return { jobId: job.jobId, runId: job.runId, tickIndex: job.tickIndex, status: "completed", workerVersion };
      } }]),
      projectId: "project-1", workerId: "worker-1", workerVersion: "worker/1", poolId: "pool-1", labels: {},
      maxConcurrency: 1, claimLeaseMs: 120_000, pollIntervalMs: 2_000, maxBackoffMs: 60_000,
      now: () => new Date(nowMs).toISOString(), timer: { schedule: (_interval, task) => { timerTask = task; return { cancel() {} }; } } });
    await runtime.start();
    await started;
    nowMs += 31_000;
    timerTask?.();
    await new Promise((resolve) => setImmediate(resolve));
    const stopping = runtime.stop();
    nowMs += 31_000;
    timerTask?.();
    await new Promise((resolve) => setImmediate(resolve));
    releaseExecution();
    await stopping;
    assert.equal(client.heartbeatStatuses.filter((status) => status === "ready").length >= 2, true);
    assert.equal(client.heartbeatStatuses.filter((status) => status === "draining").length >= 1, true);
  });

  it("honors the advertised heartbeat interval while the queue is idle", async () => {
    const client = fakeClient();
    let nowMs = Date.parse("2026-07-23T02:00:00.000Z");
    const runtime = createSimulationWorkerProcessRuntime({ client,
      executors: createSimulationWorkerProfileExecutorRegistry([{ capability, async execute() { throw new Error("unexpected"); } }]),
      projectId: "project-1", workerId: "worker-1", workerVersion: "worker/1", poolId: "pool-1", labels: {},
      maxConcurrency: 1, claimLeaseMs: 120_000, pollIntervalMs: 2_000, maxBackoffMs: 60_000,
      now: () => new Date(nowMs).toISOString(), timer: { schedule: () => ({ cancel() {} }) } });
    await runtime.start();
    await runtime.trigger();
    nowMs += 31_000;
    await runtime.trigger();
    assert.equal(client.heartbeatStatuses.filter((status) => status === "ready").length >= 2, true);
    await runtime.stop();
  });

  it("blocks instead of flapping when another replica supersedes the same worker identity", async () => {
    let claims = 0;
    const client = fakeClient({ onClaim: () => {
      claims += 1;
      throw new SimulationWorkerProcessClientError(
        "simulation worker registration lease does not match",
        "identity_conflict",
        409
      );
    } });
    const runtime = workerRuntime(client);
    await runtime.start();
    await runtime.trigger();
    assert.equal(runtime.status().state, "blocked");
    assert.equal(runtime.status().nextEligibleAt, undefined);
    await runtime.trigger();
    assert.equal(claims, 1);
    await runtime.stop();
  });
});

function workerRuntime(client: ReturnType<typeof fakeClient>, fail = false) {
  let nowMs = Date.parse("2026-07-23T02:00:00.000Z");
  return createSimulationWorkerProcessRuntime({ client,
    executors: createSimulationWorkerProfileExecutorRegistry([{ capability, async execute({ job, workerVersion }) {
      if (fail) throw new Error("solver failed");
      return { jobId: job.jobId, runId: job.runId, tickIndex: job.tickIndex, status: "completed", workerVersion };
    } }]),
    projectId: "project-1", workerId: "worker-1", workerVersion: "worker/1", poolId: "pool-1", labels: {},
    maxConcurrency: 1, claimLeaseMs: 120_000, pollIntervalMs: 2_000, maxBackoffMs: 60_000,
    now: () => new Date(nowMs++).toISOString(), timer: { schedule: () => ({ cancel() {} }) } });
}

function fakeClient(options: {
  verify?: () => Promise<{ principalId: string }>;
  claims?: SimulationWorkerClaimResponse[];
  onRegister?: () => void;
  onCallback?: (value: Parameters<SimulationWorkerProcessClient["callback"]>[0]) => void;
  onClaim?: () => never;
} = {}) {
  const registration = registrationRecord();
  const heartbeatStatuses: string[] = [];
  const claims = [...(options.claims ?? [])];
  return {
    heartbeatStatuses,
    verifyMachineIdentity: options.verify ?? (async () => ({ principalId: "service-worker" })),
    async register() { options.onRegister?.(); return { ok: true, kind: "simulation_worker_registration", generatedAt: registration.registeredAt, registration } as const; },
    async heartbeat(input: Parameters<SimulationWorkerProcessClient["heartbeat"]>[0]): Promise<SimulationWorkerHeartbeatResponse> {
      heartbeatStatuses.push(input.status); return { ok: true, accepted: true, kind: "simulation_worker_heartbeat",
        generatedAt: registration.updatedAt, registration: { ...registration, status: input.status } };
    },
    async claim() { options.onClaim?.(); return claims.shift() ?? { kind: "simulation_worker_claim", claimed: false, job: null }; },
    async callback(value: Parameters<SimulationWorkerProcessClient["callback"]>[0]) { options.onCallback?.(value); }
  } satisfies SimulationWorkerProcessClient & { heartbeatStatuses: string[] };
}

function registrationRecord(): SimulationWorkerRegistrationRecord {
  return { schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION, workerId: "worker-1", workerVersion: "worker/1",
    principalId: "service-worker", projectId: "project-1", status: "ready", capabilities: [capability],
    capabilityKeys: [simulationWorkerProfileCapabilityKey(capability)], lease: { leaseId: "registration-lease",
      expiresAt: "2026-07-23T02:05:00.000Z", heartbeatIntervalSeconds: 30 }, labels: {},
    pool: { poolId: "pool-1", ownerPrincipalId: "service-worker" }, maxConcurrency: 1,
    registeredAt: "2026-07-23T02:00:00.000Z", updatedAt: "2026-07-23T02:00:00.000Z" };
}
function job() { return { attempt: 1, createdAt: "2026-07-23T02:00:00.000Z", jobId: "job-1", maxAttempts: 3,
  runId: "run-1", scenarioId: "scenario-1", status: "leased" as const, tickIndex: 1, updatedAt: "2026-07-23T02:00:00.000Z" }; }
function claim(): SimulationWorkerClaimResponse { return { kind: "simulation_worker_claim", claimed: true, job: job(),
  leaseOwner: "worker-1", leaseToken: "job-lease", leaseExpiresAt: "2026-07-23T02:02:00.000Z",
  matchedCapabilityKey: simulationWorkerProfileCapabilityKey(capability), execution: { runId: "run-1", scenarioId: "scenario-1",
    tickIndex: 1, currentTick: 0, snapshot: { snapshotId: "snapshot-1" }, parameters: {}, currentState: [] } }; }

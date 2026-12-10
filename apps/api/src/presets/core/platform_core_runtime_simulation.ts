import type { SimulationProjectScope } from "#shared/simulation";
import type { PlatformRuntimeServices } from "../../core/runtime/platform_runtime_services.js";
import { PostgresPlatformPersistenceService } from "../../core/persistence/postgres/platform_persistence_postgres.js";
import { createConfiguredPostgresSimulationServiceFromPersistence } from "../../platform/simulation/stores/postgres_simulation_runtime.js";
import { createPostgresSimulationStore } from "../../platform/simulation/stores/postgres_simulation_store.js";
import { createPostgresSimulationWorkerStores } from "../../platform/simulation/stores/postgres_simulation_worker_store.js";
import type { SimulationWorkerStores } from "../../platform/simulation/stores/simulation_worker_store.js";
import type { SimulationStore } from "../../platform/simulation/stores/simulation_store.js";
import type { SimulationWorkerPendingRecoveryRetryStateProvider } from "../../platform/simulation/workers/recovery/simulation_worker_pending_commit_retry_state.js";
import { createPostgresSimulationWorkerPendingRecoveryRetryStateProvider } from "../../platform/simulation/stores/postgres_simulation_retry_state_provider.js";
import { createPostgresSimulationWorkerOutputReplaySource } from "../../platform/simulation/stores/postgres_simulation_output_replay_source.js";
import type { SimulationWorkerOutputReplaySource } from "../../platform/simulation/workers/replay/simulation_worker_output_replay_source.js";
import { createSimulationWorkerCallbackRuntimeHandler } from "../../platform/simulation/workers/process/simulation_worker_callback_runtime_handler.js";
import { createSimulationWorkerClaimRuntimeHandler } from "../../platform/simulation/workers/process/simulation_worker_claim_runtime_handler.js";
import { createSimulationWorkerOperationsService } from "../../platform/simulation/workers/services/simulation_worker_operations_service.js";
import { createSimulationWorkerTelemetryService } from "../../platform/simulation/workers/services/simulation_worker_telemetry_service.js";
import { createSimulationWorkerFleetSamplerCoordinationService } from "../../platform/simulation/workers/fleet/simulation_worker_fleet_sampler_coordination_service.js";
import { createSimulationWorkerFleetScalingService } from "../../platform/simulation/workers/fleet/simulation_worker_fleet_scaling_service.js";
import { createPostgresSimulationWorkerFleetSamplerCoordinator } from "../../platform/simulation/stores/postgres_simulation_worker_fleet_sampler_coordinator.js";
import { createSimulationWorkerJobEnqueueService } from "../../platform/simulation/workers/services/simulation_worker_job_enqueue_service.js";
import { createSimulationWorkerJobEnqueueRuntimeHandler } from "../../platform/simulation/workers/services/simulation_worker_job_enqueue_runtime_handler.js";
import { createSimulationWorkerJobQueryService } from "../../platform/simulation/workers/services/simulation_worker_job_query_service.js";
import { createSimulationWorkerJobQueryRuntimeHandler } from "../../platform/simulation/workers/services/simulation_worker_job_query_runtime_handler.js";
import { createSimulationWorkerResultQueryService } from "../../platform/simulation/workers/services/simulation_worker_result_query_service.js";
import { createSimulationWorkerResultQueryRuntimeHandler } from "../../platform/simulation/workers/services/simulation_worker_result_query_runtime_handler.js";
import { createSimulationWorkerOutputReplayQueryRuntimeHandler } from "../../platform/simulation/workers/services/simulation_worker_output_replay_query_runtime_handler.js";
import type { SimulationWorkerPendingRecoverySchedulerStateStore } from "../../platform/simulation/workers/recovery/simulation_worker_pending_commit_recovery_scheduler_state.js";
import { createPostgresSimulationPendingRecoverySchedulerStateStore } from "../../platform/simulation/stores/postgres_simulation_scheduler_state_store.js";
import { createNodeSimulationWorkerPendingRecoverySchedulerTimerDriver } from "../../platform/simulation/workers/recovery/simulation_worker_pending_commit_recovery_scheduler_timer_node.js";
import { createSimulationWorkerPendingRecoveryRuntimeFromEnv } from "../../platform/simulation/workers/recovery/simulation_worker_pending_commit_recovery_scheduler_runtime_invocation.js";
import { DEFAULT_SIMULATION_LIMITS } from "../../platform/simulation/contracts/simulation_limits.js";
import { createPlatformDefaultSimulationProfileRuntime } from "../simulation/platform_default_simulation_profiles.js";
import { createPlatformCoreSimulationSnapshotMaterializer } from "./platform_core_simulation_snapshot_materializer.js";
import type { PlatformCoreRuntimeServiceOptions } from "./platform_core_runtime_model.js";
import {createPlatformSimulationService} from "../../platform/simulation/platform_simulation.js";
import {createMemorySimulationStore} from "../../platform/simulation/stores/simulation_store.js";
import {createMemorySimulationWorkerStores} from "../../platform/simulation/stores/memory_simulation_worker_store.js";
import {createMemorySimulationWorkerOutputReplaySource} from "../../platform/simulation/stores/memory_simulation_worker_output_replay_source.js";
import {createMemorySimulationWorkerPendingRecoveryRetryStateProvider} from "../../platform/simulation/workers/recovery/simulation_worker_pending_commit_retry_state.js";
import {createMemorySimulationWorkerPendingRecoverySchedulerStateStore} from "../../platform/simulation/workers/recovery/simulation_worker_pending_commit_recovery_scheduler_state.js";
import {createMemorySimulationWorkerFleetSamplerCoordinator} from "../../platform/simulation/workers/fleet/simulation_worker_fleet_sampler_coordinator.js";
import type {SimulationReadAuthorityOptions} from "../../platform/simulation/queries/simulation_read_contract.js";

const PLATFORM_PERSISTENCE_MODE_ENV = "PLATFORM_PERSISTENCE_MODE";
export const PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV = "PLATFORM_SIMULATION_PERSISTENCE_MODE";
export type PlatformSimulationPersistenceMode = "memory" | "postgres";

/** Owns one native ledger, profile dispatcher and worker context for the memory runtime. */
export function createMemoryPlatformCoreSimulationRuntime(
  options: PlatformCoreRuntimeServiceOptions,
  readAuthority: SimulationReadAuthorityOptions
) {
  const objects = readAuthority.objects();
  if (!objects) throw new Error("Memory Simulation runtime requires the native Object service.");
  const scope = {
    ...(options.organizationId ? {organizationId: options.organizationId} : {}),
    ...(options.defaultSpaceId ? {spaceId: options.defaultSpaceId} : {})
  };
  const store = createMemorySimulationStore();
  const workerStores = createMemorySimulationWorkerStores(scope);
  const outputReplaySource = createMemorySimulationWorkerOutputReplaySource("memory-worker-output-replay", scope);
  const profiles = createPlatformDefaultSimulationProfileRuntime();
  return {
    simulation: createPlatformSimulationService({
      adapters: {snapshotMaterializer: createPlatformCoreSimulationSnapshotMaterializer({objects}), tickRunner: profiles.tickRunner},
      profileRegistry: profiles.registry,
      store,
      storePersistence: "memory",
      readAuthority
    }),
    workerRuntime: {coordinator: createMemorySimulationWorkerFleetSamplerCoordinator(), ledger: store,
      outputReplaySource, profileRegistry: profiles.registry, workerStores},
    pendingRecoveryScheduler: createPlatformCoreSimulationPendingRecoveryScheduler({
      runtimeId: options.runtimeId, retryStates: createMemorySimulationWorkerPendingRecoveryRetryStateProvider([], scope),
      scope, simulationStore: store, sources: [], stateStore: createMemorySimulationWorkerPendingRecoverySchedulerStateStore(), workerStores
    })
  };
}

export async function attachPostgresPlatformCoreSimulationRuntime(
  services: PlatformRuntimeServices,
  options: PlatformCoreRuntimeServiceOptions,
  appRoot?: string
): Promise<void> {
  const persistence = services.persistence;
  if (!(persistence instanceof PostgresPlatformPersistenceService)) {
    throw new Error(
      `${PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV}=postgres requires PostgreSQL platform persistence; do not combine it with ${PLATFORM_PERSISTENCE_MODE_ENV}=memory.`
    );
  }
  if (!services.objects) {
    throw new Error(`${PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV}=postgres requires the platform object service.`);
  }
  const simulationProfiles = createPlatformDefaultSimulationProfileRuntime();
  services.simulation = await createConfiguredPostgresSimulationServiceFromPersistence(persistence, {
    namespace: options.runtimeId,
    ...(appRoot ? {readAuthority: {appRoot, namespace: options.runtimeId,
      projects: () => services.projects, objects: () => services.objects, ontology: () => services.ontology}} : {}),
    profileRegistry: simulationProfiles.registry,
    adapters: {
      snapshotMaterializer: createPlatformCoreSimulationSnapshotMaterializer({ objects: services.objects }),
      tickRunner: simulationProfiles.tickRunner
    }
  });
  const pool = persistence.postgresPoolForInternalAdapters();
  const ready = () => persistence.ready();
  const scope = {
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.defaultSpaceId ? { spaceId: options.defaultSpaceId } : {})
  };
  const simulationStore = createPostgresSimulationStore({ namespace: options.runtimeId, pool, ready });
  const workerStores = createPostgresSimulationWorkerStores({ pool, ready, scope });
  const outputReplaySource = createPostgresSimulationWorkerOutputReplaySource({ pool, ready, scope });
  attachSimulationWorkerRuntime(services, {
    coordinator: createPostgresSimulationWorkerFleetSamplerCoordinator({ pool, ready, scope }),
    ledger: simulationStore,
    outputReplaySource,
    profileRegistry: simulationProfiles.registry,
    workerStores
  });
  services.simulationPendingRecoveryScheduler = createPlatformCoreSimulationPendingRecoveryScheduler({
    runtimeId: options.runtimeId,
    retryStates: createPostgresSimulationWorkerPendingRecoveryRetryStateProvider({ pool, ready, scope }),
    scope,
    simulationStore,
    stateStore: createPostgresSimulationPendingRecoverySchedulerStateStore({
      pool,
      ready,
      schedulerKey: `${options.runtimeId}:pending_recovery`
    }),
    sources: [outputReplaySource],
    workerStores
  });
}

interface PlatformCoreSimulationPendingRecoverySchedulerInput {
  retryStates: SimulationWorkerPendingRecoveryRetryStateProvider;
  runtimeId: string;
  scope: SimulationProjectScope;
  simulationStore: SimulationStore;
  sources: SimulationWorkerOutputReplaySource[];
  stateStore: SimulationWorkerPendingRecoverySchedulerStateStore;
  workerStores: SimulationWorkerStores;
}

export function createPlatformCoreSimulationPendingRecoveryScheduler(
  input: PlatformCoreSimulationPendingRecoverySchedulerInput
): PlatformRuntimeServices["simulationPendingRecoveryScheduler"] {
  const createdAt = new Date().toISOString();
  return createSimulationWorkerPendingRecoveryRuntimeFromEnv({
    cycle: {
      baseDelayMs: 1_000,
      diagnostics: { async recordPendingRecoveryDiagnostics() {} },
      dueLimit: 100,
      executeLimit: 100,
      maxAttempts: 3,
      maxConcurrency: 1,
      planLimit: 100,
      recovery: {
        committedAt: createdAt,
        completedAt: createdAt,
        limits: DEFAULT_SIMULATION_LIMITS,
        simTime: createdAt,
        startedAt: createdAt,
        stores: { ledger: input.simulationStore, results: input.workerStores.results },
        tickId: `${input.runtimeId}:simulation-pending-recovery`
      },
      retryStates: input.retryStates,
      scope: input.scope,
      reloadStores: { results: input.workerStores.results, runs: input.simulationStore },
      sources: input.sources
    },
    env: process.env,
    now: () => new Date().toISOString(),
    stateStore: input.stateStore,
    timerDriver: createNodeSimulationWorkerPendingRecoverySchedulerTimerDriver()
  }).service;
}

interface PlatformCoreSimulationWorkerRuntimeInput {
  coordinator: Parameters<typeof createSimulationWorkerFleetSamplerCoordinationService>[0]["coordinator"];
  ledger: SimulationStore;
  outputReplaySource:
    & SimulationWorkerOutputReplaySource
    & Parameters<typeof createSimulationWorkerCallbackRuntimeHandler>[0]["outputReplays"];
  profileRegistry: Parameters<typeof createSimulationWorkerCallbackRuntimeHandler>[0]["profileRegistry"];
  workerStores: SimulationWorkerStores;
}

export function attachSimulationWorkerRuntime(
  services: PlatformRuntimeServices,
  input: PlatformCoreSimulationWorkerRuntimeInput
): void {
  services.simulationWorkerCallbacks = createSimulationWorkerCallbackRuntimeHandler({
    ledger: input.ledger,
    outputReplays: input.outputReplaySource,
    profileRegistry: input.profileRegistry,
    workerStores: input.workerStores
  });
  services.simulationWorkerClaims = createSimulationWorkerClaimRuntimeHandler({ ledger: input.ledger, workerStores: input.workerStores });
  const telemetry = createSimulationWorkerTelemetryService({
    operations: createSimulationWorkerOperationsService({ operations: input.workerStores.operations }),
    telemetry: input.workerStores.telemetry
  });
  services.simulationWorkerTelemetry = telemetry;
  services.simulationWorkerFleetScaling = createSimulationWorkerFleetScalingService({ telemetry });
  services.simulationWorkerFleetSamplerCoordination = createSimulationWorkerFleetSamplerCoordinationService({ coordinator: input.coordinator });
  services.simulationWorkerJobEnqueues = createSimulationWorkerJobEnqueueRuntimeHandler({
    enqueueService: createSimulationWorkerJobEnqueueService({ jobs: input.workerStores.jobs }),
    ledger: input.ledger
  });
  services.simulationWorkerJobQueries = createSimulationWorkerJobQueryRuntimeHandler({
    ledger: input.ledger,
    queryService: createSimulationWorkerJobQueryService({ jobs: input.workerStores.jobs })
  });
  services.simulationWorkerResultQueries = createSimulationWorkerResultQueryRuntimeHandler({
    ledger: input.ledger,
    queryService: createSimulationWorkerResultQueryService({ results: input.workerStores.results })
  });
  services.simulationWorkerOutputReplayQueries = createSimulationWorkerOutputReplayQueryRuntimeHandler({
    ledger: input.ledger,
    results: input.workerStores.results,
    sources: [input.outputReplaySource]
  });
}

export function platformSimulationPersistenceMode(): PlatformSimulationPersistenceMode {
  const configured = process.env[PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV]?.trim().toLowerCase();
  if (!configured) {
    return process.env[PLATFORM_PERSISTENCE_MODE_ENV]?.trim().toLowerCase() === "memory" ? "memory" : "postgres";
  }
  if (configured === "memory" || configured === "postgres") return configured;
  throw new Error(`${PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV} must be either memory or postgres.`);
}

import {createDataConnectionStreamAlertProjectionWorker} from "../../data_connection/streaming/stream_alert_worker.js";
import {createDataConnectionStreamArchiveProjectionWorker} from "../../data_connection/streaming/stream_archive_worker.js";
import {createPlatformProjectionWorkerService, requirePlatformProjectionWorkerPersistence} from "../../core/persistence/platform_projection_workers.js";
import {createPlatformProjectionScheduler} from "../../core/persistence/platform_projection_scheduler.js";
import {platformProjectionSchedulerConfig} from "../../core/runtime/runtime_env.js";
import type {MemoryRuntimeAuthorityOptions} from "../../memory/retrieval/memory_runtime_authority.js";
import {createFoundryConfigOntologyDefinitionProjectionWorker} from "../../platform/foundry-config/projection/foundry_config_ontology_projection_runner.js";
import {createLongTurnMemoryIngestProjectionWorker} from "../../memory/memory.js";
import {createDataConnectionSourceMirrorProjectionWorker} from "../../data_connection/sync/source_mirror_worker.js";
import {dataConnectionBackgroundScopeReader} from "../../data_connection/sync/background_scope_batches.js";
import {createDataConnectionWriteBackProposalProjectionWorker} from "../../data_connection/writeback/writeback_proposal_projection_worker.js";
export function createPlatformCoreProjectionWorkers(input: {
  appRoot: string; runtimeId: string;
  runtimeStorage: Parameters<typeof createLongTurnMemoryIngestProjectionWorker>[0]['storage'];
  foundryPersistence: Parameters<typeof createLongTurnMemoryIngestProjectionWorker>[0]['persistence'];
  projectionPersistence: Parameters<typeof createFoundryConfigOntologyDefinitionProjectionWorker>[0]['persistence'];
  projectionTenant: NonNullable<Parameters<typeof createDataConnectionSourceMirrorProjectionWorker>[0]['scope']>;
  vectorStoreService: Parameters<typeof createLongTurnMemoryIngestProjectionWorker>[0]['vectorStore'];
  modelResourceService: Parameters<typeof createLongTurnMemoryIngestProjectionWorker>[0]['modelResources'];
  memoryRuntimeAuthority?: MemoryRuntimeAuthorityOptions;
  dataConnectionService: Parameters<typeof createDataConnectionSourceMirrorProjectionWorker>[0]['dataConnection'] & Parameters<typeof createDataConnectionWriteBackProposalProjectionWorker>[0]['dataConnection'];
  dataConnectionStreamWorkers?: Parameters<typeof createDataConnectionStreamAlertProjectionWorker>[0]['streamWorkers'];
  dataConnectionStreamKernel?: Parameters<typeof createDataConnectionStreamArchiveProjectionWorker>[0]['kernel'];
}) {
 const {appRoot,runtimeStorage,foundryPersistence,projectionPersistence,projectionTenant,vectorStoreService,modelResourceService,dataConnectionService,dataConnectionStreamWorkers,dataConnectionStreamKernel}=input;
 const options={runtimeId:input.runtimeId};
 return createPlatformProjectionWorkerService([
    createFoundryConfigOntologyDefinitionProjectionWorker({
      persistence: projectionPersistence,
      storage: runtimeStorage,
      workerId: `${options.runtimeId}:foundry-config-ontology-definitions`,
      leaseMs: 30000,
      limit: 100,
      ...projectionTenant
    }),
    createLongTurnMemoryIngestProjectionWorker({
      appRoot,
      storage: runtimeStorage,
      persistence: foundryPersistence,
      vectorStore: vectorStoreService,
      modelResources: modelResourceService,
      runtimeAuthority: input.memoryRuntimeAuthority,
      workerId: `${options.runtimeId}:long-turn-memory-ingest-jobs`,
      limit: 10
    }),
    createDataConnectionSourceMirrorProjectionWorker({
      dataConnection: dataConnectionService,
      storage: runtimeStorage,
      workerId: `${options.runtimeId}:data-connection-source-mirror-checkpoints`,
      limit: 10,
      scope: projectionTenant,
      listBackgroundScopes: dataConnectionBackgroundScopeReader(foundryPersistence.dataConnectionAudit, runtimeStorage?.namespace, "source-mirrors")
    }),
    ...(dataConnectionStreamWorkers
      ? [
          createDataConnectionStreamAlertProjectionWorker({
            streamWorkers: dataConnectionStreamWorkers,
            storage: runtimeStorage,
            workerId: `${options.runtimeId}:data-connection-stream-health-alerts`,
            scope: projectionTenant
          }),
          createDataConnectionStreamArchiveProjectionWorker({
            persistence: foundryPersistence,
            kernel: dataConnectionStreamKernel!,
            storage: runtimeStorage,
            workerId: `${options.runtimeId}:data-connection-stream-cold-storage`,
            scope: projectionTenant
          })
        ]
      : []),
    createDataConnectionWriteBackProposalProjectionWorker({
      dataConnection: dataConnectionService,
      persistence: projectionPersistence,
      storage: runtimeStorage,
      workerId: `${options.runtimeId}:data-connection-writeback-proposals`,
      limit: 10,
      scope: projectionTenant
    })
  ]);
}

/** One projection runtime owns worker construction, its persistence requirement and scheduler policy. */
export function createPlatformCoreProjectionRuntime(input: Omit<Parameters<typeof createPlatformCoreProjectionWorkers>[0], "projectionPersistence">) {
  const workers = createPlatformCoreProjectionWorkers({...input,
    projectionPersistence: requirePlatformProjectionWorkerPersistence(input.foundryPersistence)});
  const config = platformProjectionSchedulerConfig();
  return {workers, scheduler: createPlatformProjectionScheduler({workers,
    intervalMs: config.intervalMs, maxBatchesPerWorker: config.maxBatchesPerWorker})};
}

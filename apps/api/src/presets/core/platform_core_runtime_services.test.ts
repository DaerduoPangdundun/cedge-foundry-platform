import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createPlatformCoreRuntimeServices,
  createPlatformCoreRuntimeServicesAsync,
  PLATFORM_PERSISTENCE_MODE_ENV,
  PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV,
  platformSimulationPersistenceMode
} from "./platform_core_runtime_services.js";
import {
  PLATFORM_BLOB_BACKEND_ENV_FLAG,
  PLATFORM_BLOB_S3_BUCKET_ENV_FLAG,
  PLATFORM_BLOB_S3_CONNECTION_TIMEOUT_MS_ENV_FLAG,
  PLATFORM_BLOB_S3_ENDPOINT_ENV_FLAG,
  PLATFORM_BLOB_S3_MAX_ATTEMPTS_ENV_FLAG,
  PLATFORM_BLOB_S3_MAX_SOCKETS_ENV_FLAG,
  PLATFORM_BLOB_S3_PREFIX_ENV_FLAG,
  PLATFORM_BLOB_S3_REGION_ENV_FLAG,
  PLATFORM_BLOB_S3_REQUEST_TIMEOUT_MS_ENV_FLAG,
  PLATFORM_BLOB_S3_SOCKET_TIMEOUT_MS_ENV_FLAG,
  platformBlobBackendConfig,
  platformBlobObjectStoreConfig
} from "../../core/runtime/runtime_env.js";

describe("platform core runtime services persistence mode", () => {
  it("inherits durable Postgres Simulation storage from the default platform persistence", () => {
    const originalPersistence = process.env[PLATFORM_PERSISTENCE_MODE_ENV];
    const originalSimulationPersistence = process.env[PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV];
    try {
      delete process.env[PLATFORM_PERSISTENCE_MODE_ENV];
      delete process.env[PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV];
      assert.equal(platformSimulationPersistenceMode(), "postgres");
    } finally {
      restoreEnv(PLATFORM_PERSISTENCE_MODE_ENV, originalPersistence);
      restoreEnv(PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV, originalSimulationPersistence);
    }
  });

  it("can use isolated memory persistence for local smoke runs", async () => {
    const originalPersistence = process.env[PLATFORM_PERSISTENCE_MODE_ENV];
    const originalSimulationPersistence = process.env[PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV];
    try {
      process.env[PLATFORM_PERSISTENCE_MODE_ENV] = "memory";
      delete process.env[PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV];

      const services = createPlatformCoreRuntimeServices(process.cwd(), {
        runtimeId: "memory-smoke",
        sourceConnector: "none",
        sourceSystem: "local-platform",
        presetEnvHint: "PLATFORM_PERSISTENCE_MODE=memory",
        logicVersion: "memory-smoke-logic-v1",
        organizationId: "platform",
        defaultSpaceId: "platform-default",
        enableFoundryCoreServices: true
      });

      assert.equal(services.persistence?.status().backend, "memory");
      assert.ok(services.writeProposals, "governed Proposal service should be owned by the platform core");
      assert.ok(services.writeDryRuns, "governed dry-run service should be owned by the platform core");
      assert.ok(services.writeExecutions, "governed execution outbox should be owned by the platform core");
      const simulationCapabilities = services.simulation?.capabilities();
      assert.equal(simulationCapabilities?.adapters.persistence, "memory");
      assert.equal(simulationCapabilities?.adapters.snapshotMaterializer, "object_set");
      assert.equal(simulationCapabilities?.readiness.store.mode, "memory");
      assert.equal(simulationCapabilities?.readiness.schema.status, "not_configured");
      assert.ok(
        services.projections?.listWorkers().some(
          (worker) => worker.projectionId === "data-connection.source-mirror-checkpoints"
        ),
        "source mirror checkpoint worker should be registered"
      );
      assert.equal(services.simulationPendingRecoveryScheduler?.status().state, "disabled");
      assert.equal(services.simulationPendingRecoveryScheduler?.start().state, "disabled");
      assert.equal(services.materializationWorkerScheduler?.status().started, false);
      assert.equal(services.materializationWorkerScheduler?.status().intervalMs, 5000);
      assert.equal(services.dataConnectionSyncScheduleScheduler?.status().started, false);
      assert.equal(services.dataConnectionSyncScheduleScheduler?.status().intervalMs, 60_000);
      assert.equal(services.dataConnectionSyncScheduleScheduler?.status().limit, 10);
      const summary = await services.system.summary() as {
        schedulerStatus?: {
          materializationWorker?: { started: boolean; intervalMs: number };
          dataConnectionSyncSchedule?: { started: boolean; intervalMs: number; limit: number };
          projection?: { started: boolean; intervalMs: number };
          agentJob?: { started: boolean; intervalMs: number };
          agentSessionCleanup?: { started: boolean; intervalMs: number; limit: number };
          simulationPendingRecovery?: { enabled: boolean; intervalMs: number; state: string };
        };
      };
      assert.equal(summary.schedulerStatus?.materializationWorker?.started, false);
      assert.equal(summary.schedulerStatus?.materializationWorker?.intervalMs, 5000);
      assert.equal(summary.schedulerStatus?.dataConnectionSyncSchedule?.started, false);
      assert.equal(summary.schedulerStatus?.dataConnectionSyncSchedule?.intervalMs, 60_000);
      assert.equal(summary.schedulerStatus?.dataConnectionSyncSchedule?.limit, 10);
      assert.equal(summary.schedulerStatus?.projection?.started, false);
      assert.equal(summary.schedulerStatus?.agentJob?.started, false);
      assert.equal(summary.schedulerStatus?.agentSessionCleanup?.started, false);
      assert.equal(summary.schedulerStatus?.agentSessionCleanup?.limit, 100);
      assert.equal(summary.schedulerStatus?.simulationPendingRecovery?.enabled, false);
      assert.equal(summary.schedulerStatus?.simulationPendingRecovery?.intervalMs, 60_000);
      assert.equal(summary.schedulerStatus?.simulationPendingRecovery?.state, "disabled");
      const originalRecoveryScheduler = services.simulationPendingRecoveryScheduler;
      services.simulationPendingRecoveryScheduler = {
        start: () => ({ enabled: true, intervalMs: 30_000, state: "started" }),
        status: () => ({ enabled: true, intervalMs: 30_000, state: "started" }),
        stop: () => ({ enabled: true, intervalMs: 30_000, state: "stopped" })
      };
      const reboundSummary = await services.system.summary() as {
        schedulerStatus?: { simulationPendingRecovery?: { enabled: boolean; intervalMs: number; state: string } };
      };
      assert.deepEqual(reboundSummary.schedulerStatus?.simulationPendingRecovery, {
        enabled: true,
        intervalMs: 30_000,
        state: "started"
      });
      services.simulationPendingRecoveryScheduler = originalRecoveryScheduler;
    } finally {
      restoreEnv(PLATFORM_PERSISTENCE_MODE_ENV, originalPersistence);
      restoreEnv(PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV, originalSimulationPersistence);
    }
  });

  it("rejects Postgres simulation persistence when platform persistence is memory", async () => {
    const originalPersistence = process.env[PLATFORM_PERSISTENCE_MODE_ENV];
    const originalSimulationPersistence = process.env[PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV];
    try {
      process.env[PLATFORM_PERSISTENCE_MODE_ENV] = "memory";
      process.env[PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV] = "postgres";

      assert.equal(platformSimulationPersistenceMode(), "postgres");
      await assert.rejects(
        () => createPlatformCoreRuntimeServicesAsync(process.cwd(), {
          runtimeId: "memory-simulation-postgres",
          sourceConnector: "none",
          sourceSystem: "local-platform",
          presetEnvHint: "PLATFORM_SIMULATION_PERSISTENCE_MODE=postgres",
          logicVersion: "memory-simulation-postgres-logic-v1",
          organizationId: "platform",
          defaultSpaceId: "platform-default",
          enableFoundryCoreServices: true
        }),
        /requires PostgreSQL platform persistence/
      );
    } finally {
      restoreEnv(PLATFORM_PERSISTENCE_MODE_ENV, originalPersistence);
      restoreEnv(PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV, originalSimulationPersistence);
    }
  });

  it("rejects unknown simulation persistence modes", () => {
    const originalSimulationPersistence = process.env[PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV];
    try {
      process.env[PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV] = "timeseries";
      assert.throws(
        () => platformSimulationPersistenceMode(),
        /must be either memory or postgres/
      );
    } finally {
      restoreEnv(PLATFORM_SIMULATION_PERSISTENCE_MODE_ENV, originalSimulationPersistence);
    }
  });

  it("fails runtime composition when the configured blob backend is incomplete", () => {
    const originalPersistence = process.env[PLATFORM_PERSISTENCE_MODE_ENV];
    const originalBlobBackend = process.env[PLATFORM_BLOB_BACKEND_ENV_FLAG];
    try {
      process.env[PLATFORM_PERSISTENCE_MODE_ENV] = "memory";
      process.env[PLATFORM_BLOB_BACKEND_ENV_FLAG] = "s3";

      assert.equal(platformBlobBackendConfig(), "s3");
      assert.throws(
        () => createPlatformCoreRuntimeServices(process.cwd(), {
          runtimeId: "blob-backend-smoke",
          sourceConnector: "none",
          sourceSystem: "local-platform",
          presetEnvHint: "PLATFORM_BLOB_BACKEND=s3",
          logicVersion: "blob-backend-smoke-logic-v1",
          organizationId: "platform",
          defaultSpaceId: "platform-default",
          enableFoundryCoreServices: true
        }),
        /platform blob backend s3 requires a configured bucket/
      );
    } finally {
      restoreEnv(PLATFORM_PERSISTENCE_MODE_ENV, originalPersistence);
      restoreEnv(PLATFORM_BLOB_BACKEND_ENV_FLAG, originalBlobBackend);
    }
  });

  it("reads object blob store configuration from the runtime environment", () => {
    const originalBackend = process.env[PLATFORM_BLOB_BACKEND_ENV_FLAG];
    const originalBucket = process.env[PLATFORM_BLOB_S3_BUCKET_ENV_FLAG];
    const originalEndpoint = process.env[PLATFORM_BLOB_S3_ENDPOINT_ENV_FLAG];
    const originalPrefix = process.env[PLATFORM_BLOB_S3_PREFIX_ENV_FLAG];
    const originalRegion = process.env[PLATFORM_BLOB_S3_REGION_ENV_FLAG];
    const originalConnectionTimeout = process.env[PLATFORM_BLOB_S3_CONNECTION_TIMEOUT_MS_ENV_FLAG];
    const originalRequestTimeout = process.env[PLATFORM_BLOB_S3_REQUEST_TIMEOUT_MS_ENV_FLAG];
    const originalSocketTimeout = process.env[PLATFORM_BLOB_S3_SOCKET_TIMEOUT_MS_ENV_FLAG];
    const originalMaxAttempts = process.env[PLATFORM_BLOB_S3_MAX_ATTEMPTS_ENV_FLAG];
    const originalMaxSockets = process.env[PLATFORM_BLOB_S3_MAX_SOCKETS_ENV_FLAG];
    try {
      process.env[PLATFORM_BLOB_BACKEND_ENV_FLAG] = "s3";
      process.env[PLATFORM_BLOB_S3_BUCKET_ENV_FLAG] = "platform-blobs";
      process.env[PLATFORM_BLOB_S3_ENDPOINT_ENV_FLAG] = "http://127.0.0.1:9000";
      process.env[PLATFORM_BLOB_S3_PREFIX_ENV_FLAG] = "foundry/blobs";
      process.env[PLATFORM_BLOB_S3_REGION_ENV_FLAG] = "ap-southeast-1";
      process.env[PLATFORM_BLOB_S3_CONNECTION_TIMEOUT_MS_ENV_FLAG] = "5000";
      process.env[PLATFORM_BLOB_S3_REQUEST_TIMEOUT_MS_ENV_FLAG] = "120000";
      process.env[PLATFORM_BLOB_S3_SOCKET_TIMEOUT_MS_ENV_FLAG] = "30000";
      process.env[PLATFORM_BLOB_S3_MAX_ATTEMPTS_ENV_FLAG] = "3";
      process.env[PLATFORM_BLOB_S3_MAX_SOCKETS_ENV_FLAG] = "64";

      assert.deepEqual(platformBlobObjectStoreConfig(), {
        bucket: "platform-blobs",
        accessKeyId: undefined,
        connectionTimeoutMs: 5000,
        endpoint: "http://127.0.0.1:9000",
        forcePathStyle: false,
        maxAttempts: 3,
        maxSockets: 64,
        prefix: "foundry/blobs",
        region: "ap-southeast-1",
        requestTimeoutMs: 120000,
        secretAccessKey: undefined,
        socketTimeoutMs: 30000
      });
    } finally {
      restoreEnv(PLATFORM_BLOB_BACKEND_ENV_FLAG, originalBackend);
      restoreEnv(PLATFORM_BLOB_S3_BUCKET_ENV_FLAG, originalBucket);
      restoreEnv(PLATFORM_BLOB_S3_ENDPOINT_ENV_FLAG, originalEndpoint);
      restoreEnv(PLATFORM_BLOB_S3_PREFIX_ENV_FLAG, originalPrefix);
      restoreEnv(PLATFORM_BLOB_S3_REGION_ENV_FLAG, originalRegion);
      restoreEnv(PLATFORM_BLOB_S3_CONNECTION_TIMEOUT_MS_ENV_FLAG, originalConnectionTimeout);
      restoreEnv(PLATFORM_BLOB_S3_REQUEST_TIMEOUT_MS_ENV_FLAG, originalRequestTimeout);
      restoreEnv(PLATFORM_BLOB_S3_SOCKET_TIMEOUT_MS_ENV_FLAG, originalSocketTimeout);
      restoreEnv(PLATFORM_BLOB_S3_MAX_ATTEMPTS_ENV_FLAG, originalMaxAttempts);
      restoreEnv(PLATFORM_BLOB_S3_MAX_SOCKETS_ENV_FLAG, originalMaxSockets);
    }
  });

  it("rejects malformed object-store transport settings instead of silently using defaults", () => {
    const originalBackend = process.env[PLATFORM_BLOB_BACKEND_ENV_FLAG];
    const originalBucket = process.env[PLATFORM_BLOB_S3_BUCKET_ENV_FLAG];
    const originalTimeout = process.env[PLATFORM_BLOB_S3_REQUEST_TIMEOUT_MS_ENV_FLAG];
    try {
      process.env[PLATFORM_BLOB_BACKEND_ENV_FLAG] = "s3";
      process.env[PLATFORM_BLOB_S3_BUCKET_ENV_FLAG] = "platform-blobs";
      process.env[PLATFORM_BLOB_S3_REQUEST_TIMEOUT_MS_ENV_FLAG] = "unbounded";
      assert.throws(() => platformBlobObjectStoreConfig(), /must be a positive integer/u);
    } finally {
      restoreEnv(PLATFORM_BLOB_BACKEND_ENV_FLAG, originalBackend);
      restoreEnv(PLATFORM_BLOB_S3_BUCKET_ENV_FLAG, originalBucket);
      restoreEnv(PLATFORM_BLOB_S3_REQUEST_TIMEOUT_MS_ENV_FLAG, originalTimeout);
    }
  });

  it("rejects unknown blob backends", () => {
    const originalBlobBackend = process.env[PLATFORM_BLOB_BACKEND_ENV_FLAG];
    try {
      process.env[PLATFORM_BLOB_BACKEND_ENV_FLAG] = "nfs";
      assert.throws(
        () => platformBlobBackendConfig(),
        /must be one of local-fs, s3, or oss/
      );
    } finally {
      restoreEnv(PLATFORM_BLOB_BACKEND_ENV_FLAG, originalBlobBackend);
    }
  });
});

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

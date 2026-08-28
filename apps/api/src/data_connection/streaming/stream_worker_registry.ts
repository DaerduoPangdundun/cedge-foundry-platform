import { hostname } from "node:os";
import { randomUUID } from "node:crypto";
import type {
  DataConnectionStreamAlertReconcileResponse,
  DataConnectionStreamAlertsResponse,
  DataConnectionStreamAlertSubscriptionRecord,
  DataConnectionStreamAlertSubscriptionUpsertRequest,
  DataConnectionStreamDefinitionRecord,
  DataConnectionStreamHealthResponse,
  DataConnectionStreamPartitionCheckpointRecord
} from "#shared/data-connection";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import { REDIS_SOURCE_ID, redisSourceConfig } from "../connectors/redis/redis_connector_config.js";
import { requireDataConnectionTenantScope } from "../scope/project_scope.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import {
  createDataConnectionRedisStreamConsumer,
  createRedisStreamTransport,
  type RedisStreamTransport
} from "./redis_stream_consumer.js";
import type { DataConnectionStreamKernel } from "./stream_kernel.js";
import {
  createDataConnectionStreamWorker,
  type DataConnectionStreamWorker,
  type DataConnectionStreamWorkerMetrics
} from "./stream_worker.js";
import {
  listDataConnectionStreamAlerts,
  reconcileDataConnectionStreamAlert,
  reconcileDataConnectionStreamAlertSubscriptions,
  upsertDataConnectionStreamAlertSubscription,
  type DataConnectionStreamAlertSweepResponse
} from "./stream_alerts.js";

export const DATA_CONNECTION_STREAM_WORKER_CLOSE_CONCURRENCY = 8;

export interface DataConnectionStreamWorkerRegistryOptions {
  persistence: PlatformPersistenceService;
  kernel: DataConnectionStreamKernel;
  namespace: string;
  redisUrlResolver: (
    definition: DataConnectionStreamDefinitionRecord,
    scope: Required<Pick<DataConnectionStreamWorkerControlRequest, "organizationId" | "spaceId">>
      & Pick<DataConnectionStreamWorkerControlRequest, "projectId">
  ) => Promise<string | undefined> | string | undefined;
  transportFactory?: (url: string) => Promise<RedisStreamTransport>;
  consumerNameFactory?: () => string;
  clock?: () => Date;
}

export interface DataConnectionStreamWorkerControlRequest {
  organizationId?: string;
  spaceId?: string;
  projectId: string;
  streamId: string;
  actor: string;
}

export interface DataConnectionStreamWorkerRegistry {
  start(request: DataConnectionStreamWorkerControlRequest): Promise<DataConnectionStreamWorkerMetrics>;
  pause(request: DataConnectionStreamWorkerControlRequest): Promise<DataConnectionStreamWorkerMetrics>;
  resume(request: DataConnectionStreamWorkerControlRequest): Promise<DataConnectionStreamWorkerMetrics>;
  stop(request: DataConnectionStreamWorkerControlRequest): Promise<DataConnectionStreamWorkerMetrics>;
  metrics(request: Omit<DataConnectionStreamWorkerControlRequest, "actor">): Promise<DataConnectionStreamWorkerMetrics>;
  health(request: Omit<DataConnectionStreamWorkerControlRequest, "actor">): Promise<DataConnectionStreamHealthResponse>;
  alerts(
    request: Omit<DataConnectionStreamWorkerControlRequest, "actor">,
    userId: string
  ): Promise<DataConnectionStreamAlertsResponse>;
  upsertAlertSubscription(
    request: Omit<DataConnectionStreamWorkerControlRequest, "actor">,
    userId: string,
    body: DataConnectionStreamAlertSubscriptionUpsertRequest
  ): Promise<DataConnectionStreamAlertSubscriptionRecord>;
  reconcileAlert(
    request: Omit<DataConnectionStreamWorkerControlRequest, "actor">
  ): Promise<DataConnectionStreamAlertReconcileResponse>;
  reconcileAlertSubscriptions(
    scope: DataConnectionProjectScope
  ): Promise<DataConnectionStreamAlertSweepResponse>;
  close(): Promise<void>;
}

export function createDataConnectionStreamWorkerRegistry(
  options: DataConnectionStreamWorkerRegistryOptions
): DataConnectionStreamWorkerRegistry {
  const streamPersistence = requireStreamPersistence(options.persistence);
  const workers = new Map<string, DataConnectionStreamWorker>();
  const controls = new Map<string, Promise<void>>();
  const transportFactory = options.transportFactory ?? createRedisStreamTransport;
  const consumerNameFactory = options.consumerNameFactory
    ?? (() => `${hostname()}:${process.pid}:${randomUUID()}`);
  const clock = options.clock ?? (() => new Date());

  const definitionFor = async (
    request: Omit<DataConnectionStreamWorkerControlRequest, "actor"> | DataConnectionStreamWorkerControlRequest
  ) => {
    const tenant = requireDataConnectionTenantScope(request);
    const definition = await streamPersistence.getDefinition(
      options.namespace,
      request.streamId,
      { ...tenant, projectId: request.projectId }
    );
    if (!definition) throw new Error(`Stream definition not found: ${request.streamId}`);
    return { tenant, definition };
  };

  const keyFor = (
    request: Omit<DataConnectionStreamWorkerControlRequest, "actor"> | DataConnectionStreamWorkerControlRequest
  ) => [
    request.organizationId,
    request.spaceId,
    request.projectId,
    request.streamId
  ].join(":");

  const exclusive = <T>(key: string, action: () => Promise<T>): Promise<T> => {
    const previous = controls.get(key) ?? Promise.resolve();
    const result = previous.then(action, action);
    const marker = result.then(() => undefined, () => undefined);
    controls.set(key, marker);
    void marker.finally(() => {
      if (controls.get(key) === marker) controls.delete(key);
    });
    return result;
  };

  const createWorker = async (
    request: DataConnectionStreamWorkerControlRequest,
    definition: DataConnectionStreamDefinitionRecord
  ): Promise<DataConnectionStreamWorker> => {
    if (definition.sourceBinding.kind !== "redis_stream") {
      throw new Error(`unsupported Stream source binding: ${(definition.sourceBinding as { kind: string }).kind}`);
    }
    if (definition.partitionCount !== 1) {
      throw new Error("Redis Stream worker requires exactly one platform partition");
    }
    const redisUrl = (await options.redisUrlResolver(definition, {
      organizationId: request.organizationId!,
      spaceId: request.spaceId!,
      projectId: request.projectId
    }))?.trim();
    if (!redisUrl) {
      throw new Error(`Redis runtime credentials are unavailable for source: ${definition.sourceId}`);
    }
    const transport = await transportFactory(redisUrl);
    try {
      const consumer = createDataConnectionRedisStreamConsumer({
        persistence: options.persistence,
        kernel: options.kernel,
        transport,
        namespace: options.namespace,
        organizationId: request.organizationId!,
        spaceId: request.spaceId!,
        projectId: request.projectId,
        streamId: request.streamId,
        streamKey: definition.sourceBinding.streamKey,
        consumerGroup: definition.sourceBinding.consumerGroup,
        consumerName: consumerNameFactory(),
        partitionId: 0
      });
      return createDataConnectionStreamWorker({
        consumer,
        kernel: options.kernel,
        organizationId: request.organizationId!,
        spaceId: request.spaceId!,
        projectId: request.projectId,
        streamId: request.streamId,
        actor: request.actor
      });
    } catch (error) {
      await transport.close?.();
      throw error;
    }
  };

  const startOrResume = async (
    request: DataConnectionStreamWorkerControlRequest,
    explicitResume: boolean
  ): Promise<DataConnectionStreamWorkerMetrics> => {
    const tenant = requireDataConnectionTenantScope(request);
    const normalized = { ...request, ...tenant };
    const key = keyFor(normalized);
    return exclusive(key, async () => {
      const { definition } = await definitionFor(normalized);
      let worker = workers.get(key);
      if (!worker) {
        worker = await createWorker(normalized, definition);
        workers.set(key, worker);
      }
      const status = worker.metrics().status;
      if (status === "running") return worker.metrics();
      if (status === "blocked") {
        if (!explicitResume) throw new Error("blocked Stream worker requires explicit resume");
        await worker.stop();
      }
      if (worker.metrics().status === "paused") await worker.resume();
      else await worker.start();
      return worker.metrics();
    });
  };

  const healthFor = async (
    request: Omit<DataConnectionStreamWorkerControlRequest, "actor">
  ): Promise<DataConnectionStreamHealthResponse> => {
    const tenant = requireDataConnectionTenantScope(request);
    const normalized = { ...request, ...tenant };
    const key = keyFor(normalized);
    const { definition } = await definitionFor(normalized);
    const checkpoints = await streamPersistence.listCheckpoints(
      options.namespace,
      {
        ...tenant,
        projectId: request.projectId,
        streamId: request.streamId
      }
    );
    return dataConnectionStreamHealth(
      definition,
      checkpoints,
      workers.has(key),
      clock()
    );
  };

  const alertProvider = { health: healthFor };

  return {
    start: (request) => startOrResume(request, false),
    resume: (request) => startOrResume(request, true),
    pause: async (request) => {
      const tenant = requireDataConnectionTenantScope(request);
      const normalized = { ...request, ...tenant };
      const key = keyFor(normalized);
      return exclusive(key, async () => {
        const { definition } = await definitionFor(normalized);
        const worker = workers.get(key);
        if (worker) {
          if (worker.metrics().status === "running") await worker.pause();
          return worker.metrics();
        }
        const paused = await options.kernel.setStatus({ ...normalized, status: "paused" });
        return emptyMetrics(paused.status);
      });
    },
    stop: async (request) => {
      const tenant = requireDataConnectionTenantScope(request);
      const normalized = { ...request, ...tenant };
      const key = keyFor(normalized);
      return exclusive(key, async () => {
        await definitionFor(normalized);
        const worker = workers.get(key);
        if (worker) {
          await worker.stop();
          return worker.metrics();
        }
        const stopped = await options.kernel.setStatus({ ...normalized, status: "stopped" });
        return emptyMetrics(stopped.status);
      });
    },
    metrics: async (request) => {
      const tenant = requireDataConnectionTenantScope(request);
      const normalized = { ...request, ...tenant };
      const key = keyFor(normalized);
      const worker = workers.get(key);
      if (worker) return worker.metrics();
      const { definition } = await definitionFor(normalized);
      return emptyMetrics(definition.status);
    },
    health: healthFor,
    alerts: (request, userId) => listDataConnectionStreamAlerts(
      alertProvider,
      options.persistence,
      options.namespace,
      request,
      userId,
      clock()
    ),
    upsertAlertSubscription: (request, userId, body) =>
      upsertDataConnectionStreamAlertSubscription(
        alertProvider,
        options.persistence,
        options.namespace,
        body,
        request,
        userId,
        clock()
      ),
    reconcileAlert: (request) => reconcileDataConnectionStreamAlert(
      alertProvider,
      options.persistence,
      options.namespace,
      request,
      clock()
    ),
    reconcileAlertSubscriptions: (scope) =>
      reconcileDataConnectionStreamAlertSubscriptions(
        alertProvider,
        options.persistence,
        options.namespace,
        scope,
        clock()
      ),
    close: async () => {
      const activeWorkers = [...workers.values()];
      workers.clear();
      await mapWithConcurrency(
        activeWorkers,
        DATA_CONNECTION_STREAM_WORKER_CLOSE_CONCURRENCY,
        (worker) => worker.close()
      );
    }
  };
}

export function dataConnectionStreamHealth(
  definition: DataConnectionStreamDefinitionRecord,
  checkpoints: DataConnectionStreamPartitionCheckpointRecord[],
  localWorkerAttached: boolean,
  now = new Date()
): DataConnectionStreamHealthResponse {
  const nowMs = now.getTime();
  const activeLeases = checkpoints.filter((checkpoint) =>
    Boolean(checkpoint.leaseExpiresAt) && Date.parse(checkpoint.leaseExpiresAt!) > nowMs
  ).length;
  const expiredLeases = checkpoints.filter((checkpoint) =>
    checkpoint.status === "running"
    && Boolean(checkpoint.leaseExpiresAt)
    && Date.parse(checkpoint.leaseExpiresAt!) <= nowMs
  ).length;
  const maxConsecutiveFailures = checkpoints.reduce(
    (maximum, checkpoint) => Math.max(maximum, checkpoint.consecutiveFailures),
    0
  );
  const reasons = new Set<string>();
  if (definition.status === "blocked") reasons.add("stream_worker_blocked");
  if (checkpoints.some((checkpoint) => checkpoint.status === "blocked")) {
    reasons.add("stream_checkpoint_blocked");
  }
  if (expiredLeases > 0) reasons.add("stream_checkpoint_lease_expired");
  if (maxConsecutiveFailures >= 3) reasons.add("stream_failure_threshold_reached");
  if (checkpoints.some((checkpoint) => checkpoint.status === "replay_required")) {
    reasons.add("stream_checkpoint_replay_required");
  }
  if (maxConsecutiveFailures > 0 && maxConsecutiveFailures < 3) {
    reasons.add("stream_worker_retrying");
  }
  if (definition.status === "running" && !localWorkerAttached && activeLeases === 0) {
    reasons.add("stream_worker_recovery_required");
  }
  if (
    (definition.status === "paused" || definition.status === "stopped")
    && checkpoints.some((checkpoint) => checkpoint.status === "running" && (
      !checkpoint.leaseExpiresAt || Date.parse(checkpoint.leaseExpiresAt) > nowMs
    ))
  ) {
    reasons.add("stream_checkpoint_status_mismatch");
  }
  const criticalReasons = new Set([
    "stream_worker_blocked",
    "stream_checkpoint_blocked",
    "stream_checkpoint_lease_expired",
    "stream_failure_threshold_reached"
  ]);
  const normalizedReasons = [...reasons].sort();
  const status = normalizedReasons.some((reason) => criticalReasons.has(reason))
    ? "critical"
    : normalizedReasons.length
      ? "attention"
      : "healthy";
  const latestCheckpointAt = checkpoints
    .map((checkpoint) => checkpoint.updatedAt)
    .sort()
    .at(-1);
  return {
    ok: true,
    kind: "data_connection_stream_health",
    generatedAt: now.toISOString(),
    projectId: definition.projectId,
    streamId: definition.streamId,
    resourceId: definition.resourceId,
    sourceId: definition.sourceId,
    syncId: definition.syncId,
    localWorkerAttached,
    health: {
      status,
      reasons: normalizedReasons
    },
    summary: {
      definitionStatus: definition.status,
      totalPartitions: definition.partitionCount,
      ready: checkpointCount(checkpoints, "ready"),
      running: checkpointCount(checkpoints, "running"),
      replayRequired: checkpointCount(checkpoints, "replay_required"),
      paused: checkpointCount(checkpoints, "paused"),
      stopped: checkpointCount(checkpoints, "stopped"),
      blocked: checkpointCount(checkpoints, "blocked"),
      activeLeases,
      expiredLeases,
      maxConsecutiveFailures,
      ...(latestCheckpointAt ? { latestCheckpointAt } : {})
    }
  };
}

function checkpointCount(
  checkpoints: DataConnectionStreamPartitionCheckpointRecord[],
  status: DataConnectionStreamPartitionCheckpointRecord["status"]
): number {
  return checkpoints.filter((checkpoint) => checkpoint.status === status).length;
}

export function configuredRedisStreamUrlResolver(
  definition: DataConnectionStreamDefinitionRecord
): string | undefined {
  if (definition.sourceId !== REDIS_SOURCE_ID) return undefined;
  return redisSourceConfig().url;
}

function requireStreamPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["dataConnectionStream"]> {
  if (!persistence.dataConnectionStream) {
    throw new Error("Data Connection Stream persistence is required for worker control");
  }
  return persistence.dataConnectionStream;
}

function emptyMetrics(status: DataConnectionStreamDefinitionRecord["status"]): DataConnectionStreamWorkerMetrics {
  return {
    status: status === "configured" ? "stopped" : status,
    batches: 0,
    messagesClaimed: 0,
    messagesRead: 0,
    messagesCommitted: 0,
    messagesAcknowledged: 0,
    consecutiveFailures: 0,
    totalFailures: 0
  };
}

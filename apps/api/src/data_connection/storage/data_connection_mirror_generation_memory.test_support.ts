import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowRecord
} from "#shared/data-connection";
import {
  createPlatformDatasetKernelFixedCollectionDigestAccumulator,
  platformDatasetKernelRowEventFromDataConnectionMirror
} from "#shared/platform-dataset-kernel";
import { platformDatasetKernelStreamingProjectionRowEventWriteOperation } from "../../core/persistence/platform_dataset_kernel_projection_primitive_writer.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import {
  dataConnectionMirroredDatasetRowEventMatches,
  dataConnectionMirroredDatasetRowFromEvent,
  dataConnectionMirroredDatasetRowMatches
} from "../../core/persistence/platform_persistence_memory_helpers_data_connection.test_support.js";
import { platformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  DataConnectionMirrorGenerationBeginInput,
  DataConnectionMirrorGenerationPersistence,
  DataConnectionMirrorGenerationSummary
} from "./data_connection_mirror_generation_persistence.js";
import type {
  DataConnectionMirrorDatasetPersistence,
  DataConnectionMirroredDatasetRowPageOptions
} from "./data_connection_mirror_dataset_persistence.js";

interface MemoryMirrorGeneration {
  input: DataConnectionMirrorGenerationBeginInput;
  baseGenerationId?: string;
  rows: Map<string, DataConnectionMirroredDatasetRowEventRecord>;
  publishEvents: Map<string, DataConnectionMirroredDatasetRowEventRecord>;
  status: DataConnectionMirrorGenerationSummary["status"];
  activeViewContentDigest?: string;
}

/**
 * Adds immutable mirror-generation semantics to the test-only memory backend.
 * It intentionally does not emulate the retired mutable-row write operation.
 */
export function withMemoryDataConnectionMirrorGenerations(
  persistence: PlatformPersistenceService
): PlatformPersistenceService {
  const generations = new Map<string, MemoryMirrorGeneration>();
  const activeHeads = new Map<string, string>();
  const originalWriteBatch = persistence.writeBatch.bind(persistence);

  const generationPersistence: DataConnectionMirrorGenerationPersistence = {
    begin: async (input) => {
      const key = generationKey(input);
      const existing = generations.get(key);
      if (existing) return {
        generationId: input.generationId,
        ...(existing.baseGenerationId ? { baseGenerationId: existing.baseGenerationId } : {})
      };
      const baseGenerationId = activeHeads.get(mirrorKey(input));
      generations.set(key, {
        input,
        ...(baseGenerationId ? { baseGenerationId } : {}),
        rows: new Map(),
        publishEvents: new Map(),
        status: "staging"
      });
      return {
        generationId: input.generationId,
        ...(baseGenerationId ? { baseGenerationId } : {})
      };
    },
    stageRows: async (input) => {
      const generation = requiredStagingGeneration(generations, input);
      const base = activeGeneration(generations, activeHeads, input);
      let insertedRows = 0;
      let updatedRows = 0;
      let unchangedRows = 0;
      const publishEvents: DataConnectionMirroredDatasetRowEventRecord[] = [];
      for (const event of input.events) {
        const previous = base?.rows.get(event.rowId);
        generation.rows.set(event.rowId, event);
        if (previous?.contentDigest === event.contentDigest) {
          unchangedRows += 1;
          generation.publishEvents.delete(event.rowId);
          continue;
        }
        const published = event;
        generation.publishEvents.set(event.rowId, published);
        publishEvents.push(published);
        if (previous) updatedRows += 1;
        else insertedRows += 1;
      }
      await persistKernelRowEventProofs(originalWriteBatch, input, generation.input.runId, publishEvents);
      return {
        acceptedRows: input.events.length,
        insertedRows,
        updatedRows,
        unchangedRows,
        publishEvents
      };
    },
    stageDeletes: async (input) => {
      const generation = requiredStagingGeneration(generations, input);
      const base = activeGeneration(generations, activeHeads, input);
      if (!base) return { deletedRows: 0, publishEvents: [] };
      const limit = Math.max(1, Math.min(Math.floor(input.limit ?? 1_000), 1_000));
      const candidates = Array.from(base.rows.values())
        .filter((event) => !generation.rows.has(event.rowId))
        .filter((event) => !input.cursor || event.rowId > input.cursor.rowId)
        .sort((left, right) => left.rowId.localeCompare(right.rowId));
      const selected = candidates.slice(0, limit);
      const publishEvents = selected.map((event) => ({
        ...event,
        eventId: `mirror-generation-delete:${input.generationId}:${event.rowId}`,
        operation: "delete" as const,
        payload: {},
        committedAt: input.deletedAt,
        deletedAt: input.deletedAt
      }));
      for (const event of publishEvents) generation.publishEvents.set(event.rowId, event);
      await persistKernelRowEventProofs(originalWriteBatch, input, generation.input.runId, publishEvents);
      const last = selected.at(-1);
      return {
        deletedRows: selected.length,
        publishEvents,
        ...(candidates.length > selected.length && last ? { nextCursor: { rowId: last.rowId } } : {})
      };
    },
    seal: async (input) => {
      const generation = requiredStagingGeneration(generations, input);
      if (generation.rows.size !== generation.input.expectedRowCount) {
        throw new Error(
          `Memory mirror generation ${input.generationId} staged ${generation.rows.size} of ${generation.input.expectedRowCount} rows.`
        );
      }
      generation.status = "sealed";
      generation.activeViewContentDigest = input.activeViewContentDigest;
      const ids = createPlatformDatasetKernelFixedCollectionDigestAccumulator("dataset-kernel-row-event-record-ids");
      for (const event of generation.publishEvents.values()) ids.add(event.eventId);
      return {
        generationId: input.generationId,
        ...(generation.baseGenerationId ? { baseGenerationId: generation.baseGenerationId } : {}),
        expectedRowCount: generation.input.expectedRowCount,
        stagedRowCount: generation.rows.size,
        publishEventCount: generation.publishEvents.size,
        status: "sealed",
        ...(generation.input.artifactSha256 ? { artifactSha256: generation.input.artifactSha256 } : {}),
        ...(generation.input.artifactSizeBytes !== undefined
          ? { artifactSizeBytes: generation.input.artifactSizeBytes }
          : {}),
        activeViewContentDigest: input.activeViewContentDigest,
        rowEventRecordIdsDigest: ids.digest()
      };
    },
    abort: async (input) => {
      const generation = generations.get(generationKey(input));
      if (generation && generation.status !== "published") generation.status = "aborted";
    }
  };

  const datasetPersistence: DataConnectionMirrorDatasetPersistence = {
    listRows: async (namespace, limit = 50, filters = {}) =>
      activeRows(generations, activeHeads, namespace, filters).slice(0, limit),
    listRowsPage: async (namespace, options = {}) =>
      memoryRowsPage(generations, activeHeads, namespace, options),
    listRowEvents: async (namespace, limit = 50, filters = {}) => {
      const tenant = platformTenantScope(filters);
      return activeGenerationEvents(generations, activeHeads, namespace, tenant.organizationId, tenant.spaceId)
        .filter((event) => dataConnectionMirroredDatasetRowEventMatches(event, filters))
        .sort((left, right) => right.committedAt.localeCompare(left.committedAt) || right.eventId.localeCompare(left.eventId))
        .slice(0, limit);
    }
  };

  return Object.assign(persistence, {
    dataConnectionMirrorGenerations: generationPersistence,
    dataConnectionMirrorDataset: datasetPersistence,
    writeBatch: async (operations: PlatformPersistenceWriteOperation[]) => {
      const activations = operations.filter((operation) => operation.kind === "data-connection.mirror-generation.activate");
      for (const operation of activations) {
        if (operation.kind !== "data-connection.mirror-generation.activate") continue;
        const generation = generations.get(generationKey(operation));
        if (!generation || generation.status !== "sealed") {
          throw new Error(`Memory mirror generation ${operation.generationId} is not sealed.`);
        }
        const current = activeHeads.get(mirrorKey(operation));
        if (current !== operation.expectedBaseGenerationId) {
          throw new Error(`Memory mirror generation ${operation.generationId} base generation changed before activation.`);
        }
      }
      await originalWriteBatch(operations.filter((operation) => operation.kind !== "data-connection.mirror-generation.activate"));
      for (const operation of activations) {
        if (operation.kind !== "data-connection.mirror-generation.activate") continue;
        const generation = generations.get(generationKey(operation))!;
        generation.status = "published";
        activeHeads.set(mirrorKey(operation), operation.generationId);
      }
    }
  });
}

async function persistKernelRowEventProofs(
  writeBatch: PlatformPersistenceService["writeBatch"],
  identity: { namespace: string; organizationId?: string; spaceId?: string },
  transactionId: string,
  events: DataConnectionMirroredDatasetRowEventRecord[]
): Promise<void> {
  if (!events.length) return;
  const tenant = platformTenantScope(identity);
  await writeBatch(events.map((event) => platformDatasetKernelStreamingProjectionRowEventWriteOperation(
    platformDatasetKernelRowEventFromDataConnectionMirror(event, undefined, transactionId),
    {
      namespace: identity.namespace,
      transactionId,
      createdAt: event.committedAt,
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId
    },
    {
      namespace: identity.namespace,
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      dataConnectionRowEventStorage: "mirror_event_reference"
    }
  )));
}

function requiredStagingGeneration(
  generations: Map<string, MemoryMirrorGeneration>,
  identity: { namespace: string; organizationId?: string; spaceId?: string; mirrorId: string; generationId: string }
): MemoryMirrorGeneration {
  const generation = generations.get(generationKey(identity));
  if (!generation || generation.status !== "staging") {
    throw new Error(`Memory mirror generation ${identity.generationId} is not staging.`);
  }
  return generation;
}

function activeGeneration(
  generations: Map<string, MemoryMirrorGeneration>,
  activeHeads: Map<string, string>,
  identity: { namespace: string; organizationId?: string; spaceId?: string; mirrorId: string }
): MemoryMirrorGeneration | undefined {
  const generationId = activeHeads.get(mirrorKey(identity));
  return generationId ? generations.get(generationKey({ ...identity, generationId })) : undefined;
}

function activeRows(
  generations: Map<string, MemoryMirrorGeneration>,
  activeHeads: Map<string, string>,
  namespace: string,
  filters: Parameters<DataConnectionMirrorDatasetPersistence["listRows"]>[2] = {}
): DataConnectionMirroredDatasetRowRecord[] {
  const tenant = platformTenantScope(filters);
  const rows: DataConnectionMirroredDatasetRowRecord[] = [];
  for (const [headKey, generationId] of activeHeads) {
    if (!headKey.startsWith(`${namespace}:${tenant.organizationId}:${tenant.spaceId}:`)) continue;
    const generation = generations.get(`${headKey}:${generationId}`);
    if (!generation) continue;
    for (const event of generation.rows.values()) {
      const row = dataConnectionMirroredDatasetRowFromEvent(event);
      if (dataConnectionMirroredDatasetRowMatches(row, filters)) rows.push(row);
    }
  }
  return rows.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || left.rowId.localeCompare(right.rowId));
}

function memoryRowsPage(
  generations: Map<string, MemoryMirrorGeneration>,
  activeHeads: Map<string, string>,
  namespace: string,
  options: DataConnectionMirroredDatasetRowPageOptions
) {
  const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 500), 1_000));
  const all = activeRows(generations, activeHeads, namespace, options.filters ?? {});
  const afterCursor = all.filter((row) =>
    !options.cursor
    || row.updatedAt < options.cursor.updatedAt
    || (row.updatedAt === options.cursor.updatedAt && row.rowId > options.cursor.rowId)
  );
  const rows = afterCursor.slice(0, limit);
  const last = rows.at(-1);
  return {
    rows,
    limit,
    ...(afterCursor.length > rows.length && last
      ? { nextCursor: { updatedAt: last.updatedAt, rowId: last.rowId } }
      : {}),
    summary: { total: all.length, active: all.length, deleted: 0, totalMode: "exact" as const }
  };
}

function activeGenerationEvents(
  generations: Map<string, MemoryMirrorGeneration>,
  activeHeads: Map<string, string>,
  namespace: string,
  organizationId: string,
  spaceId: string
): DataConnectionMirroredDatasetRowEventRecord[] {
  const events: DataConnectionMirroredDatasetRowEventRecord[] = [];
  for (const [headKey, generationId] of activeHeads) {
    if (!headKey.startsWith(`${namespace}:${organizationId}:${spaceId}:`)) continue;
    const generation = generations.get(`${headKey}:${generationId}`);
    if (generation) events.push(...generation.publishEvents.values());
  }
  return events;
}

function mirrorKey(identity: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  mirrorId: string;
}): string {
  const tenant = platformTenantScope(identity);
  return `${identity.namespace}:${tenant.organizationId}:${tenant.spaceId}:${identity.mirrorId}`;
}

function generationKey(identity: {
  namespace: string;
  organizationId?: string;
  spaceId?: string;
  mirrorId: string;
  generationId: string;
}): string {
  return `${mirrorKey(identity)}:${identity.generationId}`;
}

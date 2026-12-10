import { createClient } from "redis";
import { isDeepStrictEqual } from "node:util";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { DataConnectionStreamKernel } from "./stream_kernel.js";

export interface RedisStreamMessage {
  id: string;
  fields: Record<string, string>;
}

export interface RedisStreamTransport {
  ensureGroup(streamKey: string, group: string, startId: string): Promise<void>;
  /** Null means no pending messages. An empty array means the oldest message is still in its idle period. */
  claimPending(input: {
    streamKey: string;
    group: string;
    consumer: string;
    minimumIdleMs: number;
    count: number;
  }): Promise<RedisStreamMessage[] | null>;
  readNew(input: {
    streamKey: string;
    group: string;
    consumer: string;
    count: number;
    blockMs: number;
  }): Promise<RedisStreamMessage[]>;
  acknowledge(streamKey: string, group: string, messageIds: string[]): Promise<number>;
  close?(): Promise<void>;
}

export interface DataConnectionRedisStreamConsumerOptions {
  persistence: PlatformPersistenceService;
  kernel: DataConnectionStreamKernel;
  transport: RedisStreamTransport;
  namespace: string;
  organizationId: string;
  spaceId: string;
  projectId: string;
  streamId: string;
  streamKey: string;
  consumerGroup: string;
  consumerName: string;
  partitionId?: number;
  payloadField?: string;
  batchSize?: number;
  blockMs?: number;
  pendingMinimumIdleMs?: number;
}

export interface DataConnectionRedisStreamConsumeResult {
  claimed: number;
  read: number;
  committed: number;
  acknowledged: number;
}

export interface DataConnectionRedisStreamConsumer {
  runOnce(signal?: AbortSignal): Promise<DataConnectionRedisStreamConsumeResult>;
  close(): Promise<void>;
}

export class DataConnectionStreamNotConsumableError extends Error {
  constructor(readonly streamStatus: "configured" | "paused" | "stopped" | "blocked") {
    super(`Stream is not consumable: ${streamStatus}`);
    this.name = "DataConnectionStreamNotConsumableError";
  }
}

export function createDataConnectionRedisStreamConsumer(
  options: DataConnectionRedisStreamConsumerOptions
): DataConnectionRedisStreamConsumer {
  const runExclusive = requireAdvisoryLock(options.persistence);
  const streamPersistence = requireStreamPersistence(options.persistence);
  const partitionId = options.partitionId ?? 0;
  const batchSize = boundedInteger(options.batchSize ?? 100, 1, 1_000, "batchSize");
  const blockMs = boundedInteger(options.blockMs ?? 1_000, 0, 60_000, "blockMs");
  const pendingMinimumIdleMs = boundedInteger(
    options.pendingMinimumIdleMs ?? 1_000,
    0,
    3_600_000,
    "pendingMinimumIdleMs"
  );
  const payloadField = options.payloadField?.trim() || "payload";
  for (const [field, value] of [
    ["namespace", options.namespace],
    ["organizationId", options.organizationId],
    ["spaceId", options.spaceId],
    ["projectId", options.projectId],
    ["streamId", options.streamId],
    ["streamKey", options.streamKey],
    ["consumerGroup", options.consumerGroup],
    ["consumerName", options.consumerName]
  ] as const) {
    if (!value.trim()) throw new Error(`${field} is required`);
  }

  return {
    runOnce: async (signal) => {
      if (signal?.aborted) throw abortError(signal);
      const lockKey = [
        "data-connection-stream-consumer",
        options.organizationId,
        options.spaceId,
        options.projectId,
        options.streamId,
        String(partitionId)
      ].join(":");
      return runExclusive(lockKey, async () => {
        if (signal?.aborted) throw abortError(signal);
        const definition = await streamPersistence.getDefinition(
          options.namespace,
          options.streamId,
          {
            organizationId: options.organizationId,
            spaceId: options.spaceId,
            projectId: options.projectId
          }
        );
        if (!definition) throw new Error(`Stream definition not found: ${options.streamId}`);
        if (definition.status !== "running") {
          throw new DataConnectionStreamNotConsumableError(definition.status);
        }
        if (
          definition.sourceBinding.kind !== "redis_stream"
          || definition.sourceBinding.streamKey !== options.streamKey
          || definition.sourceBinding.consumerGroup !== options.consumerGroup
        ) {
          throw new Error("Redis Stream consumer binding does not match the persisted Stream definition");
        }
        const scope = {
          organizationId: options.organizationId,
          spaceId: options.spaceId,
          projectId: options.projectId,
          streamId: options.streamId
        };
        const checkpoints = await streamPersistence.listCheckpoints(options.namespace, {
          ...scope, partitionId, checkpointScope: ""
        });
        const checkpoint = checkpoints[0];
        if (checkpoint && checkpoint.checkpointKind !== "redis_stream_id") {
          throw new Error(`Stream partition checkpoint is not a Redis Stream position: ${checkpoint.checkpointKind}`);
        }
        if (checkpoint && ["paused", "stopped", "blocked"].includes(checkpoint.status)) {
          throw new Error(`Stream partition is not consumable: ${checkpoint.status}`);
        }
        await options.transport.ensureGroup(
          options.streamKey,
          options.consumerGroup,
          checkpoint?.sourceCheckpoint ?? "0-0"
        );
        const claimed = await options.transport.claimPending({
          streamKey: options.streamKey,
          group: options.consumerGroup,
          consumer: options.consumerName,
          minimumIdleMs: pendingMinimumIdleMs,
          count: batchSize
        });
        if (signal?.aborted) throw abortError(signal);
        const read = claimed === null
          ? await options.transport.readNew({
              streamKey: options.streamKey,
              group: options.consumerGroup,
              consumer: options.consumerName,
              count: batchSize,
              blockMs
            })
          : [];
        const messages = claimed ?? read;
        if (messages.length === 0) {
          return { claimed: 0, read: 0, committed: 0, acknowledged: 0 };
        }
        assertUniqueOrderedMessageIds(messages);
        if (signal?.aborted) throw abortError(signal);
        const records = messages.map((message) => ({
          partitionId,
          checkpointKind: "redis_stream_id" as const,
          sourceCheckpoint: message.id,
          payload: redisStreamPayload(message, payloadField)
        }));
        let replayCount = 0;
        if (checkpoint) {
          const committedPosition = redisStreamId(checkpoint.sourceCheckpoint);
          const firstUncommitted = records.findIndex(record =>
            compareRedisStreamIds(redisStreamId(record.sourceCheckpoint), committedPosition) > 0
          );
          replayCount = firstUncommitted === -1 ? records.length : firstUncommitted;
        }
        if (replayCount) {
          // A lost ACK may return already archived messages. Match their durable payloads before acknowledging.
          const replay = records.slice(0, replayCount);
          const page = await options.kernel.read({
            ...scope, partitionId, checkpointScope: "", limit: replayCount,
            sourcePositions: { kind: "redis_stream_id", checkpoints: replay.map(record => record.sourceCheckpoint) }
          });
          const payloads = new Map(page.items.map(record => [record.sourceCheckpoint, record.payload]));
          const mismatched = replay.find(record => !isDeepStrictEqual(payloads.get(record.sourceCheckpoint), record.payload));
          if (mismatched) {
            throw new Error(`Redis Stream message ${mismatched.sourceCheckpoint} does not match a durably committed record`);
          }
        }
        if (signal?.aborted) throw abortError(signal);
        if (replayCount < records.length) {
          await options.kernel.append({ ...scope, records: records.slice(replayCount) });
        }
        if (signal?.aborted) {
          // The durable append is already committed. Do not acknowledge while
          // cancellation is active; pending replay is idempotent.
          throw abortError(signal);
        }
        const acknowledged = await options.transport.acknowledge(
          options.streamKey,
          options.consumerGroup,
          messages.map((message) => message.id)
        );
        if (acknowledged !== messages.length) {
          throw new Error(
            `Redis Stream acknowledged ${acknowledged} of ${messages.length} committed messages`
          );
        }
        return {
          claimed: claimed?.length ?? 0,
          read: read.length,
          committed: messages.length,
          acknowledged
        };
      });
    },
    close: async () => {
      await options.transport.close?.();
    }
  };
}

export async function createRedisStreamTransport(
  url: string
): Promise<RedisStreamTransport> {
  const normalizedUrl = url.trim();
  if (!normalizedUrl) throw new Error("Redis URL is required");
  const client = createClient({ url: normalizedUrl });
  client.on("error", () => {
    // Command failures are surfaced to the consumer. The listener prevents
    // EventEmitter from turning a connection error into an uncaught process error.
  });
  await client.connect();
  return {
    ensureGroup: async (streamKey, group, startId) => {
      try {
        await client.sendCommand(["XGROUP", "CREATE", streamKey, group, startId, "MKSTREAM"]);
      } catch (error) {
        if (!isBusyGroupError(error)) throw error;
      }
    },
    claimPending: async ({ streamKey, group, consumer, minimumIdleMs, count }) => {
      const pending = await client.sendCommand(["XPENDING", streamKey, group, "-", "+", String(count)]);
      if (!Array.isArray(pending)) throw new Error("Redis XPENDING returned an invalid response");
      if (pending.length === 0) return null;
      const ids: string[] = [];
      for (const row of pending) {
        if (!Array.isArray(row) || typeof row[0] !== "string" || typeof row[2] !== "number") {
          throw new Error("Redis XPENDING returned an invalid pending message");
        }
        // Never move the durable checkpoint beyond an earlier pending message that cannot yet be reclaimed.
        if (row[2] < minimumIdleMs) break;
        ids.push(row[0]);
      }
      if (ids.length === 0) return [];
      const claimed = await client.sendCommand(["XCLAIM", streamKey, group, consumer, String(minimumIdleMs), ...ids]);
      const messages = Array.isArray(claimed) ? parseRedisMessageList(claimed) : [];
      if (messages.length !== ids.length || messages.some((message, index) => message.id !== ids[index])) {
        throw new Error("Redis Stream pending messages changed before they could be reclaimed");
      }
      return messages;
    },
    readNew: async ({ streamKey, group, consumer, count, blockMs }) => {
      const command = [
        "XREADGROUP",
        "GROUP",
        group,
        consumer,
        "COUNT",
        String(count)
      ];
      if (blockMs > 0) command.push("BLOCK", String(blockMs));
      command.push("STREAMS", streamKey, ">");
      return parseReadGroupResponse(await client.sendCommand(command));
    },
    acknowledge: async (streamKey, group, messageIds) => {
      if (messageIds.length === 0) return 0;
      const result = await client.sendCommand(["XACK", streamKey, group, ...messageIds]);
      return numberReply(result, "XACK");
    },
    close: async () => {
      if (client.isOpen) await client.quit();
    }
  };
}

export function parseReadGroupResponse(response: unknown): RedisStreamMessage[] {
  if (!Array.isArray(response)) return [];
  const messages: RedisStreamMessage[] = [];
  for (const streamReply of response) {
    if (!Array.isArray(streamReply) || !Array.isArray(streamReply[1])) continue;
    messages.push(...parseRedisMessageList(streamReply[1]));
  }
  return messages;
}

function parseRedisMessageList(value: unknown[]): RedisStreamMessage[] {
  const messages: RedisStreamMessage[] = [];
  for (const item of value) {
    if (!Array.isArray(item) || typeof item[0] !== "string" || !Array.isArray(item[1])) continue;
    const fields: Record<string, string> = {};
    for (let index = 0; index < item[1].length; index += 2) {
      const key = item[1][index];
      const fieldValue = item[1][index + 1];
      if (typeof key === "string" && typeof fieldValue === "string") fields[key] = fieldValue;
    }
    messages.push({ id: item[0], fields });
  }
  return messages;
}

function redisStreamPayload(
  message: RedisStreamMessage,
  payloadField: string
): Record<string, unknown> {
  const encoded = message.fields[payloadField];
  if (encoded === undefined) return { ...message.fields };
  let parsed: unknown;
  try {
    parsed = JSON.parse(encoded);
  } catch {
    throw new Error(`Redis Stream message ${message.id} has invalid JSON in field ${payloadField}`);
  }
  if (!isObjectRecord(parsed)) {
    throw new Error(`Redis Stream message ${message.id} payload must be a JSON object`);
  }
  return parsed;
}

function assertUniqueOrderedMessageIds(messages: RedisStreamMessage[]): void {
  const ids = new Set<string>();
  let previous: [bigint, bigint] | undefined;
  for (const message of messages) {
    if (ids.has(message.id)) throw new Error(`duplicate Redis Stream message id: ${message.id}`);
    ids.add(message.id);
    const current = redisStreamId(message.id);
    if (previous && compareRedisStreamIds(previous, current) >= 0) {
      throw new Error("Redis Stream messages must be strictly ordered");
    }
    previous = current;
  }
}

function redisStreamId(value: string): [bigint, bigint] {
  const match = /^(\d+)-(\d+)$/.exec(value);
  if (!match) throw new Error(`invalid Redis Stream message id: ${value}`);
  return [BigInt(match[1]!), BigInt(match[2]!)];
}

function compareRedisStreamIds(left: [bigint, bigint], right: [bigint, bigint]): number {
  if (left[0] < right[0]) return -1;
  if (left[0] > right[0]) return 1;
  if (left[1] < right[1]) return -1;
  if (left[1] > right[1]) return 1;
  return 0;
}

function requireAdvisoryLock(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["withAdvisoryLock"]> {
  if (!persistence.withAdvisoryLock) {
    throw new Error("PostgreSQL advisory locking is required for Stream partition consumption");
  }
  return persistence.withAdvisoryLock.bind(persistence);
}

function requireStreamPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["dataConnectionStream"]> {
  if (!persistence.dataConnectionStream) {
    throw new Error("Data Connection Stream persistence is required for Redis Stream consumption");
  }
  return persistence.dataConnectionStream;
}

function boundedInteger(value: number, minimum: number, maximum: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${field} must be an integer between ${minimum} and ${maximum}`);
  }
  return value;
}

function numberReply(value: unknown, command: string): number {
  const result = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(result) || result < 0) {
    throw new Error(`${command} returned an invalid integer response`);
  }
  return result;
}

function isBusyGroupError(error: unknown): boolean {
  return error instanceof Error && /\bBUSYGROUP\b/.test(error.message);
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function abortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : Object.assign(new Error("Redis Stream consumption was aborted"), { name: "AbortError" });
}

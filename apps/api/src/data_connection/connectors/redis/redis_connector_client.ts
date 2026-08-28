import { createClient } from "redis";
import type { DataConnectionStatus } from "#shared/data-connection";
import {
  CONFIGURED_AT_RUNTIME_LABEL,
  publicRuntimeEndpoint
} from "../../catalog/public_connection_metadata.js";
import type { RedisSourceConfig } from "./redis_connector_config.js";

export type RedisClient = ReturnType<typeof createClient>;

export interface RedisHealthProbe {
  status: DataConnectionStatus;
  configured: boolean;
  summary: string;
  diagnostics: string[];
  rowCount?: number;
}

export async function withRedisClient<T>(config: RedisSourceConfig, fn: (client: RedisClient) => Promise<T>): Promise<T> {
  if (!config.url) {
    throw new Error("PLATFORM_REDIS_SOURCE_URL is not configured.");
  }
  const client = createClient({
    url: config.url,
    socket: {
      connectTimeout: config.timeoutMs,
      reconnectStrategy: false
    }
  });
  client.on("error", () => undefined);
  try {
    await client.connect();
    return await fn(client);
  } finally {
    if (client.isOpen) {
      await client.quit().catch(() => undefined);
    }
  }
}

export async function redisHealth(config: RedisSourceConfig): Promise<RedisHealthProbe> {
  const publicEndpoint = publicRuntimeEndpoint(config.publicEndpoint);
  if (!config.url) {
    return {
      status: "blocked",
      configured: false,
      summary: "Redis source URL is not configured.",
      diagnostics: ["Set PLATFORM_REDIS_SOURCE_URL or REDIS_URL to enable the Redis connector."]
    };
  }
  try {
    const rowCount = await withRedisClient(config, async (client) => {
      await client.ping();
      return Number(await client.dbSize());
    });
    return {
      status: "ready",
      configured: true,
      rowCount,
      summary: publicEndpoint === CONFIGURED_AT_RUNTIME_LABEL
        ? "Connector runtime is reachable; keyspace preview is available."
        : `Connected to ${publicEndpoint}; ${rowCount} keys in database ${config.database}.`,
      diagnostics: [`Key pattern scope: ${config.keyPattern}`]
    };
  } catch (error) {
    return {
      status: "blocked",
      configured: false,
      summary: publicEndpoint === CONFIGURED_AT_RUNTIME_LABEL
        ? "Connector endpoint is configured but not reachable through the selected path."
        : `Redis endpoint is configured but not reachable: ${publicEndpoint}.`,
      diagnostics: [error instanceof Error ? error.message : String(error)]
    };
  }
}

async function numberCommand(client: RedisClient, command: string, key: string): Promise<number | undefined> {
  const value = await client.sendCommand([command, key]);
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

async function redisKeySize(client: RedisClient, key: string, type: string): Promise<number | undefined> {
  switch (type) {
    case "string":
      return numberCommand(client, "STRLEN", key);
    case "hash":
      return numberCommand(client, "HLEN", key);
    case "list":
      return numberCommand(client, "LLEN", key);
    case "set":
      return numberCommand(client, "SCARD", key);
    case "zset":
      return numberCommand(client, "ZCARD", key);
    case "stream":
      return numberCommand(client, "XLEN", key);
    default:
      return undefined;
  }
}

function sampleSummary(type: string, size: number | undefined): string {
  if (typeof size !== "number") return `${type} sample masked`;
  return `${type} sample masked; size=${size}`;
}

export async function redisKeyPreviewRow(client: RedisClient, key: string, database: string): Promise<string[]> {
  const type = String(await client.type(key));
  const ttl = Number(await client.ttl(key));
  const size = await redisKeySize(client, key, type).catch(() => undefined);
  return [
    key,
    type,
    Number.isFinite(ttl) ? String(ttl) : "",
    typeof size === "number" ? String(size) : "",
    sampleSummary(type, size),
    database
  ];
}

export async function scanRedisKeys(client: RedisClient, keyPattern: string, limit: number): Promise<string[]> {
  const keys: string[] = [];
  for await (const candidate of client.scanIterator({ MATCH: keyPattern, COUNT: 100 })) {
    const values = Array.isArray(candidate) ? candidate : [candidate];
    for (const value of values) {
      keys.push(String(value));
      if (keys.length >= limit) return keys;
    }
  }
  return keys;
}

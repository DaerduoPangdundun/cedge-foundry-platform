import { envValue } from "../../../core/runtime/runtime_env.js";
import type { DataConnectionNetworkEgressPolicy } from "#shared/data-connection";
import {
  dataConnectionSourceNetworkRoute,
  type DataConnectionSourceNetworkRoute
} from "../../egress/source_network_route.js";

export const REDIS_SOURCE_ID = "source-redis-local";
export const REDIS_SYNC_ID = "sync-redis-keyspace-preview";
export const REDIS_AGENT_ID = "agent-redis-client";
export const REDIS_ICON_URL = "/assets/data-connection/redis.svg";

const DEFAULT_KEY_PATTERN = "*";
const DEFAULT_PREVIEW_LIMIT = 25;
const DEFAULT_TIMEOUT_MS = 2000;

export interface RedisSourceConfig {
  url?: string;
  publicEndpoint?: string;
  keyPattern: string;
  previewLimit: number;
  timeoutMs: number;
  authMode: "none" | "basic";
  database: string;
  networkRoute?: DataConnectionSourceNetworkRoute | null;
}

export interface RedisProjectCredential {
  username: string;
  password: string;
}

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function databaseFromUrl(rawUrl: string | undefined): string {
  if (!rawUrl) return "not configured";
  try {
    const parsed = new URL(rawUrl);
    const database = parsed.pathname.replace(/^\//, "");
    return database || "0";
  } catch {
    return "unknown";
  }
}

export function publicRedisEndpoint(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname || ""}`;
  } catch {
    return rawUrl.replace(/\/\/[^/@]*@/, "//***@");
  }
}

export function redisSourceConfig(): RedisSourceConfig {
  const url = envValue("PLATFORM_REDIS_SOURCE_URL", "REDIS_URL");
  const keyPattern = envValue("PLATFORM_REDIS_SOURCE_KEY_PATTERN")
    ?? DEFAULT_KEY_PATTERN;
  const previewLimit = positiveNumber(
    envValue("PLATFORM_REDIS_SOURCE_PREVIEW_LIMIT"),
    DEFAULT_PREVIEW_LIMIT
  );
  const timeoutMs = positiveNumber(
    envValue("PLATFORM_REDIS_SOURCE_TIMEOUT_MS"),
    DEFAULT_TIMEOUT_MS
  );
  const publicEndpoint = publicRedisEndpoint(url);
  return {
    url,
    publicEndpoint,
    keyPattern,
    previewLimit,
    timeoutMs,
    authMode: url && /\/\/[^/@]+@/.test(url) ? "basic" : "none",
    database: databaseFromUrl(url)
  };
}

export function redisProjectCredential(value: string | null): RedisProjectCredential | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    const username = typeof parsed.username === "string" ? parsed.username.trim() : "";
    const password = typeof parsed.password === "string" ? parsed.password : "";
    return username && password ? { username, password } : null;
  } catch {
    return null;
  }
}

export function redisSourceConfigFromProject(
  configuration: Record<string, string>,
  credential: RedisProjectCredential | null,
  options: {
    sourceId: string;
    policy: DataConnectionNetworkEgressPolicy | null | undefined;
    attachedBy?: string;
  }
): RedisSourceConfig {
  const endpoint = configuration.endpoint?.trim();
  const url = endpoint ? redisConnectionUrl(endpoint, credential) : undefined;
  return {
    url,
    publicEndpoint: publicRedisEndpoint(url),
    keyPattern: configuration.keyPattern?.trim() || DEFAULT_KEY_PATTERN,
    previewLimit: positiveNumber(configuration.previewLimit, DEFAULT_PREVIEW_LIMIT),
    timeoutMs: positiveNumber(configuration.timeoutMs, DEFAULT_TIMEOUT_MS),
    authMode: credential ? "basic" : "none",
    database: databaseFromUrl(url),
    networkRoute: dataConnectionSourceNetworkRoute({
      sourceId: options.sourceId,
      url,
      policy: options.policy,
      allowedProtocols: ["redis", "rediss"],
      attachedBy: options.attachedBy
    })
  };
}

function redisConnectionUrl(
  endpoint: string,
  credential: RedisProjectCredential | null
): string {
  const normalized = /^rediss?:\/\//i.test(endpoint) ? endpoint : `redis://${endpoint}`;
  const parsed = new URL(normalized);
  if (parsed.protocol !== "redis:" && parsed.protocol !== "rediss:") {
    throw new Error("Redis endpoint must use redis or rediss");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Redis endpoint must not embed credentials");
  }
  if (!parsed.hostname) throw new Error("Redis endpoint requires a hostname");
  if (credential) {
    parsed.username = credential.username;
    parsed.password = credential.password;
  }
  parsed.hash = "";
  return parsed.toString();
}

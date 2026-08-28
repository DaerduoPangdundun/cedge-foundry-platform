import { envValue } from "../../runtime/runtime_env.js";
import {
  DEFAULT_PLATFORM_ADVISORY_LOCK_RESERVED_POOL_CONNECTIONS,
  platformAdvisoryLockConnectionSlotCapacity
} from "../platform_persistence_advisory_lock.js";

export const PLATFORM_DATABASE_POOL_MAX_ENV_FLAG = "FOUNDRY_DATABASE_POOL_MAX";
export const PLATFORM_DATABASE_LOCK_RESERVED_CONNECTIONS_ENV_FLAG = "FOUNDRY_DATABASE_LOCK_RESERVED_CONNECTIONS";
export const PLATFORM_DATABASE_CONNECTION_TIMEOUT_MS_ENV_FLAG = "FOUNDRY_DATABASE_CONNECTION_TIMEOUT_MS";
export const PLATFORM_DATABASE_STATEMENT_TIMEOUT_MS_ENV_FLAG = "FOUNDRY_DATABASE_STATEMENT_TIMEOUT_MS";

export const DEFAULT_PLATFORM_DATABASE_POOL_MAX = 8;
export const DEFAULT_PLATFORM_DATABASE_CONNECTION_TIMEOUT_MS = 5_000;
export const DEFAULT_PLATFORM_DATABASE_STATEMENT_TIMEOUT_MS = 30_000;

const MIN_PLATFORM_DATABASE_POOL_MAX = 2;
const MAX_PLATFORM_DATABASE_POOL_MAX = 64;
const MIN_PLATFORM_DATABASE_CONNECTION_TIMEOUT_MS = 100;
const MAX_PLATFORM_DATABASE_CONNECTION_TIMEOUT_MS = 60_000;
const MIN_PLATFORM_DATABASE_STATEMENT_TIMEOUT_MS = 1_000;
const MAX_PLATFORM_DATABASE_STATEMENT_TIMEOUT_MS = 300_000;

export interface PlatformPersistencePostgresPoolConfigInput {
  poolMax?: string;
  lockReservedConnections?: string;
  connectionTimeoutMs?: string;
  statementTimeoutMs?: string;
}

export interface PlatformPersistencePostgresPoolConfig {
  max: number;
  lockReservedConnections: number;
  lockConnectionSlotCapacity: number;
  connectionTimeoutMs: number;
  statementTimeoutMs: number;
  source: "default" | "environment" | "mixed";
}

function strictInteger(
  name: string,
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number
): number {
  if (value === undefined || value.trim() === "") return fallback;
  if (!/^-?\d+$/.test(value.trim())) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
  }
  return parsed;
}

export function configuredPlatformPersistencePostgresPoolInput(): PlatformPersistencePostgresPoolConfigInput {
  return {
    poolMax: envValue(PLATFORM_DATABASE_POOL_MAX_ENV_FLAG),
    lockReservedConnections: envValue(PLATFORM_DATABASE_LOCK_RESERVED_CONNECTIONS_ENV_FLAG),
    connectionTimeoutMs: envValue(PLATFORM_DATABASE_CONNECTION_TIMEOUT_MS_ENV_FLAG),
    statementTimeoutMs: envValue(PLATFORM_DATABASE_STATEMENT_TIMEOUT_MS_ENV_FLAG)
  };
}

export function platformPersistencePostgresPoolConfig(
  input: PlatformPersistencePostgresPoolConfigInput = configuredPlatformPersistencePostgresPoolInput()
): PlatformPersistencePostgresPoolConfig {
  const max = strictInteger(
    PLATFORM_DATABASE_POOL_MAX_ENV_FLAG,
    input.poolMax,
    DEFAULT_PLATFORM_DATABASE_POOL_MAX,
    MIN_PLATFORM_DATABASE_POOL_MAX,
    MAX_PLATFORM_DATABASE_POOL_MAX
  );
  const lockReservedConnections = strictInteger(
    PLATFORM_DATABASE_LOCK_RESERVED_CONNECTIONS_ENV_FLAG,
    input.lockReservedConnections,
    DEFAULT_PLATFORM_ADVISORY_LOCK_RESERVED_POOL_CONNECTIONS,
    1,
    max - 1
  );
  const connectionTimeoutMs = strictInteger(
    PLATFORM_DATABASE_CONNECTION_TIMEOUT_MS_ENV_FLAG,
    input.connectionTimeoutMs,
    DEFAULT_PLATFORM_DATABASE_CONNECTION_TIMEOUT_MS,
    MIN_PLATFORM_DATABASE_CONNECTION_TIMEOUT_MS,
    MAX_PLATFORM_DATABASE_CONNECTION_TIMEOUT_MS
  );
  const statementTimeoutMs = strictInteger(
    PLATFORM_DATABASE_STATEMENT_TIMEOUT_MS_ENV_FLAG,
    input.statementTimeoutMs,
    DEFAULT_PLATFORM_DATABASE_STATEMENT_TIMEOUT_MS,
    MIN_PLATFORM_DATABASE_STATEMENT_TIMEOUT_MS,
    MAX_PLATFORM_DATABASE_STATEMENT_TIMEOUT_MS
  );
  const configuredCount = [input.poolMax, input.lockReservedConnections, input.connectionTimeoutMs, input.statementTimeoutMs]
    .filter((value) => value !== undefined && value.trim() !== "")
    .length;
  return {
    max,
    lockReservedConnections,
    lockConnectionSlotCapacity: platformAdvisoryLockConnectionSlotCapacity(max, lockReservedConnections),
    connectionTimeoutMs,
    statementTimeoutMs,
    source: configuredCount === 0 ? "default" : configuredCount === 4 ? "environment" : "mixed"
  };
}

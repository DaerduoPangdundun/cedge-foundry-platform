import { envValue } from "../../../core/runtime/runtime_env.js";
import type { DataConnectionNetworkEgressPolicy } from "#shared/data-connection";
import {
  dataConnectionSourceNetworkRoute,
  type DataConnectionSourceNetworkRoute
} from "../../egress/source_network_route.js";
import { dataConnectionNetworkEgressPolicyById } from "../../egress/network_egress_policy_registry.js";

export const POSTGRES_SOURCE_ID = "source-postgresql-local";
export const POSTGRES_SYNC_ID = "sync-postgresql-table-preview";
export const POSTGRES_AGENT_ID = "agent-postgresql-client";
export const POSTGRES_ICON_URL = "/assets/data-connection/postgresql.svg";

const DEFAULT_PREVIEW_LIMIT = 25;
const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_SNAPSHOT_TIMEOUT_MS = 30 * 60 * 1000;

export interface PostgresSourceConfig {
  url?: string;
  publicEndpoint?: string;
  schema?: string;
  table?: string;
  previewLimit: number;
  timeoutMs: number;
  snapshotTimeoutMs?: number;
  cdcSlot?: string;
  cdcBatchSize?: number;
  authMode: "none" | "basic";
  networkRoute?: DataConnectionSourceNetworkRoute | null;
}

export interface PostgresProjectCredential {
  username: string;
  password: string;
}

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function validIdentifier(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && /^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed) ? trimmed : undefined;
}

export function publicPostgresEndpoint(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname || ""}`;
  } catch {
    return rawUrl.replace(/\/\/[^/@]*@/, "//***@");
  }
}

export function postgresSourceConfig(): PostgresSourceConfig {
  const sourceUrl = envValue("PLATFORM_POSTGRES_SOURCE_URL");
  const url = sourceUrl;
  const policy = dataConnectionNetworkEgressPolicyById(envValue("PLATFORM_POSTGRES_SOURCE_EGRESS_POLICY_ID"));
  return {
    url,
    publicEndpoint: publicPostgresEndpoint(url),
    schema: validIdentifier(envValue("PLATFORM_POSTGRES_SOURCE_SCHEMA")),
    table: validIdentifier(envValue("PLATFORM_POSTGRES_SOURCE_TABLE")),
    previewLimit: positiveNumber(
      envValue("PLATFORM_POSTGRES_SOURCE_PREVIEW_LIMIT", "PLATFORM_POSTGRES_SOURCE_PREVIEW_LIMIT"),
      DEFAULT_PREVIEW_LIMIT
    ),
    timeoutMs: positiveNumber(
      envValue("PLATFORM_POSTGRES_SOURCE_TIMEOUT_MS", "PLATFORM_POSTGRES_SOURCE_TIMEOUT_MS"),
      DEFAULT_TIMEOUT_MS
    ),
    snapshotTimeoutMs: positiveNumber(
      envValue("PLATFORM_POSTGRES_SOURCE_SNAPSHOT_TIMEOUT_MS"),
      DEFAULT_SNAPSHOT_TIMEOUT_MS
    ),
    cdcSlot: validIdentifier(envValue("PLATFORM_POSTGRES_SOURCE_CDC_SLOT")),
    cdcBatchSize: positiveNumber(envValue("PLATFORM_POSTGRES_SOURCE_CDC_BATCH_SIZE"), 500),
    authMode: url && /\/\/[^/@]+@/.test(url) ? "basic" : "none",
    networkRoute: dataConnectionSourceNetworkRoute({
      sourceId: POSTGRES_SOURCE_ID,
      url,
      policy,
      allowedProtocols: ["postgres", "postgresql"],
      attachedBy: "runtime_environment"
    })
  };
}

export function postgresProjectCredential(value: string | null): PostgresProjectCredential | null {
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

export function postgresSourceConfigFromProject(
  configuration: Record<string, string>,
  credential: PostgresProjectCredential | null,
  options: {
    sourceId: string;
    policy: DataConnectionNetworkEgressPolicy | null | undefined;
    attachedBy?: string;
  }
): PostgresSourceConfig {
  const endpoint = configuration.endpoint?.trim();
  const url = endpoint ? postgresConnectionUrl(endpoint, configuration.database, credential) : undefined;
  return {
    url,
    publicEndpoint: publicPostgresEndpoint(url),
    schema: validIdentifier(configuration.schema) ?? "public",
    table: validIdentifier(configuration.table),
    previewLimit: positiveNumber(configuration.previewLimit, DEFAULT_PREVIEW_LIMIT),
    timeoutMs: positiveNumber(configuration.timeoutMs, DEFAULT_TIMEOUT_MS),
    snapshotTimeoutMs: positiveNumber(configuration.snapshotTimeoutMs, DEFAULT_SNAPSHOT_TIMEOUT_MS),
    cdcSlot: validIdentifier(configuration.cdcSlot),
    cdcBatchSize: positiveNumber(configuration.cdcBatchSize, 500),
    authMode: credential ? "basic" : "none",
    networkRoute: dataConnectionSourceNetworkRoute({
      sourceId: options.sourceId,
      url,
      policy: options.policy,
      allowedProtocols: ["postgres", "postgresql"],
      attachedBy: options.attachedBy
    })
  };
}

function postgresConnectionUrl(
  endpoint: string,
  database: string | undefined,
  credential: PostgresProjectCredential | null
): string {
  const normalized = /^postgres(?:ql)?:\/\//i.test(endpoint) ? endpoint : `postgresql://${endpoint}`;
  const parsed = new URL(normalized);
  if (credential) {
    parsed.username = credential.username;
    parsed.password = credential.password;
  }
  if ((!parsed.pathname || parsed.pathname === "/") && validIdentifier(database)) {
    parsed.pathname = `/${database!.trim()}`;
  }
  return parsed.toString();
}

import { Buffer } from "node:buffer";
import type { DataConnectionStatus } from "#shared/data-connection";
import {
  windchillCredentialsConfigured,
  type WindchillSourceConfig
} from "./windchill_connector_config.js";
import type { WindchillIncrementalCapability } from "./windchill_incremental.js";
import { createDataConnectionSourceFetch } from "../../egress/source_network_fetch.js";

export interface WindchillHealthProbe {
  status: DataConnectionStatus;
  configured: boolean;
  summary: string;
  diagnostics: string[];
  rowCount?: number;
  entitySetAvailability?: WindchillEntitySetAvailability;
  checkedAt?: string;
}

export interface WindchillEntitySetAvailability {
  availableObjectRefs: string[];
  unknownDomains: string[];
  diagnostics: string[];
  incrementalCapabilities?: Record<string, WindchillIncrementalCapability>;
}

function authHeader(config: WindchillSourceConfig): string | undefined {
  if (!config.username || !config.password) return undefined;
  return `Basic ${Buffer.from(`${config.username}:${config.password}`).toString("base64")}`;
}

function healthProbeUrl(config: WindchillSourceConfig, path: string): string {
  return `${config.baseUrl}${path}`;
}

async function fetchHealthPath(
  config: WindchillSourceConfig,
  path: string,
  authorization: string,
  signal: AbortSignal
): Promise<Response> {
  if (!config.networkRoute) throw new Error("Windchill source requires an attached active network egress policy.");
  const sourceFetch = createDataConnectionSourceFetch({
    connectorId: "platform.windchill",
    route: config.networkRoute
  });
  return sourceFetch(healthProbeUrl(config, path), {
    headers: { authorization, accept: "application/json, application/xml;q=0.8, */*;q=0.5" },
    signal
  });
}

async function windchillProbe(
  config: WindchillSourceConfig,
  options: { signal?: AbortSignal } = {}
): Promise<WindchillHealthProbe> {
  if (!config.baseUrl) {
    throw new Error("WINDCHILL_BASE_URL is not configured.");
  }
  const authorization = authHeader(config);
  if (!authorization) {
    throw new Error("WINDCHILL_USERNAME and WINDCHILL_PASSWORD are not configured.");
  }
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) controller.abort(options.signal.reason);
  options.signal?.addEventListener("abort", abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const response = await fetchHealthPath(config, config.healthPath, authorization, controller.signal);
    const diagnostics = [
      `Health path: ${config.healthPath}`,
      `Domains: ${config.domains.join(", ")}`
    ];
    if (!response.ok) {
      throw new Error(`Windchill WRS returned HTTP ${response.status} for canonical health path ${config.healthPath}.`);
    }
    return {
      status: "ready",
      configured: true,
      rowCount: config.domains.length,
      summary: `Connected to ${config.publicEndpoint}; WRS metadata probe succeeded.`,
      diagnostics
    };
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", abortFromCaller);
  }
}

export async function windchillHealth(
  config: WindchillSourceConfig,
  options: { signal?: AbortSignal } = {}
): Promise<WindchillHealthProbe> {
  if (!config.baseUrl) {
    return {
      status: "blocked",
      configured: false,
      rowCount: config.domains.length,
      summary: "Windchill base URL is not configured.",
      diagnostics: ["Set WINDCHILL_BASE_URL plus WINDCHILL_USERNAME and WINDCHILL_PASSWORD to enable the WRS connector."],
      checkedAt: new Date().toISOString()
    };
  }
  if (!windchillCredentialsConfigured(config)) {
    return {
      status: "blocked",
      configured: false,
      rowCount: config.domains.length,
      summary: `Windchill endpoint is configured at ${config.publicEndpoint}, but credentials are missing.`,
      diagnostics: ["Set WINDCHILL_USERNAME and WINDCHILL_PASSWORD before live WRS syncs can run."],
      checkedAt: new Date().toISOString()
    };
  }
  try {
    return { ...await windchillProbe(config, options), checkedAt: new Date().toISOString() };
  } catch (error) {
    return {
      status: "blocked",
      configured: false,
      rowCount: config.domains.length,
      summary: `Windchill WRS endpoint is configured but not reachable: ${config.publicEndpoint}.`,
      diagnostics: [error instanceof Error ? error.message : String(error)],
      checkedAt: new Date().toISOString()
    };
  }
}

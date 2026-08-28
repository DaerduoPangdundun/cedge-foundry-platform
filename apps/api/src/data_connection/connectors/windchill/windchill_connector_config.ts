import { envValue } from "../../../core/runtime/runtime_env.js";
import {
  dataConnectionSourceNetworkRoute,
  type DataConnectionSourceNetworkRoute
} from "../../egress/source_network_route.js";
import { dataConnectionNetworkEgressPolicyById } from "../../egress/network_egress_policy_registry.js";

export {
  WINDCHILL_AGENT_ID,
  WINDCHILL_CAD_SYNC_ID,
  WINDCHILL_CHANGE_SYNC_ID,
  WINDCHILL_CONTENT_SYNC_ID,
  WINDCHILL_DATA_ADMIN_SYNC_ID,
  WINDCHILL_DOCUMENTS_SYNC_ID,
  WINDCHILL_ICON_URL,
  WINDCHILL_ONTOLOGY_DATA_SOURCES,
  WINDCHILL_PARTS_SYNC_ID,
  WINDCHILL_PRINCIPAL_SYNC_ID,
  WINDCHILL_SOURCE_ID,
  WINDCHILL_SYNC_ID,
  WINDCHILL_WEBHOOK_ID
} from "../../catalog/source_type_resource_ids.js";

const DEFAULT_WRS_API_ROOT = "/Windchill/servlet/odata";
const DEFAULT_HEALTH_PATH = "/Windchill/servlet/odata/DataAdmin/Containers?$top=1";
const DEFAULT_TIMEOUT_MS = 2500;
const DEFAULT_PREVIEW_LIMIT = 25;
const DEFAULT_SYNC_PAGE_SIZE = 1_000;
const DEFAULT_SYNC_MAX_ROWS = 1_000_000;
const MAX_SYNC_PAGE_SIZE = 5_000;
const MAX_SYNC_ROWS = 5_000_000;
const DEFAULT_INCREMENTAL_MODIFIED_FIELD = "LastModified";
const MAX_WINDCHILL_DOMAINS = 32;
const DEFAULT_WINDCHILL_DOMAINS = [
  "DataAdmin",
  "DocMgmt",
  "ProdMgmt",
  "ChangeMgmt",
  "CADDocumentMgmt",
  "PrincipalMgmt"
];

export interface WindchillSourceConfig {
  baseUrl?: string;
  publicEndpoint?: string;
  apiRoot: string;
  healthPath: string;
  username?: string;
  password?: string;
  timeoutMs: number;
  previewLimit: number;
  syncPageSize: number;
  syncMaxRows: number;
  incrementalModifiedField: string;
  incrementalKeyField?: string;
  domains: string[];
  projectIds: string[];
  networkRoute?: DataConnectionSourceNetworkRoute | null;
}

function positiveNumber(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function boundedPositiveInteger(value: string | undefined, fallback: number, maximum: number): number {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0
    ? Math.min(parsed, maximum)
    : fallback;
}

function positiveSecondsAsMilliseconds(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed * 1000 : fallback;
}

function normalizeBaseUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value.trim().replace(/\/$/, "");
}

function normalizePath(value: string | undefined, fallback: string): string {
  const path = value?.trim() || fallback;
  return path.startsWith("/") ? path : `/${path}`;
}

export function windchillCredentialsConfigured(config: WindchillSourceConfig): boolean {
  return Boolean(config.username && config.password);
}

export function windchillSourceConfig(): WindchillSourceConfig {
  const baseUrl = normalizeBaseUrl(envValue(
    "PLATFORM_WINDCHILL_SOURCE_BASE_URL",
    "PLATFORM_WINDCHILL_BASE_URL",
    "WINDCHILL_BASE_URL",
    "WINDCHILL_URL"
  ));
  const apiRoot = normalizePath(
    envValue("PLATFORM_WINDCHILL_WRS_API_ROOT", "WINDCHILL_WRS_API_ROOT"),
    DEFAULT_WRS_API_ROOT
  );
  const domains = windchillDomains(envValue("PLATFORM_WINDCHILL_WRS_DOMAINS", "WINDCHILL_WRS_DOMAINS"));
  const projectIds = (envValue("PLATFORM_WINDCHILL_PROJECT_IDS", "WINDCHILL_PROJECT_IDS")
    ?.split(",")
    .map((projectId) => projectId.trim())
    .filter(Boolean)
  ) ?? [];
  const policy = dataConnectionNetworkEgressPolicyById(envValue("PLATFORM_WINDCHILL_SOURCE_EGRESS_POLICY_ID"));
  return {
    baseUrl,
    publicEndpoint: baseUrl ? `${baseUrl}${apiRoot}` : undefined,
    apiRoot,
    healthPath: normalizePath(
      envValue("PLATFORM_WINDCHILL_WRS_HEALTH_PATH", "WINDCHILL_WRS_HEALTH_PATH"),
      DEFAULT_HEALTH_PATH
    ),
    username: envValue("PLATFORM_WINDCHILL_SOURCE_USERNAME", "PLATFORM_WINDCHILL_USERNAME", "WINDCHILL_USERNAME"),
    password: envValue("PLATFORM_WINDCHILL_SOURCE_PASSWORD", "PLATFORM_WINDCHILL_PASSWORD", "WINDCHILL_PASSWORD"),
    timeoutMs: positiveNumber(
      envValue("PLATFORM_WINDCHILL_SOURCE_TIMEOUT_MS", "WINDCHILL_TIMEOUT_MS"),
      positiveSecondsAsMilliseconds(
        envValue("PLATFORM_WINDCHILL_TIMEOUT", "WINDCHILL_TIMEOUT"),
        DEFAULT_TIMEOUT_MS
      )
    ),
    previewLimit: boundedPositiveInteger(
      envValue("PLATFORM_WINDCHILL_SOURCE_PREVIEW_LIMIT", "PLATFORM_WINDCHILL_SOURCE_PREVIEW_LIMIT"),
      DEFAULT_PREVIEW_LIMIT,
      200
    ),
    syncPageSize: boundedPositiveInteger(
      envValue("PLATFORM_WINDCHILL_SOURCE_SYNC_PAGE_SIZE", "WINDCHILL_SYNC_PAGE_SIZE"),
      DEFAULT_SYNC_PAGE_SIZE,
      MAX_SYNC_PAGE_SIZE
    ),
    syncMaxRows: boundedPositiveInteger(
      envValue("PLATFORM_WINDCHILL_SOURCE_SYNC_MAX_ROWS", "WINDCHILL_SYNC_MAX_ROWS"),
      DEFAULT_SYNC_MAX_ROWS,
      MAX_SYNC_ROWS
    ),
    incrementalModifiedField: envValue(
      "PLATFORM_WINDCHILL_SOURCE_INCREMENTAL_MODIFIED_FIELD",
      "WINDCHILL_INCREMENTAL_MODIFIED_FIELD"
    )?.trim() || DEFAULT_INCREMENTAL_MODIFIED_FIELD,
    incrementalKeyField: envValue(
      "PLATFORM_WINDCHILL_SOURCE_INCREMENTAL_KEY_FIELD",
      "WINDCHILL_INCREMENTAL_KEY_FIELD"
    )?.trim() || undefined,
    domains,
    projectIds,
    networkRoute: dataConnectionSourceNetworkRoute({
      sourceId: "source-windchill-wrs-core",
      url: baseUrl,
      policy,
      allowedProtocols: ["http", "https"],
      attachedBy: "runtime_environment"
    })
  };
}

function windchillDomains(value: string | undefined): string[] {
  const domains = value === undefined
    ? [...DEFAULT_WINDCHILL_DOMAINS]
    : value.split(",").map((domain) => domain.trim()).filter(Boolean);
  if (!domains.length || domains.length > MAX_WINDCHILL_DOMAINS) {
    throw new Error(`Windchill WRS domains must contain between 1 and ${MAX_WINDCHILL_DOMAINS} entries`);
  }
  if (domains.some((domain) => !/^[A-Za-z][A-Za-z0-9_.-]{0,99}$/u.test(domain))) {
    throw new Error("Windchill WRS domains must contain valid WRS domain identifiers");
  }
  if (new Set(domains).size !== domains.length) {
    throw new Error("Windchill WRS domains must not contain duplicates");
  }
  return domains;
}

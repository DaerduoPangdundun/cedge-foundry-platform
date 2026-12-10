import type { PlatformObjectBlobStoreConfig } from "../persistence/platform_storage.js";
import { parseSupervisionAdditionalProjectIds } from "../../platform/agent-supervision/platform_agent_supervision.js";

// This module is evaluated directly by the tsx test/runtime loader. Import the
// package runtime export instead of the local `#shared` type-condition alias,
// which resolves to a declaration file under that loader.
import { DEFAULT_OPERATIONAL_APPLICATION_SCENE_READ_POLICY } from "@foundry-platform/shared/applications";

export const REAL_WRITE_ENV_FLAG = "PLATFORM_ENABLE_REAL_WRITES";
export const REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG = "PLATFORM_REQUIRE_SAVED_OBJECT_SET_TARGETS";
export const REQUIRE_WORKSHOP_PUBLISH_APPROVAL_ENV_FLAG = "PLATFORM_REQUIRE_WORKSHOP_PUBLISH_APPROVAL";
export const REQUIRE_FOUNDRY_CONFIG_APPROVAL_POLICY_ENV_FLAG = "PLATFORM_REQUIRE_FOUNDRY_CONFIG_APPROVAL_POLICY";
export const FOUNDRY_CONFIG_APPROVAL_TTL_SECONDS_ENV_FLAG = "PLATFORM_FOUNDRY_CONFIG_APPROVAL_TTL_SECONDS";
export const FOUNDRY_CONFIG_SOURCE_RUNTIME_ID_ENV_FLAG = "PLATFORM_FOUNDRY_CONFIG_SOURCE_RUNTIME_ID";
export const FOUNDRY_CONFIG_TARGET_RUNTIME_ID_ENV_FLAG = "PLATFORM_FOUNDRY_CONFIG_TARGET_RUNTIME_ID";
export const FOUNDRY_CONFIG_ENVIRONMENT_ENV_FLAG = "PLATFORM_FOUNDRY_CONFIG_ENVIRONMENT";
export const FOUNDRY_RUNTIME_ID_ENV_FLAG = "PLATFORM_FOUNDRY_RUNTIME_ID";
export const PLATFORM_IDENTITY_MODE_ENV_FLAG = "PLATFORM_IDENTITY_MODE";
export const PLATFORM_IDENTITY_SESSION_SECRET_ENV_FLAG = "PLATFORM_IDENTITY_SESSION_SECRET";
export const PLATFORM_SECRET_MASTER_KEY_ENV_FLAG = "PLATFORM_SECRET_MASTER_KEY";
export const PLATFORM_SECRET_PREVIOUS_MASTER_KEYS_ENV_FLAG = "PLATFORM_SECRET_PREVIOUS_MASTER_KEYS";
export const PLATFORM_PUBLIC_ORIGIN_ENV_FLAG = "PLATFORM_PUBLIC_ORIGIN";
export const PLATFORM_SUPPORT_ORGANIZATION_ID_ENV_FLAG = "PLATFORM_SUPPORT_ORGANIZATION_ID";
export const PLATFORM_SUPPORT_SPACE_ID_ENV_FLAG = "PLATFORM_SUPPORT_SPACE_ID";
export const PLATFORM_IDENTITY_SESSION_ISSUER_ENV_FLAG = "PLATFORM_IDENTITY_SESSION_ISSUER";
export const PLATFORM_IDENTITY_SESSION_AUDIENCE_ENV_FLAG = "PLATFORM_IDENTITY_SESSION_AUDIENCE";
export const PLATFORM_AUTH_DEV_ADMIN_USERNAME_ENV_FLAG = "PLATFORM_AUTH_DEV_ADMIN_USERNAME";
export const PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME_ENV_FLAG = "PLATFORM_AUTH_DEV_ADMIN_DISPLAY_NAME";
export const PLATFORM_AUTH_DEV_ADMIN_EMAIL_ENV_FLAG = "PLATFORM_AUTH_DEV_ADMIN_EMAIL";
export const PLATFORM_AUTH_DEV_ADMIN_PASSWORD_ENV_FLAG = "PLATFORM_AUTH_DEV_ADMIN_PASSWORD";
export const PLATFORM_AUTH_DEV_ADMIN_BYPASS_ENV_FLAG = "PLATFORM_AUTH_DEV_ADMIN_BYPASS";
export const PLATFORM_AUTH_SESSION_TTL_HOURS_ENV_FLAG = "PLATFORM_AUTH_SESSION_TTL_HOURS";
export const PLATFORM_AUTH_NATIVE_ACCESS_TTL_MINUTES_ENV_FLAG = "PLATFORM_AUTH_NATIVE_ACCESS_TTL_MINUTES";
export const PLATFORM_AUTH_NATIVE_REFRESH_TTL_DAYS_ENV_FLAG = "PLATFORM_AUTH_NATIVE_REFRESH_TTL_DAYS";
export const PLATFORM_AUTH_NATIVE_REDIRECT_URIS_ENV_FLAG = "PLATFORM_AUTH_NATIVE_REDIRECT_URIS";
export const PLATFORM_MOBILE_WORKSPACE_PROVISIONING_ENABLED_ENV_FLAG = "PLATFORM_MOBILE_WORKSPACE_PROVISIONING_ENABLED";
export const PLATFORM_MOBILE_WORKSPACE_PROVISIONING_APP_ID_ENV_FLAG = "PLATFORM_MOBILE_WORKSPACE_PROVISIONING_APP_ID";
export const PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PRODUCT_ID_ENV_FLAG = "PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PRODUCT_ID";
export const PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PRODUCT_VERSION_ENV_FLAG = "PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PRODUCT_VERSION";
export const PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PROJECT_NAME_ENV_FLAG = "PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PROJECT_NAME";
export const PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PROJECT_PORTFOLIO_ENV_FLAG = "PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PROJECT_PORTFOLIO";
export const PLATFORM_MOBILE_WORKSPACE_PROVISIONING_REQUIRE_INSTALLATION_REVIEW_ENV_FLAG = "PLATFORM_MOBILE_WORKSPACE_PROVISIONING_REQUIRE_INSTALLATION_REVIEW";
export const PLATFORM_AUTH_COOKIE_SECURE_ENV_FLAG = "PLATFORM_AUTH_COOKIE_SECURE";
export const PLATFORM_AUTH_TRUSTED_PROXY_CIDRS_ENV_FLAG = "PLATFORM_AUTH_TRUSTED_PROXY_CIDRS";
export const PLATFORM_PROJECTION_SCHEDULER_ENABLED_ENV_FLAG = "PLATFORM_PROJECTION_SCHEDULER_ENABLED";
export const PLATFORM_PROJECTION_SCHEDULER_INTERVAL_MS_ENV_FLAG = "PLATFORM_PROJECTION_SCHEDULER_INTERVAL_MS";
export const PLATFORM_PROJECTION_SCHEDULER_MAX_BATCHES_ENV_FLAG = "PLATFORM_PROJECTION_SCHEDULER_MAX_BATCHES_PER_WORKER";
export const PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_ENABLED_ENV_FLAG = "PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_ENABLED";
export const PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS_ENV_FLAG = "PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS";
export const PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_ENABLED_ENV_FLAG = "PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_ENABLED";
export const PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_INTERVAL_MS_ENV_FLAG = "PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_INTERVAL_MS";
export const PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_LIMIT_ENV_FLAG = "PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_LIMIT";
export const PLATFORM_LOGIC_MONITOR_SCHEDULER_ENABLED_ENV_FLAG = "PLATFORM_LOGIC_MONITOR_SCHEDULER_ENABLED";
export const PLATFORM_LOGIC_MONITOR_SCHEDULER_INTERVAL_MS_ENV_FLAG = "PLATFORM_LOGIC_MONITOR_SCHEDULER_INTERVAL_MS";
export const PLATFORM_LOGIC_MONITOR_SCHEDULER_LIMIT_ENV_FLAG = "PLATFORM_LOGIC_MONITOR_SCHEDULER_LIMIT";
export const PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_ENABLED_ENV_FLAG = "PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_ENABLED";
export const PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_INTERVAL_MS_ENV_FLAG = "PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_INTERVAL_MS";
export const PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_LIMIT_ENV_FLAG = "PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_LIMIT";
export const PLATFORM_MARKETPLACE_RECONCILIATION_SCHEDULER_ENABLED_ENV_FLAG = "PLATFORM_MARKETPLACE_RECONCILIATION_SCHEDULER_ENABLED";
export const PLATFORM_MARKETPLACE_RECONCILIATION_SCHEDULER_INTERVAL_MS_ENV_FLAG = "PLATFORM_MARKETPLACE_RECONCILIATION_SCHEDULER_INTERVAL_MS";
export const PLATFORM_MARKETPLACE_RECONCILIATION_SCHEDULER_LIMIT_ENV_FLAG = "PLATFORM_MARKETPLACE_RECONCILIATION_SCHEDULER_LIMIT";
export const PLATFORM_AGENT_JOB_SCHEDULER_ENABLED_ENV_FLAG = "PLATFORM_AGENT_JOB_SCHEDULER_ENABLED";
export const PLATFORM_AGENT_JOB_SCHEDULER_INTERVAL_MS_ENV_FLAG = "PLATFORM_AGENT_JOB_SCHEDULER_INTERVAL_MS";
export const PLATFORM_AGENT_JOB_SCHEDULER_MAX_JOBS_ENV_FLAG = "PLATFORM_AGENT_JOB_SCHEDULER_MAX_JOBS_PER_TICK";
export const PLATFORM_AGENT_JOB_SCHEDULER_LEASE_MS_ENV_FLAG = "PLATFORM_AGENT_JOB_SCHEDULER_LEASE_MS";
export const PLATFORM_AGENT_JOB_SCHEDULER_CONCURRENCY_ENV_FLAG = "PLATFORM_AGENT_JOB_SCHEDULER_CONCURRENCY";
export const PLATFORM_NOTEPAD_AI_JOB_SCHEDULER_ENABLED_ENV_FLAG = "PLATFORM_NOTEPAD_AI_JOB_SCHEDULER_ENABLED";
export const PLATFORM_NOTEPAD_AI_JOB_SCHEDULER_INTERVAL_MS_ENV_FLAG = "PLATFORM_NOTEPAD_AI_JOB_SCHEDULER_INTERVAL_MS";
export const PLATFORM_NOTEPAD_AI_JOB_SCHEDULER_LEASE_MS_ENV_FLAG = "PLATFORM_NOTEPAD_AI_JOB_SCHEDULER_LEASE_MS";
export const PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_ENABLED_ENV_FLAG = "PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_ENABLED";
export const PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_INTERVAL_MS_ENV_FLAG = "PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_INTERVAL_MS";
export const PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_LIMIT_ENV_FLAG = "PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_LIMIT";
export const PLATFORM_PIPELINE_EVENT_REPLAY_GOVERNANCE_SCHEDULER_ENABLED_ENV_FLAG = "PLATFORM_PIPELINE_EVENT_REPLAY_GOVERNANCE_SCHEDULER_ENABLED";
export const PLATFORM_PIPELINE_EVENT_REPLAY_GOVERNANCE_SCHEDULER_INTERVAL_MS_ENV_FLAG = "PLATFORM_PIPELINE_EVENT_REPLAY_GOVERNANCE_SCHEDULER_INTERVAL_MS";
export const PLATFORM_PIPELINE_BUILD_SCHEDULER_ENABLED_ENV_FLAG = "PLATFORM_PIPELINE_BUILD_SCHEDULER_ENABLED";
export const PLATFORM_PIPELINE_BUILD_SCHEDULER_INTERVAL_MS_ENV_FLAG = "PLATFORM_PIPELINE_BUILD_SCHEDULER_INTERVAL_MS";
export const PLATFORM_PIPELINE_BUILD_SCHEDULER_LIMIT_ENV_FLAG = "PLATFORM_PIPELINE_BUILD_SCHEDULER_LIMIT";
export const PLATFORM_AGENT_LITE_ACCESS_SECRET_ENV_FLAG = "PLATFORM_AGENT_LITE_ACCESS_SECRET";
export const PLATFORM_AGENT_LITE_RUNS_PER_MINUTE_ENV_FLAG = "PLATFORM_AGENT_LITE_RUNS_PER_MINUTE";
export const PLATFORM_AGENT_LITE_VISITOR_RUNS_PER_MINUTE_ENV_FLAG = "PLATFORM_AGENT_LITE_VISITOR_RUNS_PER_MINUTE";
export const PLATFORM_AGENT_PROGRESS_REDIS_PUBSUB_ENABLED_ENV_FLAG = "PLATFORM_AGENT_PROGRESS_REDIS_PUBSUB_ENABLED";
export const PLATFORM_OPERATIONAL_APP_REFRESH_INTERVAL_MS_ENV_FLAG = "PLATFORM_OPERATIONAL_APP_REFRESH_INTERVAL_MS";
export const PLATFORM_OPERATIONAL_APP_SCENE_PAGE_SIZE_ENV_FLAG = "PLATFORM_OPERATIONAL_APP_SCENE_PAGE_SIZE";
export const PLATFORM_OPERATIONAL_APP_SCENE_MAX_OBJECTS_ENV_FLAG = "PLATFORM_OPERATIONAL_APP_SCENE_MAX_OBJECTS";
export const PLATFORM_OPERATIONAL_APP_SCENE_MAX_PAGES_ENV_FLAG = "PLATFORM_OPERATIONAL_APP_SCENE_MAX_PAGES";
export const PLATFORM_BLOB_BACKEND_ENV_FLAG = "PLATFORM_BLOB_BACKEND";
export const PLATFORM_BLOB_S3_BUCKET_ENV_FLAG = "PLATFORM_BLOB_S3_BUCKET";
export const PLATFORM_BLOB_S3_ENDPOINT_ENV_FLAG = "PLATFORM_BLOB_S3_ENDPOINT";
export const PLATFORM_BLOB_S3_REGION_ENV_FLAG = "PLATFORM_BLOB_S3_REGION";
export const PLATFORM_BLOB_S3_PREFIX_ENV_FLAG = "PLATFORM_BLOB_S3_PREFIX";
export const PLATFORM_BLOB_S3_ACCESS_KEY_ID_ENV_FLAG = "PLATFORM_BLOB_S3_ACCESS_KEY_ID";
export const PLATFORM_BLOB_S3_SECRET_ACCESS_KEY_ENV_FLAG = "PLATFORM_BLOB_S3_SECRET_ACCESS_KEY";
export const PLATFORM_BLOB_S3_FORCE_PATH_STYLE_ENV_FLAG = "PLATFORM_BLOB_S3_FORCE_PATH_STYLE";
export const PLATFORM_BLOB_S3_CONNECTION_TIMEOUT_MS_ENV_FLAG = "PLATFORM_BLOB_S3_CONNECTION_TIMEOUT_MS";
export const PLATFORM_BLOB_S3_REQUEST_TIMEOUT_MS_ENV_FLAG = "PLATFORM_BLOB_S3_REQUEST_TIMEOUT_MS";
export const PLATFORM_BLOB_S3_SOCKET_TIMEOUT_MS_ENV_FLAG = "PLATFORM_BLOB_S3_SOCKET_TIMEOUT_MS";
export const PLATFORM_BLOB_S3_MAX_ATTEMPTS_ENV_FLAG = "PLATFORM_BLOB_S3_MAX_ATTEMPTS";
export const PLATFORM_BLOB_S3_MAX_SOCKETS_ENV_FLAG = "PLATFORM_BLOB_S3_MAX_SOCKETS";
export const PLATFORM_BLOB_OSS_BUCKET_ENV_FLAG = "PLATFORM_BLOB_OSS_BUCKET";
export const PLATFORM_BLOB_OSS_ENDPOINT_ENV_FLAG = "PLATFORM_BLOB_OSS_ENDPOINT";
export const PLATFORM_BLOB_OSS_REGION_ENV_FLAG = "PLATFORM_BLOB_OSS_REGION";
export const PLATFORM_BLOB_OSS_PREFIX_ENV_FLAG = "PLATFORM_BLOB_OSS_PREFIX";
export const PLATFORM_BLOB_OSS_ACCESS_KEY_ID_ENV_FLAG = "PLATFORM_BLOB_OSS_ACCESS_KEY_ID";
export const PLATFORM_BLOB_OSS_SECRET_ACCESS_KEY_ENV_FLAG = "PLATFORM_BLOB_OSS_SECRET_ACCESS_KEY";
export const PLATFORM_BLOB_OSS_FORCE_PATH_STYLE_ENV_FLAG = "PLATFORM_BLOB_OSS_FORCE_PATH_STYLE";
export const PLATFORM_BLOB_OSS_CONNECTION_TIMEOUT_MS_ENV_FLAG = "PLATFORM_BLOB_OSS_CONNECTION_TIMEOUT_MS";
export const PLATFORM_BLOB_OSS_REQUEST_TIMEOUT_MS_ENV_FLAG = "PLATFORM_BLOB_OSS_REQUEST_TIMEOUT_MS";
export const PLATFORM_BLOB_OSS_SOCKET_TIMEOUT_MS_ENV_FLAG = "PLATFORM_BLOB_OSS_SOCKET_TIMEOUT_MS";
export const PLATFORM_BLOB_OSS_MAX_ATTEMPTS_ENV_FLAG = "PLATFORM_BLOB_OSS_MAX_ATTEMPTS";
export const PLATFORM_BLOB_OSS_MAX_SOCKETS_ENV_FLAG = "PLATFORM_BLOB_OSS_MAX_SOCKETS";
const DEFAULT_FOUNDRY_CONFIG_APPROVAL_TTL_SECONDS = 24 * 60 * 60;

export type PlatformRuntimeBlobBackend = "local-fs" | "s3" | "oss";

export type SavedObjectSetTargetPolicySource = "explicit_env" | "real_writes" | "required_default" | "proposal_only";

export interface SavedObjectSetTargetPolicy {
  requireSavedObjectSet: boolean;
  source: SavedObjectSetTargetPolicySource;
  realWritesEnabled: boolean;
  configuredValue?: boolean;
  envFlag: typeof REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG;
}

export function applyRuntimeEnvAliases(): void {
  return;
}

export function envValue(primary: string, ...additionalNames: string[]): string | undefined {
  const names = [primary, ...additionalNames];
  for (const name of names) {
    const value = process.env[name];
    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }
  return undefined;
}

export function platformMobileWorkspaceProvisioningConfig(): {
  enabled: boolean;
  appId: string;
  productId: string;
  version: string;
  projectName: string;
  projectPortfolio: string;
  projectDescription: string;
  projectTags: string[];
  requireInstallationReview: boolean;
} | undefined {
  const appId = envValue(PLATFORM_MOBILE_WORKSPACE_PROVISIONING_APP_ID_ENV_FLAG);
  const productId = envValue(PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PRODUCT_ID_ENV_FLAG);
  const version = envValue(PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PRODUCT_VERSION_ENV_FLAG);
  if (!appId || !productId || !version) return undefined;
  return {
    enabled: envFlag(PLATFORM_MOBILE_WORKSPACE_PROVISIONING_ENABLED_ENV_FLAG),
    appId: appId.trim(),
    productId: productId.trim(),
    version: version.trim(),
    projectName: envValue(PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PROJECT_NAME_ENV_FLAG)?.trim()
      ?? "Mobile Workspace",
    projectPortfolio: envValue(PLATFORM_MOBILE_WORKSPACE_PROVISIONING_PROJECT_PORTFOLIO_ENV_FLAG)?.trim()
      ?? "Mobile Operations",
    projectDescription: "App-entitled workspace provisioned from a governed Marketplace product.",
    projectTags: ["mobile", "marketplace", "auto-provisioned"],
    requireInstallationReview: envValue(
      PLATFORM_MOBILE_WORKSPACE_PROVISIONING_REQUIRE_INSTALLATION_REVIEW_ENV_FLAG
    )?.toLowerCase() !== "false"
  };
}

export function envFlag(primary: string, ...additionalNames: string[]): boolean {
  return envValue(primary, ...additionalNames)?.toLowerCase() === "true";
}

function envNumber(primary: string, ...additionalNames: string[]): number | undefined {
  const parsed = Number(envValue(primary, ...additionalNames));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function optionalPositiveIntegerEnv(primary: string): number | undefined {
  const raw = envValue(primary);
  if (raw === undefined) return undefined;
  if (!/^\d+$/u.test(raw.trim())) {
    throw new Error(`${primary} must be a positive integer.`);
  }
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${primary} must be a positive safe integer.`);
  }
  return parsed;
}

export function platformApiPort(defaultPort = 8790): number {
  const parsed = Number(envValue("PLATFORM_API_PORT"));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultPort;
}

export function platformApiHost(defaultHost = "127.0.0.1"): string {
  return envValue("PLATFORM_API_HOST") ?? defaultHost;
}

export function platformCorsAllowOrigins(): string | undefined {
  return envValue("PLATFORM_CORS_ALLOW_ORIGINS");
}

export function platformSupportTenantScope(): {
  organizationId: string;
  spaceId: string;
} | undefined {
  const organizationId = envValue(PLATFORM_SUPPORT_ORGANIZATION_ID_ENV_FLAG)?.trim();
  const spaceId = envValue(PLATFORM_SUPPORT_SPACE_ID_ENV_FLAG)?.trim();
  return organizationId && spaceId ? { organizationId, spaceId } : undefined;
}

export function platformPresetId(): string | undefined {
  return envValue("PLATFORM_PRESET_ID", "PLATFORM_PRESET");
}

export function foundryRuntimeId(defaultRuntimeId = "foundry-platform"): string {
  const runtimeId = envValue(FOUNDRY_RUNTIME_ID_ENV_FLAG) ?? defaultRuntimeId;
  if (!/^[A-Za-z0-9_.-]+$/.test(runtimeId)) {
    throw new Error(`${FOUNDRY_RUNTIME_ID_ENV_FLAG} must contain only letters, numbers, dots, underscores, or hyphens.`);
  }
  return runtimeId;
}

export function approvalSecret(): string {
  return envValue("PLATFORM_APPROVAL_SECRET") ?? "";
}

export function approvalGateConfigured(): boolean {
  return Boolean(approvalSecret());
}

export function workshopPublishApprovalRequired(): boolean {
  return envFlag(REQUIRE_WORKSHOP_PUBLISH_APPROVAL_ENV_FLAG) || approvalGateConfigured();
}

export function promotionSigningSecret(): string {
  return envValue(
    "PLATFORM_PROMOTION_SIGNING_SECRET",
    "PLATFORM_APPROVAL_SECRET"
  ) ?? "";
}

export function realWritesEnabled(): boolean {
  return envFlag(REAL_WRITE_ENV_FLAG);
}

export function savedObjectSetTargetPolicy(): SavedObjectSetTargetPolicy {
  const realWrites = realWritesEnabled();
  const configured = envValue(REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG);
  const configuredValue = configured ? configured.trim().toLowerCase() === "true" : undefined;
  if (configuredValue === true) {
    return {
      requireSavedObjectSet: true,
      source: "explicit_env",
      realWritesEnabled: realWrites,
      configuredValue,
      envFlag: REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG
    };
  }
  if (realWrites) {
    return {
      requireSavedObjectSet: true,
      source: "real_writes",
      realWritesEnabled: true,
      configuredValue,
      envFlag: REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG
    };
  }
  if (configuredValue === false) {
    return {
      requireSavedObjectSet: false,
      source: "explicit_env",
      realWritesEnabled: false,
      configuredValue,
      envFlag: REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG
    };
  }
  return {
    requireSavedObjectSet: true,
    source: "required_default",
    realWritesEnabled: false,
    envFlag: REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG
  };
}

export function savedObjectSetTargetsRequired(): boolean {
  return savedObjectSetTargetPolicy().requireSavedObjectSet;
}

export function platformProjectionSchedulerConfig(): {
  enabled: boolean;
  intervalMs: number;
  maxBatchesPerWorker: number;
} {
  return {
    enabled: envFlag(PLATFORM_PROJECTION_SCHEDULER_ENABLED_ENV_FLAG),
    intervalMs: envNumber(PLATFORM_PROJECTION_SCHEDULER_INTERVAL_MS_ENV_FLAG) ?? 5000,
    maxBatchesPerWorker: envNumber(PLATFORM_PROJECTION_SCHEDULER_MAX_BATCHES_ENV_FLAG) ?? 10
  };
}

export function platformMaterializationWorkerSchedulerConfig(): {
  enabled: boolean;
  intervalMs: number;
} {
  const configured = envValue(PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_ENABLED_ENV_FLAG);
  return {
    // Durable materialization jobs are part of the core projection contract.
    // They may be disabled only by an explicit deployment decision.
    enabled: configured?.trim().toLowerCase() !== "false",
    intervalMs: envNumber(PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS_ENV_FLAG) ?? 5000
  };
}

export function platformDataConnectionSyncSchedulerConfig(): {
  enabled: boolean;
  intervalMs: number;
  limit: number;
} {
  const configured = envValue(PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_ENABLED_ENV_FLAG);
  return {
    // Persisted schedules are an explicit operator opt-in. The runtime drain is
    // active by default so an accepted schedule is not a durable no-op.
    enabled: configured?.trim().toLowerCase() !== "false",
    intervalMs: envNumber(PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_INTERVAL_MS_ENV_FLAG) ?? 60_000,
    limit: envNumber(PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_LIMIT_ENV_FLAG) ?? 10
  };
}

export function platformLogicMonitorSchedulerConfig(): {
  enabled: boolean;
  intervalMs: number;
  limit: number;
} {
  const configured = envValue(PLATFORM_LOGIC_MONITOR_SCHEDULER_ENABLED_ENV_FLAG);
  return {
    // Persisted monitors are active product configuration, so evaluation is
    // automatic unless a deployment explicitly disables the worker.
    enabled: configured?.trim().toLowerCase() !== "false",
    intervalMs: envNumber(PLATFORM_LOGIC_MONITOR_SCHEDULER_INTERVAL_MS_ENV_FLAG) ?? 60_000,
    limit: envNumber(PLATFORM_LOGIC_MONITOR_SCHEDULER_LIMIT_ENV_FLAG) ?? 100
  };
}

export function platformActionAttachmentCleanupSchedulerConfig(): {
  enabled: boolean;
  intervalMs: number;
  limit: number;
} {
  const configured = envValue(PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_ENABLED_ENV_FLAG);
  return {
    // Linked Action attachments are durable product state. Reconciliation is
    // automatic unless an operator explicitly disables this worker.
    enabled: configured?.trim().toLowerCase() !== "false",
    intervalMs: envNumber(PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_INTERVAL_MS_ENV_FLAG) ?? 300_000,
    limit: envNumber(PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_LIMIT_ENV_FLAG) ?? 100
  };
}

export function platformMarketplaceReconciliationSchedulerConfig(): {
  enabled: boolean;
  intervalMs: number;
  limit: number;
} {
  const configured = envValue(PLATFORM_MARKETPLACE_RECONCILIATION_SCHEDULER_ENABLED_ENV_FLAG);
  return {
    // Awaiting-review installations are durable workflow state. Reconciliation
    // is automatic unless an operator explicitly disables this worker.
    enabled: configured?.trim().toLowerCase() !== "false",
    intervalMs: envNumber(PLATFORM_MARKETPLACE_RECONCILIATION_SCHEDULER_INTERVAL_MS_ENV_FLAG) ?? 30_000,
    limit: envNumber(PLATFORM_MARKETPLACE_RECONCILIATION_SCHEDULER_LIMIT_ENV_FLAG) ?? 50
  };
}

export function platformAgentJobSchedulerConfig(): {
  enabled: boolean;
  projectId?: string;
  intervalMs: number;
  maxJobsPerTick: number;
  leaseMs: number;
  maxConcurrency: number;
} {
  return {
    enabled: envFlag(PLATFORM_AGENT_JOB_SCHEDULER_ENABLED_ENV_FLAG),
    ...(process.env.PLATFORM_AGENT_JOB_SCHEDULER_PROJECT_ID?.trim()
      ? { projectId: process.env.PLATFORM_AGENT_JOB_SCHEDULER_PROJECT_ID.trim() }
      : {}),
    intervalMs: envNumber(PLATFORM_AGENT_JOB_SCHEDULER_INTERVAL_MS_ENV_FLAG) ?? 5000,
    maxJobsPerTick: envNumber(PLATFORM_AGENT_JOB_SCHEDULER_MAX_JOBS_ENV_FLAG) ?? 5,
    leaseMs: envNumber(PLATFORM_AGENT_JOB_SCHEDULER_LEASE_MS_ENV_FLAG) ?? 30000,
    maxConcurrency: envNumber(PLATFORM_AGENT_JOB_SCHEDULER_CONCURRENCY_ENV_FLAG) ?? 1
  };
}

export function platformAgentSessionCleanupSchedulerConfig(): {
  enabled: boolean;
  intervalMs: number;
  limit: number;
} {
  return {
    enabled: envFlag(PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_ENABLED_ENV_FLAG),
    intervalMs: envNumber(PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_INTERVAL_MS_ENV_FLAG) ?? 60000,
    limit: envNumber(PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_LIMIT_ENV_FLAG) ?? 100
  };
}

export function platformPipelineEventReplayGovernanceSchedulerConfig(): {
  enabled: boolean;
  intervalMs: number;
} {
  return {
    enabled: envFlag(PLATFORM_PIPELINE_EVENT_REPLAY_GOVERNANCE_SCHEDULER_ENABLED_ENV_FLAG),
    intervalMs: envNumber(PLATFORM_PIPELINE_EVENT_REPLAY_GOVERNANCE_SCHEDULER_INTERVAL_MS_ENV_FLAG) ?? 300000
  };
}

export function platformPipelineBuildSchedulerConfig(): {
  enabled: boolean;
  intervalMs: number;
  limit: number;
} {
  const configured = envValue(PLATFORM_PIPELINE_BUILD_SCHEDULER_ENABLED_ENV_FLAG);
  return {
    // Accepted Pipeline Builder schedules are active product configuration.
    // Operators may explicitly disable execution for maintenance windows.
    enabled: configured?.trim().toLowerCase() !== "false",
    intervalMs: envNumber(PLATFORM_PIPELINE_BUILD_SCHEDULER_INTERVAL_MS_ENV_FLAG) ?? 60_000,
    limit: envNumber(PLATFORM_PIPELINE_BUILD_SCHEDULER_LIMIT_ENV_FLAG) ?? 20
  };
}

export function platformNotepadAiJobSchedulerConfig(): {
  enabled: boolean;
  intervalMs: number;
  leaseMs: number;
} {
  return {
    enabled: envFlag(PLATFORM_NOTEPAD_AI_JOB_SCHEDULER_ENABLED_ENV_FLAG),
    intervalMs: envNumber(PLATFORM_NOTEPAD_AI_JOB_SCHEDULER_INTERVAL_MS_ENV_FLAG) ?? 5000,
    leaseMs: envNumber(PLATFORM_NOTEPAD_AI_JOB_SCHEDULER_LEASE_MS_ENV_FLAG) ?? 60000
  };
}

export function platformAgentProgressPubSubConfig(): {
  enabled: boolean;
  redisRequired: boolean;
  envFlag: typeof PLATFORM_AGENT_PROGRESS_REDIS_PUBSUB_ENABLED_ENV_FLAG;
} {
  const requested = envFlag(PLATFORM_AGENT_PROGRESS_REDIS_PUBSUB_ENABLED_ENV_FLAG);
  return {
    enabled: requested && Boolean(envValue("PLATFORM_REDIS_URL", "FOUNDRY_REDIS_URL")),
    redisRequired: requested,
    envFlag: PLATFORM_AGENT_PROGRESS_REDIS_PUBSUB_ENABLED_ENV_FLAG
  };
}

export function platformOperationalApplicationRefreshConfig(): {
  intervalMs: number;
  pauseWhenHidden: true;
} {
  const configured = envNumber(PLATFORM_OPERATIONAL_APP_REFRESH_INTERVAL_MS_ENV_FLAG) ?? 30000;
  return {
    intervalMs: Math.max(5000, Math.min(Math.floor(configured), 300000)),
    pauseWhenHidden: true
  };
}

export function platformOperationalApplicationSceneReadConfig(): {
  mode: "bounded_cursor_pages";
  pageSize: number;
  maxObjects: number;
  maxPages: number;
} {
  const pageSize = Math.max(1, Math.min(Math.floor(
    envNumber(PLATFORM_OPERATIONAL_APP_SCENE_PAGE_SIZE_ENV_FLAG) ?? DEFAULT_OPERATIONAL_APPLICATION_SCENE_READ_POLICY.pageSize
  ), 100));
  const maxObjects = Math.max(pageSize, Math.min(Math.floor(
    envNumber(PLATFORM_OPERATIONAL_APP_SCENE_MAX_OBJECTS_ENV_FLAG) ?? DEFAULT_OPERATIONAL_APPLICATION_SCENE_READ_POLICY.maxObjects
  ), 10_000));
  const maxPages = Math.max(1, Math.min(Math.floor(
    envNumber(PLATFORM_OPERATIONAL_APP_SCENE_MAX_PAGES_ENV_FLAG) ?? DEFAULT_OPERATIONAL_APPLICATION_SCENE_READ_POLICY.maxPages
  ), 100));
  return { mode: "bounded_cursor_pages", pageSize, maxObjects, maxPages };
}

export function platformBlobBackendConfig(): PlatformRuntimeBlobBackend {
  const backend = envValue(PLATFORM_BLOB_BACKEND_ENV_FLAG)?.toLowerCase() ?? "local-fs";
  if (backend === "local-fs" || backend === "s3" || backend === "oss") {
    return backend;
  }
  throw new Error(`${PLATFORM_BLOB_BACKEND_ENV_FLAG} must be one of local-fs, s3, or oss.`);
}

export function platformBlobObjectStoreConfig(backend = platformBlobBackendConfig()): PlatformObjectBlobStoreConfig | undefined {
  if (backend === "local-fs") return undefined;
  const prefix = backend === "oss" ? "PLATFORM_BLOB_OSS" : "PLATFORM_BLOB_S3";
  const bucket = envValue(`${prefix}_BUCKET`);
  if (!bucket) return undefined;
  return {
    bucket,
    accessKeyId: envValue(`${prefix}_ACCESS_KEY_ID`),
    connectionTimeoutMs: optionalPositiveIntegerEnv(`${prefix}_CONNECTION_TIMEOUT_MS`),
    endpoint: envValue(`${prefix}_ENDPOINT`),
    forcePathStyle: envFlag(`${prefix}_FORCE_PATH_STYLE`),
    maxAttempts: optionalPositiveIntegerEnv(`${prefix}_MAX_ATTEMPTS`),
    maxSockets: optionalPositiveIntegerEnv(`${prefix}_MAX_SOCKETS`),
    prefix: envValue(`${prefix}_PREFIX`),
    region: envValue(`${prefix}_REGION`),
    requestTimeoutMs: optionalPositiveIntegerEnv(`${prefix}_REQUEST_TIMEOUT_MS`),
    secretAccessKey: envValue(`${prefix}_SECRET_ACCESS_KEY`),
    socketTimeoutMs: optionalPositiveIntegerEnv(`${prefix}_SOCKET_TIMEOUT_MS`)
  };
}

export function foundryConfigApprovalPolicyDefaults(): {
  requireApproval: boolean;
  requireChangeTicket: boolean;
  requireSeparateImporter: boolean;
  requireRuntimeBinding: boolean;
  approvalTtlSeconds?: number;
  sourceRuntimeId?: string;
  targetRuntimeId?: string;
  environment?: string;
} {
  const required = envFlag(
    REQUIRE_FOUNDRY_CONFIG_APPROVAL_POLICY_ENV_FLAG
  );
  return {
    requireApproval: required,
    requireChangeTicket: required,
    requireSeparateImporter: required,
    requireRuntimeBinding: required,
    approvalTtlSeconds: envNumber(
      FOUNDRY_CONFIG_APPROVAL_TTL_SECONDS_ENV_FLAG
    ) ?? (required ? DEFAULT_FOUNDRY_CONFIG_APPROVAL_TTL_SECONDS : undefined),
    sourceRuntimeId: envValue(FOUNDRY_CONFIG_SOURCE_RUNTIME_ID_ENV_FLAG),
    targetRuntimeId: envValue(FOUNDRY_CONFIG_TARGET_RUNTIME_ID_ENV_FLAG),
    environment: envValue(FOUNDRY_CONFIG_ENVIRONMENT_ENV_FLAG)
  };
}

/** Explicit user Goals have their own dispatcher; ordinary queued jobs remain opt-in. */
export function platformAgentSupervisionConfig(): { enabled: boolean; intervalMs: number; additionalProjectIds?: string[] } {
  const configured = process.env.PLATFORM_AGENT_SUPERVISION_ENABLED?.trim().toLowerCase();
  const additionalProjectIds = parseSupervisionAdditionalProjectIds(process.env.PLATFORM_AGENT_SUPERVISION_ADDITIONAL_PROJECT_IDS);
  return {
    enabled: configured === undefined || configured === "" || ["1", "true", "yes", "on"].includes(configured),
    intervalMs: envNumber("PLATFORM_AGENT_SUPERVISION_INTERVAL_MS") ?? 2000,
    ...(additionalProjectIds.length ? { additionalProjectIds } : {})
  };
}

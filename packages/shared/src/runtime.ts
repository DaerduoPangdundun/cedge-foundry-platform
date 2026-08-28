import type { AgentSessionRecord } from "./index.js";
import type {
  BusinessCapability,
  BusinessCapabilityValidationResult
} from "./business_capability.js";
import type {
  HybridSearchResponse,
  SearchResult,
  SearchStorageKernelMetadata,
  SearchResultKind
} from "./evidence.js";
import type {
  PlatformDatasetKernelLineageReadModel
} from "./platform_dataset_kernel.js";
import type {
  PlatformStorageKernelCatalogReadModel,
  PlatformStorageKernelPrimitiveProjectionAudit,
  PlatformStorageKernelReadSurfaceContract,
  PlatformStorageKernelReadSurfaceRuntimeSummary
} from "./platform_storage_kernel.js";
import {
  platformStorageKernelReadSurfaceContract
} from "./platform_storage_kernel.js";
import type { LocalizedText } from "./ontology.js";

export type RuntimeLocalizedText = LocalizedText;

export interface RuntimeNavigationAsset {
  id: string;
  label: RuntimeLocalizedText;
  description?: RuntimeLocalizedText;
  icon: string;
  tone?: string;
  section?: string;
  category?: string;
  order?: number;
}

export interface RuntimeHomeAction {
  id: string;
  title: RuntimeLocalizedText;
  description: RuntimeLocalizedText;
  buttonLabel: RuntimeLocalizedText;
  icon: string;
  tone?: string;
  section?: string;
  action?: "assist";
  order?: number;
}

export interface RuntimeScenarioAsset {
  id: string;
  scenarioId: string;
  name: RuntimeLocalizedText;
  description?: RuntimeLocalizedText;
  category?: string;
  requiredToolboxes?: string[];
  section?: string;
  order?: number;
}

export type RuntimeCapabilityCategory =
  | "core"
  | "content"
  | "governance"
  | "logic"
  | "quality"
  | "preset"
  | (string & {});

export interface RuntimeCapabilityDescriptor {
  id: string;
  title: RuntimeLocalizedText;
  description?: RuntimeLocalizedText;
  category: RuntimeCapabilityCategory;
  service?: string;
  routes?: string[];
  readiness?: RuntimeCapabilityReadinessProfile;
}

export type RuntimeCapabilityReadinessStatus = "ready" | "partial" | "blocked";

export interface RuntimeCapabilityReadinessDomain {
  id: string;
  label: RuntimeLocalizedText;
  status: RuntimeCapabilityReadinessStatus;
  evidence: string[];
  gaps?: string[];
}

export interface RuntimeCapabilityReadinessProfile {
  status: RuntimeCapabilityReadinessStatus;
  domains: RuntimeCapabilityReadinessDomain[];
  next?: string[];
}

export type RuntimeBusinessCapability = BusinessCapability;

export interface RuntimeAssetPack {
  id: string;
  name: RuntimeLocalizedText;
  description?: RuntimeLocalizedText;
  sourceSystem?: string;
  applicationIds: string[];
  scenarioIds: string[];
}

export interface RuntimeToolModule {
  id: string;
  title: RuntimeLocalizedText;
  ontologySurface: string;
  objectTypes: string[];
  toolboxes: string[];
  links?: string[];
  capabilities?: string[];
  warnings?: string[];
}

export interface PlatformRuntimeResponse {
  ok: true;
  kind: "platform_runtime";
  generatedAt: string;
  id: string;
  title: RuntimeLocalizedText;
  dataLabel?: string;
  preset: {
    id: string;
    title: RuntimeLocalizedText;
    description?: RuntimeLocalizedText;
    category?: string;
  };
  sourceSystem?: {
    id: string;
    name: RuntimeLocalizedText;
    description?: RuntimeLocalizedText;
  };
  shell: {
    workspaceName: RuntimeLocalizedText;
    searchPlaceholder: RuntimeLocalizedText;
    assistName: RuntimeLocalizedText;
  };
  capabilities: string[];
  capabilityDescriptors?: RuntimeCapabilityDescriptor[];
  businessCapabilities?: RuntimeBusinessCapability[];
  businessCapabilityValidation?: BusinessCapabilityValidationResult;
  sections: RuntimeNavigationAsset[];
  applications: RuntimeNavigationAsset[];
  homeActions: RuntimeHomeAction[];
  scenarioAssets: RuntimeScenarioAsset[];
  assetPacks: RuntimeAssetPack[];
  toolModules?: RuntimeToolModule[];
}

export type PlatformRuntimeMetadata = PlatformRuntimeResponse;

export interface RuntimePresetSummary {
  id: string;
  title: RuntimeLocalizedText;
  description?: RuntimeLocalizedText;
  category?: string;
  pluginIds?: string[];
  sourceSystem?: {
    id: string;
    name: RuntimeLocalizedText;
    description?: RuntimeLocalizedText;
  };
  capabilities?: string[];
}

export interface RuntimePresetsResponse {
  ok: true;
  selectedPresetId: string;
  presets: RuntimePresetSummary[];
}

export interface RuntimePluginRegistryDiagnostic {
  level: "info" | "warning" | "error";
  code: string;
  message: string;
  pluginId?: string;
  module?: string;
}

export interface RuntimePluginRegistryStatus {
  ok: boolean;
  kind: string;
  version: string;
  source: string;
  loadedAt: string;
  configuredPluginIds: string[];
  enabledPluginIds: string[];
  loadedPluginIds: string[];
  registeredRuntimePresetIds: string[];
  diagnostics: RuntimePluginRegistryDiagnostic[];
}

export interface RuntimePluginState {
  id: string;
  active: boolean;
  capabilityIds: string[];
  routeIds: string[];
  sourceSystemId?: string;
  reason?: string;
}

export interface RuntimePluginSummary {
  id: string;
  title: RuntimeLocalizedText;
  description?: RuntimeLocalizedText;
  sourceSystem?: {
    id: string;
    name: RuntimeLocalizedText;
    description?: RuntimeLocalizedText;
  };
  capabilityIds: string[];
  routeIds: string[];
  businessCapabilityIds: string[];
  active: boolean;
}

export interface RuntimePluginsResponse {
  ok: true;
  runtimeId: string;
  registry: RuntimePluginRegistryStatus;
  activePluginIds: string[];
  plugins: RuntimePluginSummary[];
  pluginStates: RuntimePluginState[];
  storage?: RuntimePluginsStorageKernelMetadata;
}

export interface RuntimePluginsStorageKernelMetadata {
  readSurface: PlatformStorageKernelReadSurfaceContract;
  registrySource: string;
  configuredPluginCount: number;
  loadedPluginCount: number;
}

export function runtimePluginsStorageMetadata(input: {
  generatedAt: string;
  registry: RuntimePluginRegistryStatus;
}): RuntimePluginsStorageKernelMetadata {
  return {
    readSurface: platformStorageKernelReadSurfaceContract({
      surfaceId: "runtime.plugins",
      readerId: "platform-runtime.plugins",
      generatedAt: input.generatedAt
    }),
    registrySource: input.registry.source,
    configuredPluginCount: input.registry.configuredPluginIds.length,
    loadedPluginCount: input.registry.loadedPluginIds.length
  };
}

export interface HealthResponse {
  ok: boolean;
  runtime?: string;
  sourceConnector?: string;
  documents?: number;
  parts?: number;
  bomUses?: number;
  llmConfigured?: boolean;
  approvalGateConfigured?: boolean;
  realWritesEnabled?: boolean;
  mongo?: { enabled?: boolean; ok?: boolean };
  persistence?: {
    enabled?: boolean;
    backend?: string;
    state?: string;
    database?: string;
    host?: string;
    user?: string;
    error?: string;
  };
  filesystem?: { root?: string };
  cache?: { root?: string };
}

export type PlatformRuntimeLifecycleEventName =
  | "starting"
  | "ready"
  | "draining"
  | "stopped"
  | "failed"
  | "recovered";

export interface PlatformRuntimeLifecycleEvent {
  eventId: string;
  runtimeInstanceId: string;
  event: PlatformRuntimeLifecycleEventName;
  state: "starting" | "ready" | "draining" | "stopped" | "failed";
  timestamp: string;
  processId: number;
  runtimeId?: string;
  signal?: string;
  shutdownStatus?: "ok" | "failed" | "timed_out";
  durationMs?: number;
  details?: Record<string, string | number | boolean | null>;
  shutdownSteps?: Array<{
    id: string;
    status: "completed" | "failed" | "timed_out";
    durationMs: number;
    error?: string;
  }>;
}

export interface PlatformRuntimeLifecycleEventsResponse {
  ok: true;
  kind: "platform_runtime_lifecycle_events";
  generatedAt: string;
  currentRuntimeInstanceId: string;
  events: PlatformRuntimeLifecycleEvent[];
}

export type PlatformRuntimeDiagnosticStatus = "healthy" | "warning" | "critical";

export interface PlatformRuntimeDiagnosticSample {
  sampledAt: string;
  processId: number;
  uptimeSeconds: number;
  rssBytes: number;
  heapUsedBytes: number;
  heapTotalBytes: number;
  heapLimitBytes: number;
  heapUtilization: number;
  externalBytes: number;
  arrayBuffersBytes: number;
  eventLoopLagMs: number;
}

export interface PlatformRuntimeDiagnosticThresholds {
  rssWarningBytes: number;
  rssCriticalBytes: number;
  heapWarningRatio: number;
  heapCriticalRatio: number;
  eventLoopLagWarningMs: number;
  eventLoopLagCriticalMs: number;
}

export interface PlatformRuntimeDiagnosticIssue {
  code: "rss_high" | "heap_utilization_high" | "event_loop_lag_high";
  severity: "warning" | "critical";
  value: number;
  threshold: number;
}

export interface PlatformRuntimeDiagnosticsResponse {
  ok: true;
  kind: "platform_runtime_diagnostics";
  generatedAt: string;
  status: PlatformRuntimeDiagnosticStatus;
  sampleIntervalMs: number;
  thresholds: PlatformRuntimeDiagnosticThresholds;
  current: PlatformRuntimeDiagnosticSample;
  samples: PlatformRuntimeDiagnosticSample[];
  issues: PlatformRuntimeDiagnosticIssue[];
  requestContext?: PlatformRuntimeRequestDiagnosticContext;
}

export type PlatformRuntimeDiagnosticAlertAction = "opened" | "escalated" | "deescalated" | "resolved";

export interface PlatformRuntimeDiagnosticAlertEvent {
  eventId: string;
  runtimeInstanceId: string;
  timestamp: string;
  processId: number;
  action: PlatformRuntimeDiagnosticAlertAction;
  previousStatus: PlatformRuntimeDiagnosticStatus;
  status: PlatformRuntimeDiagnosticStatus;
  issues: PlatformRuntimeDiagnosticIssue[];
  sample: PlatformRuntimeDiagnosticSample;
  requestContext?: PlatformRuntimeRequestDiagnosticContext;
}

export interface PlatformRuntimeRequestDiagnostic {
  requestId: string;
  method: string;
  pathname: string;
  startedAt: string;
  durationMs: number;
  statusCode?: number;
  rssDeltaBytes?: number;
  heapUsedDeltaBytes?: number;
}

export interface PlatformRuntimeRequestDiagnosticContext {
  activeRequests: PlatformRuntimeRequestDiagnostic[];
  recentHighCostRequests: PlatformRuntimeRequestDiagnostic[];
}

export interface PlatformRuntimeDiagnosticAlertEventsResponse {
  ok: true;
  kind: "platform_runtime_diagnostic_alert_events";
  generatedAt: string;
  currentRuntimeInstanceId: string;
  events: PlatformRuntimeDiagnosticAlertEvent[];
}

export type PlatformRuntimeDependencyKind = "persistence" | "cache" | "vector_store" | "scheduler" | "tile_service";
export type PlatformRuntimeDependencyStatus = "ready" | "degraded" | "unavailable" | "disabled";
export type PlatformRuntimeDependencyReason =
  | "required_service_not_attached"
  | "service_not_attached"
  | "not_configured"
  | "probe_failed"
  | "probe_timed_out"
  | "probe_error"
  | "scheduler_disabled"
  | "scheduler_not_started"
  | "scheduler_stale";

export interface PlatformRuntimeDependencyHealth {
  id: string;
  kind: PlatformRuntimeDependencyKind;
  required: boolean;
  status: PlatformRuntimeDependencyStatus;
  checkedAt: string;
  latencyMs: number;
  reason?: PlatformRuntimeDependencyReason;
  message?: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface PlatformRuntimeDependencyHealthResponse {
  ok: true;
  kind: "platform_runtime_dependency_health";
  generatedAt: string;
  status: "healthy" | "degraded" | "unavailable";
  timeoutMs: number;
  summary: {
    total: number;
    ready: number;
    degraded: number;
    unavailable: number;
    disabled: number;
  };
  dependencies: PlatformRuntimeDependencyHealth[];
}

export type PlatformRuntimeDependencyMonitorStatus = "starting" | "healthy" | "failing" | "stale";

export interface PlatformRuntimeDependencyMonitorStatusResponse {
  ok: true;
  kind: "platform_runtime_dependency_monitor_status";
  generatedAt: string;
  status: PlatformRuntimeDependencyMonitorStatus;
  intervalMs: number;
  staleAfterMs: number;
  consecutiveFailures: number;
  lastAttemptAt?: string;
  lastSuccessAt?: string;
  lastSnapshotGeneratedAt?: string;
  lastError?: string;
}

export type PlatformRuntimeDependencyAlertAction = "opened" | "escalated" | "deescalated" | "resolved";

export interface PlatformRuntimeDependencyAlertEvent {
  eventId: string;
  runtimeInstanceId: string;
  timestamp: string;
  processId: number;
  action: PlatformRuntimeDependencyAlertAction;
  dependencyId: string;
  dependencyKind: PlatformRuntimeDependencyKind;
  required: boolean;
  previousStatus: PlatformRuntimeDependencyStatus;
  status: PlatformRuntimeDependencyStatus;
  reason?: PlatformRuntimeDependencyReason;
  latencyMs: number;
}

export interface PlatformRuntimeDependencyAlertEventsResponse {
  ok: true;
  kind: "platform_runtime_dependency_alert_events";
  generatedAt: string;
  currentRuntimeInstanceId: string;
  events: PlatformRuntimeDependencyAlertEvent[];
}

export interface RuntimeCapabilitiesResponse {
  ok: true;
  runtimeId: string;
  capabilities: RuntimeCapabilityDescriptor[];
  businessCapabilities?: RuntimeBusinessCapability[];
  businessCapabilityValidation?: BusinessCapabilityValidationResult;
}

export interface RuntimeBusinessCapabilityValidationResponse {
  ok: boolean;
  runtimeId: string;
  validation: BusinessCapabilityValidationResult;
}

export type PlatformSearchKind = SearchResultKind;

export interface PlatformSystemSummaryResponse {
  ok?: true;
  kind?: string;
  generatedAt?: string;
  runtime?: string;
  runtimeId?: string;
  sourceSystem?: string;
  scenarioRuns?: number;
  installedCapabilities?: string[];
  optionalCapabilities?: Record<string, boolean>;
  summary?: unknown;
  byContext?: Record<string, unknown>;
  quality?: unknown;
  kernelCatalog?: PlatformStorageKernelCatalogReadModel;
  kernelProjectionAudit?: PlatformStorageKernelPrimitiveProjectionAudit;
  kernelReadSurface?: PlatformStorageKernelReadSurfaceRuntimeSummary;
  [key: string]: unknown;
}

export interface PlatformSystemSessionsResponse {
  sessions: AgentSessionRecord[];
}

export interface PlatformSearchResponse {
  ok?: true;
  query: string;
  limit?: number;
  kind?: PlatformSearchKind;
  results: SearchResult[];
  kernel?: PlatformDatasetKernelLineageReadModel;
  storage?: SearchStorageKernelMetadata;
}

export interface PlatformSearchDiagnosticsBasicResponse {
  ok?: true;
  query: string;
  limit?: number;
  kind?: PlatformSearchKind;
  results?: SearchResult[];
  diagnostics: string[];
  kernel?: PlatformDatasetKernelLineageReadModel;
  storage?: SearchStorageKernelMetadata;
}

export type PlatformSearchDiagnosticsResponse =
  | HybridSearchResponse
  | PlatformSearchDiagnosticsBasicResponse;

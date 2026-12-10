import type {
  DataConnectionHealth,
  DataConnectionRuntime,
  DataConnectionSource,
  DataConnectionSourceInstance,
  DataConnectionSourceType,
  DataConnectionStatus,
  DataConnectionSync,
  DataConnectionWebhookDirection,
  DataConnectionWebhookDispatchMode,
  DataConnectionWebhookHttpMethod
} from "./data_connection_core.js";
import type { PlatformSecretRef } from "../../secrets.js";
import type {
  DataConnectionConnectorAgentRecord,
  DataConnectionConnectorManifest
} from "./data_connection_connectors.js";
import type {
  DataConnectionOperationRecord,
  DataConnectionSourceHealthRecord,
  DataConnectionSyncScheduleRecord
} from "./data_connection_operations.js";

export interface DataConnectionAgent {
  id: string;
  sourceId: string;
  name: string;
  runtime: "node_api" | "wrs_client" | "local_store" | "planned_external_agent";
  status: DataConnectionStatus;
  host: string;
  capabilities: string[];
  diagnostics: string[];
}

export interface DataConnectionWebhookPayloadSchema {
  contentType: "application/json";
  requiredFields?: string[];
  maxPayloadBytes?: number;
}

export interface DataConnectionWebhookRateLimitPolicy {
  windowMs: number;
  maxRequests: number;
}

export interface DataConnectionWebhookAuthPolicy {
  mode: "none" | "source_credential_ref";
  credentialRef?: PlatformSecretRef;
  headerName?: string;
}

export interface DataConnectionWebhookExecutionPolicy {
  dispatchMode: DataConnectionWebhookDispatchMode;
  method: DataConnectionWebhookHttpMethod;
  url: string;
  timeoutMs?: number;
  payloadSchema?: DataConnectionWebhookPayloadSchema;
  rateLimit?: DataConnectionWebhookRateLimitPolicy;
  auth?: DataConnectionWebhookAuthPolicy;
}

export interface DataConnectionWebhook {
  id: string;
  sourceId: string;
  name: string;
  direction: DataConnectionWebhookDirection;
  status: DataConnectionStatus;
  endpointPolicy: string;
  execution?: DataConnectionWebhookExecutionPolicy;
  actionTypes: string[];
  guardrails: string[];
  description: string;
}

export interface DataConnectionConfigurationFileStatus {
  path: string;
  loaded: boolean;
  bytes?: number;
  error?: string;
}

export interface DataConnectionConfigurationStatus {
  configured: boolean;
  root: string;
  mode: "configuration_required" | "configured_overlay";
  files: DataConnectionConfigurationFileStatus[];
  validation: {
    ok: boolean;
    errors: string[];
    warnings: string[];
  };
  review?: {
    owner?: string;
    approvedBy?: string;
    approvedAt?: string;
    changeTicket?: string;
    notes?: string[];
  };
}

export interface DataConnectionRegistryResponse {
  ok: boolean;
  kind: "data_connection_registry";
  generatedAt: string;
  version: string;
  summary: {
    sources: number;
    syncs: number;
    agents: number;
    webhooks: number;
    ready: number;
    partial: number;
    blocked: number;
    planned: number;
  };
  sources: DataConnectionSource[];
  sourceInstances: DataConnectionSourceInstance[];
  sourceTypes?: DataConnectionSourceType[];
  syncs: DataConnectionSync[];
  agents: DataConnectionAgent[];
  webhooks: DataConnectionWebhook[];
  configuration: DataConnectionConfigurationStatus;
  governance: {
    credentialStorage: string;
    writebackPolicy: string;
    audit: string[];
  };
  gaps: string[];
  nextActions: string[];
}

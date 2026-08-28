import type {
  DataConnectionAgent,
  DataConnectionConfigurationStatus,
  DataConnectionRegistryResponse,
  DataConnectionSource,
  DataConnectionSourceType,
  DataConnectionSync,
  DataConnectionWebhook
} from "#shared/data-connection";

export type DataConnectionReview = DataConnectionConfigurationStatus["review"];
export type DataConnectionGovernanceConfig = Partial<DataConnectionRegistryResponse["governance"]>;
export type SourceTypePatch = Partial<Omit<DataConnectionSourceType, "id">> & { id: string };
export type SourcePatch = Partial<Omit<DataConnectionSource, "id">> & { id: string };
export type SyncPatch = Partial<Omit<DataConnectionSync, "id">> & { id: string };
export type AgentPatch = Partial<Omit<DataConnectionAgent, "id">> & { id: string };
export type WebhookPatch = Partial<Omit<DataConnectionWebhook, "id">> & { id: string };

export interface DataConnectionRegistryConfig {
  version?: string;
  mode?: "configured_overlay";
  owner?: string;
  review?: DataConnectionReview;
  governance?: DataConnectionGovernanceConfig;
  sourceTypePatches?: SourceTypePatch[];
  sourcePatches?: SourcePatch[];
  syncPatches?: SyncPatch[];
  agentPatches?: AgentPatch[];
  webhookPatches?: WebhookPatch[];
  gaps?: string[];
  nextActions?: string[];
}

export interface LoadedDataConnectionConfig {
  root: string;
  path: string;
  configured: boolean;
  config?: DataConnectionRegistryConfig;
  errors: string[];
  warnings: string[];
  bytes?: number;
}

export interface AppliedDataConnectionConfig {
  sources: DataConnectionSource[];
  sourceTypes: DataConnectionSourceType[];
  syncs: DataConnectionSync[];
  agents: DataConnectionAgent[];
  webhooks: DataConnectionWebhook[];
  configuration: DataConnectionConfigurationStatus;
  governance: DataConnectionRegistryResponse["governance"];
  configGaps: string[];
  nextActions: string[];
}

export function platformDataConnectionConfig(root = "platform://data-connection/registry"): LoadedDataConnectionConfig {
  return {
    root,
    path: root,
    configured: true,
    config: {},
    errors: [],
    warnings: []
  };
}

import type {
  DataConnectionProjectResourceBinding,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse
} from "#shared/data-connection";
import { DATA_CONNECTION_SOURCE_PREVIEW_DEFAULT_LIMIT } from "#shared/data-connection";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import {
  matchesConnectionQuery,
  type Agent,
  type Source,
  type SourceField,
  type Sync,
  type Webhook
} from "./dataConnectionModel";
import {
  customerFacingConnectionTexts,
  sourceDisplayAuthMode,
  sourceDisplayEndpoint,
  sourceDisplayReference,
  sourceDisplayRuntime,
  sourceDisplaySystem,
  sourceSetupHealthSummary
} from "../source-creation/domain/sourceCreationModel";

export const sourcePreviewLimit = DATA_CONNECTION_SOURCE_PREVIEW_DEFAULT_LIMIT;

export type PreviewRequestModel = {
  fields: SourceField[];
  fieldNames: string[];
  fieldNamesKey: string;
  limit: number;
};

export type PreviewPanelModel = {
  status: "idle" | "loading" | "error" | "ready";
  fields: SourceField[];
  rows: string[][];
  rowCount: number | null;
  summary: string;
};

export type SourceDetailLabels = {
  authMode: string;
  endpoint: string;
  health: string;
  lastCheckedAt: string;
  notAvailable: string;
  owner: string;
  sourceId: string;
  runtime: string;
  system: string;
  configuredStatus: string;
};

export type ActiveSourceDetailPanelData = {
  source: Source | null;
  syncs: Sync[];
  agents: Agent[];
  webhooks: Webhook[];
  relationCount: number;
  rows: Array<[string, string | number | undefined]>;
  capabilities: string[];
  ontologyDataSources: string[];
  projectBindings: string[];
  diagnostics: string[];
};

export function dataConnectionProjectBindingLabel(binding: DataConnectionProjectResourceBinding): string {
  const resource = [
    binding.resourceId,
    binding.resourceType ? `(${binding.resourceType})` : ""
  ].filter(Boolean).join(" ");
  return resource ? `${binding.projectId} / ${resource}` : binding.projectId;
}

export function activeSchemaForSource(
  schema: DataConnectionSourceSchemaResponse | null,
  sourceId: string | undefined
): DataConnectionSourceSchemaResponse | null {
  return schema && schema.sourceId === sourceId ? schema : null;
}

export function activePreviewForSource(
  preview: DataConnectionSourcePreviewResponse | null,
  sourceId: string | undefined
): DataConnectionSourcePreviewResponse | null {
  return preview && preview.sourceId === sourceId ? preview : null;
}

export function filterSourceFields(fields: SourceField[], query: string, columnLimit: number): SourceField[] {
  return fields
    .filter((field) => matchesConnectionQuery(query, field.name, field.type, field.origin))
    .slice(0, Math.max(0, columnLimit));
}

export function previewRequestFields(fields: SourceField[], columnLimit: number, limit = sourcePreviewLimit): SourceField[] {
  return fields.slice(0, Math.min(limit, Math.max(0, columnLimit)));
}

export function previewFieldNames(fields: SourceField[]): string[] {
  return fields.map((field) => field.name);
}

export function previewFieldNamesKey(fieldNames: string[]): string {
  return fieldNames.join("|");
}

export function previewRequestModel(fields: SourceField[], columnLimit: number, limit = sourcePreviewLimit): PreviewRequestModel {
  const requestFields = previewRequestFields(fields, columnLimit, limit);
  const fieldNames = previewFieldNames(requestFields);
  return {
    fields: requestFields,
    fieldNames,
    fieldNamesKey: previewFieldNamesKey(fieldNames),
    limit
  };
}

export function previewSummary({
  status,
  preview,
  errorLabel,
  loadingLabel,
  noRowsLoadedLabel
}: {
  status: PreviewPanelModel["status"];
  preview: DataConnectionSourcePreviewResponse | null;
  errorLabel: string;
  loadingLabel: string;
  noRowsLoadedLabel: string;
}): string {
  if (status === "loading") return loadingLabel;
  if (status === "error") return errorLabel;
  if (status === "idle") return noRowsLoadedLabel;
  if (!preview) throw new Error("Data Connection ready preview state requires connector preview evidence");
  return `${preview.provenance.provider} / ${preview.provenance.actionability} - ${preview.sampledAt}`;
}

export function previewPanelModel({
  preview,
  status,
  errorLabel,
  loadingLabel,
  noRowsLoadedLabel
}: {
  preview: DataConnectionSourcePreviewResponse | null;
  status: PreviewPanelModel["status"];
  errorLabel: string;
  loadingLabel: string;
  noRowsLoadedLabel: string;
}): PreviewPanelModel {
  if (status === "ready" && !preview) {
    throw new Error("Data Connection ready preview state requires connector preview evidence");
  }
  return {
    status,
    fields: status === "ready" ? preview!.fields : [],
    rows: status === "ready" ? preview!.rows : [],
    rowCount: status === "ready" ? preview!.rowCount : null,
    summary: previewSummary({
      status,
      preview,
      errorLabel,
      loadingLabel,
      noRowsLoadedLabel
    })
  };
}

export function activeSourceDetailPanelData(
  registry: DataConnectionRegistryResponse | null,
  source: Source | null,
  labels: SourceDetailLabels
): ActiveSourceDetailPanelData {
  if (!registry || !source) {
    return {
      source: source ?? null,
      syncs: [],
      agents: [],
      webhooks: [],
      relationCount: 0,
      rows: [],
      capabilities: [],
      ontologyDataSources: [],
      projectBindings: [],
      diagnostics: []
    };
  }

  const syncIds = new Set(source.syncIds);
  const agentIds = new Set(source.agentIds);
  const webhookIds = new Set(source.webhookIds);
  const syncs = registry.syncs.filter((sync) => syncIds.has(sync.id));
  const agents = registry.agents.filter((agent) => agentIds.has(agent.id));
  const webhooks = registry.webhooks.filter((webhook) => webhookIds.has(webhook.id));

  return {
    source,
    syncs,
    agents,
    webhooks,
    relationCount: syncs.length + agents.length + webhooks.length,
    rows: [
      [labels.sourceId, sourceDisplayReference(source)],
      [labels.owner, source.owner],
      [labels.system, sourceDisplaySystem(source)],
      [labels.runtime, sourceDisplayRuntime(source)],
      [labels.authMode, sourceDisplayAuthMode(source)],
      [labels.endpoint, sourceDisplayEndpoint(source, labels.notAvailable)],
      [labels.health, sourceSetupHealthSummary(source) || labels.configuredStatus],
      [labels.lastCheckedAt, source.health.lastCheckedAt]
    ],
    capabilities: source.capabilities,
    ontologyDataSources: source.ontologyDataSources,
    projectBindings: (source.projectBindings ?? []).map(dataConnectionProjectBindingLabel),
    diagnostics: customerFacingConnectionTexts(source.health.diagnostics)
  };
}

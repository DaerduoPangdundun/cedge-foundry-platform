import { cadSceneCompletenessScope, type PlatformAgentTestRunResponse } from "#shared/agents";
import type { MessageKey } from "../../../i18n/core";
import { useI18n } from "../../../i18n/context";
import { longTurnMemorySourceMediaUrl } from "../../control-panel/long-turn-memory/client";
import type { VegaChartArtifact } from "./AgentRunVegaChartPreview";

export type AgentToolCallPreview = PlatformAgentTestRunResponse["toolCalls"][number];

import type { CadPreviewArtifact } from "../../../shared/cad-preview/contracts";
export type { CadPreviewArtifact } from "../../../shared/cad-preview/contracts";

export type WorkshopCatalogPreview = {
  draftCount: number;
  publishedCount: number;
  widgetCount: number;
  objectVariableCount: number;
  dataSourceCount: number;
  actionCount: number;
  savedObjectSetCount: number;
  validationErrorCount: number;
  validationWarningCount: number;
  published: Array<Record<string, unknown>>;
  drafts: Array<Record<string, unknown>>;
};
export type PlatformCatalogMetric = { label: string; value: number };
export type PlatformCatalogRow = {
  key: string;
  title: string;
  meta: string;
  code: string;
};
export type PlatformCatalogSection = { title: string; rows: PlatformCatalogRow[] };
export type PlatformCatalogPreview = {
  className?: string;
  metrics: PlatformCatalogMetric[];
  validationText?: string;
  sections: PlatformCatalogSection[];
};
export type PlatformFileEvidencePreview = {
  metrics: PlatformCatalogMetric[];
  title: string;
  meta: string;
  code: string;
  textPreview: string;
};

export function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function objectRows(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value)
    ? value.map(recordValue).filter((row) => Object.keys(row).length > 0)
    : [];
}

export function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

export function shortJsonPreview(value: unknown, limit = 1200): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string")
    return value.length <= limit ? value : `${value.slice(0, limit)}...`;
  try {
    const json = JSON.stringify(value, null, 2);
    return json.length <= limit ? json : `${json.slice(0, limit)}...`;
  } catch {
    return "";
  }
}

export function compactCellValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number")
    return Number.isInteger(value)
      ? String(value)
      : value.toFixed(2).replace(/\.?0+$/, "");
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

export function compactArrayMeta(
  value: unknown,
  labelKey: MessageKey,
  i18n: ReturnType<typeof useI18n>,
  limit = 3,
): string {
  const values = stringArray(value).slice(0, limit);
  return values.length
    ? i18n.t("agentStudio.platformCatalog.metaList", {
        label: i18n.t(labelKey),
        values: values.join(", "),
      })
    : "";
}

export function compactCountMeta(
  value: unknown,
  labelKey: MessageKey,
  i18n: ReturnType<typeof useI18n>,
): string {
  const count = numberValue(value);
  return count === null
    ? ""
    : i18n.t("agentStudio.platformCatalog.countLabel", {
        count: i18n.number(count),
        label: i18n.t(labelKey),
      });
}

export function compactRowMeta(parts: string[]): string {
  return parts.filter(Boolean).join(" / ");
}

export function catalogRowKey(
  row: Record<string, unknown>,
  keys: string[],
  fallback: string,
): string {
  return keys.map((key) => stringValue(row[key])).find(Boolean) ?? fallback;
}

export function humanizeCatalogLabel(key: string): string {
  const normalized = key
    .replace(/Count$/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim();
  if (!normalized) return key;
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

const genericCatalogLabelKeyByField: Record<string, MessageKey> = {
  branchCount: "agentStudio.platformCatalog.generic.branches",
  branches: "agentStudio.platformCatalog.generic.branches",
  buildCount: "agentStudio.platformCatalog.builds",
  checkCount: "agentStudio.platformCatalog.generic.checks",
  checks: "agentStudio.platformCatalog.generic.checks",
  graphCount: "agentStudio.platformCatalog.generic.graphs",
  graphs: "agentStudio.platformCatalog.generic.graphs",
  outputCount: "agentStudio.platformCatalog.generic.outputs",
  outputs: "agentStudio.platformCatalog.generic.outputs",
  repositories: "agentStudio.platformCatalog.generic.repositories",
  repositoryCount: "agentStudio.platformCatalog.generic.repositories",
  sourceCount: "agentStudio.platformCatalog.generic.sources",
  sourceInstances: "agentStudio.platformCatalog.generic.sourceInstances",
  sources: "agentStudio.platformCatalog.generic.sources",
  syncCount: "agentStudio.platformCatalog.generic.syncs",
  syncs: "agentStudio.platformCatalog.generic.syncs",
  webhookCount: "agentStudio.platformCatalog.generic.webhooks",
  webhooks: "agentStudio.platformCatalog.generic.webhooks",
};

const genericCountLabelKeyByField: Record<string, MessageKey> = {
  branchCount: "agentStudio.platformCatalog.count.branches",
  buildCount: "agentStudio.platformCatalog.count.builds",
  checkCount: "agentStudio.platformCatalog.count.checks",
  graphCount: "agentStudio.platformCatalog.count.graphs",
  outputCount: "agentStudio.platformCatalog.count.outputs",
  repositoryCount: "agentStudio.platformCatalog.count.repositories",
  sourceCount: "agentStudio.platformCatalog.count.sources",
  syncCount: "agentStudio.platformCatalog.count.syncs",
  webhookCount: "agentStudio.platformCatalog.count.webhooks",
};

export function catalogLabel(key: string, i18n: ReturnType<typeof useI18n>): string {
  const labelKey = genericCatalogLabelKeyByField[key];
  return labelKey ? i18n.t(labelKey) : humanizeCatalogLabel(key);
}

export function catalogFallbackTitle(
  key: string,
  index: number,
  i18n: ReturnType<typeof useI18n>,
): string {
  return i18n.t("agentStudio.platformCatalog.generic.itemFallback", {
    label: catalogLabel(key, i18n),
    index: i18n.number(index + 1),
  });
}

export function compactCatalogCode(row: Record<string, unknown>): string {
  const idKeys = [
    "id",
    "runId",
    "jobId",
    "suiteId",
    "windowId",
    "usageId",
    "queueId",
    "resourceId",
    "applicationId",
    "appId",
    "agentId",
    "functionId",
    "repositoryId",
    "repoId",
    "pipelineId",
    "graphId",
    "draftId",
    "modelId",
    "assetId",
    "sourceId",
    "toolName",
    "objectTypeId",
    "linkTypeId",
    "datasetId",
    "name",
  ];
  return idKeys.map((key) => stringValue(row[key])).find(Boolean) ?? "";
}

export function compactCatalogTitle(
  row: Record<string, unknown>,
  fallback: string,
): string {
  const titleKeys = [
    "title",
    "displayName",
    "name",
    "label",
    "resourceName",
    "applicationName",
    "agentName",
    "repositoryName",
    "datasetName",
    "workflowName",
    "modelName",
  ];
  return (
    titleKeys.map((key) => stringValue(row[key])).find(Boolean) ||
    compactCatalogCode(row) ||
    fallback
  );
}

export function compactGenericCatalogMeta(
  row: Record<string, unknown>,
  code: string,
  i18n: ReturnType<typeof useI18n>,
): string {
  const simpleParts = [
    "projectId",
    "status",
    "kind",
    "type",
    "producer",
    "provider",
    "source",
    "scope",
    "resourceType",
    "objectTypeId",
    "updatedAt",
    "createdAt",
    "publishedAt",
    "startedAt",
    "completedAt",
  ]
    .map((key) => stringValue(row[key]))
    .filter((value) => value && value !== code);
  const countParts = Object.entries(row)
    .filter(([key, value]) => /Count$/.test(key) && numberValue(value) !== null)
    .slice(0, 3)
    .map(([key, value]) => {
      const labelKey = genericCountLabelKeyByField[key];
      return labelKey
        ? compactCountMeta(value, labelKey, i18n)
        : i18n.t("agentStudio.platformCatalog.countLabel", {
            count: i18n.number(numberValue(value) ?? 0),
            label: catalogLabel(key, i18n),
          });
    });
  const arrayParts = [
    compactArrayMeta(
      row.projectIds,
      "agentStudio.platformCatalog.count.projects",
      i18n,
      2,
    ),
    compactArrayMeta(
      row.objectTypeIds,
      "agentStudio.platformCatalog.count.objects",
      i18n,
      2,
    ),
    compactArrayMeta(
      row.capabilities,
      "agentStudio.platformCatalog.count.capabilities",
      i18n,
      2,
    ),
  ];
  return compactRowMeta([
    ...simpleParts.slice(0, 5),
    ...countParts,
    ...arrayParts,
  ]);
}

export function genericPlatformCatalogPreview(
  preview: Record<string, unknown>,
  i18n: ReturnType<typeof useI18n>,
): PlatformCatalogPreview | null {
  const kind = stringValue(preview.kind);
  if (!kind.endsWith("_catalog")) return null;

  const summary = recordValue(preview.summary);
  const metricEntries = [
    ...Object.entries(summary).filter(
      ([, value]) => numberValue(value) !== null,
    ),
    ...Object.entries(preview).filter(
      ([key, value]) => /Count$/.test(key) && numberValue(value) !== null,
    ),
  ];
  const seenMetricLabels = new Set<string>();
  const metrics = metricEntries
    .flatMap(([key, value]): PlatformCatalogMetric[] => {
      const label = catalogLabel(key, i18n);
      if (seenMetricLabels.has(label)) return [];
      seenMetricLabels.add(label);
      return [{ label, value: numberValue(value) ?? 0 }];
    })
    .slice(0, 8);

  const ignoredArrays = new Set(["projectIds", "errors", "warnings"]);
  const sections = Object.entries(preview)
    .filter(([key]) => !ignoredArrays.has(key))
    .flatMap(([key, value]): PlatformCatalogSection[] => {
      const rows = objectRows(value).slice(0, 4);
      if (!rows.length) return [];
      return [
        {
          title: catalogLabel(key, i18n),
          rows: rows.map((row, index) => {
            const code = compactCatalogCode(row);
            return {
              key: code || `${key}-${index}`,
              title: compactCatalogTitle(
                row,
                catalogFallbackTitle(key, index, i18n),
              ),
              meta: compactGenericCatalogMeta(row, code, i18n),
              code,
            };
          }),
        },
      ];
    })
    .slice(0, 4);

  return metrics.length || sections.some((section) => section.rows.length)
    ? { metrics, sections }
    : null;
}

export function toolResultPreview(
  call: AgentToolCallPreview,
): Record<string, unknown> {
  return recordValue(call.resultPreview);
}

export function toolSqlQuery(call: AgentToolCallPreview): string {
  return call.name === "agent.query_objects"
    ? stringValue(toolResultPreview(call).query)
    : "";
}

export function toolResultColumns(call: AgentToolCallPreview): string[] {
  const preview = toolResultPreview(call);
  const rows = objectRows(preview.rows);
  const columns = stringArray(preview.columns);
  return columns.length
    ? columns
    : Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
}

export function toolResultRows(
  call: AgentToolCallPreview,
): Array<Record<string, unknown>> {
  return objectRows(toolResultPreview(call).rows).slice(0, 4);
}

export function contextSearchRows(
  preview: Record<string, unknown>,
): Array<Record<string, unknown>> {
  const rows = objectRows(preview.rows);
  return (rows.length ? rows : objectRows(preview.results)).slice(0, 4);
}

export function platformSearchResultCount(preview: Record<string, unknown>): number {
  const resultRows = objectRows(preview.results);
  return resultRows.length || objectRows(preview.rows).length;
}

export function resourceFileEvidencePreview(
  call: AgentToolCallPreview,
  i18n: ReturnType<typeof useI18n>,
): PlatformFileEvidencePreview | null {
  if (call.name !== "agent.read_resource_file") return null;
  const preview = toolResultPreview(call);
  const file = recordValue(preview.file);
  const fileName =
    stringValue(file.fileName) ||
    stringValue(file.name) ||
    stringValue(preview.fileId);
  const sizeBytes =
    numberValue(preview.sizeBytes) ?? numberValue(file.sizeBytes);
  const previewBytes = numberValue(preview.previewBytes);
  const textPreview = stringValue(preview.textPreview);
  const sha256 = stringValue(preview.sha256) || stringValue(file.sha256);
  const code = sha256
    ? `sha256:${sha256.slice(0, 12)}`
    : stringValue(file.fileId) || stringValue(preview.fileId);
  if (!fileName && !textPreview) return null;
  return {
    metrics: [
      ...(sizeBytes !== null
        ? [
            {
              label: i18n.t("agentStudio.platformEvidence.fileBytes"),
              value: sizeBytes,
            },
          ]
        : []),
      ...(previewBytes !== null
        ? [
            {
              label: i18n.t("agentStudio.platformEvidence.previewBytes"),
              value: previewBytes,
            },
          ]
        : []),
    ],
    title: fileName || i18n.t("agentStudio.platformEvidence.file"),
    meta: compactRowMeta([
      stringValue(preview.projectId),
      stringValue(preview.resourceId),
      stringValue(preview.resourceType),
      stringValue(file.mimeType),
      stringValue(preview.encoding),
      preview.truncated === true
        ? i18n.t("agentStudio.platformEvidence.truncated")
        : "",
    ]),
    code,
    textPreview,
  };
}

export function longTurnMemoryFrameRows(
  call: AgentToolCallPreview,
): Array<Record<string, unknown>> {
  if (call.name !== "agent.search_long_turn_memory") return [];
  return objectRows(toolResultPreview(call).rows)
    .filter((row) => stringValue(row.sourceUri))
    .slice(0, 3);
}

export function longTurnMemoryFrameUrl(
  call: AgentToolCallPreview,
  row: Record<string, unknown>,
): string {
  const preview = toolResultPreview(call);
  const projectId = stringValue(preview.projectId);
  const sourceUri = stringValue(row.sourceUri);
  if (!projectId || !sourceUri) return "";
  return longTurnMemorySourceMediaUrl(
    {
      projectId,
      resourceId:
        stringValue(row.resourceId) ||
        stringValue(preview.resourceId) ||
        undefined,
      resourceType:
        stringValue(row.resourceType) ||
        stringValue(preview.resourceType) ||
        undefined,
      indexId:
        stringValue(row.indexId) || stringValue(preview.indexId) || undefined,
    },
    sourceUri,
  );
}

export function toolChartArtifact(
  call: AgentToolCallPreview,
): VegaChartArtifact | null {
  const preview = toolResultPreview(call);
  const artifact = recordValue(preview.artifact);
  return artifact.kind === "vega_chart" ? artifact : null;
}

export function toolCadPreviewArtifacts(
  call: AgentToolCallPreview,
): CadPreviewArtifact[] {
  if (call.name !== "agent.cad") return [];
  const artifacts = toolResultPreview(call).artifacts;
  if (!Array.isArray(artifacts)) return [];
  return artifacts.flatMap((artifact) => {
    const preview = cadPreviewArtifact(artifact);
    return preview ? [preview] : [];
  });
}

export function cadPreviewArtifact(value: unknown): CadPreviewArtifact | null {
  const artifact = recordValue(value);
  const completenessScope = cadSceneCompletenessScope(artifact.completenessScope);
  const data = stringValue(artifact.data);
  const payload = recordValue(artifact.payload);
  const payloadUrl = stringValue(payload.url);
  const inline = artifact.encoding === "gzip+base64" && Boolean(data);
  const external = artifact.encoding === "gzip"
    && payload.kind === "tool_result_artifact"
    && Boolean(payloadUrl);
  const complete = artifact.kind === "cad_scene" && artifact.complete === true;
  const partial = artifact.kind === "cad_partial_scene" && artifact.complete === false
    && artifact.displayOnly === true && artifact.quantityEligible === false
    && artifact.partialReasonCode === "incomplete_source_geometry"
    && /^[a-f0-9]{64}$/u.test(stringValue(artifact.partialReasonSha256))
    && /^[a-f0-9]{64}$/u.test(stringValue(artifact.drawingSourceSha256))
    && artifact.completenessScope !== undefined
    && ["modelEntityCount", "reachableEntityCount", "layerCount", "blockCount", "compressedBytes", "uncompressedBytes"]
      .every(field => typeof artifact[field] === "number" && Number.isSafeInteger(artifact[field]) && Number(artifact[field]) >= 0)
    && Number(artifact.modelEntityCount) > 0 && Number(artifact.layerCount) > 0
    && Number(artifact.reachableEntityCount) >= Number(artifact.modelEntityCount)
    && Number(artifact.compressedBytes) > 0 && Number(artifact.compressedBytes) <= 256 * 1024 * 1024
    && Number(artifact.uncompressedBytes) > 0 && Number(artifact.uncompressedBytes) <= 512 * 1024 * 1024
    && (!external || /^[a-f0-9]{64}$/u.test(stringValue(payload.sha256)));
  if (
    (!complete && !partial)
    || (artifact.version !== "cad-scene.v1" && artifact.version !== "cad-scene.v2")
    || (!inline && !external)
    || artifact.chunkSource !== undefined
    || !completenessScope
  ) return null;
  const qualification = complete ? { kind: "cad_scene", complete: true } as const : {
    kind: "cad_partial_scene", complete: false, displayOnly: true, quantityEligible: false,
    partialReasonCode: "incomplete_source_geometry", partialReasonSha256: stringValue(artifact.partialReasonSha256)
  } as const;
  return {
    ...qualification,
    version: artifact.version,
    encoding: artifact.encoding as "gzip+base64" | "gzip",
    ...(data ? { data } : {}),
    ...(payloadUrl ? { payloadUrl } : {}),
    ...(stringValue(payload.sha256) ? { payloadSha256: stringValue(payload.sha256) } : {}),
    drawingId: stringValue(artifact.drawingId),
    drawingSourceSha256: stringValue(artifact.drawingSourceSha256),
    fileName: stringValue(artifact.fileName),
    relativePath: stringValue(artifact.relativePath),
    modelEntityCount: numberValue(artifact.modelEntityCount) ?? 0,
    reachableEntityCount: numberValue(artifact.reachableEntityCount) ?? 0,
    layerCount: numberValue(artifact.layerCount) ?? 0,
    blockCount: numberValue(artifact.blockCount) ?? 0,
    compressedBytes: numberValue(artifact.compressedBytes) ?? 0,
    uncompressedBytes: numberValue(artifact.uncompressedBytes) ?? 0,
    completenessScope,
  };
}

export function workshopCatalogPreview(
  call: AgentToolCallPreview,
): WorkshopCatalogPreview | null {
  const preview = toolResultPreview(call);
  if (
    call.name !== "agent.list_workshop" &&
    preview.kind !== "workshop_catalog"
  )
    return null;
  return {
    draftCount: numberValue(preview.draftCount) ?? 0,
    publishedCount: numberValue(preview.publishedCount) ?? 0,
    widgetCount: numberValue(preview.widgetCount) ?? 0,
    objectVariableCount: numberValue(preview.objectVariableCount) ?? 0,
    dataSourceCount: numberValue(preview.dataSourceCount) ?? 0,
    actionCount: numberValue(preview.actionCount) ?? 0,
    savedObjectSetCount: numberValue(preview.savedObjectSetCount) ?? 0,
    validationErrorCount: numberValue(preview.validationErrorCount) ?? 0,
    validationWarningCount: numberValue(preview.validationWarningCount) ?? 0,
    published: objectRows(preview.published).slice(0, 4),
    drafts: objectRows(preview.drafts).slice(0, 4),
  };
}

export function workshopCatalogItemMeta(
  row: Record<string, unknown>,
  type: "published" | "draft",
  i18n: ReturnType<typeof useI18n>,
): string {
  const version = numberValue(row.version);
  const draftVersion = numberValue(row.draftVersion);
  const widgetCount = numberValue(row.widgetCount) ?? 0;
  const objectVariableCount = numberValue(row.objectVariableCount) ?? 0;
  const dataSourceCount = numberValue(row.dataSourceCount) ?? 0;
  const validationErrors = numberValue(row.validationErrorCount) ?? 0;
  const validationWarnings = numberValue(row.validationWarningCount) ?? 0;
  const sharePolicy = recordValue(row.sharePolicy);
  const shareMode = stringValue(row.shareMode) || stringValue(sharePolicy.mode);
  return [
    stringValue(row.projectId),
    version !== null ? `v${i18n.number(version)}` : "",
    type === "published" && draftVersion !== null
      ? i18n.t("agentStudio.workshopCatalog.draftVersion", {
          version: i18n.number(draftVersion),
        })
      : "",
    compactCountMeta(
      widgetCount,
      "agentStudio.platformCatalog.count.widgets",
      i18n,
    ),
    compactCountMeta(
      objectVariableCount,
      "agentStudio.platformCatalog.count.variables",
      i18n,
    ),
    type === "draft"
      ? compactCountMeta(
          dataSourceCount,
          "agentStudio.platformCatalog.count.dataSources",
          i18n,
        )
      : "",
    shareMode
      ? i18n.t("agentStudio.workshopCatalog.shareMode", { mode: shareMode })
      : "",
    validationErrors || validationWarnings
      ? i18n.t("agentStudio.workshopCatalog.validationCompact", {
          errors: i18n.number(validationErrors),
          warnings: i18n.number(validationWarnings),
        })
      : "",
  ]
    .filter(Boolean)
    .join(" / ");
}

export function workshopCatalogItemKey(
  row: Record<string, unknown>,
  index: number,
): string {
  return (
    stringValue(row.appId) || stringValue(row.draftId) || `workshop-${index}`
  );
}

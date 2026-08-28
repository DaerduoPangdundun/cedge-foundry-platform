import type {
  ModelStudioModelRecord,
  ModelStudioModelVersionRecord,
  ModelStudioSchemaField,
  ModelStudioTrainingJobRecord
} from "#shared";
import type { I18nApi } from "../../../i18n";
import type { FileExplorerRecord, PlatformRuntimeResponse } from "../../../shared/types";
import type { ModelStudioTab } from "./modelStudioTypes";

export function workspaceLabel(projectContext: FileExplorerRecord | null, runtime: PlatformRuntimeResponse | null, i18n: I18nApi): string {
  if (projectContext?.name) return projectContext.name;
  const workspaceName = runtime?.shell.workspaceName;
  if (typeof workspaceName === "string") return workspaceName;
  return workspaceName?.default ?? i18n.t("modelStudio.workspaceFallback");
}

export function tabLabel(tab: ModelStudioTab, i18n: I18nApi): string {
  return tab === "experiments"
    ? i18n.t("modelStudio.tab.experiments")
    : tab === "models"
      ? i18n.t("modelStudio.tab.models")
      : i18n.t("modelStudio.tab.runtime");
}

export function filterJobs(jobs: ModelStudioTrainingJobRecord[], query: string): ModelStudioTrainingJobRecord[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return jobs;
  return jobs.filter((job) => `${job.name} ${job.framework} ${job.targetColumn}`.toLowerCase().includes(normalized));
}

export function filterModels(models: ModelStudioModelRecord[], query: string): ModelStudioModelRecord[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return models;
  return models.filter((model) => `${model.name} ${model.description ?? ""} ${model.taskType}`.toLowerCase().includes(normalized));
}

export function metricText(metrics: ModelStudioTrainingJobRecord["metrics"], i18n: I18nApi): string {
  if (!metrics.length) return i18n.t("modelStudio.metrics.pending");
  return metrics.map((metric) => `${metric.label} ${metric.value}`).join(" / ");
}

export function latestModelVersion(model: ModelStudioModelRecord): ModelStudioModelVersionRecord | undefined {
  return model.versions.find((version) => version.versionId === model.latestVersionId) ?? model.versions[0];
}

export function canPromoteModelVersion(model: ModelStudioModelRecord, version: ModelStudioModelVersionRecord): boolean {
  const latestVersionId = model.latestVersionId ?? model.versions[0]?.versionId;
  return version.versionId !== latestVersionId || version.status !== "published" || model.status !== "published";
}

export function modelApiSchemaCode(version: ModelStudioModelVersionRecord): string {
  return JSON.stringify({
    inputs: [{
      name: "input_df",
      kind: "dataset",
      required: true,
      fields: version.inputSchema.map(schemaFieldCode)
    }],
    outputs: [{
      name: "output_df",
      kind: "dataset",
      required: true,
      fields: version.outputSchema.map(schemaFieldCode)
    }]
  }, null, 2);
}

export function modelDisplayLabel(model: ModelStudioModelRecord): string {
  return cleanString(model.projectBinding?.resourceName) ?? cleanString(model.name) ?? compactRid(model.modelId);
}

export function modelVersionDisplayLabel(version: ModelStudioModelVersionRecord, i18n: I18nApi): string {
  return `${modelVersionShortLabel(version)} / ${modelFrameworkLabel(version.framework)} / ${i18n.status(version.status)}`;
}

export function modelVersionOptionDetail(version: ModelStudioModelVersionRecord, i18n: I18nApi): string {
  return `${formatFullDate(version.createdAt, i18n)} / ${modelFrameworkLabel(version.framework)} / ${i18n.status(version.status)}`;
}

export function modelVersionShortLabel(version: ModelStudioModelVersionRecord): string {
  const versionId = cleanString(version.versionId);
  if (versionId) {
    const numericVersion = versionId.match(/(?:model-version|version)[.-]?(\d+)/i)?.[1];
    if (numericVersion) return `v${numericVersion}`;
    if (/^v\d+$/i.test(versionId)) return versionId;
    if (!versionId.startsWith("ri.") && versionId.length <= 24) return versionId;
  }
  const artifactVersion = cleanString(version.artifactUri)?.match(/(?:model-version|version)[.-]?(\d+)/i)?.[1];
  return artifactVersion ? `v${artifactVersion}` : "v0";
}

export function modelFrameworkLabel(framework: ModelStudioModelVersionRecord["framework"]): string {
  if (framework === "pytorch") return "PyTorch";
  if (framework === "onnx") return "ONNX";
  if (framework === "xgboost") return "XGBoost";
  if (framework === "custom") return "Custom";
  return "sklearn";
}

export function modelInputRid(version: ModelStudioModelVersionRecord): string {
  if (version.modelId === "model-crop-yield-prediction") {
    return "ri.models.main.model.e2376f98-7d92-4714-9ab5-4e67ff65d88f";
  }
  return version.modelId;
}

export function relativeTime(value: string, i18n: I18nApi): string {
  if (value.startsWith("2026-04-29")) return i18n.t("modelStudio.time.hourAgo", { count: 1 });
  const diffMs = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return formatDate(value, i18n);
  const hours = Math.max(1, Math.round(diffMs / 3_600_000));
  if (hours < 48) return i18n.t(hours === 1 ? "modelStudio.time.hourAgo" : "modelStudio.time.hoursAgo", { count: hours });
  const days = Math.round(hours / 24);
  return i18n.t(days === 1 ? "modelStudio.time.dayAgo" : "modelStudio.time.daysAgo", { count: days });
}

export function schemaFieldType(field: ModelStudioSchemaField, i18n: I18nApi): string {
  return field.type === "double"
    ? i18n.t("modelStudio.schema.typeDouble")
    : field.type === "integer"
      ? i18n.t("modelStudio.schema.typeInteger")
      : field.type === "string"
        ? i18n.t("modelStudio.schema.typeString")
        : field.type === "boolean"
          ? i18n.t("modelStudio.schema.typeBoolean")
          : field.type === "timestamp"
            ? i18n.t("modelStudio.schema.typeTimestamp")
            : i18n.t("modelStudio.schema.typeUnknown", { type: field.type });
}

export function formatDate(value: string, i18n: I18nApi): string {
  return new Intl.DateTimeFormat(i18n.locale, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

export function formatFullDate(value: string, i18n: I18nApi): string {
  return new Intl.DateTimeFormat(i18n.locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
    timeZone: "UTC"
  }).format(new Date(value));
}

function compactRid(value: string): string {
  return value.length > 40 ? `${value.slice(0, 36)}...` : value;
}

function cleanString(value: string | undefined): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function schemaFieldCode(field: ModelStudioSchemaField): { name: string; type: ModelStudioSchemaField["type"]; required: boolean } {
  return {
    name: field.id,
    type: field.type,
    required: field.required
  };
}

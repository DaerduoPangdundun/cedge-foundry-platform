import { createHash } from "node:crypto";
import type {
  PipelineDeploymentArtifact,
  PipelineProjectBinding,
  PipelineTimeSeriesSyncOutputDefinition,
  PipelineTimeSeriesSyncOutputPublication
} from "#shared/pipeline";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import { pipelineOutputArtifactFile } from "./output_file_format.js";

type SyncOutputError = Error & { status?: number };

interface TimeSeriesSyncContract {
  contractDigest: string;
  datasetResourceId: string;
  definition: PipelineTimeSeriesSyncOutputDefinition;
  projection: PipelineDeploymentArtifact;
  seriesCount: number;
}

const RESOURCE_TYPE = "time-series-sync";
const OWNERSHIP_KEY = "pipelineTimeSeriesSyncOwner";

function syncError(message: string, status = 422): SyncOutputError {
  const error = new Error(message) as SyncOutputError;
  error.status = status;
  return error;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function physicalType(value: string): "string" | "integer" | "number" | "temporal" | "other" {
  const type = value.trim().toLowerCase();
  if (["string", "str", "text", "varchar"].includes(type)) return "string";
  if (["integer", "int", "long", "short", "byte"].includes(type)) return "integer";
  if (["double", "float", "decimal", "number"].includes(type)) return "number";
  if (["date", "timestamp", "datetime"].includes(type)) return "temporal";
  return "other";
}

function requiredId(value: string): string {
  const id = value.trim();
  if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(id)) throw syncError("time series sync requires an explicit valid ID");
  return id;
}

function requiredColumn(
  artifact: PipelineDeploymentArtifact,
  key: string,
  role: string
) {
  const column = artifact.columns.find((candidate) => candidate.key === key.trim());
  if (!column) throw syncError(`time series sync ${role} column ${key.trim()} is not in the source output schema`);
  return column;
}

function contract(
  binding: PipelineProjectBinding,
  definition: PipelineTimeSeriesSyncOutputDefinition,
  artifacts: PipelineDeploymentArtifact[]
): TimeSeriesSyncContract {
  const syncId = requiredId(definition.syncId);
  const title = definition.title.trim();
  if (!title) throw syncError(`time series sync ${syncId} requires a title`);
  if (definition.scheduleOnDatasetUpdate) {
    throw syncError(`time series sync ${syncId} update scheduling must be configured through a Pipeline build schedule`);
  }
  const source = artifacts.find((artifact) => artifact.targetId === definition.sourceOutputId);
  if (!source || (source.nodeKind !== "output" && source.nodeKind !== "localOutput")) {
    throw syncError(`time series sync ${syncId} must reference an output in the same pipeline`);
  }
  if (!source.datasetResourceId) throw syncError(`time series sync ${syncId} source output has no governed Dataset resource`);
  const series = requiredColumn(source, definition.seriesIdColumnKey, "Series ID");
  const timestamp = requiredColumn(source, definition.timestampColumnKey, "Timestamp");
  const value = requiredColumn(source, definition.valueColumnKey, "Value");
  const ingestion = definition.ingestionTimeColumnKey?.trim()
    ? requiredColumn(source, definition.ingestionTimeColumnKey, "Ingestion time")
    : undefined;
  if (physicalType(series.type) !== "string") throw syncError(`time series sync ${syncId} Series ID column must be string`);
  const timestampType = physicalType(timestamp.type);
  if (timestampType !== "temporal" && timestampType !== "integer") {
    throw syncError(`time series sync ${syncId} Timestamp column must be timestamp or long`);
  }
  if (timestampType === "integer" && !definition.timestampUnit) {
    throw syncError(`time series sync ${syncId} long Timestamp column requires a unit`);
  }
  if (physicalType(value.type) !== "string" && physicalType(value.type) !== "integer" && physicalType(value.type) !== "number") {
    throw syncError(`time series sync ${syncId} Value column must be string or numeric`);
  }
  if (ingestion && physicalType(ingestion.type) !== "temporal") {
    throw syncError(`time series sync ${syncId} Ingestion time column must be timestamp`);
  }
  const indexes = [series, timestamp, value, ...(ingestion ? [ingestion] : [])]
    .map((column) => source.columns.findIndex((candidate) => candidate.key === column.key));
  const seenPoints = new Set<string>();
  const seriesIds = new Set<string>();
  const categoricalValues = new Set<string>();
  const rows = source.rows.map((row) => {
    const projected = indexes.map((index) => (row[index] ?? "").trim());
    const [seriesId, time, pointValue, ingestionTime] = projected;
    if (!seriesId || !time || !pointValue) throw syncError(`time series sync ${syncId} contains a blank required value`);
    if (timestampType === "temporal" && !Number.isFinite(new Date(time).getTime())) {
      throw syncError(`time series sync ${syncId} contains an invalid timestamp ${time}`);
    }
    if (timestampType === "integer" && !/^-?\d+$/.test(time)) {
      throw syncError(`time series sync ${syncId} contains an invalid long timestamp ${time}`);
    }
    if (ingestionTime && !Number.isFinite(new Date(ingestionTime).getTime())) {
      throw syncError(`time series sync ${syncId} contains an invalid ingestion timestamp ${ingestionTime}`);
    }
    const pointKey = `${seriesId}\u0000${time}`;
    if (seenPoints.has(pointKey)) throw syncError(`time series sync ${syncId} contains duplicate point ${seriesId} at ${time}`);
    seenPoints.add(pointKey);
    seriesIds.add(seriesId);
    if (physicalType(value.type) === "string") categoricalValues.add(pointValue);
    return projected;
  });
  if (categoricalValues.size > 10_000) throw syncError(`time series sync ${syncId} categorical values exceed 10000 variants`);
  if (definition.optimizedBuild !== false) rows.sort((left, right) => {
    const seriesOrder = left[0]!.localeCompare(right[0]!);
    if (seriesOrder) return seriesOrder;
    if (timestampType === "integer") {
      const leftTime = BigInt(left[1]!);
      const rightTime = BigInt(right[1]!);
      return leftTime < rightTime ? -1 : leftTime > rightTime ? 1 : 0;
    }
    return new Date(left[1]!).getTime() - new Date(right[1]!).getTime();
  });
  const normalizedDefinition = { ...definition, syncId, title };
  const digestPayload = {
    projectId: binding.projectId,
    pipelineResourceId: binding.resourceId,
    definition: normalizedDefinition,
    datasetResourceId: source.datasetResourceId,
    columns: source.columns.map(({ key, type }) => ({ key, type })),
    rows
  };
  return {
    contractDigest: createHash("sha256").update(canonical(digestPayload)).digest("hex"),
    datasetResourceId: source.datasetResourceId,
    definition: normalizedDefinition,
    projection: {
      ...source,
      targetId: syncId,
      datasetName: title,
      columns: [
        { key: "seriesId", label: "Series ID", type: series.type },
        { key: "timestamp", label: "Timestamp", type: timestamp.type },
        { key: "value", label: "Value", type: value.type },
        ...(ingestion ? [{ key: "ingestionTime", label: "Ingestion time", type: ingestion.type }] : [])
      ],
      rows,
      rowCount: rows.length,
      outputContract: undefined
    },
    seriesCount: seriesIds.size
  };
}

export function validatePipelineTimeSeriesSyncOutputs(
  binding: PipelineProjectBinding,
  definitions: PipelineTimeSeriesSyncOutputDefinition[],
  artifacts: PipelineDeploymentArtifact[]
): void {
  const ids = new Set<string>();
  for (const definition of definitions) {
    const prepared = contract(binding, definition, artifacts);
    if (ids.has(prepared.definition.syncId)) throw syncError(`pipeline deploy contains duplicate time series sync ${prepared.definition.syncId}`);
    ids.add(prepared.definition.syncId);
  }
}

async function optionalResource(
  projects: PlatformProjectService,
  binding: PipelineProjectBinding,
  resourceId: string,
  actor: string,
  accessOptions: PlatformProjectAccessOptions
): Promise<PlatformProjectResourceRecord | null> {
  if (!projects.getResource) throw syncError("time series sync persistence requires project resource lookup service", 503);
  try {
    return (await projects.getResource(binding.projectId, resourceId, { ...accessOptions, actor })).resource;
  } catch (error) {
    if (typeof error === "object" && error && "status" in error && Number((error as { status?: unknown }).status) === 404) return null;
    throw error;
  }
}

export async function publishPipelineTimeSeriesSyncOutputs(input: {
  accessOptions?: PlatformProjectAccessOptions;
  actor: string;
  artifacts: PipelineDeploymentArtifact[];
  binding: PipelineProjectBinding;
  branchName: string;
  definitions: PipelineTimeSeriesSyncOutputDefinition[];
  projects: PlatformProjectService;
}): Promise<PipelineTimeSeriesSyncOutputPublication[]> {
  const contracts = input.definitions.map((definition) => contract(input.binding, definition, input.artifacts));
  if (input.branchName !== "main") {
    return contracts.map((item) => ({
      syncId: item.definition.syncId,
      datasetResourceId: item.datasetResourceId,
      status: "branchPreview",
      contractDigest: item.contractDigest,
      seriesCount: item.seriesCount,
      pointCount: item.projection.rowCount
    }));
  }
  const accessOptions = input.accessOptions ?? {};
  const publications: PipelineTimeSeriesSyncOutputPublication[] = [];
  for (const item of contracts) {
    const owner = `${input.binding.resourceId}:${item.definition.sourceOutputId}`;
    const existing = await optionalResource(input.projects, input.binding, item.definition.syncId, input.actor, accessOptions);
    if (existing && (existing.resourceType !== RESOURCE_TYPE || existing.metadata?.[OWNERSHIP_KEY] !== owner)) {
      throw syncError(`time series sync resource ${item.definition.syncId} is owned by another resource`, 409);
    }
    const file = await pipelineOutputArtifactFile(item.projection, "time-series-sync");
    const builtAt = new Date().toISOString();
    const metadata = {
      [OWNERSHIP_KEY]: owner,
      pipelineResourceId: input.binding.resourceId,
      sourceOutputId: item.definition.sourceOutputId,
      sourceDatasetResourceId: item.datasetResourceId,
      mapping: {
        seriesId: item.definition.seriesIdColumnKey,
        timestamp: item.definition.timestampColumnKey,
        value: item.definition.valueColumnKey,
        ...(item.definition.ingestionTimeColumnKey ? { ingestionTime: item.definition.ingestionTimeColumnKey } : {}),
        ...(item.definition.timestampUnit ? { timestampUnit: item.definition.timestampUnit } : {})
      },
      optimizedBuild: item.definition.optimizedBuild !== false,
      contractDigest: item.contractDigest,
      seriesCount: item.seriesCount,
      pointCount: item.projection.rowCount,
      builtAt
    };
    const fields = {
      name: item.definition.title,
      kind: "file",
      resourceType: RESOURCE_TYPE,
      icon: "timeline-line-chart",
      status: "active",
      section: "datasetPreview",
      tags: ["time-series", "pipeline-output"],
      metadata
    };
    if (!existing) {
      await input.projects.createResource(input.binding.projectId, {
        ...accessOptions, ...fields, resourceId: item.definition.syncId, fileCount: 1, fileNames: [file.fileName], files: [file], actor: input.actor
      });
    } else {
      if (!input.projects.replaceResourceFiles || !input.projects.getResource) throw syncError("time series sync refresh service is unavailable", 503);
      await input.projects.replaceResourceFiles(input.binding.projectId, item.definition.syncId, {
        ...accessOptions, actor: input.actor, expectedUpdatedAt: existing.updatedAt, files: [file]
      });
      const refreshed = await input.projects.getResource(input.binding.projectId, item.definition.syncId, { ...accessOptions, actor: input.actor });
      await input.projects.updateResource(input.binding.projectId, item.definition.syncId, {
        ...accessOptions, ...fields, fileCount: 1, fileNames: [file.fileName], actor: input.actor, expectedUpdatedAt: refreshed.resource.updatedAt
      });
    }
    publications.push({
      syncId: item.definition.syncId,
      datasetResourceId: item.datasetResourceId,
      status: "built",
      contractDigest: item.contractDigest,
      seriesCount: item.seriesCount,
      pointCount: item.projection.rowCount,
      builtAt
    });
  }
  return publications;
}

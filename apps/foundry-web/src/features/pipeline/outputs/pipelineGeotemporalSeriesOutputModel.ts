import type {
  PipelineGeotemporalSeriesSyncOutputDefinition,
  PipelineLocalOutputRecord
} from "#shared/pipeline";

function physicalType(value: string): "string" | "integer" | "number" | "temporal" | "geopoint" | "other" {
  const type = value.trim().toLowerCase().replace(/[ _-]/g, "");
  if (["string", "str", "text", "varchar"].includes(type)) return "string";
  if (["integer", "int", "long", "short", "byte"].includes(type)) return "integer";
  if (["double", "float", "decimal", "number"].includes(type)) return "number";
  if (["date", "timestamp", "datetime"].includes(type)) return "temporal";
  if (["geopoint", "point"].includes(type)) return "geopoint";
  return "other";
}

export function newPipelineGeotemporalSeriesOutput(
  outputs: PipelineLocalOutputRecord[],
  preferredSourceOutputId?: string
): PipelineGeotemporalSeriesSyncOutputDefinition | null {
  const source = outputs.find((output) => output.id === preferredSourceOutputId) ?? outputs[0];
  if (!source) return null;
  return {
    syncId: "",
    title: "",
    sourceOutputId: source.id,
    seriesIdColumnKey: "",
    timestampColumnKey: "",
    positionColumnKey: "",
    livePropertyColumnKeys: [],
    staticPropertyColumnKeys: []
  };
}

export function pipelineGeotemporalSeriesOutputIssues(
  definition: PipelineGeotemporalSeriesSyncOutputDefinition,
  outputs: PipelineLocalOutputRecord[]
): string[] {
  const issues: string[] = [];
  if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(definition.syncId.trim())) issues.push("syncId");
  if (!definition.title.trim()) issues.push("title");
  const source = outputs.find((output) => output.id === definition.sourceOutputId);
  if (!source) return [...issues, "sourceOutput"];
  const column = (key: string) => source.preview.columns.find((candidate) => candidate.key === key);
  const series = column(definition.seriesIdColumnKey);
  const timestamp = column(definition.timestampColumnKey);
  const position = column(definition.positionColumnKey);
  const altitude = definition.altitudeColumnKey ? column(definition.altitudeColumnKey) : undefined;
  if (!series || physicalType(series.type) !== "string") issues.push("seriesIdColumn");
  const timestampType = timestamp ? physicalType(timestamp.type) : "other";
  if (!timestamp || !["temporal", "integer"].includes(timestampType)) issues.push("timestampColumn");
  if (timestampType === "integer" && !definition.timestampUnit) issues.push("timestampUnit");
  if (!position || physicalType(position.type) !== "geopoint") issues.push("positionColumn");
  if (altitude && physicalType(altitude.type) !== "number") issues.push("altitudeColumn");
  if (definition.ttlSeconds !== undefined && (!Number.isInteger(definition.ttlSeconds) || definition.ttlSeconds <= 0)) issues.push("ttlSeconds");
  const live = new Set(definition.livePropertyColumnKeys ?? []);
  if ((definition.staticPropertyColumnKeys ?? []).some((key) => live.has(key))) issues.push("propertyModeOverlap");
  for (const key of [...live, ...(definition.staticPropertyColumnKeys ?? [])]) {
    if (!column(key)) issues.push("propertyColumn");
  }
  return [...new Set(issues)];
}

export function pipelineGeotemporalSeriesOutputsAreValid(
  definitions: PipelineGeotemporalSeriesSyncOutputDefinition[],
  outputs: PipelineLocalOutputRecord[]
): boolean {
  const ids = new Set<string>();
  return definitions.every((definition) => {
    const id = definition.syncId.trim();
    if (ids.has(id)) return false;
    ids.add(id);
    return pipelineGeotemporalSeriesOutputIssues(definition, outputs).length === 0;
  });
}

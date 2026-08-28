import type {
  PipelineLocalOutputRecord,
  PipelineTimeSeriesSyncOutputDefinition
} from "#shared/pipeline";

function physicalType(value: string): "string" | "integer" | "number" | "temporal" | "other" {
  const type = value.trim().toLowerCase();
  if (["string", "str", "text", "varchar"].includes(type)) return "string";
  if (["integer", "int", "long", "short", "byte"].includes(type)) return "integer";
  if (["double", "float", "decimal", "number"].includes(type)) return "number";
  if (["date", "timestamp", "datetime"].includes(type)) return "temporal";
  return "other";
}

export function newPipelineTimeSeriesSyncOutput(
  outputs: PipelineLocalOutputRecord[],
  preferredSourceOutputId?: string
): PipelineTimeSeriesSyncOutputDefinition | null {
  const source = outputs.find((output) => output.id === preferredSourceOutputId) ?? outputs[0];
  if (!source) return null;
  return {
    syncId: "",
    title: "",
    sourceOutputId: source.id,
    seriesIdColumnKey: "",
    timestampColumnKey: "",
    valueColumnKey: "",
    optimizedBuild: true
  };
}

export function pipelineTimeSeriesSyncOutputIssues(
  definition: PipelineTimeSeriesSyncOutputDefinition,
  outputs: PipelineLocalOutputRecord[]
): string[] {
  const issues: string[] = [];
  if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(definition.syncId.trim())) issues.push("syncId");
  if (!definition.title.trim()) issues.push("title");
  if (definition.scheduleOnDatasetUpdate) issues.push("scheduleOnDatasetUpdate");
  const source = outputs.find((output) => output.id === definition.sourceOutputId);
  if (!source) return [...issues, "sourceOutput"];
  const column = (key: string) => source.preview.columns.find((candidate) => candidate.key === key);
  const series = column(definition.seriesIdColumnKey);
  const timestamp = column(definition.timestampColumnKey);
  const value = column(definition.valueColumnKey);
  if (!series || physicalType(series.type) !== "string") issues.push("seriesIdColumn");
  const timestampType = timestamp ? physicalType(timestamp.type) : "other";
  if (!timestamp || (timestampType !== "temporal" && timestampType !== "integer")) issues.push("timestampColumn");
  if (timestampType === "integer" && !definition.timestampUnit) issues.push("timestampUnit");
  const valueType = value ? physicalType(value.type) : "other";
  if (!value || !["string", "integer", "number"].includes(valueType)) issues.push("valueColumn");
  if (definition.ingestionTimeColumnKey) {
    const ingestion = column(definition.ingestionTimeColumnKey);
    if (!ingestion || physicalType(ingestion.type) !== "temporal") issues.push("ingestionTimeColumn");
  }
  const indexes = [definition.seriesIdColumnKey, definition.timestampColumnKey, definition.valueColumnKey]
    .map((key) => source.preview.columns.findIndex((candidate) => candidate.key === key));
  if (indexes.every((index) => index >= 0)) {
    const seen = new Set<string>();
    for (const row of source.preview.rows) {
      const values = indexes.map((index) => (row[index] ?? "").trim());
      if (values.some((entry) => !entry)) issues.push("blankRequiredValue");
      const point = `${values[0]}\u0000${values[1]}`;
      if (seen.has(point)) issues.push("duplicatePoint");
      seen.add(point);
    }
  }
  return [...new Set(issues)];
}

export function pipelineTimeSeriesSyncOutputsAreValid(
  definitions: PipelineTimeSeriesSyncOutputDefinition[],
  outputs: PipelineLocalOutputRecord[]
): boolean {
  const ids = new Set<string>();
  return definitions.every((definition) => {
    const id = definition.syncId.trim();
    if (ids.has(id)) return false;
    ids.add(id);
    return pipelineTimeSeriesSyncOutputIssues(definition, outputs).length === 0;
  });
}

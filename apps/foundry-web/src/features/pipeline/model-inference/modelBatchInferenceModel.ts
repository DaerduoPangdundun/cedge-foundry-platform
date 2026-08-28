import type {
  PipelineLocalFilePreview,
  PipelineTransformStep
} from "../core/pipelineTypes";

export type ModelInputParameter = {
  id: string;
  type: "String" | "Integer" | "Double" | "Boolean" | "Timestamp";
};

export type ModelInputColumn = {
  key: string;
  label: string;
  type?: string;
};

export const defaultModelInputParameters: ModelInputParameter[] = [
  { id: "field_id", type: "String" },
  { id: "irrigation_hours", type: "Integer" },
  { id: "fertilizer_rate_lbs_per_acre", type: "Integer" },
  { id: "total_precip_inches", type: "Double" },
  { id: "growing_degree_days", type: "Integer" },
  { id: "soil_organic_matter_pct", type: "Double" },
  { id: "soil_nitrogen_ppm", type: "Double" },
  { id: "seed_variety_yield_score", type: "Integer" }
];

const defaultOutputParameterIds = [
  "soil_organic_matter_pct",
  "seed_variety_yield_score",
  "growing_degree_days",
  "irrigation_hours",
  "soil_nitrogen_ppm",
  "total_precip_inches",
  "fertilizer_rate_lbs_per_acre",
  "field_id"
];

export function modelBatchInferencePath(step: PipelineTransformStep): string {
  if (step.modelName === "Crop Yield Prediction Model") return "/Ontologize Public-33fd9b/[Gena] Model Training";
  return "/Ontologize Public-33fd9b/Model Training";
}

export function previewColumnsForBatchInference(preview: PipelineLocalFilePreview | undefined): ModelInputColumn[] {
  return preview?.columns.map((column) => ({
    key: column.key,
    label: column.label,
    type: column.type
  })) ?? [];
}

export function modelInputParametersForStep(step: PipelineTransformStep): ModelInputParameter[] {
  if (!step.modelInputSchema?.length) return defaultModelInputParameters;
  return step.modelInputSchema.map((field) => ({
    id: field.id,
    type: modelParameterTypeFromSchema(field.type)
  }));
}

export function modelOutputParameterIdsForStep(step: PipelineTransformStep): string[] {
  return step.modelOutputSchema?.length
    ? step.modelOutputSchema.map((field) => field.id)
    : defaultOutputParameterIds;
}

export function modelParameterTypeFromSchema(type: NonNullable<PipelineTransformStep["modelInputSchema"]>[number]["type"]): ModelInputParameter["type"] {
  if (type === "integer") return "Integer";
  if (type === "double") return "Double";
  if (type === "boolean") return "Boolean";
  if (type === "timestamp") return "Timestamp";
  return "String";
}

export function automaticInputMappings(
  parameters: ModelInputParameter[],
  columns: ModelInputColumn[]
): Record<string, string> {
  const mappings: Record<string, string> = {};
  for (const parameter of parameters) {
    const parameterId = parameter.id.toLowerCase();
    const matchingColumn = columns.find((column) =>
      columnMatchesParameter(column.type, parameter.type)
      && (column.key.toLowerCase() === parameterId || column.label.toLowerCase() === parameterId)
    );
    if (matchingColumn) mappings[parameter.id] = matchingColumn.key;
  }
  return mappings;
}

export function sortColumnsForBatchInferenceParameter(
  columns: ModelInputColumn[],
  parameter: ModelInputParameter | null,
  searchQuery: string
): ModelInputColumn[] {
  const query = searchQuery.trim().toLowerCase();
  const matches = columns.filter((column) => column.label.toLowerCase().includes(query));
  if (!parameter) return matches;
  return matches.sort((left, right) => {
    const leftCompatible = columnMatchesParameter(left.type, parameter.type);
    const rightCompatible = columnMatchesParameter(right.type, parameter.type);
    if (leftCompatible === rightCompatible) return left.label.localeCompare(right.label);
    return leftCompatible ? -1 : 1;
  });
}

export function columnMatchesParameter(columnType: string | undefined, parameterType: ModelInputParameter["type"]): boolean {
  return normalizedColumnType(columnType) === parameterType;
}

export function normalizedColumnType(columnType: string | undefined): ModelInputParameter["type"] | undefined {
  const normalized = columnType?.toLowerCase();
  if (normalized === "string") return "String";
  if (normalized === "integer" || normalized === "int" || normalized === "long") return "Integer";
  if (normalized === "double" || normalized === "float" || normalized === "decimal") return "Double";
  if (normalized === "boolean" || normalized === "bool") return "Boolean";
  if (normalized === "timestamp" || normalized === "date") return "Timestamp";
  return undefined;
}

export function modelTypeGlyph(type: ModelInputParameter["type"]): string {
  if (type === "String") return "\"\"";
  if (type === "Double") return "1.0";
  if (type === "Boolean") return "T/F";
  if (type === "Timestamp") return "ts";
  return "123";
}

export function columnTypeGlyph(columnType: string | undefined): string {
  return modelTypeGlyph(normalizedColumnType(columnType) ?? "String");
}

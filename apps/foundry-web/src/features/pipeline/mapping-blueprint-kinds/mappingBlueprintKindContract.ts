export type JsonRecord = Record<string, unknown>;

export type PipelineMappingBlueprintInput = {
  sourceId: string;
  metric?: string;
  expectedReadingType?: string;
  expectedUnit?: string;
  referenceKind?: "port" | "location" | "country";
};

export type PipelineMappingBlueprintOutput = {
  sourceId: string;
  outputName: string;
  deploymentStatus: "prepared_not_deployed";
  objectTypeId?: string;
  primaryKeyColumnKey?: string;
};

export type PipelineMappingBlueprintPreview = {
  projectId: string;
  pipelineId: string;
  name: string;
  inputs: PipelineMappingBlueprintInput[];
  outputs: PipelineMappingBlueprintOutput[];
  targetObjectTypeId: string;
  primaryKeyColumnKey: string;
  maxObservationAgeMinutes: number;
  missingSourceIds: string[];
  canCreateDraft: boolean;
  summary: {
    inputs: number;
    outputs: number;
    mappedMetrics: number;
    commonMappings: number;
    nullFields: number;
  };
  warnings: string[];
};

export type PipelineMappingBlueprintImportOptions = {
  projectId: string;
  pipelineId: string;
  existingSourceIds?: Iterable<string>;
};

export type PipelineMappingBlueprintKindParser = (
  root: JsonRecord,
  options: PipelineMappingBlueprintImportOptions
) => PipelineMappingBlueprintPreview;

export function record(value: unknown, label: string): JsonRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  return value as JsonRecord;
}

export function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array.`);
  return value;
}

export function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} must be a non-empty string.`);
  return value.trim();
}

export function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function unique(values: string[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`Pipeline mapping blueprint has duplicate ${label}.`);
}

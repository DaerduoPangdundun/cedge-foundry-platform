import type {
  PipelineDatasetOutputExpectation,
  PipelineDatasetOutputSchemaColumn,
  PipelineDatasetOutputSettings,
  PipelinePreviewColumn
} from "#shared/pipeline";

const KEYED_WRITE_MODES = new Set([
  "appendOnlyNewRows",
  "snapshotDifference",
  "snapshotReplace",
  "snapshotReplaceAndRemove"
]);

export interface PipelineDatasetOutputSchemaStatus {
  mapped: number;
  total: number;
  dropped: number;
  errorCount: number;
}

const PARQUET_COLUMN_TYPES = new Set([
  "string", "str", "text", "varchar",
  "integer", "int", "long", "short", "byte",
  "double", "float", "decimal", "number",
  "boolean", "bool",
  "timestamp", "datetime", "date"
]);

export function pipelineDatasetOutputParquetUnsupportedColumns(
  columns: ReadonlyArray<{ key: string; label?: string; type: string }>
): string[] {
  return columns
    .filter((column) => !PARQUET_COLUMN_TYPES.has(column.type.trim().toLowerCase()))
    .map((column) => column.label || column.key);
}

function comparableColumnType(value: string): string {
  const normalized = value.trim().toLowerCase().replaceAll(/[\s_-]/g, "");
  if (["str", "varchar", "text"].includes(normalized)) return "string";
  if (["int", "integer", "long", "float", "double", "decimal", "number"].includes(normalized)) return "number";
  if (["bool"].includes(normalized)) return "boolean";
  if (["datetime", "date", "timestamp"].includes(normalized)) return "timestamp";
  return normalized;
}

export function pipelineDatasetOutputSchemaColumnError(
  column: PipelineDatasetOutputSchemaColumn,
  index: number,
  configured: PipelineDatasetOutputSchemaColumn[],
  inputs: PipelinePreviewColumn[]
): "name" | "duplicate" | "source" | "type" | null {
  if (!column.key.trim()) return "name";
  if (configured.findIndex((candidate) => candidate.key.trim() === column.key.trim()) !== index) return "duplicate";
  const source = inputs.find((candidate) => candidate.key === column.sourceColumnKey);
  if (!source) return column.required === true ? "source" : null;
  return comparableColumnType(source.type) === comparableColumnType(column.type) ? null : "type";
}

export function pipelineDatasetOutputSchemaStatus(
  settings: PipelineDatasetOutputSettings | undefined,
  inputs: PipelinePreviewColumn[]
): PipelineDatasetOutputSchemaStatus {
  if (settings?.schema?.mode !== "configured") {
    return { mapped: inputs.length, total: inputs.length, dropped: 0, errorCount: 0 };
  }
  const configured = settings.schema.columns;
  const errors = configured.map((column, index) =>
    pipelineDatasetOutputSchemaColumnError(column, index, configured, inputs));
  const referenced = new Set(configured.map((column) => column.sourceColumnKey).filter(Boolean));
  return {
    mapped: errors.filter((error) => error === null).length,
    total: configured.length,
    dropped: inputs.filter((column) => !referenced.has(column.key)).length,
    errorCount: errors.filter(Boolean).length
  };
}

export function pipelineDatasetOutputSettingsForColumns(
  settings: PipelineDatasetOutputSettings | undefined,
  columns: PipelinePreviewColumn[]
): PipelineDatasetOutputSettings {
  return {
    schema: settings?.schema ?? {
      mode: "inherit",
      columns: columns.map((column) => ({
        key: column.key,
        label: column.label,
        type: column.type,
        sourceColumnKey: column.key,
        required: true
      }))
    },
    expectations: settings?.expectations ?? [],
    writeMode: settings?.writeMode ?? { mode: "default" },
    writeFormat: settings?.writeFormat ?? "csv",
    ...(settings?.overwriteDataset ? { overwriteDataset: settings.overwriteDataset } : {})
  };
}

export function pipelineDatasetOutputSettingsWithObjectPrimaryKey(
  settings: PipelineDatasetOutputSettings,
  primaryKeyColumnKey: string | undefined
): PipelineDatasetOutputSettings {
  const key = primaryKeyColumnKey?.trim();
  const writeMode = settings.writeMode?.mode ?? "default";
  const configuredKeys = settings.writeMode?.primaryKeyColumnKeys ?? [];
  if (!key || !KEYED_WRITE_MODES.has(writeMode) || configuredKeys.length) return settings;
  return {
    ...settings,
    writeMode: { ...settings.writeMode, mode: writeMode, primaryKeyColumnKeys: [key] }
  };
}

export function pipelineDatasetOutputSettingsWithObjectPrimaryKeys(
  settingsByOutputId: Record<string, PipelineDatasetOutputSettings>,
  outputs: ReadonlyArray<{ id: string; ontologyOutput?: { primaryKeyColumnKey?: string } }>
): Record<string, PipelineDatasetOutputSettings> {
  return Object.fromEntries(Object.entries(settingsByOutputId).map(([outputId, settings]) => {
    const output = outputs.find((candidate) => candidate.id === outputId);
    return [outputId, pipelineDatasetOutputSettingsWithObjectPrimaryKey(
      settings,
      output?.ontologyOutput?.primaryKeyColumnKey
    )];
  }));
}

export function pipelineDatasetOutputWithSchemaMode(
  settings: PipelineDatasetOutputSettings,
  mode: "inherit" | "configured",
  columns: PipelinePreviewColumn[]
): PipelineDatasetOutputSettings {
  const savedColumns = settings.schema?.columns ?? [];
  const savedSchemaHasMappings = savedColumns.length > 0
    && savedColumns.every((column) => Boolean(column.sourceColumnKey) || column.required !== true);
  const configuredColumns = savedSchemaHasMappings
    ? savedColumns
    : pipelineDatasetOutputSettingsForColumns(undefined, columns).schema!.columns;
  return { ...settings, schema: { mode, columns: configuredColumns } };
}

export function pipelineDatasetOutputWithColumnRequired(
  settings: PipelineDatasetOutputSettings,
  columnKey: string,
  required: boolean
): PipelineDatasetOutputSettings {
  return {
    ...settings,
    schema: {
      mode: settings.schema?.mode ?? "inherit",
      columns: (settings.schema?.columns ?? []).map((column) =>
        column.key === columnKey ? { ...column, required } : column)
    }
  };
}

export function pipelineDatasetOutputWithUpdatedSchema(
  settings: PipelineDatasetOutputSettings,
  columns: PipelinePreviewColumn[]
): PipelineDatasetOutputSettings {
  return {
    ...settings,
    schema: {
      mode: "configured",
      columns: pipelineDatasetOutputSettingsForColumns(undefined, columns).schema!.columns
    }
  };
}

export function pipelineDatasetOutputWithAddedColumn(
  settings: PipelineDatasetOutputSettings
): PipelineDatasetOutputSettings {
  const columns = settings.schema?.columns ?? [];
  let suffix = columns.length + 1;
  while (columns.some((column) => column.key === `column_${suffix}`)) suffix += 1;
  return {
    ...settings,
    schema: {
      mode: "configured",
      columns: [...columns, {
        key: `column_${suffix}`,
        label: `column_${suffix}`,
        type: "String",
        sourceColumnKey: "",
        required: true
      }]
    }
  };
}

export function pipelineDatasetOutputWithSchemaColumn(
  settings: PipelineDatasetOutputSettings,
  index: number,
  patch: Partial<PipelineDatasetOutputSchemaColumn>
): PipelineDatasetOutputSettings {
  return {
    ...settings,
    schema: {
      mode: "configured",
      columns: (settings.schema?.columns ?? []).map((column, candidateIndex) =>
        candidateIndex === index ? { ...column, ...patch } : column)
    }
  };
}

export function pipelineDatasetOutputWithoutSchemaColumn(
  settings: PipelineDatasetOutputSettings,
  index: number
): PipelineDatasetOutputSettings {
  return {
    ...settings,
    schema: {
      mode: "configured",
      columns: (settings.schema?.columns ?? []).filter((_, candidateIndex) => candidateIndex !== index)
    }
  };
}

export function pipelineDatasetOutputWithMovedSchemaColumn(
  settings: PipelineDatasetOutputSettings,
  index: number,
  direction: -1 | 1
): PipelineDatasetOutputSettings {
  const columns = [...(settings.schema?.columns ?? [])];
  const target = index + direction;
  if (!columns[index] || target < 0 || target >= columns.length) return settings;
  [columns[index], columns[target]] = [columns[target]!, columns[index]!];
  return { ...settings, schema: { mode: "configured", columns } };
}

export function pipelineDatasetOutputWithExpectation(
  settings: PipelineDatasetOutputSettings,
  expectation: PipelineDatasetOutputExpectation,
  enabled: boolean
): PipelineDatasetOutputSettings {
  const existing = settings.expectations ?? [];
  return {
    ...settings,
    expectations: enabled
      ? [...existing.filter((candidate) => candidate.id !== expectation.id), expectation]
      : existing.filter((candidate) => candidate.id !== expectation.id)
  };
}

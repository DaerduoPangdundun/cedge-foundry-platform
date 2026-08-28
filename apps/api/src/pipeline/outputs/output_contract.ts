import type {
  PipelineDatasetOutputExpectation,
  PipelineDatasetOutputSettings,
  PipelineDeploymentArtifact,
  PipelinePreviewColumn
} from "#shared/pipeline";

type OutputContractError = Error & { status?: number };

const WRITE_MODES = new Set([
  "default",
  "alwaysAppend",
  "appendOnlyNewRows",
  "changelog",
  "snapshotDifference",
  "snapshotReplace",
  "snapshotReplaceAndRemove"
]);

function contractError(message: string): OutputContractError {
  const error = new Error(message) as OutputContractError;
  error.status = 422;
  return error;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.flatMap((candidate) => {
    const normalized = nonEmptyString(candidate);
    return normalized ? [normalized] : [];
  });
}

function normalizeExpectation(value: unknown): PipelineDatasetOutputExpectation | null {
  const candidate = record(value);
  const id = nonEmptyString(candidate?.id);
  const kind = nonEmptyString(candidate?.kind);
  if (!candidate || !id || candidate.enabled === false) return null;
  if (kind === "rowCountMinimum" || kind === "rowCountMaximum") {
    return typeof candidate.threshold === "number" && Number.isFinite(candidate.threshold)
      ? { id, kind, threshold: candidate.threshold, enabled: true }
      : null;
  }
  if (kind === "columnNonNull" || kind === "columnUnique") {
    const columnKey = nonEmptyString(candidate.columnKey);
    return columnKey ? { id, kind, columnKey, enabled: true } : null;
  }
  if (kind === "primaryKey") {
    const columnKeys = stringArray(candidate.columnKeys);
    return columnKeys?.length ? { id, kind, columnKeys, enabled: true } : null;
  }
  return null;
}

function normalizeSettings(value: unknown): PipelineDatasetOutputSettings | null {
  const candidate = record(value);
  if (!candidate) return null;
  const schemaCandidate = record(candidate.schema);
  const schemaMode = schemaCandidate?.mode === "configured" ? "configured" : "inherit";
  const columns = Array.isArray(schemaCandidate?.columns)
    ? schemaCandidate.columns.flatMap((value) => {
      const column = record(value);
      const key = typeof column?.key === "string" ? column.key.trim() : "";
      const type = nonEmptyString(column?.type);
      const sourceColumnKey = typeof column?.sourceColumnKey === "string" ? column.sourceColumnKey.trim() : "";
      return type && ((key && sourceColumnKey) || column?.required === true)
        ? [{
            key,
            type,
            sourceColumnKey,
            ...(nonEmptyString(column?.label) ? { label: nonEmptyString(column?.label) } : {}),
            ...(column?.required === true ? { required: true } : {})
          }]
        : [];
    })
    : [];
  const expectations = Array.isArray(candidate.expectations)
    ? candidate.expectations.flatMap((expectation) => {
      const normalized = normalizeExpectation(expectation);
      return normalized ? [normalized] : [];
    })
    : [];
  const writeModeCandidate = record(candidate.writeMode);
  const mode = nonEmptyString(writeModeCandidate?.mode);
  const writeMode = mode && WRITE_MODES.has(mode)
    ? {
        mode: mode as NonNullable<PipelineDatasetOutputSettings["writeMode"]>["mode"],
        ...(stringArray(writeModeCandidate?.primaryKeyColumnKeys)
          ? { primaryKeyColumnKeys: stringArray(writeModeCandidate?.primaryKeyColumnKeys) }
          : {}),
        ...(nonEmptyString(writeModeCandidate?.postFilteringColumnKey)
          ? { postFilteringColumnKey: nonEmptyString(writeModeCandidate?.postFilteringColumnKey) }
          : {})
      }
    : undefined;
  const overwriteCandidate = record(candidate.overwriteDataset);
  const overwriteResourceId = nonEmptyString(overwriteCandidate?.resourceId);
  const overwriteClaimId = nonEmptyString(overwriteCandidate?.claimId);
  const overwriteRequestedAt = nonEmptyString(overwriteCandidate?.requestedAt);
  const overwriteExpectedUpdatedAt = nonEmptyString(overwriteCandidate?.expectedUpdatedAt);
  const overwriteStatus: "requested" | "claimed" = overwriteCandidate?.status === "claimed" ? "claimed" : "requested";
  const overwriteClaimedAt = nonEmptyString(overwriteCandidate?.claimedAt);
  const overwriteDataset = overwriteResourceId && overwriteClaimId && overwriteRequestedAt && overwriteExpectedUpdatedAt
    && (overwriteStatus === "requested" || overwriteClaimedAt)
    ? {
        resourceId: overwriteResourceId,
        claimId: overwriteClaimId,
        status: overwriteStatus,
        requestedAt: overwriteRequestedAt,
        expectedUpdatedAt: overwriteExpectedUpdatedAt,
        ...(overwriteClaimedAt ? { claimedAt: overwriteClaimedAt } : {})
      }
    : undefined;
  const writeFormat = candidate.writeFormat === "parquet" ? "parquet" : "csv";
  return {
    schema: { mode: schemaMode, columns },
    expectations,
    ...(writeMode ? { writeMode } : {}),
    writeFormat,
    ...(overwriteDataset ? { overwriteDataset } : {})
  };
}

export function normalizePipelineDatasetOutputSettings(
  value: unknown
): Record<string, PipelineDatasetOutputSettings> {
  const candidate = record(value);
  if (!candidate) return {};
  return Object.fromEntries(Object.entries(candidate).flatMap(([outputId, settings]) => {
    const normalizedId = outputId.trim();
    const normalized = normalizeSettings(settings);
    return normalizedId && normalized ? [[normalizedId, normalized]] : [];
  }));
}

function comparableType(value: string): string {
  const normalized = value.trim().toLowerCase().replaceAll(/[\s_-]/g, "");
  if (["str", "varchar", "text"].includes(normalized)) return "string";
  if (["int", "integer", "long", "float", "double", "decimal", "number"].includes(normalized)) return "number";
  if (["bool"].includes(normalized)) return "boolean";
  if (["datetime", "date", "timestamp"].includes(normalized)) return "timestamp";
  return normalized;
}

function configuredProjection(
  artifact: PipelineDeploymentArtifact,
  settings: PipelineDatasetOutputSettings
): { columns: PipelinePreviewColumn[]; rows: string[][]; droppedColumnCount: number } {
  const configured = settings.schema?.columns ?? [];
  if (settings.schema?.mode !== "configured") {
    return { columns: artifact.columns, rows: artifact.rows, droppedColumnCount: 0 };
  }
  if (!configured.length) {
    throw contractError(`pipeline output ${artifact.targetId} configured schema requires at least one column`);
  }
  if (configured.some((column) => !column.key.trim())) {
    throw contractError(`pipeline output ${artifact.targetId} configured schema requires every column to have an output name`);
  }
  const duplicate = configured.find((column, index) =>
    configured.findIndex((candidate) => candidate.key === column.key) !== index);
  if (duplicate) throw contractError(`pipeline output ${artifact.targetId} schema has duplicate column ${duplicate.key}`);

  const selected = configured.map((column) => {
    const sourceIndex = artifact.columns.findIndex((candidate) => candidate.key === column.sourceColumnKey);
    if (sourceIndex < 0) {
      if (column.required !== true) return null;
      throw contractError(
        `pipeline output ${artifact.targetId} required schema source column ${column.sourceColumnKey} is unavailable`
      );
    }
    const source = artifact.columns[sourceIndex]!;
    if (comparableType(source.type) !== comparableType(column.type)) {
      throw contractError(
        `pipeline output ${artifact.targetId} schema column ${column.key} expects ${column.type} but source ${source.key} is ${source.type}`
      );
    }
    return {
      sourceIndex,
      column: {
        ...source,
        key: column.key,
        label: column.label ?? column.key,
        type: column.type
      }
    };
  }).filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== null);
  if (!selected.length) {
    throw contractError(`pipeline output ${artifact.targetId} configured schema resolved no available columns`);
  }
  return {
    columns: selected.map((candidate) => candidate.column),
    rows: artifact.rows.map((row) => selected.map((candidate) => row[candidate.sourceIndex] ?? "")),
    droppedColumnCount: Math.max(0, artifact.columns.length - selected.length)
  };
}

export function applyPipelineOutputContracts(
  artifacts: PipelineDeploymentArtifact[],
  settingsByOutputId: Record<string, PipelineDatasetOutputSettings> | undefined
): PipelineDeploymentArtifact[] {
  const settingsMap = settingsByOutputId ?? {};
  return artifacts.map((artifact) => {
    if ((artifact.nodeKind !== "output" && artifact.nodeKind !== "localOutput") || artifact.mediaSetOutput) return artifact;
    const settings = settingsMap[artifact.targetId];
    if (artifact.virtualTableOutput) {
      const expectationDefinitions = (settings?.expectations ?? [])
        .filter((expectation) => expectation.enabled !== false);
      if (!expectationDefinitions.length) return artifact;
      return {
        ...artifact,
        outputContract: {
          schemaMode: "inherit" as const,
          configuredColumnCount: 0,
          droppedColumnCount: 0,
          writeMode: "default" as const,
          expectationDefinitions,
          expectations: []
        },
        provenance: {
          ...artifact.provenance,
          diagnostics: [
            ...artifact.provenance.diagnostics,
            `Virtual Table snapshot configured with ${expectationDefinitions.length} data expectations.`
          ]
        }
      };
    }
    if (!settings) return artifact;
    const projection = configuredProjection(artifact, settings);
    const projected = {
      ...artifact,
      rowCount: projection.rows.length,
      columns: projection.columns,
      rows: projection.rows
    };
    const expectationDefinitions = (settings.expectations ?? [])
      .filter((expectation) => expectation.enabled !== false);
    const writeMode = settings.writeMode?.mode ?? "default";
    const configuredPrimaryKeyColumnKeys = settings.writeMode?.primaryKeyColumnKeys ?? [];
    const keyedModes = new Set([
      "appendOnlyNewRows",
      "snapshotDifference",
      "snapshotReplace",
      "snapshotReplaceAndRemove"
    ]);
    const ontologyPrimaryKeyColumnKey = artifact.ontologyOutput?.primaryKeyColumnKey?.trim();
    const primaryKeyColumnKeys = configuredPrimaryKeyColumnKeys.length
      ? configuredPrimaryKeyColumnKeys
      : keyedModes.has(writeMode) && ontologyPrimaryKeyColumnKey
        ? [ontologyPrimaryKeyColumnKey]
        : [];
    if (keyedModes.has(writeMode) && !primaryKeyColumnKeys.length) {
      throw contractError(`pipeline output ${artifact.targetId} write mode ${writeMode} requires primary key columns`);
    }
    for (const columnKey of primaryKeyColumnKeys) {
      if (!projected.columns.some((column) => column.key === columnKey)) {
        throw contractError(
          `pipeline output ${artifact.targetId} write mode ${writeMode} references unavailable primary key column ${columnKey}`
        );
      }
    }
    const postFilteringColumnKey = settings.writeMode?.postFilteringColumnKey;
    if (writeMode === "snapshotReplaceAndRemove") {
      if (!postFilteringColumnKey) {
        throw contractError(
          `pipeline output ${artifact.targetId} write mode snapshotReplaceAndRemove requires a post-filtering column`
        );
      }
      const postFilteringColumn = projected.columns.find((column) => column.key === postFilteringColumnKey);
      if (!postFilteringColumn || comparableType(postFilteringColumn.type) !== "boolean") {
        throw contractError(
          `pipeline output ${artifact.targetId} post-filtering column ${postFilteringColumnKey} must be boolean`
        );
      }
    }
    return {
      ...projected,
      ...(settings.overwriteDataset ? { datasetTarget: settings.overwriteDataset } : {}),
      outputContract: {
        schemaMode: settings.schema?.mode ?? "inherit",
        configuredColumnCount: settings.schema?.mode === "configured" ? projection.columns.length : 0,
        droppedColumnCount: projection.droppedColumnCount,
        writeMode,
        writeFormat: settings.writeFormat ?? "csv",
        ...(primaryKeyColumnKeys.length ? { primaryKeyColumnKeys } : {}),
        ...(postFilteringColumnKey ? { postFilteringColumnKey } : {}),
        ...(expectationDefinitions.length ? { expectationDefinitions } : {}),
        expectations: []
      },
      provenance: {
        ...projected.provenance,
        diagnostics: [
          ...projected.provenance.diagnostics,
          ...(configuredPrimaryKeyColumnKeys.length === 0 && primaryKeyColumnKeys.length
            ? [`Dataset write primary key inherited from Ontology output column ${primaryKeyColumnKeys[0]}.`]
            : []),
          `Output contract configured with ${expectationDefinitions.length} expectations.`
        ]
      }
    };
  });
}

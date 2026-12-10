import { Checkbox, HTMLSelect, Icon } from "@blueprintjs/core";
import type {
  PipelineDatasetOutputSettings,
  PipelineDatasetOutputWriteMode,
  PipelinePreviewColumn
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  pipelineDatasetOutputParquetUnsupportedColumns,
  pipelineDatasetOutputSettingsForColumns
} from "../outputs/pipelineDatasetOutputSettingsModel";
import { PipelineDatasetOutputExpectationsPanel } from "./PipelineDatasetOutputExpectationsPanel";
import { PipelineDatasetOutputSchemaPanel } from "./PipelineDatasetOutputSchemaPanel";
import { PipelineDatasetOverwritePanel } from "./PipelineDatasetOverwritePanel";

const WRITE_MODES: Array<{ value: PipelineDatasetOutputWriteMode; label: string }> = [
  { value: "default", label: "Default" },
  { value: "alwaysAppend", label: "Always append" },
  { value: "appendOnlyNewRows", label: "Append only new rows" },
  { value: "changelog", label: "Changelog" },
  { value: "snapshotDifference", label: "Snapshot difference" },
  { value: "snapshotReplace", label: "Snapshot replace" },
  { value: "snapshotReplaceAndRemove", label: "Snapshot replace and remove" }
];

const KEYED_WRITE_MODES = new Set<PipelineDatasetOutputWriteMode>([
  "appendOnlyNewRows",
  "snapshotDifference",
  "snapshotReplace",
  "snapshotReplaceAndRemove"
]);

export function PipelineDatasetOutputSettingsPanel({
  columns,
  i18n,
  onChange,
  objectPrimaryKeyColumnKey,
  projectId,
  settings
}: {
  columns: PipelinePreviewColumn[];
  i18n: I18nApi;
  onChange: (settings: PipelineDatasetOutputSettings) => void;
  objectPrimaryKeyColumnKey?: string;
  projectId?: string;
  settings?: PipelineDatasetOutputSettings;
}) {
  const value = pipelineDatasetOutputSettingsForColumns(settings, columns);
  const writeMode = value.writeMode?.mode ?? "default";
  const primaryKeyColumnKeys = value.writeMode?.primaryKeyColumnKeys ?? [];
  const outputColumns = value.schema?.mode === "configured"
    ? value.schema.columns
    : columns;
  const parquetUnsupportedColumns = pipelineDatasetOutputParquetUnsupportedColumns(outputColumns);
  const writeFormat = value.writeFormat ?? "csv";

  return (
    <div className="pipeline-dataset-output-settings">
      <PipelineDatasetOutputSchemaPanel columns={columns} i18n={i18n} onChange={onChange} settings={value} />

      <PipelineDatasetOutputExpectationsPanel
        columns={columns}
        i18n={i18n}
        onChange={onChange}
        settings={value}
      />

      <details>
        <summary>
          <Icon icon="folder-close" />
          <span>{i18n.t("pipeline.outputConfig.configureWriteMode")}</span>
          <Icon icon="tick-circle" />
        </summary>
        <div className="pipeline-dataset-output-settings__body">
          <HTMLSelect
            fill
            onChange={(event) => {
              const mode = event.currentTarget.value as PipelineDatasetOutputWriteMode;
              onChange({
                ...value,
                writeMode: {
                  ...value.writeMode,
                  mode,
                  ...(KEYED_WRITE_MODES.has(mode) && !primaryKeyColumnKeys.length && objectPrimaryKeyColumnKey
                    ? { primaryKeyColumnKeys: [objectPrimaryKeyColumnKey] }
                    : {})
                }
              });
            }}
            options={WRITE_MODES}
            value={writeMode}
          />
          <small>{i18n.t("pipeline.outputConfig.writeModeHelp")}</small>
          {KEYED_WRITE_MODES.has(writeMode) ? (
            <div className="pipeline-dataset-output-settings__keys">
              <strong>{i18n.t("pipeline.outputConfig.primaryKeys")}</strong>
              {outputColumns.map((column) => (
                <Checkbox
                  checked={primaryKeyColumnKeys.includes(column.key)}
                  key={column.key}
                  label={column.label || column.key}
                  onChange={(event) => onChange({
                    ...value,
                    writeMode: {
                      ...value.writeMode,
                      mode: writeMode,
                      primaryKeyColumnKeys: event.currentTarget.checked
                        ? [...primaryKeyColumnKeys, column.key]
                        : primaryKeyColumnKeys.filter((key) => key !== column.key)
                    }
                  })}
                />
              ))}
              {!primaryKeyColumnKeys.length ? (
                <small className="pipeline-dataset-output-settings__error">
                  {i18n.t("pipeline.outputConfig.primaryKeysRequired")}
                </small>
              ) : null}
            </div>
          ) : null}
          {writeMode === "snapshotReplaceAndRemove" ? (
            <label>
              <span>{i18n.t("pipeline.outputConfig.postFilteringColumn")}</span>
              <HTMLSelect
                fill
                onChange={(event) => onChange({
                  ...value,
                  writeMode: {
                    ...value.writeMode,
                    mode: writeMode,
                    postFilteringColumnKey: event.currentTarget.value || undefined
                  }
                })}
                options={[
                  { value: "", label: i18n.t("pipeline.outputConfig.selectBooleanColumn") },
                  ...outputColumns
                    .filter((column) => ["boolean", "bool"].includes(column.type.toLowerCase()))
                    .map((column) => ({ value: column.key, label: column.label || column.key }))
                ]}
                value={value.writeMode?.postFilteringColumnKey ?? ""}
              />
            </label>
          ) : null}
        </div>
      </details>

      <details>
        <summary>
          <Icon icon="edit" />
          <span>{i18n.t("pipeline.outputConfig.configureWriteFormat")}</span>
          <span>{writeFormat === "parquet" ? "Parquet" : "CSV"}</span>
        </summary>
        <div className="pipeline-dataset-output-settings__body">
          <HTMLSelect
            fill
            onChange={(event) => onChange({
              ...value,
              writeFormat: event.currentTarget.value as "csv" | "parquet"
            })}
            options={[
              { value: "csv", label: i18n.t("pipeline.outputConfig.writeFormatCsv") },
              {
                value: "parquet",
                label: i18n.t("pipeline.outputConfig.writeFormatParquet"),
                disabled: parquetUnsupportedColumns.length > 0
              }
            ]}
            value={writeFormat}
          />
          <small>{i18n.t(writeFormat === "parquet"
            ? "pipeline.outputConfig.parquetFormat"
            : "pipeline.outputConfig.csvFormat")}</small>
          {parquetUnsupportedColumns.length ? (
            <small className="pipeline-dataset-output-settings__error">
              {i18n.t("pipeline.outputConfig.parquetUnsupportedColumns", {
                columns: parquetUnsupportedColumns.join(", ")
              } as never)}
            </small>
          ) : null}
        </div>
      </details>

      <PipelineDatasetOverwritePanel
        i18n={i18n}
        onChange={onChange}
        projectId={projectId}
        settings={value}
      />
    </div>
  );
}

import { Checkbox, Icon, NumericInput } from "@blueprintjs/core";
import type {
  PipelineDatasetOutputSettings,
  PipelinePreviewColumn
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  pipelineDatasetOutputSettingsForColumns,
  pipelineDatasetOutputWithExpectation
} from "../outputs/pipelineDatasetOutputSettingsModel";

function boundedRowCount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

export function PipelineDatasetOutputExpectationsPanel({
  columns,
  externalOnly = false,
  i18n,
  onChange,
  settings
}: {
  columns: PipelinePreviewColumn[];
  externalOnly?: boolean;
  i18n: I18nApi;
  onChange: (settings: PipelineDatasetOutputSettings) => void;
  settings?: PipelineDatasetOutputSettings;
}) {
  const value = externalOnly
    ? { expectations: settings?.expectations ?? [] }
    : pipelineDatasetOutputSettingsForColumns(settings, columns);
  const minimum = value.expectations?.find((expectation) =>
    expectation.kind === "rowCountMinimum");
  const maximum = value.expectations?.find((expectation) =>
    expectation.kind === "rowCountMaximum");
  const primaryKey = value.expectations?.find((expectation) =>
    expectation.kind === "primaryKey");
  const primaryKeyColumnKeys = primaryKey?.kind === "primaryKey"
    ? primaryKey.columnKeys
    : [];

  return (
    <details>
      <summary>
        <Icon icon="endorsed" />
        <span>{i18n.t("pipeline.outputConfig.configureExpectations")}</span>
        <Icon icon={(value.expectations?.length ?? 0) ? "tick-circle" : "circle"} />
      </summary>
      <div className="pipeline-dataset-output-settings__body">
        <strong>{i18n.t("pipeline.outputConfig.rowCountExpectation")}</strong>
        <small>{i18n.t("pipeline.outputConfig.rowCountExpectationHelp")}</small>
        <label>
          <span>{i18n.t("pipeline.outputConfig.minimumRows")}</span>
          <NumericInput
            allowNumericCharactersOnly
            min={0}
            onValueChange={(number, text) => onChange(
              pipelineDatasetOutputWithExpectation(
                value,
                {
                  id: "row-count-minimum",
                  kind: "rowCountMinimum",
                  threshold: boundedRowCount(number)
                },
                Boolean(text.trim())
              )
            )}
            placeholder={i18n.t("pipeline.outputConfig.notConfigured")}
            value={minimum?.kind === "rowCountMinimum" ? minimum.threshold : ""}
          />
        </label>
        <label>
          <span>{i18n.t("pipeline.outputConfig.maximumRows")}</span>
          <NumericInput
            allowNumericCharactersOnly
            min={0}
            onValueChange={(number, text) => onChange(
              pipelineDatasetOutputWithExpectation(
                value,
                {
                  id: "row-count-maximum",
                  kind: "rowCountMaximum",
                  threshold: boundedRowCount(number)
                },
                Boolean(text.trim())
              )
            )}
            placeholder={i18n.t("pipeline.outputConfig.notConfigured")}
            value={maximum?.kind === "rowCountMaximum" ? maximum.threshold : ""}
          />
        </label>

        <strong>{i18n.t("pipeline.outputConfig.expectationPrimaryKey")}</strong>
        <small>{i18n.t("pipeline.outputConfig.expectationPrimaryKeyHelp")}</small>
        {columns.map((column) => (
          <Checkbox
            checked={primaryKeyColumnKeys.includes(column.key)}
            key={column.key}
            label={column.label || column.key}
            onChange={(event) => {
              const columnKeys = event.currentTarget.checked
                ? [...primaryKeyColumnKeys, column.key]
                : primaryKeyColumnKeys.filter((key) => key !== column.key);
              onChange(pipelineDatasetOutputWithExpectation(
                value,
                { id: "primary-key", kind: "primaryKey", columnKeys },
                columnKeys.length > 0
              ));
            }}
          />
        ))}
      </div>
    </details>
  );
}

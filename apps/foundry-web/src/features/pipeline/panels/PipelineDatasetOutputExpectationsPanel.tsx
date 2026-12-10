import { Button, Checkbox, HTMLSelect, Icon, NumericInput, Tag } from "@blueprintjs/core";
import { useId, useState } from "react";
import type {
  PipelineDatasetOutputExpectation,
  PipelineDatasetOutputSettings,
  PipelinePreviewColumn
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  pipelineDatasetOutputSettingsForColumns,
  pipelineDatasetOutputWithExpectation
} from "../outputs/pipelineDatasetOutputSettingsModel";

type ColumnExpectation = Extract<PipelineDatasetOutputExpectation, { columnKey: string }>;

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
  const fieldsId = useId();
  const [ruleKind, setRuleKind] = useState<ColumnExpectation["kind"]>("columnNonNull");
  const [columnKey, setColumnKey] = useState("");
  const value: PipelineDatasetOutputSettings = externalOnly
    ? { expectations: settings?.expectations ?? [] }
    : pipelineDatasetOutputSettingsForColumns(settings, columns);
  const outputColumns = value.schema?.mode === "configured"
    ? value.schema.columns.filter((column) => column.key.trim() && column.sourceColumnKey.trim())
    : columns;
  const columnLabels = new Map(outputColumns.map((column) => [column.key, column.label || column.key]));
  const schemaKnown = value.schema?.mode === "configured" || columns.length > 0;
  const active = (value.expectations ?? []).filter((expectation) => expectation.enabled !== false);
  const minimum = active.find((expectation) =>
    expectation.kind === "rowCountMinimum");
  const maximum = active.find((expectation) =>
    expectation.kind === "rowCountMaximum");
  const primaryKey = active.find((expectation) =>
    expectation.kind === "primaryKey");
  const primaryKeyColumnKeys = primaryKey?.kind === "primaryKey"
    ? primaryKey.columnKeys
    : [];
  const columnRules = active.filter((rule): rule is ColumnExpectation =>
    rule.kind === "columnNonNull" || rule.kind === "columnUnique");
  const configuredColumnKeys = new Set(columnRules
    .filter((rule) => rule.kind === ruleKind).map((rule) => rule.columnKey));
  const availableColumns = [...columnLabels].filter(([key]) => !configuredColumnKeys.has(key));
  const selectedColumn = availableColumns.some(([key]) => key === columnKey) ? columnKey : "";
  const primaryKeyChoices = new Map(columnLabels);
  for (const key of primaryKeyColumnKeys) {
    if (!primaryKeyChoices.has(key)) primaryKeyChoices.set(key, key);
  }

  return (
    <details>
      <summary>
        <Icon icon="endorsed" />
        <span>{i18n.t("pipeline.outputConfig.configureExpectations")}</span>
        <Tag className="pipeline-dataset-expectation-count" minimal>{i18n.number(active.length)}</Tag>
      </summary>
      <div className="pipeline-dataset-output-settings__body pipeline-dataset-expectations">
        <section className="pipeline-dataset-expectations__group">
          <strong>{i18n.t("pipeline.outputConfig.rowCountExpectation")}</strong>
          <small>{i18n.t("pipeline.outputConfig.rowCountExpectationHelp")}</small>
          <div className="pipeline-dataset-expectations__bounds">
            <label htmlFor={`${fieldsId}-minimum`}>
              <span id={`${fieldsId}-minimum-label`}>{i18n.t("pipeline.outputConfig.minimumRows")}</span>
              <NumericInput
                allowNumericCharactersOnly
                aria-labelledby={`${fieldsId}-minimum-label`}
                fill
                id={`${fieldsId}-minimum`}
                min={0}
                onValueChange={(number, text) => onChange(
                  pipelineDatasetOutputWithExpectation(
                    value,
                    {
                      id: minimum?.id ?? "row-count-minimum",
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
            <label htmlFor={`${fieldsId}-maximum`}>
              <span id={`${fieldsId}-maximum-label`}>{i18n.t("pipeline.outputConfig.maximumRows")}</span>
              <NumericInput
                allowNumericCharactersOnly
                aria-labelledby={`${fieldsId}-maximum-label`}
                fill
                id={`${fieldsId}-maximum`}
                min={0}
                onValueChange={(number, text) => onChange(
                  pipelineDatasetOutputWithExpectation(
                    value,
                    {
                      id: maximum?.id ?? "row-count-maximum",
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
          </div>
          {minimum?.kind === "rowCountMinimum" && maximum?.kind === "rowCountMaximum"
            && minimum.threshold > maximum.threshold ? (
              <small className="pipeline-dataset-output-settings__error" role="alert">
                {i18n.t("pipeline.outputConfig.expectationRowRangeInvalid")}
              </small>
            ) : null}
        </section>

        <section className="pipeline-dataset-expectations__group">
          <strong>{i18n.t("pipeline.outputConfig.expectationPrimaryKey")}</strong>
          <small>{i18n.t("pipeline.outputConfig.expectationPrimaryKeyHelp")}</small>
          <div className="pipeline-dataset-expectations__keys">
            {[...primaryKeyChoices].map(([key, label]) => (
              <Checkbox
                checked={primaryKeyColumnKeys.includes(key)}
                key={key}
                label={schemaKnown && !columnLabels.has(key)
                  ? i18n.t("pipeline.outputConfig.expectationUnavailableColumn", { column: label })
                  : label}
                onChange={(event) => {
                  const columnKeys = event.currentTarget.checked
                    ? [...primaryKeyColumnKeys, key]
                    : primaryKeyColumnKeys.filter((candidate) => candidate !== key);
                  onChange(pipelineDatasetOutputWithExpectation(
                    value,
                    { id: primaryKey?.id ?? "primary-key", kind: "primaryKey", columnKeys },
                    columnKeys.length > 0
                  ));
                }}
              />
            ))}
          </div>
        </section>

        <section className="pipeline-dataset-expectations__group">
          <strong>{i18n.t("pipeline.outputConfig.expectationColumnChecks")}</strong>
          {columnRules.map((rule) => {
            const column = columnLabels.get(rule.columnKey) ?? rule.columnKey;
            const description = i18n.t(
              rule.kind === "columnNonNull"
                ? "pipeline.deployPanel.expectation.columnNonNull"
                : "pipeline.deployPanel.expectation.columnUnique",
              { columns: column }
            );
            return (
              <div className="pipeline-dataset-expectation-rule" key={rule.id}>
                <span>
                  {description}
                  {schemaKnown && !columnLabels.has(rule.columnKey) ? (
                    <small className="pipeline-dataset-output-settings__error">
                      {i18n.t("pipeline.outputConfig.expectationUnavailableColumn", { column: rule.columnKey })}
                    </small>
                  ) : null}
                </span>
                <Button
                  aria-label={`${i18n.t("common.remove")} ${description}`}
                  icon="trash"
                  minimal
                  onClick={() => onChange(pipelineDatasetOutputWithExpectation(value, rule, false))}
                  small
                />
              </div>
            );
          })}
          {outputColumns.length ? (
            <div className="pipeline-dataset-expectations__add">
              <label htmlFor={`${fieldsId}-rule`}>
              <span id={`${fieldsId}-rule-label`}>{i18n.t("pipeline.outputConfig.expectationRuleType")}</span>
                <HTMLSelect
                aria-labelledby={`${fieldsId}-rule-label`}
                  fill
                  id={`${fieldsId}-rule`}
                  onChange={(event) => {
                    setRuleKind(event.currentTarget.value === "columnUnique" ? "columnUnique" : "columnNonNull");
                    setColumnKey("");
                  }}
                  value={ruleKind}
                >
                  <option value="columnNonNull">{i18n.t("pipeline.outputConfig.expectationNonNull")}</option>
                  <option value="columnUnique">{i18n.t("pipeline.outputConfig.expectationUnique")}</option>
                </HTMLSelect>
              </label>
              <label htmlFor={`${fieldsId}-column`}>
              <span id={`${fieldsId}-column-label`}>{i18n.t("pipeline.outputConfig.expectationOutputColumn")}</span>
                <HTMLSelect
                aria-labelledby={`${fieldsId}-column-label`}
                  disabled={!availableColumns.length}
                  fill
                  id={`${fieldsId}-column`}
                  onChange={(event) => setColumnKey(event.currentTarget.value)}
                  value={selectedColumn}
                >
                  <option value="">{i18n.t("pipeline.outputConfig.notConfigured")}</option>
                  {availableColumns.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </HTMLSelect>
              </label>
              <Button
                disabled={!selectedColumn}
                icon="add"
                intent="primary"
                onClick={() => {
                  const id = `${ruleKind}:${selectedColumn}`;
                  onChange(pipelineDatasetOutputWithExpectation(value, { id, kind: ruleKind, columnKey: selectedColumn }, true));
                  setColumnKey("");
                }}
                text={i18n.t("pipeline.outputConfig.expectationAddRule")}
              />
            </div>
          ) : (
            <small role="status">{i18n.t("pipeline.outputConfig.expectationNoColumns")}</small>
          )}
        </section>
      </div>
    </details>
  );
}

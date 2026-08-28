import { Button, Checkbox, HTMLSelect, InputGroup } from "@blueprintjs/core";
import type {
  PipelineDatasetOutputSchemaColumn,
  PipelineDatasetOutputSettings,
  PipelinePreviewColumn
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  pipelineDatasetOutputSchemaColumnError,
  pipelineDatasetOutputWithMovedSchemaColumn,
  pipelineDatasetOutputWithoutSchemaColumn,
  pipelineDatasetOutputWithSchemaColumn
} from "../outputs/pipelineDatasetOutputSettingsModel";

const OUTPUT_TYPES = ["String", "Integer", "Long", "Double", "Boolean", "Date", "Timestamp"];

export function PipelineDatasetOutputSchemaRow({
  column,
  columns,
  i18n,
  index,
  inputs,
  onChange,
  settings
}: {
  column: PipelineDatasetOutputSchemaColumn;
  columns: PipelineDatasetOutputSchemaColumn[];
  i18n: I18nApi;
  index: number;
  inputs: PipelinePreviewColumn[];
  onChange: (settings: PipelineDatasetOutputSettings) => void;
  settings: PipelineDatasetOutputSettings;
}) {
  const error = pipelineDatasetOutputSchemaColumnError(column, index, columns, inputs);
  const source = inputs.find((candidate) => candidate.key === column.sourceColumnKey);
  return (
    <div className={`pipeline-output-schema-row${error ? " has-error" : ""}`}>
      <InputGroup
        aria-label={i18n.t("pipeline.outputConfig.outputColumnName")}
        onChange={(event) => onChange(pipelineDatasetOutputWithSchemaColumn(settings, index, {
          key: event.currentTarget.value,
          label: event.currentTarget.value
        }))}
        value={column.key}
      />
      <HTMLSelect
        aria-label={i18n.t("pipeline.outputConfig.sourceColumn")}
        fill
        onChange={(event) => {
          const nextSource = inputs.find((candidate) => candidate.key === event.currentTarget.value);
          onChange(pipelineDatasetOutputWithSchemaColumn(settings, index, {
            sourceColumnKey: event.currentTarget.value,
            ...(nextSource ? { type: nextSource.type } : {})
          }));
        }}
        options={[
          { value: "", label: i18n.t("pipeline.outputConfig.unmappedColumn") },
          ...inputs.map((input) => ({ value: input.key, label: input.label || input.key }))
        ]}
        value={column.sourceColumnKey}
      />
      <HTMLSelect
        aria-label={i18n.t("pipeline.outputConfig.outputColumnType")}
        fill
        onChange={(event) => onChange(pipelineDatasetOutputWithSchemaColumn(settings, index, {
          type: event.currentTarget.value
        }))}
        options={[...new Set([...OUTPUT_TYPES, source?.type, column.type].filter(Boolean) as string[])]}
        value={column.type}
      />
      <Checkbox
        checked={column.required === true}
        label={i18n.t("pipeline.outputConfig.schemaRequired")}
        onChange={(event) => onChange(pipelineDatasetOutputWithSchemaColumn(settings, index, {
          required: event.currentTarget.checked
        }))}
      />
      <div className="pipeline-output-schema-row__actions">
        <Button aria-label={i18n.t("pipeline.outputConfig.moveColumnUp")} disabled={index === 0} icon="arrow-up" minimal onClick={() =>
          onChange(pipelineDatasetOutputWithMovedSchemaColumn(settings, index, -1))} small />
        <Button aria-label={i18n.t("pipeline.outputConfig.moveColumnDown")} disabled={index === columns.length - 1} icon="arrow-down" minimal onClick={() =>
          onChange(pipelineDatasetOutputWithMovedSchemaColumn(settings, index, 1))} small />
        <Button aria-label={i18n.t("pipeline.outputConfig.removeColumn")} icon="trash" intent="danger" minimal onClick={() =>
          onChange(pipelineDatasetOutputWithoutSchemaColumn(settings, index))} small />
      </div>
      {error ? (
        <small className="pipeline-dataset-output-settings__error">
          {i18n.t(`pipeline.outputConfig.schemaError.${error}`)}
        </small>
      ) : null}
    </div>
  );
}

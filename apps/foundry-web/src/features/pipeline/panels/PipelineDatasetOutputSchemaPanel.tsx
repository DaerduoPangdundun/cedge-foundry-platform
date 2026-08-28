import { useMemo, useState } from "react";
import { Button, Checkbox, Icon, InputGroup } from "@blueprintjs/core";
import type { PipelineDatasetOutputSettings, PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  pipelineDatasetOutputSchemaColumnError,
  pipelineDatasetOutputSchemaStatus,
  pipelineDatasetOutputWithAddedColumn,
  pipelineDatasetOutputWithSchemaMode,
  pipelineDatasetOutputWithUpdatedSchema
} from "../outputs/pipelineDatasetOutputSettingsModel";
import { PipelineDatasetOutputSchemaRow } from "./PipelineDatasetOutputSchemaRow";

export function PipelineDatasetOutputSchemaPanel({ columns, i18n, onChange, settings }: {
  columns: PipelinePreviewColumn[];
  i18n: I18nApi;
  onChange: (settings: PipelineDatasetOutputSettings) => void;
  settings: PipelineDatasetOutputSettings;
}) {
  const [query, setQuery] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const configured = settings.schema?.mode === "configured";
  const schemaColumns = settings.schema?.columns ?? [];
  const status = pipelineDatasetOutputSchemaStatus(settings, columns);
  const visible = useMemo(() => schemaColumns.map((column, index) => ({ column, index }))
    .filter(({ column, index }) => {
      const matchesQuery = !query.trim() || [column.key, column.sourceColumnKey, column.type]
        .some((value) => value.toLowerCase().includes(query.trim().toLowerCase()));
      const error = pipelineDatasetOutputSchemaColumnError(column, index, schemaColumns, columns);
      return matchesQuery && (!errorsOnly || Boolean(error));
    }), [columns, errorsOnly, query, schemaColumns]);

  return (
    <details>
      <summary>
        <Icon icon="properties" />
        <span>{i18n.t("pipeline.outputConfig.configureSchema")}</span>
        <Icon icon={status.errorCount ? "error" : configured ? "tick-circle" : "inheritance"} />
      </summary>
      <div className="pipeline-dataset-output-settings__body pipeline-output-schema-editor">
        <Checkbox
          checked={configured}
          label={i18n.t("pipeline.outputConfig.schemaConfigured")}
          onChange={(event) => onChange(pipelineDatasetOutputWithSchemaMode(
            settings,
            event.currentTarget.checked ? "configured" : "inherit",
            columns
          ))}
        />
        {!configured ? <small>{i18n.t("pipeline.outputConfig.schemaInherited")}</small> : (
          <>
            <div className="pipeline-output-schema-editor__status">
              <span>{i18n.t("pipeline.outputConfig.columnsMapped", {
                mapped: i18n.number(status.mapped), total: i18n.number(status.total)
              })}</span>
              {status.dropped ? <span>{i18n.t("pipeline.outputConfig.columnsDropped", {
                count: i18n.number(status.dropped)
              })}</span> : null}
              {status.errorCount ? <span className="pipeline-dataset-output-settings__error">
                {i18n.t("pipeline.outputConfig.schemaErrors", { count: i18n.number(status.errorCount) })}
              </span> : null}
            </div>
            <div className="pipeline-output-schema-editor__toolbar">
              <Button icon="refresh" onClick={() => onChange(
                pipelineDatasetOutputWithUpdatedSchema(settings, columns)
              )} small>{i18n.t("pipeline.outputConfig.useUpdatedSchema")}</Button>
              <Button icon="add" onClick={() => onChange(
                pipelineDatasetOutputWithAddedColumn(settings)
              )} small>{i18n.t("pipeline.outputConfig.addColumn")}</Button>
            </div>
            <InputGroup leftIcon="search" onChange={(event) => setQuery(event.currentTarget.value)}
              placeholder={i18n.t("pipeline.outputConfig.searchColumns")} value={query} />
            <Checkbox checked={errorsOnly} label={i18n.t("pipeline.outputConfig.showErrorsOnly")}
              onChange={(event) => setErrorsOnly(event.currentTarget.checked)} />
            <div className="pipeline-output-schema-editor__columns">
              {visible.map(({ column, index }) => (
                <PipelineDatasetOutputSchemaRow column={column} columns={schemaColumns} i18n={i18n}
                  index={index} inputs={columns} key={`${index}:${column.key}`}
                  onChange={onChange} settings={settings} />
              ))}
            </div>
          </>
        )}
      </div>
    </details>
  );
}

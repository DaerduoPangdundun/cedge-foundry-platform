import { HTMLSelect, Icon, InputGroup } from "@blueprintjs/core";
import type { PipelineOntologyOutputDefinition, PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { pipelineObjectTypeOutputIssues } from "../outputs/pipelineObjectTypeOutputModel";

export function PipelineObjectTypeOutputSettingsPanel({
  columns,
  definition,
  i18n,
  onChange
}: {
  columns: PipelinePreviewColumn[];
  definition: PipelineOntologyOutputDefinition;
  i18n: I18nApi;
  onChange: (definition: PipelineOntologyOutputDefinition) => void;
}) {
  const issues = pipelineObjectTypeOutputIssues(definition, columns);
  return (
    <details className="pipeline-object-type-output-settings" open>
      <summary>
        <Icon icon="cube" />
        <span>{i18n.t("pipeline.objectOutput.configure")}</span>
        <Icon icon={issues.length ? "error" : "tick-circle"} />
      </summary>
      <div className="pipeline-dataset-output-settings__body">
        <label>
          <span>{i18n.t("pipeline.objectOutput.apiId")}</span>
          <InputGroup
            intent={issues.includes("id") ? "danger" : "none"}
            onChange={(event) => onChange({ ...definition, objectTypeId: event.currentTarget.value })}
            placeholder={i18n.t("pipeline.objectOutput.apiIdPlaceholder")}
            value={definition.objectTypeId ?? ""}
          />
        </label>
        <label>
          <span>{i18n.t("pipeline.objectOutput.name")}</span>
          <InputGroup
            intent={issues.includes("name") ? "danger" : "none"}
            onChange={(event) => onChange({ ...definition, objectTypeName: event.currentTarget.value })}
            value={definition.objectTypeName}
          />
        </label>
        <label>
          <span>{i18n.t("pipeline.objectOutput.pluralName")}</span>
          <InputGroup
            onChange={(event) => onChange({ ...definition, objectTypePluralName: event.currentTarget.value || undefined })}
            value={definition.objectTypePluralName ?? ""}
          />
        </label>
        <label>
          <span>{i18n.t("pipeline.objectOutput.primaryKey")}</span>
          <HTMLSelect
            className={issues.includes("primaryKey") ? "pipeline-object-type-output-settings__invalid" : undefined}
            fill
            onChange={(event) => onChange({ ...definition, primaryKeyColumnKey: event.currentTarget.value || undefined })}
            options={[
              { value: "", label: i18n.t("pipeline.objectOutput.selectPrimaryKey") },
              ...columns.map((column) => ({ value: column.key, label: column.label || column.key }))
            ]}
            value={definition.primaryKeyColumnKey ?? ""}
          />
        </label>
        {issues.length ? (
          <small className="pipeline-dataset-output-settings__error">
            {i18n.t("pipeline.objectOutput.requiredHelp")}
          </small>
        ) : (
          <small>{i18n.t("pipeline.objectOutput.deployHelp")}</small>
        )}
      </div>
    </details>
  );
}

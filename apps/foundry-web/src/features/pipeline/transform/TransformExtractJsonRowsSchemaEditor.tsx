import { Button, Icon } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import type { TransformDraft } from "./pipelineTransformDraftModel";

export function TransformExtractJsonRowsSchemaEditor({
  draft,
  i18n,
  setDraft
}: {
  draft: TransformDraft | null;
  i18n: I18nApi;
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
}) {
  if (!draft || draft.kind !== "extractJsonRows") return null;
  return (
    <>
      <label className="pipeline-transform-json-file-schema-label">
        {i18n.t("pipeline.transform.schema")} *
        <Icon icon="help" />
      </label>
      <div className="pipeline-transform-json-file-schema">
        <select aria-label={i18n.t("pipeline.transform.schema")} value="Struct" onChange={() => undefined}>
          <option>Struct</option>
        </select>
        <div className="pipeline-transform-json-file-fields">
          {draft.flattenFields.map((field, index) => (
            <div className="pipeline-transform-json-file-field" key={`${field.key}-${index}`}>
              <label>{i18n.t("pipeline.transform.schemaFieldName")}</label>
              <input
                aria-label={i18n.t("pipeline.transform.schemaFieldName")}
                value={field.key}
                onChange={(event) => setDraft((current) => {
                  if (!current || current.kind !== "extractJsonRows") return current;
                  return {
                    ...current,
                    flattenFields: current.flattenFields.map((currentField, fieldIndex) => fieldIndex === index
                      ? { ...currentField, key: event.currentTarget.value }
                      : currentField)
                  };
                })}
              />
              <label>{i18n.t("pipeline.transform.schemaFieldType")}</label>
              <select
                aria-label={i18n.t("pipeline.transform.schemaFieldType")}
                value={field.type}
                onChange={(event) => setDraft((current) => {
                  if (!current || current.kind !== "extractJsonRows") return current;
                  return {
                    ...current,
                    flattenFields: current.flattenFields.map((currentField, fieldIndex) => fieldIndex === index
                      ? { ...currentField, type: event.currentTarget.value }
                      : currentField)
                  };
                })}
              >
                {["String", "Long", "Double", "Boolean", "Struct", "Array"].map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
              <Button aria-label={i18n.t("pipeline.transform.moveStep")} icon="drag-handle-vertical" minimal small />
              <Button
                aria-label={i18n.t("pipeline.transform.deleteStep")}
                icon="trash"
                minimal
                onClick={() => setDraft((current) => current && current.kind === "extractJsonRows"
                  ? { ...current, flattenFields: current.flattenFields.filter((_, fieldIndex) => fieldIndex !== index) }
                  : current)}
                small
              />
            </div>
          ))}
        </div>
        <Button
          icon="add"
          onClick={() => setDraft((current) => current && current.kind === "extractJsonRows"
            ? { ...current, flattenFields: [...current.flattenFields, { key: "", type: "String" }] }
            : current)}
          small
        >
          {i18n.t("pipeline.transform.addField")}
        </Button>
      </div>
      <label className="pipeline-transform-json-file-toggle">
        <input
          checked={draft.allowJsonMultiline}
          type="checkbox"
          onChange={(event) => setDraft((current) => current && current.kind === "extractJsonRows"
            ? { ...current, allowJsonMultiline: event.currentTarget.checked }
            : current)}
        />
        <span>{i18n.t("pipeline.transform.allowJsonMultiline")}</span>
        <Icon icon="help" />
      </label>
    </>
  );
}

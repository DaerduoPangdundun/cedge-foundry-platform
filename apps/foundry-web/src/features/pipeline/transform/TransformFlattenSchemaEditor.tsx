import { Button } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import type { TransformDraft } from "./pipelineTransformDraftModel";

export function TransformFlattenSchemaEditor({
  draft,
  i18n,
  setDraft
}: {
  draft: TransformDraft | null;
  i18n: I18nApi;
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
}) {
  if (!draft || draft.kind !== "flattenStruct" || !draft.flattenFields.length) return null;
  return (
    <>
      <label>{i18n.t("pipeline.transform.schema")} *</label>
      <div className="pipeline-transform-schema-editor">
        <select aria-label={i18n.t("pipeline.transform.schema")} value="Struct" onChange={() => undefined}>
          <option>Struct</option>
        </select>
        <div className="pipeline-transform-schema-fields">
          {draft.flattenFields.map((field, index) => (
            <div className="pipeline-transform-schema-field" key={`${field.key}-${index}`}>
              <label>{i18n.t("pipeline.transform.schemaFieldName")}</label>
              <input
                aria-label={i18n.t("pipeline.transform.schemaFieldName")}
                value={field.key}
                onChange={(event) => setDraft((current) => {
                  if (!current || current.kind !== "flattenStruct") return current;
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
                  if (!current || current.kind !== "flattenStruct") return current;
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
                onClick={() => setDraft((current) => current && current.kind === "flattenStruct"
                  ? { ...current, flattenFields: current.flattenFields.filter((_, fieldIndex) => fieldIndex !== index) }
                  : current)}
                small
              />
            </div>
          ))}
        </div>
        <Button
          icon="add"
          onClick={() => setDraft((current) => current && current.kind === "flattenStruct"
            ? { ...current, flattenFields: [...current.flattenFields, { key: "", type: "String" }] }
            : current)}
          small
        >
          {i18n.t("pipeline.transform.addField")}
        </Button>
      </div>
      <label>{i18n.t("pipeline.transform.maxDepth")} *</label>
      <input
        aria-label={i18n.t("pipeline.transform.maxDepth")}
        min={1}
        type="number"
        value={draft.maxDepth}
        onChange={(event) => setDraft((current) => current && current.kind === "flattenStruct"
          ? { ...current, maxDepth: Number(event.currentTarget.value) || 1 }
          : current)}
      />
      <label>{i18n.t("pipeline.transform.columnPrefix")} *</label>
      <div className="pipeline-transform-prefix-field">
        <input
          aria-label={i18n.t("pipeline.transform.columnPrefix")}
          placeholder={i18n.t("pipeline.transform.emptyString")}
          value={draft.columnPrefix}
          onChange={(event) => setDraft((current) => current && current.kind === "flattenStruct" ? { ...current, columnPrefix: event.currentTarget.value } : current)}
        />
        <Button aria-label={i18n.t("pipeline.more")} icon="more" minimal small />
      </div>
      <label>{i18n.t("pipeline.transform.separator")} *</label>
      <div className="pipeline-transform-prefix-field">
        <input
          aria-label={i18n.t("pipeline.transform.separator")}
          value={draft.separator}
          onChange={(event) => setDraft((current) => current && current.kind === "flattenStruct" ? { ...current, separator: event.currentTarget.value } : current)}
        />
        <Button aria-label={i18n.t("pipeline.more")} icon="more" minimal small />
      </div>
    </>
  );
}

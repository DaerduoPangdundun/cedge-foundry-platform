import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { transformDraftTitle } from "./pipelineTransformEditorLabels";
import { type TransformDraft } from "./pipelineTransformDraftModel";
import { TransformDraftCardHeader } from "./TransformDraftCardHeader";
import { TransformDraftFooter } from "./TransformDraftFooter";

export function TransformArrayElementsToColumnsDraftCard({
  activeColumns,
  draft,
  i18n,
  onApply,
  setDraft
}: {
  activeColumns: PipelinePreviewColumn[];
  draft: TransformDraft | null;
  i18n: I18nApi;
  onApply: () => void;
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
}) {
  if (!draft || draft.kind !== "arrayElementsToColumns") return null;
  const arrayColumns = activeColumns.filter((column) => column.type.toLowerCase().includes("array"));

  return (
    <section className="pipeline-transform-draft-card">
      <TransformDraftCardHeader i18n={i18n} title={transformDraftTitle(draft, i18n).toUpperCase()} onClose={() => setDraft(null)} />
      <div className="pipeline-transform-draft-body">
        <button className="pipeline-transform-kind-select" type="button">
          <Icon icon="function" />
          <span>{transformDraftTitle(draft, i18n)}</span>
          <Icon icon="caret-down" />
        </button>
        <div className="pipeline-transform-draft-grid">
          <label>{i18n.t("pipeline.transform.array")}</label>
          <select
            aria-label={i18n.t("pipeline.transform.array")}
            value={draft.columnKey}
            onChange={(event) => setDraft((current) => current && current.kind === "arrayElementsToColumns"
              ? { ...current, columnKey: event.currentTarget.value }
              : current)}
          >
            {(arrayColumns.length ? arrayColumns : activeColumns).map((column) => (
              <option key={column.key} value={column.key}>{column.label}</option>
            ))}
          </select>
          <small>{i18n.t("pipeline.transform.arrayElementsToColumns.arrayDescription")}</small>
          <label>{i18n.t("pipeline.transform.columnsToExtract")}</label>
          <div className="pipeline-transform-list-field">
            {draft.arrayElementsToColumnsOutputColumns.map((columnName, index) => {
              const outputModeKey = activeColumns.some((column) => column.key === columnName)
                ? "pipeline.transform.replace"
                : "pipeline.transform.newColumn";
              return (
                <div className="pipeline-transform-list-row" key={index}>
                  <InputGroup
                    aria-label={i18n.t("pipeline.transform.columnName")}
                    placeholder={i18n.t("pipeline.transform.columnNamePlaceholder")}
                    value={columnName}
                    onChange={(event) => setDraft((current) => current && current.kind === "arrayElementsToColumns"
                      ? {
                          ...current,
                          arrayElementsToColumnsOutputColumns: current.arrayElementsToColumnsOutputColumns.map((value, itemIndex) =>
                            itemIndex === index ? event.currentTarget.value : value)
                        }
                      : current)}
                  />
                  <Tag minimal>{i18n.t(outputModeKey)}</Tag>
                  <Button
                    minimal
                    icon="trash"
                    aria-label={i18n.t("pipeline.transform.removeColumn")}
                    onClick={() => setDraft((current) => current && current.kind === "arrayElementsToColumns"
                      ? {
                          ...current,
                          arrayElementsToColumnsOutputColumns: current.arrayElementsToColumnsOutputColumns.filter((_, itemIndex) => itemIndex !== index)
                        }
                      : current)}
                  />
                </div>
              );
            })}
            <Button
              minimal
              icon="plus"
              text={i18n.t("pipeline.transform.addValue")}
              onClick={() => setDraft((current) => current && current.kind === "arrayElementsToColumns"
                ? {
                    ...current,
                    arrayElementsToColumnsOutputColumns: [
                      ...current.arrayElementsToColumnsOutputColumns,
                      `column_${current.arrayElementsToColumnsOutputColumns.length + 1}`
                    ]
                  }
                : current)}
            />
          </div>
        </div>
        <TransformDraftFooter i18n={i18n} onApply={onApply} />
      </div>
    </section>
  );
}

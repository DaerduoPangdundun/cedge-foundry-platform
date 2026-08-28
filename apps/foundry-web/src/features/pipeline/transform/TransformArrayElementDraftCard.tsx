import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { columnIconForType } from "./pipelineTransformCatalog";
import { transformDraftTitle } from "./pipelineTransformEditorLabels";
import { columnLabel, type TransformDraft } from "./pipelineTransformDraftModel";
import { TransformDraftCardHeader } from "./TransformDraftCardHeader";
import { TransformDraftFooter } from "./TransformDraftFooter";

export function TransformArrayElementDraftCard({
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
  if (!draft || draft.kind !== "transformArrayElement") return null;
  const selectedColumnLabel = columnLabel(activeColumns, draft.columnKey);
  const outputModeKey = activeColumns.some((column) => column.key === draft.arrayElementOutputColumn)
    ? "pipeline.transform.replace"
    : "pipeline.transform.newColumn";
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
            onChange={(event) => setDraft((current) => current && current.kind === "transformArrayElement"
              ? { ...current, columnKey: event.currentTarget.value }
              : current)}
          >
            {(arrayColumns.length ? arrayColumns : activeColumns).map((column) => (
              <option key={column.key} value={column.key}>{column.label}</option>
            ))}
          </select>
          <span className="pipeline-transform-output-arrow">{"->"}</span>
          <InputGroup
            aria-label={i18n.t("pipeline.transform.outputColumn")}
            value={draft.arrayElementOutputColumn}
            onChange={(event) => setDraft((current) => current && current.kind === "transformArrayElement"
              ? { ...current, arrayElementOutputColumn: event.currentTarget.value }
              : current)}
          />
          <Tag minimal>{i18n.t(outputModeKey)}</Tag>
          <label>{i18n.t("pipeline.transform.expressionToApply")}</label>
          <button className="pipeline-transform-kind-select" type="button">
            <Icon icon="function" />
            <span>{i18n.t("pipeline.transform.function.regexReplace")}</span>
            <Icon icon="caret-down" />
          </button>
          <small>{i18n.t("pipeline.transform.expressionToApplyDescription")}</small>
          <label>{i18n.t("pipeline.transform.expression")}</label>
          <div className="pipeline-transform-expression-field">
            <button className="pipeline-transform-expression-trigger" type="button">
              <Tag minimal icon={selectedColumnLabel ? columnIconForType("String") : "citation"}>{draft.arrayElementExpressionColumn || "element"}</Tag>
              <Icon icon="caret-down" />
            </button>
          </div>
          <label>{i18n.t("pipeline.transform.pattern")}</label>
          <InputGroup
            aria-label={i18n.t("pipeline.transform.pattern")}
            value={draft.arrayElementPattern}
            onChange={(event) => setDraft((current) => current && current.kind === "transformArrayElement"
              ? { ...current, arrayElementPattern: event.currentTarget.value }
              : current)}
          />
          <label>{i18n.t("pipeline.transform.replaceWith")}</label>
          <InputGroup
            aria-label={i18n.t("pipeline.transform.replaceWith")}
            value={draft.arrayElementReplacement}
            onChange={(event) => setDraft((current) => current && current.kind === "transformArrayElement"
              ? { ...current, arrayElementReplacement: event.currentTarget.value }
              : current)}
          />
          <small>{i18n.t("pipeline.transform.regexReplaceDescription")}</small>
        </div>
        <TransformDraftFooter i18n={i18n} onApply={onApply} />
      </div>
    </section>
  );
}

import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { columnIconForType } from "./pipelineTransformCatalog";
import { transformDraftTitle } from "./pipelineTransformEditorLabels";
import { columnLabel, type TransformDraft } from "./pipelineTransformDraftModel";
import { TransformDraftCardHeader } from "./TransformDraftCardHeader";
import { TransformDraftFooter } from "./TransformDraftFooter";

export function TransformSplitStringDraftCard({
  activeColumns,
  draft,
  i18n,
  onApply,
  onClose,
  setDraft
}: {
  activeColumns: PipelinePreviewColumn[];
  draft: TransformDraft | null;
  i18n: I18nApi;
  onApply: () => void;
  onClose: () => void;
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
}) {
  if (!draft || draft.kind !== "splitString") return null;
  const selectedColumnLabel = columnLabel(activeColumns, draft.columnKey);
  const outputModeKey = activeColumns.some((column) => column.key === draft.splitOutputColumn)
    ? "pipeline.transform.replace"
    : "pipeline.transform.newColumn";
  const expressionQuery = draft.expressionQuery.trim().toLowerCase();
  const expressionColumns = [...activeColumns]
    .sort((left, right) => left.label.localeCompare(right.label))
    .filter((column) =>
      !expressionQuery
      || column.key.toLowerCase().includes(expressionQuery)
      || column.label.toLowerCase().includes(expressionQuery)
    );

  return (
    <section className="pipeline-transform-draft-card">
      <TransformDraftCardHeader i18n={i18n} title={transformDraftTitle(draft, i18n).toUpperCase()} onClose={onClose} />
      <div className="pipeline-transform-draft-body">
        <button className="pipeline-transform-kind-select" type="button">
          <Icon icon="function" />
          <span>{transformDraftTitle(draft, i18n)}</span>
          <Icon icon="caret-down" />
        </button>
        <div className="pipeline-transform-draft-grid">
          <label>{i18n.t("pipeline.transform.expression")}</label>
          <div className="pipeline-transform-expression-field">
            {selectedColumnLabel ? (
              <button
                className="pipeline-transform-expression-trigger"
                type="button"
                onClick={() => setDraft((current) => current && current.kind === "splitString"
                  ? { ...current, expressionOpen: !current.expressionOpen, expressionQuery: "" }
                  : current)}
              >
                <Tag minimal icon="citation">{selectedColumnLabel}</Tag>
                <Icon icon="caret-down" />
              </button>
            ) : (
              <div className="pipeline-transform-expression-search">
                <input
                  aria-label={i18n.t("pipeline.transform.expression")}
                  placeholder={i18n.t("pipeline.transform.searchExpression")}
                  value={draft.expressionQuery}
                  onChange={(event) => setDraft((current) => current && current.kind === "splitString"
                    ? { ...current, expressionQuery: event.currentTarget.value, expressionOpen: true }
                    : current)}
                  onFocus={() => setDraft((current) => current && current.kind === "splitString" ? { ...current, expressionOpen: true } : current)}
                />
                <button
                  aria-label={i18n.t("pipeline.transform.searchExpression")}
                  type="button"
                  onClick={() => setDraft((current) => current && current.kind === "splitString" ? { ...current, expressionOpen: !current.expressionOpen } : current)}
                >
                  <Icon icon="caret-down" />
                </button>
              </div>
            )}
            {draft.expressionOpen ? (
              <div className="pipeline-transform-expression-menu">
                <header>
                  <button className="active" type="button">{i18n.t("pipeline.transform.menu.columns")}</button>
                  <button type="button">{i18n.t("pipeline.transform.menu.value")}</button>
                  <button type="button">{i18n.t("pipeline.transform.menu.expressions")}</button>
                </header>
                <div className="pipeline-transform-expression-list">
                  {expressionColumns.map((column) => (
                    <button
                      className={draft.columnKey === column.key ? "active" : ""}
                      key={column.key}
                      type="button"
                      onClick={() => setDraft((current) => current && current.kind === "splitString"
                        ? { ...current, columnKey: column.key, expressionOpen: false, expressionQuery: "" }
                        : current)}
                    >
                      <Icon icon={columnIconForType(column.type)} />
                      <span>{column.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
          <span className="pipeline-transform-output-arrow">{"->"}</span>
          <InputGroup
            aria-label={i18n.t("pipeline.transform.outputColumn")}
            value={draft.splitOutputColumn}
            onChange={(event) => setDraft((current) => current && current.kind === "splitString"
              ? { ...current, splitOutputColumn: event.currentTarget.value }
              : current)}
          />
          <Tag minimal>{i18n.t(outputModeKey)}</Tag>
          <label>{i18n.t("pipeline.transform.pattern")}</label>
          <InputGroup
            aria-label={i18n.t("pipeline.transform.pattern")}
            placeholder="</tr><tr>"
            value={draft.splitPattern}
            onChange={(event) => setDraft((current) => current && current.kind === "splitString"
              ? { ...current, splitPattern: event.currentTarget.value }
              : current)}
          />
          <small>{i18n.t("pipeline.transform.patternDescription")}</small>
          <label>{i18n.t("pipeline.transform.limit")}</label>
          <InputGroup
            aria-label={i18n.t("pipeline.transform.limit")}
            inputMode="numeric"
            placeholder={i18n.t("pipeline.transform.optional")}
            value={draft.splitLimit}
            onChange={(event) => setDraft((current) => current && current.kind === "splitString"
              ? { ...current, splitLimit: event.currentTarget.value.replace(/\D/g, "") }
              : current)}
          />
          <small>{i18n.t("pipeline.transform.limitDescription")}</small>
        </div>
        <TransformDraftFooter i18n={i18n} onApply={onApply} />
      </div>
    </section>
  );
}

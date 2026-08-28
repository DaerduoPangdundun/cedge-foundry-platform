import { Button, Icon, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { PipelineParameterDefinition, PipelinePreviewColumn } from "#shared/pipeline";
import { pipelineParameterValueText } from "#shared/pipeline_parameters";
import type { I18nApi } from "../../../i18n";
import { transformDraftTitle } from "./pipelineTransformEditorLabels";
import {
  isExpressionListDraft,
  type ConcatenateExpressionDraft,
  type TransformDraft
} from "./pipelineTransformDraftModel";
import { TransformDraftCardHeader } from "./TransformDraftCardHeader";
import { TransformDraftFooter } from "./TransformDraftFooter";

function isNumericPipelineColumn(column: PipelinePreviewColumn | undefined): boolean {
  return column ? ["Double", "Integer", "Long"].includes(column.type) : false;
}

function renderColumnTypeGlyph(column: PipelinePreviewColumn | undefined) {
  if (isNumericPipelineColumn(column)) {
    return <span className="pipeline-transform-type-glyph numeric">1.0</span>;
  }
  if (column?.type === "Timestamp" || column?.type === "Date") {
    return <Icon icon="time" />;
  }
  return <Icon icon="citation" />;
}

export function TransformConcatenateDraftCard({
  activeColumns,
  addConcatenateExpression,
  draft,
  i18n,
  onApply,
  parameters,
  removeConcatenateExpression,
  setDraft,
  updateConcatenateExpression
}: {
  activeColumns: PipelinePreviewColumn[];
  addConcatenateExpression: () => void;
  draft: TransformDraft | null;
  i18n: I18nApi;
  onApply: () => void;
  parameters: PipelineParameterDefinition[];
  removeConcatenateExpression: (expressionId: string) => void;
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
  updateConcatenateExpression: (expressionId: string, patch: Partial<ConcatenateExpressionDraft>) => void;
}) {
  if (!isExpressionListDraft(draft)) return null;
  const isMultiplyDraft = draft.kind === "multiplyNumbers";
  const functionLabel = isMultiplyDraft
    ? i18n.t("pipeline.transform.function.multiplyNumbers")
    : i18n.t("pipeline.transform.function.concatenateStrings");

  function renderConcatenateExpressionMenu(expression: ConcatenateExpressionDraft) {
    if (!isExpressionListDraft(draft) || !expression.open) return null;
    const trimmed = expression.query.trim().toLowerCase();
    const numericTypes = new Set(["Double", "Integer", "Long"]);
    const sortedColumns = [...activeColumns].sort((left, right) => {
      if (draft.kind === "multiplyNumbers") {
        const leftNumeric = numericTypes.has(left.type);
        const rightNumeric = numericTypes.has(right.type);
        if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
      }
      return left.label.localeCompare(right.label);
    });
    const filteredColumns = sortedColumns.filter((column) =>
      !trimmed || column.key.toLowerCase().includes(trimmed) || column.label.toLowerCase().includes(trimmed)
    );
    const filteredParameters = parameters.filter((parameter) => {
      if (parameter.kind !== "constant" && parameter.kind !== "column") return false;
      if (
        isMultiplyDraft
        && parameter.kind === "constant"
        && !["Integer", "Long", "Double"].includes(parameter.valueType)
      ) return false;
      return !trimmed || parameter.name.toLowerCase().includes(trimmed);
    });
    return (
      <div className="pipeline-transform-concat-expression-menu">
        <header>
          <button
            className={expression.menuTab === "columns" ? "active" : ""}
            type="button"
            onClick={() => updateConcatenateExpression(expression.id, { menuTab: "columns" })}
          >
            {i18n.t("pipeline.transform.menu.columns")}
          </button>
          <button
            className={expression.menuTab === "value" ? "active" : ""}
            type="button"
            onClick={() => updateConcatenateExpression(expression.id, { menuTab: "value" })}
          >
            {i18n.t("pipeline.transform.menu.value")}
          </button>
          <button
            className={expression.menuTab === "parameters" ? "active" : ""}
            type="button"
            onClick={() => updateConcatenateExpression(expression.id, { menuTab: "parameters" })}
          >
            {i18n.t("pipeline.tool.parameters")}
          </button>
        </header>
        {expression.menuTab === "columns" ? <section>
          {filteredColumns.map((column) => (
            <button
              key={column.key}
              type="button"
              onClick={() => updateConcatenateExpression(expression.id, {
                kind: "column",
                columnKey: column.key,
                literalValue: "",
                parameterId: "",
                query: column.label,
                open: false
              })}
            >
              {renderColumnTypeGlyph(column)}
              <span>{column.label}</span>
              {draft.kind === "multiplyNumbers" && !isNumericPipelineColumn(column) ? <small>{i18n.t("pipeline.transform.function.cast")}</small> : null}
            </button>
          ))}
        </section> : null}
        {expression.menuTab === "value" ? (
          <section className="pipeline-transform-concat-literal">
            <input
              aria-label={i18n.t("pipeline.transform.menu.value")}
              value={expression.literalValue}
              onChange={(event) => updateConcatenateExpression(expression.id, {
                kind: "literal",
                literalValue: event.currentTarget.value,
                query: event.currentTarget.value
              })}
            />
            <Button
              disabled={isMultiplyDraft && !Number.isFinite(Number(expression.literalValue))}
              intent="primary"
              onClick={() => updateConcatenateExpression(expression.id, {
                kind: "literal",
                columnKey: "",
                parameterId: "",
                query: expression.literalValue,
                open: false
              })}
              small
            >
              {i18n.t("pipeline.transform.useValue")}
            </Button>
          </section>
        ) : null}
        {expression.menuTab === "parameters" ? (
          <section>
            {filteredParameters.map((parameter) => (
              <button
                key={parameter.id}
                type="button"
                onClick={() => updateConcatenateExpression(expression.id, {
                  kind: "parameter",
                  columnKey: "",
                  literalValue: "",
                  parameterId: parameter.id,
                  query: parameter.name,
                  open: false
                })}
              >
                <Icon icon="variable" />
                <span>{parameter.name}</span>
                <small>{parameter.kind === "constant" ? parameter.valueType : i18n.t("pipeline.parameters.kind.column")}</small>
              </button>
            ))}
            {!filteredParameters.length ? <small>{i18n.t("pipeline.parameters.noCompatible")}</small> : null}
          </section>
        ) : null}
      </div>
    );
  }

  return (
    <section className={`pipeline-transform-draft-card pipeline-transform-concat-card${isMultiplyDraft ? " pipeline-transform-multiply-card" : ""}`}>
      <TransformDraftCardHeader i18n={i18n} title={transformDraftTitle(draft, i18n).toUpperCase()} onClose={() => setDraft(null)} />
      <div className="pipeline-transform-concat-body">
        <button className="pipeline-transform-concat-function" type="button">
          <Icon icon="function" />
          <span>{functionLabel}</span>
          <Icon icon="caret-down" />
        </button>
        <Button aria-label={i18n.t("pipeline.transform.tip")} icon="help" minimal small />
        <Button aria-label={i18n.t("pipeline.more")} icon="more" minimal small />
        {isMultiplyDraft ? null : (
          <>
            <label className="pipeline-transform-concat-separator-label">{i18n.t("pipeline.transform.separator")} *</label>
            <div className="pipeline-transform-concat-separator">
              <input
                aria-label={i18n.t("pipeline.transform.separator")}
                placeholder={i18n.t("pipeline.transform.emptyString")}
                value={draft.concatenateSeparator}
                onChange={(event) => setDraft((current) => current && current.kind === "concatenateStrings" ? { ...current, concatenateSeparator: event.currentTarget.value } : current)}
              />
              <Button aria-label={i18n.t("pipeline.more")} icon="more" minimal small />
              <small>{i18n.t("pipeline.transform.separatorHelp")}</small>
            </div>
          </>
        )}
        <label className="pipeline-transform-concat-expressions-label">{i18n.t("pipeline.transform.expressions")} *</label>
        <div className="pipeline-transform-concat-expressions">
          {draft.concatenateExpressions.map((expression) => {
            const selectedColumn = expression.columnKey ? activeColumns.find((column) => column.key === expression.columnKey) : undefined;
            const selectedParameter = expression.parameterId
              ? parameters.find((parameter) => parameter.id === expression.parameterId)
              : undefined;
            const selectedLabel = expression.kind === "column"
              ? selectedColumn?.label ?? ""
              : expression.kind === "parameter"
                ? selectedParameter ? `$${selectedParameter.name}` : ""
                : expression.literalValue;
            return (
              <div className="pipeline-transform-concat-expression-row" key={expression.id}>
                <div className="pipeline-transform-concat-expression-field">
                  {selectedLabel && !expression.open ? (
                    <button type="button" onClick={() => updateConcatenateExpression(expression.id, { open: true })}>
                      <span className="pipeline-transform-column-pill">
                        {expression.kind === "column"
                          ? renderColumnTypeGlyph(selectedColumn)
                          : <Icon icon={expression.kind === "parameter" ? "variable" : "citation"} />}
                        <span>{selectedLabel}</span>
                        {expression.kind === "parameter" && selectedParameter
                          ? <small>{pipelineParameterValueText(selectedParameter) ?? i18n.t("pipeline.parameters.placeholder")}</small>
                          : null}
                      </span>
                      <Icon icon="caret-down" />
                    </button>
                  ) : (
                    <input
                      aria-label={i18n.t("pipeline.transform.expressions")}
                      placeholder={i18n.t("pipeline.transform.search")}
                      value={expression.query}
                      onChange={(event) => updateConcatenateExpression(expression.id, {
                        query: event.currentTarget.value,
                        open: true,
                        columnKey: "",
                        parameterId: ""
                      })}
                      onFocus={() => updateConcatenateExpression(expression.id, { open: true })}
                    />
                  )}
                  {renderConcatenateExpressionMenu(expression)}
                </div>
                <Button aria-label={i18n.t("pipeline.more")} icon="more" minimal small />
                <Button aria-label={i18n.t("pipeline.transform.moveStep")} icon="drag-handle-vertical" minimal small />
                <Button aria-label={i18n.t("pipeline.transform.removeExpression")} icon="cross" minimal onClick={() => removeConcatenateExpression(expression.id)} small />
              </div>
            );
          })}
          <Button className="pipeline-transform-concat-add" icon="add" onClick={addConcatenateExpression} small>{i18n.t("pipeline.transform.addItem")}</Button>
          {isMultiplyDraft ? null : (
            <label className="pipeline-transform-concat-null-toggle">
              <input
                checked={draft.nullOutputIfAnyInputNull}
                type="checkbox"
                onChange={(event) => setDraft((current) => current && current.kind === "concatenateStrings" ? { ...current, nullOutputIfAnyInputNull: event.currentTarget.checked } : current)}
              />
              <span>{i18n.t("pipeline.transform.nullOutputIfAnyInputNull")}</span>
              <Icon icon="help" />
            </label>
          )}
        </div>
        <span className="pipeline-transform-concat-arrow">{"->"}</span>
        <input
          aria-label={i18n.t("pipeline.transform.outputColumn")}
          className="pipeline-transform-concat-output"
          value={draft.concatenateOutputColumn}
          onChange={(event) => setDraft((current) => isExpressionListDraft(current) ? { ...current, concatenateOutputColumn: event.currentTarget.value } : current)}
        />
        <Tag className="pipeline-transform-concat-output-tag" minimal>{i18n.t("pipeline.transform.newColumn")}</Tag>
        <TransformDraftFooter i18n={i18n} onApply={onApply} />
      </div>
    </section>
  );
}

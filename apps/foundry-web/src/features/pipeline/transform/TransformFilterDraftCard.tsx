import { Button, Icon } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type {
  PipelineCustomFunctionDefinition,
  PipelinePreviewColumn
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  columnLabel,
  type FilterConditionDraft,
  type FilterOperator,
  type TransformDraft
} from "./pipelineTransformDraftModel";
import { TransformDraftCardHeader } from "./TransformDraftCardHeader";
import { TransformDraftFooter } from "./TransformDraftFooter";

export function TransformFilterDraftCard({
  columns,
  customFunctions,
  draft,
  filterExpressionColumns,
  i18n,
  onAddCondition,
  onApply,
  onRemoveCondition,
  setDraft,
  updateFilterCondition
}: {
  columns: PipelinePreviewColumn[];
  customFunctions: PipelineCustomFunctionDefinition[];
  draft: TransformDraft | null;
  filterExpressionColumns: (condition: FilterConditionDraft) => PipelinePreviewColumn[];
  i18n: I18nApi;
  onAddCondition: () => void;
  onApply: () => void;
  onRemoveCondition: (conditionId: string) => void;
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
  updateFilterCondition: (conditionId: string, patch: Partial<FilterConditionDraft>) => void;
}) {
  if (!draft || draft.kind !== "filterRows") return null;
  const filterDraft = draft;

  function renderFilterExpressionMenu(condition: FilterConditionDraft) {
    if (!condition.expressionOpen) return null;
    const expressionColumns = filterExpressionColumns(condition);
    const showTabs = condition.operator === "isNull" || filterDraft.conditions.length > 1;
    return (
      <div className="pipeline-transform-filter-expression-menu">
        {showTabs ? (
          <header>
            <button type="button">{i18n.t("pipeline.transform.menu.value")}</button>
            <button className="active" type="button">{i18n.t("pipeline.transform.menu.columns")}</button>
            <button type="button">{i18n.t("pipeline.transform.menu.expressions")}</button>
          </header>
        ) : null}
        {!showTabs && condition.expressionQuery.trim() ? (
          <button
            className="pipeline-transform-filter-suggestion highlighted"
            type="button"
            onClick={() => updateFilterCondition(condition.id, { filterValue: condition.expressionQuery, expressionOpen: false })}
          >
            <span>{condition.expressionQuery}</span>
            <small>{i18n.t("pipeline.transform.valueString")}</small>
          </button>
        ) : null}
        {expressionColumns.map((column) => (
          <button
            className="pipeline-transform-filter-suggestion"
            key={column.key}
            type="button"
            onClick={() => updateFilterCondition(condition.id, {
              columnKey: column.key,
              expressionQuery: column.label,
              expressionOpen: false
            })}
          >
            <span>
              <Icon icon={column.type === "Timestamp" ? "time" : "citation"} />
              {column.label}
            </span>
            <small>{i18n.t("pipeline.transform.columnType")}</small>
          </button>
        ))}
        {customFunctions.filter((definition) => definition.kind === "expression").map((definition) => (
          <button
            className="pipeline-transform-filter-suggestion"
            key={definition.id}
            type="button"
            onClick={() => updateFilterCondition(condition.id, {
              columnKey: "",
              customFunctionId: definition.id,
              customFunctionArguments: Object.fromEntries(definition.arguments.map((argument, index) => [
                argument.id,
                { kind: "column" as const, columnKey: columns[index]?.key ?? columns[0]?.key ?? "" }
              ])),
              expressionQuery: definition.name,
              expressionOpen: false
            })}
          >
            <span><Icon icon="function" />{definition.name}</span>
            <small>{i18n.t("pipeline.customFunctions.kind.expression")}</small>
          </button>
        ))}
        {["All array elements satisfy", "Any array element satisfies", "Array distinct", "Array element", "Array remove", "Clean string", "Create GeoPoint from coordinate system", "Create an empty array"].map((expression) => (
          <button className="pipeline-transform-filter-suggestion" key={expression} type="button">
            <span>{expression}</span>
            <small>{i18n.t("pipeline.transform.expressionType")}</small>
          </button>
        ))}
      </div>
    );
  }

  return (
    <section className="pipeline-transform-draft-card pipeline-transform-filter-card">
      <TransformDraftCardHeader i18n={i18n} title={i18n.t("pipeline.transform.filterTitle")} onClose={() => setDraft(null)} />
      <div className="pipeline-transform-filter-body">
        <div className="pipeline-transform-filter-mode">
          <select
            aria-label={i18n.t("pipeline.transform.keepRows")}
            value={draft.filterMode}
            onChange={(event) => setDraft((current) => current && current.kind === "filterRows" ? { ...current, filterMode: event.currentTarget.value as "keep" | "remove" } : current)}
          >
            <option value="keep">{i18n.t("pipeline.transform.keepRows")}</option>
            <option value="remove">{i18n.t("pipeline.transform.removeRows")}</option>
          </select>
          <span>{i18n.t("pipeline.join.thatMatch")}</span>
          <select
            aria-label={i18n.t("pipeline.join.conditionMode")}
            value={draft.conditionMode}
            onChange={(event) => setDraft((current) => current && current.kind === "filterRows" ? { ...current, conditionMode: event.currentTarget.value as "all" | "any" } : current)}
          >
            <option value="all">{i18n.t("pipeline.join.allConditions")}</option>
            <option value="any">{i18n.t("pipeline.join.anyCondition")}</option>
          </select>
        </div>
        <div className="pipeline-transform-condition-stack">
          {draft.conditions.map((condition, index) => {
            const selectedColumnLabel = columnLabel(columns, condition.columnKey);
            return (
              <div className="pipeline-transform-condition-block" key={condition.id}>
                <span>{index > 0 ? i18n.t("pipeline.transform.conditionAnd") : ""}</span>
                <div className={`pipeline-transform-condition-row${condition.operator === "isNull" ? " is-null" : ""}`}>
                  <div className="pipeline-transform-filter-expression-field">
                    <input
                      aria-label={i18n.t("pipeline.transform.filterExpressionLabel")}
                      placeholder={i18n.t("pipeline.transform.searchExpression")}
                      value={condition.expressionQuery || selectedColumnLabel}
                      onChange={(event) => updateFilterCondition(condition.id, {
                        columnKey: "",
                        customFunctionId: undefined,
                        customFunctionArguments: undefined,
                        expressionQuery: event.currentTarget.value,
                        expressionOpen: true
                      })}
                      onFocus={() => updateFilterCondition(condition.id, { expressionOpen: true })}
                    />
                    <Button aria-label={i18n.t("pipeline.more")} icon="more" minimal small />
                    {renderFilterExpressionMenu(condition)}
                  </div>
                  {condition.customFunctionId ? (
                    <div className="pipeline-transform-filter-function-bindings">
                      {customFunctions.find((definition) => definition.id === condition.customFunctionId)?.arguments.map((argument) => (
                        <label key={argument.id}>
                          <span>{argument.name} · {argument.valueType}</span>
                          <select
                            aria-label={argument.name}
                            value={columnBindingKey(condition.customFunctionArguments?.[argument.id])}
                            onChange={(event) => updateFilterCondition(condition.id, {
                              customFunctionArguments: {
                                ...condition.customFunctionArguments,
                                [argument.id]: { kind: "column", columnKey: event.currentTarget.value }
                              }
                            })}
                          >
                            <option value="">{i18n.t("pipeline.customFunctions.selectColumn")}</option>
                            {columns.map((column) => (
                              <option key={column.key} value={column.key}>{column.label}</option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </div>
                  ) : (
                  <>
                  <select
                    aria-label={i18n.t("pipeline.transform.operator")}
                    value={condition.operator}
                    onChange={(event) => updateFilterCondition(condition.id, { operator: event.currentTarget.value as FilterOperator })}
                  >
                    <option value="equals">{i18n.t("pipeline.transform.isEqualTo")}</option>
                    <option value="notEquals">{i18n.t("pipeline.transform.isNotEqualTo")}</option>
                    <option value="startsWith">{i18n.t("pipeline.transform.startsWith")}</option>
                    <option value="endsWith">{i18n.t("pipeline.transform.endsWith")}</option>
                    <option value="contains">{i18n.t("pipeline.transform.contains")}</option>
                    <option value="regexFind">{i18n.t("pipeline.transform.regexFind")}</option>
                    <option value="regexMatch">{i18n.t("pipeline.transform.regexMatch")}</option>
                    <option value="isNull">{i18n.t("pipeline.transform.isNull")}</option>
                    <option value="isNotNull">{i18n.t("pipeline.transform.isNotNull")}</option>
                  </select>
                  {condition.operator === "isNull" || condition.operator === "isNotNull" ? (
                    <label className="pipeline-transform-null-checkbox">
                      <input
                        checked={condition.treatEmptyAsNull}
                        type="checkbox"
                        onChange={(event) => updateFilterCondition(condition.id, { treatEmptyAsNull: event.currentTarget.checked })}
                      />
                      <span>{i18n.t("pipeline.transform.treatEmptyStringAsNull")}</span>
                    </label>
                  ) : (
                    <input
                      aria-label={i18n.t("pipeline.transform.filterValueLabel")}
                      placeholder={i18n.t("pipeline.transform.searchExpression")}
                      value={condition.filterValue}
                      onChange={(event) => updateFilterCondition(condition.id, { filterValue: event.currentTarget.value })}
                    />
                  )}
                  </>
                  )}
                  <Button
                    aria-label={i18n.t("pipeline.transform.removeCondition")}
                    disabled={draft.conditions.length === 1}
                    icon="cross"
                    minimal
                    onClick={() => onRemoveCondition(condition.id)}
                    small
                  />
                </div>
              </div>
            );
          })}
        </div>
        <div className="pipeline-transform-filter-add-row">
          <Button icon="add" onClick={onAddCondition} small>{i18n.t("pipeline.transform.addCondition")}</Button>
          <Button icon="add" small>{i18n.t("pipeline.transform.addConditionGroup")}</Button>
        </div>
        <TransformDraftFooter i18n={i18n} onApply={onApply} />
      </div>
    </section>
  );
}

function columnBindingKey(
  value: NonNullable<FilterConditionDraft["customFunctionArguments"]>[string] | undefined
): string {
  return value?.kind === "column" ? value.columnKey : "";
}

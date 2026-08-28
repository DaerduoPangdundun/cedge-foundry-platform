import { Button, Icon, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import type { AggregateFunctionOption } from "./pipelineTransformCatalog";
import {
  aggregateOutputMode,
  filterTransformAggregateFunctionOptions,
  sortAggregateExpressionColumns,
  transformAggregateFunctionLabel,
  transformAggregateFunctionOption,
  transformDraftTitle
} from "./pipelineTransformEditorLabels";
import { columnLabel, type TransformDraft } from "./pipelineTransformDraftModel";
import { TransformAggregateGroupRows } from "./TransformAggregateGroupRows";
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

export function TransformAggregateDraftCard({
  activeColumns,
  draft,
  i18n,
  onApply,
  removeAggregateGroupColumn,
  selectAggregateFunction,
  selectAggregateGroupColumn,
  setDraft,
  sortAggregateGroupsByLabel
}: {
  activeColumns: PipelinePreviewColumn[];
  draft: TransformDraft | null;
  i18n: I18nApi;
  onApply: () => void;
  removeAggregateGroupColumn: (columnKey: string) => void;
  selectAggregateFunction: (option: AggregateFunctionOption) => void;
  selectAggregateGroupColumn: (columnKey: string) => void;
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
  sortAggregateGroupsByLabel: () => void;
}) {
  if (!draft || draft.kind !== "aggregate") return null;
  const aggregateDraft = draft;

  function renderAggregateGroupMenu() {
    if (!aggregateDraft.aggregateGroupOpen) return null;
    const trimmed = aggregateDraft.aggregateGroupQuery.trim().toLowerCase();
    const filteredColumns = activeColumns.filter((column) =>
      !trimmed || column.key.toLowerCase().includes(trimmed) || column.label.toLowerCase().includes(trimmed)
    );
    const selectableColumnKeys = filteredColumns.map((column) => column.key);
    const selectLabel = trimmed && filteredColumns.length !== activeColumns.length
      ? i18n.t("pipeline.transform.selectColumnsCount", { count: i18n.number(filteredColumns.length) })
      : i18n.t("pipeline.transform.selectAll");
    const deselectLabel = trimmed && filteredColumns.length !== activeColumns.length
      ? i18n.t("pipeline.transform.deselectColumnsCount", { count: i18n.number(aggregateDraft.aggregateGroupColumnKeys.filter((columnKey) => selectableColumnKeys.includes(columnKey)).length) })
      : i18n.t("pipeline.transform.deselectAll");
    return (
      <div className="pipeline-transform-aggregate-menu">
        <header className="pipeline-transform-drop-menu-header">
          <strong>{i18n.t("pipeline.transform.columnsSelected", { selected: i18n.number(aggregateDraft.aggregateGroupColumnKeys.length), total: i18n.number(activeColumns.length) })}</strong>
          <div className="pipeline-transform-drop-menu-tabs">
            <button className="active" type="button">
              <Icon icon="filter" />
              {i18n.t("pipeline.transform.selected")}
            </button>
            <button type="button">
              <Icon icon="filter-remove" />
              {i18n.t("pipeline.transform.notSelected")}
            </button>
          </div>
          <div className="pipeline-transform-drop-menu-actions">
            <button type="button" onClick={() => setDraft((current) => current && current.kind === "aggregate" ? { ...current, aggregateGroupColumnKeys: Array.from(new Set([...current.aggregateGroupColumnKeys, ...selectableColumnKeys])), aggregateGroupOpen: true } : current)}>
              {selectLabel}
            </button>
            <button disabled={!aggregateDraft.aggregateGroupColumnKeys.length} type="button" onClick={() => setDraft((current) => current && current.kind === "aggregate" ? { ...current, aggregateGroupColumnKeys: current.aggregateGroupColumnKeys.filter((columnKey) => !selectableColumnKeys.includes(columnKey)), aggregateGroupOpen: true } : current)}>
              {deselectLabel}
            </button>
          </div>
        </header>
        <section>
          {filteredColumns.map((column) => (
            <button
              className={aggregateDraft.aggregateGroupColumnKeys.includes(column.key) ? "selected" : ""}
              key={column.key}
              type="button"
              onClick={() => selectAggregateGroupColumn(column.key)}
            >
              <span>{column.label}</span>
              <small>{column.type}</small>
              {aggregateDraft.aggregateGroupColumnKeys.includes(column.key) ? <Icon icon="tick" /> : null}
            </button>
          ))}
        </section>
      </div>
    );
  }

  function renderAggregateFunctionMenu() {
    if (!aggregateDraft.aggregateFunctionOpen) return null;
    const options = filterTransformAggregateFunctionOptions(aggregateDraft.aggregateFunctionQuery);
    const help = transformAggregateFunctionOption(aggregateDraft.aggregateFunctionInfoId);
    return (
      <div className="pipeline-transform-aggregate-function-menu">
        <section>
          {options.map((option) => (
            <button
              className={option.id === aggregateDraft.aggregateFunctionInfoId ? "active" : ""}
              key={option.id}
              type="button"
              onClick={() => selectAggregateFunction(option)}
              onMouseEnter={() => setDraft((current) => current && current.kind === "aggregate" ? { ...current, aggregateFunctionInfoId: option.id } : current)}
            >
              {option.label}
            </button>
          ))}
        </section>
        <aside>
          <header>
            <strong>{help.label}</strong>
            <Tag minimal>v1</Tag>
          </header>
          <p>{help.description}</p>
          {help.parameters?.length ? (
            <>
              <strong>{i18n.t("pipeline.transform.parameters")}:</strong>
              <ul>
                {help.parameters.map((parameter) => (
                  <li key={parameter.name}>
                    <span>{parameter.name}: </span>
                    {parameter.description}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <footer>
            <Button icon="help" minimal small>{i18n.t("pipeline.transform.examples")}</Button>
          </footer>
        </aside>
      </div>
    );
  }

  function renderAggregateExpressionMenu() {
    if (!aggregateDraft.aggregateExpressionOpen) return null;
    const trimmed = aggregateDraft.aggregateExpressionQuery.trim().toLowerCase();
    const filteredColumns = sortAggregateExpressionColumns(activeColumns).filter((column) =>
      !trimmed || column.key.toLowerCase().includes(trimmed) || column.label.toLowerCase().includes(trimmed)
    );
    return (
      <div className="pipeline-transform-concat-expression-menu pipeline-transform-aggregate-expression-menu">
        <header>
          <button className="active" type="button">{i18n.t("pipeline.transform.menu.columns")}</button>
          <button type="button">{i18n.t("pipeline.transform.menu.value")}</button>
          <button type="button">{i18n.t("pipeline.transform.menu.expressions")}</button>
        </header>
        <section>
          {filteredColumns.map((column) => (
            <button
              key={column.key}
              type="button"
              onClick={() => setDraft((current) => current && current.kind === "aggregate"
                ? {
                    ...current,
                    aggregateColumnKey: column.key,
                    aggregateExpressionQuery: column.label,
                    aggregateExpressionOpen: false,
                    aggregateOutputColumn:
                      !current.aggregateOutputColumn
                      || current.aggregateOutputColumn === current.aggregateFunction
                      || current.aggregateOutputColumn === transformAggregateFunctionLabel(current.aggregateFunction).toLowerCase()
                      || current.aggregateOutputColumn.startsWith(`${current.aggregateFunction}_`)
                        ? column.key
                        : current.aggregateOutputColumn
                  }
                : current)}
            >
              {renderColumnTypeGlyph(column)}
              <span>{column.label}</span>
              {!isNumericPipelineColumn(column) ? <small>{i18n.t("pipeline.transform.function.cast")}</small> : null}
            </button>
          ))}
        </section>
      </div>
    );
  }

  return (
    <section className="pipeline-transform-draft-card pipeline-transform-aggregate-card">
      <TransformDraftCardHeader i18n={i18n} title={transformDraftTitle(draft, i18n).toUpperCase()} onClose={() => setDraft(null)} />
      <div className="pipeline-transform-aggregate-body">
        <label>{i18n.t("pipeline.transform.groupByColumns")} *</label>
        <div className="pipeline-transform-aggregate-group-field">
          {draft.aggregateGroupColumnKeys.map((columnKey) => (
            <Tag key={columnKey} minimal icon="citation" rightIcon="cross" onRemove={() => removeAggregateGroupColumn(columnKey)}>
              {columnLabel(activeColumns, columnKey)}
            </Tag>
          ))}
          <input
            aria-label={i18n.t("pipeline.transform.groupByColumns")}
            placeholder={draft.aggregateGroupColumnKeys.length ? i18n.t("pipeline.transform.searchForColumns") : i18n.t("pipeline.transform.searchForColumns")}
            value={draft.aggregateGroupQuery}
            onChange={(event) => setDraft((current) => current && current.kind === "aggregate"
              ? { ...current, aggregateGroupQuery: event.currentTarget.value, aggregateGroupOpen: true }
              : current)}
            onFocus={() => setDraft((current) => current && current.kind === "aggregate" ? { ...current, aggregateGroupOpen: true } : current)}
          />
          <button type="button" onClick={() => setDraft((current) => current && current.kind === "aggregate" ? { ...current, aggregateGroupOpen: !current.aggregateGroupOpen } : current)}>
            {i18n.t("pipeline.transform.selectTypes")}
            <Icon icon="caret-down" />
          </button>
          <Button aria-label={i18n.t("common.cancel")} icon="cross" minimal small onClick={() => setDraft((current) => current && current.kind === "aggregate" ? { ...current, aggregateGroupQuery: "", aggregateGroupOpen: false } : current)} />
          {renderAggregateGroupMenu()}
        </div>
        <TransformAggregateGroupRows
          activeColumns={activeColumns}
          draft={draft}
          i18n={i18n}
          onRemoveGroupColumn={removeAggregateGroupColumn}
          onSortByLabel={sortAggregateGroupsByLabel}
        />
        <label>{i18n.t("pipeline.transform.aggregations")} *</label>
        <div className="pipeline-transform-aggregate-function-row">
          <div className="pipeline-transform-aggregate-function-field">
            {draft.aggregateFunction && !draft.aggregateFunctionOpen ? (
              <button type="button" onClick={() => setDraft((current) => current && current.kind === "aggregate" ? { ...current, aggregateFunctionOpen: true, aggregateGroupOpen: false } : current)}>
                <Icon icon="function" />
                <span>{transformAggregateFunctionLabel(draft.aggregateFunction)}</span>
                <Icon icon="caret-down" />
              </button>
            ) : (
              <input
                aria-label={i18n.t("pipeline.transform.aggregateFunction")}
                placeholder={i18n.t("pipeline.transform.expression")}
                value={draft.aggregateFunctionQuery}
                onChange={(event) => setDraft((current) => current && current.kind === "aggregate"
                  ? { ...current, aggregateFunctionQuery: event.currentTarget.value, aggregateFunctionOpen: true, aggregateFunction: "", aggregateGroupOpen: false }
                  : current)}
                onFocus={() => setDraft((current) => current && current.kind === "aggregate" ? { ...current, aggregateFunctionOpen: true, aggregateGroupOpen: false } : current)}
              />
            )}
            {renderAggregateFunctionMenu()}
          </div>
          <Button aria-label={i18n.t("pipeline.more")} icon="more" minimal small />
          <span className="pipeline-transform-aggregate-arrow">{"->"}</span>
          <input
            aria-label={i18n.t("pipeline.transform.outputColumn")}
            placeholder={i18n.t("pipeline.transform.columnNamePlaceholder")}
            value={draft.aggregateOutputColumn}
            onChange={(event) => setDraft((current) => current && current.kind === "aggregate" ? { ...current, aggregateOutputColumn: event.currentTarget.value } : current)}
          />
          <Tag minimal>{i18n.t(aggregateOutputMode(activeColumns, draft.aggregateOutputColumn))}</Tag>
        </div>
        {draft.aggregateFunction ? (
          <>
            <label>{i18n.t("pipeline.transform.expression")} *</label>
            <div className="pipeline-transform-aggregate-expression-row">
              <div className="pipeline-transform-aggregate-expression-field">
                {draft.aggregateColumnKey && !draft.aggregateExpressionOpen ? (
                  <button type="button" onClick={() => setDraft((current) => current && current.kind === "aggregate" ? { ...current, aggregateExpressionOpen: true } : current)}>
                    <span className="pipeline-transform-column-pill">
                      {renderColumnTypeGlyph(activeColumns.find((column) => column.key === draft.aggregateColumnKey))}
                      <span>{columnLabel(activeColumns, draft.aggregateColumnKey)}</span>
                    </span>
                    <Icon icon="caret-down" />
                  </button>
                ) : (
                  <input
                    aria-label={i18n.t("pipeline.transform.expression")}
                    placeholder={i18n.t("pipeline.transform.columnExpressionOrValue")}
                    value={draft.aggregateExpressionQuery}
                    onChange={(event) => setDraft((current) => current && current.kind === "aggregate"
                      ? { ...current, aggregateExpressionQuery: event.currentTarget.value, aggregateExpressionOpen: true, aggregateColumnKey: "" }
                      : current)}
                    onFocus={() => setDraft((current) => current && current.kind === "aggregate" ? { ...current, aggregateExpressionOpen: true } : current)}
                  />
                )}
                {renderAggregateExpressionMenu()}
              </div>
              <Button aria-label={i18n.t("pipeline.more")} icon="more" minimal small />
            </div>
          </>
        ) : null}
        <Button className="pipeline-transform-aggregate-add" icon="add" small>{i18n.t("pipeline.transform.addItem")}</Button>
        <TransformDraftFooter i18n={i18n} onApply={onApply} />
      </div>
    </section>
  );
}

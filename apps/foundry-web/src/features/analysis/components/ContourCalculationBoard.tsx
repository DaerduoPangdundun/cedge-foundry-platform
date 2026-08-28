import { Button, Icon } from "@blueprintjs/core";
import { useEffect, useRef, useState } from "react";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourCalculatePreview,
  contourCalculationAggregateOptions,
  contourCalculationConfigForColumn,
  type ContourCalculationAggregate,
  type ContourCalculationConfig,
  type ContourCalculationResult
} from "../ContourAnalysisModel";
import type { ContourSecondCalculationPatch } from "../hooks/useContourCalculationController";
import { ContourAddToDashboardButton, ContourBoardFullscreenButton, ContourBoardMenuButton } from "./ContourWorkspaceShell";

export function ContourCalculationBoard({
  addCalculationLabel,
  addToDashboardLabel,
  aggregateLabel,
  aggregateLabels,
  addRuleLabel,
  boardMenuLabel,
  canEdit,
  columnLabel,
  conditionalFormattingLabel,
  config,
  computing,
  computeLabel,
  dataTabLabel,
  filterColumnsLabel,
  formatTabLabel,
  labelValue,
  labelsLabel,
  noColumnsLabel,
  optionalLabel,
  previewRowsLabel,
  result,
  selectColumnLabel,
  shortDescriptionLabel,
  showDataLabel,
  secondCalculationOpen,
  secondConfig,
  secondResult,
  table,
  title,
  titleLabel,
  calculationTwoLabel,
  numericFormattingLabel,
  roundingLabel,
  specialFormattingLabel,
  uniqueCountLabel,
  valueLabel,
  onAggregateChange,
  onColumnChange,
  onCompute,
  onDescriptionChange,
  onLabelChange,
  onSecondCalculationChange,
  onShowData
}: {
  addCalculationLabel: string;
  addToDashboardLabel: string;
  aggregateLabel: string;
  aggregateLabels: Record<ContourCalculationAggregate, string>;
  addRuleLabel: string;
  boardMenuLabel: string;
  canEdit: boolean;
  columnLabel: string;
  conditionalFormattingLabel: string;
  config: ContourCalculationConfig;
  computing: boolean;
  computeLabel: string;
  dataTabLabel: string;
  filterColumnsLabel: string;
  formatTabLabel: string;
  labelValue: string;
  labelsLabel: string;
  noColumnsLabel: string;
  optionalLabel: string;
  previewRowsLabel: string;
  result: ContourCalculationResult | null;
  selectColumnLabel: string;
  shortDescriptionLabel: string;
  showDataLabel: string;
  secondCalculationOpen: boolean;
  secondConfig: ContourCalculationConfig;
  secondResult: ContourCalculationResult | null;
  table: DatasetPreviewTable;
  title: string;
  titleLabel: string;
  calculationTwoLabel: string;
  numericFormattingLabel: string;
  roundingLabel: string;
  specialFormattingLabel: string;
  uniqueCountLabel: string;
  valueLabel: string;
  onAggregateChange: (aggregate: ContourCalculationAggregate) => void;
  onColumnChange: (columnId: string) => void;
  onCompute: () => void;
  onDescriptionChange: (description: string) => void;
  onLabelChange: (label: string) => void;
  onSecondCalculationChange: (patch: ContourSecondCalculationPatch) => void;
  onShowData: () => void;
}) {
  const [activeTab, setActiveTab] = useState<"data" | "format">("data");
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [columnQuery, setColumnQuery] = useState("");
  const [secondComputing, setSecondComputing] = useState(false);
  const secondComputeTimerRef = useRef<number | null>(null);
  const normalizedConfig = contourCalculationConfigForColumn(config, table);
  const selectedColumn = table.columns.find((column) => column.id === normalizedConfig.columnId);
  const aggregateOptions = contourCalculationAggregateOptions(selectedColumn?.type);
  const aggregateLabelValue = aggregateLabels[normalizedConfig.aggregate] ?? uniqueCountLabel;
  const computedTitle = selectedColumn ? `${aggregateLabelValue} of ${selectedColumn.label || selectedColumn.id}` : "";
  const resultLabel = result?.label ?? (computing && computedTitle ? computedTitle : labelValue);
  const resultValue = result?.formattedValue ?? "-";
  const formatTitleValue = result?.label ?? (computing ? computedTitle : config.label);
  const normalizedSecondConfig = contourCalculationConfigForColumn(secondConfig, table);
  const secondSelectedColumn = table.columns.find((column) => column.id === normalizedSecondConfig.columnId);
  const secondAggregateOptions = contourCalculationAggregateOptions(secondSelectedColumn?.type);
  const secondAggregateLabelValue = aggregateLabels[normalizedSecondConfig.aggregate] ?? uniqueCountLabel;
  const secondComputedTitle = secondSelectedColumn ? `${secondAggregateLabelValue} of ${secondSelectedColumn.label || secondSelectedColumn.id}` : "";
  const secondResultLabel = secondResult?.label ?? (secondComputing && secondComputedTitle ? secondComputedTitle : labelValue);
  const secondResultValue = secondResult?.formattedValue ?? "-";
  const secondTitleValue = secondResult?.label ?? normalizedSecondConfig.label;
  const panelConfig = secondCalculationOpen ? normalizedSecondConfig : normalizedConfig;
  const panelSelectedColumn = secondCalculationOpen ? secondSelectedColumn : selectedColumn;
  const panelAggregateOptions = secondCalculationOpen ? secondAggregateOptions : aggregateOptions;
  const panelHeaderLabel = secondCalculationOpen ? calculationTwoLabel : result?.label ?? valueLabel;
  const canCompute = canEdit && Boolean(selectedColumn) && !computing;
  const canComputePanel = secondCalculationOpen
    ? canEdit && Boolean(secondSelectedColumn) && !secondComputing
    : canCompute;
  const normalizedColumnQuery = columnQuery.trim().toLowerCase();
  const columnOptions = normalizedColumnQuery
    ? table.columns.filter((column) => {
      const label = column.label || column.id;
      return label.toLowerCase().includes(normalizedColumnQuery) || column.id.toLowerCase().includes(normalizedColumnQuery);
    })
    : table.columns;

  useEffect(() => () => {
    if (secondComputeTimerRef.current !== null) {
      window.clearTimeout(secondComputeTimerRef.current);
    }
  }, []);

  useEffect(() => {
    if (result) return;
    setSecondComputing(false);
    if (secondComputeTimerRef.current !== null) {
      window.clearTimeout(secondComputeTimerRef.current);
      secondComputeTimerRef.current = null;
    }
    if (secondCalculationOpen || secondResult || secondConfig.columnId) {
      onSecondCalculationChange({
        open: false,
        config: { columnId: "", aggregate: "uniqueCount", label: "" },
        result: null
      });
    }
  }, [result]);

  function selectCalculationColumn(columnId: string) {
    if (secondCalculationOpen) {
      const nextConfig = contourCalculationConfigForColumn({ ...secondConfig, columnId }, table);
      onSecondCalculationChange({ config: nextConfig, result: null });
    } else {
      onColumnChange(columnId);
    }
    setColumnMenuOpen(false);
    setColumnQuery("");
  }

  function updatePanelAggregate(aggregate: ContourCalculationAggregate) {
    if (secondCalculationOpen) {
      const nextConfig = contourCalculationConfigForColumn({ ...secondConfig, aggregate }, table);
      onSecondCalculationChange({ config: nextConfig, result: null });
      return;
    }
    onAggregateChange(aggregate);
  }

  function updatePanelLabel(label: string) {
    if (secondCalculationOpen) {
      onSecondCalculationChange({
        config: { ...normalizedSecondConfig, label },
        result: null
      });
      return;
    }
    onLabelChange(label);
  }

  function updatePanelDescription(description: string) {
    if (secondCalculationOpen) {
      onSecondCalculationChange({
        config: { ...normalizedSecondConfig, description },
        result: null
      });
      return;
    }
    onDescriptionChange(description);
  }

  function addCalculation() {
    onSecondCalculationChange({ open: true, result: null });
    setActiveTab("data");
    setColumnMenuOpen(false);
    setColumnQuery("");
  }

  function computePanelCalculation() {
    if (!secondCalculationOpen) {
      onCompute();
      return;
    }
    if (!canEdit || !secondSelectedColumn || secondComputing) return;
    if (secondComputeTimerRef.current !== null) {
      window.clearTimeout(secondComputeTimerRef.current);
    }
    const nextConfig = contourCalculationConfigForColumn({
      ...normalizedSecondConfig,
      label: normalizedSecondConfig.label || secondComputedTitle
    }, table);
    const nextResult = contourCalculatePreview(table, nextConfig);
    if (!nextResult) return;
    onSecondCalculationChange({ open: true, config: nextConfig, result: null });
    setSecondComputing(true);
    secondComputeTimerRef.current = window.setTimeout(() => {
      secondComputeTimerRef.current = null;
      setSecondComputing(false);
      onSecondCalculationChange({ open: true, config: nextConfig, result: nextResult });
    }, 900);
  }

  return (
    <section className={`contour-calculation-board${secondCalculationOpen ? " has-secondary" : ""}`} aria-label={title}>
      <header className="contour-table-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="calculator" size={15} />
        <strong>{title}</strong>
        <span />
        <ContourAddToDashboardButton label={addToDashboardLabel} />
        <Button aria-label={boardMenuLabel} icon="caret-down" minimal small />
        <ContourBoardFullscreenButton label={boardMenuLabel} />
        <ContourBoardMenuButton label={boardMenuLabel} />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-calculation-layout">
        <div className={`contour-calculation-result${secondCalculationOpen ? " has-secondary" : ""}`}>
          <div className="contour-calculation-result-card">
            <span>{resultLabel}</span>
            {computing || secondComputing ? (
              <span className="contour-calculation-spinner" role="status" aria-label={computeLabel} />
            ) : (
              <>
                <strong>{resultValue}</strong>
                <small>{previewRowsLabel}</small>
              </>
            )}
          </div>
          {secondCalculationOpen ? (
            <div className="contour-calculation-result-card">
              <span>{secondResultLabel}</span>
              {secondComputing ? (
                <span className="contour-calculation-spinner" role="status" aria-label={computeLabel} />
              ) : (
                <>
                  <strong>{secondResultValue}</strong>
                  <small>{secondResult ? previewRowsLabel : "\u00a0"}</small>
                </>
              )}
            </div>
          ) : null}
        </div>
        <aside className="contour-calculation-config">
          <nav>
            <button className={activeTab === "data" ? "active" : ""} onClick={() => setActiveTab("data")} type="button">{dataTabLabel}</button>
            <button className={activeTab === "format" ? "active" : ""} onClick={() => {
              setActiveTab("format");
              setColumnMenuOpen(false);
            }} type="button">{formatTabLabel}</button>
          </nav>
          {activeTab === "data" ? (
            <>
              {result && !secondCalculationOpen ? (
                <button className="contour-calculation-add" onClick={addCalculation} type="button">
                  <Icon icon="add" size={13} />
                  <span>{addCalculationLabel}</span>
                </button>
              ) : null}
              <section>
                <header>
                  <Icon icon="caret-down" size={12} />
                  <strong>{panelHeaderLabel}</strong>
                  <span />
                  <Button aria-label={boardMenuLabel} icon="chevron-up" minimal small />
                  <Button aria-label={boardMenuLabel} icon="chevron-down" minimal small />
                  <Button aria-label={boardMenuLabel} icon="cross" minimal small />
                </header>
                <label className="contour-calculation-field">
                  <span>{columnLabel}</span>
                  <div className="contour-calculation-column-picker">
                    <button
                      aria-expanded={columnMenuOpen}
                      className="contour-calculation-select-button"
                      disabled={!canEdit || !table.columns.length || computing || secondComputing}
                      onClick={() => setColumnMenuOpen((open) => !open)}
                      type="button"
                    >
                      <span>{panelSelectedColumn ? panelSelectedColumn.label || panelSelectedColumn.id : table.columns.length ? selectColumnLabel : noColumnsLabel}</span>
                      <Icon icon="caret-down" size={12} />
                    </button>
                    {columnMenuOpen ? (
                      <div className="contour-calculation-column-menu" role="listbox">
                        <label className="contour-calculation-column-search">
                          <Icon icon="search" size={13} />
                          <input
                            autoFocus
                            aria-label={filterColumnsLabel}
                            placeholder={filterColumnsLabel}
                            value={columnQuery}
                            onChange={(event) => setColumnQuery(event.currentTarget.value)}
                          />
                        </label>
                        <div className="contour-calculation-column-options">
                          {columnOptions.map((column) => (
                            <button
                              className={column.id === panelConfig.columnId ? "active" : ""}
                              key={column.id}
                              onClick={() => selectCalculationColumn(column.id)}
                              role="option"
                              type="button"
                            >
                              <span className="contour-calculation-column-type">{contourCalculationColumnTypeMark(column.type)}</span>
                              <span>{column.label || column.id}</span>
                            </button>
                          ))}
                          {columnOptions.length ? null : <div className="contour-calculation-column-empty">{noColumnsLabel}</div>}
                        </div>
                      </div>
                    ) : null}
                  </div>
                </label>
                <label>
                  <span>{aggregateLabel}</span>
                  <select
                    className="contour-calculation-select"
                    disabled={!canEdit || !panelSelectedColumn || computing || secondComputing}
                    value={panelConfig.aggregate}
                    onChange={(event) => updatePanelAggregate(event.currentTarget.value as ContourCalculationAggregate)}
                  >
                    {panelAggregateOptions.map((aggregate) => (
                      <option key={aggregate} value={aggregate}>
                        {aggregateLabels[aggregate] ?? uniqueCountLabel}
                      </option>
                    ))}
                  </select>
                </label>
              </section>
              {secondCalculationOpen && secondSelectedColumn && secondResult ? (
                <section className="contour-calculation-numeric">
                  <header>
                    <Icon icon="caret-down" size={12} />
                    <strong>{numericFormattingLabel}</strong>
                  </header>
                  <label>
                    <span>{roundingLabel}</span>
                    <input readOnly type="number" value="5" />
                  </label>
                  <div className="contour-calculation-numeric-note">{specialFormattingLabel}</div>
                </section>
              ) : secondCalculationOpen && secondSelectedColumn ? (
                <section className="contour-calculation-labels">
                  <header>
                    <Icon icon="caret-down" size={12} />
                    <strong>{labelsLabel}</strong>
                  </header>
                  <label>
                    <span>{titleLabel}</span>
                    <input
                      disabled={!canEdit || secondComputing}
                      onChange={(event) => updatePanelLabel(event.currentTarget.value)}
                      value={secondTitleValue}
                    />
                  </label>
                  <label>
                    <span>{shortDescriptionLabel}</span>
                    <input
                      disabled={!canEdit || secondComputing}
                      onChange={(event) => updatePanelDescription(event.currentTarget.value)}
                      placeholder={optionalLabel}
                      value={normalizedSecondConfig.description ?? ""}
                    />
                  </label>
                </section>
              ) : (
                <section className="contour-calculation-collapsed">
                  <header>
                    <Icon icon="caret-down" size={12} />
                    <strong>{labelsLabel}</strong>
                  </header>
                </section>
              )}
            </>
          ) : (
            <section className="contour-calculation-format">
              <label>
                <span>{titleLabel}</span>
                <input
                  disabled={!canEdit || computing || secondComputing}
                  onChange={(event) => updatePanelLabel(event.currentTarget.value)}
                  value={formatTitleValue}
                />
              </label>
              <label>
                <span>{shortDescriptionLabel}</span>
                <input
                  disabled={!canEdit || computing || secondComputing}
                  onChange={(event) => updatePanelDescription(event.currentTarget.value)}
                  placeholder={optionalLabel}
                  value={panelConfig.description ?? ""}
                />
              </label>
              <div className="contour-calculation-format-rule">
                <header>
                  <Icon icon="caret-down" size={12} />
                  <strong>{conditionalFormattingLabel}</strong>
                </header>
                <button type="button">
                  <Icon icon="add" size={13} />
                  <span>{addRuleLabel}</span>
                </button>
              </div>
            </section>
          )}
          <Button
            className={`contour-calculation-compute${computing || secondComputing ? " is-computing" : ""}`}
            disabled={!canComputePanel}
            onClick={computePanelCalculation}
          >
            {computeLabel}
          </Button>
        </aside>
      </div>
      <button className="contour-table-board-show-data" onClick={onShowData} type="button">
        <Icon icon="panel-table" size={13} />
        <span>{showDataLabel}</span>
      </button>
    </section>
  );
}

function contourCalculationColumnTypeMark(type: DatasetPreviewTable["columns"][number]["type"]): string {
  if (type === "integer" || type === "double") return "#";
  if (type === "date" || type === "timestamp") return "cal";
  return "\"";
}

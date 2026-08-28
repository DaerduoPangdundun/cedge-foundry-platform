import { Button, Icon, InputGroup } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type { PipelinePreviewColumn, PipelinePreviewResponse } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { nodeIcon } from "../graph/pipelineGraphUtils";
import type { JoinConfig, PipelineNode } from "../core/pipelineTypes";
import { createJoinEditorController } from "./joinEditorController";
import "./PipelineJoinEditor.css";

export function joinEditorVisibleColumns(
  columns: PipelinePreviewColumn[],
  query: string
): PipelinePreviewColumn[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return columns;
  return columns.filter((column) => [
    column.key,
    column.label,
    column.type,
    column.origin,
    column.sourceId,
    column.sourceField,
    column.ontologyDataSourceId
  ].some((value) => value?.toLowerCase().includes(normalizedQuery)));
}

export type JoinEditorProps = {
  applied?: boolean;
  config: JoinConfig;
  leftNode: PipelineNode;
  preview: PipelinePreviewResponse | null;
  rightNode: PipelineNode;
  i18n: I18nApi;
  onApply: () => void;
  onCancel: () => void;
  onSwap: () => void;
  onUpdate: (patch: Partial<JoinConfig>) => void;
};

export function JoinEditor({
  applied = false,
  config,
  leftNode,
  preview,
  rightNode,
  i18n,
  onApply,
  onCancel,
  onSwap,
  onUpdate
}: JoinEditorProps) {
  const {
    applySuggestion,
    conflictingRightKeys,
    deselectAllRight,
    deselectConflictingRight,
    displayColumn,
    embeddingSuggestion,
    hasConflicts,
    joinTypeDescription,
    joinTypeLabel,
    leftColumns,
    leftSelectColumns,
    previewTabs,
    rightColumns,
    rightPrefix,
    rightSelectColumns,
    selectAllRight,
    selectedRightKeys,
    selectedRightSet,
    selectRightKey,
    suggestion,
    toggleRightColumn
  } = createJoinEditorController({
    config,
    i18n,
    preview,
    onUpdate
  });
  const isKnnJoin = config.joinType === "knn";
  const [leftColumnQuery, setLeftColumnQuery] = useState("");
  const [rightColumnQuery, setRightColumnQuery] = useState("");
  const [previewColumnQuery, setPreviewColumnQuery] = useState("");
  const visibleLeftColumns = useMemo(
    () => joinEditorVisibleColumns(leftSelectColumns, leftColumnQuery),
    [leftColumnQuery, leftSelectColumns]
  );
  const visibleRightColumns = useMemo(
    () => joinEditorVisibleColumns(rightSelectColumns, rightColumnQuery),
    [rightColumnQuery, rightSelectColumns]
  );
  const visiblePreviewColumns = useMemo(
    () => joinEditorVisibleColumns(preview?.columns ?? [], previewColumnQuery),
    [preview?.columns, previewColumnQuery]
  );

  function updateJoinType(joinType: JoinConfig["joinType"]) {
    if (joinType === "knn") {
      onUpdate({
        joinType,
        leftKey: embeddingSuggestion?.leftKey ?? config.leftKey,
        rightKey: embeddingSuggestion?.rightKey ?? config.rightKey,
        neighborCount: config.neighborCount ?? 1,
        distanceOutputColumnKey: config.distanceOutputColumnKey ?? "similarity_score"
      });
      return;
    }
    onUpdate({ joinType });
  }

  function renderColumnList(columns: PipelinePreviewColumn[], side: "left" | "right") {
    const conflictSet = side === "left" ? conflictingRightKeys : conflictingRightKeys;
    return columns.map((column) => {
      const selected = side === "left" || selectedRightSet.has(column.key);
      const display = displayColumn(column, side);
      const conflicted = !rightPrefix && conflictSet.has(column.key);
      return (
        <li className={`${selected ? "selected" : "not-selected"}${conflicted ? " conflict" : ""}`} key={column.key}>
          <button
            disabled={side === "left"}
            type="button"
            onClick={() => side === "right" ? toggleRightColumn(column.key) : undefined}
          >
            <span>{display.label}</span>
            {conflicted ? <Icon icon="error" /> : null}
            <small>{column.type}</small>
            {selected ? <Icon icon="tick" /> : null}
          </button>
        </li>
      );
    });
  }

  return (
    <section className="pipeline-join-editor">
      <header className="pipeline-join-editor-toolbar">
        <div className="pipeline-join-editor-tabs">
          <label className="pipeline-join-name">
            <Icon icon="git-merge" />
            <input
              aria-label={i18n.t("pipeline.action.join")}
              value={config.label ?? i18n.t("pipeline.action.join")}
              onChange={(event) => onUpdate({ label: event.currentTarget.value })}
            />
          </label>
          <span className="pipeline-join-editor-tab">
            <Icon icon="edit" />
            {joinTypeLabel}
          </span>
        </div>
        <div className="pipeline-join-editor-actions">
          <Button disabled={applied} icon="floppy-disk" intent="warning" onClick={onApply} small>
            {applied ? i18n.t("pipeline.join.applied") : i18n.t("pipeline.join.apply")}
          </Button>
          <Button icon="cross" onClick={onCancel} small>{i18n.t("pipeline.join.close")}</Button>
        </div>
      </header>

      <div className="pipeline-join-editor-main">
        <section className="pipeline-join-editor-section compact">
          <div className="pipeline-join-line">
            <label>{i18n.t("pipeline.join.type")}</label>
            <select value={config.joinType} onChange={(event) => updateJoinType(event.currentTarget.value as JoinConfig["joinType"])}>
              <option value="inner">{i18n.t("pipeline.join.type.inner")}</option>
              <option value="left">{i18n.t("pipeline.join.type.left")}</option>
              <option value="right">{i18n.t("pipeline.join.type.right")}</option>
              <option value="full">{i18n.t("pipeline.join.type.full")}</option>
              <option value="knn">{i18n.t("pipeline.join.type.knn")}</option>
            </select>
            <p>{joinTypeDescription}</p>
          </div>
          {isKnnJoin ? (
            <div className="pipeline-join-line">
              <label>{i18n.t("pipeline.join.knnNeighbors")}</label>
              <input
                aria-label={i18n.t("pipeline.join.knnNeighbors")}
                min={1}
                max={20}
                type="number"
                value={config.neighborCount ?? 1}
                onChange={(event) => onUpdate({
                  neighborCount: Math.max(1, Math.min(20, Number(event.currentTarget.value) || 1))
                })}
              />
              <label>{i18n.t("pipeline.join.distanceMeasure")}</label>
              <select
                aria-label={i18n.t("pipeline.join.distanceMeasure")}
                value={config.distanceOutputColumnKey ?? "similarity_score"}
                onChange={(event) => onUpdate({ distanceOutputColumnKey: event.currentTarget.value })}
              >
                <option value="similarity_score">{i18n.t("pipeline.join.similarityScore")}</option>
              </select>
            </div>
          ) : null}
        </section>

        <section className="pipeline-join-editor-section compact">
          <div className="pipeline-join-line">
            <label>{i18n.t("pipeline.join.inputTables")}</label>
            <span className="pipeline-join-table-token">
              <Icon icon={nodeIcon(leftNode.kind) as never} />
              {leftNode.label}
            </span>
            <Button icon="swap-horizontal" onClick={onSwap} small>{i18n.t("pipeline.join.swap")}</Button>
            <span className="pipeline-join-table-token">
              <Icon icon={nodeIcon(rightNode.kind) as never} />
              {rightNode.label}
            </span>
          </div>
        </section>

        <section className="pipeline-join-editor-section">
          <div className="pipeline-join-condition-head">
            <label>{i18n.t("pipeline.join.matchCondition")}</label>
            <span>{i18n.t("pipeline.join.rows")}</span>
            <span>{i18n.t("pipeline.join.thatMatch")}</span>
          </div>
          <div className="pipeline-join-condition-row">
            <select value={config.leftKey} onChange={(event) => onUpdate({ leftKey: event.currentTarget.value })}>
              <option value="auto">{i18n.t("pipeline.join.selectColumn")}</option>
              {leftSelectColumns.map((column) => <option key={column.key} value={column.key}>{column.label}</option>)}
            </select>
            <span>{i18n.t(isKnnJoin ? "pipeline.join.isSimilarTo" : "pipeline.join.isEqualTo")}</span>
            <select value={config.rightKey} onChange={(event) => selectRightKey(event.currentTarget.value)}>
              <option value="auto">{i18n.t("pipeline.join.selectColumn")}</option>
              {rightSelectColumns.map((column) => <option key={column.key} value={column.key}>{column.label}</option>)}
            </select>
          </div>
          {suggestion ? (
            <button
              className="pipeline-join-suggestion"
              type="button"
              onClick={applySuggestion}
            >
              {i18n.t("pipeline.join.suggestion", { left: suggestion, right: suggestion })}
            </button>
          ) : null}
        </section>

        <section className="pipeline-join-columns">
          <header>
            <span>
              {i18n.t("pipeline.join.left")}:
              {" "}
              <Icon icon={nodeIcon(leftNode.kind) as never} />
              {leftNode.label}
            </span>
            <span>
              {i18n.t("pipeline.join.right")}:
              {" "}
              <Icon icon={nodeIcon(rightNode.kind) as never} />
              {rightNode.label}
            </span>
          </header>
          <div className="pipeline-join-column-grid">
            <div className="pipeline-join-column-panel">
              <p className="pipeline-join-column-note">{i18n.t("pipeline.join.autoSelectLeft")}</p>
              <InputGroup
                leftIcon="search"
                onChange={(event) => setLeftColumnQuery(event.currentTarget.value)}
                placeholder={i18n.t("pipeline.join.searchColumns")}
                value={leftColumnQuery}
              />
              <div className="pipeline-join-column-actions">
                <strong>{i18n.t("pipeline.join.columnsSelected", { selected: i18n.number(leftColumns.length), total: i18n.number(leftColumns.length) })}</strong>
              </div>
              <ul>{renderColumnList(visibleLeftColumns, "left")}</ul>
            </div>

            <div className="pipeline-join-column-panel">
              <div className={`pipeline-join-prefix-row${hasConflicts ? " conflict" : ""}`}>
                <InputGroup
                  placeholder={i18n.t("pipeline.join.prefixRightColumns")}
                  value={rightPrefix}
                  onChange={(event) => onUpdate({ rightPrefix: event.currentTarget.value })}
                />
                {hasConflicts ? (
                  <button type="button" onClick={deselectConflictingRight}>
                    {i18n.t("pipeline.join.deselectConflicts")}
                  </button>
                ) : null}
              </div>
              {hasConflicts ? <p className="pipeline-join-conflict-note">{i18n.t("pipeline.join.columnConflicts")}</p> : null}
              <p className="pipeline-join-column-note">{i18n.t("pipeline.join.autoSelectRight")}</p>
              <InputGroup
                leftIcon="search"
                onChange={(event) => setRightColumnQuery(event.currentTarget.value)}
                placeholder={i18n.t("pipeline.join.searchColumns")}
                value={rightColumnQuery}
              />
              <div className="pipeline-join-column-actions">
                <strong>{i18n.t("pipeline.join.columnsSelected", { selected: i18n.number(selectedRightKeys.length), total: i18n.number(rightColumns.length) })}</strong>
                <button type="button" onClick={selectAllRight}>{i18n.t("pipeline.join.selectAll")}</button>
                <button type="button" onClick={deselectAllRight}>{i18n.t("pipeline.join.deselectAll")}</button>
              </div>
              <ul>{renderColumnList(visibleRightColumns, "right")}</ul>
            </div>
          </div>
        </section>
      </div>

      <footer className="pipeline-join-preview">
        <nav>
          {previewTabs.map((label, index) => <span className={index === 2 ? "active" : ""} key={label}>{label}</span>)}
        </nav>
        {applied && preview ? (
          <div className="pipeline-join-applied-preview">
            <aside>
              <InputGroup
                leftIcon="search"
                onChange={(event) => setPreviewColumnQuery(event.currentTarget.value)}
                placeholder={i18n.t("pipeline.outputConfig.searchColumns")}
                value={previewColumnQuery}
              />
              <ul>
                {visiblePreviewColumns.slice(0, 12).map((column) => (
                  <li key={column.key}>
                    <span>{column.type === "Double" ? "1.0" : column.type === "Timestamp" ? "◷" : "99"}</span>
                    {column.key}
                  </li>
                ))}
              </ul>
            </aside>
            <section>
              <span className="pipeline-join-no-sample">{i18n.t("pipeline.join.noInputsSampled")}</span>
              <span className="pipeline-join-loading-bar" />
            </section>
          </div>
        ) : (
          <div>
            {i18n.t("pipeline.join.previewSaveChanges", {
              type: joinTypeLabel,
              leftKey: config.leftKey,
              rightKey: config.rightKey
            })}
          </div>
        )}
      </footer>
    </section>
  );
}

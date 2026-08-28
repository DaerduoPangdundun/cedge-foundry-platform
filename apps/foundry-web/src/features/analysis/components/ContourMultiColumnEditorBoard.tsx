import { Button, Icon } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import type { ContourAppliedMultiColumnState } from "../ContourAnalysisWorkspaceModel";
import { CONTOUR_MULTI_COLUMN_RENAME_DEMO } from "../ContourAnalysisCatalogModel";
export function ContourMultiColumnEditorBoard({
  allColumnsLabel,
  appliedState,
  applyPending,
  boardMenuLabel,
  bulkRenameColumnsLabel,
  cancelLabel,
  dataOpen,
  duplicateRowsLabel,
  hideDataLabel,
  keepAllLabel,
  keepColumnLabel,
  keepNewColumnsDescription,
  keepNewColumnsLabel,
  keptColumnsLabel,
  oldNameLabel,
  removeAllLabel,
  removeColumnLabel,
  removeNewColumnsDescription,
  removeNewColumnsLabel,
  saveLabel,
  searchColumnsLabel,
  showDataLabel,
  table,
  title,
  onApply,
  onCalculateSummary,
  onHideData,
  onShowData
}: {
  allColumnsLabel: string;
  appliedState: ContourAppliedMultiColumnState | null;
  applyPending: boolean;
  boardMenuLabel: string;
  bulkRenameColumnsLabel: string;
  cancelLabel: string;
  dataOpen: boolean;
  duplicateRowsLabel: string;
  hideDataLabel: string;
  keepAllLabel: string;
  keepColumnLabel: string;
  keepNewColumnsDescription: string;
  keepNewColumnsLabel: string;
  keptColumnsLabel: string;
  oldNameLabel: string;
  removeAllLabel: string;
  removeColumnLabel: string;
  removeNewColumnsDescription: string;
  removeNewColumnsLabel: string;
  saveLabel: string;
  searchColumnsLabel: string;
  showDataLabel: string;
  table: DatasetPreviewTable;
  title: string;
  onApply: (state: ContourAppliedMultiColumnState) => void;
  onCalculateSummary: () => void;
  onHideData: () => void;
  onShowData: () => void;
}) {
  const i18n = useI18n();
  const [query, setQuery] = useState("");
  const [keptColumnIds, setKeptColumnIds] = useState<Set<string> | null>(null);
  const [columnOrder, setColumnOrder] = useState(() => orderedColumnIdsFrom(table, appliedState?.keptColumnIds));
  const [editingColumnId, setEditingColumnId] = useState<string | null>(null);
  const [renameDrafts, setRenameDrafts] = useState<Record<string, string>>({});
  const [committedRenames, setCommittedRenames] = useState<Record<string, string>>({});
  const allColumnIds = table.columns.map((column) => column.id);
  const selectedKeptColumnIds = keptColumnIds ?? new Set(allColumnIds);
  const orderedColumnIds = orderedColumnIdsFrom(table, columnOrder);
  const columnById = new Map(table.columns.map((column) => [column.id, column]));
  const filteredColumns = table.columns.filter((column) => {
    const label = columnDisplayName(column);
    const normalizedQuery = query.trim().toLowerCase();
    return !normalizedQuery || column.id.toLowerCase().includes(normalizedQuery) || label.toLowerCase().includes(normalizedQuery);
  });
  const keptColumns = orderedColumnIds
    .map((columnId) => columnById.get(columnId))
    .filter((column): column is DatasetPreviewTable["columns"][number] => column !== undefined)
    .filter((column) => selectedKeptColumnIds.has(column.id));
  const appliedKeptColumnIds = appliedState?.keptColumnIds ?? [];
  const appliedRenames = appliedState?.renames ?? {};
  const appliedRenameEntries = Object.entries(appliedRenames);

  function originalColumnName(column: DatasetPreviewTable["columns"][number]) {
    return column.label || column.id;
  }

  function columnDisplayName(column: DatasetPreviewTable["columns"][number]) {
    return committedRenames[column.id] || originalColumnName(column);
  }

  function columnOldName(column: DatasetPreviewTable["columns"][number]) {
    const committed = committedRenames[column.id];
    const original = originalColumnName(column);
    return committed && committed !== original ? original : null;
  }

  function toggleColumn(columnId: string) {
    setKeptColumnIds((previous) => {
      const next = new Set(previous ?? allColumnIds);
      if (next.has(columnId)) next.delete(columnId);
      else next.add(columnId);
      return next;
    });
  }

  function moveKeptColumn(columnId: string, direction: -1 | 1) {
    const currentIndex = keptColumns.findIndex((column) => column.id === columnId);
    const targetIndex = currentIndex + direction;
    if (currentIndex < 0 || targetIndex < 0 || targetIndex >= keptColumns.length) return;

    const nextKeptColumnIds = keptColumns.map((column) => column.id);
    const [movedColumnId] = nextKeptColumnIds.splice(currentIndex, 1);
    nextKeptColumnIds.splice(targetIndex, 0, movedColumnId);
    const nextKeptColumnQueue = [...nextKeptColumnIds];

    setColumnOrder(orderedColumnIds.map((orderedColumnId) => (
      selectedKeptColumnIds.has(orderedColumnId)
        ? nextKeptColumnQueue.shift() ?? orderedColumnId
        : orderedColumnId
    )));
  }

  function startRename(columnId: string) {
    setRenameDrafts((previous) => ({
      ...previous,
      [columnId]: previous[columnId] ?? committedRenames[columnId] ?? CONTOUR_MULTI_COLUMN_RENAME_DEMO[columnId] ?? table.columns.find((column) => column.id === columnId)?.label ?? columnId
    }));
    setEditingColumnId(columnId);
  }

  function commitRename(column: DatasetPreviewTable["columns"][number]) {
    const original = originalColumnName(column);
    const nextName = (renameDrafts[column.id] ?? original).trim();
    setCommittedRenames((previous) => {
      const next = { ...previous };
      if (!nextName || nextName === original) delete next[column.id];
      else next[column.id] = nextName;
      return next;
    });
    setRenameDrafts((previous) => ({
      ...previous,
      [column.id]: nextName || original
    }));
    setEditingColumnId(null);
  }

  function cancelRename(column: DatasetPreviewTable["columns"][number]) {
    setRenameDrafts((previous) => ({
      ...previous,
      [column.id]: committedRenames[column.id] ?? originalColumnName(column)
    }));
    setEditingColumnId(null);
  }

  function columnTypeIcon(column: DatasetPreviewTable["columns"][number]) {
    const searchableName = `${column.id} ${column.label}`.toLowerCase();
    if (searchableName.includes("date")) return "calendar";
    if (column.type === "integer" || column.type === "double") return "numerical";
    return "citation";
  }

  function applyChanges() {
    onApply({
      keptColumnIds: keptColumns.map((column) => column.id),
      renames: committedRenames
    });
  }

  function resetPendingChanges() {
    setKeptColumnIds(appliedState ? new Set(appliedState.keptColumnIds) : null);
    setColumnOrder(orderedColumnIdsFrom(table, appliedState?.keptColumnIds));
    setCommittedRenames(appliedState ? { ...appliedState.renames } : {});
    setRenameDrafts({});
    setEditingColumnId(null);
    setQuery("");
  }

  function appliedKeptSummary() {
    const visible = appliedKeptColumnIds.slice(0, 2);
    const remainingCount = Math.max(0, appliedKeptColumnIds.length - visible.length);
    return (
      <>
        {visible.map((columnId, index) => (
          <span key={columnId}>
            {index > 0 ? ", " : null}
            <button type="button">{columnId}</button>
          </span>
        ))}
        {remainingCount ? (
          <>
            {visible.length ? `, ${i18n.t("contourAnalysis.and")} ` : null}
            <button type="button">{i18n.t("contourAnalysis.otherColumns", { count: i18n.number(remainingCount) })}</button>
          </>
        ) : null}
      </>
    );
  }

  if (appliedState) {
    return (
      <section className="contour-multi-column-board is-applied" aria-label={title}>
        <header className="contour-multi-column-header">
          <Icon icon="drag-handle-vertical" size={14} />
          <Icon icon="multi-select" size={16} />
          <strong>{title}</strong>
          <span />
          <Button aria-label={boardMenuLabel} icon="cog" minimal small />
          <Button aria-label={boardMenuLabel} icon="more" minimal small />
          <Button aria-label={boardMenuLabel} icon="cross" minimal small />
        </header>
        <div className="contour-multi-column-applied">
          <div className="contour-multi-column-applied-row">
            <Icon icon="filter-list" size={15} />
            <strong>{keptColumnsLabel}</strong>
            <span>{appliedKeptSummary()}</span>
          </div>
          {appliedRenameEntries.map(([columnId, nextName]) => (
            <div className="contour-multi-column-applied-row" key={columnId}>
              <Icon icon="panel-table" size={15} />
              <strong>{i18n.t("contourAnalysis.renamed")}</strong>
              <span>
                <button type="button">{columnId}</button>
                {` ${i18n.t("contourAnalysis.to")} `}
                <button type="button">{nextName}</button>
              </span>
            </div>
          ))}
        </div>
        <footer className="contour-multi-column-applied-footer">
          <button className="active" onClick={dataOpen ? onHideData : onShowData} type="button">
            <Icon icon="panel-table" size={14} />
            <span>{dataOpen ? hideDataLabel : showDataLabel}</span>
          </button>
          {applyPending ? null : (
            <button onClick={onCalculateSummary} type="button">
              <Icon icon="calculator" size={14} />
              <span>{i18n.t("contourAnalysis.calculateSummary")}</span>
            </button>
          )}
          <span />
          <span className="contour-multi-column-enabled">
            <strong>{i18n.t("contourAnalysis.enabled")}</strong>
            <span aria-hidden="true" />
          </span>
        </footer>
      </section>
    );
  }

  return (
    <section className="contour-multi-column-board" aria-label={title}>
      <header className="contour-multi-column-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="multi-select" size={16} />
        <strong>{title}</strong>
        <span />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      <div className="contour-multi-column-main">
        <section className="contour-multi-column-pane">
          <div className="contour-multi-column-pane-title">
            <strong>{allColumnsLabel}</strong>
            <span>{i18n.t("contourAnalysis.columnsCount", { count: i18n.number(table.columns.length) })}</span>
            <button onClick={() => setKeptColumnIds(new Set(table.columns.map((column) => column.id)))} type="button">{keepAllLabel}</button>
            <button onClick={() => setKeptColumnIds(new Set())} type="button">{removeAllLabel}</button>
          </div>
          <label className="contour-multi-column-search">
            <Icon icon="search" />
            <input
              aria-label={searchColumnsLabel}
              onChange={(event) => setQuery(event.currentTarget.value)}
              placeholder={`${searchColumnsLabel}...`}
              type="search"
              value={query}
            />
          </label>
          <div className="contour-multi-column-list">
            {filteredColumns.map((column) => {
              const isKept = selectedKeptColumnIds.has(column.id);
              return (
                <button
                  className={isKept ? "is-kept" : ""}
                  data-column-id={column.id}
                  key={column.id}
                  onClick={() => toggleColumn(column.id)}
                  type="button"
                >
                  <Icon icon={columnTypeIcon(column) as never} size={12} />
                  <span>{columnDisplayName(column)}</span>
                  {columnOldName(column) ? <small>{oldNameLabel}: {columnOldName(column)}</small> : null}
                  <span className="contour-multi-column-toggle" aria-hidden="true">
                    <span className="contour-multi-column-toggle-tooltip">{isKept ? removeColumnLabel : keepColumnLabel}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
        <section className="contour-multi-column-pane contour-multi-column-kept">
          <div className="contour-multi-column-pane-title">
            <strong>{keptColumnsLabel}</strong>
            <span>{i18n.t("contourAnalysis.columnsKeptCount", { kept: i18n.number(keptColumns.length), total: i18n.number(table.columns.length) })}</span>
            <button className="contour-multi-column-bulk" type="button">
              <Icon icon="swap-horizontal" size={14} />
              {bulkRenameColumnsLabel}
            </button>
          </div>
          <div className="contour-multi-column-list">
            {keptColumns.map((column, index) => (
              <div className="contour-multi-column-kept-row" data-column-id={column.id} key={column.id}>
                <div className="contour-multi-column-move-controls" aria-label={i18n.t("contourAnalysis.reorderColumns")}>
                  <Button
                    aria-label={i18n.t("contourAnalysis.moveColumnUp", { column: columnDisplayName(column) })}
                    disabled={index === 0}
                    icon="chevron-up"
                    minimal
                    onClick={() => moveKeptColumn(column.id, -1)}
                    small
                  />
                  <Button
                    aria-label={i18n.t("contourAnalysis.moveColumnDown", { column: columnDisplayName(column) })}
                    disabled={index === keptColumns.length - 1}
                    icon="chevron-down"
                    minimal
                    onClick={() => moveKeptColumn(column.id, 1)}
                    small
                  />
                </div>
                <Icon icon={columnTypeIcon(column) as never} size={12} />
                {editingColumnId === column.id ? (
                  <input
                    autoFocus
                    onBlur={() => commitRename(column)}
                    onChange={(event) => {
                      const nextValue = event.currentTarget.value;
                      setRenameDrafts((previous) => ({ ...previous, [column.id]: nextValue }));
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        commitRename(column);
                      }
                      if (event.key === "Escape") {
                        event.preventDefault();
                        cancelRename(column);
                      }
                    }}
                    value={renameDrafts[column.id] ?? columnDisplayName(column)}
                  />
                ) : (
                  <button className="contour-multi-column-name-button" onClick={() => startRename(column.id)} type="button">{columnDisplayName(column)}</button>
                )}
                {columnOldName(column) ? <small>{oldNameLabel}: {columnOldName(column)}</small> : null}
                <button className="contour-multi-column-remove-button" aria-label={removeColumnLabel} onClick={() => toggleColumn(column.id)} type="button">
                  <Icon icon="small-minus" size={12} />
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
      <div className="contour-multi-column-advanced">
        <strong>{i18n.t("contourAnalysis.advanced")}</strong>
        <label>
          <input checked readOnly type="radio" />
          <span>
            <strong>{removeNewColumnsLabel}</strong>
            <small>{removeNewColumnsDescription}</small>
          </span>
        </label>
        <label>
          <input readOnly type="radio" />
          <span>
            <strong>{keepNewColumnsLabel}</strong>
            <small>{keepNewColumnsDescription}</small>
          </span>
        </label>
        <span />
        <label className="contour-multi-column-checkbox">
          <input type="checkbox" />
          <span>{duplicateRowsLabel}</span>
        </label>
      </div>
      <footer className="contour-multi-column-actions">
        <Button onClick={resetPendingChanges}>{cancelLabel}</Button>
        <Button intent="primary" onClick={applyChanges}>{saveLabel}</Button>
      </footer>
    </section>
  );
}

function orderedColumnIdsFrom(table: DatasetPreviewTable, preferredOrder?: readonly string[]) {
  const availableColumnIds = table.columns.map((column) => column.id);
  const availableColumnIdSet = new Set(availableColumnIds);
  const orderedKnownIds = (preferredOrder ?? []).filter((columnId) => availableColumnIdSet.has(columnId));
  return [
    ...orderedKnownIds,
    ...availableColumnIds.filter((columnId) => !orderedKnownIds.includes(columnId))
  ];
}

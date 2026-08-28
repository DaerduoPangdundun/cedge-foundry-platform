import { Button, Icon, InputGroup } from "@blueprintjs/core";
import type { Ref } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import { CONTOUR_SUGGESTED_BOARDS, contourSuggestedCellWidth, type ContourSuggestedBoard } from "../AnalysisViewModel";
import {
  isContourCatalogSuggestedBoard,
  type ContourCatalogItem,
  type ContourEditColumnsToolId,
  type ContourTransformToolId
} from "../ContourAnalysisCatalogModel";
import type { ContourFindReplaceConfig } from "../ContourAnalysisWorkspaceModel";

type ContourCatalogPanelToolId = ContourEditColumnsToolId | ContourTransformToolId;
export function ContourCatalogPreview({
  item,
  noPreviewLabel,
  previewColumns,
  table
}: {
  item: ContourCatalogItem | ContourSuggestedBoard;
  noPreviewLabel: string;
  previewColumns: string[];
  table: DatasetPreviewTable;
}) {
  if (item.id === "join") return <ContourJoinPreview />;
  if (isContourCatalogSuggestedBoard(item.id)) {
    const board = CONTOUR_SUGGESTED_BOARDS.find((candidate) => candidate.id === item.id);
    if (board) return <ContourSuggestedPreview board={board} previewColumns={previewColumns} table={table} />;
  }
  if ("previewKind" in item && item.previewKind === "table") return <ContourColumnEditorPreview />;
  if ("previewKind" in item && item.previewKind === "combine") return <ContourCombineColumnsPreview />;
  if ("previewKind" in item && item.previewKind === "expression") return <ContourExpressionPreview />;
  if ("previewKind" in item && item.previewKind === "findReplace") return <ContourFindReplacePreview />;
  if ("previewKind" in item && item.previewKind === "parseDate") return <ContourParseDatePreview />;
  if ("previewKind" in item && item.previewKind === "convertTypes") return <ContourConvertTypesPreview />;
  return (
    <div className="contour-catalog-no-preview">
      <Icon icon="panel-stats" size={48} />
      <strong>{noPreviewLabel}</strong>
    </div>
  );
}

function ContourConvertTypesPreview() {
  return (
    <div className="contour-edit-preview contour-edit-preview--convert-types" aria-hidden="true">
      <ContourSuggestedMiniTable
        columns={["part_purity", "eq_id"]}
        rows={[
          ["97.5", "EQ-101"],
          ["99.1", "EQ-102"],
          ["96.8", "EQ-103"],
          ["98.4", "EQ-104"]
        ]}
      />
      <Icon icon="arrow-right" size={20} />
      <ContourSuggestedMiniTable
        columns={["part_purity", "eq_id"]}
        rows={[
          ["97.5", "EQ-101"],
          ["99.1", "EQ-102"],
          ["96.8", "EQ-103"],
          ["98.4", "EQ-104"]
        ]}
      />
    </div>
  );
}

function ContourJoinPreview() {
  return (
    <div className="contour-suggested-join-flow" aria-hidden="true">
      <div className="contour-suggested-join-inputs">
        <ContourSuggestedMiniTable
          columns={["part_id", "eq_id"]}
          rows={[
            ["PART0001", "EQ-7"],
            ["PART0002", "EQ-4"],
            ["PART0003", "EQ-7"]
          ]}
        />
        <ContourSuggestedMiniTable
          columns={["eq_id", "status"]}
          rows={[
            ["EQ-7", "active"],
            ["EQ-4", "repair"],
            ["EQ-2", "active"]
          ]}
        />
      </div>
      <Icon icon="arrow-right" size={22} />
      <ContourSuggestedMiniTable
        columns={["part_id", "eq_id", "status"]}
        rows={[
          ["PART0001", "EQ-7", "active"],
          ["PART0002", "EQ-4", "repair"],
          ["PART0003", "EQ-7", "active"]
        ]}
      />
    </div>
  );
}

function ContourFindReplacePreview() {
  return (
    <div className="contour-edit-preview contour-find-replace-preview" aria-hidden="true">
      <ContourSuggestedMiniTable
        columns={["store", "sales"]}
        rows={[
          ["Shanghai", "$25.65"],
          ["Suzhou", "$38.31"],
          ["Hangzhou", "$14.27"],
          ["Ningbo", "$9.53"]
        ]}
      />
      <Icon icon="arrow-right" size={20} />
      <ContourSuggestedMiniTable
        columns={["store", "sales"]}
        rows={[
          ["Shanghai", "25.65"],
          ["Suzhou", "38.31"],
          ["Hangzhou", "14.27"],
          ["Ningbo", "9.53"]
        ]}
      />
    </div>
  );
}

function ContourParseDatePreview() {
  return (
    <div className="contour-edit-preview contour-edit-preview--convert-types" aria-hidden="true">
      <ContourSuggestedMiniTable
        columns={["ship_date", "batch"]}
        rows={[
          ["2026-01-15", "A-100"],
          ["2026-02-03", "A-101"],
          ["2026-02-18", "A-102"],
          ["2026-03-07", "A-103"]
        ]}
      />
      <Icon icon="arrow-right" size={20} />
      <ContourSuggestedMiniTable
        columns={["ship_date", "batch"]}
        rows={[
          ["Date", "String"],
          ["Date", "String"],
          ["Date", "String"],
          ["Date", "String"]
        ]}
      />
    </div>
  );
}

function ContourColumnEditorPreview() {
  return (
    <div className="contour-edit-preview contour-edit-preview--columns" aria-hidden="true">
      <ContourSuggestedMiniTable
        columns={["units_sold", "price"]}
        rows={[
          ["", ""],
          ["", ""],
          ["", ""],
          ["", ""]
        ]}
      />
      <Icon icon="arrow-right" size={20} />
      <ContourSuggestedMiniTable
        columns={["units_sold", "price", "revenue"]}
        rows={[
          ["", "", ""],
          ["", "", ""],
          ["", "", ""],
          ["", "", ""]
        ]}
      />
    </div>
  );
}

function ContourCombineColumnsPreview() {
  return (
    <div className="contour-edit-preview contour-edit-preview--combine" aria-hidden="true">
      <ContourSuggestedMiniTable
        columns={["first_name", "last_name"]}
        rows={[
          ["", ""],
          ["", ""],
          ["", ""]
        ]}
      />
      <Icon icon="arrow-right" size={20} />
      <ContourSuggestedMiniTable
        columns={["full_name"]}
        rows={[
          [""],
          [""],
          [""]
        ]}
      />
    </div>
  );
}

function ContourExpressionPreview() {
  const i18n = useI18n();

  return (
    <div className="contour-expression-preview" aria-hidden="true">
      <div className="contour-expression-tabs">
        <strong><Icon icon="menu" size={13} /> {i18n.t("contourAnalysis.expressionLibrary")}</strong>
        <span><Icon icon="edit" size={12} /> {i18n.t("contourAnalysis.expressionEditor")}</span>
      </div>
      <div className="contour-expression-body">
        <div className="contour-expression-list">
          <span>{i18n.t("contourAnalysis.expressionNumber", { number: i18n.number(1) })}</span>
          <strong>{i18n.t("contourAnalysis.orderStatusCode")}</strong>
          <span>{i18n.t("contourAnalysis.expressionNumber", { number: i18n.number(3) })}</span>
        </div>
        <pre>{`case
 when status = "Open" then -1
 when status = "Closed" then 0
 else 1
end`}</pre>
      </div>
    </div>
  );
}

function ContourSuggestedPreview({
  board,
  previewColumns,
  table
}: {
  board: ContourSuggestedBoard;
  previewColumns: string[];
  table: DatasetPreviewTable;
}) {
  const tablePreviewColumns = previewColumns.length ? previewColumns : table.columns.slice(0, 4).map((column) => column.id);
  if (board.id === "filter") {
    const beforeRows = contourMiniTableRows(table, tablePreviewColumns, 4);
    const afterRows = beforeRows.slice(0, Math.max(1, Math.ceil(beforeRows.length / 2)));
    return (
      <div className="contour-suggested-filter-flow">
        <ContourSuggestedMiniTable columns={tablePreviewColumns} rows={beforeRows} />
        <Icon icon="arrow-right" size={22} />
        <ContourSuggestedMiniTable columns={tablePreviewColumns} rows={afterRows} />
      </div>
    );
  }

  if (board.id === "histogram") {
    return (
      <div className="contour-suggested-histogram" aria-hidden="true">
        {[62, 88, 44, 74, 31, 56].map((height, index) => (
          <span key={index} style={{ height: `${height}%` }} />
        ))}
      </div>
    );
  }

  if (board.id === "chart") {
    return (
      <div className="contour-suggested-chart" aria-hidden="true">
        {[18, 36, 31, 58, 52, 72, 66].map((height, index) => (
          <span key={index} style={{ height: `${height}%` }} />
        ))}
      </div>
    );
  }

  if (board.id === "groupBy") {
    return (
      <ContourSuggestedMiniTable
        columns={["group", "rows", "avg price"]}
        rows={[
          ["Kitchen", "48", "31.42"],
          ["Home", "36", "18.77"],
          ["Office", "22", "42.10"]
        ]}
      />
    );
  }

  return (
    <table>
      <thead>
        <tr>
          {tablePreviewColumns.map((column) => <th key={column}>{column}</th>)}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: 10 }, (_, rowIndex) => (
          <tr key={rowIndex}>
            {tablePreviewColumns.map((column, columnIndex) => (
              <td key={`${column}:${columnIndex}`}>
                <span
                  className="contour-suggested-cell-value"
                  style={{ width: contourSuggestedCellWidth(table.rows[rowIndex]?.[column], rowIndex, columnIndex) }}
                />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function contourMiniTableRows(table: DatasetPreviewTable, columns: string[], limit: number): string[][] {
  const rows = table.rows.slice(0, limit).map((row) =>
    columns.map((column) => String(row[column] ?? ""))
  );
  return rows.length ? rows : Array.from({ length: limit }, () => columns.map(() => ""));
}

function ContourSuggestedMiniTable({ columns, rows }: { columns: string[]; rows: string[][] }) {
  return (
    <table className="contour-suggested-mini-table">
      <thead>
        <tr>
          {columns.map((column) => <th key={column}>{column}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, rowIndex) => (
          <tr key={rowIndex}>
            {row.map((value, columnIndex) => <td key={`${rowIndex}:${columnIndex}`}>{value}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ContourFindReplaceBoard({
  activeCatalogItem,
  boardMenuLabel,
  canEdit,
  calculateSummaryLabel,
  cancelLabel,
  catalogItems,
  catalogOpen,
  catalogSearchLabel,
  catalogSearchPlaceholder,
  catalogSearchValue,
  caseSensitiveLabel,
  columnMenuOpen,
  columnsLabel,
  config,
  emptyCellsLabel,
  enabledLabel,
  findLabel,
  isPending,
  isSaved,
  nullCellsLabel,
  noPreviewLabel,
  noSuggestedBoardsLabel,
  previewColumns,
  replaceWithLabel,
  rootRef,
  saveLabel,
  savedLabel,
  selectColumnLabel,
  showDataLabel,
  table,
  title,
  updatingTransformationsLabel,
  useRegexLabel,
  valueOrPatternLabel,
  onCatalogItemFocus,
  onCatalogItemSelect,
  onCatalogSearchChange,
  onCancel,
  onColumnMenuToggle,
  onColumnSelect,
  onConfigChange,
  onSave
}: {
  activeCatalogItem: ContourCatalogItem | ContourSuggestedBoard;
  boardMenuLabel: string;
  canEdit: boolean;
  calculateSummaryLabel: string;
  cancelLabel: string;
  catalogItems: ReadonlyArray<ContourCatalogItem | ContourSuggestedBoard>;
  catalogOpen: boolean;
  catalogSearchLabel: string;
  catalogSearchPlaceholder: string;
  catalogSearchValue: string;
  caseSensitiveLabel: string;
  columnMenuOpen: boolean;
  columnsLabel: string;
  config: ContourFindReplaceConfig;
  emptyCellsLabel: string;
  enabledLabel: string;
  findLabel: string;
  isPending: boolean;
  isSaved: boolean;
  nullCellsLabel: string;
  noPreviewLabel: string;
  noSuggestedBoardsLabel: string;
  previewColumns: string[];
  replaceWithLabel: string;
  rootRef?: Ref<HTMLElement>;
  saveLabel: string;
  savedLabel: string;
  selectColumnLabel: string;
  showDataLabel: string;
  table: DatasetPreviewTable;
  title: string;
  updatingTransformationsLabel: string;
  useRegexLabel: string;
  valueOrPatternLabel: string;
  onCatalogItemFocus: (boardId: string) => void;
  onCatalogItemSelect: (board: ContourCatalogItem | ContourSuggestedBoard) => void;
  onCatalogSearchChange: (value: string) => void;
  onCancel: () => void;
  onColumnMenuToggle: () => void;
  onColumnSelect: (columnId: string) => void;
  onConfigChange: (patch: Partial<ContourFindReplaceConfig>) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const selectedColumn = table.columns.find((column) => column.id === config.columnId);
  const canSave = canEdit && !isPending && !isSaved && Boolean(selectedColumn && (config.findMode !== "value" || config.findValue));
  return (
    <section className={`contour-find-replace-board${isPending ? " is-updating" : ""}${catalogOpen ? " is-catalog" : ""}`} ref={rootRef}>
      <header className="contour-find-replace-header">
        <Icon icon="drag-handle-vertical" size={13} />
        <Icon icon="search" size={15} />
        <strong>{title}</strong>
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      {isPending ? (
        <>
          <div className="contour-find-replace-updating" role="status">
            {updatingTransformationsLabel}
          </div>
          <footer className="contour-find-replace-applied-footer">
            <button className="active" disabled type="button">{showDataLabel}</button>
            <button disabled type="button">{calculateSummaryLabel}</button>
            <span />
            <span className="contour-multi-column-enabled">
              <strong>{enabledLabel}</strong>
              <span />
            </span>
          </footer>
        </>
      ) : catalogOpen ? (
        <div className="contour-find-replace-catalog">
          <label className="contour-find-replace-field contour-find-replace-field--columns contour-find-replace-catalog-columns">
            <span>{columnsLabel}</span>
            <button
              aria-expanded={columnMenuOpen}
              className="contour-find-replace-column-trigger"
              disabled={!canEdit}
              onClick={onColumnMenuToggle}
              type="button"
            >
              {selectedColumn ? (
                <span className="contour-find-replace-column-chip">
                  {selectedColumn.label || selectedColumn.id}
                  <Icon icon="cross" size={11} />
                </span>
              ) : (
                <span>{selectColumnLabel}</span>
              )}
              <Icon icon={selectedColumn ? "cross" : "caret-down"} size={12} />
            </button>
            {columnMenuOpen ? (
              <div className="contour-find-replace-column-menu">
                <button
                  className={!selectedColumn ? "active" : ""}
                  onClick={() => onColumnSelect("")}
                  type="button"
                >
                  {selectColumnLabel}
                </button>
                {table.columns.map((column) => (
                  <button
                    className={column.id === config.columnId ? "active" : ""}
                    data-column-id={column.id}
                    key={column.id}
                    onClick={() => onColumnSelect(column.id)}
                    type="button"
                  >
                    {column.label || column.id}
                  </button>
                ))}
              </div>
            ) : null}
          </label>
          <label className="contour-find-replace-catalog-search">
            <Icon icon="search" />
            <input
              aria-label={catalogSearchLabel}
              onChange={(event) => onCatalogSearchChange(event.currentTarget.value)}
              placeholder={catalogSearchPlaceholder}
              type="search"
              value={catalogSearchValue}
            />
          </label>
          <div className="contour-find-replace-catalog-body">
            <div className="contour-find-replace-catalog-list">
              {catalogItems.length ? catalogItems.map((board) => (
                <button
                  className={board.id === activeCatalogItem.id ? "active" : ""}
                  data-board-id={board.id}
                  key={board.id}
                  onClick={() => onCatalogItemSelect(board)}
                  onFocus={() => onCatalogItemFocus(board.id)}
                  onMouseEnter={() => onCatalogItemFocus(board.id)}
                  type="button"
                >
                  <Icon icon={board.icon as never} />
                  <span>
                    <strong>
                      {i18n.t(board.labelKey)}
                      {"supportLabelKey" in board && board.supportLabelKey ? (
                        <small className="contour-suggested-support">{i18n.t(board.supportLabelKey)}</small>
                      ) : null}
                    </strong>
                    <small>{i18n.t(board.descriptionKey)}</small>
                  </span>
                  <span className="contour-suggested-capabilities" aria-hidden="true">
                    {board.capabilityIcons.map((icon) => <Icon icon={icon as never} key={icon} size={13} />)}
                  </span>
                </button>
              )) : (
                <div className="contour-suggested-empty">
                  <Icon icon="search" />
                  <span>{noSuggestedBoardsLabel}</span>
                </div>
              )}
            </div>
            <div className={`contour-find-replace-catalog-preview contour-suggested-preview contour-suggested-preview--${activeCatalogItem.id}`} aria-label={i18n.t(activeCatalogItem.labelKey)}>
              <ContourCatalogPreview
                item={activeCatalogItem}
                noPreviewLabel={noPreviewLabel}
                previewColumns={previewColumns}
                table={table}
              />
            </div>
          </div>
        </div>
      ) : (
        <>
      <div className="contour-find-replace-body">
        <label className="contour-find-replace-field contour-find-replace-field--columns">
          <span>{columnsLabel}</span>
          <button
            aria-expanded={columnMenuOpen}
            className="contour-find-replace-column-trigger"
            disabled={!canEdit}
            onClick={onColumnMenuToggle}
            type="button"
          >
            {selectedColumn ? (
              <span className="contour-find-replace-column-chip">
                {selectedColumn.label || selectedColumn.id}
                <Icon icon="cross" size={11} />
              </span>
            ) : (
              <span>{selectColumnLabel}</span>
            )}
            <Icon icon={selectedColumn ? "cross" : "caret-down"} size={12} />
          </button>
          {columnMenuOpen ? (
            <div className="contour-find-replace-column-menu">
              <button
                className={!selectedColumn ? "active" : ""}
                onClick={() => onColumnSelect("")}
                type="button"
              >
                {selectColumnLabel}
              </button>
              {table.columns.map((column) => (
                <button
                  className={column.id === config.columnId ? "active" : ""}
                  data-column-id={column.id}
                  key={column.id}
                  onClick={() => onColumnSelect(column.id)}
                  type="button"
                >
                  {column.label || column.id}
                </button>
              ))}
            </div>
          ) : null}
        </label>
        <div className="contour-find-replace-field contour-find-replace-field--find">
          <span>{findLabel}</span>
          <label className="contour-find-replace-radio contour-find-replace-radio--value">
            <input
              checked={config.findMode === "value"}
              disabled={!canEdit}
              onChange={() => onConfigChange({ findMode: "value" })}
              type="radio"
            />
            <span>{valueOrPatternLabel}</span>
          </label>
          <InputGroup
            disabled={!canEdit || config.findMode !== "value"}
            onChange={(event) => onConfigChange({ findValue: event.currentTarget.value })}
            placeholder={valueOrPatternLabel}
            value={config.findValue}
          />
        </div>
        <div className="contour-find-replace-options">
          <label>
            <input
              checked={config.caseSensitive}
              disabled={!canEdit}
              onChange={(event) => onConfigChange({ caseSensitive: event.currentTarget.checked })}
              type="checkbox"
            />
            <span>{caseSensitiveLabel}</span>
          </label>
          <label>
            <input
              checked={config.useRegex}
              disabled={!canEdit}
              onChange={(event) => onConfigChange({ useRegex: event.currentTarget.checked })}
              type="checkbox"
            />
            <span>{useRegexLabel}</span>
          </label>
        </div>
        <label className="contour-find-replace-radio contour-find-replace-radio--empty">
          <input
            checked={config.findMode === "empty"}
            disabled={!canEdit}
            onChange={() => onConfigChange({ findMode: "empty" })}
            type="radio"
          />
          <span>{emptyCellsLabel}</span>
        </label>
        <label className="contour-find-replace-radio contour-find-replace-radio--null">
          <input
            checked={config.findMode === "null"}
            disabled={!canEdit}
            onChange={() => onConfigChange({ findMode: "null" })}
            type="radio"
          />
          <span>{nullCellsLabel}</span>
        </label>
        <label className="contour-find-replace-field contour-find-replace-field--replace">
          <span>{replaceWithLabel}</span>
          <InputGroup
            disabled={!canEdit}
            onChange={(event) => onConfigChange({ replaceValue: event.currentTarget.value })}
            placeholder={replaceWithLabel}
            value={config.replaceValue}
          />
        </label>
      </div>
      <footer className="contour-find-replace-footer">
        <span />
        <Button disabled={!canEdit} onClick={onCancel} small>{cancelLabel}</Button>
        <Button disabled={!canSave} intent={isSaved ? undefined : "primary"} onClick={onSave} small>
          {isSaved ? savedLabel : saveLabel}
        </Button>
      </footer>
        </>
      )}
    </section>
  );
}

export function ContourEditColumnsPanel<TToolId extends ContourCatalogPanelToolId>({
  activeItem,
  items,
  noPreviewLabel,
  searchLabel,
  searchPlaceholder,
  toolLabel,
  value,
  onActivate,
  onChange,
  onClose,
  onSelect
}: {
  activeItem: ContourCatalogItem & { id: TToolId };
  items: ReadonlyArray<ContourCatalogItem & { id: TToolId }>;
  noPreviewLabel: string;
  searchLabel: string;
  searchPlaceholder: string;
  toolLabel: string;
  value: string;
  onActivate: (toolId: TToolId) => void;
  onChange: (value: string) => void;
  onClose: () => void;
  onSelect: (toolId: TToolId) => void;
}) {
  const i18n = useI18n();
  return (
    <section className="contour-suggested-panel contour-edit-columns-panel" aria-label={toolLabel}>
      <div className="contour-suggested-search">
        <Icon icon="search" />
        <input
          aria-label={searchLabel}
          onChange={(event) => onChange(event.currentTarget.value)}
          placeholder={searchPlaceholder}
          type="search"
          value={value}
        />
        <button onClick={onClose} type="button">
          <Icon icon="panel-table" size={13} />
          <span>{toolLabel}</span>
          <Icon icon="cross" size={12} />
        </button>
      </div>
      <div className="contour-edit-columns-body">
        <div className="contour-edit-columns-list">
          {items.length ? items.map((item) => (
            <button
              className={item.id === activeItem.id ? "active" : ""}
              key={item.id}
              onClick={() => onSelect(item.id)}
              onFocus={() => onActivate(item.id)}
              onMouseEnter={() => onActivate(item.id)}
              type="button"
            >
              <Icon icon={item.icon as never} />
              <span>
                <strong>
                  {i18n.t(item.labelKey)}
                  {item.supportLabelKey ? (
                    <small className="contour-suggested-support">{i18n.t(item.supportLabelKey)}</small>
                  ) : null}
                </strong>
                <small>{i18n.t(item.descriptionKey)}</small>
              </span>
              <span className="contour-suggested-capabilities" aria-hidden="true">
                {item.capabilityIcons.map((icon) => <Icon icon={icon as never} key={icon} size={13} />)}
              </span>
            </button>
          )) : (
            <div className="contour-suggested-empty">
              <Icon icon="search" />
              <span>{i18n.t("contourAnalysis.noSuggestedBoards")}</span>
            </div>
          )}
        </div>
        <div className={`contour-edit-columns-preview contour-edit-columns-preview--${activeItem.id}`}>
          <ContourCatalogPreview
            item={activeItem}
            noPreviewLabel={noPreviewLabel}
            previewColumns={[]}
            table={{ columns: [], rows: [], totalRows: 0 }}
          />
        </div>
      </div>
    </section>
  );
}

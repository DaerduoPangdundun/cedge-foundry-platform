import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useEffect, useState, type Ref } from "react";
import { useI18n } from "../../../i18n/context";
import type { ContourI18nKey, ContourJoinMode } from "../ContourAnalysisCatalogModel";

export type ContourJoinMatchMode = "all" | "any";

export interface ContourJoinMatchCondition {
  id: string;
  currentColumn: string;
  incomingColumn: string;
}

export interface ContourJoinSaveConfig {
  incomingColumns: string[];
  matchMode: ContourJoinMatchMode;
  matchConditions: ContourJoinMatchCondition[];
  incomingPrefixEnabled: boolean;
  incomingPrefix: string;
  removeDuplicateIncomingRows: boolean;
}

export function ContourJoinBoard({
  boardMenuLabel,
  cancelLabel,
  chooseDatasetLabel,
  closeLabel,
  currentColumns,
  datasetMenuDatasets,
  datasetMenuOpen,
  datasetMenuPaths,
  datasetsInAnalysisLabel,
  joinModeLabel,
  menuOpen,
  modes,
  pathsInAnalysisLabel,
  saveLabel,
  savedConfig,
  selectDatasetLabel,
  selectedDatasetName,
  selectedMode,
  title,
  onChangeDataset,
  onDatasetMenuSelect,
  onDatasetMenuToggle,
  onClose,
  onModeMenuToggle,
  onModeSelect,
  onSave,
  rootRef
}: {
  boardMenuLabel: string;
  cancelLabel: string;
  chooseDatasetLabel: string;
  closeLabel: string;
  currentColumns: string[];
  datasetMenuDatasets: string[];
  datasetMenuOpen: boolean;
  datasetMenuPaths: string[];
  datasetsInAnalysisLabel: string;
  joinModeLabel: string;
  menuOpen: boolean;
  modes: {
    id: ContourJoinMode;
    labelKey: ContourI18nKey;
    descriptionKey: ContourI18nKey;
  }[];
  pathsInAnalysisLabel: string;
  saveLabel: string;
  savedConfig?: ContourJoinSaveConfig | null;
  selectDatasetLabel: string;
  selectedDatasetName: string | null;
  selectedMode: ContourJoinMode;
  title: string;
  onChangeDataset: () => void;
  onDatasetMenuSelect: (target: "datasets" | "paths" | "selectDataset", itemName?: string) => void;
  onDatasetMenuToggle: () => void;
  onClose: () => void;
  onModeMenuToggle: () => void;
  onModeSelect: (mode: ContourJoinMode) => void;
  onSave: (config: ContourJoinSaveConfig) => void;
  rootRef: Ref<HTMLElement>;
}) {
  const i18n = useI18n();
  const [activeDatasetMenuItem, setActiveDatasetMenuItem] = useState<"datasets" | "paths" | null>(null);
  const [incomingColumnMenuOpen, setIncomingColumnMenuOpen] = useState(false);
  const [incomingColumnQuery, setIncomingColumnQuery] = useState("");
  const [incomingColumnsSelected, setIncomingColumnsSelected] = useState<string[]>([]);
  const [incomingPrefixEnabled, setIncomingPrefixEnabled] = useState(false);
  const [incomingPrefix, setIncomingPrefix] = useState("");
  const [removeDuplicateIncomingRows, setRemoveDuplicateIncomingRows] = useState(false);
  const [matchMode, setMatchMode] = useState<ContourJoinMatchMode>("all");
  const [matchConditions, setMatchConditions] = useState<ContourJoinMatchCondition[]>([]);
  const [currentColumnsKept, setCurrentColumnsKept] = useState<string[]>(currentColumns);
  const selectedModeItem = modes.find((mode) => mode.id === selectedMode) ?? modes[0];
  const incomingColumns = [
    "equipment_id",
    "equipment_name",
    "equipment_model",
    "equipment_type",
    "equipment_installation_date",
    "equipment_capacity",
    "equipment_inspection_date",
    "equipment_inspection_id"
  ];
  const normalizedIncomingColumnQuery = incomingColumnQuery.trim().toLowerCase();
  const filteredIncomingColumns = incomingColumns.filter((column) =>
    !normalizedIncomingColumnQuery || column.toLowerCase().includes(normalizedIncomingColumnQuery)
  );
  const selectedIncomingColumnSet = new Set(incomingColumnsSelected);
  const matchIncomingColumns = incomingColumns;
  const matchCurrentColumns = currentColumnsKept.length ? currentColumnsKept : currentColumns;

  useEffect(() => {
    if (!datasetMenuOpen) setActiveDatasetMenuItem(null);
  }, [datasetMenuOpen]);

  useEffect(() => {
    setCurrentColumnsKept(currentColumns);
    setIncomingColumnsSelected(savedConfig?.incomingColumns ?? []);
    setIncomingColumnQuery("");
    setIncomingColumnMenuOpen(false);
    setIncomingPrefixEnabled(savedConfig?.incomingPrefixEnabled ?? false);
    setIncomingPrefix(savedConfig?.incomingPrefix ?? "");
    setRemoveDuplicateIncomingRows(savedConfig?.removeDuplicateIncomingRows ?? false);
    setMatchMode(savedConfig?.matchMode ?? "all");
    setMatchConditions(savedConfig?.matchConditions ?? []);
  }, [currentColumns, savedConfig, selectedDatasetName]);

  function addIncomingColumn(column: string) {
    setIncomingColumnsSelected((columns) => columns.includes(column) ? columns : [...columns, column]);
    setIncomingColumnQuery("");
    setIncomingColumnMenuOpen(false);
  }

  function removeIncomingColumn(column: string) {
    setIncomingColumnsSelected((columns) => columns.filter((item) => item !== column));
  }

  function addAllIncomingColumns() {
    setIncomingColumnsSelected(incomingColumns);
    setIncomingColumnQuery("");
    setIncomingColumnMenuOpen(false);
  }

  function addMatchCondition() {
    const currentColumn = matchCurrentColumns.find((column) => column === "eq_id")
      ?? matchCurrentColumns.find((column) => column.endsWith("_id"))
      ?? matchCurrentColumns[0]
      ?? "";
    const incomingColumn = matchIncomingColumns.find((column) => column === "equipment_id")
      ?? matchIncomingColumns.find((column) => column.endsWith("_id"))
      ?? matchIncomingColumns[0]
      ?? "";
    if (!currentColumn || !incomingColumn) return;
    setMatchConditions((conditions) => [
      ...conditions,
      {
        id: `condition-${Date.now()}-${conditions.length}`,
        currentColumn,
        incomingColumn
      }
    ]);
  }

  function updateMatchCondition(conditionId: string, patch: Partial<Omit<ContourJoinMatchCondition, "id">>) {
    setMatchConditions((conditions) => conditions.map((condition) =>
      condition.id === conditionId ? { ...condition, ...patch } : condition
    ));
  }

  function removeMatchCondition(conditionId: string) {
    setMatchConditions((conditions) => conditions.filter((condition) => condition.id !== conditionId));
  }

  function removeCurrentColumn(column: string) {
    setCurrentColumnsKept((columns) => columns.filter((item) => item !== column));
    setMatchConditions((conditions) => conditions.filter((condition) => condition.currentColumn !== column));
  }

  const saveDisabledReason = !selectedDatasetName
    ? selectDatasetLabel
    : !incomingColumnsSelected.length
      ? i18n.t("contourAnalysis.joinNoColumnsJoinedDescription")
      : i18n.t("contourAnalysis.joinAddingColumns", {
        selected: i18n.number(incomingColumnsSelected.length),
        total: i18n.number(incomingColumns.length)
      });
  const saveDisabled = !selectedDatasetName || !incomingColumnsSelected.length;

  return (
    <section className="contour-join-board" aria-label={title} ref={rootRef}>
      <header className="contour-join-board-header">
        <Icon icon="drag-handle-vertical" size={14} />
        <Icon icon="join-table" size={15} />
        <strong>{title}</strong>
        <span />
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={closeLabel} icon="cross" minimal small onClick={onClose} />
      </header>
      <div className={`contour-join-board-body${selectedDatasetName ? " has-selected-dataset" : ""}`}>
        <div className="contour-join-mode-row">
          <span className="contour-join-mode-label">{joinModeLabel}</span>
          <div className="contour-join-mode-wrap">
            <button
              aria-expanded={menuOpen}
              aria-haspopup="listbox"
              className="contour-join-mode-button"
              onClick={onModeMenuToggle}
              type="button"
            >
              <Icon icon="join-table" size={14} />
              <span>{i18n.t(selectedModeItem.labelKey)}</span>
              <Icon icon="caret-down" size={11} />
            </button>
            {menuOpen ? (
              <div className="contour-join-mode-menu" role="listbox" aria-label={joinModeLabel}>
                {modes.map((mode) => (
                  <button
                    aria-selected={mode.id === selectedMode}
                    className={mode.id === selectedMode ? "active" : ""}
                    key={mode.id}
                    onClick={() => onModeSelect(mode.id)}
                    role="option"
                    type="button"
                  >
                    <Icon icon={(mode.id === "addColumns" ? "join-table" : mode.id === "intersection" ? "intersection" : "flows") as never} size={15} />
                    <span>
                      <strong>{i18n.t(mode.labelKey)}</strong>
                      <small>{i18n.t(mode.descriptionKey)}</small>
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <span className="contour-join-from-label">{i18n.t("contourAnalysis.joinFrom")}</span>
          {selectedDatasetName ? (
            <div className="contour-join-selected-dataset">
              <Tag icon="panel-table" minimal>{selectedDatasetName}</Tag>
              <Tag minimal>{i18n.t("contourAnalysis.mainBranch")}</Tag>
              <Button onClick={onChangeDataset} small>{i18n.t("contourAnalysis.joinChangeDataset")}</Button>
            </div>
          ) : (
            <div className="contour-join-dataset-wrap">
              <Button aria-expanded={datasetMenuOpen} aria-haspopup="menu" intent="primary" onClick={onDatasetMenuToggle}>
                {chooseDatasetLabel}
              </Button>
              {datasetMenuOpen ? (
                <div className="contour-join-dataset-menu" role="menu">
                  <div className="contour-join-dataset-menu-row">
                    <button
                      className={activeDatasetMenuItem === "datasets" ? "active" : ""}
                      onClick={() => setActiveDatasetMenuItem("datasets")}
                      onFocus={() => setActiveDatasetMenuItem("datasets")}
                      onMouseEnter={() => setActiveDatasetMenuItem("datasets")}
                      role="menuitem"
                      type="button"
                    >
                      <Icon icon="panel-table" size={15} />
                      <span>{datasetsInAnalysisLabel}</span>
                      <Icon className="contour-join-dataset-menu-caret" icon="caret-right" size={11} />
                    </button>
                    {activeDatasetMenuItem === "datasets" ? (
                      <div className="contour-join-dataset-submenu" role="menu">
                        {datasetMenuDatasets.map((item) => (
                          <button key={item} onClick={() => onDatasetMenuSelect("datasets", item)} role="menuitem" type="button">
                            <Icon icon="panel-table" size={15} />
                            <span>{item}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="contour-join-dataset-menu-row">
                    <button
                      className={activeDatasetMenuItem === "paths" ? "active" : ""}
                      onClick={() => setActiveDatasetMenuItem("paths")}
                      onFocus={() => setActiveDatasetMenuItem("paths")}
                      onMouseEnter={() => setActiveDatasetMenuItem("paths")}
                      role="menuitem"
                      type="button"
                    >
                      <Icon icon="flows" size={15} />
                      <span>{pathsInAnalysisLabel}</span>
                      <Icon className="contour-join-dataset-menu-caret" icon="caret-right" size={11} />
                    </button>
                    {activeDatasetMenuItem === "paths" ? (
                      <div className="contour-join-dataset-submenu" role="menu">
                        {datasetMenuPaths.map((item) => (
                          <button key={item} onClick={() => onDatasetMenuSelect("paths", item)} role="menuitem" type="button">
                            <Icon icon="flows" size={15} />
                            <span>{item}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <button onClick={() => onDatasetMenuSelect("selectDataset")} onMouseEnter={() => setActiveDatasetMenuItem(null)} role="menuitem" type="button">
                    <Icon icon="folder-open" size={15} />
                    <span>{selectDatasetLabel}</span>
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
        {selectedDatasetName ? (
          <div className="contour-join-config-grid">
            <strong className="contour-join-config-label">{i18n.t("contourAnalysis.joinChooseColumns")}</strong>
            <div className="contour-join-current-columns">
              <header><span>{i18n.t("contourAnalysis.joinCurrentColumns")}</span><small>{i18n.t("contourAnalysis.joinKeepingColumns", { kept: i18n.number(currentColumnsKept.length), total: i18n.number(currentColumns.length) })}</small></header>
              {currentColumnsKept.map((column) => (
                <button key={column} onClick={() => removeCurrentColumn(column)} type="button">
                  <Icon icon={column.includes("date") ? "calendar" : column.includes("purity") ? "numbered-list" : "citation"} size={13} />
                  <span>{column}</span>
                  <Icon icon="cross" size={13} />
                </button>
              ))}
              <footer>
                <Icon icon={currentColumnsKept.length === currentColumns.length ? "tick" : "filter-list"} size={13} />
                <span>{currentColumnsKept.length === currentColumns.length
                  ? i18n.t("contourAnalysis.joinKeepingAllColumns")
                  : i18n.t("contourAnalysis.joinKeepingColumnCount", { count: i18n.number(currentColumnsKept.length) })}</span>
                <button onClick={() => {
                  setCurrentColumnsKept([]);
                  setMatchConditions([]);
                }} type="button">{i18n.t("contourAnalysis.clearAll")}</button>
              </footer>
            </div>
            <Icon className="contour-join-config-plus" icon="plus" size={18} />
            <div className="contour-join-incoming-columns">
              <header><span><Icon icon="panel-table" size={15} />{selectedDatasetName}</span><small>{i18n.t("contourAnalysis.joinAddingColumns", { selected: i18n.number(incomingColumnsSelected.length), total: i18n.number(incomingColumns.length) })}</small></header>
              {incomingColumnsSelected.length ? (
                <div className="contour-join-added-incoming">
                  {incomingColumnsSelected.map((incomingColumn) => (
                    <button key={incomingColumn} onClick={() => removeIncomingColumn(incomingColumn)} type="button">
                      <Icon icon={incomingColumn.includes("capacity") ? "numbered-list" : "citation"} size={13} />
                      <span>{incomingPrefixEnabled && incomingPrefix ? `${incomingPrefix}${incomingColumn}` : incomingColumn}</span>
                      <Icon icon="cross" size={13} />
                    </button>
                  ))}
                  <div className="contour-join-added-empty-space" />
                </div>
              ) : (
                <div className="contour-join-empty-incoming">
                  <strong>{i18n.t("contourAnalysis.joinNoColumnsJoined")}</strong>
                  <span>{i18n.t("contourAnalysis.joinNoColumnsJoinedDescription")}</span>
                </div>
              )}
              <div className="contour-join-incoming-picker">
                <InputGroup
                  leftIcon="search"
                  onFocus={() => setIncomingColumnMenuOpen(true)}
                  onClick={() => setIncomingColumnMenuOpen(true)}
                  onChange={(event) => setIncomingColumnQuery(event.currentTarget.value)}
                  placeholder={i18n.t("contourAnalysis.joinAddColumns")}
                  value={incomingColumnQuery}
                />
                {incomingColumnMenuOpen ? (
                  <div className="contour-join-incoming-menu" role="listbox">
                    {filteredIncomingColumns.map((column) => (
                      <button
                        className={selectedIncomingColumnSet.has(column) ? "active" : ""}
                        key={column}
                        onClick={() => addIncomingColumn(column)}
                        role="option"
                        type="button"
                      >
                        <Icon icon={column.includes("date") ? "calendar" : column.includes("capacity") ? "numbered-list" : "citation"} size={13} />
                        <span>{column}</span>
                        {selectedIncomingColumnSet.has(column) ? <Icon icon="tick" size={13} /> : null}
                      </button>
                    ))}
                    <button className="contour-join-incoming-add-all" onClick={addAllIncomingColumns} type="button">
                      <Icon icon="plus" size={13} />
                      <span>{i18n.t("contourAnalysis.joinAddAllResults")}</span>
                    </button>
                  </div>
                ) : null}
              </div>
              {incomingColumnsSelected.length ? (
                <div className="contour-join-prefix-banner">
                  <Icon icon="info-sign" size={14} />
                  {incomingPrefixEnabled ? (
                    <InputGroup
                      aria-label={i18n.t("contourAnalysis.joinIncomingColumnPrefix")}
                      onChange={(event) => setIncomingPrefix(event.currentTarget.value)}
                      placeholder={i18n.t("contourAnalysis.joinPrefix")}
                      small
                      value={incomingPrefix}
                    />
                  ) : (
                    <span>{i18n.t("contourAnalysis.joinPrefixDescription")}</span>
                  )}
                  <button
                    onClick={() => {
                      setIncomingPrefixEnabled((enabled) => !enabled);
                      if (incomingPrefixEnabled) setIncomingPrefix("");
                    }}
                    type="button"
                  >
                    {incomingPrefixEnabled ? i18n.t("contourAnalysis.joinRemovePrefix") : i18n.t("contourAnalysis.joinAddPrefix")}
                  </button>
                </div>
              ) : null}
              <label>
                <input
                  checked={removeDuplicateIncomingRows}
                  onChange={(event) => setRemoveDuplicateIncomingRows(event.currentTarget.checked)}
                  type="checkbox"
                />
                {i18n.t("contourAnalysis.joinRemoveDuplicateIncomingRows")}
              </label>
            </div>
            <strong className="contour-join-match-label">{i18n.t("contourAnalysis.joinMatchConditions")}</strong>
            <div className="contour-join-match-panel">
              <div className="contour-join-match-controls">
                <div className="contour-join-match-toggle">
                  <button className={matchMode === "all" ? "active" : ""} onClick={() => setMatchMode("all")} type="button">{i18n.t("contourAnalysis.joinMatchAll")}</button>
                  <button className={matchMode === "any" ? "active" : ""} onClick={() => setMatchMode("any")} type="button">{i18n.t("contourAnalysis.joinMatchAny")}</button>
                </div>
                <button
                  className="contour-join-add-condition"
                  disabled={!matchCurrentColumns.length || !matchIncomingColumns.length}
                  onClick={addMatchCondition}
                  type="button"
                >
                  <Icon icon="plus" size={14} />{i18n.t("contourAnalysis.joinAddMatchCondition")}
                </button>
              </div>
              {matchConditions.length ? (
                <div className="contour-join-condition-list">
                  {matchConditions.map((condition, index) => (
                    <div className="contour-join-condition-row" key={condition.id}>
                      <span>{index === 0 ? i18n.t("contourAnalysis.where") : matchMode === "all" ? i18n.t("contourAnalysis.and") : i18n.t("contourAnalysis.or")}</span>
                      <label>
                        <select
                          aria-label={i18n.t("contourAnalysis.joinCurrentColumn")}
                          onChange={(event) => updateMatchCondition(condition.id, { currentColumn: event.currentTarget.value })}
                          value={condition.currentColumn}
                        >
                          {matchCurrentColumns.map((column) => <option key={column} value={column}>{column}</option>)}
                        </select>
                      </label>
                      <strong>=</strong>
                      <label>
                        <select
                          aria-label={i18n.t("contourAnalysis.joinIncomingColumn")}
                          onChange={(event) => updateMatchCondition(condition.id, { incomingColumn: event.currentTarget.value })}
                          value={condition.incomingColumn}
                        >
                          {matchIncomingColumns.map((column) => <option key={column} value={column}>{column}</option>)}
                        </select>
                      </label>
                      <Button aria-label={i18n.t("contourAnalysis.joinRemoveMatchCondition")} icon="trash" minimal onClick={() => removeMatchCondition(condition.id)} small />
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
      <footer className="contour-join-board-footer">
        <span className={saveDisabled ? "contour-join-save-status is-blocked" : "contour-join-save-status"}>
          {saveDisabledReason}
        </span>
        <Button onClick={onClose}>{cancelLabel}</Button>
        <Button
          disabled={saveDisabled}
          intent="primary"
          onClick={() => onSave({
            incomingColumns: incomingColumnsSelected,
            matchMode,
            matchConditions,
            incomingPrefixEnabled,
            incomingPrefix,
            removeDuplicateIncomingRows
          })}
        >
          {saveLabel}
        </Button>
      </footer>
    </section>
  );
}

import { Button, Icon, InputGroup, Spinner } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import { useEffect, useRef, useState, type Ref } from "react";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  DEFAULT_CONTOUR_FILTER_CONFIG,
  contourFilterParameterExpression,
  contourFilterCalendarCells,
  contourFilterColumnIcon,
  contourFilterConfigCanSave,
  contourFilterDateDisplayValue,
  contourFilterDateParts,
  contourFilterDaysInMonth,
  contourFilterRuleForColumn,
  type ContourFilterConfig,
  type ContourFilterOperator,
  type ContourFilterParameter,
  type ContourFilterRule
} from "../ContourAnalysisWorkspaceModel";
export function ContourFilterBoard({
  addFilterLabel,
  addParameterLabel,
  allFiltersLabel,
  anyFiltersLabel,
  boardMenuLabel,
  canEdit,
  calculateSummaryLabel,
  cancelLabel,
  caseSensitiveLabel,
  columnMenuOpen,
  configureBoardLabel,
  config,
  dataLoading,
  dataOpen,
  dataSizeLabel,
  datePlaceholderLabel,
  enabledLabel,
  filterOneLabel,
  hideDataLabel,
  isSaved,
  keepLabel,
  operatorMenuOpen,
  parameters = [],
  calculatingLabel,
  removeDuplicateRowsLabel,
  removeLabel,
  removeRowsLabel,
  rootRef,
  nextMonthLabel,
  monthLabels,
  rowsThatMatchLabel,
  saveLabel,
  savedLabel,
  selectColumnLabel,
  showDataLabel,
  table,
  title,
  previousMonthLabel,
  weekdayLabels,
  onCancel,
  onColumnMenuToggle,
  onColumnSelect,
  onConfigChange,
  onCalculateSummary,
  onClose,
  onHideData,
  onOperatorMenuToggle,
  onOperatorSelect,
  onRuleChange,
  onSave,
  onShowData
}: {
  addFilterLabel: string;
  addParameterLabel: string;
  allFiltersLabel: string;
  anyFiltersLabel: string;
  boardMenuLabel: string;
  canEdit: boolean;
  calculateSummaryLabel: string;
  cancelLabel: string;
  caseSensitiveLabel: string;
  columnMenuOpen: boolean;
  configureBoardLabel: string;
  config: ContourFilterConfig;
  dataLoading: boolean;
  dataOpen: boolean;
  dataSizeLabel: string;
  datePlaceholderLabel: string;
  enabledLabel: string;
  filterOneLabel: string;
  hideDataLabel: string;
  isSaved: boolean;
  keepLabel: string;
  operatorMenuOpen: boolean;
  parameters?: ReadonlyArray<ContourFilterParameter>;
  calculatingLabel: string;
  removeDuplicateRowsLabel: string;
  removeLabel: string;
  removeRowsLabel: string;
  rootRef?: Ref<HTMLElement>;
  nextMonthLabel: string;
  monthLabels: readonly string[];
  rowsThatMatchLabel: string;
  saveLabel: string;
  savedLabel: string;
  selectColumnLabel: string;
  showDataLabel: string;
  table: DatasetPreviewTable;
  title: string;
  previousMonthLabel: string;
  weekdayLabels: readonly string[];
  onCancel: () => void;
  onColumnMenuToggle: () => void;
  onColumnSelect: (ruleIndex: number, columnId: string) => void;
  onConfigChange: (patch: Partial<ContourFilterConfig>) => void;
  onCalculateSummary: () => void;
  onClose: () => void;
  onHideData: () => void;
  onOperatorMenuToggle: () => void;
  onOperatorSelect: (ruleIndex: number, operator: ContourFilterOperator) => void;
  onRuleChange: (ruleIndex: number, patch: Partial<ContourFilterRule>) => void;
  onSave: () => void;
  onShowData: () => void;
}) {
  const rules = config.rules.length ? config.rules : DEFAULT_CONTOUR_FILTER_CONFIG.rules;
  const rule = rules[0] ?? DEFAULT_CONTOUR_FILTER_CONFIG.rules[0];
  const i18n = useI18n();
  const [activeRuleIndex, setActiveRuleIndex] = useState(0);
  const [columnQuery, setColumnQuery] = useState("");
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [dateMonthMenuOpen, setDateMonthMenuOpen] = useState(false);
  const [dateYearMenuOpen, setDateYearMenuOpen] = useState(false);
  const [configuringSaved, setConfiguringSaved] = useState(false);
  const [matchModeMenuOpen, setMatchModeMenuOpen] = useState(false);
  const [calendarYear, setCalendarYear] = useState(2025);
  const [calendarMonth, setCalendarMonth] = useState(8);
  const yearMenuRef = useRef<HTMLDivElement | null>(null);
  const activeRule = rules[Math.min(activeRuleIndex, rules.length - 1)] ?? rule;
  const activeColumn = table.columns.find((column) => column.id === activeRule.columnId);
  const isDateFilter = activeColumn?.type === "date" || activeColumn?.type === "timestamp";
  const operatorOptionsForColumn = (column: DatasetPreviewTable["columns"][number] | undefined): Array<{ id: ContourFilterOperator; label: string }> => column?.type === "date" || column?.type === "timestamp"
    ? [
      { id: "onOrAfter", label: "on or after" },
      { id: "on", label: "on" },
      { id: "before", label: "before" },
      { id: "onOrBefore", label: "on or before" }
    ]
    : [
      { id: "is", label: "is" },
      { id: "isNot", label: "is not" },
      { id: "contains", label: "contains" },
      { id: "isEmpty", label: "is empty" },
      { id: "isNotEmpty", label: "is not empty" }
  ];
  const canSave = canEdit && !isSaved && contourFilterConfigCanSave(config);
  const summaryModeLabel = config.keepMode === "keep" ? keepLabel : removeRowsLabel;
  const summaryMatchLabel = config.matchMode === "all" ? allFiltersLabel : anyFiltersLabel;
  const showSavedSummary = isSaved && !configuringSaved;
  const selectedDateParts = contourFilterDateParts(activeRule.value);
  const calendarCells = contourFilterCalendarCells(calendarYear, calendarMonth);
  const calendarYears = Array.from({ length: 45 }, (_, index) => 1994 + index);
  const normalizedColumnQuery = columnQuery.trim().toLowerCase();
  const filteredColumns = table.columns.filter((column) => {
    const label = column.label || column.id;
    return !normalizedColumnQuery ||
      column.id.toLowerCase().includes(normalizedColumnQuery) ||
      label.toLowerCase().includes(normalizedColumnQuery);
  });

  useEffect(() => {
    if (!columnMenuOpen) setColumnQuery("");
  }, [columnMenuOpen]);

  useEffect(() => {
    if (!datePickerOpen || !isDateFilter) return;
    const parts = contourFilterDateParts(activeRule.value);
    setCalendarYear(parts.year);
    setCalendarMonth(parts.month);
    setDateMonthMenuOpen(false);
    setDateYearMenuOpen(false);
  }, [activeRule.value, datePickerOpen, isDateFilter]);

  useEffect(() => {
    if (!dateYearMenuOpen) return;
    const menu = yearMenuRef.current;
    const active = menu?.querySelector(".active") as HTMLElement | null;
    if (!menu || !active) return;
    const activeTop = active.offsetTop;
    const activeBottom = active.offsetTop + active.offsetHeight;
    if (activeTop < menu.scrollTop) {
      menu.scrollTop = activeTop;
    } else if (activeBottom > menu.scrollTop + menu.clientHeight) {
      menu.scrollTop = activeBottom - menu.clientHeight;
    }
  }, [calendarYear, dateYearMenuOpen]);

  function selectColumn(columnId: string) {
    onColumnSelect(activeRuleIndex, columnId);
    setColumnQuery("");
    setDatePickerOpen(false);
    setDateMonthMenuOpen(false);
    setDateYearMenuOpen(false);
  }

  function selectMatchMode(matchMode: ContourFilterConfig["matchMode"]) {
    onConfigChange({ matchMode });
    setMatchModeMenuOpen(false);
  }

  function changeCalendarMonth(offset: number) {
    const nextDate = new Date(Date.UTC(calendarYear, calendarMonth + offset, 1));
    setCalendarYear(nextDate.getUTCFullYear());
    setCalendarMonth(nextDate.getUTCMonth());
    setDateMonthMenuOpen(false);
    setDateYearMenuOpen(false);
  }

  function selectCalendarDay(cell: { day: number; month: number; year: number }) {
    onRuleChange(activeRuleIndex, { value: contourFilterDateDisplayValue(cell.year, cell.month, cell.day) });
    setCalendarYear(cell.year);
    setCalendarMonth(cell.month);
    setDatePickerOpen(false);
    setDateMonthMenuOpen(false);
    setDateYearMenuOpen(false);
  }

  function selectCalendarMonth(month: number) {
    const nextDay = Math.min(selectedDateParts.day, contourFilterDaysInMonth(calendarYear, month));
    onRuleChange(activeRuleIndex, { value: contourFilterDateDisplayValue(calendarYear, month, nextDay) });
    setCalendarMonth(month);
    setDateMonthMenuOpen(false);
  }

  function selectCalendarYear(year: number) {
    const nextDay = Math.min(selectedDateParts.day, contourFilterDaysInMonth(year, calendarMonth));
    onRuleChange(activeRuleIndex, { value: contourFilterDateDisplayValue(year, calendarMonth, nextDay) });
    setCalendarYear(year);
    setDateMonthMenuOpen(false);
    setDateYearMenuOpen(false);
  }

  function addFilterRule() {
    const existingColumnIds = new Set(rules.map((item) => item.columnId).filter(Boolean));
    const nextColumn = table.columns.find((column) => !existingColumnIds.has(column.id)) ?? table.columns[0];
    const baseRule = rules[rules.length - 1] ?? DEFAULT_CONTOUR_FILTER_CONFIG.rules[0];
    const nextRules = [
      ...rules.map((item) => ({ ...item })),
      contourFilterRuleForColumn({ ...baseRule, value: "" }, nextColumn)
    ];
    onConfigChange({ rules: nextRules });
    setActiveRuleIndex(nextRules.length - 1);
    setColumnQuery("");
    if (nextColumn) onColumnMenuToggle();
    setDatePickerOpen(false);
    setDateMonthMenuOpen(false);
    setDateYearMenuOpen(false);
  }

  function removeFilterRule(ruleIndex: number) {
    const nextRules = rules.filter((_, index) => index !== ruleIndex);
    onConfigChange({ rules: nextRules.length ? nextRules : DEFAULT_CONTOUR_FILTER_CONFIG.rules.map((item) => ({ ...item })) });
    setActiveRuleIndex(Math.max(0, Math.min(ruleIndex, nextRules.length - 1)));
    setColumnQuery("");
    setDatePickerOpen(false);
    setDateMonthMenuOpen(false);
    setDateYearMenuOpen(false);
  }

  function selectParameterValue(ruleIndex: number, parameter: ContourFilterParameter) {
    onRuleChange(ruleIndex, { value: contourFilterParameterExpression(parameter) });
  }

  const runtimeLabels = {
    currentUser:i18n.t("contourAnalysis.filterRuntime.currentUser"),now:i18n.t("contourAnalysis.filterRuntime.now"),
    dayStart:i18n.t("contourAnalysis.filterRuntime.dayStart"),nextDayStart:i18n.t("contourAnalysis.filterRuntime.nextDayStart")
  };
  function filterRuleSummary(currentRule: ContourFilterRule) {
    const column = table.columns.find((candidate) => candidate.id === currentRule.columnId);
    const columnName = column?.label || column?.id || currentRule.columnId || selectColumnLabel;
    const selectedOperator = operatorOptionsForColumn(column).find((option) => option.id === currentRule.operator) ?? operatorOptionsForColumn(column)[0];
    const parameter = contourFilterParameterDisplay(currentRule.value, parameters);
    const value = currentRule.operator === "isEmpty" || currentRule.operator === "isNotEmpty"
      ? ""
      : currentRule.valueSource ? runtimeLabels[currentRule.valueSource] : parameter?.name ?? currentRule.value;
    return {
      columnName,
      operatorLabel: selectedOperator.label,
      parameterDefaultValue: parameter?.defaultValue,
      value
    };
  }

  return (
    <section className={`contour-filter-board${showSavedSummary ? " is-saved" : ""}`} ref={rootRef}>
      <header className="contour-filter-header">
        <Icon icon="drag-handle-vertical" size={13} />
        <Icon icon="filter" size={15} />
        <strong>{title}</strong>
        <Button
          aria-label={boardMenuLabel}
          icon="cog"
          minimal
          onClick={() => {
            if (isSaved) setConfiguringSaved(true);
          }}
          small
          title={configureBoardLabel}
        />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal onClick={onClose} small />
      </header>
      {showSavedSummary ? (
        <>
          <div className="contour-filter-applied">
            <button type="button">{summaryModeLabel}<Icon icon="caret-down" size={10} /></button>
            <span>{rowsThatMatchLabel}</span>
            <button type="button">{summaryMatchLabel}</button>
            {rules.map((currentRule, ruleIndex) => {
              const summary = filterRuleSummary(currentRule);
              return (
                <span className="contour-filter-rule-summary" key={`${currentRule.columnId}-${ruleIndex}`}>
                  <button type="button">{summary.columnName}</button>
                  <span>{summary.operatorLabel}</span>
                  {summary.value ? (
                    <button
                      className={summary.parameterDefaultValue !== undefined ? "contour-filter-parameter-summary" : ""}
                      title={summary.parameterDefaultValue}
                      type="button"
                    >
                      {summary.value}
                    </button>
                  ) : null}
                </span>
              );
            })}
          </div>
          <footer className="contour-filter-applied-footer">
            <button className="active" onClick={onShowData} type="button">
              <Icon icon="panel-table" size={14} />
              <span>{showDataLabel}</span>
            </button>
            {dataOpen ? (
              <span className="contour-filter-data-status">
                {dataLoading ? <Spinner size={14} /> : null}
                <span>{dataLoading ? calculatingLabel : dataSizeLabel}</span>
              </span>
            ) : (
              <button onClick={onCalculateSummary} type="button">
                <Icon icon="calculator" size={14} />
                <span>{calculateSummaryLabel}</span>
              </button>
            )}
            <span />
            <span className="contour-multi-column-enabled">
              <strong>{enabledLabel}</strong>
              <span />
            </span>
          </footer>
        </>
      ) : (
      <>
      <div className="contour-filter-body">
        <div className="contour-filter-mode-row">
          <button disabled={!canEdit} onClick={() => onConfigChange({ keepMode: config.keepMode === "keep" ? "remove" : "keep" })} type="button">
            <Icon icon="filter" size={14} />
            <span>{config.keepMode === "keep" ? keepLabel : removeLabel}</span>
            <Icon icon="caret-down" size={10} />
          </button>
          <span>{rowsThatMatchLabel}</span>
          <div className="contour-filter-match-field">
            <button
              aria-expanded={matchModeMenuOpen}
              disabled={!canEdit}
              onClick={() => setMatchModeMenuOpen((open) => !open)}
              type="button"
            >
              <span>{config.matchMode === "all" ? allFiltersLabel : anyFiltersLabel}</span>
              <Icon icon="caret-down" size={10} />
            </button>
            {matchModeMenuOpen ? (
              <div className="contour-filter-match-menu">
                <button
                  onClick={() => selectMatchMode("all")}
                  type="button"
                >
                  {allFiltersLabel}
                </button>
                <button
                  onClick={() => selectMatchMode("any")}
                  type="button"
                >
                  {anyFiltersLabel}
                </button>
              </div>
            ) : null}
          </div>
        </div>
        {rules.map((currentRule, ruleIndex) => {
          const currentSelectedColumn = table.columns.find((column) => column.id === currentRule.columnId);
          const currentIsDateFilter = (currentSelectedColumn?.type === "date" || currentSelectedColumn?.type === "timestamp");
          const currentOperatorOptions = operatorOptionsForColumn(currentSelectedColumn);
          const currentSelectedOperator = currentOperatorOptions.find((option) => option.id === currentRule.operator) ?? currentOperatorOptions[0];
          const currentNeedsValue = currentRule.operator !== "isEmpty" && currentRule.operator !== "isNotEmpty";
          const ruleMenuActive = activeRuleIndex === ruleIndex;
          return (
            <div className="contour-filter-rule-row" key={ruleIndex}>
              <strong>{ruleIndex === 0 ? filterOneLabel : `Filter ${ruleIndex + 1}`}</strong>
              <Button
                aria-label={removeLabel}
                disabled={!canEdit || rules.length === 1}
                icon="trash"
                minimal
                onClick={() => removeFilterRule(ruleIndex)}
                small
              />
              <div className="contour-filter-column-field">
                {columnMenuOpen && ruleMenuActive ? (
                  <label className="contour-filter-column-trigger is-searching">
                    <input
                      autoFocus
                      aria-label={selectColumnLabel}
                      disabled={!canEdit}
                      onChange={(event) => setColumnQuery(event.currentTarget.value)}
                      placeholder={currentSelectedColumn ? currentSelectedColumn.label || currentSelectedColumn.id : selectColumnLabel}
                      type="search"
                      value={columnQuery}
                    />
                    <Icon icon="caret-down" size={12} />
                  </label>
                ) : (
                  <button
                    aria-expanded={columnMenuOpen && ruleMenuActive}
                    className="contour-filter-column-trigger"
                    disabled={!canEdit}
                    onClick={() => {
                      setActiveRuleIndex(ruleIndex);
                      onColumnMenuToggle();
                    }}
                    type="button"
                  >
                    {currentSelectedColumn ? (
                      <span className="contour-filter-column-token">
                        <Icon icon={contourFilterColumnIcon(currentSelectedColumn) as never} size={12} />
                        {currentSelectedColumn.label || currentSelectedColumn.id}
                      </span>
                    ) : (
                      <span>{selectColumnLabel}</span>
                    )}
                    <Icon icon="caret-down" size={12} />
                  </button>
                )}
                {columnMenuOpen && ruleMenuActive ? (
                  <div className="contour-filter-column-menu">
                    {filteredColumns.map((column) => (
                      <button
                        className={column.id === currentRule.columnId ? "active" : ""}
                        data-column-id={column.id}
                        key={column.id}
                        onClick={() => selectColumn(column.id)}
                        type="button"
                      >
                        <Icon icon={contourFilterColumnIcon(column) as never} size={13} />
                        <span>{column.label || column.id}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className="contour-filter-operator-field">
                <button
                  aria-expanded={operatorMenuOpen && ruleMenuActive}
                  className="contour-filter-operator-trigger"
                  disabled={!canEdit}
                  onClick={() => {
                    setActiveRuleIndex(ruleIndex);
                    onOperatorMenuToggle();
                  }}
                  type="button"
                >
                  <span>{currentSelectedOperator.label}</span>
                  <Icon icon="caret-down" size={12} />
                </button>
                {operatorMenuOpen && ruleMenuActive ? (
                  <div className="contour-filter-operator-menu">
                    {currentOperatorOptions.map((option) => (
                      <button
                        className={option.id === currentRule.operator ? "active" : ""}
                        key={option.id}
                        onClick={() => onOperatorSelect(ruleIndex, option.id)}
                        type="button"
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              {currentNeedsValue ? <select aria-label={i18n.t("contourAnalysis.filterRuntime.source")} disabled={!canEdit}
                value={currentRule.valueSource ?? ""} onChange={event=>onRuleChange(ruleIndex,{valueSource:(event.target.value || undefined) as ContourFilterRule["valueSource"],value:""})}>
                <option value="">{i18n.t("contourAnalysis.filterRuntime.fixed")}</option>
                {Object.entries(runtimeLabels).filter(([key])=>currentIsDateFilter?key!=="currentUser":key==="currentUser").map(([key,label])=><option key={key} value={key}>{label}</option>)}
              </select> : null}
              {currentRule.valueSource ? <span>{runtimeLabels[currentRule.valueSource]}</span> : currentIsDateFilter ? (
                <div className="contour-filter-date-value">
                  <div className="contour-filter-date-field">
                    <input
                      disabled={!canEdit || !currentNeedsValue}
                      onChange={(event) => onRuleChange(ruleIndex, { value: event.currentTarget.value })}
                      onClick={() => {
                        setActiveRuleIndex(ruleIndex);
                        setDatePickerOpen(true);
                      }}
                      onFocus={() => {
                        setActiveRuleIndex(ruleIndex);
                        setDatePickerOpen(true);
                      }}
                      placeholder={datePlaceholderLabel}
                      type="text"
                      value={currentNeedsValue ? currentRule.value : ""}
                    />
                    {datePickerOpen && ruleMenuActive ? (
                      <div className="contour-filter-calendar-popover">
                        <header>
                          <button
                            className="contour-filter-calendar-month"
                            onClick={() => {
                              setDateMonthMenuOpen((open) => !open);
                              setDateYearMenuOpen(false);
                            }}
                            type="button"
                          >
                            {monthLabels[calendarMonth]}
                            <Icon icon="double-caret-vertical" size={10} />
                          </button>
                          <button
                            className="contour-filter-calendar-year"
                            onClick={() => {
                              setDateYearMenuOpen((open) => !open);
                              setDateMonthMenuOpen(false);
                            }}
                            type="button"
                          >
                            {calendarYear}
                            <Icon icon="double-caret-vertical" size={10} />
                          </button>
                          <button aria-label={previousMonthLabel} onClick={() => changeCalendarMonth(-1)} type="button">
                            <Icon icon="chevron-left" size={15} />
                          </button>
                          <button aria-label={nextMonthLabel} onClick={() => changeCalendarMonth(1)} type="button">
                            <Icon icon="chevron-right" size={15} />
                          </button>
                        </header>
                        <div className="contour-filter-calendar-weekdays">
                          {weekdayLabels.map((day) => <span key={day}>{day}</span>)}
                        </div>
                        <div className="contour-filter-calendar-grid">
                          {calendarCells.map((cell, index) => {
                            const active = cell.day === selectedDateParts.day && cell.month === selectedDateParts.month && cell.year === selectedDateParts.year;
                            return (
                              <button
                                className={[cell.muted ? "muted" : "", active ? "active" : ""].filter(Boolean).join(" ")}
                                key={`${cell.year}-${cell.month}-${cell.day}-${index}`}
                                onClick={() => selectCalendarDay(cell)}
                                type="button"
                              >
                                {cell.day}
                              </button>
                            );
                          })}
                        </div>
                        {dateMonthMenuOpen ? (
                          <div className="contour-filter-month-menu">
                            {monthLabels.map((monthLabel, month) => (
                              <button
                                className={month === selectedDateParts.month ? "active" : ""}
                                key={monthLabel}
                                onClick={() => selectCalendarMonth(month)}
                                type="button"
                              >
                                {month === selectedDateParts.month ? <Icon icon="tick" size={12} /> : <span />}
                                <span>{monthLabel}</span>
                              </button>
                            ))}
                          </div>
                        ) : null}
                        {dateYearMenuOpen ? (
                          <div className="contour-filter-year-menu" ref={yearMenuRef}>
                            {calendarYears.map((year) => (
                              <button
                                className={year === selectedDateParts.year ? "active" : ""}
                                key={year}
                                onClick={() => selectCalendarYear(year)}
                                type="button"
                              >
                                {year === selectedDateParts.year ? <Icon icon="tick" size={12} /> : <span />}
                                <span>{year}</span>
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  <button disabled type="button">-04:00</button>
                </div>
              ) : (
                <div className="contour-filter-value-field">
                  <InputGroup
                    disabled={!canEdit || !currentNeedsValue}
                    onChange={(event) => onRuleChange(ruleIndex, { value: event.currentTarget.value })}
                    placeholder={addParameterLabel}
                    value={currentNeedsValue ? currentRule.value : ""}
                  />
                  {currentNeedsValue && parameters.length ? (
                    <div className="contour-filter-parameter-options">
                      {parameters.map((parameter) => (
                        <button
                          key={parameter.name}
                          onClick={() => selectParameterValue(ruleIndex, parameter)}
                          type="button"
                        >
                          <Icon icon="variable" size={12} />
                          <span>{parameter.name}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              )}
              {currentIsDateFilter ? (
                <span aria-hidden="true" />
              ) : (
                <label className="contour-filter-case">
                  <input
                    checked={config.caseSensitive}
                    disabled={!canEdit}
                    onChange={(event) => onConfigChange({ caseSensitive: event.currentTarget.checked })}
                    type="checkbox"
                  />
                  <span>{caseSensitiveLabel}</span>
                </label>
              )}
            </div>
          );
        })}
        <button className="contour-filter-add" disabled={!canEdit} onClick={addFilterRule} type="button">
          <Icon icon="add" size={14} />
          <span>{addFilterLabel}</span>
        </button>
        <label className="contour-filter-dedupe">
          <input
            checked={config.removeDuplicateRows}
            disabled={!canEdit}
            onChange={(event) => onConfigChange({ removeDuplicateRows: event.currentTarget.checked })}
            type="checkbox"
          />
          <span>{removeDuplicateRowsLabel}</span>
        </label>
      </div>
      <footer className="contour-filter-footer">
        <button className="active" onClick={onShowData} type="button">
          <Icon icon="panel-table" size={14} />
          <span>{showDataLabel}</span>
        </button>
        <button onClick={onHideData} type="button">{hideDataLabel}</button>
        <span />
        <span className="contour-multi-column-enabled">
          <strong>{enabledLabel}</strong>
          <span />
        </span>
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

function contourFilterParameterDisplay(value: string, parameters: ReadonlyArray<ContourFilterParameter>) {
  const match = value.trim().match(/^parameter\s*\(\s*["']([^"']+)["']\s*\)$/i);
  if (!match) return null;
  const parameter = parameters.find((candidate) => candidate.name === match[1]);
  return parameter ? { name: parameter.name, defaultValue: parameter.defaultValue } : { name: match[1], defaultValue: "" };
}

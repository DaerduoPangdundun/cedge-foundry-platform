import { Button, Icon } from "@blueprintjs/core";
import { useEffect, useRef, useState, type Ref } from "react";
import { useI18n } from "../../../i18n/context";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  CONTOUR_CONVERT_TYPES,
  type ContourConvertTypesConfig,
  type ContourConvertTypesRule,
  type ContourConvertTypesTargetType
} from "../ContourAnalysisWorkspaceModel";
export function ContourConvertTypesBoard({
  boardMenuLabel,
  canEdit,
  cancelLabel,
  calculateSummaryLabel,
  columnMenuOpen,
  config,
  dataOpen,
  enabledLabel,
  filterColumnsLabel,
  hideDataLabel,
  isApplied,
  isSaved,
  rootRef,
  saveLabel,
  savedLabel,
  selectColumnLabel,
  showDataLabel,
  table,
  title,
  typeConversionsLabel,
  onCancel,
  onCalculateSummary,
  onColumnMenuToggle,
  onColumnSelect,
  onTypeSelect,
  onHideData,
  onShowData,
  onTitleChange,
  onSave
}: {
  boardMenuLabel: string;
  canEdit: boolean;
  cancelLabel: string;
  calculateSummaryLabel: string;
  columnMenuOpen: boolean;
  config: ContourConvertTypesConfig;
  dataOpen: boolean;
  enabledLabel: string;
  filterColumnsLabel: string;
  hideDataLabel: string;
  isApplied: boolean;
  isSaved: boolean;
  rootRef?: Ref<HTMLElement>;
  saveLabel: string;
  savedLabel: string;
  selectColumnLabel: string;
  showDataLabel: string;
  table: DatasetPreviewTable;
  title: string;
  typeConversionsLabel: string;
  onCancel: () => void;
  onCalculateSummary: () => void;
  onColumnMenuToggle: () => void;
  onColumnSelect: (ruleIndex: number, columnId: string) => void;
  onTypeSelect: (ruleIndex: number, targetType: ContourConvertTypesTargetType) => void;
  onHideData: () => void;
  onShowData: () => void;
  onTitleChange: (title: string) => void;
  onSave: () => void;
}) {
  const i18n = useI18n();
  const [activeColumnRuleIndex, setActiveColumnRuleIndex] = useState(0);
  const [activeTypeRuleIndex, setActiveTypeRuleIndex] = useState<number | null>(null);
  const [columnQuery, setColumnQuery] = useState("");
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(title);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const rows: Array<ContourConvertTypesRule & { isNew?: boolean }> = [
    ...config.rules,
    { columnId: "", targetType: "string", isNew: true }
  ];
  const canSave = canEdit && config.rules.length > 0 && !isSaved;
  const normalizedColumnQuery = columnQuery.trim().toLowerCase();
  const filteredColumns = table.columns.filter((column) => {
    const label = column.label || column.id;
    return !normalizedColumnQuery ||
      column.id.toLowerCase().includes(normalizedColumnQuery) ||
      label.toLowerCase().includes(normalizedColumnQuery);
  });

  useEffect(() => {
    if (!titleEditing) setTitleDraft(title);
  }, [title, titleEditing]);

  useEffect(() => {
    if (!titleEditing) return;
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
  }, [titleEditing]);

  function columnIcon(column: DatasetPreviewTable["columns"][number]) {
    if (column.type === "date") return "calendar";
    if (column.type === "integer" || column.type === "double") return "numerical";
    return "citation";
  }

  function selectColumn(ruleIndex: number, columnId: string) {
    onColumnSelect(ruleIndex, columnId);
    setColumnQuery("");
  }

  function commitTitle() {
    const nextTitle = titleDraft.trim();
    onTitleChange(nextTitle || title);
    setTitleEditing(false);
  }

  function cancelTitleEdit() {
    setTitleDraft(title);
    setTitleEditing(false);
  }

  function appliedRuleSummary(rule: ContourConvertTypesRule) {
    const column = table.columns.find((candidate) => candidate.id === rule.columnId);
    const selectedType = CONTOUR_CONVERT_TYPES.find((type) => type.id === rule.targetType) ?? CONTOUR_CONVERT_TYPES[6];
    return {
      columnName: column?.label || column?.id || rule.columnId,
      typeLabel: selectedType.label
    };
  }

  return (
    <section className={[
      "contour-convert-types-board",
      config.rules.length ? "has-rules" : "",
      isApplied ? "is-applied" : ""
    ].filter(Boolean).join(" ")} ref={rootRef}>
      <header className="contour-find-replace-header">
        <Icon icon="drag-handle-vertical" size={13} />
        <Icon icon="flows" size={15} />
        {titleEditing ? (
          <input
            className="contour-board-title-input"
            ref={titleInputRef}
            style={{ width: `${Math.max(72, Math.min(220, titleDraft.length * 7 + 28))}px` }}
            value={titleDraft}
            onBlur={commitTitle}
            onChange={(event) => setTitleDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commitTitle();
              }
              if (event.key === "Escape") {
                event.preventDefault();
                cancelTitleEdit();
              }
            }}
          />
        ) : (
          <button className="contour-board-title-button" onClick={() => setTitleEditing(true)} type="button">
            <strong>{title}</strong>
          </button>
        )}
        <Button aria-label={boardMenuLabel} icon="cog" minimal small />
        <Button aria-label={boardMenuLabel} icon="more" minimal small />
        <Button aria-label={boardMenuLabel} icon="cross" minimal small />
      </header>
      {isApplied ? (
        <>
          <div className="contour-convert-types-applied">
            {config.rules.map((rule) => {
              const summary = appliedRuleSummary(rule);
              return (
                <div className="contour-convert-types-applied-row" key={rule.columnId}>
                  <Icon icon="flows" size={15} />
                  <span>
                    {i18n.t("contourAnalysis.convertTypeApplied", {
                      column: summary.columnName,
                      type: summary.typeLabel
                    })}
                  </span>
                </div>
              );
            })}
          </div>
          <footer className="contour-multi-column-applied-footer">
            <button className="active" onClick={dataOpen ? onHideData : onShowData} type="button">
              <Icon icon="panel-table" size={14} />
              <span>{dataOpen ? hideDataLabel : showDataLabel}</span>
            </button>
            <button onClick={onCalculateSummary} type="button">
              <Icon icon="calculator" size={14} />
              <span>{calculateSummaryLabel}</span>
            </button>
            <span />
            <span className="contour-multi-column-enabled">
              <strong>{enabledLabel}</strong>
              <span />
            </span>
          </footer>
        </>
      ) : (
        <>
          <div className="contour-convert-types-body">
            <span className="contour-convert-types-label">{typeConversionsLabel}</span>
            <div className="contour-convert-types-rules">
              {rows.map((rule, ruleIndex) => {
                const selectedColumn = table.columns.find((column) => column.id === rule.columnId);
                const selectedType = CONTOUR_CONVERT_TYPES.find((type) => type.id === rule.targetType) ?? CONTOUR_CONVERT_TYPES[6];
                return (
                  <div className="contour-convert-types-row" key={`${rule.columnId || "new"}-${ruleIndex}`}>
                    <button
                      aria-expanded={columnMenuOpen && activeColumnRuleIndex === ruleIndex}
                      className="contour-convert-types-column-trigger"
                      disabled={!canEdit}
                      onClick={() => {
                        setActiveColumnRuleIndex(ruleIndex);
                        setActiveTypeRuleIndex(null);
                        onColumnMenuToggle();
                      }}
                      type="button"
                    >
                      {selectedColumn ? (
                        <span className="contour-convert-types-token">
                          <Icon icon={columnIcon(selectedColumn) as never} size={12} />
                          {selectedColumn.label || selectedColumn.id}
                        </span>
                      ) : (
                        <span>{selectColumnLabel}</span>
                      )}
                      <Icon icon="caret-down" size={12} />
                    </button>
                    {selectedColumn ? (
                      <>
                        <Icon className="contour-convert-types-arrow" icon="arrow-right" size={16} />
                        <button
                          aria-expanded={activeTypeRuleIndex === ruleIndex}
                          className="contour-convert-types-type-trigger"
                          disabled={!canEdit}
                          onClick={() => {
                            setActiveTypeRuleIndex((current) => current === ruleIndex ? null : ruleIndex);
                            if (columnMenuOpen) onColumnMenuToggle();
                          }}
                          type="button"
                        >
                          <span className="contour-convert-types-token">
                            {selectedType.icon ? <Icon icon={selectedType.icon as never} size={13} /> : <small>{selectedType.iconText}</small>}
                            {selectedType.label}
                          </span>
                          <Icon icon="caret-down" size={12} />
                        </button>
                        <button
                          aria-label={cancelLabel}
                          className="contour-convert-types-remove"
                          disabled={!canEdit}
                          onClick={() => selectColumn(ruleIndex, "")}
                          type="button"
                        >
                          <Icon icon="small-minus" size={15} />
                        </button>
                      </>
                    ) : null}
                    {columnMenuOpen && activeColumnRuleIndex === ruleIndex ? (
                      <div className="contour-convert-types-column-menu">
                        <label className="contour-convert-types-menu-search">
                          <Icon icon="search" size={14} />
                          <input
                            autoFocus
                            onChange={(event) => setColumnQuery(event.currentTarget.value)}
                            placeholder={filterColumnsLabel}
                            type="search"
                            value={columnQuery}
                          />
                        </label>
                        <div>
                          {filteredColumns.map((column, columnIndex) => (
                            <button
                              className={column.id === rule.columnId || (!rule.columnId && columnIndex === 0) ? "active" : ""}
                              data-column-id={column.id}
                              key={column.id}
                              onClick={() => selectColumn(ruleIndex, column.id)}
                              type="button"
                            >
                              <Icon icon={columnIcon(column) as never} size={13} />
                              <span>{column.label || column.id}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    {activeTypeRuleIndex === ruleIndex ? (
                      <div className="contour-convert-types-type-menu">
                        {CONTOUR_CONVERT_TYPES.map((type) => (
                          <button
                            className={type.id === rule.targetType ? "active" : ""}
                            key={type.id}
                            onClick={() => {
                              onTypeSelect(ruleIndex, type.id);
                              setActiveTypeRuleIndex(null);
                            }}
                            type="button"
                          >
                            {type.icon ? <Icon icon={type.icon as never} size={13} /> : <small>{type.iconText}</small>}
                            <span>{type.label}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
          <footer className="contour-find-replace-footer">
            <span />
            <Button disabled={!canEdit} onClick={onCancel} small>{cancelLabel}</Button>
            <Button disabled={!canSave} intent={canSave ? "primary" : undefined} onClick={onSave} small>
              {isSaved ? savedLabel : saveLabel}
            </Button>
          </footer>
        </>
      )}
    </section>
  );
}

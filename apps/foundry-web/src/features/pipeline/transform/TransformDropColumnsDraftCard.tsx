import { Button, Icon, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { castTypeOptions } from "./pipelineTransformCatalog";
import { transformDraftTitle } from "./pipelineTransformEditorLabels";
import { columnLabel, type TransformDraft } from "./pipelineTransformDraftModel";
import { TransformDraftCardHeader } from "./TransformDraftCardHeader";
import { TransformDraftFooter } from "./TransformDraftFooter";

export function TransformDropColumnsDraftCard({
  activeColumns,
  draft,
  i18n,
  onApply,
  removeDropColumn,
  selectDropColumn,
  setDraft
}: {
  activeColumns: PipelinePreviewColumn[];
  draft: TransformDraft | null;
  i18n: I18nApi;
  onApply: () => void;
  removeDropColumn: (columnKey: string) => void;
  selectDropColumn: (columnKey: string) => void;
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
}) {
  if (!draft || (draft.kind !== "dropColumns" && draft.kind !== "selectColumns" && draft.kind !== "applyToMultipleColumns")) return null;
  const dropDraft = draft;
  const labelKey = draft.kind === "applyToMultipleColumns"
    ? "pipeline.transform.columnsToTransform"
    : draft.kind === "selectColumns"
    ? "pipeline.transform.columnsToSelect"
    : "pipeline.transform.columnsToDrop";

  function renderDropColumnMenu() {
    if (!dropDraft.dropColumnOpen) return null;
    const trimmed = dropDraft.dropColumnQuery.trim().toLowerCase();
    const filteredColumns = activeColumns.filter((column) =>
      !trimmed || column.key.toLowerCase().includes(trimmed) || column.label.toLowerCase().includes(trimmed)
    );
    return (
      <div className="pipeline-transform-drop-menu">
        <header className="pipeline-transform-drop-menu-header">
          <strong>{i18n.t("pipeline.transform.columnsSelected", { selected: i18n.number(dropDraft.dropColumnKeys.length), total: i18n.number(activeColumns.length) })}</strong>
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
            <button
              type="button"
              onClick={() => setDraft((current) => current && (current.kind === "dropColumns" || current.kind === "selectColumns" || current.kind === "applyToMultipleColumns")
                ? { ...current, dropColumnKeys: activeColumns.map((column) => column.key), dropColumnOpen: true }
                : current)}
            >
              {i18n.t("pipeline.transform.selectAll")}
            </button>
            <button
              disabled={!dropDraft.dropColumnKeys.length}
              type="button"
              onClick={() => setDraft((current) => current && (current.kind === "dropColumns" || current.kind === "selectColumns" || current.kind === "applyToMultipleColumns")
                ? { ...current, dropColumnKeys: [], dropColumnOpen: true }
                : current)}
            >
              {i18n.t("pipeline.transform.deselectAll")}
            </button>
          </div>
        </header>
        <section>
          {filteredColumns.map((column) => (
            <button
              aria-label={`${i18n.t(labelKey)} ${column.label} ${column.type}`}
              className={dropDraft.dropColumnKeys.includes(column.key) ? "selected" : ""}
              key={column.key}
              type="button"
              onClick={() => selectDropColumn(column.key)}
            >
              <span>{column.label}</span>
              <small>{column.type}</small>
            </button>
          ))}
        </section>
        <footer>
          <input
            aria-label={i18n.t("pipeline.transform.searchForColumns")}
            placeholder={i18n.t("pipeline.transform.searchForColumns")}
            value={dropDraft.dropColumnQuery}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setDraft((current) => current && (current.kind === "dropColumns" || current.kind === "selectColumns" || current.kind === "applyToMultipleColumns")
                ? { ...current, dropColumnQuery: value, dropColumnOpen: true }
                : current);
            }}
          />
          <button type="button">
            {i18n.t("pipeline.transform.selectTypes")}
            <Icon icon="caret-down" />
          </button>
          <button
            aria-label={i18n.t("common.cancel")}
            type="button"
            onClick={() => setDraft((current) => current && (current.kind === "dropColumns" || current.kind === "selectColumns" || current.kind === "applyToMultipleColumns") ? { ...current, dropColumnOpen: false } : current)}
          >
            <Icon icon="cross" />
          </button>
        </footer>
      </div>
    );
  }

  return (
    <section className="pipeline-transform-draft-card pipeline-transform-drop-card">
      <TransformDraftCardHeader i18n={i18n} title={transformDraftTitle(draft, i18n).toUpperCase()} onClose={() => setDraft(null)} />
      <div className="pipeline-transform-drop-body">
        <label>{i18n.t(labelKey)} *</label>
        <div className="pipeline-transform-drop-field">
          <div className="pipeline-transform-drop-input">
            {draft.dropColumnKeys.map((columnKey) => (
              <Tag key={columnKey} minimal icon="citation" rightIcon="cross" onRemove={() => removeDropColumn(columnKey)}>
                {columnLabel(activeColumns, columnKey)}
              </Tag>
            ))}
            <input
              aria-label={i18n.t(labelKey)}
              placeholder={draft.dropColumnKeys.length ? "" : i18n.t("pipeline.transform.searchForColumns")}
              value={draft.dropColumnQuery}
              onChange={(event) => setDraft((current) => current && (current.kind === "dropColumns" || current.kind === "selectColumns" || current.kind === "applyToMultipleColumns")
                ? { ...current, dropColumnQuery: event.currentTarget.value, dropColumnOpen: true }
                : current)}
              onFocus={() => setDraft((current) => current && (current.kind === "dropColumns" || current.kind === "selectColumns" || current.kind === "applyToMultipleColumns") ? { ...current, dropColumnOpen: true } : current)}
            />
          </div>
          {renderDropColumnMenu()}
        </div>
        {draft.kind === "applyToMultipleColumns" ? (
          <div className="pipeline-transform-apply-multi-fields">
            <label>
              {i18n.t("pipeline.transform.expression")} *
              <select
                value={draft.multiColumnCastType}
                onChange={(event) => setDraft((current) => current?.kind === "applyToMultipleColumns"
                  ? { ...current, multiColumnCastType: event.currentTarget.value as TransformDraft["multiColumnCastType"] }
                  : current)}
              >
                {castTypeOptions.map((option) => (
                  <option key={option.value} value={option.value}>{i18n.t("pipeline.transform.castToType", { type: option.label })}</option>
                ))}
              </select>
            </label>
            <label>
              {i18n.t("pipeline.transform.regexPattern")}
              <input
                placeholder=","
                value={draft.multiColumnRegexPattern}
                onChange={(event) => setDraft((current) => current?.kind === "applyToMultipleColumns"
                  ? { ...current, multiColumnRegexPattern: event.currentTarget.value }
                  : current)}
              />
            </label>
            <label>
              {i18n.t("pipeline.transform.replacement")}
              <input
                placeholder={i18n.t("pipeline.transform.emptyString")}
                value={draft.multiColumnRegexReplacement}
                onChange={(event) => setDraft((current) => current?.kind === "applyToMultipleColumns"
                  ? { ...current, multiColumnRegexReplacement: event.currentTarget.value }
                  : current)}
              />
            </label>
            <label className="pipeline-transform-apply-multi-check">
              <input
                checked={draft.keepUnmatchedColumns}
                type="checkbox"
                onChange={(event) => setDraft((current) => current?.kind === "applyToMultipleColumns"
                  ? { ...current, keepUnmatchedColumns: event.currentTarget.checked }
                  : current)}
              />
              {i18n.t("pipeline.transform.keepUnmatchedColumns")}
            </label>
          </div>
        ) : null}
        <TransformDraftFooter i18n={i18n} onApply={onApply} />
      </div>
    </section>
  );
}

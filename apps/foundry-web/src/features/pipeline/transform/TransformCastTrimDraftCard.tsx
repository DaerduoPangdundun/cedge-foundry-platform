import { Button, Icon, InputGroup, Switch, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  castTypeOptions,
  columnIconForType,
  defaultCastFormats,
  isTemporalCast
} from "./pipelineTransformCatalog";
import { transformDraftTitle } from "./pipelineTransformEditorLabels";
import { columnLabel, type TransformDraft } from "./pipelineTransformDraftModel";
import { TransformDraftCardHeader } from "./TransformDraftCardHeader";

export function TransformCastTrimDraftCard({
  activeColumns,
  activeGenerationSummary,
  closeDraft,
  draft,
  i18n,
  onApply,
  setDraft,
  setGenerationSummary
}: {
  activeColumns: PipelinePreviewColumn[];
  activeGenerationSummary: string;
  closeDraft: () => void;
  draft: TransformDraft;
  i18n: I18nApi;
  onApply: () => void;
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
  setGenerationSummary: (summary: string) => void;
}) {
  const selectedColumnLabel = columnLabel(activeColumns, draft.columnKey);
  const temporalCast = draft.kind === "cast" && isTemporalCast(draft.castType);
  const outputColumnValue = draft.kind === "explodeArray"
    ? draft.explodeOutputColumn || draft.columnKey
    : selectedColumnLabel || (draft.kind === "cast" ? "cast" : "trim");
  const outputModeKey = (draft.kind === "cast" || draft.kind === "explodeArray") && activeColumns.some((column) => column.key === outputColumnValue)
    ? "pipeline.transform.replace"
    : "pipeline.transform.newColumn";

  function renderExpressionMenu() {
    if (!draft.expressionOpen) return null;
    const expressionQuery = draft.expressionQuery.trim().toLowerCase();
    const expressionColumns = [...activeColumns]
      .sort((left, right) => left.label.localeCompare(right.label))
      .filter((column) =>
        !expressionQuery
        || column.key.toLowerCase().includes(expressionQuery)
        || column.label.toLowerCase().includes(expressionQuery)
      );
    return (
      <div className="pipeline-transform-expression-menu">
        <header>
          <button className="active" type="button">{i18n.t("pipeline.transform.menu.columns")}</button>
          <button type="button">{i18n.t("pipeline.transform.menu.value")}</button>
          <button type="button">{i18n.t("pipeline.transform.menu.expressions")}</button>
        </header>
        <div className="pipeline-transform-expression-list">
          {expressionColumns.map((column) => (
            <button
              className={draft.columnKey === column.key ? "active" : ""}
              key={column.key}
              type="button"
              onClick={() => setDraft((current) => current ? { ...current, columnKey: column.key, expressionOpen: false, expressionQuery: "" } : current)}
            >
              <Icon icon={columnIconForType(column.type)} />
              <span>{column.label}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  function renderCastTypeMenu() {
    if (draft.kind !== "cast" || !draft.castTypeOpen) return null;
    const trimmed = draft.castTypeQuery.trim().toLowerCase();
    const filteredTypes = castTypeOptions.filter((option) => !trimmed || option.label.toLowerCase().includes(trimmed));
    return (
      <div className="pipeline-transform-cast-type-menu">
        <InputGroup
          leftIcon="search"
          placeholder={i18n.t("pipeline.transform.filterTypes")}
          value={draft.castTypeQuery}
          onChange={(event) => {
            const value = event.currentTarget.value;
            setDraft((current) => current && current.kind === "cast"
              ? { ...current, castTypeQuery: value, castTypeOpen: true }
              : current);
          }}
        />
        <section>
          {filteredTypes.map((option) => (
            <button
              className={draft.castType === option.value ? "active" : ""}
              key={option.label}
              type="button"
              onClick={() => setDraft((current) => current && current.kind === "cast"
                ? {
                    ...current,
                    castType: option.value,
                    castTypeOpen: false,
                    castTypeQuery: "",
                    castFormats: defaultCastFormats(option.value)
                  }
                : current)}
            >
              <Icon icon={option.value === "Date" || option.value === "Timestamp" ? "calendar" : option.value === "Double" || option.value === "Integer" || option.value === "Long" ? "numerical" : "citation"} />
              <span>{option.label}</span>
            </button>
          ))}
        </section>
      </div>
    );
  }

  return (
    <section className="pipeline-transform-draft-card">
      <TransformDraftCardHeader i18n={i18n} title={transformDraftTitle(draft, i18n).toUpperCase()} onClose={() => setDraft(null)} />
      <div className="pipeline-transform-draft-body">
        <button className="pipeline-transform-kind-select" type="button">
          <Icon icon="function" />
          <span>{transformDraftTitle(draft, i18n)}</span>
          <Icon icon="caret-down" />
        </button>
        {temporalCast ? (
          <div className="pipeline-transform-draft-callout">
            <Icon icon="info-sign" />
            <p>{i18n.t(draft.castType === "Timestamp" ? "pipeline.transform.castTimestampWarning" : "pipeline.transform.castDateWarning")}</p>
          </div>
        ) : null}
        <div className="pipeline-transform-draft-grid">
          <label>{i18n.t("pipeline.transform.expression")}</label>
          <div className="pipeline-transform-expression-field">
            {selectedColumnLabel ? (
              <button className="pipeline-transform-expression-trigger" type="button" onClick={() => setDraft((current) => current ? { ...current, expressionOpen: !current.expressionOpen, expressionQuery: "" } : current)}>
                <Tag minimal icon="citation">{selectedColumnLabel}</Tag>
                <Icon icon="caret-down" />
              </button>
            ) : (
              <div className="pipeline-transform-expression-search">
                <input
                  aria-label={i18n.t("pipeline.transform.expression")}
                  placeholder={i18n.t("pipeline.transform.searchExpression")}
                  value={draft.expressionQuery}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setDraft((current) => current ? { ...current, expressionQuery: value, expressionOpen: true } : current);
                  }}
                  onFocus={() => setDraft((current) => current ? { ...current, expressionOpen: true } : current)}
                />
                <button
                  aria-label={i18n.t("pipeline.transform.searchExpression")}
                  type="button"
                  onClick={() => setDraft((current) => current ? { ...current, expressionOpen: !current.expressionOpen } : current)}
                >
                  <Icon icon="caret-down" />
                </button>
              </div>
            )}
            <Button aria-label={i18n.t("pipeline.more")} icon="more" minimal small />
            {renderExpressionMenu()}
          </div>
          <span className="pipeline-transform-output-arrow">{"->"}</span>
          <input
            aria-label={i18n.t("pipeline.transform.outputColumn")}
            value={outputColumnValue}
            readOnly={draft.kind !== "explodeArray"}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setDraft((current) => current && current.kind === "explodeArray" ? { ...current, explodeOutputColumn: value } : current);
            }}
          />
          <Tag minimal>{i18n.t(outputModeKey)}</Tag>
          {draft.kind === "cast" ? (
            <>
              <label>{i18n.t("pipeline.transform.type")}</label>
              <div className="pipeline-transform-cast-type-field">
                <button
                  aria-label={i18n.t("pipeline.transform.type")}
                  type="button"
                  onClick={() => setDraft((current) => current && current.kind === "cast"
                    ? { ...current, castTypeOpen: !current.castTypeOpen, castTypeQuery: "" }
                    : current)}
                >
                  <span>{draft.castType || i18n.t("pipeline.transform.select")}</span>
                  <Icon icon="caret-down" />
                </button>
                {renderCastTypeMenu()}
              </div>
              {draft.castType === "Timestamp" ? (
                <div className="pipeline-transform-timezone-field">
                  <label>{i18n.t("pipeline.transform.timeZone")}</label>
                  <select
                    aria-label={i18n.t("pipeline.transform.timeZone")}
                    value={draft.timeZone}
                    onChange={(event) => setDraft((current) => current ? { ...current, timeZone: event.currentTarget.value } : current)}
                  >
                    <option value="">{i18n.t("pipeline.transform.selectAValue")}</option>
                    <option value="UTC">UTC</option>
                    <option value="Europe/London">Europe/London</option>
                    <option value="America/New_York">America/New_York</option>
                    <option value="Asia/Shanghai">Asia/Shanghai</option>
                  </select>
                </div>
              ) : null}
              {temporalCast ? (
                <>
                  <label className="pipeline-transform-formats-label">{i18n.t("pipeline.transform.formats")}</label>
                  <div className="pipeline-transform-format-list">
                    {draft.castFormats.map((format, index) => (
                      <div className="pipeline-transform-format-row" key={`${format}-${index}`}>
                        <input
                          aria-label={i18n.t("pipeline.transform.format")}
                          value={format}
                          onChange={(event) => {
                            const value = event.currentTarget.value;
                            setDraft((current) => current && current.kind === "cast"
                              ? {
                                  ...current,
                                  castFormats: current.castFormats.map((currentFormat, formatIndex) => formatIndex === index ? value : currentFormat)
                                }
                              : current);
                          }}
                        />
                        <Button aria-label={i18n.t("pipeline.more")} icon="more" minimal small />
                        <button
                          aria-label={i18n.t("pipeline.transform.removeFormat")}
                          type="button"
                          onClick={() => setDraft((current) => current && current.kind === "cast"
                            ? { ...current, castFormats: current.castFormats.filter((_, formatIndex) => formatIndex !== index) }
                            : current)}
                        >
                          x
                        </button>
                      </div>
                    ))}
                    <a>{i18n.t("pipeline.transform.viewFormatSymbols")}</a>
                    <div className="pipeline-transform-format-actions">
                      <Button
                        icon="add"
                        onClick={() => setDraft((current) => current && current.kind === "cast"
                          ? { ...current, castFormats: [...current.castFormats, ""] }
                          : current)}
                        small
                      >
                        {i18n.t("pipeline.transform.addValue")}
                      </Button>
                      <Button onClick={() => setDraft((current) => current && current.kind === "cast" ? { ...current, castFormats: [] } : current)} small>
                        {i18n.t("pipeline.transform.clearAll")}
                      </Button>
                      <Button
                        icon="generate"
                        onClick={() => setDraft((current) => current && current.kind === "cast"
                          ? { ...current, castFormats: defaultCastFormats(current.castType) }
                          : current)}
                        small
                      >
                        {i18n.t("pipeline.action.generate")}
                      </Button>
                    </div>
                  </div>
                </>
              ) : null}
            </>
          ) : draft.kind === "explodeArray" ? (
            <>
              <label>{i18n.t("pipeline.transform.emptyArrays")}</label>
              <Switch
                checked={draft.keepEmptyArrays}
                label={i18n.t("pipeline.transform.keepEmptyNullArrays")}
                onChange={(event) => setDraft((current) => current && current.kind === "explodeArray"
                  ? { ...current, keepEmptyArrays: event.currentTarget.checked }
                  : current)}
              />
              <small>{i18n.t("pipeline.transform.keepEmptyNullArraysDescription")}</small>
            </>
          ) : (
            <small>{i18n.t("pipeline.transform.trimWhitespace.inputHelp")}</small>
          )}
        </div>
        <div className="pipeline-transform-draft-footer">
          {draft.previewApplied ? (
            <>
              <Button disabled icon="floppy-disk" intent="primary" small>{i18n.t("pipeline.transform.applied")}</Button>
              <Button onClick={closeDraft} small>{i18n.t("pipeline.transform.close")}</Button>
            </>
          ) : (
            <>
              <Button intent="warning" onClick={onApply} small>{i18n.t("pipeline.transform.apply")}</Button>
              <Button disabled small>{i18n.t("common.cancel")}</Button>
            </>
          )}
        </div>
        {activeGenerationSummary ? (
          <div className="pipeline-transform-generation-popover">
            <header>
              <span className="pipeline-transform-generation-dot" />
              <strong>{i18n.t("pipeline.transform.constructingPipeline")}</strong>
            </header>
            <p><b>{i18n.t("pipeline.transform.generationSummary")}:</b> {activeGenerationSummary}</p>
            <button
              type="button"
              onClick={() => {
                setGenerationSummary("");
                setDraft((current) => current ? { ...current, generationSummary: "" } : current);
              }}
            >
              <Icon icon="arrow-left" />
              {i18n.t("pipeline.transform.backToGenerate")}
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

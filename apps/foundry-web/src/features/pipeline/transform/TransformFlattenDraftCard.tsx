import { Button, Icon, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { structExpressionDefinitions } from "./pipelineTransformCatalog";
import { transformDraftTitle } from "./pipelineTransformEditorLabels";
import {
  columnLabel,
  inferFieldsFromJsonSample,
  type TransformDraft
} from "./pipelineTransformDraftModel";
import { TransformDraftCardHeader } from "./TransformDraftCardHeader";
import { TransformFlattenSchemaEditor } from "./TransformFlattenSchemaEditor";

export function TransformFlattenDraftCard({
  activeColumns,
  columns,
  draft,
  expressionHelpId,
  filteredStructExpressions,
  generateJsonSchema,
  i18n,
  onApply,
  onClose,
  pasteJsonSample,
  selectJsonInputColumn,
  selectStructExpression,
  setDraft,
  setExpressionHelpId,
  structValidation
}: {
  activeColumns: PipelinePreviewColumn[];
  columns: PipelinePreviewColumn[];
  draft: TransformDraft | null;
  expressionHelpId: string | null;
  filteredStructExpressions: () => ReturnType<typeof structExpressionDefinitions.filter>;
  generateJsonSchema: () => void;
  i18n: I18nApi;
  onApply: () => void;
  onClose: () => void;
  pasteJsonSample: () => void;
  selectJsonInputColumn: (columnKey: string) => void;
  selectStructExpression: (definition: typeof structExpressionDefinitions[number]) => void;
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
  setExpressionHelpId: (id: string | null) => void;
  structValidation: string;
}) {
  if (!draft || draft.kind !== "flattenStruct") return null;
  const flattenDraft = draft;
  const jsonColumnLabel = flattenDraft.jsonInputColumnKey ? columnLabel(columns, flattenDraft.jsonInputColumnKey) : "";

  function renderStructExpressionMenu() {
    if (!flattenDraft.expressionOpen) return null;
    const expressions = filteredStructExpressions();
    const help = structExpressionDefinitions.find((definition) => definition.id === expressionHelpId);
    return (
      <div className="pipeline-transform-struct-expression-menu">
        <header>
          <button className="active" type="button">{i18n.t("pipeline.transform.menu.expressions")}</button>
          <button type="button">{i18n.t("pipeline.transform.menu.value")}</button>
          <button disabled title={i18n.t("pipeline.transform.noAcceptedStructColumns")} type="button">
            {i18n.t("pipeline.transform.menu.columns")}
          </button>
        </header>
        <section className="pipeline-transform-struct-expression-list">
          {expressions.map((definition) => (
            <button
              className={definition.selectable ? "selectable" : ""}
              key={definition.id}
              type="button"
              onClick={() => selectStructExpression(definition)}
              onMouseEnter={() => setExpressionHelpId(definition.id)}
              onMouseLeave={() => setExpressionHelpId(null)}
            >
              {definition.label}
            </button>
          ))}
        </section>
        {help?.description ? (
          <aside className="pipeline-transform-expression-help">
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
                      <strong>{parameter.name}:</strong> {parameter.description}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            <Button icon="help" small>{i18n.t("pipeline.transform.examples")}</Button>
          </aside>
        ) : null}
      </div>
    );
  }

  function renderJsonInputMenu() {
    if (!flattenDraft.jsonInputOpen) return null;
    return (
      <div className="pipeline-transform-json-input-menu">
        <header>
          <button type="button">{i18n.t("pipeline.transform.menu.value")}</button>
          <button className="active" type="button">{i18n.t("pipeline.transform.menu.columns")}</button>
          <button type="button">{i18n.t("pipeline.transform.menu.expressions")}</button>
        </header>
        <section>
          {columns.map((column) => (
            <button key={column.key} type="button" onClick={() => selectJsonInputColumn(column.key)}>
              <Icon icon={column.type === "Timestamp" ? "time" : "citation"} />
              <span>{column.label}</span>
              <small>{i18n.t("pipeline.transform.columnType")}</small>
            </button>
          ))}
        </section>
      </div>
    );
  }

  return (
    <section className="pipeline-transform-draft-card pipeline-transform-struct-card">
      <TransformDraftCardHeader i18n={i18n} title={transformDraftTitle(draft, i18n).toUpperCase()} onClose={onClose} />
      <div className="pipeline-transform-struct-body">
        <label>{i18n.t("pipeline.transform.expression")} *</label>
        <div className="pipeline-transform-struct-expression-field">
          {draft.expressionFunction ? (
            <button
              className="pipeline-transform-struct-function"
              type="button"
              onClick={() => setDraft((current) => current && current.kind === "flattenStruct" ? { ...current, expressionOpen: !current.expressionOpen } : current)}
            >
              <Icon icon="function" />
              <span>{i18n.t("pipeline.transform.function.parseJsonString")}</span>
              <Icon icon="caret-down" />
            </button>
          ) : (
            <input
              aria-label={i18n.t("pipeline.transform.expression")}
              placeholder={i18n.t("pipeline.transform.search")}
              value={draft.expressionQuery}
              onChange={(event) => setDraft((current) => current && current.kind === "flattenStruct"
                ? { ...current, expressionQuery: event.currentTarget.value, expressionOpen: true }
                : current)}
              onFocus={() => setDraft((current) => current && current.kind === "flattenStruct" ? { ...current, expressionOpen: true } : current)}
            />
          )}
          <Button aria-label={i18n.t("pipeline.more")} icon="more" minimal small />
          {renderStructExpressionMenu()}
        </div>
        {draft.expressionFunction ? (
          <div className="pipeline-transform-parse-json-panel">
            <label>{i18n.t("pipeline.transform.exampleData")}</label>
            <button className="pipeline-transform-sample-link" type="button" onClick={pasteJsonSample}>
              {i18n.t("pipeline.transform.pasteJsonSample")}
              <Icon icon="help" />
            </button>
            <button aria-label={i18n.t("pipeline.transform.collapseSection")} className="pipeline-transform-panel-toggle" type="button">
              <Icon icon="caret-down" />
            </button>
            {!draft.flattenFields.length ? (
              <>
                <textarea
                  aria-label={i18n.t("pipeline.transform.exampleData")}
                  value={draft.sampleJson}
                  onChange={(event) => setDraft((current) => {
                    if (!current || current.kind !== "flattenStruct") return current;
                    const fields = inferFieldsFromJsonSample(event.currentTarget.value);
                    return {
                      ...current,
                      sampleJson: event.currentTarget.value,
                      flattenFields: fields.length ? fields : current.flattenFields
                    };
                  })}
                />
                <div className="pipeline-transform-schema-actions">
                  <Button disabled small>{i18n.t("pipeline.transform.prettify")}</Button>
                  <Button icon="code-block" intent="primary" onClick={generateJsonSchema} small>{i18n.t("pipeline.transform.generateSchema")}</Button>
                </div>
              </>
            ) : null}
            <label>{i18n.t("pipeline.transform.jsonSchema")}</label>
            <button className="pipeline-transform-sample-link" type="button">
              {i18n.t("pipeline.transform.pasteJsonSchema")}
            </button>
            <button aria-label={i18n.t("pipeline.transform.expandSection")} className="pipeline-transform-panel-toggle" type="button">
              <Icon icon="caret-right" />
            </button>
            <label>{i18n.t("pipeline.transform.jsonInput")} *</label>
            <div className="pipeline-transform-json-input-wrap">
              <button
                className={`pipeline-transform-json-input${!jsonColumnLabel ? " empty" : ""}`}
                type="button"
                onClick={() => setDraft((current) => current && current.kind === "flattenStruct" ? { ...current, jsonInputOpen: !current.jsonInputOpen } : current)}
              >
                {jsonColumnLabel ? <Tag minimal icon="citation">{jsonColumnLabel}</Tag> : <span>{i18n.t("pipeline.transform.searchExpression")}</span>}
                <Icon icon="caret-down" />
              </button>
              {renderJsonInputMenu()}
            </div>
            <Button aria-label={i18n.t("pipeline.more")} icon="more" minimal small />
            <TransformFlattenSchemaEditor draft={draft} i18n={i18n} setDraft={setDraft} />
          </div>
        ) : (
          <div className="pipeline-transform-struct-placeholder">
            <input readOnly />
            <Button icon="chevron-up" minimal small />
            <input readOnly />
            <Button icon="more" minimal small />
            <input readOnly />
            <Button icon="more" minimal small />
          </div>
        )}
        <div className="pipeline-transform-draft-footer">
          <div className="pipeline-transform-validation-anchor">
            {structValidation ? <span className="pipeline-transform-validation-tooltip">{structValidation}</span> : null}
            <Button intent="warning" onClick={onApply} small>{i18n.t("pipeline.transform.apply")}</Button>
          </div>
          <Button disabled small>{i18n.t("common.cancel")}</Button>
        </div>
      </div>
    </section>
  );
}

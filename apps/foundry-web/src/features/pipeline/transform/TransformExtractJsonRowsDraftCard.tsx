import { Button, Icon } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { I18nApi } from "../../../i18n";
import { transformDraftTitle } from "./pipelineTransformEditorLabels";
import type { TransformDraft } from "./pipelineTransformDraftModel";
import { TransformDraftCardHeader } from "./TransformDraftCardHeader";
import { TransformDraftFooter } from "./TransformDraftFooter";
import { TransformExtractJsonRowsSchemaEditor } from "./TransformExtractJsonRowsSchemaEditor";

export function TransformExtractJsonRowsDraftCard({
  draft,
  generateJsonSchema,
  i18n,
  jsonExampleCollapsed,
  onApply,
  onClose,
  prettifyJsonSample,
  setDraft,
  setJsonExampleCollapsed
}: {
  draft: TransformDraft | null;
  generateJsonSchema: () => void;
  i18n: I18nApi;
  jsonExampleCollapsed: boolean;
  onApply: () => void;
  onClose: () => void;
  prettifyJsonSample: () => void;
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
  setJsonExampleCollapsed: Dispatch<SetStateAction<boolean>>;
}) {
  if (!draft || draft.kind !== "extractJsonRows") return null;
  return (
    <section className="pipeline-transform-draft-card pipeline-transform-json-file-card">
      <TransformDraftCardHeader i18n={i18n} title={transformDraftTitle(draft, i18n).toUpperCase()} onClose={onClose} />
      <div className="pipeline-transform-json-file-body">
        <label>{i18n.t("pipeline.transform.exampleData")}</label>
        <div className="pipeline-transform-json-file-example">
          <div className="pipeline-transform-json-file-links">
            <button className="pipeline-transform-sample-link" type="button">
              {i18n.t("pipeline.transform.pasteJsonSample")}
              <Icon icon="help" />
            </button>
            <button
              aria-label={i18n.t(jsonExampleCollapsed ? "pipeline.transform.expandSection" : "pipeline.transform.collapseSection")}
              className="pipeline-transform-panel-toggle"
              type="button"
              onClick={() => setJsonExampleCollapsed((current) => !current)}
            >
              <Icon icon={jsonExampleCollapsed ? "caret-right" : "caret-down"} />
            </button>
          </div>
          {!jsonExampleCollapsed ? (
            <>
              <textarea
                aria-label={i18n.t("pipeline.transform.exampleData")}
                value={draft.sampleJson}
                onChange={(event) => setDraft((current) => current && current.kind === "extractJsonRows"
                  ? { ...current, sampleJson: event.currentTarget.value }
                  : current)}
              />
              <div className="pipeline-transform-json-file-actions">
                <Button disabled={!draft.sampleJson.trim()} onClick={prettifyJsonSample} small>{i18n.t("pipeline.transform.prettify")}</Button>
                <Button disabled={!draft.sampleJson.trim()} icon="code-block" intent="primary" onClick={generateJsonSchema} small>
                  {i18n.t("pipeline.transform.generateSchema")}
                </Button>
              </div>
            </>
          ) : null}
        </div>
        <label>{i18n.t("pipeline.transform.jsonSchema")}</label>
        <div className="pipeline-transform-json-file-links">
          <button className="pipeline-transform-sample-link" type="button">{i18n.t("pipeline.transform.pasteJsonSchema")}</button>
          <button aria-label={i18n.t("pipeline.transform.expandSection")} className="pipeline-transform-panel-toggle" type="button">
            <Icon icon="caret-right" />
          </button>
        </div>
        <TransformExtractJsonRowsSchemaEditor draft={draft} i18n={i18n} setDraft={setDraft} />
        <TransformDraftFooter i18n={i18n} onApply={onApply} />
      </div>
    </section>
  );
}

import { Button, Icon, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { columnLabel, type TransformDraft } from "./pipelineTransformDraftModel";
import { transformDraftTitle } from "./pipelineTransformEditorLabels";
import { TransformDraftCardHeader } from "./TransformDraftCardHeader";

export function TransformExtractTextFromImageDraftCard({
  activeColumns,
  draft,
  i18n,
  onApply,
  setDraft
}: {
  activeColumns: PipelinePreviewColumn[];
  draft: TransformDraft | null;
  i18n: I18nApi;
  onApply: () => void;
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
}) {
  if (!draft || draft.kind !== "extractTextFromImage") return null;
  const mediaReferenceLabel = columnLabel(activeColumns, draft.columnKey) || draft.columnKey || "media_reference";
  const outputFormatLabels: Record<TransformDraft["imageTextOutputFormat"], string> = {
    text: i18n.t("pipeline.transform.outputFormat.text"),
    textAndTables: i18n.t("pipeline.transform.outputFormat.textAndTables"),
    fullExtract: i18n.t("pipeline.transform.outputFormat.fullExtract")
  };
  return (
    <section className="pipeline-transform-draft-card">
      <TransformDraftCardHeader i18n={i18n} title={transformDraftTitle(draft, i18n).toUpperCase()} onClose={() => setDraft(null)} />
      <div className="pipeline-transform-draft-body">
        <button className="pipeline-transform-kind-select" type="button">
          <Icon icon="media" />
          <span>{transformDraftTitle(draft, i18n)}</span>
          <Icon icon="caret-down" />
        </button>
        <div className="pipeline-transform-draft-grid">
          <label>{i18n.t("pipeline.transform.extractMethod")}</label>
          <div className="pipeline-transform-segmented">
            <Button
              active={draft.imageTextOcrMethod === "imageOcr"}
              minimal
              onClick={() => setDraft((current) => current && current.kind === "extractTextFromImage"
                ? { ...current, imageTextOcrMethod: "imageOcr" }
                : current)}
              small
            >
              {i18n.t("pipeline.transform.extractMethod.imageOcr")}
            </Button>
            <Button
              active={draft.imageTextOcrMethod === "layoutAware"}
              minimal
              onClick={() => setDraft((current) => current && current.kind === "extractTextFromImage"
                ? { ...current, imageTextOcrMethod: "layoutAware" }
                : current)}
              small
            >
              {i18n.t("pipeline.transform.extractMethod.layoutAware")}
            </Button>
          </div>
          <label>{i18n.t("pipeline.transform.mediaReference")}</label>
          <div className="pipeline-transform-expression-field">
            <button className="pipeline-transform-expression-trigger" type="button">
              <Tag minimal icon="media">{mediaReferenceLabel}</Tag>
              <Icon icon="caret-down" />
            </button>
          </div>
          <span className="pipeline-transform-output-arrow">{"->"}</span>
          <input
            aria-label={i18n.t("pipeline.transform.outputColumn")}
            value={draft.imageTextOutputColumn}
            onChange={(event) => setDraft((current) => current && current.kind === "extractTextFromImage"
              ? { ...current, imageTextOutputColumn: event.currentTarget.value }
              : current)}
          />
          <Tag minimal>{i18n.t("pipeline.transform.newColumn")}</Tag>
          <label>{i18n.t("pipeline.transform.errorHandling")}</label>
          <select
            aria-label={i18n.t("pipeline.transform.errorHandling")}
            value={draft.imageTextErrorHandling}
            onChange={(event) => setDraft((current) => current && current.kind === "extractTextFromImage"
              ? { ...current, imageTextErrorHandling: event.currentTarget.value as TransformDraft["imageTextErrorHandling"] }
              : current)}
          >
            <option value="fail">{i18n.t("pipeline.transform.errorHandling.fail")}</option>
            <option value="skip">{i18n.t("pipeline.transform.errorHandling.skip")}</option>
          </select>
          <label>{i18n.t("pipeline.transform.outputFormat")}</label>
          <div className="pipeline-transform-segmented">
            {(["text", "textAndTables", "fullExtract"] as const).map((mode) => (
              <Button
                active={draft.imageTextOutputFormat === mode}
                key={mode}
                minimal
                onClick={() => setDraft((current) => current && current.kind === "extractTextFromImage"
                  ? { ...current, imageTextOutputFormat: mode }
                  : current)}
                small
              >
                {outputFormatLabels[mode]}
              </Button>
            ))}
          </div>
          <small>{i18n.t("pipeline.transform.extractTextFromImage.inputHelp")}</small>
        </div>
        <div className="pipeline-transform-draft-footer">
          <Button intent="warning" onClick={onApply} small>{i18n.t("pipeline.transform.apply")}</Button>
          <Button disabled small>{i18n.t("common.cancel")}</Button>
        </div>
      </div>
    </section>
  );
}

import { Button, Icon, Tag } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { columnLabel, type TransformDraft } from "./pipelineTransformDraftModel";
import { transformDraftTitle } from "./pipelineTransformEditorLabels";
import { TransformDraftCardHeader } from "./TransformDraftCardHeader";

export function TransformImageEmbeddingDraftCard({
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
  if (!draft) return null;
  const mediaReferenceLabel = columnLabel(activeColumns, draft.columnKey) || draft.columnKey || "media_reference";
  return (
    <section className="pipeline-transform-draft-card">
      <TransformDraftCardHeader i18n={i18n} title={transformDraftTitle(draft, i18n).toUpperCase()} onClose={() => setDraft(null)} />
      <div className="pipeline-transform-draft-body">
        <button className="pipeline-transform-kind-select" type="button">
          <Icon icon="search-template" />
          <span>{transformDraftTitle(draft, i18n)}</span>
          <Icon icon="caret-down" />
        </button>
        <div className="pipeline-transform-draft-grid">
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
            value={draft.imageEmbeddingOutputColumn}
            onChange={(event) => setDraft((current) => current && current.kind === "imageToEmbeddings"
              ? { ...current, imageEmbeddingOutputColumn: event.currentTarget.value }
              : current)}
          />
          <Tag minimal>{i18n.t("pipeline.transform.newColumn")}</Tag>
          <label>{i18n.t("pipeline.transform.model")}</label>
          <select
            aria-label={i18n.t("pipeline.transform.model")}
            value={draft.imageEmbeddingModel}
            onChange={(event) => setDraft((current) => current && current.kind === "imageToEmbeddings"
              ? { ...current, imageEmbeddingModel: event.currentTarget.value }
              : current)}
          >
            <option value="Google SIGLIP 2">Google SIGLIP 2</option>
            <option value="OpenCLIP ViT-L/14">OpenCLIP ViT-L/14</option>
          </select>
          <label>{i18n.t("pipeline.transform.outputMode")}</label>
          <select
            aria-label={i18n.t("pipeline.transform.outputMode")}
            value={draft.imageEmbeddingOutputMode}
            onChange={(event) => setDraft((current) => current && current.kind === "imageToEmbeddings"
              ? { ...current, imageEmbeddingOutputMode: event.currentTarget.value as TransformDraft["imageEmbeddingOutputMode"] }
              : current)}
          >
            <option value="simple">{i18n.t("pipeline.transform.outputMode.simple")}</option>
            <option value="withErrors">{i18n.t("pipeline.transform.outputMode.withErrors")}</option>
          </select>
          <small>{i18n.t("pipeline.transform.imageToEmbeddings.inputHelp")}</small>
        </div>
        <div className="pipeline-transform-draft-footer">
          <Button intent="warning" onClick={onApply} small>{i18n.t("pipeline.transform.apply")}</Button>
          <Button disabled small>{i18n.t("common.cancel")}</Button>
        </div>
      </div>
    </section>
  );
}

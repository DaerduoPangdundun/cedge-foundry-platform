import { HTMLSelect, InputGroup } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import type { PipelinePreviewColumn } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { transformDraftTitle } from "./pipelineTransformEditorLabels";
import type { TransformDraft } from "./pipelineTransformDraftModel";
import { TransformDraftCardHeader } from "./TransformDraftCardHeader";
import { TransformDraftFooter } from "./TransformDraftFooter";

export function TransformOntologyGeoPointDraftCard({
  activeColumns,
  draft,
  i18n,
  onApply,
  setDraft
}: {
  activeColumns: PipelinePreviewColumn[];
  draft: TransformDraft;
  i18n: I18nApi;
  onApply: () => void;
  setDraft: Dispatch<SetStateAction<TransformDraft | null>>;
}) {
  const latitudeColumnKey = draft.latitudeColumnKey ?? "";
  const longitudeColumnKey = draft.longitudeColumnKey ?? "";
  const outputColumn = draft.ontologyGeoPointOutputColumn ?? "";
  const invalid = !latitudeColumnKey
    || !longitudeColumnKey
    || latitudeColumnKey === longitudeColumnKey
    || !outputColumn.trim();
  const options = activeColumns.map((column) => ({ label: column.label, value: column.key }));
  return (
    <section className="pipeline-transform-draft-card">
      <TransformDraftCardHeader
        i18n={i18n}
        title={transformDraftTitle(draft, i18n).toUpperCase()}
        onClose={() => setDraft(null)}
      />
      <div className="pipeline-transform-draft-body">
        <div className="pipeline-transform-draft-callout">
          <p>{i18n.t("pipeline.transform.constructOntologyGeoPoint.warning")}</p>
        </div>
        <div className="pipeline-transform-draft-grid">
          <label>{i18n.t("pipeline.transform.latitudeColumn")}</label>
          <HTMLSelect
            aria-label={i18n.t("pipeline.transform.latitudeColumn")}
            fill
            options={options}
            value={latitudeColumnKey}
            onChange={(event) => setDraft((current) => current ? { ...current, latitudeColumnKey: event.currentTarget.value } : current)}
          />
          <label>{i18n.t("pipeline.transform.longitudeColumn")}</label>
          <HTMLSelect
            aria-label={i18n.t("pipeline.transform.longitudeColumn")}
            fill
            options={options}
            value={longitudeColumnKey}
            onChange={(event) => setDraft((current) => current ? { ...current, longitudeColumnKey: event.currentTarget.value } : current)}
          />
          <label>{i18n.t("pipeline.transform.outputColumn")}</label>
          <InputGroup
            aria-label={i18n.t("pipeline.transform.outputColumn")}
            fill
            value={outputColumn}
            onChange={(event) => setDraft((current) => current ? { ...current, ontologyGeoPointOutputColumn: event.currentTarget.value } : current)}
          />
        </div>
      </div>
      <TransformDraftFooter disabled={invalid} i18n={i18n} onApply={onApply} />
    </section>
  );
}

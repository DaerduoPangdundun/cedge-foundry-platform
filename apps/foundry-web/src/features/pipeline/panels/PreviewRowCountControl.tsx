import { Switch } from "@blueprintjs/core";
import { PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";

export function PreviewRowCountControl({
  calculated,
  canShowTotal,
  i18n,
  rowCount,
  onCalculatedChange
}: {
  calculated: boolean;
  canShowTotal: boolean;
  i18n: I18nApi;
  rowCount: number;
  onCalculatedChange: (calculated: boolean) => void;
}) {
  return (
    <footer className="pipeline-preview-table-footer">
      <small>
        {i18n.t("pipeline.preview.tableLimit", {
          count: i18n.number(PIPELINE_PREVIEW_DEFAULT_ROW_LIMIT)
        })}
      </small>
      {canShowTotal && calculated ? (
        <strong>{i18n.t("pipeline.preview.calculatedRowCount", { count: i18n.number(rowCount) })}</strong>
      ) : null}
      {canShowTotal ? (
        <Switch
          checked={calculated}
          label={i18n.t("pipeline.preview.calculateRowCount")}
          onChange={() => onCalculatedChange(!calculated)}
        />
      ) : null}
    </footer>
  );
}

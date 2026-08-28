import { InputGroup } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import type { PipelinePreviewProfileModel } from "../preview/pipelinePreviewProfileModel";

export function PreviewProfilePanel({
  i18n,
  loading,
  profile,
  selectedValues,
  onToggleValue
}: {
  i18n: I18nApi;
  loading: boolean;
  profile: PipelinePreviewProfileModel;
  selectedValues: string[];
  onToggleValue: (value: string) => void;
}) {
  if (!profile.column) return null;
  if (loading) {
    return (
      <div className="pipeline-preview-profile-loading">
        <div className="pipeline-preview-loading-bar" />
        <span>{i18n.t("pipeline.preview.computingStats")}</span>
      </div>
    );
  }
  const statRows = [
    [i18n.t("pipeline.preview.profile.normal"), profile.quality.nonBlankCount],
    [i18n.t("pipeline.preview.profile.null"), profile.quality.blankCount],
    [i18n.t("pipeline.preview.profile.empty"), profile.quality.emptyCount],
    [i18n.t("pipeline.preview.profile.whitespace"), profile.quality.whitespaceCount],
    [i18n.t("pipeline.preview.profile.needsTrim"), profile.quality.needsTrimCount],
    [i18n.t("pipeline.preview.profile.numeric"), profile.quality.numericCount],
    [i18n.t("pipeline.preview.profile.nonAlpha"), profile.quality.nonAlphaCount],
    [i18n.t("pipeline.preview.profile.uppercase"), profile.quality.uppercaseCount],
    [i18n.t("pipeline.preview.profile.lowercase"), profile.quality.lowercaseCount],
    [i18n.t("pipeline.preview.profile.mixedCase"), profile.quality.mixedCaseCount]
  ];
  return (
    <div className="pipeline-preview-profile">
      <div className="pipeline-preview-profile-quality">
        {statRows.map(([label, count]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{count}</strong>
          </div>
        ))}
      </div>
      {profile.numeric ? (
        <div className="pipeline-preview-profile-numeric">
          <header><strong>{i18n.t("pipeline.preview.profile.numericStatistics")}</strong></header>
          {[
            [i18n.t("pipeline.preview.profile.minimum"), formatNumeric(profile.numeric.minimum, i18n)],
            [i18n.t("pipeline.preview.profile.maximum"), formatNumeric(profile.numeric.maximum, i18n)],
            [i18n.t("pipeline.preview.profile.mean"), formatNumeric(profile.numeric.mean, i18n)],
            [i18n.t("pipeline.preview.profile.standardDeviation"), formatNumeric(profile.numeric.standardDeviation, i18n)],
            [i18n.t("pipeline.preview.profile.distinct"), i18n.number(profile.numeric.distinctCount)],
            [i18n.t("pipeline.preview.profile.count"), i18n.number(profile.numeric.count)]
          ].map(([label, value]) => (
            <div key={label}><span>{label}</span><strong>{value}</strong></div>
          ))}
        </div>
      ) : (
        <div className="pipeline-preview-profile-lengths">
          <header>
            <strong>{i18n.t("pipeline.preview.length")}</strong>
            <span>{i18n.t("pipeline.preview.byIncreasingValue")}</span>
          </header>
          {profile.lengths.map((item) => (
            <div className="pipeline-preview-profile-bar-row" key={item.value}>
              <span>{item.value}</span>
              <strong>{item.count}</strong>
              <i style={{ width: `${Math.max(8, (item.count / profile.maxCount) * 100)}%` }} />
            </div>
          ))}
        </div>
      )}
      <div className="pipeline-preview-profile-values">
        <header>
          <strong>{i18n.t("pipeline.preview.valueCount", { count: i18n.number(profile.values.length) })}</strong>
          <span>{i18n.t("pipeline.preview.byDescendingCount")}</span>
          <InputGroup leftIcon="search" placeholder={i18n.t("pipeline.preview.filterValues")} />
        </header>
        {profile.values.map((item) => (
          <button
            className={selectedValues.includes(item.value) ? "selected" : ""}
            key={item.value}
            type="button"
            onClick={() => onToggleValue(item.value)}
          >
            <span>{item.value}</span>
            <strong>{item.count}</strong>
            <i style={{ width: `${Math.max(8, (item.count / profile.maxCount) * 100)}%` }} />
          </button>
        ))}
      </div>
    </div>
  );
}

function formatNumeric(value: number, i18n: Pick<I18nApi, "number">): string {
  return i18n.number(Number.isInteger(value) ? value : Number(value.toFixed(3)));
}

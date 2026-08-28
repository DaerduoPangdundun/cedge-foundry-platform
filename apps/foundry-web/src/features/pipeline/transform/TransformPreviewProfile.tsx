import { InputGroup } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import type { PipelinePreviewProfileModel } from "../preview/pipelinePreviewProfileModel";

export function TransformPreviewProfile({
  i18n,
  loading,
  profile
}: {
  i18n: I18nApi;
  loading: boolean;
  profile: PipelinePreviewProfileModel;
}) {
  if (!profile.column) return null;
  if (loading) {
    return (
      <div className="pipeline-preview-profile-loading pipeline-transform-profile-loading">
        <div className="pipeline-preview-loading-bar" />
        <span>{i18n.t("pipeline.preview.computingStats")}</span>
      </div>
    );
  }
  const statRows = [
    ["Normal", profile.quality.nonBlankCount],
    ["Null", profile.quality.blankCount],
    ["Empty", profile.quality.emptyCount],
    ["Whitespace", profile.quality.whitespaceCount],
    ["Needs trim", profile.quality.needsTrimCount],
    ["Numeric", profile.quality.numericCount],
    ["Non-alpha", profile.quality.nonAlphaCount],
    ["Uppercase", profile.quality.uppercaseCount],
    ["Lowercase", profile.quality.lowercaseCount],
    ["Mixed case", profile.quality.mixedCaseCount]
  ];
  return (
    <div className="pipeline-preview-profile pipeline-transform-profile">
      <div className="pipeline-preview-profile-quality">
        {statRows.map(([label, count]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{count}</strong>
          </div>
        ))}
      </div>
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
      <div className="pipeline-preview-profile-values">
        <header>
          <strong>{i18n.t("pipeline.preview.valueCount", { count: i18n.number(profile.values.length) })}</strong>
          <span>{i18n.t("pipeline.preview.byDescendingCount")}</span>
          <InputGroup leftIcon="search" placeholder={i18n.t("pipeline.preview.filterValues")} />
        </header>
        {profile.values.map((item) => (
          <button key={item.value} type="button">
            <span>{item.value}</span>
            <strong>{item.count}</strong>
            <i style={{ width: `${Math.max(8, (item.count / profile.maxCount) * 100)}%` }} />
          </button>
        ))}
      </div>
    </div>
  );
}

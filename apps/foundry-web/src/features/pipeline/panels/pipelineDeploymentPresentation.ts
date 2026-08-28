import type { PipelineDeploymentScope } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";

export function formatPipelineDeploymentTimestamp(value: string | null, i18n: I18nApi): string {
  if (!value) return i18n.t("pipeline.deployPanel.timeUnavailable");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return i18n.t("pipeline.deployPanel.timeUnavailable");
  return date.toLocaleString(i18n.locale, { dateStyle: "medium", timeStyle: "short" });
}

export function formatPipelineDeploymentRecordedDuration(
  elapsedMs: number,
  hasRecordedStart: boolean,
  i18n: I18nApi
): string {
  return hasRecordedStart || elapsedMs > 0
    ? formatPipelineDeploymentDuration(elapsedMs, i18n)
    : i18n.t("pipeline.deployPanel.timeUnavailable");
}

export function formatPipelineDeploymentDuration(ms: number, i18n: I18nApi): string {
  if (ms < 1000) return i18n.t("pipeline.deployPanel.durationUnderOneSecond");
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes > 0) {
    return i18n.t("pipeline.deployPanel.durationMinutesSeconds", {
      minutes: i18n.number(minutes),
      seconds: i18n.number(seconds)
    });
  }
  return i18n.t("pipeline.deployPanel.durationSeconds", { seconds: i18n.number(seconds) });
}

export function pipelineDeployScopeSummary({
  outputCount,
  selectedOutputCount,
  singleJobsSelected,
  i18n
}: {
  outputCount: number;
  selectedOutputCount: number;
  singleJobsSelected: boolean;
  i18n: I18nApi;
}): string {
  if (singleJobsSelected) {
    return i18n.t("pipeline.deployPanel.selectedOutputScope", { count: i18n.number(selectedOutputCount) });
  }
  return i18n.t("pipeline.deployPanel.allOutputScope", { count: i18n.number(outputCount) });
}

export function pipelineDeploymentScopeSummary(scope: PipelineDeploymentScope | undefined, i18n: I18nApi): string {
  if (!scope) return i18n.t("pipeline.deployPanel.scopeUnavailable");
  const joins = i18n.number(scope.joinCount ?? scope.joinIds?.length ?? 0);
  const unions = scope.unionCount ?? scope.unionIds?.length ?? 0;
  if (scope.mode === "selectedOutputs") {
    return i18n.t(unions > 0
      ? "pipeline.deployPanel.selectedScopeSummaryWithUnions"
      : "pipeline.deployPanel.selectedScopeSummary", {
      joins,
      outputs: i18n.number(scope.outputCount),
      syncs: i18n.number(scope.syncCount),
      ...(unions > 0 ? { unions: i18n.number(unions) } : {})
    });
  }
  return i18n.t(unions > 0
    ? "pipeline.deployPanel.allScopeSummaryWithUnions"
    : "pipeline.deployPanel.allScopeSummary", {
    joins,
    outputs: i18n.number(scope.outputCount),
    syncs: i18n.number(scope.syncCount),
    ...(unions > 0 ? { unions: i18n.number(unions) } : {})
  });
}

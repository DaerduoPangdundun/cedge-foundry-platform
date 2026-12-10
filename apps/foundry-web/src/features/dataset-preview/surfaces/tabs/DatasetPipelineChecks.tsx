import { AnchorButton, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../../i18n";
import type { PlatformProjectResourceRecord } from "../../../../shared/types";
import { publishedDatasetPipelineChecks } from "../../domain/datasetPreviewMetadata";
import { formatRelativeTime } from "../../shared/datasetPreviewPresentation";

export function DatasetPipelineChecks({ resource, i18n }: { resource: PlatformProjectResourceRecord; i18n: I18nApi }) {
  const build = publishedDatasetPipelineChecks(resource);
  if (!build) return null;
  const pipeline = new URLSearchParams({
    section: "pipeline",
    projectId: resource.projectId,
    resourceId: build.pipelineResourceId,
    resourceType: "data-pipeline"
  });
  return (
    <section className="dataset-preview-pipeline-checks" aria-label={i18n.t("datasetPreview.health.buildChecks")}>
      <div className="dataset-preview-pipeline-checks__heading">
        <span>
          <strong>{i18n.t("datasetPreview.health.buildChecks")}</strong>
          <small title={build.materializedAt}>
            {formatRelativeTime(build.materializedAt, i18n.locale)} · {build.executionId}
          </small>
        </span>
        <AnchorButton
          href={`/foundry/?${pipeline}`}
          icon="data-lineage"
          minimal
          role="link"
          small
          text={i18n.t("datasetPreview.health.openPipeline")}
        />
      </div>
      {build.checks.length ? (
        <ul className="dataset-preview-pipeline-checks__list">
          {build.checks.map((check) => {
            const label = check.kind === "rowCountMinimum" || check.kind === "rowCountMaximum"
              ? (check.threshold === undefined ? check.id : i18n.t(`pipeline.deployPanel.expectation.${check.kind}`, {
                threshold: i18n.number(check.threshold)
              }))
              : i18n.t(`pipeline.deployPanel.expectation.${check.kind}`, { columns: check.columnLabels.join(", ") });
            return (
              <li key={check.id}>
                <span>
                  <strong>{label}</strong>
                  {check.checkedRowCount !== undefined ? (
                    <small>{i18n.t("pipeline.deployPanel.expectationRowsChecked", {
                      count: i18n.number(check.checkedRowCount)
                    })}</small>
                  ) : null}
                </span>
                <Tag intent="success" minimal>{i18n.t("pipeline.deployPanel.expectationPassed")}</Tag>
              </li>
            );
          })}
        </ul>
      ) : <small role="status">{i18n.t("datasetPreview.health.noBuildChecks")}</small>}
    </section>
  );
}

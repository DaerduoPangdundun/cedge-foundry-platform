import { Icon, Tag } from "@blueprintjs/core";
import type { PipelineDeploymentArtifact } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import {
  pipelineDeployExpectationFailure,
  pipelineDeployExpectationReportGroups,
  type PipelineDeployExpectationReportItem
} from "./pipelineDeployExpectationsReportModel";

export function PipelineDeployExpectationsReport({
  artifacts,
  deploymentError,
  i18n
}: {
  artifacts: PipelineDeploymentArtifact[];
  deploymentError?: string | null;
  i18n: I18nApi;
}) {
  const groups = pipelineDeployExpectationReportGroups(artifacts);
  const failure = pipelineDeployExpectationFailure(deploymentError);
  const passedCount = groups.reduce((count, group) => count + group.items.length, 0);
  return (
    <section className="pipeline-deploy-section pipeline-deploy-expectations">
      <header>
        <strong>{i18n.t("pipeline.deployPanel.expectations")}</strong>
        {passedCount ? (
          <Tag intent="success" minimal>
            {i18n.t("pipeline.deployPanel.expectationsPassed", { count: i18n.number(passedCount) })}
          </Tag>
        ) : null}
      </header>
      {failure ? (
        <div className="pipeline-deploy-expectation-failure" role="alert">
          <Icon icon="error" />
          <span>
            <strong>{i18n.t("pipeline.deployPanel.expectationFailed")}</strong>
            <small>{failure.outputLabel} · {failure.expectationId}</small>
            <small>{failure.reason}</small>
          </span>
        </div>
      ) : null}
      {groups.map((group) => (
        <div className="pipeline-deploy-expectation-group" key={group.outputId}>
          <header>
            <strong>{group.outputLabel}</strong>
            <Tag minimal>{i18n.t("pipeline.deployPanel.rows", { count: i18n.number(group.rowCount) })}</Tag>
          </header>
          <div className="pipeline-deploy-expectation-list">
            {group.items.map((item) => (
              <div className="pipeline-deploy-expectation-item" key={item.id}>
                <Icon icon="tick-circle" />
                <span>
                  <strong>{expectationLabel(item, i18n)}</strong>
                  <small>
                    {i18n.t("pipeline.deployPanel.expectationRowsChecked", {
                      count: i18n.number(item.checkedRowCount ?? group.rowCount)
                    })}
                  </small>
                </span>
                <Tag intent="success" minimal>{i18n.t("pipeline.deployPanel.expectationPassed")}</Tag>
              </div>
            ))}
          </div>
        </div>
      ))}
      {!groups.length && !failure ? (
        <div className="pipeline-deploy-empty-state pipeline-deploy-empty-state--neutral" role="status">
          <Icon icon="properties" />
          <span>
            <strong>{i18n.t("pipeline.deployPanel.expectationsEmptyTitle")}</strong>
            <small>{i18n.t("pipeline.deployPanel.expectationsEmptyDescription")}</small>
          </span>
        </div>
      ) : null}
    </section>
  );
}

function expectationLabel(
  item: PipelineDeployExpectationReportItem,
  i18n: I18nApi
): string {
  if (item.kind === "rowCountMinimum") {
    return i18n.t("pipeline.deployPanel.expectation.rowCountMinimum", {
      threshold: i18n.number(item.threshold ?? item.observedValue ?? 0)
    });
  }
  if (item.kind === "rowCountMaximum") {
    return i18n.t("pipeline.deployPanel.expectation.rowCountMaximum", {
      threshold: i18n.number(item.threshold ?? item.observedValue ?? 0)
    });
  }
  if (item.kind === "primaryKey") {
    return i18n.t("pipeline.deployPanel.expectation.primaryKey", {
      columns: item.columnKeys.join(", ")
    });
  }
  const column = item.columnKeys.join(", ");
  return i18n.t(
    item.kind === "columnNonNull"
      ? "pipeline.deployPanel.expectation.columnNonNull"
      : "pipeline.deployPanel.expectation.columnUnique",
    { columns: column }
  );
}

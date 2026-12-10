import { AnchorButton, Callout, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { PipelineBuildScheduleRecord } from "#shared/pipeline";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import { withProjectResourceQuery } from "../../../shared/project-query";
import { loadPipelineBuildSchedulesState } from "../../pipeline/clients/pipelineWorkspaceClient";
import {
  pipelineScheduleRuntimeSummary,
  pipelineScheduleTimeLabel,
  pipelineScheduleTriggerSummary
} from "../../pipeline/scheduling/pipelineScheduleRuntimeModel";
import type { WorkflowLineageRelatedArtifact } from "../domain/WorkflowLineageArtifactRelations";

function DatasetSchedules({ i18n, outputId, pipelineId, projectId }: {
  i18n: I18nApi;
  outputId: string;
  pipelineId: string;
  projectId: string;
}) {
  const [schedules, setSchedules] = useState<PipelineBuildScheduleRecord[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setSchedules(null);
    setFailed(false);
    void loadPipelineBuildSchedulesState(
      (path) => withProjectResourceQuery(path, projectId, pipelineId, "data-pipeline"), controller.signal
    ).then((response) => {
      if (controller.signal.aborted) return;
      if (response.projectBinding.projectId !== projectId || response.projectBinding.resourceId !== pipelineId) {
        setFailed(true);
        return;
      }
      setSchedules(response.schedules.filter((schedule) => schedule.targetOutputId === outputId));
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [outputId, pipelineId, projectId]);

  if (failed) return <Callout intent="warning">{i18n.t("pipeline.schedule.loadFailed")}</Callout>;
  if (!schedules) return <Spinner aria-label={i18n.t("common.loading")} size={18} />;
  if (!schedules.length) return <p className="workflow-lineage-muted">{i18n.t("datasetPreview.noSchedules")}</p>;

  return <ul className="workflow-lineage-dataset-details__schedules">
    {schedules.map((schedule) => {
      const run = pipelineScheduleRuntimeSummary(schedule);
      return <li key={schedule.scheduleId}>
        <div className="workflow-lineage-dataset-details__subheading">
          <strong>{schedule.targetOutputName}</strong>
          <Tag intent={schedule.enabled ? "success" : "none"} minimal>
            {i18n.t(schedule.enabled ? "pipeline.schedule.active" : "pipeline.schedule.paused")}
          </Tag>
        </div>
        <small>{pipelineScheduleTriggerSummary(schedule.trigger, i18n)}</small>
        {run.statusAt ? <small>{i18n.t(run.status === "succeeded" ? "pipeline.schedule.lastRunSucceeded" : "pipeline.schedule.lastRunFailed", {
          time: pipelineScheduleTimeLabel(run.statusAt, i18n.locale)
        })}</small> : null}
        {run.nextRunAt ? <small>{i18n.t("pipeline.schedule.nextRun", { time: pipelineScheduleTimeLabel(run.nextRunAt, i18n.locale) })}</small> : null}
      </li>;
    })}
  </ul>;
}

export function WorkflowLineageDatasetOperations({ dataset, i18n, panel, producer }: {
  dataset: WorkflowLineageNode;
  i18n: I18nApi;
  panel: "build" | "schedules";
  producer?: WorkflowLineageRelatedArtifact;
}) {
  const publication = dataset.artifact?.publication;
  if (!publication || !dataset.artifact) return null;
  const pipelineId = producer?.node.resourceId;

  return <section className="workflow-lineage-dataset-details__body workflow-lineage-dataset-details__operations">
    {panel === "build" ? (
      <div className="workflow-lineage-dataset-details__build">
        <div className="workflow-lineage-dataset-details__subheading">
          <strong>{i18n.t("pipeline.deployPanel.buildReport")}</strong>
          <Tag minimal>{i18n.t("pipeline.deployPanel.rows", { count: i18n.number(publication.rowCount) })}</Tag>
        </div>
        <time dateTime={publication.materializedAt}>{pipelineScheduleTimeLabel(publication.materializedAt, i18n.locale)}</time>
        {publication.dataBranchName ? <small>{i18n.t("workflowLineage.detail.branch")} · {publication.dataBranchName}</small> : null}
        <span>{i18n.t("pipeline.deployPanel.executionId")}</span>
        <code>{publication.executionId}</code>
      </div>
    ) : publication.dataBranchName === "main" && publication.outputId && pipelineId ? (
      <DatasetSchedules i18n={i18n} outputId={publication.outputId} pipelineId={pipelineId} projectId={dataset.artifact.projectId} />
    ) : null}
    {producer ? (
      <AnchorButton aria-label={`${i18n.t("catalog.health.openResource")} · ${producer.node.label}`} href={producer.href}
        icon="share" minimal rel="noopener noreferrer" role="link" small target="_blank" text={producer.node.label} title={producer.node.label} />
    ) : null}
  </section>;
}

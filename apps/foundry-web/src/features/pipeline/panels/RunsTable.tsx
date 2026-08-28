import { useState, type KeyboardEvent } from "react";
import { HTMLTable, Tag } from "@blueprintjs/core";
import type { PipelineDeploymentScope } from "#shared/pipeline";
import { EmptyState } from "../../../components/common";
import type { I18nApi } from "../../../i18n";
import type { DataConnectionSyncRunRecord } from "../../../shared/types";
import { statusIntent } from "../../../shared/utils";
import { formatTime } from "../graph/pipelineGraphUtils";
import type { PipelineLocalDeploymentStatus } from "../core/pipelineTypes";
import {
  formatPipelineDeploymentRecordedDuration,
  formatPipelineDeploymentTimestamp,
  pipelineDeploymentScopeSummary
} from "./pipelineDeploymentPresentation";

type PipelineHistoryDeploymentRun = {
  completedAt: string | null;
  elapsedMs: number;
  executionId?: string | null;
  startedAt: string | null;
};

export function pipelineRunExecutionLabel(run: DataConnectionSyncRunRecord, i18n: I18nApi): string {
  return run.dryRun ? i18n.t("pipeline.history.execution.dryRun") : i18n.t("pipeline.history.execution.live");
}

export function pipelineRunTransactionLabel(run: DataConnectionSyncRunRecord, i18n: I18nApi): string {
  if (run.transactionType === "append") return i18n.t("pipeline.history.transaction.append");
  if (run.transactionType === "update") return i18n.t("pipeline.history.transaction.update");
  return i18n.t("pipeline.history.transaction.snapshot");
}

export function pipelineRunScopeLabel(run: DataConnectionSyncRunRecord, i18n: I18nApi): string {
  if (run.executionScope?.kind === "pipeline_job_group") {
    return i18n.t("pipeline.history.scope.jobGroup", { group: run.executionScope.jobGroupName });
  }
  return i18n.t("pipeline.history.scope.direct");
}

export function pipelineDeploymentHistoryStatusLabel(status: PipelineLocalDeploymentStatus, i18n: I18nApi): string {
  return i18n.t(`pipeline.history.deploymentStatus.${status}`);
}

export function hasPipelineDeploymentHistoryRecord({
  deploymentRun,
  deploymentScope,
  deploymentStatus
}: {
  deploymentRun: PipelineHistoryDeploymentRun;
  deploymentScope?: PipelineDeploymentScope;
  deploymentStatus: PipelineLocalDeploymentStatus;
}): boolean {
  return deploymentStatus === "succeeded" || deploymentStatus === "running" || Boolean(deploymentRun.completedAt || deploymentScope);
}

export function RunsTable({
  deploymentRun,
  deploymentScope,
  deploymentStatus,
  i18n,
  runs,
  onSelect
}: {
  deploymentRun: PipelineHistoryDeploymentRun;
  deploymentScope?: PipelineDeploymentScope;
  deploymentStatus: PipelineLocalDeploymentStatus;
  i18n: I18nApi;
  runs: DataConnectionSyncRunRecord[];
  onSelect: (run: DataConnectionSyncRunRecord) => void;
}) {
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const selectedRun = runs.find((run) => run.runId === selectedRunId) ?? null;
  const hasDeploymentRecord = hasPipelineDeploymentHistoryRecord({ deploymentRun, deploymentScope, deploymentStatus });

  function selectRun(run: DataConnectionSyncRunRecord) {
    setSelectedRunId(run.runId);
    onSelect(run);
  }

  function selectRunByKeyboard(event: KeyboardEvent<HTMLTableRowElement>, run: DataConnectionSyncRunRecord) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    selectRun(run);
  }

  return (
    <div className="pipeline-table-wrap">
      <section className="pipeline-deployment-history">
        <header>
          <div>
            <strong>{i18n.t("pipeline.history.deploymentsTitle")}</strong>
            <p>{i18n.t("pipeline.history.deploymentsDescription")}</p>
          </div>
          <Tag minimal intent={statusIntent(deploymentStatus)}>
            {pipelineDeploymentHistoryStatusLabel(deploymentStatus, i18n)}
          </Tag>
        </header>
        {hasDeploymentRecord ? (
          <dl>
            <div>
              <dt>{i18n.t("pipeline.deployPanel.lastDeployment")}</dt>
              <dd>{formatPipelineDeploymentTimestamp(deploymentRun.completedAt, i18n)}</dd>
            </div>
            <div>
              <dt>{i18n.t("pipeline.deployPanel.duration")}</dt>
              <dd>{formatPipelineDeploymentRecordedDuration(deploymentRun.elapsedMs, Boolean(deploymentRun.startedAt), i18n)}</dd>
            </div>
            {deploymentRun.executionId ? (
              <div>
                <dt>{i18n.t("pipeline.deployPanel.executionId")}</dt>
                <dd>{deploymentRun.executionId}</dd>
              </div>
            ) : null}
            <div>
              <dt>{i18n.t("pipeline.deployPanel.lastDeploymentScope")}</dt>
              <dd>{pipelineDeploymentScopeSummary(deploymentScope, i18n)}</dd>
            </div>
          </dl>
        ) : (
          <p className="pipeline-deployment-history-empty">{i18n.t("pipeline.history.noDeployment")}</p>
        )}
      </section>

      <section className="pipeline-sync-run-history">
        <header>
          <strong>{i18n.t("pipeline.history.syncRunsTitle")}</strong>
        </header>
        {runs.length ? (
          <>
            <div className="pipeline-runs-table-scroll" role="region" aria-label={i18n.t("pipeline.history.syncRunsTitle")}>
              <HTMLTable compact interactive striped className="pipeline-runs-table">
                <thead>
                  <tr>
                    <th>{i18n.t("pipeline.history.sync")}</th>
                    <th>{i18n.t("pipeline.history.source")}</th>
                    <th>{i18n.t("pipeline.history.status")}</th>
                    <th>{i18n.t("pipeline.history.execution")}</th>
                    <th>{i18n.t("pipeline.history.transaction")}</th>
                    <th>{i18n.t("pipeline.history.scope")}</th>
                    <th>{i18n.t("pipeline.history.rows")}</th>
                    <th>{i18n.t("pipeline.history.started")}</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.map((run) => (
                    <tr
                      aria-selected={selectedRunId === run.runId}
                      className={selectedRunId === run.runId ? "selected" : ""}
                      key={run.runId}
                      tabIndex={0}
                      onClick={() => selectRun(run)}
                      onKeyDown={(event) => selectRunByKeyboard(event, run)}
                    >
                      <td title={run.syncName}>{run.syncName}</td>
                      <td title={run.sourceName}>{run.sourceName}</td>
                      <td><Tag minimal intent={statusIntent(run.status)}>{i18n.status(run.status)}</Tag></td>
                      <td><Tag minimal>{pipelineRunExecutionLabel(run, i18n)}</Tag></td>
                      <td>{pipelineRunTransactionLabel(run, i18n)}</td>
                      <td><Tag minimal>{pipelineRunScopeLabel(run, i18n)}</Tag></td>
                      <td>{i18n.number(run.rows ?? 0)}</td>
                      <td>{formatTime(run.startedAt, i18n)}</td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            </div>
            {selectedRun ? (
              <section className="pipeline-run-detail" aria-label={i18n.t("pipeline.history.detailsTitle")}>
                <header>
                  <strong>{selectedRun.syncName}</strong>
                  <Tag minimal intent={statusIntent(selectedRun.status)}>{i18n.status(selectedRun.status)}</Tag>
                </header>
                <dl>
                  <div>
                    <dt>{i18n.t("pipeline.history.execution")}</dt>
                    <dd>{pipelineRunExecutionLabel(selectedRun, i18n)}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("pipeline.history.transaction")}</dt>
                    <dd>{pipelineRunTransactionLabel(selectedRun, i18n)}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("pipeline.history.scope")}</dt>
                    <dd>{pipelineRunScopeLabel(selectedRun, i18n)}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("pipeline.history.rows")}</dt>
                    <dd>{i18n.number(selectedRun.rows ?? 0)}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("pipeline.history.started")}</dt>
                    <dd>{formatTime(selectedRun.startedAt, i18n)}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("pipeline.history.finished")}</dt>
                    <dd>{formatTime(selectedRun.finishedAt, i18n)}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("pipeline.history.target")}</dt>
                    <dd title={selectedRun.target}>{selectedRun.target}</dd>
                  </div>
                  <div>
                    <dt>{i18n.t("pipeline.history.tools")}</dt>
                    <dd>{selectedRun.toolNames.length ? selectedRun.toolNames.join(", ") : i18n.t("pipeline.history.noTools")}</dd>
                  </div>
                </dl>
                <p>{selectedRun.detail}</p>
                <small>
                  {selectedRun.blockers.length
                    ? selectedRun.blockers.join(" | ")
                    : i18n.t("pipeline.history.noBlockers")}
                </small>
              </section>
            ) : null}
          </>
        ) : (
          <EmptyState title={i18n.t("pipeline.history.noRunsTitle")} description={i18n.t("pipeline.history.noRunsDescription")} />
        )}
      </section>
    </div>
  );
}

import { Button, Callout, HTMLTable, Icon, Tag } from "@blueprintjs/core";
import { useMemo } from "react";
import type {
  WriteExecutionOutboxRecord,
} from "#shared/actions";
import { useI18n } from "../../../i18n/context";
import type { ActionType } from "../../../shared/types";
import { statusIntent } from "../../../shared/utils";
import {
  actionOutboxHasPostEffectFailure,
} from "./ActionTypeMonitoringModel";
import {
  actionTypeActivityOutbox,
  useActionTypeActivity,
  type ActionTypeActivityState
} from "./useActionTypeActivity";

export function ActionTypeActionLog({ actionType }: { actionType: ActionType }) {
  const i18n = useI18n();
  const activity = useActionTypeActivity(actionType);
  return (
    <section className="object-resource-card action-type-action-log">
      <header>
        <div>
          <h4>{i18n.t("actionDetail.actionLog.title")}</h4>
          <p>{i18n.t("actionDetail.actionLog.description")}</p>
        </div>
        <Button
          icon="refresh"
          loading={activity.state.status === "loading"}
          minimal
          small
          text={i18n.t("actionDetail.actionLog.refresh")}
          onClick={activity.refresh}
        />
      </header>
      <ActivityStatus state={activity.state} />
      {activity.state.status === "ready" && activity.state.proposals.length ? (
        <HTMLTable compact striped>
          <thead>
            <tr>
              <th>{i18n.t("actionDetail.actionLog.time")}</th>
              <th>{i18n.t("table.status")}</th>
              <th>{i18n.t("actionDetail.actionLog.requestedBy")}</th>
              <th>{i18n.t("actionDetail.actionLog.target")}</th>
              <th>{i18n.t("actionDetail.sideEffects.title")}</th>
              <th>{i18n.t("actionDetail.actionLog.id")}</th>
            </tr>
          </thead>
          <tbody>
            {activity.state.proposals.map((proposal) => {
              const outbox = actionTypeActivityOutbox(activity.state, proposal.proposalId);
              return (
              <tr key={proposal.proposalId}>
                <td>{new Intl.DateTimeFormat(i18n.locale, {
                  dateStyle: "medium",
                  timeStyle: "short"
                }).format(new Date(proposal.createdAt))}</td>
                <td>
                  <Tag intent={statusIntent(proposal.status)} minimal>{i18n.status(proposal.status)}</Tag>
                  {outbox && actionOutboxHasPostEffectFailure(outbox) ? (
                    <Tag icon="warning-sign" intent="warning" minimal>
                      {i18n.t("actionDetail.actionLog.sideEffectDegraded")}
                    </Tag>
                  ) : null}
                </td>
                <td>{proposal.requestedBy ?? i18n.t("common.notAvailable")}</td>
                <td>{proposal.target}</td>
                <td>
                  {outbox?.sideEffectExecutions?.length
                    ? outbox.sideEffectExecutions.map((execution, index) => (
                      <Tag
                        intent={execution.ok ? "success" : "danger"}
                        key={`${execution.effectId}:${execution.phase}:${execution.attempt ?? index + 1}`}
                        minimal
                        title={sideEffectTitle(execution)}
                      >
                        {execution.effectKind}: {execution.status}
                        {execution.attempt ? ` #${execution.attempt}` : ""}
                      </Tag>
                    ))
                    : i18n.t("common.notAvailable")}
                </td>
                <td><code>{proposal.proposalId}</code></td>
              </tr>
              );
            })}
          </tbody>
        </HTMLTable>
      ) : activity.state.status === "ready" ? (
        <Callout icon="history">{i18n.t("actionDetail.actionLog.empty")}</Callout>
      ) : null}
    </section>
  );
}

export function ActionTypeExecutionMetrics({ actionType }: { actionType: ActionType }) {
  const i18n = useI18n();
  const activity = useActionTypeActivity(actionType);
  const metrics = useMemo(() => {
    const proposals = activity.state.status === "ready" ? activity.state.proposals : [];
    const terminal = proposals.filter((proposal) =>
      proposal.status === "executed" || proposal.status === "reverted" || proposal.status === "failed"
    );
    const successfullyExecuted = terminal.filter((proposal) => {
      const outbox = actionTypeActivityOutbox(activity.state, proposal.proposalId);
      return (proposal.status === "executed" || proposal.status === "reverted")
        && !(outbox && actionOutboxHasPostEffectFailure(outbox));
    }).length;
    const degraded = terminal.filter((proposal) => {
      const outbox = actionTypeActivityOutbox(activity.state, proposal.proposalId);
      return Boolean(outbox && actionOutboxHasPostEffectFailure(outbox));
    }).length;
    return {
      total: proposals.length,
      pending: proposals.filter((proposal) =>
        proposal.status === "draft" || proposal.status === "approved"
      ).length,
      rejected: proposals.filter((proposal) =>
        proposal.status === "rejected" || proposal.status === "withdrawn"
      ).length,
      degraded,
      successRate: terminal.length ? Math.round((successfullyExecuted / terminal.length) * 100) : null
    };
  }, [activity.state]);
  return (
    <section className="object-resource-card action-type-execution-metrics">
      <header>
        <div>
          <h4>{i18n.t("actionDetail.metrics.title")}</h4>
          <p>{i18n.t("actionDetail.metrics.description")}</p>
        </div>
        <Button icon="refresh" minimal small onClick={activity.refresh} />
      </header>
      <ActivityStatus state={activity.state} />
      {activity.state.status === "ready" ? (
        <div className="action-type-metric-grid">
          <Metric label={i18n.t("actionDetail.metrics.submissions")} value={i18n.number(metrics.total)} />
          <Metric label={i18n.t("actionDetail.metrics.pending")} value={i18n.number(metrics.pending)} />
          <Metric label={i18n.t("actionDetail.metrics.rejected")} value={i18n.number(metrics.rejected)} />
          <Metric label={i18n.t("actionDetail.metrics.degradedSideEffects")} value={i18n.number(metrics.degraded)} />
          <Metric
            label={i18n.t("actionDetail.metrics.successRate")}
            value={metrics.successRate === null
              ? i18n.t("common.notAvailable")
              : `${i18n.number(metrics.successRate)}%`}
          />
        </div>
      ) : null}
    </section>
  );
}

function sideEffectTitle(execution: NonNullable<WriteExecutionOutboxRecord["sideEffectExecutions"]>[number]): string {
  const output = execution.outputPreview && typeof execution.outputPreview === "object"
    ? execution.outputPreview as Record<string, unknown>
    : undefined;
  const subject = typeof output?.subject === "string" ? output.subject : undefined;
  return [
    subject,
    ...execution.blockers,
    ...execution.warnings
  ].filter(Boolean).join(" · ");
}

function ActivityStatus({ state }: { state: ActionTypeActivityState }) {
  const i18n = useI18n();
  if (state.status === "error") return <Callout intent="danger">{state.message}</Callout>;
  if (state.status === "unavailable") {
    return <Callout icon="info-sign">{i18n.t("actionDetail.actionLog.projectRequired")}</Callout>;
  }
  return null;
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

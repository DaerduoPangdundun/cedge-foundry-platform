import { Button, Icon, Tag } from "@blueprintjs/core";
import type { WorkflowLineageNode } from "#shared/workflow-lineage";
import type { I18nApi } from "../../../i18n";
import { statusIntent } from "../../../shared/utils";
import {
  actionTypeActivityOutbox,
  useActionTypeActivity,
  type ActionTypeActivityReference
} from "../../ontology/action-detail/useActionTypeActivity";
import "./WorkflowLineageActionLog.css";

export function WorkflowLineageActionLog({
  i18n,
  node,
  projectId
}: {
  i18n: I18nApi;
  node: WorkflowLineageNode | undefined;
  projectId: string | null;
}) {
  const reference = workflowLineageActionActivityReference(node, projectId);
  const activity = useActionTypeActivity(reference ?? { id: "" });
  if (!reference) return null;

  return (
    <section className="workflow-lineage-action-log" data-testid="workflow-lineage-action-log">
      <header>
        <span><Icon icon="history" /><strong>{i18n.t("workflowLineage.resourceDetails.actionLog")}</strong></span>
        <Button
          aria-label={i18n.t("actionDetail.actionLog.refresh")}
          icon="refresh"
          loading={activity.state.status === "loading"}
          minimal
          onClick={activity.refresh}
          small
        />
      </header>
      {activity.state.status === "error" ? (
        <p className="error">{activity.state.message}</p>
      ) : activity.state.status === "unavailable" ? (
        <p>{i18n.t("actionDetail.actionLog.projectRequired")}</p>
      ) : activity.state.status === "ready" && activity.state.proposals.length ? (
        <div className="workflow-lineage-action-log-list">
          {activity.state.proposals.slice(0, 20).map((proposal) => {
            const outbox = actionTypeActivityOutbox(activity.state, proposal.proposalId);
            return (
              <article key={proposal.proposalId}>
                <Icon icon="endorsed" />
                <span>
                  <strong>{proposal.target}</strong>
                  <small>{proposal.requestedBy ?? i18n.t("common.notAvailable")}</small>
                </span>
                <span>
                  <Tag intent={statusIntent(proposal.status)} minimal>{i18n.status(proposal.status)}</Tag>
                  <time dateTime={proposal.createdAt}>{new Intl.DateTimeFormat(i18n.locale, {
                    dateStyle: "medium",
                    timeStyle: "short"
                  }).format(new Date(proposal.createdAt))}</time>
                  {outbox?.sideEffectExecutions?.length ? (
                    <small>{i18n.t("workflowLineage.actionLog.sideEffects", {
                      count: i18n.number(outbox.sideEffectExecutions.length)
                    })}</small>
                  ) : null}
                </span>
              </article>
            );
          })}
        </div>
      ) : activity.state.status === "ready" ? (
        <p>{i18n.t("actionDetail.actionLog.empty")}</p>
      ) : (
        <p>{i18n.t("workflowLineage.actionLog.loading")}</p>
      )}
    </section>
  );
}

export function workflowLineageActionActivityReference(
  node: WorkflowLineageNode | undefined,
  projectId: string | null
): ActionTypeActivityReference | null {
  if (node?.kind !== "action") return null;
  const payload = record(node.payload);
  const governance = record(payload?.workflowLineageGovernance);
  const id = text(payload?.id) || text(governance?.actionTypeId);
  const scopedProjectId = text(governance?.projectId) || text(payload?.projectId) || projectId?.trim() || "";
  if (!id || !scopedProjectId) return null;
  const resourceId = text(governance?.resourceId) || text(payload?.resourceId);
  const resourceType = text(governance?.resourceType) || text(payload?.resourceType);
  return {
    id,
    projectId: scopedProjectId,
    ...(resourceId ? { resourceId } : {}),
    ...(resourceType ? { resourceType } : {})
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

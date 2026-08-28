import { Callout, Card, Icon, Tag } from "@blueprintjs/core";
import type {
  PlatformOperationalApplicationDecisionsResponse,
  PlatformOperationalApplicationSituationSource
} from "#shared/applications";
import type { WriteProposalRecord } from "#shared/actions";
import { useI18n } from "../../i18n/context";

export type DecisionLifecycleStageId = "evidence" | "simulation" | "proposal" | "approval" | "shadow" | "outcome" | "review";
export type DecisionLifecycleStageState = "complete" | "current" | "locked" | "unavailable";
export interface DecisionLifecycleStage { id: DecisionLifecycleStageId; state: DecisionLifecycleStageState; detail?: string }
export interface DecisionLifecycleModel { proposalId?: string; stages: DecisionLifecycleStage[] }

export function decisionLifecycleModel(
  decisions: Pick<PlatformOperationalApplicationDecisionsResponse, "proposals">,
  evidenceSources: readonly Pick<PlatformOperationalApplicationSituationSource, "status" | "total">[]
): DecisionLifecycleModel {
  const proposal = lifecycleProposal(decisions.proposals);
  const evidenceReady = evidenceSources.some((source) => source.status === "available" && source.total > 0);
  const simulationReady = Boolean(proposal?.simulationEvidence?.candidateRunId);
  const proposalReady = Boolean(proposal);
  const approvalComplete = proposal?.status === "approved" || proposal?.status === "executed";
  const approvalUnavailable = proposal?.status === "rejected" || proposal?.status === "withdrawn" || proposal?.status === "failed";
  const shadowReady = Boolean(proposal?.shadowExecution);
  const outcomeReady = Boolean(proposal?.outcomeObservations?.length);
  const reviewReady = Boolean(proposal?.decisionReviews?.length);
  return {
    ...(proposal ? { proposalId: proposal.proposalId } : {}),
    stages: [
      stage("evidence", evidenceReady ? "complete" : "current", evidenceSources.length ? `${evidenceSources.filter((source) => source.status === "available").length}/${evidenceSources.length}` : undefined),
      stage("simulation", simulationReady ? "complete" : evidenceReady ? "current" : "locked", proposal?.simulationEvidence?.candidateRunId),
      stage("proposal", proposalReady ? "complete" : simulationReady ? "current" : "locked", proposal?.proposalId),
      stage("approval", approvalComplete ? "complete" : approvalUnavailable ? "unavailable" : proposalReady ? "current" : "locked", proposal?.status),
      stage("shadow", shadowReady ? "complete" : approvalComplete ? "current" : approvalUnavailable ? "unavailable" : "locked", proposal?.shadowExecution?.shadowExecutionId),
      stage("outcome", outcomeReady ? "complete" : shadowReady ? "current" : approvalUnavailable ? "unavailable" : "locked", outcomeReady ? String(proposal?.outcomeObservations?.length) : undefined),
      stage("review", reviewReady ? "complete" : outcomeReady ? "current" : approvalUnavailable ? "unavailable" : "locked", reviewReady ? String(proposal?.decisionReviews?.length) : undefined)
    ]
  };
}

function stage(id: DecisionLifecycleStageId, state: DecisionLifecycleStageState, detail?: string): DecisionLifecycleStage {
  return { id, state, ...(detail ? { detail } : {}) };
}

function lifecycleProposal(proposals: readonly WriteProposalRecord[]): WriteProposalRecord | undefined {
  return [...proposals]
    .filter((proposal) => proposal.simulationEvidence)
    .sort((left, right) => {
      const leftActive = left.status === "draft" || left.status === "approved" ? 1 : 0;
      const rightActive = right.status === "draft" || right.status === "approved" ? 1 : 0;
      return rightActive - leftActive || Date.parse(right.createdAt) - Date.parse(left.createdAt);
    })[0];
}

function stateIntent(state: DecisionLifecycleStageState) {
  if (state === "complete") return "success" as const;
  if (state === "current") return "primary" as const;
  if (state === "unavailable") return "danger" as const;
  return "none" as const;
}

function stateIcon(state: DecisionLifecycleStageState) {
  if (state === "complete") return "tick-circle" as const;
  if (state === "current") return "time" as const;
  if (state === "unavailable") return "disable" as const;
  return "lock" as const;
}

export function GothamDecisionLifecycle({
  decisions,
  evidenceSources
}: {
  decisions: Pick<PlatformOperationalApplicationDecisionsResponse, "proposals">;
  evidenceSources: readonly PlatformOperationalApplicationSituationSource[];
}) {
  const i18n = useI18n();
  const model = decisionLifecycleModel(decisions, evidenceSources);
  return (
    <section className="gotham-decision-lifecycle" aria-label={i18n.t("gotham.lifecycle.title")}>
      <div className="gotham-decision-lifecycle__heading">
        <div><h3>{i18n.t("gotham.lifecycle.title")}</h3><p>{i18n.t("gotham.lifecycle.description")}</p></div>
        {model.proposalId ? <Tag minimal>{model.proposalId}</Tag> : null}
      </div>
      <div className="gotham-decision-lifecycle__rail">
        {model.stages.map((item, index) => (
          <Card className={`gotham-decision-lifecycle__stage is-${item.state}`} compact key={item.id}>
            <span className="gotham-decision-lifecycle__index">{index + 1}</span>
            <Icon icon={stateIcon(item.state)} intent={stateIntent(item.state)} />
            <strong>{i18n.t(`gotham.lifecycle.stage.${item.id}`)}</strong>
            <Tag intent={stateIntent(item.state)} minimal>{i18n.t(`gotham.lifecycle.state.${item.state}`)}</Tag>
            {item.detail ? <small title={item.detail}>{item.detail}</small> : null}
          </Card>
        ))}
      </div>
      <Callout compact icon="info-sign" intent="none">{i18n.t("gotham.lifecycle.truthBoundary")}</Callout>
    </section>
  );
}

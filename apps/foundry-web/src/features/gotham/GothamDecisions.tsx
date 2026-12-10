import { Button, Callout, Card, Tag } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type {
  PlatformOperationalApplicationDecisionAction,
  PlatformOperationalApplicationApprovalQueue,
  PlatformOperationalApplicationDecisionsResponse,
  PlatformOperationalApplicationSituationItem,
  PlatformOperationalApplicationSituationResponse,
  PlatformOperationalApplicationSituationSource
} from "#shared/applications";
import type { WriteProposalLifecycleReadinessResponse, WriteProposalRecord, WriteShadowExecutionRecord } from "#shared/actions";
import { useI18n } from "../../i18n/context";
import { gothamActionDisplayLabel } from "./model/gothamActionPresentation";
import { gothamRiskIntent } from "./model/gothamStatus";
import type { PlatformApplicationSummary } from "#shared/applications";
import { GothamSimulationLaunch } from "./GothamSimulationLaunch";
import { executeGothamProposalShadow, loadGothamProposalLifecycleReadiness } from "./services/gothamDecisionClient";
import { GothamOutcomeWorkflow } from "./GothamOutcomeWorkflow";
import { GothamDecisionLifecycle } from "./GothamDecisionLifecycle";
import { GothamProposalDecisionWorkflow } from "./GothamProposalDecisionWorkflow";

export function GothamDecisions({
  decisions,
  application,
  situation,
  situationError,
  onFocusObject,
  onSimulationCompleted,
  onOpenReplay
}: {
  application: PlatformApplicationSummary;
  decisions: PlatformOperationalApplicationDecisionsResponse;
  situation?: PlatformOperationalApplicationSituationResponse;
  situationError?: string;
  onFocusObject: (item: PlatformOperationalApplicationSituationItem) => void;
  onSimulationCompleted: () => void;
  onOpenReplay: (runId: string) => void;
}) {
  const i18n = useI18n();
  const evidenceSources = situation?.sources.filter((source) => source.operationalRole === "evidence") ?? [];
  const decisionSources = situation?.sources.filter((source) => source.operationalRole === "decision") ?? [];
  const proposalQueue = partitionDecisionProposals(decisions.proposals);

  return (
    <section className="gotham-decisions" aria-label={i18n.t("gotham.decisionsTitle")}>
      <div className="gotham-decisions__heading">
        <div>
          <h2>{i18n.t("gotham.decisionsTitle")}</h2>
          <p>{i18n.t("gotham.decisionsDescription")}</p>
        </div>
        <Tag intent={decisionStateIntent(decisions.state)} minimal>
          {i18n.t(`gotham.decisionsState.${decisions.state}`)}
        </Tag>
      </div>
      {decisions.state !== "ready" ? (
        <Callout
          className="gotham-decisions__diagnostic"
          intent={decisions.state === "blocked" ? "danger" : "warning"}
          icon="warning-sign"
          title={i18n.t(`gotham.decisionsState.${decisions.state}`)}
        >
          {decisions.diagnostics.join(" ")}
        </Callout>
      ) : null}
      <div className="gotham-decisions__metrics">
        <DecisionMetric label={i18n.t("gotham.decisionsMetricActions")} value={`${decisions.summary.availableActions}/${decisions.summary.actions}`} />
        <DecisionMetric label={i18n.t("gotham.decisionsMetricPending")} value={String(decisions.summary.draft)} />
        <DecisionMetric label={i18n.t("gotham.decisionsMetricApproved")} value={String(decisions.summary.approved)} />
        <DecisionMetric label={i18n.t("gotham.decisionsMetricExecuted")} value={String(decisions.summary.executed)} />
      </div>
      {decisions.approvalQueue ? <ApprovalQueueSummary queue={decisions.approvalQueue} /> : null}
      <GothamDecisionLifecycle decisions={decisions} evidenceSources={evidenceSources} />
      <GothamSimulationLaunch
        application={application}
        decisions={decisions}
        onCompleted={onSimulationCompleted}
        onOpenReplay={onOpenReplay}
      />
      <div className="gotham-decisions__grid">
        <DecisionColumn title={i18n.t("gotham.decisionsActionsTitle")} count={decisions.actions.length}>
          {decisions.actions.length ? decisions.actions.map((action) => (
            <DecisionActionCard action={action} key={`${action.actionTypeId}:${action.bindingId ?? ""}`} />
          )) : <DecisionEmpty text={i18n.t("gotham.decisionsActionsEmpty")} />}
        </DecisionColumn>
        <DecisionColumn title={i18n.t("gotham.decisionsQueueTitle")} count={decisions.proposals.length}>
          {decisions.proposals.length ? (
            <div className="gotham-decisions__proposal-groups">
              {proposalQueue.active.length ? (
                <ProposalGroup count={proposalQueue.active.length} title={i18n.t("gotham.decisionsQueueActive")}>
                  {proposalQueue.active.map((proposal) => (
                    <ProposalCard
                      actions={decisions.actions}
                      application={application}
                      key={proposal.proposalId}
                      onFocusObject={onFocusObject}
                      onShadowCompleted={onSimulationCompleted}
                      proposal={proposal}
                      situationSources={situation?.sources ?? []}
                    />
                  ))}
                </ProposalGroup>
              ) : null}
              {proposalQueue.terminal.length ? (
                <ProposalGroup count={proposalQueue.terminal.length} title={i18n.t("gotham.decisionsQueueTerminal")}>
                  {proposalQueue.terminal.map((proposal) => (
                    <ProposalCard
                      actions={decisions.actions}
                      application={application}
                      key={proposal.proposalId}
                      onFocusObject={onFocusObject}
                      onShadowCompleted={onSimulationCompleted}
                      proposal={proposal}
                      situationSources={situation?.sources ?? []}
                    />
                  ))}
                </ProposalGroup>
              ) : null}
            </div>
          ) : <DecisionEmpty text={i18n.t("gotham.decisionsQueueEmpty")} />}
        </DecisionColumn>
        <DecisionColumn
          title={i18n.t("gotham.decisionsEvidenceTitle")}
          count={evidenceSources.length + decisionSources.length}
        >
          {situationError ? <Callout compact intent="warning">{situationError}</Callout> : null}
          {[...evidenceSources, ...decisionSources].length ? [...evidenceSources, ...decisionSources].map((source) => (
            <DecisionSource key={`${source.objectSetId}:${source.bindingId ?? ""}`} source={source} onFocusObject={onFocusObject} />
          )) : <DecisionEmpty text={i18n.t("gotham.decisionsEvidenceEmpty")} />}
        </DecisionColumn>
      </div>
    </section>
  );
}

function ApprovalQueueSummary({ queue }: { queue: PlatformOperationalApplicationApprovalQueue }) {
  const i18n = useI18n();
  if (queue.mode !== "current" || queue.summary.pending === 0) return null;
  const actionable = queue.summary.ready > 0;
  return (
    <Callout
      className="gotham-decisions__approval-queue"
      icon={actionable ? "endorsed" : "hand-right"}
      intent={actionable ? "primary" : "warning"}
      title={i18n.t(actionable ? "gotham.approvalQueueReadyTitle" : "gotham.approvalQueueHandoffTitle")}
    >
      <p>{i18n.t(
        actionable ? "gotham.approvalQueueReadyDescription" : "gotham.approvalQueueHandoffDescription",
        { ready: queue.summary.ready, pending: queue.summary.pending }
      )}</p>
      <div className="gotham-decisions__tags">
        <Tag icon="person" minimal>{queue.principal.id ?? i18n.t("gotham.approvalQueueUnverified")}</Tag>
        <Tag intent={actionable ? "primary" : "warning"} minimal>
          {i18n.t("gotham.approvalQueueActionable", { ready: queue.summary.ready, pending: queue.summary.pending })}
        </Tag>
        {queue.summary.requesterConflicts ? (
          <Tag icon="blocked-person" intent="warning" minimal>
            {i18n.t("gotham.approvalQueueRequesterConflicts", { count: queue.summary.requesterConflicts })}
          </Tag>
        ) : null}
      </div>
      {queue.tasks.map((task) => (
        <div className="gotham-decisions__approval-task" key={task.proposalId}>
          <div>
            <strong>{task.title}</strong>
            <small>{task.proposalId}</small>
          </div>
          <div className="gotham-decisions__tags">
            <Tag intent={task.canDecide ? "success" : "warning"} minimal>
              {i18n.t(`gotham.approvalQueueTaskState.${task.state}`)}
            </Tag>
            {task.requiredGroups.map((group) => <Tag icon="people" key={group} minimal>{group}</Tag>)}
            {task.requiredRoles.map((role) => <Tag icon="badge" key={role} minimal>{role}</Tag>)}
          </div>
        </div>
      ))}
    </Callout>
  );
}

function DecisionMetric({ label, value }: { label: string; value: string }) {
  return (
    <Card className="gotham-decisions__metric" compact>
      <span>{label}</span>
      <strong>{value}</strong>
    </Card>
  );
}

function DecisionColumn({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section className="gotham-decisions__column">
      <header><h3>{title}</h3><Tag round minimal>{count}</Tag></header>
      <div className="gotham-decisions__cards">{children}</div>
    </section>
  );
}

function ProposalGroup({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section className="gotham-decisions__proposal-group">
      <header><h4>{title}</h4><Tag minimal round>{count}</Tag></header>
      <div className="gotham-decisions__proposal-list">{children}</div>
    </section>
  );
}

function DecisionActionCard({ action }: { action: PlatformOperationalApplicationDecisionAction }) {
  const i18n = useI18n();
  return (
    <Card className="gotham-decisions__card" compact>
      <div className="gotham-decisions__card-heading">
        <div><strong>{action.label}</strong><small>{action.actionTypeId}</small></div>
        <Tag intent={action.status === "available" ? "success" : "danger"} minimal>
          {i18n.t(`gotham.decisionActionStatus.${action.status}`)}
        </Tag>
      </div>
      {action.definition ? (
        <>
          <p>{action.definition.description}</p>
          <div className="gotham-decisions__tags">
            <Tag minimal>{action.definition.version}</Tag>
            <Tag intent={gothamRiskIntent(action.definition.riskLevel)} minimal>{i18n.status(action.definition.riskLevel)}</Tag>
            <Tag icon="endorsed" minimal>{i18n.t(`gotham.decisionExecutionMode.${action.definition.executionMode}`)}</Tag>
            {action.definition.approvalRequired ? <Tag icon="lock" minimal>{i18n.t("gotham.decisionApprovalRequired")}</Tag> : null}
          </div>
          <small>{i18n.t("gotham.decisionParameters", { count: action.definition.parameters.length })}</small>
        </>
      ) : null}
      {action.diagnostic ? <Callout compact intent="warning">{action.diagnostic}</Callout> : null}
    </Card>
  );
}

function ProposalCard({
  actions,
  application,
  onFocusObject,
  onShadowCompleted,
  proposal,
  situationSources
}: {
  actions: readonly PlatformOperationalApplicationDecisionAction[];
  application: PlatformApplicationSummary;
  onFocusObject: (item: PlatformOperationalApplicationSituationItem) => void;
  onShadowCompleted: () => void;
  proposal: WriteProposalRecord;
  situationSources: readonly PlatformOperationalApplicationSituationSource[];
}) {
  const i18n = useI18n();
  const [shadowExecution, setShadowExecution] = useState<WriteShadowExecutionRecord | undefined>(proposal.shadowExecution);
  const [outcomeProposal, setOutcomeProposal] = useState(proposal);
  const [shadowPending, setShadowPending] = useState(false);
  const [shadowError, setShadowError] = useState("");
  const [lifecycleReadiness, setLifecycleReadiness] = useState<WriteProposalLifecycleReadinessResponse>();
  const [lifecycleLoading, setLifecycleLoading] = useState(true);
  const [lifecycleError, setLifecycleError] = useState("");
  useEffect(() => {
    setShadowExecution(proposal.shadowExecution);
    setOutcomeProposal(proposal);
  }, [proposal]);
  const currentProposal = { ...outcomeProposal, shadowExecution };
  useEffect(() => {
    const controller = new AbortController();
    setLifecycleLoading(true);
    setLifecycleError("");
    void loadGothamProposalLifecycleReadiness(application, proposal.proposalId, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) setLifecycleReadiness(response);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) {
          setLifecycleReadiness(undefined);
          setLifecycleError(caught instanceof Error ? caught.message : "Lifecycle readiness is unavailable.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLifecycleLoading(false);
      });
    return () => controller.abort();
  }, [
    application,
    proposal.proposalId,
    currentProposal.status,
    currentProposal.shadowExecution?.shadowExecutionId,
    currentProposal.outcomeObservations?.length,
    currentProposal.decisionReviews?.length
  ]);
  const actionIdentity = currentProposal.actionTypeId ?? currentProposal.operation;
  const primaryObjectFocus = proposalPrimaryObjectFocus(currentProposal, actions, situationSources);
  const shadowState = proposalShadowState(currentProposal);
  const outcomeState = proposalOutcomeState(currentProposal);
  const createShadowExecution = async () => {
    setShadowPending(true);
    setShadowError("");
    try {
      const response = await executeGothamProposalShadow(application, proposal.proposalId);
      setShadowExecution(response.shadowExecution);
      setOutcomeProposal(response.proposal);
      onShadowCompleted();
    } catch (caught) {
      setShadowError(caught instanceof Error ? caught.message : i18n.t("gotham.proposalShadowError"));
    } finally {
      setShadowPending(false);
    }
  };
  return (
    <Card className="gotham-decisions__card" compact>
      <div className="gotham-decisions__card-heading">
        <div><strong>{currentProposal.title}</strong><small>{currentProposal.proposalId}</small></div>
        <Tag intent={proposalStatusIntent(currentProposal.status)} minimal>{i18n.t(`gotham.proposalStatus.${currentProposal.status}`)}</Tag>
      </div>
      <p>{currentProposal.question}</p>
      <div className="gotham-decisions__tags">
        <Tag icon="flows" minimal title={actionIdentity}>{gothamActionDisplayLabel(actions, actionIdentity)}</Tag>
        <Tag intent={gothamRiskIntent(currentProposal.riskLevel)} minimal>{i18n.status(currentProposal.riskLevel)}</Tag>
        <Tag icon="person" minimal>{currentProposal.requestedBy ?? "—"}</Tag>
      </div>
      <small>{i18n.dateTime(currentProposal.createdAt)}</small>
      {currentProposal.rationale ? <p className="gotham-decisions__rationale">{currentProposal.rationale}</p> : null}
      {primaryObjectFocus
      && currentProposal.simulationEvidence
      && (currentProposal.status === "draft" || currentProposal.status === "approved") ? (
        <div className="gotham-decisions__target">
          <div>
            <Tag icon="database" minimal>{i18n.t("gotham.proposalTargetCurrent")}</Tag>
            <strong>{primaryObjectFocus.title}</strong>
            <small>{primaryObjectFocus.record.objectTypeId} · {primaryObjectFocus.record.objectId}</small>
          </div>
          <Button
            icon="locate"
            minimal
            onClick={() => onFocusObject(primaryObjectFocus)}
            text={i18n.t("gotham.proposalTargetOpen")}
          />
        </div>
      ) : null}
      <GothamProposalDecisionWorkflow
        application={application}
        onUpdated={(updated) => {
          setOutcomeProposal(updated);
          setShadowExecution(updated.shadowExecution);
          onShadowCompleted();
        }}
        proposal={currentProposal}
      />
      {lifecycleReadiness ? (
        <Callout
          className="gotham-decisions__participant-plan"
          compact
          icon="people"
          intent={lifecycleReadiness.participantPlan.remainingIndependentDecisionPrincipals ? "warning" : "success"}
          title={i18n.t("gotham.participantPlanTitle")}
        >
          <p>{i18n.t("gotham.participantPlanDescription", {
            minimum: lifecycleReadiness.participantPlan.minimumDistinctPrincipals,
            independent: lifecycleReadiness.participantPlan.minimumIndependentDecisionPrincipals,
            remaining: lifecycleReadiness.participantPlan.remainingIndependentDecisionPrincipals
          })}</p>
          <div className="gotham-decisions__tags">
            {lifecycleReadiness.participantPlan.requiredGroups.map((group) => (
              <Tag icon="people" key={group} minimal>{group}</Tag>
            ))}
            {lifecycleReadiness.participantPlan.requiredRoles.map((role) => (
              <Tag icon="key" key={role} minimal>{role}</Tag>
            ))}
          </div>
          <small>{i18n.t("gotham.participantPlanConstraint")}</small>
        </Callout>
      ) : null}
      {currentProposal.simulationEvidence ? (
        <div className="gotham-decisions__tags" aria-label={i18n.t("gotham.simulationEvidence")}>
          <Tag icon="timeline-events" minimal title={currentProposal.simulationEvidence.profileBinding.profileId}>
            {i18n.t("gotham.simulationRun", { id: currentProposal.simulationEvidence.profileBinding.profileId })}
          </Tag>
          <Tag minimal title={i18n.t("gotham.candidateSimulationRun")}>{i18n.t("gotham.candidateRun", { id: currentProposal.simulationEvidence.candidateRunId })}</Tag>
          {currentProposal.simulationEvidence.baselineRunId ? (
            <Tag minimal title={i18n.t("gotham.baselineSimulationRun")}>{i18n.t("gotham.baselineRun", { id: currentProposal.simulationEvidence.baselineRunId })}</Tag>
          ) : null}
        </div>
      ) : null}
      {currentProposal.evidencePreview.length ? (
        <small>{i18n.t("gotham.proposalEvidence", { count: currentProposal.evidencePreview.length })}</small>
      ) : null}
      {shadowState !== "not_applicable" ? (
        <div className="gotham-decisions__shadow">
          {shadowState === "recorded" && shadowExecution ? (
            <Callout compact icon="eye-open" intent="success" title={i18n.t("gotham.proposalShadowCompleted")}>
              <div className="gotham-decisions__tags">
                <Tag minimal>{shadowExecution.shadowExecutionId}</Tag>
                <Tag minimal>{i18n.t("gotham.proposalShadowExpectedChanges", { count: shadowExecution.expectedChanges.length })}</Tag>
                {outcomeState === "awaiting_observation" ? (
                  <Tag intent="warning" minimal>{i18n.t("gotham.proposalShadowOutcomeNotObserved")}</Tag>
                ) : null}
                {outcomeState === "observed" ? (
                  <Tag intent="primary" minimal>{i18n.t("gotham.proposalOutcomeObserved", { count: outcomeProposal.outcomeObservations?.length ?? 0 })}</Tag>
                ) : null}
                {outcomeState === "reviewed" ? (
                  <Tag intent="success" minimal>{i18n.t("gotham.proposalDecisionReviewed", { count: outcomeProposal.decisionReviews?.length ?? 0 })}</Tag>
                ) : null}
              </div>
              <small>{i18n.t("gotham.proposalShadowNoExternalWrite")}</small>
              {outcomeState === "awaiting_observation" ? <small>{i18n.t("gotham.proposalOutcomeAuthoritativeOnly")}</small> : null}
              <GothamOutcomeWorkflow
                application={application}
                lifecycleReadiness={lifecycleReadiness}
                onUpdated={(updated) => {
                  setOutcomeProposal(updated);
                  onShadowCompleted();
                }}
                proposal={{ ...outcomeProposal, shadowExecution }}
              />
            </Callout>
          ) : shadowState === "ready" && lifecycleReadiness?.stages.shadowExecution.status === "blocked" ? (
            <Callout compact icon="lock" intent="warning" title={i18n.t("gotham.proposalShadowUnavailable")}>
              {lifecycleReadiness.stages.shadowExecution.checks
                .filter((check) => check.status === "blocked")
                .map((check) => check.message)
                .join(" ")}
            </Callout>
          ) : shadowState === "ready" ? (
            <Callout compact icon="eye-open" intent="primary" title={i18n.t("gotham.proposalShadowReady")}>
              <p>{i18n.t("gotham.proposalShadowReadyDescription")}</p>
              <Button
                disabled={shadowPending || lifecycleLoading || lifecycleReadiness?.stages.shadowExecution.canAct !== true}
                icon="eye-open"
                intent="primary"
                loading={shadowPending}
                onClick={() => { void createShadowExecution(); }}
                small
                text={i18n.t("gotham.proposalShadowCreate")}
              />
            </Callout>
          ) : shadowState === "awaiting_approval" ? (
            <Callout compact icon="lock" intent="warning" title={i18n.t("gotham.proposalShadowAwaitingApproval")}>
              {i18n.t("gotham.proposalShadowAwaitingApprovalDescription")}
            </Callout>
          ) : (
            <Callout compact icon="disable" intent="none" title={i18n.t("gotham.proposalShadowUnavailable")}>
              {i18n.t("gotham.proposalShadowUnavailableDescription")}
            </Callout>
          )}
          {lifecycleError ? <Callout compact intent="danger">{lifecycleError}</Callout> : null}
          {shadowError ? <Callout compact intent="danger">{shadowError}</Callout> : null}
        </div>
      ) : null}
    </Card>
  );
}

export function proposalShadowState(
  proposal: Pick<WriteProposalRecord, "simulationEvidence" | "shadowExecution" | "status">
): "not_applicable" | "awaiting_approval" | "ready" | "recorded" | "unavailable" {
  if (!proposal.simulationEvidence) return "not_applicable";
  if (proposal.shadowExecution) return "recorded";
  if (proposal.status === "approved") return "ready";
  if (proposal.status === "draft") return "awaiting_approval";
  return "unavailable";
}

export function proposalOutcomeState(
  proposal: Pick<WriteProposalRecord, "shadowExecution" | "outcomeObservations" | "decisionReviews">
): "not_available" | "awaiting_observation" | "observed" | "reviewed" {
  if (!proposal.shadowExecution) return "not_available";
  if (proposal.decisionReviews?.length) return "reviewed";
  if (proposal.outcomeObservations?.length) return "observed";
  return "awaiting_observation";
}

export function proposalPrimaryObjectFocus(
  proposal: Pick<WriteProposalRecord, "actionTypeId" | "executionTarget" | "operation" | "parameters">,
  actions: readonly PlatformOperationalApplicationDecisionAction[],
  sources: readonly PlatformOperationalApplicationSituationSource[]
): PlatformOperationalApplicationSituationItem | undefined {
  const actionIdentity = proposal.actionTypeId ?? proposal.operation;
  const action = actions.find((candidate) => candidate.actionTypeId === actionIdentity)?.definition;
  if (!action || !proposal.parameters) return undefined;
  const targetObjectSetId = proposal.executionTarget?.kind === "saved_object_set"
    ? proposal.executionTarget.savedObjectSetId
    : undefined;
  const scopedSources = targetObjectSetId
    ? sources.filter((source) => source.objectSetId === targetObjectSetId)
    : sources;
  if (targetObjectSetId && !scopedSources.length) return undefined;
  const items = scopedSources.flatMap((source) => source.items);
  for (const parameter of action.parameters) {
    if (parameter.type !== "object_ref" || !parameter.objectType) continue;
    const objectId = proposal.parameters[parameter.id];
    if (typeof objectId !== "string" || !objectId.trim()) continue;
    const matches = items.filter((item) => (
      item.record.objectTypeId === parameter.objectType
      && item.record.objectId === objectId.trim()
    ));
    const identities = new Set(matches.map((item) => `${item.record.objectTypeId}\0${item.record.objectId}`));
    if (identities.size === 1) return matches[0];
  }
  return undefined;
}

function DecisionSource({
  source,
  onFocusObject
}: {
  source: PlatformOperationalApplicationSituationSource;
  onFocusObject: (item: PlatformOperationalApplicationSituationItem) => void;
}) {
  const i18n = useI18n();
  return (
    <Card className="gotham-decisions__card" compact>
      <div className="gotham-decisions__card-heading">
        <div><strong>{source.label}</strong><small>{source.objectTypeId ?? source.objectSetId}</small></div>
        <Tag intent={source.operationalRole === "decision" ? "success" : "warning"} minimal>
          {i18n.t(`gotham.operationalRole.${source.operationalRole}`)}
        </Tag>
      </div>
      {source.diagnostic ? <Callout compact intent="warning">{source.diagnostic}</Callout> : null}
      <div className="gotham-decisions__source-items">
        {source.items.map((item) => (
          <Button
            alignText="left"
            fill
            icon={source.operationalRole === "decision" ? "endorsed" : "document"}
            key={`${item.record.objectTypeId}:${item.record.objectId}`}
            minimal
            onClick={() => onFocusObject(item)}
            rightIcon="arrow-right"
            text={item.title}
          />
        ))}
        {!source.items.length ? <DecisionEmpty text={i18n.t("gotham.decisionsSourceEmpty")} /> : null}
      </div>
    </Card>
  );
}

function DecisionEmpty({ text }: { text: string }) {
  return <span className="gotham-decisions__empty">{text}</span>;
}

function decisionStateIntent(state: PlatformOperationalApplicationDecisionsResponse["state"]) {
  return state === "ready" ? "success" as const : state === "blocked" ? "danger" as const : "warning" as const;
}

function proposalStatusIntent(status: WriteProposalRecord["status"]) {
  if (status === "approved" || status === "executed") return "success" as const;
  if (status === "failed" || status === "rejected") return "danger" as const;
  if (status === "withdrawn" || status === "reverted") return "none" as const;
  return "warning" as const;
}

const ACTIVE_PROPOSAL_PRIORITY: Partial<Record<WriteProposalRecord["status"], number>> = {
  failed: 0,
  draft: 1,
  approved: 2
};

const PROPOSAL_RISK_PRIORITY: Record<string, number> = {
  high: 0,
  medium: 1,
  low: 2
};

export function partitionDecisionProposals(proposals: readonly WriteProposalRecord[]): {
  active: WriteProposalRecord[];
  terminal: WriteProposalRecord[];
} {
  const active = proposals.filter((proposal) => proposal.status in ACTIVE_PROPOSAL_PRIORITY);
  const terminal = proposals.filter((proposal) => !(proposal.status in ACTIVE_PROPOSAL_PRIORITY));
  active.sort((left, right) => (
    (ACTIVE_PROPOSAL_PRIORITY[left.status] ?? Number.MAX_SAFE_INTEGER)
    - (ACTIVE_PROPOSAL_PRIORITY[right.status] ?? Number.MAX_SAFE_INTEGER)
    || (PROPOSAL_RISK_PRIORITY[left.riskLevel] ?? Number.MAX_SAFE_INTEGER)
    - (PROPOSAL_RISK_PRIORITY[right.riskLevel] ?? Number.MAX_SAFE_INTEGER)
    || right.createdAt.localeCompare(left.createdAt)
  ));
  terminal.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  return { active, terminal };
}

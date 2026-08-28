import { Button, Icon, Tag } from "@blueprintjs/core";
import type { OntologyWorkingState, OntologyWorkingStateResourceRef } from "#shared/ontology";
import type { I18nApi } from "../../../i18n";
import "./ObjectProposalGovernance.css";

export function objectProposalWorkingStates({
  objectTypeId,
  projectId,
  workingStates
}: {
  objectTypeId: string;
  projectId: string | null;
  workingStates: OntologyWorkingState[];
}): OntologyWorkingState[] {
  return workingStates
    .filter((workingState) => workingState.phase !== "published" && workingState.phase !== "rejected")
    .filter((workingState) => workingState.affectedResources.some((resource) =>
      matchesObjectResource(resource, objectTypeId, projectId, workingState.projectId)
    ))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

export function ObjectProposalGovernance({
  i18n,
  objectTypeId,
  projectId,
  workingStates,
  onOpenReviewDraft
}: {
  i18n: I18nApi;
  objectTypeId: string;
  projectId: string | null;
  workingStates: OntologyWorkingState[];
  onOpenReviewDraft: (draftId: string) => void;
}) {
  const proposals = objectProposalWorkingStates({ objectTypeId, projectId, workingStates });
  if (!proposals.length) return null;

  return (
    <section className="object-proposal-governance">
      <header className="object-proposal-governance__header">
        <Icon icon="git-branch" size={16} />
        <span>
          <strong>{i18n.t("detail.governancePipeline")}</strong>
          <small>{i18n.t("detail.objectProposalGovernanceDescription")}</small>
        </span>
        <Tag minimal>{proposals.length}</Tag>
      </header>
      <div className="object-proposal-governance__list">
        {proposals.map((workingState) => {
          const policies = workingState.protectionPolicies.filter((policy) =>
            matchesObjectResource(policy.resource, objectTypeId, projectId, workingState.projectId)
          );
          const requiredApprovals = Math.max(0, ...policies.map((policy) => policy.requiredApprovals));
          const distinctApproverRequired = policies.some((policy) => policy.requireDistinctApprover);
          const approvedReviewers = new Set(workingState.resourceReviews
            .filter((review) => review.decision === "approved")
            .filter((review) => matchesObjectResource(review.resource, objectTypeId, projectId, workingState.projectId))
            .filter((review) => !distinctApproverRequired || review.reviewer !== workingState.createdBy || review.administrativeOverride)
            .map((review) => review.reviewer));
          return (
            <article className="object-proposal-governance__proposal" key={workingState.workingStateId}>
              <div className="object-proposal-governance__main">
                <div className="object-proposal-governance__heading">
                  <strong>{workingState.title}</strong>
                  <small><code>{workingState.workingVersion}</code></small>
                </div>
                <Tag intent={workingState.mergeChecks.ready ? "success" : "warning"} minimal>
                  {i18n.t(workingState.mergeChecks.ready ? "reviewChanges.mergeReady" : "reviewChanges.mergeBlocked")}
                </Tag>
                <div className="object-proposal-governance__facts">
                  <span>{i18n.t("ontology.unsaved.author")}: <code>{workingState.createdBy}</code></span>
                  <span>{i18n.t("reviewChanges.approvalProgress", {
                    approved: approvedReviewers.size,
                    required: requiredApprovals
                  })}</span>
                  {distinctApproverRequired ? <span>{i18n.t("detail.distinctApproverRequired")}</span> : null}
                </div>
              </div>
              <div className="object-proposal-governance__checks">
                <GovernanceCheck label={i18n.t("table.validation")} status={workingState.mergeChecks.validation} i18n={i18n} />
                <GovernanceCheck label={i18n.t("reviewChanges.conflicts")} status={workingState.mergeChecks.conflicts} i18n={i18n} />
                <GovernanceCheck label={i18n.t("reviewChanges.schemaMigrations")} status={workingState.mergeChecks.schemaMigrations} i18n={i18n} />
                <GovernanceCheck label={i18n.t("table.approval")} status={workingState.mergeChecks.approvals} i18n={i18n} />
              </div>
              <Button className="object-proposal-governance__open" icon="changes" minimal small text={i18n.t("reviewChanges.openChange")} onClick={() => onOpenReviewDraft(workingState.workingStateId)} />
            </article>
          );
        })}
      </div>
    </section>
  );
}

function GovernanceCheck({
  i18n,
  label,
  status
}: {
  i18n: I18nApi;
  label: string;
  status: "passed" | "failed" | "pending";
}) {
  return <Tag intent={status === "passed" ? "success" : status === "failed" ? "danger" : "warning"} minimal>{label}: {i18n.status(status)}</Tag>;
}

function matchesObjectResource(
  resource: OntologyWorkingStateResourceRef,
  objectTypeId: string,
  projectId: string | null,
  workingStateProjectId?: string
): boolean {
  if (resource.kind !== "object_type" || resource.id !== objectTypeId) return false;
  if (!projectId) return true;
  if (resource.projectId && resource.projectId !== projectId) return false;
  return !workingStateProjectId || workingStateProjectId === projectId;
}

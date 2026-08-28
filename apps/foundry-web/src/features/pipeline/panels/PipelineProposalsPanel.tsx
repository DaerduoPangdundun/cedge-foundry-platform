import { Button, ButtonGroup, Icon, Tag } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type { PipelineProposalRecord, PipelineProposalStatus } from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import "./PipelineProposalsPanel.css";

export function PipelineProposalsPanel({
  approvalRequired,
  i18n,
  mutating,
  proposals,
  protectedBranchNames,
  onApprove,
  onClose,
  onMerge
}: {
  approvalRequired: boolean;
  i18n: I18nApi;
  mutating: boolean;
  proposals: PipelineProposalRecord[];
  protectedBranchNames: string[];
  onApprove: (proposalId: string) => Promise<boolean>;
  onClose: (proposalId: string) => Promise<boolean>;
  onMerge: (proposalId: string) => Promise<boolean>;
}) {
  const [filter, setFilter] = useState<PipelineProposalStatus>("open");
  const filtered = useMemo(
    () => proposals.filter((proposal) => proposal.status === filter),
    [filter, proposals]
  );

  return (
    <div className="pipeline-proposals">
      <header className="pipeline-proposals__header">
        <div>
          <h2>{i18n.t("pipeline.tab.proposals")}</h2>
          <p>{i18n.t("pipeline.proposal.listDescription")}</p>
        </div>
        <ButtonGroup>
          {(["open", "merged", "closed"] as const).map((status) => (
            <Button
              active={filter === status}
              key={status}
              onClick={() => setFilter(status)}
              small
            >
              {i18n.t(`pipeline.proposal.status.${status}`)}
            </Button>
          ))}
        </ButtonGroup>
      </header>
      <div className="pipeline-proposals__list">
        {filtered.map((proposal) => {
          const requiresApproval = approvalRequired && protectedBranchNames.includes(proposal.targetBranch);
          const approvalSatisfied = !requiresApproval || proposal.approvals.length > 0;
          return (
          <article key={proposal.proposalId}>
            <div className="pipeline-proposals__icon">
              <Icon icon={proposal.status === "merged" ? "git-merge" : "git-pull"} />
            </div>
            <div className="pipeline-proposals__content">
              <div className="pipeline-proposals__title">
                <strong>{proposal.title}</strong>
                <Tag minimal>{i18n.t(`pipeline.proposal.status.${proposal.status}`)}</Tag>
                {requiresApproval ? (
                  <Tag intent={approvalSatisfied ? "success" : "warning"} minimal>
                    {approvalSatisfied
                      ? i18n.t("pipeline.proposal.approved", { count: proposal.approvals.length })
                      : i18n.t("pipeline.proposal.approvalRequired")}
                  </Tag>
                ) : null}
              </div>
              {proposal.description ? <p>{proposal.description}</p> : null}
              <small>
                {proposal.sourceBranch} → {proposal.targetBranch}
                {" · "}
                {proposal.createdBy}
                {" · "}
                {new Intl.DateTimeFormat(i18n.locale, {
                  dateStyle: "medium",
                  timeStyle: "short"
                }).format(new Date(proposal.createdAt))}
              </small>
            </div>
            {proposal.status === "open" ? (
              <div className="pipeline-proposals__actions">
                {requiresApproval && !approvalSatisfied ? (
                  <Button
                    disabled={mutating}
                    icon="endorsed"
                    onClick={() => void onApprove(proposal.proposalId)}
                    small
                  >
                    {i18n.t("pipeline.proposal.approve")}
                  </Button>
                ) : null}
                <Button
                  disabled={mutating || !approvalSatisfied}
                  intent="primary"
                  onClick={() => void onMerge(proposal.proposalId)}
                  small
                >
                  {i18n.t("pipeline.proposal.merge")}
                </Button>
                <Button
                  disabled={mutating}
                  minimal
                  onClick={() => void onClose(proposal.proposalId)}
                  small
                >
                  {i18n.t("pipeline.proposal.close")}
                </Button>
              </div>
            ) : null}
          </article>
        );})}
        {!filtered.length ? (
          <div className="pipeline-proposals__empty">
            <Icon icon="git-pull" size={28} />
            <strong>{i18n.t("pipeline.proposal.emptyTitle")}</strong>
            <span>{i18n.t("pipeline.proposal.emptyDescription")}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

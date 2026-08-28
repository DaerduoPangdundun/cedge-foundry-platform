import { Button, Callout, Icon, Tag } from "@blueprintjs/core";
import { lazy, Suspense, useMemo, useState } from "react";
import { EmptyState } from "../../../../components/common";
import { useI18n } from "../../../../i18n/context";
import type {
  CodeMergeMode,
  FileExplorerRecord,
  FoundryCodeBranch,
  FoundryCodeChangeSummary,
  FoundryCodeCheck,
  FoundryCodeProposal,
  FoundryCodeRepo,
  Selection
} from "../../../../shared/types";
import { checkIntent, formatTime } from "../../domain/codeUtils";

const LazyCodePullRequestDetail = lazy(async () => {
  const module = await import("./CodePullRequestDetail");
  return { default: module.CodePullRequestDetail };
});

export type CodePullRequestsPageProps = {
  branches: FoundryCodeBranch[];
  changes: FoundryCodeChangeSummary | null;
  checks: FoundryCodeCheck[];
  currentBranch: FoundryCodeBranch | undefined;
  defaultPortfolio: string;
  proposals: FoundryCodeProposal[];
  repoName: string;
  repoId: string;
  projectContext: FileExplorerRecord | null;
  onCreatePullRequest: () => void;
  onComment?: (
    proposalId: string,
    body: string,
    location?: { path: string; line: number; side: "old" | "new" }
  ) => Promise<boolean>;
  onMerge?: (proposalId: string, mode: CodeMergeMode) => Promise<boolean>;
  onReview?: (proposalId: string, state: "approved" | "rejected", body?: string) => Promise<boolean>;
  onSelect: (selection: Selection) => void;
  repoSettings?: FoundryCodeRepo["settings"];
};

export function CodePullRequestsPage({
  branches,
  changes,
  checks,
  currentBranch,
  defaultPortfolio,
  proposals,
  repoName,
  repoId,
  projectContext,
  onCreatePullRequest,
  onComment,
  onMerge,
  onReview,
  repoSettings,
  onSelect
}: CodePullRequestsPageProps) {
  const i18n = useI18n();
  const [filter, setFilter] = useState<"open" | "closed">("open");
  const [query, setQuery] = useState("");
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);
  const failedChecks = checks.filter((check) => check.status === "failed").length;
  const canPropose = Boolean(currentBranch && !currentBranch.protected && changes?.dirty);
  const defaultBranch = branches.find((branch) => branch.protected)?.name ?? branches[0]?.name ?? "master";
  const filteredProposals = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase(i18n.locale);
    return proposals.filter((proposal) => {
      const isOpen = proposal.status === "open" || proposal.status === "blocked";
      if ((filter === "open") !== isOpen) return false;
      if (!normalizedQuery) return true;
      return [proposal.title, proposal.description, proposal.createdBy, proposal.branch, proposal.proposalId]
        .some((value) => value.toLocaleLowerCase(i18n.locale).includes(normalizedQuery));
    });
  }, [filter, i18n.locale, proposals, query]);
  const openCount = proposals.filter((proposal) => proposal.status === "open" || proposal.status === "blocked").length;
  const selectedProposal = proposals.find((proposal) => proposal.proposalId === selectedProposalId) ?? null;

  return (
    <div className="code-tab-page code-pull-requests-page">
      <div className="code-tab-page-heading">
        <div>
          <h2>{i18n.t("code.tab.pullRequests")}</h2>
          <p>{i18n.t("code.pullRequests.description")}</p>
        </div>
        <Button
          disabled={!canPropose}
          icon="git-pull"
          intent="primary"
          onClick={onCreatePullRequest}
        >
          {i18n.t("code.pullRequests.create")}
        </Button>
      </div>

      {!currentBranch || currentBranch.protected ? (
        <Callout intent="warning" title={i18n.t("code.pullRequests.sandboxRequired")}>
          {i18n.t("code.pullRequests.sandboxRequiredDescription")}
        </Callout>
      ) : !changes?.dirty ? (
        <Callout title={i18n.t("code.pullRequests.noChanges")}>
          {i18n.t("code.pullRequests.noChangesDescription")}
        </Callout>
      ) : null}

      <div className="code-pull-request-toolbar">
        <div className="code-pull-request-filters" role="group" aria-label={i18n.t("code.pullRequests.filterAria")}>
          <button className={filter === "open" ? "active" : ""} onClick={() => setFilter("open")} type="button">
            {i18n.t("code.pullRequests.open")} <span>{openCount}</span>
          </button>
          <button className={filter === "closed" ? "active" : ""} onClick={() => setFilter("closed")} type="button">
            {i18n.t("code.pullRequests.closed")} <span>{proposals.length - openCount}</span>
          </button>
        </div>
        <label className="code-pull-request-search">
          <Icon icon="search" />
          <input
            aria-label={i18n.t("code.pullRequests.search")}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={i18n.t("code.pullRequests.searchPlaceholder")}
            type="search"
            value={query}
          />
        </label>
      </div>

      {selectedProposal ? (
        <Suspense fallback={<div className="code-pull-request-detail-loading" role="status">Loading pull request…</div>}>
          <LazyCodePullRequestDetail
            proposal={selectedProposal}
            defaultPortfolio={defaultPortfolio}
            projectContext={projectContext}
            repoId={repoId}
            repoSettings={repoSettings}
            onBack={() => setSelectedProposalId(null)}
            onComment={onComment}
            onMerge={onMerge}
            onReview={onReview}
          />
        </Suspense>
      ) : filteredProposals.length ? (
        <div className="code-pull-request-list">
          {filteredProposals.map((proposal) => (
            <button
              className="code-pull-request-card"
              key={proposal.proposalId}
              onClick={() => {
                setSelectedProposalId(proposal.proposalId);
                onSelect({ type: "foundryCodeProposal", id: proposal.proposalId, payload: proposal });
              }}
              type="button"
            >
              <span className="code-pull-request-card__title">
                <Icon icon="git-pull" />
                <span>
                  <strong>{proposal.title}</strong>
                  <small>{proposal.description}</small>
                </span>
                <Tag intent={proposal.status === "blocked" ? "danger" : "primary"} minimal>
                  {proposal.status}
                </Tag>
              </span>
              <span className="code-pull-request-card__metadata">
                <span>#{proposal.proposalId.slice(0, 8)}</span>
                <span>{proposal.branch} → {proposal.targetBranch || defaultBranch}</span>
                <span>{proposal.createdBy}</span>
                <span>{formatTime(i18n.locale, proposal.createdAt)}</span>
                <span>{i18n.t("code.pullRequests.changedFiles", { count: proposal.changeSummary.summary.changedFiles })}</span>
              </span>
              <span className="code-pull-request-card__checks">
                {proposal.checks.map((check) => (
                  <Tag intent={checkIntent(check.status)} key={check.checkId} minimal>
                    {check.name}: {check.status}
                  </Tag>
                ))}
              </span>
            </button>
          ))}
        </div>
      ) : !proposals.length ? (
        <EmptyState
          title={i18n.t("code.pullRequests.emptyTitle")}
          description={i18n.t("code.pullRequests.emptyDescription", { repository: repoName })}
        />
      ) : (
        <EmptyState
          title={i18n.t("code.pullRequests.noMatches")}
          description={i18n.t("code.pullRequests.noMatchesDescription")}
        />
      )}

      {failedChecks ? (
        <Callout intent="danger">
          {i18n.t("code.pullRequests.failedChecks", { count: failedChecks })}
        </Callout>
      ) : null}
    </div>
  );
}

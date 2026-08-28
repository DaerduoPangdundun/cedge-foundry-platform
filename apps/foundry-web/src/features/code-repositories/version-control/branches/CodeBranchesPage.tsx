import { Alert, Button, HTMLTable, Icon, Tag } from "@blueprintjs/core";
import { lazy, Suspense, useState } from "react";
import type { I18nApi } from "../../../../i18n";
import type {
  FoundryCodeBranch,
  FoundryCodeBranchComparison,
  FoundryCodeCheck,
  FoundryCodeProposal,
  FoundryCodeRepo,
  FileExplorerRecord,
  Selection
} from "../../../../shared/types";
import { formatTime } from "../../domain/codeUtils";

const LazyCodeBranchTagsSection = lazy(() =>
  import("./CodeBranchTagsSection").then((module) => ({ default: module.CodeBranchTagsSection }))
);

export type CodeBranchesPageProps = {
  branchCompareBase: string;
  branchCompareHead: string;
  branchComparison: FoundryCodeBranchComparison | null;
  branches: FoundryCodeBranch[];
  checks: FoundryCodeCheck[];
  comparingBranch: boolean;
  creatingBranch: boolean;
  deletingBranch: string;
  currentBranch?: FoundryCodeBranch;
  defaultPortfolio: string;
  i18n: I18nApi;
  mergeMessage: string;
  mergingBranch: boolean;
  newBranchName: string;
  repo: FoundryCodeRepo | null;
  repoId: string;
  proposals: FoundryCodeProposal[];
  projectContext: FileExplorerRecord | null;
  workingTreeDirty: boolean;
  onBranchCompareBaseChange: (value: string) => void;
  onBranchCompareHeadChange: (value: string) => void;
  onCompareBranches: (base?: string, head?: string) => void;
  onCreateBranch: (checkout: boolean) => Promise<boolean>;
  onCreatePullRequest: (sourceBranch: string, targetBranch: string) => Promise<boolean>;
  onDeleteBranch: (branchName: string) => Promise<boolean>;
  onDiffPathChange: (path: string) => void;
  onMergeBranch: (dryRun: boolean) => void;
  onMergeMessageChange: (value: string) => void;
  onNewBranchNameChange: (value: string) => void;
  onRefresh: () => void;
  onOpenPullRequest: (proposal: FoundryCodeProposal) => void;
  onSelect: (selection: Selection) => void;
  onViewCode: (branchName: string) => void;
};

export function CodeBranchesPage({
  branchCompareBase,
  branchCompareHead,
  branchComparison,
  branches,
  checks,
  comparingBranch,
  creatingBranch,
  deletingBranch,
  currentBranch,
  defaultPortfolio,
  i18n,
  mergeMessage,
  mergingBranch,
  newBranchName,
  repo,
  repoId,
  proposals,
  projectContext,
  workingTreeDirty,
  onBranchCompareBaseChange,
  onBranchCompareHeadChange,
  onCompareBranches,
  onCreateBranch,
  onCreatePullRequest,
  onDeleteBranch,
  onDiffPathChange,
  onMergeBranch,
  onMergeMessageChange,
  onNewBranchNameChange,
  onRefresh,
  onOpenPullRequest,
  onSelect,
  onViewCode
}: CodeBranchesPageProps) {
  const [createPanelOpen, setCreatePanelOpen] = useState(false);
  const [pendingDeleteBranch, setPendingDeleteBranch] = useState("");
  const [proposingBranch, setProposingBranch] = useState("");
  const [targetByBranch, setTargetByBranch] = useState<Record<string, string>>({});

  async function createBranch(checkout: boolean) {
    if (await onCreateBranch(checkout)) setCreatePanelOpen(false);
  }

  function targetBranchFor(sourceBranch: string): string {
    const configured = targetByBranch[sourceBranch];
    if (configured && configured !== sourceBranch) return configured;
    const defaultBranch = repo?.settings?.defaultBranch;
    if (defaultBranch && defaultBranch !== sourceBranch && branches.some((branch) => branch.name === defaultBranch)) {
      return defaultBranch;
    }
    return branches.find((branch) => branch.name !== sourceBranch)?.name ?? "";
  }

  async function createPullRequest(sourceBranch: string) {
    const targetBranch = targetBranchFor(sourceBranch);
    if (!targetBranch) return;
    setProposingBranch(sourceBranch);
    try {
      await onCreatePullRequest(sourceBranch, targetBranch);
    } finally {
      setProposingBranch("");
    }
  }

  function proposalForBranch(branchName: string): FoundryCodeProposal | undefined {
    return proposals.find((proposal) => (
      proposal.branch === branchName
      && (proposal.status === "open" || proposal.status === "blocked")
    )) ?? proposals.find((proposal) => proposal.branch === branchName);
  }

  function checksForBranch(branch: FoundryCodeBranch, proposal?: FoundryCodeProposal): FoundryCodeCheck[] {
    if (proposal?.checks.length) return proposal.checks;
    return branch.current ? checks : [];
  }

  async function deleteBranch() {
    if (!pendingDeleteBranch) return;
    if (await onDeleteBranch(pendingDeleteBranch)) setPendingDeleteBranch("");
  }

  return (
    <div className="code-tab-page">
      <div className="code-tab-page-heading">
        <div>
          <h2>{i18n.t("code.tab.branches")}</h2>
          <p>{i18n.t("code.branches.count", { count: branches.length, repo: repo?.name ?? repoId })}</p>
        </div>
        <div className="code-branch-heading-actions">
          <Button icon="refresh" minimal onClick={onRefresh}>{i18n.t("code.branches.refresh")}</Button>
          <Button icon="git-new-branch" intent="primary" onClick={() => setCreatePanelOpen(true)}>
            {i18n.t("code.branches.newBranch")}
          </Button>
        </div>
      </div>
      {createPanelOpen ? <div className="code-branch-create-panel">
        <label>
          <span>{i18n.t("code.branches.newBranch")}</span>
          <input
            aria-label={i18n.t("code.branches.newBranchName")}
            placeholder="feature/runtime-change"
            type="text"
            value={newBranchName}
            onChange={(event) => onNewBranchNameChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void createBranch(true);
            }}
          />
        </label>
        <div className="code-branch-actions">
          <Button disabled={!newBranchName.trim()} icon="git-branch" loading={creatingBranch} onClick={() => void createBranch(true)}>
            {i18n.t("code.branches.createAndCheckout")}
          </Button>
          <Button disabled={!newBranchName.trim()} minimal loading={creatingBranch} onClick={() => void createBranch(false)}>
            {i18n.t("code.branches.createOnly")}
          </Button>
          <Button disabled={creatingBranch} minimal onClick={() => setCreatePanelOpen(false)}>
            {i18n.t("common.cancel")}
          </Button>
        </div>
      </div> : null}
      <div className="code-branch-compare-panel">
        <div className="code-branch-compare-controls">
          <label>
            <span>{i18n.t("code.branches.base")}</span>
            <select value={branchCompareBase} onChange={(event) => onBranchCompareBaseChange(event.currentTarget.value)}>
              {branches.map((branch) => <option key={branch.name} value={branch.name}>{branch.name}</option>)}
            </select>
          </label>
          <label>
            <span>{i18n.t("code.branches.head")}</span>
            <select value={branchCompareHead} onChange={(event) => onBranchCompareHeadChange(event.currentTarget.value)}>
              {branches.map((branch) => <option key={branch.name} value={branch.name}>{branch.name}</option>)}
            </select>
          </label>
          <Button disabled={!branchCompareBase || !branchCompareHead || branchCompareBase === branchCompareHead} icon="changes" loading={comparingBranch} onClick={() => onCompareBranches()}>
            {i18n.t("code.branches.compare")}
          </Button>
        </div>
        <div className="code-merge-controls">
          <input
            aria-label={i18n.t("code.branches.mergeMessage")}
            placeholder={branchComparison ? i18n.t("code.branches.mergePlaceholder", { head: branchComparison.head, base: branchComparison.base }) : i18n.t("code.branches.mergeMessage")}
            type="text"
            value={mergeMessage}
            onChange={(event) => onMergeMessageChange(event.currentTarget.value)}
          />
          <Button disabled={!branchComparison || workingTreeDirty} minimal loading={mergingBranch} onClick={() => onMergeBranch(true)}>
            {i18n.t("code.branches.validateMerge")}
          </Button>
          <Button disabled={!branchComparison || workingTreeDirty} intent="primary" loading={mergingBranch} onClick={() => onMergeBranch(false)}>
            {i18n.t("code.branches.merge")}
          </Button>
        </div>
        {branchComparison ? (
          <div className="code-branch-comparison">
            <div className="code-branch-comparison-summary">
              <Tag minimal icon="git-branch">{i18n.t("code.branches.into", { head: branchComparison.head, base: branchComparison.base })}</Tag>
              <Tag minimal>{i18n.t("code.branches.ahead", { count: branchComparison.ahead })}</Tag>
              <Tag minimal>{i18n.t("code.branches.behind", { count: branchComparison.behind })}</Tag>
              <Tag minimal>{i18n.t("code.branches.files", { count: branchComparison.files.length })}</Tag>
              <Tag minimal>{i18n.t("code.branches.commits", { count: branchComparison.commits.length })}</Tag>
              {branchComparison.diffTruncated ? <Tag minimal intent="warning">{i18n.t("code.branches.diffTruncated")}</Tag> : null}
            </div>
            <div className="code-branch-comparison-grid">
              <section>
                <h3>{i18n.t("code.branches.changedFiles")}</h3>
                {(branchComparison.files.length ? branchComparison.files : []).map((file) => (
                  <button key={file.path} onClick={() => onDiffPathChange(`${branchComparison.base}...${branchComparison.head}`)} type="button">
                    <Icon icon="document" />
                    <span>{file.path}</span>
                    <Tag minimal>{file.status}</Tag>
                  </button>
                ))}
                {!branchComparison.files.length ? <small>{i18n.t("code.branches.noFileChanges")}</small> : null}
              </section>
              <section>
                <h3>{i18n.t("code.branches.commits", { count: branchComparison.commits.length })}</h3>
                {(branchComparison.commits.length ? branchComparison.commits : []).map((commit) => (
                  <button key={commit.hash} onClick={() => onSelect({ type: "foundryCodeCommit", id: commit.hash, payload: commit })} type="button">
                    <strong>{commit.shortHash}</strong>
                    <span>{commit.message}</span>
                    <small>{formatTime(i18n.locale, commit.committedAt)}</small>
                  </button>
                ))}
                {!branchComparison.commits.length ? <small>{i18n.t("code.branches.noCommitsAhead", { branch: branchComparison.base })}</small> : null}
              </section>
            </div>
            <pre className="code-diff-viewer branch-diff">{branchComparison.diff || i18n.t("code.branches.noBranchDiff")}</pre>
          </div>
        ) : null}
      </div>
      <HTMLTable compact striped className="code-data-table">
        <thead>
          <tr>
            <th>{i18n.t("code.branch")}</th>
            <th>{i18n.t("code.checksRunner.status")}</th>
            <th>{i18n.t("code.tab.pullRequests")}</th>
            <th>{i18n.t("code.branches.lastCommit")}</th>
            <th>{i18n.t("code.branches.author")}</th>
            <th>{i18n.t("code.branches.aheadBehind")}</th>
            <th>{i18n.t("code.branches.actions")}</th>
          </tr>
        </thead>
        <tbody>
          {branches.map((branch) => {
            const branchProposal = proposalForBranch(branch.name);
            const branchChecks = checksForBranch(branch, branchProposal);
            const failed = branchChecks.some((check) => check.status === "failed");
            const warning = branchChecks.some((check) => check.status === "warning");
            const activeProposal = branchProposal?.status === "open" || branchProposal?.status === "blocked";
            const targetBranch = targetBranchFor(branch.name);
            return (
            <tr key={branch.name}>
              <td><Icon icon="git-branch" /> {branch.name}</td>
              <td>
                {branchChecks.length ? (
                  <Tag
                    icon={failed ? "error" : warning ? "warning-sign" : "tick-circle"}
                    intent={failed ? "danger" : warning ? "warning" : "success"}
                    minimal
                  >
                    {i18n.status(failed ? "failed" : warning ? "warning" : "passing")}
                  </Tag>
                ) : <span aria-label={i18n.t("code.branches.checksNotRun")}>—</span>}
              </td>
              <td>
                <div className="code-branch-pull-request">
                  {branchProposal ? (
                    <Button minimal small onClick={() => onOpenPullRequest(branchProposal)}>
                      {i18n.status(branchProposal.status)}
                    </Button>
                  ) : null}
                  {!activeProposal && targetBranch ? (
                    <>
                      <select
                        aria-label={i18n.t("code.branches.targetBranch")}
                        value={targetBranch}
                        onChange={(event) => setTargetByBranch((current) => ({
                          ...current,
                          [branch.name]: event.currentTarget.value
                        }))}
                      >
                        {branches
                          .filter((candidate) => candidate.name !== branch.name)
                          .map((candidate) => <option key={candidate.name} value={candidate.name}>{candidate.name}</option>)}
                      </select>
                      <Button
                        intent="primary"
                        loading={proposingBranch === branch.name}
                        minimal
                        small
                        onClick={() => void createPullRequest(branch.name)}
                      >
                        {i18n.t("code.proposeChanges")}
                      </Button>
                    </>
                  ) : null}
                </div>
              </td>
              <td>{formatTime(i18n.locale, branch.lastCommitAt)}</td>
              <td>{branch.lastCommitBy}</td>
              <td>{branch.ahead} / {branch.behind}</td>
              <td>
                <div className="code-table-actions">
                  {branch.current ? <Tag minimal intent="primary">{i18n.t("code.branches.current")}</Tag> : null}
                  {branch.protected ? <Tag minimal>{i18n.t("code.branches.protected")}</Tag> : null}
                  <Button
                    disabled={branch.current}
                    minimal
                    small
                    onClick={() => {
                      const base = currentBranch?.name ?? branchCompareBase;
                      onBranchCompareBaseChange(base);
                      onBranchCompareHeadChange(branch.name);
                      onCompareBranches(base, branch.name);
                    }}
                  >
                    {i18n.t("code.branches.compare")}
                  </Button>
                  <Button minimal small onClick={() => onViewCode(branch.name)}>
                    {i18n.t("code.branches.viewCode")}
                  </Button>
                  <Button
                    aria-label={i18n.t("code.branches.deleteBranch", { branch: branch.name })}
                    disabled={branch.current || branch.protected || branch.name === repo?.settings?.defaultBranch}
                    icon="trash"
                    intent="danger"
                    loading={deletingBranch === branch.name}
                    minimal
                    small
                    title={i18n.t("code.branches.deleteBranch", { branch: branch.name })}
                    onClick={() => setPendingDeleteBranch(branch.name)}
                  />
                </div>
              </td>
            </tr>
          )})}
        </tbody>
      </HTMLTable>
      <Suspense fallback={null}>
        <LazyCodeBranchTagsSection
          branches={branches}
          currentBranch={currentBranch}
          defaultPortfolio={defaultPortfolio}
          i18n={i18n}
          projectContext={projectContext}
          repoId={repoId}
        />
      </Suspense>
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        canEscapeKeyCancel
        canOutsideClickCancel
        confirmButtonText={i18n.t("code.branches.confirmDelete")}
        icon="trash"
        intent="danger"
        isOpen={Boolean(pendingDeleteBranch)}
        loading={Boolean(deletingBranch)}
        onCancel={() => setPendingDeleteBranch("")}
        onConfirm={() => void deleteBranch()}
      >
        <p>{i18n.t("code.branches.deleteWarning", { branch: pendingDeleteBranch })}</p>
      </Alert>
    </div>
  );
}

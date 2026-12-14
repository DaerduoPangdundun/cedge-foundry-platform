import type { CodeRepositoriesController } from "../controllers/core/useCodeRepositoriesController";
import { CodeRepositoryModeView } from "./CodeRepositoryModeView";

export function CodeRepositoryWorkspaceModeContent({
  controller
}: {
  controller: CodeRepositoriesController["workspace"]["modes"];
}) {
  const { active, branches, checks, pullRequests, settings, lineage, activity } = controller;

  // The controller scopes each model to a single mode. Only adapt the active page.
  return (
    <CodeRepositoryModeView
      mode={active.mode}
      branchesPageProps={() => ({
        ...branches,
        onBranchCompareBaseChange: branches.setBranchCompareBase,
        onBranchCompareHeadChange: branches.setBranchCompareHead,
        onCompareBranches: (base, head) => void branches.handleCompareBranches(base, head),
        onCreateBranch: branches.handleCreateBranch,
        onCreatePullRequest: (sourceBranch, targetBranch) => branches.handleProposeChanges({ sourceBranch, targetBranch }),
        onDeleteBranch: branches.handleDeleteBranch,
        onDiffPathChange: branches.setDiffPath,
        onMergeBranch: (dryRun) => void branches.handleMergeBranch(dryRun),
        onMergeMessageChange: branches.setMergeMessage,
        onNewBranchNameChange: branches.setNewBranchName,
        onRefresh: () => branches.repoId ? void branches.loadRepo(branches.repoId) : undefined,
        onOpenPullRequest: branches.handleOpenProposal,
        onViewCode: (branchName) => {
          void branches.handleBranchChange(branchName).then((checkedOut) => {
            if (checkedOut) branches.setMode("code");
          });
        }
      })}
      checksPageProps={() => ({
        ...checks,
        onBuild: () => void checks.handleBuild(),
        onPreview: () => void checks.handlePreview(),
        onBranchChange: (branchName) => void checks.handleBranchChange(branchName),
        onRunChecks: () => void checks.handleRunChecks(),
      })}
      pullRequestsPageProps={() => ({
        ...pullRequests,
        proposals: pullRequests.proposal
          ? [pullRequests.proposal, ...pullRequests.proposals.filter((item) => item.proposalId !== pullRequests.proposal?.proposalId)]
          : pullRequests.proposals,
        repoName: pullRequests.repo?.name ?? pullRequests.repoId,
        repoSettings: pullRequests.repo?.settings,
        onCreatePullRequest: () => void pullRequests.handleProposeChanges(),
        onComment: pullRequests.handleProposalComment,
        onMerge: pullRequests.handleProposalMerge,
        onReview: pullRequests.handleProposalReview,
      })}
      settingsPageProps={() => ({
        ...settings,
        onDeleteRepository: () => settings.repo
          ? settings.handleDeleteRepository(settings.repo)
          : Promise.resolve(false),
        onUpdateRepository: (name, description, repositorySettings) => settings.repo
          ? settings.handleUpdateRepository(settings.repo, name, description, repositorySettings)
          : Promise.resolve(false)
      })}
      lineagePageProps={() => ({
        ...lineage,
        onBuild: () => void lineage.handleBuild(),
        onOpenFile: (path) => void lineage.openFile(path)
      })}
      repositoryActivityPageProps={() => ({
        ...activity,
        activeFilePath: activity.activeFile?.path,
        commitDisabled: activity.commitDisabled || (activity.commitMessageRequired && !activity.commitMessage.trim()),
        proposal: activity.proposal ?? activity.proposals[0] ?? null,
        repoName: activity.repo?.name ?? activity.repoId,
        onCommit: () => void activity.handleCommit(),
        onCommitMessageChange: activity.setCommitMessage,
        onDeleteRepository: () => activity.repo
          ? activity.handleDeleteRepository(activity.repo)
          : Promise.resolve(false),
        onOpenFile: (path) => void activity.openFile(path),
        onSelectAllCommitPaths: activity.toggleAllCommitPaths,
        onSelectChangeFile: (file) => void activity.handleSelectChangeFile(file),
        onShowAllDiff: () => void activity.handleShowAllDiff(),
        onToggleCommitPath: activity.toggleCommitPath
      })}
    />
  );
}

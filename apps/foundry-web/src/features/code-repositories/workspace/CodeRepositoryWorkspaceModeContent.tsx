import type { CodeRepositoriesController } from "../controllers/core/useCodeRepositoriesController";
import { CodeRepositoryModeView } from "./CodeRepositoryModeView";

export function CodeRepositoryWorkspaceModeContent({
  controller
}: {
  controller: CodeRepositoriesController["workspace"]["modes"];
}) {
  const { active, branches, checks, pullRequests, settings, lineage, activity } = controller;

  return (
    <CodeRepositoryModeView
      mode={active.mode}
      branchesPageProps={{
        branchCompareBase: branches.branchCompareBase,
        branchCompareHead: branches.branchCompareHead,
        branchComparison: branches.branchComparison,
        branches: branches.branches,
        checks: branches.checks,
        comparingBranch: branches.comparingBranch,
        creatingBranch: branches.creatingBranch,
        deletingBranch: branches.deletingBranch,
        currentBranch: branches.currentBranch,
        defaultPortfolio: branches.defaultPortfolio,
        i18n: branches.i18n,
        mergeMessage: branches.mergeMessage,
        mergingBranch: branches.mergingBranch,
        newBranchName: branches.newBranchName,
        repo: branches.repo,
        repoId: branches.repoId,
        proposals: branches.proposals,
        projectContext: branches.projectContext,
        workingTreeDirty: branches.workingTreeDirty,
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
        onSelect: branches.onSelect,
        onViewCode: (branchName) => {
          void branches.handleBranchChange(branchName).then((checkedOut) => {
            if (checkedOut) branches.setMode("code");
          });
        }
      }}
      checksPageProps={{
        building: checks.building,
        branches: checks.branches,
        checks: checks.checks,
        currentBranch: checks.currentBranch,
        failedChecks: checks.failedChecks,
        warningChecks: checks.warningChecks,
        onBranchChange: (branchName) => void checks.handleBranchChange(branchName),
        onRunChecks: () => void checks.handleRunChecks(),
        onSelect: checks.onSelect
      }}
      pullRequestsPageProps={{
        branches: pullRequests.branches,
        changes: pullRequests.changes,
        checks: pullRequests.checks,
        currentBranch: pullRequests.currentBranch,
        defaultPortfolio: pullRequests.defaultPortfolio,
        proposals: pullRequests.proposal
          ? [pullRequests.proposal, ...pullRequests.proposals.filter((item) => item.proposalId !== pullRequests.proposal?.proposalId)]
          : pullRequests.proposals,
        repoName: pullRequests.repo?.name ?? pullRequests.repoId,
        repoId: pullRequests.repoId,
        projectContext: pullRequests.projectContext,
        repoSettings: pullRequests.repo?.settings,
        onCreatePullRequest: () => void pullRequests.handleProposeChanges(),
        onComment: pullRequests.handleProposalComment,
        onMerge: pullRequests.handleProposalMerge,
        onReview: pullRequests.handleProposalReview,
        onSelect: pullRequests.onSelect
      }}
      settingsPageProps={{
        branches: settings.branches,
        currentUserGroups: settings.currentUserGroups,
        currentUserId: settings.currentUserId,
        currentBranch: settings.currentBranch,
        deletingRepository: settings.deletingRepository,
        repo: settings.repo,
        repoId: settings.repoId,
        onDeleteRepository: () => settings.repo
          ? settings.handleDeleteRepository(settings.repo)
          : Promise.resolve(false),
        onUpdateRepository: (name, description, repositorySettings) => settings.repo
          ? settings.handleUpdateRepository(settings.repo, name, description, repositorySettings)
          : Promise.resolve(false)
      }}
      lineagePageProps={{
        building: lineage.building,
        lineage: lineage.lineage,
        onBuild: () => void lineage.handleBuild(),
        onOpenFile: (path) => void lineage.openFile(path)
      }}
      repositoryActivityPageProps={{
        activeBuild: activity.activeBuild,
        activeFilePath: activity.activeFile?.path,
        allChangeFilesSelected: activity.allChangeFilesSelected,
        changeFilePaths: activity.changeFilePaths,
        changes: activity.changes,
        commits: activity.commits,
        commitDisabled: activity.commitDisabled || (activity.commitMessageRequired && !activity.commitMessage.trim()),
        commitMessage: activity.commitMessage,
        committing: activity.committing,
        commitTargetPaths: activity.commitTargetPaths,
        diff: activity.diff,
        diffPath: activity.diffPath,
        dirtyBufferPaths: activity.dirtyBufferPaths,
        filteredBuilds: activity.filteredBuilds,
        i18n: activity.i18n,
        lineage: activity.lineage,
        outputDatasets: activity.outputDatasets,
        preview: activity.preview,
        proposal: activity.proposal ?? activity.proposals[0] ?? null,
        repoId: activity.repoId,
        repoName: activity.repo?.name ?? activity.repoId,
        deletingRepository: activity.deletingRepository,
        selectedChangeCount: activity.selectedChangeCount,
        selectedCommitPaths: activity.selectedCommitPaths,
        onCommit: () => void activity.handleCommit(),
        onCommitMessageChange: activity.setCommitMessage,
        onDeleteRepository: () => activity.repo
          ? activity.handleDeleteRepository(activity.repo)
          : Promise.resolve(false),
        onOpenFile: (path) => void activity.openFile(path),
        onPreview: (dataset) => void activity.handlePreview(dataset),
        onSelect: activity.onSelect,
        onSelectAllCommitPaths: activity.toggleAllCommitPaths,
        onSelectChangeFile: (file) => void activity.handleSelectChangeFile(file),
        onShowAllDiff: () => void activity.handleShowAllDiff(),
        onToggleCommitPath: activity.toggleCommitPath
      }}
    />
  );
}

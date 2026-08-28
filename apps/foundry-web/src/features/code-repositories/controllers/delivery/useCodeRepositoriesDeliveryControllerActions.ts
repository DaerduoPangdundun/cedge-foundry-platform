import type { SectionId } from "../../../../shared/types";
import { useCodeBranchActions } from "../versionControl/useCodeBranchActions";
import { useCodeBuildActions } from "./useCodeBuildActions";
import { useCodeCommitActions } from "./useCodeCommitActions";
import type { CodeRepositoriesControllerState } from "../core/useCodeRepositoriesControllerState";
import { useCodeDiffActions } from "./useCodeDiffActions";
import type { CodeRepositoriesFileControllerActions } from "../files/useCodeRepositoriesFileControllerActions";

type UseCodeRepositoriesDeliveryControllerActionsOptions = {
  state: CodeRepositoriesControllerState;
  files: CodeRepositoriesFileControllerActions;
  onNavigate: (section: SectionId) => void;
};

export function useCodeRepositoriesDeliveryControllerActions({
  state,
  files,
  onNavigate
}: UseCodeRepositoriesDeliveryControllerActionsOptions) {
  const {
    defaultPortfolio,
    shell,
    editor,
    repository,
    branchControls,
    commitSelection,
    derived,
    projectContext,
    onSelect
  } = state;
  const i18n = state.controllerState.i18n;
  const branchActions = useCodeBranchActions({
    branchCompareBase: branchControls.branchCompareBase,
    branchCompareHead: branchControls.branchCompareHead,
    branchComparison: branchControls.branchComparison,
    defaultPortfolio,
    loadRepo: repository.loadRepo,
    mergeMessage: branchControls.mergeMessage,
    newBranchName: branchControls.newBranchName,
    projectContext,
    repoId: repository.repoId,
    resetOpenFiles: editor.resetOpenFiles,
    setBranchComparison: branchControls.setBranchComparison,
    setBranches: repository.setBranches,
    setChanges: repository.setChanges,
    setDiff: repository.setDiff,
    setDiffPath: shell.setDiffPath,
    setMergeMessage: branchControls.setMergeMessage,
    setNewBranchName: branchControls.setNewBranchName,
    setNotice: shell.setNotice,
    onSelect
  });
  const buildActions = useCodeBuildActions({
    activeFile: editor.activeFile,
    codeProjectContext: derived.codeProjectContext,
    currentBranch: derived.currentBranch,
    defaultPortfolio,
    i18n,
    projectContext,
    repo: repository.repo,
    repoId: repository.repoId,
    refreshChecksAndChanges: repository.refreshChecksAndChanges,
    setBuilds: repository.setBuilds,
    setChecks: repository.setChecks,
    setLineage: repository.setLineage,
    setMode: shell.setMode,
    setNotice: shell.setNotice,
    setPreview: repository.setPreview,
    setProposals: repository.setProposals,
    setWorkspaceProposals: repository.setWorkspaceProposals,
    onNavigate,
    onSelect
  });
  const commitActions = useCodeCommitActions({
    autoGenerateCommitMessages: repository.repo?.settings?.autoGenerateCommitMessages !== false,
    changes: repository.changes,
    commitTargetPaths: derived.commitTargetPaths,
    defaultPortfolio,
    projectContext,
    repoId: repository.repoId,
    resetCommitSelection: commitSelection.resetCommitSelection,
    saveDirtyOpenFiles: files.fileSaveActions.saveDirtyOpenFiles,
    setBranches: repository.setBranches,
    setChanges: repository.setChanges,
    setCommits: repository.setCommits,
    setDiff: repository.setDiff,
    setDiffPath: shell.setDiffPath,
    setNotice: shell.setNotice,
    onSelect
  });
  const diffActions = useCodeDiffActions({
    defaultPortfolio,
    openFile: editor.openFile,
    projectContext,
    repoId: repository.repoId,
    setDiff: repository.setDiff,
    setDiffPath: shell.setDiffPath,
    setNotice: shell.setNotice,
    onSelect
  });

  return {
    controllerDeliveryActions: {
      comparingBranch: branchActions.comparingBranch,
      creatingBranch: branchActions.creatingBranch,
      deletingBranch: branchActions.deletingBranch,
      handleBranchChange: branchActions.handleBranchChange,
      handleCompareBranches: branchActions.handleCompareBranches,
      handleCreateBranch: branchActions.handleCreateBranch,
      handleDeleteBranch: branchActions.handleDeleteBranch,
      handleMergeBranch: branchActions.handleMergeBranch,
      mergingBranch: branchActions.mergingBranch,
      building: buildActions.building,
      checksRunnerBuild: buildActions.checksRunnerBuild,
      checksRunnerPreview: buildActions.checksRunnerPreview,
      checksRunnerStatus: buildActions.checksRunnerStatus,
      checksRunnerSummary: buildActions.checksRunnerSummary,
      checksRunnerTab: buildActions.checksRunnerTab,
      handleBuild: buildActions.handleBuild,
      handleDataLineage: buildActions.handleDataLineage,
      handleOpenProposal: buildActions.handleOpenProposal,
      handleOpenChecksRunnerDatasetPreview: buildActions.handleOpenChecksRunnerDatasetPreview,
      handlePreview: buildActions.handlePreview,
      handleProposalComment: buildActions.handleProposalComment,
      handleProposalMerge: buildActions.handleProposalMerge,
      handleProposalReview: buildActions.handleProposalReview,
      handleProposeChanges: buildActions.handleProposeChanges,
      handleRunChecks: buildActions.handleRunChecks,
      proposal: buildActions.proposal,
      setChecksRunnerTab: buildActions.setChecksRunnerTab,
      commitMessage: commitActions.commitMessage,
      committing: commitActions.committing,
      handleCommit: commitActions.handleCommit,
      setCommitMessage: commitActions.setCommitMessage,
      handleSelectChangeFile: diffActions.handleSelectChangeFile,
      handleShowAllDiff: diffActions.handleShowAllDiff
    }
  };
}

export type CodeRepositoriesDeliveryControllerActions = ReturnType<typeof useCodeRepositoriesDeliveryControllerActions>;

import type { PipelineBuilderAppViewProps } from "../view/PipelineBuilderAppView";
import type { PipelineBuilderRuntimeViewModelArgs } from "./pipelineBuilderRuntimeViewModelTypes";

export function buildPipelineBuilderProjectBarProps({
  acknowledgeResourceMetadataUpdate,
  activeProjectId,
  activeResourceId,
  canRedo,
  canUndo,
  buildSettings,
  deployStarting,
  exportPipeline,
  i18n,
  localDeploymentStatus,
  existingSourceIds,
  importPipelineMappingBlueprint,
  mappingBlueprints,
  materializePipelineMappingBlueprint,
  openDeployPanel,
  projectPathSegments,
  runtimeLabel,
  saveButtonState,
  saveBuildSettings,
  savePipelineWorkspace,
  redoWorkspace,
  setOutputsCollapsed,
  setOutputsPanelMode,
  setTab,
  tab,
  versionControl,
  undoWorkspace
}: PipelineBuilderRuntimeViewModelArgs): PipelineBuilderAppViewProps["projectBarProps"] {
  return {
    deployStarting,
    i18n,
    localDeploymentStatus,
    existingSourceIds,
    mappingBlueprints,
    notionalStrip: i18n.t("pipeline.notionalStrip"),
    projectPathSegments,
    projectId: activeProjectId,
    pipelineId: activeResourceId,
    runtimeLabel,
    saveButtonState,
    tab,
    activeBranchName: versionControl.activeBranchName,
    approvalRequired: versionControl.approvalRequired,
    branches: versionControl.branches,
    fallbackBranches: versionControl.fallbackBranches,
    buildSettings,
    proposalTemplate: versionControl.proposalTemplate,
    versionControlLoading: versionControl.loading,
    versionControlMutating: versionControl.mutating,
    onCreateBranch: versionControl.createBranch,
    onCreateProposal: versionControl.createProposal,
    onArchiveBranch: versionControl.archiveBranch,
    onDeploy: openDeployPanel,
    onExportPipeline: exportPipeline,
    onSave: versionControl.saveCurrentBranch,
    onImportMappingBlueprint: importPipelineMappingBlueprint,
    onMaterializeMappingBlueprint: materializePipelineMappingBlueprint,
    onRestoreBranch: versionControl.restoreBranch,
    onResourceMetadataSaved: acknowledgeResourceMetadataUpdate,
    onSaveGovernanceSettings: versionControl.setGovernanceSettings,
    onSaveBuildSettings: saveBuildSettings,
    onSwitchBranch: versionControl.switchBranch,
    canRedo,
    canUndo,
    onRedo: redoWorkspace,
    onUndo: undoWorkspace,
    onTabChange: (nextTab) => {
      setTab(nextTab);
      if (nextTab === "history") {
        setOutputsPanelMode("outputs");
        setOutputsCollapsed(true);
      }
    }
  };
}

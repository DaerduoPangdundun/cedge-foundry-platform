import type { CodeRepositoriesController } from "../controllers/core/useCodeRepositoriesController";
import { CodeRepositoryChrome } from "./CodeRepositoryChrome";

export function CodeRepositoryWorkspaceChromeView({
  controller
}: {
  controller: CodeRepositoriesController["workspace"]["chrome"];
}) {
  const {
    branches,
    breadcrumbSegments,
    building,
    committing,
    currentBranch,
    handleBranchChange,
    handleBuild,
    handleDataLineage,
    handleOpenVSCode,
    handlePreview,
    handleProposeChanges,
    handleRunChecks,
    lineage,
    mode,
    onOpenWorkflowLineage,
    projectContext,
    repo,
    repoId,
    saving,
    setCodeActivityView,
    setMode,
    workingTreeDirty,
    workspace
  } = controller;

  return (
    <CodeRepositoryChrome
      branches={branches}
      breadcrumbSegments={breadcrumbSegments}
      building={building}
      currentBranch={currentBranch}
      lineage={lineage}
      mode={mode}
      projectContext={projectContext}
      repo={repo}
      repoId={repoId}
      savingOrCommitting={saving || committing}
      workspace={workspace}
      workingTreeDirty={workingTreeDirty}
      onBranchChange={(branch) => void handleBranchChange(branch)}
      onBuild={() => void handleBuild()}
      onCommitOpen={() => setCodeActivityView("sourceControl")}
      onDataLineage={() => void handleDataLineage()}
      onModeChange={setMode}
      onOpenVSCode={handleOpenVSCode}
      onOpenWorkflowLineage={repo && repoId && onOpenWorkflowLineage ? () => onOpenWorkflowLineage(repoId) : undefined}
      onPreview={() => void handlePreview()}
      onProposeChanges={() => void handleProposeChanges()}
      onRepositoryActivity={() => setMode("repositoryActivity")}
      onRunChecks={() => void handleRunChecks()}
    />
  );
}

import type { CodeRepositoriesController } from "../controllers/core/useCodeRepositoriesController";
import { CodeRepositoryChrome } from "./CodeRepositoryChrome";
import { CodeResourceWorkspaceChrome } from "./CodeResourceWorkspaceChrome";
import type { CodeResourceWorkspaceChrome as ResourceChrome } from "./CodeResourceWorkspaceAdapter";

export function CodeRepositoryWorkspaceChromeView(props:
  { controller: CodeRepositoriesController["workspace"]["chrome"] } | { adapter: ResourceChrome }) {
  return "adapter" in props ? <CodeResourceWorkspaceChrome adapter={props.adapter} /> : <RepositoryChromeView controller={props.controller} />;
}

function RepositoryChromeView({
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
    handleDownloadSource,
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
      onDownloadSource={handleDownloadSource}
      onOpenWorkflowLineage={repo && repoId && onOpenWorkflowLineage ? () => onOpenWorkflowLineage(repoId) : undefined}
      onPreview={() => void handlePreview()}
      onProposeChanges={() => void handleProposeChanges()}
      onRepositoryActivity={() => setMode("repositoryActivity")}
      onRunChecks={() => void handleRunChecks()}
    />
  );
}

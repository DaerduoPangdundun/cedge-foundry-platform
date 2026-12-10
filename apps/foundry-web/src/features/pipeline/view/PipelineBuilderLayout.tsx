import type { ReactNode } from "react";
import { Icon, Spinner } from "@blueprintjs/core";
import type {
  PipelineOutputsPanelMode,
  PipelineTab
} from "../core/pipelineTypes";

export function PipelineBuilderLayout({
  activeContent,
  hasNotice,
  outputsCollapsed,
  outputsPanel,
  outputsPanelMode,
  pipelineStarted,
  previewCollapsed,
  tab,
  workspaceReadOnly,
  workspaceReadOnlyDescription,
  workspaceReadOnlyTitle,
  workspaceLoading
}: {
  activeContent: ReactNode;
  hasNotice: boolean;
  outputsCollapsed: boolean;
  outputsPanel: ReactNode;
  outputsPanelMode: PipelineOutputsPanelMode;
  pipelineStarted: boolean;
  previewCollapsed: boolean;
  tab: PipelineTab;
  workspaceReadOnly: boolean;
  workspaceReadOnlyDescription: string;
  workspaceReadOnlyTitle: string;
  workspaceLoading: boolean;
}) {
  const outputConfigOpen = outputsPanelMode === "outputConfig"
    || outputsPanelMode === "deploy"
    || outputsPanelMode === "jobGroup"
    || outputsPanelMode === "parameters"
    || outputsPanelMode === "customFunctions";
  const deployOpen = outputsPanelMode === "deploy";
  const outputDetailsOpen = pipelineStarted && outputsPanelMode !== "outputs" && !outputsCollapsed;

  return (
    <main className={`pipeline-builder-grid${hasNotice ? " has-notice" : ""}${outputsCollapsed ? " outputs-collapsed" : ""}${outputConfigOpen ? " output-config-open" : ""}${outputDetailsOpen ? " output-details-open" : ""}${deployOpen ? " deploy-open" : ""}${!pipelineStarted ? " pre-create" : ""}`}>
      <section className={`pipeline-graph-region${previewCollapsed ? " preview-collapsed" : ""}${!pipelineStarted ? " welcome-mode" : ""}`}>
        {activeContent}
        {workspaceLoading ? (
          <div className="pipeline-workspace-loading" aria-busy="true">
            <Spinner size={32} />
          </div>
        ) : null}
      </section>
      {pipelineStarted ? outputsPanel : null}
      {workspaceReadOnly && tab === "graph" ? (
        <div className="pipeline-protected-branch-overlay" role="status">
          <div className="pipeline-protected-branch-overlay__message">
            <Icon icon="lock" size={18} />
            <div>
              <strong>{workspaceReadOnlyTitle}</strong>
              <span>{workspaceReadOnlyDescription}</span>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

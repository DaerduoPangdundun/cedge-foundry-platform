import type { ComponentProps } from "react";
import { lazy, Suspense } from "react";
import type { CodeEditorWorkspaceProps } from "../ide/editor/CodeEditorWorkspace";
import type { CodeExplorer } from "../ide/explorer";
import type { CodeActivityView } from "../domain/codeTypes";
import type { CodeExternalSystemsPanel } from "../integrations/data-connection/CodeExternalSystemsPanel";
import type { CodeLibrariesPanel, CodeLibraryDetail } from "../integrations/libraries/CodeLibraryPanels";
import type { CodeResourceImportsPanel } from "../integrations/resource-imports/CodeResourceImportsPanel";
import type { CodeWorkspaceSearchPanel } from "../ide/search/CodeWorkspaceSearchPanel";
import { CodeActivityRail } from "./CodeActivityRail";
import type { CodeChecksRunnerDock } from "../delivery/checks/CodeChecksRunnerDock";
import type { CodeSourceControlPanel } from "../version-control/source-control/CodeSourceControlPanel";
import { CodeWorkspaceLoadingFallback } from "./CodeWorkspaceLoadingFallback";

const LazyCodeEditorWorkspace = lazy(async () => {
  const module = await import("../ide/editor/CodeEditorWorkspace");
  return { default: module.CodeEditorWorkspace };
});
const LazyCodeExplorer = lazy(() => import("../ide/explorer").then((module) => ({ default: module.CodeExplorer })));
const LazyCodeExternalSystemsPanel = lazy(() => import("../integrations/data-connection/CodeExternalSystemsPanel").then((module) => ({ default: module.CodeExternalSystemsPanel })));
const LazyCodeLibrariesPanel = lazy(() => import("../integrations/libraries/CodeLibraryPanels").then((module) => ({ default: module.CodeLibrariesPanel })));
const LazyCodeLibraryDetail = lazy(() => import("../integrations/libraries/CodeLibraryPanels").then((module) => ({ default: module.CodeLibraryDetail })));
const LazyCodeResourceImportsPanel = lazy(() => import("../integrations/resource-imports/CodeResourceImportsPanel").then((module) => ({ default: module.CodeResourceImportsPanel })));
const LazyCodeWorkspaceSearchPanel = lazy(() => import("../ide/search/CodeWorkspaceSearchPanel").then((module) => ({ default: module.CodeWorkspaceSearchPanel })));
const LazyCodeChecksRunnerDock = lazy(() => import("../delivery/checks/CodeChecksRunnerDock").then((module) => ({ default: module.CodeChecksRunnerDock })));
const LazyCodeSourceControlPanel = lazy(() => import("../version-control/source-control/CodeSourceControlPanel").then((module) => ({ default: module.CodeSourceControlPanel })));

type CodeActivityRailProps = ComponentProps<typeof CodeActivityRail>;
type CodeChecksRunnerDockProps = ComponentProps<typeof CodeChecksRunnerDock>;
type CodeExplorerProps = ComponentProps<typeof CodeExplorer>;
type CodeExternalSystemsPanelProps = ComponentProps<typeof CodeExternalSystemsPanel>;
type CodeLibrariesPanelProps = ComponentProps<typeof CodeLibrariesPanel>;
type CodeResourceImportsPanelProps = ComponentProps<typeof CodeResourceImportsPanel>;
type CodeLibraryDetailProps = ComponentProps<typeof CodeLibraryDetail>;
type CodeSourceControlPanelProps = ComponentProps<typeof CodeSourceControlPanel>;
type CodeWorkspaceSearchPanelProps = ComponentProps<typeof CodeWorkspaceSearchPanel>;

export type CodeRepositoryIdeViewProps = {
  activeView: CodeActivityView;
  activityRailProps: CodeActivityRailProps;
  checksRunnerDockProps: CodeChecksRunnerDockProps | null;
  editorWorkspaceProps: CodeEditorWorkspaceProps;
  explorerProps: CodeExplorerProps;
  externalSystemsPanelProps: CodeExternalSystemsPanelProps;
  librariesPanelProps: CodeLibrariesPanelProps;
  resourceImportsPanelProps: CodeResourceImportsPanelProps;
  libraryDetailProps: CodeLibraryDetailProps | null;
  searchPanelProps: CodeWorkspaceSearchPanelProps;
  sourceControlPanelProps: CodeSourceControlPanelProps;
};

export function CodeRepositoryIdeView({
  activeView,
  activityRailProps,
  checksRunnerDockProps,
  editorWorkspaceProps,
  explorerProps,
  externalSystemsPanelProps,
  librariesPanelProps,
  resourceImportsPanelProps,
  libraryDetailProps,
  searchPanelProps,
  sourceControlPanelProps
}: CodeRepositoryIdeViewProps) {
  return (
    <div className="code-ide">
      <CodeActivityRail {...activityRailProps} />

      <Suspense fallback={<CodeWorkspaceLoadingFallback compact />}>
        {activeView === "files" ? <LazyCodeExplorer {...explorerProps} /> : null}
        {activeView === "libraries" ? <LazyCodeLibrariesPanel {...librariesPanelProps} /> : null}
        {activeView === "search" ? <LazyCodeWorkspaceSearchPanel {...searchPanelProps} /> : null}
        {activeView === "sourceControl" ? <LazyCodeSourceControlPanel {...sourceControlPanelProps} /> : null}
        {activeView === "resourceImports" ? <LazyCodeResourceImportsPanel {...resourceImportsPanelProps} /> : null}
        {activeView === "externalSystems" ? <LazyCodeExternalSystemsPanel {...externalSystemsPanelProps} /> : null}
      </Suspense>

      <section className="code-editor-main">
        {libraryDetailProps ? (
          <Suspense fallback={<CodeWorkspaceLoadingFallback compact />}>
            <LazyCodeLibraryDetail {...libraryDetailProps} />
          </Suspense>
        ) : (
          <Suspense fallback={<CodeWorkspaceLoadingFallback compact />}>
            <LazyCodeEditorWorkspace {...editorWorkspaceProps} />
          </Suspense>
        )}
        {checksRunnerDockProps ? (
          <Suspense fallback={null}>
            <LazyCodeChecksRunnerDock {...checksRunnerDockProps} />
          </Suspense>
        ) : null}
      </section>
    </div>
  );
}

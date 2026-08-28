import { lazy, Suspense, useMemo } from "react";
import type { CodeRepositoriesController } from "../controllers/core/useCodeRepositoriesController";
import type { CodeCommand } from "./CodeCommandPalette";
import { CodeRepositoryCodeWorkspace } from "./CodeRepositoryCodeWorkspace";
import { CodeRepositoryWorkspaceChromeView } from "./CodeRepositoryWorkspaceChromeView";
import { CodeWorkspaceLoadingFallback } from "./CodeWorkspaceLoadingFallback";
import "./CodeRepositoryWorkspace.css";

const LazyCodeRepositoryWorkspaceModeContent = lazy(async () => {
  const module = await import("./CodeRepositoryWorkspaceModeContent");
  return { default: module.CodeRepositoryWorkspaceModeContent };
});
const LazyCodeCommandPalette = lazy(() => import("./CodeCommandPalette").then((module) => ({ default: module.CodeCommandPalette })));
const LazyCodeRepositoryWorkspaceDialogLayer = lazy(() => import("./CodeRepositoryWorkspaceDialogLayer").then((module) => ({ default: module.CodeRepositoryWorkspaceDialogLayer })));
const LazyCodeStatusBar = lazy(() => import("./CodeStatusBar").then((module) => ({ default: module.CodeStatusBar })));

export function CodeRepositoryWorkspaceView({
  controller
}: {
  controller: CodeRepositoriesController["workspace"];
}) {
  const { shell } = controller;
  const commands = useMemo<CodeCommand[]>(() => [
    {
      id: "files",
      icon: "document",
      label: shell.i18n.t("code.explorer.files"),
      run: () => {
        shell.setMode("code");
        shell.setCodeActivityView("files");
      }
    },
    {
      id: "search",
      icon: "search",
      label: shell.i18n.t("code.libraries.search"),
      run: () => {
        shell.setMode("code");
        shell.setCodeActivityView("search");
      }
    },
    {
      id: "source-control",
      icon: "changes",
      label: shell.i18n.t("code.activity.sourceControl"),
      run: () => {
        shell.setMode("code");
        shell.setCodeActivityView("sourceControl");
      }
    },
    { id: "branches", icon: "git-branch", label: shell.i18n.t("code.tab.branches"), run: () => shell.setMode("branches") },
    { id: "pull-requests", icon: "git-pull", label: shell.i18n.t("code.tab.pullRequests"), run: () => shell.setMode("pullRequests") },
    { id: "checks", icon: "tick-circle", label: shell.i18n.t("code.tab.checks"), run: () => shell.setMode("checks") },
    { id: "settings", icon: "cog", label: shell.i18n.t("code.tab.settings"), run: () => shell.setMode("settings") },
    { id: "preview", icon: "play", label: shell.i18n.t("code.preview"), run: () => void shell.handlePreview() },
    { id: "tests", icon: "double-chevron-right", label: shell.i18n.t("code.test"), run: () => void shell.handleRunChecks() },
    { id: "build", icon: "build", label: shell.i18n.t("code.build"), run: () => void shell.handleBuild() }
  ], [shell]);

  return (
    <div className="code-app">
      <CodeRepositoryWorkspaceChromeView controller={controller.chrome} />
      <Suspense fallback={null}>
        <LazyCodeCommandPalette
          commands={commands}
          placeholder={shell.i18n.t("code.commandPalette.placeholder")}
          title={shell.i18n.t("code.commandPalette.title")}
        />
      </Suspense>

      <main className="code-workspace-region">
        <Suspense fallback={null}>
          <LazyCodeRepositoryWorkspaceDialogLayer controller={controller.dialogs} />
        </Suspense>
        {shell.mode === "code" ? (
          <CodeRepositoryCodeWorkspace controller={controller.ide} />
        ) : (
          <Suspense fallback={<CodeWorkspaceLoadingFallback />}>
            <LazyCodeRepositoryWorkspaceModeContent controller={controller.modes} />
          </Suspense>
        )}
      </main>

      <Suspense fallback={null}>
      <LazyCodeStatusBar
        dirtyOpenTabCount={shell.dirtyOpenTabCount}
        failedChecks={shell.failedChecks}
        warningChecks={shell.warningChecks}
        onBuild={() => void shell.handleBuild()}
        onOpenChecks={() => shell.setMode("checks")}
        onOpenDebugger={() => {
          shell.setMode("code");
          shell.setCodeActivityView("files");
          shell.setNotice("Set breakpoints in the editor margin, then run a test to start the debugger.");
        }}
        onOpenExplorer={() => {
          shell.setMode("code");
          shell.setCodeActivityView("files");
        }}
        onOpenFileChanges={() => {
          shell.setMode("code");
          shell.setCodeActivityView("sourceControl");
        }}
        onPreview={() => void shell.handlePreview()}
        onRunTests={() => void shell.handleRunChecks()}
      />
      </Suspense>
    </div>
  );
}

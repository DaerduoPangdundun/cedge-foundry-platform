import { lazy, Suspense, useMemo, type ReactNode } from "react";
import { Icon } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { CodeResourceWorkspaceAdapter } from "./CodeResourceWorkspaceAdapter";
import { CodeRepositoryIdeView } from "./CodeRepositoryIdeView";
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

function RepositoryWorkspaceView({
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

  return <CodeRepositoryWorkspaceFrame
    chrome={<CodeRepositoryWorkspaceChromeView controller={controller.chrome} />}
    commands={commands}
    dialogs={<Suspense fallback={null}><LazyCodeRepositoryWorkspaceDialogLayer controller={controller.dialogs} /></Suspense>}
    content={shell.mode === "code" ? <CodeRepositoryCodeWorkspace controller={controller.ide} />
      : <Suspense fallback={<CodeWorkspaceLoadingFallback />}><LazyCodeRepositoryWorkspaceModeContent controller={controller.modes} /></Suspense>}
    status={<Suspense fallback={null}><LazyCodeStatusBar
      dirtyOpenTabCount={shell.dirtyOpenTabCount} failedChecks={shell.failedChecks} warningChecks={shell.warningChecks}
      onBuild={() => void shell.handleBuild()}
      onOpenDocs={() => { shell.setMode("code"); shell.setCodeActivityView("files"); void shell.openFile("README.md"); }}
      onOpenChecks={() => shell.setMode("checks")}
      onOpenDebugger={() => { shell.setMode("code"); shell.setCodeActivityView("files"); shell.setNotice("Set breakpoints in the editor margin, then run a test to start the debugger."); }}
      onOpenExplorer={() => { shell.setMode("code"); shell.setCodeActivityView("files"); }}
      onOpenFileChanges={() => { shell.setMode("code"); shell.setCodeActivityView("sourceControl"); }}
      onOpenTaskRunner={() => shell.setMode("checks")}
      onPreview={() => void shell.handlePreview()} onRunTests={() => void shell.handleRunChecks()}
    /></Suspense>}
  />;
}

export function CodeRepositoryWorkspaceView(props:
  { controller: CodeRepositoriesController["workspace"] } | { adapter: CodeResourceWorkspaceAdapter }) {
  if ("controller" in props) return <RepositoryWorkspaceView controller={props.controller} />;
  const { adapter } = props;
  return <CodeRepositoryWorkspaceFrame
    chrome={<CodeRepositoryWorkspaceChromeView adapter={adapter.chrome} />}
    commands={adapter.commands} dialogs={adapter.dialogs} message={adapter.message} theme={adapter.theme}
    content={<CodeRepositoryIdeView {...adapter.ide} />}
    status={<Suspense fallback={null}><LazyCodeStatusBar resource={adapter.status} /></Suspense>}
  />;
}

/** The main IDE frame is shared by repositories and project-owned source adapters. */
function CodeRepositoryWorkspaceFrame({ chrome, commands, dialogs, content, status, message, theme }: {
  chrome: ReactNode; commands: CodeCommand[]; dialogs?: ReactNode; content: ReactNode; status: ReactNode;
  message?: CodeResourceWorkspaceAdapter["message"]; theme?: CodeResourceWorkspaceAdapter["theme"];
}) {
  const i18n = useI18n();
  return <div className="code-app" data-theme={theme}>
    {chrome}
    <Suspense fallback={null}><LazyCodeCommandPalette commands={commands}
      placeholder={i18n.t("code.commandPalette.placeholder")} title={i18n.t("code.commandPalette.title")} /></Suspense>
    <main className="code-workspace-region">
      {dialogs}
      {message ? <div className={message.error ? "code-workspace-message is-error" : "code-workspace-message"}
        role={message.error ? "alert" : "status"}><Icon icon={message.error ? "error" : "info-sign"} />{message.text}</div> : null}
      {content}
    </main>
    {status}
  </div>;
}

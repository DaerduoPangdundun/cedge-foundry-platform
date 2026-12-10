import { Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

type RepositoryStatusBarProps = {
  dirtyOpenTabCount: number;
  failedChecks: number;
  warningChecks: number;
  onBuild: () => void;
  onOpenDocs: () => void;
  onOpenChecks: () => void;
  onOpenDebugger: () => void;
  onOpenExplorer: () => void;
  onOpenFileChanges: () => void;
  onOpenTaskRunner: () => void;
  onPreview: () => void;
  onRunTests: () => void;
};

type ResourceStatusBarProps = { resource: {
  dirtyFileCount: number; versionLabel: string; onOpenExplorer: () => void; onOpenSettings: () => void;
} };

export function CodeStatusBar(props: RepositoryStatusBarProps | ResourceStatusBarProps) {
  return "resource" in props ? <ResourceStatusBar {...props} /> : <RepositoryStatusBar {...props} />;
}

function ResourceStatusBar({ resource }: ResourceStatusBarProps) {
  const i18n = useI18n();
  return <footer className="code-statusbar">
    <button onClick={resource.onOpenExplorer} type="button"><Icon icon="document" /> {i18n.t("code.explorer.files")}</button>
    <button onClick={resource.onOpenSettings} type="button"><Icon icon="cog" /> {i18n.t("code.tab.settings")}</button>
    <span className="code-status-spacer" /><Tag minimal>{resource.versionLabel}</Tag>
    <Tag minimal>{resource.dirtyFileCount ? i18n.t("code.status.unsavedFiles", { count: resource.dirtyFileCount }) : i18n.t("code.status.filesSaved")}</Tag>
  </footer>;
}

function RepositoryStatusBar({
  dirtyOpenTabCount,
  failedChecks,
  warningChecks,
  onBuild,
  onOpenDocs,
  onOpenChecks,
  onOpenDebugger,
  onOpenExplorer,
  onOpenFileChanges,
  onOpenTaskRunner,
  onPreview,
  onRunTests
}: RepositoryStatusBarProps) {
  const i18n = useI18n();
  return (
    <footer className="code-statusbar">
      <button onClick={onOpenExplorer} type="button"><Icon icon="globe" /> {i18n.t("code.status.foundryExplorer")}</button>
      <button onClick={onOpenChecks} type="button"><Icon icon="warning-sign" /> {i18n.t("code.status.problems")}</button>
      <button onClick={onOpenDebugger} type="button"><Icon icon="wrench" /> {i18n.t("code.status.debugger")}</button>
      <button onClick={onPreview} type="button"><Icon icon="play" /> {i18n.t("code.status.preview")}</button>
      <button onClick={onRunTests} type="button"><Icon icon="double-chevron-right" /> {i18n.t("code.status.tests")}</button>
      <button onClick={onOpenFileChanges} type="button"><Icon icon="git-branch" /> {i18n.t("code.status.fileChanges")}</button>
      <button onClick={onBuild} type="button"><Icon icon="build" /> {i18n.t("code.status.build")}</button>
      <button onClick={onOpenDocs} type="button"><Icon icon="manual" /> {i18n.t("code.status.docs")}</button>
      <button onClick={onOpenTaskRunner} type="button"><Icon icon="briefcase" /> {i18n.t("code.status.taskRunner")}</button>
      <span className="code-status-spacer" />
      <Tag minimal intent={failedChecks ? "danger" : warningChecks ? "warning" : "success"}>
        {failedChecks ? i18n.t("code.status.checksFailed", { count: failedChecks }) : warningChecks ? i18n.t("code.status.warnings", { count: warningChecks }) : i18n.t("code.status.checksPassed")}
      </Tag>
      <Tag minimal>{dirtyOpenTabCount ? i18n.t("code.status.unsavedFiles", { count: dirtyOpenTabCount }) : i18n.t("code.status.filesSaved")}</Tag>
    </footer>
  );
}

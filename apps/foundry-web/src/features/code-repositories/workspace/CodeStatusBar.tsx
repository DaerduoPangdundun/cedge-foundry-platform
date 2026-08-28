import { Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";

type CodeStatusBarProps = {
  dirtyOpenTabCount: number;
  failedChecks: number;
  warningChecks: number;
  onBuild: () => void;
  onOpenChecks: () => void;
  onOpenDebugger: () => void;
  onOpenExplorer: () => void;
  onOpenFileChanges: () => void;
  onPreview: () => void;
  onRunTests: () => void;
};

export function CodeStatusBar({
  dirtyOpenTabCount,
  failedChecks,
  warningChecks,
  onBuild,
  onOpenChecks,
  onOpenDebugger,
  onOpenExplorer,
  onOpenFileChanges,
  onPreview,
  onRunTests
}: CodeStatusBarProps) {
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
      <button disabled type="button"><Icon icon="manual" /> {i18n.t("code.status.docs")}</button>
      <button onClick={onOpenChecks} type="button"><Icon icon="briefcase" /> {i18n.t("code.status.taskRunner")}</button>
      <button disabled type="button"><Icon icon="database" /> {i18n.t("code.status.sql")}</button>
      <button disabled type="button"><Icon icon="console" /> {i18n.t("code.status.terminal")}</button>
      <span className="code-status-spacer" />
      <Tag minimal intent={failedChecks ? "danger" : warningChecks ? "warning" : "success"}>
        {failedChecks ? i18n.t("code.status.checksFailed", { count: failedChecks }) : warningChecks ? i18n.t("code.status.warnings", { count: warningChecks }) : i18n.t("code.status.checksPassed")}
      </Tag>
      <Tag minimal>{dirtyOpenTabCount ? i18n.t("code.status.unsavedFiles", { count: dirtyOpenTabCount }) : i18n.t("code.status.filesSaved")}</Tag>
    </footer>
  );
}

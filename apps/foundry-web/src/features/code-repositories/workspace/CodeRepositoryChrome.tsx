import { Button, Icon, Menu, MenuItem, Popover, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useRef } from "react";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../../components/layout/ProductContextActions";
import type { MessageKey } from "../../../i18n/core";
import { useI18n } from "../../../i18n/context";
import type { FoundryCodeBranch, FoundryCodeLineage, FoundryCodeRepo, FoundryCodeWorkspaceResponse, FileExplorerRecord } from "../../../shared/types";
import type { CodeMode, CodePrimaryMode } from "../domain/codeTypes";

const codeTabs: Array<{ id: CodePrimaryMode; labelKey: MessageKey }> = [
  { id: "code", labelKey: "code.tab.code" },
  { id: "branches", labelKey: "code.tab.branches" },
  { id: "pullRequests", labelKey: "code.tab.pullRequests" },
  { id: "checks", labelKey: "code.tab.checks" },
  { id: "settings", labelKey: "code.tab.settings" }
];

type CodeRepositoryChromeProps = {
  branches: FoundryCodeBranch[];
  breadcrumbSegments: string[];
  building: boolean;
  currentBranch: FoundryCodeBranch | undefined;
  lineage: FoundryCodeLineage | null;
  mode: CodeMode;
  projectContext: FileExplorerRecord | null;
  repo: FoundryCodeRepo | null;
  repoId: string;
  savingOrCommitting: boolean;
  workspace: FoundryCodeWorkspaceResponse | null;
  workingTreeDirty: boolean;
  onBranchChange: (branch: string) => void;
  onBuild: () => void;
  onCommitOpen: () => void;
  onDataLineage: () => void;
  onModeChange: (mode: CodeMode) => void;
  onOpenVSCode: () => void;
  onOpenWorkflowLineage?: () => void;
  onPreview: () => void;
  onProposeChanges: () => void;
  onRepositoryActivity: () => void;
  onRunChecks: () => void;
};

type CodeRepositoryChromeHandlers = Pick<
  CodeRepositoryChromeProps,
  | "onBranchChange"
  | "onBuild"
  | "onCommitOpen"
  | "onDataLineage"
  | "onModeChange"
  | "onOpenVSCode"
  | "onOpenWorkflowLineage"
  | "onPreview"
  | "onProposeChanges"
  | "onRepositoryActivity"
  | "onRunChecks"
>;

export function CodeRepositoryChrome({
  branches,
  breadcrumbSegments,
  building,
  currentBranch,
  lineage,
  mode,
  projectContext,
  repo,
  repoId,
  savingOrCommitting,
  workspace,
  workingTreeDirty,
  onBranchChange,
  onBuild,
  onCommitOpen,
  onDataLineage,
  onModeChange,
  onOpenVSCode,
  onOpenWorkflowLineage,
  onPreview,
  onProposeChanges,
  onRepositoryActivity,
  onRunChecks
}: CodeRepositoryChromeProps) {
  const i18n = useI18n();
  const breadcrumbKey = breadcrumbSegments.join("\u001f");
  const branchesKey = branches.map((branch) => branch.name).join("\u001f");
  const hasProjectContext = Boolean(projectContext);
  const hasRepo = Boolean(repo);
  useEffect(() => {
    if (!onOpenWorkflowLineage) return undefined;
    const openFromShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "i") return;
      event.preventDefault();
      onOpenWorkflowLineage();
    };
    window.addEventListener("keydown", openFromShortcut);
    return () => window.removeEventListener("keydown", openFromShortcut);
  }, [onOpenWorkflowLineage]);
  const handlersRef = useRef<CodeRepositoryChromeHandlers>({
    onBranchChange,
    onBuild,
    onCommitOpen,
    onDataLineage,
    onModeChange,
    onOpenVSCode,
    onOpenWorkflowLineage,
    onPreview,
    onProposeChanges,
    onRepositoryActivity,
    onRunChecks
  });
  handlersRef.current = {
    onBranchChange,
    onBuild,
    onCommitOpen,
    onDataLineage,
    onModeChange,
    onOpenVSCode,
    onOpenWorkflowLineage,
    onPreview,
    onProposeChanges,
    onRepositoryActivity,
    onRunChecks
  };

  const crumb = useMemo(() => (
    <div className="code-breadcrumbs code-repository-context-crumb">
      <Icon icon="folder-close" />
      {breadcrumbSegments.map((segment, index) => (
        <span className="code-breadcrumb-segment" key={`${segment}-${index}`}>
          {index > 0 ? <Icon icon="chevron-right" /> : null}
          <span>{segment}</span>
        </span>
      ))}
      {hasProjectContext ? <Icon icon="chevron-right" /> : null}
      {hasProjectContext ? <span>logic</span> : null}
      <Icon icon="chevron-right" />
      <span>{i18n.t("section.code.label")}</span>
      <Icon icon="chevron-right" />
      <strong>{repo?.name ?? workspace?.defaultRepoId ?? i18n.t("code.repository")}</strong>
      <Icon icon="star-empty" />
    </div>
  ), [breadcrumbKey, hasProjectContext, i18n, repo?.name, workspace?.defaultRepoId]);

  const menu = useMemo(() => (
    <div className="code-repository-context-menu">
      <div className="code-menu-left">
        <Popover
          content={(
            <Menu>
              <MenuItem
                disabled={!onOpenWorkflowLineage}
                icon="layout-hierarchy"
                label="Ctrl+I"
                onClick={() => handlersRef.current.onOpenWorkflowLineage?.()}
                text={i18n.t("workshop.menu.openInWorkflowLineage" as never)}
              />
            </Menu>
          )}
          placement="bottom-start"
        >
          <Button minimal rightIcon="caret-down" small text={i18n.t("workshop.menu.file")} />
        </Popover>
        <button
          onClick={() => window.open("https://www.palantir.com/docs/foundry/code-repositories/navigation", "_blank", "noopener,noreferrer")}
          type="button"
        >
          {i18n.t("appContext.help")}
        </button>
        <Tag minimal icon="cube">{lineage?.transforms.length ?? 0}</Tag>
        <Button disabled={!hasRepo} small minimal icon="code" onClick={() => handlersRef.current.onOpenVSCode()}>VS Code</Button>
        <Button disabled={!repoId} small minimal icon="data-lineage" onClick={() => handlersRef.current.onDataLineage()}>{i18n.t("code.lineage")}</Button>
      </div>
    </div>
  ), [hasRepo, i18n, lineage?.transforms.length, onOpenWorkflowLineage, repoId]);

  const actions = useMemo(() => (
    <div className="code-repository-context-actions">
        <div className="code-branch-controls">
          <span className="code-branch-label"><Icon icon="git-branch" /> {i18n.t("code.branch")}</span>
          <select value={currentBranch?.name ?? repo?.branch ?? "master"} onChange={(event) => handlersRef.current.onBranchChange(event.currentTarget.value)}>
            {branches.map((branch) => <option key={branch.name} value={branch.name}>{branch.name}</option>)}
          </select>
          <Button minimal small icon="edit" onClick={() => handlersRef.current.onModeChange("branches")} />
          <Button minimal small icon="git-merge" onClick={() => handlersRef.current.onModeChange("branches")} />
        </div>
        <div className="code-run-actions">
          <Button disabled minimal small icon="upload">{i18n.t("code.upgrade")}</Button>
          <Button minimal small icon="play" onClick={() => handlersRef.current.onPreview()}>{i18n.t("code.preview")}</Button>
          <Button minimal small icon="tick-circle" loading={building} onClick={() => handlersRef.current.onRunChecks()}>{i18n.t("code.test")}</Button>
          <Button
            minimal
            small
            icon="floppy-disk"
            disabled={!workingTreeDirty || currentBranch?.protected}
            loading={savingOrCommitting}
            title={currentBranch?.protected ? i18n.t("code.sourceControl.protectedBranchCommitBlocked") : undefined}
            onClick={() => handlersRef.current.onCommitOpen()}
          >
            {i18n.t("code.commit")}
          </Button>
          <Button minimal small icon="build" loading={building} onClick={() => handlersRef.current.onBuild()}>{i18n.t("code.build")}</Button>
          <Button minimal small icon="git-pull" onClick={() => handlersRef.current.onProposeChanges()}>{i18n.t("code.proposeChanges")}</Button>
          <Button
            aria-label={i18n.t("code.repositoryActivity")}
            minimal
            small
            icon="more"
            onClick={() => handlersRef.current.onRepositoryActivity()}
          />
        </div>
      </div>
  ), [branchesKey, building, currentBranch?.name, i18n, repo?.branch, savingOrCommitting, workingTreeDirty]);

  useProductContextCrumb(crumb);
  useProductContextMenu(menu);
  useProductContextActions(actions);

  return (
    <nav className="code-workspace-tabs" aria-label={i18n.t("code.tabsAria")}>
      {codeTabs.map((tab) => (
        <button className={mode === tab.id ? "active" : ""} key={tab.id} onClick={() => handlersRef.current.onModeChange(tab.id)} type="button">
          {i18n.t(tab.labelKey)}
        </button>
      ))}
    </nav>
  );
}

import { Button, ButtonGroup, Icon, Menu, MenuDivider, MenuItem, Popover, Tooltip } from "@blueprintjs/core";
import type { IconName } from "@blueprintjs/icons";
import { lazy, Suspense, useMemo, useRef, useState } from "react";
import type {
  PipelineBranchFallbackRule,
  PipelineBranchRecord,
  PipelineBuildSettings
} from "#shared/pipeline";
import {
  useProductContextActions,
  useProductContextCrumb,
  useProductContextMenu
} from "../../../components/layout/ProductContextActions";
import type { I18nApi } from "../../../i18n";
import type { PipelineWorkspaceResourceVersion } from "../controllers/usePipelineWorkspaceRemote";
import type {
  PipelineDeployPanelEntryTab,
  PipelineMappingBlueprintDraft,
  PipelineLocalDeploymentStatus,
  PipelineTab
} from "../core/pipelineTypes";

const LazyPipelineMappingBlueprintImportDialog = lazy(() =>
  import("../mapping/PipelineMappingBlueprintImportDialog").then((module) => ({
    default: module.PipelineMappingBlueprintImportDialog
  }))
);
const LazyPipelineCreateBranchDialog = lazy(() =>
  import("./PipelineVersionControlDialogs").then((module) => ({ default: module.PipelineCreateBranchDialog }))
);
const LazyPipelineCreateProposalDialog = lazy(() =>
  import("./PipelineVersionControlDialogs").then((module) => ({ default: module.PipelineCreateProposalDialog }))
);
const LazyPipelineManageBranchesDialog = lazy(() =>
  import("./PipelineManageBranchesDialog").then((module) => ({ default: module.PipelineManageBranchesDialog }))
);
const LazyPipelineBuildSettingsDialog = lazy(() =>
  import("./PipelineBuildSettingsDialog").then((module) => ({ default: module.PipelineBuildSettingsDialog }))
);
const LazyPipelineDetailsDrawer = lazy(() =>
  import("./PipelineDetailsDrawer").then((module) => ({ default: module.PipelineDetailsDrawer }))
);

export type PipelineSaveButtonState = {
  disabled?: boolean;
  icon: IconName;
  label: string;
  loading: boolean;
};

type PipelineProjectBarHandlers = {
  onDeploy: (initialTab?: PipelineDeployPanelEntryTab) => void;
  onExportPipeline: () => void;
  onSave: () => void;
  onTabChange: (tab: PipelineTab) => void;
};

export function pipelineBuildStatusPresentation(status: PipelineLocalDeploymentStatus): {
  icon: IconName;
  intent: "none" | "primary" | "success" | "warning";
  labelKey:
    | "pipeline.buildStatus.idle"
    | "pipeline.buildStatus.running"
    | "pipeline.buildStatus.succeeded"
    | "pipeline.buildStatus.dirty";
} {
  switch (status) {
    case "running":
      return {
        icon: "refresh",
        intent: "primary",
        labelKey: "pipeline.buildStatus.running"
      };
    case "succeeded":
      return {
        icon: "tick-circle",
        intent: "success",
        labelKey: "pipeline.buildStatus.succeeded"
      };
    case "dirty":
      return {
        icon: "warning-sign",
        intent: "warning",
        labelKey: "pipeline.buildStatus.dirty"
      };
    case "idle":
      return {
        icon: "pulse",
        intent: "none",
        labelKey: "pipeline.buildStatus.idle"
      };
  }
}

export function pipelineDraftCanPersist(
  projectId: string | null | undefined,
  pipelineId: string | null | undefined
): boolean {
  return Boolean(projectId && !pipelineId);
}

export function pipelineCompactBranchName(branchName: string, maxCharacters = 8): string {
  const normalized = branchName.trim();
  const characters = Array.from(normalized);
  if (characters.length <= maxCharacters) return normalized;

  const slashIndex = normalized.indexOf("/");
  const semanticName = slashIndex >= 0 ? normalized.slice(slashIndex + 1) : normalized;
  const semanticCharacters = Array.from(semanticName);
  if (semanticCharacters.length <= maxCharacters) return semanticName;

  const tokens = semanticName.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (tokens.length > 1) {
    const lead = Array.from(tokens[0] ?? "").slice(0, Math.min(3, maxCharacters)).join("");
    const remainingCharacters = Math.max(0, maxCharacters - lead.length - 1);
    const initials = tokens
      .slice(1)
      .map((token) => Array.from(token)[0] ?? "")
      .join("");
    const compact = `${lead}-${Array.from(initials).slice(0, remainingCharacters).join("")}`;
    if (compact.length > lead.length + 1) return compact;
  }

  if (maxCharacters <= 1) return characters.slice(0, maxCharacters).join("");
  return `${semanticCharacters.slice(0, maxCharacters - 1).join("")}…`;
}

export function PipelineProjectBar({
  deployStarting,
  activeBranchName,
  approvalRequired,
  branches,
  fallbackBranches,
  buildSettings,
  buildSettingsOpen,
  canRedo,
  canUndo,
  i18n,
  localDeploymentStatus,
  projectPathSegments,
  projectId,
  pipelineId,
  saveButtonState,
  existingSourceIds,
  mappingBlueprints,
  proposalTemplate,
  tab,
  versionControlLoading,
  versionControlMutating,
  onCreateBranch,
  onCreateProposal,
  onArchiveBranch,
  onDeploy,
  onExportPipeline,
  onSave,
  onImportMappingBlueprint,
  onMaterializeMappingBlueprint,
  onRestoreBranch,
  onRedo,
  onSaveBuildSettings,
  onResourceMetadataSaved,
  onBuildSettingsOpenChange,
  onSaveGovernanceSettings,
  onSwitchBranch,
  onTabChange,
  onUndo
}: {
  deployStarting: boolean;
  activeBranchName: string;
  approvalRequired: boolean;
  branches: PipelineBranchRecord[];
  fallbackBranches: PipelineBranchFallbackRule[];
  buildSettings: PipelineBuildSettings;
  buildSettingsOpen: boolean;
  canRedo: boolean;
  canUndo: boolean;
  i18n: I18nApi;
  localDeploymentStatus: PipelineLocalDeploymentStatus;
  notionalStrip: string;
  projectPathSegments: string[];
  projectId: string;
  pipelineId: string;
  runtimeLabel: string;
  saveButtonState: PipelineSaveButtonState;
  existingSourceIds: string[];
  mappingBlueprints: PipelineMappingBlueprintDraft[];
  proposalTemplate: string;
  tab: PipelineTab;
  versionControlLoading: boolean;
  versionControlMutating: boolean;
  onCreateBranch: (name: string, globalBranchName?: string) => Promise<boolean>;
  onCreateProposal: (title: string, description: string) => Promise<boolean>;
  onArchiveBranch: (branchName: string) => Promise<boolean>;
  onDeploy: (initialTab?: PipelineDeployPanelEntryTab) => void;
  onExportPipeline: () => void;
  onSave: () => void;
  onImportMappingBlueprint: (draft: PipelineMappingBlueprintDraft) => void;
  onMaterializeMappingBlueprint: (draftId: string) => Promise<void>;
  onRestoreBranch: (branchName: string) => Promise<boolean>;
  onRedo: () => boolean;
  onSaveBuildSettings: (settings: PipelineBuildSettings) => Promise<boolean>;
  onResourceMetadataSaved?: (version: PipelineWorkspaceResourceVersion, previousUpdatedAt: string) => void;
  onBuildSettingsOpenChange: (open: boolean) => void;
  onSaveGovernanceSettings: (settings: {
    protectedBranches: string[];
    fallbackBranches: PipelineBranchFallbackRule[];
    approvalRequired: boolean;
    proposalTemplate: string;
  }) => Promise<boolean>;
  onSwitchBranch: (branchName: string) => boolean;
  onTabChange: (tab: PipelineTab) => void;
  onUndo: () => boolean;
}) {
  const [branchDialogOpen, setBranchDialogOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [mappingImportOpen, setMappingImportOpen] = useState(false);
  const [mappingMaterializing, setMappingMaterializing] = useState(false);
  const [manageBranchesOpen, setManageBranchesOpen] = useState(false);
  const [proposalDialogOpen, setProposalDialogOpen] = useState(false);
  const activeMapping = mappingBlueprints.find((draft) => draft.status === "prepared") ?? mappingBlueprints[0] ?? null;
  const activeBranchProtected = branches.some((branch) =>
    branch.name === activeBranchName && branch.protected);
  const deploymentBusy = deployStarting || localDeploymentStatus === "running";
  const deployLabel = i18n.t(deploymentBusy
    ? "pipeline.deploying"
    : activeBranchName === "main" ? "pipeline.deploy" : "pipeline.deploy.branchBuild");
  const saveLabel = activeBranchProtected ? i18n.t("pipeline.branch.protectedSave") : saveButtonState.label;
  const buildStatus = pipelineBuildStatusPresentation(localDeploymentStatus);
  const buildStatusLabel = i18n.t(buildStatus.labelKey);
  const projectPathKey = projectPathSegments.join("\u001f");
  const pipelineCreated = Boolean(projectId && pipelineId);
  const draftCanPersist = pipelineDraftCanPersist(projectId, pipelineId);
  const handlersRef = useRef<PipelineProjectBarHandlers>({ onDeploy, onExportPipeline, onSave, onTabChange });
  handlersRef.current = { onDeploy, onExportPipeline, onSave, onTabChange };

  const crumb = useMemo(() => (
    <div className="pipeline-context-crumb">
      <div className="pipeline-context-path">
        <Icon aria-hidden="true" icon="folder-close" size={14} />
        {projectPathSegments.map((segment, index) => (
          <span className="pipeline-context-path__segment" key={`${segment}-${index}`}>
            {index > 0 ? <Icon aria-hidden="true" icon="chevron-right" size={10} /> : null}
            {index === projectPathSegments.length - 1 ? <strong title={segment}>{segment}</strong> : <span title={segment}>{segment}</span>}
          </span>
        ))}
      </div>
    </div>
  ), [i18n, projectPathKey]);

  const menu = useMemo(() => (
    <div
      aria-label={i18n.t("pipeline.menuAria")}
      className="pipeline-context-menu"
      data-active-tab={tab}
    >
      <div className="pipeline-context-menu__items">
        {pipelineCreated ? (
          <>
            <Popover
              content={(
                <Menu>
                  {branches.filter((branch) => branch.status === "active").map((branch) => (
                    <MenuItem
                      aria-current={branch.name === activeBranchName ? "true" : undefined}
                      icon={branch.name === activeBranchName ? "tick" : "git-branch"}
                      key={branch.name}
                      onClick={() => onSwitchBranch(branch.name)}
                      text={branch.name}
                    />
                  ))}
                  <MenuDivider />
                  <MenuItem
                    icon="add"
                    onClick={() => setBranchDialogOpen(true)}
                    text={i18n.t("pipeline.branch.create")}
                  />
                </Menu>
              )}
              placement="bottom-start"
            >
              <Button
                aria-label={activeBranchName}
                className="pipeline-context-branch-button"
                icon="git-branch"
                disabled={versionControlMutating}
                loading={versionControlLoading}
                rightIcon="caret-down"
                small
                title={activeBranchName}
              >
                <span className="pipeline-context-branch-name">
                  {pipelineCompactBranchName(activeBranchName)}
                </span>
              </Button>
            </Popover>
            <ButtonGroup aria-label={i18n.t("pipeline.tabsAria")} className="pipeline-context-menu__tabs" minimal>
              {(["graph", "proposals", "history"] as const).map((target) => (
                <Button active={tab === target} aria-pressed={tab === target} key={target} onClick={() => handlersRef.current.onTabChange(target)} small title={i18n.t(`pipeline.tab.${target}`)}>
                  {i18n.t(`pipeline.tab.${target}`)}
                </Button>
              ))}
            </ButtonGroup>
            <div className="pipeline-context-menu__tab-picker">
              <Popover
                placement="bottom-start"
                content={(
                  <Menu>
                    {(["graph", "proposals", "history"] as const).map((target) => (
                      <MenuItem
                        aria-current={tab === target ? "page" : undefined}
                        icon={tab === target ? "tick" : "blank"}
                        key={target}
                        onClick={() => handlersRef.current.onTabChange(target)}
                        text={i18n.t(`pipeline.tab.${target}`)}
                      />
                    ))}
                  </Menu>
                )}
              >
                <Button
                  aria-label={i18n.t("pipeline.tabsAria")}
                  icon="more"
                  minimal
                  small
                  title={i18n.t("pipeline.tabsAria")}
                />
              </Popover>
            </div>
          </>
        ) : null}
      </div>
    </div>
  ), [activeBranchName, branches, i18n, onSwitchBranch, pipelineCreated, tab, versionControlLoading, versionControlMutating]);

  const actions = useMemo(() => {
    const undoDisabled = !canUndo || activeBranchProtected || tab !== "graph";
    const redoDisabled = !canRedo || activeBranchProtected || tab !== "graph";
    const buildsLabel = `${i18n.t("pipeline.buildStatus.title")}: ${buildStatusLabel}`;
    const settingsItems = (
      <>
        <MenuItem icon="git-branch" text={i18n.t("pipeline.branch.manage.title")} onClick={() => setManageBranchesOpen(true)} />
        <MenuDivider />
        <MenuItem
          disabled={activeBranchProtected || saveButtonState.disabled}
          icon="import"
          text={i18n.t("pipeline.mappingImport.action")}
          onClick={() => setMappingImportOpen(true)}
        />
        <MenuItem icon="export" text={i18n.t("pipeline.export.action")} onClick={() => handlersRef.current.onExportPipeline()} />
        <MenuItem
          disabled={!activeMapping || mappingMaterializing || activeBranchProtected || saveButtonState.disabled}
          icon="build"
          text={i18n.t("pipeline.mappingImport.materialize")}
          onClick={() => {
            if (!activeMapping) return;
            setMappingMaterializing(true);
            void onMaterializeMappingBlueprint(activeMapping.id).finally(() => setMappingMaterializing(false));
          }}
        />
      </>
    );
    return (
      <div className="pipeline-context-actions">
        {pipelineCreated ? (
          <>
            <ButtonGroup aria-label={i18n.t("pipeline.history.controls")} className="pipeline-context-actions__wide" minimal>
              <Tooltip content={i18n.t("pipeline.undo")}>
                <Button
                  aria-label={i18n.t("pipeline.undo")}
                  disabled={undoDisabled}
                  icon="undo"
                  onClick={onUndo}
                  small
                />
              </Tooltip>
              <Tooltip content={i18n.t("pipeline.redo")}>
                <Button
                  aria-label={i18n.t("pipeline.redo")}
                  disabled={redoDisabled}
                  icon="redo"
                  onClick={onRedo}
                  small
                />
              </Tooltip>
            </ButtonGroup>
            <Popover
              className="pipeline-context-actions__wide"
              content={<Menu>{settingsItems}</Menu>}
              placement="bottom-end"
            >
              <Button aria-label={i18n.t("pipeline.settings")} icon="cog" minimal small>{i18n.t("pipeline.settings")}</Button>
            </Popover>
            <Tooltip content={activeBranchProtected
              ? i18n.t("pipeline.branch.readOnlyDescription")
              : saveButtonState.disabled
                ? i18n.t("pipeline.notice.workspaceHydrationRequired")
                : ""}>
              <Button
                aria-label={saveLabel}
                disabled={saveButtonState.loading || saveButtonState.disabled || activeBranchProtected}
                icon={activeBranchProtected ? "lock" : saveButtonState.icon}
                intent={activeBranchProtected ? "none" : "success"}
                loading={saveButtonState.loading}
                onClick={() => handlersRef.current.onSave()}
                small
              >
                {saveLabel}
              </Button>
            </Tooltip>
            {activeBranchName !== "main" ? (
              <Button
                aria-label={i18n.t("pipeline.proposal.propose")}
                className="pipeline-context-actions__wide"
                disabled={versionControlMutating}
                icon="git-pull"
                onClick={() => setProposalDialogOpen(true)}
                small
              >
                {i18n.t("pipeline.proposal.propose")}
              </Button>
            ) : null}
            <Tooltip content={activeBranchName === "main"
              ? ""
              : i18n.t("pipeline.deploy.branchBuildDescription")}>
              <Button
                aria-label={deployLabel}
                disabled={deploymentBusy || saveButtonState.disabled}
                icon={deploymentBusy ? "refresh" : "cloud-upload"}
                loading={deployStarting}
                onClick={() => handlersRef.current.onDeploy()}
                small
              >
                {deployLabel}
              </Button>
            </Tooltip>
            <Tooltip className="pipeline-context-actions__wide" content={i18n.t("pipeline.buildSettings.title")}>
              <Button
                aria-label={i18n.t("pipeline.buildSettings.title")}
                disabled={activeBranchProtected}
                icon="cog"
                onClick={() => onBuildSettingsOpenChange(true)}
                small
              >
                {i18n.t("pipeline.buildSettings.title")}
              </Button>
            </Tooltip>
            <Tooltip className="pipeline-context-actions__wide" content={i18n.t("pipeline.buildStatus.openDescription")}>
              <Button
                aria-label={buildsLabel}
                icon={buildStatus.icon}
                intent={buildStatus.intent}
                minimal
                onClick={() => handlersRef.current.onDeploy("buildReport")}
                small
              >
                {i18n.t("pipeline.buildStatus.title")}
              </Button>
            </Tooltip>
            <Tooltip className="pipeline-context-actions__wide" content={i18n.t("pipeline.details.open")}>
              <Button
                aria-label={i18n.t("pipeline.details.share")}
                icon="share"
                minimal
                onClick={() => setDetailsOpen(true)}
                small
              >
                {i18n.t("pipeline.details.share")}
              </Button>
            </Tooltip>
            <Popover
              className="pipeline-context-actions__compact"
              content={(
                <Menu>
                  <MenuItem disabled={undoDisabled} icon="undo" text={i18n.t("pipeline.undo")} onClick={onUndo} />
                  <MenuItem disabled={redoDisabled} icon="redo" text={i18n.t("pipeline.redo")} onClick={onRedo} />
                  <MenuDivider />
                  <MenuItem icon="cog" text={i18n.t("pipeline.settings")}>{settingsItems}</MenuItem>
                  {activeBranchName !== "main" ? (
                    <MenuItem disabled={versionControlMutating} icon="git-pull" text={i18n.t("pipeline.proposal.propose")} onClick={() => setProposalDialogOpen(true)} />
                  ) : null}
                  <MenuItem disabled={activeBranchProtected} icon="cog" text={i18n.t("pipeline.buildSettings.title")} onClick={() => onBuildSettingsOpenChange(true)} />
                  <MenuItem icon={buildStatus.icon} text={buildsLabel} onClick={() => handlersRef.current.onDeploy("buildReport")} />
                  <MenuItem icon="share" text={i18n.t("pipeline.details.share")} onClick={() => setDetailsOpen(true)} />
                </Menu>
              )}
              placement="bottom-end"
            >
              <Button aria-label={i18n.t("pipeline.moreActions")} icon="more" minimal small title={i18n.t("pipeline.moreActions")} />
            </Popover>
          </>
        ) : draftCanPersist ? (
          <>
            <Tooltip content={saveButtonState.disabled
              ? i18n.t("pipeline.notice.workspaceHydrationRequired")
              : ""}>
              <Button
                aria-label={saveButtonState.label}
                disabled={saveButtonState.loading || saveButtonState.disabled}
                icon={saveButtonState.icon}
                intent="success"
                loading={saveButtonState.loading}
                onClick={() => handlersRef.current.onSave()}
                small
              >
                {saveButtonState.label}
              </Button>
            </Tooltip>
            <Button
              aria-label={deployLabel}
              disabled={deploymentBusy || saveButtonState.disabled}
              icon={deploymentBusy ? "refresh" : "cloud-upload"}
              loading={deployStarting}
              onClick={() => handlersRef.current.onDeploy()}
              small
            >
              {deployLabel}
            </Button>
          </>
        ) : null}
      </div>
    );
  }, [activeBranchName, activeBranchProtected, activeMapping, buildStatus.icon, buildStatus.intent, buildStatusLabel, canRedo, canUndo, deployLabel, deployStarting, deploymentBusy, draftCanPersist, i18n, mappingMaterializing, onBuildSettingsOpenChange, onExportPipeline, onMaterializeMappingBlueprint, onRedo, onUndo, pipelineCreated, pipelineId, saveButtonState.disabled, saveButtonState.icon, saveButtonState.label, saveButtonState.loading, saveLabel, tab, versionControlMutating]);

  useProductContextCrumb(crumb);
  useProductContextMenu(menu);
  useProductContextActions(actions);

  return (
    <>
      {branchDialogOpen ? (
        <Suspense fallback={null}>
          <LazyPipelineCreateBranchDialog
            i18n={i18n}
            isOpen
            onClose={() => setBranchDialogOpen(false)}
            onCreate={onCreateBranch}
          />
        </Suspense>
      ) : null}
      {buildSettingsOpen ? (
        <Suspense fallback={null}>
          <LazyPipelineBuildSettingsDialog
            i18n={i18n}
            isOpen
            mutating={versionControlMutating}
            settings={buildSettings}
            onClose={() => onBuildSettingsOpenChange(false)}
            onSave={onSaveBuildSettings}
          />
        </Suspense>
      ) : null}
      {detailsOpen ? (
        <Suspense fallback={null}>
          <LazyPipelineDetailsDrawer
            i18n={i18n}
            isOpen
            location={`/${projectPathSegments.join("/")}`}
            pipelineId={pipelineId}
            projectId={projectId}
            onClose={() => setDetailsOpen(false)}
            onResourceMetadataSaved={onResourceMetadataSaved}
          />
        </Suspense>
      ) : null}
      {proposalDialogOpen ? (
        <Suspense fallback={null}>
          <LazyPipelineCreateProposalDialog
            branchName={activeBranchName}
            i18n={i18n}
            initialDescription={proposalTemplate}
            isOpen
            onClose={() => setProposalDialogOpen(false)}
            onCreate={onCreateProposal}
          />
        </Suspense>
      ) : null}
      {manageBranchesOpen ? (
        <Suspense fallback={null}>
          <LazyPipelineManageBranchesDialog
            approvalRequired={approvalRequired}
            branches={branches}
            fallbackBranches={fallbackBranches}
            i18n={i18n}
            isOpen
            mutating={versionControlMutating}
            proposalTemplate={proposalTemplate}
            onArchive={onArchiveBranch}
            onClose={() => setManageBranchesOpen(false)}
            onRestore={onRestoreBranch}
            onSave={onSaveGovernanceSettings}
          />
        </Suspense>
      ) : null}
      {mappingImportOpen ? (
        <Suspense fallback={null}>
          <LazyPipelineMappingBlueprintImportDialog
            existingDraftIds={mappingBlueprints.map((draft) => draft.id)}
            existingSourceIds={existingSourceIds}
            i18n={i18n}
            isOpen
            pipelineId={pipelineId}
            projectId={projectId}
            onClose={() => setMappingImportOpen(false)}
            onImport={onImportMappingBlueprint}
          />
        </Suspense>
      ) : null}
    </>
  );
}

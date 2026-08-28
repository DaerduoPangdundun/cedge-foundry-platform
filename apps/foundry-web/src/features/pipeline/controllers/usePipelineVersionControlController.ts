import { useCallback, useEffect, useRef, useState } from "react";
import type {
  PipelineBranchFallbackRule,
  PipelineBranchRecord,
  PipelineProposalRecord,
  PipelineVersionControlState,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { ApiError } from "../../../shared/api";
import {
  loadPipelineVersionControlState,
  mutatePipelineVersionControlState
} from "../clients/pipelineWorkspaceClient";
import type { CanvasViewport } from "../core/pipelineTypes";
import type { PipelineWorkspaceViewState } from "../workspace/pipelineWorkspaceViewModel";
import type { PipelineWorkspaceSaveState } from "./usePipelineDeploymentController";
import { pipelineRemoteWorkspaceProjection } from "./usePipelineWorkspaceRemote";
import {
  pipelineWorkspaceHydrationBaseline,
  pipelineWorkspaceHydrationCanApply,
  type PipelineWorkspaceHydrationBaseline
} from "./pipelineWorkspaceHydrationGuard";

export interface PipelineVersionControlController {
  activeBranchName: string;
  activeBranchProtected: boolean;
  approvalRequired: boolean;
  branches: PipelineBranchRecord[];
  fallbackBranches: PipelineBranchFallbackRule[];
  loading: boolean;
  mutating: boolean;
  proposals: PipelineProposalRecord[];
  proposalTemplate: string;
  revisions: PipelineVersionControlState["revisions"];
  approveProposal: (proposalId: string) => Promise<boolean>;
  archiveBranch: (branchName: string) => Promise<boolean>;
  closeProposal: (proposalId: string) => Promise<boolean>;
  createBranch: (
    name: string,
    globalBranchNameOrSource?: string | { branchName: string; revisionId?: string },
    source?: { branchName: string; revisionId?: string }
  ) => Promise<boolean>;
  createProposal: (title: string, description: string) => Promise<boolean>;
  mergeProposal: (proposalId: string) => Promise<boolean>;
  restoreBranch: (branchName: string) => Promise<boolean>;
  revokeProposalApproval: (proposalId: string) => Promise<boolean>;
  saveCurrentBranch: (
    workspaceOverride?: PipelineWorkspaceState,
    options?: { silent?: boolean }
  ) => Promise<boolean>;
  setGovernanceSettings: (settings: {
    protectedBranches: string[];
    fallbackBranches: PipelineBranchFallbackRule[];
    approvalRequired: boolean;
    proposalTemplate: string;
  }) => Promise<boolean>;
  switchBranch: (branchName: string) => boolean;
}

export function pipelineVersionControlErrorNoticeKey(
  error: unknown
): "pipeline.versionControl.branchVersionConflict" | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = error.body;
  const message = body && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>).error
    : undefined;
  return typeof message === "string"
    && message.startsWith("pipeline branch ")
    && message.endsWith(" changed since it was loaded; reload before saving")
    ? "pipeline.versionControl.branchVersionConflict"
    : null;
}

export function usePipelineVersionControlController({
  acknowledgeWorkspaceSaved,
  activeProjectId,
  activeResourceId,
  applyWorkspaceView,
  currentPipelineWorkspace,
  getWorkspaceEditRevision,
  i18n,
  requestPipelineLayout,
  saveMainWorkspace,
  scopedPipelineUrl,
  setNotice,
  viewport,
  workspaceSaveState
}: {
  acknowledgeWorkspaceSaved: () => void;
  activeProjectId: string | null | undefined;
  activeResourceId: string | null | undefined;
  applyWorkspaceView: (view: PipelineWorkspaceViewState) => void;
  currentPipelineWorkspace: () => PipelineWorkspaceState | null;
  getWorkspaceEditRevision: () => number;
  i18n: I18nApi;
  requestPipelineLayout: () => void;
  saveMainWorkspace: (workspaceOverride?: PipelineWorkspaceState) => Promise<boolean>;
  scopedPipelineUrl: (path: string) => string;
  setNotice: (notice: string | null) => void;
  viewport: CanvasViewport;
  workspaceSaveState: PipelineWorkspaceSaveState;
}) {
  const [activeBranchName, setActiveBranchName] = useState(() => pipelineBranchNameFromLocation());
  const [state, setState] = useState<PipelineVersionControlState | null>(null);
  const [loading, setLoading] = useState(Boolean(activeProjectId && activeResourceId));
  const [mutating, setMutating] = useState(false);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const hydrationBaselineRef = useRef<PipelineWorkspaceHydrationBaseline | null>(null);
  const bindingKey = [activeProjectId ?? "", activeResourceId ?? ""].join(":");
  const hydrationBaseline = pipelineWorkspaceHydrationBaseline(
    hydrationBaselineRef.current,
    bindingKey,
    getWorkspaceEditRevision()
  );
  hydrationBaselineRef.current = hydrationBaseline;

  const applyBranchWorkspace = useCallback((branch: PipelineBranchRecord) => {
    applyWorkspaceView(pipelineRemoteWorkspaceProjection(branch.workspace, viewportRef.current).view);
    acknowledgeWorkspaceSaved();
    setActiveBranchName(branch.name);
    writePipelineBranchNameToLocation(branch.name);
    requestPipelineLayout();
  }, [
    acknowledgeWorkspaceSaved,
    applyWorkspaceView,
    requestPipelineLayout
  ]);

  const refresh = useCallback(async (
    preferredBranchName?: string,
    requestedEditRevision?: number
  ) => {
    if (!activeProjectId || !activeResourceId) {
      setState(null);
      setActiveBranchName("main");
      return null;
    }
    setLoading(true);
    try {
      const response = await loadPipelineVersionControlState(scopedPipelineUrl);
      setState(response.state);
      const requestedBranch = preferredBranchName ?? pipelineBranchNameFromLocation();
      const selected = response.state.branches.find((branch) =>
        branch.name === requestedBranch && branch.status === "active");
      if (
        selected
        && selected.name !== "main"
        && (
          requestedEditRevision === undefined
          || pipelineWorkspaceHydrationCanApply(
            { bindingKey, editRevision: requestedEditRevision },
            getWorkspaceEditRevision()
          )
        )
      ) {
        applyBranchWorkspace(selected);
      }
      else if (!selected) writePipelineBranchNameToLocation("main");
      return response.state;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("pipeline.versionControl.loadFailed"));
      return null;
    } finally {
      setLoading(false);
    }
  }, [
    activeProjectId,
    activeResourceId,
    applyBranchWorkspace,
    bindingKey,
    getWorkspaceEditRevision,
    i18n,
    scopedPipelineUrl,
    setNotice
  ]);

  useEffect(() => {
    void refresh(undefined, hydrationBaseline.editRevision);
  }, [hydrationBaseline.editRevision, refresh]);

  const mutate = useCallback(async (
    request: Parameters<typeof mutatePipelineVersionControlState>[1]
  ) => {
    setMutating(true);
    try {
      const response = await mutatePipelineVersionControlState(scopedPipelineUrl, request);
      setState(response.state);
      return response.state;
    } catch (error) {
      const noticeKey = pipelineVersionControlErrorNoticeKey(error);
      setNotice(noticeKey
        ? i18n.t(noticeKey)
        : error instanceof Error ? error.message : i18n.t("pipeline.versionControl.mutationFailed"));
      return null;
    } finally {
      setMutating(false);
    }
  }, [i18n, scopedPipelineUrl, setNotice]);

  const saveCurrentBranch = useCallback(async (
    workspaceOverride?: PipelineWorkspaceState,
    options: { silent?: boolean } = {}
  ) => {
    const activeBranch = state?.branches.find((branch) => branch.name === activeBranchName);
    if (activeBranch?.protected) {
      setNotice(i18n.t("pipeline.branch.readOnlyDescription"));
      return false;
    }
    if (activeBranchName === "main") {
      const saved = await saveMainWorkspace(workspaceOverride);
      if (saved) await refresh("main");
      return saved;
    }
    if (!activeBranch) {
      setNotice(i18n.t("pipeline.versionControl.loadFailed"));
      return false;
    }
    const workspace = workspaceOverride ?? currentPipelineWorkspace();
    if (!workspace) {
      setNotice(i18n.t("pipeline.versionControl.workspaceRequired"));
      return false;
    }
    const nextState = await mutate({
      operation: "saveBranch",
      branchName: activeBranchName,
      expectedHeadRevisionId: activeBranch.headRevisionId,
      workspace
    });
    if (!nextState) return false;
    acknowledgeWorkspaceSaved();
    if (!options.silent) {
      setNotice(i18n.t("pipeline.versionControl.branchSaved", { branch: activeBranchName }));
    }
    return true;
  }, [
    acknowledgeWorkspaceSaved,
    activeBranchName,
    currentPipelineWorkspace,
    i18n,
    mutate,
    refresh,
    saveMainWorkspace,
    setNotice,
    state?.branches
  ]);

  const switchBranch = useCallback((branchName: string) => {
    if (branchName === activeBranchName) return true;
    if (workspaceSaveState !== "saved") {
      setNotice(i18n.t("pipeline.versionControl.saveBeforeSwitch"));
      return false;
    }
    const branch = state?.branches.find((candidate) =>
      candidate.name === branchName && candidate.status === "active");
    if (!branch) return false;
    applyBranchWorkspace(branch);
    setNotice(null);
    return true;
  }, [
    activeBranchName,
    applyBranchWorkspace,
    i18n,
    setNotice,
    state?.branches,
    workspaceSaveState
  ]);

  const createBranch = useCallback(async (
    name: string,
    globalBranchNameOrSource?: string | { branchName: string; revisionId?: string },
    explicitSource?: { branchName: string; revisionId?: string }
  ) => {
    const globalBranchName = typeof globalBranchNameOrSource === "string"
      ? globalBranchNameOrSource
      : undefined;
    const source = typeof globalBranchNameOrSource === "object"
      ? globalBranchNameOrSource
      : explicitSource;
    if (workspaceSaveState !== "saved" && !await saveCurrentBranch()) return false;
    const nextState = await mutate({
      operation: "createBranch",
      name,
      ...(globalBranchName?.trim() ? { globalBranchName: globalBranchName.trim() } : {}),
      fromBranch: source?.branchName ?? activeBranchName,
      ...(source?.revisionId ? { fromRevisionId: source.revisionId } : {})
    });
    const branch = nextState?.branches.find((candidate) => candidate.name === name.trim());
    if (!branch) return false;
    applyBranchWorkspace(branch);
    setNotice(i18n.t("pipeline.versionControl.branchCreated", { branch: branch.name }));
    return true;
  }, [
    activeBranchName,
    applyBranchWorkspace,
    i18n,
    mutate,
    saveCurrentBranch,
    setNotice,
    workspaceSaveState
  ]);

  const createProposal = useCallback(async (title: string, description: string) => {
    if (activeBranchName === "main") {
      setNotice(i18n.t("pipeline.versionControl.proposeFromBranch"));
      return false;
    }
    if (workspaceSaveState !== "saved" && !await saveCurrentBranch()) return false;
    const nextState = await mutate({
      operation: "createProposal",
      title,
      description,
      sourceBranch: activeBranchName,
      targetBranch: "main"
    });
    if (!nextState) return false;
    setNotice(i18n.t("pipeline.versionControl.proposalCreated"));
    return true;
  }, [
    activeBranchName,
    i18n,
    mutate,
    saveCurrentBranch,
    setNotice,
    workspaceSaveState
  ]);

  const mergeProposal = useCallback(async (proposalId: string) => {
    const nextState = await mutate({ operation: "mergeProposal", proposalId });
    if (!nextState) return false;
    const main = nextState.branches.find((branch) => branch.name === "main");
    if (activeBranchName === "main" && main) applyBranchWorkspace(main);
    setNotice(i18n.t("pipeline.versionControl.proposalMerged"));
    return true;
  }, [activeBranchName, applyBranchWorkspace, i18n, mutate, setNotice]);

  const closeProposal = useCallback(async (proposalId: string) => {
    const nextState = await mutate({ operation: "closeProposal", proposalId });
    if (!nextState) return false;
    setNotice(i18n.t("pipeline.versionControl.proposalClosed"));
    return true;
  }, [i18n, mutate, setNotice]);

  const approveProposal = useCallback(async (proposalId: string) => {
    const nextState = await mutate({ operation: "approveProposal", proposalId });
    if (!nextState) return false;
    setNotice(i18n.t("pipeline.versionControl.proposalApproved"));
    return true;
  }, [i18n, mutate, setNotice]);

  const revokeProposalApproval = useCallback(async (proposalId: string) => {
    const nextState = await mutate({ operation: "revokeProposalApproval", proposalId });
    if (!nextState) return false;
    setNotice(i18n.t("pipeline.versionControl.proposalApprovalRevoked"));
    return true;
  }, [i18n, mutate, setNotice]);

  const archiveBranch = useCallback(async (branchName: string) => {
    const nextState = await mutate({ operation: "archiveBranch", branchName });
    if (!nextState) return false;
    if (branchName === activeBranchName) {
      const main = nextState.branches.find((branch) => branch.name === "main");
      if (main) applyBranchWorkspace(main);
    }
    setNotice(i18n.t("pipeline.versionControl.branchArchived", { branch: branchName }));
    return true;
  }, [activeBranchName, applyBranchWorkspace, i18n, mutate, setNotice]);

  const restoreBranch = useCallback(async (branchName: string) => {
    const nextState = await mutate({ operation: "restoreBranch", branchName });
    if (!nextState) return false;
    setNotice(i18n.t("pipeline.versionControl.branchRestored", { branch: branchName }));
    return true;
  }, [i18n, mutate, setNotice]);

  const setGovernanceSettings = useCallback(async (settings: {
    protectedBranches: string[];
    fallbackBranches: PipelineBranchFallbackRule[];
    approvalRequired: boolean;
    proposalTemplate: string;
  }) => {
    const nextState = await mutate({
      operation: "setGovernanceSettings",
      ...settings
    });
    if (!nextState) return false;
    setNotice(i18n.t("pipeline.versionControl.governanceSaved"));
    return true;
  }, [i18n, mutate, setNotice]);

  return {
    activeBranchName,
    activeBranchProtected: state?.branches.some((branch) =>
      branch.name === activeBranchName && branch.protected) ?? false,
    approvalRequired: state?.approvalRequired ?? false,
    approveProposal,
    archiveBranch,
    branches: state?.branches ?? [],
    fallbackBranches: state?.fallbackBranches ?? [],
    closeProposal,
    createBranch,
    createProposal,
    loading,
    mergeProposal,
    mutating,
    proposals: state?.proposals ?? [],
    proposalTemplate: state?.proposalTemplate ?? "",
    revisions: state?.revisions ?? [],
    restoreBranch,
    revokeProposalApproval,
    saveCurrentBranch,
    setGovernanceSettings,
    switchBranch
  } satisfies PipelineVersionControlController;
}

export function pipelineBranchNameFromLocation(): string {
  if (typeof window === "undefined") return "main";
  return new URL(window.location.href).searchParams.get("branch")?.trim() || "main";
}

export function writePipelineBranchNameToLocation(branchName: string): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (branchName === "main") url.searchParams.delete("branch");
  else url.searchParams.set("branch", branchName);
  window.history.replaceState(null, "", url);
}

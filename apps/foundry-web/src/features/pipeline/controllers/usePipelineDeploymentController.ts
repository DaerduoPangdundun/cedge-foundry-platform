import {
  useCallback,
  useEffect,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";
import type {
  PipelineDeploymentScope,
  PipelineWorkspaceDeployResponse,
  PipelineWorkspaceResponse,
  PipelineWorkspaceState
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { ApiError } from "../../../shared/api";
import { pipelineDeploymentStatusAfterLocalChange } from "../workspace/pipelineWorkspacePersistence";
import type { PipelineDeploymentRecord, PipelineLocalDeploymentStatus } from "../core/pipelineTypes";

export type PipelineWorkspaceSaveState = "dirty" | "saving" | "saved";
export type PipelineDeploymentRunningStage = "initializing" | "building";

export interface PipelineDeploymentRunMetadata {
  completedAt: string | null;
  elapsedMs: number;
  executionId?: string | null;
  startedAt: string | null;
}

export interface PipelineDeploymentBranchContext {
  branchName: string;
  expectedBranchHeadRevisionId: string;
}

export interface PipelineSaveButtonLabels {
  save: string;
  saved: string;
  saving: string;
}

export interface PipelineSaveButtonState {
  disabled?: boolean;
  icon: "floppy-disk" | "refresh" | "tick-circle";
  label: string;
  loading: boolean;
}

export interface PipelineMissingWorkspaceSaveResult {
  noticeKey: "pipeline.notice.savedLocally";
  workspaceSaveState: PipelineWorkspaceSaveState;
}

export interface PipelineBlockedWorkspaceSaveResult {
  noticeKey: "pipeline.notice.workspaceHydrationRequired";
  workspaceSaveState: "dirty";
}

const PIPELINE_WORKSPACE_VERSION_CONFLICT_MESSAGE =
  "pipeline workspace changed since it was loaded; reload before saving";

export function pipelineWorkspacePersistenceErrorNoticeKey(
  error: unknown
): "pipeline.notice.workspaceVersionConflict" | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = error.body;
  const message = body && typeof body === "object" && !Array.isArray(body)
    ? (body as Record<string, unknown>).error
    : undefined;
  return message === PIPELINE_WORKSPACE_VERSION_CONFLICT_MESSAGE
    ? "pipeline.notice.workspaceVersionConflict"
    : null;
}

export interface UsePipelineDeploymentControllerInput {
  buildOutputLabel: string;
  canPublishOntology: boolean;
  createMissingWorkspace?: (deploymentStatus: PipelineLocalDeploymentStatus) => Promise<PipelineWorkspaceState | null>;
  createWorkspace: (deploymentStatus: PipelineLocalDeploymentStatus) => PipelineWorkspaceState | null;
  deployRemoteWorkspace: (
    workspace: PipelineWorkspaceState,
    scope?: PipelineDeploymentScope,
    branch?: PipelineDeploymentBranchContext
  ) => Promise<PipelineWorkspaceDeployResponse>;
  i18n: I18nApi;
  deployment: PipelineDeploymentRecord | null;
  localDeploymentStatus: PipelineLocalDeploymentStatus;
  onNotice: (notice: string | null) => void;
  onRunningChange: Dispatch<SetStateAction<boolean>>;
  onWorkspacePersisted?: (
    workspace: PipelineWorkspaceState,
    response: PipelineWorkspaceResponse | PipelineWorkspaceDeployResponse
  ) => void;
  saveRemoteWorkspace: (workspace: PipelineWorkspaceState) => Promise<PipelineWorkspaceResponse>;
  savedWorkspaceRevision?: number;
  workspacePersistenceReady?: boolean;
  setDeployment: Dispatch<SetStateAction<PipelineDeploymentRecord | null>>;
  setLocalDeploymentStatus: Dispatch<SetStateAction<PipelineLocalDeploymentStatus>>;
}

export interface PipelineDeploymentController {
  acknowledgeWorkspaceSaved: () => void;
  buildNotice: string | null;
  deploymentError: string | null;
  deployPanelLoading: boolean;
  deployStarting: boolean;
  deploymentRun: PipelineDeploymentRunMetadata;
  deploymentRunningStage: PipelineDeploymentRunningStage;
  markDeploymentDirtyIfBuilt: () => void;
  markWorkspaceDirty: () => void;
  resetDeploymentTransientState: () => void;
  savePipelineWorkspace: (workspaceOverride?: PipelineWorkspaceState) => Promise<boolean>;
  setBuildNotice: Dispatch<SetStateAction<string | null>>;
  startDeployPanelLoading: () => void;
  startLocalOutputDeployment: (
    scope?: PipelineDeploymentScope,
    branch?: PipelineDeploymentBranchContext
  ) => void;
  workspaceSaveState: PipelineWorkspaceSaveState;
}

export function pipelineDeploymentSaveButtonState(
  workspaceSaveState: PipelineWorkspaceSaveState,
  labels: PipelineSaveButtonLabels
): PipelineSaveButtonState {
  if (workspaceSaveState === "saved") {
    return {
      icon: "tick-circle",
      label: labels.saved,
      loading: false
    };
  }
  if (workspaceSaveState === "saving") {
    return {
      icon: "refresh",
      label: labels.saving,
      loading: true
    };
  }
  return {
    icon: "floppy-disk",
    label: labels.save,
    loading: false
  };
}

export function pipelineMissingWorkspaceSaveResult(): PipelineMissingWorkspaceSaveResult {
  return {
    noticeKey: "pipeline.notice.savedLocally",
    workspaceSaveState: "dirty"
  };
}

export function pipelineBlockedWorkspaceSaveResult(): PipelineBlockedWorkspaceSaveResult {
  return {
    noticeKey: "pipeline.notice.workspaceHydrationRequired",
    workspaceSaveState: "dirty"
  };
}

export function pipelineWorkspaceSaveStateAfterEdit(): PipelineWorkspaceSaveState {
  return "dirty";
}

export function pipelineDeploymentStatusAfterPersistedResult(
  localStatus: PipelineLocalDeploymentStatus,
  persistedStatus: PipelineDeploymentRecord["status"] | undefined
): PipelineLocalDeploymentStatus {
  if (localStatus !== "running" || !persistedStatus || persistedStatus === "running") return localStatus;
  return persistedStatus;
}

export function pipelineDeploymentRequiresOntologyPublication(
  workspace: PipelineWorkspaceState,
  scope?: PipelineDeploymentScope
): boolean {
  const selectedOutputIds = scope?.mode === "selectedOutputs" ? new Set(scope.outputIds) : null;
  const publishesObjectType = workspace.localOutputs.some((output) =>
    Boolean(output.ontologyOutput) && (!selectedOutputIds || selectedOutputIds.has(output.id))
  );
  return publishesObjectType || Boolean(workspace.ontologyLinkOutputs?.length);
}

export function usePipelineDeploymentController({
  buildOutputLabel,
  canPublishOntology,
  createMissingWorkspace,
  createWorkspace,
  deployment,
  deployRemoteWorkspace,
  i18n,
  localDeploymentStatus,
  onNotice,
  onRunningChange,
  onWorkspacePersisted,
  saveRemoteWorkspace,
  savedWorkspaceRevision = 0,
  workspacePersistenceReady = true,
  setDeployment,
  setLocalDeploymentStatus
}: UsePipelineDeploymentControllerInput): PipelineDeploymentController {
  const [buildNotice, setBuildNotice] = useState<string | null>(null);
  const [deploymentError, setDeploymentError] = useState<string | null>(null);
  const [workspaceSaveState, setWorkspaceSaveState] = useState<PipelineWorkspaceSaveState>("dirty");
  const [deployPanelLoading, setDeployPanelLoading] = useState(false);
  const [deployStarting, setDeployStarting] = useState(false);
  const [deploymentRun, setDeploymentRun] = useState<PipelineDeploymentRunMetadata>({
    completedAt: deployment?.deployedAt ?? null,
    elapsedMs: deployment?.durationMs ?? 0,
    executionId: deployment?.executionId ?? null,
    startedAt: deployment?.startedAt ?? null
  });
  const [deploymentRunningStage, setDeploymentRunningStage] = useState<PipelineDeploymentRunningStage>("initializing");

  useEffect(() => {
    if (savedWorkspaceRevision > 0) setWorkspaceSaveState("saved");
  }, [savedWorkspaceRevision]);

  const resetDeploymentTransientState = useCallback(() => {
    setDeployPanelLoading(false);
    setDeployStarting(false);
    setDeploymentRunningStage("initializing");
    setDeploymentError(null);
    setDeploymentRun((current) => ({
      completedAt: deployment?.deployedAt ?? current.completedAt,
      elapsedMs: deployment?.durationMs ?? current.elapsedMs,
      executionId: deployment?.executionId ?? current.executionId ?? null,
      startedAt: deployment?.startedAt ?? current.startedAt
    }));
  }, [deployment?.deployedAt, deployment?.durationMs, deployment?.executionId, deployment?.startedAt]);

  const markDeploymentDirtyIfBuilt = useCallback(() => {
    setLocalDeploymentStatus(pipelineDeploymentStatusAfterLocalChange);
    setDeployment((current) => current ? { ...current, status: pipelineDeploymentStatusAfterLocalChange(current.status) } : current);
    setWorkspaceSaveState("dirty");
    setBuildNotice(null);
  }, [setDeployment, setLocalDeploymentStatus]);
  const markWorkspaceDirty = useCallback(() => {
    setWorkspaceSaveState(pipelineWorkspaceSaveStateAfterEdit());
  }, []);
  const acknowledgeWorkspaceSaved = useCallback(() => {
    setWorkspaceSaveState("saved");
  }, []);

  const savePipelineWorkspace = useCallback(async (workspaceOverride?: PipelineWorkspaceState) => {
    if (!workspacePersistenceReady) {
      const result = pipelineBlockedWorkspaceSaveResult();
      onNotice(i18n.t(result.noticeKey));
      setWorkspaceSaveState(result.workspaceSaveState);
      return false;
    }
    const nextDeploymentStatus = pipelineDeploymentStatusAfterLocalChange(localDeploymentStatus);
    setWorkspaceSaveState("saving");
    setLocalDeploymentStatus(nextDeploymentStatus);
    setDeployment((current) => current ? { ...current, status: nextDeploymentStatus } : { status: nextDeploymentStatus });
    let workspace = workspaceOverride ?? createWorkspace(nextDeploymentStatus);
    if (!workspace && createMissingWorkspace) {
      workspace = await createMissingWorkspace(nextDeploymentStatus);
    }
    if (!workspace) {
      const result = pipelineMissingWorkspaceSaveResult();
      onNotice(i18n.t(result.noticeKey));
      setWorkspaceSaveState(result.workspaceSaveState);
      return false;
    }
    try {
      const response = await saveRemoteWorkspace(workspace);
      onWorkspacePersisted?.(workspace, response);
      onNotice(null);
      setWorkspaceSaveState("saved");
      return true;
    } catch (err) {
      const noticeKey = pipelineWorkspacePersistenceErrorNoticeKey(err);
      onNotice(noticeKey
        ? i18n.t(noticeKey)
        : err instanceof Error ? err.message : i18n.t("pipeline.notice.runFailed"));
      setWorkspaceSaveState("dirty");
      return false;
    }
  }, [
    createMissingWorkspace,
    createWorkspace,
    i18n,
    localDeploymentStatus,
    onNotice,
    onWorkspacePersisted,
    saveRemoteWorkspace,
    setDeployment,
    setLocalDeploymentStatus,
    workspacePersistenceReady
  ]);

  const startDeployPanelLoading = useCallback(() => {
    setDeployPanelLoading(true);
  }, []);

  const startLocalOutputDeployment = useCallback((
    scope?: PipelineDeploymentScope,
    branch?: PipelineDeploymentBranchContext
  ) => {
    if (!workspacePersistenceReady) {
      onNotice(i18n.t("pipeline.notice.workspaceHydrationRequired"));
      return;
    }
    const startedAt = new Date().toISOString();
    setDeployPanelLoading(false);
    setDeployStarting(true);
    setLocalDeploymentStatus("running");
    setDeployment({
      status: "running",
      ...(scope ? { scope } : {})
    });
    setDeploymentRun({
      completedAt: null,
      elapsedMs: 0,
      executionId: null,
      startedAt
    });
    setDeploymentRunningStage("initializing");
    onRunningChange(true);
    onNotice(null);
    setBuildNotice(null);
    setDeploymentError(null);
    void (async () => {
      let workspace = createWorkspace("running");
      if (!workspace && createMissingWorkspace) {
        workspace = await createMissingWorkspace("running");
      }
      if (!workspace) {
        throw new Error(i18n.t("pipeline.notice.savedLocally"));
      }
      if (!canPublishOntology && pipelineDeploymentRequiresOntologyPublication(workspace, scope)) {
        throw new Error("Publishing Pipeline ontology outputs requires ontology.edit, ontology.review, and ontology.publish for the current project.");
      }
      setDeploymentRunningStage("building");
      const response = await deployRemoteWorkspace(workspace, scope, branch);
      onWorkspacePersisted?.(workspace, response);
      const completedAt = response.deployment.deployedAt ?? new Date().toISOString();
      setDeployment(response.deployment);
      setLocalDeploymentStatus(response.deployment.status);
      setDeploymentRun((current) => ({
        ...current,
        completedAt,
        elapsedMs: response.deployment.durationMs
          ?? Math.max(0, Date.parse(completedAt) - Date.parse(startedAt)),
        executionId: response.deployment.executionId ?? null,
        startedAt: response.deployment.startedAt ?? current.startedAt
      }));
      onNotice(i18n.t("pipeline.deployPanel.successNotice"));
      setBuildNotice(i18n.t("pipeline.deployPanel.buildCompleteNotice", {
        output: buildOutputLabel
      }));
      setDeploymentError(null);
      setWorkspaceSaveState("saved");
    })()
      .catch((err) => {
        const deploymentErrorMessage = err instanceof Error
          ? err.message
          : i18n.t("pipeline.notice.runFailed");
        setLocalDeploymentStatus("dirty");
        setDeployment((current) => current ? { ...current, status: "dirty" } : { status: "dirty" });
        setDeploymentError(deploymentErrorMessage);
        const noticeKey = pipelineWorkspacePersistenceErrorNoticeKey(err);
        onNotice(noticeKey
          ? i18n.t(noticeKey)
          : deploymentErrorMessage);
      })
      .finally(() => {
        setDeployStarting(false);
        onRunningChange(false);
      });
  }, [
    buildOutputLabel,
    canPublishOntology,
    createMissingWorkspace,
    createWorkspace,
    deployRemoteWorkspace,
    i18n,
    onNotice,
    onRunningChange,
    onWorkspacePersisted,
    setDeployment,
    setLocalDeploymentStatus,
    workspacePersistenceReady
  ]);

  useEffect(() => {
    if (!deployPanelLoading) return undefined;
    const timer = window.setTimeout(() => setDeployPanelLoading(false), 700);
    return () => window.clearTimeout(timer);
  }, [deployPanelLoading]);

  useEffect(() => {
    const reconciledStatus = pipelineDeploymentStatusAfterPersistedResult(
      localDeploymentStatus,
      deployment?.status
    );
    if (reconciledStatus === localDeploymentStatus) return;
    setLocalDeploymentStatus(reconciledStatus);
    setDeployStarting(false);
    onRunningChange(false);
  }, [
    deployment?.status,
    localDeploymentStatus,
    onRunningChange,
    setLocalDeploymentStatus
  ]);

  useEffect(() => {
    if (deployStarting || localDeploymentStatus === "running") return;
    setDeploymentRun((current) => ({
      completedAt: deployment?.deployedAt ?? current.completedAt,
      elapsedMs: deployment?.durationMs ?? current.elapsedMs,
      executionId: deployment?.executionId ?? current.executionId ?? null,
      startedAt: deployment?.startedAt ?? current.startedAt
    }));
  }, [
    deployStarting,
    deployment?.deployedAt,
    deployment?.durationMs,
    deployment?.executionId,
    deployment?.startedAt,
    localDeploymentStatus
  ]);

  useEffect(() => {
    if (!deploymentRun.startedAt || (!deployStarting && localDeploymentStatus !== "running")) return undefined;
    const startedMs = Date.parse(deploymentRun.startedAt);
    if (!Number.isFinite(startedMs)) return undefined;
    const updateElapsed = () => setDeploymentRun((current) => ({
      ...current,
      elapsedMs: Math.max(0, Date.now() - startedMs)
    }));
    updateElapsed();
    const timer = window.setInterval(updateElapsed, 500);
    return () => window.clearInterval(timer);
  }, [deployStarting, deploymentRun.startedAt, localDeploymentStatus]);

  return {
    acknowledgeWorkspaceSaved,
    buildNotice,
    deploymentError,
    deployPanelLoading,
    deployStarting,
    deploymentRun,
    deploymentRunningStage,
    markDeploymentDirtyIfBuilt,
    markWorkspaceDirty,
    resetDeploymentTransientState,
    savePipelineWorkspace,
    setBuildNotice,
    startDeployPanelLoading,
    startLocalOutputDeployment,
    workspaceSaveState
  };
}

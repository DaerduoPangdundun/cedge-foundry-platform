import { useEffect, useMemo, useState } from "react";
import type {
  ModelStudioModelRecord,
  ModelStudioModelVersionRecord,
  ModelStudioTrainingJobRecord,
  ModelStudioWorkspaceResponse
} from "#shared";
import type { I18nApi } from "../../../i18n";
import type { FileExplorerRecord, PlatformRuntimeResponse, SectionId, Selection } from "../../../shared/types";
import { filterJobs, filterModels, latestModelVersion, workspaceLabel } from "../shared/modelStudioFormat";
import {
  createModelStudioTrainingJob,
  loadModelStudioWorkspace,
  publishModelStudioFunction,
  promoteModelStudioVersion,
  startModelStudioDirectDeployment
} from "../clients/modelStudioClient";
import {
  hasModelStudioProjectScope,
  modelStudioPath,
  selectedModelForSelection,
  modelStudioTrainingBindingForCreate
} from "../shared/modelStudioScope";
import type { ModelStudioTab } from "../shared/modelStudioTypes";

export function useModelStudioController({
  i18n,
  projectContext,
  projectContextInitialized,
  query,
  runtime,
  selection,
  onSelect
}: {
  i18n: I18nApi;
  projectContext: FileExplorerRecord | null;
  projectContextInitialized: boolean;
  query: string;
  runtime: PlatformRuntimeResponse | null;
  selection: Selection;
  onSelect: (selection: Selection) => void;
}) {
  const [workspace, setWorkspace] = useState<ModelStudioWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [promotingVersionId, setPromotingVersionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<ModelStudioTab>("experiments");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const hasProjectScope = useMemo(
    () => hasModelStudioProjectScope(projectContext, selection),
    [projectContext, selection]
  );
  const apiPath = useMemo(
    () => hasProjectScope ? modelStudioPath(projectContext, projectContext?.kind === "project" ? null : selection) : null,
    [hasProjectScope, projectContext, selection]
  );

  useEffect(() => {
    let active = true;
    if (!projectContextInitialized) {
      setLoading(true);
      setError(null);
      return () => {
        active = false;
      };
    }
    if (!apiPath) {
      setWorkspace(null);
      setLoading(false);
      setError(i18n.t("modelStudio.error.projectRequired"));
      return () => {
        active = false;
      };
    }
    setLoading(true);
    setError(null);
    loadModelStudioWorkspace(apiPath)
      .then((response) => {
        if (!active) return;
        setWorkspace(response);
      })
      .catch(() => {
        if (!active) return;
        setError(i18n.t("modelStudio.error.registryUnavailable"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiPath, i18n, projectContextInitialized, refreshVersion]);

  const filteredModels = filterModels(workspace?.models ?? [], query);
  const filteredJobs = filterJobs(workspace?.trainingJobs ?? [], query);
  const hasModelDetail = tab === "models" && Boolean(selectedModelForSelection(filteredModels, workspace?.trainingJobs ?? [], selection, projectContext));
  const selectedTrainingJobId = selection?.type === "modelTrainingJob" ? selection.id : null;
  const workspaceTitle = workspaceLabel(projectContext, runtime, i18n);

  async function createTrainingJob(configuration: Omit<Parameters<typeof createModelStudioTrainingJob>[0], "projectBinding" | "projectContext">) {
    setSaving(true);
    setError(null);
    try {
      const name = configuration.name;
      const projectBinding = modelStudioTrainingBindingForCreate(projectContext, selection, name);
      const response = await createModelStudioTrainingJob({
        ...configuration,
        projectBinding,
        projectContext
      });
      setWorkspace(response.workspace);
      setTab("experiments");
      onSelect({ type: "modelTrainingJob", id: response.job.jobId, payload: response.job });
      setRefreshVersion(value => value + 1);
      return true;
    } catch {
      setError(i18n.t("modelStudio.error.createTrainingFailed"));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function promoteModelVersion(model: ModelStudioModelRecord, version: ModelStudioModelVersionRecord) {
    const promoteKey = `${model.modelId}:${version.versionId}`;
    setPromotingVersionId(promoteKey);
    setError(null);
    try {
      const response = await promoteModelStudioVersion({
        model,
        projectContext,
        selection,
        version
      });
      setWorkspace(response.workspace);
      onSelect({ type: "model", id: response.model.projectBinding?.resourceId ?? response.model.modelId, payload: response.model });
    } catch (reason) {
      setError(i18n.t("modelStudio.error.promoteVersionFailed"));
      throw reason;
    } finally {
      setPromotingVersionId(null);
    }
  }

  async function startDirectDeployment(model: ModelStudioModelRecord, version: ModelStudioModelVersionRecord) {
    const response = await startModelStudioDirectDeployment({ model, version, projectContext, selection });
    setWorkspace(response.workspace);
    onSelect({ type: "model", id: response.model.projectBinding?.resourceId ?? response.model.modelId, payload: response.model });
    return response.deployment;
  }

  async function publishDeploymentFunction(
    model: ModelStudioModelRecord,
    deploymentId: string,
    functionName: string,
    apiName: string
  ) {
    const response = await publishModelStudioFunction({
      model,
      deploymentId,
      functionName,
      apiName,
      projectContext,
      selection
    });
    setWorkspace(response.workspace);
    onSelect({ type: "model", id: response.model.projectBinding?.resourceId ?? response.model.modelId, payload: response.model });
    return response.function;
  }

  function openTrainingJob(job: ModelStudioTrainingJobRecord) {
    setTab("experiments");
    onSelect({ type: "modelTrainingJob", id: job.jobId, payload: job });
  }

  return {
    refresh: () => setRefreshVersion((value) => value + 1),
    createTrainingJob,
    error,
    filteredJobs,
    filteredModels,
    hasModelDetail,
    loading,
    openTrainingJob,
    publishDeploymentFunction,
    promoteModelVersion,
    promotingVersionId,
    saving,
    selectedTrainingJobId,
    startDirectDeployment,
    setTab,
    tab,
    workspace,
    workspaceTitle
  };
}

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
  const [tab, setTab] = useState<ModelStudioTab>("models");
  const hasProjectScope = useMemo(
    () => hasModelStudioProjectScope(projectContext, selection),
    [projectContext, selection]
  );
  const apiPath = useMemo(
    () => hasProjectScope ? modelStudioPath(projectContext, selection) : null,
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
  }, [apiPath, i18n, projectContextInitialized]);

  const filteredModels = filterModels(workspace?.models ?? [], query);
  const filteredJobs = filterJobs(workspace?.trainingJobs ?? [], query);
  const trainingTemplate = useMemo(() => firstTrainingTemplate(workspace?.trainingJobs ?? []), [workspace?.trainingJobs]);
  const trainingDataset = trainingTemplate?.inputDataset ?? null;
  const hasModelDetail = tab === "models" && filteredModels.some((model) => Boolean(latestModelVersion(model)));
  const selectedTrainingJobId = selection?.type === "modelTrainingJob" ? selection.id : null;
  const workspaceTitle = workspaceLabel(projectContext, runtime, i18n);

  async function createTrainingJob() {
    if (!trainingDataset) {
      setError(i18n.t("modelStudio.error.createTrainingFailed"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const name = i18n.t("modelStudio.newTrainingName");
      const projectBinding = modelStudioTrainingBindingForCreate(projectContext, selection, name);
      const response = await createModelStudioTrainingJob({
        name,
        taskType: "regression",
        framework: "sklearn",
        inputDataset: trainingDataset,
        targetColumn: trainingTemplate?.targetColumn,
        featureColumns: trainingTemplate?.featureColumns,
        projectBinding,
        projectContext
      });
      setWorkspace(response.workspace);
      setTab("experiments");
      onSelect({ type: "modelTrainingJob", id: response.job.jobId, payload: response.job });
    } catch {
      setError(i18n.t("modelStudio.error.createTrainingFailed"));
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
    trainingDataset,
    workspace,
    workspaceTitle
  };
}

function firstTrainingTemplate(trainingJobs: ModelStudioTrainingJobRecord[]): Pick<ModelStudioTrainingJobRecord, "inputDataset" | "targetColumn" | "featureColumns"> | null {
  const job = trainingJobs.find((candidate) => Boolean(candidate.inputDataset) && Boolean(candidate.targetColumn));
  return job ? {
    inputDataset: job.inputDataset,
    targetColumn: job.targetColumn,
    featureColumns: job.featureColumns
  } : null;
}

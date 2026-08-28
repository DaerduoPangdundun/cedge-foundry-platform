import { useEffect, useMemo, useState } from "react";
import type {
  ModelStudioDatasetReference,
  ModelStudioDirectDeploymentRecord,
  ModelStudioModelRecord,
  ModelStudioModelVersionRecord,
  ModelStudioPublishedFunctionReference,
  ModelStudioTrainingJobRecord
} from "#shared";
import type { I18nApi } from "../../../i18n";
import { DATA_PIPELINE_RESOURCE_TYPE, MODEL_RESOURCE_TYPE } from "../../../shared/project-resource-types";
import { withProjectResourceQuery } from "../../../shared/project-query";
import type { FileExplorerRecord, SectionId, Selection } from "../../../shared/types";
import {
  modelStudioPipelineWorkspaceState,
  type ModelStudioPipelineBootstrap
} from "../../pipeline/integrations/pipelineModelStudioBootstrap";
import { savePipelineWorkspaceState } from "../../pipeline/clients/pipelineWorkspaceClient";
import { createModelStudioPipelineResource } from "../../pipeline/clients/pipelineService";
import type { PipelineDatasetReference } from "../../pipeline/core/pipelineTypes";
import { copyTextToClipboard } from "../shared/modelStudioClipboard";
import {
  canPromoteModelVersion,
  formatFullDate
} from "../shared/modelStudioFormat";
import {
  normalizeModelStudioDatasetReference,
  pipelineDatasetReferenceFromModelStudio
} from "../shared/modelStudioPipelineDataset";
import { pythonTransformSnippet } from "../shared/modelStudioPython";
import type { ModelStudioRunTab, ModelStudioUseMode } from "../shared/modelStudioTypes";

export function useModelDetailController({
  i18n,
  model,
  onNavigate,
  onPublishDeploymentFunction,
  onPromoteVersion,
  onStartDirectDeployment,
  onSelect,
  projectContext,
  promotingVersionId,
  trainingJob,
  trainingJobs,
  version
}: {
  i18n: I18nApi;
  model: ModelStudioModelRecord;
  onNavigate: (section: SectionId) => void;
  onPublishDeploymentFunction: (
    model: ModelStudioModelRecord,
    deploymentId: string,
    functionName: string,
    apiName: string
  ) => Promise<ModelStudioPublishedFunctionReference>;
  onPromoteVersion: (model: ModelStudioModelRecord, version: ModelStudioModelVersionRecord) => Promise<void>;
  onStartDirectDeployment: (
    model: ModelStudioModelRecord,
    version: ModelStudioModelVersionRecord
  ) => Promise<ModelStudioDirectDeploymentRecord>;
  onSelect: (selection: Selection) => void;
  projectContext: FileExplorerRecord | null;
  promotingVersionId: string | null;
  trainingJob: ModelStudioTrainingJobRecord | undefined;
  trainingJobs: ModelStudioTrainingJobRecord[];
  version: ModelStudioModelVersionRecord;
}) {
  const [useMode, setUseMode] = useState<ModelStudioUseMode>(null);
  const [detailTab, setDetailTab] = useState<"about" | "schedules">("about");
  const [runTab, setRunTab] = useState<ModelStudioRunTab>("pipeline");
  const [viewAsCode, setViewAsCode] = useState(false);
  const [pipelineModalOpen, setPipelineModalOpen] = useState(false);
  const [pipelineName, setPipelineName] = useState(() => defaultPipelineName(i18n));
  const [pipelineCreating, setPipelineCreating] = useState(false);
  const [pipelineCreateError, setPipelineCreateError] = useState<string | null>(null);
  const [promotionResult, setPromotionResult] = useState<"success" | "error" | null>(null);
  const [pythonCopyStatus, setPythonCopyStatus] = useState<"success" | "error" | null>(null);
  const [selectedVersionId, setSelectedVersionId] = useState(version.versionId);
  const [versionMenuOpen, setVersionMenuOpen] = useState(false);
  const [liveDeployment, setLiveDeployment] = useState<ModelStudioDirectDeploymentRecord | null>(
    () => model.deployments?.find((deployment) => deployment.branch === "main") ?? null
  );
  const [liveSaving, setLiveSaving] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [functionName, setFunctionName] = useState(`${model.name} deployment`);
  const [functionApiName, setFunctionApiName] = useState(() => portableApiName(`${model.name} deployment`));
  const showRunPanel = useMode === "batch";
  const activeVersion = model.versions.find((item) => item.versionId === selectedVersionId) ?? version;
  const activeTrainingJob = activeVersion.trainingJobId
    ? trainingJobs.find((job) => job.jobId === activeVersion.trainingJobId)
    : trainingJob;
  const latestVersionId = model.latestVersionId ?? version.versionId;
  const hasMultipleVersions = model.versions.length > 1;
  const promoteKey = `${model.modelId}:${activeVersion.versionId}`;
  const promotingVersion = promotingVersionId === promoteKey;
  const versionPromotable = canPromoteModelVersion(model, activeVersion);
  const pipelineLocationLabel = projectContext?.name ?? i18n.t("modelStudio.pipelineDialog.defaultLocation");
  const pythonTransformCode = useMemo(() => pythonTransformSnippet(activeVersion), [activeVersion]);
  const pipelineDatasetOptions = useMemo(
    () => {
      const inferenceDataset = normalizeModelStudioDatasetReference(modelInferenceDatasetOption(activeVersion, projectContext));
      const trainingDataset = normalizeModelStudioDatasetReference(activeTrainingJob?.inputDataset);
      const evaluationDataset = normalizeModelStudioDatasetReference(activeTrainingJob?.evaluationDataset);
      return uniqueDatasets([inferenceDataset, trainingDataset, evaluationDataset]);
    },
    [activeTrainingJob?.evaluationDataset, activeTrainingJob?.inputDataset, activeVersion, projectContext]
  );

  useEffect(() => {
    setSelectedVersionId(version.versionId);
    setVersionMenuOpen(false);
  }, [model.modelId, version.versionId]);

  useEffect(() => {
    setLiveDeployment(model.deployments?.find((deployment) => deployment.branch === "main") ?? null);
  }, [model.deployments]);

  useEffect(() => {
    setPromotionResult(null);
    setPythonCopyStatus(null);
  }, [activeVersion.versionId, model.modelId]);

  useEffect(() => {
    if (!pythonCopyStatus) return undefined;
    const timeout = window.setTimeout(() => setPythonCopyStatus(null), 1800);
    return () => window.clearTimeout(timeout);
  }, [pythonCopyStatus]);

  async function promoteVersion() {
    if (!versionPromotable) return;
    setPromotionResult(null);
    try {
      await onPromoteVersion(model, activeVersion);
      setPromotionResult("success");
    } catch {
      setPromotionResult("error");
    }
  }

  async function copyPythonTransformCode() {
    setPythonCopyStatus(await copyTextToClipboard(pythonTransformCode) ? "success" : "error");
  }

  async function startLiveDeployment() {
    setLiveSaving(true);
    setLiveError(null);
    try {
      setLiveDeployment(await onStartDirectDeployment(model, activeVersion));
    } catch {
      setLiveError("Live deployment could not be started.");
    } finally {
      setLiveSaving(false);
    }
  }

  async function publishLiveFunction() {
    if (!liveDeployment) return;
    setLiveSaving(true);
    setLiveError(null);
    try {
      const published = await onPublishDeploymentFunction(
        model,
        liveDeployment.deploymentId,
        functionName,
        functionApiName
      );
      setLiveDeployment({ ...liveDeployment, function: published });
    } catch {
      setLiveError("Function publication failed. Check the API name and deployment status.");
    } finally {
      setLiveSaving(false);
    }
  }

  async function createPipelineFromModel(selectedDataset: ModelStudioDatasetReference | null) {
    const projectId = projectContext?.id;
    if (!projectId) {
      setPipelineCreateError(i18n.t("modelStudio.pipelineDialog.projectRequired"));
      return;
    }
    const trimmedPipelineName = pipelineName.trim() || i18n.t("modelStudio.pipeline.fallbackName");
    const inputDataset = pipelineDatasetReferenceFromModelStudio(selectedDataset ?? activeTrainingJob?.inputDataset);
    const inputDatasetName = pipelineDatasetName(inputDataset);
    const outputDatasetName = "output_df";
    const modelResource: ModelStudioPipelineBootstrap["modelResource"] | undefined = model.projectBinding?.resourceType === MODEL_RESOURCE_TYPE
      ? {
          projectId: model.projectBinding.projectId,
          resourceId: model.projectBinding.resourceId,
          resourceType: MODEL_RESOURCE_TYPE,
          ...(model.projectBinding.resourceName ? { resourceName: model.projectBinding.resourceName } : {})
        }
      : undefined;
    setPipelineCreating(true);
    setPipelineCreateError(null);
    try {
      const response = await createModelStudioPipelineResource({
        projectId,
        name: trimmedPipelineName,
        modelId: model.modelId,
        modelName: model.name,
        modelVersionId: activeVersion.versionId,
        modelResource,
        modelArtifactUri: activeVersion.artifactUri,
        modelInputSchema: activeVersion.inputSchema,
        modelOutputSchema: activeVersion.outputSchema,
        inputDatasetName,
        inputDataset,
        outputDatasetName
      });
      const resource = response.resource;
      const resourceName = resource.name || trimmedPipelineName;
      const bootstrap: ModelStudioPipelineBootstrap = {
        source: "model-studio",
        modelId: model.modelId,
        modelName: model.name,
        modelVersionId: activeVersion.versionId,
        modelResource,
        modelArtifactUri: activeVersion.artifactUri,
        modelInputSchema: activeVersion.inputSchema,
        modelOutputSchema: activeVersion.outputSchema,
        projectId: resource.projectId,
        resourceId: resource.resourceId,
        resourceType: DATA_PIPELINE_RESOURCE_TYPE,
        resourceName,
        pipelineName: resourceName,
        inputDatasetName,
        ...(inputDataset ? { inputDataset } : {}),
        outputDatasetName,
        createdAt: new Date().toISOString()
      };
      const workspace = modelStudioPipelineWorkspaceState(bootstrap);
      if (!workspace) {
        throw new Error("Model Studio pipeline workspace initialization failed");
      }
      await savePipelineWorkspaceState(
        (path) => withProjectResourceQuery(path, resource.projectId, resource.resourceId, DATA_PIPELINE_RESOURCE_TYPE),
        { workspace }
      );
      onSelect({ type: "projectCreatedResource", id: resource.resourceId, payload: resource });
      setPipelineModalOpen(false);
      onNavigate("pipeline");
    } catch {
      setPipelineCreateError(i18n.t("modelStudio.pipelineDialog.createFailed"));
    } finally {
      setPipelineCreating(false);
    }
  }

  return {
    activeTrainingJob,
    activeVersion,
    copyPythonTransformCode,
    createPipelineFromModel,
    detailTab,
    hasMultipleVersions,
    latestVersionId,
    liveDeployment,
    liveError,
    liveSaving,
    pipelineCreateError,
    pipelineCreating,
    pipelineDatasetOptions,
    pipelineLocationLabel,
    pipelineModalOpen,
    pipelineName,
    publishLiveFunction,
    promoteVersion,
    promotingVersion,
    promotionResult,
    pythonCopyStatus,
    pythonTransformCode,
    runTab,
    setDetailTab,
    setFunctionApiName,
    setFunctionName,
    setPipelineModalOpen,
    setPipelineName,
    setRunTab,
    setSelectedVersionId,
    setUseMode,
    setVersionMenuOpen,
    setViewAsCode,
    showRunPanel,
    startLiveDeployment,
    functionApiName,
    functionName,
    useMode,
    versionMenuOpen,
    versionPromotable,
    viewAsCode
  };
}

function portableApiName(value: string): string {
  const result = value
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((part, index) => index ? `${part[0]?.toUpperCase() ?? ""}${part.slice(1)}` : part.toLowerCase())
    .join("");
  return /^[A-Za-z]/.test(result) ? result.slice(0, 128) : `model${result}`.slice(0, 128);
}

function pipelineDatasetName(dataset: PipelineDatasetReference | undefined): string {
  return dataset?.name?.trim() || dataset?.datasetId.trim() || "input_df";
}

function defaultPipelineName(i18n: I18nApi): string {
  return i18n.t("modelStudio.pipeline.defaultName", { timestamp: formatFullDate(new Date().toISOString(), i18n) });
}

function modelInferenceDatasetOption(
  version: ModelStudioModelVersionRecord,
  projectContext: FileExplorerRecord | null
): ModelStudioDatasetReference {
  const datasetId = `${version.modelId}-inference`;
  const projectName = projectContext?.name ?? "Model Studio";
  return {
    datasetId,
    sourceId: datasetId,
    ...(projectContext?.id ? { projectId: projectContext.id } : {}),
    resourceId: datasetId,
    resourceType: "upload-files",
    name: "inference",
    path: `/${projectName}/model-studio/inference`,
    rowCount: 100,
    schema: version.inputSchema
  };
}

function uniqueDatasets(datasets: Array<ModelStudioDatasetReference | null>): ModelStudioDatasetReference[] {
  const seen = new Set<string>();
  return datasets.filter((dataset): dataset is ModelStudioDatasetReference => {
    if (!dataset || seen.has(dataset.datasetId)) return false;
    seen.add(dataset.datasetId);
    return true;
  });
}

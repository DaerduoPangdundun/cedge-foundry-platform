import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import type {
  PlatformAgentPublishSettings,
  PlatformAgentRetrievalContextBinding
} from "#shared/agents";
import type {
  AipControlSettingsResponse,
  PlatformLongTurnMemoryIngestJobRecord,
  PlatformLongTurnMemoryIndexResponse
} from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import {
  deleteLongTurnMemoryDataset,
  drainLongTurnMemoryJobs,
  getLongTurnMemoryJob,
  listLongTurnMemory,
  startLongTurnMemoryProjectFilesJob,
  type LongTurnMemoryScopeInput
} from "../../control-panel/long-turn-memory/client";
import type { PersistedAgentEditorState } from "../model/agentStudioModel";
import {
  createDefaultRetrievalContext,
  documentContextDatasetId
} from "./documentContext";
import type { ProjectKnowledgeSelectedFile } from "./ProjectKnowledgeFilePicker";

export function useAgentKnowledgeContext({
  agentPublishSettings,
  aipControl,
  currentAgentResourceId,
  currentAgentResourceType,
  currentProjectId,
  instructions,
  onAgentPublishSettingsChange,
  onClearKnowledgeSession,
  onFlushActiveAgentDraft,
  onOpenDetailsPanel,
  onUploadKnowledgeFiles,
  setActiveToolConfigName
}: {
  agentPublishSettings: PlatformAgentPublishSettings;
  aipControl?: AipControlSettingsResponse | null;
  currentAgentResourceId?: string | null;
  currentAgentResourceType?: string | null;
  currentProjectId: string | null;
  instructions: string;
  onAgentPublishSettingsChange: (settings: PlatformAgentPublishSettings) => void;
  onClearKnowledgeSession?: () => Promise<void> | void;
  onFlushActiveAgentDraft: (
    instructionsOverride?: string,
    statePatch?: Partial<PersistedAgentEditorState>
  ) => void;
  onOpenDetailsPanel: () => void;
  onUploadKnowledgeFiles?: (files: File[]) => Promise<void> | void;
  setActiveToolConfigName: Dispatch<SetStateAction<string | null>>;
}) {
  const i18n = useI18n();
  const [retrievalIndex, setRetrievalIndex] = useState<PlatformLongTurnMemoryIndexResponse | null>(null);
  const [retrievalIndexLoading, setRetrievalIndexLoading] = useState(false);
  const [retrievalIndexError, setRetrievalIndexError] = useState<string | null>(null);
  const [documentContextJob, setDocumentContextJob] = useState<PlatformLongTurnMemoryIngestJobRecord | null>(null);
  const [projectKnowledgeBuilding, setProjectKnowledgeBuilding] = useState(false);
  const [projectKnowledgeError, setProjectKnowledgeError] = useState<string | null>(null);
  const [projectKnowledgeDeleteOpen, setProjectKnowledgeDeleteOpen] = useState(false);
  const [projectKnowledgeDeleting, setProjectKnowledgeDeleting] = useState(false);

  const retrievalContexts = agentPublishSettings.retrievalContexts ?? [];
  const primaryRetrievalContext = retrievalContexts[0] ?? null;
  const agentRetrievalScope = useMemo<Partial<Pick<
    PlatformAgentRetrievalContextBinding,
    "projectId" | "resourceId" | "resourceType"
  >>>(() => ({
    ...(currentProjectId ? { projectId: currentProjectId } : {}),
    ...(currentAgentResourceId ? { resourceId: currentAgentResourceId } : {}),
    ...(currentAgentResourceType ? { resourceType: currentAgentResourceType } : {})
  }), [currentAgentResourceId, currentAgentResourceType, currentProjectId]);
  const retrievalProjectId = agentRetrievalScope.projectId || primaryRetrievalContext?.projectId || "";
  const retrievalResourceId = agentRetrievalScope.resourceId || primaryRetrievalContext?.resourceId || "";
  const retrievalResourceType = agentRetrievalScope.resourceType || primaryRetrievalContext?.resourceType || "";
  const retrievalIndexId = primaryRetrievalContext?.indexId || "platform_long_turn_memory";
  const retrievalScope = useMemo<LongTurnMemoryScopeInput | null>(() => {
    if (!retrievalProjectId) return null;
    return {
      projectId: retrievalProjectId,
      ...(retrievalResourceId ? { resourceId: retrievalResourceId } : {}),
      ...(retrievalResourceType ? { resourceType: retrievalResourceType } : {}),
      indexId: retrievalIndexId
    };
  }, [retrievalIndexId, retrievalProjectId, retrievalResourceId, retrievalResourceType]);
  const documentContextDataset = useMemo<PlatformLongTurnMemoryIndexResponse["datasets"][number] | null>(() => {
    if (!primaryRetrievalContext?.datasetId) return null;
    return retrievalIndex?.datasets.find(
      (dataset) => dataset.datasetId === primaryRetrievalContext.datasetId
    ) ?? null;
  }, [primaryRetrievalContext?.datasetId, retrievalIndex?.datasets]);
  const defaultEmbeddingModel = aipControl?.effective.defaultEmbeddingModel
    ?? aipControl?.settings.defaultEmbeddingModelId
    ?? null;
  const defaultEmbeddingModelRecord = defaultEmbeddingModel
    ? aipControl?.settings.registeredModels.find((model) =>
      model.kind === "embedding" && (model.id === defaultEmbeddingModel || model.model === defaultEmbeddingModel)
    ) ?? null
    : null;
  const enabledEmbeddingModelCount = aipControl?.effective.enabledEmbeddingModelCount
    ?? (aipControl?.settings.registeredModels.filter(
      (model) => model.kind === "embedding" && model.status === "enabled"
    ).length ?? 0);

  useEffect(() => {
    setDocumentContextJob(null);
  }, [retrievalProjectId, retrievalResourceId]);

  useEffect(() => {
    if (!primaryRetrievalContext || primaryRetrievalContext.sourceType !== "long_turn_memory" || !retrievalScope) return;
    let cancelled = false;
    setRetrievalIndexLoading(true);
    setRetrievalIndexError(null);
    void listLongTurnMemory(retrievalScope).then((index) => {
      if (!cancelled) setRetrievalIndex(index);
    }).catch((error) => {
      if (!cancelled) {
        setRetrievalIndex(null);
        setRetrievalIndexError(error instanceof Error ? error.message : String(error));
      }
    }).finally(() => {
      if (!cancelled) setRetrievalIndexLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [primaryRetrievalContext?.contextId, retrievalScope]);

  function defaultRetrievalContext(): PlatformAgentRetrievalContextBinding {
    return createDefaultRetrievalContext(
      i18n.t("agentStudio.retrievalContextLongTurnTitle"),
      agentRetrievalScope
    );
  }

  function writeRetrievalContexts(nextRetrievalContexts: PlatformAgentRetrievalContextBinding[]): void {
    const nextPublishSettings = {
      ...agentPublishSettings,
      retrievalContexts: nextRetrievalContexts
    };
    onAgentPublishSettingsChange(nextPublishSettings);
    onFlushActiveAgentDraft(instructions, { publishSettings: nextPublishSettings });
  }

  function updatePrimaryRetrievalContext(patch: Partial<PlatformAgentRetrievalContextBinding>): void {
    const current = primaryRetrievalContext ?? defaultRetrievalContext();
    const nextContext = {
      ...current,
      ...patch,
      ...(agentRetrievalScope.projectId ? { projectId: agentRetrievalScope.projectId } : {}),
      ...(agentRetrievalScope.resourceId ? { resourceId: agentRetrievalScope.resourceId } : {}),
      ...(agentRetrievalScope.resourceType ? { resourceType: agentRetrievalScope.resourceType } : {})
    };
    writeRetrievalContexts(retrievalContexts.length
      ? [nextContext, ...retrievalContexts.slice(1)]
      : [nextContext]);
  }

  async function buildProjectKnowledgeBase(files: ProjectKnowledgeSelectedFile[]): Promise<void> {
    if (!retrievalScope || !retrievalResourceId || !retrievalResourceType) {
      setProjectKnowledgeError(i18n.t("agentStudio.retrievalContextNoProject"));
      return;
    }
    if (!files.length) {
      setProjectKnowledgeError(i18n.t("agentStudio.projectKnowledgeNoFilesSelected"));
      return;
    }
    setProjectKnowledgeBuilding(true);
    setProjectKnowledgeError(null);
    try {
      const datasetId = primaryRetrievalContext?.datasetId
        ?? documentContextDatasetId(retrievalResourceId);
      const response = await startLongTurnMemoryProjectFilesJob(retrievalScope, {
        datasetId,
        title: i18n.t("agentStudio.projectKnowledgeDefaultTitle"),
        files,
        limit: files.length,
        embed: true
      });
      setDocumentContextJob(response.job);
      const nextContext = {
        ...(primaryRetrievalContext ?? defaultRetrievalContext()),
        ...agentRetrievalScope,
        contextId: primaryRetrievalContext?.contextId ?? "primary-document-context",
        title: i18n.t("agentStudio.retrievalContextDocumentTitle"),
        mode: primaryRetrievalContext?.mode ?? "relevant_chunks",
        datasetId: response.datasetId,
        ...(response.job.collectionName ? { collectionName: response.job.collectionName } : {}),
        ...(response.job.vectorNamespace ? { vectorNamespace: response.job.vectorNamespace } : {})
      };
      writeRetrievalContexts(retrievalContexts.length
        ? [nextContext, ...retrievalContexts.slice(1)]
        : [nextContext]);
      await drainLongTurnMemoryJobs(retrievalScope, 1);
      const latest = await getLongTurnMemoryJob(retrievalScope, response.job.jobId);
      setDocumentContextJob(latest.job);
      setRetrievalIndex(await listLongTurnMemory(retrievalScope));
      if (latest.job.status === "failed") {
        throw new Error(latest.job.error || i18n.t("agentStudio.projectKnowledgeBuildFailed"));
      }
    } catch (error) {
      setProjectKnowledgeError(error instanceof Error ? error.message : String(error));
    } finally {
      setProjectKnowledgeBuilding(false);
    }
  }

  async function deleteLegacyBoundDataset(): Promise<void> {
    if (!retrievalScope || !primaryRetrievalContext?.datasetId) return;
    await deleteLongTurnMemoryDataset(retrievalScope, primaryRetrievalContext.datasetId);
    const {
      datasetId: _datasetId,
      collectionName: _collectionName,
      vectorNamespace: _vectorNamespace,
      ...temporaryContext
    } = primaryRetrievalContext;
    writeRetrievalContexts([temporaryContext, ...retrievalContexts.slice(1)]);
    setRetrievalIndex((current) => current ? {
      ...current,
      datasets: current.datasets.filter((dataset) => dataset.datasetId !== primaryRetrievalContext.datasetId)
    } : current);
  }

  async function uploadTemporaryKnowledge(files: File[]): Promise<void> {
    if (!onUploadKnowledgeFiles) throw new Error(i18n.t("agentStudio.knowledgeSessionUnavailable"));
    setProjectKnowledgeBuilding(true);
    setProjectKnowledgeError(null);
    try {
      await onUploadKnowledgeFiles(files);
      await deleteLegacyBoundDataset();
    } catch (error) {
      setProjectKnowledgeError(error instanceof Error ? error.message : String(error));
      throw error;
    } finally {
      setProjectKnowledgeBuilding(false);
    }
  }

  async function clearTemporaryKnowledge(): Promise<void> {
    setProjectKnowledgeBuilding(true);
    setProjectKnowledgeError(null);
    try {
      await onClearKnowledgeSession?.();
      await deleteLegacyBoundDataset();
    } catch (error) {
      setProjectKnowledgeError(error instanceof Error ? error.message : String(error));
    } finally {
      setProjectKnowledgeBuilding(false);
    }
  }

  function openRetrievalContextConfig(): void {
    onOpenDetailsPanel();
    setActiveToolConfigName("automatic-retrieval-context");
  }

  function removePrimaryRetrievalContext(): void {
    writeRetrievalContexts(retrievalContexts.slice(1));
    setActiveToolConfigName(null);
  }

  function deletableRetrievalDatasetIds(): string[] {
    const ids = primaryRetrievalContext?.datasetId
      ? [primaryRetrievalContext.datasetId]
      : (retrievalIndex?.datasets ?? []).map((dataset) => dataset.datasetId);
    return Array.from(new Set(ids.filter((datasetId) => datasetId.trim())));
  }

  function openPrimaryRetrievalDelete(): void {
    setProjectKnowledgeError(null);
    setProjectKnowledgeDeleteOpen(true);
  }

  async function deletePrimaryRetrievalContext(): Promise<void> {
    if (!retrievalScope) {
      setProjectKnowledgeError(i18n.t("agentStudio.retrievalContextNoProject"));
      return;
    }
    const datasetIds = deletableRetrievalDatasetIds();
    setProjectKnowledgeDeleting(true);
    setProjectKnowledgeError(null);
    try {
      for (const datasetId of datasetIds) {
        await deleteLongTurnMemoryDataset(retrievalScope, datasetId);
      }
      setRetrievalIndexLoading(true);
      try {
        setRetrievalIndex(await listLongTurnMemory(retrievalScope));
      } finally {
        setRetrievalIndexLoading(false);
      }
      setProjectKnowledgeDeleteOpen(false);
      setDocumentContextJob(null);
      removePrimaryRetrievalContext();
    } catch (error) {
      setProjectKnowledgeError(error instanceof Error ? error.message : String(error));
    } finally {
      setProjectKnowledgeDeleting(false);
    }
  }

  return {
    buildProjectKnowledgeBase,
    clearTemporaryKnowledge,
    defaultEmbeddingModel,
    defaultEmbeddingModelRecord,
    defaultRetrievalContext,
    deletableRetrievalDatasetIds,
    deletePrimaryRetrievalContext,
    documentContextDataset,
    documentContextJob,
    enabledEmbeddingModelCount,
    openPrimaryRetrievalDelete,
    openRetrievalContextConfig,
    primaryRetrievalContext,
    projectKnowledgeBuilding,
    projectKnowledgeDeleteOpen,
    projectKnowledgeDeleting,
    projectKnowledgeError,
    retrievalIndexError,
    retrievalIndexLoading,
    retrievalProjectId,
    setProjectKnowledgeDeleteOpen,
    updatePrimaryRetrievalContext,
    uploadTemporaryKnowledge
  };
}

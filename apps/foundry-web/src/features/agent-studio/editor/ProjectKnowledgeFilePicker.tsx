import {
  Button,
  Callout,
  Icon,
  Intent,
  Tag,
  type IconName
} from "@blueprintjs/core";
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import type {
  PlatformAgentSessionFileRecord,
  PlatformAgentSessionIngestJobSummary
} from "#shared/agents";
import type {
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryIngestJobRecord
} from "../../../shared/types";
import type { AipRegisteredModel } from "#shared/aip-control";
import type { PlatformProjectResourceFileRecord, PlatformProjectResourceRecord } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import { projectResourceIcon } from "../../resource-management/resourceIcon";
import {
  KnowledgeBuildPanel,
  type KnowledgeBuildResourceGroup,
  type KnowledgeBuildStatus
} from "../../agent-knowledge/KnowledgeBuildPanel";
import {
  deleteLegacyAgentKnowledgeResource,
  isSupportedAgentKnowledgeUploadFile,
} from "./AgentKnowledgeUploadClient";
import { useProjectKnowledgeFiles } from "./useProjectKnowledgeFiles";

export interface ProjectKnowledgeSelectedFile {
  resourceId: string;
  fileId: string;
}

interface ProjectKnowledgeFileSelection {
  key: string;
  resourceId: string;
  fileId: string;
  support: ProjectKnowledgeFileSupport;
}

type ProjectKnowledgeFileSupport = "ready" | "ocr" | "unsupported";
type ProjectKnowledgeJob = PlatformAgentSessionIngestJobSummary | PlatformLongTurnMemoryIngestJobRecord;

export function ProjectKnowledgeFilePicker({
  building,
  compact = false,
  defaultEmbeddingModel,
  defaultEmbeddingModelRecord,
  enabledEmbeddingModelCount,
  error,
  loading,
  projectId,
  documentContextDataset = null,
  documentContextJob = null,
  sessionFiles = [],
  sessionJob = null,
  onBuild,
  onClearSessionKnowledge,
  onUpload
}: {
  building: boolean;
  compact?: boolean;
  defaultEmbeddingModel: string | null;
  defaultEmbeddingModelRecord: AipRegisteredModel | null;
  enabledEmbeddingModelCount: number;
  error: string | null;
  loading: boolean;
  projectId: string;
  documentContextDataset?: PlatformLongTurnMemoryIndexResponse["datasets"][number] | null;
  documentContextJob?: PlatformLongTurnMemoryIngestJobRecord | null;
  sessionFiles?: PlatformAgentSessionFileRecord[];
  sessionJob?: PlatformAgentSessionIngestJobSummary | null;
  onBuild: (files: ProjectKnowledgeSelectedFile[]) => Promise<void> | void;
  onClearSessionKnowledge?: () => Promise<void> | void;
  onUpload?: (files: File[]) => Promise<void> | void;
}) {
  const i18n = useI18n();
  const projectFiles = useProjectKnowledgeFiles(projectId);
  const [query, setQuery] = useState("");
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [deletingResourceId, setDeletingResourceId] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const knownSelectableKeysRef = useRef(new Set<string>());
  const autoSelectNewFilesRef = useRef(true);

  const resources = projectFiles.resources;
  useEffect(() => {
    knownSelectableKeysRef.current = new Set();
    autoSelectNewFilesRef.current = true;
    setSelectedKeys(new Set());
  }, [projectId]);

  const fileSelections = useMemo<ProjectKnowledgeFileSelection[]>(() => resources.flatMap((group) => (
    group.files.map((file) => ({
      key: projectKnowledgeFileKey(group.resource.resourceId, file.fileId),
      resourceId: group.resource.resourceId,
      fileId: file.fileId,
      support: projectKnowledgeFileSupport(file)
    }))
  )), [resources]);
  const selectableSelections = useMemo(
    () => fileSelections.filter((selection) => selection.support === "ready"),
    [fileSelections]
  );
  const selectableKeySignature = useMemo(
    () => selectableSelections.map((selection) => selection.key).sort().join("|"),
    [selectableSelections]
  );
  useEffect(() => {
    const nextKeys = selectableSelections
      .map((selection) => selection.key)
      .filter((key) => !knownSelectableKeysRef.current.has(key));
    for (const selection of selectableSelections) knownSelectableKeysRef.current.add(selection.key);
    if (!nextKeys.length || !autoSelectNewFilesRef.current) return;
    setSelectedKeys((current) => new Set([...current, ...nextKeys]));
  }, [selectableKeySignature, selectableSelections]);

  const selectedFiles = useMemo(() => selectableSelections
    .filter((selection) => selectedKeys.has(selection.key))
    .map((selection) => ({
      resourceId: selection.resourceId,
      fileId: selection.fileId
    })), [selectableSelections, selectedKeys]);
  const selectedSummary = i18n.t("agentStudio.projectKnowledgeFilesSelectedSummary", {
    selected: i18n.number(selectedFiles.length),
    total: i18n.number(selectableSelections.length)
  });

  function setItemSelected(itemId: string, selected: boolean): void {
    const selection = selectableSelections.find((entry) => entry.key === itemId);
    if (!selection) return;
    autoSelectNewFilesRef.current = false;
    setSelectedKeys((current) => {
      const next = new Set(current);
      if (selected) next.add(itemId);
      else next.delete(itemId);
      return next;
    });
  }

  function setAllSelected(selected: boolean): void {
    autoSelectNewFilesRef.current = false;
    setSelectedKeys(selected ? new Set(selectableSelections.map((selection) => selection.key)) : new Set());
  }

  const groups = useMemo<KnowledgeBuildResourceGroup[]>(() => {
    const temporaryGroups: KnowledgeBuildResourceGroup[] = sessionFiles.length ? [{
      id: "agent-studio-session-files",
      name: i18n.t("agentStudio.knowledgeTemporaryFilesTitle"),
      icon: "time",
      fileCountLabel: i18n.t("agentStudio.projectKnowledgeFilesFileCount", {
        count: i18n.number(sessionFiles.length)
      }),
      items: sessionFiles.map((file) => ({
        id: `session\0${file.fileId}`,
        name: file.fileName,
        meta: projectKnowledgeFileMeta(file),
        icon: projectKnowledgeFileIcon(file),
        support: "ready",
        supportLabel: i18n.t("agentStudio.knowledgeTemporaryTag"),
        statusIntent: "primary",
        disabled: true,
        searchText: file.mimeType ?? ""
      }))
    }] : [];
    const projectGroups = resources.flatMap((group): KnowledgeBuildResourceGroup[] => {
      const supportedFiles = group.files.filter((file) => projectKnowledgeFileSupport(file) === "ready");
      if (!supportedFiles.length && !group.loading && !group.error) return [];
      return [{
        id: group.resource.resourceId,
        name: group.resource.name,
        icon: projectKnowledgeResourceIcon(group.resource),
        error: group.error,
        loading: group.loading,
        ...(group.resource.metadata?.source === "agent-studio-knowledge-upload" ? {
          action: {
            text: i18n.t("agentStudio.knowledgeDeleteUploadedResource"),
            helpText: i18n.t("agentStudio.knowledgeDeleteUploadedResourceHelp"),
            icon: "trash",
            disabled: building || uploading || Boolean(deletingResourceId),
            loading: deletingResourceId === group.resource.resourceId,
            onClick: () => void deleteUploadedResource(group.resource)
          }
        } : {}),
        fileCountLabel: i18n.t("agentStudio.projectKnowledgeFilesFileCount", {
          count: i18n.number(group.loading
            ? Math.max(supportedFiles.length, group.resource.fileCount ?? 0)
            : supportedFiles.length)
        }),
        items: supportedFiles.map((file) => ({
          id: projectKnowledgeFileKey(group.resource.resourceId, file.fileId),
          name: file.fileName,
          meta: projectKnowledgeFileMeta(file),
          icon: projectKnowledgeFileIcon(file),
          support: "ready",
          supportLabel: i18n.t("agentStudio.projectKnowledgeFilesSupport.ready"),
          searchText: [
            file.mimeType ?? "",
            group.resource.name,
            group.resource.resourceType,
            ...group.resource.tags
          ].join(" ")
        }))
      }];
    });
    return [...temporaryGroups, ...projectGroups];
  }, [building, deletingResourceId, i18n, resources, sessionFiles, uploading]);
  const status = sessionKnowledgeBuildStatus({
    building,
    dataset: documentContextDataset,
    error,
    files: sessionFiles,
    job: documentContextJob ?? sessionJob,
    loading,
    projectId,
    i18n
  });

  async function deleteUploadedResource(resource: PlatformProjectResourceRecord): Promise<void> {
    if (!projectId || deletingResourceId) return;
    if (typeof window !== "undefined" && !window.confirm(i18n.t(
      "agentStudio.knowledgeDeleteUploadedResourceConfirm",
      { name: resource.name }
    ))) return;
    setDeletingResourceId(resource.resourceId);
    setUploadError(null);
    try {
      await deleteLegacyAgentKnowledgeResource(projectId, resource.resourceId);
      projectFiles.reload();
    } catch (deleteError) {
      setUploadError(deleteError instanceof Error ? deleteError.message : String(deleteError));
    } finally {
      setDeletingResourceId(null);
    }
  }

  async function uploadAndBuild(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const files = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
    event.currentTarget.value = "";
    if (!files.length) return;
    if (!projectId) {
      setUploadError(i18n.t("agentStudio.retrievalContextNoProject"));
      return;
    }
    if (files.some((file) => !isSupportedAgentKnowledgeUploadFile(file))) {
      setUploadError(i18n.t("agentStudio.knowledgeUploadUnsupported"));
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      if (!onUpload) throw new Error(i18n.t("agentStudio.knowledgeSessionUnavailable"));
      await onUpload(files);
    } catch (uploadFailure) {
      setUploadError(uploadFailure instanceof Error ? uploadFailure.message : String(uploadFailure));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className={compact ? "agent-studio-knowledge-quick compact" : "agent-studio-knowledge-quick"}>
      <input
        accept=".docx,.pptx,.xlsx"
        aria-label={i18n.t("agentStudio.knowledgeUploadFiles")}
        className="agent-studio-knowledge-quick__input"
        disabled={uploading || building || !projectId}
        multiple
        onChange={(event) => void uploadAndBuild(event)}
        ref={uploadInputRef}
        type="file"
      />
      {uploadError ? (
        <Callout icon="warning-sign" intent={Intent.DANGER}>
          {uploadError}
        </Callout>
      ) : null}
      <KnowledgeBuildPanel
        title={compact
          ? i18n.t("agentStudio.knowledgeProjectFilesTitle")
          : i18n.t("agentStudio.projectKnowledgeFilesTitle")}
        metadataTags={compact ? [] : [
          defaultEmbeddingModel
            ? i18n.t("agentStudio.retrievalContextEmbeddingModel", { model: defaultEmbeddingModel })
            : i18n.t("agentStudio.retrievalContextEmbeddingModelMissing"),
          ...(defaultEmbeddingModelRecord?.model
            ? [i18n.t("agentStudio.retrievalContextEndpointModel", {
                model: defaultEmbeddingModelRecord.model
              })]
            : []),
          i18n.t("agentStudio.automaticRetrievalEmbeddingSource", { source: "AIP Control" }),
          ...(defaultEmbeddingModelRecord?.provider
            ? [i18n.t("agentStudio.automaticRetrievalEmbeddingProvider", {
                provider: defaultEmbeddingModelRecord.provider
              })]
            : []),
          i18n.t("agentStudio.retrievalContextEmbeddingModelCount", {
            count: i18n.number(enabledEmbeddingModelCount)
          })
        ]}
        groups={groups}
        loading={projectFiles.loading}
        error={projectFiles.error}
        query={query}
        selectedIds={selectedKeys}
        selectedSummary={selectedSummary}
        helpText={compact ? undefined : i18n.t("agentStudio.projectKnowledgeFilesHelp")}
        copy={{
          searchPlaceholder: i18n.t("agentStudio.projectKnowledgeFilesSearch"),
          selectAll: i18n.t("agentStudio.projectKnowledgeFilesSelectAll"),
          clearSelection: i18n.t("agentStudio.projectKnowledgeFilesClear"),
          loadingTitle: i18n.t("agentStudio.projectKnowledgeFilesLoading"),
          emptyTitle: i18n.t("agentStudio.projectKnowledgeFilesEmpty"),
          noMatchesTitle: i18n.t("agentStudio.projectKnowledgeFilesNoMatches"),
          loadFailedTitle: i18n.t("agentStudio.projectKnowledgeFilesLoadFailed"),
          resourceLoadFailedPrefix: i18n.t("agentStudio.projectKnowledgeFilesResourceLoadFailed"),
          build: i18n.t("agentStudio.projectKnowledgeBuildSelected"),
          building: i18n.t("agentStudio.projectKnowledgeBuilding")
        }}
        status={status}
        building={building}
        buildDisabled={!selectedFiles.length}
        fileAction={{
          disabled: uploading || building || !projectId,
          helpText: i18n.t("agentStudio.knowledgeUploadSupported"),
          icon: "upload",
          loading: uploading,
          text: uploading
            ? i18n.t("agentStudio.knowledgeUploading")
            : i18n.t("agentStudio.knowledgeUploadAndBuild"),
          onClick: () => uploadInputRef.current?.click()
        }}
        secondaryAction={sessionFiles.length && onClearSessionKnowledge ? {
          disabled: uploading || building,
          icon: "trash",
          loading: building,
          text: i18n.t("agentStudio.knowledgeClearTemporary"),
          onClick: () => void onClearSessionKnowledge()
        } : undefined}
        listAction={projectFiles.hasMore ? {
          disabled: projectFiles.loadingMore,
          icon: "chevron-down",
          loading: projectFiles.loadingMore,
          text: i18n.t("agentStudio.projectKnowledgeFilesLoadMore"),
          onClick: () => void projectFiles.loadMore()
        } : undefined}
        onQueryChange={setQuery}
        onSelectItem={setItemSelected}
        onSelectAll={setAllSelected}
        onBuild={() => onBuild(selectedFiles)}
      />
    </div>
  );
}

function projectKnowledgeFileKey(resourceId: string, fileId: string): string {
  return `${resourceId}\0${fileId}`;
}

function projectKnowledgeFileSupport(file: PlatformProjectResourceFileRecord): ProjectKnowledgeFileSupport {
  const fileName = file.fileName.trim().toLowerCase();
  const mimeType = file.mimeType?.trim().toLowerCase() ?? "";
  if (
    /\.(docx|pptx|xlsx)$/i.test(fileName) ||
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mimeType === "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
    mimeType === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  ) {
    return "ready";
  }
  return "unsupported";
}

function projectKnowledgeResourceIcon(resource: PlatformProjectResourceRecord): IconName {
  return projectResourceIcon(resource);
}

function projectKnowledgeFileIcon(file: Pick<PlatformProjectResourceFileRecord, "fileName" | "mimeType">): IconName {
  const fileName = file.fileName.trim().toLowerCase();
  const mimeType = file.mimeType?.trim().toLowerCase() ?? "";
  if (fileName.endsWith(".pdf") || mimeType === "application/pdf") return "document";
  if (/\.(xlsx|csv|tsv)$/i.test(fileName)) return "th";
  if (/\.(pptx)$/i.test(fileName)) return "presentation";
  if (/\.(png|jpe?g|webp|tiff?|bmp)$/i.test(fileName) || mimeType.startsWith("image/")) return "media";
  return "document";
}

function projectKnowledgeFileMeta(file: Pick<PlatformProjectResourceFileRecord, "fileName" | "mimeType" | "sizeBytes">): string {
  const parts = [
    formatProjectKnowledgeFileSize(file.sizeBytes),
    file.mimeType || file.fileName.split(".").pop()?.toUpperCase() || ""
  ].filter(Boolean);
  return parts.join(" · ");
}

function formatProjectKnowledgeFileSize(sizeBytes: number): string {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return "0 B";
  if (sizeBytes < 1024) return `${Math.round(sizeBytes)} B`;
  if (sizeBytes < 1024 * 1024) return `${(sizeBytes / 1024).toFixed(1)} KB`;
  if (sizeBytes < 1024 * 1024 * 1024) return `${(sizeBytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(sizeBytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function projectKnowledgeJobProgress(job: ProjectKnowledgeJob): number {
  const requestedDocuments = Math.max(1, job.requestedDocuments);
  if (job.status === "completed") return 1;
  const documentProgress = Math.min(1, Math.max(0, (job.completedDocuments ?? 0) / requestedDocuments));
  if (job.status === "failed") return Math.max(0.05, documentProgress);
  if (job.status === "running") return Math.min(0.95, Math.max(0.12, documentProgress));
  return Math.min(0.1, Math.max(0.04, documentProgress));
}

function projectKnowledgeJobTitle(
  status: string,
  i18n: ReturnType<typeof useI18n>
): string {
  if (status === "completed") return i18n.t("agentStudio.projectKnowledgeCompleteTitle");
  if (status === "failed") return i18n.t("agentStudio.projectKnowledgeBuildFailed");
  if (status === "running") return i18n.t("agentStudio.projectKnowledgeRunningTitle");
  return i18n.t("agentStudio.projectKnowledgeQueuedTitle");
}

function projectKnowledgeJobSummary(
  job: ProjectKnowledgeJob,
  i18n: ReturnType<typeof useI18n>
): string {
  if (job.status === "completed") {
    return i18n.t("agentStudio.projectKnowledgeBuildCompleted", {
      documents: i18n.number(job.completedDocuments || job.requestedDocuments),
      chunks: i18n.number(job.chunks ?? 0),
      embedded: i18n.number(job.embedded ?? 0),
      skipped: i18n.number(0)
    });
  }
  if (job.status === "failed") {
    return i18n.t("agentStudio.projectKnowledgeBuildFailedSummary", {
      completed: i18n.number(job.completedDocuments ?? 0),
      total: i18n.number(job.requestedDocuments)
    });
  }
  return i18n.t("agentStudio.projectKnowledgeBuildProgress", {
    completed: i18n.number(job.completedDocuments ?? 0),
    total: i18n.number(job.requestedDocuments),
    chunks: i18n.number(job.chunks ?? 0),
    embedded: i18n.number(job.embedded ?? 0)
  });
}

function sessionKnowledgeBuildStatus({
  building,
  dataset,
  error,
  files,
  job,
  loading,
  projectId,
  i18n
}: {
  building: boolean;
  dataset: PlatformLongTurnMemoryIndexResponse["datasets"][number] | null;
  error: string | null;
  files: PlatformAgentSessionFileRecord[];
  job: ProjectKnowledgeJob | null;
  loading: boolean;
  projectId: string;
  i18n: ReturnType<typeof useI18n>;
}): KnowledgeBuildStatus {
  if (!projectId) {
    return {
      kind: "muted",
      title: i18n.t("agentStudio.retrievalContextNoProject")
    };
  }
  if (job) {
    const status = job.status === "completed" || job.status === "failed" || job.status === "running"
      ? job.status
      : "queued";
    return {
      kind: "job",
      status,
      title: projectKnowledgeJobTitle(job.status, i18n),
      label: i18n.t(`agentStudio.projectKnowledgeJobStatus.${status}`),
      summary: projectKnowledgeJobSummary(job, i18n),
      progress: projectKnowledgeJobProgress(job),
      running: building || job.status === "queued" || job.status === "running",
      error: job.error
    };
  }
  if (loading) {
    return {
      kind: "muted",
      title: i18n.t("agentStudio.retrievalContextLoadingDatasets")
    };
  }
  if (error) {
    return {
      kind: "muted",
      title: i18n.t("agentStudio.retrievalContextLoadFailed"),
      detail: error
    };
  }
  if (dataset) {
    return {
      kind: "ready",
      title: i18n.t("agentStudio.projectKnowledgeReadyTitle"),
      label: i18n.t("agentStudio.projectKnowledgeReadyTag"),
      summary: i18n.t("agentStudio.projectKnowledgeReadySummary", {
        title: dataset.title,
        documents: i18n.number(dataset.documents),
        chunks: i18n.number(dataset.chunks),
        embedded: i18n.number(dataset.embedded)
      })
    };
  }
  if (files.length) {
    return {
      kind: "ready",
      title: i18n.t("agentStudio.knowledgeTemporaryReadyTitle"),
      label: i18n.t("agentStudio.projectKnowledgeReadyTag"),
      summary: i18n.t("agentStudio.knowledgeTemporaryReadySummary", {
        count: i18n.number(files.length)
      }),
      tags: [i18n.t("agentStudio.knowledgeTemporaryTag")]
    };
  }
  return {
    kind: "muted",
    title: i18n.t("agentStudio.knowledgeTemporaryEmptyTitle"),
    detail: i18n.t("agentStudio.knowledgeTemporaryEmptyHelp")
  };
}

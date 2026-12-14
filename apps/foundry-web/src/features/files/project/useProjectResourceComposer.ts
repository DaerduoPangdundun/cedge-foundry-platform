import { type ChangeEvent, type DragEvent, type FormEvent, useRef, useState } from "react";
import {
  VERTEX_GRAPH_RESOURCE_TYPE,
  appendVertexGraphRevision,
  createVertexGraphDocument
} from "#shared/vertex";
import { ACCOUNT_PROJECT_FILE_QUOTA_BYTES } from "#shared/projects";
import { useWorkspaceEdition } from "../../../shared/WorkspaceEdition";
import { ApiError, apiPost } from "../../../shared/api";
import { freeApplicationEditorPath, freeApplicationStarter } from "../../free-application/editor/freeApplicationStarter";
import type { I18nApi } from "../../../i18n";
import type {
  FileExplorerRecord,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse,
  SectionId,
  Selection
} from "../../../shared/types";
import type { PendingUploadFile, PipelineCreateType } from "../catalog/filesExplorerCatalog";
import {
  createProjectNewResourceSelection,
  DATA_PIPELINE_RESOURCE_TYPE,
  RUNTIME_FREE_APPLICATION_RESOURCE_TYPE,
  getDefaultProjectResourceName,
  newResourceRequiresProjectResource,
  newResourceItems,
  projectResourceIcon,
  projectResourceKindForNewResource,
  projectResourceSectionId,
  type NewResourceItem,
  type ProjectWorkspaceFile
} from "../model/filesProjectModel";
import {
  normalizeUploadRelativePath,
  uploadFolderNameFromPaths,
  uploadLeafName,
  type ProjectUploadSelectionKind
} from "./projectUploadModel";

type ProjectResourceCreateOptions = {
  fileCount?: number;
  fileNames?: string[];
  files?: PendingUploadFile[];
  icon?: string;
  kind?: PlatformProjectResourceRecord["kind"];
  metadata?: Record<string, unknown>;
  resourceType?: string;
  section?: SectionId | null;
  sourceUrl?: string;
};

type UseProjectResourceComposerOptions = {
  activeProject: FileExplorerRecord | null;
  activeProjectDisplayName: string;
  currentFolder: ProjectWorkspaceFile | null;
  i18n: I18nApi;
  onNavigate: (section: SectionId) => void;
  onNoticeChange: (notice: string | null) => void;
  onProjectResourceChanged: (resource: PlatformProjectResourceRecord) => void;
  onSelect: (selection: Selection) => void;
  onSelectProjectFileIds: (ids: Iterable<string>, primaryId: string | null, anchorId?: string | null) => void;
  projectResources: PlatformProjectResourceRecord[];
  uploadDestinationLabel: string;
};

async function fileToPendingUpload(file: File): Promise<PendingUploadFile> {
  const relativePath = normalizeUploadRelativePath((file as File & { webkitRelativePath?: string }).webkitRelativePath);
  const contentBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file."));
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      resolve(value.includes(",") ? value.slice(value.indexOf(",") + 1) : value);
    };
    reader.readAsDataURL(file);
  });
  return {
    fileName: relativePath ?? file.name,
    ...(file.type ? { mimeType: file.type } : {}),
    sizeBytes: file.size,
    contentBase64
  };
}

function uploadedFileFolderParts(fileName: string): string[] {
  const relativePath = normalizeUploadRelativePath(fileName);
  if (!relativePath) return [];
  const parts = relativePath.split("/");
  return parts.length > 1 ? parts.slice(0, -1) : [];
}

function folderItem(): NewResourceItem {
  const item = newResourceItems.find((candidate) => candidate.id === "folder");
  if (!item) throw new Error("Folder resource type is unavailable.");
  return item;
}

type BrowserFileSystemEntry = {
  isDirectory: boolean;
  isFile: boolean;
  name: string;
};

type BrowserFileSystemFileEntry = BrowserFileSystemEntry & {
  file: (success: (file: File) => void, error?: (error: DOMException) => void) => void;
};

type BrowserFileSystemDirectoryEntry = BrowserFileSystemEntry & {
  createReader: () => {
    readEntries: (
      success: (entries: BrowserFileSystemEntry[]) => void,
      error?: (error: DOMException) => void
    ) => void;
  };
};

type DataTransferItemWithEntry = DataTransferItem & {
  webkitGetAsEntry?: () => BrowserFileSystemEntry | null;
};

function withRelativeUploadPath(file: File, relativePath: string): File {
  if (!relativePath) return file;
  try {
    Object.defineProperty(file, "webkitRelativePath", {
      configurable: true,
      value: relativePath
    });
  } catch {
    // Some browser File implementations expose webkitRelativePath as non-configurable.
  }
  return file;
}

async function readFileEntry(entry: BrowserFileSystemFileEntry, path: string): Promise<File[]> {
  return new Promise((resolve, reject) => {
    entry.file(
      (file) => resolve([withRelativeUploadPath(file, `${path}${entry.name}`)]),
      (error) => reject(error)
    );
  });
}

async function readDirectoryEntries(entry: BrowserFileSystemDirectoryEntry): Promise<BrowserFileSystemEntry[]> {
  const reader = entry.createReader();
  const entries: BrowserFileSystemEntry[] = [];
  while (true) {
    const batch = await new Promise<BrowserFileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (!batch.length) return entries;
    entries.push(...batch);
  }
}

async function readDroppedEntry(entry: BrowserFileSystemEntry, path = ""): Promise<File[]> {
  if (entry.isFile) return readFileEntry(entry as BrowserFileSystemFileEntry, path);
  if (!entry.isDirectory) return [];
  const childEntries = await readDirectoryEntries(entry as BrowserFileSystemDirectoryEntry);
  const childFiles = await Promise.all(childEntries.map((childEntry) => readDroppedEntry(childEntry, `${path}${entry.name}/`)));
  return childFiles.flat();
}

async function filesFromDropEvent(event: DragEvent<HTMLElement>): Promise<File[]> {
  const items = Array.from(event.dataTransfer.items ?? []) as DataTransferItemWithEntry[];
  const entries = items
    .map((item) => item.webkitGetAsEntry?.() ?? null)
    .filter(Boolean) as BrowserFileSystemEntry[];
  if (!entries.length) return event.dataTransfer.files ? Array.from(event.dataTransfer.files) : [];
  const files = await Promise.all(entries.map((entry) => readDroppedEntry(entry)));
  return files.flat();
}

export function useProjectResourceComposer({
  activeProject,
  activeProjectDisplayName,
  currentFolder,
  i18n,
  onNavigate,
  onNoticeChange,
  onProjectResourceChanged,
  onSelect,
  onSelectProjectFileIds,
  projectResources,
  uploadDestinationLabel
}: UseProjectResourceComposerOptions) {
  const { loadProjectFileQuotaBytes } = useWorkspaceEdition();
  const [pendingResourceItem, setPendingResourceItem] = useState<NewResourceItem | null>(null);
  const [pendingPipelineItem, setPendingPipelineItem] = useState<NewResourceItem | null>(null);
  const [pipelineCreateName, setPipelineCreateName] = useState("");
  const [pipelineCreateType, setPipelineCreateType] = useState<PipelineCreateType>("batch");
  const [newResourceName, setNewResourceName] = useState("");
  const [newResourceUrl, setNewResourceUrl] = useState("");
  const [newResourceFileNames, setNewResourceFileNames] = useState<string[]>([]);
  const [newResourceFiles, setNewResourceFiles] = useState<PendingUploadFile[]>([]);
  const [uploadSelectionKind, setUploadSelectionKind] = useState<ProjectUploadSelectionKind>("files");
  const [uploadDragActive, setUploadDragActive] = useState(false);
  const uploadFileInputRef = useRef<HTMLInputElement | null>(null);
  const [creatingResource, setCreatingResource] = useState(false);
  const [creatingPipeline, setCreatingPipeline] = useState(false);

  function getDefaultResourceName(item: NewResourceItem) {
    return getDefaultProjectResourceName(item, activeProject ? projectResources : [], i18n.t);
  }

  async function createProjectResource(
    project: FileExplorerRecord,
    item: NewResourceItem,
    name: string,
    options: ProjectResourceCreateOptions = {}
  ) {
    const resourceType = options.resourceType ?? item.id;
    const kind = options.kind ?? projectResourceKindForNewResource(item);
    const vertexDocument = resourceType === VERTEX_GRAPH_RESOURCE_TYPE
      ? createVertexGraphDocument(`vertex-${Date.now().toString(36)}`, name)
      : null;
    const result = await apiPost<PlatformProjectResourceResponse>(`/api/projects/${encodeURIComponent(project.id)}/resources`, {
      name,
      kind,
      resourceType,
      icon: options.icon ?? (resourceType === "upload-files" ? projectResourceIcon({ icon: item.icon, kind, resourceType }) : item.icon),
      status: "draft",
      section: options.section === null ? undefined : options.section ?? item.section,
      sourceUrl: options.sourceUrl,
      fileCount: options.fileCount,
      fileNames: options.fileNames,
      files: options.files,
      metadata: {
        projectName: activeProjectDisplayName,
        
        ...(currentFolder ? {
          parentFolderId: currentFolder.id,
          parentFolderName: currentFolder.name,
          parentFolderPath: uploadDestinationLabel
        } : {}),
        ...(vertexDocument ? {
          content: appendVertexGraphRevision(vertexDocument, vertexDocument.graph, { message: "Graph created" })
        } : {}),
        ...options.metadata
      }
    });
    return result.resource;
  }

  function closeResourceComposer() {
    setPendingResourceItem(null);
    setNewResourceName("");
    setNewResourceUrl("");
    setNewResourceFileNames([]);
    setNewResourceFiles([]);
    setUploadSelectionKind("files");
    setUploadDragActive(false);
    if (uploadFileInputRef.current) uploadFileInputRef.current.value = "";
  }

  function commitCreatedProjectResource(resource: PlatformProjectResourceRecord) {
    onProjectResourceChanged(resource);
    onSelectProjectFileIds([resource.resourceId], resource.resourceId);
    closeResourceComposer();
    onSelect({ type: "projectCreatedResource", id: resource.resourceId, payload: resource });
    const section = projectResourceSectionId(resource);
    if (section) onNavigate(section);
  }

  async function createNavigatedProjectResource(project: FileExplorerRecord, item: NewResourceItem) {
    setCreatingResource(true);
    onNoticeChange(null);
    try {
      const name = getDefaultResourceName(item);
      const isFreeApplication = item.id === RUNTIME_FREE_APPLICATION_RESOURCE_TYPE;
      const sourceFiles = isFreeApplication ? freeApplicationStarter(name, i18n.t("freeApplication.starterDescription")) : [];
      const resource = await createProjectResource(project, item, name, {
        ...(isFreeApplication ? {
          kind: "workspace" as const,
          files: sourceFiles.map(file => {
            const bytes = new TextEncoder().encode(file.content);
            return { fileName: file.path, mimeType: file.path.endsWith(".css") ? "text/css" : "text/plain",
              sizeBytes: bytes.byteLength, contentBase64: btoa(Array.from(bytes, value => String.fromCharCode(value)).join("")) };
          })
        } : {}),
        metadata: { source: "files-new-resource", ...(isFreeApplication ? { freeApplicationDraft: {
          slug: `app-${crypto.randomUUID().slice(0, 8)}`, title: name, description: "", entryPoint: "App.tsx",
          maturity: "controlled_trial", bridge: { tools: [], resourceIds: [] }
        } } : {}) }
      });
      if (!resource) return;
      onProjectResourceChanged(resource);
      onSelectProjectFileIds([resource.resourceId], resource.resourceId);
      onSelect(createProjectNewResourceSelection(project, item, resource));
      if (isFreeApplication) {
        window.location.assign(freeApplicationEditorPath(resource.projectId, resource.resourceId));
        return;
      }
      const section = projectResourceSectionId(resource);
      if (section) onNavigate(section);
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
    } finally {
      setCreatingResource(false);
    }
  }

  function openPipelineCreateDialog(item: NewResourceItem) {
    setPendingPipelineItem(item);
    setPipelineCreateName(getDefaultResourceName(item));
    setPipelineCreateType("batch");
  }

  function closePipelineCreateDialog() {
    if (creatingPipeline) return;
    setPendingPipelineItem(null);
    setPipelineCreateName("");
    setPipelineCreateType("batch");
  }

  async function handleCreatePipelineResource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const project = activeProject;
    const item = pendingPipelineItem;
    if (!project || !item) return;
    const name = pipelineCreateName.trim();
    if (!name) return;

    setCreatingPipeline(true);
    onNoticeChange(null);
    try {
      const resource = await createProjectResource(project, item, name, {
        metadata: {
          source: "files-new-resource",
          createMode: "pipeline-create-dialog",
          pipelineType: pipelineCreateType
        }
      });
      if (!resource) return;
      onProjectResourceChanged(resource);
      onSelectProjectFileIds([resource.resourceId], resource.resourceId);
      setPendingPipelineItem(null);
      setPipelineCreateName("");
      setPipelineCreateType("batch");
      onSelect(createProjectNewResourceSelection(project, item, resource));
      onNavigate("pipeline");
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
    } finally {
      setCreatingPipeline(false);
    }
  }

  function openNewResource(item: NewResourceItem) {
    const project = activeProject;
    if (!project) return;

    if (item.id === RUNTIME_FREE_APPLICATION_RESOURCE_TYPE) {
      void createNavigatedProjectResource(project, item);
      return;
    }

    if (item.kind === "navigate") {
      if (item.id === DATA_PIPELINE_RESOURCE_TYPE) {
        openPipelineCreateDialog(item);
        return;
      }
      if (newResourceRequiresProjectResource(item)) {
        void createNavigatedProjectResource(project, item);
        return;
      }
      onSelect(createProjectNewResourceSelection(project, item));
      if (item.section) onNavigate(item.section);
      return;
    }

    setPendingResourceItem(item);
    setNewResourceName(item.id === "upload-files" ? "" : getDefaultResourceName(item));
    setNewResourceUrl("");
    setNewResourceFileNames([]);
    setNewResourceFiles([]);
    setUploadSelectionKind("files");
  }

  async function handleUploadFilesSelected(files: File[]) {
    if (!pendingResourceItem || pendingResourceItem.id !== "upload-files" || !files.length) return;
    setNewResourceFiles([]);
    onNoticeChange(null);
    try {
      const selectedBytes = files.reduce((total, file) => total + file.size, 0);
      if (selectedBytes > ACCOUNT_PROJECT_FILE_QUOTA_BYTES) {
        const quotaBytes = await loadProjectFileQuotaBytes?.() ?? ACCOUNT_PROJECT_FILE_QUOTA_BYTES;
        if (selectedBytes > quotaBytes) {
          throw new Error(i18n.t("files.uploadAccountQuotaExceeded"));
        }
      }
      const pendingFiles = await Promise.all(files.map(fileToPendingUpload));
      const fileNames = pendingFiles.map((file) => file.fileName);
      const folderName = uploadFolderNameFromPaths(fileNames);
      setNewResourceFileNames(fileNames);
      setUploadSelectionKind(folderName ? "folder" : "files");
      if (folderName) {
        setNewResourceName((current) => current.trim() || folderName);
      }
      setNewResourceFiles(pendingFiles);
    } catch (err) {
      onNoticeChange(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
      setNewResourceFileNames([]);
      setNewResourceFiles([]);
      setUploadSelectionKind("files");
    } finally {
      setUploadDragActive(false);
      if (uploadFileInputRef.current) uploadFileInputRef.current.value = "";
    }
  }

  function removePendingUploadFile(index: number) {
    setNewResourceFileNames((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setNewResourceFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setUploadSelectionKind((current) => {
      if (current === "files") return current;
      const remaining = newResourceFiles.filter((_, itemIndex) => itemIndex !== index).map((file) => file.fileName);
      return uploadFolderNameFromPaths(remaining) ? "folder" : "files";
    });
  }

  function handleUploadInputChange(event: ChangeEvent<HTMLInputElement>) {
    const files = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
    void handleUploadFilesSelected(files);
  }

  function handleUploadDragEnter(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!creatingResource) setUploadDragActive(true);
  }

  function handleUploadDragOver(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    if (!creatingResource) setUploadDragActive(true);
  }

  function handleUploadDragLeave(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setUploadDragActive(false);
  }

  function handleUploadDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (creatingResource) return;
    void filesFromDropEvent(event)
      .then((files) => handleUploadFilesSelected(files))
      .catch((err: unknown) => {
        onNoticeChange(err instanceof Error ? err.message : i18n.t("files.loadFailed"));
        setUploadDragActive(false);
      });
  }

  async function handleCreateProjectResource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const project = activeProject;
    const item = pendingResourceItem;
    if (!item || !project) return;
    const trimmedName = newResourceName.trim();
    const trimmedUrl = newResourceUrl.trim();
    const fileNames = (newResourceFiles.length ? newResourceFiles.map((file) => file.fileName) : newResourceFileNames)
      .map((name) => name.trim())
      .filter(Boolean);
    if (item.id === "web-link" && !trimmedUrl) return;
    if (item.id === "upload-files" && !newResourceFiles.length) return;
    if (item.id !== "upload-files" && !trimmedName) return;

    setCreatingResource(true);
    onNoticeChange(null);
    try {
      if (item.id === "upload-files" && uploadSelectionKind === "folder") {
        const folder = await createFolderUploadResources(
          project,
          trimmedName || uploadFolderNameFromPaths(fileNames) || getDefaultProjectResourceName(folderItem(), projectResources, i18n.t),
          newResourceFiles
        );
        if (folder) {
          closeResourceComposer();
          onSelectProjectFileIds([folder.resourceId], folder.resourceId);
          onSelect({ type: "projectCreatedResource", id: folder.resourceId, payload: folder });
        }
        return;
      }
      const resourceOptions = item.id === "upload-files"
        ? {
            fileCount: fileNames.length || undefined,
            fileNames: fileNames.length ? fileNames : undefined,
            files: newResourceFiles.length ? newResourceFiles : undefined
          }
        : {
            sourceUrl: trimmedUrl || undefined
          };
      const resource = await createProjectResource(
        project,
        item,
        item.id === "upload-files"
          ? (fileNames.length === 1 ? fileNames[0] : trimmedName || getDefaultResourceName(item))
          : trimmedName || getDefaultResourceName(item),
        resourceOptions
      );
      if (resource) commitCreatedProjectResource(resource);
    } catch (err) {
      const quotaExceeded = err instanceof ApiError && err.status === 413
        && (err.body as { code?: string } | undefined)?.code === "project_file_storage_quota_exceeded";
      onNoticeChange(quotaExceeded ? i18n.t("files.uploadAccountQuotaExceeded")
        : err instanceof Error ? err.message : i18n.t("files.loadFailed"));
    } finally {
      setCreatingResource(false);
    }
  }

  async function createFolderUploadResources(
    project: FileExplorerRecord,
    folderName: string,
    files: PendingUploadFile[]
  ): Promise<PlatformProjectResourceRecord | null> {
    const folderResourceItem = folderItem();
    const rootFolder = await createProjectResource(project, folderResourceItem, folderName, {
      metadata: {
        source: "files-folder-upload",
        uploadedFileCount: files.length
      }
    });
    if (!rootFolder) return null;
    onProjectResourceChanged(rootFolder);

    const foldersByPath = new Map<string, PlatformProjectResourceRecord>([[folderName, rootFolder]]);

    async function ensureFolder(pathParts: string[]): Promise<PlatformProjectResourceRecord> {
      let parent = rootFolder;
      for (let index = 1; index < pathParts.length; index += 1) {
        const folderPath = pathParts.slice(0, index + 1).join("/");
        const existing = foldersByPath.get(folderPath);
        if (existing) {
          parent = existing;
          continue;
        }
        const created = await createProjectResource(project, folderResourceItem, pathParts[index], {
          metadata: {
            parentFolderId: parent.resourceId,
            parentFolderName: parent.name,
            parentFolderPath: folderPath,
            source: "files-folder-upload",
            uploadRootFolderId: rootFolder.resourceId,
            uploadRootFolderName: rootFolder.name
          }
        });
        onProjectResourceChanged(created);
        foldersByPath.set(folderPath, created);
        parent = created;
      }
      return parent;
    }

    for (const file of files) {
      const pathParts = uploadedFileFolderParts(file.fileName);
      const parent = pathParts.length ? await ensureFolder(pathParts) : rootFolder;
      const leafName = uploadLeafName(file.fileName);
      const created = await createProjectResource(project, pendingResourceItem!, leafName, {
        fileCount: 1,
        fileNames: [leafName],
        files: [{ ...file, fileName: leafName }],
        metadata: {
          parentFolderId: parent.resourceId,
          parentFolderName: parent.name,
          parentFolderPath: pathParts.join("/") || rootFolder.name,
          relativePath: normalizeUploadRelativePath(file.fileName) ?? leafName,
          source: "files-folder-upload",
          uploadRootFolderId: rootFolder.resourceId,
          uploadRootFolderName: rootFolder.name
        }
      });
      onProjectResourceChanged(created);
    }

    return rootFolder;
  }

  return {
    closePipelineCreateDialog,
    closeResourceComposer,
    creatingPipeline,
    creatingResource,
    handleCreatePipelineResource,
    handleCreateProjectResource,
    handleUploadDragEnter,
    handleUploadDragLeave,
    handleUploadDragOver,
    handleUploadDrop,
    handleUploadInputChange,
    newResourceFileNames,
    newResourceFiles,
    newResourceName,
    newResourceUrl,
    openNewResource,
    pendingPipelineItem,
    pendingResourceItem,
    pipelineCreateName,
    pipelineCreateType,
    removePendingUploadFile,
    setNewResourceName,
    setNewResourceUrl,
    setPipelineCreateName,
    setPipelineCreateType,
    uploadSelectionKind,
    uploadDragActive,
    uploadFileInputRef
  };
}

import type { I18nApi, MessageKey } from "../../../i18n";
import type {
  FileExplorerRecord,
  FoundryCodeRepo,
  FoundryCodeRepositoryKind,
  PlatformProjectMemberRecord,
  PlatformProjectRecord,
  PlatformProjectRole,
  PlatformProjectResourceRecord,
  PlatformProjectResourceTypeListResponse,
  SectionId,
  Selection
} from "../../../shared/types";
import {
  CODE_REPOSITORY_RESOURCE_TYPE,
  DATA_PIPELINE_RESOURCE_TYPE,
  MAP_LAYER_RESOURCE_TYPE,
  MACHINERY_RESOURCE_TYPE,
  MODEL_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  RUNTIME_NOTEPAD_RESOURCE_TYPE
} from "../../../shared/project-resource-types";
import { isSectionId } from "../../../shared/section-registry";
import { projectResourceDisplayName } from "./projectFilePresentation";
import { projectDrawingApplicationEntries } from "./projectApplicationEntryModel";
import {
  dedupeFileExplorerRecordsById,
  isUserVisibleProjectRecord,
  projectRecordFromFileRecord,
  projectRecordToFileRecord,
  projectReferenceMatchesFileRecord
} from "../../../shared/project-records";
import {
  type ProjectResourceInspectorRow,
  type ProjectWorkspaceFile
} from "./projectWorkspaceFileModel";
export { projectResourceDatasetPreviewRouteTarget } from "./projectResourceDatasetModel";

export { CODE_REPOSITORY_RESOURCE_TYPE, DATA_PIPELINE_RESOURCE_TYPE, MODEL_RESOURCE_TYPE, MODEL_TRAINING_JOB_RESOURCE_TYPE };
export { RUNTIME_NOTEPAD_RESOURCE_TYPE };
export {
  projectFolderPath,
  projectMoveDestinationFolders,
  type ProjectResourceInspectorRow,
  type ProjectWorkspaceFile
} from "./projectWorkspaceFileModel";

export const RUNTIME_AGENT_RESOURCE_TYPE = "runtime-agent";
export const RUNTIME_ANALYSIS_RESOURCE_TYPE = "runtime-analysis";
export const RUNTIME_LOGIC_RESOURCE_TYPE = "runtime-logic";
export const RUNTIME_WORKSHOP_RESOURCE_TYPE = "runtime-workshop";
export const RUNTIME_FREE_APPLICATION_RESOURCE_TYPE = "runtime-free-application";

export type NewResourceCategory = "all" | "analytics" | "application" | "data" | "models" | "ontology" | "security" | "support";
export type CodeDeveloperResourceIntent = "pipelines" | "functions" | "analytics" | "models" | "applications";

export type NewResourceItem = {
  id: string;
  category: NewResourceCategory;
  icon: string;
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  kind: "folder" | "file" | "navigate";
  resourceKind?: PlatformProjectResourceRecord["kind"];
  section?: SectionId;
  codeHomeCardId?: CodeDeveloperResourceIntent;
  fileNameKey?: MessageKey;
  keywordKey?: MessageKey;
  keywords?: string[];
  canCreate?: boolean;
};

export type NewResourceSearchOptions = {
  category: NewResourceCategory;
  query: string;
  translate: (key: MessageKey) => string;
};

export type ProjectNewResourceSelectionPayload = {
  project: FileExplorerRecord;
  projectId: string;
  resourceType: string;
  category: NewResourceCategory;
  codeHomeCardId?: CodeDeveloperResourceIntent;
  resourceId?: string;
  resourceName?: string;
  resource?: PlatformProjectResourceRecord;
};

export type ProjectNewResourceSelection = Exclude<Selection, null> & {
  type: "projectNewResource";
  payload: ProjectNewResourceSelectionPayload;
};

export const newResourceCategories: Array<{ id: NewResourceCategory; labelKey: MessageKey }> = [
  { id: "all", labelKey: "files.newResource.categoryAll" },
  { id: "analytics", labelKey: "files.newResource.categoryAnalytics" },
  { id: "application", labelKey: "files.newResource.categoryApplication" },
  { id: "data", labelKey: "files.newResource.categoryData" },
  { id: "models", labelKey: "files.newResource.categoryModels" },
  { id: "ontology", labelKey: "files.newResource.categoryOntology" },
  { id: "security", labelKey: "files.newResource.categorySecurity" },
  { id: "support", labelKey: "files.newResource.categorySupport" }
];

const newResourceCategoryIds = new Set<NewResourceCategory>(newResourceCategories.map((category) => category.id));
const newResourceItemKinds = new Set<NewResourceItem["kind"]>(["folder", "file", "navigate"]);
const projectResourceKinds = new Set<PlatformProjectResourceRecord["kind"]>(["folder", "file", "repository", "workspace", "link"]);
const codeDeveloperResourceIntents = new Set<CodeDeveloperResourceIntent>(["pipelines", "functions", "analytics", "models", "applications"]);
const projectMemberRoleRanks: Record<PlatformProjectRole, number> = {
  owner: 0,
  member: 1,
  viewer: 2
};

export const newResourceItems: NewResourceItem[] = [
  {
    id: "folder",
    category: "all",
    icon: "folder-close",
    titleKey: "files.newResource.folder",
    descriptionKey: "files.newResource.folderDescription",
    kind: "folder",
    fileNameKey: "files.newResource.untitledFolder",
    keywordKey: "files.newResource.folderKeywords"
  },
  {
    id: "web-link",
    category: "all",
    icon: "link",
    titleKey: "files.newResource.webLink",
    descriptionKey: "files.newResource.webLinkDescription",
    kind: "file",
    resourceKind: "link",
    fileNameKey: "files.newResource.webLinkDraft",
    keywordKey: "files.newResource.webLinkKeywords"
  },
  {
    id: "upload-files",
    category: "data",
    icon: "upload",
    titleKey: "files.newResource.uploadFiles",
    descriptionKey: "files.newResource.uploadFilesDescription",
    kind: "file",
    section: "datasetPreview",
    fileNameKey: "files.newResource.uploadDraft",
    keywordKey: "files.newResource.uploadFilesKeywords"
  },
  {
    id: MAP_LAYER_RESOURCE_TYPE,
    category: "data",
    icon: "layers",
    titleKey: "files.newResource.mapLayer",
    descriptionKey: "files.newResource.mapLayerDescription",
    kind: "navigate",
    resourceKind: "workspace",
    section: "map",
    fileNameKey: "files.newResource.untitledMapLayer",
    keywordKey: "files.newResource.mapLayerKeywords"
  },
  {
    id: RUNTIME_AGENT_RESOURCE_TYPE,
    category: "application",
    icon: "chat",
    titleKey: "files.newResource.agent",
    descriptionKey: "files.newResource.agentDescription",
    kind: "navigate",
    resourceKind: "workspace",
    section: "agentStudio",
    keywordKey: "files.newResource.agentKeywords"
  },
  {
    id: RUNTIME_NOTEPAD_RESOURCE_TYPE,
    category: "application",
    icon: "document",
    titleKey: "files.newResource.notepad",
    descriptionKey: "files.newResource.notepadDescription",
    kind: "navigate",
    resourceKind: "file",
    section: "notepad",
    keywordKey: "files.newResource.notepadKeywords"
  },
  {
    id: RUNTIME_ANALYSIS_RESOURCE_TYPE,
    category: "analytics",
    icon: "timeline-line-chart",
    titleKey: "files.newResource.analysis",
    descriptionKey: "files.newResource.analysisDescription",
    kind: "navigate",
    resourceKind: "workspace",
    section: "analysis",
    keywordKey: "files.newResource.analysisKeywords"
  },
  {
    id: RUNTIME_LOGIC_RESOURCE_TYPE,
    category: "application",
    icon: "function",
    titleKey: "files.newResource.logic",
    descriptionKey: "files.newResource.logicDescription",
    kind: "navigate",
    resourceKind: "repository",
    section: "aipLogic",
    keywordKey: "files.newResource.logicKeywords"
  },
  {
    id: RUNTIME_WORKSHOP_RESOURCE_TYPE,
    category: "application",
    icon: "application",
    titleKey: "files.newResource.workshop",
    descriptionKey: "files.newResource.workshopDescription",
    kind: "navigate",
    resourceKind: "workspace",
    section: "workshop",
    keywordKey: "files.newResource.workshopKeywords"
  },
  {
    id: RUNTIME_FREE_APPLICATION_RESOURCE_TYPE,
    category: "application",
    icon: "code",
    titleKey: "files.newResource.freeApplication",
    descriptionKey: "files.newResource.freeApplicationDescription",
    kind: "navigate",
    resourceKind: "workspace",
    fileNameKey: "files.newResource.untitledFreeApplication",
    keywordKey: "files.newResource.freeApplicationKeywords"
  },
  {
    id: MACHINERY_RESOURCE_TYPE,
    category: "application",
    icon: "flows",
    titleKey: "files.newResource.machinery",
    descriptionKey: "files.newResource.machineryDescription",
    kind: "navigate",
    resourceKind: "workspace",
    section: "machinery",
    fileNameKey: "files.newResource.untitledMachinery",
    keywordKey: "files.newResource.machineryKeywords"
  },
  {
    id: "ontology-object",
    category: "ontology",
    icon: "cube",
    titleKey: "files.newResource.ontologyObject",
    descriptionKey: "files.newResource.ontologyObjectDescription",
    kind: "navigate",
    section: "ontology",
    keywordKey: "files.newResource.ontologyObjectKeywords"
  },
  {
    id: DATA_PIPELINE_RESOURCE_TYPE,
    category: "data",
    icon: "flow-linear",
    titleKey: "files.newResource.dataPipeline",
    descriptionKey: "files.newResource.dataPipelineDescription",
    kind: "navigate",
    resourceKind: "workspace",
    section: "pipeline",
    keywordKey: "files.newResource.dataPipelineKeywords"
  },
  {
    id: MODEL_TRAINING_JOB_RESOURCE_TYPE,
    category: "models",
    icon: "learning",
    titleKey: "files.newResource.modelTrainingJob",
    descriptionKey: "files.newResource.modelTrainingJobDescription",
    kind: "navigate",
    resourceKind: "workspace",
    section: "modelStudio",
    keywordKey: "files.newResource.modelTrainingJobKeywords"
  },
  {
    id: MODEL_RESOURCE_TYPE,
    category: "models",
    icon: "cube",
    titleKey: "files.newResource.model",
    descriptionKey: "files.newResource.modelDescription",
    kind: "navigate",
    resourceKind: "workspace",
    section: "modelStudio",
    keywordKey: "files.newResource.modelKeywords",
    canCreate: false
  },
  {
    id: "action-type",
    category: "security",
    icon: "endorsed",
    titleKey: "files.newResource.actionType",
    descriptionKey: "files.newResource.actionTypeDescription",
    kind: "navigate",
    section: "ontology",
    keywordKey: "files.newResource.actionTypeKeywords"
  },
  {
    id: "toolbox",
    category: "support",
    icon: "box",
    titleKey: "files.newResource.toolbox",
    descriptionKey: "files.newResource.toolboxDescription",
    kind: "navigate",
    section: "agentStudio",
    keywordKey: "files.newResource.toolboxKeywords"
  }
];

function textValue(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function stringListValue(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const values: string[] = [];
  value.forEach((entry) => {
    const text = textValue(entry);
    if (!text) return;
    const normalized = text.toLowerCase();
    if (seen.has(normalized)) return;
    seen.add(normalized);
    values.push(text);
  });
  return values;
}

function isNewResourceCategory(value: unknown): value is NewResourceCategory {
  return newResourceCategoryIds.has(value as NewResourceCategory);
}

function isNewResourceItemKind(value: unknown): value is NewResourceItem["kind"] {
  return newResourceItemKinds.has(value as NewResourceItem["kind"]);
}

function isProjectResourceKind(value: unknown): value is PlatformProjectResourceRecord["kind"] {
  return projectResourceKinds.has(value as PlatformProjectResourceRecord["kind"]);
}

function isCodeDeveloperResourceIntent(value: unknown): value is CodeDeveloperResourceIntent {
  return codeDeveloperResourceIntents.has(value as CodeDeveloperResourceIntent);
}

export function newResourceRequiresProjectResource(item: Pick<NewResourceItem, "id">): boolean {
  return item.id === RUNTIME_AGENT_RESOURCE_TYPE ||
    item.id === RUNTIME_ANALYSIS_RESOURCE_TYPE ||
    item.id === RUNTIME_NOTEPAD_RESOURCE_TYPE ||
    item.id === RUNTIME_WORKSHOP_RESOURCE_TYPE ||
    item.id === RUNTIME_FREE_APPLICATION_RESOURCE_TYPE ||
    item.id === DATA_PIPELINE_RESOURCE_TYPE ||
    item.id === MODEL_TRAINING_JOB_RESOURCE_TYPE;
}

export function projectResourceKindForNewResource(
  item: Pick<NewResourceItem, "kind" | "resourceKind">
): PlatformProjectResourceRecord["kind"] {
  return item.resourceKind ?? (item.kind === "folder" ? "folder" : "file");
}

function normalizedSearchParts(value: string): string[] {
  return value.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function newResourceCategoryLabelKey(categoryId: NewResourceCategory): MessageKey {
  return newResourceCategories.find((category) => category.id === categoryId)?.labelKey ?? "files.newResource.categoryAll";
}

export function newResourceSearchText(item: NewResourceItem, translate: (key: MessageKey) => string): string {
  return [
    item.id,
    item.category,
    item.section,
    item.codeHomeCardId,
    translate(item.titleKey),
    translate(item.descriptionKey),
    translate(newResourceCategoryLabelKey(item.category)),
    item.keywordKey ? translate(item.keywordKey) : null,
    ...(item.keywords ?? [])
  ].filter(Boolean).join(" ").toLowerCase();
}

export function filterNewResourceItems(items: NewResourceItem[], options: NewResourceSearchOptions): NewResourceItem[] {
  const terms = normalizedSearchParts(options.query);
  return items.filter((item) => {
    if (options.category !== "all" && item.category !== options.category) return false;
    if (!terms.length) return true;
    const haystack = newResourceSearchText(item, options.translate);
    return terms.every((term) => haystack.includes(term));
  });
}

function normalizeNewResourceKind(
  id: string,
  kind: unknown
): PlatformProjectResourceRecord["kind"] | undefined {
  if (id === RUNTIME_AGENT_RESOURCE_TYPE) return "workspace";
  if (id === RUNTIME_ANALYSIS_RESOURCE_TYPE) return "workspace";
  if (id === RUNTIME_LOGIC_RESOURCE_TYPE) return "repository";
  if (id === RUNTIME_NOTEPAD_RESOURCE_TYPE) return "file";
  if (id === RUNTIME_WORKSHOP_RESOURCE_TYPE) return "workspace";
  if (id === RUNTIME_FREE_APPLICATION_RESOURCE_TYPE) return "workspace";
  if (id === DATA_PIPELINE_RESOURCE_TYPE) return "workspace";
  if (id === MODEL_TRAINING_JOB_RESOURCE_TYPE) return "workspace";
  if (id === MODEL_RESOURCE_TYPE) return "workspace";
  return isProjectResourceKind(kind) ? kind : undefined;
}

function normalizeNewResourceSection(id: string, section: unknown): SectionId | undefined {
  if (id === RUNTIME_AGENT_RESOURCE_TYPE) return "agentStudio";
  if (id === RUNTIME_ANALYSIS_RESOURCE_TYPE) return "analysis";
  if (id === RUNTIME_LOGIC_RESOURCE_TYPE) return "aipLogic";
  if (id === RUNTIME_NOTEPAD_RESOURCE_TYPE) return "notepad";
  if (id === RUNTIME_WORKSHOP_RESOURCE_TYPE) return "workshop";
  if (id === "action-type") return "ontology";
  if (id === DATA_PIPELINE_RESOURCE_TYPE) return "pipeline";
  if (id === MODEL_TRAINING_JOB_RESOURCE_TYPE) return "modelStudio";
  if (id === MODEL_RESOURCE_TYPE) return "modelStudio";
  return isSectionId(section) ? section : undefined;
}

function normalizeResourceTypeDescriptor(descriptor: unknown): NewResourceItem | null {
  if (!descriptor || typeof descriptor !== "object" || Array.isArray(descriptor)) return null;
  const candidate = descriptor as Record<string, unknown>;
  const id = textValue(candidate.id);
  const category = candidate.category;
  const icon = textValue(candidate.icon);
  const titleKey = textValue(candidate.titleKey);
  const descriptionKey = textValue(candidate.descriptionKey);
  const createMode = candidate.createMode ?? candidate.kind;
  if (!id || !isNewResourceCategory(category) || !icon || !titleKey || !descriptionKey || !isNewResourceItemKind(createMode)) {
    return null;
  }

  const item: NewResourceItem = {
    id,
    category,
    icon,
    titleKey: titleKey as MessageKey,
    descriptionKey: descriptionKey as MessageKey,
    kind: createMode
  };
  const resourceKind = normalizeNewResourceKind(id, candidate.resourceKind);
  if (resourceKind) item.resourceKind = resourceKind;
  const section = normalizeNewResourceSection(id, candidate.section);
  if (section) item.section = section;
  if (isCodeDeveloperResourceIntent(candidate.codeHomeCardId)) item.codeHomeCardId = candidate.codeHomeCardId;
  const fileNameKey = textValue(candidate.fileNameKey);
  if (fileNameKey) item.fileNameKey = fileNameKey as MessageKey;
  const keywordKey = textValue(candidate.keywordKey);
  if (keywordKey) item.keywordKey = keywordKey as MessageKey;
  const keywords = stringListValue(candidate.keywords);
  if (keywords.length) item.keywords = keywords;
  const actions = candidate.actions;
  if (actions && typeof actions === "object" && !Array.isArray(actions) && (actions as Record<string, unknown>).create === false) {
    item.canCreate = false;
  }
  return item;
}

export function newResourceItemsFromRegistry(
  response: PlatformProjectResourceTypeListResponse | null | undefined,
  fallback: NewResourceItem[] = newResourceItems
): NewResourceItem[] {
  if (!response || response.kind !== "platform_project_resource_types" || !Array.isArray(response.resourceTypes)) {
    return fallback;
  }
  const items = response.resourceTypes
    .map((descriptor) => normalizeResourceTypeDescriptor(descriptor))
    .filter((item): item is NewResourceItem => Boolean(item));
  return items.length ? items : fallback;
}

export function createProjectNewResourceSelection(
  project: FileExplorerRecord,
  item: Pick<NewResourceItem, "id" | "category" | "codeHomeCardId">,
  resource?: PlatformProjectResourceRecord
): ProjectNewResourceSelection {
  return {
    type: "projectNewResource",
    id: resource?.resourceId ?? item.id,
    payload: {
      project,
      projectId: resource?.projectId ?? project.id,
      resourceType: item.id,
      category: item.category,
      ...(item.codeHomeCardId ? { codeHomeCardId: item.codeHomeCardId } : {}),
      ...(resource ? {
        resource,
        resourceId: resource.resourceId,
        resourceName: resource.name
      } : {})
    }
  };
}

export {
  dedupeFileExplorerRecordsById,
  isUserVisibleProjectRecord,
  projectRecordFromFileRecord,
  projectRecordToFileRecord,
  projectReferenceMatchesFileRecord
};

export function projectLocationPathSegments(
  project: Pick<FileExplorerRecord, "id" | "name">,
  displayName = project.name
): string[] {
  const projectName = displayName.trim() || project.name.trim() || project.id;
  return [projectName];
}

export function projectLocationLabelFromRecord(
  project: Pick<FileExplorerRecord, "id" | "name">,
  displayName = project.name
): string {
  return `/${projectLocationPathSegments(project, displayName).join("/")}`;
}

export function projectMemberDisplayName(member: PlatformProjectMemberRecord): string {
  return member.displayName?.trim() || member.principalId;
}

export function sortProjectMembers(members: PlatformProjectMemberRecord[]): PlatformProjectMemberRecord[] {
  return members.slice().sort((left, right) => {
    const roleRank = projectMemberRoleRanks[left.role] - projectMemberRoleRanks[right.role];
    if (roleRank !== 0) return roleRank;
    return projectMemberDisplayName(left).localeCompare(projectMemberDisplayName(right));
  });
}

export function isTrashVisibleProjectRecord(project: PlatformProjectRecord): boolean {
  return project.status === "archived" && project.metadata?.kind !== "system";
}

export function projectResourceKind(kind: PlatformProjectResourceRecord["kind"]): ProjectWorkspaceFile["kind"] {
  if (kind === "folder") return "folder";
  if (kind === "repository") return "repository";
  return "file";
}

export function projectResourceIcon(resource: Pick<PlatformProjectResourceRecord, "icon" | "resourceType"> & { kind?: PlatformProjectResourceRecord["kind"] }): string {
  if (resource.kind === "folder") return "folder-close";
  if (resource.resourceType === RUNTIME_AGENT_RESOURCE_TYPE) return "robot";
  return resource.resourceType === "upload-files" ? "panel-table" : resource.icon;
}

export function projectResourceSectionId(resource: Pick<PlatformProjectResourceRecord, "section">): SectionId | undefined {
  return isSectionId(resource.section) ? resource.section : undefined;
}

function projectResourceParentId(resource: PlatformProjectResourceRecord): string | null {
  const parentFolderId = resource.metadata?.parentFolderId;
  return typeof parentFolderId === "string" && parentFolderId.trim() ? parentFolderId : null;
}

export function repositoryResourceIcon(kind?: FoundryCodeRepositoryKind): string {
  if (kind === "pipeline") return "flow-linear";
  if (kind === "function") return "function";
  if (kind === "model") return "cube";
  return "code";
}

export function projectResourceToWorkspaceFile(
  resource: PlatformProjectResourceRecord,
  draftLabel: string
): ProjectWorkspaceFile {
  return {
    id: resource.resourceId,
    name: projectResourceDisplayName(resource),
    kind: projectResourceKind(resource.kind),
    icon: projectResourceIcon(resource),
    parentId: projectResourceParentId(resource),
    pinned: resource.metadata?.pinned === true,
    lastUpdated: resource.updatedAt,
    tags: resource.tags.length ? resource.tags : resource.status === "draft" ? [draftLabel] : [],
    section: projectResourceSectionId(resource),
    payload: resource
  };
}

export function projectResourcesToWorkspaceFiles(
  resources: PlatformProjectResourceRecord[],
  draftLabel: string
): ProjectWorkspaceFile[] {
  const applicationEntries = projectDrawingApplicationEntries(resources);
  return resources
    .slice()
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
    .map((resource) => {
      const file = projectResourceToWorkspaceFile(resource, draftLabel);
      const applicationEntry = applicationEntries.get(resource);
      return applicationEntry ? { ...file, name: resource.name, icon: "application", applicationEntry } : file;
    });
}

export function canRestoreProjectResource(resource: PlatformProjectResourceRecord): boolean {
  if (resource.status !== "archived") return false;
  if (resource.resourceType !== "upload-files") return true;
  return Boolean((resource.fileCount ?? 0) > 0 || resource.fileNames?.length || resource.files?.length);
}

function resourceStatusLabelKey(status: PlatformProjectResourceRecord["status"]): MessageKey {
  if (status === "draft") return "status.draft";
  if (status === "archived") return "files.resourceStatus.inTrash";
  if (status === "deleted") return "files.resourceStatus.deleted";
  return "files.resourceStatus.active";
}

export function projectResourceInspectorRows(
  resource: PlatformProjectResourceRecord,
  t: I18nApi["t"],
  formatDate: (value?: string) => string
): ProjectResourceInspectorRow[] {
  const notReported = t("common.notReported");
  const rows: ProjectResourceInspectorRow[] = [
    { id: "resourceId", labelKey: "files.rid", value: resource.resourceId, monospace: true },
    { id: "projectId", labelKey: "files.projectId", value: resource.projectId, monospace: true },
    { id: "resourceType", labelKey: "files.resourceType", value: resource.resourceType || notReported },
    { id: "resourceKind", labelKey: "files.resourceKind", value: resource.kind || notReported },
    { id: "status", labelKey: "files.status", value: t(resourceStatusLabelKey(resource.status)) },
    { id: "sourceUrl", labelKey: "files.sourceUrl", value: resource.sourceUrl || notReported, monospace: Boolean(resource.sourceUrl) },
    { id: "fileCount", labelKey: "files.resourceFileCount", value: resource.fileCount ? String(resource.fileCount) : notReported },
    { id: "fileNames", labelKey: "files.resourceFileNames", value: resource.fileNames?.length ? resource.fileNames.join(", ") : notReported },
    { id: "createdAt", labelKey: "files.created", value: formatDate(resource.createdAt) },
    { id: "createdBy", labelKey: "files.createdBy", value: resource.createdBy || notReported },
    { id: "updatedAt", labelKey: "files.lastModified", value: formatDate(resource.updatedAt) },
    { id: "updatedBy", labelKey: "files.updatedBy", value: resource.updatedBy || notReported },
    { id: "tags", labelKey: "files.tags", value: resource.tags.length ? resource.tags.join(", ") : t("files.noTags") }
  ];

  return rows;
}

export function projectRepositoryToWorkspaceFile(
  project: FileExplorerRecord,
  repo: FoundryCodeRepo
): ProjectWorkspaceFile {
  return {
    id: `${project.id}-repo-${repo.repoId}`,
    name: repo.name,
    kind: "repository",
    icon: repositoryResourceIcon(repo.kind),
    lastUpdated: repo.updatedAt,
    tags: [
      repo.kind ?? "repository",
      ...(repo.templateId ? [repo.templateId] : []),
      ...repo.languages.slice(0, 2)
    ],
    section: "code",
    payload: {
      project,
      repo,
      repoId: repo.repoId,
      templateId: repo.templateId,
      kind: repo.kind,
      entrypoint: repo.entrypoint
    }
  };
}

export function projectRepositoriesToWorkspaceFiles(
  project: FileExplorerRecord,
  repos: FoundryCodeRepo[]
): ProjectWorkspaceFile[] {
  return repos
    .filter((repo) => repo.projectContext?.projectId === project.id)
    .slice()
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt))
    .map((repo) => projectRepositoryToWorkspaceFile(project, repo));
}

export function getDefaultProjectResourceName(
  item: Pick<NewResourceItem, "id" | "titleKey" | "fileNameKey">,
  resources: PlatformProjectResourceRecord[],
  t: I18nApi["t"]
): string {
  const existingCount = resources.filter((resource) => resource.resourceType === item.id).length;
  return t(item.fileNameKey ?? item.titleKey, { count: existingCount + 1 });
}

export function repositoryFromProjectWorkspaceFile(file: ProjectWorkspaceFile): FoundryCodeRepo | null {
  if (!file.payload || typeof file.payload !== "object" || !("repo" in file.payload)) return null;
  const repo = (file.payload as { repo?: unknown }).repo;
  return repo && typeof repo === "object" && "repoId" in repo ? repo as FoundryCodeRepo : null;
}

export function projectResourceFromWorkspaceFile(file: ProjectWorkspaceFile): PlatformProjectResourceRecord | null {
  if (!file.payload || typeof file.payload !== "object") return null;
  const payload = file.payload as { resourceId?: unknown; projectId?: unknown };
  return typeof payload.resourceId === "string" && typeof payload.projectId === "string"
    ? file.payload as PlatformProjectResourceRecord
    : null;
}

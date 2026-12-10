import { randomUUID } from "node:crypto";
import {
  CODE_REPOSITORY_RESOURCE_TYPE,
  DATA_PIPELINE_RESOURCE_TYPE,
  MAP_LAYER_RESOURCE_TYPE,
  MAP_TEMPLATE_RESOURCE_TYPE,
  MACHINERY_RESOURCE_TYPE,
  MODEL_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  RUNTIME_NOTEPAD_RESOURCE_TYPE,
  SQL_STUDIO_PROJECT,
  VERTEX_GRAPH_RESOURCE_TYPE,
  type PlatformProjectDefinition
} from "#shared";
import {
  INTERNAL_PLATFORM_PROJECT_DEFINITION,
  isInternalPlatformProjectId
} from "../lifecycle/platform_project_infrastructure.js";
import type {
  PlatformProjectCreateRequest,
  PlatformProjectListResponse,
  PlatformProjectMemberDeleteRequest,
  PlatformProjectMemberListResponse,
  PlatformProjectMemberRecord,
  PlatformProjectMemberUpdateRequest,
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectResourceAction,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceFileCompactionResponse,
  PlatformProjectResourceFileContentResponse,
  PlatformProjectResourceFileBranchCreateRequest,
  PlatformProjectResourceFileBranchListResponse,
  PlatformProjectResourceFileBranchResponse,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceFileResponse,
  PlatformProjectResourceFileStorageKernelMetadata,
  PlatformProjectResourceFileTransactionResponse,
  PlatformProjectResourceKind,
  PlatformProjectResourceListResponse,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse,
  PlatformProjectResourceStatus,
  PlatformProjectResourceTypeActions,
  PlatformProjectResourceTypeDescriptor,
  PlatformProjectResourceTypeListResponse,
  PlatformProjectResourceUpdateRequest,
  PlatformProjectResponse,
  PlatformProjectUpdateRequest,
  PlatformProjectRole,
  PlatformProjectService,
  PlatformProjectStatus
} from "../platform_project_contract.js";
import {
  boundedProjectResourceFileListLimit,
  decodeProjectResourceFileBranchCursor,
  decodeProjectResourceFileCursor,
  decodeProjectResourceFileTransactionCursor,
  normalizeProjectResourceFileFallbackBranchNames,
  normalizeProjectResourceFileBranchName,
  type PlatformProjectResourceFileBlob,
  type PlatformProjectResourceFileBranchListOptions,
  type PlatformProjectResourceFileBranchListPage,
  type PlatformProjectResourceFileBranchCreateOptions,
  type PlatformProjectResourceFileListOptions,
  type PlatformProjectResourceFileListPage,
  type PlatformProjectResourceFileStorageManifest,
  type PlatformProjectResourceFileTransactionListOptions,
  type PlatformProjectResourceFileTransactionListPage
} from "../files/platform_project_resource_file_persistence.js";
import { platformProjectResourceFileWriteOperations } from "../files/platform_project_resource_file_operations.js";
import {
  assertProjectResourceFileContentIntegrity,
  normalizeUploadedProjectResourceFiles,
  projectResourceFileMetadata
} from "../files/platform_project_resource_file_model.js";
import {
  applyResourceUpdate,
  applyProjectUpdate,
  applyProjectMemberRemoval,
  applyProjectMemberUpdate,
  assertProjectMemberManagementPermission,
  assertProjectResourcePermission,
  assertResourceFilesAvailable,
  assertSafeId,
  boundedLimit,
  buildProjectRecord,
  buildResourceRecord,
  normalizeProjectMembers,
  normalizeProjectRole,
  normalizeResourceStatus,
  normalizeStatus,
  nowIso,
  projectActor,
  projectHasMemberPrincipal,
  projectListResponse,
  projectMemberListResponse,
  projectResponse,
  resourceFileBranchListResponse,
  resourceFileBranchResponse,
  resourceFileAppendProjectionPlan,
  resourceFileCompactionProjectionPlan,
  resourceFileDeleteProjectionPlan,
  resourceFileReplaceProjectionPlan,
  resourceFileCompactionResponse,
  resourceFileListResponse,
  resourceFileWriteResponse,
  resourceFileTransactionListResponse,
  resourceListResponse,
  resourceResponse,
  resourceWriteResponse,
  resourceTypeListResponse,
  textValue,
  withoutInlineResourceFiles,
  withoutResourceFileReferences
} from "../model/platform_project_model.js";
import { PlatformProjectError } from "../model/platform_project_errors.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../../core/persistence/platform_persistence_service.js";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
  type PlatformDatasetKernelReadPlanResult
} from "../../../core/persistence/platform_dataset_kernel_read_planner.js";
import {
  type PlatformDatasetKernelProjectionPublishResult
} from "../../../core/persistence/platform_dataset_kernel_projection_writer.js";
import {
  platformDatasetKernelProjectionPublishReceiptFromActiveView
} from "../../../core/persistence/platform_dataset_kernel_projection_receipt.js";
import {
  commitPlatformDatasetKernelProjectionWriteBatch
} from "../../../core/persistence/platform_dataset_kernel_commit_gateway.js";
import type {
  PlatformDatasetKernelActiveView,
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../../core/persistence/platform_persistence_helpers.js";
import { createLocalPlatformBlobStore } from "../../../core/persistence/platform_blob_store.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import {
  platformTenantScope,
  type PlatformTenantScope
} from "../../tenancy/platform_tenant_scope.js";

export { PlatformProjectError } from "../model/platform_project_errors.js";
export type {
  PlatformProjectCreateRequest,
  PlatformProjectListResponse,
  PlatformProjectMemberDeleteRequest,
  PlatformProjectMemberListResponse,
  PlatformProjectMemberRecord,
  PlatformProjectMemberUpdateRequest,
  PlatformProjectRecord,
  PlatformProjectResourceAction,
  PlatformProjectResourceCreateMode,
  PlatformProjectResourceCreateRequest,
  PlatformProjectResourceFileCompactionResponse,
  PlatformProjectResourceFileBranchCreateRequest,
  PlatformProjectResourceFileBranchListResponse,
  PlatformProjectResourceFileBranchRecord,
  PlatformProjectResourceFileBranchResponse,
  PlatformProjectResourceFileContentResponse,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceFileResponse,
  PlatformProjectResourceKind,
  PlatformProjectResourceListResponse,
  PlatformProjectResourceRecord,
  PlatformProjectResourceResponse,
  PlatformProjectResourceStatus,
  PlatformProjectResourceTypeActions,
  PlatformProjectResourceTypeCategory,
  PlatformProjectResourceTypeDescriptor,
  PlatformProjectResourceTypeListResponse,
  PlatformProjectResourceUpdateRequest,
  PlatformProjectResponse,
  PlatformProjectUpdateRequest,
  PlatformProjectRole,
  PlatformProjectService,
  PlatformProjectStatus
} from "../platform_project_contract.js";

export const LOCAL_RESOURCE_ACTIONS: PlatformProjectResourceTypeActions = {
  create: true,
  rename: true,
  archive: true,
  delete: true
};
export const NAVIGATED_RESOURCE_ACTIONS: PlatformProjectResourceTypeActions = {
  create: true,
  rename: false,
  archive: false,
  delete: false
};
export const READONLY_NAVIGATED_RESOURCE_ACTIONS: PlatformProjectResourceTypeActions = {
  create: false,
  rename: false,
  archive: false,
  delete: false
};
export const GENERATED_RESOURCE_ACTIONS: PlatformProjectResourceTypeActions = {
  create: false,
  rename: true,
  archive: true,
  delete: true
};

export const DEFAULT_PROJECT_RESOURCE_TYPES: PlatformProjectResourceTypeDescriptor[] = [
  {
    id: "folder",
    category: "all",
    icon: "folder-close",
    titleKey: "files.newResource.folder",
    descriptionKey: "files.newResource.folderDescription",
    createMode: "folder",
    resourceKind: "folder",
    fileNameKey: "files.newResource.untitledFolder",
    keywords: ["folder", "directory", "container", "文件夹", "目录", "容器"],
    actions: LOCAL_RESOURCE_ACTIONS
  },
  {
    id: "web-link",
    category: "all",
    icon: "link",
    titleKey: "files.newResource.webLink",
    descriptionKey: "files.newResource.webLinkDescription",
    createMode: "file",
    resourceKind: "link",
    fileNameKey: "files.newResource.webLinkDraft",
    keywords: ["link", "url", "bookmark", "external", "链接", "网址", "外部引用"],
    actions: LOCAL_RESOURCE_ACTIONS
  },
  {
    id: "upload-files",
    category: "data",
    icon: "upload",
    titleKey: "files.newResource.uploadFiles",
    descriptionKey: "files.newResource.uploadFilesDescription",
    createMode: "file",
    resourceKind: "file",
    section: "datasetPreview",
    fileNameKey: "files.newResource.uploadDraft",
    keywords: ["upload", "file", "dataset", "media", "import", "上传", "文件", "数据集", "导入"],
    actions: LOCAL_RESOURCE_ACTIONS
  },
  {
    id: MAP_LAYER_RESOURCE_TYPE,
    category: "data",
    icon: "layers",
    titleKey: "files.newResource.mapLayer",
    descriptionKey: "files.newResource.mapLayerDescription",
    createMode: "navigate",
    resourceKind: "workspace",
    section: "map",
    fileNameKey: "files.newResource.untitledMapLayer",
    keywords: ["map layer", "geojson", "mvt", "raster", "tiles", "overlay"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: MAP_TEMPLATE_RESOURCE_TYPE,
    category: "application",
    icon: "map",
    titleKey: "files.newResource.mapTemplate",
    descriptionKey: "files.newResource.mapTemplateDescription",
    createMode: "navigate",
    resourceKind: "workspace",
    section: "map",
    fileNameKey: "files.newResource.untitledMapTemplate",
    keywords: ["map template", "template map", "parameterized map", "地图模板"],
    actions: GENERATED_RESOURCE_ACTIONS
  },
  {
    id: "runtime-agent",
    category: "application",
    icon: "chat",
    titleKey: "files.newResource.agent",
    descriptionKey: "files.newResource.agentDescription",
    createMode: "navigate",
    resourceKind: "workspace",
    section: "agentStudio",
    keywords: ["aip agent", "agent studio", "assistant", "chat", "application", "智能体", "助手", "对话", "应用"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: RUNTIME_NOTEPAD_RESOURCE_TYPE,
    category: "application",
    icon: "document",
    titleKey: "files.newResource.notepad",
    descriptionKey: "files.newResource.notepadDescription",
    createMode: "navigate",
    resourceKind: "file",
    section: "notepad",
    keywords: ["notepad", "notes", "documentation", "aip assist", "agent documentation", "policy", "document", "guide"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: "runtime-analysis",
    category: "analytics",
    icon: "timeline-line-chart",
    titleKey: "files.newResource.analysis",
    descriptionKey: "files.newResource.analysisDescription",
    createMode: "navigate",
    resourceKind: "workspace",
    section: "analysis",
    keywords: ["contour", "analysis", "analytics board", "dashboard", "visualize", "分析", "运营", "看板", "仪表盘", "可视化"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: VERTEX_GRAPH_RESOURCE_TYPE,
    category: "analytics",
    icon: "graph",
    titleKey: "files.newResource.vertexGraph",
    descriptionKey: "files.newResource.vertexGraphDescription",
    createMode: "navigate",
    resourceKind: "workspace",
    section: "vertex",
    fileNameKey: "files.newResource.untitledVertexGraph",
    keywords: ["vertex", "system graph", "digital twin", "simulation", "network", "关系图", "系统图", "数字孪生"],
    actions: GENERATED_RESOURCE_ACTIONS
  },
  {
    id: "runtime-logic",
    category: "application",
    icon: "function",
    titleKey: "files.newResource.logic",
    descriptionKey: "files.newResource.logicDescription",
    createMode: "navigate",
    resourceKind: "repository",
    section: "aipLogic",
    keywords: ["aip logic", "logic function", "function", "automation", "llm", "逻辑", "函数", "自动化", "大模型"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: "runtime-workshop",
    category: "application",
    icon: "application",
    titleKey: "files.newResource.workshop",
    descriptionKey: "files.newResource.workshopDescription",
    createMode: "navigate",
    resourceKind: "workspace",
    section: "workshop",
    keywords: ["workshop", "application builder", "app", "form", "dashboard", "应用", "应用开发", "表单", "仪表盘"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: "runtime-free-application",
    category: "application",
    icon: "application",
    titleKey: "files.newResource.freeApplication",
    descriptionKey: "files.newResource.freeApplicationDescription",
    createMode: "file",
    resourceKind: "workspace",
    keywords: ["react", "free application", "app", "自由应用", "自由應用"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: MACHINERY_RESOURCE_TYPE,
    category: "application",
    icon: "flows",
    titleKey: "files.newResource.machinery",
    descriptionKey: "files.newResource.machineryDescription",
    createMode: "navigate",
    resourceKind: "workspace",
    section: "machinery",
    fileNameKey: "files.newResource.untitledMachinery",
    keywords: ["machinery", "process", "state machine", "process mining", "monitoring"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: "ontology-object",
    category: "ontology",
    icon: "cube",
    titleKey: "files.newResource.ontologyObject",
    descriptionKey: "files.newResource.ontologyObjectDescription",
    createMode: "navigate",
    resourceKind: "workspace",
    section: "ontology",
    keywords: ["ontology", "object type", "object", "model", "schema", "本体", "对象类型", "对象", "模型", "模式"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: CODE_REPOSITORY_RESOURCE_TYPE,
    category: "data",
    icon: "code",
    titleKey: "files.newResource.codeRepository",
    descriptionKey: "files.newResource.codeRepositoryDescription",
    createMode: "navigate",
    resourceKind: "repository",
    section: "code",
    keywords: ["code repository", "repository", "pipeline repository", "function repository", "transform code", "python", "typescript", "代码仓库", "仓库", "代码", "转换代码"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: "data-pipeline",
    category: "data",
    icon: "flow-linear",
    titleKey: "files.newResource.dataPipeline",
    descriptionKey: "files.newResource.dataPipelineDescription",
    createMode: "navigate",
    resourceKind: "workspace",
    section: "pipeline",
    keywords: ["pipe", "pipeline", "pipeline builder", "data transform", "transformation", "管道", "流水线", "数据管道", "数据流水线", "转换", "数据转换"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: MODEL_TRAINING_JOB_RESOURCE_TYPE,
    category: "models",
    icon: "learning",
    titleKey: "files.newResource.modelTrainingJob",
    descriptionKey: "files.newResource.modelTrainingJobDescription",
    createMode: "navigate",
    resourceKind: "workspace",
    section: "modelStudio",
    keywords: ["model studio", "model training", "training job", "experiment", "machine learning", "ml"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: MODEL_RESOURCE_TYPE,
    category: "models",
    icon: "cube",
    titleKey: "files.newResource.model",
    descriptionKey: "files.newResource.modelDescription",
    createMode: "navigate",
    resourceKind: "workspace",
    section: "modelStudio",
    keywords: ["model studio", "model", "published model", "model version", "machine learning", "ml"],
    actions: READONLY_NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: "action-type",
    category: "security",
    icon: "endorsed",
    titleKey: "files.newResource.actionType",
    descriptionKey: "files.newResource.actionTypeDescription",
    createMode: "navigate",
    resourceKind: "workspace",
    section: "ontology",
    keywords: ["action", "action type", "writeback", "workflow", "security", "动作", "动作类型", "写回", "工作流", "治理"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  },
  {
    id: "toolbox",
    category: "support",
    icon: "box",
    titleKey: "files.newResource.toolbox",
    descriptionKey: "files.newResource.toolboxDescription",
    createMode: "navigate",
    resourceKind: "workspace",
    section: "toolboxes",
    keywords: ["toolbox", "tool", "capability", "agent tool", "support", "工具箱", "工具", "能力", "支持"],
    actions: NAVIGATED_RESOURCE_ACTIONS
  }
];

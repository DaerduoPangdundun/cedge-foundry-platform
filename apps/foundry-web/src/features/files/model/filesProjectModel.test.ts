import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import type {
  FileExplorerRecord,
  FoundryCodeRepo,
  PlatformProjectRecord,
  PlatformProjectResourceRecord,
  PlatformProjectResourceTypeListResponse
} from "../../../shared/types";
import {
  CODE_REPOSITORY_RESOURCE_TYPE,
  canRestoreProjectResource,
  DATA_PIPELINE_RESOURCE_TYPE,
  MODEL_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  RUNTIME_AGENT_RESOURCE_TYPE,
  RUNTIME_ANALYSIS_RESOURCE_TYPE,
  RUNTIME_LOGIC_RESOURCE_TYPE,
  RUNTIME_NOTEPAD_RESOURCE_TYPE,
  RUNTIME_WORKSHOP_RESOURCE_TYPE,
  createProjectNewResourceSelection,
  dedupeFileExplorerRecordsById,
  filterNewResourceItems,
  getDefaultProjectResourceName,
  isTrashVisibleProjectRecord,
  isUserVisibleProjectRecord,
  newResourceRequiresProjectResource,
  newResourceItemsFromRegistry,
  newResourceItems,
  projectLocationLabelFromRecord,
  projectLocationPathSegments,
  projectMemberDisplayName,
  projectFolderPath,
  projectMoveDestinationFolders,
  projectRecordToFileRecord,
  projectRecordFromFileRecord,
  projectRepositoriesToWorkspaceFiles,
  projectRepositoryToWorkspaceFile,
  projectResourceDatasetPreviewRouteTarget,
  projectResourceFromWorkspaceFile,
  projectResourceInspectorRows,
  projectResourceIcon,
  projectResourceKind,
  projectResourceKindForNewResource,
  projectResourcesToWorkspaceFiles,
  repositoryFromProjectWorkspaceFile,
  repositoryResourceIcon,
  sortProjectMembers,
  type ProjectWorkspaceFile
} from "./filesProjectModel";
import {
  normalizeUploadRelativePath,
  uploadFolderNameFromPaths,
  uploadLeafName
} from "../project/projectUploadModel";

const i18n = createI18n("en-US");
const zhI18n = createI18n("zh-CN");

function makeProject(overrides: Partial<PlatformProjectRecord> = {}): PlatformProjectRecord {
  return {
    projectId: "project-1",
    name: "Project One",
    description: "Project description",
    portfolio: "Manufacturing",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-05-20T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-05-22T00:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    members: [{
      principalId: "tester",
      role: "owner",
      addedAt: "2026-05-20T00:00:00.000Z",
      addedBy: "tester"
    }],
    effectiveAccess: {
      role: "owner",
      source: "membership",
      matchedMemberPrincipalIds: ["tester"],
      canReadResources: true,
      canWriteResources: true,
      canManageProject: true,
      canManageMembers: true
    },
    ...overrides
  };
}

function makeResource(overrides: Partial<PlatformProjectResourceRecord> = {}): PlatformProjectResourceRecord {
  return {
    resourceId: "resource-1",
    projectId: "project-1",
    name: "Resource One",
    kind: "file",
    resourceType: "folder",
    status: "active",
    icon: "document",
    createdAt: "2026-05-20T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-05-22T00:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    ...overrides
  };
}

function makeRepo(overrides: Partial<FoundryCodeRepo> = {}): FoundryCodeRepo {
  return {
    repoId: "repo-1",
    name: "Repo One",
    description: "Repository description",
    branch: "main",
    root: "/repo-one",
    managed: true,
    kind: "pipeline",
    templateId: "pipeline-template",
    entrypoint: "src/main.ts",
    languages: ["TypeScript", "SQL", "Python"],
    updatedAt: "2026-05-22T00:00:00.000Z",
    capabilities: [],
    projectContext: {
      projectId: "project-1",
      name: "Project One",
      portfolio: "Manufacturing",
      location: "/Manufacturing/Project One",
      pathSegments: ["Manufacturing", "Project One"]
    },
    ...overrides
  };
}

describe("filesProjectModel", () => {
  it("maps backend resource type registry descriptors to create menu items", () => {
    const response: PlatformProjectResourceTypeListResponse = {
      ok: true,
      kind: "platform_project_resource_types",
      generatedAt: "2026-05-24T00:00:00.000Z",
      total: 8,
      resourceTypes: [
        {
          id: "folder",
          category: "all",
          icon: "folder-close",
          titleKey: "files.newResource.folder",
          descriptionKey: "files.newResource.folderDescription",
          createMode: "folder",
          resourceKind: "folder",
          fileNameKey: "files.newResource.untitledFolder",
          actions: { create: true, rename: true, archive: true, delete: true }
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
          actions: { create: true, rename: false, archive: false, delete: false }
        },
        {
          id: RUNTIME_LOGIC_RESOURCE_TYPE,
          category: "application",
          icon: "function",
          titleKey: "files.newResource.logic",
          descriptionKey: "files.newResource.logicDescription",
          createMode: "navigate",
          resourceKind: "repository",
          section: "aipLogic",
          keywords: ["Logic function", "AIP", "logic function"],
          actions: { create: true, rename: false, archive: false, delete: false }
        },
        {
          id: RUNTIME_ANALYSIS_RESOURCE_TYPE,
          category: "analytics",
          icon: "timeline-line-chart",
          titleKey: "files.newResource.analysis",
          descriptionKey: "files.newResource.analysisDescription",
          createMode: "navigate",
          resourceKind: "workspace",
          section: "analysis",
          actions: { create: true, rename: false, archive: false, delete: false }
        },
        {
          id: RUNTIME_AGENT_RESOURCE_TYPE,
          category: "application",
          icon: "chat",
          titleKey: "files.newResource.agent",
          descriptionKey: "files.newResource.agentDescription",
          createMode: "navigate",
          resourceKind: "workspace",
          section: "agentStudio",
          actions: { create: true, rename: false, archive: false, delete: false }
        },
        {
          id: "action-type",
          category: "security",
          icon: "endorsed",
          titleKey: "files.newResource.actionType",
          descriptionKey: "files.newResource.actionTypeDescription",
          createMode: "navigate",
          resourceKind: "workspace",
          section: "actions",
          actions: { create: true, rename: false, archive: false, delete: false }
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
          actions: { create: true, rename: false, archive: false, delete: false }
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
          actions: { create: false, rename: false, archive: false, delete: false }
        }
      ]
    };

    const items = newResourceItemsFromRegistry(response);

    expect(items).toHaveLength(8);
    expect(items[0]).toMatchObject({
      id: "folder",
      category: "all",
      kind: "folder",
      resourceKind: "folder",
      fileNameKey: "files.newResource.untitledFolder"
    });
    expect(items[1]).toMatchObject({
      id: CODE_REPOSITORY_RESOURCE_TYPE,
      kind: "navigate",
      resourceKind: "repository",
      section: "code"
    });
    expect(items[2]).toMatchObject({
      id: RUNTIME_LOGIC_RESOURCE_TYPE,
      kind: "navigate",
      resourceKind: "repository",
      section: "aipLogic",
      keywords: ["Logic function", "AIP"]
    });
    expect(items[3]).toMatchObject({
      id: RUNTIME_ANALYSIS_RESOURCE_TYPE,
      kind: "navigate",
      resourceKind: "workspace",
      section: "analysis"
    });
    expect(items[4]).toMatchObject({
      id: RUNTIME_AGENT_RESOURCE_TYPE,
      kind: "navigate",
      resourceKind: "workspace",
      section: "agentStudio"
    });
    expect(items[5]).toMatchObject({
      id: "action-type",
      kind: "navigate",
      resourceKind: "workspace",
      section: "ontology"
    });
    expect(items[6]).toMatchObject({
      id: MODEL_TRAINING_JOB_RESOURCE_TYPE,
      kind: "navigate",
      resourceKind: "workspace",
      section: "modelStudio"
    });
    expect(items[7]).toMatchObject({
      id: MODEL_RESOURCE_TYPE,
      kind: "navigate",
      resourceKind: "workspace",
      section: "modelStudio",
      canCreate: false
    });
  });

  it("formats project workspace locations from the project root", () => {
    const record = projectRecordToFileRecord(makeProject());

    expect(projectLocationPathSegments(record)).toEqual(["Project One"]);
    expect(projectLocationLabelFromRecord(record)).toBe("/Project One");
  });

  it("formats the built-in official demo project from the project root", () => {
    const record = projectRecordToFileRecord(makeProject({
      projectId: "official-demo-project",
      name: "official demo project",
      portfolio: "Official Demo"
    }));

    expect(projectLocationPathSegments(record)).toEqual(["official demo project"]);
    expect(projectLocationLabelFromRecord(record)).toBe("/official demo project");
  });

  it("falls back to local resource items when registry descriptors are unusable", () => {
    const invalidResponse = {
      ok: true,
      kind: "platform_project_resource_types",
      generatedAt: "2026-05-24T00:00:00.000Z",
      total: 1,
      resourceTypes: [
        {
          id: "bad-resource",
          category: "unsupported",
          icon: "box",
          titleKey: "files.newResource.toolbox",
          descriptionKey: "files.newResource.toolboxDescription",
          createMode: "file",
          actions: { create: true, rename: true, archive: true, delete: true }
        }
      ]
    } as unknown as PlatformProjectResourceTypeListResponse;

    expect(newResourceItemsFromRegistry(null)).toBe(newResourceItems);
    expect(newResourceItemsFromRegistry(invalidResponse)).toBe(newResourceItems);
    expect(newResourceItems.find((item) => item.id === RUNTIME_AGENT_RESOURCE_TYPE)).toMatchObject({
      kind: "navigate",
      resourceKind: "workspace",
      section: "agentStudio"
    });
    expect(newResourceItems.find((item) => item.id === RUNTIME_ANALYSIS_RESOURCE_TYPE)).toMatchObject({
      kind: "navigate",
      resourceKind: "workspace",
      section: "analysis"
    });
    expect(newResourceItems.find((item) => item.id === RUNTIME_LOGIC_RESOURCE_TYPE)).toMatchObject({
      kind: "navigate",
      resourceKind: "repository",
      section: "aipLogic"
    });
    expect(newResourceItems.find((item) => item.id === RUNTIME_NOTEPAD_RESOURCE_TYPE)).toMatchObject({
      kind: "navigate",
      resourceKind: "file",
      section: "notepad"
    });
    expect(newResourceItems.find((item) => item.id === "web-link")).toMatchObject({
      kind: "file",
      resourceKind: "link"
    });
  });

  it("derives project resource kinds from create menu descriptors", () => {
    const folder = newResourceItems.find((item) => item.id === "folder");
    const webLink = newResourceItems.find((item) => item.id === "web-link");
    const upload = newResourceItems.find((item) => item.id === "upload-files");

    expect(projectResourceKindForNewResource(folder!)).toBe("folder");
    expect(projectResourceKindForNewResource(webLink!)).toBe("link");
    expect(projectResourceKindForNewResource(upload!)).toBe("file");
  });

  it("recognizes uploaded folders from relative paths", () => {
    expect(normalizeUploadRelativePath("微创demo事列/invoice.xlsx")).toBe("微创demo事列/invoice.xlsx");
    expect(normalizeUploadRelativePath("invoice.xlsx")).toBeNull();
    expect(uploadFolderNameFromPaths([
      "微创demo事列/invoice.xlsx",
      "微创demo事列/报关单.pdf"
    ])).toBe("微创demo事列");
    expect(uploadFolderNameFromPaths([
      "folder-a/invoice.xlsx",
      "folder-b/报关单.pdf"
    ])).toBeNull();
    expect(uploadLeafName("微创demo事列/申报要素.pdf")).toBe("申报要素.pdf");
  });

  it("normalizes known navigated resources when registry descriptors omit derived fields", () => {
    const response = {
      ok: true,
      kind: "platform_project_resource_types",
      generatedAt: "2026-05-24T00:00:00.000Z",
      total: 4,
      resourceTypes: [
        {
          id: RUNTIME_WORKSHOP_RESOURCE_TYPE,
          category: "application",
          icon: "application",
          titleKey: "files.newResource.workshop",
          descriptionKey: "files.newResource.workshopDescription",
          createMode: "navigate",
          actions: { create: true, rename: false, archive: false, delete: false }
        },
        {
          id: DATA_PIPELINE_RESOURCE_TYPE,
          category: "data",
          icon: "flow-linear",
          titleKey: "files.newResource.dataPipeline",
          descriptionKey: "files.newResource.dataPipelineDescription",
          createMode: "navigate",
          actions: { create: true, rename: false, archive: false, delete: false }
        },
        {
          id: MODEL_TRAINING_JOB_RESOURCE_TYPE,
          category: "models",
          icon: "learning",
          titleKey: "files.newResource.modelTrainingJob",
          descriptionKey: "files.newResource.modelTrainingJobDescription",
          createMode: "navigate",
          actions: { create: true, rename: false, archive: false, delete: false }
        },
        {
          id: MODEL_RESOURCE_TYPE,
          category: "models",
          icon: "cube",
          titleKey: "files.newResource.model",
          descriptionKey: "files.newResource.modelDescription",
          createMode: "navigate",
          actions: { create: false, rename: false, archive: false, delete: false }
        }
      ]
    } as unknown as PlatformProjectResourceTypeListResponse;

    const items = newResourceItemsFromRegistry(response);

    expect(items.find((item) => item.id === RUNTIME_WORKSHOP_RESOURCE_TYPE)).toMatchObject({
      resourceKind: "workspace",
      section: "workshop"
    });
    expect(items.find((item) => item.id === DATA_PIPELINE_RESOURCE_TYPE)).toMatchObject({
      resourceKind: "workspace",
      section: "pipeline"
    });
    expect(items.find((item) => item.id === MODEL_TRAINING_JOB_RESOURCE_TYPE)).toMatchObject({
      resourceKind: "workspace",
      section: "modelStudio"
    });
    expect(items.find((item) => item.id === MODEL_RESOURCE_TYPE)).toMatchObject({
      resourceKind: "workspace",
      section: "modelStudio",
      canCreate: false
    });
  });

  it("filters create menu resources by platform capability keywords and category", () => {
    const pipelineMatches = filterNewResourceItems(newResourceItems, {
      category: "all",
      query: "pipe builder",
      translate: i18n.t
    });

    expect(pipelineMatches.map((item) => item.id)).toEqual(["data-pipeline"]);

    const applicationPipelineMatches = filterNewResourceItems(newResourceItems, {
      category: "application",
      query: "pipe builder",
      translate: i18n.t
    });
    expect(applicationPipelineMatches).toEqual([]);

    const logicMatches = filterNewResourceItems(newResourceItems, {
      category: "application",
      query: "aip function",
      translate: i18n.t
    });
    expect(logicMatches.map((item) => item.id)).toContain(RUNTIME_LOGIC_RESOURCE_TYPE);
  });

  it("discovers Notepad from the project create menu for AIP Assist documentation", () => {
    const documentationMatches = filterNewResourceItems(newResourceItems, {
      category: "application",
      query: "aip assist documentation",
      translate: i18n.t
    });
    expect(documentationMatches.map((item) => item.id)).toContain(RUNTIME_NOTEPAD_RESOURCE_TYPE);

    const item = documentationMatches.find((candidate) => candidate.id === RUNTIME_NOTEPAD_RESOURCE_TYPE);
    expect(item).toMatchObject({
      id: RUNTIME_NOTEPAD_RESOURCE_TYPE,
      kind: "navigate",
      resourceKind: "file",
      section: "notepad"
    });

    const project = projectRecordToFileRecord(makeProject());
    const resource = makeResource({
      resourceId: "acme-support-guidelines",
      name: "Acme Co. Support Guidelines",
      resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE,
      section: "notepad"
    });
    expect(createProjectNewResourceSelection(project, item!, resource)).toMatchObject({
      type: "projectNewResource",
      id: "acme-support-guidelines",
      payload: {
        projectId: "project-1",
        resourceId: "acme-support-guidelines",
        resourceName: "Acme Co. Support Guidelines",
        resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE,
        resource: {
          resourceId: "acme-support-guidelines",
          section: "notepad"
        }
      }
    });
  });

  it("filters create menu resources by Chinese platform capability keywords", () => {
    const pipelineMatches = filterNewResourceItems(newResourceItems, {
      category: "all",
      query: "管道",
      translate: zhI18n.t
    });
    expect(pipelineMatches.map((item) => item.id)).toEqual(["data-pipeline"]);

    const logicMatches = filterNewResourceItems(newResourceItems, {
      category: "application",
      query: "逻辑 函数",
      translate: zhI18n.t
    });
    expect(logicMatches.map((item) => item.id)).toContain(RUNTIME_LOGIC_RESOURCE_TYPE);
  });

  it("routes the Data pipeline create action to Pipeline Builder instead of Code repositories", () => {
    const item = newResourceItems.find((candidate) => candidate.id === DATA_PIPELINE_RESOURCE_TYPE);

    expect(item).toMatchObject({
      id: DATA_PIPELINE_RESOURCE_TYPE,
      resourceKind: "workspace",
      section: "pipeline"
    });
    expect(item?.codeHomeCardId).toBeUndefined();
  });

  it("requires Data pipeline resources to be anchored before navigation", () => {
    const item = newResourceItems.find((candidate) => candidate.id === DATA_PIPELINE_RESOURCE_TYPE);
    expect(item).toBeDefined();
    expect(newResourceRequiresProjectResource(item!)).toBe(true);

    const project = projectRecordToFileRecord(makeProject());
    const resource = makeResource({
      resourceId: "pipeline-resource-1",
      kind: "workspace",
      resourceType: DATA_PIPELINE_RESOURCE_TYPE,
      section: "pipeline"
    });
    const selection = createProjectNewResourceSelection(project, item!, resource);

    expect(selection).toMatchObject({
      type: "projectNewResource",
      id: "pipeline-resource-1",
      payload: {
        projectId: "project-1",
        resourceId: "pipeline-resource-1",
        resourceName: "Resource One",
        resourceType: DATA_PIPELINE_RESOURCE_TYPE,
        resource
      }
    });
  });

  it("requires Model Studio training job resources to be anchored before navigation", () => {
    const trainingItem = newResourceItems.find((candidate) => candidate.id === MODEL_TRAINING_JOB_RESOURCE_TYPE);
    const modelItem = newResourceItems.find((candidate) => candidate.id === MODEL_RESOURCE_TYPE);
    expect(trainingItem).toBeDefined();
    expect(modelItem).toMatchObject({ canCreate: false, section: "modelStudio" });
    expect(newResourceRequiresProjectResource(trainingItem!)).toBe(true);

    const project = projectRecordToFileRecord(makeProject());
    const resource = makeResource({
      resourceId: "model-training-resource-1",
      name: "Model Training Resource",
      kind: "workspace",
      resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
      section: "modelStudio"
    });
    const selection = createProjectNewResourceSelection(project, trainingItem!, resource);

    expect(selection).toMatchObject({
      type: "projectNewResource",
      id: "model-training-resource-1",
      payload: {
        projectId: "project-1",
        resourceId: "model-training-resource-1",
        resourceName: "Model Training Resource",
        resourceType: MODEL_TRAINING_JOB_RESOURCE_TYPE,
        resource
      }
    });
  });

  it("builds new Agent selections around project and resource identity", () => {
    const item = newResourceItems.find((candidate) => candidate.id === RUNTIME_AGENT_RESOURCE_TYPE);
    expect(item).toBeDefined();
    expect(newResourceRequiresProjectResource(item!)).toBe(true);

    const project = projectRecordToFileRecord(makeProject());
    const resource = makeResource({
      resourceId: "agent-resource-1",
      kind: "workspace",
      resourceType: RUNTIME_AGENT_RESOURCE_TYPE,
      section: "agentStudio"
    });
    const selection = createProjectNewResourceSelection(project, item!, resource);

    expect(selection).toMatchObject({
      type: "projectNewResource",
      id: "agent-resource-1",
      payload: {
        project,
        projectId: "project-1",
        resourceId: "agent-resource-1",
        resourceName: "Resource One",
        resourceType: RUNTIME_AGENT_RESOURCE_TYPE,
        resource
      }
    });
  });

  it("requires Notepad resources to be anchored before navigation", () => {
    const item = newResourceItems.find((candidate) => candidate.id === RUNTIME_NOTEPAD_RESOURCE_TYPE);
    expect(item).toBeDefined();
    expect(newResourceRequiresProjectResource(item!)).toBe(true);

    const project = projectRecordToFileRecord(makeProject());
    const resource = makeResource({
      resourceId: "notepad-resource-1",
      name: "Company Support Policy",
      kind: "file",
      resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE,
      section: "notepad"
    });
    const selection = createProjectNewResourceSelection(project, item!, resource);

    expect(selection).toMatchObject({
      type: "projectNewResource",
      id: "notepad-resource-1",
      payload: {
        projectId: "project-1",
        resourceId: "notepad-resource-1",
        resourceName: "Company Support Policy",
        resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE,
        resource
      }
    });
  });

  it("routes new runtime Logic creation through AIP Logic before creating the resource", () => {
    const item = newResourceItems.find((candidate) => candidate.id === RUNTIME_LOGIC_RESOURCE_TYPE);
    expect(item).toBeDefined();
    expect(newResourceRequiresProjectResource(item!)).toBe(false);

    const project = projectRecordToFileRecord(makeProject());
    const createSelection = createProjectNewResourceSelection(project, item!);

    expect(createSelection).toMatchObject({
      type: "projectNewResource",
      id: RUNTIME_LOGIC_RESOURCE_TYPE,
      payload: {
        projectId: "project-1",
        resourceType: RUNTIME_LOGIC_RESOURCE_TYPE
      }
    });
    expect(createSelection.payload.resourceId).toBeUndefined();
    expect(createSelection.payload.resource).toBeUndefined();
  });

  it("keeps existing runtime Logic resources anchored for opening", () => {
    const item = newResourceItems.find((candidate) => candidate.id === RUNTIME_LOGIC_RESOURCE_TYPE);
    expect(item).toBeDefined();

    const project = projectRecordToFileRecord(makeProject());
    const resource = makeResource({
      resourceId: "logic-resource-1",
      kind: "repository",
      resourceType: RUNTIME_LOGIC_RESOURCE_TYPE,
      section: "aipLogic"
    });
    const selection = createProjectNewResourceSelection(project, item!, resource);

    expect(selection).toMatchObject({
      type: "projectNewResource",
      id: "logic-resource-1",
      payload: {
        projectId: "project-1",
        resourceId: "logic-resource-1",
        resourceName: "Resource One",
        resourceType: RUNTIME_LOGIC_RESOURCE_TYPE,
        resource
      }
    });
  });

  it("requires Analysis resources to be anchored before navigation", () => {
    const item = newResourceItems.find((candidate) => candidate.id === RUNTIME_ANALYSIS_RESOURCE_TYPE);
    expect(item).toBeDefined();
    expect(newResourceRequiresProjectResource(item!)).toBe(true);

    const project = projectRecordToFileRecord(makeProject());
    const resource = makeResource({
      resourceId: "analysis-resource-1",
      kind: "workspace",
      resourceType: RUNTIME_ANALYSIS_RESOURCE_TYPE,
      section: "analysis"
    });
    const selection = createProjectNewResourceSelection(project, item!, resource);

    expect(selection).toMatchObject({
      type: "projectNewResource",
      id: "analysis-resource-1",
      payload: {
        projectId: "project-1",
        resourceId: "analysis-resource-1",
        resourceName: "Resource One",
        resourceType: RUNTIME_ANALYSIS_RESOURCE_TYPE,
        resource
      }
    });
  });

  it("requires Workshop resources to be anchored before navigation", () => {
    const item = newResourceItems.find((candidate) => candidate.id === RUNTIME_WORKSHOP_RESOURCE_TYPE);
    expect(item).toBeDefined();
    expect(newResourceRequiresProjectResource(item!)).toBe(true);

    const project = projectRecordToFileRecord(makeProject());
    const resource = makeResource({
      resourceId: "workshop-resource-1",
      kind: "workspace",
      resourceType: RUNTIME_WORKSHOP_RESOURCE_TYPE,
      section: "workshop"
    });
    const selection = createProjectNewResourceSelection(project, item!, resource);

    expect(selection).toMatchObject({
      type: "projectNewResource",
      id: "workshop-resource-1",
      payload: {
        projectId: "project-1",
        resourceId: "workshop-resource-1",
        resourceName: "Resource One",
        resourceType: RUNTIME_WORKSHOP_RESOURCE_TYPE,
        resource
      }
    });
  });

  it("maps platform projects to file explorer records", () => {
    const project = makeProject({ icon: "" });

    const record = projectRecordToFileRecord(project);

    expect(record).toMatchObject({
      id: "project-1",
      kind: "project",
      name: "Project One",
      description: "Project description",
      portfolio: "Manufacturing",
      role: "owner",
      lastViewed: "2026-05-22T00:00:00.000Z",
      icon: "folder-close",
      section: "ontology"
    });
    expect(record.payload).toBe(project);
    expect(projectRecordFromFileRecord(record)).toBe(project);
    expect(projectRecordFromFileRecord({ ...record, payload: { projectId: "project-1" } })).toBeNull();
  });

  it("sorts project members by project role and display name", () => {
    const members = [
      { principalId: "viewer-2", displayName: "Viewer B", role: "viewer" as const, addedAt: "", addedBy: "" },
      { principalId: "member-1", role: "member" as const, addedAt: "", addedBy: "" },
      { principalId: "owner-1", displayName: "Owner A", role: "owner" as const, addedAt: "", addedBy: "" },
      { principalId: "viewer-1", displayName: "Viewer A", role: "viewer" as const, addedAt: "", addedBy: "" }
    ];

    expect(sortProjectMembers(members).map((member) => member.principalId)).toEqual([
      "owner-1",
      "member-1",
      "viewer-1",
      "viewer-2"
    ]);
    expect(projectMemberDisplayName(members[1])).toBe("member-1");
    expect(projectMemberDisplayName(members[2])).toBe("Owner A");
  });

  it("marks internal system and archived projects as hidden from user-facing project lists", () => {
    expect(isUserVisibleProjectRecord(makeProject())).toBe(true);
    expect(isUserVisibleProjectRecord(makeProject({
      projectId: "project-system",
      metadata: { kind: "system" }
    }))).toBe(false);
    expect(isUserVisibleProjectRecord(makeProject({
      projectId: "project-archived",
      status: "archived"
    }))).toBe(false);
  });

  it("marks archived non-system projects as visible in project trash", () => {
    expect(isTrashVisibleProjectRecord(makeProject())).toBe(false);
    expect(isTrashVisibleProjectRecord(makeProject({
      projectId: "project-archived",
      status: "archived"
    }))).toBe(true);
    expect(isTrashVisibleProjectRecord(makeProject({
      projectId: "project-system-archived",
      status: "archived",
      metadata: { kind: "system" }
    }))).toBe(false);
  });

  it("replays selecting a user-visible project as the Files workspace start state", () => {
    const project = makeProject({
      projectId: "aip-agents",
      name: "AIP Agents",
      portfolio: "Ontology Learning"
    });
    const hiddenSystemProject = makeProject({
      projectId: "project-system",
      name: "System Project",
      metadata: { kind: "system" }
    });
    const visibleProjects = [project, hiddenSystemProject].filter(isUserVisibleProjectRecord);

    expect(visibleProjects.map((candidate) => candidate.projectId)).toEqual(["aip-agents"]);

    const projectRow = projectRecordToFileRecord(visibleProjects[0]);
    expect(projectRow).toMatchObject({
      id: "aip-agents",
      kind: "project",
      name: "AIP Agents",
      portfolio: "Ontology Learning",
      role: "owner"
    });
    expect(projectRecordFromFileRecord(projectRow)).toBe(project);
  });

  it("deduplicates file explorer records by id while preserving the first row", () => {
    const canonical = projectRecordToFileRecord(makeProject({
      projectId: "project-infrastructure",
      name: "Platform Infrastructure"
    }));
    const duplicate = {
      ...canonical,
      name: "Foundry Platform workspace",
      portfolio: "Platform demo core assets"
    };
    const userProject = projectRecordToFileRecord(makeProject({
      projectId: "project-user",
      name: "User Project"
    }));

    expect(dedupeFileExplorerRecordsById([canonical, duplicate, userProject])).toEqual([
      canonical,
      userProject
    ]);
  });

  it("maps persisted project resources to workspace files", () => {
    const olderRepository = makeResource({
      resourceId: "repo-resource",
      name: "Repo resource",
      kind: "repository",
      status: "draft",
      icon: "code",
      updatedAt: "2026-05-21T00:00:00.000Z",
      tags: ["Ready"]
    });
    const newerLink = makeResource({
      resourceId: "link-resource",
      name: "Link resource",
      kind: "link",
      status: "draft",
      icon: "link",
      updatedAt: "2026-05-23T00:00:00.000Z",
      section: "workshop",
      metadata: { pinned: true }
    });

    const files = projectResourcesToWorkspaceFiles([olderRepository, newerLink], i18n.t("status.draft"));

    expect(files.map((file) => file.id)).toEqual(["link-resource", "repo-resource"]);
    expect(files[0]).toMatchObject({
      name: "Link resource",
      kind: "file",
      icon: "link",
      lastUpdated: "2026-05-23T00:00:00.000Z",
      tags: ["Draft"],
      pinned: true,
      section: "workshop"
    });
    expect(files[0].payload).toBe(newerLink);
    expect(files[1]).toMatchObject({ kind: "repository", tags: ["Ready"] });
    expect(projectResourceKind("folder")).toBe("folder");
    expect(projectResourceKind("workspace")).toBe("file");
  });

  it("derives SQL table route targets for Data Connection mirror dataset resources", () => {
    const windchillMirror = makeResource({
      resourceId: "data-connection-mirror-project-source-sync",
      name: "Windchill WRS/OData - entityset:ProdMgmt/Parts",
      resourceType: "dataset",
      section: "datasetPreview",
      tags: ["data-connection", "mirror", "dataset", "source-windchill-wrs-core", "entityset:ProdMgmt/Parts"],
      metadata: {
        dataConnection: {
          kind: "data_connection.mirror_output_dataset",
          version: 1,
          sourceId: "source-windchill-wrs-core",
          targetDatasetId: "ontology/windchill",
          targetObjectTypeId: "entityset:ProdMgmt/Parts"
        }
      }
    });

    expect(projectResourceDatasetPreviewRouteTarget(windchillMirror))
      .toBe("windchill_wrs_core_entityset_prodmgmt_parts");
    expect(projectResourceDatasetPreviewRouteTarget(makeResource({
      resourceType: "dataset",
      metadata: { dataConnection: { sourceId: "source-windchill-wrs-core" } }
    }))).toBeNull();
    expect(projectResourceDatasetPreviewRouteTarget(makeResource({
      resourceType: "upload-files",
      section: "datasetPreview"
    }))).toBeNull();
  });

  it("builds persisted resource inspector rows without exposing raw metadata json", () => {
    const resource = makeResource({
      kind: "link",
      resourceType: "web-link",
      status: "draft",
      sourceUrl: "https://example.test/spec",
      fileCount: 3,
      fileNames: ["spec.pdf", "bom.csv", "drawing.step"],
      tags: ["Reference"],
      metadata: { projectName: "Project One" }
    });

    const rows = projectResourceInspectorRows(resource, i18n.t, (value) => value ?? "missing");
    const byId = new Map(rows.map((row) => [row.id, row]));

    expect(byId.get("resourceId")).toMatchObject({
      labelKey: "files.rid",
      value: "resource-1",
      monospace: true
    });
    expect(byId.get("projectId")?.value).toBe("project-1");
    expect(byId.get("resourceType")?.value).toBe("web-link");
    expect(byId.get("resourceKind")?.value).toBe("link");
    expect(byId.get("status")?.value).toBe("Draft");
    expect(byId.get("sourceUrl")).toMatchObject({
      value: "https://example.test/spec",
      monospace: true
    });
    expect(byId.get("fileCount")?.value).toBe("3");
    expect(byId.get("fileNames")?.value).toBe("spec.pdf, bom.csv, drawing.step");
    expect(byId.get("tags")?.value).toBe("Reference");
    expect(byId.has("metadata")).toBe(false);
  });

  it("maps project repositories to workspace files", () => {
    const project = projectRecordToFileRecord(makeProject());
    const unrelatedRepo = makeRepo({
      repoId: "repo-other",
      projectContext: {
        projectId: "project-other",
        name: "Other",
        portfolio: "Manufacturing",
        location: "/Manufacturing/Other",
        pathSegments: ["Manufacturing", "Other"]
      }
    });
    const olderFunctionRepo = makeRepo({
      repoId: "repo-function",
      name: "Function repo",
      kind: "function",
      templateId: undefined,
      updatedAt: "2026-05-21T00:00:00.000Z",
      languages: ["TypeScript"]
    });
    const newerPipelineRepo = makeRepo({
      repoId: "repo-pipeline",
      name: "Pipeline repo",
      updatedAt: "2026-05-23T00:00:00.000Z"
    });

    const files = projectRepositoriesToWorkspaceFiles(project, [olderFunctionRepo, unrelatedRepo, newerPipelineRepo]);

    expect(files.map((file) => file.id)).toEqual(["project-1-repo-repo-pipeline", "project-1-repo-repo-function"]);
    expect(files[0]).toMatchObject({
      name: "Pipeline repo",
      kind: "repository",
      icon: "flow-linear",
      tags: ["pipeline", "pipeline-template", "TypeScript", "SQL"],
      section: "code"
    });
    expect(files[0].payload).toMatchObject({
      project,
      repo: newerPipelineRepo,
      repoId: "repo-pipeline",
      templateId: "pipeline-template",
      kind: "pipeline",
      entrypoint: "src/main.ts"
    });
    expect(files[1]).toMatchObject({
      name: "Function repo",
      icon: "function",
      tags: ["function", "TypeScript"]
    });
    expect(repositoryResourceIcon("model")).toBe("cube");
    expect(repositoryResourceIcon("analysis")).toBe("code");
    expect(repositoryResourceIcon()).toBe("code");
  });

  it("preserves archived repository records as restorable workspace files", () => {
    const project = projectRecordToFileRecord(makeProject());
    const archivedRepo = makeRepo({
      repoId: "repo-archived",
      name: "Archived repo",
      status: "archived",
      archivedAt: "2026-05-24T00:00:00.000Z"
    });

    const files = projectRepositoriesToWorkspaceFiles(project, [archivedRepo]);

    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({
      id: "project-1-repo-repo-archived",
      name: "Archived repo",
      kind: "repository",
      section: "code"
    });
    expect(repositoryFromProjectWorkspaceFile(files[0])).toBe(archivedRepo);
  });

  it("only restores archived upload resources when their file references remain", () => {
    expect(canRestoreProjectResource(makeResource({
      status: "archived",
      resourceType: "web-link"
    }))).toBe(true);
    expect(canRestoreProjectResource(makeResource({
      status: "active",
      resourceType: "web-link"
    }))).toBe(false);
    expect(canRestoreProjectResource(makeResource({
      status: "archived",
      resourceType: "upload-files",
      fileCount: 1,
      fileNames: ["source.csv"]
    }))).toBe(true);
    expect(canRestoreProjectResource(makeResource({
      status: "archived",
      resourceType: "upload-files",
      fileCount: undefined,
      fileNames: undefined,
      files: undefined
    }))).toBe(false);
  });

  it("keeps archived upload resources visible while distinguishing soft archive from deleted file payloads", () => {
    const softArchivedUpload = makeResource({
      resourceId: "upload-soft-archived",
      name: "Archived upload",
      resourceType: "upload-files",
      status: "archived",
      fileCount: 2,
      fileNames: ["qa.csv", "disposition.pdf"],
      updatedAt: "2026-05-24T00:00:00.000Z"
    });
    const deletedUpload = makeResource({
      resourceId: "upload-deleted",
      name: "Deleted upload",
      resourceType: "upload-files",
      status: "archived",
      fileCount: undefined,
      fileNames: undefined,
      files: undefined,
      updatedAt: "2026-05-23T00:00:00.000Z"
    });

    const files = projectResourcesToWorkspaceFiles([deletedUpload, softArchivedUpload], i18n.t("status.draft"));

    expect(files.map((file) => file.id)).toEqual(["upload-soft-archived", "upload-deleted"]);
    expect(files.map((file) => projectResourceFromWorkspaceFile(file))).toEqual([softArchivedUpload, deletedUpload]);
    expect(canRestoreProjectResource(projectResourceFromWorkspaceFile(files[0])!)).toBe(true);
    expect(canRestoreProjectResource(projectResourceFromWorkspaceFile(files[1])!)).toBe(false);
  });

  it("renders uploaded folder resources as folders instead of dataset files", () => {
    const uploadedFolder = makeResource({
      resourceId: "folder-upload",
      name: "微创demo事列",
      kind: "folder",
      resourceType: "upload-files",
      icon: "upload"
    });
    const files = projectResourcesToWorkspaceFiles([uploadedFolder], i18n.t("status.draft"));

    expect(files[0]).toMatchObject({
      id: "folder-upload",
      kind: "folder",
      icon: "folder-close"
    });
    expect(projectResourceIcon(uploadedFolder)).toBe("folder-close");
  });

  it("normalizes runtime agent resources to the AIP Agent Studio icon", () => {
    const runtimeAgent = makeResource({
      resourceId: "agent-resource",
      name: "School admissions assistant",
      kind: "workspace",
      resourceType: RUNTIME_AGENT_RESOURCE_TYPE,
      icon: "chat",
      section: "agentStudio"
    });
    const files = projectResourcesToWorkspaceFiles([runtimeAgent], i18n.t("status.draft"));

    expect(files[0]).toMatchObject({
      id: "agent-resource",
      icon: "robot",
      section: "agentStudio"
    });
    expect(projectResourceIcon(runtimeAgent)).toBe("robot");
  });

  it("computes default resource names from existing resource counts", () => {
    const folderItem = newResourceItems.find((item) => item.id === "folder");
    const uploadItem = newResourceItems.find((item) => item.id === "upload-files");
    if (!folderItem || !uploadItem) throw new Error("Expected test resource items");
    const resources = [
      makeResource({ resourceId: "folder-1", resourceType: "folder" }),
      makeResource({ resourceId: "folder-2", resourceType: "folder" }),
      makeResource({ resourceId: "link-1", resourceType: "web-link" })
    ];

    expect(getDefaultProjectResourceName(folderItem, resources, i18n.t)).toBe("Untitled Folder 3");
    expect(getDefaultProjectResourceName(uploadItem, resources, i18n.t)).toBe("Uploaded files 1");
  });

  it("extracts repositories from project workspace file payloads", () => {
    const project: FileExplorerRecord = projectRecordToFileRecord(makeProject());
    const repo = makeRepo();
    const repoFile = projectRepositoryToWorkspaceFile(project, repo);

    expect(repositoryFromProjectWorkspaceFile(repoFile)).toBe(repo);
    expect(repositoryFromProjectWorkspaceFile({
      id: "file-1",
      name: "Plain file",
      kind: "file",
      icon: "document",
      payload: { repoId: "repo-1" }
    })).toBeNull();
  });

  it("extracts persisted resources from project workspace file payloads", () => {
    const resource = makeResource();
    const files = projectResourcesToWorkspaceFiles([resource], i18n.t("status.draft"));

    expect(projectResourceFromWorkspaceFile(files[0])).toBe(resource);
    expect(projectResourceFromWorkspaceFile({
      id: "repo-file",
      name: "Repository file",
      kind: "repository",
      icon: "code",
      payload: { repoId: "repo-1" }
    })).toBeNull();
  });

  it("offers all folders as destinations when moving a non-folder resource", () => {
    const source = projectResourcesToWorkspaceFiles([
      makeResource({ resourceId: "file-1", name: "Report", resourceType: "web-link" })
    ], i18n.t("status.draft"))[0];
    const folders = projectResourcesToWorkspaceFiles([
      makeResource({ resourceId: "folder-b", name: "Beta", kind: "folder", resourceType: "folder" }),
      makeResource({ resourceId: "folder-a", name: "Alpha", kind: "folder", resourceType: "folder" })
    ], i18n.t("status.draft"));

    expect(projectMoveDestinationFolders(source, [source, ...folders]).map((folder) => folder.id))
      .toEqual(["folder-a", "folder-b"]);
  });

  it("prevents moving a folder into itself or any descendant", () => {
    const [source, child, grandchild, sibling] = projectResourcesToWorkspaceFiles([
      makeResource({ resourceId: "source", name: "Source", kind: "folder", resourceType: "folder" }),
      makeResource({
        resourceId: "child",
        name: "Child",
        kind: "folder",
        resourceType: "folder",
        metadata: { parentFolderId: "source" }
      }),
      makeResource({
        resourceId: "grandchild",
        name: "Grandchild",
        kind: "folder",
        resourceType: "folder",
        metadata: { parentFolderId: "child" }
      }),
      makeResource({ resourceId: "sibling", name: "Sibling", kind: "folder", resourceType: "folder" })
    ], i18n.t("status.draft")).sort((left, right) => (
      ["source", "child", "grandchild", "sibling"].indexOf(left.id)
      - ["source", "child", "grandchild", "sibling"].indexOf(right.id)
    ));

    expect(projectMoveDestinationFolders(source, [source, child, grandchild, sibling]).map((folder) => folder.id))
      .toEqual(["sibling"]);
  });

  it("builds a bounded folder breadcrumb even when persisted metadata contains a cycle", () => {
    const parent: ProjectWorkspaceFile = {
      id: "parent",
      name: "Parent",
      kind: "folder",
      icon: "folder-close",
      parentId: "child"
    };
    const child: ProjectWorkspaceFile = {
      id: "child",
      name: "Child",
      kind: "folder",
      icon: "folder-close",
      parentId: "parent"
    };

    expect(projectFolderPath(child, new Map([
      [parent.id, parent],
      [child.id, child]
    ])).map((folder) => folder.id)).toEqual(["parent", "child"]);
  });
});

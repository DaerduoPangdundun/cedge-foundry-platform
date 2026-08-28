import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  CODE_REPOSITORY_RESOURCE_TYPE,
  createEmptyNotepadDocumentContent,
  DATA_PIPELINE_RESOURCE_TYPE,
  HONG_KONG_SCHOOL_PROJECT_ID,
  MAP_LAYER_RESOURCE_TYPE,
  NOTEPAD_DOCUMENT_CONTENT_KIND,
  NOTEPAD_DOCUMENT_CONTENT_VERSION,
  OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID,
  OFFICIAL_DEMO_PROJECT,
  OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE,
  OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID,
  OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE,
  OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID,
  OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_RESOURCE_ID,
  OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_RESOURCE_ID,
  OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID,
  OFFICIAL_DEMO_SCHOOL_POLICY_LOGIC_RESOURCE_ID,
  OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_ID,
  OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID,
  RUNTIME_NOTEPAD_RESOURCE_TYPE,
  SINGAPORE_MARITIME_OPERATIONS_PROJECT_ID,
  SQL_STUDIO_PROJECT
} from "#shared";
import {
  convergeBuiltInProjectCatalog,
  createPlatformProjectService as createRawPlatformProjectService,
  PlatformProjectError
} from "./platform_projects.js";
import {
  listAllResourceFileRecords,
  projectResourceFileBlobCollection
} from "./platform_projects_helpers.js";
import { loadPipelineWorkspace } from "../../pipeline/core/workspace.js";
import type {
  PlatformProjectRecord,
  PlatformProjectResourceFileMetadata,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "./platform_project_contract.js";

import type {
  PlatformPersistenceEvent,
  PlatformPersistenceRecord,
  PlatformPersistenceRecordKey,
  PlatformPersistenceRecordQuery,
  PlatformPersistenceTransaction,
  PlatformPersistenceTransactionQuery,
  PlatformPersistenceValueKey
} from "../../core/persistence/platform_persistence_primitives.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformPersistenceSummaryResponse } from "../../core/persistence/platform_persistence_summary.js";
import {
  boundedProjectResourceFileListLimit,
  decodeProjectResourceFileBranchCursor,
  decodeProjectResourceFileCursor,
  decodeProjectResourceFileTransactionCursor,
  encodeProjectResourceFileBranchCursor,
  encodeProjectResourceFileCursor,
  encodeProjectResourceFileTransactionCursor,
  normalizeProjectResourceFileBranchName,
  projectResourceFileBranchResolutionChain,
  type PlatformProjectResourceFileBranchCreateOptions,
  type PlatformProjectResourceFileBranchListOptions,
  type PlatformProjectResourceFileBranchListPage,
  type PlatformProjectResourceFileBranchRecord,
  type PlatformProjectResourceFileBlob,
  type PlatformProjectResourceFileListOptions,
  type PlatformProjectResourceFileListPage,
  type PlatformProjectResourceFileStorageManifest,
  type PlatformProjectResourceFileTransactionListOptions,
  type PlatformProjectResourceFileTransactionListPage,
  type PlatformProjectResourceFileTransactionRecord
} from "./platform_project_resource_file_persistence.js";
import {
  decodeProjectCursor,
  decodeProjectResourceCursor,
  projectIsAfterCursor,
  projectResourceIsAfterCursor,
  type PlatformProjectListFilters,
  type PlatformProjectResourceCursor,
  type PlatformProjectResourceListFilters,
  type PlatformProjectResourceSearchFilters
} from "./platform_project_resource_persistence.js";
import { INTERNAL_PLATFORM_PROJECT_ID } from "./platform_project_infrastructure.js";
import {
  projectManageAccessElevation,
  projectServiceAccessElevation,
  projectTestServiceAccessElevation
} from "./platform_project_access_elevation.js";

import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import {
  listPlatformDatasetKernelActiveViewTestRecords,
  listPlatformDatasetKernelProjectionTestEntries
} from "../../core/persistence/platform_dataset_kernel_projection_test_support.js";

const PROJECT_TEST_TENANT = { organizationId: "org-project-test", spaceId: "space-project-test" };

function createPlatformProjectService(
  ...args: Parameters<typeof createRawPlatformProjectService>
): PlatformProjectService {
  const service = createRawPlatformProjectService(...args);
  return new Proxy(service, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (typeof value !== "function") return value;
      return (...callArgs: unknown[]) => {
        const last = callArgs.at(-1);
        if (last && typeof last === "object" && !Array.isArray(last)) {
          callArgs[callArgs.length - 1] = { ...PROJECT_TEST_TENANT, ...last };
        } else {
          callArgs.push(PROJECT_TEST_TENANT);
        }
        return Reflect.apply(value, target, callArgs);
      };
    }
  });
}

const OFFICIAL_DEMO_PROJECT_ID = OFFICIAL_DEMO_PROJECT.projectId;

describe("platform project service", () => {
  it("converges built-in projects into the governed catalog without overwriting changes", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "built-in-project-convergence";
    await convergeBuiltInProjectCatalog(persistence, { namespace }, PROJECT_TEST_TENANT);
    const projectPersistence = persistence.projectResources;
    assert.ok(projectPersistence);
    for (const projectId of [HONG_KONG_SCHOOL_PROJECT_ID, SINGAPORE_MARITIME_OPERATIONS_PROJECT_ID, INTERNAL_PLATFORM_PROJECT_ID]) {
      assert.ok(await projectPersistence.getProject(namespace, projectId, PROJECT_TEST_TENANT));
    }
    assert.equal(await projectPersistence.getProject(namespace, OFFICIAL_DEMO_PROJECT_ID, PROJECT_TEST_TENANT), null);
    assert.equal(await projectPersistence.getProject(namespace, SQL_STUDIO_PROJECT.projectId, PROJECT_TEST_TENANT), null);

    const projects = createPlatformProjectService("unused", { namespace }, persistence);
    assert.ok(projects.updateProject);
    await projects.updateProject(HONG_KONG_SCHOOL_PROJECT_ID, {
      name: "Governed Hong Kong School",
      actor: "platform-admin",
      ...projectManageAccessElevation("platform-admin")
    });
    assert.ok(persistence.listEvents);
    const updateEvents = await persistence.listEvents({
      namespace,
      ...PROJECT_TEST_TENANT,
      area: "projects",
      eventTypes: ["project.updated"],
      recordId: HONG_KONG_SCHOOL_PROJECT_ID
    });
    assert.deepEqual(updateEvents.at(-1)?.payload.authorization, {
      kind: "project_access",
      mode: "elevated",
      actor: "platform-admin",
      capability: "project.manage",
      elevation: {
        kind: "platform_permission",
        principalId: "platform-admin",
        permission: "project.manage",
        reason: "project.manage"
      }
    });
    await convergeBuiltInProjectCatalog(persistence, { namespace }, PROJECT_TEST_TENANT);
    assert.equal(
      (await projectPersistence.getProject(namespace, HONG_KONG_SCHOOL_PROJECT_ID, PROJECT_TEST_TENANT))?.name,
      "Governed Hong Kong School"
    );
  });

  it("lists project resource type descriptors for the Files create menu", async () => {
    await withProjectService(async (service) => {
      const listed = await service.listResourceTypes();
      assert.equal(listed.ok, true);
      assert.equal(listed.kind, "platform_project_resource_types");
      assert.equal(listed.total, listed.resourceTypes.length);

      const byId = new Map(listed.resourceTypes.map((resourceType) => [resourceType.id, resourceType]));
      const folder = byId.get("folder");
      const webLink = byId.get("web-link");
      const upload = byId.get("upload-files");
      const mapLayer = byId.get(MAP_LAYER_RESOURCE_TYPE);
      const codeRepository = byId.get(CODE_REPOSITORY_RESOURCE_TYPE);
      const notepad = byId.get(RUNTIME_NOTEPAD_RESOURCE_TYPE);
      const analysis = byId.get("runtime-analysis");
      const logic = byId.get("runtime-logic");
      const workshop = byId.get("runtime-workshop");
      const actionType = byId.get("action-type");
      assert.ok(folder);
      assert.ok(webLink);
      assert.ok(upload);
      assert.ok(mapLayer);
      assert.ok(codeRepository);
      assert.ok(notepad);
      assert.ok(analysis);
      assert.ok(logic);
      assert.ok(workshop);
      assert.ok(actionType);

      assert.equal(folder.createMode, "folder");
      assert.equal(folder.resourceKind, "folder");
      assert.equal(folder.fileNameKey, "files.newResource.untitledFolder");
      assert.equal(folder.actions.rename, true);
      assert.equal(webLink.createMode, "file");
      assert.equal(webLink.resourceKind, "link");
      assert.equal(upload.category, "data");
      assert.equal(mapLayer.createMode, "navigate");
      assert.equal(mapLayer.resourceKind, "workspace");
      assert.equal(mapLayer.section, "map");
      assert.equal(codeRepository.category, "data");
      assert.equal(codeRepository.createMode, "navigate");
      assert.equal(codeRepository.resourceKind, "repository");
      assert.equal(codeRepository.section, "code");
      assert.equal(notepad.createMode, "navigate");
      assert.equal(notepad.category, "application");
      assert.equal(notepad.resourceKind, "file");
      assert.equal(notepad.section, "notepad");
      assert.equal(analysis.createMode, "navigate");
      assert.equal(analysis.category, "analytics");
      assert.equal(analysis.resourceKind, "workspace");
      assert.equal(analysis.section, "analysis");
      assert.equal(logic.createMode, "navigate");
      assert.equal(logic.resourceKind, "repository");
      assert.equal(logic.section, "aipLogic");
      assert.equal(logic.codeHomeCardId, undefined);
      assert.equal(workshop.createMode, "navigate");
      assert.equal(workshop.resourceKind, "workspace");
      assert.equal(workshop.section, "workshop");
      assert.equal(actionType.createMode, "navigate");
      assert.equal(actionType.resourceKind, "workspace");
      assert.equal(actionType.section, "ontology");
    });
  });

  it("creates, gets, and lists projects with normalized fields", async () => {
    await withProjectService(async (service) => {
      const created = await service.createProject({
        name: " Files Import ",
        description: " Backed project drafts ",
        portfolio: " Resources ",
        actor: " operator-1 ",
        tags: ["files", "files", "", 42],
        members: [
          { principalId: " viewer-1 ", displayName: " Viewer One ", role: "viewer" },
          { principalId: "member-1", role: "member" }
        ],
        metadata: { source: "files-import" }
      });

      assert.equal(created.ok, true);
      assert.equal(created.kind, "platform_project");
      assert.ok(created.project);
      assert.match(created.project.projectId, /^project-files-import-[a-f0-9]{8}$/);
      assert.equal(created.project.name, "Files Import");
      assert.equal(created.project.description, "Backed project drafts");
      assert.equal(created.project.portfolio, "Resources");
      assert.equal(created.project.status, "active");
      assert.equal(created.project.createdBy, "operator-1");
      assert.deepEqual(created.project.tags, ["files"]);
      assert.deepEqual(created.project.members.map((member) => ({
        principalId: member.principalId,
        displayName: member.displayName,
        role: member.role,
        addedBy: member.addedBy
      })), [
        { principalId: "operator-1", displayName: undefined, role: "owner", addedBy: "operator-1" },
        { principalId: "viewer-1", displayName: "Viewer One", role: "viewer", addedBy: "operator-1" },
        { principalId: "member-1", displayName: undefined, role: "member", addedBy: "operator-1" }
      ]);
      assert.deepEqual(created.project.metadata, { source: "files-import" });

      const fetched = await service.getProject(created.project.projectId, { actor: "operator-1" });
      assert.deepEqual(fetched.project, created.project);
      assert.deepEqual(fetched.project?.effectiveAccess, {
        role: "owner",
        source: "membership",
        matchedMemberPrincipalIds: ["operator-1"],
        canReadResources: true,
        canWriteResources: true,
        canManageProject: true,
        canManageMembers: true
      });

      const groupMember = await service.getProject(created.project.projectId, {
        actor: "group-user",
        actorGroups: ["member-1"]
      });
      assert.deepEqual(groupMember.project?.effectiveAccess, {
        role: "member",
        source: "membership",
        matchedMemberPrincipalIds: ["member-1"],
        canReadResources: true,
        canWriteResources: true,
        canManageProject: false,
        canManageMembers: false
      });

      const platformManager = await service.getProject(created.project.projectId, {
        actor: "global-project-manager",
        ...projectManageAccessElevation("global-project-manager")
      });
      assert.deepEqual(platformManager.project?.effectiveAccess, {
        role: null,
        source: "platform_permission",
        matchedMemberPrincipalIds: [],
        canReadResources: true,
        canWriteResources: true,
        canManageProject: true,
        canManageMembers: true
      });

      const publicDemoReader = await service.getProject(OFFICIAL_DEMO_PROJECT_ID, { actor: "demo-reader" });
      assert.deepEqual(publicDemoReader.project?.effectiveAccess, {
        role: null,
        source: "public_read",
        matchedMemberPrincipalIds: [],
        canReadResources: true,
        canWriteResources: false,
        canManageProject: false,
        canManageMembers: false
      });

      const builtInOwner = await service.getProject(OFFICIAL_DEMO_PROJECT_ID, { actor: "platform-admin" });
      assert.equal(builtInOwner.project?.effectiveAccess?.role, "owner");
      assert.equal(builtInOwner.project?.effectiveAccess?.canManageProject, true);
      assert.equal(builtInOwner.project?.effectiveAccess?.canManageMembers, false);

      const listed = await service.listProjects();
      assert.equal(listed.ok, true);
      assert.equal(listed.kind, "platform_projects");
      assert.equal(listed.total, 3);
      assert.equal(listed.items[0].projectId, created.project.projectId);
      assert.ok(listed.items.some((project) => project.projectId === HONG_KONG_SCHOOL_PROJECT_ID));
      assert.ok(listed.items.some((project) => project.projectId === SINGAPORE_MARITIME_OPERATIONS_PROJECT_ID));
      assert.equal(listed.items.some((project) => project.projectId === OFFICIAL_DEMO_PROJECT_ID), false);
      assert.equal(listed.items.some((project) => project.projectId === SQL_STUDIO_PROJECT.projectId), false);
      assert.equal(listed.items.some((project) => project.projectId === INTERNAL_PLATFORM_PROJECT_ID), false);
    });
  });

  it("updates project metadata through owner-managed persistence", async () => {
    await withProjectService(async (service) => {
      const created = await service.createProject({
        name: "Files Import",
        description: "Initial description",
        portfolio: "Resources",
        actor: "owner-1",
        members: [{ principalId: "member-1", role: "member" }],
        tags: ["draft"],
        metadata: { source: "initial" }
      });
      assert.ok(created.project);
      assert.ok(service.updateProject);

      const updated = await service.updateProject(created.project.projectId, {
        name: "Files Import Renamed",
        description: null,
        portfolio: "Production",
        tags: ["production", "production", ""],
        ontologyResourceAccess: [{
          resourceKind: "object_type",
          resourceId: "SensitiveAsset",
          inheritance: "restricted",
          grants: [{ principalId: "security-reviewers", capabilities: ["view", "ontology.review"] }]
        }],
        metadata: { source: "project-settings" },
        actor: "owner-1"
      });

      assert.ok(updated.project);
      assert.equal(updated.project.projectId, created.project.projectId);
      assert.equal(updated.project.name, "Files Import Renamed");
      assert.equal(updated.project.description, undefined);
      assert.equal(updated.project.portfolio, "Production");
      assert.equal(updated.project.updatedBy, "owner-1");
      assert.deepEqual(updated.project.tags, ["production"]);
      assert.deepEqual(updated.project.ontologyResourceAccess, [{
        resourceKind: "object_type",
        resourceId: "SensitiveAsset",
        inheritance: "restricted",
        grants: [{ principalId: "security-reviewers", capabilities: ["view", "ontology.review"] }]
      }]);
      assert.deepEqual(updated.project.metadata, { source: "project-settings" });
      assert.deepEqual((await service.getProject(created.project.projectId, { actor: "owner-1" })).project, updated.project);
    });
  });

  it("updates one ontology resource ACL without replacing siblings and writes a dedicated audit event", async () => {
    const persistence = createMemoryPlatformPersistence();
    await withProjectService(async (service) => {
      const created = await service.createProject({
        name: "Ontology ACL",
        actor: "owner-1",
        ontologyResourceAccess: [{
          resourceKind: "link_type",
          resourceId: "AssetOwner",
          inheritance: "restricted",
          grants: [{ principalId: "owners", capabilities: ["view"] }]
        }]
      });
      assert.ok(created.project);
      assert.ok(service.updateOntologyResourceAccessPolicy);

      const updated = await service.updateOntologyResourceAccessPolicy(
        created.project.projectId,
        "object_type",
        "SensitiveAsset",
        {
          actor: "owner-1",
          expectedPolicyRevision: null,
          expectedProjectUpdatedAt: created.project.updatedAt,
          inheritance: "restricted",
          grants: [{ principalId: "analysts", capabilities: ["view", "ontology.edit"] }]
        }
      );
      assert.equal(updated.project?.ontologyResourceAccess?.length, 2);
      assert.ok(updated.project?.ontologyResourceAccess?.some((policy) => policy.resourceId === "AssetOwner"));
      assert.deepEqual(
        updated.project?.ontologyResourceAccess?.find((policy) => policy.resourceId === "SensitiveAsset")?.grants,
        [{ principalId: "analysts", capabilities: ["view", "ontology.edit"] }]
      );
      assert.equal(updated.policyRevision, 1);
      assert.equal(updated.project.updatedAt, created.project.updatedAt);

      const siblingUpdated = await service.updateOntologyResourceAccessPolicy(
        created.project.projectId,
        "link_type",
        "AssetOwner",
        {
          actor: "owner-1",
          expectedPolicyRevision: null,
          inheritance: "restricted",
          grants: [{ principalId: "owners", capabilities: ["view", "ontology.review"] }]
        }
      );
      assert.equal(siblingUpdated.policyRevision, 1);
      assert.deepEqual(siblingUpdated.policy.grants, [
        { principalId: "owners", capabilities: ["view", "ontology.review"] }
      ]);

      await assert.rejects(
        () => service.updateOntologyResourceAccessPolicy!(
          created.project!.projectId,
          "object_type",
          "SensitiveAsset",
          {
            actor: "owner-1",
            expectedPolicyRevision: null,
            expectedProjectUpdatedAt: created.project!.updatedAt,
            inheritance: "project",
            grants: []
          }
        ),
        projectError("ontology resource access policy changed; reload and retry", 409)
      );
      assert.ok(persistence.listEvents);
      const events = await persistence.listEvents({
        namespace: "default",
        area: "projects",
        ...PROJECT_TEST_TENANT,
        eventTypes: ["project.ontology-resource-access.updated"],
        recordId: created.project!.projectId
      });
      assert.equal(events.length, 2);
    }, persistence);
  });

  it("rejects project metadata updates from non-owner members", async () => {
    await withProjectService(async (service) => {
      const created = await service.createProject({
        name: "Owner Managed",
        actor: "owner-1",
        members: [{ principalId: "member-1", role: "member" }]
      });
      assert.ok(created.project);
      assert.ok(service.updateProject);

      await assert.rejects(
        service.updateProject(created.project.projectId, {
          name: "Member Rename",
          actor: "member-1"
        }),
        projectError("project member management is forbidden", 403)
      );
    });
  });

  it("allows unrestricted admins to manage user-visible built-in project lifecycle", async () => {
    await withProjectService(async (service) => {
      assert.ok(service.updateProject);

      const renamed = await service.updateProject(OFFICIAL_DEMO_PROJECT_ID, {
        name: "Official Demo Renamed",
        actor: "platform-admin",
        ...projectManageAccessElevation("platform-admin")
      });

      assert.equal(renamed.project?.projectId, OFFICIAL_DEMO_PROJECT_ID);
      assert.equal(renamed.project?.name, "Official Demo Renamed");
      assert.equal((await service.getProject(OFFICIAL_DEMO_PROJECT_ID)).project?.name, "Official Demo Renamed");

      const archived = await service.updateProject(OFFICIAL_DEMO_PROJECT_ID, {
        status: "archived",
        actor: "platform-admin",
        ...projectManageAccessElevation("platform-admin")
      });
      const activeListed = await service.listProjects();

      assert.equal(archived.project?.status, "archived");
      assert.equal(activeListed.items.some((project) => project.projectId === OFFICIAL_DEMO_PROJECT_ID), false);
    });
  });

  it("keeps service discovery purposes read-only at the project resource boundary", async () => {
    await withProjectService(async (service) => {
      const created = await service.createProject({ name: "Service capability boundary", actor: "owner-1" });
      assert.ok(created.project);
      const projectId = created.project.projectId;
      const projectDiscovery = projectServiceAccessElevation(
        "platform:pipeline-build-scheduler",
        "discover scheduled pipeline builds"
      );
      const resourceDiscovery = projectServiceAccessElevation(
        "platform:pipeline-build-scheduler",
        "discover scheduled pipeline resources",
        { projectId }
      );

      assert.ok((await service.listProjects(projectDiscovery)).items.some((project) => project.projectId === projectId));
      await assert.rejects(
        () => service.listResources(projectId, projectDiscovery),
        projectError("project service elevation does not allow capability 'resource.read'", 403)
      );
      assert.deepEqual((await service.listResources(projectId, resourceDiscovery)).items, []);
      await assert.rejects(
        () => service.createResource(projectId, {
          name: "Discovery must not write",
          ...resourceDiscovery
        }),
        projectError("project service elevation does not allow capability 'resource.write'", 403)
      );
    });
  });

  it("keeps internal system projects out of project lifecycle management", async () => {
    await withProjectService(async (service) => {
      assert.ok(service.updateProject);

      await assert.rejects(
        service.updateProject(INTERNAL_PLATFORM_PROJECT_ID, {
          name: "Internal renamed",
          actor: "platform-admin",
          ...projectManageAccessElevation("platform-admin")
        }),
        projectError("system project cannot be managed", 403)
      );
    });
  });

  it("ignores stale filesystem project records when persistence is configured", async () => {
    await withProjectService(async (service, appRoot) => {
      const created = await service.createProject({ name: "File Backed Project", actor: "operator-1" });
      assert.ok(created.project);

      await mkdir(join(appRoot, ".platform", "projects", "projects"), { recursive: true });
      await writeFile(
        join(appRoot, ".platform", "projects", "projects", `${created.project.projectId}.json`),
        JSON.stringify(makePersistedProject({
          projectId: "project-other",
          name: "Other Project"
        }), null, 2)
      );

      const fetched = await service.getProject(created.project.projectId, { actor: "operator-1" });

      assert.deepEqual(fetched.project, created.project);
    });
  });

  it("hides internal system project records from project lists without reading filesystem project pollution", async () => {
    await withProjectService(async (service, appRoot) => {
      await service.listProjects();
      await mkdir(join(appRoot, ".platform", "projects", "projects"), { recursive: true });
      await writeFile(
        join(appRoot, ".platform", "projects", "projects", `${INTERNAL_PLATFORM_PROJECT_ID}.json`),
        JSON.stringify(makePersistedProject({
          projectId: INTERNAL_PLATFORM_PROJECT_ID,
          name: "Platform Infrastructure",
          metadata: { kind: "system" }
        }), null, 2)
      );

      const listed = await service.listProjects();
      const fetched = await service.getProject(INTERNAL_PLATFORM_PROJECT_ID);

      assert.equal(listed.items.some((project) => project.projectId === INTERNAL_PLATFORM_PROJECT_ID), false);
      assert.equal(fetched.project?.projectId, INTERNAL_PLATFORM_PROJECT_ID);
    });
  });

  it("pages project lists by cursor through project persistence", async () => {
    const newestProject = makePersistedProject({
      projectId: "project-newest",
      name: "Newest Project",
      status: "archived",
      updatedAt: "2030-05-25T00:00:00.000Z"
    });
    const middleProject = makePersistedProject({
      projectId: "project-middle",
      name: "Middle Project",
      status: "archived",
      updatedAt: "2030-05-24T00:00:00.000Z"
    });
    const oldestProject = makePersistedProject({
      projectId: "project-oldest",
      name: "Oldest Project",
      status: "archived",
      updatedAt: "2030-05-23T00:00:00.000Z"
    });
    const queries: TestProjectListQuery[] = [];
    const persistence = fakeProjectPersistence([], []);
    persistence.projectResources!.listProjects = async (_namespace, filters: PlatformProjectListFilters = {}) => {
      const cursor = filters.cursor ? decodeProjectCursor(filters.cursor) : undefined;
      queries.push({
        status: filters.status,
        limit: filters.limit,
        ...(filters.cursor ? { cursor: filters.cursor } : {})
      });
      return [oldestProject, newestProject, middleProject]
        .filter((project) => !filters.status || project.status === filters.status)
        .filter((project) => !cursor || projectIsAfterCursor(project, cursor))
        .sort(compareTestProjectCursor)
        .slice(0, filters.limit ?? 500);
    };
    const service = createPlatformProjectService("unused", {}, persistence);

    const firstPage = await service.listProjects({
      limit: 2,
      status: "archived",
      ...projectTestServiceAccessElevation("platform-project-test", "test project pagination")
    });
    assert.deepEqual(firstPage.items.map((project) => project.projectId), [
      newestProject.projectId,
      middleProject.projectId
    ]);
    assert.ok(firstPage.page.nextCursor);
    assert.deepEqual(queries[0], { status: "archived", limit: 500 });

    const secondPage = await service.listProjects({
      limit: 2,
      status: "archived",
      ...projectTestServiceAccessElevation("platform-project-test", "test project pagination"),
      cursor: firstPage.page.nextCursor
    });
    assert.deepEqual(secondPage.items.map((project) => project.projectId), [oldestProject.projectId]);
    assert.equal(secondPage.page.nextCursor, null);
    assert.deepEqual(queries[1], { status: "archived", limit: 500, cursor: firstPage.page.nextCursor });

    await assert.rejects(
      () => service.listProjects({
        cursor: "invalid",
        ...projectTestServiceAccessElevation("platform-project-test", "test invalid project cursor")
      }),
      projectError("invalid project cursor", 400)
    );
  });

  it("continues project list scans past hidden persistence pages and built-in candidates", async () => {
    const hiddenProjects = Array.from({ length: 500 }, (_value, index) => makePersistedProject({
      projectId: `project-hidden-${String(index).padStart(3, "0")}`,
      name: `Hidden ${index}`,
      status: "active",
      updatedAt: `2030-05-24T00:${String(59 - Math.floor(index / 10)).padStart(2, "0")}:${String(59 - (index % 10)).padStart(2, "0")}.000Z`
    }));
    const visibleProject = makePersistedProject({
      projectId: "project-visible-after-hidden",
      name: "Visible After Hidden",
      status: "active",
      members: [{
        principalId: "viewer-1",
        role: "viewer",
        addedAt: "2030-05-24T00:00:00.000Z",
        addedBy: "owner-1"
      }],
      updatedAt: "2030-05-23T00:00:00.000Z"
    });
    const queries: TestProjectListQuery[] = [];
    const persistence = fakeProjectPersistence([], []);
    persistence.projectResources!.listProjects = async (_namespace, filters: PlatformProjectListFilters = {}) => {
      const cursor = filters.cursor ? decodeProjectCursor(filters.cursor) : undefined;
      queries.push({
        status: filters.status,
        limit: filters.limit,
        ...(filters.cursor ? { cursor: filters.cursor } : {})
      });
      return [...hiddenProjects, visibleProject]
        .filter((project) => !filters.status || project.status === filters.status)
        .filter((project) => !cursor || projectIsAfterCursor(project, cursor))
        .sort(compareTestProjectCursor)
        .slice(0, filters.limit ?? 500);
    };
    const service = createPlatformProjectService("unused", {}, persistence);

    const listed = await service.listProjects({ limit: 1, status: "active", actor: "viewer-1" });

    assert.deepEqual(listed.items.map((project) => project.projectId), [visibleProject.projectId]);
    assert.equal(listed.page.nextCursor, null);
    assert.equal(queries.length, 2);
    assert.deepEqual(queries[0], { status: "active", limit: 500 });
    assert.equal(typeof queries[1]?.cursor, "string");
  });

  it("fails closed when project catalog pagination stalls", async () => {
    const hiddenProjects = Array.from({ length: 500 }, (_value, index) => makePersistedProject({
      projectId: `project-stalled-${String(index).padStart(3, "0")}`,
      name: `Stalled ${index}`,
      status: "active",
      updatedAt: `2030-05-24T00:${String(59 - Math.floor(index / 10)).padStart(2, "0")}:${String(59 - (index % 10)).padStart(2, "0")}.000Z`
    }));
    const persistence = fakeProjectPersistence([], []);
    persistence.projectResources!.listProjects = async () => hiddenProjects;
    const service = createPlatformProjectService("unused", {}, persistence);

    await assert.rejects(
      service.listProjects({ limit: 500, status: "active", actor: "viewer-without-membership" }),
      /project catalog pagination cursor did not advance/
    );
  });

  it("creates resources and lists them by project id", async () => {
    await withProjectService(async (service) => {
      const firstProject = (await service.createProject({
        name: "Project A",
        actor: "operator-2",
        members: [{ principalId: "operator-2", role: "member" }]
      })).project;
      const secondProject = (await service.createProject({ name: "Project B", actor: "operator-3" })).project;
      assert.ok(firstProject);
      assert.ok(secondProject);

      const firstResource = await service.createResource(firstProject.projectId, {
        name: " Requirements Repo ",
        kind: "repository",
        resourceType: "requirements",
        status: "active",
        icon: "git-repo",
        actor: " operator-2 ",
        tags: ["repo", "repo", " "],
        section: " References ",
        sourceUrl: " https://example.test/repo.git ",
        fileCount: 2.8,
        metadata: { branch: "main" }
      });
      await service.createResource(secondProject.projectId, {
        name: "Other Resource",
        status: "active",
        actor: "operator-3"
      });

      assert.equal(firstResource.ok, true);
      assert.equal(firstResource.kind, "platform_project_resource");
      assert.match(firstResource.resource.resourceId, new RegExp(`^${firstProject.projectId}-requirements-[a-f0-9]{8}$`));
      assert.equal(firstResource.resource.projectId, firstProject.projectId);
      assert.equal(firstResource.resource.name, "Requirements Repo");
      assert.equal(firstResource.resource.kind, "repository");
      assert.equal(firstResource.resource.resourceType, "requirements");
      assert.equal(firstResource.resource.status, "active");
      assert.equal(firstResource.resource.createdBy, "operator-2");
      assert.equal(firstResource.resource.section, "References");
      assert.equal(firstResource.resource.sourceUrl, "https://example.test/repo.git");
      assert.equal(firstResource.resource.fileCount, 2);
      assert.deepEqual(firstResource.resource.tags, ["repo"]);
      assert.deepEqual(firstResource.resource.metadata, { branch: "main" });

      const listed = await service.listResources(firstProject.projectId, { actor: "operator-2" });
      assert.equal(listed.ok, true);
      assert.equal(listed.kind, "platform_project_resources");
      assert.equal(listed.total, 1);
      assert.deepEqual(listed.items, [firstResource.resource]);

      const activeListed = await service.listResources(firstProject.projectId, { status: "active", actor: "operator-2" });
      assert.deepEqual(activeListed.items, [firstResource.resource]);

      const invalidStatusListed = await service.listResources(firstProject.projectId, { status: "unknown", actor: "operator-2" });
      assert.deepEqual(invalidStatusListed.items, [firstResource.resource]);
    });
  });

  it("pushes persisted resource project filters into the database query", async () => {
    const projectId = "project-db-filter";
    const matchingResource = makePersistedResource({
      resourceId: "resource-match",
      projectId,
      name: "Matching Resource",
      status: "active",
      updatedAt: "2026-05-23T00:00:00.000Z"
    });
    const archivedResource = makePersistedResource({
      resourceId: "resource-archived",
      projectId,
      name: "Archived Resource",
      status: "archived",
      updatedAt: "2026-05-24T00:00:00.000Z"
    });
    const otherResource = makePersistedResource({
      resourceId: "resource-other",
      projectId: "project-other",
      name: "Other Resource",
      status: "active",
      updatedAt: "2026-05-25T00:00:00.000Z"
    });
    const queries: TestProjectResourceListQuery[] = [];
    const persistence = fakeProjectPersistence([matchingResource, archivedResource, otherResource], queries);
    const service = createPlatformProjectService("unused", {}, persistence);

    const listed = await service.listResources(projectId, { status: "active", actor: "tester" });

    assert.deepEqual(listed.items, [matchingResource]);
    assert.equal(queries.length, 1);
    assert.deepEqual(queries[0], { projectId, status: "active", limit: 101 });
  });

  it("filters autosaved and reference resources in persistence before pagination", async () => {
    const projectId = "project-placement-filter";
    const regular = makePersistedResource({
      resourceId: "resource-regular",
      projectId,
      placement: "files",
      updatedAt: "2026-05-25T00:00:00.000Z"
    });
    const autosaved = makePersistedResource({
      resourceId: "resource-autosaved",
      projectId,
      placement: "autosaved",
      updatedAt: "2026-05-24T00:00:00.000Z"
    });
    const externalReference = makePersistedResource({
      resourceId: "resource-external-reference",
      projectId,
      placement: "reference",
      reference: { kind: "external", url: "https://example.test/source" },
      updatedAt: "2026-05-23T00:00:00.000Z"
    });
    const queries: TestProjectResourceListQuery[] = [];
    const service = createPlatformProjectService(
      "unused",
      {},
      fakeProjectPersistence([regular, autosaved, externalReference], queries)
    );

    const autosavedPage = await service.listResources(projectId, {
      actor: "tester",
      limit: 1,
      placement: "autosaved"
    });
    assert.deepEqual(autosavedPage.items, [autosaved]);
    assert.deepEqual(queries[0], { projectId, status: null, limit: 2, placement: "autosaved" });

    const externalReferences = await service.listResources(projectId, {
      actor: "tester",
      placement: "reference",
      referenceKind: "external"
    });
    assert.deepEqual(externalReferences.items, [externalReference]);
    assert.deepEqual(queries[1], {
      projectId,
      status: null,
      limit: 101,
      placement: "reference",
      referenceKind: "external"
    });
  });

  it("passes bounded project resource page limits into persistence queries", async () => {
    const projectId = "project-small-page";
    const firstResource = makePersistedResource({
      resourceId: "resource-first",
      projectId,
      name: "First Resource",
      status: "active",
      updatedAt: "2026-05-23T00:00:00.000Z"
    });
    const secondResource = makePersistedResource({
      resourceId: "resource-second",
      projectId,
      name: "Second Resource",
      status: "active",
      updatedAt: "2026-05-22T00:00:00.000Z"
    });
    const queries: TestProjectResourceListQuery[] = [];
    const persistence = fakeProjectPersistence([firstResource, secondResource], queries);
    const service = createPlatformProjectService("unused", {}, persistence);

    const listed = await service.listResources(projectId, { limit: 1, actor: "tester" });

    assert.deepEqual(listed.items.map((resource) => resource.resourceId), [firstResource.resourceId]);
    assert.equal(queries.length, 1);
    assert.deepEqual(queries[0], { projectId, status: null, limit: 2 });
  });

  it("pages project resources by cursor through the projection list", async () => {
    const projectId = "project-cursor-page";
    const newestResource = makePersistedResource({
      resourceId: "resource-newest",
      projectId,
      name: "Newest Resource",
      status: "active",
      updatedAt: "2026-05-24T00:00:00.000Z"
    });
    const middleResource = makePersistedResource({
      resourceId: "resource-middle",
      projectId,
      name: "Middle Resource",
      status: "active",
      updatedAt: "2026-05-23T00:00:00.000Z"
    });
    const oldestResource = makePersistedResource({
      resourceId: "resource-oldest",
      projectId,
      name: "Oldest Resource",
      status: "active",
      updatedAt: "2026-05-22T00:00:00.000Z"
    });
    const queries: TestProjectResourceListQuery[] = [];
    const persistence = fakeProjectPersistence([oldestResource, newestResource, middleResource], queries);
    const service = createPlatformProjectService("unused", {}, persistence);

    const firstPage = await service.listResources(projectId, { limit: 2, actor: "tester" });
    assert.deepEqual(firstPage.items.map((resource) => resource.resourceId), [
      newestResource.resourceId,
      middleResource.resourceId
    ]);
    assert.ok(firstPage.page.nextCursor);
    assert.deepEqual(queries[0], { projectId, status: null, limit: 3 });

    const secondPage = await service.listResources(projectId, {
      limit: 2,
      actor: "tester",
      cursor: firstPage.page.nextCursor
    });
    assert.deepEqual(secondPage.items.map((resource) => resource.resourceId), [
      oldestResource.resourceId
    ]);
    assert.equal(secondPage.page.nextCursor, null);
    assert.deepEqual(queries[1], { projectId, status: null, limit: 3, cursor: firstPage.page.nextCursor });

    await assert.rejects(
      () => service.listResources(projectId, { cursor: "invalid", actor: "tester" }),
      projectError("invalid project resource cursor", 400)
    );
  });

  it("pushes project resource search filters into the indexed persistence query", async () => {
    const projectId = "project-db-search";
    const matchingResource = makePersistedResource({
      resourceId: "resource-support",
      projectId,
      name: "Support Requests",
      resourceType: "dataset",
      status: "active",
      tags: ["support"],
      updatedAt: "2026-05-25T00:00:00.000Z"
    });
    const nonMatchingResource = makePersistedResource({
      resourceId: "resource-inventory",
      projectId,
      name: "Inventory",
      resourceType: "dataset",
      status: "active",
      updatedAt: "2026-05-24T00:00:00.000Z"
    });
    const queries: Array<{
      cursor?: string | null;
      limit?: number;
      projectId?: string | null;
      query?: string | null;
      resourceType?: string | null;
      status?: string | null;
    }> = [];
    const persistence = fakeProjectPersistence([matchingResource, nonMatchingResource], []);
    persistence.projectResources!.searchResources = async (_namespace, filters: PlatformProjectResourceSearchFilters = {}) => {
      queries.push({
        cursor: filters.cursor,
        limit: filters.limit,
        projectId: filters.projectId,
        query: filters.query,
        resourceType: filters.resourceType,
        status: filters.status
      });
      const query = filters.query?.trim().toLowerCase() ?? "";
      return [matchingResource, nonMatchingResource]
        .filter((resource) => resource.projectId === filters.projectId)
        .filter((resource) => !filters.status || resource.status === filters.status)
        .filter((resource) => !filters.resourceType || resource.resourceType === filters.resourceType)
        .filter((resource) => !query || resource.name.toLowerCase().includes(query));
    };
    const service = createPlatformProjectService("unused", {}, persistence);

    const listed = await service.searchResources?.({
      projectId,
      query: "support",
      resourceType: "dataset",
      status: "active",
      limit: 5,
      actor: "tester"
    });

    assert.ok(listed);
    assert.deepEqual(listed.items, [matchingResource]);
    assert.equal(queries.length, 1);
    assert.deepEqual(queries[0], {
      cursor: undefined,
      limit: 6,
      projectId,
      query: "support",
      resourceType: "dataset",
      status: "active"
    });
  });

  it("pages typed project resource search through cursor filters", async () => {
    const projectId = "project-db-search-cursor";
    const newestResource = makePersistedResource({
      resourceId: "resource-newest",
      projectId,
      name: "Newest Dataset",
      resourceType: "dataset",
      status: "active",
      updatedAt: "2026-05-24T00:00:00.000Z"
    });
    const middleResource = makePersistedResource({
      resourceId: "resource-middle",
      projectId,
      name: "Middle Dataset",
      resourceType: "dataset",
      status: "active",
      updatedAt: "2026-05-23T00:00:00.000Z"
    });
    const oldestResource = makePersistedResource({
      resourceId: "resource-oldest",
      projectId,
      name: "Oldest Dataset",
      resourceType: "dataset",
      status: "active",
      updatedAt: "2026-05-22T00:00:00.000Z"
    });
    const resources = [oldestResource, newestResource, middleResource];
    const queries: Array<{
      cursor?: string | null;
      limit?: number;
      projectId?: string | null;
      resourceType?: string | null;
      status?: string | null;
    }> = [];
    const persistence = fakeProjectPersistence(resources, []);
    persistence.projectResources!.searchResources = async (_namespace, filters: PlatformProjectResourceSearchFilters = {}) => {
      const cursor = filters.cursor ? decodeProjectResourceCursor(filters.cursor) : undefined;
      queries.push({
        cursor: filters.cursor,
        limit: filters.limit,
        projectId: filters.projectId,
        resourceType: filters.resourceType,
        status: filters.status
      });
      return resources
        .filter((resource) => resource.projectId === filters.projectId)
        .filter((resource) => !filters.status || resource.status === filters.status)
        .filter((resource) => !filters.resourceType || resource.resourceType === filters.resourceType)
        .filter((resource) => !cursor || projectResourceIsAfterCursor(resource, cursor))
        .sort(compareTestProjectResourceCursor)
        .slice(0, filters.limit ?? 500);
    };
    const service = createPlatformProjectService("unused", {}, persistence);

    const firstPage = await service.searchResources?.({
      projectId,
      resourceType: "dataset",
      limit: 2,
      actor: "tester"
    });
    assert.ok(firstPage);
    assert.deepEqual(firstPage.items.map((resource) => resource.resourceId), [
      newestResource.resourceId,
      middleResource.resourceId
    ]);
    assert.ok(firstPage.page.nextCursor);
    assert.deepEqual(queries[0], {
      cursor: undefined,
      limit: 3,
      projectId,
      resourceType: "dataset",
      status: null
    });

    const secondPage = await service.searchResources?.({
      projectId,
      resourceType: "dataset",
      limit: 2,
      cursor: firstPage.page.nextCursor,
      actor: "tester"
    });
    assert.ok(secondPage);
    assert.deepEqual(secondPage.items.map((resource) => resource.resourceId), [
      oldestResource.resourceId
    ]);
    assert.equal(secondPage.page.nextCursor, null);
    assert.deepEqual(queries[1], {
      cursor: firstPage.page.nextCursor,
      limit: 3,
      projectId,
      resourceType: "dataset",
      status: null
    });

    const searchResources = service.searchResources;
    assert.ok(searchResources);
    await assert.rejects(
      () => searchResources({ projectId, cursor: "invalid", actor: "tester" }),
      projectError("invalid project resource cursor", 400)
    );
    await assert.rejects(
      () => searchResources({ projectIds: [projectId], cursor: firstPage.page.nextCursor, actor: "tester" }),
      projectError("project resource cursor requires a single project resource search", 400)
    );
  });

  it("does not fall back to fixed-width project resource lists when indexed search is unavailable", async () => {
    const projectId = "project-db-search-no-index";
    const resource = makePersistedResource({
      resourceId: "resource-support",
      projectId,
      name: "Support Requests",
      resourceType: "dataset",
      status: "active"
    });
    const listQueries: TestProjectResourceListQuery[] = [];
    const persistence = fakeProjectPersistence([resource], listQueries);
    const service = createPlatformProjectService("unused", {}, persistence);

    const listed = await service.searchResources?.({
      projectId,
      query: "support",
      resourceType: "dataset",
      status: "active",
      limit: 5,
      actor: "tester"
    });

    assert.ok(listed);
    assert.deepEqual(listed.items, []);
    assert.deepEqual(listQueries, []);
  });

  it("filters batched project resource search to visible project ids", async () => {
    const visibleProject = makePersistedProject({
      projectId: "project-visible",
      members: [{
        principalId: "viewer-1",
        role: "viewer",
        addedAt: "2026-06-20T00:00:00.000Z",
        addedBy: "owner-1"
      }]
    });
    const hiddenProject = makePersistedProject({
      projectId: "project-hidden",
      members: [{
        principalId: "other-user",
        role: "viewer",
        addedAt: "2026-06-20T00:00:00.000Z",
        addedBy: "owner-1"
      }]
    });
    const visibleResource = makePersistedResource({
      resourceId: "resource-visible",
      projectId: visibleProject.projectId,
      name: "Support visible",
      status: "active"
    });
    const hiddenResource = makePersistedResource({
      resourceId: "resource-hidden",
      projectId: hiddenProject.projectId,
      name: "Support hidden",
      status: "active"
    });
    const calls: Array<{
      limit?: number;
      limitPerProject?: number;
      projectIds?: readonly string[];
      query?: string | null;
    }> = [];
    const persistence = fakeProjectPersistence([visibleResource, hiddenResource], []);
    persistence.projectResources!.getProject = async (_namespace, projectId) =>
      projectId === visibleProject.projectId
        ? visibleProject
        : projectId === hiddenProject.projectId
          ? hiddenProject
          : null;
    persistence.projectResources!.searchResources = async (_namespace, filters: PlatformProjectResourceSearchFilters = {}) => {
      calls.push({
        limit: filters.limit,
        limitPerProject: filters.limitPerProject,
        projectIds: filters.projectIds,
        query: filters.query
      });
      return [visibleResource, hiddenResource];
    };
    const service = createPlatformProjectService("unused", {}, persistence);

    const listed = await service.searchResources?.({
      projectIds: [visibleProject.projectId, hiddenProject.projectId],
      query: "support",
      limit: 10,
      limitPerProject: 500,
      actor: "viewer-1"
    });

    assert.ok(listed);
    assert.deepEqual(calls, [{
      limit: 10,
      limitPerProject: 500,
      projectIds: [visibleProject.projectId],
      query: "support"
    }]);
    assert.deepEqual(listed.items, [visibleResource]);
  });

  it("supports indexed project resource search in memory persistence", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.writeBatch([
      {
        kind: "project-resource.upsert",
        namespace: "memory-project-resource-search",
        resource: makePersistedResource({
          projectId: "project-one",
          resourceId: "resource-support-new",
          name: "Support new",
          resourceType: "dataset",
          status: "active",
          updatedAt: "2026-06-20T00:02:00.000Z",
          metadata: { table: "support_requests" }
        })
      },
      {
        kind: "project-resource.upsert",
        namespace: "memory-project-resource-search",
        resource: makePersistedResource({
          projectId: "project-one",
          resourceId: "resource-support-old",
          name: "Support old",
          resourceType: "dataset",
          status: "active",
          updatedAt: "2026-06-20T00:01:00.000Z"
        })
      },
      {
        kind: "project-resource.upsert",
        namespace: "memory-project-resource-search",
        resource: makePersistedResource({
          projectId: "project-two",
          resourceId: "resource-support-other",
          name: "Support other",
          resourceType: "dataset",
          status: "active",
          updatedAt: "2026-06-20T00:03:00.000Z"
        })
      },
      {
        kind: "project-resource.upsert",
        namespace: "memory-project-resource-search",
        resource: makePersistedResource({
          projectId: "project-two",
          resourceId: "resource-archived",
          name: "Support archived",
          resourceType: "dataset",
          status: "archived",
          updatedAt: "2026-06-20T00:04:00.000Z"
        })
      }
    ]);

    const resources = await persistence.projectResources!.searchResources?.("memory-project-resource-search", {
      projectIds: ["project-one", "project-two"],
      query: "support",
      resourceType: "dataset",
      status: "active",
      limitPerProject: 1,
      limit: 10
    });

    assert.deepEqual(resources?.map((resource) => resource.resourceId), [
      "resource-support-other",
      "resource-support-new"
    ]);
  });

  it("uses dedicated project resource projection as the canonical source", async () => {
    const projectId = "project-db-filter";
    const projectedResource = makePersistedResource({
      resourceId: "resource-projected",
      projectId,
      name: "Projected Resource",
      status: "active",
      updatedAt: "2026-05-24T00:00:00.000Z"
    });
    const queries: TestProjectResourceListQuery[] = [];
    const basePersistence = fakeProjectPersistence([], queries);
    const service = createPlatformProjectService("unused", {}, {
      ...basePersistence,
      projectResources: {
        getProject: async (_namespace, requestedProjectId) => makePersistedProject({ projectId: requestedProjectId }),
        listProjects: async () => [],
        getResource: async (_namespace, _projectId, resourceId) => (
          resourceId === projectedResource.resourceId ? projectedResource : null
        ),
        listResources: async (_namespace, requestedProjectId, filters = {}) => {
          queries.push({ projectId: requestedProjectId, status: filters.status, limit: filters.limit });
          return [projectedResource];
        }
      }
    });

    const listed = await service.listResources(projectId, { status: "active", actor: "tester" });

    assert.deepEqual(listed.items.map((resource) => resource.resourceId), [
      "resource-projected"
    ]);
    assert.equal(queries.length, 1);
    assert.deepEqual(queries[0], { projectId, status: "active", limit: 101 });
  });

  it("gets project resources through exact projection lookup without listing", async () => {
    const projectId = "project-db-get-resource";
    const projectedResource = makePersistedResource({
      resourceId: "resource-projected",
      projectId,
      name: "Projected Resource",
      status: "active"
    });
    const calls = { getResource: 0, listResources: 0 };
    const service = createPlatformProjectService("unused", {}, {
      ...fakeProjectPersistence([], []),
      projectResources: {
        getProject: async (_namespace, requestedProjectId) => makePersistedProject({ projectId: requestedProjectId }),
        listProjects: async () => [],
        getResource: async (_namespace, requestedProjectId, resourceId) => {
          calls.getResource += 1;
          return requestedProjectId === projectId && resourceId === projectedResource.resourceId
            ? projectedResource
            : null;
        },
        listResources: async () => {
          calls.listResources += 1;
          throw new Error("getResource must not scan the project resource list");
        }
      }
    });

    const fetched = await service.getResource!(projectId, projectedResource.resourceId, { actor: "tester" });

    assert.equal(fetched.resource.resourceId, projectedResource.resourceId);
    assert.equal(calls.getResource, 1);
    assert.equal(calls.listResources, 0);
  });

  it("ignores persisted project records whose payload id does not match the requested id", async () => {
    const persistence: PlatformPersistenceService = {
      ...fakeProjectPersistence([], []),
      projectResources: {
        getProject: async () => makePersistedProject({ projectId: "project-other", name: "Other Project" }),
        listProjects: async () => [],
        getResource: async () => null,
        listResources: async () => []
      }
    };
    const service = createPlatformProjectService("unused", {}, persistence);

    const fetched = await service.getProject("project-requested");

    assert.equal(fetched.project, null);
  });

  it("normalizes web link URLs and rejects non-http links", async () => {
    await withProjectService(async (service) => {
      const project = (await service.createProject({ name: "Links", actor: "link-owner" })).project;
      assert.ok(project);

      const link = await service.createResource(project.projectId, {
        name: " Design Spec ",
        kind: "link",
        resourceType: "web-link",
        sourceUrl: " https://example.test/spec ",
        actor: "link-owner"
      });

      assert.equal(link.resource.kind, "link");
      assert.equal(link.resource.resourceType, "web-link");
      assert.equal(link.resource.sourceUrl, "https://example.test/spec");

      await assert.rejects(
        () => service.createResource(project.projectId, {
          name: "FTP Link",
          kind: "link",
          resourceType: "web-link",
          sourceUrl: "ftp://example.test/spec",
          actor: "link-owner"
        }),
        projectError("web link URL must be a valid http(s) URL")
      );
      await assert.rejects(
        () => service.createResource(project.projectId, {
          name: "Missing Link",
          kind: "link",
          resourceType: "web-link",
          actor: "link-owner"
        }),
        projectError("web link URL is required")
      );
    });
  });

  it("records uploaded file names and derives the file count", async () => {
    await withProjectService(async (service) => {
      const project = (await service.createProject({ name: "Uploads", actor: "upload-owner" })).project;
      assert.ok(project);

      const upload = await service.createResource(project.projectId, {
        name: " Drawing Package ",
        resourceType: "upload-files",
        kind: "file",
        actor: "upload-owner",
        fileCount: 99,
        fileNames: ["ignored.txt"],
        files: [
          {
            fileName: " housing.step ",
            mimeType: "model/step",
            contentBase64: Buffer.from("step content").toString("base64")
          },
          {
            fileName: "drawing.pdf",
            mimeType: "application/pdf",
            contentBase64: Buffer.from("pdf content").toString("base64")
          }
        ]
      });

      assert.equal(upload.resource.resourceType, "upload-files");
      assert.deepEqual(upload.resource.fileNames, ["housing.step", "drawing.pdf"]);
      assert.equal(upload.resource.fileCount, 2);
      assert.equal(upload.resource.files?.length, 2);
      assert.equal(upload.resource.files?.[0]?.fileName, "housing.step");
      assert.equal(upload.resource.files?.[0]?.sizeBytes, Buffer.byteLength("step content"));
      assert.match(upload.resource.files?.[0]?.sha256 ?? "", /^[a-f0-9]{64}$/);

      const listedFiles = await service.listResourceFiles(project.projectId, upload.resource.resourceId, { actor: "upload-owner" });
      assert.deepEqual(listedFiles.items, [...upload.resource.files!].sort(compareTestResourceFileMetadata));
      const downloaded = await service.readResourceFile(project.projectId, upload.resource.resourceId, upload.resource.files![0].fileId, { actor: "upload-owner" });
      assert.equal(downloaded.file.fileName, "housing.step");
      assert.equal(downloaded.content.toString("utf8"), "step content");

      await assert.rejects(
        () => service.createResource(project.projectId, {
          name: "Invalid Upload",
          resourceType: "upload-files",
          files: "drawing.pdf",
          actor: "upload-owner"
        }),
        projectError("uploaded files must be an array")
      );
    });
  });

  it("enforces viewer-scoped project resource reads", async () => {
    await withProjectService(async (service) => {
      const project = (await service.createProject({
        name: "Scoped Reads",
        actor: "owner-1",
        members: [
          { principalId: "member-1", role: "member" },
          { principalId: "viewer-1", role: "viewer" }
        ]
      })).project;
      assert.ok(project);

      const upload = await service.createResource(project.projectId, {
        name: "Readable Evidence",
        resourceType: "upload-files",
        kind: "file",
        actor: "member-1",
        files: [{
          fileName: "evidence.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("scoped evidence").toString("base64")
        }]
      });
      const file = upload.resource.files?.[0];
      assert.ok(file);

      const ownerResources = await service.listResources(project.projectId, { actor: "owner-1" });
      const viewerResources = await service.listResources(project.projectId, { actor: "viewer-1" });
      const viewerFiles = await service.listResourceFiles(project.projectId, upload.resource.resourceId, { actor: "viewer-1" });
      const viewerDownload = await service.readResourceFile(project.projectId, upload.resource.resourceId, file.fileId, { actor: "viewer-1" });
      const listedResource = { ...upload.resource };
      delete listedResource.files;

      assert.deepEqual(ownerResources.items, [listedResource]);
      assert.deepEqual(viewerResources.items, [listedResource]);
      assert.deepEqual(viewerFiles.items, upload.resource.files);
      assert.equal(viewerDownload.content.toString("utf8"), "scoped evidence");

      await assert.rejects(
        () => service.listResources(project.projectId, { actor: "outsider" }),
        projectError("project resource read is forbidden", 403)
      );
      await assert.rejects(
        () => service.listResources(project.projectId),
        projectError("project resource read is forbidden", 403)
      );
      await assert.rejects(
        () => service.listResourceFiles(project.projectId, upload.resource.resourceId, { actor: "outsider" }),
        projectError("project resource read is forbidden", 403)
      );
      await assert.rejects(
        () => service.readResourceFile(project.projectId, upload.resource.resourceId, file.fileId, { actor: "outsider" }),
        projectError("project resource read is forbidden", 403)
      );
    });
  });

  it("serves uploaded resource files from persistence", async () => {
    await withProjectService(async (service) => {
      const project = (await service.createProject({ name: "Upload Integrity", actor: "upload-owner" })).project;
      assert.ok(project);

      const upload = await service.createResource(project.projectId, {
        name: "Signed Package",
        resourceType: "upload-files",
        kind: "file",
        actor: "upload-owner",
        files: [
          {
            fileName: "package.txt",
            mimeType: "text/plain",
            contentBase64: Buffer.from("verified-v1").toString("base64")
          }
        ]
      });

      const file = upload.resource.files?.[0];
      assert.ok(file);

      const downloaded = await service.readResourceFile(project.projectId, upload.resource.resourceId, file.fileId, { actor: "upload-owner" });
      assert.equal(downloaded.content.toString("utf8"), "verified-v1");
    });
  });

  it("pages uploaded project resource file metadata by cursor", async () => {
    await withProjectService(async (service) => {
      const project = (await service.createProject({ name: "Upload Paging", actor: "upload-owner" })).project;
      assert.ok(project);

      const upload = await service.createResource(project.projectId, {
        name: "Paged Package",
        resourceType: "upload-files",
        kind: "file",
        actor: "upload-owner",
        files: [
          {
            fileName: "alpha.txt",
            mimeType: "text/plain",
            contentBase64: Buffer.from("alpha").toString("base64")
          },
          {
            fileName: "beta.txt",
            mimeType: "text/plain",
            contentBase64: Buffer.from("beta").toString("base64")
          },
          {
            fileName: "gamma.txt",
            mimeType: "text/plain",
            contentBase64: Buffer.from("gamma").toString("base64")
          }
        ]
      });
      const expected = [...upload.resource.files!].sort(compareTestResourceFileMetadata);

      const firstPage = await service.listResourceFiles(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner",
        limit: 2
      });
      assert.equal(firstPage.total, 3);
      assert.equal(firstPage.totalMode, "lower_bound");
      assert.equal(firstPage.page.limit, 2);
      assert.deepEqual(firstPage.items, expected.slice(0, 2));
      assert.ok(firstPage.page.nextCursor);

      const secondPage = await service.listResourceFiles(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner",
        limit: 2,
        cursor: firstPage.page.nextCursor
      });
      assert.equal(secondPage.total, 1);
      assert.equal(secondPage.totalMode, "lower_bound");
      assert.equal(secondPage.page.limit, 2);
      assert.equal(secondPage.page.nextCursor, null);
      assert.deepEqual(secondPage.items, expected.slice(2));

      await assert.rejects(
        () => service.listResourceFiles(project.projectId, upload.resource.resourceId, {
          actor: "upload-owner",
          cursor: "invalid"
        }),
        projectError("invalid resource file cursor", 400)
      );
    });
  });

  it("fails closed when all-resource file persistence repeats a cursor", async () => {
    const persistence = createMemoryPlatformPersistence();
    const requestedCursors: Array<string | undefined> = [];
    const repeatedFile = (overrides: Partial<PlatformProjectResourceFileMetadata>): PlatformProjectResourceFileMetadata => ({
      projectId: "project-repeated-file-cursor",
      resourceId: "resource-repeated-file-cursor",
      fileId: "file-one",
      fileName: "one.txt",
      mimeType: "text/plain",
      sizeBytes: 1,
      sha256: "sha-file-one",
      createdAt: "2026-07-03T00:00:01.000Z",
      createdBy: "upload-owner",
      ...overrides
    });
    const repeatedCursor = encodeProjectResourceFileCursor(repeatedFile({
      fileId: "file-one",
      fileName: "one.txt",
      createdAt: "2026-07-03T00:00:01.000Z"
    }));
    const originalProjectResourceFiles = persistence.projectResourceFiles;
    const filesByCursor = new Map<string, PlatformProjectResourceFileMetadata[]>([
      ["", [repeatedFile({
        fileId: "file-one",
        fileName: "one.txt",
        createdAt: "2026-07-03T00:00:01.000Z"
      })]],
      [repeatedCursor, [repeatedFile({
        fileId: "file-two",
        fileName: "two.txt",
        sha256: "sha-file-two",
        createdAt: "2026-07-03T00:00:02.000Z"
      })]]
    ]);
    const guardedPersistence = {
      ...persistence,
      projectResourceFiles: {
        ...originalProjectResourceFiles,
        listFiles: async (_namespace: string, _projectId: string, _resourceId: string, options: PlatformProjectResourceFileListOptions = {}) => {
          requestedCursors.push(options.cursor);
          return {
            files: filesByCursor.get(options.cursor ?? "") ?? [],
            total: 2,
            totalMode: "lower_bound" as const,
            limit: options.limit ?? 500,
            nextCursor: repeatedCursor
          };
        }
      }
    } as PlatformPersistenceService;

    await assert.rejects(
      listAllResourceFileRecords(
        process.cwd(),
        "project-repeated-file-cursor",
        "resource-repeated-file-cursor",
        {},
        guardedPersistence,
        PROJECT_TEST_TENANT
      ),
      /project resource file listing pagination cursor did not advance/
    );

    assert.deepEqual(requestedCursors, [undefined, repeatedCursor]);
  });

  it("fails closed when a complete project resource file scan exceeds its record budget", async () => {
    const persistence = createMemoryPlatformPersistence();
    const projectResourceFiles = persistence.projectResourceFiles;
    assert.ok(projectResourceFiles);
    const pageIndexesByCursor = new Map<string, number>([["", 0]]);
    projectResourceFiles.listFiles = async (
      _namespace,
      _projectId,
      _resourceId,
      options = {}
    ) => {
      const pageIndex = pageIndexesByCursor.get(options.cursor ?? "") ?? 0;
      const files = Array.from({ length: 500 }, (_, offset) => {
        const index = pageIndex * 500 + offset;
        return {
          projectId: "project-file-budget",
          resourceId: "resource-file-budget",
          fileId: `file-budget-${index}`,
          fileName: `budget-${index}.txt`,
          mimeType: "text/plain",
          sizeBytes: 1,
          sha256: `sha-budget-${index}`,
          createdAt: new Date(Date.UTC(2026, 6, 23, 0, 0, index)).toISOString(),
          createdBy: "budget-test"
        } satisfies PlatformProjectResourceFileMetadata;
      });
      const nextCursor = encodeProjectResourceFileCursor(files.at(-1)!);
      pageIndexesByCursor.set(nextCursor, pageIndex + 1);
      return {
        files,
        total: 10_500,
        totalMode: "lower_bound" as const,
        limit: options.limit ?? 500,
        nextCursor
      };
    };

    await assert.rejects(
      listAllResourceFileRecords(
        process.cwd(),
        "project-file-budget",
        "resource-file-budget",
        {},
        persistence,
        PROJECT_TEST_TENANT
      ),
      /project resource file listing exceeded the record budget/
    );
  });

  it("uses project resource file persistence without leaking blob content into metadata responses", async () => {
    const fake = fakeProjectPersistenceWithResourceFiles();
    await withProjectService(async (service, appRoot) => {
      const project = (await service.createProject({ name: "Persisted Uploads", actor: "upload-owner" })).project;
      assert.ok(project);

      const upload = await service.createResource(project.projectId, {
        name: "Persisted Package",
        resourceType: "upload-files",
        kind: "file",
        actor: "upload-owner",
        files: [
          {
            fileName: "persisted.txt",
            mimeType: "text/plain",
            contentBase64: Buffer.from("persisted content").toString("base64")
          }
        ]
      });
      const file = upload.resource.files?.[0];
      assert.ok(file);

      assert.ok(fake.operations.some((operation) => operation.kind === "project-resource-files.replace"));
      const replaceOperation = fake.operations.find((operation) => operation.kind === "project-resource-files.replace");
      assert.ok(replaceOperation && replaceOperation.kind === "project-resource-files.replace");
      assert.match(replaceOperation.transactionId ?? "", /^project-file-snapshot-/);
      const uploadWriteProjection = upload.writeProjection;
      assert.ok(uploadWriteProjection);
      assert.equal(uploadWriteProjection.projectionPlan.status, "ready");
      assert.equal(uploadWriteProjection.transactions[0]?.transactionId, replaceOperation.transactionId);
      assert.equal(uploadWriteProjection.rowEvents[0]?.transactionId, replaceOperation.transactionId);
      assert.equal(uploadWriteProjection.activeView.transactionId, replaceOperation.transactionId);
      assert.equal(uploadWriteProjection.activeView.fileCount, 1);
      assert.match(
        uploadWriteProjection.schemaGovernance?.fieldFingerprint ?? "",
        /^project-resource-file-schema:fnv1a128:[0-9a-f]{32}$/
      );
      assert.equal(uploadWriteProjection.transactions[0]?.schemaGovernance?.schemaDigest, uploadWriteProjection.schemaGovernance?.schemaDigest);
      assert.equal(uploadWriteProjection.rowEvents[0]?.schemaGovernance?.schemaDigest, uploadWriteProjection.schemaGovernance?.schemaDigest);
      assert.equal(uploadWriteProjection.activeView.schemaDigest, uploadWriteProjection.schemaGovernance?.schemaDigest);
      const persistedFile = replaceOperation.files[0];
      assert.ok(persistedFile);
      assert.equal(persistedFile.storage?.kind, "blob-ref");
      const blobCollection = projectResourceFileBlobCollection(project.projectId, upload.resource.resourceId, PROJECT_TEST_TENANT);
      assert.match(
        persistedFile.storage?.blobRef ?? "",
        new RegExp(`^local://platform-blobs/default/${escapeRegExp(blobCollection)}/[a-f0-9]{64}$`)
      );
      assert.equal(persistedFile.storage?.metadata?.backend, "local-fs");
      assert.equal(persistedFile.storage?.metadata?.projectId, project.projectId);
      const blobPath = join(
        appRoot,
        ".platform",
        "runtimes",
        "default",
        "blobs",
        blobCollection,
        persistedFile.sha256.slice(0, 2),
        persistedFile.sha256.slice(2, 4),
        persistedFile.sha256
      );
      assert.equal(
        (await readFile(blobPath)).toString("utf8"),
        "persisted content"
      );
      const listed = await service.listResourceFiles(project.projectId, upload.resource.resourceId, { actor: "upload-owner" });
      assert.deepEqual(listed.items, upload.resource.files);

      const downloaded = await service.readResourceFile(project.projectId, upload.resource.resourceId, file.fileId, { actor: "upload-owner" });
      assert.equal("content" in downloaded.file, false);
      assert.equal(downloaded.content.toString("utf8"), "persisted content");
      assert.ok(service.streamResourceFile);
      const streamed = await service.streamResourceFile(project.projectId, upload.resource.resourceId, file.fileId, { actor: "upload-owner" });
      assert.equal("content" in streamed.file, false);
      assert.equal((await collectProjectFileStream(streamed.contentStream)).toString("utf8"), "persisted content");

      await writeFile(blobPath, "corrupted content");
      await assert.rejects(
        async () => collectProjectFileStream((await service.streamResourceFile!(
          project.projectId,
          upload.resource.resourceId,
          file.fileId,
          { actor: "upload-owner" }
        )).contentStream),
        /platform blob digest mismatch/
      );

      await service.archiveResource(project.projectId, upload.resource.resourceId, { actor: "upload-owner" });
      assert.ok(fake.operations.some((operation) => operation.kind === "project-resource-files.delete"));
    }, fake.persistence);
  });

  it("appends uploaded resource files through APPEND transactions", async () => {
    const fake = fakeProjectPersistenceWithResourceFiles();
    await withProjectService(async (service) => {
      const project = (await service.createProject({ name: "Append Uploads", actor: "upload-owner" })).project;
      assert.ok(project);

      const upload = await service.createResource(project.projectId, {
        name: "Append Package",
        resourceType: "upload-files",
        kind: "file",
        actor: "upload-owner",
        files: [{
          fileName: "base.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("base content").toString("base64")
        }]
      });
      assert.ok(service.appendResourceFiles);
      const appended = await service.appendResourceFiles(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner",
        files: [{
          fileName: "append.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("append content").toString("base64")
        }]
      });

      assert.equal(appended.total, 2);
      assert.equal(appended.items.length, 1);
      assert.equal(appended.items[0]?.fileName, "append.txt");
      assert.ok(fake.operations.some((operation) => operation.kind === "project-resource-files.append"));
      const appendOperation = fake.operations.find((operation) => operation.kind === "project-resource-files.append");
      assert.ok(appendOperation && appendOperation.kind === "project-resource-files.append");
      assert.match(appendOperation.transactionId ?? "", /^project-file-append-/);
      const appendedWriteProjection = appended.writeProjection;
      assert.ok(appendedWriteProjection);
      assert.equal(appendedWriteProjection.projectionPlan.status, "ready");
      assert.equal(appendedWriteProjection.transactions[0]?.transactionId, appendOperation.transactionId);
      assert.equal(appendedWriteProjection.rowEvents[0]?.transactionId, appendOperation.transactionId);
      assert.equal(appendedWriteProjection.activeView.transactionId, appendOperation.transactionId);
      assert.equal(appendedWriteProjection.activeView.fileCount, 2);
      assert.match(
        appendedWriteProjection.schemaGovernance?.fieldFingerprint ?? "",
        /^project-resource-file-schema:fnv1a128:[0-9a-f]{32}$/
      );
      assert.equal(appendedWriteProjection.transactions[0]?.schemaGovernance?.schemaDigest, appendedWriteProjection.schemaGovernance?.schemaDigest);
      assert.equal(appendedWriteProjection.rowEvents[0]?.schemaGovernance?.schemaDigest, appendedWriteProjection.schemaGovernance?.schemaDigest);
      assert.equal(appendedWriteProjection.activeView.schemaDigest, appendedWriteProjection.schemaGovernance?.schemaDigest);
      const listed = await service.listResourceFiles(project.projectId, upload.resource.resourceId, { actor: "upload-owner" });
      assert.equal(listed.total, 2);
      assert.deepEqual(listed.items.map((file) => file.fileName).sort(), ["append.txt", "base.txt"]);
      assert.equal(listed.kernel?.contractVersion, "2026-06-22");
      assert.equal(listed.kernel?.activeView.dataset.projectId, project.projectId);
      assert.equal(listed.kernel?.activeView.dataset.resourceId, upload.resource.resourceId);
      assert.equal(listed.kernel?.activeView.fileCount, 2);
      assert.equal(listed.kernel?.schemaGovernance?.schemaDigest, listed.kernel?.activeView.schemaDigest);
      assert.match(
        listed.kernel?.schemaGovernance?.fieldFingerprint ?? "",
        /^project-resource-file-schema:fnv1a128:[0-9a-f]{32}$/
      );
      const listedKernelRead = listed.storage?.kernelRead;
      assert.ok(listedKernelRead);
      assert.equal(listedKernelRead.kind, "project_resource_file_dataset_kernel_read_diagnostic");
      assert.equal(listedKernelRead.datasetId, `project-resource:${project.projectId}:${upload.resource.resourceId}`);
      assert.equal(listedKernelRead.status, "ready");
      assert.equal(listedKernelRead.recommendedAction, "serve_current_view");
      assert.equal(listedKernelRead.activeViewTransactionId, appendOperation.transactionId);
      assert.equal(listedKernelRead.ledgerTransactionId, `dataset-kernel:project_resource_files:${appendOperation.transactionId}`);
      assert.equal(listedKernelRead.failedProofStep, undefined);
      assert.equal("proofChain" in listedKernelRead, false);
      assert.deepEqual(
        listed.kernel?.lineage.downstream.map((ref) => ref.datasetId),
        [`project-resource:${project.projectId}:${upload.resource.resourceId}`]
      );
      assert.deepEqual(
        listed.kernel?.lineage.upstream.map((ref) => ref.provider),
        ["project_resource_files"]
      );
      assert.ok(service.listResourceFileTransactions);
      const history = await service.listResourceFileTransactions(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner"
      });
      assert.equal(history.kind, "platform_project_resource_file_transactions");
      assert.equal(history.total, 2);
      assert.deepEqual(history.items.map((transaction) => transaction.transactionType).sort(), ["APPEND", "SNAPSHOT"]);
      assert.deepEqual(
        history.items.map((transaction) => transaction.kernel?.source.provider),
        ["project_resource_files", "project_resource_files"]
      );
      const snapshot = history.items.find((transaction) => transaction.transactionType === "SNAPSHOT");
      assert.ok(snapshot);
      assert.equal(snapshot.kernel?.operation, "snapshot");
      assert.equal(snapshot.kernel?.dataset.projectId, project.projectId);
      assert.equal(snapshot.kernel?.dataset.resourceId, upload.resource.resourceId);
      assert.equal(snapshot.kernel?.metrics?.fileCount, 1);
      assert.deepEqual(
        snapshot.kernel?.lineage?.downstream.map((ref) => ref.datasetId),
        [`project-resource:${project.projectId}:${upload.resource.resourceId}`]
      );
      assert.deepEqual(snapshot.kernel?.lineage?.upstream.map((ref) => ref.runId), [snapshot.transactionId]);
      const snapshotFiles = await service.listResourceFiles(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner",
        endTransactionId: snapshot.transactionId
      });
      assert.deepEqual(snapshotFiles.items.map((file) => file.fileName), ["base.txt"]);
      assert.ok(service.listResourceFileBranches);
      const branches = await service.listResourceFileBranches(project.projectId, upload.resource.resourceId, { actor: "upload-owner" });
      assert.equal(branches.kind, "platform_project_resource_file_branches");
      assert.equal(branches.items[0]?.branchName, "master");
      assert.equal(branches.items[0]?.transactionId, history.items[0]?.transactionId);
      assert.ok(service.createResourceFileBranch);
      const branch = await service.createResourceFileBranch(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner",
        branchName: "feature/qa",
        transactionId: snapshot.transactionId,
        parentBranchName: "master"
      });
      assert.equal(branch.kind, "platform_project_resource_file_branch");
      assert.equal(branch.branch.branchName, "feature/qa");
      assert.equal(branch.branch.transactionId, snapshot.transactionId);
      const branchFiles = await service.listResourceFiles(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner",
        branchName: "feature/qa"
      });
      assert.equal(branchFiles.branchName, "feature/qa");
      assert.equal(branchFiles.resolvedBranchName, "feature/qa");
      assert.equal(branchFiles.kernel?.activeView.branchName, "feature/qa");
      assert.deepEqual(branchFiles.items.map((file) => file.fileName), ["base.txt"]);
      const fallbackFiles = await service.listResourceFiles(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner",
        branchName: "feature/missing",
        fallbackBranchNames: ["feature/qa", "master"]
      });
      assert.equal(fallbackFiles.branchName, "feature/missing");
      assert.deepEqual(fallbackFiles.fallbackBranchNames, ["feature/qa", "master"]);
      assert.equal(fallbackFiles.resolvedBranchName, "feature/qa");
      assert.deepEqual(fallbackFiles.items.map((file) => file.fileName), ["base.txt"]);
      const childBranch = await service.createResourceFileBranch(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner",
        branchName: "feature/from-parent",
        parentBranchName: "master"
      });
      assert.equal(childBranch.branch.branchName, "feature/from-parent");
      assert.equal(childBranch.branch.parentBranchName, "master");
      assert.equal(childBranch.branch.transactionId, branches.items[0]?.transactionId);
      const firstHistoryPage = await service.listResourceFileTransactions(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner",
        limit: 1
      });
      assert.equal(firstHistoryPage.items.length, 1);
      assert.ok(firstHistoryPage.page.nextCursor);
      const secondHistoryPage = await service.listResourceFileTransactions(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner",
        cursor: firstHistoryPage.page.nextCursor
      });
      assert.equal(secondHistoryPage.items.length, 1);
      assert.ok(service.compactResourceFiles);
      const compacted = await service.compactResourceFiles(project.projectId, upload.resource.resourceId, { actor: "upload-owner" });
      assert.equal(compacted.kind, "platform_project_resource_file_compaction");
      assert.equal(compacted.projectId, project.projectId);
      assert.equal(compacted.resourceId, upload.resource.resourceId);
      assert.equal(compacted.fileCount, 2);
      assert.match(compacted.transactionId, /^project-file-compact-/);
      assert.equal(compacted.kernel?.operation, "compact");
      assert.equal(compacted.kernel?.status, "committed");
      assert.equal(compacted.kernel?.dataset.projectId, project.projectId);
      assert.equal(compacted.kernel?.dataset.resourceId, upload.resource.resourceId);
      assert.equal(compacted.kernel?.metrics?.fileCount, 2);
      assert.deepEqual(compacted.kernel?.lineage?.upstream.map((ref) => ref.runId), [compacted.transactionId]);
      const compactedWriteProjection = compacted.writeProjection;
      assert.ok(compactedWriteProjection);
      assert.equal(compactedWriteProjection.projectionPlan.status, "ready");
      assert.equal(compactedWriteProjection.transactions[0]?.operation, "compact");
      assert.equal(compactedWriteProjection.transactions[0]?.transactionId, compacted.transactionId);
      assert.deepEqual(
        compactedWriteProjection.rowEvents.map((event) => event.transactionId),
        [compacted.transactionId, compacted.transactionId]
      );
      assert.equal(compactedWriteProjection.activeView.transactionId, compacted.transactionId);
      assert.equal(compactedWriteProjection.activeView.fileCount, 2);
      const compactOperation = fake.operations.find((operation) => operation.kind === "project-resource-files.compact");
      assert.ok(compactOperation && compactOperation.kind === "project-resource-files.compact");
      assert.equal(compactOperation.compactedBy, "upload-owner");
      const afterCompact = await service.listResourceFiles(project.projectId, upload.resource.resourceId, { actor: "upload-owner" });
      assert.deepEqual(afterCompact.items.map((file) => file.fileName).sort(), ["append.txt", "base.txt"]);
      const appendedFile = appended.items[0];
      assert.ok(appendedFile);
      const downloaded = await service.readResourceFile(project.projectId, upload.resource.resourceId, appendedFile.fileId, { actor: "upload-owner" });
      assert.equal(downloaded.content.toString("utf8"), "append content");
    }, fake.persistence);
  });

  it("confirms persisted resource file lists from dataset kernel active views", async () => {
    const persistence = createMemoryPlatformPersistence();
    await withProjectService(async (service) => {
      const project = (await service.createProject({ name: "Kernel Files", actor: "upload-owner" })).project;
      assert.ok(project);
      const upload = await service.createResource(project.projectId, {
        name: "Kernel Package",
        resourceType: "upload-files",
        kind: "file",
        actor: "upload-owner",
        files: [{
          fileName: "base.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("base content").toString("base64")
        }]
      });
      const datasetId = `project-resource:${project.projectId}:${upload.resource.resourceId}`;
      const uploadWriteProjection = upload.writeProjection;
      assert.ok(uploadWriteProjection);
      const createdActiveViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
        namespace: "default",
        ...PROJECT_TEST_TENANT,
        datasetId,
        transactionId: uploadWriteProjection.transactions[0]?.transactionId,
        limit: 1
      });
      assert.equal(createdActiveViews[0]?.payload.dataset.datasetId, datasetId);
      const uploadReceipt = upload.publishReceipt;
      assert.ok(uploadReceipt);
      assert.equal(uploadReceipt.kind, "platform_dataset_kernel_projection_publish_receipt");
      assert.equal(uploadReceipt.provider, "project_resource_files");
      assert.equal(uploadReceipt.transactionId, uploadWriteProjection.transactions[0]?.transactionId);
      assert.equal(uploadReceipt.ledgerTransactionId, `dataset-kernel:project_resource_files:${uploadWriteProjection.transactions[0]?.transactionId}`);
      assert.equal(uploadReceipt.rowEventCount, 1);
      const uploadReceiptActiveView = uploadReceipt.activeView;
      assert.ok(uploadReceiptActiveView);
      assert.equal(uploadReceiptActiveView.transactionId, uploadWriteProjection.transactions[0]?.transactionId);
      assert.equal(upload.activeView?.transactionId, uploadWriteProjection.transactions[0]?.transactionId);
      assert.deepEqual(upload.activeView, createdActiveViews[0]?.payload);
      assert.equal(upload.activeView?.fileCount, 1);

      const appended = await service.appendResourceFiles?.(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner",
        files: [{
          fileName: "append.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("append content").toString("base64")
        }]
      });
      assert.ok(appended);
      const appendedWriteProjection = appended.writeProjection;
      assert.ok(appendedWriteProjection);

      const listed = await service.listResourceFiles(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner"
      });
      const ledger = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
        namespace: "default",
        ...PROJECT_TEST_TENANT
      });
      const activeViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
        namespace: "default",
        ...PROJECT_TEST_TENANT,
        datasetId,
        transactionId: appendedWriteProjection.transactions[0]?.transactionId,
        limit: 1
      });

      assert.deepEqual(ledger.map((entry) => entry.payload.provider), [
        "project_resource_files",
        "project_resource_files"
      ]);
      assert.equal(activeViews[0]?.payload.dataset.datasetId, datasetId);
      assert.equal(appended.publishReceipt.provider, "project_resource_files");
      assert.equal(appended.publishReceipt.transactionId, appendedWriteProjection.transactions[0]?.transactionId);
      assert.equal(appended.publishReceipt.rowEventCount, 2);
      assert.equal(appended.storage?.activeView?.transactionId, appendedWriteProjection.transactions[0]?.transactionId);
      assert.equal(appended.kernel?.activeView.transactionId, appended.storage?.activeView?.transactionId);
      assert.equal(appended.storage?.activeView?.fileCount, 2);
      assert.equal(listed.storage?.activeView?.transactionId, appendedWriteProjection.transactions[0]?.transactionId);
      assert.equal(listed.kernel?.activeView.transactionId, listed.storage?.activeView?.transactionId);
      assert.equal(listed.storage?.activeView?.fileCount, 2);
      const listedKernelRead = listed.storage?.kernelRead;
      assert.ok(listedKernelRead);
      assert.equal(listedKernelRead.kind, "project_resource_file_dataset_kernel_read_diagnostic");
      assert.equal(listedKernelRead.datasetId, datasetId);
      assert.equal(listedKernelRead.status, "ready");
      assert.equal(listedKernelRead.recommendedAction, "serve_current_view");
      assert.equal(listedKernelRead.activeViewTransactionId, appendedWriteProjection.transactions[0]?.transactionId);
      assert.equal(listedKernelRead.ledgerTransactionId, `dataset-kernel:project_resource_files:${appendedWriteProjection.transactions[0]?.transactionId}`);
      const compacted = await service.compactResourceFiles?.(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner"
      });
      assert.ok(compacted);
      assert.equal(compacted.publishReceipt.provider, "project_resource_files");
      assert.equal(compacted.publishReceipt.transactionId, compacted.transactionId);
      assert.equal(compacted.publishReceipt.rowEventCount, 2);
      assert.equal(compacted.storage?.activeView?.transactionId, compacted.transactionId);
      assert.equal(compacted.storage?.activeView?.fileCount, 2);
      const deleted = await service.archiveResource(project.projectId, upload.resource.resourceId, {
        actor: "upload-owner"
      });
      const deletedWriteProjection = deleted.writeProjection;
      assert.ok(deletedWriteProjection);
      const deletedReceipt = deleted.publishReceipt;
      assert.ok(deletedReceipt);
      const deletedActiveViews = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
        namespace: "default",
        ...PROJECT_TEST_TENANT,
        datasetId,
        transactionId: deletedWriteProjection.transactions[0]?.transactionId,
        limit: 1
      });
      assert.equal(deletedReceipt.provider, "project_resource_files");
      assert.equal(deletedReceipt.transactionId, deletedWriteProjection.transactions[0]?.transactionId);
      assert.equal(deletedReceipt.rowEventCount, 0);
      assert.equal(deleted.activeView?.transactionId, deletedWriteProjection.transactions[0]?.transactionId);
      assert.deepEqual(deleted.activeView, deletedActiveViews[0]?.payload);
      assert.equal(deleted.activeView?.fileCount, 0);
    }, persistence);
  });

  it("keeps project resource file DatasetKernel active views isolated by tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    const tenantA = { organizationId: "org-files-a", spaceId: "space-files-a" };
    const tenantB = { organizationId: "org-files-b", spaceId: "space-files-b" };
    await withProjectService(async (service) => {
      const projectId = "project-tenant-kernel-files";
      await persistence.writeBatch([
        {
          kind: "project.upsert",
          namespace: "default",
          project: makePersistedProject({
            projectId,
            name: "Tenant Kernel Files",
            createdBy: "upload-owner",
            updatedBy: "upload-owner"
          }),
          ...tenantA
        },
        {
          kind: "project.upsert",
          namespace: "default",
          project: makePersistedProject({
            projectId,
            name: "Tenant Kernel Files",
            createdBy: "upload-owner",
            updatedBy: "upload-owner"
          }),
          ...tenantB
        }
      ]);

      const uploadA = await service.createResource(projectId, {
        resourceId: "shared-resource",
        name: "Kernel Package",
        resourceType: "upload-files",
        kind: "file",
        actor: "upload-owner",
        files: [{
          fileName: "tenant-a.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("tenant a content").toString("base64")
        }],
        ...tenantA
      });
      const uploadB = await service.createResource(projectId, {
        resourceId: "shared-resource",
        name: "Kernel Package",
        resourceType: "upload-files",
        kind: "file",
        actor: "upload-owner",
        files: [{
          fileName: "tenant-b.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("tenant b content").toString("base64")
        }],
        ...tenantB
      });
      const appendedB = await service.appendResourceFiles?.(projectId, "shared-resource", {
        actor: "upload-owner",
        files: [{
          fileName: "tenant-b-extra.txt",
          mimeType: "text/plain",
          contentBase64: Buffer.from("tenant b extra").toString("base64")
        }],
        ...tenantB
      });
      assert.ok(appendedB);

      const datasetId = `project-resource:${projectId}:shared-resource`;
      const listedA = await service.listResourceFiles(projectId, "shared-resource", {
        actor: "upload-owner",
        ...tenantA
      });
      const listedB = await service.listResourceFiles(projectId, "shared-resource", {
        actor: "upload-owner",
        ...tenantB
      });
      const ledgerA = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
        namespace: "default",
        ...tenantA
      });
      const ledgerB = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
        namespace: "default",
        ...tenantB
      });
      const activeViewsA = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
        namespace: "default",
        datasetId,
        limit: 10,
        ...tenantA
      });
      const activeViewsB = await listPlatformDatasetKernelActiveViewTestRecords(persistence, {
        namespace: "default",
        datasetId,
        limit: 10,
        ...tenantB
      });
      const uploadAWriteProjection = uploadA.writeProjection;
      const uploadBWriteProjection = uploadB.writeProjection;
      const appendedBWriteProjection = appendedB.writeProjection;
      assert.ok(uploadAWriteProjection);
      assert.ok(uploadBWriteProjection);
      assert.ok(appendedBWriteProjection);

      assert.equal(uploadAWriteProjection.activeView.dataset.datasetId, datasetId);
      assert.equal(uploadBWriteProjection.activeView.dataset.datasetId, datasetId);
      assert.equal(listedA.storage?.activeView?.transactionId, uploadAWriteProjection.transactions[0]?.transactionId);
      assert.equal(listedA.storage?.activeView?.fileCount, 1);
      assert.equal(listedB.storage?.activeView?.transactionId, appendedBWriteProjection.transactions[0]?.transactionId);
      assert.equal(listedB.storage?.activeView?.fileCount, 2);
      assert.deepEqual(listedA.items.map((file) => file.fileName), ["tenant-a.txt"]);
      assert.deepEqual(listedB.items.map((file) => file.fileName).sort(), ["tenant-b-extra.txt", "tenant-b.txt"]);
      assert.deepEqual(ledgerA.map((entry) => entry.transactionId), [
        `dataset-kernel:project_resource_files:${uploadAWriteProjection.transactions[0]?.transactionId}`
      ]);
      assert.deepEqual(ledgerB.map((entry) => entry.transactionId), [
        `dataset-kernel:project_resource_files:${uploadBWriteProjection.transactions[0]?.transactionId}`,
        `dataset-kernel:project_resource_files:${appendedBWriteProjection.transactions[0]?.transactionId}`
      ]);
      assert.equal(activeViewsA[0]?.organizationId, tenantA.organizationId);
      assert.equal(activeViewsB[0]?.organizationId, tenantB.organizationId);
      assert.deepEqual(activeViewsA.map((record) => record.payload.transactionId), [
        uploadAWriteProjection.transactions[0]?.transactionId
      ]);
      assert.deepEqual(activeViewsB.map((record) => record.payload.transactionId), [
        appendedBWriteProjection.transactions[0]?.transactionId
      ]);
    }, persistence);
  });

  it("blocks archived resource file access and removes deleted resource blobs", async () => {
    const fake = fakeProjectPersistenceWithResourceFiles();
    await withProjectService(async (service) => {
      const project = (await service.createProject({ name: "Upload Delete", actor: "upload-owner" })).project;
      assert.ok(project);

      const upload = await service.createResource(project.projectId, {
        name: "Disposable Package",
        resourceType: "upload-files",
        kind: "file",
        actor: "upload-owner",
        files: [
          {
            fileName: "delete-me.txt",
            mimeType: "text/plain",
            contentBase64: Buffer.from("delete me").toString("base64")
          }
        ]
      });
      const file = upload.resource.files?.[0];
      assert.ok(file);

      const deleted = await service.archiveResource(project.projectId, upload.resource.resourceId, { actor: "upload-owner" });
      assert.equal(deleted.resource.status, "archived");
      assert.equal(deleted.resource.fileCount, undefined);
      assert.equal(deleted.resource.fileNames, undefined);
      assert.equal(deleted.resource.files, undefined);
      const deleteOperation = fake.operations.find((operation) => operation.kind === "project-resource-files.delete");
      assert.ok(deleteOperation && deleteOperation.kind === "project-resource-files.delete");
      assert.match(deleteOperation.transactionId ?? "", /^project-file-delete-/);
      assert.equal(deleteOperation.deletedBy, "upload-owner");
      const deletedWriteProjection = deleted.writeProjection;
      assert.ok(deletedWriteProjection);
      assert.equal(deletedWriteProjection.projectionPlan.status, "ready");
      assert.equal(deletedWriteProjection.transactions[0]?.operation, "delete");
      assert.equal(deletedWriteProjection.transactions[0]?.transactionId, deleteOperation.transactionId);
      assert.equal(deletedWriteProjection.rowEvents.length, 0);
      assert.equal(deletedWriteProjection.activeView.transactionId, deleteOperation.transactionId);
      assert.equal(deletedWriteProjection.activeView.fileCount, 0);

      await assert.rejects(
        () => service.listResourceFiles(project.projectId, upload.resource.resourceId, { actor: "upload-owner" }),
        projectError("resource archived", 410)
      );
      await assert.rejects(
        () => service.readResourceFile(project.projectId, upload.resource.resourceId, file.fileId, { actor: "upload-owner" }),
        projectError("resource archived", 410)
      );
    }, fake.persistence);
  });

  it("preserves uploaded resource files across soft archive and restore", async () => {
    await withProjectService(async (service) => {
      const project = (await service.createProject({ name: "Upload Archive", actor: "upload-owner" })).project;
      assert.ok(project);

      const upload = await service.createResource(project.projectId, {
        name: "Restorable Package",
        resourceType: "upload-files",
        kind: "file",
        actor: "upload-owner",
        files: [
          {
            fileName: "restore-me.txt",
            mimeType: "text/plain",
            contentBase64: Buffer.from("restore me").toString("base64")
          }
        ]
      });
      const file = upload.resource.files?.[0];
      assert.ok(file);

      const archived = await service.updateResource(project.projectId, upload.resource.resourceId, {
        status: "archived",
        actor: "upload-owner"
      });
      assert.equal(archived.resource.status, "archived");
      assert.equal(archived.resource.fileCount, 1);
      assert.deepEqual(archived.resource.fileNames, ["restore-me.txt"]);

      const archivedListed = await service.listResources(project.projectId, { status: "archived", actor: "upload-owner" });
      assert.deepEqual(archivedListed.items, [archived.resource]);
      await assert.rejects(
        () => service.readResourceFile(project.projectId, upload.resource.resourceId, file.fileId, { actor: "upload-owner" }),
        projectError("resource archived", 410)
      );

      const restored = await service.updateResource(project.projectId, upload.resource.resourceId, {
        status: "active",
        actor: "upload-owner"
      });
      assert.equal(restored.resource.status, "active");
      assert.equal(restored.resource.fileCount, 1);
      assert.deepEqual(restored.resource.fileNames, ["restore-me.txt"]);

      const downloaded = await service.readResourceFile(project.projectId, upload.resource.resourceId, file.fileId, { actor: "upload-owner" });
      assert.equal(downloaded.content.toString("utf8"), "restore me");
    });
  });

  it("keeps legacy built-in resources addressable without listing their retired default projects", async () => {
    await withProjectService(async (service) => {
      await assert.rejects(
        () => service.createResource("project-missing-user", { name: "Missing Project Resource", actor: "external-user" }),
        projectError("project not found", 404)
      );
      await assert.rejects(
        () => service.createResource(OFFICIAL_DEMO_PROJECT_ID, {
          name: "External Demo Upload",
          actor: "external-user"
        }),
        projectError("project resource create is forbidden", 403)
      );

      const demoResource = await service.createResource(OFFICIAL_DEMO_PROJECT_ID, {
        name: "Demo Upload",
        actor: "platform-admin"
      });
      const adminResource = await service.createResource(OFFICIAL_DEMO_PROJECT_ID, {
        name: "Admin Personal Upload",
        actor: "user_admin",
        ...projectManageAccessElevation("user_admin")
      });
      await assert.rejects(
        () => service.updateResource(
          OFFICIAL_DEMO_PROJECT_ID,
          demoResource.resource.resourceId,
          { name: "External Demo Upload Renamed", actor: "external-user" }
        ),
        projectError("project resource update is forbidden", 403)
      );
      const systemResource = await service.createResource(INTERNAL_PLATFORM_PROJECT_ID, {
        name: "System Note",
        actor: "platform-admin"
      });
      const demoProject = await service.getProject(OFFICIAL_DEMO_PROJECT_ID);
      const systemProject = await service.getProject(INTERNAL_PLATFORM_PROJECT_ID);
      const listedProjects = await service.listProjects();

      assert.equal(demoProject.project?.projectId, OFFICIAL_DEMO_PROJECT_ID);
      assert.equal(systemProject.project?.projectId, INTERNAL_PLATFORM_PROJECT_ID);
      assert.equal(listedProjects.items.some((project) => project.projectId === OFFICIAL_DEMO_PROJECT_ID), false);
      assert.equal(listedProjects.items.some((project) => project.projectId === INTERNAL_PLATFORM_PROJECT_ID), false);
      assert.equal(demoResource.resource.projectId, OFFICIAL_DEMO_PROJECT_ID);
      assert.equal(demoResource.resource.createdBy, "platform-admin");
      assert.equal(adminResource.resource.createdBy, "user_admin");
      assert.equal(systemResource.resource.projectId, INTERNAL_PLATFORM_PROJECT_ID);

      const demoResources = await service.listResources(
        OFFICIAL_DEMO_PROJECT_ID,
        projectTestServiceAccessElevation("platform-project-test", "inspect hidden built-in resources")
      );
      const demoResourcesAsExternal = await service.listResources(OFFICIAL_DEMO_PROJECT_ID, { actor: "external-user" });
      assert.ok(demoResources.items.some((resource) => resource.resourceId === OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID));
      assert.ok(demoResources.items.some((resource) => resource.resourceId === OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID));
      assert.ok(demoResources.items.some((resource) => resource.resourceId === OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID));
      assert.ok(demoResources.items.some((resource) => resource.resourceId === OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID));
      assert.ok(demoResources.items.some((resource) => resource.resourceId === OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_RESOURCE_ID));
      assert.ok(demoResources.items.some((resource) => resource.resourceId === OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID));
      assert.ok(demoResources.items.some((resource) => resource.resourceId === OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_ID));
      assert.ok(demoResources.items.some((resource) => resource.resourceId === OFFICIAL_DEMO_SCHOOL_POLICY_LOGIC_RESOURCE_ID));
      assert.ok(demoResources.items.some((resource) => resource.resourceId === OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_RESOURCE_ID));
      assert.ok(demoResources.items.some((resource) => resource.resourceId === demoResource.resource.resourceId));
      assert.ok(demoResources.items.some((resource) => resource.resourceId === adminResource.resource.resourceId));
      assert.deepEqual(demoResourcesAsExternal.items.map((resource) => resource.resourceId).sort(), [
        OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_RESOURCE_ID,
        OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID,
        OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID,
        OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID,
        OFFICIAL_DEMO_HALLOWEEN_RAG_WORKSHOP_RESOURCE_ID,
        OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID,
        OFFICIAL_DEMO_SCHOOL_POLICY_LOGIC_RESOURCE_ID,
        OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_ID,
        OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID
      ].sort());
      await assert.rejects(
        () => service.getResource!(OFFICIAL_DEMO_PROJECT_ID, demoResource.resource.resourceId, { actor: "external-user" }),
        projectError("resource not found", 404)
      );
      const searchedAsExternal = await service.searchResources!({
        actor: "external-user",
        projectId: OFFICIAL_DEMO_PROJECT_ID,
        query: "Demo Upload"
      });
      assert.equal(searchedAsExternal.items.some((resource) => resource.resourceId === demoResource.resource.resourceId), false);
      const searchedUnrestricted = await service.searchResources!({
        ...projectTestServiceAccessElevation("platform-project-test", "search hidden built-in resources"),
        projectId: OFFICIAL_DEMO_PROJECT_ID,
        query: "Demo Upload"
      });
      assert.equal(searchedUnrestricted.items.some((resource) => resource.resourceId === demoResource.resource.resourceId), true);
    });
  });

  it("keeps permanently deleted built-in project resources hidden with a tombstone", async () => {
    await withProjectService(async (service) => {
      const before = await service.listResources(OFFICIAL_DEMO_PROJECT_ID, { actor: "viewer" });
      assert.ok(before.items.some((resource) => resource.resourceId === OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID));

      const deleted = await service.deleteResource!(OFFICIAL_DEMO_PROJECT_ID, OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID, {
        actor: "platform-admin"
      });
      assert.equal(deleted.resource.resourceId, OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID);
      assert.equal(deleted.resource.status, "deleted");
      assert.equal(deleted.resource.updatedBy, "platform-admin");
      assert.equal(deleted.resource.metadata?.deleted, true);
      assert.equal(deleted.resource.metadata?.tombstone, true);

      const active = await service.listResources(OFFICIAL_DEMO_PROJECT_ID, { actor: "viewer" });
      const explicitActive = await service.listResources(OFFICIAL_DEMO_PROJECT_ID, { actor: "viewer", status: "active" });
      const archived = await service.listResources(OFFICIAL_DEMO_PROJECT_ID, { actor: "viewer", status: "archived" });
      const searched = await service.searchResources!({
        actor: "viewer",
        projectId: OFFICIAL_DEMO_PROJECT_ID,
        query: "Flight Training Incident Reporter"
      });

      for (const response of [active, explicitActive, archived, searched]) {
        assert.equal(
          response.items.some((resource) => resource.resourceId === OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID),
          false
        );
      }
      await assert.rejects(
        () => service.getResource!(OFFICIAL_DEMO_PROJECT_ID, OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID, { actor: "viewer" }),
        projectError("resource not found", 404)
      );
    });
  });

  it("keeps deleted built-in project resources hidden beyond fixed deleted-resource windows", async () => {
    const persistence = createMemoryPlatformPersistence();
    await withProjectService(async (service) => {
      const deleted = await service.deleteResource!(OFFICIAL_DEMO_PROJECT_ID, OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID, {
        actor: "platform-admin"
      });
      const baseDeletedAt = Date.parse(deleted.resource.updatedAt);
      const operations: PlatformPersistenceWriteOperation[] = Array.from({ length: 501 }, (_, index) => {
        const timestamp = new Date(baseDeletedAt + (index + 1) * 60_000).toISOString();
        const resource: PlatformProjectResourceRecord = {
          resourceId: `synthetic_deleted_${index}`,
          projectId: OFFICIAL_DEMO_PROJECT_ID,
          name: `Synthetic deleted resource ${index}`,
          kind: deleted.resource.kind,
          resourceType: deleted.resource.resourceType,
          status: "deleted",
          icon: deleted.resource.icon,
          createdAt: timestamp,
          createdBy: "storage-test",
          updatedAt: timestamp,
          updatedBy: "storage-test",
          tags: [],
          metadata: {
            deleted: true,
            tombstone: true
          }
        };
        return {
          kind: "project-resource.upsert",
          namespace: "default",
          resource
        };
      });
      await persistence.writeBatch(operations);

      const active = await service.listResources(OFFICIAL_DEMO_PROJECT_ID, { actor: "viewer" });
      const searched = await service.searchResources!({
        actor: "viewer",
        projectId: OFFICIAL_DEMO_PROJECT_ID,
        query: "Flight Training Incident Reporter"
      });

      for (const response of [active, searched]) {
        assert.equal(
          response.items.some((resource) => resource.resourceId === OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID),
          false
        );
      }
      await assert.rejects(
        () => service.getResource!(OFFICIAL_DEMO_PROJECT_ID, OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID, { actor: "viewer" }),
        projectError("resource not found", 404)
      );
    }, persistence);
  });

  it("serves official demo project document files through project resources", async () => {
    await withProjectService(async (service, appRoot) => {
      const documentResource = (await service.listResources(OFFICIAL_DEMO_PROJECT_ID, { actor: "viewer" })).items
        .find((resource) => resource.resourceId === OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID);
      assert.ok(documentResource);
      assert.equal(documentResource.fileCount, 2);
      assert.ok(documentResource.fileNames?.includes("faa-ac-00-24c-thunderstorms.pdf"));

      const files = await service.listResourceFiles(OFFICIAL_DEMO_PROJECT_ID, OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID, { actor: "viewer" });
      assert.equal(files.total, 2);
      const thunderstorm = files.items.find((file) => file.fileId === "faa-ac-00-24c-thunderstorms");
      assert.ok(thunderstorm);

      await mkdir(join(appRoot, "apps", "foundry-web", "public", "assets", "demo-documents"), { recursive: true });
      await writeFile(join(appRoot, "apps", "foundry-web", "public", "assets", "demo-documents", thunderstorm.fileName), "not the real pdf");
      await assert.rejects(
        () => service.readResourceFile(OFFICIAL_DEMO_PROJECT_ID, OFFICIAL_DEMO_WORKSHOP_DOCUMENT_RESOURCE_ID, thunderstorm.fileId, { actor: "viewer" }),
        projectError("resource file integrity check failed", 500)
      );
    });
  });

  it("serves official Halloween hauntology houses CSV through project resources", async () => {
    await withProjectService(async (service) => {
      const hauntologyResource = (await service.listResources(OFFICIAL_DEMO_PROJECT_ID, { actor: "viewer" })).items
        .find((resource) => resource.resourceId === OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID);
      assert.ok(hauntologyResource);
      assert.equal(hauntologyResource.name, "hauntology_houses");
      assert.equal(hauntologyResource.resourceType, "upload-files");
      assert.equal(hauntologyResource.fileCount, 1);
      assert.equal(hauntologyResource.metadata?.rowCount, 5);

      const files = await service.listResourceFiles(OFFICIAL_DEMO_PROJECT_ID, OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID, { actor: "viewer" });
      assert.equal(files.items[0]?.fileId, OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE.fileId);
      assert.ok(service.streamResourceFile);
      await assert.rejects(
        () => service.streamResourceFile!(
          OFFICIAL_DEMO_PROJECT_ID,
          OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID,
          OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE.fileId,
          { actor: "viewer" }
        ),
        projectError("streaming file persistence is not available", 501)
      );

      const content = await service.readResourceFile(
        OFFICIAL_DEMO_PROJECT_ID,
        OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID,
        OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_FILE.fileId,
        { actor: "viewer" }
      );
      assert.equal(content.file.fileName, "hauntology_houses.csv");
      assert.match(content.content.toString("utf8"), /The Wicker Hollow,Black Forest,Rustic,9,2/);
    });
  });

  it("serves official Halloween monster attributes through project resources", async () => {
    await withProjectService(async (service) => {
      const monsterResource = (await service.listResources(OFFICIAL_DEMO_PROJECT_ID, { actor: "viewer" })).items
        .find((resource) => resource.resourceId === OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID);
      assert.ok(monsterResource);
      assert.equal(monsterResource.name, "hauntology_monsters_attributes");
      assert.equal(monsterResource.resourceType, "upload-files");
      assert.equal(monsterResource.fileCount, 1);
      assert.equal(monsterResource.metadata?.rowCount, 9);

      const files = await service.listResourceFiles(OFFICIAL_DEMO_PROJECT_ID, OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID, { actor: "viewer" });
      assert.equal(files.items[0]?.fileId, OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE.fileId);

      const content = await service.readResourceFile(
        OFFICIAL_DEMO_PROJECT_ID,
        OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID,
        OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_FILE.fileId,
        { actor: "viewer" }
      );
      assert.equal(content.file.fileName, "hauntology_monsters_attributes.csv");
      assert.match(content.content.toString("utf8"), /Pumpkin Jean,pumpkin spirit,medium,lurching/);
    });
  });

  it("loads the official Halloween haunted-house pipeline workspace from built-in resources", async () => {
    await withProjectService(async (service) => {
      const pipelineResource = (await service.listResources(OFFICIAL_DEMO_PROJECT_ID, { actor: "viewer" })).items
        .find((resource) => resource.resourceId === OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID);
      assert.ok(pipelineResource);
      assert.equal(pipelineResource.name, "Haunted House Data Cleaning");
      assert.equal(pipelineResource.resourceType, DATA_PIPELINE_RESOURCE_TYPE);
      assert.equal(pipelineResource.status, "draft");
      assert.equal(pipelineResource.metadata?.pipelineType, "batch");
      assert.equal(pipelineResource.metadata?.batchCompute, "standard");

      const loaded = await loadPipelineWorkspace(service, {
        projectId: OFFICIAL_DEMO_PROJECT_ID,
        resourceId: OFFICIAL_DEMO_HAUNTED_HOUSE_PIPELINE_RESOURCE_ID,
        resourceType: DATA_PIPELINE_RESOURCE_TYPE
      });
      assert.equal(loaded.persisted, true);
      assert.equal(loaded.workspace.layout.pipelineStarted, true);
      assert.equal(loaded.workspace.layout.pipelineStartMode, "foundryData");
      assert.equal(loaded.workspace.localUploads.length, 2);
      assert.deepEqual(loaded.workspace.localUploads.map((upload) => upload.resourceId), [
        OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID,
        OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID
      ]);
      assert.equal(loaded.workspace.localUploads[0]?.files[0]?.datasetName, "hauntology_houses");
      assert.equal(loaded.workspace.localUploads[0]?.files[0]?.columns.length, 9);
      assert.equal(loaded.workspace.localUploads[1]?.files[0]?.datasetName, "hauntology_monsters_attributes");
      assert.equal(loaded.workspace.localUploads[1]?.files[0]?.columns.length, 8);
      assert.equal(loaded.workspace.localTransforms.length, 1);
      const embeddingsTransform = loaded.workspace.localTransforms[0];
      assert.ok(embeddingsTransform);
      assert.equal(embeddingsTransform.label, "Produce Embeddings");
      assert.equal(embeddingsTransform.sourceNodeId, `local-upload:${OFFICIAL_DEMO_HAUNTOLOGY_HOUSES_RESOURCE_ID}:0`);
      assert.equal(embeddingsTransform.steps[0]?.kind, "concatenateStrings");
      assert.deepEqual(embeddingsTransform.steps[0]?.expressionValues, [
        { kind: "literal", value: "The house is called" },
        { kind: "column", columnKey: "name" },
        { kind: "literal", value: "The vibe of the house is" },
        { kind: "column", columnKey: "vibe" },
        { kind: "literal", value: "The description of the house is" },
        { kind: "column", columnKey: "description" },
        { kind: "literal", value: "The scare level of the house is" },
        { kind: "column", columnKey: "scare_aura" }
      ]);
      assert.equal(embeddingsTransform.steps[1]?.kind, "imageToEmbeddings");
      assert.equal(embeddingsTransform.steps[1]?.modelId, "runtime-default");
      assert.equal(embeddingsTransform.steps[1]?.modelName, "runtime-default");
      assert.equal(embeddingsTransform.steps[1]?.outputColumnKey, "text_to_embeddings");
      assert.ok(embeddingsTransform.preview.columns.some((column) => column.key === "text_to_embeddings" && column.type === "embeddedvector"));
      assert.equal(embeddingsTransform.preview.rows[0]?.at(-1) ?? "missing", "");

      assert.equal(loaded.workspace.layout.outputsPanelMode, "outputs");
      assert.equal(loaded.workspace.layout.outputFolderSelected, false);
      assert.equal(loaded.workspace.localOutputs.length, 2);
      const monsterObjectOutput = loaded.workspace.localOutputs.find((output) => output.targetName === "Monster");
      assert.ok(monsterObjectOutput);
      assert.equal(loaded.workspace.layout.activeNodeId, undefined);
      assert.equal(loaded.workspace.layout.previewTab, "selection");
      assert.equal(monsterObjectOutput.sourceNodeId, `local-upload:${OFFICIAL_DEMO_HAUNTOLOGY_MONSTERS_RESOURCE_ID}:0`);
      assert.equal(monsterObjectOutput.targetName, "Monster");
      assert.equal(monsterObjectOutput.ontologyOutput?.objectTypeName, "Monster");
      assert.equal(monsterObjectOutput.ontologyOutput?.objectTypePluralName, "Monsters");
      assert.equal(monsterObjectOutput.ontologyOutput?.objectTypeId, "b19ea211-5a73-4733-b02a-106a35e00b33");
      assert.equal(monsterObjectOutput.ontologyOutput?.icon, "key");
      assert.equal(monsterObjectOutput.ontologyOutput?.color, "#d64b8a");
      assert.equal(monsterObjectOutput.ontologyOutput?.primaryKeyColumnKey, "Monster Id");
      assert.deepEqual(monsterObjectOutput.preview.columns.map((column) => column.key), [
        "Monster Id",
        "Name",
        "Type",
        "Scare Level",
        "Preferred Vibe",
        "Mobility",
        "Notes",
        "Profile Text"
      ]);
      assert.deepEqual(monsterObjectOutput.preview.rows.map((row) => row[1]), [
        "Ghost of Mildred",
        "The Mummy",
        "Pumpkin Jean",
        "Swamp Thing",
        "Frankenstein's Monster",
        "Headless Horseman",
        "The Witch of Wicker",
        "Dracula",
        "Sea Hag"
      ]);
      assert.equal(monsterObjectOutput.ontologyOutput?.fields?.find((field) => field.columnKey === "Monster Id")?.primaryKey, true);

      const hauntedHouseObjectOutput = loaded.workspace.localOutputs.find((output) => output.targetName === "Haunted House");
      assert.ok(hauntedHouseObjectOutput);
      assert.equal(hauntedHouseObjectOutput.sourceNodeId, embeddingsTransform.id);
      assert.equal(hauntedHouseObjectOutput.ontologyOutput?.objectTypeName, "Haunted House");
      assert.equal(hauntedHouseObjectOutput.ontologyOutput?.objectTypePluralName, "Haunted Houses");
      assert.equal(hauntedHouseObjectOutput.ontologyOutput?.objectTypeId, "bdb3dd9c-302c-4290-8789-b565e9b6190c");
      assert.equal(hauntedHouseObjectOutput.ontologyOutput?.icon, "office");
      assert.equal(hauntedHouseObjectOutput.ontologyOutput?.color, "#d64b8a");
      assert.equal(hauntedHouseObjectOutput.ontologyOutput?.primaryKeyColumnKey, "House Id");
      assert.deepEqual(hauntedHouseObjectOutput.preview.columns.map((column) => column.key), [
        "Embedding",
        "House Id",
        "Name",
        "Location",
        "Vibe",
        "Scare Aura",
        "Capacity",
        "Lat",
        "Lng",
        "Description"
      ]);
      assert.equal(hauntedHouseObjectOutput.preview.rows[0]?.[0] ?? "missing", "");
      assert.equal(hauntedHouseObjectOutput.ontologyOutput?.fields?.find((field) => field.columnKey === "House Id")?.primaryKey, true);
    });
  });

  it("exposes official demo Logic drafts as runtime-logic project resources", async () => {
    await withProjectService(async (service) => {
      const resources = (await service.listResources(OFFICIAL_DEMO_PROJECT_ID, {
        actor: "viewer"
      })).items.filter((resource) => resource.resourceType === "runtime-logic");
      const byId = new Map(resources.map((resource) => [resource.resourceId, resource]));
      const halloweenLogic = byId.get(OFFICIAL_DEMO_HALLOWEEN_RAG_LOGIC_RESOURCE_ID);
      const incidentLogic = byId.get(OFFICIAL_DEMO_INCIDENT_LOGIC_RESOURCE_ID);
      const schoolPolicyLogic = byId.get(OFFICIAL_DEMO_SCHOOL_POLICY_LOGIC_RESOURCE_ID);

      assert.ok(halloweenLogic);
      assert.equal(halloweenLogic.name, "Find Best Haunted House for Monster");
      assert.equal(halloweenLogic.resourceType, "runtime-logic");
      assert.equal(halloweenLogic.section, "logic");
      assert.equal(halloweenLogic.metadata?.functionId, "logic.findBestHauntedHouseForMonster");
      assert.ok(incidentLogic);
      assert.equal(incidentLogic.resourceType, "runtime-logic");
      assert.equal(incidentLogic.metadata?.functionId, "logic.createFlightTrainingIncidentReportWithAip");
      assert.ok(schoolPolicyLogic);
      assert.equal(schoolPolicyLogic.name, "International School Policy Q&A");
      assert.equal(schoolPolicyLogic.resourceType, "runtime-logic");
      assert.equal(schoolPolicyLogic.section, "logic");
      assert.equal(schoolPolicyLogic.metadata?.functionId, "logic.answerInternationalSchoolPolicyQuestion");
      assert.deepEqual(schoolPolicyLogic.metadata?.sourceResourceIds, [OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_ID]);
    });
  });

  it("exposes the international school policy Notepad document as AIP Assist knowledge", async () => {
    await withProjectService(async (service) => {
      const resources = await service.listResources(OFFICIAL_DEMO_PROJECT_ID, {
        actor: "viewer"
      });
      const schoolPolicy = resources.items.find((resource) =>
        resource.resourceId === OFFICIAL_DEMO_SCHOOL_POLICY_NOTEPAD_RESOURCE_ID
        && resource.resourceType === RUNTIME_NOTEPAD_RESOURCE_TYPE
      );

      assert.ok(schoolPolicy);
      assert.equal(schoolPolicy.name, "国际学校政策知识库");
      assert.equal(schoolPolicy.resourceType, RUNTIME_NOTEPAD_RESOURCE_TYPE);
      assert.equal(schoolPolicy.section, "notepad");
      assert.equal(schoolPolicy.metadata?.aipAssist, true);
      assert.equal(schoolPolicy.metadata?.documentationTitle, "国际学校政策知识库");
      assert.equal((schoolPolicy.metadata?.content as { kind?: unknown } | undefined)?.kind, NOTEPAD_DOCUMENT_CONTENT_KIND);
    });
  });

  it("serves SQL Studio built-in project resources through the project resource API", async () => {
    await withProjectService(async (service) => {
      const listed = await service.listResources(SQL_STUDIO_PROJECT.projectId, { actor: "viewer" });
      assert.ok(listed.items.some((resource) => resource.resourceId === "j79-b6c2-f852825f41e7"));
      assert.ok(listed.items.some((resource) => resource.resourceId === "raw_data"));
      assert.ok(listed.items.some((resource) => resource.resourceId === "raw_data.clients"));
      const rawData = listed.items.find((resource) => resource.resourceId === "raw_data");
      const clientTable = listed.items.find((resource) => resource.resourceId === "raw_data.clients");
      assert.equal(rawData?.kind, "folder");
      assert.equal(clientTable?.kind, "file");
      assert.equal(clientTable?.metadata?.parentFolderId, "raw_data");
      assert.equal(clientTable?.metadata?.path, "/Ontologize Public-33fd9b/sql-studio/raw_data/clients");
    });
  });

  it("updates and archives project resources", async () => {
    const persistence = createMemoryPlatformPersistence();
    const persistedOperations: PlatformPersistenceWriteOperation[] = [];
    const writeBatch = persistence.writeBatch.bind(persistence);
    persistence.writeBatch = async (batch) => {
      persistedOperations.push(...batch);
      await writeBatch(batch);
    };
    await withProjectService(async (service) => {
      const project = (await service.createProject({
        name: "Resource Actions",
        actor: "operator-1",
        members: [
          { principalId: "operator-1", role: "member" },
          { principalId: "operator-2", role: "member" },
          { principalId: "operator-3", role: "member" }
        ]
      })).project;
      assert.ok(project);
      const created = await service.createResource(project.projectId, {
        name: "Action Folder",
        resourceType: "folder",
        actor: "operator-1"
      });

      const renamed = await service.updateResource(project.projectId, created.resource.resourceId, {
        name: "Renamed Folder",
        kind: "repository",
        resourceType: CODE_REPOSITORY_RESOURCE_TYPE,
        status: "active",
        actor: "operator-2"
      });
      assert.equal(renamed.resource.name, "Renamed Folder");
      assert.equal(renamed.resource.kind, "repository");
      assert.equal(renamed.resource.resourceType, CODE_REPOSITORY_RESOURCE_TYPE);
      assert.equal(renamed.resource.status, "active");
      assert.equal(renamed.resource.updatedBy, "operator-2");
      const renameOperation = persistedOperations.find((operation) =>
        operation.kind === "project-resource.upsert"
        && operation.resource.resourceId === created.resource.resourceId
        && operation.resource.name === "Renamed Folder"
      );
      assert.equal(
        renameOperation?.kind === "project-resource.upsert"
          ? renameOperation.expectedUpdatedAt
          : undefined,
        created.resource.updatedAt
      );
      await assert.rejects(
        () => service.updateResource(project.projectId, created.resource.resourceId, {
          actor: "operator-2",
          expectedUpdatedAt: "1970-01-01T00:00:00.000Z",
          name: "Stale rename"
        }),
        (error: unknown) => error instanceof PlatformProjectError
          && error.status === 409
          && /changed since it was loaded/.test(error.message)
      );

      let listed = await service.listResources(project.projectId, { actor: "operator-1" });
      assert.deepEqual(listed.items, [renamed.resource]);

      const archived = await service.archiveResource(project.projectId, created.resource.resourceId, {
        actor: "operator-3"
      });
      assert.equal(archived.resource.status, "archived");
      assert.equal(archived.resource.updatedBy, "operator-3");

      listed = await service.listResources(project.projectId, { actor: "operator-1" });
      assert.deepEqual(listed.items, []);
      const archivedListed = await service.listResources(project.projectId, { status: "archived", actor: "operator-1" });
      assert.deepEqual(archivedListed.items, [archived.resource]);

      const deleted = await service.deleteResource!(project.projectId, created.resource.resourceId, {
        actor: "operator-3"
      });
      assert.equal(deleted.resource.resourceId, archived.resource.resourceId);
      assert.equal(deleted.resource.status, "deleted");
      assert.equal(deleted.resource.updatedBy, "operator-3");
      assert.equal(deleted.resource.metadata?.deleted, true);
      listed = await service.listResources(project.projectId, { status: "archived", actor: "operator-1" });
      assert.deepEqual(listed.items, []);
    }, persistence);
  });

  it("creates governed cross-project file references from the canonical source resource", async () => {
    await withProjectService(async (service) => {
      const sourceProject = (await service.createProject({
        name: "Reference Source",
        actor: "source-owner",
        members: [{ principalId: "reference-editor", role: "viewer" }]
      })).project;
      const destinationProject = (await service.createProject({
        name: "Reference Destination",
        actor: "destination-owner",
        members: [{ principalId: "reference-editor", role: "member" }]
      })).project;
      assert.ok(sourceProject);
      assert.ok(destinationProject);
      const source = (await service.createResource(sourceProject.projectId, {
        name: "Canonical upstream dataset",
        kind: "file",
        resourceType: "upload-files",
        status: "active",
        icon: "database",
        section: "datasetPreview",
        tags: ["governed"],
        actor: "source-owner"
      })).resource;

      const reference = (await service.createResource(destinationProject.projectId, {
        name: "Client supplied name is ignored",
        kind: "link",
        resourceType: "web-link",
        placement: "reference",
        reference: {
          kind: "file",
          projectId: sourceProject.projectId,
          resourceId: source.resourceId
        },
        actor: "reference-editor"
      })).resource;

      assert.match(reference.resourceId, /^project-file-reference-[a-f0-9]{32}$/);
      assert.equal(reference.name, source.name);
      assert.equal(reference.kind, source.kind);
      assert.equal(reference.resourceType, source.resourceType);
      assert.equal(reference.icon, source.icon);
      assert.equal(reference.section, source.section);
      assert.deepEqual(reference.tags, source.tags);
      assert.equal(reference.status, "active");
      assert.deepEqual(reference.reference, {
        kind: "file",
        projectId: sourceProject.projectId,
        resourceId: source.resourceId
      });

      await assert.rejects(
        () => service.createResource(destinationProject.projectId, {
          name: source.name,
          placement: "reference",
          reference: {
            kind: "file",
            projectId: sourceProject.projectId,
            resourceId: source.resourceId
          },
          actor: "reference-editor"
        }),
        (error) => error instanceof PlatformProjectError && error.status === 409
      );
      await assert.rejects(
        () => service.createResource(destinationProject.projectId, {
          name: "Manual external reference",
          placement: "reference",
          reference: { kind: "external", url: "https://example.test/package" },
          actor: "reference-editor"
        }),
        (error) => error instanceof PlatformProjectError && error.status === 403
      );
    });
  });

  it("archives data connection sync configurations when archiving their source resource", async () => {
    await withProjectService(async (service) => {
      const project = (await service.createProject({
        name: "Data Connection Resource Cascade",
        actor: "operator-1",
        members: [
          { principalId: "operator-1", role: "member" },
          { principalId: "operator-2", role: "member" }
        ]
      })).project;
      assert.ok(project);
      const source = await service.createResource(project.projectId, {
        resourceId: "data-connection-codebeamer-rest-tracker:3253",
        name: "PTC Codebeamer",
        kind: "link",
        resourceType: "data-connection-source",
        sourceUrl: "https://codebeamer.example.test/cb/tracker/3253",
        status: "active",
        actor: "operator-1"
      });
      const syncConfiguration = await service.createResource(project.projectId, {
        resourceId: "data-connection-sync-config:codebeamer",
        name: "Codebeamer sync configuration",
        kind: "file",
        resourceType: "data-connection-sync-configuration",
        status: "active",
        actor: "operator-1",
        metadata: {
          kind: "data_connection_sync_configuration",
          configuration: {
            sourceId: source.resource.resourceId,
            syncId: `${source.resource.resourceId}:sync-codebeamer-tracker-items`
          }
        }
      });

      const archived = await service.archiveResource(project.projectId, source.resource.resourceId, {
        actor: "operator-2"
      });
      assert.equal(archived.resource.status, "archived");

      const listed = await service.listResources(project.projectId, { actor: "operator-1" });
      assert.deepEqual(listed.items, []);
      const archivedListed = await service.listResources(project.projectId, { status: "archived", actor: "operator-1" });
      assert.deepEqual(
        archivedListed.items.map((resource) => resource.resourceId).sort(),
        [source.resource.resourceId, syncConfiguration.resource.resourceId].sort()
      );

      const deletedSource = await service.createResource(project.projectId, {
        resourceId: "data-connection-postgresql-delete-retention",
        name: "PostgreSQL delete retention",
        kind: "link",
        resourceType: "data-connection-source",
        sourceUrl: "http://foundry.local/foundry/?section=dataConnection&sourceTypeId=postgresql",
        status: "active",
        actor: "operator-1"
      });
      const deletedSourceSync = await service.createResource(project.projectId, {
        resourceId: "data-connection-sync-config:postgresql-delete-retention",
        name: "PostgreSQL delete retention sync",
        kind: "file",
        resourceType: "data-connection-sync-configuration",
        status: "active",
        actor: "operator-1",
        metadata: {
          kind: "data_connection_sync_configuration",
          configuration: {
            sourceId: deletedSource.resource.resourceId,
            syncId: `${deletedSource.resource.resourceId}:sync-postgresql-tables`
          }
        }
      });
      await service.deleteResource!(project.projectId, deletedSource.resource.resourceId, { actor: "operator-2" });
      const archivedAfterDelete = await service.listResources(project.projectId, { status: "archived", actor: "operator-1" });
      assert.equal(archivedAfterDelete.items.some((resource) => resource.resourceId === deletedSource.resource.resourceId), false);
      assert.equal(archivedAfterDelete.items.some((resource) => resource.resourceId === deletedSourceSync.resource.resourceId), true);
    });
  });

  it("rejects invalid project and resource inputs", async () => {
    await withProjectService(async (service) => {
      await assert.rejects(
        () => service.createProject({ name: " " }),
        projectError("project name is required")
      );
      await assert.rejects(
        () => service.getProject("../bad"),
        projectError("invalid project id")
      );
      await assert.rejects(
        () => service.listResources("bad/slash"),
        projectError("invalid project id")
      );

      const project = (await service.createProject({ name: "Inputs", actor: "input-owner" })).project;
      assert.ok(project);
      await assert.rejects(
        () => service.createResource(project.projectId, { name: " ", actor: "input-owner" }),
        projectError("resource name is required")
      );
      await assert.rejects(
        () => service.createResource("bad/slash", { name: "Resource", actor: "input-owner" }),
        projectError("invalid project id")
      );
      await assert.rejects(
        () => service.updateResource(project.projectId, "missing-resource", { name: "Missing", actor: "input-owner" }),
        projectError("resource not found", 404)
      );
      const resource = await service.createResource(project.projectId, { name: "Valid Resource", actor: "input-owner" });
      await assert.rejects(
        () => service.updateResource(project.projectId, resource.resource.resourceId, { name: " ", actor: "input-owner" }),
        projectError("resource name is required")
      );
      await assert.rejects(
        () => service.updateResource(project.projectId, resource.resource.resourceId, { status: "unknown", actor: "input-owner" }),
        projectError("invalid resource status")
      );
    });
  });

  it("enforces the structured Notepad resource metadata contract", async () => {
    await withProjectService(async (service) => {
      const project = (await service.createProject({ name: "Notepad Contract", actor: "input-owner" })).project;
      assert.ok(project);

      await assert.rejects(
        () => service.createResource(project.projectId, {
          name: "Legacy Notepad",
          resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE,
          actor: "input-owner",
          metadata: { body: "# Legacy body" }
        }),
        projectError("runtime-notepad legacy metadata fields are not supported")
      );

      const created = await service.createResource(project.projectId, {
        name: "Structured Notepad",
        resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE,
        actor: "input-owner",
        metadata: {
          title: "Structured Notepad",
          content: notepadContentEnvelope("Structured body")
        }
      });
      assert.equal(created.resource.metadata?.body, undefined);

      await assert.rejects(
        () => service.updateResource(project.projectId, created.resource.resourceId, {
          actor: "input-owner",
          metadata: {
            ...created.resource.metadata,
            body: "old update path"
          }
        }),
        projectError("runtime-notepad legacy metadata fields are not supported")
      );
    });
  });

  it("forbids viewer and non-member project resource writes", async () => {
    await withProjectService(async (service) => {
      const project = (await service.createProject({
        name: "Permissioned Project",
        actor: "owner-1",
        members: [
          { principalId: "member-1", role: "member" },
          { principalId: "viewer-1", role: "viewer" }
        ]
      })).project;
      assert.ok(project);

      const created = await service.createResource(project.projectId, {
        name: "Member Resource",
        actor: "member-1"
      });
      assert.equal(created.resource.createdBy, "member-1");

      await assert.rejects(
        () => service.createResource(project.projectId, {
          name: "Viewer Resource",
          actor: "viewer-1"
        }),
        projectError("project resource create is forbidden", 403)
      );
      await assert.rejects(
        () => service.updateResource(project.projectId, created.resource.resourceId, {
          name: "Viewer Rename",
          actor: "viewer-1"
        }),
        projectError("project resource update is forbidden", 403)
      );
      await assert.rejects(
        () => service.archiveResource(project.projectId, created.resource.resourceId, {
          actor: "outside-user"
        }),
        projectError("project resource archive is forbidden", 403)
      );
      await assert.rejects(
        () => service.deleteResource!(project.projectId, created.resource.resourceId, {
          actor: "outside-user"
        }),
        projectError("project resource delete is forbidden", 403)
      );
    });
  });
});

async function withProjectService(
  run: (service: PlatformProjectService, appRoot: string) => Promise<void>,
  persistence: PlatformPersistenceService = createMemoryPlatformPersistence()
): Promise<void> {
  const appRoot = await mkdtemp(join(tmpdir(), "platform-projects-"));
  try {
    await run(createPlatformProjectService(appRoot, {}, persistence), appRoot);
  } finally {
    await rm(appRoot, { recursive: true, force: true });
  }
}

function projectError(message: string, status = 400): (error: unknown) => boolean {
  return (error: unknown) => {
    assert.ok(error instanceof PlatformProjectError);
    assert.equal(error.message, message);
    assert.equal(error.status, status);
    return true;
  };
}

function notepadContentEnvelope(text: string): ReturnType<typeof createEmptyNotepadDocumentContent> {
  const content = createEmptyNotepadDocumentContent();
  content.document.content = [{
    type: "paragraph",
    attrs: { nodeId: "paragraph-1" },
    content: [{ type: "text", text }]
  }];
  return content;
}

async function collectProjectFileStream(stream: AsyncIterable<Buffer>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function makePersistedProject(overrides: Partial<PlatformProjectRecord> = {}): PlatformProjectRecord {
  return {
    projectId: "project-1",
    name: "Project",
    portfolio: "General",
    role: "owner",
    status: "active",
    icon: "folder-open",
    createdAt: "2026-05-22T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-05-22T00:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    members: [],
    ...overrides
  };
}

function makePersistedResource(overrides: Partial<PlatformProjectResourceRecord> = {}): PlatformProjectResourceRecord {
  return {
    resourceId: "resource-1",
    projectId: "project-1",
    name: "Resource",
    kind: "file",
    resourceType: "file",
    status: "active",
    icon: "document",
    createdAt: "2026-05-22T00:00:00.000Z",
    createdBy: "tester",
    updatedAt: "2026-05-22T00:00:00.000Z",
    updatedBy: "tester",
    tags: [],
    ...overrides
  };
}

type TestProjectResourceListQuery = {
  projectId: string;
  status?: string | null;
  placement?: string | null;
  referenceKind?: string | null;
  limit?: number;
  cursor?: string | null;
};

type TestProjectListQuery = {
  status?: string | null;
  limit?: number;
  cursor?: string | null;
};

function fakeProjectPersistence(
  resources: PlatformProjectResourceRecord[],
  queries: TestProjectResourceListQuery[]
): PlatformPersistenceService {
  return {
    projectResources: {
      getProject: async (_namespace, projectId) => makePersistedProject({ projectId }),
      listProjects: async () => [],
      getResource: async (_namespace, projectId, resourceId) =>
        resources.find((resource) => resource.projectId === projectId && resource.resourceId === resourceId) ?? null,
      listResources: async (_namespace, projectId, filters: PlatformProjectResourceListFilters = {}) => {
        const cursor = filters.cursor ? decodeProjectResourceCursor(filters.cursor) : undefined;
        queries.push({
          projectId,
          status: filters.status,
          limit: filters.limit,
          ...(filters.cursor ? { cursor: filters.cursor } : {}),
          ...(filters.placement ? { placement: filters.placement } : {}),
          ...(filters.referenceKind ? { referenceKind: filters.referenceKind } : {})
        });
        return resources
          .filter((resource) => resource.projectId === projectId)
          .filter((resource) => !filters.status || resource.status === filters.status)
          .filter((resource) => !filters.resourceType || resource.resourceType === filters.resourceType)
          .filter((resource) => !filters.placement || (resource.placement ?? "files") === filters.placement)
          .filter((resource) => !filters.referenceKind || resource.reference?.kind === filters.referenceKind)
          .filter((resource) => !cursor || projectResourceIsAfterCursor(resource, cursor))
          .sort(compareTestProjectResourceCursor)
          .slice(0, filters.limit ?? 500);
      }
    },
    status: () => ({ enabled: true, backend: "postgres", state: "ready" }),
    ready: async () => undefined,
    ping: async () => ({ ok: true, status: { enabled: true, backend: "postgres", state: "ready" } }),
    summary: async () => ({
      ok: true,
      generatedAt: "2026-05-24T00:00:00.000Z",
      status: { enabled: true, backend: "postgres", state: "ready" },
      totals: {
        records: 0,
        values: 0,
        events: 0,
        schemaBaselineModules: 0,
        assetGraphSnapshots: 0,
        assetGraphNodes: 0,
        assetGraphEdges: 0,
        workflowLineageRelationshipRows: 0,
        workflowLineageRemovedEdgeRows: 0,
        ontologyDefinitions: 0,
        projectResources: 0,
        logicDrafts: 0,
        projectResourceFiles: 0,
        projectResourceFileBytes: 0
      },
      records: [],
      values: [],
      events: [],
      assetGraphs: [],
      workflowLineage: [],
      ontologyDefinitions: [],
      projectResources: [],
      logicDrafts: [],
      projectResourceFiles: [],
      schemaBaseline: []
    }),
    getRecord: async <T>(key: PlatformPersistenceRecordKey): Promise<PlatformPersistenceRecord<T> | null> => {
      throw new Error(`record persistence is removed: ${key.recordType}`);
    },
    listRecords: async <T>(query: PlatformPersistenceRecordQuery) => {
      throw new Error(`record persistence is removed: ${query.recordType}`);
    },
    upsertRecord: async () => {
      throw new Error("record persistence is removed");
    },
    getValue: async () => null,
    setValue: async () => undefined,
    appendEvent: async () => undefined,
    writeBatch: async () => undefined
  };
}

function compareTestProjectResourceCursor(
  left: PlatformProjectResourceRecord,
  right: PlatformProjectResourceRecord | PlatformProjectResourceCursor
): number {
  return right.updatedAt.localeCompare(left.updatedAt) || right.resourceId.localeCompare(left.resourceId);
}

function compareTestProjectCursor(
  left: PlatformProjectRecord,
  right: PlatformProjectRecord
): number {
  return right.updatedAt.localeCompare(left.updatedAt) || right.projectId.localeCompare(left.projectId);
}

function fakeProjectPersistenceWithResourceFiles(): {
  operations: PlatformPersistenceWriteOperation[];
  persistence: PlatformPersistenceService;
} {
  const projects = new Map<string, PlatformProjectRecord>();
  const resources = new Map<string, PlatformProjectResourceRecord>();
  const files = new Map<string, PlatformProjectResourceFileBlob[]>();
  const transactions = new Map<string, PlatformProjectResourceFileTransactionRecord[]>();
  const ledgerTransactions: PlatformPersistenceTransaction[] = [];
  const transactionViews = new Map<string, PlatformProjectResourceFileBlob[]>();
  const branches = new Map<string, PlatformProjectResourceFileBranchRecord[]>();
  const operations: PlatformPersistenceWriteOperation[] = [];
  const records = new Map<string, PlatformPersistenceRecord>();
  const projectKey = (projectId: string): string => projectId;
  const resourceKey = (projectId: string, resourceId: string): string => `${projectId}:${resourceId}`;
  const fileKey = (namespace: string, projectId: string, resourceId: string): string => `${namespace}:${projectId}:${resourceId}`;
  const recordKey = (record: PlatformPersistenceRecordKey): string =>
    [
      record.namespace,
      record.area,
      record.organizationId ?? "",
      record.spaceId ?? "",
      record.recordType,
      record.recordId
    ].join("\u0000");
  const transactionViewKey = (key: string, transactionId: string): string => `${key}:${transactionId}`;
  const payloadPathValue = (payload: unknown, path: string[]): unknown => {
    let current = payload;
    for (const segment of path) {
      if (!current || typeof current !== "object" || !(segment in current)) return undefined;
      current = (current as Record<string, unknown>)[segment];
    }
    return current;
  };
  const recordMatchesQuery = <T>(record: PlatformPersistenceRecord<T>, query: PlatformPersistenceRecordQuery): boolean => {
    if (record.namespace !== query.namespace) return false;
    if (record.area !== query.area) return false;
    if (record.recordType !== query.recordType) return false;
    if (query.organizationId && record.organizationId !== query.organizationId) return false;
    if (query.spaceId && record.spaceId !== query.spaceId) return false;
    return (query.payloadTextFilters ?? []).every((filter) =>
      payloadPathValue(record.payload, filter.path) === filter.equals
    );
  };
  const transactionMatchesQuery = <T>(
    transaction: PlatformPersistenceTransaction<T>,
    query: PlatformPersistenceTransactionQuery
  ): boolean =>
    transaction.namespace === query.namespace &&
    transaction.area === query.area &&
    transaction.stream === query.stream &&
    (!query.organizationId || transaction.organizationId === query.organizationId) &&
    (!query.spaceId || transaction.spaceId === query.spaceId) &&
    (!query.transactionId || transaction.transactionId === query.transactionId) &&
    (transaction.transactionSeq ?? 0) > (query.afterSeq ?? 0);
  const rememberTransaction = (
    key: string,
    input: {
      createdBy: string;
      fileCount: number;
      projectId: string;
      resourceId: string;
      transactionId: string;
      transactionType: "SNAPSHOT" | "APPEND" | "DELETE";
      committedAt: string;
    },
    view: PlatformProjectResourceFileBlob[]
  ): void => {
    const transaction: PlatformProjectResourceFileTransactionRecord = {
      projectId: input.projectId,
      resourceId: input.resourceId,
      transactionId: input.transactionId,
      transactionType: input.transactionType,
      status: "committed",
      committedAt: input.committedAt,
      createdAt: input.committedAt,
      createdBy: input.createdBy,
      fileCount: input.fileCount
    };
    transactions.set(key, [...(transactions.get(key) ?? []).filter((item) => item.transactionId !== input.transactionId), transaction]);
    transactionViews.set(transactionViewKey(key, input.transactionId), view);
    upsertBranch(key, {
      projectId: input.projectId,
      resourceId: input.resourceId,
      branchName: "master",
      transactionId: input.transactionId,
      transactionCommittedAt: input.committedAt,
      createdAt: input.committedAt,
      createdBy: input.createdBy
    });
  };
  const upsertBranch = (
    key: string,
    input: {
      projectId: string;
      resourceId: string;
      branchName: string;
      transactionId?: string;
      transactionCommittedAt?: string;
      parentBranchName?: string;
      createdAt: string;
      createdBy: string;
    }
  ): PlatformProjectResourceFileBranchRecord => {
    const existingBranches = branches.get(key) ?? [];
    const existing = existingBranches.find((branch) => branch.branchName === input.branchName);
    const branch: PlatformProjectResourceFileBranchRecord = {
      projectId: input.projectId,
      resourceId: input.resourceId,
      branchName: input.branchName,
      ...(input.transactionId ? { transactionId: input.transactionId } : {}),
      ...(input.transactionCommittedAt ? { transactionCommittedAt: input.transactionCommittedAt } : {}),
      ...(existing?.parentBranchName || input.parentBranchName ? { parentBranchName: existing?.parentBranchName ?? input.parentBranchName } : {}),
      createdAt: existing?.createdAt ?? input.createdAt,
      createdBy: existing?.createdBy ?? input.createdBy,
      updatedAt: input.createdAt,
      updatedBy: input.createdBy
    };
    branches.set(key, [
      ...existingBranches.filter((item) => item.branchName !== input.branchName),
      branch
    ]);
    return branch;
  };

  const persistence: PlatformPersistenceService = {
    projectResources: {
      getProject: async (_namespace, projectId): Promise<PlatformProjectRecord | null> =>
        projects.get(projectKey(projectId)) ?? makePersistedProject({ projectId }),
      listProjects: async (): Promise<PlatformProjectRecord[]> => [...projects.values()],
      getResource: async (_namespace, projectId, resourceId): Promise<PlatformProjectResourceRecord | null> =>
        resources.get(resourceKey(projectId, resourceId)) ?? null,
      listResources: async (_namespace, projectId, filters = {}): Promise<PlatformProjectResourceRecord[]> =>
        [...resources.values()]
          .filter((resource) => resource.projectId === projectId)
          .filter((resource) => !filters.status || resource.status === filters.status)
          .filter((resource) => !filters.resourceType || resource.resourceType === filters.resourceType)
          .slice(0, filters.limit ?? 500)
    },
    projectResourceFiles: {
      listFiles: async (
        namespace: string,
        projectId: string,
        resourceId: string,
        options: PlatformProjectResourceFileListOptions = {}
      ): Promise<PlatformProjectResourceFileListPage> => {
        const limit = boundedProjectResourceFileListLimit(options.limit);
        const cursor = options.cursor ? decodeProjectResourceFileCursor(options.cursor) : undefined;
        const key = fileKey(namespace, projectId, resourceId);
        const branchNames = options.branchName
          ? projectResourceFileBranchResolutionChain(options.branchName, options.fallbackBranchNames ?? [])
          : [];
        const branch = branchNames
          .map((branchName) => (branches.get(key) ?? []).find((item) => item.branchName === branchName && item.transactionId))
          .find((item): item is PlatformProjectResourceFileBranchRecord => Boolean(item));
        const branchTransactionId = branch?.transactionId;
        const rows = ((options.endTransactionId
          ? transactionViews.get(transactionViewKey(key, options.endTransactionId))
          : branchTransactionId
            ? transactionViews.get(transactionViewKey(key, branchTransactionId))
            : files.get(key)) ?? [])
          .map(testResourceFileMetadata)
          .sort(compareTestResourceFileMetadata);
        const filtered = cursor
          ? rows.filter((file) => compareTestResourceFileCursor(file, cursor) > 0)
          : rows;
        const pageRows = filtered.slice(0, limit + 1);
        const pageFiles = pageRows.slice(0, limit);
        const lastFile = pageFiles[pageFiles.length - 1];
        const hasMore = pageRows.length > limit;
        return {
          files: pageFiles,
          total: pageFiles.length + (hasMore ? 1 : 0),
          totalMode: "lower_bound",
          limit,
          ...(branchNames[0] ? { branchName: branchNames[0] } : {}),
          ...(branchNames.length > 1 ? { fallbackBranchNames: branchNames.slice(1) } : {}),
          ...(branch?.branchName ? { resolvedBranchName: branch.branchName } : {}),
          ...(hasMore && lastFile ? { nextCursor: encodeProjectResourceFileCursor(lastFile) } : {})
        };
      },
      listTransactions: async (
        namespace: string,
        projectId: string,
        resourceId: string,
        options: PlatformProjectResourceFileTransactionListOptions = {}
      ): Promise<PlatformProjectResourceFileTransactionListPage> => {
        const limit = boundedProjectResourceFileListLimit(options.limit);
        const cursor = options.cursor ? decodeProjectResourceFileTransactionCursor(options.cursor) : undefined;
        const rows = (transactions.get(fileKey(namespace, projectId, resourceId)) ?? [])
          .slice()
          .sort(compareTestResourceFileTransaction);
        const filtered = cursor
          ? rows.filter((transaction) => compareTestResourceFileTransactionCursor(transaction, cursor) > 0)
          : rows;
        const pageRows = filtered.slice(0, limit + 1);
        const pageTransactions = pageRows.slice(0, limit);
        const lastTransaction = pageTransactions[pageTransactions.length - 1];
        const hasMore = pageRows.length > limit;
        return {
          transactions: pageTransactions,
          total: pageTransactions.length + (hasMore ? 1 : 0),
          totalMode: "lower_bound",
          limit,
          ...(hasMore && lastTransaction ? { nextCursor: encodeProjectResourceFileTransactionCursor(lastTransaction) } : {})
        };
      },
      listBranches: async (
        namespace: string,
        projectId: string,
        resourceId: string,
        options: PlatformProjectResourceFileBranchListOptions = {}
      ): Promise<PlatformProjectResourceFileBranchListPage> => {
        const limit = boundedProjectResourceFileListLimit(options.limit);
        const cursor = options.cursor ? decodeProjectResourceFileBranchCursor(options.cursor) : undefined;
        const rows = (branches.get(fileKey(namespace, projectId, resourceId)) ?? [])
          .slice()
          .sort(compareTestResourceFileBranch);
        const filtered = cursor
          ? rows.filter((branch) => branch.branchName > cursor.branchName)
          : rows;
        const pageRows = filtered.slice(0, limit + 1);
        const pageBranches = pageRows.slice(0, limit);
        const lastBranch = pageBranches[pageBranches.length - 1];
        const hasMore = pageRows.length > limit;
        return {
          branches: pageBranches,
          total: pageBranches.length + (hasMore ? 1 : 0),
          totalMode: "lower_bound",
          limit,
          ...(hasMore && lastBranch ? { nextCursor: encodeProjectResourceFileBranchCursor(lastBranch) } : {})
        };
      },
      createBranch: async (
        namespace: string,
        projectId: string,
        resourceId: string,
        options: PlatformProjectResourceFileBranchCreateOptions
      ): Promise<PlatformProjectResourceFileBranchRecord | null> => {
        const branchName = normalizeProjectResourceFileBranchName(options.branchName);
        const parentBranchName = options.parentBranchName ? normalizeProjectResourceFileBranchName(options.parentBranchName) : undefined;
        const key = fileKey(namespace, projectId, resourceId);
        const transaction = options.transactionId
          ? (transactions.get(key) ?? []).find((item) => item.transactionId === options.transactionId)
          : undefined;
        if (options.transactionId && !transaction) return null;
        const parentBranch = !options.transactionId && parentBranchName
          ? (branches.get(key) ?? []).find((item) => item.branchName === parentBranchName && item.transactionId)
          : undefined;
        if (!options.transactionId && parentBranchName && !parentBranch) return null;
        return upsertBranch(key, {
          projectId,
          resourceId,
          branchName,
          ...(options.transactionId ? { transactionId: options.transactionId } : parentBranch?.transactionId ? { transactionId: parentBranch.transactionId } : {}),
          ...(transaction?.committedAt ? { transactionCommittedAt: transaction.committedAt } : parentBranch?.transactionCommittedAt ? { transactionCommittedAt: parentBranch.transactionCommittedAt } : {}),
          ...(parentBranchName ? { parentBranchName } : {}),
          createdAt: options.createdAt ?? "2026-05-24T00:00:00.000Z",
          createdBy: options.createdBy
        });
      },
      getFileMetadata: async (
        namespace: string,
        projectId: string,
        resourceId: string,
        fileId: string
      ): Promise<PlatformProjectResourceFileMetadata | null> => {
        const file = (files.get(fileKey(namespace, projectId, resourceId)) ?? [])
          .find((item) => item.fileId === fileId);
        return file ? testResourceFileMetadata(file) : null;
      },
      getFileStorageReference: async (
        namespace: string,
        projectId: string,
        resourceId: string,
        fileId: string
      ): Promise<PlatformProjectResourceFileStorageManifest | null> => {
        const file = (files.get(fileKey(namespace, projectId, resourceId)) ?? [])
          .find((item) => item.fileId === fileId);
        return file
          ? {
              ...testResourceFileMetadata(file),
              storage: file.storage ?? { kind: "postgres-bytea" }
            }
          : null;
      },
      readFile: async (
        namespace: string,
        projectId: string,
        resourceId: string,
        fileId: string
      ): Promise<PlatformProjectResourceFileBlob | null> => {
        return (files.get(fileKey(namespace, projectId, resourceId)) ?? []).find((file) => file.fileId === fileId) ?? null;
      }
    },
    status: () => ({ enabled: true, backend: "postgres", state: "ready" }),
    ready: async () => undefined,
    ping: async () => ({ ok: true, status: { enabled: true, backend: "postgres", state: "ready" } }),
    summary: async (): Promise<PlatformPersistenceSummaryResponse> => ({
      ok: true,
      generatedAt: "2026-05-24T00:00:00.000Z",
      status: { enabled: true, backend: "postgres", state: "ready" },
      totals: {
        records: projects.size + resources.size,
        values: 0,
        events: 0,
        schemaBaselineModules: 0,
        assetGraphSnapshots: 0,
        assetGraphNodes: 0,
        assetGraphEdges: 0,
        workflowLineageRelationshipRows: 0,
        workflowLineageRemovedEdgeRows: 0,
        ontologyDefinitions: 0,
        projectResources: resources.size,
        logicDrafts: 0,
        projectResourceFiles: Array.from(files.values()).reduce((total, rows) => total + rows.length, 0),
        projectResourceFileBytes: Array.from(files.values()).reduce((total, rows) => (
          total + rows.reduce((sum, file) => sum + file.sizeBytes, 0)
        ), 0)
      },
      records: [],
      values: [],
      events: [],
      assetGraphs: [],
      workflowLineage: [],
      ontologyDefinitions: [],
      projectResources: [],
      logicDrafts: [],
      projectResourceFiles: [],
      schemaBaseline: []
    }),
    getRecord: async <T>(key: PlatformPersistenceRecordKey): Promise<PlatformPersistenceRecord<T> | null> =>
      (records.get(recordKey(key)) as PlatformPersistenceRecord<T> | undefined) ?? null,
    listRecords: async <T>(query: PlatformPersistenceRecordQuery): Promise<PlatformPersistenceRecord<T>[]> => {
      return [...records.values()]
        .filter((record) => recordMatchesQuery(record, query))
        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || right.recordId.localeCompare(left.recordId))
        .slice(0, query.limit ?? 500) as PlatformPersistenceRecord<T>[];
    },
    upsertRecord: async <T>(record: PlatformPersistenceRecord<T>): Promise<void> => {
      records.set(recordKey(record), record as PlatformPersistenceRecord);
    },
    getValue: async <T>(_key: PlatformPersistenceValueKey): Promise<T | null> => null,
    setValue: async <T>(_key: PlatformPersistenceValueKey, _payload: T): Promise<void> => undefined,
    appendEvent: async (_event: PlatformPersistenceEvent): Promise<void> => undefined,
    appendTransaction: async <T>(transaction: PlatformPersistenceTransaction<T>): Promise<PlatformPersistenceTransaction<T>> => {
      const existing = ledgerTransactions.find((item) =>
        item.namespace === transaction.namespace &&
        item.area === transaction.area &&
        item.stream === transaction.stream &&
        item.transactionId === transaction.transactionId &&
        item.organizationId === transaction.organizationId &&
        item.spaceId === transaction.spaceId
      ) as PlatformPersistenceTransaction<T> | undefined;
      if (existing) return existing;
      const saved = {
        ...transaction,
        transactionSeq: ledgerTransactions.length + 1
      };
      ledgerTransactions.push(saved as PlatformPersistenceTransaction);
      return saved;
    },
    listTransactions: async <T>(query: PlatformPersistenceTransactionQuery): Promise<PlatformPersistenceTransaction<T>[]> =>
      ledgerTransactions
        .filter((transaction) => transactionMatchesQuery(transaction, query))
        .sort((left, right) => (left.transactionSeq ?? 0) - (right.transactionSeq ?? 0))
        .slice(0, query.limit ?? 100) as PlatformPersistenceTransaction<T>[],
    writeBatch: async (batch: PlatformPersistenceWriteOperation[]): Promise<void> => {
      operations.push(...batch);
      for (const operation of batch) {
        if (operation.kind === "record.upsert") {
          records.set(recordKey(operation.record), operation.record as PlatformPersistenceRecord);
        }
        if (operation.kind === "transaction.append") {
          await persistence.appendTransaction?.(operation.transaction);
        }
        if (operation.kind === "project.upsert") {
          projects.set(projectKey(operation.project.projectId), operation.project);
        }
        if (operation.kind === "project-resource.upsert") {
          resources.set(resourceKey(operation.resource.projectId, operation.resource.resourceId), operation.resource);
        }
        if (operation.kind === "project-resource-files.replace") {
          const key = fileKey(operation.namespace, operation.projectId, operation.resourceId);
          files.set(key, operation.files);
          rememberTransaction(key, {
            projectId: operation.projectId,
            resourceId: operation.resourceId,
            transactionId: operation.transactionId ?? `test-snapshot-${operations.length}`,
            transactionType: "SNAPSHOT",
            committedAt: operation.committedAt ?? operation.files[0]?.createdAt ?? "2026-05-24T00:00:00.000Z",
            createdBy: operation.files[0]?.createdBy ?? "tester",
            fileCount: operation.files.length
          }, operation.files);
        }
        if (operation.kind === "project-resource-files.append") {
          const key = fileKey(operation.namespace, operation.projectId, operation.resourceId);
          const existing = files.get(key) ?? [];
          const next = new Map(existing.map((file) => [file.fileId, file]));
          for (const file of operation.files) next.set(file.fileId, file);
          const view = [...next.values()];
          files.set(key, view);
          rememberTransaction(key, {
            projectId: operation.projectId,
            resourceId: operation.resourceId,
            transactionId: operation.transactionId ?? `test-append-${operations.length}`,
            transactionType: "APPEND",
            committedAt: operation.committedAt ?? operation.files[0]?.createdAt ?? "2026-05-24T00:00:00.000Z",
            createdBy: operation.files[0]?.createdBy ?? "tester",
            fileCount: operation.files.length
          }, view);
        }
        if (operation.kind === "project-resource-files.compact") {
          const key = fileKey(operation.namespace, operation.projectId, operation.resourceId);
          const view = files.get(key) ?? [];
          const transactionId = operation.transactionId ?? `test-compact-${operations.length}`;
          rememberTransaction(key, {
            projectId: operation.projectId,
            resourceId: operation.resourceId,
            transactionId,
            transactionType: "SNAPSHOT",
            committedAt: operation.committedAt ?? "2026-05-24T00:00:00.000Z",
            createdBy: operation.compactedBy ?? "tester",
            fileCount: view.length
          }, view);
          transactions.set(key, (transactions.get(key) ?? []).filter((item) => item.transactionId === transactionId));
        }
        if (operation.kind === "project-resource-files.delete") {
          const key = fileKey(operation.namespace, operation.projectId, operation.resourceId);
          files.delete(key);
          rememberTransaction(key, {
            projectId: operation.projectId,
            resourceId: operation.resourceId,
            transactionId: operation.transactionId ?? `test-delete-${operations.length}`,
            transactionType: "DELETE",
            committedAt: operation.committedAt ?? "2026-05-24T00:00:00.000Z",
            createdBy: operation.deletedBy ?? "tester",
            fileCount: 0
          }, []);
        }
      }
    }
  };
  return { operations, persistence };
}

function testResourceFileMetadata(file: PlatformProjectResourceFileBlob): PlatformProjectResourceFileMetadata {
  const { content: _content, storage: _storage, ...metadata } = file;
  return metadata;
}

function compareTestResourceFileMetadata(
  left: PlatformProjectResourceFileMetadata,
  right: PlatformProjectResourceFileMetadata
): number {
  return left.createdAt.localeCompare(right.createdAt) || left.fileId.localeCompare(right.fileId);
}

function compareTestResourceFileCursor(
  file: PlatformProjectResourceFileMetadata,
  cursor: { createdAt: string; fileId: string }
): number {
  return file.createdAt.localeCompare(cursor.createdAt) || file.fileId.localeCompare(cursor.fileId);
}

function compareTestResourceFileTransaction(
  left: PlatformProjectResourceFileTransactionRecord,
  right: PlatformProjectResourceFileTransactionRecord
): number {
  return right.committedAt.localeCompare(left.committedAt) || right.transactionId.localeCompare(left.transactionId);
}

function compareTestResourceFileTransactionCursor(
  transaction: PlatformProjectResourceFileTransactionRecord,
  cursor: { committedAt: string; transactionId: string }
): number {
  return cursor.committedAt.localeCompare(transaction.committedAt) || cursor.transactionId.localeCompare(transaction.transactionId);
}

function compareTestResourceFileBranch(
  left: PlatformProjectResourceFileBranchRecord,
  right: PlatformProjectResourceFileBranchRecord
): number {
  return left.branchName.localeCompare(right.branchName);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

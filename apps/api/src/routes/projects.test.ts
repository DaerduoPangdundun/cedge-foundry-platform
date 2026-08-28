import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  CODE_REPOSITORY_RESOURCE_TYPE,
  createEmptyNotepadDocumentContent,
  MAP_TEMPLATE_RESOURCE_TYPE,
  MODEL_RESOURCE_TYPE,
  MODEL_TRAINING_JOB_RESOURCE_TYPE,
  NOTEPAD_DOCUMENT_CONTENT_KIND,
  NOTEPAD_DOCUMENT_CONTENT_VERSION,
  OFFICIAL_DEMO_PROJECT_ID,
  RUNTIME_NOTEPAD_RESOURCE_TYPE
} from "#shared";
import type { PlatformProjectResourceTypeDescriptor } from "#shared";
import type { LogicDraftRecord, LogicDraftUpsertRequest, LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import { createPlatformProjectService } from "../platform/projects/platform_projects.js";
import type { FoundryConfigDraftRecord } from "../platform/foundry-config/foundry_config_types.js";
import type {
  PlatformProjectPrincipalRecord,
  PlatformProjectRecord,
  PlatformProjectResourceFileRecord,
  PlatformProjectResourceListResponse,
  PlatformProjectResourceRecord,
  PlatformProjectService
} from "../platform/projects/platform_project_contract.js";
import type {
  PlatformActionService,
  PlatformFoundryConfigService,
  PlatformLogicService,
  PlatformOntologyService
} from "../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_PERMISSION_PROJECT_CREATE,
  PLATFORM_PERMISSION_PROJECT_MANAGE,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import { handleProjectRoutes } from "./projects.js";

type JsonObject = Record<string, unknown>;

const TEST_PROJECT_ROUTE_TENANT = {
  organizationId: "org-project-routes-test",
  spaceId: "space-project-routes-test"
} as const;

interface ApiResponse {
  status: number;
  body: JsonObject;
}

interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

describe("project routes", () => {
  it("handles project and resource HTTP endpoints", async () => {
    await withProjectApi(async ({ request }) => {
      let response = await request("/api/projects");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "platform_projects");
      assert.equal(response.body.total, 0);
      assert.equal((response.body.items as JsonObject[]).some((project) => project.projectId === OFFICIAL_DEMO_PROJECT_ID), false);
      assert.equal((response.body.items as JsonObject[]).some((project) => {
        const metadata = project.metadata as JsonObject | undefined;
        return metadata?.kind === "system";
      }), false);

      response = await request("/api/projects/resource-types");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "platform_project_resource_types");
      const resourceTypes = response.body.resourceTypes as JsonObject[];
      assert.ok(resourceTypes.some((resourceType) => resourceType.id === "folder" && resourceType.createMode === "folder"));
      assert.ok(resourceTypes.some((resourceType) => resourceType.id === "web-link" && resourceType.resourceKind === "link"));
      assert.ok(resourceTypes.some((resourceType) => resourceType.id === "runtime-logic" && resourceType.resourceKind === "repository"));
      assert.ok(resourceTypes.some((resourceType) =>
        resourceType.id === CODE_REPOSITORY_RESOURCE_TYPE &&
        resourceType.section === "code" &&
        resourceType.resourceKind === "repository"
      ));
      assert.ok(resourceTypes.some((resourceType) =>
        resourceType.id === "data-pipeline" &&
        resourceType.section === "pipeline" &&
        resourceType.resourceKind === "workspace" &&
        !("codeHomeCardId" in resourceType)
      ));
      assert.ok(resourceTypes.some((resourceType) =>
        resourceType.id === MODEL_TRAINING_JOB_RESOURCE_TYPE &&
        resourceType.section === "modelStudio" &&
        resourceType.resourceKind === "workspace" &&
        (resourceType.actions as JsonObject | undefined)?.create === true
      ));
      assert.ok(resourceTypes.some((resourceType) =>
        resourceType.id === MODEL_RESOURCE_TYPE &&
        resourceType.section === "modelStudio" &&
        resourceType.resourceKind === "workspace" &&
        (resourceType.actions as JsonObject | undefined)?.create === false
      ));

      response = await request("/api/projects", {
        method: "POST",
        body: {
          name: "HTTP Project",
          description: "Route contract",
          portfolio: "HTTP Contracts",
          actor: "route-test",
          members: [
            { principalId: "route-editor", role: "member" },
            { principalId: "route-deleter", role: "member" }
          ]
        }
      });
      assert.equal(response.status, 201);
      assert.equal(response.body.kind, "platform_project");
      const project = response.body.project as PlatformProjectRecord | null;
      assert.ok(project);
      assert.match(project.projectId, /^project-http-project-[a-f0-9]{8}$/);
      assert.equal(project.name, "HTTP Project");
      assert.equal(project.createdBy, "route-test");
      assert.ok(project.members.some((member) => member.principalId === "route-test" && member.role === "owner"));
      assert.ok(project.members.some((member) => member.principalId === "route-editor" && member.role === "member"));

      response = await request("/api/projects?limit=1");
      assert.equal(response.status, 200);
      assert.equal(response.body.total, 1);
      assert.deepEqual(response.body.items, [project]);
      assert.equal((response.body.page as JsonObject).nextCursor, null);

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}`);
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.project, project);

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        method: "POST",
        body: {
          name: "Requirements Link",
          kind: "link",
          resourceType: "web-link",
          sourceUrl: " https://example.test/requirements ",
          status: "active",
          actor: "route-test",
          metadata: {
            path: "/requirements",
            pinned: true,
            views: 7,
            dataConnection: { sourceId: "source-one" },
            pipelineDefinition: { graph: "x".repeat(10_000) }
          }
        }
      });
      assert.equal(response.status, 201);
      assert.equal(response.body.kind, "platform_project_resource");
      const resource = response.body.resource as PlatformProjectResourceRecord;
      assert.equal(resource.projectId, project.projectId);
      assert.equal(resource.name, "Requirements Link");
      assert.equal(resource.kind, "link");
      assert.equal(resource.resourceType, "web-link");
      assert.equal(resource.sourceUrl, "https://example.test/requirements");
      assert.equal(resource.status, "active");
      assert.equal(resource.createdBy, "route-test");

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources?actor=route-test`);
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "platform_project_resources");
      assert.equal(response.body.total, 1);
      assert.deepEqual(response.body.items, [resource]);

      response = await request(
        `/api/projects/${encodeURIComponent(project.projectId)}/resources?actor=route-test&view=directory`
      );
      assert.equal(response.status, 200);
      const directoryResource = (response.body.items as PlatformProjectResourceRecord[])[0];
      assert.deepEqual(directoryResource.metadata, {
        path: "/requirements",
        pinned: true,
        views: 7,
        dataConnection: { sourceId: "source-one" }
      });
      assert.equal("pipelineDefinition" in (directoryResource.metadata ?? {}), false);

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        method: "POST",
        body: {
          name: "Analysis Dataset",
          kind: "file",
          resourceType: "upload-files",
          status: "active",
          actor: "route-test"
        }
      });
      assert.equal(response.status, 201);
      const datasetResource = response.body.resource as PlatformProjectResourceRecord;
      assert.equal(datasetResource.resourceType, "upload-files");

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        method: "POST",
        body: {
          name: "Design Link",
          kind: "link",
          resourceType: "web-link",
          sourceUrl: "https://example.test/design",
          status: "active",
          actor: "route-test"
        }
      });
      assert.equal(response.status, 201);
      const designResource = response.body.resource as PlatformProjectResourceRecord;
      assert.equal(designResource.resourceType, "web-link");

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources?actor=route-test&limit=1`);
      assert.equal(response.status, 200);
      const firstResourcePage = response.body as unknown as PlatformProjectResourceListResponse;
      assert.equal(firstResourcePage.items.length, 1);
      assert.equal(typeof firstResourcePage.page.nextCursor, "string");
      const firstPageCursor = firstResourcePage.page.nextCursor;
      if (!firstPageCursor) assert.fail("expected project resource page cursor");
      const firstPageResourceId = firstResourcePage.items[0].resourceId;

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources?actor=route-test&limit=1&cursor=${encodeURIComponent(firstPageCursor)}`);
      assert.equal(response.status, 200);
      const secondResourcePage = response.body as unknown as PlatformProjectResourceListResponse;
      assert.equal(secondResourcePage.items.length, 1);
      assert.notEqual(secondResourcePage.items[0].resourceId, firstPageResourceId);

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources?actor=route-test&cursor=invalid`);
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "invalid project resource cursor");

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources?actor=route-test&resourceType=web-link&limit=1`);
      assert.equal(response.status, 200);
      const firstWebLinkPage = response.body as unknown as PlatformProjectResourceListResponse;
      assert.equal(firstWebLinkPage.items.length, 1);
      assert.equal(typeof firstWebLinkPage.page.nextCursor, "string");
      const firstWebLinkCursor = firstWebLinkPage.page.nextCursor;
      if (!firstWebLinkCursor) assert.fail("expected typed project resource page cursor");
      const firstWebLinkResourceId = firstWebLinkPage.items[0].resourceId;

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources?actor=route-test&resourceType=web-link&limit=1&cursor=${encodeURIComponent(firstWebLinkCursor)}`);
      assert.equal(response.status, 200);
      const secondWebLinkPage = response.body as unknown as PlatformProjectResourceListResponse;
      assert.equal(secondWebLinkPage.items.length, 1);
      assert.deepEqual(secondWebLinkPage.items.map((item) => item.resourceType), ["web-link"]);
      assert.notEqual(secondWebLinkPage.items[0].resourceId, firstWebLinkResourceId);
      assert.equal(secondWebLinkPage.page.nextCursor, null);

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}?actor=route-test`);
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "platform_project_resource");
      assert.deepEqual(response.body.resource, resource);

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`, {
        method: "PATCH",
        body: {
          name: "Renamed Requirements",
          status: "active",
          actor: "route-editor"
        }
      });
      assert.equal(response.status, 200);
      const renamed = response.body.resource as PlatformProjectResourceRecord;
      assert.equal(renamed.resourceId, resource.resourceId);
      assert.equal(renamed.name, "Renamed Requirements");
      assert.equal(renamed.updatedBy, "route-test");

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`, {
        method: "DELETE"
      });
      assert.equal(response.status, 200);
      const deleted = response.body.resource as PlatformProjectResourceRecord;
      assert.equal(deleted.resourceId, renamed.resourceId);
      assert.equal(deleted.status, "deleted");
      assert.equal(deleted.updatedBy, "route-test");

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources?actor=route-test`);
      assert.equal(response.status, 200);
      const activeResourceIds = (response.body.items as PlatformProjectResourceRecord[]).map((item) => item.resourceId);
      assert.ok(activeResourceIds.includes(datasetResource.resourceId));
      assert.ok(activeResourceIds.includes(designResource.resourceId));
      assert.ok(!activeResourceIds.includes(deleted.resourceId));

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources?status=archived&actor=route-test`);
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.items, []);
    });
  });

  it("requires a verified session before listing project resource types", async () => {
    await withProjectApi(async ({ request }) => {
      const response = await request("/api/projects/resource-types");
      assert.equal(response.status, 401);
      assert.equal(response.body.error, "authentication required");
    }, { auth: null });

    await withProjectApi(async ({ request }) => {
      const response = await request("/api/projects/resource-types");
      assert.equal(response.status, 200);
      assert.equal(response.body.kind, "platform_project_resource_types");
      const mapTemplate = (response.body.resourceTypes as PlatformProjectResourceTypeDescriptor[])
        .find((resourceType) => resourceType.id === MAP_TEMPLATE_RESOURCE_TYPE);
      assert.ok(mapTemplate);
      assert.equal(mapTemplate.actions.create, false);
      assert.equal(mapTemplate.actions.rename, true);
    });
  });

  it("preserves explicit resource ids on project resource creation", async () => {
    await withProjectApi(async ({ request }) => {
      const createdProject = await request("/api/projects", {
        method: "POST",
        body: { name: "Explicit Resource Id Project", actor: "resource-owner" }
      });
      const project = createdProject.body.project as PlatformProjectRecord | null;
      assert.ok(project);

      const response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        method: "POST",
        body: {
          resourceId: "model-training-explicit-route",
          name: "Explicit Model Training",
          kind: "workspace",
          resourceType: "model-training-job",
          status: "active",
          actor: "resource-owner"
        }
      });

      assert.equal(response.status, 201);
      const resource = response.body.resource as PlatformProjectResourceRecord;
      assert.equal(resource.resourceId, "model-training-explicit-route");
      assert.equal(resource.resourceType, "model-training-job");
    });
  });

  it("uses project-resource projection search for resource type filtered lists", async () => {
    await withProjectApi(async ({ request, service }) => {
      const project = (await service.createProject({
        name: "Typed Resource List",
        actor: "route-test"
      })).project;
      assert.ok(project);
      const uploadResource = (await service.createResource(project.projectId, {
        resourceId: "typed-upload",
        name: "Typed Upload",
        kind: "file",
        resourceType: "upload-files",
        actor: "route-test"
      })).resource;
      const analysisResource = (await service.createResource(project.projectId, {
        resourceId: "typed-analysis",
        name: "Typed Analysis",
        kind: "workspace",
        resourceType: "runtime-analysis",
        actor: "route-test"
      })).resource;
      const secondAnalysisResource = (await service.createResource(project.projectId, {
        resourceId: "typed-analysis-two",
        name: "Second Typed Analysis",
        kind: "workspace",
        resourceType: "runtime-analysis",
        actor: "route-test"
      })).resource;
      assert.ok(uploadResource);
      assert.ok(analysisResource);
      assert.ok(secondAnalysisResource);

      const response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources?resourceType=runtime-analysis&limit=1&actor=resource-owner`);

      assert.equal(response.status, 200);
      const firstPageResources = response.body.items as PlatformProjectResourceRecord[];
      assert.equal(firstPageResources.length, 1);
      assert.ok([analysisResource.resourceId, secondAnalysisResource.resourceId].includes(firstPageResources[0]!.resourceId));
      const responsePage = response.body.page as JsonObject;
      assert.equal(typeof responsePage.nextCursor, "string");
      assert.equal(response.body.total, 1);

      const secondPage = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources?resourceType=runtime-analysis&limit=1&actor=resource-owner&cursor=${encodeURIComponent(String(responsePage.nextCursor))}`);
      assert.equal(secondPage.status, 200);
      const secondPageResources = secondPage.body.items as PlatformProjectResourceRecord[];
      assert.equal(secondPageResources.length, 1);
      assert.ok([analysisResource.resourceId, secondAnalysisResource.resourceId].includes(secondPageResources[0]!.resourceId));
      assert.notEqual(secondPageResources[0]!.resourceId, firstPageResources[0]!.resourceId);
      assert.equal((secondPage.body.page as JsonObject).nextCursor, null);
    });
  });

  it("rejects resource type filtered project lists when projection search is unavailable", async () => {
    let listResourcesCalls = 0;
    await withProjectApi(async ({ request }) => {
      const response = await request("/api/projects/project-one/resources?resourceType=runtime-analysis");

      assert.equal(response.status, 503);
      assert.equal(response.body.error, "project resource projection search is required for resourceType filters");
      assert.equal(listResourcesCalls, 0);
    }, {
      projects: {
        ...createPlatformProjectService("unused", {}, createMemoryPlatformPersistence()),
        listResources: async () => {
          listResourcesCalls += 1;
          throw new Error("resourceType route must not fall back to listResources");
        },
        searchResources: undefined
      }
    });
  });

  it("replays registering a Notepad policy resource as AIP Assist documentation through project routes", async () => {
    await withProjectApi(async ({ request }) => {
      const createdProject = await request("/api/projects", {
        method: "POST",
        body: { name: "Acme Assist Documentation", actor: "support-author" }
      });
      const project = createdProject.body.project as PlatformProjectRecord | null;
      assert.ok(project);
      const content = notepadContentEnvelope([
        "Tone and Voice: respond with calm, concise, empathetic language.",
        "Refund Rules: refund requests over $250 require supervisor approval before promising a refund.",
        "Escalation Rules: account lockout issues with failed identity verification must be escalated to Trust and Safety."
      ]);

      const createdResource = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        method: "POST",
        body: {
          resourceId: "acme-support-guidelines",
          name: "Acme Co. Support Guidelines",
          kind: "file",
          resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE,
          section: "notepad",
          status: "active",
          actor: "support-author",
          metadata: {
            title: "Acme Co. Support Guidelines",
            content,
            aipAssist: false
          }
        }
      });
      assert.equal(createdResource.status, 201);
      const draftNotepad = createdResource.body.resource as PlatformProjectResourceRecord;
      assert.equal(draftNotepad.resourceId, "acme-support-guidelines");
      assert.equal(draftNotepad.resourceType, RUNTIME_NOTEPAD_RESOURCE_TYPE);
      assert.equal(draftNotepad.metadata?.aipAssist, false);

      const registered = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(draftNotepad.resourceId)}`, {
        method: "PATCH",
        body: {
          actor: "support-author",
          metadata: {
            ...draftNotepad.metadata,
            aipAssist: true,
            documentationTitle: "Acme Co. Support Guidelines",
            description: "Refund, tone, and escalation guidance",
            content
          }
        }
      });
      assert.equal(registered.status, 200);
      const registeredNotepad = registered.body.resource as PlatformProjectResourceRecord;
      assert.equal(registeredNotepad.metadata?.aipAssist, true);
      assert.equal(registeredNotepad.metadata?.documentationTitle, "Acme Co. Support Guidelines");
      assert.equal(registeredNotepad.metadata?.description, "Refund, tone, and escalation guidance");
      assert.equal(registeredNotepad.metadata?.body, undefined);
      assert.deepEqual(registeredNotepad.metadata?.content, content);

      const listed = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources?actor=support-author`);
      assert.equal(listed.status, 200);
      const resources = listed.body.items as PlatformProjectResourceRecord[];
      assert.equal(resources.length, 1);
      assert.deepEqual(resources[0], registeredNotepad);
    });
  });

  it("rejects legacy Notepad metadata bodies at the project resource boundary", async () => {
    await withProjectApi(async ({ request }) => {
      const createdProject = await request("/api/projects", {
        method: "POST",
        body: { name: "Legacy Notepad Boundary", actor: "support-author" }
      });
      const project = createdProject.body.project as PlatformProjectRecord | null;
      assert.ok(project);

      const response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        method: "POST",
        body: {
          resourceId: "legacy-notepad",
          name: "Legacy Notepad",
          kind: "file",
          resourceType: RUNTIME_NOTEPAD_RESOURCE_TYPE,
          section: "notepad",
          actor: "support-author",
          metadata: {
            title: "Legacy Notepad",
            body: "# Old body"
          }
        }
      });

      assert.equal(response.status, 400);
      assert.equal(response.body.error, "runtime-notepad legacy metadata fields are not supported");
    });
  });

  it("returns route errors for invalid project requests", async () => {
    await withProjectApi(async ({ request }) => {
      let response = await request("/api/projects", {
        method: "POST",
        body: {}
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "project name is required");

      response = await request("/api/projects", {
        method: "POST",
        body: "{"
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "invalid JSON request body");

      response = await request("/api/projects", {
        method: "POST",
        body: { name: "ACL bypass", ontologyResourceAccess: [] }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "ontology resource access must use the dedicated access-policy endpoint");

      response = await request(`/api/projects/${encodeURIComponent("bad/slash")}`);
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "invalid project id");

      response = await request("/api/projects/project-missing/resources", {
        method: "POST",
        body: { name: "No Parent Resource" }
      });
      assert.equal(response.status, 404);
      assert.equal(response.body.error, "project not found");

      const created = await request("/api/projects", {
        method: "POST",
        body: { name: "Input Project" }
      });
      const project = created.body.project as PlatformProjectRecord | null;
      assert.ok(project);

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}`, {
        method: "PATCH",
        body: { ontologyResourceAccess: [] }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "ontology resource access must use the dedicated access-policy endpoint");

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        method: "POST",
        body: { name: " " }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "resource name is required");

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        method: "POST",
        body: {
          name: "Bad Link",
          resourceType: "web-link",
          kind: "link",
          sourceUrl: "file:///tmp/spec"
        }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "invalid request body");

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/missing-resource`, {
        method: "PATCH",
        body: { name: "Missing" }
      });
      assert.equal(response.status, 404);
      assert.equal(response.body.error, "resource not found");

      const validResource = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        method: "POST",
        body: { name: "Valid Resource" }
      });
      const resource = validResource.body.resource as PlatformProjectResourceRecord;

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`, {
        method: "PATCH",
        headers: { "x-test-user": "viewer-1" },
        body: { name: "Blocked Rename", actor: "viewer-1" }
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "project resource update is forbidden");

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`, {
        method: "PATCH",
        body: { status: "unknown" }
      });
      assert.equal(response.status, 400);
      assert.equal(response.body.error, "invalid resource status");
    });
  });

  it("serves uploaded project resource files", async () => {
    await withProjectApi(async ({ request, rawRequest }) => {
      const created = await request("/api/projects", {
        method: "POST",
        body: { name: "Upload Project" }
      });
      const project = created.body.project as PlatformProjectRecord | null;
      assert.ok(project);

      const uploadResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        method: "POST",
        body: {
          name: "Uploaded Evidence",
          resourceType: "upload-files",
          kind: "file",
          files: [{
            fileName: "evidence.txt",
            mimeType: "text/plain",
            contentBase64: Buffer.from("route evidence").toString("base64")
          }]
        }
      });
      assert.equal(uploadResponse.status, 201);
      const resource = uploadResponse.body.resource as PlatformProjectResourceRecord;
      assert.equal(resource.fileCount, 1);
      assert.deepEqual(resource.fileNames, ["evidence.txt"]);
      assert.equal(resource.files?.[0]?.fileName, "evidence.txt");

      const directoryResponse = await request(
        `/api/projects/${encodeURIComponent(project.projectId)}/resources?actor=foundry-web&view=directory`
      );
      assert.equal(directoryResponse.status, 200);
      const directoryResource = (directoryResponse.body.items as PlatformProjectResourceRecord[])
        .find((candidate) => candidate.resourceId === resource.resourceId);
      assert.ok(directoryResource);
      assert.equal(directoryResource.fileCount, 1);
      assert.deepEqual(directoryResource.fileNames, ["evidence.txt"]);
      assert.equal(directoryResource.files, undefined);

      const filesResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files?actor=foundry-web`);
      assert.equal(filesResponse.status, 200);
      assert.equal(filesResponse.body.kind, "platform_project_resource_files");
      assert.deepEqual(filesResponse.body.items, resource.files);

      const limitedFilesResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files?actor=foundry-web&limit=1`);
      assert.equal(limitedFilesResponse.status, 200);
      assert.equal((limitedFilesResponse.body.page as JsonObject).limit, 1);
      assert.deepEqual(limitedFilesResponse.body.items, resource.files);

      const invalidCursorResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files?actor=foundry-web&cursor=invalid`);
      assert.equal(invalidCursorResponse.status, 400);
      assert.equal(invalidCursorResponse.body.error, "invalid resource file cursor");

      const appendResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files`, {
        method: "POST",
        body: {
          files: [{
            fileName: "append.txt",
            mimeType: "text/plain",
            contentBase64: Buffer.from("route append").toString("base64")
          }]
        }
      });
      assert.equal(appendResponse.status, 201);
      const appendBody = appendResponse.body as {
        kind?: string;
        total?: number;
        items: PlatformProjectResourceFileRecord[];
      };
      assert.equal(appendBody.kind, "platform_project_resource_files");
      assert.equal(appendBody.total, 2);

      const appendedFilesResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files?actor=foundry-web`);
      assert.equal(appendedFilesResponse.status, 200);
      const appendedFilesBody = appendedFilesResponse.body as { total?: number; items: PlatformProjectResourceFileRecord[] };
      assert.equal(appendedFilesBody.total, 2);
      assert.deepEqual(
        appendedFilesBody.items.map((file) => file.fileName).sort(),
        ["append.txt", "evidence.txt"]
      );
      const appendedFilesKernel = appendedFilesResponse.body.kernel as JsonObject;
      assert.equal(appendedFilesKernel.contractVersion, "2026-06-22");
      assert.equal(((appendedFilesKernel.adapters as JsonObject[])[0] as JsonObject).provider, "project_resource_files");
      assert.equal(typeof appendedFilesKernel.generatedAt, "string");
      assert.equal(((appendedFilesKernel.activeView as JsonObject).dataset as JsonObject).projectId, project.projectId);
      assert.equal(((appendedFilesKernel.activeView as JsonObject).dataset as JsonObject).resourceId, resource.resourceId);
      assert.equal((appendedFilesKernel.activeView as JsonObject).fileCount, 2);
      assert.deepEqual(
        ((appendedFilesKernel.lineage as JsonObject).downstream as JsonObject[]).map((ref) => ref.datasetId),
        [`project-resource:${project.projectId}:${resource.resourceId}`]
      );
      assert.deepEqual(
        ((appendedFilesKernel.lineage as JsonObject).upstream as JsonObject[]).map((ref) => ref.provider),
        ["project_resource_files"]
      );

      const transactionsResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/file-transactions?actor=foundry-web`);
      assert.equal(transactionsResponse.status, 200);
      assert.equal(transactionsResponse.body.kind, "platform_project_resource_file_transactions");
      assert.equal(typeof (transactionsResponse.body.kernel as JsonObject | undefined)?.generatedAt, "string");
      assert.equal((((transactionsResponse.body.kernel as JsonObject).adapters as JsonObject[])[0] as JsonObject).provider, "project_resource_files");
      const transactions = transactionsResponse.body.items as JsonObject[];
      assert.deepEqual(
        transactions.map((transaction) => transaction.transactionType).sort(),
        ["APPEND", "SNAPSHOT"]
      );
      assert.deepEqual(
        transactions.map((transaction) => (transaction.kernel as JsonObject | undefined)?.source as JsonObject | undefined)
          .map((source) => source?.provider),
        ["project_resource_files", "project_resource_files"]
      );
      const snapshot = transactions.find((transaction) => transaction.transactionType === "SNAPSHOT");
      assert.ok(snapshot);
      const snapshotKernel = snapshot.kernel as JsonObject;
      assert.equal(snapshotKernel.operation, "snapshot");
      assert.equal((snapshotKernel.dataset as JsonObject).projectId, project.projectId);
      assert.equal((snapshotKernel.dataset as JsonObject).resourceId, resource.resourceId);
      assert.equal((snapshotKernel.metrics as JsonObject).fileCount, 1);
      assert.deepEqual(
        ((snapshotKernel.lineage as JsonObject).downstream as JsonObject[]).map((ref) => ref.datasetId),
        [`project-resource:${project.projectId}:${resource.resourceId}`]
      );
      assert.deepEqual(
        ((snapshotKernel.lineage as JsonObject).upstream as JsonObject[]).map((ref) => ref.runId),
        [snapshot.transactionId]
      );
      const snapshotFilesResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files?actor=foundry-web&endTransactionId=${encodeURIComponent(String(snapshot.transactionId))}`);
      assert.equal(snapshotFilesResponse.status, 200);
      assert.deepEqual(
        (snapshotFilesResponse.body as { items: PlatformProjectResourceFileRecord[] }).items.map((file) => file.fileName),
        ["evidence.txt"]
      );
      const branchesResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/file-branches?actor=foundry-web`);
      assert.equal(branchesResponse.status, 200);
      assert.equal(branchesResponse.body.kind, "platform_project_resource_file_branches");
      assert.equal((branchesResponse.body.items as JsonObject[])[0]?.branchName, "master");

      const branchResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/file-branches`, {
        method: "POST",
        body: {
          branchName: "feature/route",
          transactionId: String(snapshot.transactionId),
          parentBranchName: "master"
        }
      });
      assert.equal(branchResponse.status, 201);
      assert.equal(branchResponse.body.kind, "platform_project_resource_file_branch");
      const branchBody = branchResponse.body as { branch: { branchName?: string } };
      assert.equal(branchBody.branch.branchName, "feature/route");
      const branchFilesResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files?actor=foundry-web&branchName=${encodeURIComponent("feature/route")}`);
      assert.equal(branchFilesResponse.status, 200);
      assert.deepEqual(
        (branchFilesResponse.body as { items: PlatformProjectResourceFileRecord[] }).items.map((file) => file.fileName),
        ["evidence.txt"]
      );
      assert.equal(branchFilesResponse.body.resolvedBranchName, "feature/route");
      assert.equal(((branchFilesResponse.body.kernel as JsonObject).activeView as JsonObject).branchName, "feature/route");
      const fallbackFilesResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files?actor=foundry-web&branchName=${encodeURIComponent("feature/missing")}&fallbackBranchName=${encodeURIComponent("feature/route")}&fallbackBranchName=master&fallbackBranchNames=master,feature%2Froute`);
      assert.equal(fallbackFilesResponse.status, 200);
      assert.equal(fallbackFilesResponse.body.branchName, "feature/missing");
      assert.deepEqual(fallbackFilesResponse.body.fallbackBranchNames, ["feature/route", "master"]);
      assert.equal(fallbackFilesResponse.body.resolvedBranchName, "feature/route");
      assert.deepEqual(
        (fallbackFilesResponse.body as { items: PlatformProjectResourceFileRecord[] }).items.map((file) => file.fileName),
        ["evidence.txt"]
      );

      const excessiveFallbacks = Array.from(
        { length: 21 },
        (_, index) => `fallbackBranchName=${encodeURIComponent(`feature/fallback-${index}`)}`
      ).join("&");
      const excessiveFallbacksResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files?branchName=${encodeURIComponent("feature/missing")}&${excessiveFallbacks}`);
      assert.equal(excessiveFallbacksResponse.status, 400);
      assert.equal(excessiveFallbacksResponse.body.error, "fallback branch names must contain at most 20 values");

      const compactResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files/compact`, {
        method: "POST",
        body: {}
      });
      assert.equal(compactResponse.status, 200);
      const compactBody = compactResponse.body as {
        kind?: string;
        projectId?: string;
        resourceId?: string;
        fileCount?: number;
        transactionId?: string;
      };
      assert.equal(compactBody.kind, "platform_project_resource_file_compaction");
      assert.equal(compactBody.projectId, project.projectId);
      assert.equal(compactBody.resourceId, resource.resourceId);
      assert.equal(compactBody.fileCount, 2);
      assert.match(compactBody.transactionId ?? "", /^project-file-compact-/);

      const compactedFilesResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files?actor=foundry-web`);
      assert.equal(compactedFilesResponse.status, 200);
      assert.deepEqual(
        (compactedFilesResponse.body as { items: PlatformProjectResourceFileRecord[] }).items.map((file) => file.fileName).sort(),
        ["append.txt", "evidence.txt"]
      );

      const appendedFile = appendedFilesBody.items.find((file) => file.fileName === "append.txt")!;
      const appendedDownloadResponse = await rawRequest(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files/${encodeURIComponent(appendedFile.fileId)}?actor=foundry-web`);
      assert.equal(appendedDownloadResponse.status, 200);
      assert.equal(appendedDownloadResponse.headers.get("content-type"), "text/plain");
      assert.equal(await appendedDownloadResponse.text(), "route append");

      const downloadResponse = await rawRequest(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files/${encodeURIComponent(resource.files![0].fileId)}?actor=foundry-web`);
      assert.equal(downloadResponse.status, 200);
      assert.equal(downloadResponse.headers.get("content-type"), "text/plain");
      assert.equal(await downloadResponse.text(), "route evidence");

      const deleteResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}`, {
        method: "DELETE"
      });
      assert.equal(deleteResponse.status, 200);
      const deleted = deleteResponse.body.resource as PlatformProjectResourceRecord;
      assert.equal(deleted.resourceId, resource.resourceId);
      assert.equal(deleted.status, "deleted");
      assert.equal(deleted.files, undefined);

      const archivedFilesResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files?actor=foundry-web`);
      assert.equal(archivedFilesResponse.status, 404);
      assert.equal(archivedFilesResponse.body.error, "resource not found");

      const archivedDownloadResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files/${encodeURIComponent(resource.files![0].fileId)}?actor=foundry-web`);
      assert.equal(archivedDownloadResponse.status, 404);
      assert.equal(archivedDownloadResponse.body.error, "resource not found");
    });
  });

  it("applies request principal checks to project resource reads", async () => {
    await withProjectApi(async ({ request, rawRequest }) => {
      const created = await request("/api/projects", {
        method: "POST",
        body: {
          name: "Scoped Route Reads",
          actor: "owner-1",
          members: [{ principalId: "viewer-1", role: "viewer" }]
        }
      });
      const project = created.body.project as PlatformProjectRecord | null;
      assert.ok(project);

      const uploadResponse = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        method: "POST",
        body: {
          name: "Route Evidence",
          resourceType: "upload-files",
          kind: "file",
          actor: "owner-1",
          files: [{
            fileName: "route-evidence.txt",
            mimeType: "text/plain",
            contentBase64: Buffer.from("route scoped evidence").toString("base64")
          }]
        }
      });
      const resource = uploadResponse.body.resource as PlatformProjectResourceRecord;
      const file = resource.files?.[0];
      assert.ok(file);

      const viewerHeaders = { "x-test-user": "viewer-1" };
      let response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        headers: viewerHeaders
      });
      assert.equal(response.status, 200);
      const listedResource = { ...resource };
      delete listedResource.files;
      assert.deepEqual(response.body.items, [listedResource]);

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files`, {
        headers: viewerHeaders
      });
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.items, resource.files);

      const downloadResponse = await rawRequest(`/api/projects/${encodeURIComponent(project.projectId)}/resources/${encodeURIComponent(resource.resourceId)}/files/${encodeURIComponent(file.fileId)}`, {
        headers: viewerHeaders
      });
      assert.equal(downloadResponse.status, 200);
      assert.equal(await downloadResponse.text(), "route scoped evidence");

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        headers: { "x-test-user": "outsider" }
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "project resource read is forbidden");
    }, { auth: authService("owner-1", { permissions: [PLATFORM_PERMISSION_PROJECT_CREATE] }) });
  });

  it("uses authenticated session users as authoritative project actors", async () => {
    await withProjectApi(async ({ request }) => {
      const created = await request("/api/projects?actor=query-spoof", {
        method: "POST",
        headers: { "x-platform-principal": "header-spoof" },
        body: {
          name: "Session Actor Project",
          actor: "body-spoof"
        }
      });

      assert.equal(created.status, 201);
      const project = created.body.project as PlatformProjectRecord | null;
      assert.ok(project);
      assert.equal(project.createdBy, "user_session");
      assert.ok(project.members.some((member) => member.principalId === "user_session" && member.role === "owner"));

      const resource = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources?actor=query-spoof`, {
        method: "POST",
        headers: { "x-platform-principal": "header-spoof" },
        body: {
          name: "Session Owned Resource",
          actor: "body-spoof"
        }
      });

      assert.equal(resource.status, 201);
      assert.equal((resource.body.resource as PlatformProjectResourceRecord).createdBy, "user_session");
    }, { auth: authService("user_session") });
  });

  it("filters authenticated project reads by project membership", async () => {
    await withProjectApi(async ({ request, service }) => {
      const visible = (await service.createProject({
        name: "Visible To Session",
        actor: "owner-visible",
        members: [{ principalId: "user_session", role: "viewer" }]
      })).project;
      const hidden = (await service.createProject({
        name: "Hidden From Session",
        actor: "owner-hidden"
      })).project;
      assert.ok(visible);
      assert.ok(hidden);

      const listed = await request("/api/projects?actor=owner-hidden");
      assert.equal(listed.status, 200);
      const projectIds = (listed.body.items as PlatformProjectRecord[]).map((project) => project.projectId);
      assert.ok(projectIds.includes(visible.projectId));
      assert.equal(projectIds.includes(hidden.projectId), false);

      const visibleDetail = await request(`/api/projects/${encodeURIComponent(visible.projectId)}?actor=owner-hidden`);
      assert.equal(visibleDetail.status, 200);
      assert.equal((visibleDetail.body.project as PlatformProjectRecord | null)?.projectId, visible.projectId);

      const hiddenDetail = await request(`/api/projects/${encodeURIComponent(hidden.projectId)}?actor=owner-hidden`);
      assert.equal(hiddenDetail.status, 200);
      assert.equal(hiddenDetail.body.project, null);
    }, { auth: authService("user_session") });
  });

  it("requires project create permission before creating projects when auth is configured", async () => {
    await withProjectApi(async ({ request }) => {
      const response = await request("/api/projects", {
        method: "POST",
        body: {
          name: "Unauthorized Project"
        }
      });

      assert.equal(response.status, 403);
      assert.equal(response.body.error, "project creation requires project create permission");
    }, { auth: authService("limited_session", { roles: [] }) });
  });

  it("allows delegated project managers to administer projects without membership", async () => {
    await withProjectApi(async ({ request, service }) => {
      const project = (await service.createProject({
        name: "Delegated Managed Project",
        actor: "real-owner"
      })).project;
      assert.ok(project);

      const listed = await request("/api/projects");
      assert.equal(listed.status, 200);
      const projectIds = (listed.body.items as PlatformProjectRecord[]).map((item) => item.projectId);
      assert.ok(projectIds.includes(project.projectId));

      const detail = await request(`/api/projects/${encodeURIComponent(project.projectId)}`);
      assert.equal(detail.status, 200);
      assert.equal((detail.body.project as PlatformProjectRecord | null)?.projectId, project.projectId);

      const member = await request(`/api/projects/${encodeURIComponent(project.projectId)}/members/${encodeURIComponent("new-viewer")}`, {
        method: "PUT",
        body: {
          role: "viewer"
        }
      });
      assert.equal(member.status, 200);
      const managedProject = member.body.project as PlatformProjectRecord | null;
      assert.ok(managedProject);
      assert.equal(managedProject.updatedBy, "project_manager");
      assert.ok(managedProject.members.some((item) => item.principalId === "new-viewer" && item.role === "viewer"));

      const resource = await request(`/api/projects/${encodeURIComponent(project.projectId)}/resources`, {
        method: "POST",
        body: {
          name: "Manager Created Resource"
        }
      });
      assert.equal(resource.status, 201);
      assert.equal((resource.body.resource as PlatformProjectResourceRecord).createdBy, "project_manager");
    }, {
      auth: authService("project_manager", {
        roles: [],
        permissions: [PLATFORM_PERMISSION_PROJECT_MANAGE]
      })
    });
  });

  it("keeps built-in projects publicly readable but denies ordinary resource writes", async () => {
    await withProjectApi(async ({ request }) => {
      const listed = await request(`/api/projects/${encodeURIComponent(OFFICIAL_DEMO_PROJECT_ID)}/resources`);
      assert.equal(listed.status, 200);
      assert.ok(Number(listed.body.total) >= 1);

      const created = await request(`/api/projects/${encodeURIComponent(OFFICIAL_DEMO_PROJECT_ID)}/resources`, {
        method: "POST",
        body: {
          name: "Shared Built-in Resource"
        }
      });
      assert.equal(created.status, 403);
      assert.match(String(created.body.error), /project resource create is forbidden/i);
    }, { auth: authService("ordinary_user", { roles: [] }) });
  });

  it("allows authenticated users to access projects through group membership", async () => {
    await withProjectApi(async ({ request, service }) => {
      const grouped = (await service.createProject({
        name: "Group Accessible Project",
        actor: "owner-grouped",
        members: [{ principalId: "group_ops", role: "member" }]
      })).project;
      assert.ok(grouped);

      const listed = await request("/api/projects");
      assert.equal(listed.status, 200);
      const projectIds = (listed.body.items as PlatformProjectRecord[]).map((project) => project.projectId);
      assert.ok(projectIds.includes(grouped.projectId));

      const createdResource = await request(`/api/projects/${encodeURIComponent(grouped.projectId)}/resources`, {
        method: "POST",
        body: {
          name: "Group Created Resource",
          actor: "body-spoof"
        }
      });
      assert.equal(createdResource.status, 201);
      const resource = createdResource.body.resource as PlatformProjectResourceRecord;
      assert.equal(resource.createdBy, "user_session");
    }, { auth: authService("user_session", { groups: ["group_ops"] }) });
  });

  it("uses the identity directory for project member grants", async () => {
    await withProjectApi(async ({ request }) => {
      const unscopedDirectory = await request("/api/projects/principals");
      assert.equal(unscopedDirectory.status, 403);
      assert.equal(unscopedDirectory.body.error, "project principal directory requires project scope or project manage permission");

      const created = await request("/api/projects", {
        method: "POST",
        body: {
          name: "Directory Managed Project"
        }
      });
      assert.equal(created.status, 201);
      const project = created.body.project as PlatformProjectRecord | null;
      assert.ok(project);

      const directory = await request(`/api/projects/principals?projectId=${encodeURIComponent(project.projectId)}`);
      assert.equal(directory.status, 200);
      assert.equal(directory.body.kind, "platform_project_principals");
      const principals = directory.body.items as PlatformProjectPrincipalRecord[];
      assert.ok(principals.some((principal) =>
        principal.principalId === "owner_session" &&
        principal.principalType === "user" &&
        principal.displayName === "Session User"
      ));
      assert.ok(principals.some((principal) =>
        principal.principalId === "group_ops" &&
        principal.principalType === "group" &&
        principal.displayName === "Operations"
      ));

      const added = await request(`/api/projects/${encodeURIComponent(project.projectId)}/members/${encodeURIComponent("operators")}`, {
        method: "PUT",
        body: {
          displayName: "Spoofed Operations",
          role: "member"
        }
      });
      assert.equal(added.status, 200);
      const updatedProject = added.body.project as PlatformProjectRecord | null;
      assert.ok(updatedProject);
      const member = updatedProject.members.find((item) => item.principalId === "group_ops");
      assert.equal(member?.displayName, "Operations");
      assert.equal(member?.addedBy, "owner_session");

      const viewerAdded = await request(`/api/projects/${encodeURIComponent(project.projectId)}/members/${encodeURIComponent("new-viewer")}`, {
        method: "PUT",
        body: {
          role: "viewer"
        }
      });
      assert.equal(viewerAdded.status, 200);

      const viewerDirectory = await request(`/api/projects/principals?projectId=${encodeURIComponent(project.projectId)}`, {
        headers: {
          "x-test-user": "new-viewer"
        }
      });
      assert.equal(viewerDirectory.status, 403);
      assert.equal(viewerDirectory.body.error, "project principal directory requires project owner permission");

      const missing = await request(`/api/projects/${encodeURIComponent(project.projectId)}/members/${encodeURIComponent("missing-user")}`, {
        method: "PUT",
        body: {
          role: "viewer"
        }
      });
      assert.equal(missing.status, 404);
      assert.equal(missing.body.error, "project principal not found");

      const disabled = await request(`/api/projects/${encodeURIComponent(project.projectId)}/members/${encodeURIComponent("disabled_user")}`, {
        method: "PUT",
        body: {
          role: "viewer"
        }
      });
      assert.equal(disabled.status, 409);
      assert.equal(disabled.body.error, "project principal is disabled");
    }, { auth: authService("owner_session") });
  });

  it("explains effective ontology access across account and group project grants", async () => {
    await withProjectApi(async ({ request }) => {
      const created = await request("/api/projects", {
        method: "POST",
        body: { name: "Access Check Project" }
      });
      assert.equal(created.status, 201);
      const project = created.body.project as PlatformProjectRecord;

      const groupGrant = await request(
        `/api/projects/${encodeURIComponent(project.projectId)}/members/${encodeURIComponent("group_ops")}`,
        {
          method: "PUT",
          body: {
            role: "member",
            capabilities: ["ontology.edit", "ontology.publish"]
          }
        }
      );
      assert.equal(groupGrant.status, 200);

      const checked = await request(
        `/api/projects/${encodeURIComponent(project.projectId)}/ontology-access/${encodeURIComponent("new-member")}`
      );
      assert.equal(checked.status, 200);
      assert.equal(checked.body.kind, "platform_project_ontology_access");
      assert.equal(checked.body.projectRole, "member");
      assert.deepEqual(checked.body.matchedMemberPrincipalIds, ["group_ops"]);
      assert.deepEqual(checked.body.effectiveCapabilities, ["ontology.edit"]);
      const decisions = checked.body.decisions as Array<Record<string, unknown>>;
      assert.equal(decisions.find((entry) => entry.capability === "ontology.edit")?.reason, "allowed_by_dual_grant");
      assert.equal(decisions.find((entry) => entry.capability === "ontology.publish")?.reason, "missing_account_permission");

      const groupCheck = await request(
        `/api/projects/${encodeURIComponent(project.projectId)}/ontology-access/${encodeURIComponent("group_ops")}`
      );
      assert.equal(groupCheck.status, 400);
      assert.equal(groupCheck.body.error, "ontology access checks require a user principal");
    }, {
      auth: authService("owner_session", {
        permissions: ["ontology.object-security.manage"],
        projectPrincipals: [{
          principalId: "new-member",
          principalType: "user",
          displayName: "New Member",
          status: "active",
          groups: ["group_ops"],
          permissions: ["ontology.edit"]
        }]
      })
    });
  });

  it("confines effective ontology access explanations to delegated project security administrators", async () => {
    await withProjectApi(async ({ request }) => {
      const firstCreated = await request("/api/projects", {
        method: "POST",
        body: { name: "Access Matrix Project" }
      });
      assert.equal(firstCreated.status, 201);
      const firstProject = firstCreated.body.project as PlatformProjectRecord;

      const delegated = await request(
        `/api/projects/${encodeURIComponent(firstProject.projectId)}/members/security-admin`,
        {
          method: "PUT",
          body: {
            role: "member",
            capabilities: ["ontology.object-security.manage"]
          }
        }
      );
      assert.equal(delegated.status, 200);
      const viewer = await request(
        `/api/projects/${encodeURIComponent(firstProject.projectId)}/members/new-viewer`,
        { method: "PUT", body: { role: "viewer" } }
      );
      assert.equal(viewer.status, 200);

      const checkPath = `/api/projects/${encodeURIComponent(firstProject.projectId)}`
        + "/ontology-access/new-member";
      assert.equal((await request(checkPath)).status, 200);
      assert.equal((await request(checkPath, {
        headers: { "x-test-user": "security-admin" }
      })).status, 200);
      assert.equal((await request(checkPath, {
        headers: { "x-test-user": "new-viewer" }
      })).status, 403);
      assert.equal((await request(checkPath, {
        headers: { "x-test-user": "outsider" }
      })).status, 403);

      const secondCreated = await request("/api/projects", {
        method: "POST",
        body: { name: "Foreign Access Matrix Project" }
      });
      assert.equal(secondCreated.status, 201);
      const secondProject = secondCreated.body.project as PlatformProjectRecord;
      const crossProject = await request(
        `/api/projects/${encodeURIComponent(secondProject.projectId)}/ontology-access/new-member`,
        { headers: { "x-test-user": "security-admin" } }
      );
      assert.equal(crossProject.status, 403);
    }, {
      auth: authService("owner_session", {
        permissions: [PLATFORM_PERMISSION_PROJECT_CREATE, "ontology.object-security.manage"],
        projectPrincipals: [{
          principalId: "security-admin",
          principalType: "user",
          displayName: "Security Administrator",
          status: "active",
          permissions: ["ontology.object-security.manage"]
        }],
        sessionOverrides: {
          "security-admin": { permissions: ["ontology.object-security.manage"] }
        }
      })
    });
  });

  it("lists every supported project ontology resource kind for ACL administration", async () => {
    await withProjectApi(async ({ request }) => {
      const created = await request("/api/projects", {
        method: "POST",
        body: { name: "Ontology Inventory Project" }
      });
      assert.equal(created.status, 201);
      const project = created.body.project as PlatformProjectRecord;

      const response = await request(
        `/api/projects/${encodeURIComponent(project.projectId)}/ontology-resource-inventory`
      );
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.deepEqual(
        Array.from(new Set((response.body.resources as JsonObject[]).map((resource) => resource.resourceKind))).sort(),
        [
          "action_type",
          "data_source",
          "group",
          "interface",
          "link_type",
          "object_type",
          "ontology",
          "ontology_code_repository",
          "query_pattern",
          "shared_property",
          "source_mapping",
          "value_type"
        ]
      );
      const resourceIds = (response.body.resources as JsonObject[]).map((resource) => resource.resourceId);
      assert.equal(resourceIds.includes("GlobalObject"), false);
      assert.equal(resourceIds.includes("ForeignObject"), false);
    }, {
      auth: authService("owner_session", {
        permissions: [PLATFORM_PERMISSION_PROJECT_CREATE, "ontology.object-security.manage"]
      }),
      ontology: {
        registry: (scope?: { projectId?: string }) => {
          const definition = (id: string) => ({ id, label: { default: id }, projectId: scope?.projectId });
          return {
            objectTypes: [
              definition("Object"),
              { id: "GlobalObject", label: { default: "GlobalObject" } },
              { id: "ForeignObject", label: { default: "ForeignObject" }, projectId: "project-foreign" }
            ],
            links: [definition("Link")],
            dataSources: [definition("DataSource")],
            sourceMappings: [definition("SourceMapping")],
            queryPatterns: [definition("QueryPattern")],
            sharedProperties: [definition("SharedProperty")],
            groups: [definition("Group")],
            interfaces: [definition("Interface")],
            valueTypes: [definition("ValueType")],
            ontologyCodeRepositories: [definition("CodeRepository")]
          };
        }
      } as unknown as PlatformOntologyService,
      actions: {
        registryForScope: (scope?: { projectId?: string }) => ({
          actionTypes: [{ id: "Action", title: "Action", projectId: scope?.projectId }]
        })
      } as unknown as PlatformActionService
    });
  });

  it("treats a published Foundry Config Action overlay as a project ACL resource", async () => {
    let scopedProjectId = "";
    const publishedActionDraft = (): FoundryConfigDraftRecord => ({
      draftId: "published-project-action",
      kind: "action_type",
      title: "Published project Action",
      status: "published",
      createdAt: "2026-08-23T12:00:00.000Z",
      updatedAt: "2026-08-23T12:00:00.000Z",
      createdBy: "route-test",
      publishedAt: "2026-08-23T12:00:00.000Z",
      publishedVersion: "v1",
      projectId: scopedProjectId,
      payload: {
        id: "published.project.action",
        version: "1.0.0",
        title: "Published project Action",
        description: "Published through Foundry Config before runtime registry takeover.",
        projectId: scopedProjectId,
        operation: "update",
        objectTypes: ["Object"],
        ontology: {
          primaryObjectType: "Object",
          affectedObjectTypes: ["Object"],
          effectObjectTypes: ["Object"]
        },
        riskLevel: "medium",
        executionMode: "proposal_only",
        approvalRequired: true,
        realWriteEnvironmentFlag: "REAL_WRITE_ENABLED",
        parameters: [],
        validationRules: [],
        effects: [],
        requiredToolboxes: [],
        guardrails: []
      },
      notes: []
    });

    await withProjectApi(async ({ request }) => {
      const created = await request("/api/projects", {
        method: "POST",
        body: { name: "Published Action ACL Project" }
      });
      assert.equal(created.status, 201);
      scopedProjectId = (created.body.project as PlatformProjectRecord).projectId;

      const inventory = await request(
        `/api/projects/${encodeURIComponent(scopedProjectId)}/ontology-resource-inventory`
      );
      assert.equal(inventory.status, 200, JSON.stringify(inventory.body));
      assert.ok((inventory.body.resources as JsonObject[]).some((resource) =>
        resource.resourceKind === "action_type" && resource.resourceId === "published.project.action"
      ));

      const policy = await request(
        `/api/projects/${encodeURIComponent(scopedProjectId)}`
          + "/ontology-resources/action_type/published.project.action/access-policy"
      );
      assert.equal(policy.status, 200, JSON.stringify(policy.body));
      assert.equal((policy.body.policy as JsonObject).inheritance, "project");
      assert.equal(policy.body.policyRevision, null);
    }, {
      auth: authService("owner_session", {
        permissions: [PLATFORM_PERMISSION_PROJECT_CREATE, "ontology.object-security.manage"]
      }),
      ontology: {
        registry: () => ({
          objectTypes: [],
          links: [],
          dataSources: [],
          sourceMappings: [],
          queryPatterns: [],
          sharedProperties: [],
          groups: [],
          interfaces: [],
          valueTypes: [],
          ontologyCodeRepositories: []
        })
      } as unknown as PlatformOntologyService,
      actions: {
        registryForScope: () => ({
          ok: true,
          kind: "action_type_registry",
          generatedAt: "2026-08-23T12:00:00.000Z",
          actionTypes: [],
          summary: {
            actionTypes: 0,
            executorV0Supported: 0,
            blocked: 0,
            approvalRequired: 0,
            roleProtected: 0,
            markingProtected: 0
          }
        })
      } as unknown as PlatformActionService,
      foundryConfig: {
        listPublishedDrafts: async (
          options: Parameters<NonNullable<PlatformFoundryConfigService["listPublishedDrafts"]>>[0]
        ) => options.kind === "action_type" && scopedProjectId
          ? [publishedActionDraft()]
          : []
      } as unknown as PlatformFoundryConfigService
    });
  });

  it("manages one ontology resource ACL with optimistic concurrency and dual-grant administration", async () => {
    await withProjectApi(async ({ request }) => {
      const created = await request("/api/projects", {
        method: "POST",
        body: { name: "Resource ACL Project" }
      });
      assert.equal(created.status, 201);
      const project = created.body.project as PlatformProjectRecord;
      const policyPath = `/api/projects/${encodeURIComponent(project.projectId)}`
        + "/ontology-resources/object_type/SensitiveAsset/access-policy";

      const initial = await request(policyPath);
      assert.equal(initial.status, 200);
      assert.equal(initial.body.kind, "platform_project_ontology_resource_access");
      assert.equal((initial.body.policy as JsonObject).inheritance, "project");
      assert.equal(initial.body.policyRevision, null);

      const foreign = await request(
        `/api/projects/${encodeURIComponent(project.projectId)}`
          + "/ontology-resources/object_type/ForeignAsset/access-policy"
      );
      assert.equal(foreign.status, 404);
      assert.equal(foreign.body.error, "ontology resource was not found in the project");

      const saved = await request(policyPath, {
        method: "PUT",
        body: {
          inheritance: "restricted",
          expectedPolicyRevision: initial.body.policyRevision,
          expectedProjectUpdatedAt: initial.body.projectUpdatedAt,
          grants: [{
            principalId: "operators",
            capabilities: ["view", "ontology.edit", "unknown.permission"]
          }]
        }
      });
      assert.equal(saved.status, 200);
      assert.equal((saved.body.policy as JsonObject).inheritance, "restricted");
      assert.equal(saved.body.policyRevision, 1);
      assert.equal(saved.body.projectUpdatedAt, initial.body.projectUpdatedAt);
      assert.deepEqual(((saved.body.policy as JsonObject).grants as JsonObject[])[0]?.capabilities, [
        "view",
        "ontology.edit"
      ]);
      assert.equal(
        ((saved.body.policy as JsonObject).grants as JsonObject[])[0]?.principalId,
        "group_ops"
      );

      const unknownPrincipal = await request(policyPath, {
        method: "PUT",
        body: {
          inheritance: "restricted",
          expectedPolicyRevision: saved.body.policyRevision,
          expectedProjectUpdatedAt: saved.body.projectUpdatedAt,
          grants: [{ principalId: "ghost-principal", capabilities: ["view"] }]
        }
      });
      assert.equal(unknownPrincipal.status, 404);
      assert.equal(unknownPrincipal.body.error, "project principal not found");
      const disabledPrincipal = await request(policyPath, {
        method: "PUT",
        body: {
          inheritance: "restricted",
          expectedPolicyRevision: saved.body.policyRevision,
          expectedProjectUpdatedAt: saved.body.projectUpdatedAt,
          grants: [{ principalId: "disabled_user", capabilities: ["view"] }]
        }
      });
      assert.equal(disabledPrincipal.status, 409);
      assert.equal(disabledPrincipal.body.error, "project principal is disabled");

      const delegated = await request(
        `/api/projects/${encodeURIComponent(project.projectId)}/members/${encodeURIComponent("group_ops")}`,
        { method: "PUT", body: { role: "member", capabilities: ["ontology.edit"] } }
      );
      assert.equal(delegated.status, 200);
      const effective = await request(
        `/api/projects/${encodeURIComponent(project.projectId)}/ontology-access/new-member`
          + "?resourceKind=object_type&resourceId=SensitiveAsset"
      );
      assert.equal(effective.status, 200);
      assert.deepEqual((effective.body.resourceAccess as JsonObject).effectiveCapabilities, [
        "view",
        "ontology.edit"
      ]);
      const resourceDecisions = (effective.body.resourceAccess as JsonObject).decisions as JsonObject[];
      assert.equal(
        resourceDecisions.find((decision) => decision.capability === "ontology.edit")?.reason,
        "allowed_by_resource_grant"
      );

      const stale = await request(policyPath, {
        method: "PUT",
        body: {
          inheritance: "project",
          expectedPolicyRevision: initial.body.policyRevision,
          expectedProjectUpdatedAt: initial.body.projectUpdatedAt,
          grants: []
        }
      });
      assert.equal(stale.status, 409);
      assert.equal(stale.body.error, "ontology resource access policy changed; reload and retry");

      const viewerAdded = await request(
        `/api/projects/${encodeURIComponent(project.projectId)}/members/${encodeURIComponent("new-viewer")}`,
        { method: "PUT", body: { role: "viewer" } }
      );
      assert.equal(viewerAdded.status, 200);
      const denied = await request(policyPath, { headers: { "x-test-user": "new-viewer" } });
      assert.equal(denied.status, 403);
      assert.equal(
        denied.body.error,
        "ontology resource security administration project write access is forbidden"
      );
    }, {
      auth: authService("owner_session", {
        permissions: ["ontology.object-security.manage"],
        projectPrincipals: [{
          principalId: "new-member",
          principalType: "user",
          displayName: "New Member",
          status: "active",
          groups: ["group_ops"],
          permissions: ["ontology.edit"]
        }]
      }),
      ontology: {
        registry: (scope?: { projectId?: string }) => ({
          objectTypes: [{
            id: "SensitiveAsset",
            label: { default: "Sensitive Asset" },
            projectBinding: { projectId: scope?.projectId }
          }],
          links: [],
          dataSources: [],
          sourceMappings: [],
          queryPatterns: []
        })
      } as unknown as PlatformOntologyService
    });
  });

  it("lets project owners manage members through session-scoped routes", async () => {
    await withProjectApi(async ({ request }) => {
      const created = await request("/api/projects", {
        method: "POST",
        body: {
          name: "Member Managed Project",
          actor: "body-owner"
        }
      });
      assert.equal(created.status, 201);
      const project = created.body.project as PlatformProjectRecord | null;
      assert.ok(project);
      assert.equal(project.createdBy, "owner_session");

      const added = await request(`/api/projects/${encodeURIComponent(project.projectId)}/members/${encodeURIComponent("group_ops")}`, {
        method: "PUT",
        body: {
          actor: "body-spoof",
          displayName: "Operations",
          role: "member",
          capabilities: ["ontology.edit", "ontology.publish", "unknown.permission"]
        }
      });
      assert.equal(added.status, 200);
      const updatedProject = added.body.project as PlatformProjectRecord | null;
      assert.ok(updatedProject);
      assert.equal(updatedProject.updatedBy, "owner_session");
      const updatedMember = updatedProject.members.find((member) => member.principalId === "group_ops");
      assert.equal(updatedMember?.displayName, "Operations");
      assert.equal(updatedMember?.role, "member");
      assert.deepEqual(updatedMember?.capabilities, ["ontology.edit", "ontology.publish"]);
      assert.equal(updatedMember?.addedBy, "owner_session");

      const listed = await request(`/api/projects/${encodeURIComponent(project.projectId)}/members?actor=body-spoof`);
      assert.equal(listed.status, 200);
      assert.equal(listed.body.kind, "platform_project_members");
      assert.ok((listed.body.members as JsonObject[]).some((member) => member.principalId === "group_ops"));

      const removed = await request(`/api/projects/${encodeURIComponent(project.projectId)}/members/${encodeURIComponent("group_ops")}`, {
        method: "DELETE",
        body: {
          actor: "body-spoof"
        }
      });
      assert.equal(removed.status, 200);
      const removedProject = removed.body.project as PlatformProjectRecord | null;
      assert.ok(removedProject);
      assert.equal(removedProject.updatedBy, "owner_session");
      assert.equal(removedProject.members.some((member) => member.principalId === "group_ops"), false);
    }, { auth: authService("owner_session") });
  });

  it("rejects project member management from non-owner sessions", async () => {
    await withProjectApi(async ({ request, service }) => {
      const project = (await service.createProject({
        name: "Viewer Member Management Project",
        actor: "real-owner",
        members: [{ principalId: "viewer_session", role: "viewer" }]
      })).project;
      assert.ok(project);

      const response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/members/${encodeURIComponent("new-member")}`, {
        method: "PUT",
        body: {
          actor: "real-owner",
          role: "member"
        }
      });
      assert.equal(response.status, 403);
      assert.equal(response.body.error, "project member management is forbidden");
    }, { auth: authService("viewer_session") });
  });

  it("keeps the project creator owner from being downgraded or removed", async () => {
    await withProjectApi(async ({ request }) => {
      const created = await request("/api/projects", {
        method: "POST",
        body: {
          name: "Creator Owner Project"
        }
      });
      const project = created.body.project as PlatformProjectRecord | null;
      assert.ok(project);

      let response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/members/${encodeURIComponent("creator_session")}`, {
        method: "PUT",
        body: {
          role: "viewer"
        }
      });
      assert.equal(response.status, 409);
      assert.equal(response.body.error, "cannot change the project creator owner");

      response = await request(`/api/projects/${encodeURIComponent(project.projectId)}/members/${encodeURIComponent("creator_session")}`, {
        method: "DELETE",
        body: {}
      });
      assert.equal(response.status, 409);
      assert.equal(response.body.error, "cannot remove the project creator owner");
    }, { auth: authService("creator_session") });
  });

  it("creates and lists project-bound logic drafts", async () => {
    const fakeLogic = fakeProjectLogicService();
    await withProjectApi(async ({ request, service }) => {
      const createdProject = await request("/api/projects", {
        method: "POST",
        body: {
          name: "Logic Project",
          actor: "logic-editor",
          members: [{ principalId: "logic-publisher", role: "member" }]
        }
      });
      const project = createdProject.body.project as PlatformProjectRecord | null;
      assert.ok(project);

      const created = await request(`/api/projects/${encodeURIComponent(project.projectId)}/logic`, {
        method: "POST",
        body: {
          actor: "logic-editor",
          draftId: "draft-project-triage",
          resourceName: "Project Triage Logic",
          status: "draft",
          definition: makeLogicDefinition()
        }
      });
      assert.equal(created.status, 201);
      assert.equal(created.body.kind, "platform_project_logic");
      const resource = created.body.resource as PlatformProjectResourceRecord;
      const draft = created.body.draft as LogicDraftRecord;
      assert.equal(resource.resourceType, "runtime-logic");
      assert.equal(resource.section, "aipLogic");
      assert.equal(resource.status, "draft");
      assert.equal(resource.metadata?.draftId, "draft-project-triage");
      assert.equal(draft.projectId, project.projectId);
      assert.equal(draft.resourceId, resource.resourceId);
      assert.deepEqual(draft.definition.projectBinding, {
        projectId: project.projectId,
        resourceId: resource.resourceId,
        resourceType: "runtime-logic"
      });
      assert.ok(draft.definition.tags.includes(`project:${project.projectId}`));
      assert.equal(fakeLogic.upserts[0]?.projectId, project.projectId);
      assert.equal(fakeLogic.upserts[0]?.resourceId, resource.resourceId);

      let listResourcesCalls = 0;
      let searchResourcesCalls = 0;
      const originalListResources = service.listResources.bind(service);
      const originalSearchResources = service.searchResources?.bind(service);
      assert.ok(originalSearchResources);
      service.listResources = async (...args) => {
        listResourcesCalls += 1;
        return originalListResources(...args);
      };
      service.searchResources = async (options) => {
        searchResourcesCalls += 1;
        return originalSearchResources(options);
      };

      const listed = await request(`/api/projects/${encodeURIComponent(project.projectId)}/logic?actor=logic-editor`);
      assert.equal(listed.status, 200);
      assert.equal(listed.body.kind, "platform_project_logic");
      assert.equal((listed.body.resources as PlatformProjectResourceRecord[]).length, 1);
      assert.equal((listed.body.drafts as LogicDraftRecord[]).length, 1);
      assert.equal(listResourcesCalls, 0);
      assert.equal(searchResourcesCalls, 1);
      assert.equal(fakeLogic.listDraftCalls.length, 1);

      const reused = await request(`/api/projects/${encodeURIComponent(project.projectId)}/logic`, {
        method: "POST",
        body: {
          actor: "logic-publisher",
          resourceId: resource.resourceId,
          status: "publish_ready",
          definition: makeLogicDefinition({ version: "0.2.0" })
        }
      });
      assert.equal(reused.status, 200);
      const reusedDraft = reused.body.draft as LogicDraftRecord;
      assert.equal(reusedDraft.draftId, "draft-project-triage");
      assert.equal(fakeLogic.upserts[1]?.draftId, "draft-project-triage");
      assert.equal(fakeLogic.listDraftCalls.length, 1);

      const relisted = await request(`/api/projects/${encodeURIComponent(project.projectId)}/logic?actor=logic-editor`);
      assert.equal(relisted.status, 200);
      assert.equal((relisted.body.drafts as LogicDraftRecord[]).length, 1);
      assert.equal(listResourcesCalls, 0);
      assert.equal(searchResourcesCalls, 2);
      assert.equal(fakeLogic.listDraftCalls.length, 2);

      const updated = await request(`/api/projects/${encodeURIComponent(project.projectId)}/logic`, {
        method: "POST",
        body: {
          actor: "logic-publisher",
          draftId: "draft-project-triage",
          resourceId: resource.resourceId,
          status: "publish_ready",
          definition: makeLogicDefinition({ version: "0.2.0" })
        }
      });
      assert.equal(updated.status, 200);
      const activeResource = updated.body.resource as PlatformProjectResourceRecord;
      assert.equal(activeResource.resourceId, resource.resourceId);
      assert.equal(activeResource.status, "active");

      const missing = await request(`/api/projects/${encodeURIComponent(project.projectId)}/logic`, {
        method: "POST",
        body: {
          actor: "logic-editor",
          resourceId: "resource-missing",
          definition: makeLogicDefinition()
        }
      });
      assert.equal(missing.status, 404);
      assert.equal(missing.body.error, "project logic resource not found");
    }, { logic: fakeLogic.logic });
  });

  it("authorizes an existing Logic repository update before writing its draft", async () => {
    const fakeLogic = fakeProjectLogicService();
    await withProjectApi(async ({ request, service }) => {
      const project = (await service.createProject({
        name: "Viewer Logic Project",
        actor: "logic-owner",
        members: [{ principalId: "logic-viewer", role: "viewer" }]
      })).project;
      assert.ok(project);
      const resource = (await service.createResource(project.projectId, {
        name: "Protected Logic repository",
        kind: "file",
        resourceType: "runtime-logic",
        status: "active",
        actor: "logic-owner"
      })).resource;

      const denied = await request(`/api/projects/${encodeURIComponent(project.projectId)}/logic`, {
        method: "POST",
        body: {
          resourceId: resource.resourceId,
          definition: makeLogicDefinition()
        }
      });

      assert.equal(denied.status, 403);
      assert.equal(fakeLogic.upserts.length, 0);
    }, {
      auth: authService("logic-viewer"),
      logic: fakeLogic.logic
    });
  });

  it("rejects project-bound logic lists when projection search is unavailable", async () => {
    const fakeLogic = fakeProjectLogicService();
    let listResourcesCalls = 0;
    await withProjectApi(async ({ request }) => {
      const response = await request("/api/projects/project-one/logic?actor=route-test");

      assert.equal(response.status, 503);
      assert.equal(response.body.error, "project logic resource projection search is required");
      assert.equal(listResourcesCalls, 0);
    }, {
      logic: fakeLogic.logic,
      projects: {
        ...createPlatformProjectService("unused", {}, createMemoryPlatformPersistence()),
        listResources: async () => {
          listResourcesCalls += 1;
          throw new Error("project logic lists must not fall back to listResources");
        },
        searchResources: undefined
      }
    });
  });
});

async function withProjectApi(run: (context: {
  request: (path: string, options?: ApiRequestOptions) => Promise<ApiResponse>;
  rawRequest: (path: string, options?: ApiRequestOptions) => Promise<Response>;
  service: PlatformProjectService;
}) => Promise<void>, options: {
  logic?: PlatformLogicService;
  ontology?: PlatformOntologyService;
  actions?: PlatformActionService;
  foundryConfig?: PlatformFoundryConfigService;
  auth?: PlatformAuthService | null;
  projects?: PlatformProjectService;
} = {}): Promise<void> {
  const tempRoot = await mkdtemp(join(tmpdir(), "foundry-platform-project-routes-"));
  const baseService = options.projects ?? createPlatformProjectService(tempRoot, {}, createMemoryPlatformPersistence());
  const service: PlatformProjectService = options.projects
    ? baseService
    : {
        ...baseService,
        createProject: (request) => baseService.createProject({
          ...TEST_PROJECT_ROUTE_TENANT,
          ...request
        }),
        createResource: (projectId, request) => baseService.createResource(projectId, {
          ...TEST_PROJECT_ROUTE_TENANT,
          ...request
        })
      };
  const server = createServer((request, response) => {
    void (async () => {
      const handled = await handleProjectRoutes(
        request,
        response,
        new URL(request.url ?? "/", "http://127.0.0.1"),
        {
          projects: service,
          logic: options.logic,
          ontology: options.ontology,
          actions: options.actions,
          foundryConfig: options.foundryConfig,
          auth: options.auth === null
            ? undefined
            : options.auth ?? authService("route-test", {
              permissions: [PLATFORM_PERMISSION_PROJECT_CREATE]
            })
        }
      );
      if (!handled) {
        response.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "not found" }));
      }
    })().catch((error: unknown) => {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
    });
  });

  try {
    await listen(server);
    const { port } = server.address() as AddressInfo;
    const rawRequest = async (path: string, options: ApiRequestOptions = {}) => {
      const hasBody = options.body !== undefined;
      return await fetch(`http://127.0.0.1:${port}${path}`, {
        method: options.method ?? "GET",
        headers: hasBody
          ? { "Content-Type": "application/json", ...options.headers }
          : options.headers,
        body: hasBody
          ? typeof options.body === "string"
            ? options.body
            : JSON.stringify(options.body)
          : undefined
      });
    };
    await run({
      service,
      rawRequest,
      request: async (path, options = {}) => {
        const response = await rawRequest(path, options);
        return {
          status: response.status,
          body: await response.json() as JsonObject
        };
      }
    });
  } finally {
    await close(server);
    await rm(tempRoot, { recursive: true, force: true });
  }
}

function authService(userId: string, patch: {
  roles?: string[];
  permissions?: string[];
  groups?: string[];
  projectPrincipals?: PlatformProjectPrincipalRecord[];
  sessionOverrides?: Record<string, {
    roles?: string[];
    permissions?: string[];
    groups?: string[];
  }>;
} = {}): PlatformAuthService {
  const roles = patch.roles ?? ["operator"];
  const defaultProjectPrincipals: PlatformProjectPrincipalRecord[] = [
    {
      principalId: userId,
      principalType: "user",
      displayName: "Session User",
      status: "active"
    },
    {
      principalId: "new-viewer",
      principalType: "user",
      displayName: "New Viewer",
      status: "active"
    },
    {
      principalId: "new-member",
      principalType: "user",
      displayName: "New Member",
      status: "active"
    },
    {
      principalId: "disabled_user",
      principalType: "user",
      displayName: "Disabled User",
      status: "disabled"
    },
    {
      principalId: "group_ops",
      principalType: "group",
      displayName: "Operations",
      status: "active"
    }
  ];
  const projectPrincipals = Array.from(new Map([
    ...defaultProjectPrincipals,
    ...(patch.projectPrincipals ?? [])
  ].map((principal) => [principal.principalId.toLowerCase(), principal])).values());
  const resolvePrincipal = (principalId: string): PlatformProjectPrincipalRecord => {
    const normalized = principalId.trim().toLowerCase();
    const canonical = normalized === "operators" ? "group_ops" : normalized;
    const principal = projectPrincipals.find((item) => item.principalId.toLowerCase() === canonical);
    if (!principal) {
      const error = new Error("project principal not found") as Error & { status: number };
      error.status = 404;
      throw error;
    }
    return principal;
  };
  return {
    currentSession: async (request: IncomingMessage) => {
      const headerUser = Array.isArray(request.headers["x-test-user"])
        ? request.headers["x-test-user"][0]
        : request.headers["x-test-user"];
      const sessionUserId = typeof headerUser === "string" && headerUser.trim() ? headerUser.trim() : userId;
      const sessionOverride = patch.sessionOverrides?.[sessionUserId];
      const sessionRoles = sessionUserId === userId ? roles : sessionOverride?.roles ?? [];
      const sessionGroups = sessionUserId === userId ? patch.groups ?? [] : sessionOverride?.groups ?? [];
      const sessionPermissions = sessionUserId === userId
        ? patch.permissions ?? []
        : sessionOverride?.permissions ?? [];
      return {
        ok: true,
        authenticated: true,
      user: {
        userId: sessionUserId,
        username: sessionUserId,
        displayName: "Session User",
        status: "active",
        organizationId: TEST_PROJECT_ROUTE_TENANT.organizationId,
        defaultSpaceId: TEST_PROJECT_ROUTE_TENANT.spaceId,
        roles: sessionRoles,
        groups: sessionGroups,
        permissions: sessionPermissions,
        createdAt: "2026-06-04T00:00:00.000Z",
        updatedAt: "2026-06-04T00:00:00.000Z"
      },
      session: {
        organizationId: TEST_PROJECT_ROUTE_TENANT.organizationId,
        spaceId: TEST_PROJECT_ROUTE_TENANT.spaceId,
        assurance: "multi_factor"
      },
      principal: {
        id: sessionUserId,
        displayName: "Session User",
        roles: sessionRoles,
        groups: sessionGroups,
        permissions: sessionPermissions,
        source: "verified_session"
      },
      auth: {
        ok: true,
        kind: "platform_auth_status",
        mode: "required",
        configured: true,
        bootstrapRequired: false,
        loginRequired: true,
        devAdminBypass: false,
        passwordPolicy: {
          minLength: 6
        },
        sessions: {
          ttlSeconds: 28800,
          cookieName: "platform_identity_session"
        }
      }
      };
    },
    listProjectPrincipals: async () => ({
      ok: true,
      kind: "platform_project_principals",
      generatedAt: "2026-06-04T00:00:00.000Z",
      total: projectPrincipals.length,
      items: projectPrincipals,
      page: { limit: 100, nextCursor: null }}),
    resolveProjectPrincipal: async (principalId: string) => resolvePrincipal(principalId)
  } as unknown as PlatformAuthService;
}

async function listen(server: Server): Promise<void> {
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
}

function makeLogicDefinition(patch: Partial<LogicFunctionDefinition> = {}): LogicFunctionDefinition {
  return {
    id: "logic.project.triage",
    title: "Project Triage",
    description: "Route test logic",
    version: "0.1.0",
    status: "draft",
    inputs: [{
      id: "reportText",
      label: "Report text",
      type: "string",
      required: true
    }],
    outputs: [{
      id: "llmAnswer",
      label: "Answer",
      type: "string",
      required: true
    }],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: [],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-05-24T00:00:00.000Z",
    ...patch
  };
}

function fakeProjectLogicService(): {
  logic: PlatformLogicService;
  upserts: LogicDraftUpsertRequest[];
  listDraftCalls: Array<{ limit: number; filters: { projectId?: string; resourceId?: string } }>;
} {
  const drafts: LogicDraftRecord[] = [];
  const upserts: LogicDraftUpsertRequest[] = [];
  const listDraftCalls: Array<{ limit: number; filters: { projectId?: string; resourceId?: string } }> = [];
  const logic = {
    listDrafts: async (
      limit: number,
      filters: { projectId?: string; resourceId?: string } = {}
    ): Promise<LogicDraftRecord[]> => {
      listDraftCalls.push({ limit, filters });
      return drafts
        .filter((draft) => !draft.archivedAt)
        .filter((draft) => !filters.projectId || draft.projectId === filters.projectId)
        .filter((draft) => !filters.resourceId || draft.resourceId === filters.resourceId)
        .slice(0, limit);
    },
    upsertDraft: async (request: LogicDraftUpsertRequest) => {
      upserts.push(request);
      const now = "2026-05-24T00:00:00.000Z";
      const draft: LogicDraftRecord = {
        draftId: request.draftId ?? `draft-${upserts.length}`,
        ...(request.projectId ? { projectId: request.projectId } : {}),
        ...(request.resourceId ? { resourceId: request.resourceId } : {}),
        status: request.status ?? "draft",
        title: request.title ?? request.definition.title,
        definition: request.definition,
        config: request.config,
        inputDrafts: request.inputDrafts,
        validationProblems: request.validationProblems ?? [],
        createdBy: request.actor,
        createdAt: now,
        updatedAt: now,
        lastPreviewRunId: request.lastPreviewRunId
      };
      const index = drafts.findIndex((item) => item.draftId === draft.draftId);
      if (index >= 0) drafts[index] = draft;
      else drafts.push(draft);
      return {
        ok: true,
        generatedAt: now,
        draft
      };
    },
    deleteDraft: async (draftId: string, actor?: string) => {
      const index = drafts.findIndex((item) => item.draftId === draftId);
      if (index < 0) throw Object.assign(new Error("logic draft not found"), { status: 404 });
      const draft = {
        ...drafts[index],
        archivedAt: "2026-05-24T00:00:00.000Z",
        archivedBy: actor,
        updatedAt: "2026-05-24T00:00:00.000Z"
      };
      drafts[index] = draft;
      return {
        ok: true,
        generatedAt: "2026-05-24T00:00:00.000Z",
        draft
      };
    }
  } as PlatformLogicService;
  return { logic, upserts, listDraftCalls };
}

function notepadContentEnvelope(lines: string[]): ReturnType<typeof createEmptyNotepadDocumentContent> {
  const content = createEmptyNotepadDocumentContent();
  content.document.content = [{
    type: "paragraph",
    attrs: { nodeId: "paragraph-1" },
    content: [{ type: "text", text: lines.join("\n") }]
  }];
  return content;
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

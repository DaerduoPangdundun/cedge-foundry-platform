import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type {
  WorkshopDraftPayload,
  WorkshopDraftSaveRequest
} from "#shared/workshop";
import { WORKSHOP_DRAFT_SCHEMA_VERSION, WORKSHOP_RESOURCE_TYPE, normalizeWorkshopDraftPayload } from "#shared/workshop";
import { createPlatformApplicationRegistryService } from "../platform/applications/platform_applications.js";
import { createPlatformProjectService } from "../platform/projects/platform_projects.js";
import { createWorkshopService } from "../core/runtime/platform_core_services.js";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";

describe("workshop project resource binding", () => {
  it("rejects project access whose actor differs from the Workshop operation actor", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-workshop-actor-mismatch-"));
    try {
      const storage = { namespace: "workshop-actor-mismatch" };
      const persistence = createMemoryPlatformPersistence();
      const projects = createPlatformProjectService(appRoot, storage, persistence);
      const project = (await projects.createProject({ name: "Workshop Project", actor: "foundry-web" })).project;
      assert.ok(project);
      const workshop = createWorkshopService(appRoot, storage, persistence, projects);
      await assert.rejects(
        workshop.saveDraft("mismatched-workshop", {
          appId: "workshop",
          projectId: project.projectId,
          title: "Mismatched Workshop",
          savedBy: "foundry-web",
          actor: "spoofed-actor",
          draft: workshopPayload(project.projectId)
        } as WorkshopDraftSaveRequest & { actor: string }),
        (error: Error & { status?: number }) => error.status === 403
          && /access actor does not match/.test(error.message)
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("persists Workshop drafts, published apps, and registry entries against a runtime-workshop project resource", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-workshop-resource-binding-"));
    try {
      const storage = { namespace: "workshop-resource-binding" };
      const persistence = createMemoryPlatformPersistence();
      const projects = createPlatformProjectService(appRoot, storage, persistence);
      const project = (await projects.createProject({
        name: "Workshop Project",
        actor: "foundry-web"
      })).project;
      assert.ok(project);

      const workshop = createWorkshopService(appRoot, storage, persistence, projects);
      const saved = await workshop.saveDraft("quality-workshop", {
        appId: "workshop",
        projectId: project.projectId,
        title: "Quality Workshop",
        purpose: "Review governed quality records.",
        savedBy: "foundry-web",
        draft: workshopPayload(project.projectId)
      });

      assert.equal(saved.projectId, project.projectId);
      assert.ok(saved.resourceId);
      assert.equal(saved.resourceType, WORKSHOP_RESOURCE_TYPE);
      assert.deepEqual(saved.projectBinding, {
        projectId: project.projectId,
        resourceId: saved.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE
      });

      const draftResource = (await projects.listResources(project.projectId, { actor: "foundry-web" })).items
        .find((resource) => resource.resourceId === saved.resourceId);
      assert.equal(draftResource?.resourceType, WORKSHOP_RESOURCE_TYPE);
      assert.equal(draftResource?.status, "draft");
      assert.equal(draftResource?.metadata?.draftId, saved.draftId);

      const published = await workshop.publishDraft(saved.draftId, { publishedBy: "foundry-web" }, {
        projectId: project.projectId,
        resourceId: saved.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        actor: "foundry-web"
      });
      assert.equal(published.resourceId, saved.resourceId);
      assert.equal(published.resourceType, WORKSHOP_RESOURCE_TYPE);
      assert.equal(published.sharePolicy?.mode, "project_members");
      assert.equal(published.sharePolicy?.inheritedProjectAccess, true);
      assert.equal(published.auditTrail?.at(0)?.eventType, "published");

      assert.ok(workshop.updateSharePolicy);
      const sharedWithMembers = await workshop.updateSharePolicy(saved.draftId, {
        mode: "explicit_members",
        members: [
          { principalId: "analyst-1", displayName: "Analyst One" },
          { principalId: "analyst-2" }
        ],
        actor: "foundry-web"
      }, {
        projectId: project.projectId,
        resourceId: saved.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        actor: "foundry-web"
      });
      assert.equal(sharedWithMembers.sharePolicy?.mode, "explicit_members");
      assert.equal(sharedWithMembers.sharePolicy?.inheritedProjectAccess, false);
      assert.deepEqual(sharedWithMembers.sharePolicy?.members.map((member) => member.principalId), ["analyst-1", "analyst-2"]);
      assert.equal(sharedWithMembers.auditTrail?.at(-1)?.eventType, "share_policy_updated");

      const activeResource = (await projects.listResources(project.projectId, { actor: "foundry-web" })).items
        .find((resource) => resource.resourceId === saved.resourceId);
      assert.equal(activeResource?.status, "active");
      assert.equal(activeResource?.metadata?.publishedAt, published.publishedAt);
      assert.equal(activeResource?.metadata?.sharePolicyMode, "explicit_members");
      assert.equal(activeResource?.metadata?.sharePolicyMemberCount, 2);

      const filteredApps = await workshop.listPublishedApps({
        projectId: project.projectId,
        resourceId: saved.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        actor: "foundry-web"
      });
      assert.deepEqual(filteredApps.map((app) => app.draftId), [saved.draftId]);
      assert.equal(filteredApps[0]?.sharePolicy?.mode, "explicit_members");

      const registry = createPlatformApplicationRegistryService({ workshop });
      const registryApps = await registry.list({
        projectId: project.projectId,
        resourceId: saved.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE
      });
      assert.equal(registryApps.apps[0]?.resourceId, saved.resourceId);
      assert.equal(registryApps.apps[0]?.resourceType, WORKSHOP_RESOURCE_TYPE);
      assert.equal(registryApps.apps[0]?.access?.mode, "explicit_members");
      assert.equal(registryApps.apps[0]?.access?.members.length, 2);
      assert.equal(registryApps.apps[0]?.audit?.lastEventType, "share_policy_updated");
      const registryDetail = await registry.get(`workshop:${saved.draftId}`, {
        projectId: project.projectId,
        resourceId: saved.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE
      });
      assert.deepEqual(
        registryDetail.app?.auditTrail?.map((event) => event.eventType),
        ["published", "share_policy_updated"]
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("keeps published version history and rolls back to an earlier Workshop version", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-workshop-version-history-"));
    try {
      const storage = { namespace: "workshop-version-history" };
      const persistence = createMemoryPlatformPersistence();
      const projects = createPlatformProjectService(appRoot, storage, persistence);
      const project = (await projects.createProject({
        name: "Workshop Version Project",
        actor: "foundry-web"
      })).project;
      assert.ok(project);

      const workshop = createWorkshopService(appRoot, storage, persistence, projects);
      const firstDraft = await workshop.saveDraft("versioned-workshop", {
        appId: "workshop",
        projectId: project.projectId,
        title: "Version One",
        savedBy: "foundry-web",
        draft: workshopPayload(project.projectId, "Version One")
      });
      assert.ok(firstDraft.resourceId);
      const firstPublished = await workshop.publishDraft(firstDraft.draftId, { publishedBy: "foundry-web" }, {
        projectId: project.projectId,
        resourceId: firstDraft.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        actor: "foundry-web"
      });

      await workshop.saveDraft("versioned-workshop", {
        appId: "workshop",
        projectId: project.projectId,
        resourceId: firstDraft.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        title: "Version Two",
        savedBy: "foundry-web",
        draft: workshopPayload(project.projectId, "Version Two")
      });
      const secondPublished = await workshop.publishDraft(firstDraft.draftId, { publishedBy: "foundry-web" }, {
        projectId: project.projectId,
        resourceId: firstDraft.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        actor: "foundry-web"
      });

      assert.equal(secondPublished.version, 2);
      assert.deepEqual(secondPublished.versionHistory?.map((entry) => entry.version), [1, 2]);
      assert.equal(secondPublished.versionHistory?.find((entry) => entry.version === 1)?.title, "Version One");
      assert.equal(secondPublished.versionHistory?.find((entry) => entry.version === 2)?.title, "Version Two");

      assert.ok(workshop.rollbackPublishedApp);
      const rolledBack = await workshop.rollbackPublishedApp(firstDraft.draftId, {
        version: firstPublished.version,
        actor: "foundry-web"
      }, {
        projectId: project.projectId,
        resourceId: firstDraft.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        actor: "foundry-web"
      });

      assert.equal(rolledBack.version, 3);
      assert.equal(rolledBack.title, "Version One");
      assert.equal(rolledBack.versionHistory?.find((entry) => entry.version === 3)?.restoredFromVersion, 1);
      assert.deepEqual(rolledBack.versionHistory?.map((entry) => entry.version), [1, 2, 3]);
      assert.equal(rolledBack.auditTrail?.at(-1)?.eventType, "rolled_back");

      const activeResource = (await projects.listResources(project.projectId, { actor: "foundry-web" })).items
        .find((resource) => resource.resourceId === firstDraft.resourceId);
      assert.equal(activeResource?.metadata?.version, 3);
      assert.equal(activeResource?.metadata?.restoredFromVersion, 1);

      const registry = createPlatformApplicationRegistryService({ workshop });
      const registryApps = await registry.list({
        projectId: project.projectId,
        resourceId: firstDraft.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE
      });
      assert.deepEqual(registryApps.apps[0]?.versionHistory?.map((entry) => entry.version), [3, 2, 1]);
      assert.equal(registryApps.apps[0]?.audit?.lastEventType, "rolled_back");
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("isolates the same draft id across different runtime-workshop resources", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-workshop-resource-isolation-"));
    try {
      const storage = { namespace: "workshop-resource-isolation" };
      const persistence = createMemoryPlatformPersistence();
      const projects = createPlatformProjectService(appRoot, storage, persistence);
      const project = (await projects.createProject({
        name: "Workshop Isolation Project",
        actor: "foundry-web"
      })).project;
      assert.ok(project);

      const workshop = createWorkshopService(appRoot, storage, persistence, projects);
      const first = await workshop.saveDraft("shared-workshop", {
        appId: "workshop",
        projectId: project.projectId,
        title: "First Workshop",
        savedBy: "foundry-web",
        draft: workshopPayload(project.projectId, "First Workshop")
      });
      const secondResource = (await projects.createResource(project.projectId, {
        name: "Second Workshop",
        kind: "workspace",
        resourceType: WORKSHOP_RESOURCE_TYPE,
        status: "draft",
        icon: "application",
        actor: "foundry-web"
      })).resource;

      const second = await workshop.saveDraft("shared-workshop", {
        appId: "workshop",
        projectId: project.projectId,
        resourceId: secondResource.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE,
        title: "Second Workshop",
        savedBy: "foundry-web",
        draft: workshopPayload(project.projectId, "Second Workshop")
      });

      assert.equal(first.draftId, second.draftId);
      assert.notEqual(first.resourceId, second.resourceId);
      assert.equal((await workshop.getDraft("shared-workshop", {
        projectId: project.projectId,
        resourceId: first.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE
      }))?.title, "First Workshop");
      assert.equal((await workshop.getDraft("shared-workshop", {
        projectId: project.projectId,
        resourceId: second.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE
      }))?.title, "Second Workshop");

      const firstPublished = await workshop.publishDraft("shared-workshop", { publishedBy: "foundry-web" }, {
        projectId: project.projectId,
        resourceId: first.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE
      });
      const secondPublished = await workshop.publishDraft("shared-workshop", { publishedBy: "foundry-web" }, {
        projectId: project.projectId,
        resourceId: second.resourceId,
        resourceType: WORKSHOP_RESOURCE_TYPE
      });

      assert.equal(firstPublished.title, "First Workshop");
      assert.equal(secondPublished.title, "Second Workshop");
      assert.equal((await workshop.listPublishedApps({
        projectId: project.projectId,
        resourceType: WORKSHOP_RESOURCE_TYPE
      })).length, 2);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("rejects direct Workshop draft saves without an explicit project id", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-workshop-required-project-"));
    try {
      const storage = { namespace: "workshop-required-project" };
      const persistence = createMemoryPlatformPersistence();
      const projects = createPlatformProjectService(appRoot, storage, persistence);
      const workshop = createWorkshopService(appRoot, storage, persistence, projects);

      await assert.rejects(
        () => workshop.saveDraft("missing-project", {
          appId: "workshop",
          title: "Missing Project Workshop",
          savedBy: "foundry-web",
          draft: {
            ...workshopPayload("project-placeholder"),
            projectId: undefined
          }
        }),
        /workshop draft save requires projectId/
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});

function workshopPayload(projectId: string, title = "Quality Workshop"): WorkshopDraftPayload {
  return normalizeWorkshopDraftPayload({
    schemaVersion: WORKSHOP_DRAFT_SCHEMA_VERSION,
    id: `workshop-${projectId}`,
    name: title,
    description: "Review governed quality records.",
    variables: [],
    widgets: [],
    layout: {
      pages: [{ id: "main", title: "Main", externalId: "main", root: { id: "main:root", kind: "container", direction: "columns", children: [] } }],
      overlays: []
    },
    events: [],
    settings: {
      defaultPageId: "main",
      routing: { enabled: true, preservePage: true },
      stateSaving: { enabled: false, preservePage: true },
      theme: "system"
    }
  });
}

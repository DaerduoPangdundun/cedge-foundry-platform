import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { OFFICIAL_DEMO_PROJECT_ID } from "#shared";
import type { LogicDraftRecord, LogicFunctionDefinition } from "#shared/logic";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";
import { persistLogicDraft } from "./platform_logic_drafts.js";
import { createPlatformProjectService } from "../projects/platform_projects.js";
import { projectManageAccessElevation } from "../projects/platform_project_access_elevation.js";

describe("platform logic project binding", () => {
  it("persists logic drafts, published functions, runs, and project resources with the same project binding", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-logic-project-binding-"));
    try {
      const storage = { namespace: "logic-project-binding" };
      const persistence = createMemoryPlatformPersistence();
      const projects = createPlatformProjectService(appRoot, storage, persistence);
      const project = (await projects.createProject({
        name: "Logic Project",
        actor: "foundry-web"
      })).project;
      assert.ok(project);

      const resource = (await projects.createResource(project.projectId, {
        name: "Classifier",
        resourceType: "runtime-logic",
        kind: "repository",
        icon: "function",
        section: "aipLogic",
        actor: "foundry-web"
      })).resource;

      const logic = createStaticLogicService({
        appRoot,
        storage,
        projects,
        version: "logic-project-binding-v1",
        functions: [],
        evalSuites: [],
        gaps: [],
        nextActions: [],
        persistence
      });

      const saved = await logic.upsertDraft({
        draftId: "logic-draft-project-binding",
        projectId: project.projectId,
        resourceId: resource.resourceId,
        title: "Classifier",
        definition: logicFunction(),
        validationProblems: [],
        actor: "foundry-web"
      });

      assert.equal(saved.draft.projectId, project.projectId);
      assert.equal(saved.draft.resourceId, resource.resourceId);
      assert.deepEqual(saved.draft.definition.projectBinding, {
        projectId: project.projectId,
        resourceId: resource.resourceId,
        resourceType: "runtime-logic"
      });
      assert.equal((await logic.getDraft(saved.draft.draftId, {
        projectId: project.projectId,
        resourceId: resource.resourceId,
        resourceType: "runtime-logic"
      }))?.draftId, saved.draft.draftId);
      assert.equal(await logic.getDraft(saved.draft.draftId, {
        projectId: project.projectId,
        resourceId: "resource-missing",
        resourceType: "runtime-logic"
      }), null);
      assert.equal((await logic.listDrafts(10, { projectId: project.projectId })).length, 1);
      assert.equal((await logic.listDrafts(10, { projectId: "project-missing" })).length, 0);

      const draftResource = (await projects.listResources(project.projectId, { actor: "foundry-web" })).items
        .find((item) => item.resourceId === resource.resourceId);
      assert.equal(draftResource?.status, "draft");
      assert.equal(draftResource?.section, "aipLogic");
      assert.equal(draftResource?.metadata?.draftId, saved.draft.draftId);

      const published = await logic.upsertDraft({
        draftId: saved.draft.draftId,
        projectId: project.projectId,
        resourceId: resource.resourceId,
        status: "publish_ready",
        title: "Classifier",
        definition: saved.draft.definition,
        validationProblems: [],
        actor: "foundry-web"
      });
      assert.ok(published.draft.publishedFunctionId);

      const publishedFunction = (await logic.registry()).functions
        .find((definition) => definition.id === published.draft.publishedFunctionId);
      assert.equal(publishedFunction?.projectBinding?.projectId, project.projectId);
      assert.equal(publishedFunction?.projectBinding?.resourceId, resource.resourceId);
      assert.equal(publishedFunction?.visibility, "visible");
      assert.deepEqual(publishedFunction?.source, {
        kind: "aip_logic",
        language: "aip_logic",
        projectId: project.projectId,
        resourceId: resource.resourceId
      });
      const publishedVersion = (await logic.listFunctionVersions?.(
        published.draft.publishedFunctionId
      ))?.at(0);
      assert.equal(publishedVersion?.definition.visibility, "visible");
      assert.equal(publishedVersion?.definition.rid, resource.resourceId);

      const activeResource = (await projects.listResources(project.projectId, { actor: "foundry-web" })).items
        .find((item) => item.resourceId === resource.resourceId);
      assert.equal(activeResource?.status, "active");
      assert.equal(activeResource?.metadata?.publishedFunctionId, published.draft.publishedFunctionId);

      const failingPersistence: PlatformPersistenceService = {
        ...persistence,
        writeBatch: async () => {
          throw new Error("publication batch rejected");
        }
      };
      const failingLogic = createStaticLogicService({
        appRoot,
        storage,
        projects,
        version: "logic-project-binding-failure-v1",
        functions: [],
        evalSuites: [],
        gaps: [],
        nextActions: [],
        persistence: failingPersistence
      });
      await assert.rejects(
        () => failingLogic.updateFunctionPublicationSurfaces(published.draft.publishedFunctionId!, ["api"], {
          actor: "foundry-web",
          filters: { projectId: project.projectId, resourceId: resource.resourceId }
        }),
        /publication batch rejected/
      );
      const unchangedPublishedFunction = (await failingLogic.registry()).functions
        .find((definition) => definition.id === published.draft.publishedFunctionId);
      assert.equal(unchangedPublishedFunction?.publication, undefined);

      const run = await logic.runFunction({
        functionId: published.draft.publishedFunctionId!,
        input: { query: "bearing" },
        actor: "foundry-web",
        dryRun: true
      }, {
        principal: { id: "foundry-web", source: "verified_session" }
      });
      assert.equal(run.run.projectId, project.projectId);
      assert.equal(run.run.resourceId, resource.resourceId);
      assert.equal((await logic.getRun(run.run.runId, {
        projectId: project.projectId,
        resourceId: resource.resourceId,
        resourceType: "runtime-logic"
      }))?.runId, run.run.runId);
      assert.equal(await logic.getRun(run.run.runId, {
        projectId: project.projectId,
        resourceId: "resource-missing",
        resourceType: "runtime-logic"
      }), null);
      assert.equal((await logic.listRuns(10, { projectId: project.projectId })).length, 1);
      assert.equal((await logic.listRuns(10, { projectId: "project-missing" })).length, 0);

      const deleted = await logic.deleteDraft(saved.draft.draftId, "foundry-web");
      assert.equal(deleted.draft.draftId, saved.draft.draftId);
      assert.ok(deleted.draft.archivedAt);
      assert.equal((await logic.listDrafts(10, { projectId: project.projectId })).length, 0);
      assert.equal(
        (await projects.listResources(project.projectId, { status: "archived", actor: "foundry-web" })).items
          .some((item) => item.resourceId === resource.resourceId),
        true
      );
      assert.equal(
        (await logic.registry()).functions.some((definition) => definition.id === published.draft.publishedFunctionId),
        false
      );
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("preserves unrestricted project access when syncing built-in project resources", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-logic-project-admin-"));
    try {
      const storage = { namespace: "logic-project-binding-admin" };
      const persistence = createMemoryPlatformPersistence();
      const projects = createPlatformProjectService(appRoot, storage, persistence);
      const resource = (await projects.createResource(OFFICIAL_DEMO_PROJECT_ID, {
        name: "Admin Logic",
        resourceType: "runtime-logic",
        kind: "repository",
        icon: "function",
        section: "aipLogic",
        actor: "platform-admin"
      })).resource;
      const logic = createStaticLogicService({
        appRoot,
        storage,
        projects,
        version: "logic-project-binding-admin-v1",
        functions: [],
        evalSuites: [],
        gaps: [],
        nextActions: [],
        persistence
      });

      const saved = await logic.upsertDraft({
        draftId: "logic-draft-built-in-admin",
        projectId: OFFICIAL_DEMO_PROJECT_ID,
        resourceId: resource.resourceId,
        title: "Admin Logic",
        definition: logicFunction(),
        validationProblems: [],
        actor: "user_admin",
        ...projectManageAccessElevation("user_admin")
      });

      assert.equal(saved.draft.projectId, OFFICIAL_DEMO_PROJECT_ID);
      const synced = (await projects.listResources(OFFICIAL_DEMO_PROJECT_ID, {
        actor: "user_admin",
        status: "draft",
        ...projectManageAccessElevation("user_admin")
      })).items
        .find((item) => item.resourceId === resource.resourceId);
      assert.equal(synced?.status, "draft");
      assert.equal(synced?.updatedBy, "user_admin");
      assert.equal(synced?.metadata?.draftId, saved.draft.draftId);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("commits a Logic draft and its project resource projection in one persistence batch", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-logic-project-atomic-"));
    try {
      const storage = { namespace: "logic-project-binding-atomic" };
      const basePersistence = createMemoryPlatformPersistence();
      const projects = createPlatformProjectService(appRoot, storage, basePersistence);
      const project = (await projects.createProject({ name: "Atomic Logic", actor: "foundry-web" })).project;
      assert.ok(project);
      const resource = (await projects.createResource(project.projectId, {
        name: "Atomic classifier",
        resourceType: "runtime-logic",
        kind: "repository",
        icon: "function",
        section: "aipLogic",
        actor: "foundry-web"
      })).resource;
      let attemptedKinds: string[] = [];
      const persistence: PlatformPersistenceService = {
        ...basePersistence,
        writeBatch: async (operations) => {
          attemptedKinds = operations.map((operation) => operation.kind);
          throw new Error("atomic batch rejected");
        }
      };
      const logic = createStaticLogicService({
        appRoot,
        storage,
        projects,
        version: "logic-project-binding-atomic-v1",
        functions: [],
        evalSuites: [],
        gaps: [],
        nextActions: [],
        persistence
      });

      await assert.rejects(() => logic.upsertDraft({
        draftId: "logic-draft-atomic",
        projectId: project.projectId,
        resourceId: resource.resourceId,
        title: "Atomic classifier",
        definition: logicFunction(),
        validationProblems: [],
        actor: "foundry-web"
      }), /atomic batch rejected/);

      assert.equal(attemptedKinds.includes("logic-draft.upsert"), true);
      assert.equal(attemptedKinds.includes("project-resource.upsert"), true);
      assert.equal(await basePersistence.logicDrafts?.getDraft(storage.namespace, "logic-draft-atomic"), null);
      const unchanged = (await projects.getResource!(project.projectId, resource.resourceId, { actor: "foundry-web" })).resource;
      assert.equal(unchanged.status, "draft");
      assert.equal(unchanged.metadata?.draftId, undefined);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });

  it("loads published Logic drafts beyond the first persistence page into the runtime registry", async () => {
    const appRoot = await mkdtemp(join(tmpdir(), "foundry-platform-logic-project-pages-"));
    try {
      const storage = { namespace: "logic-project-binding-pages" };
      const persistence = createMemoryPlatformPersistence();
      for (let index = 0; index < 520; index += 1) {
        await persistLogicDraft(
          appRoot,
          publishedLogicDraft(
            `logic-draft-newer-${String(index).padStart(3, "0")}`,
            `2026-06-07T00:${String(index % 60).padStart(2, "0")}:00.000Z`
          ),
          storage,
          persistence
        );
      }
      await persistLogicDraft(
        appRoot,
        publishedLogicDraft("logic-draft-target", "2026-06-06T00:00:00.000Z"),
        storage,
        persistence
      );

      const logic = createStaticLogicService({
        appRoot,
        storage,
        version: "logic-project-binding-pages-v1",
        functions: [],
        evalSuites: [],
        gaps: [],
        nextActions: [],
        persistence
      });

      const targetFunctionId = "ri.cedgeco.main.logic-function.logic-draft-target";
      assert.equal((await logic.registry()).functions.some((definition) => definition.id === targetFunctionId), true);
      assert.equal((await logic.getFunction(targetFunctionId))?.id, targetFunctionId);
    } finally {
      await rm(appRoot, { recursive: true, force: true });
    }
  });
});

function logicFunction(): LogicFunctionDefinition {
  return {
    id: "logic.project.classifier",
    title: "Classifier",
    description: "Project-bound classifier",
    version: "1.0.0",
    status: "draft",
    inputs: [{ id: "query", label: "Query", type: "string", required: true }],
    outputs: [{ id: "answer", label: "Answer", type: "string", required: true }],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: ["WorkOrder"], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: ["source-neutral"],
    updatedAt: "2026-05-24T00:00:00.000Z"
  };
}

function publishedLogicDraft(draftId: string, updatedAt: string): LogicDraftRecord {
  return {
    draftId,
    projectId: "project-pages",
    resourceId: `resource-${draftId}`,
    status: "publish_ready",
    title: `Published ${draftId}`,
    definition: {
      ...logicFunction(),
      id: `logic.project.${draftId}`,
      title: `Published ${draftId}`,
      updatedAt
    },
    validationProblems: [],
    createdBy: "foundry-web",
    createdAt: "2026-06-06T00:00:00.000Z",
    updatedAt,
    publishedFunctionId: `ri.cedgeco.main.logic-function.${draftId}`,
    publishedAt: updatedAt,
    publishedBy: "foundry-web"
  } as unknown as LogicDraftRecord;
}

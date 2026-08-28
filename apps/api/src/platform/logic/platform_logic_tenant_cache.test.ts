import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicDraftRecord, LogicFunctionDefinition } from "#shared/logic";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";
import { persistLogicDraft } from "./platform_logic_drafts.js";
import type { PlatformProjectService } from "../projects/platform_project_contract.js";

const STORAGE = { namespace: "logic-tenant-cache-test" };
const TENANT_A = { organizationId: "org-logic-a", spaceId: "space-logic-a" };
const TENANT_B = { organizationId: "org-logic-b", spaceId: "space-logic-b" };
const TENANT_C = { organizationId: "org-logic-c", spaceId: "space-logic-c" };

describe("platform logic tenant cache", () => {
  it("isolates published registries, lookups, and execution by tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistLogicDraft("unused", publishedDraft("tenant-a"), STORAGE, persistence, TENANT_A);
    await persistLogicDraft("unused", publishedDraft("tenant-b"), STORAGE, persistence, TENANT_B);

    const logic = createStaticLogicService({
      version: "logic-tenant-cache-v1",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      storage: STORAGE,
      persistence,
      projects: readableProjectService()
    });

    const tenantAFunctionId = "ri.cedgeco.main.logic-function.tenant-a";
    const tenantBFunctionId = "ri.cedgeco.main.logic-function.tenant-b";
    assert.deepEqual((await logic.registry(TENANT_A)).functions.map((definition) => definition.id), [tenantAFunctionId]);
    assert.deepEqual((await logic.registry(TENANT_B)).functions.map((definition) => definition.id), [tenantBFunctionId]);
    assert.equal(await logic.getFunction(tenantBFunctionId, TENANT_A), null);
    assert.equal(await logic.getFunction(tenantAFunctionId, TENANT_B), null);

    await assert.rejects(
      logic.runFunction({
        functionId: tenantAFunctionId,
        actor: "tenant-b-runner",
        input: {},
        ...TENANT_B
      }, { principal: { id: "tenant-b-runner", source: "verified_session" } }),
      /logic function not installed/
    );
    const result = await logic.runFunction({
      functionId: tenantAFunctionId,
      actor: "tenant-a-runner",
      input: {},
      ...TENANT_A
    }, {
      principal: { id: "tenant-a-runner", source: "verified_session" }
    });
    assert.equal(result.run.functionId, tenantAFunctionId);
    assert.equal(result.run.status, "completed");
  });

  it("bounds tenant registries and evicts the least recently used tenant", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistLogicDraft("unused", publishedDraft("tenant-a"), STORAGE, persistence, TENANT_A);
    await persistLogicDraft("unused", publishedDraft("tenant-b"), STORAGE, persistence, TENANT_B);
    await persistLogicDraft("unused", publishedDraft("tenant-c"), STORAGE, persistence, TENANT_C);
    const logic = createStaticLogicService({
      version: "logic-tenant-cache-v1",
      functions: [],
      evalSuites: [],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      storage: STORAGE,
      persistence,
      maxPublishedDraftTenantCaches: 2
    });

    await logic.registry(TENANT_A);
    await logic.registry(TENANT_B);
    await logic.registry(TENANT_A);
    await logic.registry(TENANT_C);
    await persistLogicDraft("unused", publishedDraft("tenant-b-new"), STORAGE, persistence, TENANT_B);

    assert.deepEqual(
      (await logic.registry(TENANT_B)).functions.map((definition) => definition.id).sort(),
      ["ri.cedgeco.main.logic-function.tenant-b", "ri.cedgeco.main.logic-function.tenant-b-new"]
    );
  });
});

function readableProjectService(): PlatformProjectService {
  return {
    getResource: async (projectId: string, resourceId: string) => ({
      resource: { projectId, resourceId, resourceType: "runtime-logic", status: "active" }
    })
  } as unknown as PlatformProjectService;
}

function publishedDraft(draftId: string): LogicDraftRecord {
  const definition: LogicFunctionDefinition = {
    id: `logic.source.${draftId}`,
    title: { default: draftId },
    description: { default: `${draftId} definition` },
    version: "1.0.0",
    status: "beta",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: [], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "summary"
    },
    evalSuiteIds: [],
    tags: [],
    updatedAt: "2026-07-23T00:00:00.000Z"
  };
  return {
    draftId,
    status: "publish_ready",
    title: { default: draftId },
    definition,
    validationProblems: [],
    createdBy: "publisher",
    createdAt: "2026-07-23T00:00:00.000Z",
    updatedAt: "2026-07-23T00:00:00.000Z",
    publishedFunctionId: `ri.cedgeco.main.logic-function.${draftId}`,
    publishedAt: "2026-07-23T00:00:00.000Z",
    publishedBy: "publisher"
  };
}

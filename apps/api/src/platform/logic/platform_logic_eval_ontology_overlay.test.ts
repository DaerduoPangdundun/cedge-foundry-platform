import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition, LogicFunctionRunRecord } from "#shared/logic";
import type {
  PlatformObjectLinkTraversalRequest,
  PlatformObjectRecord,
  PlatformObjectService
} from "../../core/runtime/platform_runtime_services.js";
import {
  queryPlatformObjectRecords,
  traversePlatformObjectLinks
} from "../objects/platform_object_query.js";
import { createLogicEvalOntologyOverlay } from "./platform_logic_eval_ontology_overlay.js";

describe("Logic Eval Ontology transaction overlay", () => {
  it("makes atomic object and link edits visible to reads without mutating the base service", async () => {
    const durable = [
      object("observation-one", { status: "old", score: 1 }),
      object("observation-two", { status: "delete", score: 2 })
    ];
    const base = objectService(durable);
    const definition = ontologyFunction();
    const overlay = createLogicEvalOntologyOverlay({
      base,
      functionsById: new Map([[definition.id, definition]]),
      access: { projectId: "project-one", scope: "project", principal: { id: "eval-user" } },
      projectId: "project-one",
      now: () => new Date("2026-08-23T01:02:03.000Z")
    });

    const staged = await overlay.stageRun(runWithPlan([
      {
        id: "update-one",
        kind: "update_object",
        objectTypeId: "Observation",
        objectId: "observation-one",
        properties: { status: "updated", score: 5 }
      },
      {
        id: "create-three",
        kind: "create_object",
        objectTypeId: "Observation",
        objectId: "observation-three",
        properties: { status: "created", score: 7 }
      },
      {
        id: "delete-two",
        kind: "delete_object",
        objectTypeId: "Observation",
        objectId: "observation-two"
      },
      {
        id: "link-three",
        kind: "create_link",
        linkTypeId: "related-observation",
        source: { objectTypeId: "Observation", objectId: "observation-one" },
        target: { objectTypeId: "Observation", objectId: "observation-three" }
      }
    ]));

    assert.equal(staged.status, "completed");
    assert.deepEqual(staged.audit.ontologyOverlay, {
      transactionId: staged.audit.ontologyOverlay?.transactionId,
      stagedEdits: 4,
      createdObjects: 1,
      updatedObjects: 1,
      deletedObjects: 1,
      createdLinks: 1,
      deletedLinks: 0,
      persistence: "discarded"
    });
    const queried = await overlay.objects.query({
      objectTypeId: "Observation",
      projectId: "project-one",
      scope: "project",
      limit: 10
    });
    assert.deepEqual(queried.items.map(({ objectId, properties }) => ({ objectId, properties })), [
      { objectId: "observation-one", properties: { status: "updated", score: 5 } },
      { objectId: "observation-three", properties: { status: "created", score: 7 } }
    ]);
    const aggregated = await overlay.objects.aggregate!({
      objectTypeId: "Observation",
      metric: { operation: "sum", propertyId: "score" },
      projectId: "project-one",
      scope: "project"
    });
    assert.equal(aggregated.totalObjects, 2);
    assert.equal(aggregated.value, 12);
    const linked = await overlay.objects.traverse({
      objectTypeId: "Observation",
      objectId: "observation-one",
      linkTypeId: "related-observation",
      projectId: "project-one"
    });
    assert.deepEqual(linked.objectIds, ["observation-three"]);
    assert.equal(linked.records[0]?.properties.status, "created");

    assert.deepEqual(durable, [
      object("observation-one", { status: "old", score: 1 }),
      object("observation-two", { status: "delete", score: 2 })
    ]);
  });

  it("rejects a whole invalid plan and isolates separate case transactions", async () => {
    const durable = [object("observation-one", { status: "old" })];
    const base = objectService(durable);
    const definition = ontologyFunction();
    const first = createLogicEvalOntologyOverlay({
      base,
      functionsById: new Map([[definition.id, definition]]),
      access: { projectId: "project-one", scope: "project", principal: { id: "eval-user" } },
      projectId: "project-one"
    });
    const rejected = await first.stageRun(runWithPlan([
      {
        id: "create-before-failure",
        kind: "create_object",
        objectTypeId: "Observation",
        objectId: "observation-two",
        properties: { status: "must-not-commit" }
      },
      {
        id: "missing-update",
        kind: "update_object",
        objectTypeId: "Observation",
        objectId: "missing",
        properties: { status: "invalid" }
      }
    ]));
    assert.equal(rejected.status, "failed");
    assert.equal(await first.objects.get("Observation", "observation-two"), null);
    assert.equal(first.audit().stagedEdits, 0);

    const second = createLogicEvalOntologyOverlay({
      base,
      functionsById: new Map([[definition.id, definition]]),
      access: { projectId: "project-one", scope: "project", principal: { id: "eval-user" } },
      projectId: "project-one"
    });
    assert.equal((await second.objects.get("Observation", "observation-one"))?.properties.status, "old");
    assert.notEqual(first.audit().transactionId, second.audit().transactionId);
  });
});

function object(objectId: string, properties: Record<string, unknown>): PlatformObjectRecord {
  return { objectTypeId: "Observation", objectId, properties };
}

function objectService(records: PlatformObjectRecord[]): PlatformObjectService {
  return {
    query: async (request, _access, options) =>
      queryPlatformObjectRecords(records, { ...request, projectId: undefined, scope: "all" }, options?.maximumResponseRecords),
    aggregate: async () => {
      throw new Error("Eval overlay must not delegate aggregation.");
    },
    get: async (objectTypeId, objectId) => structuredClone(records.find((record) =>
      record.objectTypeId === objectTypeId && record.objectId === objectId
    ) ?? null),
    traverse: async (request: PlatformObjectLinkTraversalRequest) =>
      traversePlatformObjectLinks(records, request),
    objectSet: async () => {
      throw new Error("not used");
    },
    search: async () => {
      throw new Error("not used");
    }
  } as PlatformObjectService;
}

function ontologyFunction(): LogicFunctionDefinition {
  return {
    id: "logic.eval.overlay",
    title: "Overlay",
    description: "Eval overlay fixture",
    version: "1.0.0",
    status: "stable",
    inputs: [],
    outputs: [],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: {
      objectTypeIds: ["Observation"],
      linkTypeIds: ["related-observation"],
      readPolicy: "current_user"
    },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    evalSuiteIds: [],
    tags: [],
    projectBinding: { projectId: "project-one", resourceId: "logic-one" },
    updatedAt: "2026-08-23T00:00:00.000Z"
  };
}

function runWithPlan(edits: unknown[]): LogicFunctionRunRecord {
  return {
    runId: crypto.randomUUID(),
    functionId: "logic.eval.overlay",
    status: "completed",
    mode: "read_only",
    startedAt: "2026-08-23T00:00:00.000Z",
    completedAt: "2026-08-23T00:00:00.010Z",
    input: {},
    outputs: { ontologyEditPlan: { version: "1", edits } },
    blocks: [],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}

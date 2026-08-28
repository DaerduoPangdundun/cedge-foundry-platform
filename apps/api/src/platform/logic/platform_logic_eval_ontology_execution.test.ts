import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRequest
} from "#shared/logic";
import type {
  PlatformObjectService,
  PlatformProjectService
} from "../../core/runtime/platform_runtime_services.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import { createStaticLogicService } from "./platform_logic.js";

describe("Logic Eval governed Ontology execution", () => {
  it("rejects non-simulated Evaluation runs before Ontology access", async () => {
    const definition = ontologyEvalFunction();
    let objectReads = 0;
    const service = createStaticLogicService({
      version: "logic-eval-simulation-test",
      functions: [],
      evalSuites: [ontologyEvalSuite()],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      projects: projectService(),
      objects: {
        get: async () => {
          objectReads += 1;
          return null;
        }
      } as unknown as PlatformObjectService,
      dynamicFunctions: async () => [definition]
    });
    const principal = { id: "eval-user", source: "verified_session" as const };
    await assert.rejects(service.runEvalSuite({
      suiteId: "eval.ontology",
      functionId: definition.id,
      projectId: "project-one",
      actor: "eval-user",
      organizationId: "platform",
      spaceId: "platform-default",
      dryRun: false
    }, {
      principal,
      objectAccess: {
        organizationId: "platform",
        spaceId: "platform-default",
        projectId: "project-one",
        scope: "project",
        principal
      }
    }), /simulation-only/);
    assert.equal(objectReads, 0);
  });

  it("resolves every object case under the authenticated user and persists identity-only input", async () => {
    let executedRequest: LogicFunctionRunRequest | undefined;
    let objectReads = 0;
    const definition = ontologyEvalFunction();
    const service = createStaticLogicService({
      version: "logic-eval-ontology-test",
      functions: [],
      evalSuites: [ontologyEvalSuite()],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      projects: projectService(),
      objects: {
        get: async (
          objectTypeId: string,
          objectId: string,
          access: Parameters<PlatformObjectService["get"]>[2]
        ) => {
          objectReads += 1;
          assert.equal(access?.principal?.id, "eval-user");
          assert.equal(access?.projectId, "project-one");
          return {
            objectTypeId,
            objectId,
            properties: { status: "server-current" }
          };
        }
      } as unknown as PlatformObjectService,
      dynamicFunctions: async () => [definition],
      runDynamicFunction: async (request) => {
        executedRequest = request;
        return {
          runId: "00000000-0000-4000-8000-000000000901",
          functionId: definition.id,
          projectId: "project-one",
          resourceId: "logic-one",
          status: "completed",
          mode: "read_only",
          actor: request.actor,
          startedAt: "2026-08-23T00:00:00.000Z",
          completedAt: "2026-08-23T00:00:00.010Z",
          input: request.input,
          outputs: { answer: "ok" },
          blocks: [],
          trace: [],
          problems: [],
          proposalRequired: false,
          audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
        };
      }
    });
    const principal = { id: "eval-user", source: "verified_session" as const };
    const result = await service.runEvalSuite({
      suiteId: "eval.ontology",
      functionId: definition.id,
      projectId: "project-one",
      actor: "eval-user",
      dryRun: true,
      organizationId: "org-one",
      spaceId: "space-one"
    }, {
      principal,
      objectAccess: {
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        scope: "project",
        principal
      }
    });

    assert.equal(objectReads, 1);
    assert.deepEqual(executedRequest?.input.observation, {
      status: "server-current",
      objectTypeId: "Observation",
      objectId: "observation-one",
      properties: { status: "server-current" }
    });
    assert.deepEqual(result.functionRuns[0]?.input.observation, {
      objectTypeId: "Observation",
      objectId: "observation-one"
    });
    assert.equal(result.functionRuns[0]?.audit.ontologyInputs?.objectCount, 1);
  });

  it("fails before reading an object when the verified eval principal is missing", async () => {
    let objectReads = 0;
    const definition = ontologyEvalFunction();
    const service = createStaticLogicService({
      version: "logic-eval-ontology-denial-test",
      functions: [definition],
      evalSuites: [ontologyEvalSuite()],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      projects: projectService(),
      objects: {
        get: async () => {
          objectReads += 1;
          return null;
        }
      } as unknown as PlatformObjectService
    });

    await assert.rejects(
      service.runEvalSuite({
        suiteId: "eval.ontology",
        functionId: definition.id,
        projectId: "project-one",
        actor: "eval-user",
        dryRun: true,
        organizationId: "org-one",
        spaceId: "space-one"
      }),
      /server-verified principal/i
    );
    assert.equal(objectReads, 0);
  });

  it("creates and discards an independent Ontology transaction for every case iteration", async () => {
    const definition = ontologyEvalFunction();
    const durable = { status: "server-current" };
    let objectReads = 0;
    const service = createStaticLogicService({
      version: "logic-eval-ontology-overlay-integration-test",
      functions: [],
      evalSuites: [ontologyEvalSuite()],
      gaps: [],
      nextActions: [],
      appRoot: process.cwd(),
      persistence: createMemoryPlatformPersistence(),
      projects: projectService(),
      objects: {
        get: async (objectTypeId: string, objectId: string) => {
          objectReads += 1;
          return { objectTypeId, objectId, properties: structuredClone(durable) };
        },
        query: async () => {
          throw new Error("The update-only plan must not scan the durable Ontology.");
        },
        traverse: async () => {
          throw new Error("The update-only plan must not traverse durable links.");
        }
      } as unknown as PlatformObjectService,
      dynamicFunctions: async () => [definition],
      runDynamicFunction: async (request) => ({
        runId: crypto.randomUUID(),
        functionId: definition.id,
        projectId: "project-one",
        resourceId: "logic-one",
        status: "completed",
        mode: "read_only",
        actor: request.actor,
        startedAt: "2026-08-23T00:00:00.000Z",
        completedAt: "2026-08-23T00:00:00.010Z",
        input: request.input,
        outputs: {
          ontologyEditPlan: {
            version: "1",
            edits: [{
              id: "update-observation",
              kind: "update_object",
              objectTypeId: "Observation",
              objectId: "observation-one",
              properties: { status: "simulated" }
            }]
          }
        },
        blocks: [],
        trace: [],
        problems: [],
        proposalRequired: false,
        audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
      })
    });
    const principal = { id: "eval-user", source: "verified_session" as const };
    const result = await service.runEvalSuite({
      suiteId: "eval.ontology",
      functionId: definition.id,
      projectId: "project-one",
      actor: "eval-user",
      iterations: 2,
      dryRun: true,
      organizationId: "org-one",
      spaceId: "space-one"
    }, {
      principal,
      objectAccess: {
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        scope: "project",
        principal
      }
    });

    assert.equal(result.functionRuns.length, 2);
    assert.equal(result.functionRuns[0]?.audit.ontologyOverlay?.stagedEdits, 1);
    assert.equal(result.functionRuns[0]?.audit.ontologyOverlay?.persistence, "discarded");
    assert.notEqual(
      result.functionRuns[0]?.audit.ontologyOverlay?.transactionId,
      result.functionRuns[1]?.audit.ontologyOverlay?.transactionId
    );
    assert.deepEqual(durable, { status: "server-current" });
    assert.equal(objectReads, 4, "each iteration resolves the input and validates its own update baseline");
  });
});

function ontologyEvalFunction(): LogicFunctionDefinition {
  return {
    id: "logic.eval.ontology",
    title: "Ontology eval",
    description: "Resolves current governed objects for eval cases.",
    version: "1.0.0",
    status: "stable",
    inputs: [{
      id: "observation",
      label: "Observation",
      type: "object",
      objectTypeId: "Observation",
      required: true
    }],
    outputs: [{ id: "answer", label: "Answer", type: "string", required: true }],
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    ontologyBinding: { objectTypeIds: ["Observation"], readPolicy: "current_user" },
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    evalSuiteIds: ["eval.ontology"],
    tags: [],
    projectBinding: {
      projectId: "project-one",
      resourceId: "logic-one",
      resourceType: "runtime-logic"
    },
    updatedAt: "2026-08-23T00:00:00.000Z"
  };
}

function ontologyEvalSuite(): LogicEvalSuiteDefinition {
  return {
    id: "eval.ontology",
    functionId: "logic.eval.ontology",
    title: "Ontology eval",
    status: "active",
    cases: 1,
    metrics: [],
    caseDefinitions: [{
      id: "case-one",
      title: "Current observation",
      input: {
        observation: {
          objectTypeId: "Observation",
          objectId: "observation-one",
          properties: { status: "client-stale" }
        }
      },
      expectedStatus: "completed"
    }]
  };
}

function projectService(): PlatformProjectService {
  return {
    getResource: async (projectId: string, resourceId: string) => ({
      resource: {
        projectId,
        resourceId,
        resourceType: "runtime-logic",
        status: "active"
      }
    })
  } as unknown as PlatformProjectService;
}

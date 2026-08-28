import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  LogicEvalSuiteDefinition,
  LogicFunctionDefinition,
  LogicFunctionRunRecord
} from "#shared/logic";
import type { PlatformObjectService } from "../../core/runtime/platform_runtime_services.js";
import { queryPlatformObjectRecords } from "../objects/platform_object_query.js";
import { simulateLogicEvalRun } from "./platform_logic_eval_execution.js";
import { materializeLogicEvalObjectSetCases } from "./platform_logic_eval_object_set_cases.js";

describe("Logic Eval custom evaluator Functions", () => {
  it("runs Boolean and struct metrics against the case-local simulated Ontology", async () => {
    const tested = testedFunction();
    const evaluator = evaluatorFunction();
    const objects = emptyObjectService();
    let evaluatedInput: unknown;
    const { evalRun, functionRuns } = await simulateLogicEvalRun(
      suite(),
      tested,
      { suiteId: "eval.custom", actor: "eval-user", dryRun: true },
      "read_only",
      {
        functionsById: new Map([[tested.id, tested], [evaluator.id, evaluator]]),
        objects,
        depth: 0,
        principal: { id: "eval-user", source: "verified_session" },
        objectAccess: {
          projectId: "project-one",
          scope: "project",
          principal: { id: "eval-user", source: "verified_session" }
        }
      },
      async (request) => testedRun(request.input),
      undefined,
      undefined,
      async (definition, request, mode, runtime) => {
        assert.equal(definition.id, evaluator.id);
        assert.equal(mode, "read_only");
        assert.equal(runtime.evalOntologyOverlay, undefined, "an evaluator cannot stage more edits");
        evaluatedInput = request.input;
        const simulated = await runtime.objects!.query({
          objectTypeId: "Observation",
          projectId: "project-one",
          scope: "project",
          limit: 10
        });
        return evaluatorRun({
          exists: simulated.items.some((record) => record.objectId === "created-one"),
          stats: { count: simulated.total }
        });
      }
    );

    assert.deepEqual(evaluatedInput, { identifier: "created-one", expectedIdentifier: "created-one" });
    assert.equal(evalRun.status, "passing");
    assert.deepEqual(evalRun.cases[0]?.metricValues, {
      created_exists: true,
      simulated_count: 1
    });
    assert.deepEqual(evalRun.cases[0]?.metrics, {
      created_exists: true,
      simulated_count: true
    });
    assert.equal(functionRuns[0]?.audit.ontologyOverlay?.createdObjects, 1);
    assert.equal(functionRuns[0]?.audit.ontologyOverlay?.persistence, "discarded");
  });

  it("feeds authorized ObjectSet expected-value columns into evaluator Functions", async () => {
    const tested = testedFunction();
    const evaluator = evaluatorFunction();
    const sourceSuite: LogicEvalSuiteDefinition = {
      ...suite(),
      caseDefinitions: [],
      objectSetCaseSources: [{
        id: "observations",
        kind: "object_set",
        objectTypeId: "Observation",
        limit: 10,
        inputMappings: {
          identifier: { kind: "property", propertyId: "identifier" },
          expectedIdentifier: { kind: "static", value: "not-used-by-evaluator" }
        },
        expectedMappings: {
          identifier: { kind: "property", propertyId: "identifier" }
        }
      }]
    };
    const objects = {
      ...emptyObjectService(),
      query: async () => ({
        ok: true,
        kind: "object_query",
        generatedAt: "2026-08-24T00:00:00.000Z",
        objectTypeId: "Observation",
        total: 1,
        items: [{
          objectTypeId: "Observation",
          objectId: "observation-one",
          properties: { identifier: "created-one" }
        }],
        page: { limit: 10, nextCursor: null }
      })
    } as unknown as PlatformObjectService;
    const principal = { id: "eval-user", source: "verified_session" as const };
    const materialized = await materializeLogicEvalObjectSetCases(
      sourceSuite,
      tested,
      {
        suiteId: sourceSuite.id,
        actor: principal.id,
        dryRun: true,
        projectId: "project-one",
        organizationId: "org-one",
        spaceId: "space-one"
      },
      objects,
      { registry: () => ({
        objectTypes: [{
          id: "Observation",
          apiName: "Observation",
          label: "Observation",
          description: "Observation",
          status: "active",
          visibility: "project",
          properties: [{ id: "identifier", apiName: "identifier", label: "Identifier", type: "string", required: true }],
          primaryKey: "identifier",
          titleProperty: "identifier",
          backingDataSource: { kind: "dataset", resourceId: "observations" }
        }],
        links: []
      }) as never },
      {
        tenant: { organizationId: "org-one", spaceId: "space-one" },
        principal,
        objectAccess: {
          organizationId: "org-one",
          spaceId: "space-one",
          projectId: "project-one",
          scope: "project",
          principal
        }
      }
    );
    let evaluatedInput: unknown;
    const { evalRun } = await simulateLogicEvalRun(
      materialized.suite,
      tested,
      { suiteId: sourceSuite.id, actor: principal.id, dryRun: true },
      "read_only",
      {
        functionsById: new Map([[tested.id, tested], [evaluator.id, evaluator]]),
        objects: emptyObjectService(),
        depth: 0,
        principal,
        objectAccess: { projectId: "project-one", scope: "project", principal }
      },
      async (request) => testedRun(request.input),
      undefined,
      undefined,
      async (_definition, request) => {
        evaluatedInput = request.input;
        return evaluatorRun({ exists: true, stats: { count: 1 } });
      }
    );

    assert.deepEqual(materialized.suite.caseDefinitions?.[0]?.expected, { identifier: "created-one" });
    assert.deepEqual(evaluatedInput, { identifier: "created-one", expectedIdentifier: "created-one" });
    assert.equal(evalRun.status, "passing");
  });
});

function suite(): LogicEvalSuiteDefinition {
  return {
    id: "eval.custom",
    functionId: "logic.tested",
    title: "Custom evaluator",
    status: "active",
    cases: 1,
    metrics: ["created_exists", "simulated_count"],
    evaluatorObjectives: {
      created_exists: { kind: "boolean", expected: true },
      simulated_count: { kind: "number", operator: "greater_than_or_equal", target: 1 }
    },
    customEvaluators: [{
      id: "created-object-evaluator",
      functionId: "logic.evaluator",
      inputMappings: {
        identifier: { kind: "tested_input", path: "identifier" },
        expectedIdentifier: { kind: "expected", path: "identifier" }
      },
      outputMappings: {
        created_exists: { outputId: "exists" },
        simulated_count: { outputId: "stats", path: "count" }
      }
    }],
    caseDefinitions: [{
      id: "case-one",
      title: "Created object",
      input: { identifier: "created-one" },
      expected: { identifier: "created-one" },
      expectedStatus: "completed"
    }]
  };
}

function testedFunction(): LogicFunctionDefinition {
  return definition({
    id: "logic.tested",
    inputs: [
      { id: "identifier", label: "Identifier", type: "string", required: true },
      { id: "expectedIdentifier", label: "Expected identifier", type: "string", required: true }
    ],
    outputs: [],
    ontologyBinding: { objectTypeIds: ["Observation"], readPolicy: "current_user" }
  });
}

function evaluatorFunction(): LogicFunctionDefinition {
  return definition({
    id: "logic.evaluator",
    inputs: [{ id: "identifier", label: "Identifier", type: "string", required: true }],
    outputs: [
      { id: "exists", label: "Exists", type: "boolean", required: true },
      { id: "stats", label: "Stats", type: "object", required: true }
    ],
    ontologyBinding: { objectTypeIds: ["Observation"], readPolicy: "current_user" }
  });
}

function definition(overrides: Pick<LogicFunctionDefinition, "id" | "inputs" | "outputs" | "ontologyBinding">): LogicFunctionDefinition {
  return {
    ...overrides,
    title: overrides.id,
    description: overrides.id,
    version: "1.0.0",
    status: "stable",
    blocks: [],
    toolBindings: [],
    actionBindings: [],
    execution: {
      defaultMode: "read_only",
      allowedModes: ["read_only"],
      reviewPolicy: "none",
      auditLevel: "full"
    },
    evalSuiteIds: [],
    tags: [],
    projectBinding: { projectId: "project-one", resourceId: overrides.id },
    updatedAt: "2026-08-24T00:00:00.000Z"
  };
}

function testedRun(input: Record<string, unknown>): LogicFunctionRunRecord {
  return run("logic.tested", input, {
    ontologyEditPlan: {
      version: "1",
      edits: [{
        id: "create-observation",
        kind: "create_object",
        objectTypeId: "Observation",
        objectId: "created-one",
        properties: { status: "simulated" }
      }]
    }
  });
}

function evaluatorRun(outputs: Record<string, unknown>): LogicFunctionRunRecord {
  return run("logic.evaluator", {}, outputs);
}

function run(functionId: string, input: Record<string, unknown>, outputs: Record<string, unknown>): LogicFunctionRunRecord {
  return {
    runId: crypto.randomUUID(),
    functionId,
    projectId: "project-one",
    resourceId: functionId,
    status: "completed",
    mode: "read_only",
    startedAt: "2026-08-24T00:00:00.000Z",
    completedAt: "2026-08-24T00:00:00.010Z",
    input,
    outputs,
    blocks: [],
    trace: [],
    problems: [],
    proposalRequired: false,
    audit: { toolCalls: 0, actionProposals: 0, llmBlocks: 0 }
  };
}

function emptyObjectService(): PlatformObjectService {
  return {
    query: async (request, _access, options) => queryPlatformObjectRecords(
      [],
      { ...request, projectId: undefined, resourceId: undefined, scope: "all" },
      options?.maximumResponseRecords
    ),
    get: async () => null,
    traverse: async (request) => ({
      ok: true,
      kind: "object_link_traversal",
      generatedAt: "2026-08-24T00:00:00.000Z",
      source: null,
      linkTypeId: request.linkTypeId,
      direction: request.direction ?? "outgoing",
      total: 0,
      objectIds: [],
      missingObjectIds: [],
      records: []
    }),
    objectSet: async () => {
      throw new Error("not used");
    },
    search: async () => {
      throw new Error("not used");
    }
  } as PlatformObjectService;
}
